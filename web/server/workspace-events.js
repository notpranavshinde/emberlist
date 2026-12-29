import postgres from 'postgres';

// A direct session is required for LISTEN. The regular API can use a
// transaction pooler. One short-lived connection per visible owner device.
export async function streamWorkspaceEvents(res) {
  const url = process.env.WORKSPACE_LISTEN_URL;
  if (!url) {
    res.statusCode = 204;
    res.end();
    return;
  }

  const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 5 });
  let subscription;
  let timeout;
  try {
    const closed = new Promise(resolve => res.once('close', resolve));
    subscription = await sql.listen('emberlist_workspace', () => {
      if (!res.destroyed && res.headersSent) res.write('data: changed\n\n');
    });
    if (res.destroyed) return;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    // Catch up after subscribing so commits racing the handshake are covered.
    res.write('retry: 1500\ndata: ready\n\n');
    await Promise.race([closed, new Promise(resolve => { timeout = setTimeout(resolve, 45000); })]);
    if (!res.destroyed) res.end();
  } finally {
    clearTimeout(timeout);
    await subscription?.unlisten().catch(() => {});
    await sql.end({ timeout: 1 });
  }
}
