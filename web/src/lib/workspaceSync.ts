import type { SyncPayload } from '../types/sync'
import { watchWorkspace } from './workspaceEvents'
import { SyncQueue, type SyncTrigger } from './autoSync'
import { db, sameBinding, WorkspaceBindingChangedError, type WorkspaceSnapshot } from './db'
import {
  beginLogin, consumeLoginMarker, disconnect, getSession, syncWorkspace,
  SyncError, type CloudSession,
} from './syncService'
import { COLLECTIONS, undoTarget } from './rebase'
import { assertSupportedSyncPayload, createEmptySyncPayload } from './syncPayload'
import { repairRecurringTasks } from './workspace'
import { sameEntity } from './workspaceContent'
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
  signInError: string | null
  accessDenied: boolean
}

export type SyncNotice =
  | { type: 'clear' }
  | { type: 'maintenance', repairedCount: number, removedDuplicateCount: number }
  | { type: 'success' | 'error', message: string }
  | { type: 'backup' }
  | { type: 'analytics', automatic: boolean, failure?: string }

export type LocalChange = { before: SyncPayload, after: SyncPayload }

const lastSyncKey = 'emberlist.lastCloudSyncAt'
const accountEvent = 'emberlist.accountEvent'
const workspaceEvent = 'emberlist.workspaceEvent'
const pollMs = 5_000
// Quiet polls only refresh the displayed sync time this often, to avoid needless renders.
const lastSyncRefreshMs = 30_000

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Workspace sync failed.'
}

// Keeps object identity for unchanged rows so polling does not disturb open views.
function stabilize(previous: WorkspaceSnapshot | null, next: WorkspaceSnapshot): WorkspaceSnapshot {
  if (!previous) return next
  let changed = false
  const collections = Object.fromEntries(COLLECTIONS.map(name => {
    const before: { id: string }[] = previous.payload[name]
    const byId = new Map(before.map(row => [row.id, row]))
    const rows = (next.payload[name] as { id: string }[]).map(row => {
      const old = byId.get(row.id)
      return old && sameEntity(old, row) ? old : row
    })
    const same = rows.length === before.length && rows.every((row, index) => row === before[index])
    changed ||= !same
    return [name, same ? before : rows]
  }))
  const payload = changed ? { ...next.payload, ...collections } as SyncPayload : previous.payload
  const { binding, revision, pending } = previous.metadata
  if (!changed && sameBinding(binding, next.metadata.binding) && revision === next.metadata.revision &&
      pending === next.metadata.pending) return previous
  return { payload, metadata: next.metadata }
}

// Serializes sync passes and sign-out across tabs sharing this database.
function withSyncLock<Result>(signal: AbortSignal, run: () => Promise<Result>): Promise<Result> {
  if (!navigator.locks) return run()
  return navigator.locks.request('emberlist.sync', { signal }, run) as Promise<Result>
}

