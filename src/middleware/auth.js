'use strict';
const { E } = require('../errors');
const { verifyAccess } = require('../tokens');

// Verifies the bearer token, then checks in the database that the account is
// still active and the session has not been revoked (so logout and suspension apply immediately).
function requireAuth({ pool, cfg }) {
  return async (req, _res, next) => {
    try {
      const h = req.get('authorization') || '';
      const m = /^Bearer (.+)$/i.exec(h);
      if (!m) throw E.unauthorized();
      let claims;
      try { claims = verifyAccess(cfg, m[1]); } catch { throw E.unauthorized('Session expired', 'token_expired'); }
      const r = await pool.query(
        `select u.* from users u
          where u.id = $1 and u.status = 'active'
            and exists (select 1 from refresh_tokens t where t.family_id = $2 and t.user_id = u.id and t.revoked_at is null and t.expires_at > now())`,
        [claims.sub, claims.sid]);
      if (!r.rowCount) throw E.unauthorized('Session expired', 'token_expired');
      req.user = r.rows[0];
      req.sid = claims.sid;
      next();
    } catch (e) { next(e); }
  };
}

const requireAdmin = (req, _res, next) =>
  req.user && req.user.role === 'admin' ? next() : next(E.forbidden('admin_only', 'Admins only'));

module.exports = { requireAuth, requireAdmin };
