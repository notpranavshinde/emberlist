import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SyncPayload } from '../types/sync'
import { db, type AccountBinding } from './db'
import { applyChange, COLLECTIONS, type WorkspaceChange } from './rebase'
import {
  buildBackendAuthStartUrl, consumeLoginMarker, disconnect, getSession, seedFromBackup, syncWorkspace,
} from './syncService'
import { createFakeIdb } from './testIdb'
import { createTestPayload, createTestReminder, createTestTask } from './testSyncBuilders'
import { toggleTaskCompletion } from './workspace'

const idb = vi.hoisted(() => ({ current: undefined as unknown }))
vi.mock('idb', () => ({ openDB: async () => idb.current }))

const fake = createFakeIdb()
idb.current = fake.database

const session = { accountId: 'google-account', email: 'person@example.com', name: 'Person' }
const binding: AccountBinding = { ...session, boundAt: 10, initialSyncCompleted: true }

// A minimal implementation of docs/cloud.md.
function createServer(initial = createTestPayload(), revision = 0) {
  const history: WorkspaceChange[] = []
  const receipts = new Map<string, string>()
  const server = {
    revision,
    payload: initial,
    floor: revision,
    requests: [] as { method: string, url: string, body?: string }[],
    intercept: undefined as undefined | ((method: string) => Response | 'lose-response' | undefined),
    write(change: Partial<WorkspaceChange>) {
      const full = { changes: change.changes ?? {}, removed: change.removed ?? {} }
      server.payload = applyChange(server.payload, full)
      history[++server.revision] = full
    },
  }
  function envelope(since: number | null) {
    const reset = since === null || since < server.floor || since > server.revision
    if (reset) return { revision: server.revision, reset, payload: server.payload, removed: {} }
    let payload: SyncPayload = createTestPayload()
    const removed: Record<string, string[]> = {}
    for (const change of history.slice(since + 1, server.revision + 1)) {
      payload = applyChange(payload, { changes: change.changes, removed: change.removed })
      for (const name of COLLECTIONS) {
        if (change.removed[name]) removed[name] = [...(removed[name] ?? []), ...change.removed[name]]
      }
    }
    return { revision: server.revision, reset, payload, removed }
  }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body as string | undefined
    server.requests.push({ method, url, body })
    const injected = server.intercept?.(method)
    if (injected instanceof Response) return injected
    let response: Response
    if (method === 'GET') {
      const since = new URL(url, 'https://test.invalid').searchParams.get('since')
      response = Response.json(envelope(since === null ? null : Number(since)))
    } else {
      const mutation = JSON.parse(body!)
      if (receipts.get(mutation.mutationId) === body) {
        response = Response.json(envelope(mutation.baseRevision))
      } else if (mutation.baseRevision !== server.revision) {
        response = Response.json({ error: 'revision_conflict' }, { status: 409 })
      } else {
        server.write(mutation)
        receipts.set(mutation.mutationId, body!)
        response = Response.json(envelope(mutation.baseRevision))
      }
    }
    if (injected === 'lose-response') throw new TypeError('connection lost')
    return response
  })
  vi.stubGlobal('fetch', fetchMock)
  return server
}

describe('first-use backup transfer', () => {
  const backup = createTestPayload({ tasks: [createTestTask()] })

  it('uploads only workspace entities from an Android backup and pulls the result', async () => {
    const { server, bound } = await synced(createTestPayload(), 0)
    await seedFromBackup({ sync: backup, activity: ['private'] }, session.accountId)
    expect(posts(server)).toHaveLength(1)
    expect(posts(server)[0].baseRevision).toBe(0)
    expect(posts(server)[0]).not.toHaveProperty('timeZone')
    expect(JSON.stringify(posts(server))).not.toContain('private')
    expect((await sync(bound)).payload.tasks[0].id).toBe(backup.tasks[0].id)
    await expect(seedFromBackup(backup, session.accountId)).rejects.toThrow('empty workspace')
  })

  it('refuses an account mismatch and never overwrites a racing first write', async () => {
    const { server } = await synced(createTestPayload(), 0)
    await expect(seedFromBackup(backup, 'other')).rejects.toThrow('empty workspace')
    expect(posts(server)).toHaveLength(0)
    server.write({ changes: { tasks: [createTestTask({ title: 'Earlier commit' })] } })
    await expect(seedFromBackup(backup, session.accountId)).rejects.toMatchObject({ code: 'revision_conflict' })
    expect(server.payload.tasks[0].title).toBe('Earlier commit')
  })
})

