import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { SyncPayload } from '../types/sync';
import {
    applyChange, applyLocalEdit, COLLECTIONS, diffWorkspace, hasContent, rebaseWorkspace,
    type WorkspaceChange,
} from './rebase';
import { repairReferences } from './repairReferences';
import { createEmptySyncPayload, ensureSyncPayload } from './syncPayload';
import { sameEntity, sameWorkspace } from './workspaceContent';

const DB_NAME = 'emberlist_db';
const DB_VERSION = 1;
const ACCOUNT_BINDING_KEY = 'accountBinding';
// The last state the server confirmed, and the one mutation that may be in flight.
const BASELINE_KEY = 'cloudBaseline';
const MUTATION_KEY = 'cloudMutation';
const BACKUP_PREFIX = 'backup:';
const LEGACY_KEYS = ['mutationGeneration', 'uploadedGeneration'];
const ENTITY_STORES = ['projects', 'sections', 'tasks', 'reminders', 'locations'] as const;
const WORKSPACE_STORES = [...ENTITY_STORES, 'metadata'] as const;
// Leave room in the HTTP envelope for separators and collection names.
export const MAX_MUTATION_BYTES = 4 * 1024 * 1024;

type WorkspaceTransaction<Mode extends 'readonly' | 'readwrite'> =
    IDBPTransaction<unknown, typeof WORKSPACE_STORES, Mode>;

export type AccountBinding = {
    accountId: string;
    email: string | null;
    name: string | null;
    boundAt: number;
    initialSyncCompleted: boolean;
};

export type WorkspaceMetadata = {
    binding: AccountBinding | null;
    revision: number | null;
    pending: boolean;
};

export type WorkspaceSnapshot = {
    payload: SyncPayload;
    metadata: WorkspaceMetadata;
};

export type PendingMutation = {
    mutationId: string;
    baseRevision: number;
    // Stored serialized so a retry sends exactly the same request.
    body: string;
};

export type WorkspaceDelta = {
    revision: number;
    reset: boolean;
    payload: SyncPayload;
    removed: WorkspaceChange['removed'];
};

export type WorkspaceBackup = {
    key: string;
    accountId: string;
    createdAt: number;
    payload: SyncPayload;
};

type Baseline = {
    revision: number;
    payload: SyncPayload;
    // Historical completions from a bound cache must not run again when seeding an empty server.
    seedCompletions?: Array<[string, number | null]>;
};

export class WorkspaceBindingChangedError extends Error {
    constructor() {
        super('The browser workspace account changed. Reload the page and try again.');
        this.name = 'WorkspaceBindingChangedError';
    }
}

export class EmberlistDB {
    private db: IDBPDatabase | null = null;
    private opening: Promise<IDBPDatabase> | null = null;

    async init() {
        if (this.db) return;

        this.opening ??= openDB(DB_NAME, DB_VERSION, {
            upgrade(db) {
                db.createObjectStore('projects', { keyPath: 'id' });
                db.createObjectStore('sections', { keyPath: 'id' });
                db.createObjectStore('tasks', { keyPath: 'id' });
                db.createObjectStore('reminders', { keyPath: 'id' });
                db.createObjectStore('locations', { keyPath: 'id' });
                db.createObjectStore('metadata'); // For deviceId, lastSync, etc.
            },
        });
        try {
            this.db = await this.opening;
        } finally {
            this.opening = null;
        }
    }

    private async transact<Mode extends 'readonly' | 'readwrite', Result>(
        mode: Mode,
        run: (tx: WorkspaceTransaction<Mode>) => Promise<Result>,
    ): Promise<Result> {
        if (!this.db) await this.init();
        const tx = this.db!.transaction(WORKSPACE_STORES, mode) as WorkspaceTransaction<Mode>;
        const work = run(tx).catch(error => {
            // Requests such as put() may throw before IndexedDB can abort on its own.
            try {
                if (mode === 'readwrite') tx.abort();
            } catch {
                // A failed request may already have aborted the transaction.
            }
            throw error;
        });
        const [result] = await Promise.all([work, tx.done]);
        return result;
    }

