import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncPayload } from '../types/sync';
import { EmberlistDB, WorkspaceBindingChangedError, type AccountBinding, type WorkspaceDelta } from './db';
import { createFakeIdb } from './testIdb';
import { createTestPayload, createTestReminder, createTestTask } from './testSyncBuilders';
import { undoTarget } from './rebase';
import { toggleTaskCompletion } from './workspace';

const { openDB } = vi.hoisted(() => ({ openDB: vi.fn() }));
vi.mock('idb', () => ({ openDB }));

const binding: AccountBinding = {
    accountId: 'test-account',
    email: null,
    name: null,
    boundAt: 10,
    initialSyncCompleted: true,
};

function fullWorkspace(payload: SyncPayload = createTestPayload(), revision = 0): WorkspaceDelta {
    return { revision, reset: true, payload, removed: {} };
}

function createDatabase() {
    const fake = createFakeIdb();
    openDB.mockResolvedValue(fake.database);
    return { db: new EmberlistDB(), ...fake };
}

async function bound(payload = createTestPayload(), revision = 1) {
    const fixture = createDatabase();
    await fixture.db.applyRemote(null, fullWorkspace(payload, revision), { bind: binding });
    return fixture;
}

async function read(db: EmberlistDB) {
    return (await db.readSnapshot()).payload;
}

beforeEach(() => {
    openDB.mockReset();
});

describe('local commits', () => {
    it('keeps another tab\'s change when a stale view saves a different field', async () => {
        const task = createTestTask({ title: 'Original' });
        const { db } = await bound(createTestPayload({ tasks: [task] }));
        const stale = await read(db);
        await db.commit({ ...stale, tasks: [{ ...task, title: 'Other tab', updatedAt: 20 }] }, stale, binding);

        const result = await db.commit(
            { ...stale, tasks: [{ ...task, priority: 'P1', updatedAt: 10 }] }, stale, binding);

        expect(result.after.tasks).toEqual([
            expect.objectContaining({ title: 'Other tab', priority: 'P1', updatedAt: 20 }),
        ]);
        expect(result.before.tasks[0].title).toBe('Other tab');
    });

    it('does not bring back reminders that an edit replaced', async () => {
        const task = createTestTask();
        const { db } = await bound(createTestPayload({
            tasks: [task], reminders: [createTestReminder({ id: 'old', taskId: task.id })],
        }));
        const current = await read(db);

        await db.commit(
            { ...current, reminders: [createTestReminder({ id: 'new', taskId: task.id })] }, current, binding);

        expect((await read(db)).reminders.map(reminder => reminder.id)).toEqual(['new']);
    });

    it('writes only the edited rows and reports pending changes', async () => {
        const task = createTestTask();
        const { db, writes } = await bound(createTestPayload({ tasks: [task, createTestTask({ id: 'other' })] }));
        const current = await read(db);
        writes.length = 0;

        const { snapshot } = await db.commit(
            { ...current, tasks: current.tasks.map(row => row.id === task.id ? { ...row, title: 'New' } : row) },
            current, binding);

        expect(writes.filter(key => !key.startsWith('metadata:'))).toEqual(['tasks:task-1']);
        expect(snapshot.metadata).toEqual({ binding, revision: 1, pending: true });
    });

    it('rejects commits and clears after the workspace is rebound', async () => {
        const { db, writes } = await bound(createTestPayload({ tasks: [createTestTask()] }));
        const stale = await read(db);
        await db.clearSyncedWorkspace(binding);
        const rebound = { ...binding, boundAt: 11 };
        await db.applyRemote(null, fullWorkspace(stale, 2), { bind: rebound });
        writes.length = 0;

        await expect(db.commit(stale, stale, binding)).rejects.toBeInstanceOf(WorkspaceBindingChangedError);
        await expect(db.clearSyncedWorkspace(binding)).rejects.toBeInstanceOf(WorkspaceBindingChangedError);
        expect(writes).toEqual([]);
    });
});

