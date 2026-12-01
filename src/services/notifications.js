'use strict';
// Things that happened to you. create() is called inside the transaction of whatever caused it,
// so the notification and the live push only exist if that action really committed.
const { toBrief } = require('./shape');

const out = (n) => ({
  id: n.id, type: n.type, postId: n.post_id, data: n.data, readAt: n.read_at, createdAt: n.created_at,
  actor: n.actor_id ? toBrief({ id: n.actor_id, handle: n.a_handle, name: n.a_name, color: n.a_color }) : null,
});

function createNotificationsService({ pool, events }) {
  const COLS = `n.*, a.handle as a_handle, a.name as a_name, a.color as a_color`;
  return {
    async create(db, { userId, type, actorId, postId, data }) {
      if (actorId && actorId === userId) return null;
      const ins = await db.query('insert into notifications (user_id, type, actor_id, post_id, data) values ($1,$2,$3,$4,$5) returning id',
        [userId, type, actorId || null, postId || null, data || {}]);
      const r = await db.query(`select ${COLS} from notifications n left join users a on a.id = n.actor_id where n.id = $1`, [ins.rows[0].id]);
      await events.notify(db, [userId], { type: 'notification', notification: out(r.rows[0]) });
      return r.rows[0];
    },
    // Removes the notification a like caused when the like is taken back.
    async retract(db, { userId, type, actorId, postId }) {
      await db.query('delete from notifications where user_id = $1 and type = $2 and actor_id = $3 and post_id = $4', [userId, type, actorId, postId]);
    },
    async list(me, { before, limit }) {
      const vals = [me, limit + 1];
      const w = before ? (vals.push(before), 'and n.id < $3') : '';
      const [r, u] = await Promise.all([
        pool.query(`select ${COLS} from notifications n left join users a on a.id = n.actor_id
                     where n.user_id = $1 and (n.actor_id is null or a.status = 'active') ${w} order by n.id desc limit $2`, vals),
        pool.query('select count(*)::int n from notifications where user_id = $1 and read_at is null', [me]),
      ]);
      const more = r.rows.length > limit, rows = r.rows.slice(0, limit);
      return { notifications: rows.map(out), unread: u.rows[0].n, nextBefore: more ? rows[rows.length - 1].id : null };
    },
    async markAllRead(me) {
      const r = await pool.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [me]);
      return { marked: r.rowCount };
    },
  };
}

module.exports = { createNotificationsService };
