'use strict';
// Live updates. Events are sent with Postgres NOTIFY, so they reach people connected to ANY copy of the server.
// The notification is queued inside the same transaction and only goes out if it commits.
const CHANNEL = 'treat_events';

function createEvents({ pool, cfg }) {
  const conns = new Map(); // userId -> Set of { res, sid }
  let listener = null, starting = false, closed = false, retry = null;

  async function startListener() {
    if (listener || starting || closed) return;
    starting = true;
    try {
      const c = await pool.connect();
      c.on('notification', (m) => {
        if (m.channel !== CHANNEL) return;
        let p; try { p = JSON.parse(m.payload); } catch { return; }
        for (const uid of p.to) for (const conn of conns.get(uid) || []) {
          conn.res.write(`event: ${p.event.type}\ndata: ${JSON.stringify(p.event)}\n\n`);
        }
      });
      const drop = () => { if (listener === c) { listener = null; try { c.release(true); } catch {} if (!closed && conns.size) retry = setTimeout(startListener, 2000); } };
      c.on('error', drop); c.on('end', drop);
      await c.query(`LISTEN ${CHANNEL}`);
      listener = c;
    } catch (e) {
      console.error('[treat] event listener failed, retrying:', e.message);
      if (!closed) retry = setTimeout(startListener, 2000);
    } finally { starting = false; }
  }

  return {
    // db may be a pool or a transaction client
    async notify(db, userIds, event) {
      const to = [...new Set(userIds)];
      if (!to.length) return;
      await db.query('select pg_notify($1, $2)', [CHANNEL, JSON.stringify({ to, event })]);
    },

    subscribe(userId, res, sid, isStillValid) {
      startListener();
      const set = conns.get(userId) || new Set();
      conns.set(userId, set);
      const conn = { res, sid };
      set.add(conn);
      while (set.size > 5) { const oldest = set.values().next().value; set.delete(oldest); oldest.res.end(); } // cap per user
      res.write('retry: 3000\n\n');
      res.write(`event: ready\ndata: {}\n\n`);
      const beat = setInterval(() => res.write(': ping\n\n'), 25000);
      // Close the stream if the session is revoked or the account is suspended.
      const check = setInterval(async () => { try { if (!(await isStillValid())) res.end(); } catch {} }, 60000);
      const cleanup = () => { clearInterval(beat); clearInterval(check); set.delete(conn); if (!set.size) conns.delete(userId); };
      res.on('close', cleanup);
    },

    async close() {
      closed = true; clearTimeout(retry);
      for (const set of conns.values()) for (const c of set) c.res.end();
      conns.clear();
      if (listener) { const l = listener; listener = null; try { l.release(true); } catch {} }
    },
  };
}

module.exports = { createEvents };
