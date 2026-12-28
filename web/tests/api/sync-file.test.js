import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSessionCookie } from '../../api/_lib/auth.js';
import { resetRateLimitMemoryForTests } from '../../api/_lib/rate-limit.js';
import { MAX_SYNC_BODY_BYTES } from '../../api/_lib/sync-payload.js';
import { readJsonBody } from '../../api/drive/sync-file.js';
import handler from '../../server/drive-sync.js';

describe('sync upload body reader', () => {
  it('parses bounded JSON requests', async () => {
    const req = bodyRequest(['{"schemaVersion":1}']);
    await expect(readJsonBody(req)).resolves.toEqual({ schemaVersion: 1 });
  });

  it('rejects unsupported media types', async () => {
    const req = bodyRequest(['{}'], { 'content-type': 'text/plain' });
    await expect(readJsonBody(req)).rejects.toMatchObject({ statusCode: 415 });
  });

  it('rejects a declared oversized body without buffering it', async () => {
    const req = bodyRequest([], { 'content-length': String(MAX_SYNC_BODY_BYTES + 1) });
    await expect(readJsonBody(req)).rejects.toMatchObject({ statusCode: 413 });
  });

  it('stops when streamed bytes exceed the limit', async () => {
    const req = bodyRequest([
      Buffer.alloc(MAX_SYNC_BODY_BYTES, 32),
      Buffer.from('x'),
    ]);
    await expect(readJsonBody(req)).rejects.toMatchObject({ statusCode: 413 });
  });
});

function bodyRequest(chunks, extraHeaders = {}) {
  const req = Readable.from(chunks);
  req.headers = { 'content-type': 'application/json', ...extraHeaders };
  return req;
}

const secret = 'a'.repeat(32);
const origin = 'https://emberlist.example';
const account = { 'x-emberlist-account-id': 'account-1' };
const readRevision = { ...account, 'x-emberlist-revision': 'version:7', 'x-emberlist-file-id': 'file' };
const recoverRevision = { ...readRevision, 'x-emberlist-replace-invalid': 'true' };
const payload = {
  schemaVersion: 1,
  exportedAt: 1,
  deviceId: 'device',
  payloadId: 'payload',
  source: 'web',
  projects: [],
  sections: [],
  tasks: [],
  reminders: [],
  locations: [],
};

