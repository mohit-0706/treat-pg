'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { notFound, errorHandler } = require('../middleware/errors');
const { schemas, parse, isUuid } = require('../validate');
const { E, AppError } = require('../errors');
const { toSelf } = require('../services/shape');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const meta = (req) => ({ ip: req.ip, userAgent: (req.get('user-agent') || '').slice(0, 300) });
const intParam = (v, d, max) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : d; };
const idParam = (v) => { if (!/^\d{1,18}$/.test(v)) throw E.notFound('Request not found'); return v; };
const uuidParam = (v) => { if (!isUuid(v)) throw E.notFound('Not found'); return v; };

function buildRouter({ pool, cfg, auth, users, friends, admin, events, wallet, treats, chat, notifications, posts, media }) {
  const r = express.Router();
  r.use(express.json({ limit: '20kb' }));

  const limiter = (windowMs, limit) => cfg.rateLimitEnabled
    ? rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, handler: (_q, _s, next) => next(new AppError(429, 'rate_limited', 'Too many requests. Try again later.')) })
    : (_q, _s, next) => next();
  r.use(limiter(60 * 1000, 300));
  const strict = limiter(15 * 60 * 1000, 30);

  const authed = requireAuth({ pool, cfg });

  r.get('/health', wrap(async (_req, res) => { await pool.query('select 1'); res.json({ ok: true }); }));

  // ---- auth ----
  r.post('/auth/register', strict, wrap(async (req, res) => res.status(201).json(await auth.register(parse(schemas.register, req.body), meta(req)))));
  r.post('/auth/login', strict, wrap(async (req, res) => res.json(await auth.login(parse(schemas.login, req.body), meta(req)))));
  r.post('/auth/refresh', wrap(async (req, res) => res.json(await auth.refresh(parse(schemas.refresh, req.body).refreshToken, meta(req)))));
  r.post('/auth/logout', authed, wrap(async (req, res) => { await auth.logout(req.sid); res.status(204).end(); }));
  r.post('/auth/logout-all', authed, wrap(async (req, res) => { await auth.logoutAll(req.user.id); res.status(204).end(); }));
  r.post('/auth/verify-email', strict, wrap(async (req, res) => { await auth.verifyEmail(parse(schemas.token, req.body).token); res.json({ ok: true }); }));
  r.post('/auth/resend-verification', strict, authed, wrap(async (req, res) => { await auth.resendVerification(req.user); res.status(202).json({ ok: true }); }));
  r.post('/auth/forgot-password', strict, wrap(async (req, res) => { await auth.forgotPassword(parse(schemas.forgot, req.body).email); res.status(202).json({ ok: true }); }));
  r.post('/auth/reset-password', strict, wrap(async (req, res) => { const b = parse(schemas.reset, req.body); await auth.resetPassword(b.token, b.password, meta(req)); res.json({ ok: true }); }));
  r.post('/auth/change-password', strict, authed, wrap(async (req, res) => { const b = parse(schemas.changePassword, req.body); await auth.changePassword(req.user, req.sid, b.currentPassword, b.newPassword, meta(req)); res.json({ ok: true }); }));
  r.post('/auth/confirm-email-change', strict, wrap(async (req, res) => { await auth.confirmEmailChange(parse(schemas.token, req.body).token); res.json({ ok: true }); }));
  r.get('/auth/handle-available', strict, wrap(async (req, res) => {
    const h = String(req.query.handle || '');
    res.json({ available: /^[A-Za-z0-9_]{3,20}$/.test(h) && await users.handleAvailable(h) });
  }));

  // ---- me ----
  r.get('/me', authed, (req, res) => res.json({ user: toSelf(req.user) }));
  r.patch('/me', authed, wrap(async (req, res) => res.json({ user: await users.updateMe(req.user.id, parse(schemas.updateMe, req.body)) })));
  r.post('/me/email', strict, authed, wrap(async (req, res) => { const b = parse(schemas.changeEmail, req.body); await auth.requestEmailChange(req.user, b.newEmail, b.password); res.status(202).json({ ok: true }); }));
  r.delete('/me', strict, authed, wrap(async (req, res) => { await users.deleteAccount(req.user, parse(schemas.deleteMe, req.body).password, meta(req)); res.status(204).end(); }));
  r.get('/me/sessions', authed, wrap(async (req, res) => res.json({ sessions: await auth.listSessions(req.user.id, req.sid) })));
  r.delete('/me/sessions/:id', authed, wrap(async (req, res) => { await auth.revokeSession(req.user.id, uuidParam(req.params.id)); res.status(204).end(); }));

  // ---- people ----
  r.get('/users/search', authed, wrap(async (req, res) => res.json({ users: await users.search(req.user.id, String(req.query.q || '').slice(0, 40)) })));
  r.get('/users/:handle', authed, wrap(async (req, res) => res.json({ user: await users.getByHandle(req.user.id, req.params.handle.slice(0, 20)) })));

  // ---- friends ----
  r.get('/friends', authed, wrap(async (req, res) => res.json({ friends: await friends.list(req.user.id) })));
  r.get('/friends/requests', authed, wrap(async (req, res) => res.json({ requests: await friends.requests(req.user.id) })));
  r.post('/friends/requests', authed, wrap(async (req, res) => {
    const out = await friends.sendRequest(req.user.id, parse(schemas.friendRequest, req.body).handle);
    res.status(out.result === 'requested' ? 201 : 200).json(out);
  }));
  r.post('/friends/requests/:id/accept', authed, wrap(async (req, res) => { await friends.accept(req.user.id, idParam(req.params.id)); res.json({ ok: true }); }));
  r.delete('/friends/requests/:id', authed, wrap(async (req, res) => { await friends.declineOrCancel(req.user.id, idParam(req.params.id)); res.status(204).end(); }));
  r.delete('/friends/:userId', authed, wrap(async (req, res) => { await friends.remove(req.user.id, uuidParam(req.params.userId)); res.status(204).end(); }));

  // ---- blocks ----
  r.get('/blocks', authed, wrap(async (req, res) => res.json({ blocks: await friends.listBlocks(req.user.id) })));
  r.put('/blocks/:userId', authed, wrap(async (req, res) => { await friends.block(req.user.id, uuidParam(req.params.userId)); res.status(204).end(); }));
  r.delete('/blocks/:userId', authed, wrap(async (req, res) => { await friends.unblock(req.user.id, uuidParam(req.params.userId)); res.status(204).end(); }));

  // ---- chat ----
  const msgLimit = cfg.rateLimitEnabled
    ? rateLimit({ windowMs: 10 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user.id,
        handler: (_q, _s, next) => next(new AppError(429, 'rate_limited', 'You are sending too fast. Slow down a little.')) })
    : (_q, _s, next) => next();
  const page = (req, def = 30, max = 100) => ({ before: /^\d{1,18}$/.test(String(req.query.before || '')) ? String(req.query.before) : undefined, limit: intParam(req.query.limit, def, max) || def });
  r.get('/chats', authed, wrap(async (req, res) => res.json(await chat.conversations(req.user.id))));
  r.get('/chats/:userId/messages', authed, wrap(async (req, res) => res.json(await chat.history(req.user.id, uuidParam(req.params.userId), page(req)))));
  r.post('/chats/:userId/messages', authed, msgLimit, wrap(async (req, res) => res.status(201).json({ message: await chat.send(req.user, uuidParam(req.params.userId), parse(schemas.sendMessage, req.body).body) })));
  r.post('/chats/:userId/read', authed, wrap(async (req, res) => res.json(await chat.markRead(req.user.id, uuidParam(req.params.userId)))));

  // ---- treats and wallet ----
  r.get('/treats/catalog', authed, wrap(async (_req, res) => res.json({ treats: await treats.catalog() })));
  r.post('/treats', authed, msgLimit, wrap(async (req, res) => {
    const b = parse(schemas.sendTreat, req.body);
    const to = isUuid(b.to) ? { userId: b.to } : { handle: b.to };
    res.status(201).json(await treats.send(req.user, { to, treatId: b.treat, note: b.note }));
  }));
  r.get('/treats', authed, wrap(async (req, res) => res.json(await treats.history(req.user.id, { direction: ['sent', 'received'].includes(req.query.direction) ? req.query.direction : 'all', ...page(req, 30, 100) }))));
  r.get('/wallet', authed, wrap(async (req, res) => res.json(await wallet.get(req.user.id, page(req, 30, 100)))));
  r.post('/wallet/daily', authed, wrap(async (req, res) => res.json(await wallet.claimDaily(req.user.id))));

  // ---- photos, posts, feed ----
  // Photos are fetched by <img> tags, which cannot send a login header, so /media/:id is open but the id is 128 random bits (unguessable).
  r.get('/media/:id', wrap(async (req, res) => {
    const m = await media.open(req.params.id);
    if (!m) throw E.notFound('Photo not found');
    res.set({ 'Content-Type': 'image/jpeg', 'Content-Length': m.bytes, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    m.stream.on('error', () => res.destroy()).pipe(res);
  }));
  r.post('/uploads', authed, express.raw({ type: 'image/*', limit: cfg.maxUploadBytes }), wrap(async (req, res) => {
    res.status(201).json(await media.upload(req.user, req.body));
  }));
  const postId = (v) => idParam(v);
  r.get('/feed', authed, wrap(async (req, res) => res.json(await posts.feed(req.user.id, page(req, 10, 30)))));
  r.post('/posts', authed, wrap(async (req, res) => res.status(201).json({ post: await posts.create(req.user, parse(schemas.createPost, req.body)) })));
  r.get('/posts/:id', authed, wrap(async (req, res) => res.json({ post: await posts.get(req.user.id, postId(req.params.id)) })));
  r.delete('/posts/:id', authed, wrap(async (req, res) => { await posts.remove(req.user, postId(req.params.id)); res.status(204).end(); }));
  r.put('/posts/:id/like', authed, wrap(async (req, res) => res.json(await posts.like(req.user, postId(req.params.id)))));
  r.delete('/posts/:id/like', authed, wrap(async (req, res) => res.json(await posts.unlike(req.user, postId(req.params.id)))));
  r.get('/posts/:id/comments', authed, wrap(async (req, res) => res.json(await posts.comments(req.user.id, postId(req.params.id), { limit: intParam(req.query.limit, 50, 100) || 50 }))));
  r.post('/posts/:id/comments', authed, wrap(async (req, res) => res.status(201).json(await posts.addComment(req.user, postId(req.params.id), parse(schemas.comment, req.body).body))));
  r.delete('/posts/:id/comments/:cid', authed, wrap(async (req, res) => { await posts.removeComment(req.user, postId(req.params.id), idParam(req.params.cid)); res.status(204).end(); }));
  r.get('/people/:userId/posts', authed, wrap(async (req, res) => res.json(await posts.byUser(req.user.id, uuidParam(req.params.userId), page(req, 10, 30)))));

  // ---- notifications and your activity ----
  r.get('/notifications', authed, wrap(async (req, res) => res.json(await notifications.list(req.user.id, page(req, 20, 50)))));
  r.post('/notifications/read', authed, wrap(async (req, res) => res.json(await notifications.markAllRead(req.user.id))));
  r.get('/activity', authed, wrap(async (req, res) => {
    const b = String(req.query.before || '');
    res.json(await posts.activity(req.user.id, { before: b && !Number.isNaN(Date.parse(b)) ? new Date(b).toISOString() : undefined, limit: intParam(req.query.limit, 20, 50) || 20 }));
  }));

  // ---- live events (Server-Sent Events). Open with fetch + Authorization header. ----
  r.get('/events', authed, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const valid = async () => (await pool.query(
      "select 1 from users u where u.id = $1 and u.status = 'active' and exists (select 1 from refresh_tokens t where t.family_id = $2 and t.revoked_at is null and t.expires_at > now())", [req.user.id, req.sid])).rowCount > 0;
    events.subscribe(req.user.id, res, req.sid, valid);
  });

  // ---- admin ----
  const adm = express.Router();
  adm.use(authed, requireAdmin);
  adm.get('/users', wrap(async (req, res) => {
    const status = ['active', 'suspended', 'deleted'].includes(req.query.status) ? req.query.status : undefined;
    res.json(await admin.list({ q: String(req.query.q || '').slice(0, 60), status, limit: intParam(req.query.limit, 25, 100) || 25, offset: intParam(req.query.offset, 0, 1e6) }));
  }));
  adm.get('/users/:id', wrap(async (req, res) => res.json({ user: await admin.get(uuidParam(req.params.id)) })));
  adm.post('/users/:id/suspend', wrap(async (req, res) => { await admin.suspend(req.user, uuidParam(req.params.id), parse(schemas.suspend, req.body).reason, req.ip); res.json({ ok: true }); }));
  adm.post('/users/:id/unsuspend', wrap(async (req, res) => { await admin.unsuspend(req.user, uuidParam(req.params.id), req.ip); res.json({ ok: true }); }));
  adm.patch('/users/:id/role', wrap(async (req, res) => { await admin.setRole(req.user, uuidParam(req.params.id), parse(schemas.role, req.body).role, req.ip); res.json({ ok: true }); }));
  adm.get('/audit', wrap(async (req, res) => res.json({ events: await admin.auditLog({ targetId: req.query.userId && isUuid(req.query.userId) ? req.query.userId : undefined, limit: intParam(req.query.limit, 50, 200) || 50, offset: intParam(req.query.offset, 0, 1e6) }) })));
  r.use('/admin', adm);

  r.use(notFound);
  r.use(errorHandler);
  return r;
}

module.exports = { buildRouter };
