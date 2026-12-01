'use strict';
const { tx } = require('../db');
const { E, AppError } = require('../errors');
const { toBrief } = require('./shape');

function createFriendsService({ pool, events, notifications }) {
  const briefOf = async (db, id) => toBrief((await db.query('select id, handle, name, color from users where id = $1', [id])).rows[0]);
  const pairWhere = `least(requester_id, addressee_id) = least($1::uuid, $2::uuid) and greatest(requester_id, addressee_id) = greatest($1::uuid, $2::uuid)`;

  return {
    async list(me) {
      const r = await pool.query(
        `select u.id, u.handle, u.name, u.color, f.responded_at as since
           from friendships f
           join users u on u.id = case when f.requester_id = $1 then f.addressee_id else f.requester_id end
          where f.status = 'accepted' and $1 in (f.requester_id, f.addressee_id) and u.status = 'active'
          order by lower(u.name)`, [me]);
      return r.rows.map(x => ({ ...toBrief(x), since: x.since }));
    },

    async requests(me) {
      const r = await pool.query(
        `select f.id as request_id, f.created_at, (f.addressee_id = $1) as incoming, u.id, u.handle, u.name, u.color
           from friendships f
           join users u on u.id = case when f.requester_id = $1 then f.addressee_id else f.requester_id end
          where f.status = 'pending' and $1 in (f.requester_id, f.addressee_id) and u.status = 'active'
          order by f.created_at desc`, [me]);
      return r.rows.map(x => ({ requestId: x.request_id, direction: x.incoming ? 'incoming' : 'outgoing', createdAt: x.created_at, user: toBrief(x) }));
    },

    // Sends a request. If they already asked you, this accepts it instead.
    async sendRequest(me, handle) {
      const t = await pool.query(
        `select u.id, u.handle, u.name, u.color from users u
          where lower(u.handle) = lower($2) and u.status = 'active' and ${'not exists (select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = u.id) or (b.blocker_id = u.id and b.blocked_id = $1))'}`,
        [me, handle]);
      if (!t.rowCount) throw E.notFound('User not found');
      const target = t.rows[0];
      if (target.id === me) throw E.badRequest('self_request', 'You cannot add yourself');

      return tx(pool, async (c) => {
        const ex = await c.query(`select * from friendships where ${pairWhere} for update`, [me, target.id]);
        if (ex.rowCount) {
          const f = ex.rows[0];
          if (f.status === 'accepted') return { result: 'already_friends', user: toBrief(target) };
          if (f.requester_id === me) return { result: 'already_requested', user: toBrief(target) };
          await c.query("update friendships set status = 'accepted', responded_at = now() where id = $1", [f.id]);
          await events.notify(c, [target.id], { type: 'friend.accepted', user: await briefOf(c, me) });
          await notifications.create(c, { userId: target.id, type: 'friend_accepted', actorId: me });
          await c.query("delete from notifications where user_id = $1 and type = 'friend_request' and actor_id = $2", [me, target.id]);
          return { result: 'accepted', user: toBrief(target) };
        }
        const pending = await c.query("select count(*)::int n from friendships where requester_id = $1 and status = 'pending'", [me]);
        if (pending.rows[0].n >= 50) throw new AppError(429, 'too_many_requests', 'Too many pending requests. Wait for replies first.');
        await c.query('insert into friendships(requester_id, addressee_id) values ($1,$2)', [me, target.id]);
        await events.notify(c, [target.id], { type: 'friend.request', user: await briefOf(c, me) });
        await notifications.create(c, { userId: target.id, type: 'friend_request', actorId: me });
        return { result: 'requested', user: toBrief(target) };
      });
    },

    async accept(me, requestId) {
      await tx(pool, async (c) => {
        const r = await c.query(
          "update friendships set status = 'accepted', responded_at = now() where id = $1 and addressee_id = $2 and status = 'pending' returning requester_id", [requestId, me]);
        if (!r.rowCount) throw E.notFound('Request not found');
        await events.notify(c, [r.rows[0].requester_id], { type: 'friend.accepted', user: await briefOf(c, me) });
        await notifications.create(c, { userId: r.rows[0].requester_id, type: 'friend_accepted', actorId: me });
        // the request notification is now settled
        await c.query("delete from notifications where user_id = $1 and type = 'friend_request' and actor_id = $2", [me, r.rows[0].requester_id]);
      });
    },
    // Decline (if it was sent to you) or cancel (if you sent it).
    async declineOrCancel(me, requestId) {
      const r = await pool.query("delete from friendships where id = $1 and status = 'pending' and $2 in (requester_id, addressee_id) returning requester_id, addressee_id", [requestId, me]);
      if (!r.rowCount) throw E.notFound('Request not found');
      await pool.query("delete from notifications where type = 'friend_request' and user_id = $1 and actor_id = $2", [r.rows[0].addressee_id, r.rows[0].requester_id]);
    },
    async remove(me, otherId) {
      const r = await pool.query(`delete from friendships where status = 'accepted' and ${pairWhere}`, [me, otherId]);
      if (!r.rowCount) throw E.notFound('You are not friends with this person');
    },

    async listBlocks(me) {
      const r = await pool.query(
        `select u.id, u.handle, u.name, u.color, b.created_at from blocks b join users u on u.id = b.blocked_id
          where b.blocker_id = $1 and u.status = 'active' order by b.created_at desc`, [me]);
      return r.rows.map(x => ({ ...toBrief(x), blockedAt: x.created_at }));
    },
    async block(me, targetId) {
      if (targetId === me) throw E.badRequest('self_block', 'You cannot block yourself');
      const t = await pool.query("select 1 from users where id = $1 and status = 'active'", [targetId]);
      if (!t.rowCount) throw E.notFound('User not found');
      await tx(pool, async (c) => {
        await c.query('insert into blocks(blocker_id, blocked_id) values ($1,$2) on conflict do nothing', [me, targetId]);
        await c.query(`delete from friendships where ${pairWhere}`, [me, targetId]);
      });
    },
    async unblock(me, targetId) {
      await pool.query('delete from blocks where blocker_id = $1 and blocked_id = $2', [me, targetId]);
    },
  };
}

module.exports = { createFriendsService };
