import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceSync } from './workspaceSync'
import { db } from './db'
import * as drive from './syncService'
import { createTestPayload, createTestTask } from './testSyncBuilders'

const session = { accountId: 'one', name: null, email: null }
const binding = { ...session, boundAt: 10, initialSyncCompleted: true }
const snapshot = {
  payload: createTestPayload({ tasks: [createTestTask()] }),
  metadata: { binding, mutationGeneration: 1, uploadedGeneration: 1 },
}
const synced = { ...snapshot, repairedCount: 0, removedDuplicateCount: 0 }
const pending = { ...synced, metadata: { ...snapshot.metadata, mutationGeneration: 2 } }
let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { hash: '#/today' },
    setInterval, clearInterval,
    localStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
  }))
  vi.stubGlobal('document', new EventTarget())
  vi.spyOn(db, 'readSnapshot').mockResolvedValue(snapshot)
  vi.spyOn(db, 'clearWorkspace').mockResolvedValue()
  vi.spyOn(db, 'clearSyncedWorkspace').mockResolvedValue()
  vi.spyOn(drive, 'getSession').mockResolvedValue(session)
  vi.spyOn(drive, 'syncWorkspace').mockResolvedValue(synced)
  vi.spyOn(drive, 'disconnect').mockResolvedValue()
})

afterEach(() => {
  stop?.()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function open() {
  const controller = new WorkspaceSync()
  stop = controller.start(vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  return controller
}

describe('workspace lifecycle', () => {
  it('keeps the bound workspace editable offline and syncs immediately on reconnect', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const controller = await open()
    vi.spyOn(db, 'commitSnapshot').mockResolvedValue(pending)
    await controller.save(pending.payload)
    expect(drive.getSession).not.toHaveBeenCalled()
    expect(controller.getSnapshot().snapshot?.metadata).toEqual(pending.metadata)
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(drive.syncWorkspace).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot().lastCloudSyncAt).not.toBeNull()
  })

  it('keeps the account connected and schedules the new edit if sign-out raced a save', async () => {
    const controller = await open()
    vi.mocked(drive.syncWorkspace).mockResolvedValueOnce(pending)
    await controller.request('disconnect')
    expect(drive.disconnect).not.toHaveBeenCalled()
    expect(db.clearSyncedWorkspace).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(drive.syncWorkspace).toHaveBeenCalledTimes(3)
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
    expect(drive.syncWorkspace).toHaveBeenLastCalledWith(session, null, expect.any(AbortSignal), undefined)
    expect(controller.payload).toEqual(snapshot.payload)
  })

  it('rejects a stale discard confirmation if the account has changed again', async () => {
    vi.mocked(drive.getSession).mockResolvedValueOnce({ ...session, accountId: 'two' })
    vi.mocked(drive.syncWorkspace).mockRejectedValueOnce(new drive.SyncError('Mismatch', 'account_mismatch'))
    const controller = await open()
    await controller.request('discard')
    expect(db.clearWorkspace).not.toHaveBeenCalled()
    expect(controller.payload).toEqual(snapshot.payload)
  })

  it('ignores a late response after another tab signs out', async () => {
    let resolve!: (result: typeof synced) => void
    const promise = new Promise<typeof synced>(done => { resolve = done })
    vi.mocked(drive.syncWorkspace).mockReturnValueOnce(promise)
    const controller = await open()
    const signal = vi.mocked(drive.syncWorkspace).mock.calls[0][2]
    vi.mocked(drive.getSession).mockResolvedValue(null)
    vi.mocked(db.readSnapshot).mockResolvedValue({
      payload: createTestPayload(), metadata: { binding: null, mutationGeneration: 0, uploadedGeneration: 0 },
    })
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'emberlist.accountEvent' }))
    resolve(synced)
    await vi.advanceTimersByTimeAsync(0)
    expect(signal.aborted).toBe(true)
    expect(controller.payload?.tasks).toEqual([])
    expect(controller.getSnapshot().lastCloudSyncAt).toBeNull()
  })
})
