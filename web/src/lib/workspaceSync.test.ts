import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceSync, type SyncNotice } from './workspaceSync'
import { db } from './db'
import * as cloud from './syncService'
import { createTestPayload, createTestTask } from './testSyncBuilders'

const session = { accountId: 'one', name: null, email: null }
const binding = { ...session, boundAt: 10, initialSyncCompleted: true }
const snapshot = {
  payload: createTestPayload({ tasks: [createTestTask()] }),
  metadata: { binding, revision: 1, pending: false },
}
const synced = { ...snapshot, repairedCount: 0, removedDuplicateCount: 0, backedUp: false }
const pending = { ...synced, metadata: { ...snapshot.metadata, pending: true } }
const pendingCommit = {
  snapshot: { payload: snapshot.payload, metadata: pending.metadata },
  before: snapshot.payload, after: snapshot.payload,
}
let stop: () => void
let notify: ReturnType<typeof vi.fn<(notice: SyncNotice) => void>>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { hash: '#/today' },
    setInterval, clearInterval,
    localStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
  }))
  vi.stubGlobal('document', new EventTarget())
  notify = vi.fn<(notice: SyncNotice) => void>()
  vi.spyOn(db, 'readSnapshot').mockResolvedValue(snapshot)
  vi.spyOn(db, 'clearWorkspace').mockResolvedValue()
  vi.spyOn(db, 'clearSyncedWorkspace').mockResolvedValue()
  vi.spyOn(cloud, 'getSession').mockResolvedValue(session)
  vi.spyOn(cloud, 'syncWorkspace').mockResolvedValue(synced)
  vi.spyOn(cloud, 'disconnect').mockResolvedValue()
  vi.spyOn(cloud, 'beginLogin').mockImplementation(() => {})
})

