import { assertSameOrigin, isOwner, json, methodNotAllowed, requireSession, setNoStore } from '../api/_lib/auth.js';
import { enforceRateLimit } from '../api/_lib/rate-limit.js';
import { MAX_SYNC_BODY_BYTES } from '../api/_lib/sync-payload.js';
import { streamWorkspaceEvents } from './workspace-events.js';
import { readWorkspace, writeWorkspace } from '../api/_lib/workspace-store.js';

export default async function workspace(req, res) {
  setNoStore(res);
  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST']);

  try {
    const reading = req.method === 'GET';
    if (req.headers.origin) assertSameOrigin(req);
    if (!reading && !req.headers.authorization && !req.headers.origin) {
      return json(res, 403, { error: 'origin_required' });
    }
    await enforceRateLimit(req, res, {
      name: reading ? 'workspace-read' : 'workspace-write',
      limit: reading ? 240 : 120,
      windowSeconds: 60,
      includeSession: true,
    });

    const accountId = req.headers.authorization === undefined
      ? requireSession(req).accountId
      : await androidIdentity(req.headers.authorization);
    if (!isOwner(accountId)) return json(res, 403, { error: 'owner_required' });
    if (req.headers['x-emberlist-account-id'] !== accountId) {
      return json(res, 409, { error: 'account_mismatch', message: 'Sign in again with the workspace owner account.' });
    }

    if (reading) {
      const params = new URL(req.url, 'https://emberlist.invalid').searchParams;
      if (params.get('events') === '1') return await streamWorkspaceEvents(res);
      const cursor = params.getAll('since');
      if (cursor.length > 1) return json(res, 400, { error: 'invalid_request' });
      return json(res, 200, await readWorkspace(accountId, cursor[0] ?? null));
    }
    return json(res, 200, await writeWorkspace(accountId, await readJsonBody(req)));
  } catch (error) {
    if (res.headersSent) return res.end();
    const status = error?.statusCode ?? 500;
    if (status >= 500) return json(res, status, { error: 'workspace_unavailable' });
    const code = error.code ?? (status === 401 ? 'signed_out' : 'request_failed');
    return json(res, status, { error: code, message: error.message });
  }
}

// Verify the app that obtained the token as well as the Google account. Never
// send a bearer token in a URL, or trust the account hint as proof of identity.
async function androidIdentity(authorization) {
  const invalid = () => Object.assign(new Error('Sign in again on Android.'), { statusCode: 401 });
  if (typeof authorization !== 'string' || !/^Bearer [^\s,]{1,4096}$/u.test(authorization)) throw invalid();
  const clients = (process.env.GOOGLE_ANDROID_CLIENT_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean);
  if (!clients.length) throw Object.assign(new Error('Android is not configured.'), { statusCode: 503 });
  const response = await fetch('https://oauth2.googleapis.com/tokeninfo', {
    method: 'POST',
    headers: { Authorization: authorization, 'Content-Type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (response.status >= 500 || response.status === 429) {
    throw Object.assign(new Error('Identity provider unavailable.'), { statusCode: 503 });
  }
  if (!response.ok) throw invalid();
  const info = await response.json();
  const client = info.azp ?? info.issued_to ?? info.aud;
  if (!clients.includes(client) || !(Number(info.expires_in) > 0) || !info.sub) throw invalid();
  return info.sub;
}

export async function readJsonBody(req) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('Content-Type must be application/json.');
    error.statusCode = 415;
    throw error;
  }
  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SYNC_BODY_BYTES) {
    throwPayloadTooLarge();
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_SYNC_BODY_BYTES) throwPayloadTooLarge();
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) {
    const error = new Error('Request body is required.');
    error.statusCode = 400;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.statusCode = 400;
    throw error;
  }
}

function throwPayloadTooLarge() {
  const error = new Error(`Request body exceeds the ${MAX_SYNC_BODY_BYTES}-byte limit.`);
  error.statusCode = 413;
  throw error;
}
