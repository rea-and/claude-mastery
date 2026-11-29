import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startOidc, startFakeCtx, startRealCtx, startServer, browser, doc, REAL_CTX_BIN, sleep } from './helpers.mjs';

const kinds = ['fake', ...(fs.existsSync(REAL_CTX_BIN) ? ['real'] : [])];
const bearer = (t, extra = {}) => ({ Authorization: `Bearer ${t}`, ...extra });

for (const kind of kinds) describe(`web server + GrapesID + GrapesCtx (${kind})`, () => {
  let oidc, ctx, srv, web;
  before(async () => {
    oidc = await startOidc();
    ctx = kind === 'real' ? await startRealCtx(oidc) : await startFakeCtx(oidc);
    srv = await startServer({ oidc, ctx });
    web = browser(srv.base);
  });
  after(() => { srv.stop(); ctx.stop(); oidc.stop(); });

  test('health reports sign-in and sync enabled', async () => {
    const h = await (await fetch(`${srv.base}/api/health`)).json();
    assert.equal(h.auth, true); assert.equal(h.sync, true);
  });

  test('anonymous visitors get no app, no content and no sync', async () => {
    const anon = browser(srv.base);
    const page = await anon.req('/'); assert.equal(page.status, 302); assert.match(page.headers.get('location'), /\/login$/);
    assert.equal((await anon.req('/content.js')).status, 401);
    assert.equal((await anon.sync('GET')).status, 401);
    assert.equal((await anon.req('/api/sync', { headers: bearer('at_forged') })).status, 401);
  });

  test('signing in creates a session; the cookie holds only an opaque id, never a token', async () => {
    const cb = await web.login();
    assert.equal(cb.status, 302);
    const sid = web.jar.get('cm_session');
    assert.match(sid, /^[A-Za-z0-9_-]{43}$/, 'exactly 32 random bytes, base64url: too short and too plain to carry a token or a JWT');
    const me = await (await web.req('/api/me')).json();
    assert.equal(me.username, 'andrea'); assert.equal(me.sync, true);
  });

  test('first sync: 404, create with If-None-Match: *, read back, 304 when unchanged', async () => {
    assert.equal((await web.sync('GET')).status, 404);
    const put = await web.sync('PUT', { headers: { 'If-None-Match': '*' }, body: doc({ completed: { a: 1 } }) });
    assert.equal(put.status, 201); const etag = put.headers.get('etag'); assert.ok(etag);
    const get = await web.sync('GET'); assert.equal(get.status, 200); assert.equal(get.headers.get('etag'), etag);
    assert.deepEqual((await get.json()).data.completed, { a: 1 });
    assert.equal((await web.sync('GET', { headers: { 'If-None-Match': etag } })).status, 304);
    const again = await web.sync('PUT', { headers: { 'If-None-Match': '*' }, body: doc() });
    assert.equal(again.status, 412);
  });

  test('optimistic concurrency: a stale If-Match is rejected with 412', async () => {
    const etag = (await web.sync('GET')).headers.get('etag');
    const ok = await web.sync('PUT', { headers: { 'If-Match': etag }, body: doc({ completed: { a: 1, b: 2 } }) });
    assert.equal(ok.status, 200);
    const stale = await web.sync('PUT', { headers: { 'If-Match': etag }, body: doc({ completed: { z: 9 } }) });
    assert.equal(stale.status, 412);
  });

  test('an ETag rewritten by a proxy (…-gzip, W/…) still matches: sync survives Apache compression', async () => {
    for (const rewrite of [e => `${e.slice(0, -1)}-gzip"`, e => `W/${e}`]) {
      const etag = (await web.sync('GET')).headers.get('etag');
      assert.equal((await web.sync('GET', { headers: { 'If-None-Match': rewrite(etag) } })).status, 304);
      const put = await web.sync('PUT', { headers: { 'If-Match': rewrite(etag) }, body: doc({ completed: { a: 1, b: 2, [`r${Math.random()}`]: 1 } }) });
      assert.equal(put.status, 200, 'a rewritten validator must not cause a spurious 412');
    }
  });

  test('CSRF: state-changing calls need our header and our origin', async () => {
    const noHeader = await web.req('/api/sync', { method: 'PUT', body: doc(), headers: { Origin: new URL(srv.base).origin } });
    assert.equal(noHeader.status, 403);
    const evil = await web.sync('PUT', { body: doc(), headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.status, 403);
    const evilDelete = await web.req('/api/sync', { method: 'DELETE', headers: { 'X-CM-Sync': '1', Origin: 'https://evil.example' } });
    assert.equal(evilDelete.status, 403);
  });

  test('documents are validated; oversized bodies are refused before reaching GrapesCtx', async () => {
    assert.equal((await web.sync('PUT', { body: 'not json' })).status, 400);
    assert.equal((await web.sync('PUT', { body: JSON.stringify({ app: 'other', v: 1, data: {} }) })).status, 400);
    assert.equal((await web.sync('PUT', { body: 'x'.repeat(4 * 1024 * 1024 + 10) })).status, 413);
  });

  test('usage info reports the file and quota', async () => {
    const info = await (await web.sync('GET', { path: '/api/sync/info' })).json();
    assert.ok(info.used_bytes > 0); assert.ok(info.quota_bytes >= 1024 * 1024); assert.ok(info.file.size > 0);
  });

  test('an expired access token is refreshed transparently with the stored refresh token', async () => {
    const before = oidc.state.refreshCalls;
    oidc.expireAccessTokens();
    const r = await web.sync('GET');
    assert.equal(r.status, 200);
    assert.equal(oidc.state.refreshCalls, before + 1);
    assert.equal((await web.sync('GET')).status, 200);
    assert.equal(oidc.state.refreshCalls, before + 1, 'the fresh token is reused');
  });

  test('concurrent requests share a single refresh', async () => {
    oidc.expireAccessTokens(); const before = oidc.state.refreshCalls;
    const rs = await Promise.all([web.sync('GET'), web.sync('GET'), web.sync('GET', { path: '/api/sync/info' })]);
    assert.ok(rs.every(r => r.status === 200));
    assert.equal(oidc.state.refreshCalls, before + 1);
  });

  test('the macOS path: a bearer token reaches the same per-person space as the browser', async () => {
    const t = oidc.tokenFor('andrea');
    const get = await fetch(`${srv.base}/api/sync`, { headers: bearer(t) });
    assert.equal(get.status, 200);
    const etag = get.headers.get('etag');
    const put = await fetch(`${srv.base}/api/sync`, { method: 'PUT', headers: bearer(t, { 'If-Match': etag }), body: doc({ completed: { a: 1, b: 2, fromMac: 3 } }) });
    assert.equal(put.status, 200);
    assert.equal((await (await web.sync('GET')).json()).data.completed.fromMac, 3); // visible in the browser
  });

  test('people are isolated from each other', async () => {
    const t = oidc.tokenFor('other');
    assert.equal((await fetch(`${srv.base}/api/sync`, { headers: bearer(t) })).status, 404);
    const put = await fetch(`${srv.base}/api/sync`, { method: 'PUT', headers: bearer(t, { 'If-None-Match': '*' }), body: doc({ completed: { theirs: 1 } }) });
    assert.equal(put.status, 201);
    assert.equal((await (await web.sync('GET')).json()).data.completed.theirs, undefined);
    assert.equal((await fetch(`${srv.base}/api/sync`, { method: 'DELETE', headers: bearer(t) })).status, 204);
  });

  test('an expired bearer token is a 401 (the app refreshes and retries)', async () => {
    const t = oidc.tokenFor('andrea'); oidc.expireAccessTokens();
    await sleep(10);
    const r = await fetch(`${srv.base}/api/sync`, { headers: bearer(t) });
    assert.equal(r.status, 401);
  });

  test('sessions survive a server restart and are encrypted at rest', async () => {
    await srv.restart();
    assert.equal((await web.sync('GET')).status, 200);
    const raw = fs.readFileSync(path.join(srv.data, 'sessions.enc'));
    assert.ok(!raw.includes('rt_') && !raw.includes('andrea') && !raw.includes(web.jar.get('cm_session')));
    assert.equal(fs.statSync(path.join(srv.data, 'sessions.enc')).mode & 0o777, 0o600);
  });

  test('when GrapesID refuses the refresh token the person is asked to sign in again', async () => {
    const w2 = browser(srv.base); await w2.login();
    oidc.revokeRefreshTokens(); oidc.expireAccessTokens();
    const r = await w2.sync('GET');
    assert.equal(r.status, 401); assert.equal((await r.json()).error, 'signin_required');
    assert.equal((await w2.req('/')).status, 302, 'the session is gone: the whole app asks for sign-in');
  });

  test('delete removes the cloud copy; sign-out ends the session', async () => {
    const w3 = browser(srv.base); await w3.login();
    assert.ok([200, 201].includes((await w3.sync('PUT', { body: doc() })).status));
    assert.equal((await w3.sync('DELETE')).status, 204);
    assert.equal((await w3.sync('GET')).status, 404);
    const out = await w3.req('/api/logout', { method: 'POST', headers: { Origin: new URL(srv.base).origin } });
    assert.equal(out.status, 200); assert.match((await out.json()).logoutUrl, /end_session/);
    assert.equal((await w3.sync('GET')).status, 401);
  });

  test('GrapesCtx being down is a 502 for the client, not a crash', async () => {
    const w4 = browser(srv.base); await w4.login();
    ctx.stop(); await sleep(200);
    const r = await w4.sync('GET');
    assert.equal(r.status, 502); assert.equal((await r.json()).error, 'sync_unavailable');
    assert.equal((await fetch(`${srv.base}/api/health`)).status, 200);
  });
});

describe('access control and configuration', () => {
  test('ALLOWED_USERS applies to the web sign-in and to bearer tokens', async () => {
    const oidc = await startOidc(); const ctx = await startFakeCtx(oidc);
    const srv = await startServer({ oidc, ctx, env: { ALLOWED_USERS: 'andrea' } });
    try {
      const ok = browser(srv.base); await ok.login(); assert.equal((await ok.req('/api/me')).status, 200);
      oidc.state.signInAs = 'other';
      const no = browser(srv.base); const cb = await no.login();
      assert.match(decodeURIComponent(cb.headers.get('location')), /login\?error=.*doesn't have access/); assert.equal(no.jar.get('cm_session'), undefined);
      assert.equal((await fetch(`${srv.base}/api/sync`, { headers: bearer(oidc.tokenFor('other')) })).status, 403);
      assert.equal((await fetch(`${srv.base}/api/sync`, { headers: bearer(oidc.tokenFor('andrea')) })).status, 404);
    } finally { srv.stop(); ctx.stop(); oidc.stop(); }
  });

  test('without GrapesCtx settings the app still works and sync reports itself off', async () => {
    const oidc = await startOidc();
    const srv = await startServer({ oidc, ctx: { url: '', appId: '', secret: '' } });
    try {
      assert.equal((await (await fetch(`${srv.base}/api/health`)).json()).sync, false);
      const w = browser(srv.base); await w.login();
      assert.equal((await (await w.req('/api/me')).json()).sync, false);
      assert.equal((await w.sync('GET')).status, 404);
    } finally { srv.stop(); oidc.stop(); }
  });

  test('a wrong GrapesCtx app secret is reported as a server misconfiguration, not as the person\'s fault', async () => {
    const oidc = await startOidc(); const ctx = await startFakeCtx(oidc);
    const srv = await startServer({ oidc, ctx: { ...ctx, secret: 'wrong' } });
    try {
      const w = browser(srv.base); await w.login();
      const r = await w.sync('GET'); assert.equal(r.status, 502); assert.equal((await r.json()).error, 'sync_misconfigured');
    } finally { srv.stop(); ctx.stop(); oidc.stop(); }
  });
});
