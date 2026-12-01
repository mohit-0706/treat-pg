'use strict';
const { tx } = require('../db');
const { E } = require('../errors');
const { toSelf, toPublic, toBrief, RELATION_SQL, PAIR_JOIN, NOT_BLOCKED } = require('./shape');
const audit = require('./audit');
const bcrypt = require('bcryptjs');

const escLike = (s) => s.replace(/[\\%_]/g, '\\$&');

function createUsersService({ pool }) {
  return {
    async updateMe(userId, patch) {
      const cols = { name: 'name', handle: 'handle', bio: 'bio', color: 'color', ghostMode: 'ghost_mode' };
      const sets = [], vals = [userId];
      for (const [k, col] of Object.entries(cols)) {
        if (patch[k] !== undefined) { vals.push(patch[k]); sets.push(`${col} = $${vals.length}`); }
      }
      try {
        const r = await pool.query(`update users set ${sets.join(', ')} where id = $1 and status = 'active' returning *`, vals);
        if (!r.rowCount) throw E.notFound();
        return toSelf(r.rows[0]);
      } catch (e) {
        if (e.code === '23505') throw E.conflict('handle_taken', 'That username is taken');
        throw e;
      }
    },

    async handleAvailable(handle) {
      const r = await pool.query('select 1 from users where lower(handle) = lower($1)', [handle]);
      return r.rowCount === 0;
    },

    async search(me, q) {
      const term = q.trim().toLowerCase();
      if (term.length < 2) return [];
      const r = await pool.query(
        `select u.id, u.handle, u.name, u.color, ${RELATION_SQL} as relation
           from users u ${PAIR_JOIN}
          where u.status = 'active' and u.id <> $1
            and (lower(u.handle) like $2 or lower(u.name) like $2) and ${NOT_BLOCKED}
          order by (lower(u.handle) = $3) desc, u.handle limit 20`,
        [me, escLike(term) + '%', term]);
      return r.rows.map(x => ({ ...toBrief(x), relation: x.relation }));
    },

    async getByHandle(me, handle) {
      const r = await pool.query(
        `select u.*, ${RELATION_SQL} as relation from users u ${PAIR_JOIN}
          where lower(u.handle) = lower($2) and u.status = 'active' and ${NOT_BLOCKED}`, [me, handle]);
      if (!r.rowCount) throw E.notFound('User not found');
      return { ...toPublic(r.rows[0]), relation: r.rows[0].id === me ? 'self' : r.rows[0].relation };
    },

    // Soft delete: keeps the row (so audit history stays consistent) but erases personal data and frees the handle/email.
    async deleteAccount(user, password, meta) {
      const pw = await pool.query('select password_hash from users where id = $1', [user.id]);
      if (!pw.rowCount || !(await bcrypt.compare(password, pw.rows[0].password_hash))) throw E.forbidden('wrong_password', 'That password is not correct');
      await tx(pool, async (c) => {
        if (user.role === 'admin') {
          const others = await c.query("select count(*)::int n from users where role = 'admin' and status = 'active' and id <> $1", [user.id]);
          if (others.rows[0].n === 0) throw E.conflict('last_admin', 'You are the only admin. Make someone else an admin first.');
        }
        await c.query(
          `update users set status = 'deleted', deleted_at = now(),
                  email = 'deleted+' || id || '@deleted.invalid',
                  handle = 'deleted_' || substr(replace(id::text, '-', ''), 1, 10),
                  name = 'Deleted user', bio = '', password_hash = '!', role = 'user', suspended_reason = null
            where id = $1`, [user.id]);
        await c.query('delete from friendships where requester_id = $1 or addressee_id = $1', [user.id]);
        await c.query('delete from blocks where blocker_id = $1 or blocked_id = $1', [user.id]);
        await c.query('delete from user_tokens where user_id = $1', [user.id]);
        await c.query('delete from messages where sender_id = $1 or recipient_id = $1', [user.id]);
        await c.query('delete from treats where sender_id = $1 or recipient_id = $1', [user.id]);
        await c.query('delete from posts where user_id = $1', [user.id]);
        await c.query('delete from post_likes where user_id = $1', [user.id]);
        await c.query('delete from post_comments where user_id = $1', [user.id]);
        await c.query('delete from notifications where user_id = $1 or actor_id = $1', [user.id]);
        await c.query('update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [user.id]);
        await audit.log(c, { actorId: user.id, action: 'user.deleted', targetId: user.id, ip: meta.ip });
      });
    },
  };
}

module.exports = { createUsersService };
