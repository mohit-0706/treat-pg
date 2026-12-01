'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { tx } = require('../db');
const { E, AppError } = require('../errors');
const { randomToken, sha256, signAccess } = require('../tokens');
const { toSelf } = require('./shape');
const audit = require('./audit');

function createAuthService({ pool, cfg, mailer }) {
  let dummyHash;
  const getDummy = () => (dummyHash ||= bcrypt.hashSync('not-a-real-password', cfg.bcryptRounds));
  const hash = (pw) => bcrypt.hash(pw, cfg.bcryptRounds);

  async function issueSession(db, user, meta, familyId = crypto.randomUUID()) {
    const refreshToken = randomToken();
    await db.query(
      `insert into refresh_tokens(user_id, family_id, token_hash, user_agent, ip, expires_at)
       values ($1,$2,$3,$4,$5, now() + ($6 || ' days')::interval)`,
      [user.id, familyId, sha256(refreshToken), meta.userAgent || null, meta.ip || null, String(cfg.refreshTtlDays)]);
    return { accessToken: signAccess(cfg, user.id, familyId), refreshToken, expiresIn: cfg.accessTtlSeconds };
  }

  const revokeFamily = (db, familyId) =>
    db.query('update refresh_tokens set revoked_at = now() where family_id = $1 and revoked_at is null', [familyId]);
  const revokeAll = (db, userId, exceptFamily = null) =>
    db.query('update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null and ($2::uuid is null or family_id <> $2)', [userId, exceptFamily]);

  async function createUserToken(db, userId, type, hours, newEmail = null) {
    await db.query('update user_tokens set used_at = now() where user_id = $1 and type = $2 and used_at is null', [userId, type]);
    const raw = randomToken();
    await db.query(
      `insert into user_tokens(user_id, type, token_hash, new_email, expires_at)
       values ($1,$2,$3,$4, now() + ($5 || ' hours')::interval)`,
      [userId, type, sha256(raw), newEmail, String(hours)]);
    return raw;
  }
  async function consumeUserToken(db, raw, type) {
    const r = await db.query(
      `update user_tokens set used_at = now()
        where token_hash = $1 and type = $2 and used_at is null and expires_at > now() returning *`,
      [sha256(raw), type]);
    if (!r.rowCount) throw E.badRequest('invalid_token', 'This link is invalid or has expired');
    return r.rows[0];
  }

  async function mailSafe(msg) {
    try { await mailer.send(msg); } catch (e) { console.error('[treat] email failed:', e.message); }
  }
  async function sendVerification(user) {
    const token = await createUserToken(pool, user.id, 'verify_email', 48);
    await mailSafe({ to: user.email, subject: 'Verify your Treat email',
      text: `Hi ${user.name},\n\nConfirm your email to finish setting up Treat:\n${cfg.appUrl}/verify-email?token=${token}\n\nThis link works for 48 hours. If you did not sign up, ignore this email.` });
  }

  async function verifyPassword(userId, password) {
    const r = await pool.query('select password_hash from users where id = $1', [userId]);
    const ok = r.rowCount && await bcrypt.compare(password, r.rows[0].password_hash);
    if (!ok) throw E.forbidden('wrong_password', 'That password is not correct');
  }

  return {
    issueSession, revokeAll, verifyPassword,

    async register(input, meta) {
      const password_hash = await hash(input.password);
      let user;
      try {
        user = await tx(pool, async (c) => {
          const r = await c.query(
            'insert into users(email, handle, name, color, password_hash) values ($1,$2,$3,$4,$5) returning *',
            [input.email, input.handle, input.name, input.color ?? 0, password_hash]);
          await audit.log(c, { actorId: r.rows[0].id, action: 'user.register', ip: meta.ip });
          if (cfg.welcomeBonus > 0) await c.query("insert into coin_ledger(user_id, delta, reason) values ($1, $2, 'welcome_bonus')", [r.rows[0].id, cfg.welcomeBonus]);
          return r.rows[0];
        });
      } catch (e) {
        if (e.code === '23505') {
          if (/handle/.test(e.constraint || '')) throw E.conflict('handle_taken', 'That username is taken');
          throw E.conflict('email_taken', 'An account with this email already exists');
        }
        throw e;
      }
      await sendVerification(user);
      const session = await issueSession(pool, user, meta);
      return { user: toSelf(user), ...session };
    },

    async login({ identifier, password }, meta) {
      const r = await pool.query(
        "select * from users where status <> 'deleted' and (lower(email) = lower($1) or lower(handle) = lower($1))", [identifier]);
      const user = r.rows[0];
      if (!user) { await bcrypt.compare(password, getDummy()); throw E.unauthorized('Wrong email, username or password', 'invalid_credentials'); }
      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        throw E.locked('Too many wrong attempts. Try again in a few minutes.');
      }
      if (!(await bcrypt.compare(password, user.password_hash))) {
        const u = await pool.query(
          `update users set
             failed_logins = case when failed_logins + 1 >= $2 then 0 else failed_logins + 1 end,
             locked_until  = case when failed_logins + 1 >= $2 then now() + ($3 || ' minutes')::interval else locked_until end
           where id = $1 returning locked_until`, [user.id, cfg.maxFailedLogins, String(cfg.lockMinutes)]);
        await audit.log(pool, { actorId: user.id, action: 'login.failed', ip: meta.ip, meta: { locked: !!u.rows[0].locked_until && new Date(u.rows[0].locked_until) > new Date() } });
        throw E.unauthorized('Wrong email, username or password', 'invalid_credentials');
      }
      if (user.status === 'suspended') throw E.forbidden('account_suspended', 'This account is suspended. Contact support.');
      if (cfg.requireEmailVerification && !user.email_verified_at) throw E.forbidden('email_not_verified', 'Verify your email to sign in');
      const fresh = await tx(pool, async (c) => {
        const up = await c.query('update users set failed_logins = 0, locked_until = null, last_login_at = now() where id = $1 returning *', [user.id]);
        await audit.log(c, { actorId: user.id, action: 'login.success', ip: meta.ip });
        return up.rows[0];
      });
      const session = await issueSession(pool, fresh, meta);
      return { user: toSelf(fresh), ...session };
    },

    async refresh(refreshToken, meta) {
      const out = await tx(pool, async (c) => {
        const r = await c.query('select * from refresh_tokens where token_hash = $1 for update', [sha256(refreshToken)]);
        const t = r.rows[0];
        if (!t) return { bad: true };
        if (t.revoked_at) { await revokeFamily(c, t.family_id); await audit.log(c, { actorId: t.user_id, action: 'refresh.reuse_detected', ip: meta.ip }); return { reuse: true }; }
        if (new Date(t.expires_at) <= new Date()) return { bad: true };
        const u = await c.query("select * from users where id = $1 and status = 'active'", [t.user_id]);
        if (!u.rowCount) { await revokeFamily(c, t.family_id); return { bad: true }; }
        const session = await issueSession(c, u.rows[0], meta, t.family_id);
        const newRow = await c.query('select id from refresh_tokens where token_hash = $1', [sha256(session.refreshToken)]);
        await c.query('update refresh_tokens set revoked_at = now(), replaced_by = $2 where id = $1', [t.id, newRow.rows[0].id]);
        return { user: toSelf(u.rows[0]), ...session };
      });
      if (out.bad || out.reuse) throw E.unauthorized('Session expired. Sign in again.', 'invalid_refresh_token');
      return out;
    },

    async logout(sessionId) { await revokeFamily(pool, sessionId); },
    async logoutAll(userId) { await revokeAll(pool, userId); },

    async listSessions(userId, currentSid) {
      const r = await pool.query(
        `select family_id as id, min(created_at) as started_at, max(created_at) as last_active_at,
                (array_agg(user_agent order by created_at desc))[1] as user_agent,
                (array_agg(ip order by created_at desc))[1] as ip
           from refresh_tokens where user_id = $1 group by family_id
          having bool_or(revoked_at is null and expires_at > now())
          order by max(created_at) desc`, [userId]);
      return r.rows.map(s => ({ id: s.id, startedAt: s.started_at, lastActiveAt: s.last_active_at, userAgent: s.user_agent, ip: s.ip, current: s.id === currentSid }));
    },
    async revokeSession(userId, familyId) {
      const r = await pool.query('update refresh_tokens set revoked_at = now() where user_id = $1 and family_id = $2 and revoked_at is null', [userId, familyId]);
      if (!r.rowCount) throw E.notFound('Session not found');
    },

    async verifyEmail(token) {
      await tx(pool, async (c) => {
        const t = await consumeUserToken(c, token, 'verify_email');
        await c.query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [t.user_id]);
        await audit.log(c, { actorId: t.user_id, action: 'email.verified' });
      });
    },
    async resendVerification(user) {
      if (user.email_verified_at) throw E.conflict('already_verified', 'Your email is already verified');
      const recent = await pool.query(
        "select 1 from user_tokens where user_id = $1 and type = 'verify_email' and created_at > now() - interval '60 seconds'", [user.id]);
      if (recent.rowCount) throw new AppError(429, 'too_soon', 'Wait a minute before asking again');
      await sendVerification(user);
    },

    async forgotPassword(email) {
      const r = await pool.query("select * from users where lower(email) = lower($1) and status = 'active'", [email]);
      const user = r.rows[0];
      if (!user) return;
      const token = await createUserToken(pool, user.id, 'reset_password', 1);
      await mailSafe({ to: user.email, subject: 'Reset your Treat password',
        text: `Hi ${user.name},\n\nChoose a new password here:\n${cfg.appUrl}/reset-password?token=${token}\n\nThis link works for 1 hour. If you did not ask for this, ignore this email; your password has not changed.` });
    },
    async resetPassword(token, password, meta) {
      const password_hash = await hash(password);
      await tx(pool, async (c) => {
        const t = await consumeUserToken(c, token, 'reset_password');
        const u = await c.query(
          `update users set password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = null,
                  email_verified_at = coalesce(email_verified_at, now())
            where id = $1 and status = 'active' returning id`, [t.user_id, password_hash]);
        if (!u.rowCount) throw E.badRequest('invalid_token', 'This link is invalid or has expired');
        await revokeAll(c, t.user_id);
        await audit.log(c, { actorId: t.user_id, action: 'password.reset', ip: meta.ip });
      });
    },
    async changePassword(user, sid, currentPassword, newPassword, meta) {
      await verifyPassword(user.id, currentPassword);
      if (currentPassword === newPassword) throw E.validation({ newPassword: 'Choose a different password' });
      const password_hash = await hash(newPassword);
      await tx(pool, async (c) => {
        await c.query('update users set password_hash = $2, password_changed_at = now() where id = $1', [user.id, password_hash]);
        await revokeAll(c, user.id, sid);
        await audit.log(c, { actorId: user.id, action: 'password.changed', ip: meta.ip });
      });
    },

    async requestEmailChange(user, newEmail, password) {
      await verifyPassword(user.id, password);
      if (newEmail === user.email.toLowerCase()) throw E.badRequest('same_email', 'That is already your email');
      const taken = await pool.query('select 1 from users where lower(email) = $1', [newEmail]);
      if (taken.rowCount) throw E.conflict('email_taken', 'An account with this email already exists');
      const token = await createUserToken(pool, user.id, 'change_email', 24, newEmail);
      await mailSafe({ to: newEmail, subject: 'Confirm your new Treat email',
        text: `Hi ${user.name},\n\nConfirm this address for your Treat account:\n${cfg.appUrl}/confirm-email?token=${token}\n\nThis link works for 24 hours.` });
    },
    async confirmEmailChange(token) {
      try {
        await tx(pool, async (c) => {
          const t = await consumeUserToken(c, token, 'change_email');
          await c.query('update users set email = $2, email_verified_at = now() where id = $1', [t.user_id, t.new_email]);
          await audit.log(c, { actorId: t.user_id, action: 'email.changed' });
        });
      } catch (e) {
        if (e.code === '23505') throw E.conflict('email_taken', 'An account with this email already exists');
        throw e;
      }
    },
  };
}

module.exports = { createAuthService };
