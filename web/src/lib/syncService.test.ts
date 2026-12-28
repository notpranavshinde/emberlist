import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SyncPayload } from '../types/sync'
import { db, WorkspaceBindingChangedError, type AccountBinding } from './db'
import {
  buildBackendAuthStartUrl,
  disconnect,
  getSession,
  normalizeCloudSyncErrorMessage,
  syncWorkspace,
} from './syncService'
import { createTestPayload, createTestTask } from './testSyncBuilders'

const endpoint = '/api/drive/sync-file'
const session = { accountId: 'google-account', email: 'person@example.com', name: 'Person' }
const binding: AccountBinding = { ...session, boundAt: 10, initialSyncCompleted: true }
const initialRevision = { fileId: 'file-1', etag: 'version:1' }
const nextRevision = { fileId: 'file-1', etag: 'version:2' }

function setupFetch() {
  const fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function stubLocal(payload: SyncPayload, account: AccountBinding | null = binding, mutationGeneration = 3) {
  const metadata = { binding: account, mutationGeneration, uploadedGeneration: 0 }
  const read = vi.spyOn(db, 'readSnapshot').mockResolvedValue({ payload, metadata })
  const commit = vi.spyOn(db, 'commitSnapshot').mockImplementation(async (payload, options) => ({
    payload,
    metadata: {
      ...metadata,
      binding: options.bind ?? metadata.binding,
      uploadedGeneration: options.uploadedGeneration ?? metadata.uploadedGeneration,
    },
  }))
  return { read, commit }
}

function remote(payload: SyncPayload, revision = initialRevision) {
  return Response.json({ protocol: 2, ...revision, payload })
}

function conflictResponse() {
  return Response.json({ protocol: 2, error: 'revision_conflict' }, { status: 409 })
}

function signal() {
  return new AbortController().signal
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('backend session', () => {
  it('builds a same-origin authorization start URL', () => {
    expect(buildBackendAuthStartUrl('/#/today')).toBe('/api/auth/google/start?returnTo=%2F%23%2Ftoday')
  })

  it('turns a Drive storage quota failure into actionable guidance', () => {
    expect(normalizeCloudSyncErrorMessage(
      "Google Drive request failed (502) - Failed to upload sync payload (403) - The user's Drive storage quota has been exceeded.",
    )).toBe(
      'Google Drive is out of storage. Free up space in that Google account, then try syncing again. Your changes remain saved in this browser.',
    )
  })

  it('restores a stable account identity from the backend session', async () => {
    const fetchMock = setupFetch()
    fetchMock.mockResolvedValueOnce(Response.json({ authenticated: true, session }))

    await expect(getSession(signal())).resolves.toEqual(session)
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      credentials: 'same-origin', cache: 'no-store',
    }))
  })

  it('treats an unauthenticated backend response as signed out', async () => {
    setupFetch().mockResolvedValueOnce(Response.json({ authenticated: false, session: null }))

    await expect(getSession(signal())).resolves.toBeNull()
  })

  it('uses the backend logout endpoint', async () => {
    const fetchMock = setupFetch()
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }))

    await disconnect(signal())

    expect(fetchMock).toHaveBeenCalledWith('/api/auth/google/logout', expect.objectContaining({
      method: 'POST', credentials: 'same-origin',
    }))
  })
})

