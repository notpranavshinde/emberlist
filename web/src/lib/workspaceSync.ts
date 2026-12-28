import type { SyncPayload } from '../types/sync'
import { SyncQueue, type SyncTrigger } from './autoSync'
import { db, WorkspaceBindingChangedError, type WorkspaceSnapshot } from './db'
import {
  beginLogin, consumeLoginMarker, disconnect, getSession, syncWorkspace,
  SyncError, type CloudSession,
} from './syncService'
import { assertSupportedSyncPayload, createEmptySyncPayload } from './syncPayload'
import { repairRecurringTasks } from './workspace'
import { getStoredItem, removeStoredItem, setStoredItem } from './webStorage'

type State = {
  bootState: 'loading' | 'ready' | 'error'
  bootError: string | null
  snapshot: WorkspaceSnapshot | null
  session: CloudSession | null
  isSyncing: boolean
  isOnline: boolean
  lastCloudSyncAt: number | null
  lastSyncError: string | null
  invalidFile?: SyncError['invalidFile']
}

export type SyncNotice =
  | { type: 'clear' }
  | { type: 'maintenance', repairedCount: number, removedDuplicateCount: number }
  | { type: 'success' | 'error', message: string, invalidFile?: SyncError['invalidFile'] }
  | { type: 'analytics', automatic: boolean, failure?: string }

const lastSyncKey = 'emberlist.lastCloudSyncAt'
const accountEvent = 'emberlist.accountEvent'

function pending({ metadata }: WorkspaceSnapshot) {
  return metadata.mutationGeneration !== metadata.uploadedGeneration
}

function hasContent({ payload }: WorkspaceSnapshot) {
  return !!(payload.tasks.length || payload.projects.length || payload.sections.length ||
    payload.reminders.length || payload.locations.length)
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Workspace sync failed.'
}

export class WorkspaceSync {
  private state: State = {
    bootState: 'loading', bootError: null, snapshot: null, session: null, isSyncing: false,
    isOnline: navigator.onLine, lastCloudSyncAt: null, lastSyncError: null,
  }
  private listeners = new Set<() => void>()
  private notify: (notice: SyncNotice) => void = () => {}
  private queue = new SyncQueue((trigger, signal) => this.run(trigger, signal))
  private epoch = 0

  getSnapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  start(notify: (notice: SyncNotice) => void) {
    this.notify = notify
    consumeLoginMarker()
    for (const key of ['emberlist.autoSyncEnabled', 'emberlist.syncMode', 'emberlist.cloudSession']) {
      removeStoredItem(key)
    }
    const controller = new AbortController()
    const options = { signal: controller.signal }
    window.addEventListener('storage', event => {
      if (event.key !== accountEvent) return
      this.invalidate()
      this.notify({ type: 'clear' })
      void this.load()
    }, options)
    window.addEventListener('online', () => {
      if (this.state.isOnline) return
      this.update({ isOnline: true })
      if (this.state.snapshot) void this.queue.request()
    }, options)
    window.addEventListener('offline', () => {
      this.update({ isOnline: false })
    }, options)
    const foreground = () => {
      if (this.state.snapshot && this.state.isOnline && !document.hidden) this.queue.foreground()
    }
    window.addEventListener('focus', foreground, options)
    document.addEventListener('visibilitychange', foreground, options)
    const poll = window.setInterval(foreground, 300_000)
    void this.load()
    return () => {
      this.epoch++
      this.queue.stop()
      controller.abort()
      window.clearInterval(poll)
    }
  }

  async load(reset = false) {
    const epoch = ++this.epoch
    this.queue.stop()
    this.update({ bootState: 'loading', bootError: null, isSyncing: false })
    try {
      if (reset) {
        await db.reset()
        this.clearAccount()
      }
      let snapshot = await db.readSnapshot()
      if (epoch !== this.epoch) return
      const repaired = repairRecurringTasks(assertSupportedSyncPayload(snapshot.payload, 'Local workspace'))
      if (repaired.repairedCount || repaired.removedDuplicateCount) {
        snapshot = await db.commitSnapshot(repaired.payload, { dirty: true, expectedBinding: snapshot.metadata.binding })
        if (epoch !== this.epoch) return
        this.notify({ type: 'maintenance', ...repaired })
      }
      const lastCloudSyncAt = snapshot.metadata.binding ? Number(getStoredItem(lastSyncKey)) || null : null
      this.update({ snapshot, lastCloudSyncAt, bootState: 'ready' })
      if (this.state.isOnline) void this.queue.request()
    } catch (error) {
      if (epoch === this.epoch) this.update({ bootState: 'error', bootError: message(error) })
    }
  }

  get payload() {
    return this.state.snapshot?.payload ?? null
  }

  async save(payload: SyncPayload) {
    const epoch = this.epoch
    const binding = this.state.snapshot?.metadata.binding
    if (!binding) throw new WorkspaceBindingChangedError()
    try {
      const snapshot = await db.commitSnapshot(payload, { expectedBinding: binding, dirty: true })
      if (epoch !== this.epoch) return
      this.update({ snapshot })
      if (pending(snapshot) && this.state.isOnline) this.queue.edit()
    } catch (error) {
      this.notify({ type: 'error', message: message(error) })
      throw error
    }
  }