describe('browser Drive sync endpoint', () => {
  beforeEach(() => {
    resetRateLimitMemoryForTests();
    vi.stubEnv('EMBERLIST_AUTH_SECRET', secret);
    vi.stubEnv('EMBERLIST_APP_ORIGIN', origin);
    vi.stubEnv('GOOGLE_CLIENT_ID', 'client');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('does not exchange tokens for a mismatched account on GET or PUT', async () => {
    const fetchMock = stubDrive();
    for (const method of ['GET', 'PUT']) {
      const response = await syncRequest(method, { ...readRevision, 'x-emberlist-account-id': 'other' });
      expect(response).toMatchObject({ statusCode: 409, body: { error: 'account_mismatch' } });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects legacy uploads without touching the workspace', async () => {
    const fetchMock = stubDrive();
    const response = await syncRequest('PUT', {});
    expect(response).toMatchObject({ statusCode: 428, body: { error: 'precondition_required' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves same-origin checks before processing a write', async () => {
    const fetchMock = stubDrive();
    const response = await syncRequest('PUT', { ...readRevision, origin: 'https://other.example' });
    expect(response.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('advertises the protocol when no cloud workspace exists', async () => {
    stubDrive(Response.json({ files: [] }));
    const response = await syncRequest('GET', account);
    expect(response).toMatchObject({
      statusCode: 200,
      body: { fileId: null, etag: null, payload: null, protocol: 2 },
    });
  });

  it('uses the canonical file across pages and never requests a browser-supplied ID', async () => {
    const fetchMock = stubDrive(
      Response.json({ files: [{ id: 'A' }], nextPageToken: 'page-2' }),
      Response.json({ files: [{ id: 'a' }] }),
    );
    const response = await syncRequest('PUT', { ...readRevision, 'x-emberlist-file-id': 'A' });
    expect(response).toMatchObject({ statusCode: 409, body: { error: 'revision_conflict' } });
    expect(fetchMock.mock.calls[2][0]).toContain('pageToken=page-2');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects a create precondition if a workspace appeared', async () => {
    const fetchMock = stubDrive(listing());
    const response = await syncRequest('PUT', { ...account, 'x-emberlist-revision': 'missing' });
    expect(response).toMatchObject({ statusCode: 409, body: { error: 'revision_conflict' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns a conflict if a concurrent create becomes canonical', async () => {
    const fetchMock = stubDrive(
      Response.json({ files: [] }),
      Response.json({ id: 'new-file', version: '1' }),
      Response.json({
        files: [
          { id: 'new-file', modifiedTime: '2026-08-21T00:00:00Z' },
          { id: 'concurrent-file', modifiedTime: '2026-08-21T00:00:01Z' },
        ],
      }),
    );
    const response = await syncRequest('PUT', { ...account, 'x-emberlist-revision': 'missing' });
    expect(response).toMatchObject({ statusCode: 409, body: { error: 'revision_conflict' } });
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'POST' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('rejects a stale browser revision before downloading or writing media', async () => {
    const fetchMock = stubDrive(listing(), metadata());
    const response = await syncRequest('PUT', { ...readRevision, 'x-emberlist-revision': 'version:6' });
    expect(response).toMatchObject({ statusCode: 409, body: { error: 'revision_conflict' } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('reports the exact corrupt revision and requires explicit replacement', async () => {
    stubDrive(...driveRead(new Response('{')));
    const read = await syncRequest('GET', account);
    expect(read).toMatchObject({
      statusCode: 422,
      body: { error: 'drive_payload_invalid', fileId: 'file', etag: 'version:7', protocol: 2 },
    });

    const fetchMock = stubDrive(...driveRead(new Response('{')));
    const write = await syncRequest('PUT', readRevision);
    expect(write.statusCode).toBe(422);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('replaces only a still-invalid revision with a strong Drive precondition', async () => {
    const fetchMock = stubDrive(
      ...driveRead(new Response('{')),
      listing(),
      Response.json({ id: 'file', version: '7', etag: '"etag-7"' }),
      Response.json({ id: 'file', version: '8' }),
    );
    const response = await syncRequest('PUT', recoverRevision);
    expect(response).toMatchObject({
      statusCode: 200,
      body: { ok: true, fileId: 'file', etag: 'version:8', protocol: 2 },
    });
    expect(fetchMock.mock.calls.at(-1)[1]).toMatchObject({
      method: 'PUT',
      headers: { 'If-Match': '"etag-7"' },
    });
  });

  it('cannot use the replacement flag to overwrite a valid workspace', async () => {
    const fetchMock = stubDrive(...driveRead(Response.json(payload)));
    const response = await syncRequest('PUT', recoverRevision);
    expect(response).toMatchObject({ statusCode: 409, body: { error: 'revision_conflict' } });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('does not expose a replaceable revision for a newer workspace schema', async () => {
    const fetchMock = stubDrive(listing(), metadata(), Response.json({ ...payload, schemaVersion: 2 }));
    const response = await syncRequest('PUT', recoverRevision);
    expect(response).toMatchObject({ statusCode: 422, body: { error: 'drive_schema_unsupported' } });
    expect(response.body).not.toHaveProperty('etag');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

function stubDrive(...responses) {
  const fetchMock = vi.fn(async () => { throw new Error('Unexpected Google API request.'); })
    .mockResolvedValueOnce(Response.json({ access_token: 'access' }));
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function listing(id = 'file') {
  return Response.json({ files: [{ id }] });
}

function metadata() {
  return Response.json({ id: 'file', version: '7' });
}

function driveRead(media) {
  return [listing(), metadata(), media, metadata()];
}

async function syncRequest(method, headers) {
  const responseHeaders = new Map();
  const res = {
    setHeader: (name, value) => responseHeaders.set(name, value),
    getHeader: (name) => responseHeaders.get(name),
    end(body) { this.body = JSON.parse(body); },
  };
  setSessionCookie(res, {
    accountId: 'account-1', refreshToken: 'refresh', createdAt: Date.now(),
  }, secret);
  const cookie = responseHeaders.get('Set-Cookie').split(';')[0];
  const req = bodyRequest([JSON.stringify(payload)], { origin, cookie, ...headers });
  req.method = method;
  await handler(req, res);
  return res;
}
