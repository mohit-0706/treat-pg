'use strict';
const { tx } = require('../db');
const { E } = require('../errors');
const { toAdmin } = require('./shape');
const audit = require('./audit');

function createAdminService({ pool }) {
  async function target(c, id) {
    const r = await c.query('select * from users where id = $1 for update', [id]);
    if (!r.rowCount || r.rows[0].status === 'deleted') throw E.notFound('User not found');
    return r.rows[0];
  }
  return {
    async list({ q, status, limit, offset }) {
      const where = [], vals = [];
      if (status) { vals.push(status); where.push(`status = $${vals.length}`); }
      if (q) { vals.push('%' + q.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%'); where.push(`(lower(email) like $${vals.length} or lower(handle) like $${vals.length} or lower(name) like $${vals.length})`); }
      const w = where.length ? 'where ' + where.join(' and ') : '';
      const total = (await pool.query(`select count(*)::int n from users ${w}`, vals)).rows[0].n;
      vals.push(limit, offset);
      const r = await pool.query(`select * from users ${w} order by created_at desc limit $${vals.length - 1} offset $${vals.length}`, vals);
      return { total, users: r.rows.map(toAdmin) };
    },
    async get(id) {
      const r = await pool.query('select * from users where id = $1', [id]);
      if (!r.rowCount) throw E.notFound('User not found');
      const f = await pool.query("select count(*)::int n from friendships where status = 'accepted' and $1 in (requester_id, addressee_id)", [id]);
      const s = await pool.query('select count(distinct family_id)::int n from refresh_tokens where user_id = $1 and revoked_at is null and expires_at > now()', [id]);
      return { ...toAdmin(r.rows[0]), friendCount: f.rows[0].n, activeSessions: s.rows[0].n };
    },
    async suspend(actor, id, reason, ip) {
      if (id === actor.id) throw E.badRequest('self_action', 'You cannot suspend yourself');
      return tx(pool, async (c) => {
        const u = await target(c, id);
        if (u.role === 'admin') throw E.conflict('target_is_admin', 'Remove admin rights before suspending this account');
        if (u.status === 'suspended') throw E.conflict('already_suspended', 'Already suspended');
        await c.query("update users set status = 'suspended', suspended_reason = $2 where id = $1", [id, reason]);
        await c.query('update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [id]);
        await audit.log(c, { actorId: actor.id, action: 'admin.suspend', targetId: id, ip, meta: { reason } });
      });
    },
    async unsuspend(actor, id, ip) {
      return tx(pool, async (c) => {
        const u = await target(c, id);
        if (u.status !== 'suspended') throw E.conflict('not_suspended', 'This account is not suspended');
        await c.query("update users set status = 'active', suspended_reason = null where id = $1", [id]);
        await audit.log(c, { actorId: actor.id, action: 'admin.unsuspend', targetId: id, ip });
      });
    },
    async setRole(actor, id, role, ip) {
      if (id === actor.id) throw E.badRequest('self_action', 'You cannot change your own role');
      return tx(pool, async (c) => {
        const u = await target(c, id);
        if (u.status !== 'active') throw E.conflict('not_active', 'Only active accounts can change role');
        await c.query('update users set role = $2 where id = $1', [id, role]);
        await audit.log(c, { actorId: actor.id, action: 'admin.role', targetId: id, ip, meta: { role } });
      });
    },
    async auditLog({ targetId, limit, offset }) {
      const vals = [], where = [];
      if (targetId) { vals.push(targetId); where.push(`target_id = $${vals.length} or actor_id = $${vals.length}`); }
      vals.push(limit, offset);
      const r = await pool.query(
        `select id, actor_id, action, target_id, ip, meta, created_at from audit_log ${where.length ? 'where ' + where.join(' and ') : ''}
          order by id desc limit $${vals.length - 1} offset $${vals.length}`, vals);
      return r.rows.map(x => ({ id: x.id, actorId: x.actor_id, action: x.action, targetId: x.target_id, ip: x.ip, meta: x.meta, createdAt: x.created_at }));
    },
  };
}

module.exports = { createAdminService };
