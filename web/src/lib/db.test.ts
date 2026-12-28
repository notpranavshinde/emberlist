import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmberlistDB, WorkspaceBindingChangedError, type AccountBinding } from './db';
import { createTestPayload, createTestReminder, createTestTask, TEST_NOW } from './testSyncBuilders';

const { openDB } = vi.hoisted(() => ({ openDB: vi.fn() }));
vi.mock('idb', () => ({ openDB }));

const binding: AccountBinding = {
    accountId: 'test-account',
    email: null,
    name: null,
    boundAt: 10,
    initialSyncCompleted: true,
};

function createDatabaseFixture() {
    const stores = new Map<string, Map<string, unknown>>();
    const writes: string[] = [];
    const transaction = vi.fn((names: readonly string[], mode: string) => ({
        done: Promise.resolve(),
        objectStore(name: string) {
            if (!names.includes(name)) throw new Error(`${name} is outside the transaction`);
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name)!;
            return {
                get: async (key: string) => structuredClone(store.get(key)),
                getAll: async () => structuredClone([...store.values()]),
                put: async (value: unknown, key = (value as { id: string }).id) => {
                    if (mode !== 'readwrite') throw new Error('Write in a read-only transaction');
                    writes.push(`${name}:${key}`);
                    store.set(key, structuredClone(value));
                    return key;
                },
                delete: async (key: string) => {
                    writes.push(`${name}:delete:${key}`);
                    store.delete(key);
                },
                clear: async () => {
                    if (mode !== 'readwrite') throw new Error('Clear in a read-only transaction');
                    writes.push(`${name}:clear`);
                    store.clear();
                },
            };
        },
    }));
    openDB.mockResolvedValue({ transaction });
    return { db: new EmberlistDB(), transaction, writes };
}

beforeEach(() => {
    openDB.mockReset();
});