const posts = (server: ReturnType<typeof createServer>) =>
  server.requests.filter(request => request.method === 'POST').map(request => JSON.parse(request.body!))

function sync(expected: AccountBinding | null = null, signal = new AbortController().signal) {
  return syncWorkspace(session, expected, signal)
}

// A browser whose cache and baseline match the server.
async function synced(payload: SyncPayload, revision = 1) {
  const server = createServer(payload, revision)
  const result = await sync()
  server.requests.length = 0
  return { server, bound: result.metadata.binding! }
}

async function edit(bound: AccountBinding, change: (payload: SyncPayload) => SyncPayload) {
  const { payload } = await db.readSnapshot()
  await db.commit(change(payload), payload, bound)
}

const retitle = (title: string) => (payload: SyncPayload) => ({
  ...payload, tasks: payload.tasks.map(task => ({ ...task, title, updatedAt: task.updatedAt + 1 })),
})

// The account-bound cache left behind by the previous sync design: rows but no baseline.
function legacyCache(payload: SyncPayload, account: AccountBinding | null = binding) {
  for (const name of COLLECTIONS) {
    for (const row of payload[name]) fake.store(name).set(row.id, row)
  }
  if (account) fake.store('metadata').set('accountBinding', account)
  fake.store('metadata').set('mutationGeneration', 3)
}

beforeEach(() => {
  fake.wipe()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('backend session', () => {
  it('builds a same-origin authorization start URL', () => {
    expect(buildBackendAuthStartUrl('/#/today')).toBe('/api/auth/google/start?returnTo=%2F%23%2Ftoday')
  })

  it('reports and removes a failed sign-in from the address', () => {
    const replaceState = vi.fn()
    vi.stubGlobal('window', { location: { hash: '#/settings?syncError=owner_required' }, history: { replaceState } })

    expect(consumeLoginMarker()).toContain('does not own this Emberlist workspace')
    expect(replaceState).toHaveBeenCalledWith(null, '', '#/settings')
  })

  it('restores the account identity and signs out through the backend', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ authenticated: true, session }))
      .mockResolvedValueOnce(Response.json({ authenticated: false, session: null }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    const { signal } = new AbortController()

    await expect(getSession(signal)).resolves.toEqual(session)
    await expect(getSession(signal)).resolves.toBeNull()
    await disconnect(signal)
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/google/logout', expect.objectContaining({
      method: 'POST', credentials: 'same-origin',
    }))
  })
})

describe('first sync', () => {
  it('seeds an empty server from the account-bound cache as row changes', async () => {
    legacyCache(createTestPayload({ tasks: [createTestTask()] }))
    const server = createServer()

    const result = await sync(binding)

    expect(server.requests.map(request => [request.method, request.url]))
      .toEqual([['GET', '/api/workspace'], ['POST', '/api/workspace']])
    expect(posts(server)[0]).toMatchObject({ baseRevision: 0, changes: { tasks: [{ id: 'task-1' }] }, removed: {} })
    expect(posts(server)[0]).not.toHaveProperty('timeZone')
    expect(result.metadata).toEqual({ binding, revision: 1, pending: false })
    expect(result.backedUp).toBe(false)
  })

  it('keeps completed history and same-title occurrences intact across bootstrap and reload', async () => {
    const daily = createTestTask({ dueAt: 1000, recurringRule: 'FREQ=DAILY' })
    const history = createTestPayload({ tasks: [
      { ...daily, id: 'done', status: 'COMPLETED', completedAt: 1100 },
      { ...daily, id: 'first' }, { ...daily, id: 'second' },
    ] })
    legacyCache(history)
    const server = createServer()

    await sync(binding)
    const result = await sync(binding)

    expect(posts(server)).toHaveLength(1)
    expect(posts(server)[0]).not.toHaveProperty('timeZone')
    expect(result.payload.tasks).toEqual(history.tasks)
    expect(result.metadata.pending).toBe(false)
  })

  it('prefers a non-empty server over a cache with no baseline and keeps a backup', async () => {
    legacyCache(createTestPayload({ tasks: [createTestTask({ title: 'Stale', updatedAt: 999 })] }))
    const server = createServer(createTestPayload({ tasks: [createTestTask({ title: 'Hosted' })] }), 7)

    const result = await sync(binding)

    expect(posts(server)).toEqual([])
    expect(result.payload.tasks.map(task => task.title)).toEqual(['Hosted'])
    expect(result.backedUp).toBe(true)
    expect((await db.listBackups(session.accountId))[0].payload.tasks[0].title).toBe('Stale')
  })

  it('binds an empty browser to the hosted workspace', async () => {
    const server = createServer(createTestPayload({ tasks: [createTestTask()] }), 3)

    const result = await sync()

    expect(result.metadata).toMatchObject({ binding: session, revision: 3, pending: false })
    expect(result.payload.deviceId).not.toBe('')
    expect(posts(server)).toEqual([])
  })
})