    async readSnapshot(): Promise<WorkspaceSnapshot> {
        return this.transact('readonly', async tx => {
            const [payload, binding, baseline, mutation] = await Promise.all([
                readPayload(tx),
                readBinding(tx),
                readValue<Baseline>(tx, BASELINE_KEY),
                readValue<PendingMutation>(tx, MUTATION_KEY),
            ]);
            return toSnapshot(payload, binding, baseline, mutation);
        });
    }

    /** Commits the edit from base to next. Returns what this commit alone changed, for undo. */
    async commit(next: SyncPayload, base: SyncPayload, expectedBinding: AccountBinding | null) {
        const normalized = ensureSyncPayload(next, 'Local workspace payload');
        return this.transact('readwrite', async tx => {
            const [stored, binding, baseline, mutation] = await Promise.all([
                readPayload(tx, normalized.deviceId || undefined),
                readBinding(tx),
                readValue<Baseline>(tx, BASELINE_KEY),
                readValue<PendingMutation>(tx, MUTATION_KEY),
            ]);
            requireBinding(binding, expectedBinding);
            const edited = applyLocalEdit(stored, base, normalized);
            const after = sameWorkspace(stored, edited) ? stored : edited;
            if (after !== stored) await writePayload(tx, stored, after);
            return { snapshot: toSnapshot(after, binding, baseline, mutation), before: stored, after };
        });
    }

    async readSyncState(expectedBinding: AccountBinding | null) {
        return this.transact('readonly', async tx => {
            const [binding, baseline, mutation] = await Promise.all([
                readBinding(tx),
                readValue<Baseline>(tx, BASELINE_KEY),
                readValue<PendingMutation>(tx, MUTATION_KEY),
            ]);
            requireBinding(binding, expectedBinding);
            return { revision: baseline?.revision ?? null, mutation: mutation ?? null };
        });
    }

    /**
     * Advances the confirmed baseline and rebases local edits onto it. `acknowledged` is the
     * mutation this delta answers; `bind` claims an unbound cache at first bootstrap.
     */
    async applyRemote(
        expectedBinding: AccountBinding | null,
        delta: WorkspaceDelta,
        options: { bind: AccountBinding; acknowledged?: PendingMutation },
    ) {
        const unchanged = { backedUp: false };
        return this.transact('readwrite', async tx => {
            const store = tx.objectStore('metadata');
            const [binding, baseline, mutation] = await Promise.all([
                readBinding(tx),
                readValue<Baseline>(tx, BASELINE_KEY),
                readValue<PendingMutation>(tx, MUTATION_KEY),
            ]);
            requireBinding(binding, expectedBinding);
            const { acknowledged } = options;
            if (acknowledged && mutation?.mutationId === acknowledged.mutationId) await store.delete(MUTATION_KEY);
            if (baseline && !delta.reset) {
                // Another tab may already have moved the baseline past this response.
                if (delta.revision < baseline.revision) return unchanged;
                if (!acknowledged && delta.revision === baseline.revision && !hasContent(delta.payload) &&
                    !Object.keys(delta.removed).length) return unchanged;
            }

            const stored = await readPayload(tx);
            const accountId = options.bind.accountId;
            let remote = delta.payload;
            let current: SyncPayload;
            let backedUp = false;
            let seedCompletions = baseline?.seedCompletions;

            if (!baseline) {
                if (!delta.reset) throw new Error('A full workspace is required for the first sync.');
                if (binding && delta.revision === 0) {
                    current = stored; // Seed the empty server from this account's cache.
                    if (hasContent(stored)) {
                        seedCompletions = stored.tasks.filter(task => task.status === 'COMPLETED')
                            .map(task => [task.id, task.completedAt]);
                    }
                } else {
                    backedUp = hasContent(stored) && !sameWorkspace(stored, remote);
                    current = remote;
                }
            } else {
                const sent = acknowledged && acknowledged.baseRevision === baseline.revision
                    ? JSON.parse(acknowledged.body) as WorkspaceChange : null;
                const assumed = sent ? applyChange(baseline.payload, sent) : baseline.payload;
                if (!delta.reset) {
                    remote = applyChange(assumed, { changes: delta.payload, removed: delta.removed });
                }
                const edited = diffWorkspace(assumed, stored) !== null;
                current = edited ? repairReferences(rebaseWorkspace(assumed, stored, remote)) : remote;
                if (seedCompletions) {
                    const confirmed = new Set(remote.tasks.map(task => task.id));
                    seedCompletions = seedCompletions.filter(([id]) => !confirmed.has(id));
                    if (!seedCompletions.length) seedCompletions = undefined;
                }
                // A server that went backwards, or won over edits made before its first revision.
                backedUp = hasContent(stored) && (delta.revision < baseline.revision
                    || (edited && !sent && baseline.revision === 0 && overrides(stored, current)));
            }

            if (backedUp) await putBackup(tx, accountId, stored);
            if (!sameWorkspace(stored, current)) await writePayload(tx, stored, { ...current, deviceId: stored.deviceId });
            await store.put({ revision: delta.revision, payload: remote, seedCompletions } satisfies Baseline, BASELINE_KEY);
            await Promise.all(LEGACY_KEYS.map(key => store.delete(key)));
            if (!binding) {
                await store.put(options.bind, ACCOUNT_BINDING_KEY);
                await store.put(stored.deviceId, 'deviceId');
            }
            return { backedUp };
        });
    }

