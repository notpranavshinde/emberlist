import { createHash } from 'node:crypto';
import { getWorkspaceSql } from './workspace-db.js';
import { MAX_SYNC_BODY_BYTES, MAX_WORKSPACE_BYTES, SYNC_SCHEMA_VERSION, validateSyncPayload } from './sync-payload.js';

export const WORKSPACE_COLLECTIONS = Object.freeze(['projects', 'sections', 'tasks', 'reminders', 'locations']);

const BODY_KEYS = new Set(['baseRevision', 'mutationId', 'changes', 'removed']);
const MAX_ID_LENGTH = 256;
const MAX_COLLECTION_COUNT = 10_000;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

/**
 * Returns {revision, reset, payload, removed}. A null `since` requests a full bootstrap.
 */
export async function readWorkspace(accountId, since = null) {
  requireAccountId(accountId);
  const sinceRevision = parseSince(since);
  return withDatabase((sql) => sql.begin(
    'isolation level repeatable read read only',
    async (tx) => {
      const [workspace] = await tx`
        SELECT revision, history_floor, updated_at FROM workspaces WHERE account_id = ${accountId}
      `;
      return readEnvelope(tx, accountId, workspace, sinceRevision);
    },
  ));
}

/**
 * Applies {baseRevision, mutationId, changes, removed} atomically and returns the delta since baseRevision.
 */
export async function writeWorkspace(accountId, body) {
  requireAccountId(accountId);
  const mutation = parseMutation(body);
  let committing = false;
  return withDatabase((sql) => sql.begin(async (tx) => {
    // Bound how long a stalled function instance can hold the workspace lock.
    await tx`
      SELECT set_config('lock_timeout', '5000', true),
             set_config('idle_in_transaction_session_timeout', '10000', true)
    `;
    await tx`INSERT INTO workspaces (account_id) VALUES (${accountId}) ON CONFLICT (account_id) DO NOTHING`;
    const [workspace] = await tx`
      SELECT revision, history_floor, updated_at FROM workspaces WHERE account_id = ${accountId} FOR UPDATE
    `;

    const [receipt] = await tx`
      SELECT request_hash FROM workspace_mutations
      WHERE account_id = ${accountId} AND mutation_id = ${mutation.mutationId}
    `;
    if (receipt) {
      if (receipt.request_hash !== mutation.requestHash) {
        throw storeError(409, 'mutation_id_reused', 'mutationId was already used for a different request.');
      }
      return readEnvelope(tx, accountId, workspace, mutation.baseRevision);
    }

    const currentRevision = Number(workspace.revision);
    if (mutation.baseRevision !== currentRevision) {
      throw storeError(409, 'revision_conflict', 'The workspace changed. Pull the latest revision and retry.');
    }

    const revision = currentRevision + 1;
    const removedCount = await removeEntities(tx, accountId, revision, mutation.removals);
    const changedCount = await upsertEntities(tx, accountId, revision, mutation.upserts);
    if (changedCount > 0) await requireWorkspaceWithinLimits(tx, accountId);

    await tx`
      INSERT INTO workspace_mutations (account_id, mutation_id, request_hash)
      VALUES (${accountId}, ${mutation.mutationId}, ${mutation.requestHash})
    `;
    let committed = workspace;
    if (removedCount + changedCount > 0) {
      [committed] = await tx`
        UPDATE workspaces SET revision = ${revision}, updated_at = CURRENT_TIMESTAMP
        WHERE account_id = ${accountId}
        RETURNING revision, history_floor, updated_at
      `;
    }
    committed = await pruneHistory(tx, accountId, committed);
    const envelope = await readEnvelope(tx, accountId, committed, mutation.baseRevision);
    committing = true;
    return envelope;
  }), () => committing);
}

async function readEnvelope(tx, accountId, workspace, since) {
  const revision = Number(workspace?.revision ?? 0);
  const reset = since === null || since > revision || since < Number(workspace?.history_floor ?? 0);
  const from = reset ? 0 : since;
  const payload = {
    schemaVersion: SYNC_SCHEMA_VERSION,
    exportedAt: workspace?.updated_at.getTime() ?? 0,
    deviceId: 'cloud',
    payloadId: `cloud-${revision}`,
    source: 'cloud',
    ...Object.fromEntries(WORKSPACE_COLLECTIONS.map((name) => [name, []])),
  };
  const removed = {};
  if (from < revision) {
    const entities = await tx`
      SELECT collection, data FROM workspace_entities
      WHERE account_id = ${accountId} AND revision > ${from}
      ORDER BY collection, entity_id
    `;
    for (const row of entities) payload[row.collection].push(row.data);
    if (!reset) {
      const removals = await tx`
        SELECT collection, entity_id FROM workspace_removals
        WHERE account_id = ${accountId} AND revision > ${from}
        ORDER BY collection, entity_id
      `;
      for (const row of removals) (removed[row.collection] ??= []).push(row.entity_id);
      // A long history of deletions may exceed the size of a full workspace.
      if (removals.length && Buffer.byteLength(JSON.stringify({ payload, removed })) > MAX_SYNC_BODY_BYTES) {
        return readEnvelope(tx, accountId, workspace, null);
      }
    }
  }
  return { revision, reset, payload, removed };
}