describe('workspace sync', () => {
  it('creates and binds a workspace only after a confirmed first upload', async () => {
    const fetchMock = setupFetch()
    const local = createTestPayload({ tasks: [createTestTask()] })
    const { commit } = stubLocal(local, null)
    fetchMock.mockResolvedValueOnce(Response.json({ protocol: 2, fileId: null, etag: null, payload: null }))
    fetchMock.mockImplementationOnce(async () => {
      expect(commit).not.toHaveBeenCalled()
      return Response.json({ protocol: 2, ok: true, ...initialRevision })
    })

    await expect(syncWorkspace(session, null, signal())).resolves.toMatchObject({
      payload: { tasks: local.tasks },
      metadata: { binding: expect.objectContaining(session), uploadedGeneration: 3 },
    })
    expect(fetchMock).toHaveBeenNthCalledWith(2, endpoint, expect.objectContaining({
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-emberlist-account-id': session.accountId,
        'x-emberlist-revision': 'missing',
      },
    }))
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({ tasks: local.tasks }), {
      dirty: false,
      expectedBinding: null,
      bind: { ...session, boundAt: expect.any(Number), initialSyncCompleted: true },
      uploadedGeneration: 3,
    })
  })

  it('acknowledges a workspace already on Drive without writing another revision', async () => {
    const fetchMock = setupFetch()
    const local = createTestPayload({
      tasks: [createTestTask({ id: 'a' }), createTestTask({ id: 'b' })],
    })
    const { commit } = stubLocal(local)
    fetchMock.mockResolvedValueOnce(remote({
      ...local, exportedAt: 123, deviceId: 'other-device', tasks: [...local.tasks].reverse(),
    }))

    await expect(syncWorkspace(session, binding, signal())).resolves.toMatchObject({
      metadata: { uploadedGeneration: 3 },
    })

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(endpoint, expect.objectContaining({
      headers: { 'x-emberlist-account-id': session.accountId },
    }))
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tasks: local.tasks }), {
      dirty: false, expectedBinding: binding, bind: binding, uploadedGeneration: 3,
    })
  })

  it('rereads Drive and includes new local and remote edits after a revision conflict', async () => {
    const fetchMock = setupFetch()
    const local = createTestTask({ id: 'local', title: 'Initial local edit' })
    const revisedLocal = { ...local, title: 'Second local edit', updatedAt: 2 }
    const revisedRemote = createTestTask({ id: 'remote', title: 'Concurrent Drive edit' })
    const { read, commit } = stubLocal(createTestPayload({ tasks: [revisedLocal] }))
    read
      .mockResolvedValueOnce({
        payload: createTestPayload({ tasks: [local] }),
        metadata: { binding, mutationGeneration: 3, uploadedGeneration: 2 },
      })
      .mockResolvedValueOnce({
        payload: createTestPayload({ tasks: [revisedLocal] }),
        metadata: { binding, mutationGeneration: 4, uploadedGeneration: 2 },
      })

    fetchMock
      .mockResolvedValueOnce(remote(createTestPayload()))
      .mockResolvedValueOnce(conflictResponse())
      .mockResolvedValueOnce(remote(createTestPayload({ tasks: [revisedRemote] }), nextRevision))
      .mockResolvedValueOnce(Response.json({ protocol: 2, ok: true, fileId: 'file-1', etag: 'version:3' }))

    const result = await syncWorkspace(session, binding, signal())

    expect(fetchMock.mock.calls.map(([, options]) => options?.method ?? 'GET')).toEqual(['GET', 'PUT', 'GET', 'PUT'])
    const firstUpload = fetchMock.mock.calls[1][1]
    const secondUpload = fetchMock.mock.calls[3][1]
    expect(firstUpload?.headers).toMatchObject({ 'x-emberlist-revision': initialRevision.etag })
    expect(secondUpload?.headers).toMatchObject({
      'x-emberlist-file-id': nextRevision.fileId, 'x-emberlist-revision': nextRevision.etag,
    })
    expect(JSON.parse(String(firstUpload?.body)).tasks).toEqual([local])
    expect(JSON.parse(String(secondUpload?.body)).tasks).toEqual([revisedLocal, revisedRemote])
    expect(result.payload.tasks).toEqual([revisedLocal, revisedRemote])
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tasks: [revisedLocal, revisedRemote] }),
      expect.objectContaining({ uploadedGeneration: 4 }))
  })

  it('stops after repeated concurrent revisions and leaves pending changes alone', async () => {
    const fetchMock = setupFetch()
    const { commit } = stubLocal(createTestPayload({ tasks: [createTestTask()] }))
    fetchMock.mockImplementation(async (_url, options) =>
      options?.method === 'PUT' ? conflictResponse() : remote(createTestPayload()))

    await expect(syncWorkspace(session, binding, signal())).rejects.toMatchObject({
      code: 'revision_conflict', retry: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(commit).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: 'an old sync protocol',
      response: () => Response.json({ fileId: null, payload: null }),
      message: 'compatible version',
    },
    {
      name: 'a missing Drive revision',
      response: () => Response.json({ protocol: 2, fileId: 'file-1', payload: createTestPayload() }),
      message: 'workspace revision',
    },
    {
      name: 'a malformed workspace',
      response: () => Response.json({ protocol: 2, ...initialRevision, payload: [] }),
      message: 'invalid: expected a JSON object',
    },
    {
      name: 'a newer workspace schema',
      response: () => remote(createTestPayload({ schemaVersion: 2 })),
      message: 'newer app version',
    },
  ])('rejects $name without changing either workspace', async ({ response, message }) => {
    const fetchMock = setupFetch()
    const { read, commit } = stubLocal(createTestPayload())
    fetchMock.mockResolvedValueOnce(response())

    await expect(syncWorkspace(session, binding, signal())).rejects.toThrow(message)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('rejects an upload confirmation for a different Drive file', async () => {
    setupFetch()
      .mockResolvedValueOnce(remote(createTestPayload()))
      .mockResolvedValueOnce(Response.json({ protocol: 2, ok: true, ...nextRevision, fileId: 'different' }))
    const { commit } = stubLocal(createTestPayload({ tasks: [createTestTask()] }))

    await expect(syncWorkspace(session, binding, signal())).rejects.toThrow('did not confirm this upload')
    expect(commit).not.toHaveBeenCalled()
  })

  it('returns the exact invalid revision for a separately confirmed replacement', async () => {
    const fetchMock = setupFetch()
    const { commit } = stubLocal(createTestPayload())
    fetchMock.mockResolvedValueOnce(Response.json({
      protocol: 2, error: 'drive_payload_invalid', ...initialRevision,
    }, { status: 422 }))

    await expect(syncWorkspace(session, binding, signal())).rejects.toMatchObject({
      code: 'drive_payload_invalid', invalidFile: initialRevision, retry: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
  })

  it('replaces an invalid file only at the confirmed revision', async () => {
    const fetchMock = setupFetch()
    const { commit } = stubLocal(createTestPayload({ tasks: [createTestTask()] }))
    fetchMock.mockResolvedValueOnce(Response.json({ protocol: 2, ok: true, ...nextRevision }))

    await syncWorkspace(session, binding, signal(), initialRevision)

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(endpoint, expect.objectContaining({
      method: 'PUT',
      headers: expect.objectContaining({
        'x-emberlist-file-id': initialRevision.fileId,
        'x-emberlist-revision': initialRevision.etag,
        'x-emberlist-replace-invalid': 'true',
      }),
    }))
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('does not retry an invalid-file replacement if the confirmed revision changes', async () => {
    const fetchMock = setupFetch()
    const { commit } = stubLocal(createTestPayload({ tasks: [createTestTask()] }))
    fetchMock.mockResolvedValueOnce(conflictResponse())

    await expect(syncWorkspace(session, binding, signal(), initialRevision)).rejects.toMatchObject({
      code: 'revision_conflict',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
  })

  it('rejects a different Google account before reading from Drive', async () => {
    const fetchMock = setupFetch()
    const { read, commit } = stubLocal(createTestPayload())

    await expect(syncWorkspace({ ...session, accountId: 'different' }, binding, signal()))
      .rejects.toMatchObject({ code: 'account_mismatch' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })

  it('rejects a workspace that was rebound while Drive was being read', async () => {
    const fetchMock = setupFetch()
    const { commit } = stubLocal(createTestPayload(), { ...binding, boundAt: binding.boundAt + 1 })
    fetchMock.mockResolvedValueOnce(remote(createTestPayload()))

    await expect(syncWorkspace(session, binding, signal())).rejects.toBeInstanceOf(WorkspaceBindingChangedError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
  })

  it('leaves local changes pending if the pass is aborted during upload', async () => {
    const fetchMock = setupFetch()
    const { commit } = stubLocal(createTestPayload({ tasks: [createTestTask()] }))
    const controller = new AbortController()
    fetchMock
      .mockResolvedValueOnce(remote(createTestPayload()))
      .mockImplementationOnce(async () => {
        controller.abort()
        return Response.json({ protocol: 2, ok: true, ...nextRevision })
      })

    await expect(syncWorkspace(session, binding, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(commit).not.toHaveBeenCalled()
  })
})