    /** Persists the next outgoing mutation before it is sent, or returns the one already in flight. */
    async prepareMutation(expectedBinding: AccountBinding | null, maxBytes = MAX_MUTATION_BYTES) {
        return this.transact('readwrite', async tx => {
            const [payload, binding, baseline, inFlight] = await Promise.all([
                readPayload(tx),
                readBinding(tx),
                readValue<Baseline>(tx, BASELINE_KEY),
                readValue<PendingMutation>(tx, MUTATION_KEY),
            ]);
            requireBinding(binding, expectedBinding);
            let mutation = inFlight ?? null;
            const change = !mutation && baseline ? diffWorkspace(baseline.payload, payload) : null;
            if (change && baseline) {
                const mutationId = crypto.randomUUID();
                const { batch, timeZone } = prepareBatch(change, baseline, maxBytes);
                mutation = {
                    mutationId,
                    baseRevision: baseline.revision,
                    body: JSON.stringify({ baseRevision: baseline.revision, mutationId, timeZone, ...batch }),
                };
                await tx.objectStore('metadata').put(mutation, MUTATION_KEY);
            }
            return { mutation, snapshot: toSnapshot(payload, binding, baseline, mutation ?? undefined) };
        });
    }

    async discardMutation(mutationId: string) {
        await this.transact('readwrite', async tx => {
            const mutation = await readValue<PendingMutation>(tx, MUTATION_KEY);
            if (mutation?.mutationId === mutationId) await tx.objectStore('metadata').delete(MUTATION_KEY);
        });
    }

    async clearWorkspace(expectedBinding: AccountBinding | null) {
        await this.transact('readwrite', tx => clearInTransaction(tx, expectedBinding, false));
    }

    async clearSyncedWorkspace(expectedBinding: AccountBinding) {
        await this.transact('readwrite', tx => clearInTransaction(tx, expectedBinding, true));
    }

    async listBackups(accountId: string): Promise<WorkspaceBackup[]> {
        return this.transact('readonly', async tx => {
            const store = tx.objectStore('metadata');
            const keys = (await store.getAllKeys()).map(String).filter(key => key.startsWith(BACKUP_PREFIX));
            const backups = await Promise.all(keys.map(async key => ({
                ...(await store.get(key) as Omit<WorkspaceBackup, 'key'>), key,
            })));
            return backups.filter(backup => backup.accountId === accountId)
                .sort((a, b) => b.createdAt - a.createdAt);
        });
    }

    async deleteBackup(key: string) {
        if (!key.startsWith(BACKUP_PREFIX)) return;
        await this.transact('readwrite', async tx => {
            await tx.objectStore('metadata').delete(key);
        });
    }