describe('incremental sync', () => {
  it('includes the zone even when the first edit creates and completes a task offline', async () => {
    const { server, bound } = await synced(createTestPayload(), 0)
    const task = createTestTask({ dueAt: 1000, recurringRule: 'FREQ=DAILY' })
    await edit(bound, payload => toggleTaskCompletion({ ...payload, tasks: [task] }, task.id))

    await sync(bound)

    expect(posts(server)).toHaveLength(1)
    expect(posts(server)[0]).toMatchObject({
      baseRevision: 0, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      changes: { tasks: [{ id: task.id, status: 'COMPLETED' }] },
    })
  })

  it('adopts server-generated tasks and reminders after a lost completion response without echoing them', async () => {
    const task = createTestTask({ dueAt: 1000, recurringRule: 'FREQ=DAILY' })
    const child = createTestTask({ id: 'child', parentTaskId: task.id })
    const reminder = createTestReminder({ taskId: task.id })
    const { server, bound } = await synced(createTestPayload({ tasks: [task, child], reminders: [reminder] }))
    await edit(bound, payload => toggleTaskCompletion(payload, task.id))
    server.intercept = method => method === 'POST' ? 'lose-response' : undefined
    await expect(sync(bound)).rejects.toMatchObject({ code: 'network' })

    const [first] = posts(server)
    expect(first.changes).toEqual({ tasks: [expect.objectContaining({ id: task.id, status: 'COMPLETED' })] })
    expect(first.removed).toEqual({})
    expect(first.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    const next = { ...task, id: 'generated', dueAt: 86401000 }
    const cloned = { ...reminder, id: 'cloned', taskId: next.id }
    server.write({ changes: {
      tasks: [{ ...child, status: 'COMPLETED', completedAt: first.changes.tasks[0].completedAt }, next],
      reminders: [cloned],
    } })
    server.intercept = undefined
    const result = await sync(bound)

    expect(posts(server)).toEqual([first, first])
    expect(result.payload.tasks).toContainEqual(next)
    expect(result.payload.tasks.find(row => row.id === child.id)?.status).toBe('COMPLETED')
    expect(result.payload.reminders).toEqual(expect.arrayContaining([reminder, cloned]))
    expect(result.metadata.pending).toBe(false)
  })

  it('asks only for changes and applies upserts and removals', async () => {
    const task = createTestTask()
    const { server, bound } = await synced(createTestPayload({
      tasks: [task], reminders: [createTestReminder({ taskId: task.id })],
    }))
    server.write({
      changes: { tasks: [{ ...task, title: 'From Android' }] }, removed: { reminders: ['reminder-1'] },
    })

    const result = await sync(bound)

    expect(server.requests.map(request => request.url)).toEqual(['/api/workspace?since=1'])
    expect(result.payload.tasks[0].title).toBe('From Android')
    expect(result.payload.reminders).toEqual([])
    expect(result.metadata.pending).toBe(false)
  })

  it('rebases field differences after a conflict and sends a new mutation', async () => {
    const task = createTestTask()
    const { server, bound } = await synced(createTestPayload({ tasks: [task] }))
    await edit(bound, payload => ({ ...payload, tasks: [{ ...task, priority: 'P1', updatedAt: 5 }] }))
    let raced = false
    server.intercept = method => {
      if (method === 'POST' && !raced) {
        raced = true
        server.write({ changes: { tasks: [{ ...task, title: 'Concurrent', updatedAt: 9 }] } })
      }
      return undefined
    }

    const result = await sync(bound)

    const [first, second] = posts(server)
    expect(second.mutationId).not.toBe(first.mutationId)
    expect(second.baseRevision).toBe(2)
    expect(second.changes.tasks[0]).toMatchObject({ title: 'Concurrent', priority: 'P1', updatedAt: 9 })
    expect(result.payload.tasks[0]).toMatchObject({ title: 'Concurrent', priority: 'P1' })
    expect(result.metadata.pending).toBe(false)
  })

  it('retries an unconfirmed write with the same request, then sends later edits', async () => {
    const { server, bound } = await synced(createTestPayload({ tasks: [createTestTask()] }))
    await edit(bound, retitle('First'))
    server.intercept = method => method === 'POST' ? 'lose-response' : undefined
    await expect(sync(bound)).rejects.toMatchObject({ code: 'network', retry: true })
    await edit(bound, retitle('Second'))
    server.intercept = undefined
    const lost = server.requests.at(-1)!.body
    server.requests.length = 0

    const result = await sync(bound)

    expect(server.requests[0]).toMatchObject({ method: 'POST', body: lost })
    expect(posts(server)[1].changes.tasks[0].title).toBe('Second')
    expect(server.payload.tasks[0].title).toBe('Second')
    expect(result.metadata.pending).toBe(false)
  })

  it('keeps an edit made while the previous one was uploading', async () => {
    const { server, bound } = await synced(createTestPayload({ tasks: [createTestTask()] }))
    await edit(bound, retitle('First'))
    const original = vi.mocked(fetch).getMockImplementation()!
    let edited = false
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await original(url, init)
      if (init?.method === 'POST' && !edited) {
        edited = true
        await edit(bound, retitle('Typed during upload'))
      }
      return response
    })

    const result = await sync(bound)

    expect(result.payload.tasks[0].title).toBe('Typed during upload')
    expect(server.payload.tasks[0].title).toBe('Typed during upload')
  })

  it('keeps unsent edits when the server asks for a full reload', async () => {
    const kept = createTestTask({ id: 'kept' })
    const { server, bound } = await synced(createTestPayload({ tasks: [kept, createTestTask({ id: 'pruned' })] }))
    await edit(bound, payload => ({ ...payload, tasks: payload.tasks.map(task =>
      task.id === 'kept' ? { ...task, title: 'Offline edit', updatedAt: 4 } : task) }))
    server.write({ removed: { tasks: ['pruned'] } })
    server.floor = server.revision

    const result = await sync(bound)

    expect(result.payload.tasks.map(task => task.title)).toEqual(['Offline edit'])
    expect(server.payload.tasks.map(task => task.title)).toEqual(['Offline edit'])
  })

  it('drops a mutation the server rejects without losing the edit', async () => {
    const { server, bound } = await synced(createTestPayload({ tasks: [createTestTask()] }))
    await edit(bound, retitle('Too large'))
    server.intercept = method => method === 'POST'
      ? Response.json({ error: 'workspace_too_large' }, { status: 413 }) : undefined

    await expect(sync(bound)).rejects.toMatchObject({ code: 'workspace_too_large', retry: false })

    expect((await db.readSyncState(bound)).mutation).toBeNull()
    expect((await db.readSnapshot()).payload.tasks[0].title).toBe('Too large')
  })

  it('keeps the unconfirmed mutation when the session expired', async () => {
    const { server, bound } = await synced(createTestPayload({ tasks: [createTestTask()] }))
    await edit(bound, retitle('Signed out edit'))
    server.intercept = method => method === 'POST'
      ? Response.json({ error: 'request_failed' }, { status: 401 }) : undefined

    await expect(sync(bound)).rejects.toMatchObject({ code: 'signed_out' })

    expect((await db.readSyncState(bound)).mutation).not.toBeNull()
  })

  it.each([
    ['a missing revision', { reset: false, payload: createTestPayload(), removed: {} }, 'workspace revision'],
    ['a malformed workspace', { revision: 2, reset: true, payload: [], removed: {} }, 'expected a JSON object'],
    ['a newer schema', { revision: 2, reset: true, payload: createTestPayload({ schemaVersion: 2 }), removed: {} }, 'newer app version'],
    ['an unknown collection', { revision: 2, reset: false, payload: createTestPayload(), removed: { other: [] } }, 'removed items'],
  ])('rejects %s without changing the cache', async (_name, body, message) => {
    const { server, bound } = await synced(createTestPayload({ tasks: [createTestTask()] }))
    server.intercept = () => Response.json(body)
    fake.writes.length = 0

    await expect(sync(bound)).rejects.toThrow(message)

    expect(fake.writes).toEqual([])
  })

  it('never touches the server for a different account', async () => {
    const server = createServer()

    await expect(syncWorkspace({ ...session, accountId: 'other' }, binding, new AbortController().signal))
      .rejects.toMatchObject({ code: 'account_mismatch' })

    expect(server.requests).toEqual([])
  })

  it('leaves the cache alone if the pass is aborted during a request', async () => {
    const { server, bound } = await synced(createTestPayload({ tasks: [createTestTask()] }))
    server.write({ changes: { tasks: [createTestTask({ title: 'Late' })] } })
    const controller = new AbortController()
    server.intercept = () => { controller.abort(); return undefined }

    await expect(sync(bound, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })

    expect((await db.readSnapshot()).payload.tasks[0].title).toBe('Task')
  })
})