describe('workspace snapshots', () => {
    it('reads payload and sync metadata in one transaction', async () => {
        const { db, transaction } = createDatabaseFixture();
        const payload = createTestPayload({ tasks: [createTestTask()] });

        await db.commitSnapshot(payload, { dirty: true, expectedBinding: null });
        transaction.mockClear();

        await expect(db.readSnapshot()).resolves.toMatchObject({
            payload: { tasks: [expect.objectContaining({ id: payload.tasks[0].id })] },
            metadata: { binding: null, mutationGeneration: 1, uploadedGeneration: 0 },
        });
        expect(transaction).toHaveBeenCalledExactlyOnceWith(
            ['projects', 'sections', 'tasks', 'reminders', 'locations', 'metadata'],
            'readonly',
        );
    });

    it('preserves a newer local edit while committing an older upload', async () => {
        const { db, transaction } = createDatabaseFixture();
        const original = createTestTask({ title: 'Original', updatedAt: 10 });
        const first = await db.commitSnapshot(createTestPayload({ tasks: [original] }), {
            dirty: true,
            expectedBinding: null,
        });
        await db.commitSnapshot(createTestPayload({ tasks: [{ ...original, title: 'New edit', updatedAt: 20 }] }), {
            dirty: true,
            expectedBinding: null,
        });
        transaction.mockClear();

        await expect(db.commitSnapshot(first.payload, {
            dirty: false,
            expectedBinding: null,
            bind: binding,
            uploadedGeneration: first.metadata.mutationGeneration,
        })).resolves.toMatchObject({
            payload: { tasks: [expect.objectContaining({ title: 'New edit' })] },
            metadata: { binding, mutationGeneration: 2, uploadedGeneration: 0 },
        });
        expect(transaction).toHaveBeenCalledTimes(1);
        expect(transaction.mock.calls[0][1]).toBe('readwrite');
    });

    it('updates just the edited task and deletes only its obsolete reminders', async () => {
        const { db, writes } = createDatabaseFixture();
        const task = createTestTask();
        const first = await db.commitSnapshot(createTestPayload({
            tasks: [task, createTestTask({ id: 'other' })],
            reminders: [createTestReminder({ taskId: task.id })],
        }), { dirty: true, expectedBinding: null });
        writes.length = 0;
        await db.commitSnapshot({
            ...first.payload,
            tasks: [{ ...task, status: 'COMPLETED', updatedAt: 2 }],
        }, { dirty: true, expectedBinding: null });
        expect(writes.filter(key => !key.startsWith('metadata:')).sort()).toEqual([
            'reminders:delete:reminder-1', 'tasks:task-1',
        ]);
        expect((await db.readSnapshot()).payload.tasks).toHaveLength(2);
    });

    it('acknowledges the current generation without rewriting unchanged entities', async () => {
        const { db, writes } = createDatabaseFixture();
        const first = await db.commitSnapshot(createTestPayload({
            tasks: [createTestTask({ id: 'one' }), createTestTask({ id: 'two' })],
        }), { dirty: true, expectedBinding: null });
        writes.length = 0;

        const uploaded = await db.commitSnapshot({
            ...first.payload,
            exportedAt: TEST_NOW + 1,
            tasks: [...first.payload.tasks].reverse(),
        }, { dirty: false, expectedBinding: null, uploadedGeneration: first.metadata.mutationGeneration });

        expect(uploaded.metadata).toMatchObject({ mutationGeneration: 1, uploadedGeneration: 1 });
        expect(writes).toEqual(['metadata:uploadedGeneration']);
    });

    it('leaves a recurrence repair pending when the uploaded snapshot did not include it', async () => {
        const { db } = createDatabaseFixture();
        const completed = createTestTask({
            status: 'COMPLETED',
            dueAt: TEST_NOW,
            completedAt: TEST_NOW,
            recurringRule: 'FREQ=DAILY',
        });
        const payload = createTestPayload({ tasks: [completed] });

        const result = await db.commitSnapshot(payload, {
            dirty: false,
            expectedBinding: null,
            bind: binding,
            uploadedGeneration: 0,
        });

        expect(result.payload.tasks).toHaveLength(2);
        expect(result.metadata).toEqual({ binding, mutationGeneration: 1, uploadedGeneration: 0 });
    });

    it('keeps content pulled by another sync pending if an upload omitted it', async () => {
        const { db } = createDatabaseFixture();
        const older = createTestPayload();
        const pulled = createTestPayload({ tasks: [createTestTask()] });
        await db.commitSnapshot(pulled, { dirty: false, expectedBinding: null, bind: binding });

        await expect(db.commitSnapshot(older, {
            dirty: false,
            expectedBinding: binding,
            uploadedGeneration: 0,
        })).resolves.toMatchObject({
            metadata: { mutationGeneration: 1, uploadedGeneration: 0 },
            payload: { tasks: [expect.objectContaining({ id: pulled.tasks[0].id })] },
        });
    });

    it('rejects stale commits and clears after the same account is rebound', async () => {
        const { db, writes } = createDatabaseFixture();
        const payload = createTestPayload({ tasks: [createTestTask()] });
        await db.commitSnapshot(payload, { dirty: false, expectedBinding: null, bind: binding });
        await db.clearSyncedWorkspace(binding);
        const rebound = { ...binding, boundAt: binding.boundAt + 1 };
        await db.commitSnapshot(payload, { dirty: false, expectedBinding: null, bind: rebound });
        writes.length = 0;

        await expect(db.commitSnapshot(payload, {
            dirty: false,
            expectedBinding: binding,
            uploadedGeneration: 0,
        })).rejects.toBeInstanceOf(WorkspaceBindingChangedError);
        await expect(db.clearSyncedWorkspace(binding)).rejects.toBeInstanceOf(WorkspaceBindingChangedError);
        await expect(db.clearWorkspace(binding)).rejects.toBeInstanceOf(WorkspaceBindingChangedError);
        expect(writes).toEqual([]);
        await expect(db.readSnapshot()).resolves.toMatchObject({
            metadata: { binding: rebound },
            payload: { tasks: [expect.objectContaining({ id: payload.tasks[0].id })] },
        });
    });

    it('clears a synced cache only after pending local changes are uploaded', async () => {
        const { db, writes } = createDatabaseFixture();
        const payload = createTestPayload({ tasks: [createTestTask()] });
        const pending = await db.commitSnapshot(payload, {
            dirty: true,
            expectedBinding: null,
            bind: binding,
        });
        writes.length = 0;

        await expect(db.clearSyncedWorkspace(binding)).rejects.toThrow('Sync your local changes');
        expect(writes).toEqual([]);
        await db.commitSnapshot(pending.payload, {
            dirty: false,
            expectedBinding: binding,
            uploadedGeneration: pending.metadata.mutationGeneration,
        });
        await db.clearSyncedWorkspace(binding);

        await expect(db.readSnapshot()).resolves.toMatchObject({
            metadata: { binding: null, mutationGeneration: 0, uploadedGeneration: 0 },
            payload: { tasks: [] },
        });
    });
});