async function removeEntities(tx, accountId, revision, removals) {
  if (!removals.length) return 0;
  // Only IDs that existed need history. Every reader already lacks the others.
  const result = await tx`
    WITH deleted AS (
      DELETE FROM workspace_entities entity
      USING unnest(${removals.map((row) => row.collection)}::text[], ${removals.map((row) => row.id)}::text[])
        AS input(collection, entity_id)
      WHERE entity.account_id = ${accountId}
        AND entity.collection = input.collection
        AND entity.entity_id = input.entity_id
      RETURNING entity.collection, entity.entity_id
    )
    INSERT INTO workspace_removals (account_id, collection, entity_id, revision)
    SELECT ${accountId}::text, collection, entity_id, ${revision}::bigint FROM deleted
    ON CONFLICT (account_id, collection, entity_id)
      DO UPDATE SET revision = EXCLUDED.revision, removed_at = CURRENT_TIMESTAMP
  `;
  return result.count;
}

async function upsertEntities(tx, accountId, revision, upserts) {
  if (!upserts.length) return 0;
  const collections = upserts.map((row) => row.collection);
  const entityIds = upserts.map((row) => row.id);
  await tx`
    DELETE FROM workspace_removals removal
    USING unnest(${collections}::text[], ${entityIds}::text[]) AS input(collection, entity_id)
    WHERE removal.account_id = ${accountId}
      AND removal.collection = input.collection
      AND removal.entity_id = input.entity_id
  `;
  // Rows are stored in canonical form, so resending an unchanged row does not advance its revision.
  const result = await tx`
    INSERT INTO workspace_entities (account_id, collection, entity_id, revision, data)
    SELECT ${accountId}::text, input.collection, input.entity_id, ${revision}::bigint, input.data::json
    FROM unnest(${collections}::text[], ${entityIds}::text[], ${upserts.map((row) => row.data)}::text[])
      AS input(collection, entity_id, data)
    ON CONFLICT (account_id, collection, entity_id)
      DO UPDATE SET revision = EXCLUDED.revision, data = EXCLUDED.data
      WHERE workspace_entities.data::text IS DISTINCT FROM EXCLUDED.data::text
  `;
  return result.count;
}

async function requireWorkspaceWithinLimits(tx, accountId) {
  const usage = await tx`
    SELECT count(*)::int AS entities, sum(octet_length(data::text))::float8 AS bytes
    FROM workspace_entities WHERE account_id = ${accountId}
    GROUP BY collection
  `;
  const bytes = usage.reduce((total, row) => total + row.bytes, 0);
  const count = usage.reduce((total, row) => total + row.entities, 0);
  if (count > 20_000 || bytes > MAX_WORKSPACE_BYTES || usage.some((row) => row.entities > MAX_COLLECTION_COUNT)) {
    throw storeError(413, 'workspace_too_large', 'The change would exceed the workspace size limit.');
  }
}

async function pruneHistory(tx, accountId, workspace) {
  await tx`
    DELETE FROM workspace_mutations
    WHERE account_id = ${accountId} AND created_at < CURRENT_TIMESTAMP - INTERVAL '30 days'
  `;
  const pruned = await tx`
    DELETE FROM workspace_removals
    WHERE account_id = ${accountId} AND removed_at < CURRENT_TIMESTAMP - INTERVAL '90 days'
    RETURNING revision
  `;
  if (!pruned.length) return workspace;
  const floor = pruned.reduce((max, row) => Math.max(max, Number(row.revision)), 0);
  const [updated] = await tx`
    UPDATE workspaces SET history_floor = GREATEST(history_floor, ${floor})
    WHERE account_id = ${accountId}
    RETURNING revision, history_floor, updated_at
  `;
  return updated;
}

