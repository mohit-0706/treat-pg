'use strict';
const { tx } = require('../db');
const { E, AppError } = require('../errors');
const { toBrief } = require('./shape');
const { balanceOf } = require('./wallet');

const NOT_BLOCKED = `not exists (select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = $2) or (b.blocker_id = $2 and b.blocked_id = $1))`;
const AREFRIENDS = `exists (select 1 from friendships f where f.status = 'accepted'
  and least(f.requester_id, f.addressee_id) = least($1::uuid, $2::uuid) and greatest(f.requester_id, f.addressee_id) = greatest($1::uuid, $2::uuid))`;

const treatOut = (t) => ({ id: t.id, senderId: t.sender_id, recipientId: t.recipient_id, treat: t.treat_type, emoji: t.emoji, name: t.name, cost: t.cost, note: t.note, createdAt: t.created_at });
const msgOut = (m) => ({ id: m.id, senderId: m.sender_id, recipientId: m.recipient_id, kind: m.kind, body: m.body, treatId: m.treat_id, createdAt: m.created_at, readAt: m.read_at });

function createTreatsService({ pool, events, notifications }) {
  return {
    async catalog() {
      const r = await pool.query('select id, name, emoji, cost from treat_types where active order by sort, cost');
      return r.rows;
    },

    // The sender pays the full price; the receiver gets half back (rounded up), so two accounts can't farm coins.
    async send(me, { to, treatId, note }) {
      return tx(pool, async (c) => {
        // Lock the sender's row so two treats sent at the same moment can't both spend the same coins.
        await c.query('select 1 from users where id = $1 for update', [me.id]);
        const t = await c.query(
          "select id, handle, name, color from users where status = 'active' and " + (to.userId ? 'id = $1' : 'lower(handle) = lower($1)'), [to.userId || to.handle]);
        if (!t.rowCount) throw E.notFound('User not found');
        const target = t.rows[0];
        if (target.id === me.id) throw E.badRequest('self_treat', 'You cannot send a treat to yourself');
        const ok = await c.query(`select ${NOT_BLOCKED} as nb, ${AREFRIENDS} as fr`, [me.id, target.id]);
        if (!ok.rows[0].nb) throw E.notFound('User not found');
        if (!ok.rows[0].fr) throw E.forbidden('not_friends', 'You can only send treats to friends');
        const tt = await c.query('select * from treat_types where id = $1 and active', [treatId]);
        if (!tt.rowCount) throw E.badRequest('unknown_treat', 'That treat does not exist');
        const type = tt.rows[0];
        const balance = await balanceOf(c, me.id);
        if (balance < type.cost) throw new AppError(402, 'insufficient_coins', `You need ${type.cost} coins but have ${balance}`, { balance, cost: type.cost });

        const ins = await c.query('insert into treats (sender_id, recipient_id, treat_type, cost, note) values ($1,$2,$3,$4,$5) returning *', [me.id, target.id, type.id, type.cost, note || '']);
        const treat = { ...ins.rows[0], emoji: type.emoji, name: type.name };
        const back = Math.ceil(type.cost / 2);
        await c.query("insert into coin_ledger (user_id, delta, reason, treat_id) values ($1, $2, 'treat_sent', $3), ($4, $5, 'treat_received', $3)", [me.id, -type.cost, treat.id, target.id, back]);
        const body = `${type.emoji} ${type.name}${note ? ': ' + note : ''}`;
        const msg = (await c.query("insert into messages (sender_id, recipient_id, kind, body, treat_id) values ($1,$2,'treat',$3,$4) returning *", [me.id, target.id, body, treat.id])).rows[0];
        const out = { treat: treatOut(treat), message: msgOut(msg), balance: balance - type.cost, recipient: toBrief(target) };
        await notifications.create(c, { userId: target.id, type: 'treat_received', actorId: me.id, data: { emoji: type.emoji, name: type.name, coins: back, note: note || '' } });
        await events.notify(c, [target.id], { type: 'treat.received', treat: out.treat, message: out.message, from: toBrief(me), coinsReceived: back });
        return out;
      });
    },

    async history(me, { direction, before, limit }) {
      const vals = [me, limit + 1];
      let w = direction === 'sent' ? 't.sender_id = $1' : direction === 'received' ? 't.recipient_id = $1' : '$1 in (t.sender_id, t.recipient_id)';
      if (before) { vals.push(before); w += ' and t.id < $3'; }
      const r = await pool.query(
        `select t.*, tt.name, tt.emoji, s.handle as s_handle, s.name as s_name, s.color as s_color, s.id as s_id,
                rc.handle as r_handle, rc.name as r_name, rc.color as r_color, rc.id as r_id
           from treats t join treat_types tt on tt.id = t.treat_type
           join users s on s.id = t.sender_id join users rc on rc.id = t.recipient_id
          where ${w} order by t.id desc limit $2`, vals);
      const more = r.rows.length > limit;
      const rows = r.rows.slice(0, limit);
      return {
        treats: rows.map(x => ({ ...treatOut(x), from: toBrief({ id: x.s_id, handle: x.s_handle, name: x.s_name, color: x.s_color }), to: toBrief({ id: x.r_id, handle: x.r_handle, name: x.r_name, color: x.r_color }) })),
        nextBefore: more ? rows[rows.length - 1].id : null,
      };
    },
  };
}

module.exports = { createTreatsService, msgOut };
