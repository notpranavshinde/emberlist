let sqlPromise;

export function setWorkspaceSqlForTests(sql) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Workspace database injection is test-only.');
  sqlPromise = sql ? Promise.resolve(sql) : undefined;
}

export async function getWorkspaceSql() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
  if (!sqlPromise) {
    sqlPromise = import('postgres').then(({ default: postgres }) => postgres(process.env.DATABASE_URL, {
      max: 4,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false,
    }));
  }
  return sqlPromise;
}

export async function closeWorkspaceSql() {
  if (!sqlPromise) return;
  const sql = await sqlPromise;
  sqlPromise = undefined;
  await sql.end({ timeout: 5 });
}
