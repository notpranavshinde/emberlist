import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import handler from '../api/workspace.js';
import { setSessionCookie } from '../api/_lib/auth.js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import postgres from 'postgres';
import { setWorkspaceSqlForTests } from '../api/_lib/workspace-db.js';
import { validateSyncPayload } from '../api/_lib/sync-payload.js';
import { WORKSPACE_COLLECTIONS, readWorkspace, writeWorkspace } from '../api/_lib/workspace-store.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');

process.env.NODE_ENV = 'test';
const schema = `workspace_it_${crypto.randomUUID().replaceAll('-', '')}`;
assert.match(schema, /^workspace_it_[a-f0-9]{32}$/u);

const admin = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
let sql;
let schemaCreated = false;

const tests = {
  async 'migration can be applied twice'() {
    await sql`CREATE TABLE schema_migrations (name TEXT PRIMARY KEY)`;
    for (const file of ['001_workspace.sql', '002_workspace_events.sql', '003_retire_legacy_grants.sql', '004_completion_effects.sql']) {
      const migration = await fs.readFile(new URL('../db/' + file, import.meta.url), 'utf8');
      await sql.unsafe(migration);
      await sql.unsafe(migration);
    }
    const tables = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema}`;
    assert.deepEqual(tables.map((row) => row.table_name).sort(),
      ['schema_migrations', 'workspace_entities', 'workspace_mutations', 'workspace_removals', 'workspaces']);
  },

  async 'grant retirement only affects a recorded legacy installation'() {
    const retire = await fs.readFile(new URL('../db/003_retire_legacy_grants.sql', import.meta.url), 'utf8');
    await sql`CREATE TABLE mcp_oauth_grants (id TEXT PRIMARY KEY)`;
    await sql.unsafe(retire);
    await sql`INSERT INTO mcp_oauth_grants VALUES ('disposable')`;
    await sql`INSERT INTO schema_migrations VALUES ('001_mcp_oauth.sql')`;
    await sql.unsafe(retire);
    await sql.unsafe(retire);
    const [result] = await sql`SELECT to_regclass('mcp_oauth_grants') IS NULL AS retired`;
    assert.equal(result.retired, true);
  },

  async 'HTTP bootstrap, live notification and catch-up use the same commit'() {
    const owner = newAccount();
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const url = origin + '/api/workspace';
    const secret = crypto.randomBytes(32).toString('hex');
    const previous = { ...process.env };
    Object.assign(process.env, {
      EMBERLIST_OWNER_ID: owner, EMBERLIST_AUTH_SECRET: secret, EMBERLIST_APP_ORIGIN: origin,
      GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', UPSTASH_REDIS_REST_URL: '',
      WORKSPACE_LISTEN_URL: process.env.DATABASE_URL.replace('-pooler.', '.'),
    });
    const headers = { origin, 'x-emberlist-account-id': owner, 'content-type': 'application/json' };
    setSessionCookie({
      getHeader() {},
      setHeader(_, cookie) { headers.cookie = cookie.split(';')[0]; },
    }, { accountId: owner, createdAt: Date.now() }, secret);
    const controller = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      const get = (path) => fetch(url + path, { headers, signal });
      const first = await (await get('')).json();
      assert.equal(first.revision, 0);
      const response = await get('?events=1');
      assert.equal(response.status, 200);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      assert.match((await reader.read()).value, /data: ready/u);
      const body = JSON.stringify(mutation(0, { changes: { projects: [project('cloud-project')] } }));
      const post = () => fetch(url, { headers, signal, method: 'POST', body }).then(r => r.json());
      const committed = await post();
      assert.equal(committed.revision, 1);
      assert.match((await reader.read()).value, /data: changed/u);
      assert.deepEqual(await post(), committed);
      assert.deepEqual(await (await get('?since=0')).json(), committed);
      assert.deepEqual(rows(await (await get('?since=1')).json()), emptyRows());
    } finally {
      controller.abort();
      server.closeAllConnections();
      server.close();
      process.env = previous;
    }
  },

  async 'new accounts read as empty without creating a row'() {
    const account = newAccount();
    const full = await readWorkspace(account);
    assert.deepEqual([full.revision, full.reset, full.removed], [0, true, {}]);
    assert.deepEqual(rows(full), emptyRows());
    validateSyncPayload(full.payload);
    assert.equal((await readWorkspace(account, 0)).reset, false);
    assert.equal((await readWorkspace(account, 3)).reset, true, 'A reader ahead of the server must reset.');
    const [count] = await sql`SELECT count(*)::int AS n FROM workspaces WHERE account_id = ${account}`;
    assert.equal(count.n, 0);
  },

  async 'all collections round-trip and deltas hold only changed rows'() {
    const account = newAccount();
    const seed = {
      projects: [project('p1')],
      sections: [{ ...base('s1'), projectId: 'p1', name: 'Section', order: 0 }],
      tasks: [task('t1', { projectId: 'p1', sectionId: 's1' }), task('t2')],
      reminders: [{
        ...base('r1'), taskId: 't1', type: 'TIME', timeAt: 1_900_000_000_000, offsetMinutes: null,
        locationId: null, locationTriggerType: null, enabled: true, ephemeral: false,
      }],
      locations: [{ ...base('l1'), label: 'Home', address: '1 Test St', lat: 1.25, lng: -2.5, radiusMeters: 100 }],
    };
    const first = await writeWorkspace(account, mutation(0, { changes: seed }));
    assert.deepEqual([first.revision, first.reset, first.removed], [1, false, {}]);
    assert.deepEqual(rows(first), seed);

    const second = await writeWorkspace(account, mutation(1, {
      changes: { tasks: [task('t2', { deletedAt: 5, updatedAt: 5 })] }, removed: { locations: ['l1'] },
    }));
    assert.equal(second.revision, 2);
    assert.deepEqual(rows(second), { ...emptyRows(), tasks: [task('t2', { deletedAt: 5, updatedAt: 5 })] });
    assert.deepEqual(second.removed, { locations: ['l1'] });
    assert.deepEqual(await readWorkspace(account, 1), second);
    assert.deepEqual(await readWorkspace(account, '1'), second);

    const full = await readWorkspace(account);
    assert.deepEqual([full.revision, full.reset, full.removed], [2, true, {}]);
    assert.deepEqual(full.payload.tasks.map((row) => row.id), ['t1', 't2']);
    assert.deepEqual(full.payload.locations, []);
    validateSyncPayload(full.payload);
    assert.deepEqual(rows(await readWorkspace(account, 2)), emptyRows());
  },

  async 'completion, retries and reopen share a revision with their effects'() {
    const account = newAccount();
    const timeZone = 'America/New_York';
    const dueAt = Date.parse('2026-03-07T14:00Z');
    const nextDue = Date.parse('2026-03-08T13:00Z');
    const original = task('daily', { dueAt, recurringRule: 'FREQ=DAILY' });
    const done = { ...original, status: 'COMPLETED', completedAt: dueAt, updatedAt: dueAt };
    const child = task('child', { parentTaskId: original.id });
    const reminder = {
      ...base('fixed'), taskId: original.id, type: 'TIME', timeAt: dueAt - 60000, offsetMinutes: null,
      locationId: null, locationTriggerType: null, enabled: true, ephemeral: false,
    };
    await writeWorkspace(account, mutation(0, { changes: { tasks: [original, child] } }));
    const complete = mutation(1, { timeZone, changes: { tasks: [done], reminders: [reminder] } });
    const result = await writeWorkspace(account, complete);
    assert.equal(result.revision, 2);
    validateSyncPayload(result.payload);
    assert.deepEqual(await readWorkspace(account, 1), result);
    assert.deepEqual(await writeWorkspace(account, complete), result);
    await assert.rejects(writeWorkspace(account, { ...complete, timeZone: 'UTC' }), { code: 'mutation_id_reused' });
    await assert.rejects(writeWorkspace(account, { ...complete, mutationId: crypto.randomUUID() }), { code: 'revision_conflict' });
    assert.equal(result.payload.tasks.length, 3);
    assert.equal(result.payload.tasks.find(t => t.id === child.id).status, 'COMPLETED');
    const successor = result.payload.tasks.find(t => t.status === 'OPEN');
    assert.equal(successor.dueAt, nextDue);
    const copy = result.payload.reminders.find(r => r.taskId === successor.id);
    assert.equal(copy.timeAt, nextDue - 60000);
    // The other device also completed the same task while offline. Its rebase
    // can update completedAt, but must not generate another occurrence.
    await writeWorkspace(account, mutation(2, { timeZone, changes: { tasks: [{ ...done, completedAt: dueAt + 1 }] } }));
    assert.equal((await readWorkspace(account)).payload.tasks.length, 3);
    const reopened = await writeWorkspace(account, mutation(3, {
      timeZone, changes: { tasks: [{ ...original, updatedAt: dueAt + 2 }] },
    }));
    assert.equal(reopened.revision, 4);
    assert.equal(reopened.payload.tasks.find(t => t.id === child.id).status, 'OPEN');
    assert.equal(reopened.payload.tasks.find(t => t.id === successor.id).deletedAt, dueAt + 2);
    assert.deepEqual(reopened.removed.reminders, [copy.id]);
    assert.deepEqual((await readWorkspace(account)).payload.reminders, [reminder]);
  },

  async 'imported history stays intact while offline creation triggers recurrence and protects later edits'() {
    const account = newAccount();
    const completed = task('historic', {
      dueAt: 1000, recurringRule: 'FREQ=DAILY', status: 'COMPLETED', completedAt: 1000,
    });
    const first = await writeWorkspace(account, mutation(0, { changes: { tasks: [completed] } }));
    assert.deepEqual(first.payload.tasks, [completed]);
    const local = { ...completed, id: 'new' };
    const save = (n, ...tasks) => writeWorkspace(account, mutation(n, { timeZone: 'UTC', changes: { tasks } }));
    const created = await save(1, local);
    const next = created.payload.tasks.find(t => t.status === 'OPEN');
    const edited = { ...next, title: 'Keep this change', updatedAt: 2000 };
    await save(2, edited);
    await save(3, { ...local, status: 'OPEN', completedAt: null, updatedAt: 3000 });
    await save(4, { ...local, completedAt: 4000, updatedAt: 4000 });
    const full = await readWorkspace(account);
    assert.equal(full.payload.tasks.length, 3);
    assert.deepEqual(full.payload.tasks.find(t => t.id === next.id), edited);
    assert.deepEqual(full.payload.tasks.find(t => t.id === completed.id), completed);
  },

  async 'explicit child reopens win over parent completion in the same batch'() {
    const account = newAccount();
    const parent = task('parent');
    const child = task('child', { parentTaskId: parent.id, recurringRule: 'FREQ=DAILY', dueAt: 1000 });
    const save = (n, ...tasks) => writeWorkspace(account, mutation(n, { timeZone: 'UTC', changes: { tasks } }));
    const complete = t => ({ ...t, status: 'COMPLETED', completedAt: 2000, updatedAt: 2000 });
    await save(0, parent, child);
    await assert.rejects(writeWorkspace(account, mutation(1, { changes: { tasks: [complete(child)] } })),
      { code: 'invalid_request' });
    await assert.rejects(save(1, { ...child, status: 'COMPLETED' }), { code: 'invalid_request' });
    const done = await save(1, complete(child));
    const next = done.payload.tasks.find(t => t.id !== child.id);
    const delta = await save(2, complete(parent), { ...child, updatedAt: 3000 });
    assert.equal(delta.payload.tasks.length, 3);
    assert.equal(delta.payload.tasks.find(t => t.id === next.id).deletedAt, 3000);
    assert.equal(delta.payload.tasks.find(t => t.id === child.id).status, 'OPEN');
    assert.equal(delta.payload.tasks.find(t => t.id === parent.id).status, 'COMPLETED');
  },

  async 'unusual text and unknown scalar fields survive'() {
    const account = newAccount();
    const row = task('id "quoted", {braces} \\ \u{1f525}', {
      title: 'nul \0, lone \ud800, quote ", slash \\, NULL', description: '{a,b}\n', order: 1, futureField: 'kept',
    });
    await writeWorkspace(account, mutation(0, { changes: { tasks: [row] } }));
    assert.deepEqual((await readWorkspace(account)).payload.tasks, [row]);
    await writeWorkspace(account, mutation(1, { removed: { tasks: [row.id] } }));
    assert.deepEqual((await readWorkspace(account, 1)).removed, { tasks: [row.id] });
  },

  async 'accounts are isolated even with shared IDs'() {
    const [left, right] = [newAccount(), newAccount()];
    const mutationId = crypto.randomUUID();
    await writeWorkspace(left, mutation(0, { mutationId, changes: { projects: [project('same', { name: 'Left' })] } }));
    await writeWorkspace(right, mutation(0, { mutationId, changes: { projects: [project('same', { name: 'Right' })] } }));
    await writeWorkspace(left, mutation(1, { removed: { projects: ['same'] } }));
    assert.deepEqual((await readWorkspace(left)).payload.projects, []);
    const other = await readWorkspace(right, 0);
    assert.equal(other.revision, 1);
    assert.equal(other.payload.projects[0].name, 'Right');
    assert.deepEqual(other.removed, {});
  },

  async 'stale and future bases conflict without side effects'() {
    const account = newAccount();
    await writeWorkspace(account, mutation(0, { changes: { projects: [project('p1')] } }));
    const before = await readWorkspace(account);
    for (const baseRevision of [0, 2]) {
      const rejected = mutation(baseRevision, { removed: { projects: ['p1'] } });
      await assert.rejects(writeWorkspace(account, rejected), { statusCode: 409, code: 'revision_conflict' });
    }
    assert.deepEqual(await readWorkspace(account), before);
    assert.equal(await receiptCount(account), 1);
    await assert.rejects(writeWorkspace(newAccount(), mutation(4)), { code: 'revision_conflict' });
  },

  async 'replay is applied once and returns the current delta'() {
    const account = newAccount();
    const create = mutation(0, { changes: { projects: [project('p1')] } });
    const first = await writeWorkspace(account, create);
    assert.deepEqual(await writeWorkspace(account, structuredClone(create)), first);

    await writeWorkspace(account, mutation(1, { changes: { projects: [project('p1', { name: 'Newer' })] } }));
    const reordered = {
      changes: { projects: [Object.fromEntries(Object.entries(project('p1')).reverse())] },
      mutationId: create.mutationId.toUpperCase(),
      baseRevision: 0,
    };
    const replay = await writeWorkspace(account, reordered);
    assert.equal(replay.revision, 2);
    assert.equal(replay.payload.projects[0].name, 'Newer', 'Replay overwrote a later edit.');

    await assert.rejects(
      writeWorkspace(account, { ...create, changes: { projects: [project('p1', { name: 'Different' })] } }),
      { statusCode: 409, code: 'mutation_id_reused' },
    );
    assert.equal((await readWorkspace(account)).revision, 2);
  },

  async 'no-op writes do not advance the revision'() {
    const account = newAccount();
    await writeWorkspace(account, mutation(0, { changes: { projects: [project('p1')] } }));
    for (const body of [{}, { changes: { projects: [project('p1')] } }, { removed: { tasks: ['missing'] } }]) {
      const result = await writeWorkspace(account, mutation(1, body));
      assert.deepEqual([result.revision, result.removed, rows(result)], [1, {}, emptyRows()]);
    }
  },

  async 'a removed ID can be created again'() {
    const account = newAccount();
    await writeWorkspace(account, mutation(0, { changes: { projects: [project('p1')] } }));
    await writeWorkspace(account, mutation(1, { removed: { projects: ['p1'] } }));
    await writeWorkspace(account, mutation(2, { changes: { projects: [project('p1', { name: 'Again' })] } }));
    const delta = await readWorkspace(account, 1);
    assert.deepEqual(delta.removed, {});
    assert.equal(delta.payload.projects[0].name, 'Again');
  },

  async 'concurrent writers on one base commit exactly once'() {
    const account = newAccount();
    for (const baseRevision of [0, 1]) {
      const results = await Promise.allSettled(Array.from({ length: 12 }, (_, index) => writeWorkspace(
        account, mutation(baseRevision, { changes: { projects: [project(`p${baseRevision}-${index}`)] } }),
      )));
      const failures = results.filter((result) => result.status === 'rejected');
      assert.equal(failures.length, 11);
      for (const failure of failures) assert.equal(failure.reason.code, 'revision_conflict');
    }
    const full = await readWorkspace(account);
    assert.deepEqual([full.revision, full.payload.projects.length], [2, 2]);
  },

  async 'concurrent copies of one mutation all succeed once'() {
    const account = newAccount();
    const body = mutation(0, { changes: { projects: [project('p1')] } });
    const results = await Promise.all(Array.from({ length: 12 }, () => writeWorkspace(account, body)));
    for (const result of results) assert.deepEqual(result, results[0]);
    assert.equal(results[0].revision, 1);
    assert.equal(await receiptCount(account), 1);
  },

  async 'a late failure rolls back every step'() {
    const account = newAccount();
    await writeWorkspace(account, mutation(0, { changes: { projects: [project('p1')] } }));
    const before = await readWorkspace(account);
    const completed = task('t1', { dueAt: 1000, recurringRule: 'FREQ=DAILY', status: 'COMPLETED', completedAt: 1000 });
    const body = mutation(1, { timeZone: 'UTC', changes: { tasks: [completed] }, removed: { projects: ['p1'] } });
    await sql`ALTER TABLE workspace_mutations ADD CONSTRAINT fail_now CHECK (created_at IS NULL) NOT VALID`;
    try {
      await assert.rejects(writeWorkspace(account, body), { statusCode: 503, code: 'workspace_unavailable' });
    } finally {
      await sql`ALTER TABLE workspace_mutations DROP CONSTRAINT fail_now`;
    }
    assert.deepEqual(await readWorkspace(account), before);
    const accepted = await writeWorkspace(account, body);
    assert.equal(accepted.revision, 2, 'The same mutation must succeed on retry.');
    assert.equal(accepted.payload.tasks.length, 2, 'Exactly one successor must survive the retry.');
  },

  async 'pruned removal history forces a reset only for old readers'() {
    const account = newAccount();
    await writeWorkspace(account, mutation(0, { changes: { projects: [project('p1'), project('p2')] } }));
    const removal = mutation(1, { removed: { projects: ['p1'] } });
    await writeWorkspace(account, removal);
    await sql`UPDATE workspace_removals SET removed_at = now() - INTERVAL '91 days' WHERE account_id = ${account}`;
    await sql`UPDATE workspace_mutations SET created_at = now() - INTERVAL '31 days' WHERE account_id = ${account}`;
    await writeWorkspace(account, mutation(2, { changes: { projects: [project('p3')] } }));

    const old = await readWorkspace(account, 1);
    assert.deepEqual([old.revision, old.reset, old.removed], [3, true, {}]);
    assert.deepEqual(old.payload.projects.map((row) => row.id), ['p2', 'p3']);
    const recent = await readWorkspace(account, 2);
    assert.equal(recent.reset, false);
    assert.deepEqual(recent.payload.projects.map((row) => row.id), ['p3']);
    assert.equal(await receiptCount(account), 1);
    await assert.rejects(writeWorkspace(account, removal), { code: 'revision_conflict' });
  },

  async 'a large first upload fits in one commit and oversized removal history resets'() {
    const account = newAccount();
    const tasks = Array.from({ length: 65 }, (_, i) => task('initial-' + i, { description: 'x'.repeat(62_000) }));
    const seed = mutation(0, { changes: { tasks } });
    assert.ok(Buffer.byteLength(JSON.stringify(seed)) > 2 * 1024 * 1024);
    const first = await writeWorkspace(account, seed);
    assert.equal(first.revision, 1);
    assert.equal(first.payload.tasks.length, tasks.length);
    await sql`
      INSERT INTO workspace_removals (account_id, collection, entity_id, revision)
      SELECT ${account}, 'tasks', repeat('x', 240) || n, 1 FROM generate_series(1, 1500) AS n
    `;
    const delta = await readWorkspace(account, 0);
    assert.equal(delta.reset, true);
    assert.deepEqual(delta.removed, {});
    assert.deepEqual(delta.payload.tasks, first.payload.tasks);
  },

  async 'workspace limits are enforced across writes'() {
    const account = newAccount();
    const projects = Array.from({ length: 6_000 }, (_, index) => project(`p${index}`));
    await writeWorkspace(account, mutation(0, { changes: { projects } }));
    const extra = projects.map((row) => ({ ...row, id: `extra-${row.id}` }));
    await assert.rejects(writeWorkspace(account, mutation(1, { changes: { projects: extra } })),
      { statusCode: 413, code: 'workspace_too_large' });

    const large = newAccount();
    const batch = (name) => Array.from({ length: 30 }, (_, index) => task(`${name}${index}`, { description: 'x'.repeat(60_000) }));
    await writeWorkspace(large, mutation(0, { changes: { tasks: batch('a') } }));
    await writeWorkspace(large, mutation(1, { changes: { tasks: batch('b') } }));
    await assert.rejects(writeWorkspace(large, mutation(2, { changes: { tasks: batch('c') } })),
      { statusCode: 413, code: 'workspace_too_large' });
    assert.equal((await readWorkspace(large)).revision, 2);
  },

  async 'clients that pull at different times converge while writers race'() {
    const account = newAccount();
    const clients = Array.from({ length: 4 }, () => ({ revision: null, rows: new Map() }));
    await Promise.all(clients.map(async (client, clientIndex) => {
      apply(client, await readWorkspace(account));
      for (let step = 0; step < 25; step += 1) {
        const id = `p${(step * 7 + clientIndex * 3) % 10}`;
        const remove = client.rows.has(id) && (step + clientIndex) % 3 === 0;
        const body = mutation(client.revision, remove
          ? { removed: { projects: [id] } }
          : { changes: { projects: [project(id, { name: `${clientIndex}-${step}` })] } });
        try {
          apply(client, await writeWorkspace(account, body));
        } catch (error) {
          assert.equal(error.code, 'revision_conflict');
          apply(client, await readWorkspace(account, client.revision));
        }
      }
    }));
    const full = await readWorkspace(account);
    assert.ok(full.revision >= 25);
    const expected = new Map(full.payload.projects.map((row) => [row.id, row]));
    for (const client of clients) {
      apply(client, await readWorkspace(account, client.revision));
      assert.equal(client.revision, full.revision);
      assert.deepEqual(client.rows, expected);
    }
  },
};

try {
  if (process.env.EXPECTED_NEON_BRANCH_ID) {
    const [branch] = await admin.unsafe("SELECT current_setting('neon.branch_id', true) AS id");
    if (branch.id !== process.env.EXPECTED_NEON_BRANCH_ID) {
      throw new Error('DATABASE_URL is not the expected disposable Neon branch.');
    }
  }
  await admin`CREATE SCHEMA ${admin(schema)}`;
  schemaCreated = true;
  const integrationUrl = new URL(process.env.DATABASE_URL);
  integrationUrl.hostname = integrationUrl.hostname.replace('-pooler.', '.');
  sql = postgres(integrationUrl.toString(), {
    max: 8,
    prepare: false,
    onnotice: () => {},
    connection: {
      application_name: 'emberlist-workspace-integration-test',
      options: `-c search_path=${schema}`,
    },
  });
  const [current] = await sql`SELECT current_schema() AS name`;
  assert.equal(current.name, schema, 'Disposable schema search_path was not applied.');
  setWorkspaceSqlForTests(sql);

  for (const [name, run] of Object.entries(tests)) {
    await run();
    process.stdout.write(`ok - ${name}\n`);
  }
  process.stdout.write(`Workspace Postgres integration passed: ${Object.keys(tests).length} scenarios.\n`);
} finally {
  setWorkspaceSqlForTests(null);
  if (sql) await sql.end({ timeout: 5 });
  if (schemaCreated) await admin`DROP SCHEMA ${admin(schema)} CASCADE`;
  await admin.end({ timeout: 5 });
}

function apply(client, envelope) {
  if (envelope.reset) client.rows.clear();
  for (const id of envelope.removed.projects ?? []) client.rows.delete(id);
  for (const row of envelope.payload.projects) client.rows.set(row.id, row);
  client.revision = envelope.revision;
}

async function receiptCount(account) {
  const [row] = await sql`SELECT count(*)::int AS n FROM workspace_mutations WHERE account_id = ${account}`;
  return row.n;
}

function newAccount() {
  return `integration-${crypto.randomUUID()}`;
}

function mutation(baseRevision, overrides = {}) {
  return { baseRevision, mutationId: crypto.randomUUID(), changes: {}, removed: {}, ...overrides };
}

function rows(envelope) {
  return Object.fromEntries(WORKSPACE_COLLECTIONS.map((name) => [name, envelope.payload[name]]));
}

function emptyRows() {
  return Object.fromEntries(WORKSPACE_COLLECTIONS.map((name) => [name, []]));
}

function base(id) {
  return { id, createdAt: 1, updatedAt: 1, deletedAt: null };
}

function project(id, overrides = {}) {
  return {
    ...base(id), name: 'Project', color: '#000', favorite: false, order: 0, archived: false, viewPreference: null,
    ...overrides,
  };
}

function task(id, overrides = {}) {
  return {
    ...base(id), title: 'Task', description: '', projectId: null, sectionId: null, priority: 'P4', dueAt: null,
    allDay: false, deadlineAt: null, deadlineAllDay: false, recurringRule: null, deadlineRecurringRule: null,
    status: 'OPEN', completedAt: null, parentTaskId: null, locationId: null, locationTriggerType: null, order: 0,
    ...overrides,
  };
}
