import type { SyncPayload } from '../types/sync'
import { db, sameBinding, WorkspaceBindingChangedError, type AccountBinding } from './db'
import { assertSupportedSyncPayload, ensureSyncPayload } from './syncPayload'
import { reconcileLocalPersistPayload } from './localSync'
import { sameWorkspace } from './workspaceContent'

export type CloudSession = Pick<AccountBinding, 'accountId' | 'name' | 'email'>
type Revision = { fileId: string, etag: string }
type ResponseBody = Record<string, unknown>
const endpoint = '/api/drive/sync-file'

export class SyncError extends Error {
  readonly code: string
  readonly retry: boolean
  readonly invalidFile?: Revision

  constructor(message: string, code = 'invalid_response', retry = false, invalidFile?: Revision) {
    super(message)
    this.code = code
    this.retry = retry
    this.invalidFile = invalidFile
  }
}

function revision(body: ResponseBody): Revision {
  const { fileId, etag } = body
  if (typeof fileId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(fileId) ||
      typeof etag !== 'string' || !/^version:\d+$/.test(etag)) {
    throw new SyncError('Google Drive did not confirm the workspace revision.')
  }
  return { fileId, etag }
}

async function request(url: string, signal: AbortSignal, init: RequestInit = {}): Promise<ResponseBody> {
  const timeout = AbortSignal.timeout(45_000)
  let response: Response
  let body: ResponseBody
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
    throw new SyncError(timeout.aborted ? 'Drive sync timed out.' : 'Network unavailable. Changes are saved locally.', 'network', true)
  }
  signal.throwIfAborted()
  if (!response.ok) {
    const code = response.status === 401 ? 'signed_out' :
      typeof body?.error === 'string' ? body.error : 'request_failed'
    const message = typeof body?.message === 'string' ? body.message :
      code === 'signed_out' ? 'Sign in again to sync your changes.' : `Google Drive request failed (${response.status}).`
    const invalidFile = response.status === 422 && body?.protocol === 2 && code === 'drive_payload_invalid'
      ? revision(body) : undefined
    const retry = response.status >= 500 || [408, 429].includes(response.status) || code === 'revision_conflict'
    throw new SyncError(normalizeCloudSyncErrorMessage(message), code, retry, invalidFile)
  }
  if (!body || typeof body !== 'object') throw new SyncError('The server returned an unreadable response.')
  if (url === endpoint && body.protocol !== 2) {
    throw new SyncError('Reload Emberlist to use a compatible version of Drive sync.')
  }
  return body
}

export function buildBackendAuthStartUrl(returnTo: string): string {
  return `/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`
}

export function normalizeCloudSyncErrorMessage(message: string): string {
  if (message.toLowerCase().includes('drive storage quota has been exceeded')) {
    return 'Google Drive is out of storage. Free up space in that Google account, then try syncing again. Your changes remain saved in this browser.'
  }

  if (message.includes('insufficientPermissions')) {
    return 'Google sign-in finished, but Drive access was not granted. Try again and check the final box that allows Emberlist to access its own configuration data in Google Drive.'
  }

  if (message.includes('popup_failed_to_open')) {
    return 'Google sign-in was blocked by the browser. Allow popups for Emberlist or try again from a browser that permits the Google sign-in window.'
  }

  if (message.includes('popup_closed')) {
    return 'Google sign-in was closed before it finished. Try again and keep the Google window open until you return to Emberlist.'
  }

  return message
}

export function beginLogin() {
  const { pathname, search, hash } = window.location
  window.location.assign(buildBackendAuthStartUrl(pathname + search + (hash || '#/today')))
}

export function consumeLoginMarker() {
  const [path, query] = window.location.hash.split('?')
  const params = new URLSearchParams(query)
  if (params.get('googleAuth') !== 'connected') return
  params.delete('googleAuth')
  window.history.replaceState(null, '', path + (params.size ? '?' + params : ''))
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

async function readRemote(accountId: string, signal: AbortSignal) {
  const body = await request(endpoint, signal, { headers: { 'x-emberlist-account-id': accountId } })
  if (body.payload === null && body.fileId === null && body.etag === null) return null
  return {
    revision: revision(body),
    payload: assertSupportedSyncPayload(ensureSyncPayload(body.payload, 'Google Drive workspace'), 'Google Drive workspace'),
  }
}

async function upload(session: CloudSession, payload: SyncPayload, expected: Revision | null,
                      replace: boolean, signal: AbortSignal) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-emberlist-account-id': session.accountId,
    'x-emberlist-revision': expected?.etag ?? 'missing',
  }
  if (expected) headers['x-emberlist-file-id'] = expected.fileId
  if (replace) headers['x-emberlist-replace-invalid'] = 'true'
  const result = await request(endpoint, signal, { method: 'PUT', headers, body: JSON.stringify(payload) })
  const confirmed = revision(result)
  if (result.ok !== true || (expected && confirmed.fileId !== expected.fileId)) {
    throw new SyncError('Google Drive did not confirm this upload.')
  }
}

// One pass owns a fixed account. Conflicts restart the entire read/merge/write
// sequence. A user-approved repair applies only to that exact unreadable version.
export async function syncWorkspace(session: CloudSession, binding: AccountBinding | null,
                                    signal: AbortSignal, replace?: Revision) {
  if (binding && binding.accountId !== session.accountId) {
    throw new SyncError('A different Google account owns this browser cache.', 'account_mismatch')
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const remote = replace ? null : await readRemote(session.accountId, signal)
      const { payload, metadata } = await db.readSnapshot()
      signal.throwIfAborted()
      if (!sameBinding(binding, metadata.binding)) throw new WorkspaceBindingChangedError()
      assertSupportedSyncPayload(payload, 'Local workspace')
      if (replace && !payload.projects.length && !payload.sections.length && !payload.tasks.length &&
          !payload.reminders.length && !payload.locations.length) {
        throw new SyncError('This browser has no cached workspace to restore.')
      }
      const merged = reconcileLocalPersistPayload(payload, remote?.payload ?? payload)
      if (!remote || !sameWorkspace(merged.payload, remote.payload)) {
        await upload(session, merged.payload, replace ?? remote?.revision ?? null, !!replace, signal)
      }
      signal.throwIfAborted()
      const snapshot = await db.commitSnapshot(merged.payload, {
        dirty: false, expectedBinding: binding, uploadedGeneration: metadata.mutationGeneration,
        bind: binding ?? { ...session, boundAt: Date.now(), initialSyncCompleted: true },
      })
      return { ...merged, ...snapshot }
    } catch (error) {
      if (replace || attempt >= 3 || !(error instanceof SyncError) || error.code !== 'revision_conflict') throw error
    }
  }
}