export class WorkspaceSync {
  private state: State = {
    bootState: 'loading', bootError: null, snapshot: null, session: null, isSyncing: false,
    isOnline: navigator.onLine, lastCloudSyncAt: null, lastSyncError: null, signInError: null,
    accessDenied: false,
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
    const keys = Object.keys(patch) as (keyof State)[]
    if (keys.every(key => this.state[key] === patch[key])) return
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  // Shows a committed snapshot and tells other tabs when this one changed the database.
  private adopt(next: WorkspaceSnapshot, broadcast = true) {
    const snapshot = stabilize(this.state.snapshot, next)
    if (snapshot === this.state.snapshot) return
    this.update({ snapshot })
    if (broadcast) setStoredItem(workspaceEvent, crypto.randomUUID())
  }

  start(notify: (notice: SyncNotice) => void) {
    this.notify = notify
    this.update({ signInError: consumeLoginMarker() })
    for (const key of ['emberlist.autoSyncEnabled', 'emberlist.syncMode', 'emberlist.cloudSession']) {
      removeStoredItem(key)
    }
    const controller = new AbortController()
    const options = { signal: controller.signal }
    const events = watchWorkspace(() => {
      const { isOnline, session, snapshot } = this.state
      return isOnline && session?.accountId === snapshot?.metadata.binding?.accountId ? session?.accountId : undefined
    }, () => this.queue.edit())
    const detachEvents = this.subscribe(events.refresh)
    events.refresh()
    window.addEventListener('storage', event => {
      if (event.key === workspaceEvent) void this.refresh()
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
    const visible = (activated: boolean) => {
      if (this.state.snapshot && this.state.isOnline && !document.hidden) this.queue.foreground(activated)
    }
    const activate = () => visible(true)
    window.addEventListener('focus', activate, options)
    window.addEventListener('pageshow', activate, options)
    document.addEventListener('visibilitychange', activate, options)
    const poll = window.setInterval(() => visible(false), pollMs)
    void this.load()
    return () => {
      this.epoch++
      this.queue.stop()
      detachEvents()
      events.close()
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
        snapshot = (await db.commit(repaired.payload, snapshot.payload, snapshot.metadata.binding)).snapshot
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

  // Picks up commits made by another tab.
  private async refresh() {
    const epoch = this.epoch
    if (!this.state.snapshot) return
    try {
      const snapshot = await db.readSnapshot()
      if (epoch !== this.epoch || !this.state.snapshot) return
      const previous = this.state.snapshot.metadata.binding
      if (previous && !sameBinding(previous, snapshot.metadata.binding)) return
      this.adopt(snapshot, false)
    } catch {
      // The next sync pass reads the database again and reports failures.
    }
  }

  get payload() {
    return this.state.snapshot?.payload ?? null
  }

  /** Saves the edit from base, the payload the caller started with, to next. */
  async save(next: SyncPayload, base: SyncPayload | null = this.payload): Promise<LocalChange | undefined> {
    const epoch = this.epoch
    const binding = this.state.snapshot?.metadata.binding
    if (!binding || !base) throw new WorkspaceBindingChangedError()
    try {
      const { snapshot, before, after } = await db.commit(next, base, binding)
      if (epoch !== this.epoch) return
      this.adopt(snapshot)
      if (snapshot.metadata.pending && this.state.isOnline) this.queue.edit()
      return { before, after }
    } catch (error) {
      this.notify({ type: 'error', message: message(error) })
      throw error
    }
  }

  /** Reverses one saved change, keeping later edits to other fields. */
  async undo({ before, after }: LocalChange) {
    await this.save(undoTarget(before, after), after)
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
    this.update({ snapshot: null, session: null, lastSyncError: null, accessDenied: false, lastCloudSyncAt: null })
  }

  private clearAccount() {
    this.epoch++
    this.resetState()
    this.update({ snapshot: {
      payload: createEmptySyncPayload(),
      metadata: { binding: null, revision: null, pending: false },
    } })
    removeStoredItem(lastSyncKey)
    this.notify({ type: 'clear' })
    setStoredItem(accountEvent, crypto.randomUUID())
  }

  private async run(trigger: SyncTrigger, signal: AbortSignal): Promise<'clean' | 'pending' | 'retry' | 'paused'> {
    let snapshot = this.state.snapshot
    if (!snapshot || !this.state.isOnline) return 'paused'
    const automatic = trigger === 'automatic'
    // Background refreshes of a synced workspace stay invisible.
    const quiet = automatic && !!snapshot.metadata.binding && !snapshot.metadata.pending
    if (!quiet) this.update({ isSyncing: true, lastSyncError: null })
    try {
      if (trigger === 'reconnect' || (trigger === 'connect' && this.state.accessDenied)) {
        await disconnect(signal)
        this.update({ session: null, accessDenied: false })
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
      const binding = snapshot.metadata.binding
      return await withSyncLock(signal, async () => {
        const result = await syncWorkspace(session, binding, signal)
        signal.throwIfAborted()
        const { repairedCount, removedDuplicateCount, backedUp, ...synced } = result
        this.adopt(synced)
        const now = Date.now()
        if (!quiet || now - (this.state.lastCloudSyncAt ?? 0) >= lastSyncRefreshMs) {
          this.update({ lastCloudSyncAt: now })
          setStoredItem(lastSyncKey, String(now))
        }
        this.update({ lastSyncError: null, signInError: null, accessDenied: false })
        if (backedUp) this.notify({ type: 'backup' })
        if (trigger === 'disconnect') {
          if (synced.metadata.pending || !synced.metadata.binding) {
            this.notify({ type: 'error', message: 'New edits arrived during sign-out. Syncing them now. Please sign out again.' })
            return 'pending'
          }
          await disconnect(signal)
          this.update({ session: null })
          await db.clearSyncedWorkspace(synced.metadata.binding)
          signal.throwIfAborted()
          this.clearAccount()
          this.notify({ type: 'analytics', automatic })
          this.notify({ type: 'success', message: 'Signed out. Your hosted workspace was preserved.' })
          return 'paused'
        }
        if (!quiet) this.notify({ type: 'analytics', automatic })
        if (repairedCount || removedDuplicateCount) {
          this.notify({ type: 'maintenance', repairedCount, removedDuplicateCount })
        } else if (!automatic) {
          this.notify({ type: 'success', message: synced.metadata.pending
            ? 'New edits are saved here and queued for sync.' : 'Your workspace is up to date.' })
        }
        return synced.metadata.pending ? 'pending' : 'clean'
      })
    } catch (error) {
      if (signal.aborted) return 'paused'
      const failure = message(error)
      const code = error instanceof SyncError ? error.code : null
      if (code === 'signed_out') this.update({ session: null })
      if (code === 'account_mismatch' &&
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
      const repeated = quiet && failure === this.state.lastSyncError
      this.update({ lastSyncError: failure, accessDenied: code === 'access_denied' })
      if (!repeated) this.notify({ type: 'analytics', automatic, failure })
      if (!automatic) this.notify({ type: 'error', message: failure })
      return error instanceof SyncError && error.retry ? 'retry' : 'paused'
    } finally {
      if (!signal.aborted) this.update({ isSyncing: false })
    }
  }
}
