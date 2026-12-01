'use strict';
// DEMO MODE: a tiny pretend server that runs inside the browser, so the app works from a single HTML file with no backend.
// Everything is saved in this browser only (localStorage). Practice friends reply, like and comment so you can try every screen.
// It turns on when window.TREAT_API is "demo". With a real address (https://.../api/v1) this file does nothing.
(function () {
  if (window.TREAT_API !== 'demo') return;
  const KEY = 'treat.demo.v1', realFetch = window.fetch.bind(window);
  const now = () => new Date().toISOString();
  const AVC = 8, REPLIES = ['Haha nice! 😄', "Sounds great, let's do it!", 'Tell me more 👀', 'I was just thinking about you', 'Okay okay, coffee is on me next time ☕', 'Ha! Count me in 🙌'];
  const TREATS = [['chai', 'Chai', '☕', 5], ['ice_cream', 'Ice cream', '🍦', 6], ['coffee', 'Coffee', '☕', 8], ['cupcake', 'Cupcake', '🧁', 10], ['boba', 'Boba', '🧋', 12], ['pizza', 'Pizza slice', '🍕', 15]];
  let db = null, seq = 100;
  const id = (p) => p + (++seq) + Math.random().toString(36).slice(2, 6);

  function seed() {
    const bots = [['rohan', 'Rohan Mehta', 1, 'Chai at the corner stall was unreal today ☕'], ['meera', 'Meera Iyer', 2, 'Rainy evening, hot pakoras, zero regrets 🌧️'],
      ['kabir', 'Kabir Singh', 3, 'Anyone up for a cafe hop this weekend?'], ['isha', 'Isha Rao', 4, 'New playlist for the long drive 🎧'], ['dev', 'Dev Patel', 5, '']];
    const d = { n: 1, users: [], friends: [], blocks: [], msgs: [], treats: [], ledger: [], posts: [], likes: [], comments: [], notifs: [], media: {}, daily: {} };
    bots.forEach(([h, n, c, post]) => { const u = { id: 'bot_' + h, handle: h, name: n, color: c, email: h + '@demo.treat', bio: '', bot: true, createdAt: now() }; d.users.push(u); if (post) d.posts.push({ id: String(d.n++), userId: u.id, body: post, mediaId: null, createdAt: new Date(Date.now() - d.n * 3600e3).toISOString() }); });
    return d;
  }
  function load() { try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; } if (!db || !db.users) db = seed(); }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {
      try { const m = db.media; db.media = {}; localStorage.setItem(KEY, JSON.stringify(db)); db.media = m; } catch { /* storage full: keep working in memory */ }
    }
  }
  load();

  /* ---- helpers ---- */
  class Err extends Error { constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; } }
  const user = (uid) => db.users.find((u) => u.id === uid);
  const brief = (u) => ({ id: u.id, handle: u.handle, name: u.name, color: u.color });
  const self = (u) => ({ id: u.id, email: u.email, handle: u.handle, name: u.name, bio: u.bio || '', color: u.color, role: 'user', status: 'active', emailVerified: !!u.verified, ghostMode: false, createdAt: u.createdAt });
  const isFriend = (a, b) => db.friends.some((f) => f.status === 'accepted' && ((f.a === a && f.b === b) || (f.a === b && f.b === a)));
  const blocked = (a, b) => db.blocks.some((x) => (x.by === a && x.to === b) || (x.by === b && x.to === a));
  const friendRow = (a, b) => db.friends.find((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a));
  const balance = (uid) => db.ledger.filter((l) => l.uid === uid).reduce((s, l) => s + l.delta, 0);
  const ledger = (uid, delta, reason) => db.ledger.push({ id: String(db.n++), uid, delta, reason, createdAt: now() });
  const sees = (me, p) => p.userId === me || (isFriend(me, p.userId) && !blocked(me, p.userId));
  const need = (cond, status, code, msg) => { if (!cond) throw new Err(status, code, msg); };

  /* ---- live events ---- */
  const conns = {};
  function emit(uid, type, data) { (conns[uid] || []).forEach((c) => { try { c.enqueue(new TextEncoder().encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { /* closed */ } }); }
  function notify(uid, type, actorId, postId, data) {
    if (uid === actorId || user(uid).bot) return;
    const n = { id: String(db.n++), uid, type, actorId, postId: postId || null, data: data || {}, readAt: null, createdAt: now() };
    db.notifs.push(n); emit(uid, 'notification', { notification: notifOut(n) });
  }
  const notifOut = (n) => ({ id: n.id, type: n.type, postId: n.postId, data: n.data, readAt: n.readAt, createdAt: n.createdAt, actor: n.actorId ? brief(user(n.actorId)) : null });
  const later = (ms, fn) => setTimeout(() => { try { fn(); save(); } catch { /* ignore */ } }, ms);

  /* ---- shapes ---- */
  const postOut = (p, me) => {
    const m = p.mediaId && db.media[p.mediaId];
    return { id: p.id, author: brief(user(p.userId)), body: p.body, imageUrl: m ? m.url : null, width: m ? m.w : null, height: m ? m.h : null, createdAt: p.createdAt,
      likes: db.likes.filter((l) => l.postId === p.id).length, liked: db.likes.some((l) => l.postId === p.id && l.uid === me), comments: db.comments.filter((c) => c.postId === p.id).length };
  };
  const msgOut = (m) => ({ id: m.id, senderId: m.from, recipientId: m.to, kind: m.kind, body: m.body, treatId: m.treatId || null, createdAt: m.createdAt, readAt: m.readAt });
  const treatOut = (t) => { const ty = TREATS.find((x) => x[0] === t.type); return { id: t.id, senderId: t.from, recipientId: t.to, treat: t.type, emoji: ty[2], name: ty[1], cost: t.cost, note: t.note, createdAt: t.createdAt }; };
  const commentOut = (c) => ({ id: c.id, postId: c.postId, body: c.body, createdAt: c.createdAt, author: brief(user(c.uid)) });

  function sendMsg(from, to, body, kind, treatId) {
    const m = { id: String(db.n++), from, to, kind: kind || 'text', body, treatId, createdAt: now(), readAt: null }; db.msgs.push(m);
    if (!user(to).bot) emit(to, 'message.new', { message: msgOut(m), from: brief(user(from)) });
    return m;
  }
  // practice friends answer, like and comment so the app feels alive
  function botReact(me, kind, ref) {
    if (kind === 'msg') later(1400, () => { const bot = user(ref); if (!bot || !bot.bot || !isFriend(me, bot.id)) return; sendMsg(bot.id, me, REPLIES[Math.floor(Math.random() * REPLIES.length)]); });
    if (kind === 'treat') later(1800, () => { const bot = user(ref.to); if (!bot || !bot.bot) return; sendMsg(bot.id, me, 'Thank you so much! 🥹 You made my day'); });
    if (kind === 'post') {
      const fr = db.friends.filter((f) => f.status === 'accepted' && (f.a === me || f.b === me)).map((f) => (f.a === me ? f.b : f.a)).filter((u) => user(u) && user(u).bot);
      if (fr[0]) later(2500, () => { if (!db.posts.some((p) => p.id === ref) || db.likes.some((l) => l.postId === ref && l.uid === fr[0])) return; db.likes.push({ postId: ref, uid: fr[0], createdAt: now() }); notify(me, 'post_like', fr[0], ref); });
      if (fr[1]) later(5200, () => { if (!db.posts.some((p) => p.id === ref)) return; const c = { id: String(db.n++), postId: ref, uid: fr[1], body: ['Love this! 😍', 'Looks amazing', 'Nice one 👏'][Math.floor(Math.random() * 3)], createdAt: now() }; db.comments.push(c); notify(me, 'post_comment', fr[1], ref, { text: c.body }); });
    }
  }

  /* ---- routes ---- */
  const ok = (body, status = 200) => ({ status, body });
  const tokenOf = (uid) => 'demo.' + uid;
  function session(u) { return { user: self(u), accessToken: tokenOf(u.id), refreshToken: 'demo-refresh.' + u.id }; }
  const valid = (s, label, min, max) => { if (!s || s.length < min || s.length > max) throw new Err(422, 'validation_error', 'Some fields are not valid', { [label]: `Use ${min} to ${max} characters` }); };

  async function route(method, path, q, body, rawBody, me) {
    const m = (re) => { const r = re.exec(path); return r; };
    let r;
    /* auth */
    if (method === 'POST' && path === '/auth/register') {
      valid(body.name, 'name', 1, 40);
      if (!/^[A-Za-z0-9_]{3,20}$/.test(body.handle || '')) throw new Err(422, 'validation_error', 'Some fields are not valid', { handle: 'Use 3 to 20 letters, numbers or underscores' });
      if (!/^\S+@\S+\.\S+$/.test(body.email || '')) throw new Err(422, 'validation_error', 'Some fields are not valid', { email: 'Enter a valid email address' });
      valid(body.password, 'password', 8, 72);
      if (db.users.some((u) => u.handle.toLowerCase() === body.handle.toLowerCase())) throw new Err(409, 'handle_taken', 'That username is taken');
      if (db.users.some((u) => u.email.toLowerCase() === body.email.toLowerCase())) throw new Err(409, 'email_taken', 'An account with that email already exists');
      const u = { id: id('u'), handle: body.handle, name: body.name.trim(), color: body.color || 0, email: body.email.toLowerCase(), password: body.password, bio: '', verified: false, createdAt: now() };
      db.users.push(u); ledger(u.id, 60, 'welcome_bonus');
      ['bot_rohan', 'bot_meera'].forEach((b) => db.friends.push({ id: String(db.n++), a: u.id, b, status: 'accepted', by: u.id, createdAt: now() }));
      db.friends.push({ id: String(db.n++), a: 'bot_kabir', b: u.id, status: 'pending', by: 'bot_kabir', createdAt: now() });
      notify(u.id, 'friend_request', 'bot_kabir');
      sendMsg('bot_rohan', u.id, `Welcome to Treat, ${u.name.split(' ')[0]}! 🎉 Send me a treat and see what happens.`);
      return ok(session(u), 201);
    }
    if (method === 'POST' && path === '/auth/login') {
      const idf = String(body.identifier || '').toLowerCase();
      const u = db.users.find((x) => !x.bot && (x.email === idf || x.handle.toLowerCase() === idf));
      if (!u || u.password !== body.password) throw new Err(401, 'invalid_credentials', 'Wrong email, username or password');
      return ok(session(u));
    }
    if (method === 'POST' && path === '/auth/refresh') {
      const uid = String(body.refreshToken || '').replace('demo-refresh.', ''); const u = user(uid);
      if (!u || u.bot) throw new Err(401, 'unauthorized', 'Sign in required');
      return { status: 200, body: { accessToken: tokenOf(u.id), refreshToken: 'demo-refresh.' + u.id } };
    }
    if (method === 'GET' && path === '/auth/handle-available') return ok({ available: /^[A-Za-z0-9_]{3,20}$/.test(q.handle || '') && !db.users.some((u) => u.handle.toLowerCase() === String(q.handle).toLowerCase()) });
    if (method === 'POST' && ['/auth/forgot-password', '/auth/resend-verification', '/auth/verify-email', '/auth/confirm-email-change', '/auth/reset-password'].includes(path)) return ok({ ok: true }, 202);
    need(me, 401, 'unauthorized', 'Sign in required');
    const U = user(me);
    if (method === 'POST' && (path === '/auth/logout' || path === '/auth/logout-all')) return { status: 204 };
    if (method === 'POST' && path === '/auth/change-password') { if (U.password !== body.currentPassword) throw new Err(403, 'wrong_password', 'That password is not correct'); U.password = body.newPassword; return ok({ ok: true }); }

    /* me */
    if (path === '/me') {
      if (method === 'GET') return ok({ user: self(U) });
      if (method === 'PATCH') {
        if (body.handle && body.handle.toLowerCase() !== U.handle.toLowerCase() && db.users.some((u) => u.handle.toLowerCase() === body.handle.toLowerCase())) throw new Err(409, 'handle_taken', 'That username is taken');
        ['name', 'handle', 'bio', 'color'].forEach((k) => { if (body[k] !== undefined) U[k] = body[k]; });
        return ok({ user: self(U) });
      }
      if (method === 'DELETE') {
        if (U.password !== body.password) throw new Err(403, 'wrong_password', 'That password is not correct');
        db.users = db.users.filter((u) => u.id !== me);
        db.friends = db.friends.filter((f) => f.a !== me && f.b !== me); db.msgs = db.msgs.filter((x) => x.from !== me && x.to !== me); db.treats = db.treats.filter((t) => t.from !== me && t.to !== me);
        db.posts = db.posts.filter((p) => p.userId !== me); db.notifs = db.notifs.filter((n) => n.uid !== me && n.actorId !== me); return { status: 204 };
      }
    }
    if (method === 'POST' && path === '/me/email') return ok({ ok: true }, 202);
    if (method === 'GET' && path === '/me/sessions') return ok({ sessions: [{ id: 'demo-session', current: true, userAgent: navigator.userAgent, lastActiveAt: now() }] });
    if (method === 'DELETE' && m(/^\/me\/sessions\//)) return { status: 204 };

    /* people and friends */
    if (method === 'GET' && path === '/users/search') {
      const s = String(q.q || '').toLowerCase();
      const found = db.users.filter((u) => u.id !== me && !blocked(me, u.id) && (u.handle.toLowerCase().includes(s) || u.name.toLowerCase().includes(s))).slice(0, 20);
      return ok({ users: found.map((u) => { const f = friendRow(me, u.id); return { ...brief(u), bio: '', relation: !f ? 'none' : f.status === 'accepted' ? 'friend' : f.by === me ? 'request_sent' : 'request_received' }; }) });
    }
    if (method === 'GET' && path === '/friends') return ok({ friends: db.friends.filter((f) => f.status === 'accepted' && (f.a === me || f.b === me)).map((f) => ({ ...brief(user(f.a === me ? f.b : f.a)), since: f.createdAt })).sort((a, b) => a.name.localeCompare(b.name)) });
    if (method === 'GET' && path === '/friends/requests') return ok({ requests: db.friends.filter((f) => f.status === 'pending' && (f.a === me || f.b === me)).map((f) => ({ requestId: f.id, direction: f.by === me ? 'outgoing' : 'incoming', createdAt: f.createdAt, user: brief(user(f.a === me ? f.b : f.a)) })) });
    if (method === 'POST' && path === '/friends/requests') {
      const t = db.users.find((u) => u.handle.toLowerCase() === String(body.handle).toLowerCase());
      need(t && !blocked(me, t.id), 404, 'not_found', 'User not found'); need(t.id !== me, 400, 'self_request', 'You cannot add yourself');
      const f = friendRow(me, t.id);
      if (f) { if (f.status === 'accepted') return ok({ result: 'already_friends', user: brief(t) }); if (f.by === me) return ok({ result: 'already_requested', user: brief(t) }); f.status = 'accepted'; return ok({ result: 'accepted', user: brief(t) }); }
      db.friends.push({ id: String(db.n++), a: me, b: t.id, status: 'pending', by: me, createdAt: now() });
      if (t.bot) later(1800, () => { const row = friendRow(me, t.id); if (!row || row.status !== 'pending') return; row.status = 'accepted'; emit(me, 'friend.accepted', { user: brief(t) }); notify(me, 'friend_accepted', t.id); sendMsg(t.id, me, 'Hey! Thanks for adding me 😊'); });
      return ok({ result: 'requested', user: brief(t) }, 201);
    }
    if (method === 'POST' && (r = m(/^\/friends\/requests\/(\w+)\/accept$/))) {
      const f = db.friends.find((x) => x.id === r[1] && x.status === 'pending' && x.b === me); need(f, 404, 'not_found', 'Request not found');
      f.status = 'accepted'; db.notifs = db.notifs.filter((n) => !(n.uid === me && n.type === 'friend_request' && n.actorId === f.a)); return ok({ ok: true });
    }
    if (method === 'DELETE' && (r = m(/^\/friends\/requests\/(\w+)$/))) {
      const f = db.friends.find((x) => x.id === r[1] && x.status === 'pending' && (x.a === me || x.b === me)); need(f, 404, 'not_found', 'Request not found');
      db.friends = db.friends.filter((x) => x !== f); db.notifs = db.notifs.filter((n) => !(n.type === 'friend_request' && n.actorId === f.a)); return { status: 204 };
    }
    if (method === 'DELETE' && (r = m(/^\/friends\/([^/]+)$/))) { db.friends = db.friends.filter((f) => !(f.status === 'accepted' && ((f.a === me && f.b === r[1]) || (f.b === me && f.a === r[1])))); return { status: 204 }; }
    if (method === 'GET' && path === '/blocks') return ok({ blocks: db.blocks.filter((b) => b.by === me && user(b.to)).map((b) => ({ ...brief(user(b.to)), blockedAt: b.createdAt })) });
    if (method === 'PUT' && (r = m(/^\/blocks\/([^/]+)$/))) { need(user(r[1]), 404, 'not_found', 'User not found'); if (!db.blocks.some((b) => b.by === me && b.to === r[1])) db.blocks.push({ by: me, to: r[1], createdAt: now() }); db.friends = db.friends.filter((f) => !((f.a === me && f.b === r[1]) || (f.b === me && f.a === r[1]))); return { status: 204 }; }
    if (method === 'DELETE' && (r = m(/^\/blocks\/([^/]+)$/))) { db.blocks = db.blocks.filter((b) => !(b.by === me && b.to === r[1])); return { status: 204 }; }

    /* chat */
    if (method === 'GET' && path === '/chats') {
      const chats = [];
      db.users.forEach((u) => {
        if (u.id === me || !isFriend(me, u.id) || blocked(me, u.id)) return;
        const ms = db.msgs.filter((x) => (x.from === me && x.to === u.id) || (x.from === u.id && x.to === me)); if (!ms.length) return;
        const l = ms[ms.length - 1];
        chats.push({ user: brief(u), unread: ms.filter((x) => x.from === u.id && !x.readAt).length, last: { id: l.id, senderId: l.from, kind: l.kind, body: l.body, createdAt: l.createdAt } });
      });
      chats.sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt));
      return ok({ chats, unreadTotal: chats.reduce((s, c) => s + c.unread, 0) });
    }
    if ((r = m(/^\/chats\/([^/]+)\/(messages|read)$/))) {
      const other = r[1]; need(user(other) && isFriend(me, other) && !blocked(me, other), 404, 'not_found', 'Chat not found');
      if (r[2] === 'read') { let n = 0; db.msgs.forEach((x) => { if (x.from === other && x.to === me && !x.readAt) { x.readAt = now(); n++; } }); return ok({ marked: n }); }
      if (method === 'GET') {
        const all = db.msgs.filter((x) => (x.from === me && x.to === other) || (x.from === other && x.to === me)); const lim = Number(q.limit) || 30;
        const rows = (q.before ? all.filter((x) => Number(x.id) < Number(q.before)) : all); const slice = rows.slice(-lim);
        return ok({ messages: slice.map(msgOut), nextBefore: rows.length > lim ? slice[0].id : null });
      }
      valid((body.body || '').trim(), 'body', 1, 1000); const msg = sendMsg(me, other, body.body.trim()); botReact(me, 'msg', other); return ok({ message: msgOut(msg) }, 201);
    }

    /* treats and wallet */
    if (method === 'GET' && path === '/treats/catalog') return ok({ treats: TREATS.map(([i, n, e, c]) => ({ id: i, name: n, emoji: e, cost: c })) });
    if (method === 'POST' && path === '/treats') {
      const t = db.users.find((u) => u.id === body.to || u.handle.toLowerCase() === String(body.to).toLowerCase()); need(t && !blocked(me, t.id), 404, 'not_found', 'User not found');
      need(t.id !== me, 400, 'self_treat', 'You cannot send a treat to yourself'); need(isFriend(me, t.id), 403, 'not_friends', 'You can only send treats to friends');
      const ty = TREATS.find((x) => x[0] === body.treat); need(ty, 400, 'unknown_treat', 'That treat does not exist');
      const bal = balance(me); if (bal < ty[3]) throw new Err(402, 'insufficient_coins', `You need ${ty[3]} coins but have ${bal}`);
      const tr = { id: String(db.n++), from: me, to: t.id, type: ty[0], cost: ty[3], note: body.note || '', createdAt: now() }; db.treats.push(tr);
      ledger(me, -ty[3], 'treat_sent'); ledger(t.id, Math.ceil(ty[3] / 2), 'treat_received');
      const msg = sendMsg(me, t.id, `${ty[2]} ${ty[1]}${tr.note ? ': ' + tr.note : ''}`, 'treat', tr.id);
      if (!t.bot) { notify(t.id, 'treat_received', me, null, { emoji: ty[2], name: ty[1], coins: Math.ceil(ty[3] / 2), note: tr.note }); emit(t.id, 'treat.received', { treat: treatOut(tr), message: msgOut(msg), from: brief(U), coinsReceived: Math.ceil(ty[3] / 2) }); }
      botReact(me, 'treat', tr);
      return ok({ treat: treatOut(tr), message: msgOut(msg), balance: balance(me), recipient: brief(t) }, 201);
    }
    if (method === 'GET' && path === '/treats') {
      const rows = db.treats.filter((t) => t.from === me || t.to === me).reverse().slice(0, Number(q.limit) || 30);
      return ok({ treats: rows.map((t) => ({ ...treatOut(t), from: brief(user(t.from)), to: brief(user(t.to)) })), nextBefore: null });
    }
    if (method === 'GET' && path === '/wallet') return ok({ balance: balance(me), entries: db.ledger.filter((l) => l.uid === me).reverse().slice(0, Number(q.limit) || 30).map((l) => ({ id: l.id, delta: l.delta, reason: l.reason, createdAt: l.createdAt })) });
    if (method === 'POST' && path === '/wallet/daily') {
      const day = new Date().toDateString(); if (db.daily[me] === day) throw new Err(409, 'already_claimed', 'Already claimed today');
      db.daily[me] = day; ledger(me, 10, 'daily_sprinkle'); return ok({ claimed: 10, balance: balance(me) });
    }

    /* photos, posts, feed */
    if (method === 'POST' && path === '/uploads') {
      const blob = rawBody; need(blob && blob.size, 400, 'no_image', 'Send an image as the request body');
      const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      let w = 0, h = 0; try { const bmp = await createImageBitmap(blob); w = bmp.width; h = bmp.height; } catch { throw new Err(400, 'bad_image', 'That file is not a valid image'); }
      const mid = id('m'); db.media[mid] = { url, w, h, owner: me }; return ok({ id: mid, url, width: w, height: h }, 201);
    }
    if (method === 'GET' && path === '/feed') {
      const lim = Number(q.limit) || 10; const rows = db.posts.filter((p) => sees(me, p) && user(p.userId)).sort((a, b) => Number(b.id) - Number(a.id));
      const f = q.before ? rows.filter((p) => Number(p.id) < Number(q.before)) : rows; const s = f.slice(0, lim);
      return ok({ posts: s.map((p) => postOut(p, me)), nextBefore: f.length > lim ? s[s.length - 1].id : null });
    }
    if (method === 'POST' && path === '/posts') {
      const text = (body.body || '').trim(); if (!text && !body.mediaId) throw new Err(422, 'validation_error', 'Some fields are not valid', { _: 'Write something or add a photo' });
      if (text.length > 500) throw new Err(422, 'validation_error', 'Some fields are not valid', { body: 'Use at most 500 characters' });
      if (body.mediaId) need(db.media[body.mediaId] && db.media[body.mediaId].owner === me && !db.posts.some((p) => p.mediaId === body.mediaId), 400, 'bad_media', 'That photo is not available. Upload it again.');
      const p = { id: String(db.n++), userId: me, body: text, mediaId: body.mediaId || null, createdAt: now() }; db.posts.push(p); botReact(me, 'post', p.id); return ok({ post: postOut(p, me) }, 201);
    }
    if ((r = m(/^\/posts\/(\d+)(?:\/(like|comments)(?:\/(\d+))?)?$/))) {
      const p = db.posts.find((x) => x.id === r[1]); need(p && sees(me, p), 404, 'not_found', 'Post not found');
      if (!r[2]) {
        if (method === 'GET') return ok({ post: postOut(p, me) });
        if (method === 'DELETE') { need(p.userId === me, 404, 'not_found', 'Post not found'); db.posts = db.posts.filter((x) => x !== p); db.likes = db.likes.filter((l) => l.postId !== p.id); db.comments = db.comments.filter((c) => c.postId !== p.id); db.notifs = db.notifs.filter((n) => n.postId !== p.id); return { status: 204 }; }
      }
      if (r[2] === 'like') {
        if (method === 'PUT') { if (!db.likes.some((l) => l.postId === p.id && l.uid === me)) { db.likes.push({ postId: p.id, uid: me, createdAt: now() }); notify(p.userId, 'post_like', me, p.id); } }
        else { db.likes = db.likes.filter((l) => !(l.postId === p.id && l.uid === me)); db.notifs = db.notifs.filter((n) => !(n.type === 'post_like' && n.actorId === me && n.postId === p.id)); }
        return ok({ liked: method === 'PUT', likes: db.likes.filter((l) => l.postId === p.id).length });
      }
      if (r[2] === 'comments') {
        if (method === 'GET') return ok({ comments: db.comments.filter((c) => c.postId === p.id && user(c.uid)).slice(-(Number(q.limit) || 50)).map(commentOut) });
        if (method === 'POST') { const t = (body.body || '').trim(); valid(t, 'body', 1, 300); const c = { id: String(db.n++), postId: p.id, uid: me, body: t, createdAt: now() }; db.comments.push(c); notify(p.userId, 'post_comment', me, p.id, { text: t.slice(0, 80) }); return ok({ comment: commentOut(c), comments: db.comments.filter((x) => x.postId === p.id).length }, 201); }
        if (method === 'DELETE') { const c = db.comments.find((x) => x.id === r[3] && x.postId === p.id); need(c && (c.uid === me || p.userId === me), 404, 'not_found', 'Comment not found'); db.comments = db.comments.filter((x) => x !== c); return { status: 204 }; }
      }
    }

    /* notifications and activity */
    if (method === 'GET' && path === '/notifications') {
      const lim = Number(q.limit) || 20; const all = db.notifs.filter((n) => n.uid === me && (!n.actorId || user(n.actorId))).sort((a, b) => Number(b.id) - Number(a.id));
      const f = q.before ? all.filter((n) => Number(n.id) < Number(q.before)) : all; const s = f.slice(0, lim);
      return ok({ notifications: s.map(notifOut), unread: all.filter((n) => !n.readAt).length, nextBefore: f.length > lim ? s[s.length - 1].id : null });
    }
    if (method === 'POST' && path === '/notifications/read') { let c = 0; db.notifs.forEach((n) => { if (n.uid === me && !n.readAt) { n.readAt = now(); c++; } }); return ok({ marked: c }); }
    if (method === 'GET' && path === '/activity') {
      const it = [];
      db.posts.filter((p) => p.userId === me).forEach((p) => it.push({ kind: 'post', at: p.createdAt, ref: p.id, user: null, emoji: null, label: null, text: p.body, photo: !!p.mediaId }));
      db.treats.filter((t) => t.from === me || t.to === me).forEach((t) => { const o = user(t.from === me ? t.to : t.from); if (o) it.push({ kind: t.from === me ? 'treat_sent' : 'treat_received', at: t.createdAt, ref: t.id, user: brief(o), emoji: TREATS.find((x) => x[0] === t.type)[2], label: TREATS.find((x) => x[0] === t.type)[1], text: t.note, photo: false }); });
      db.friends.filter((f) => f.status === 'accepted' && (f.a === me || f.b === me)).forEach((f) => { const o = user(f.a === me ? f.b : f.a); if (o) it.push({ kind: 'friend', at: f.createdAt, ref: f.id, user: brief(o), emoji: null, label: null, text: null, photo: false }); });
      db.likes.filter((l) => l.uid === me).forEach((l) => { const p = db.posts.find((x) => x.id === l.postId); if (p && user(p.userId)) it.push({ kind: 'like', at: l.createdAt, ref: p.id, user: brief(user(p.userId)), emoji: null, label: null, text: p.body.slice(0, 80), photo: !!p.mediaId }); });
      db.comments.filter((c) => c.uid === me).forEach((c) => { const p = db.posts.find((x) => x.id === c.postId); if (p && user(p.userId)) it.push({ kind: 'comment', at: c.createdAt, ref: p.id, user: brief(user(p.userId)), emoji: null, label: null, text: c.body, photo: false }); });
      it.sort((a, b) => b.at.localeCompare(a.at)); const lim = Number(q.limit) || 20; const f = q.before ? it.filter((x) => x.at < q.before) : it; const s = f.slice(0, lim);
      return ok({ items: s, nextBefore: f.length > lim ? s[s.length - 1].at : null });
    }
    throw new Err(404, 'not_found', 'Route not found');
  }

  /* ---- fetch interceptor ---- */
  window.fetch = async function (input, init = {}) {
    const url = typeof input === 'string' ? input : input.url;
    const mark = '/api/v1'; const i = url.indexOf(mark);
    if (!url.startsWith(mark)) return realFetch(input, init);
    const rest = url.slice(i + mark.length), [p, qs] = rest.split('?'), q = Object.fromEntries(new URLSearchParams(qs || ''));
    const method = (init.method || 'GET').toUpperCase(), auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
    let me = auth.startsWith('Bearer demo.') ? auth.slice(12) : null; if (me && !user(me)) me = null;
    const hdr = (init.headers && (init.headers['Content-Type'] || init.headers['content-type'])) || '';
    if (method === 'GET' && p === '/events') {
      if (!me) return new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'Sign in required' } }), { status: 401 });
      let ctl; const stream = new ReadableStream({ start(c) { ctl = c; (conns[me] = conns[me] || []).push(c); c.enqueue(new TextEncoder().encode('event: ready\ndata: {}\n\n')); },
        cancel() { conns[me] = (conns[me] || []).filter((x) => x !== ctl); } });
      if (init.signal) init.signal.addEventListener('abort', () => { conns[me] = (conns[me] || []).filter((x) => x !== ctl); try { ctl.close(); } catch { /* done */ } });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    try {
      await new Promise((r) => setTimeout(r, 60)); // feels like a network call
      const isBlob = init.body && typeof init.body !== 'string';
      const out = await route(method, p, q, isBlob || !init.body ? {} : JSON.parse(init.body), isBlob ? init.body : null, me);
      save();
      return out.status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out.body), { status: out.status, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      if (!(e instanceof Err)) { console.error('[demo]', e); return new Response(JSON.stringify({ error: { code: 'server_error', message: 'Something went wrong' } }), { status: 500 }); }
      return new Response(JSON.stringify({ error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }), { status: e.status, headers: { 'Content-Type': 'application/json' } });
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    const n = document.createElement('div'); n.id = 'demo-note';
    n.style.cssText = 'position:fixed;left:8px;bottom:6px;z-index:99;font:600 11px system-ui,sans-serif;background:rgba(43,21,34,.78);color:#fff;padding:3px 9px;border-radius:99px;display:flex;gap:8px;align-items:center';
    n.innerHTML = 'Demo mode · data stays in this browser <button style="all:unset;cursor:pointer;text-decoration:underline" type="button">Reset</button>';
    n.querySelector('button').onclick = () => { window.TreatConfirm('Erase all demo data in this browser and start fresh?', 'Erase').then((yes) => yes && window.TREAT_DEMO.reset()); };
    document.body.appendChild(n);
  });
  window.TREAT_DEMO = { reset() { try { localStorage.removeItem(KEY); localStorage.removeItem('treat.refresh'); } catch { /* ignore */ } location.reload(); } };
})();