function parseMutation(body) {
  if (!isPlainObject(body)) invalid('Request body must be an object.');
  const unknownKey = Object.keys(body).find((key) => !BODY_KEYS.has(key));
  if (unknownKey !== undefined) invalid('Request body contains an unknown field.');
  const { baseRevision, mutationId, changes = {}, removed = {} } = body;
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) {
    invalid('baseRevision must be a non-negative integer.');
  }
  if (typeof mutationId !== 'string' || !UUID.test(mutationId)) invalid('mutationId must be a UUID.');
  requireCollections(changes, 'changes');
  requireCollections(removed, 'removed');
  validateRows(changes);

  const seen = new Set();
  const claim = (collection, id, label) => {
    requireEntityId(id, label);
    const key = `${collection}/${id}`;
    if (seen.has(key)) invalid(`${label} appears more than once in the request.`);
    seen.add(key);
  };
  const upserts = [];
  const removals = [];
  for (const collection of WORKSPACE_COLLECTIONS) {
    (changes[collection] ?? []).forEach((row, index) => {
      const label = `changes.${collection}[${index}]`;
      claim(collection, row.id, `${label}.id`);
      upserts.push({ collection, id: row.id, data: canonicalRow(row, label) });
    });
    (removed[collection] ?? []).forEach((id, index) => {
      claim(collection, id, `removed.${collection}[${index}]`);
      removals.push({ collection, id });
    });
  }

  const canonicalRequest = JSON.stringify([
    baseRevision,
    upserts.map((row) => [row.collection, row.data]),
    removals.map((row) => [row.collection, row.id]),
  ]);
  const bytes = upserts.reduce((total, row) => total + Buffer.byteLength(row.data, 'utf8'), 0)
    + removals.reduce((total, row) => total + Buffer.byteLength(row.id, 'utf8'), 0);
  if (bytes > MAX_SYNC_BODY_BYTES) {
    throw storeError(413, 'request_too_large', `Changes exceed the ${MAX_SYNC_BODY_BYTES}-byte limit.`);
  }
  return {
    baseRevision,
    mutationId: mutationId.toLowerCase(),
    requestHash: createHash('sha256').update(canonicalRequest).digest('hex'),
    upserts,
    removals,
  };
}

function requireCollections(value, label) {
  if (!isPlainObject(value)) invalid(`${label} must be an object.`);
  for (const [name, entries] of Object.entries(value)) {
    if (!WORKSPACE_COLLECTIONS.includes(name)) invalid(`${label} contains an unknown collection.`);
    if (!Array.isArray(entries)) invalid(`${label}.${name} must be an array.`);
    if (entries.length > MAX_COLLECTION_COUNT) {
      invalid(`${label}.${name} contains more than ${MAX_COLLECTION_COUNT} entries.`);
    }
  }
}

function validateRows(changes) {
  try {
    validateSyncPayload({
      schemaVersion: SYNC_SCHEMA_VERSION,
      exportedAt: 0,
      deviceId: '',
      payloadId: '',
      source: 'cloud',
      ...Object.fromEntries(WORKSPACE_COLLECTIONS.map((name) => [name, changes[name] ?? []])),
    });
  } catch (error) {
    if (error?.statusCode === 400) invalid(error.message);
    throw error;
  }
}

// Schema 1 rows are flat. Unknown scalar fields are kept so newer clients do not lose data.
function canonicalRow(row, label) {
  const fields = Object.keys(row).filter((key) => row[key] !== undefined).sort().map((key) => {
    const value = row[key];
    const scalar = value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
    if (!scalar) invalid(`${label} contains a field that is not a string, number, boolean or null.`);
    return `${JSON.stringify(key)}:${JSON.stringify(value)}`;
  });
  return `{${fields.join(',')}}`;
}

function requireEntityId(id, label) {
  if (typeof id !== 'string' || !id || id.length > MAX_ID_LENGTH || id.includes('\0') || !id.isWellFormed()) {
    invalid(`${label} must be a valid ID of 1 to ${MAX_ID_LENGTH} characters.`);
  }
}

function requireAccountId(accountId) {
  if (typeof accountId !== 'string' || !accountId.trim() || accountId.length > 255
    || accountId.includes('\0') || !accountId.isWellFormed()) {
    invalid('accountId is invalid.');
  }
}

function parseSince(since) {
  if (since === null || since === undefined) return null;
  const value = typeof since === 'string' && /^\d+$/u.test(since) ? Number(since) : since;
  if (!Number.isSafeInteger(value) || value < 0) invalid('since must be a non-negative integer.');
  return value;
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// Database failures must not expose driver codes or SQL to the API layer.
// commitUncertain marks a failure during COMMIT: only a retry with the same mutationId is safe.
async function withDatabase(run, isCommitting = () => false) {
  try {
    return await run(await getWorkspaceSql());
  } catch (error) {
    if (error instanceof WorkspaceStoreError) throw error;
    const unavailable = storeError(503, 'workspace_unavailable', 'The workspace is temporarily unavailable.', error);
    if (isCommitting()) unavailable.commitUncertain = true;
    throw unavailable;
  }
}

class WorkspaceStoreError extends Error {
  constructor(statusCode, code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'WorkspaceStoreError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function storeError(statusCode, code, message, cause) {
  return new WorkspaceStoreError(statusCode, code, message, cause);
}

function invalid(message) {
  throw storeError(400, 'invalid_request', message);
}
