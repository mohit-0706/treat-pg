'use strict';
// Small client for the Treat API: keeps you signed in, refreshes the access token, and opens the live event stream.
(function () {
  const BASE = window.TREAT_API === 'demo' ? '/api/v1' : (window.TREAT_API || '/api/v1').replace(/\/$/, ''); // 'demo' = built-in pretend server (demo.js)
  let access = null;
  let refreshing = null;
  const RT = 'treat.refresh';
  const store = {
    get() { try { return localStorage.getItem(RT); } catch { return null; } },
    set(v) { try { v ? localStorage.setItem(RT, v) : localStorage.removeItem(RT); } catch { /* private mode */ } },
  };
  let onSignedOut = () => {};

  class ApiError extends Error {
    constructor(status, body) {
      const e = body && body.error;
      super((e && e.message) || 'Cannot reach the server. Check your connection and try again.');
      this.status = status; this.code = e && e.code; this.details = e && e.details;
    }
  }

  async function raw(method, path, body, token) {
    let res;
    try {
      res = await fetch(BASE + path, {
        method,
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch { throw new ApiError(0, null); }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  // One refresh at a time, even if several calls fail together.
  function refresh() {
    if (refreshing) return refreshing;
    const rt = store.get();
    if (!rt) return Promise.reject(new ApiError(401, { error: { code: 'unauthorized', message: 'Sign in required' } }));
    refreshing = raw('POST', '/auth/refresh', { refreshToken: rt })
      .then((r) => { access = r.accessToken; store.set(r.refreshToken); return r; })
      .catch((e) => { if (e.status >= 400 && e.status < 500) { access = null; store.set(null); onSignedOut(); } throw e; })
      .finally(() => { refreshing = null; });
    return refreshing;
  }

  async function request(method, path, body, opts = {}) {
    if (opts.auth === false) return raw(method, path, body, null);
    if (!access && store.get()) await refresh();
    try {
      return await raw(method, path, body, access);
    } catch (e) {
      if (e.status === 401 && store.get()) { await refresh(); return raw(method, path, body, access); }
      throw e;
    }
  }

  // Sends one photo as the raw request body (the server re-encodes it). Signs in again once if the token expired.
  async function upload(blob) {
    const go = async () => {
      if (!access && store.get()) await refresh();
      let res;
      try { res = await fetch(BASE + '/uploads', { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg', Authorization: 'Bearer ' + access }, body: blob }); }
      catch { throw new ApiError(0, null); }
      const text = await res.text(); let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
      if (!res.ok) throw new ApiError(res.status, data);
      return data;
    };
    try { return await go(); } catch (e) { if (e.status === 401 && store.get()) { await refresh(); return go(); } throw e; }
  }

  function setSession(r) { access = r.accessToken; store.set(r.refreshToken); return r.user; }

  // Live events: reconnects by itself. Returns a function that stops it.
  function stream(onEvent, onState) {
    let stopped = false, ctl = null, delay = 1000;
    async function run() {
      while (!stopped) {
        try {
          if (!access) await refresh();
          ctl = new AbortController();
          const res = await fetch(BASE + '/events', { headers: { Authorization: 'Bearer ' + access }, signal: ctl.signal });
          if (res.status === 401) { await refresh(); continue; }
          if (!res.ok) throw new Error('stream ' + res.status);
          const dec = new TextDecoder(); let buf = '';
          for await (const chunk of res.body) {
            buf += dec.decode(chunk, { stream: true });
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const raw = buf.slice(0, i); buf = buf.slice(i + 2);
              const t = /^event: (.+)$/m.exec(raw), d = /^data: (.+)$/m.exec(raw);
              if (!t || !d) continue;
              if (t[1] === 'ready') { delay = 1000; onState && onState(true); continue; }
              try { onEvent(t[1], JSON.parse(d[1])); } catch { /* ignore bad event */ }
            }
          }
        } catch { /* fall through to retry */ }
        if (stopped) return;
        onState && onState(false);
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 15000);
      }
    }
    run();
    return () => { stopped = true; if (ctl) ctl.abort(); };
  }

  window.TreatApi = {
    ApiError,
    onSignedOut(fn) { onSignedOut = fn; },
    hasSession: () => !!store.get(),
    get: (p) => request('GET', p),
    post: (p, b) => request('POST', p, b === undefined ? {} : b),
    patch: (p, b) => request('PATCH', p, b),
    put: (p) => request('PUT', p, {}),
    del: (p, b) => request('DELETE', p, b),
    open: (method, p, b) => request(method, p, b, { auth: false }), // no sign-in needed
    async register(b) { return setSession(await raw('POST', '/auth/register', b)); },
    async login(b) { return setSession(await raw('POST', '/auth/login', b)); },
    async restore() { if (!store.get()) return null; await refresh(); return (await request('GET', '/me')).user; },
    async logout() { try { if (access) await raw('POST', '/auth/logout', {}, access); } catch { /* already gone */ } access = null; store.set(null); },
    stream, upload,
    url: (p) => (/^(data|blob|https?):/.test(p) ? p : BASE + p), // e.g. a post's imageUrl
  };
})();
