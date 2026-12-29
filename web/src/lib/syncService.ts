import { db, WorkspaceBindingChangedError, sameBinding, type AccountBinding, type PendingMutation, type WorkspaceDelta } from './db'
import { COLLECTIONS, hasContent, type Collection } from './rebase'
import { assertSupportedSyncPayload, ensureSyncPayload, normalizeImportedPayload } from './syncPayload'

export type CloudSession = Pick<AccountBinding, 'accountId' | 'name' | 'email'>
type ResponseBody = Record<string, unknown>
const endpoint = '/api/workspace'
const maxConflicts = 3
const maxMutationsPerPass = 8

export class SyncError extends Error {
  readonly code: string
  readonly retry: boolean

  constructor(message: string, code = 'invalid_response', retry = false) {
    super(message)
    this.code = code
    this.retry = retry
  }
}

function errorCode(status: number, body: ResponseBody | null) {
  if (body?.error === 'account_mismatch') return 'account_mismatch'
  if (status === 401) return 'signed_out'
  if (status === 403) return 'access_denied'
  return typeof body?.error === 'string' ? body.error : 'request_failed'
}

function errorMessage(code: string, status: number, body: ResponseBody | null) {
  if (typeof body?.message === 'string') return body.message
  if (code === 'signed_out') return 'Sign in again to sync your changes.'
  if (code === 'access_denied') return 'This Google account does not have access to this Emberlist workspace.'
  if (status === 413) return 'This workspace is too large to sync. Your changes remain saved in this browser.'
  return `Workspace sync failed (${status}). Your changes remain saved in this browser.`
}

async function request(url: string, signal: AbortSignal, init: RequestInit = {}): Promise<ResponseBody> {
  const timeout = AbortSignal.timeout(45_000)
  let response: Response
  let body: ResponseBody | null
  try {
    response = await fetch(url, {
      ...init, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, timeout]),
    })
    body = await response.json().catch(error => {
      if (timeout.aborted || error instanceof TypeError) throw error
      return null
    })
  } catch {
    signal.throwIfAborted()
    throw new SyncError(timeout.aborted ? 'Sync timed out.' : 'Network unavailable. Changes are saved locally.', 'network', true)
  }
  signal.throwIfAborted()
  if (!response.ok) {
    const code = errorCode(response.status, body)
    const retry = response.status >= 500 || [408, 429].includes(response.status) || code === 'revision_conflict'
    throw new SyncError(errorMessage(code, response.status, body), code, retry)
  }
  if (!body || typeof body !== 'object') throw new SyncError('The server returned an unreadable response.')
  return body
}

export function buildBackendAuthStartUrl(returnTo: string): string {
  return `/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`
}

export function beginLogin() {
  const { pathname, search, hash } = window.location
  window.location.assign(buildBackendAuthStartUrl(pathname + search + (hash || '#/today')))
}

const signInErrors: Record<string, string> = {
  owner_required: 'That Google account does not own this Emberlist workspace. Sign in with the owner account.',
  access_denied: 'Google sign-in was cancelled.',
  state_mismatch: 'The sign-in attempt expired. Try again.',
}

/** Removes the sign-in result from the address and returns the failure to show, if any. */
export function consumeLoginMarker(): string | null {
  const [path, query] = window.location.hash.split('?')
  const params = new URLSearchParams(query)
  const failure = params.get('syncError')
  if (failure === null && params.get('googleAuth') !== 'connected') return null
  params.delete('googleAuth')
  params.delete('syncError')
  window.history.replaceState(null, '', path + (params.size ? '?' + params : ''))
  if (failure === null) return null
  return Object.hasOwn(signInErrors, failure) ? signInErrors[failure] : 'Google sign-in did not finish. Try again.'
}

export async function getSession(signal: AbortSignal): Promise<CloudSession | null> {
  const body = await request('/api/auth/session', signal)
  if (body.authenticated === false) return null
  const session = body.session as Partial<CloudSession> | null
  if (body.authenticated !== true || !session || typeof session.accountId !== 'string' || !session.accountId) {
    throw new SyncError('Google sign-in could not be verified.')
  }
  return {
    accountId: session.accountId,
    email: typeof session.email === 'string' ? session.email : null,
    name: typeof session.name === 'string' ? session.name : null,
  }
}

export async function disconnect(signal: AbortSignal) {
  const result = await request('/api/auth/google/logout', signal, { method: 'POST' })
  if (result.ok !== true) throw new SyncError('Sign-out could not be confirmed.')
}

