import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSessionCookie } from '../../api/_lib/auth.js';
import { MAX_SYNC_BODY_BYTES } from '../../api/_lib/sync-payload.js';
import { readWorkspace, writeWorkspace } from '../../api/_lib/workspace-store.js';
import workspace from '../../server/workspace.js';

vi.mock('../../api/_lib/workspace-store.js', () => ({ readWorkspace: vi.fn(), writeWorkspace: vi.fn() }));

const origin = 'https://emberlist.test';
const secret = 'test-auth-secret';
const owner = 'google-owner';
const mutation = { baseRevision: 7, mutationId: crypto.randomUUID(), changes: {}, removed: { tasks: ['a'] } };
const envelope = { revision: 8, reset: false, payload: {}, removed: mutation.removed };

beforeEach(() => {
  for (const [key, value] of Object.entries({
    EMBERLIST_APP_ORIGIN: origin, EMBERLIST_AUTH_SECRET: secret, EMBERLIST_OWNER_ID: owner,
    GOOGLE_CLIENT_ID: 'web', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_ANDROID_CLIENT_IDS: 'release, debug',
    UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '',
  })) vi.stubEnv(key, value);
  readWorkspace.mockResolvedValue(envelope);
  writeWorkspace.mockResolvedValue(envelope);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function response() {
  const headers = new Map();
  return {
    getHeader: key => headers.get(key),
    setHeader: (key, value) => headers.set(key, value),
    end(body) { this.body = JSON.parse(body); },
  };
}

async function send({ method = 'GET', query = '', headers = {}, body = JSON.stringify(mutation) } = {}) {
  const session = response();
  setSessionCookie(session, { accountId: owner, createdAt: Date.now() }, secret);
  const req = Readable.from([body]);
  req.method = method;
  req.url = '/api/workspace' + query;
  req.headers = {
    host: 'emberlist.test', origin, 'x-emberlist-account-id': owner, 'content-type': 'application/json',
    cookie: session.getHeader('Set-Cookie').split(';')[0], ...headers,
  };
  const res = response();
  await workspace(req, res);
  expect(res.getHeader('Cache-Control')).toBe('no-store');
  return res;
}

describe('owner workspace API', () => {
  it('reads a snapshot or delta and forwards only the authenticated subject', async () => {
    expect((await send()).body).toEqual(envelope);
    expect(readWorkspace).toHaveBeenCalledWith(owner, null);
    expect((await send({ query: '?since=7' })).body).toEqual(envelope);
    expect(readWorkspace).toHaveBeenCalledWith(owner, '7');
  });

  it('accepts mutations and reports a stale revision without retrying', async () => {
    expect((await send({ method: 'POST' })).body).toEqual(envelope);
    expect(writeWorkspace).toHaveBeenCalledWith(owner, mutation);
    writeWorkspace.mockRejectedValueOnce(Object.assign(new Error('Reload'), { statusCode: 409, code: 'revision_conflict' }));
    expect(await send({ method: 'POST' })).toMatchObject({ statusCode: 409, body: { error: 'revision_conflict' } });
    expect(writeWorkspace).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ cookie: '' }, 401], [{ origin: '' }, 403], [{ origin: 'https://other.test' }, 403],
    [{ 'x-emberlist-account-id': 'another-account' }, 409], [{ 'content-type': 'text/plain' }, 415],
    [{ 'content-length': String(MAX_SYNC_BODY_BYTES + 1) }, 413],
  ])('rejects invalid browser requests %j', async (headers, statusCode) => {
    expect((await send({ method: 'POST', headers })).statusCode).toBe(statusCode);
    expect(writeWorkspace).not.toHaveBeenCalled();
  });

  it('rejects malformed and unbounded streams', async () => {
    expect((await send({ method: 'POST', body: '{' })).statusCode).toBe(400);
    expect((await send({ method: 'POST', body: 'x'.repeat(MAX_SYNC_BODY_BYTES + 1) })).statusCode).toBe(413);
    expect(writeWorkspace).not.toHaveBeenCalled();
  });

  it('hides database errors', async () => {
    readWorkspace.mockRejectedValueOnce(new Error('private database details'));
    expect(await send()).toMatchObject({ statusCode: 500, body: { error: 'workspace_unavailable' } });
  });

  const android = { authorization: 'Bearer synthetic', origin: undefined, cookie: undefined };
  it('accepts a verified Android credential without a browser session', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ sub: owner, azp: 'debug', expires_in: 60 }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await send({ method: 'POST', headers: android })).statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith('https://oauth2.googleapis.com/tokeninfo',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: android.authorization }) }));
    expect(writeWorkspace).toHaveBeenCalledWith(owner, mutation);
  });

  it.each([
    [{ sub: owner, azp: 'other-app', aud: 'debug', expires_in: 3600 }, 401],
    [{ sub: owner, azp: 'release', expires_in: 0 }, 401],
    [{ sub: 'someone', azp: 'release', expires_in: 3600 }, 403],
  ])('denies invalid credentials even with a valid cookie %j', async (claims, status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(claims)));
    expect((await send({ headers: { authorization: android.authorization } })).statusCode).toBe(status);
    expect(readWorkspace).not.toHaveBeenCalled();
  });
});