    async reset() {
        if (this.opening) await this.opening;
        this.db?.close();
        this.db = null;

        await new Promise<void>((resolve, reject) => {
            const request = window.indexedDB.deleteDatabase(DB_NAME);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error ?? new Error('Failed to delete local database.'));
            request.onblocked = () => reject(new Error('Local database reset is blocked by another open tab.'));
        });
    }
}

export const db = new EmberlistDB();

async function readPayload(
    tx: WorkspaceTransaction<'readonly' | 'readwrite'>,
    fallbackDeviceId?: string,
): Promise<SyncPayload> {
    const metadata = tx.objectStore('metadata');
    const [projects, sections, tasks, reminders, locations, deviceId, schemaVersion, exportedAt] = await Promise.all([
        ...ENTITY_STORES.map(name => tx.objectStore(name).getAll()),
        metadata.get('deviceId'),
        metadata.get('schemaVersion'),
        metadata.get('lastSync'),
    ]);
    return ensureSyncPayload({
        ...createEmptySyncPayload(typeof deviceId === 'string' ? deviceId : fallbackDeviceId),
        schemaVersion: typeof schemaVersion === 'number' ? schemaVersion : 1,
        exportedAt: typeof exportedAt === 'number' ? exportedAt : 0,
        projects,
        sections,
        tasks,
        reminders,
        locations,
    }, 'Local workspace payload');
}

async function readValue<Value>(
    tx: WorkspaceTransaction<'readonly' | 'readwrite'>,
    key: string,
): Promise<Value | undefined> {
    return await tx.objectStore('metadata').get(key) as Value | undefined;
}

async function readBinding(tx: WorkspaceTransaction<'readonly' | 'readwrite'>) {
    const binding = await readValue<unknown>(tx, ACCOUNT_BINDING_KEY);
    return isAccountBinding(binding) ? binding : null;
}

function requireBinding(actual: AccountBinding | null, expected: AccountBinding | null) {
    if (!sameBinding(actual, expected)) throw new WorkspaceBindingChangedError();
}

function isPending(payload: SyncPayload, binding: AccountBinding | null, baseline?: Baseline, mutation?: PendingMutation) {
    if (!binding) return false;
    if (mutation) return true;
    return baseline ? diffWorkspace(baseline.payload, payload) !== null : hasContent(payload);
}

function toSnapshot(
    payload: SyncPayload,
    binding: AccountBinding | null,
    baseline?: Baseline,
    mutation?: PendingMutation,
): WorkspaceSnapshot {
    return {
        payload,
        metadata: {
            binding,
            revision: baseline?.revision ?? null,
            pending: isPending(payload, binding, baseline, mutation),
        },
    };
}

// True when a row this browser held was replaced by a different one.
function overrides(stored: SyncPayload, current: SyncPayload) {
    return COLLECTIONS.some(name => {
        const next = new Map<string, { id: string }>(current[name].map(row => [row.id, row]));
        return stored[name].some(row => !next.has(row.id) || !sameEntity<{ id: string }>(row, next.get(row.id)!));
    });
}

function prepareBatch(change: WorkspaceChange, baseline: Baseline, maxBytes: number) {
    if (baseline.seedCompletions) {
        const seeds = new Map(baseline.seedCompletions);
        const completions = change.changes.tasks?.filter(task => task.status === 'COMPLETED') ?? [];
        const historical = completions.filter(task => seeds.get(task.id) === task.completedAt);
        if (historical.length === completions.length) {
            return { batch: takeBatch(change, maxBytes), timeZone: undefined };
        }
        // An offline edit arrived during bootstrap. Upload history separately from new actions.
        if (historical.length) {
            const history = { changes: { tasks: historical }, removed: {} };
            return { batch: takeBatch(history, maxBytes), timeZone: undefined };
        }
    }
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return { batch: takeBatch(change, maxBytes), timeZone };
}

