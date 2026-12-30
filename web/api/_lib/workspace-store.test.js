import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWorkspaceSqlForTests } from './workspace-db.js';
import { readWorkspace, writeWorkspace } from './workspace-store.js';

// Transactions, deltas, replay and concurrency run against PostgreSQL in scripts/test-workspace-postgres.mjs.
describe('workspace store', () => {
  let begin;

  beforeEach(() => {
    vi.stubEnv('DATABASE_URL', 'postgresql://unused.invalid/test');
    begin = vi.fn(async () => {
      throw Object.assign(new Error('relation "workspaces" does not exist'), { code: '42P01' });
    });
    setWorkspaceSqlForTests({ begin });
  });

  afterEach(() => {
    setWorkspaceSqlForTests(null);
    vi.unstubAllEnvs();
  });

  it.each([
    ['a non-object body', () => null],
    ['an array body', () => []],
    ['an unknown top-level field', () => mutation({ remove: {} })],
    ['an unknown time zone', () => mutation({ timeZone: 'Moon/Crater' })],
    ['a null time zone', () => mutation({ timeZone: null })],
    ['a missing base revision', () => mutation({ baseRevision: undefined })],
    ['a negative base revision', () => mutation({ baseRevision: -1 })],
    ['a fractional base revision', () => mutation({ baseRevision: 1.5 })],
    ['a string base revision', () => mutation({ baseRevision: '0' })],
    ['a mutation ID that is not a UUID', () => mutation({ mutationId: 'retry-1' })],
    ['null changes', () => mutation({ changes: null })],
    ['an unknown changes collection', () => mutation({ changes: { labels: [] } })],
    ['an inherited collection name', () => mutation({ changes: JSON.parse('{"__proto__":[]}') })],
    ['a collection that is not an array', () => mutation({ changes: { projects: {} } })],
    ['a null collection', () => mutation({ changes: { projects: null } })],
    ['a partial row', () => mutation({ changes: { projects: [{ id: 'p1', name: 'Partial' }] } })],
    ['a fractional order', () => mutation({ changes: { projects: [project('p1', { order: 1.5 })] } })],
    ['an overflowing order', () => mutation({ changes: { projects: [project('p1', { order: 2147483648 })] } })],
    ['a fractional timestamp', () => mutation({ changes: { projects: [project('p1', { updatedAt: 1.5 })] } })],
    ['a null row', () => mutation({ changes: { projects: [null] } })],
    ['a nested field', () => mutation({ changes: { projects: [project('p1', { extra: { deep: [] } })] } })],
    ['an empty ID', () => mutation({ changes: { projects: [project('')] } })],
    ['an ID with a null byte', () => mutation({ changes: { projects: [project('a\0b')] } })],
    ['an ID with an unpaired surrogate', () => mutation({ removed: { projects: ['\ud800'] } })],
    ['duplicate rows', () => mutation({ changes: { projects: [project('p1'), project('p1')] } })],
    ['duplicate removals', () => mutation({ removed: { tasks: ['t1', 't1'] } })],
    ['an ID that is changed and removed', () => mutation({
      changes: { projects: [project('p1')] }, removed: { projects: ['p1'] },
    })],
    ['a removal that is not a string', () => mutation({ removed: { tasks: [1] } })],
    ['an unknown removed collection', () => mutation({ removed: { labels: ['l1'] } })],
    ['too many removals', () => mutation({
      removed: { tasks: Array.from({ length: 10_001 }, (_, index) => `t${index}`) },
    })],
  ])('rejects %s before opening a transaction', async (_label, body) => {
    await expect(writeWorkspace('account', body())).rejects.toMatchObject({ statusCode: 400, code: 'invalid_request' });
    expect(begin).not.toHaveBeenCalled();
  });

  it('rejects oversized changes before opening a transaction', async () => {
    const projects = Array.from({ length: 4_200 }, (_, index) => project(`p${index}`, { name: 'x'.repeat(1_024) }));
    await expect(writeWorkspace('account', mutation({ changes: { projects } })))
      .rejects.toMatchObject({ statusCode: 413, code: 'request_too_large' });
    expect(begin).not.toHaveBeenCalled();
  });

  it.each([-1, 1.5, '', 'abc', '-1', '1e3', '99999999999999999999', Number.NaN, {}])('rejects since=%s', async (since) => {
    await expect(readWorkspace('account', since)).rejects.toMatchObject({ statusCode: 400, code: 'invalid_request' });
    expect(begin).not.toHaveBeenCalled();
  });

  it.each([undefined, null, '', '  ', 42, 'a\0b'])('rejects account ID %j', async (accountId) => {
    await expect(readWorkspace(accountId)).rejects.toMatchObject({ statusCode: 400, code: 'invalid_request' });
    await expect(writeWorkspace(accountId, mutation())).rejects.toMatchObject({ statusCode: 400 });
    expect(begin).not.toHaveBeenCalled();
  });

  it('hides driver errors behind a retryable error', async () => {
    for (const request of [readWorkspace('account'), writeWorkspace('account', mutation())]) {
      const error = await request.catch((reason) => reason);
      expect(error).toMatchObject({ statusCode: 503, code: 'workspace_unavailable' });
      expect(error.message).not.toContain('relation');
      expect(error.cause.code).toBe('42P01');
      expect(error.commitUncertain).toBeUndefined();
    }
  });

  it('marks a connection lost during commit as uncertain', async () => {
    const workspace = { revision: '0', history_floor: '0', updated_at: new Date(0) };
    const tx = vi.fn(async (strings) => (strings.join('').includes('FOR UPDATE') ? [workspace] : []));
    begin.mockImplementation(async (run) => {
      await run(tx);
      throw Object.assign(new Error('write CONNECTION_CLOSED'), { code: 'CONNECTION_CLOSED' });
    });
    await expect(writeWorkspace('account', mutation()))
      .rejects.toMatchObject({ statusCode: 503, code: 'workspace_unavailable', commitUncertain: true });
  });

  it('reports a missing database configuration as unavailable', async () => {
    vi.stubEnv('DATABASE_URL', '');
    await expect(readWorkspace('account')).rejects.toMatchObject({ statusCode: 503, code: 'workspace_unavailable' });
  });
});

function mutation(overrides = {}) {
  return { baseRevision: 0, mutationId: randomUUID(), changes: {}, removed: {}, ...overrides };
}

function project(id, overrides = {}) {
  return {
    id, name: 'Project', color: '#000', favorite: false, order: 0, archived: false,
    viewPreference: null, createdAt: 1, updatedAt: 1, deletedAt: null, ...overrides,
  };
}
