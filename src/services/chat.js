'use strict';
const { tx } = require('../db');
const { E } = require('../errors');
const { toBrief } = require('./shape');
const { msgOut } = require('./treats');

const PAIR = (a, b) => `least(${a}.sender_id, ${a}.recipient_id) = least($1::uuid, ${b}) and greatest(${a}.sender_id, ${a}.recipient_id) = greatest($1::uuid, ${b})`;

function createChatService({ pool, events }) {
  async function assertCanChat(db, me, other) {
    const r = await db.query(
      `select u.id, u.handle, u.name, u.color,
              exists (select 1 from friendships f where f.status = 'accepted'
                 and least(f.requester_id, f.addressee_id) = least($1::uuid, u.id) and greatest(f.requester_id, f.addressee_id) = greatest($1::uuid, u.id)) as friends,
              exists (select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = u.id) or (b.blocker_id = u.id and b.blocked_id = $1)) as blocked
         from users u where u.id = $2 and u.status = 'active'`, [me, other]);
    const u = r.rows[0];
    if (!u || u.blocked || !u.friends) throw E.notFound('Chat not found');
    return u;
  }

  return {
    async conversations(me) {
      const r = await pool.query(
        `select u.id, u.handle, u.name, u.color, lm.id as last_id, lm.sender_id as last_sender, lm.kind as last_kind, lm.body as last_body,
                lm.created_at as last_at, coalesce(un.n, 0) as unread
           from users u
           join friendships f on f.status = 'accepted' and $1 in (f.requester_id, f.addressee_id) and u.id in (f.requester_id, f.addressee_id)
           join lateral (select * from messages m where ${PAIR('m', 'u.id')} order by m.id desc limit 1) lm on true
           left join lateral (select count(*)::int n from messages m where m.sender_id = u.id and m.recipient_id = $1 and m.read_at is null) un on true
          where u.status = 'active' and u.id <> $1
            and not exists (select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = u.id) or (b.blocker_id = u.id and b.blocked_id = $1))
          order by lm.id desc`, [me]);
      const chats = r.rows.map(x => ({ user: toBrief(x), unread: x.unread, last: { id: x.last_id, senderId: x.last_sender, kind: x.last_kind, body: x.last_body, createdAt: x.last_at } }));
      return { chats, unreadTotal: chats.reduce((n, c) => n + c.unread, 0) };
    },

    async history(me, other, { before, limit }) {
      await assertCanChat(pool, me, other);
      const vals = [me, other, limit + 1];
      const w = before ? (vals.push(before), 'and m.id < $4') : '';
      const r = await pool.query(`select m.* from messages m where ${PAIR('m', '$2')} ${w} order by m.id desc limit $3`, vals);
      const more = r.rows.length > limit;
      const rows = r.rows.slice(0, limit);
      return { messages: rows.reverse().map(msgOut), nextBefore: more ? rows[0].id : null };
    },

    async send(me, other, body) {
      return tx(pool, async (c) => {
        await assertCanChat(c, me.id, other);
        const m = msgOut((await c.query("insert into messages (sender_id, recipient_id, body) values ($1,$2,$3) returning *", [me.id, other, body])).rows[0]);
        await events.notify(c, [other], { type: 'message.new', message: m, from: toBrief(me) });
        return m;
      });
    },

    async markRead(me, other) {
      return tx(pool, async (c) => {
        await assertCanChat(c, me, other);
        const r = await c.query('update messages set read_at = now() where sender_id = $2 and recipient_id = $1 and read_at is null returning id', [me, other]);
        if (r.rowCount) await events.notify(c, [other], { type: 'message.read', by: me, upTo: Math.max(...r.rows.map(x => Number(x.id))) });
        return { marked: r.rowCount };
      });
    },
  };
}

module.exports = { createChatService };