// Send removals first so a completion cannot clone a replaced reminder from the previous revision.
function takeBatch(change: WorkspaceChange, maxBytes: number): WorkspaceChange {
    const encoder = new TextEncoder();
    const batch: Record<'changes' | 'removed', Record<string, unknown[]>> = { changes: {}, removed: {} };
    let bytes = 0;
    for (const kind of ['removed', 'changes'] as const) {
        for (const name of COLLECTIONS) {
            for (const entry of change[kind][name] ?? []) {
                bytes += encoder.encode(JSON.stringify(entry)).length;
                if (bytes > maxBytes && (Object.keys(batch.changes).length || Object.keys(batch.removed).length)) {
                    // A valid workspace fits in one batch of upserts. Keep tasks with their new reminders.
                    if (kind === 'changes' && Object.keys(batch.removed).length) {
                        return { changes: {}, removed: batch.removed as WorkspaceChange['removed'] };
                    }
                    return batch as WorkspaceChange;
                }
                (batch[kind][name] ??= []).push(entry);
            }
        }
    }
    return batch as WorkspaceChange;
}

async function putBackup(tx: WorkspaceTransaction<'readwrite'>, accountId: string, payload: SyncPayload) {
    const createdAt = Date.now();
    await tx.objectStore('metadata').put(
        { accountId, createdAt, payload },
        `${BACKUP_PREFIX}${createdAt}:${crypto.randomUUID()}`,
    );
}

async function writePayload(tx: WorkspaceTransaction<'readwrite'>, previous: SyncPayload, payload: SyncPayload) {
    const metadata = tx.objectStore('metadata');
    await Promise.all([
        ...ENTITY_STORES.map(async name => {
            const store = tx.objectStore(name);
            const before = new Map(previous[name].map(entity => [entity.id, entity] as const));
            const writes: Promise<unknown>[] = [];
            for (const entity of payload[name]) {
                const stored = before.get(entity.id);
                if (!stored || !sameEntity(entity, stored)) writes.push(store.put(entity));
                before.delete(entity.id);
            }
            for (const id of before.keys()) writes.push(store.delete(id));
            await Promise.all(writes);
        }),
        metadata.put(payload.deviceId, 'deviceId'),
        metadata.put(payload.schemaVersion, 'schemaVersion'),
        metadata.put(payload.exportedAt, 'lastSync'),
    ]);
}

// Private backups outlive the cache so a sign-out cannot destroy them.
async function clearInTransaction(
    tx: WorkspaceTransaction<'readwrite'>,
    expectedBinding: AccountBinding | null,
    requireSynced: boolean,
) {
    const [payload, binding, baseline, mutation] = await Promise.all([
        readPayload(tx),
        readBinding(tx),
        readValue<Baseline>(tx, BASELINE_KEY),
        readValue<PendingMutation>(tx, MUTATION_KEY),
    ]);
    requireBinding(binding, expectedBinding);
    if (requireSynced && isPending(payload, binding, baseline, mutation)) {
        throw new Error('Sync your local changes before switching Google accounts.');
    }
    const metadata = tx.objectStore('metadata');
    const keys = (await metadata.getAllKeys()).map(String).filter(key => !key.startsWith(BACKUP_PREFIX));
    await Promise.all([
        ...ENTITY_STORES.map(name => tx.objectStore(name).clear()),
        ...keys.map(key => metadata.delete(key)),
    ]);
}

export function sameBinding(left: AccountBinding | null, right: AccountBinding | null): boolean {
    if (!left || !right) return left === right;
    return left.accountId === right.accountId
        && left.boundAt === right.boundAt
        && left.email === right.email
        && left.name === right.name
        && left.initialSyncCompleted === right.initialSyncCompleted;
}

function isAccountBinding(value: unknown): value is AccountBinding {
    if (!value || typeof value !== 'object') return false;
    const binding = value as Partial<AccountBinding>;
    return typeof binding.accountId === 'string'
        && binding.accountId.length > 0
        && (binding.email === null || typeof binding.email === 'string')
        && (binding.name === null || typeof binding.name === 'string')
        && typeof binding.boundAt === 'number'
        && binding.initialSyncCompleted === true;
}