afterEach(() => {
  stop?.()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function open() {
  const controller = new WorkspaceSync()
  stop = controller.start(notify)
  await vi.advanceTimersByTimeAsync(0)
  return controller
}

describe('workspace lifecycle', () => {
  it('keeps the bound workspace editable offline and syncs immediately on reconnect', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const controller = await open()
    vi.spyOn(db, 'commit').mockResolvedValue(pendingCommit)
    await controller.save(snapshot.payload)
    expect(cloud.getSession).not.toHaveBeenCalled()
    expect(controller.getSnapshot().snapshot?.metadata).toEqual(pending.metadata)
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(cloud.syncWorkspace).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot().lastCloudSyncAt).not.toBeNull()
  })

  it('polls while visible without flashing activity or replacing unchanged data', async () => {
    const controller = await open()
    const before = controller.getSnapshot()
    const busy: boolean[] = []
    controller.subscribe(() => busy.push(controller.getSnapshot().isSyncing))
    notify.mockClear()
    vi.mocked(cloud.syncWorkspace).mockResolvedValue({
      ...synced, payload: structuredClone(snapshot.payload),
    })

    await vi.advanceTimersByTimeAsync(10_000)

    expect(cloud.syncWorkspace).toHaveBeenCalledTimes(3)
    expect(busy).not.toContain(true)
    expect(controller.payload).toBe(before.snapshot?.payload)
    expect(notify).not.toHaveBeenCalled()
  })

  it('stops polling while hidden and refreshes on return', async () => {
    await open()
    Object.assign(document, { hidden: true })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(cloud.syncWorkspace).toHaveBeenCalledTimes(1)

    Object.assign(document, { hidden: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(cloud.syncWorkspace).toHaveBeenCalledTimes(2)
  })

  it('does not lose a sign-out requested during a background refresh', async () => {
    let resolve!: (result: typeof synced) => void
    vi.mocked(cloud.syncWorkspace).mockReturnValueOnce(new Promise(done => { resolve = done }))
    const controller = await open()
    const signOut = controller.request('disconnect')
    resolve(synced)
    await signOut

    expect(cloud.disconnect).toHaveBeenCalledOnce()
    expect(db.clearSyncedWorkspace).toHaveBeenCalledWith(binding)
  })

  it('keeps the account connected and schedules the new edit if sign-out raced a save', async () => {
    const controller = await open()
    vi.mocked(cloud.syncWorkspace).mockResolvedValueOnce(pending)
    await controller.request('disconnect')
    expect(cloud.disconnect).not.toHaveBeenCalled()
    expect(db.clearSyncedWorkspace).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(cloud.syncWorkspace).toHaveBeenCalledTimes(3)
  })

  it('keeps the cache if a later edit prevented the final sign-out clear', async () => {
    const controller = await open()
    vi.mocked(db.clearSyncedWorkspace).mockRejectedValueOnce(new Error('Sync your local changes'))
    await controller.request('disconnect')
    expect(controller.getSnapshot().session).toBeNull()
    expect(controller.getSnapshot().lastSyncError).toBe('Sync your local changes')
    expect(controller.payload).toEqual(snapshot.payload)
  })

  it('can connect again after signing out without reloading the page', async () => {
    const controller = await open()
    await controller.request('disconnect')
    expect(db.clearSyncedWorkspace).toHaveBeenCalledWith(binding)
    expect(controller.payload?.tasks).toEqual([])
    await controller.request('connect')
    expect(cloud.syncWorkspace).toHaveBeenLastCalledWith(session, null, expect.any(AbortSignal))
    expect(controller.payload).toEqual(snapshot.payload)
  })

  it('offers a different account after the server refuses this one', async () => {
    vi.mocked(cloud.syncWorkspace).mockRejectedValueOnce(new cloud.SyncError('Not the owner', 'access_denied'))
    const controller = await open()
    expect(controller.getSnapshot().accessDenied).toBe(true)

    await controller.request('connect')

    expect(cloud.disconnect).toHaveBeenCalledOnce()
    expect(cloud.beginLogin).toHaveBeenCalledOnce()
  })

  it('rejects a stale discard confirmation if the account has changed again', async () => {
    vi.mocked(cloud.getSession).mockResolvedValueOnce({ ...session, accountId: 'two' })
    vi.mocked(cloud.syncWorkspace).mockRejectedValueOnce(new cloud.SyncError('Mismatch', 'account_mismatch'))
    const controller = await open()
    await controller.request('discard')
    expect(db.clearWorkspace).not.toHaveBeenCalled()
    expect(controller.payload).toEqual(snapshot.payload)
  })

  it('shows changes committed by another tab', async () => {
    const controller = await open()
    const payload = createTestPayload({ tasks: [createTestTask({ title: 'Other tab' })] })
    vi.mocked(db.readSnapshot).mockResolvedValue({ payload, metadata: snapshot.metadata })

    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'emberlist.workspaceEvent' }))
    await vi.advanceTimersByTimeAsync(0)

    expect(controller.payload?.tasks[0].title).toBe('Other tab')
  })

  it('ignores a late response after another tab signs out', async () => {
    let resolve!: (result: typeof synced) => void
    const promise = new Promise<typeof synced>(done => { resolve = done })
    vi.mocked(cloud.syncWorkspace).mockReturnValueOnce(promise)
    const controller = await open()
    const signal = vi.mocked(cloud.syncWorkspace).mock.calls[0][2]
    vi.mocked(cloud.getSession).mockResolvedValue(null)
    vi.mocked(db.readSnapshot).mockResolvedValue({
      payload: createTestPayload(), metadata: { binding: null, revision: null, pending: false },
    })
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'emberlist.accountEvent' }))
    resolve(synced)
    await vi.advanceTimersByTimeAsync(0)
    expect(signal.aborted).toBe(true)
    expect(controller.payload?.tasks).toEqual([])
    expect(controller.getSnapshot().lastCloudSyncAt).toBeNull()
  })
})
