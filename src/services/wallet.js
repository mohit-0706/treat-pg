'use strict';
const { tx } = require('../db');
const { E } = require('../errors');

const balanceOf = async (db, userId) =>
  Number((await db.query('select coalesce(sum(delta), 0) as b from coin_ledger where user_id = $1', [userId])).rows[0].b);

function createWalletService({ pool, cfg }) {
  const ledgerRow = (x) => ({ id: x.id, delta: x.delta, reason: x.reason, treatId: x.treat_id, note: x.note, createdAt: x.created_at });
  return {
    balanceOf,

    async get(userId, { before, limit }) {
      const vals = [userId, limit + 1];
      let w = '';
      if (before) { vals.push(before); w = 'and id < $3'; }
      const r = await pool.query(`select * from coin_ledger where user_id = $1 ${w} order by id desc limit $2`, vals);
      const more = r.rows.length > limit;
      const rows = r.rows.slice(0, limit);
      return { balance: await balanceOf(pool, userId), entries: rows.map(ledgerRow), nextBefore: more ? rows[rows.length - 1].id : null };
    },

    // One claim per person per calendar day (in cfg.dailyTimezone). The database enforces it.
    async claimDaily(userId) {
      return tx(pool, async (c) => {
        await c.query('select 1 from users where id = $1 for update', [userId]);
        const r = await c.query(
          `insert into coin_ledger (user_id, delta, reason, day)
           values ($1, $2, 'daily_sprinkle', (now() at time zone $3)::date)
           on conflict (user_id, day) where reason = 'daily_sprinkle' do nothing returning id`,
          [userId, cfg.dailyBonus, cfg.dailyTimezone]);
        if (!r.rowCount) throw E.conflict('already_claimed', 'You already claimed today. Come back tomorrow.');
        return { claimed: cfg.dailyBonus, balance: await balanceOf(c, userId) };
      });
    },
  };
}

module.exports = { createWalletService, balanceOf };
