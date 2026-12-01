'use strict';
(function () {
  const A = window.TreatApi;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const AVC = ['#D81E54', '#6F4FD0', '#C97A0A', '#1F8F68', '#2C6FD6', '#D4531A', '#A63A8C', '#2F7F86'];
  const ICON = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>', back: '<path d="M15 18l-6-6 6-6"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.8"/><path d="M21 15l-5-5L5 21"/>', pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  };
  const ic = (n) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const av = (c, n, s = 44) => `<span class="av" style="width:${s}px;height:${s}px;background:${AVC[(c || 0) % 8]};font-size:${Math.round(s * 0.42)}px">${esc((n || '?')[0].toUpperCase())}</span>`;
  const ago = (ts) => { const m = Math.floor((Date.now() - new Date(ts)) / 60000); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : m < 10080 ? Math.floor(m / 1440) + 'd' : new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const tm = (ts) => { const d = new Date(ts), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const empty = (t, d, extra = '') => `<div class="empty"><b>${esc(t)}</b><span class="muted">${esc(d)}</span>${extra}</div>`;
  const padded = (h) => `<div class="pad">${h}</div>`;
  const errText = (e) => (e.details && Object.values(e.details)[0]) || e.message;

  const S = { me: null, tab: 'home', friends: [], requests: [], chats: [], unread: 0, balance: 0, ledger: [], catalog: [], treats: [], feed: [], feedNext: null, feedLoaded: false, notifs: [], notifNext: null, notifUnread: 0, act: [], actNext: null, draft: null, cm: null, thread: null, sel: null, authMode: 'login', stopStream: null, live: true };

  function toast(t) {
    const e = document.createElement('div'); e.className = 'toast'; e.setAttribute('role', 'status'); e.textContent = t;
    $('#app').appendChild(e); setTimeout(() => e.remove(), 2800);
  }
  function confetti(emoji) {
    for (let i = 0; i < 20; i++) {
      const s = document.createElement('span'); s.className = 'fall'; s.textContent = emoji; s.setAttribute('aria-hidden', 'true');
      s.style.left = Math.random() * 100 + '%'; s.style.animationDelay = Math.random() * 0.5 + 's'; $('#app').appendChild(s); setTimeout(() => s.remove(), 2200);
    }
  }
  async function guard(btn, fn) {
    if (btn) btn.disabled = true;
    try { return await fn(); } catch (e) { toast(errText(e)); } finally { if (btn && btn.isConnected) btn.disabled = false; }
  }

  /* ---------------- data ---------------- */
  const incoming = () => S.requests.filter((r) => r.direction === 'incoming');
  async function refreshFriends() { const [f, r] = await Promise.all([A.get('/friends'), A.get('/friends/requests')]); S.friends = f.friends; S.requests = r.requests; }
  async function refreshChats() { const c = await A.get('/chats'); S.chats = c.chats; S.unread = c.unreadTotal; }
  async function refreshWallet() { const w = await A.get('/wallet?limit=15'); S.balance = w.balance; S.ledger = w.entries; }
  async function refreshTreats() { S.treats = (await A.get('/treats?limit=12')).treats; }
  async function refreshFeed() { const r = await A.get('/feed?limit=10'); S.feed = r.posts; S.feedNext = r.nextBefore; S.feedLoaded = true; }
  async function refreshNotifs() { S.notifUnread = (await A.get('/notifications?limit=1')).unread; drawTop(); }
  async function loadAll() {
    const [cat] = await Promise.all([A.get('/treats/catalog'), refreshFriends(), refreshChats(), refreshWallet(), refreshTreats(), refreshFeed(), refreshNotifs()]);
    S.catalog = cat.treats;
  }
  const softRefresh = (...fns) => Promise.all(fns.map((f) => f())).then(() => { render(); if ($('#fres') || $('#sres')) runSearch(); }).catch(() => {});

  /* ---------------- shell ---------------- */
  function updateNav() {
    const inc = incoming().length;
    const tabs = [['home', 'Home', 'home'], ['chat', 'Chat', 'chat'], ['treat', 'Treat', null], ['friends', 'Friends', 'users'], ['me', 'Me', 'user']];
    $('#nav').innerHTML = tabs.map(([k, l, i]) => k === 'treat'
      ? `<button class="mid ${S.tab === k ? 'on' : ''}" data-a="tab" data-id="treat" aria-label="Treats">🍬</button>`
      : `<button class="${S.tab === k ? 'on' : ''}" data-a="tab" data-id="${k}">${ic(i)}${l}${k === 'chat' && S.unread ? `<span class="badge">${S.unread}</span>` : ''}${k === 'friends' && inc ? `<span class="badge">${inc}</span>` : ''}</button>`).join('');
  }
  function drawTop() {
    if (!S.me) return;
    const logo = '<div class="logo"><svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="8" fill="currentColor"/><path d="M8 16L2 10v12zM24 16l6-6v12z" fill="currentColor"/></svg>treat</div>';
    if (S.tab !== 'home') { $('#top').innerHTML = `${logo}<button class="coin" data-a="tab" data-id="treat" aria-label="Your coins">🍬 ${S.balance}</button>`; return; }
    const b = [['opensearch', 'search', 'Search friends'], ['newpost', 'edit', 'New post'], ['newphoto', 'image', 'Share a photo'], ['openactivity', 'pulse', 'Your activity'], ['opennotifs', 'bell', 'Notifications']];
    $('#top').innerHTML = `${logo}<div class="tb">${b.map(([a, i, l]) => `<button class="ib tbb" data-a="${a}" aria-label="${l}${a === 'opennotifs' && S.notifUnread ? ', ' + S.notifUnread + ' new' : ''}" title="${l}">${ic(i)}${a === 'opennotifs' && S.notifUnread ? `<span class="badge2">${S.notifUnread > 9 ? '9+' : S.notifUnread}</span>` : ''}</button>`).join('')}</div>`;
  }
  function render() {
    if (!S.me) return;
    drawTop();
    const v = $('#view'), st = v.scrollTop;
    const keepQ = $('#fq') ? $('#fq').value : '', hadFocus = document.activeElement && document.activeElement.id === 'fq';
    v.innerHTML = { home: homeV, chat: chatV, treat: treatV, friends: friendsV, me: meV }[S.tab]();
    v.scrollTop = st;
    if (keepQ && $('#fq')) { $('#fq').value = keepQ; if (hadFocus) $('#fq').focus(); runSearch(); } // a refresh must never wipe what you were typing
    updateNav();
    if (S.thread && $('#msgs')) drawMsgs();
  }

  /* ---------------- home ---------------- */
  function activityH(list) {
    if (!list.length) return empty('No treats yet', 'Send a friend a chai and it shows up here.');
    return list.map((t) => {
      const mine = t.from.id === S.me.id, other = mine ? t.to : t.from;
      return `<div class="log"><span class="e">${esc(t.emoji)}</span><div style="flex:1;min-width:0"><b>${mine ? 'You sent ' + esc(other.name) + ' ' : esc(other.name) + ' sent you '}${esc(t.name)}</b><div class="muted">${t.note ? '“' + esc(t.note) + '” · ' : ''}${tm(t.createdAt)}</div></div></div>`;
    }).join('');
  }
  function postH(p) {
    const mine = p.author.id === S.me.id;
    return `<article class="post" data-post="${p.id}"><div class="post-h">${av(p.author.color, p.author.name, 40)}<div style="flex:1;min-width:0"><b>${esc(p.author.name)}</b><small>@${esc(p.author.handle)} · ${ago(p.createdAt)}</small></div>${mine ? `<button class="ib" data-a="postmenu" data-id="${p.id}" aria-label="Post options">${ic('more')}</button>` : ''}</div>
      ${p.body ? `<div class="post-c" style="padding-bottom:${p.imageUrl ? 8 : 2}px"><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(p.body)}</p></div>` : ''}
      ${p.imageUrl ? `<img class="pimg" src="${esc(A.url(p.imageUrl))}" alt="Photo by ${esc(p.author.name)}" loading="lazy" ${p.width && p.height ? `width="${p.width}" height="${p.height}" style="aspect-ratio:${p.width}/${p.height}"` : ''}>` : ''}
      <div class="post-a"><button class="act ${p.liked ? 'liked' : ''}" data-a="like" data-id="${p.id}" aria-pressed="${p.liked}" aria-label="Like">${ic('heart')}${p.likes}</button><button class="act" data-a="comments" data-id="${p.id}" aria-label="Comments">${ic('chat')}${p.comments}</button>${!mine ? `<button class="act treatbtn" data-a="treatto" data-id="${p.author.id}">🍬 Treat</button>` : ''}</div></article>`;
  }
  const redrawPost = (id) => { const el = $(`[data-post="${id}"]`), p = S.feed.find((x) => String(x.id) === String(id)); if (el && p) el.outerHTML = postH(p); };
  function homeV() {
    const inc = incoming();
    return padded(`<div class="mini"><span style="font-size:26px">🍬</span><div class="grow"><b>${S.balance}</b> <span style="opacity:.9">coins</span></div><button class="btn sm" data-a="daily">Daily +10</button><button class="btn sm" data-a="wallet">History</button></div>
      ${!S.me.emailVerified ? `<div class="notice"><b>Verify your email</b><span class="muted">Check your inbox for the link. It lets you reset your password later.</span><button class="btn sm ghost" data-a="resend">Resend email</button></div>` : ''}
      ${inc.length ? `<button class="row" data-a="tab" data-id="friends"><span class="av" style="width:48px;height:48px;background:var(--accent);color:var(--accent-ink);font-size:20px">${inc.length}</span><div class="grow"><b>Friend requests</b><span>${inc.length} ${inc.length === 1 ? 'person wants' : 'people want'} to be your friend</span></div></button>` : ''}
      <button class="prompt" data-a="newpost">${av(S.me.color, S.me.name, 38)}<span class="pt">What's on your mind, ${esc(S.me.name.split(' ')[0])}?</span>${ic('image')}</button>
      ${S.feed.length ? S.feed.map(postH).join('') + (S.feedNext ? '<button class="btn ghost" style="width:100%;margin-bottom:14px" data-a="morefeed">Load more</button>' : '')
        : !S.friends.length ? empty('Add your first friend', 'Posts from you and your friends show up here. Search for people to get started.', '<button class="btn" data-a="opensearch">Find friends</button>')
        : empty('No posts yet', 'Share a photo or say hello. Your friends will see it here.', '<button class="btn" data-a="newphoto">Share a photo</button>')}
      ${S.treats.length ? `<div class="sec"><h2>Recent treats</h2></div>${activityH(S.treats.slice(0, 3))}` : ''}`);
  }

  /* ---------------- chat ---------------- */
  function chatV() {
    const withChat = new Set(S.chats.map((c) => c.user.id));
    const rows = S.chats.map((c) => {
      const l = c.last, pv = (l.senderId === S.me.id ? 'You: ' : '') + l.body;
      return `<button class="row" data-a="thread" data-id="${c.user.id}">${av(c.user.color, c.user.name, 48)}<div class="grow"><b>${esc(c.user.name)}</b><span style="${c.unread ? 'color:var(--ink);font-weight:600' : ''}">${esc(pv)}</span></div><div class="meta"><span>${tm(l.createdAt)}</span>${c.unread ? `<span class="unread">${c.unread}</span>` : ''}</div></button>`;
    });
    const fresh = S.friends.filter((f) => !withChat.has(f.id)).map((f) => `<button class="row" data-a="thread" data-id="${f.id}">${av(f.color, f.name, 48)}<div class="grow"><b>${esc(f.name)}</b><span>Say hello</span></div></button>`);
    return padded(`<div class="sec"><h2>Chats</h2><button class="btn sm" data-a="tab" data-id="friends">Find friends</button></div>
      ${rows.length || fresh.length ? rows.join('') + fresh.join('') : empty('No friends yet', 'Add friends first, then you can chat and send treats.')}`);
  }
  function msgH(m) {
    const mine = m.senderId === S.me.id, side = mine ? 'out' : 'in';
    if (m.kind === 'treat') {
      const i = m.body.indexOf(' '), emoji = m.body.slice(0, i), rest = m.body.slice(i + 1);
      return `<div class="m gift ${side}"><span class="e">${esc(emoji)}</span><div><b>${mine ? 'You sent' : 'Sent you'} ${esc(rest)}</b><small>${tm(m.createdAt)}</small></div></div>`;
    }
    return `<div class="m ${side}">${esc(m.body)}<small>${tm(m.createdAt)}${mine ? (m.readAt ? ' ✓✓' : ' ✓') : ''}</small></div>`;
  }
  function drawMsgs(keepFromBottom) {
    const el = $('#msgs'); if (!el || !S.thread) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90, prevH = el.scrollHeight;
    const t = S.thread;
    el.innerHTML = (t.nextBefore ? '<button class="btn sm ghost" style="align-self:center" data-a="older">Load older messages</button>' : '') +
      (t.loading ? '<div class="muted" style="text-align:center">Loading…</div>' : t.messages.length ? t.messages.map(msgH).join('') : '<div class="muted" style="text-align:center;margin:auto">No messages yet. Say hello!</div>');
    if (keepFromBottom) el.scrollTop = el.scrollHeight - prevH; else if (near || t.first) { el.scrollTop = el.scrollHeight; t.first = false; }
  }
  async function openThread(id) {
    const u = (S.friends.find((f) => f.id === id)) || (S.chats.find((c) => c.user.id === id) || {}).user;
    if (!u) return;
    closeThread(true);
    S.thread = { user: u, messages: [], nextBefore: null, loading: true, first: true };
    const o = document.createElement('div'); o.className = 'ov'; o.id = 'thread';
    o.innerHTML = `<div class="th-h pad"><button class="ib" data-a="closethread" aria-label="Back">${ic('back')}</button>${av(u.color, u.name, 38)}<div class="grow"><b>${esc(u.name)}</b><span class="muted">@${esc(u.handle)}</span></div><button class="btn sm" data-a="treatto" data-id="${u.id}">🍬 Treat</button></div>
      <div id="msgs" class="pad" aria-live="polite"></div>
      <form class="th-f pad" data-form="msg"><input class="field" id="msgin" name="t" placeholder="Message" maxlength="1000" autocomplete="off"><button class="ib" style="background:var(--accent);color:var(--accent-ink)" aria-label="Send">${ic('send')}</button></form>`;
    $('#app').appendChild(o); drawMsgs();
    try {
      const r = await A.get(`/chats/${id}/messages?limit=30`);
      if (!S.thread || S.thread.user.id !== id) return;
      S.thread.messages = r.messages; S.thread.nextBefore = r.nextBefore; S.thread.loading = false; drawMsgs(); markRead();
    } catch (e) { toast(errText(e)); closeThread(); }
  }
  function closeThread(quiet) { const t = $('#thread'); if (t) t.remove(); S.thread = null; if (!quiet) { softRefresh(refreshChats); } }
  async function markRead() {
    const t = S.thread; if (!t) return;
    if (!t.messages.some((m) => m.senderId === t.user.id && !m.readAt)) return;
    t.messages.forEach((m) => { if (m.senderId === t.user.id) m.readAt = m.readAt || new Date().toISOString(); });
    try { await A.post(`/chats/${t.user.id}/read`); } catch { /* retried when next message arrives */ }
    refreshChats().then(updateNav).catch(() => {});
  }
  function appendMsg(m) {
    const t = S.thread; if (!t || t.messages.some((x) => x.id === m.id)) return;
    t.messages.push(m); drawMsgs(); if (m.senderId === t.user.id) markRead();
  }
  async function sendMsg(f) {
    const inp = f.elements.t, body = inp.value.trim(); if (!body || !S.thread) return;
    inp.value = '';
    try { const r = await A.post(`/chats/${S.thread.user.id}/messages`, { body }); appendMsg(r.message); refreshChats().catch(() => {}); }
    catch (e) { inp.value = body; toast(errText(e)); }
  }

  /* ---------------- treat ---------------- */
  function menuH(action) { return `<div class="menu">${S.catalog.map((t) => `<button class="tr ${S.sel && S.sel.treat === t.id ? 'sel' : ''}" data-a="${action}" data-id="${t.id}"><span class="e">${esc(t.emoji)}</span>${esc(t.name)}<small>${t.cost} coins</small></button>`).join('')}</div>`; }
  const frRow = (act) => `<div class="fr-row">${S.friends.map((f) => `<button class="fr ${S.sel && S.sel.to === f.id ? 'sel' : ''}" data-a="${act}" data-id="${f.id}">${av(f.color, f.name, 48)}${esc(f.name)}</button>`).join('')}</div>`;
  function treatV() {
    return padded(`<div class="wallet" style="margin-top:6px"><span class="sprinkle">🍬</span><div style="font-weight:700">Your treat coins</div><div class="n">${S.balance}</div>
      <div style="margin:6px 0 14px;opacity:.9">Treats cost coins. You earn half the cost back whenever a friend treats you.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-a="daily">Claim daily +10</button><button class="btn sm" data-a="wallet">Wallet history</button></div></div>
      <div class="sec"><h2>Treat a friend</h2></div>
      ${S.friends.length ? frRow('treatto') : empty('No friends yet', 'Add friends to send them treats.', '<button class="btn" data-a="tab" data-id="friends">Find friends</button>')}
      <div class="sec"><h2>Menu</h2><span class="muted">tap one to send</span></div>${menuH('pick')}
      <div class="sec"><h2>Activity</h2></div>${activityH(S.treats)}`);
  }
  function openSheetBg(id) { const o = $('.sheet-bg'); if (o) o.remove(); const bg = document.createElement('div'); bg.className = 'sheet-bg'; bg.dataset.a = 'sheetbg'; if (id) bg.id = id; $('#app').appendChild(bg); return bg; }
  const closeSheet = () => { const s = $('.sheet-bg'); if (s) s.remove(); };
  // An in-page "Are you sure?" (the browser's own confirm() is blocked in some viewers). Resolves true or false.
  function askConfirm(msg, okLabel) {
    return new Promise((resolve) => {
      const bg = openSheetBg('cfsheet');
      bg.innerHTML = `<div class="sheet pad" role="alertdialog" aria-label="Confirm"><div class="grab"></div><h2 style="font-size:19px">${esc(msg)}</h2><div style="display:flex;gap:10px;margin-top:16px"><button class="btn ghost" style="flex:1" data-cf="0">Cancel</button><button class="btn" style="flex:1" data-cf="1">${esc(okLabel || 'Confirm')}</button></div></div>`;
      bg.addEventListener('click', (e) => { const b = e.target.closest('[data-cf]'); if (!b) return; resolve(b.dataset.cf === '1'); closeSheet(); });
    });
  }
  window.TreatConfirm = askConfirm;
  function openTreatSheet(to, treat) { S.sel = { to: to || null, treat: treat || null, note: '' }; drawTreatSheet(); }
  function drawTreatSheet() {
    let bg = $('#tsheet-bg') || openSheetBg('tsheet-bg');
    const keep = $('#note') ? $('#note').value : S.sel.note; S.sel.note = keep;
    const t = S.catalog.find((x) => x.id === S.sel.treat), to = S.friends.find((f) => f.id === S.sel.to), short = t ? t.cost - S.balance : 0;
    bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="Send a treat"><div class="grab"></div><h2>Send a treat</h2>
      <div class="muted" style="margin-bottom:4px">To</div>${S.friends.length ? frRow('selfr') : '<div class="muted">You have no friends yet.</div>'}
      <div class="muted" style="margin:10px 0 6px">Treat · you have ${S.balance} coins</div>${menuH('seltr')}
      <input class="field" id="note" style="width:100%;margin:12px 0;border-radius:14px" maxlength="80" placeholder="Add a note (optional)" value="${esc(S.sel.note)}" autocomplete="off">
      <button class="btn" style="width:100%" data-a="dosend" ${!t || !to || short > 0 ? 'disabled' : ''}>${!to ? 'Pick a friend' : !t ? 'Pick a treat' : short > 0 ? `Need ${short} more coins` : `Send ${esc(t.emoji)} ${esc(t.name)} to ${esc(to.name)} · ${t.cost} coins`}</button></div>`;
  }
  async function doSend(btn) {
    const s = S.sel; if (!s || !s.to || !s.treat) return;
    await guard(btn, async () => {
      const r = await A.post('/treats', { to: s.to, treat: s.treat, note: $('#note').value.trim() || undefined });
      S.balance = r.balance; closeSheet(); confetti(r.treat.emoji); toast(`Sent ${r.treat.name} to ${r.recipient.name}`);
      if (S.thread && S.thread.user.id === s.to) appendMsg(r.message);
      softRefresh(refreshChats, refreshTreats, refreshWallet);
    });
  }
  async function openWallet() {
    const bg = openSheetBg('wallet'); bg.innerHTML = '<div class="sheet pad"><div class="grab"></div><h2>Wallet</h2><div class="muted">Loading…</div></div>';
    try { await refreshWallet(); } catch (e) { toast(errText(e)); }
    const label = { welcome_bonus: 'Welcome bonus', daily_sprinkle: 'Daily bonus', treat_sent: 'Treat sent', treat_received: 'Treat received', admin_adjustment: 'Adjustment' };
    if (!$('#wallet')) return;
    bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="Wallet"><div class="grab"></div><div class="wallet"><span class="sprinkle">🍬</span><div style="font-weight:700">Your wallet</div><div class="n">${S.balance}</div><div style="opacity:.9;margin-top:4px">treat coins</div></div>
      <div class="sec"><h2 style="font-size:19px">History</h2></div>
      ${S.ledger.map((x) => `<div class="log"><div style="flex:1;min-width:0"><b>${esc(label[x.reason] || x.reason)}</b><div class="muted">${tm(x.createdAt)}</div></div><b style="color:${x.delta > 0 ? 'var(--mint)' : 'var(--ink)'}">${x.delta > 0 ? '+' : ''}${x.delta}</b></div>`).join('')}
      <p class="lg-note" style="margin-top:14px">Coins have no cash value and can only be used inside Treat.</p></div>`;
  }
  async function claimDaily(btn) {
    await guard(btn, async () => {
      try { const r = await A.post('/wallet/daily'); S.balance = r.balance; confetti('🍬'); toast(`+${r.claimed} coins`); softRefresh(refreshWallet); }
      catch (e) { if (e.code === 'already_claimed') toast('Already claimed today. Come back tomorrow!'); else throw e; }
    });
  }

  /* ---------------- friends ---------------- */
  function friendsV() {
    const inc = incoming(), out = S.requests.filter((r) => r.direction === 'outgoing');
    const reqRow = (r) => `<div class="row" style="cursor:default">${av(r.user.color, r.user.name, 44)}<div class="grow"><b>${esc(r.user.name)}</b><span>@${esc(r.user.handle)}${r.direction === 'incoming' ? ' · wants to be friends' : ' · request sent'}</span></div>
      ${r.direction === 'incoming' ? `<button class="btn sm" data-a="accept" data-id="${r.requestId}">Accept</button><button class="btn sm ghost" data-a="decline" data-id="${r.requestId}">Decline</button>` : `<button class="btn sm ghost" data-a="decline" data-id="${r.requestId}">Cancel</button>`}</div>`;
    return padded(`<div class="sec"><h2>Friends</h2></div>
      <input class="field" id="fq" style="width:100%;border-radius:14px" placeholder="Search by username or name" autocomplete="off" aria-label="Search people">
      <div id="fres" aria-live="polite"></div>
      ${inc.length || out.length ? `<div class="sec"><h2 style="font-size:19px">Requests</h2></div>${inc.map(reqRow).join('')}${out.map(reqRow).join('')}` : ''}
      <div class="sec"><h2 style="font-size:19px">Your friends</h2><span class="muted">${S.friends.length}</span></div>
      ${S.friends.length ? S.friends.map((f) => `<div class="row" style="cursor:default">${av(f.color, f.name, 44)}<div class="grow"><b>${esc(f.name)}</b><span>@${esc(f.handle)}</span></div><button class="btn sm ghost" data-a="thread" data-id="${f.id}">Message</button><button class="ib" data-a="friendmenu" data-id="${f.id}" aria-label="More options for ${esc(f.name)}">${ic('more')}</button></div>`).join('') : empty('No friends yet', 'Search for a username above to send your first request.')}`);
  }
  let searchSeq = 0, searchTimer = null;
  async function runSearch() {
    const inp = $('#sq') || $('#fq'), box = $('#sres') || $('#fres'); if (!inp || !box) return;
    const q = inp.value || '';
    if (!q.trim() && inp.id === 'sq') { box.innerHTML = '<p class="muted" style="margin:14px 2px">Find people by their username or name.</p>'; return; }
    if (q.trim().length < 2) { box.innerHTML = q.trim() ? '<p class="muted" style="margin:8px 2px">Type at least 2 characters.</p>' : ''; return; }
    const my = ++searchSeq;
    try {
      const r = await A.get('/users/search?q=' + encodeURIComponent(q.trim()));
      if (my !== searchSeq || !($('#sres') || $('#fres'))) return;
      box.innerHTML = r.users.length ? r.users.map((u) => {
        const req = S.requests.find((x) => x.user.id === u.id);
        const btn = u.relation === 'friend' ? `<button class="btn sm ghost" data-a="thread" data-id="${u.id}">Message</button>`
          : u.relation === 'request_received' && req ? `<button class="btn sm" data-a="accept" data-id="${req.requestId}">Accept</button>`
          : u.relation === 'request_sent' && req ? `<button class="btn sm ghost" data-a="decline" data-id="${req.requestId}">Requested</button>`
          : `<button class="btn sm" data-a="add" data-handle="${esc(u.handle)}">Add</button>`;
        return `<div class="row" style="cursor:default">${av(u.color, u.name, 44)}<div class="grow"><b>${esc(u.name)}</b><span>@${esc(u.handle)}</span></div>${btn}</div>`;
      }).join('') : '<p class="muted" style="margin:8px 2px">Nobody found. Check the spelling, or ask your friend to join Treat first.</p>';
    } catch (e) { if (my === searchSeq) box.innerHTML = `<p class="muted">${esc(errText(e))}</p>`; }
  }
  function friendMenu(id) {
    const f = S.friends.find((x) => x.id === id); if (!f) return;
    const bg = openSheetBg();
    bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="${esc(f.name)}"><div class="grab"></div><div style="display:flex;gap:12px;align-items:center;margin-bottom:12px">${av(f.color, f.name, 48)}<div><b>${esc(f.name)}</b><div class="muted">@${esc(f.handle)}</div></div></div>
      <button class="setrow" data-a="treatto" data-id="${f.id}"><span><b>Send a treat</b></span></button>
      <button class="setrow" data-a="unfriend" data-id="${f.id}"><span><b>Remove friend</b></span></button>
      <button class="setrow" data-a="block" data-id="${f.id}"><span><b>Block</b><br><span class="muted">They won't be able to find or message you</span></span></button></div>`;
  }

  /* ---------------- me ---------------- */
  function meV() {
    const m = S.me;
    return padded(`<div class="profile-head">${av(m.color, m.name, 84)}<h1 style="font-size:28px">${esc(m.name)}</h1><span class="muted">@${esc(m.handle)}</span>${m.bio ? `<p style="margin:6px 0 0">${esc(m.bio)}</p>` : ''}</div>
      <div class="stats"><button class="stat" data-a="tofriends" aria-label="Show my friends"><b>${S.friends.length}</b><span class="muted">friends</span></button><div class="stat"><b>${S.balance}</b><span class="muted">coins</span></div><div class="stat"><b>${S.treats.filter((t) => t.from.id === m.id).length}</b><span class="muted">treats sent</span></div></div>
      <div class="sec" id="myfriends"><h2 style="font-size:19px">Your friends</h2><span class="muted">${S.friends.length}</span></div>
      ${S.friends.length ? S.friends.map((f) => `<div class="row" style="cursor:default">${av(f.color, f.name, 44)}<div class="grow"><b>${esc(f.name)}</b><span>@${esc(f.handle)}</span></div><button class="btn sm ghost" data-a="thread" data-id="${f.id}">Message</button><button class="ib" data-a="friendmenu" data-id="${f.id}" aria-label="More options for ${esc(f.name)}">${ic('more')}</button></div>`).join('')
        : empty('No friends yet', 'Find people by username and send a request.', '<button class="btn" data-a="opensearch">Find friends</button>')}
      ${S.friends.length ? '<button class="btn ghost" style="width:100%;margin:8px 0 14px" data-a="opensearch">Find more friends</button>' : ''}
      <div class="sec"><h2 style="font-size:19px">Settings</h2></div>
      <button class="setrow" data-a="editprofile"><span><b>Edit profile</b><br><span class="muted">Name, username, bio and colour</span></span></button>
      <button class="setrow" data-a="changeemail"><span><b>Email</b><br><span class="muted">${esc(m.email)} · ${m.emailVerified ? 'verified' : 'not verified'}</span></span></button>
      <button class="setrow" data-a="changepw"><span><b>Change password</b></span></button>
      <button class="setrow" data-a="sessions"><span><b>Signed-in devices</b><br><span class="muted">See where you are signed in and sign out others</span></span></button>
      <button class="setrow" data-a="blocks"><span><b>Blocked people</b></span></button>
      <button class="setrow" data-a="logout"><span><b>Sign out</b></span></button>
      <button class="setrow" data-a="deleteacct"><span><b style="color:var(--danger)">Delete account</b><br><span class="muted">Erases your profile, chats and treats</span></span></button>`);
  }
  // Generic form in a bottom sheet. onSubmit(values) may throw an ApiError to show a message.
  function formSheet({ title, intro, fields, submit, danger, onSubmit }) {
    const bg = openSheetBg();
    bg.innerHTML = `<form class="sheet pad" data-form="sheet" novalidate role="dialog" aria-label="${esc(title)}"><div class="grab"></div><h2>${esc(title)}</h2>${intro ? `<p class="muted" style="margin:0 0 10px">${intro}</p>` : ''}
      ${fields.map((f) => `<label class="lg-l" style="margin-bottom:10px">${esc(f.label)}${f.type === 'textarea' ? `<textarea class="lg-i" name="${f.name}" rows="3" maxlength="${f.max || 200}">${esc(f.value || '')}</textarea>` : f.type === 'color' ? `<span class="swatches" role="radiogroup">${AVC.map((c, i) => `<button type="button" class="swatch ${Number(f.value) === i ? 'sel' : ''}" style="background:${c}" data-a="pickcolor" data-id="${i}" aria-label="Colour ${i + 1}"></button>`).join('')}<input type="hidden" name="${f.name}" value="${esc(f.value)}"></span>` : `<input class="lg-i" name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" maxlength="${f.max || 100}" autocomplete="${f.auto || 'off'}">`}</label>`).join('')}
      <div class="lg-err" id="fs-err" role="alert"></div><button class="btn lg-big" ${danger ? 'style="background:var(--danger);color:#fff"' : ''}>${esc(submit)}</button></form>`;
    $('form', bg)._on = onSubmit;
    const first = $('input:not([type=hidden]),textarea', bg); if (first) first.focus();
  }
  async function submitSheet(f) {
    const btn = $('button:not([type=button])', f), err = $('#fs-err'); err.textContent = '';
    const vals = Object.fromEntries(new FormData(f).entries());
    btn.disabled = true;
    try { await f._on(vals); } catch (e) { err.textContent = errText(e); } finally { if (btn.isConnected) btn.disabled = false; }
  }
  const editProfile = () => formSheet({ title: 'Edit profile', submit: 'Save', fields: [
    { name: 'name', label: 'Name', value: S.me.name, max: 40 }, { name: 'handle', label: 'Username', value: S.me.handle, max: 20 },
    { name: 'bio', label: 'Bio', type: 'textarea', value: S.me.bio, max: 160 }, { name: 'color', label: 'Colour', type: 'color', value: S.me.color }],
  onSubmit: async (v) => { S.me = (await A.patch('/me', { name: v.name, handle: v.handle, bio: v.bio, color: Number(v.color) })).user; closeSheet(); render(); toast('Profile saved'); } });
  const changePw = () => formSheet({ title: 'Change password', intro: 'You will stay signed in here. Other devices are signed out.', submit: 'Change password', fields: [
    { name: 'currentPassword', label: 'Current password', type: 'password', auto: 'current-password', max: 200 }, { name: 'newPassword', label: 'New password (8+ characters)', type: 'password', auto: 'new-password', max: 200 }],
  onSubmit: async (v) => { await A.post('/auth/change-password', v); closeSheet(); toast('Password changed'); } });
  const changeEmail = () => formSheet({ title: 'Change email', intro: 'We will email a link to the new address. Your email changes after you open it.', submit: 'Send link', fields: [
    { name: 'newEmail', label: 'New email', type: 'email', auto: 'email', max: 254 }, { name: 'password', label: 'Your password', type: 'password', auto: 'current-password', max: 200 }],
  onSubmit: async (v) => { await A.post('/me/email', v); closeSheet(); toast('Check your new inbox'); } });
  const deleteAcct = () => formSheet({ title: 'Delete account', danger: true, intro: 'This erases your profile, friends, chats and treats. It cannot be undone.', submit: 'Delete my account', fields: [
    { name: 'password', label: 'Your password', type: 'password', auto: 'current-password', max: 200 }],
  onSubmit: async (v) => { await A.del('/me', { password: v.password }); await A.logout(); signedOut(); toast('Account deleted'); } });
  async function openSessions() {
    const bg = openSheetBg('sessions'); bg.innerHTML = '<div class="sheet pad"><div class="grab"></div><h2>Signed-in devices</h2><div class="muted">Loading…</div></div>';
    try {
      const r = await A.get('/me/sessions');
      bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="Signed-in devices"><div class="grab"></div><h2>Signed-in devices</h2>${r.sessions.map((s) => `<div class="row" style="cursor:default"><div class="grow"><b>${s.current ? 'This device' : esc((s.userAgent || 'Unknown device').slice(0, 40))}</b><span>Last active ${tm(s.lastActiveAt)}</span></div>${s.current ? '' : `<button class="btn sm ghost" data-a="revoke" data-id="${s.id}">Sign out</button>`}</div>`).join('')}
        <button class="btn ghost" style="width:100%;margin-top:12px" data-a="logoutall">Sign out everywhere</button></div>`;
    } catch (e) { toast(errText(e)); closeSheet(); }
  }
  async function openBlocks() {
    const bg = openSheetBg('blocks');
    try {
      const r = await A.get('/blocks');
      bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="Blocked people"><div class="grab"></div><h2>Blocked people</h2>${r.blocks.length ? r.blocks.map((u) => `<div class="row" style="cursor:default">${av(u.color, u.name, 44)}<div class="grow"><b>${esc(u.name)}</b><span>@${esc(u.handle)}</span></div><button class="btn sm ghost" data-a="unblock" data-id="${u.id}">Unblock</button></div>`).join('') : empty('Nobody blocked', 'People you block will be listed here.')}</div>`;
    } catch (e) { toast(errText(e)); closeSheet(); }
  }

  /* ---------------- home top bar: search, post, photo, activity, notifications ---------------- */
  const closeOverlay = () => document.querySelectorAll('.ov.page').forEach((o) => o.remove());
  function openOverlay(id, headHtml) {
    const old = $('#' + id); if (old) old.remove();
    const o = document.createElement('div'); o.className = 'ov page'; o.id = id;
    o.innerHTML = `<div class="th-h pad"><button class="ib" data-a="closeov" aria-label="Back">${ic('back')}</button>${headHtml}</div><div class="ovb pad" id="${id}-b"></div>`;
    $('#app').appendChild(o); return $('#' + id + '-b');
  }

  function openSearch() {
    const b = openOverlay('sov', '<input class="field" id="sq" placeholder="Search friends by username or name" autocomplete="off" aria-label="Search people" style="flex:1">');
    b.id = 'sres'; b.setAttribute('aria-live', 'polite');
    runSearch(); $('#sq').focus();
  }

  function actLine(i) {
    const u = i.user ? esc(i.user.name) : '', q = (t) => (t ? ` <span class="muted">“${esc(t)}”</span>` : '');
    switch (i.kind) {
      case 'post': return ['📝', `You posted${i.photo ? ' a photo' : ''}${q(i.text)}`];
      case 'treat_sent': return [i.emoji, `You sent <b>${u}</b> ${esc(i.label)}${q(i.text)}`];
      case 'treat_received': return [i.emoji, `<b>${u}</b> sent you ${esc(i.label)}${q(i.text)}`];
      case 'friend': return ['🤝', `You and <b>${u}</b> are friends`];
      case 'like': return ['❤️', `You liked <b>${u}</b>'s post${q(i.text)}`];
      default: return ['💬', `You commented on <b>${u}</b>'s post${q(i.text)}`];
    }
  }
  function drawActivity() {
    const b = $('#aov-b'); if (!b) return;
    b.innerHTML = S.act.length ? S.act.map((i) => { const [e, t] = actLine(i); return `<div class="nrow"><span class="nic">${esc(e)}</span><div class="grow">${t}<div class="t">${tm(i.at)}</div></div></div>`; }).join('') + (S.actNext ? '<button class="btn ghost" style="width:100%;margin-top:12px" data-a="moreact">Load more</button>' : '')
      : empty('Nothing yet', 'Your posts, treats, likes and comments will be listed here.');
  }
  async function openActivity() {
    const b = openOverlay('aov', '<b style="font-size:19px;font-family:var(--font-display)">Your activity</b>');
    b.innerHTML = '<p class="muted">Loading…</p>';
    try { const r = await A.get('/activity?limit=20'); S.act = r.items; S.actNext = r.nextBefore; drawActivity(); } catch (e) { toast(errText(e)); closeOverlay(); }
  }

  const NOTE = {
    friend_request: (n) => ['👋', `<b>${esc(n.actor.name)}</b> sent you a friend request`],
    friend_accepted: (n) => ['🤝', `<b>${esc(n.actor.name)}</b> accepted your friend request`],
    treat_received: (n) => [n.data.emoji || '🍬', `<b>${esc(n.actor.name)}</b> sent you ${esc(n.data.name || 'a treat')}${n.data.coins ? ` · +${n.data.coins} coins` : ''}`],
    post_like: (n) => ['❤️', `<b>${esc(n.actor.name)}</b> liked your post`],
    post_comment: (n) => ['💬', `<b>${esc(n.actor.name)}</b> commented: <span class="muted">“${esc(n.data.text || '')}”</span>`],
  };
  function drawNotifs() {
    const b = $('#nov-b'); if (!b) return;
    b.innerHTML = S.notifs.length ? S.notifs.filter((n) => n.actor && NOTE[n.type]).map((n, i) => { const [e, t] = NOTE[n.type](n); return `<button class="nrow ${n._new ? 'new' : ''}" data-a="notif" data-i="${i}"><span class="nic">${esc(e)}</span><div class="grow">${t}<div class="t">${tm(n.createdAt)}</div></div>${n._new ? '<span class="dot" aria-label="New"></span>' : ''}</button>`; }).join('') + (S.notifNext ? '<button class="btn ghost" style="width:100%;margin-top:12px" data-a="morenotifs">Load more</button>' : '')
      : empty('No notifications yet', 'Friend requests, treats, likes and comments show up here.');
  }
  async function openNotifs() {
    const b = openOverlay('nov', '<b style="font-size:19px;font-family:var(--font-display)">Notifications</b>');
    b.innerHTML = '<p class="muted">Loading…</p>';
    try {
      const r = await A.get('/notifications?limit=30');
      S.notifs = r.notifications.map((n) => ({ ...n, _new: !n.readAt })); S.notifNext = r.nextBefore; drawNotifs();
      if (r.unread) { S.notifUnread = 0; drawTop(); A.post('/notifications/read').catch(() => {}); }
    } catch (e) { toast(errText(e)); closeOverlay(); }
  }
  function onNotif(n) {
    if (!n.actor) return;
    if ($('#nov')) { S.notifs.unshift({ ...n, _new: true }); drawNotifs(); A.post('/notifications/read').catch(() => {}); }
    else { S.notifUnread++; drawTop(); }
    if (!$('#nov')) { // the list is already on screen when it is open, so no toast then
      if (n.type === 'post_like') toast(`${n.actor.name} liked your post`);
      else if (n.type === 'post_comment') toast(`${n.actor.name} commented on your post`);
    }
    if (n.type === 'post_like' || n.type === 'post_comment') softRefresh(refreshFeed);
  }
  function openNotif(i) {
    const n = S.notifs.filter((x) => x.actor && NOTE[x.type])[Number(i)]; if (!n) return;
    if (n.type === 'post_like' || n.type === 'post_comment') openComments(n.postId);
    else if (n.type === 'friend_request') { closeOverlay(); S.tab = 'friends'; render(); softRefresh(refreshFriends); }
    else if (S.friends.some((f) => f.id === n.actor.id)) openThread(n.actor.id);
  }

  /* ---- posting ---- */
  async function prepareImage(file) {
    if (!/^image\//.test(file.type)) throw new Error('Choose an image file');
    try { // shrink in the browser: faster upload, and the picture's location data is dropped
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, 1440 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
      if (blob) return blob;
    } catch { /* fall back to the original file; the server checks it */ }
    if (file.size <= 7 * 1024 * 1024) return file;
    throw new Error('That photo could not be read. Try a JPEG or PNG.');
  }
  function composerState() {
    const d = S.draft; if (!d) return;
    const text = ($('#pbody') || {}).value || '';
    const go = $('#pgo'); if (go) go.disabled = d.busy || !(text.trim() || d.file);
    const c = $('#pcount'); if (c) c.textContent = text.length + '/500';
  }
  function drawPreview() {
    const d = S.draft, box = $('#pprev'); if (!box) return;
    box.innerHTML = d.file ? `<div class="pprev"><img src="${esc(d.url)}" alt="Selected photo"><button type="button" class="x" data-a="rmphoto" aria-label="Remove photo">${ic('close')}</button></div>` : '';
    composerState();
  }
  function openComposer(pickPhoto) {
    if (S.draft && S.draft.url) URL.revokeObjectURL(S.draft.url);
    S.draft = { file: null, url: '', busy: false };
    const bg = openSheetBg('csheet2');
    bg.innerHTML = `<form class="sheet pad" data-form="post" novalidate role="dialog" aria-label="New post"><div class="grab"></div><h2>New post</h2>
      <div style="display:flex;gap:10px;align-items:flex-start">${av(S.me.color, S.me.name, 40)}<textarea class="field" name="body" id="pbody" rows="3" maxlength="500" placeholder="Share a moment with your friends…" aria-label="Post text" style="border-radius:14px;resize:none"></textarea></div>
      <div id="pprev"></div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:10px"><button type="button" class="btn sm ghost" data-a="pickphoto">${ic('image')} Photo</button><input type="file" id="pfile" accept="image/*" hidden><span class="muted" id="pcount" style="margin-left:auto">0/500</span></div>
      <div class="lg-err" id="fs-err" role="alert"></div><button class="btn lg-big" id="pgo" disabled>Post</button></form>`;
    if (pickPhoto) $('#pfile').click(); else $('#pbody').focus();
  }
  async function doPost(f) {
    const d = S.draft; if (!d || d.busy) return;
    const text = f.elements.body.value.trim(), err = $('#fs-err'), go = $('#pgo'); err.textContent = '';
    if (!text && !d.file) return;
    d.busy = true; go.disabled = true; go.textContent = d.file ? 'Uploading…' : 'Posting…';
    try {
      let mediaId;
      if (d.file) { const blob = await prepareImage(d.file); mediaId = (await A.upload(blob)).id; }
      const r = await A.post('/posts', { ...(text ? { body: text } : {}), ...(mediaId ? { mediaId } : {}) });
      S.feed.unshift(r.post); if (S.draft && S.draft.url) URL.revokeObjectURL(S.draft.url); S.draft = null;
      closeSheet(); S.tab = 'home'; render(); $('#view').scrollTop = 0; toast('Posted');
    } catch (e) { err.textContent = errText(e); d.busy = false; go.disabled = false; go.textContent = 'Post'; composerState(); }
  }
  function postMenu(id) {
    const bg = openSheetBg();
    bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="Post options"><div class="grab"></div><button class="setrow" data-a="delpost" data-id="${id}"><span><b style="color:var(--danger)">Delete post</b><br><span class="muted">Removes it, its photo, likes and comments</span></span></button></div>`;
  }

  /* ---- comments ---- */
  function drawComments() {
    const c = S.cm, box = $('#cm-list'); if (!c || !box) return;
    box.innerHTML = c.items.length ? c.items.map((x) => `<div class="cmr">${av(x.author.color, x.author.name, 32)}<div class="grow"><b>${esc(x.author.name)}</b> <small>${ago(x.createdAt)}</small><div>${esc(x.body)}</div></div>${x.author.id === S.me.id || c.post.author.id === S.me.id ? `<button class="ib" style="width:30px;height:30px" data-a="delcm" data-id="${x.id}" aria-label="Delete comment">${ic('close')}</button>` : ''}</div>`).join('') : '<p class="muted" style="margin:8px 0">No comments yet. Be the first.</p>';
    box.scrollTop = box.scrollHeight;
  }
  async function openComments(id) {
    const bg = openSheetBg('cmsheet'); bg.innerHTML = '<div class="sheet pad"><div class="grab"></div><h2>Comments</h2><div class="muted">Loading…</div></div>';
    try {
      const post = S.feed.find((x) => String(x.id) === String(id)) || (await A.get('/posts/' + id)).post;
      const r = await A.get(`/posts/${id}/comments`);
      if (!$('#cmsheet')) return;
      S.cm = { post, items: r.comments };
      bg.innerHTML = `<div class="sheet pad" role="dialog" aria-label="Comments"><div class="grab"></div><h2>Comments</h2><div class="cm-scroll" id="cm-list" aria-live="polite"></div>
        <form class="cm-f" data-form="comment" data-id="${esc(id)}"><input class="field" name="body" maxlength="300" placeholder="Add a comment…" autocomplete="off" aria-label="Add a comment"><button class="btn sm">Send</button></form></div>`;
      drawComments(); $('input[name=body]', bg).focus();
    } catch (e) { toast(e.status === 404 ? 'That post is no longer available' : errText(e)); closeSheet(); }
  }
  async function sendComment(f) {
    const inp = f.elements.body, body = inp.value.trim(), id = f.dataset.id; if (!body) return;
    inp.value = ''; inp.disabled = true;
    try {
      const r = await A.post(`/posts/${id}/comments`, { body });
      if (S.cm) { S.cm.items.push(r.comment); drawComments(); }
      const p = S.feed.find((x) => String(x.id) === String(id)); if (p) { p.comments = r.comments; redrawPost(id); }
    } catch (e) { inp.value = body; toast(errText(e)); } finally { inp.disabled = false; inp.focus(); }
  }

  /* ---------------- sign in / sign up ---------------- */
  function loginShell(inner) {
    let o = $('#login');
    if (!o) { o = document.createElement('div'); o.id = 'login'; o.className = 'ov login'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Sign in to Treat'); $('#app').appendChild(o); }
    $('#app').classList.add('auth');
    o.innerHTML = `<div class="lg-top pad"><div class="logo"><svg width="40" height="40" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="8" fill="currentColor"/><path d="M8 16L2 10v12zM24 16l6-6v12z" fill="currentColor"/></svg>treat</div>
      <p class="lg-tag">Say thanks with a donut.</p>
      <ul class="lg-about">
        <li><span class="ico">${ic('send')}</span><div><b>Send treats</b><span class="d">Pick a chai, a cupcake or a pizza slice and send it to a friend with a note.</span></div></li>
        <li><span class="ico">${ic('chat')}</span><div><b>Chat</b><span class="d">Message friends one to one, with live delivery and read receipts.</span></div></li>
        <li><span class="ico">${ic('users')}</span><div><b>Friends</b><span class="d">Find people by username, accept requests, block anyone you like.</span></div></li>
        <li><span class="ico">🍬</span><div><b>Coins</b><span class="d">Earn coins every day and whenever a friend treats you.</span></div></li>
      </ul></div><div class="lg-card pad">${inner}</div>`;
  }
  const pwField = (name, label, auto) => `<label class="lg-l">${label}<span class="lg-pw"><input class="lg-i" name="${name}" type="password" autocomplete="${auto}" maxlength="200"><button type="button" class="lg-show" data-a="showpw">Show</button></span></label>`;
  function showAuth(msg) {
    if (S.stopStream) { S.stopStream(); S.stopStream = null; }
    closeThread(true); closeSheet();
    const m = S.authMode;
    if (m === 'signup') {
      loginShell(`<form data-form="signup" novalidate style="display:flex;flex-direction:column;gap:12px"><h1 style="font-size:28px">Create your account</h1>
        <label class="lg-l">Your name<input class="lg-i" name="name" maxlength="40" autocomplete="name" placeholder="Aanya Sharma"></label>
        <label class="lg-l">Username<input class="lg-i" id="su-handle" name="handle" maxlength="20" autocomplete="username" placeholder="aanya"><span class="muted" id="su-hint" aria-live="polite" style="font-weight:400"></span></label>
        <label class="lg-l">Email<input class="lg-i" name="email" type="email" maxlength="254" autocomplete="email" placeholder="you@example.com"></label>
        ${pwField('password', 'Password (8+ characters)', 'new-password')}
        <div class="lg-err" id="lg-err" role="alert">${esc(msg || '')}</div><button class="btn lg-big">Create account and get 60 coins</button>
        <p class="lg-sw">Already have an account? <button type="button" class="lg-link" data-a="authmode" data-id="login">Sign in</button></p></form>`);
    } else if (m === 'forgot') {
      loginShell(`<form data-form="forgot" novalidate style="display:flex;flex-direction:column;gap:12px"><h1 style="font-size:28px">Reset your password</h1><p class="muted" style="margin:0">Enter your email and we will send you a link.</p>
        <label class="lg-l">Email<input class="lg-i" name="email" type="email" maxlength="254" autocomplete="email"></label><div class="lg-err" id="lg-err" role="alert"></div>
        <button class="btn lg-big">Send reset link</button><p class="lg-sw"><button type="button" class="lg-link" data-a="authmode" data-id="login">Back to sign in</button></p></form>`);
    } else {
      loginShell(`<form data-form="login" novalidate style="display:flex;flex-direction:column;gap:12px"><h1 style="font-size:28px">Welcome back</h1>
        <label class="lg-l">Email or username<input class="lg-i" name="identifier" maxlength="254" autocomplete="username"></label>
        ${pwField('password', 'Password', 'current-password')}
        <div class="lg-err" id="lg-err" role="alert">${esc(msg || '')}</div><button class="btn lg-big">Sign in</button>
        <button type="button" class="lg-link" data-a="authmode" data-id="forgot">Forgot your password?</button>
        <p class="lg-sw">New to Treat? <button type="button" class="lg-link" data-a="authmode" data-id="signup">Create an account</button></p></form>`);
    }
  }
  async function afterAuth(user) {
    S.me = user; S.tab = 'home';
    await loadAll();
    const o = $('#login'); if (o) o.remove(); $('#app').classList.remove('auth');
    render(); startStream();
  }
  async function submitAuth(f, kind) {
    const err = $('#lg-err'), btn = $('.btn', f); err.textContent = ''; btn.disabled = true;
    const v = Object.fromEntries(new FormData(f).entries());
    try {
      if (kind === 'login') await afterAuth(await A.login({ identifier: v.identifier, password: v.password }));
      else if (kind === 'signup') { await afterAuth(await A.register({ name: v.name, handle: v.handle, email: v.email, password: v.password, color: Math.floor(Math.random() * 8) })); toast('Welcome! Check your email to verify your address.'); }
      else if (kind === 'forgot') { await A.open('POST', '/auth/forgot-password', { email: v.email }); err.style.color = 'var(--mint)'; err.textContent = 'If that email has an account, a reset link is on its way.'; }
    } catch (e) { err.style.color = ''; err.textContent = errText(e); } finally { if (btn.isConnected) btn.disabled = false; }
  }
  let hintTimer = null;
  function checkHandle(v) {
    clearTimeout(hintTimer); const h = $('#su-hint'); if (!h) return;
    if (!v) { h.textContent = ''; return; }
    if (!/^[A-Za-z0-9_]{3,20}$/.test(v)) { h.textContent = 'Use 3 to 20 letters, numbers or underscores'; return; }
    hintTimer = setTimeout(async () => {
      try { const r = await A.open('GET', '/auth/handle-available?handle=' + encodeURIComponent(v)); const el = $('#su-hint'); if (el) { el.textContent = r.available ? '✓ Available' : 'Already taken'; el.style.color = r.available ? 'var(--mint)' : 'var(--danger)'; } } catch { /* ignore */ }
    }, 350);
  }
  function signedOut() { closeOverlay(); S.me = null; S.feed = []; S.notifs = []; S.notifUnread = 0; S.draft = null; S.friends = []; S.requests = []; S.chats = []; S.thread = null; S.authMode = 'login'; $('#top').innerHTML = ''; $('#view').innerHTML = ''; $('#nav').innerHTML = ''; showAuth(); }

  /* ---------------- live events ---------------- */
  function startStream() {
    if (S.stopStream) S.stopStream();
    let first = true;
    S.stopStream = A.stream((type, d) => {
      if (type === 'message.new') {
        if (S.thread && S.thread.user.id === d.from.id) appendMsg(d.message);
        else toast(`${d.from.name}: ${d.message.body.slice(0, 60)}`);
        softRefresh(refreshChats);
      } else if (type === 'message.read') {
        if (S.thread && S.thread.user.id === d.by) { S.thread.messages.forEach((m) => { if (m.senderId === S.me.id && m.id <= d.upTo) m.readAt = m.readAt || new Date().toISOString(); }); drawMsgs(); }
      } else if (type === 'treat.received') {
        if (S.thread && S.thread.user.id === d.from.id) appendMsg(d.message);
        confetti(d.treat.emoji); toast(`${d.from.name} sent you ${d.treat.name}. +${d.coinsReceived} coins`);
        softRefresh(refreshChats, refreshWallet, refreshTreats);
      } else if (type === 'notification') { onNotif(d.notification);
      } else if (type === 'friend.request') { toast(`${d.user.name} sent you a friend request`); softRefresh(refreshFriends); }
      else if (type === 'friend.accepted') { toast(`${d.user.name} is now your friend`); softRefresh(refreshFriends, refreshChats); }
    }, (up) => {
      S.live = up; const b = $('#offline'); if (b) b.hidden = up;
      if (up && !first) softRefresh(refreshChats, refreshFriends, refreshWallet, refreshFeed, refreshNotifs); // catch up after a dropped connection
      if (up) first = false;
    });
  }

  /* ---------------- email-link pages ---------------- */
  function linkPage() {
    const path = location.pathname.replace(/\/$/, ''), token = new URLSearchParams(location.search).get('token') || '';
    const kinds = { '/verify-email': ['/auth/verify-email', 'Verifying your email…', 'Your email is verified.'], '/confirm-email': ['/auth/confirm-email-change', 'Confirming your new email…', 'Your email was changed.'] };
    if (path === '/reset-password') {
      history.replaceState(null, '', '/');
      loginShell(`<form data-form="reset" novalidate style="display:flex;flex-direction:column;gap:12px" data-token="${esc(token)}"><h1 style="font-size:28px">Choose a new password</h1>
        ${pwField('password', 'New password (8+ characters)', 'new-password')}<div class="lg-err" id="lg-err" role="alert"></div><button class="btn lg-big">Save password</button></form>`);
      return true;
    }
    if (kinds[path]) {
      history.replaceState(null, '', '/');
      const [api, busy, done] = kinds[path];
      loginShell(`<div style="display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center"><h1 style="font-size:26px" id="lp-t">${busy}</h1><p class="muted" id="lp-d"></p><button class="btn lg-big" id="lp-b" hidden data-a="home">Open Treat</button></div>`);
      A.open('POST', api, { token }).then(() => { $('#lp-t').textContent = done; }, (e) => { $('#lp-t').textContent = 'That link did not work'; $('#lp-d').textContent = e.message; }).finally(() => { $('#lp-b').hidden = false; });
      return true;
    }
    return false;
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    const act = a.dataset.a, id = a.dataset.id;
    switch (act) {
      case 'sheetbg': if (e.target === a) closeSheet(); break;
      case 'tab': S.tab = id; closeSheet(); closeOverlay(); render(); if (id === 'chat') softRefresh(refreshChats, refreshFriends); else if (id === 'friends') softRefresh(refreshFriends); else if (id === 'treat') softRefresh(refreshWallet, refreshTreats); else if (id === 'home') softRefresh(refreshWallet, refreshTreats, refreshFeed, refreshNotifs); break;
      case 'thread': closeSheet(); openThread(id); break;
      case 'closethread': closeThread(); break;
      case 'older': guard(a, async () => { const t = S.thread; const r = await A.get(`/chats/${t.user.id}/messages?limit=30&before=${t.nextBefore}`); t.messages = r.messages.concat(t.messages); t.nextBefore = r.nextBefore; drawMsgs(true); }); break;
      case 'treatto': closeSheet(); openTreatSheet(id, null); break;
      case 'pick': openTreatSheet(null, id); break;
      case 'selfr': S.sel.to = id; drawTreatSheet(); break;
      case 'seltr': S.sel.treat = id; drawTreatSheet(); break;
      case 'dosend': doSend(a); break;
      case 'daily': claimDaily(a); break;
      case 'wallet': openWallet(); break;
      case 'resend': guard(a, async () => { try { await A.post('/auth/resend-verification'); toast('Email sent'); } catch (x) { if (x.code === 'too_soon') toast('Please wait a minute before asking again'); else throw x; } }); break;
      case 'add': guard(a, async () => { const r = await A.post('/friends/requests', { handle: a.dataset.handle }); toast(r.result === 'accepted' ? 'You are now friends' : r.result === 'requested' ? 'Request sent' : 'Already requested'); await refreshFriends(); render(); runSearch(); }); break;
      case 'accept': guard(a, async () => { await A.post(`/friends/requests/${id}/accept`); toast('Friend added'); await Promise.all([refreshFriends(), refreshChats()]); render(); runSearch(); }); break;
      case 'decline': guard(a, async () => { await A.del(`/friends/requests/${id}`); await refreshFriends(); render(); runSearch(); }); break;
      case 'friendmenu': friendMenu(id); break;
      case 'unfriend': askConfirm('Remove this friend?', 'Remove').then((yes) => yes && guard(a, async () => { await A.del(`/friends/${id}`); closeSheet(); await Promise.all([refreshFriends(), refreshChats()]); render(); })); break;
      case 'block': askConfirm('Block this person? They will no longer be able to find or message you.', 'Block').then((yes) => yes && guard(a, async () => { await A.put(`/blocks/${id}`); closeSheet(); await Promise.all([refreshFriends(), refreshChats()]); render(); toast('Blocked'); })); break;
      case 'unblock': guard(a, async () => { await A.del(`/blocks/${id}`); openBlocks(); }); break;
      case 'editprofile': editProfile(); break;
      case 'changepw': changePw(); break;
      case 'changeemail': changeEmail(); break;
      case 'deleteacct': deleteAcct(); break;
      case 'sessions': openSessions(); break;
      case 'revoke': guard(a, async () => { await A.del(`/me/sessions/${id}`); openSessions(); }); break;
      case 'logoutall': guard(a, async () => { await A.post('/auth/logout-all'); await A.logout(); signedOut(); }); break;
      case 'blocks': openBlocks(); break;
      case 'pickcolor': { const w = a.closest('.swatches'); w.querySelectorAll('.swatch').forEach((s) => s.classList.remove('sel')); a.classList.add('sel'); $('input[type=hidden]', w).value = id; break; }
      case 'logout': guard(a, async () => { await A.logout(); signedOut(); }); break;
      case 'authmode': S.authMode = id; showAuth(); break;
      case 'showpw': { const i = a.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; a.textContent = i.type === 'password' ? 'Show' : 'Hide'; break; }
      case 'opensearch': openSearch(); break;
      case 'tofriends': { const el = $('#myfriends'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); break; }
      case 'newpost': openComposer(false); break;
      case 'newphoto': openComposer(true); break;
      case 'openactivity': openActivity(); break;
      case 'opennotifs': openNotifs(); break;
      case 'closeov': { const all = document.querySelectorAll('.ov.page'); if (all.length) all[all.length - 1].remove(); break; }
      case 'notif': openNotif(a.dataset.i); break;
      case 'morenotifs': guard(a, async () => { const r = await A.get('/notifications?limit=30&before=' + S.notifNext); S.notifs = S.notifs.concat(r.notifications.map((n) => ({ ...n, _new: !n.readAt }))); S.notifNext = r.nextBefore; drawNotifs(); }); break;
      case 'moreact': guard(a, async () => { const r = await A.get('/activity?limit=20&before=' + encodeURIComponent(S.actNext)); S.act = S.act.concat(r.items); S.actNext = r.nextBefore; drawActivity(); }); break;
      case 'pickphoto': { const fi = $('#pfile'); if (fi) fi.click(); break; }
      case 'rmphoto': if (S.draft) { if (S.draft.url) URL.revokeObjectURL(S.draft.url); S.draft.file = null; S.draft.url = ''; drawPreview(); } break;
      case 'postmenu': postMenu(id); break;
      case 'delpost': askConfirm('Delete this post?', 'Delete').then((yes) => yes && guard(a, async () => { await A.del('/posts/' + id); S.feed = S.feed.filter((x) => String(x.id) !== String(id)); closeSheet(); render(); toast('Post deleted'); })); break;
      case 'morefeed': guard(a, async () => { const r = await A.get('/feed?limit=10&before=' + S.feedNext); S.feed = S.feed.concat(r.posts); S.feedNext = r.nextBefore; render(); }); break;
      case 'like': {
        const p = S.feed.find((x) => String(x.id) === id); if (!p) break;
        const was = p.liked; p.liked = !was; p.likes += was ? -1 : 1; redrawPost(id);
        (was ? A.del('/posts/' + id + '/like') : A.put('/posts/' + id + '/like')).then((r) => { p.liked = r.liked; p.likes = r.likes; redrawPost(id); }, (x) => { p.liked = was; p.likes += was ? 1 : -1; redrawPost(id); toast(errText(x)); });
        break;
      }
      case 'comments': openComments(id); break;
      case 'delcm': guard(a, async () => { const c = S.cm; await A.del(`/posts/${c.post.id}/comments/${id}`); c.items = c.items.filter((x) => String(x.id) !== id); drawComments(); const p = S.feed.find((x) => String(x.id) === String(c.post.id)); if (p) { p.comments = Math.max(0, p.comments - 1); redrawPost(p.id); } }); break;
      case 'home': location.href = '/'; break;
    }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form[data-form]'); if (!f) return; e.preventDefault();
    const k = f.dataset.form;
    if (k === 'msg') sendMsg(f);
    else if (k === 'sheet') submitSheet(f);
    else if (k === 'post') doPost(f);
    else if (k === 'comment') sendComment(f);
    else if (k === 'reset') {
      const err = $('#lg-err'); err.textContent = '';
      A.open('POST', '/auth/reset-password', { token: f.dataset.token, password: f.elements.password.value })
        .then(() => { S.authMode = 'login'; showAuth('Password changed. Sign in with your new password.'); }, (x) => { err.textContent = errText(x); });
    } else submitAuth(f, k);
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'fq' || e.target.id === 'sq') { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 300); }
    if (e.target.id === 'su-handle') checkHandle(e.target.value.trim());
    if (e.target.id === 'pbody') composerState();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'pfile' || !S.draft) return;
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (!/^image\//.test(f.type)) { toast('Please choose a photo'); return; }
    if (S.draft.url) URL.revokeObjectURL(S.draft.url);
    S.draft.file = f; S.draft.url = URL.createObjectURL(f); drawPreview();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me && S.tab === 'home' && !S.draft) softRefresh(refreshFeed, refreshNotifs); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if ($('.sheet-bg')) closeSheet(); else if ($('#thread')) closeThread(); else { const all = document.querySelectorAll('.ov.page'); if (all.length) all[all.length - 1].remove(); } } });

  /* ---------------- start ---------------- */
  async function boot() {
    A.onSignedOut(() => { if (S.me) { signedOut(); toast('You were signed out. Please sign in again.'); } });
    if (linkPage()) return;
    try {
      const u = A.hasSession() ? await A.restore() : null;
      if (u) { await afterAuth(u); return; }
    } catch (e) { if (e.status === 0) { showAuth('Cannot reach the server. Check your connection and reload.'); return; } }
    showAuth();
  }
  boot();
})();