  request(trigger: SyncTrigger) {
    if (!this.state.isOnline) {
      this.notify({ type: 'error', message: 'Connect to the internet to sync. Your changes are saved locally.' })
      return
    }
    return this.queue.request(trigger)
  }

  private invalidate() {
    this.epoch++
    this.queue.stop()
    this.resetState()
  }

  private resetState() {
    this.update({ snapshot: null, session: null, lastSyncError: null, invalidFile: undefined, lastCloudSyncAt: null })
  }

  private clearAccount() {
    this.epoch++
    this.resetState()
    this.update({ snapshot: {
      payload: createEmptySyncPayload(),
      metadata: { binding: null, uploadedGeneration: 0, mutationGeneration: 0 },
    } })
    removeStoredItem(lastSyncKey)
    this.notify({ type: 'clear' })
    setStoredItem(accountEvent, crypto.randomUUID())
  }

  private async run(trigger: SyncTrigger, signal: AbortSignal): Promise<'clean' | 'pending' | 'retry' | 'paused'> {
    let snapshot = this.state.snapshot
    if (!snapshot || !this.state.isOnline) return 'paused'
    const automatic = trigger === 'automatic'
    const replace = trigger === 'replace' ? this.state.invalidFile : undefined
    if (trigger === 'replace' && !replace) return 'paused'
    this.update({ isSyncing: true, invalidFile: undefined, lastSyncError: null })
    try {
      if (trigger === 'reconnect') {
        await disconnect(signal)
        this.update({ session: null })
        beginLogin()
        return 'paused'
      }
      const previousSession = this.state.session
      const session = trigger === 'discard' ? await getSession(signal) : previousSession ?? await getSession(signal)
      signal.throwIfAborted()
      if (!session) {
        if (trigger === 'connect' || trigger === 'manual') beginLogin()
        else if (snapshot.metadata.binding) throw new SyncError('Sign in again to sync your changes.', 'signed_out')
        return 'paused'
      }
      this.update({ session })
      if (trigger === 'discard') {
        if (!snapshot.metadata.binding || previousSession?.accountId !== session.accountId ||
            snapshot.metadata.binding.accountId === session.accountId) {
          throw new SyncError('The Google account changed. Your cache was kept. Check the account and try again.')
        }
        await db.clearWorkspace(snapshot.metadata.binding)
        signal.throwIfAborted()
        this.clearAccount()
        snapshot = await db.readSnapshot()
        signal.throwIfAborted()
        this.update({ snapshot, session })
      }
      const result = await syncWorkspace(session, snapshot.metadata.binding, signal, replace)
      signal.throwIfAborted()
      const lastCloudSyncAt = Date.now()
      this.update({ snapshot: result, lastCloudSyncAt })
      setStoredItem(lastSyncKey, String(lastCloudSyncAt))
      if (trigger === 'disconnect') {
        if (pending(result) || !result.metadata.binding) {
          this.notify({ type: 'error', message: 'New edits arrived during sign-out. Syncing them now. Please sign out again.' })
          return 'pending'
        }
        await disconnect(signal)
        this.update({ session: null })
        await db.clearSyncedWorkspace(result.metadata.binding)
        signal.throwIfAborted()
        this.clearAccount()
        this.notify({ type: 'analytics', automatic })
        this.notify({ type: 'success', message: 'Signed out. Your Google Drive workspace was preserved.' })
        return 'paused'
      }
      this.notify({ type: 'analytics', automatic })
      if (result.repairedCount || result.removedDuplicateCount) this.notify({ type: 'maintenance', ...result })
      else if (!automatic) this.notify({ type: 'success', message: pending(result)
        ? 'New edits are saved here and queued for sync.' : 'Google Drive is up to date.' })
      return pending(result) ? 'pending' : 'clean'
    } catch (error) {
      if (signal.aborted) return 'paused'
      const failure = message(error)
      const invalidFile = error instanceof SyncError && hasContent(snapshot) ? error.invalidFile : undefined
      if (error instanceof SyncError && error.code === 'signed_out') this.update({ session: null })
      if (error instanceof SyncError && error.code === 'account_mismatch' &&
          (!snapshot.metadata.binding || this.state.session?.accountId === snapshot.metadata.binding.accountId)) {
        // Another tab changed the cookie. Only the session endpoint can identify its new owner.
        const session = await getSession(signal).catch(() => null)
        if (signal.aborted) return 'paused'
        this.update({ session })
      }
      if (error instanceof WorkspaceBindingChangedError) {
        this.invalidate()
        this.notify({ type: 'clear' })
        void this.load()
        return 'paused'
      }
      this.update({ lastSyncError: failure, invalidFile })
      this.notify({ type: 'analytics', automatic, failure })
      if (!automatic || invalidFile) this.notify({ type: 'error', message: failure, invalidFile })
      return error instanceof SyncError && error.retry ? 'retry' : 'paused'
    } finally {
      if (!signal.aborted) this.update({ isSyncing: false })
    }
  }
}