function parseDelta(body: ResponseBody): WorkspaceDelta {
  const { revision, reset, removed } = body
  if (!Number.isSafeInteger(revision) || (revision as number) < 0 || typeof reset !== 'boolean' ||
      !removed || typeof removed !== 'object' || Array.isArray(removed)) {
    throw new SyncError('The server did not confirm the workspace revision.')
  }
  for (const [name, ids] of Object.entries(removed)) {
    if (!COLLECTIONS.includes(name as Collection) || !Array.isArray(ids) || ids.some(id => typeof id !== 'string')) {
      throw new SyncError('The server returned an unreadable list of removed items.')
    }
  }
  const payload = assertSupportedSyncPayload(ensureSyncPayload(body.payload, 'Cloud workspace'), 'Cloud workspace')
  return { revision: revision as number, reset, payload, removed }
}

async function readRemote(accountId: string, since: number | null, signal: AbortSignal) {
  return parseDelta(await request(since === null ? endpoint : `${endpoint}?since=${since}`, signal, {
    headers: { 'x-emberlist-account-id': accountId },
  }))
}

async function sendMutation(accountId: string, mutation: PendingMutation, signal: AbortSignal) {
  return parseDelta(await request(endpoint, signal, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-emberlist-account-id': accountId },
    body: mutation.body,
  }))
}

// Imports initialize a fresh workspace. A racing edit must cause a conflict,
// never turn an import into a replacement of another device's changes.
export async function seedFromBackup(input: unknown, accountId: string) {
  const payload = normalizeImportedPayload(input, 'Backup')
  if (!hasContent(payload)) throw new Error('This backup is empty.')
  const { metadata } = await db.readSnapshot()
  if (metadata.binding?.accountId !== accountId || metadata.revision !== 0 || metadata.pending) {
    throw new Error('Import requires a new, empty workspace with no pending changes.')
  }
  const mutationId = crypto.randomUUID()
  const changes = Object.fromEntries(COLLECTIONS.map(name => [name, payload[name]]))
  const body = JSON.stringify({ baseRevision: 0, mutationId, changes, removed: {} })
  return sendMutation(accountId, { baseRevision: 0, mutationId, body }, new AbortController().signal)
}

// The server will never accept this body, so keeping it would block every later edit.
function rejected(error: SyncError) {
  return !error.retry && !['signed_out', 'account_mismatch', 'access_denied', 'invalid_response'].includes(error.code)
}

/**
 * One pass for a fixed account: replay any unconfirmed mutation, pull, then push local edits.
 * A revision conflict pulls again, rebases and sends a new mutation.
 */
export async function syncWorkspace(session: CloudSession, expected: AccountBinding | null, signal: AbortSignal) {
  if (expected && expected.accountId !== session.accountId) {
    throw new SyncError('A different Google account owns this browser cache.', 'account_mismatch')
  }
  const binding = (await db.readSnapshot()).metadata.binding
  signal.throwIfAborted()
  // Another tab may have bound a previously empty cache; any other change is a different workspace.
  if (binding?.accountId !== (expected ?? binding)?.accountId || (expected && !sameBinding(expected, binding))) {
    throw new WorkspaceBindingChangedError()
  }
  if (binding && binding.accountId !== session.accountId) {
    throw new SyncError('A different Google account owns this browser cache.', 'account_mismatch')
  }

  const bind = binding ?? { ...session, boundAt: Date.now(), initialSyncCompleted: true }
  let current = binding
  let repairedCount = 0
  let removedDuplicateCount = 0
  let backedUp = false
  let conflicts = 0
  let sends = 0
  let pulled = false

  const apply = async (delta: WorkspaceDelta, acknowledged?: PendingMutation) => {
    signal.throwIfAborted()
    const applied = await db.applyRemote(current, delta, { bind, acknowledged })
    signal.throwIfAborted()
    current = bind
    pulled = true
    repairedCount += applied.repairedCount
    removedDuplicateCount += applied.removedDuplicateCount
    backedUp ||= applied.backedUp
  }

  for (;;) {
    const { revision, mutation } = await db.readSyncState(current)
    signal.throwIfAborted()
    if (mutation && sends < maxMutationsPerPass) {
      sends++
      try {
        await apply(await sendMutation(session.accountId, mutation, signal), mutation)
      } catch (error) {
        if (!(error instanceof SyncError)) throw error
        const conflict = error.code === 'revision_conflict' || error.code === 'mutation_id_reused'
        if (conflict || rejected(error)) await db.discardMutation(mutation.mutationId)
        if (!conflict || ++conflicts >= maxConflicts) throw error
        pulled = false
      }
      continue
    }
    if (!pulled) {
      await apply(await readRemote(session.accountId, revision, signal))
      continue
    }
    const next = await db.prepareMutation(current)
    signal.throwIfAborted()
    if (next.mutation && sends < maxMutationsPerPass) continue
    return { ...next.snapshot, repairedCount, removedDuplicateCount, backedUp }
  }
}
