import {
  assertSameOrigin,
  handleApiError,
  json,
  methodNotAllowed,
  refreshAccessToken,
  requireSession,
  setNoStore,
} from '../api/_lib/auth.js';
import {
  downloadSyncPayload,
  getDriveRevision,
  writeBrowserSyncPayload,
} from '../api/_lib/drive.js';
import { enforceRateLimit } from '../api/_lib/rate-limit.js';
import { MAX_SYNC_BODY_BYTES, validateSyncPayload } from '../api/_lib/sync-payload.js';

const SYNC_PROTOCOL = 2;

export default async function handler(req, res) {
  setNoStore(res);
  if (!['GET', 'PUT'].includes(req.method)) {
    methodNotAllowed(res, ['GET', 'PUT']);
    return;
  }

  try {
    if (req.method !== 'GET') {
      assertSameOrigin(req);
    }
    await enforceRateLimit(req, res, {
      name: req.method === 'GET' ? 'sync-read' : 'sync-write',
      limit: req.method === 'GET' ? 120 : 30,
      windowSeconds: 60,
      includeSession: true,
    });

    const session = requireSession(req);
    const accountId = req.headers['x-emberlist-account-id'];
    if (accountId !== undefined && accountId !== session.accountId) {
      syncError('account_mismatch', 409, 'The Google account changed. Reload Emberlist to continue syncing.');
    }

    if (req.method === 'GET') {
      const accessToken = await refreshAccessToken(session.refreshToken);
      const result = await downloadSyncPayload(accessToken);
      json(res, 200, { ...result, protocol: SYNC_PROTOCOL });
      return;
    }

    const preconditions = readUploadPreconditions(req, accountId);
    const payload = await readJsonBody(req);
    validateSyncPayload(payload);
    const accessToken = await refreshAccessToken(session.refreshToken);
    const uploaded = await writeBrowserSyncPayload(accessToken, payload, preconditions);
    json(res, 200, { ok: true, fileId: uploaded.id, etag: getDriveRevision(uploaded), protocol: SYNC_PROTOCOL });
  } catch (error) {
    if (error?.code === 'drive_payload_invalid' && error.fileId && error.etag) {
      json(res, 422, {
        error: error.code,
        message: error.message,
        fileId: error.fileId,
        etag: error.etag,
        protocol: SYNC_PROTOCOL,
      });
      return;
    }
    if (error?.code === 'drive_schema_unsupported') {
      json(res, 422, { error: error.code, message: error.message, protocol: SYNC_PROTOCOL });
      return;
    }
    if (error?.commitUncertain) {
      json(res, 502, {
        error: 'sync_commit_uncertain',
        message: 'Emberlist could not confirm the cloud write. Sync again to check the latest workspace.',
      });
      return;
    }
    if (['revision_conflict', 'account_mismatch', 'precondition_required'].includes(error?.code)) {
      json(res, error.statusCode, { error: error.code, message: error.message });
      return;
    }
    handleApiError(res, error);
  }
}

function readUploadPreconditions(req, accountId) {
  const revision = req.headers['x-emberlist-revision'];
  const fileId = req.headers['x-emberlist-file-id'];
  const replace = req.headers['x-emberlist-replace-invalid'];
  if (!accountId || revision === undefined) {
    syncError('precondition_required', 428, 'Reload Emberlist to get the latest version before syncing.');
  }
  const validRevision = revision === 'missing'
    ? fileId === undefined && replace === undefined
    : typeof revision === 'string' && /^version:\d+$/.test(revision)
      && typeof fileId === 'string' && /^[A-Za-z0-9_-]+$/.test(fileId)
      && (replace === undefined || replace === 'true');
  if (!validRevision) syncError('invalid_precondition', 400, 'The workspace revision is invalid.');
  return { fileId, revision, replaceInvalid: replace === 'true' };
}

function syncError(code, statusCode, message) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  throw error;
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
