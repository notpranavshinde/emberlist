import { openDB, type IDBPDatabase, type IDBPObjectStore, type IDBPTransaction } from 'idb';
import type { SyncPayload } from '../types/sync';
import { reconcileLocalPersistPayload } from './localSync';
import { createEmptySyncPayload, ensureSyncPayload } from './syncPayload';
import { sameEntity, sameWorkspace } from './workspaceContent';

const DB_NAME = 'emberlist_db';
const DB_VERSION = 1;
const ACCOUNT_BINDING_KEY = 'accountBinding';
const MUTATION_GENERATION_KEY = 'mutationGeneration';
const UPLOADED_GENERATION_KEY = 'uploadedGeneration';
const ENTITY_STORES = ['projects', 'sections', 'tasks', 'reminders', 'locations'] as const;
const WORKSPACE_STORES = [...ENTITY_STORES, 'metadata'] as const;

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
    mutationGeneration: number;
    uploadedGeneration: number;
};

export type WorkspaceSnapshot = {
    payload: SyncPayload;
    metadata: WorkspaceMetadata;
};

export type CommitSnapshotOptions = {
    dirty: boolean;
    expectedBinding: AccountBinding | null;
    bind?: AccountBinding;
    uploadedGeneration?: number;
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

    async readSnapshot(): Promise<WorkspaceSnapshot> {
        if (!this.db) await this.init();
        const tx = this.db!.transaction(WORKSPACE_STORES, 'readonly');
        const [payload, metadata] = await Promise.all([
            readPayload(tx),
            readMetadata(tx.objectStore('metadata')),
            tx.done,
        ]);
        return { payload, metadata };
    }

    async commitSnapshot(incoming: SyncPayload, options: CommitSnapshotOptions): Promise<WorkspaceSnapshot> {
        if (!this.db) await this.init();
        const normalizedIncoming = ensureSyncPayload(incoming, 'Local workspace payload');
        const tx = this.db!.transaction(WORKSPACE_STORES, 'readwrite');
        const [snapshot] = await Promise.all([commitInTransaction(tx, normalizedIncoming, options), tx.done]);
        return snapshot;
    }

    async clearWorkspace(expectedBinding: AccountBinding | null) {
        if (!this.db) await this.init();
        const tx = this.db!.transaction(WORKSPACE_STORES, 'readwrite');
        await Promise.all([clearInTransaction(tx, expectedBinding, false), tx.done]);
    }

    async clearSyncedWorkspace(expectedBinding: AccountBinding) {
        if (!this.db) await this.init();
        const tx = this.db!.transaction(WORKSPACE_STORES, 'readwrite');
        await Promise.all([clearInTransaction(tx, expectedBinding, true), tx.done]);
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

async function readMetadata(
    store: IDBPObjectStore<unknown, ArrayLike<string>, 'metadata', 'readonly' | 'readwrite'>,
): Promise<WorkspaceMetadata> {
    const [binding, mutationGeneration, uploadedGeneration] = await Promise.all([
        store.get(ACCOUNT_BINDING_KEY),
        store.get(MUTATION_GENERATION_KEY),
        store.get(UPLOADED_GENERATION_KEY),
    ]);
    return {
        binding: isAccountBinding(binding) ? binding : null,
        mutationGeneration: typeof mutationGeneration === 'number' ? mutationGeneration : 0,
        uploadedGeneration: typeof uploadedGeneration === 'number' ? uploadedGeneration : 0,
    };
}

async function writePayload(tx: WorkspaceTransaction<'readwrite'>, previous: SyncPayload, payload: SyncPayload) {
    const metadata = tx.objectStore('metadata');
    try {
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
    } catch (error) {
        // Requests such as put() may throw before IndexedDB can abort on its own.
        try {
            tx.abort();
        } catch {
            // A failed request may already have aborted the transaction.
        }
        throw error;
    }
}

async function commitInTransaction(
    tx: WorkspaceTransaction<'readwrite'>,
    incoming: SyncPayload,
    options: CommitSnapshotOptions,
): Promise<WorkspaceSnapshot> {
    const store = tx.objectStore('metadata');
    const [storedPayload, metadata] = await Promise.all([
        readPayload(tx, incoming.deviceId || undefined),
        readMetadata(store),
    ]);
    if (!sameBinding(metadata.binding, options.expectedBinding)
        || (options.bind && metadata.binding && !sameBinding(metadata.binding, options.bind))) {
        throw new WorkspaceBindingChangedError();
    }

    const reconciled = reconcileLocalPersistPayload(storedPayload, incoming);
    const changed = !sameWorkspace(storedPayload, reconciled.payload);
    const repaired = reconciled.repairedCount > 0 || reconciled.removedDuplicateCount > 0;
    const matchesUploadedGeneration = options.uploadedGeneration === metadata.mutationGeneration;
    const uploadedWorkspaceMatches = matchesUploadedGeneration && sameWorkspace(reconciled.payload, incoming);
    // An upload can match the generation but still omit content pulled by another tab.
    const unacknowledgedContent = matchesUploadedGeneration && !uploadedWorkspaceMatches
        && metadata.mutationGeneration === metadata.uploadedGeneration;
    const markDirty = (changed && (options.dirty || repaired)) || unacknowledgedContent;
    const writes: Promise<unknown>[] = [];
    if (changed) {
        writes.push(writePayload(tx, storedPayload, reconciled.payload));
    }
    if (markDirty) {
        metadata.mutationGeneration += 1;
        writes.push(store.put(metadata.mutationGeneration, MUTATION_GENERATION_KEY));
    } else if (uploadedWorkspaceMatches && metadata.uploadedGeneration !== metadata.mutationGeneration) {
        metadata.uploadedGeneration = metadata.mutationGeneration;
        writes.push(store.put(metadata.uploadedGeneration, UPLOADED_GENERATION_KEY));
    }
    if (options.bind && !metadata.binding) {
        metadata.binding = options.bind;
        writes.push(store.put(options.bind, ACCOUNT_BINDING_KEY));
        if (!changed) {
            writes.push(store.put(storedPayload.deviceId, 'deviceId'));
        }
    }
    await Promise.all(writes);

    return { payload: changed ? reconciled.payload : storedPayload, metadata };
}

async function clearInTransaction(
    tx: WorkspaceTransaction<'readwrite'>,
    expectedBinding: AccountBinding | null,
    requireSynced: boolean,
) {
    const metadata = await readMetadata(tx.objectStore('metadata'));
    if (!sameBinding(metadata.binding, expectedBinding)) {
        throw new WorkspaceBindingChangedError();
    }
    if (requireSynced && metadata.mutationGeneration !== metadata.uploadedGeneration) {
        throw new Error('Sync your local changes before switching Google accounts.');
    }
    await Promise.all(WORKSPACE_STORES.map(name => tx.objectStore(name).clear()));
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