describe('confirmed baseline', () => {
    it('keeps bootstrap history separate from fresh completions, even across batches and retries', async () => {
        const { db, store } = createDatabase();
        store('metadata').set('accountBinding', binding);
        for (const id of ['old-a', 'old-b']) {
            store('tasks').set(id, createTestTask({ id, status: 'COMPLETED', completedAt: 42 }));
        }
        await db.applyRemote(binding, fullWorkspace(), { bind: binding });
        const before = await read(db);
        const fresh = createTestTask({ id: 'new', status: 'COMPLETED', completedAt: 100 });
        await db.commit({ ...before, tasks: [...before.tasks, fresh] }, before, binding);

        for (const [index, id] of ['old-a', 'old-b'].entries()) {
            const { mutation } = await db.prepareMutation(binding, 500);
            const body = JSON.parse(mutation!.body);
            expect(body).not.toHaveProperty('timeZone');
            expect(body.changes.tasks).toEqual([expect.objectContaining({ id })]);
            expect((await db.prepareMutation(binding)).mutation).toEqual(mutation);
            await db.applyRemote(binding, {
                revision: index + 1, reset: false, payload: createTestPayload(), removed: {},
            }, { bind: binding, acknowledged: mutation! });
        }

        const { mutation } = await db.prepareMutation(binding);
        expect(JSON.parse(mutation!.body)).toMatchObject({
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, changes: { tasks: [fresh] },
        });
    });

    it('keeps the completion with its replacement reminder if removals fill the batch', async () => {
        const task = createTestTask({ dueAt: 1000, recurringRule: 'FREQ=DAILY' });
        const { db } = await bound(createTestPayload({ tasks: [task], reminders: [createTestReminder()] }));
        const before = await read(db);
        const replacement = createTestReminder({ id: 'new' });
        const next = { ...toggleTaskCompletion(before, task.id), reminders: [replacement] };
        await db.commit(next, before, binding);
        const bytes = new TextEncoder().encode(JSON.stringify(next.tasks[0]) + JSON.stringify(replacement)).length;

        const { mutation } = await db.prepareMutation(binding, bytes);
        expect(JSON.parse(mutation!.body)).toMatchObject({ changes: {}, removed: { reminders: ['reminder-1'] } });
        await db.applyRemote(binding, {
            revision: 2, reset: false, payload: createTestPayload(), removed: { reminders: ['reminder-1'] },
        }, { bind: binding, acknowledged: mutation! });

        const { mutation: completion } = await db.prepareMutation(binding, bytes);
        expect(JSON.parse(completion!.body).changes).toEqual({ tasks: next.tasks, reminders: [replacement] });
    });

    it('undo after sync sends only the original task and lets the server reverse its effects', async () => {
        const task = createTestTask({ dueAt: 1000, recurringRule: 'FREQ=DAILY' });
        const { db } = await bound(createTestPayload({ tasks: [task] }));
        const initial = await read(db);
        const { before, after } = await db.commit(toggleTaskCompletion(initial, task.id), initial, binding);
        const { mutation } = await db.prepareMutation(binding);
        const generated = { ...task, id: 'next', dueAt: 86401000 };
        const child = createTestTask({ id: 'child', parentTaskId: task.id, status: 'COMPLETED' });
        const reminder = createTestReminder({ taskId: generated.id });
        await db.applyRemote(binding, {
            revision: 2, reset: false, removed: {},
            payload: createTestPayload({ tasks: [generated, child], reminders: [reminder] }),
        }, { bind: binding, acknowledged: mutation! });

        await db.commit(undoTarget(before, after), after, binding);
        const { mutation: undo } = await db.prepareMutation(binding);
        expect(JSON.parse(undo!.body).changes).toEqual({
            tasks: [expect.objectContaining({ id: task.id, status: 'OPEN', completedAt: null })],
        });
        expect(JSON.parse(undo!.body).removed).toEqual({});
        expect((await read(db)).tasks).toContainEqual(generated);
        expect((await read(db)).reminders).toEqual([reminder]);
    });

    it('splits a large first upload into mutations the server accepts', async () => {
        const { db } = createDatabase();
        const tasks = ['a', 'b', 'c'].map(id => createTestTask({ id }));
        await db.applyRemote(null, fullWorkspace(), { bind: binding });
        const empty = await read(db);
        await db.commit({ ...empty, tasks }, empty, binding);

        const sent: string[] = [];
        for (let revision = 1; ; revision++) {
            const { mutation } = await db.prepareMutation(binding, 500);
            if (!mutation) break;
            const body = JSON.parse(mutation.body);
            sent.push(...body.changes.tasks.map((task: { id: string }) => task.id));
            expect(body.changes.tasks).toHaveLength(1);
            await db.applyRemote(binding,
                { revision, reset: false, payload: createTestPayload(), removed: {} },
                { bind: binding, acknowledged: mutation });
        }

        expect(sent).toEqual(['a', 'b', 'c']);
        expect((await db.readSnapshot()).metadata).toMatchObject({ revision: 3, pending: false });
    });

    it('does not write anything for an unchanged poll', async () => {
        const { db, writes } = await bound(createTestPayload({ tasks: [createTestTask()] }), 4);
        writes.length = 0;

        await db.applyRemote(binding,
            { revision: 4, reset: false, payload: createTestPayload(), removed: {} }, { bind: binding });

        expect(writes).toEqual([]);
    });

    it('ignores a response older than the baseline another tab stored', async () => {
        const { db } = await bound(createTestPayload({ tasks: [createTestTask({ title: 'Newest' })] }), 5);

        await db.applyRemote(binding, {
            revision: 4, reset: false,
            payload: createTestPayload({ tasks: [createTestTask({ title: 'Older' })] }), removed: {},
        }, { bind: binding });

        expect((await read(db)).tasks[0].title).toBe('Newest');
    });

    it('keeps private backups through sign-out, visible only to their account', async () => {
        const { db } = createDatabase();
        const cached = createTestPayload({ tasks: [createTestTask({ title: 'Only here' })] });
        // An unbound cache is never uploaded, so it is preserved as a backup.
        await db.commit(cached, createTestPayload(), null);

        const applied = await db.applyRemote(null, fullWorkspace(), { bind: binding });
        await db.clearSyncedWorkspace(binding);

        expect(applied.backedUp).toBe(true);
        expect((await read(db)).tasks).toEqual([]);
        const [backup] = await db.listBackups(binding.accountId);
        expect(backup.payload.tasks[0].title).toBe('Only here');
        expect(await db.listBackups('someone-else')).toEqual([]);
        await db.deleteBackup(backup.key);
        expect(await db.listBackups(binding.accountId)).toEqual([]);
    });

    it('clears a cache only once its changes are confirmed', async () => {
        const { db, writes } = await bound();
        const empty = await read(db);
        await db.commit({ ...empty, tasks: [createTestTask()] }, empty, binding);
        writes.length = 0;

        await expect(db.clearSyncedWorkspace(binding)).rejects.toThrow('Sync your local changes');
        expect(writes).toEqual([]);
    });
});
