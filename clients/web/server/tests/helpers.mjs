// Test doubles for the web server: a fake GrapesID (OIDC, RS256, refresh tokens, expiry) and two GrapesCtx
// implementations: a hermetic in-process fake of the documented API, and the real Rust service when its binary exists.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign as rsaSign } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SERVER = path.join(HERE, '..', 'index.js');
export const REAL_CTX_BIN = process.env.GRAPES_CTX_BIN || path.resolve(HERE, '../../../../../grapes-apps-ctx/target/debug/grapes-ctx');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const sha256hex = s => createHash('sha256').update(s).digest('hex');

export const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = (handler) => new Promise(res => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => res(s)); });
const body = req => new Promise(res => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => res(Buffer.concat(c))); });
const json = (res, status, o, h = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };

// ---------------------------------------------------------------- fake GrapesID
export async function startOidc({ accessTokenSeconds = 3600 } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
  const users = {};          // username -> profile
  const codes = new Map();   // code -> { user, nonce, challenge, redirect, offline }
  const access = new Map();  // access token -> { sub, exp }
  const refresh = new Map(); // refresh token -> { sub }
  const state = { refreshCalls: 0, revokeCalls: 0 };
  let origin = '';
  const addUser = (username, extra = {}) => (users[username] = { sub: `sub-${username}`, preferred_username: username, name: username[0].toUpperCase() + username.slice(1), email: `${username}@example.com`, email_verified: true, ...extra });
  addUser('andrea'); addUser('other');

  const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  const idToken = (u, aud, nonce) => {
    const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
    const p = b64({ iss: origin, aud, sub: u.sub, nonce, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, preferred_username: u.preferred_username, name: u.name, email: u.email, email_verified: u.email_verified });
    return `${h}.${p}.${rsaSign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url')}`;
  };
  const issueAccess = u => { const t = `at_${randomBytes(12).toString('hex')}`; access.set(t, { sub: u.sub, exp: Date.now() + accessTokenSeconds * 1000 }); return t; };
  const byToken = req => { const m = /^Bearer (\S+)$/.exec(req.headers.authorization || ''); const a = m && access.get(m[1]); return a && a.exp > Date.now() ? Object.values(users).find(u => u.sub === a.sub) : null; };

  const server = await listen(async (req, res) => {
    const url = new URL(req.url, origin);
    if (url.pathname === '/.well-known/openid-configuration') return json(res, 200, { issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, userinfo_endpoint: `${origin}/userinfo`, end_session_endpoint: `${origin}/end_session`, revocation_endpoint: `${origin}/revoke`, jwks_uri: `${origin}/keys` });
    if (url.pathname === '/keys') return json(res, 200, { keys: [jwk] });
    if (url.pathname === '/userinfo') { const u = byToken(req); return u ? json(res, 200, u) : json(res, 401, { error: 'invalid_token' }); }
    if (url.pathname === '/authorize') { // the "user" is whoever the test set in `signInAs`
      const q = url.searchParams; const user = users[state.signInAs || 'andrea'];
      const code = randomBytes(8).toString('hex');
      codes.set(code, { user, nonce: q.get('nonce'), challenge: q.get('code_challenge'), redirect: q.get('redirect_uri'), offline: (q.get('scope') || '').includes('offline_access'), client: q.get('client_id') });
      res.writeHead(302, { Location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}` }); return res.end();
    }
    if (url.pathname === '/token') {
      const f = new URLSearchParams((await body(req)).toString());
      const basic = /^Basic (.+)$/.exec(req.headers.authorization || '');
      if (f.get('grant_type') === 'authorization_code') {
        const c = codes.get(f.get('code')); codes.delete(f.get('code'));
        const ok = c && c.redirect === f.get('redirect_uri') && createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') === c.challenge;
        if (!ok) return json(res, 400, { error: 'invalid_grant' });
        const out = { access_token: issueAccess(c.user), expires_in: accessTokenSeconds, id_token: idToken(c.user, c.client, c.nonce), token_type: 'Bearer' };
        if (c.offline) { out.refresh_token = `rt_${randomBytes(12).toString('hex')}`; refresh.set(out.refresh_token, { sub: c.user.sub }); }
        return json(res, 200, out);
      }
      if (f.get('grant_type') === 'refresh_token') {
        state.refreshCalls++;
        const r = refresh.get(f.get('refresh_token'));
        if (!basic || !r) return json(res, 400, { error: 'invalid_grant' });
        const u = Object.values(users).find(x => x.sub === r.sub);
        refresh.delete(f.get('refresh_token')); const rt = `rt_${randomBytes(12).toString('hex')}`; refresh.set(rt, r); // rotation
        return json(res, 200, { access_token: issueAccess(u), expires_in: accessTokenSeconds, refresh_token: rt, token_type: 'Bearer' });
      }
      return json(res, 400, { error: 'unsupported_grant_type' });
    }
    if (url.pathname === '/revoke') { state.revokeCalls++; res.writeHead(200); return res.end(); }
    res.writeHead(404); res.end();
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin, state, users, addUser,
    /** a bearer token for a user, as the macOS app would hold it */
    tokenFor: username => issueAccess(users[username]),
    expireAccessTokens: () => { for (const a of access.values()) a.exp = Date.now() - 1000; },
    revokeRefreshTokens: () => refresh.clear(),
    stop: () => server.close(),
  };
}

// ---------------------------------------------------------------- GrapesCtx: hermetic fake of the documented API
export async function startFakeCtx(oidc, { quotaBytes = 5 * 1024 * 1024 } = {}) {
  const appId = 'claude-mastery', secret = 'gctx_fake';
  const files = new Map(); // `${sub}/${name}` -> { buf, etag, modified }
  let n = 0;
  const server = await listen(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    const m = /^Basic (.+)$/.exec(req.headers.authorization || '');
    if (!m || Buffer.from(m[1], 'base64').toString() !== `${appId}:${secret}`) return json(res, 401, { error: 'unauthorized', message: 'app credentials missing or invalid' });
    const t = req.headers['x-user-token'];
    // ask the fake GrapesID who the token belongs to, like the real service does
    const ui = t ? await fetch(`${oidc.origin}/userinfo`, { headers: { Authorization: `Bearer ${t}` } }) : null;
    if (!ui || !ui.ok) return json(res, 401, { error: 'unauthorized', message: 'the user token is invalid or expired' });
    const sub = (await ui.json()).sub;
    const mine = [...files].filter(([k]) => k.startsWith(`${sub}/`));
    if (url.pathname === '/v1/files' && req.method === 'GET')
      return json(res, 200, { files: mine.map(([k, f]) => ({ name: k.split('/')[1], size: f.buf.length, modified: f.modified, etag: f.etag })), used_bytes: mine.reduce((s, [, f]) => s + f.buf.length, 0), quota_bytes: quotaBytes });
    const name = /^\/v1\/files\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(url.pathname)?.[1];
    if (!name) return json(res, 400, { error: 'bad_request', message: 'bad file name' });
    const key = `${sub}/${name}`, cur = files.get(key);
    if (req.method === 'GET') {
      if (!cur) return json(res, 404, { error: 'not_found', message: 'no such file' });
      if (req.headers['if-none-match'] === cur.etag) { res.writeHead(304, { ETag: cur.etag }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: cur.etag }); return res.end(cur.buf);
    }
    if (req.method === 'PUT') {
      const buf = await body(req);
      if (req.headers['if-none-match'] === '*' && cur) return json(res, 412, { error: 'precondition_failed', message: 'exists' });
      if (req.headers['if-match'] && (!cur || cur.etag !== req.headers['if-match'])) return json(res, 412, { error: 'precondition_failed', message: 'changed' });
      const used = mine.reduce((s, [, f]) => s + f.buf.length, 0) - (cur ? cur.buf.length : 0);
      if (used + buf.length > quotaBytes) return json(res, 413, { error: 'quota_exceeded', message: 'over quota', quota_bytes: quotaBytes, used_bytes: used });
      files.set(key, { buf, etag: `"${(++n).toString(16)}-${buf.length.toString(16)}"`, modified: new Date().toISOString() });
      return json(res, cur ? 200 : 201, { name, size: buf.length }, { ETag: files.get(key).etag });
    }
    if (req.method === 'DELETE') { if (!cur) return json(res, 404, { error: 'not_found', message: 'no such file' }); files.delete(key); res.writeHead(204); return res.end(); }
    return json(res, 400, { error: 'bad_request', message: 'unknown route' });
  });
  return { kind: 'fake', url: `http://127.0.0.1:${server.address().port}`, appId, secret, files, stop: () => server.close() };
}

// ---------------------------------------------------------------- GrapesCtx: the real Rust service
export async function startRealCtx(oidc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-ctx-'));
  const secret = 'gctx_realtest_secret'; const appId = 'claude-mastery';
  fs.writeFileSync(path.join(dir, 'apps.toml'), `[apps.${appId}]\nsecret_sha256 = "${sha256hex(secret)}"\n`);
  const port = await freePort();
  const child = spawn(REAL_CTX_BIN, [], { env: { ...process.env, GRAPESID_ISSUER: oidc.origin, GRAPESID_USERINFO_URL: `${oidc.origin}/userinfo`, GRAPES_CTX_DATA: path.join(dir, 'data'), GRAPES_CTX_APPS: path.join(dir, 'apps.toml'), GRAPES_CTX_LISTEN: `127.0.0.1:${port}`, GRAPES_CTX_TOKEN_CACHE_SECS: '0', RUST_LOG: 'error' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break; } catch { /* starting */ } await sleep(100); }
  return { kind: 'real', url: `http://127.0.0.1:${port}`, appId, secret, stop: () => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

// ---------------------------------------------------------------- the web server under test
export async function startServer({ oidc, ctx, env = {}, dataDir, webRoot }) {
  const port = await freePort();
  const www = webRoot || fs.mkdtempSync(path.join(os.tmpdir(), 'cm-www-'));
  if (!webRoot) {
    fs.writeFileSync(path.join(www, 'index.html'), '<title>Claude Mastery</title>'); fs.writeFileSync(path.join(www, 'login.html'), '<title>Sign in</title>');
    fs.writeFileSync(path.join(www, 'app.css'), 'body{}'); fs.writeFileSync(path.join(www, 'content.js'), 'window.COURSE={}');
  }
  const data = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'cm-data-'));
  const base = `http://127.0.0.1:${port}/claude-mastery`;
  const procEnv = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), WEB_ROOT: www, DATA_DIR: data, PUBLIC_URL: base,
    GRAPESID_ISSUER: oidc.origin, GRAPESID_CLIENT_ID: 'cm-web', GRAPESID_CLIENT_SECRET: 'cm-secret', SESSION_SECRET: 'x'.repeat(40),
    GRAPES_CTX_URL: ctx.url, GRAPES_CTX_APP_ID: ctx.appId, GRAPES_CTX_APP_SECRET: ctx.secret, ...env };
  const start = async () => {
    const child = spawn(process.execPath, [SERVER], { env: procEnv, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; child.stderr.on('data', d => { err += d; });
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/api/health`)).ok) return child; } catch { /* starting */ } await sleep(100); }
    throw new Error(`server did not start: ${err}`);
  };
  let child = await start();
  return {
    base, data, www,
    restart: async () => { child.kill('SIGTERM'); await new Promise(r => child.once('exit', r)); child = await start(); },
    stop: () => { child.kill('SIGTERM'); if (!webRoot) fs.rmSync(www, { recursive: true, force: true }); },
  };
}

// ---------------------------------------------------------------- a tiny browser: follows the sign-in redirects, keeps cookies
export function browser(base) {
  const jar = new Map();
  const origin = new URL(base).origin;
  const store = res => { for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (val) jar.set(k, val); else jar.delete(k); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const req = async (url, { method = 'GET', headers = {}, body, follow = false } = {}) => {
    const res = await fetch(url.startsWith('http') ? url : base + url, { method, body, redirect: 'manual', headers: { ...(jar.size ? { cookie: cookie() } : {}), ...headers } });
    store(res);
    if (follow && res.status === 302) return req(new URL(res.headers.get('location'), url.startsWith('http') ? url : base + url).href, { follow: true });
    return res;
  };
  return {
    jar, req,
    /** the sync API as our own page calls it */
    sync: (method, { headers = {}, body, path: p = '/api/sync' } = {}) => req(p, { method, body, headers: { 'X-CM-Sync': '1', Origin: origin, ...headers } }),
    async login() {
      const start = await req('/api/auth/grapesid/start');
      const authorize = await fetch(start.headers.get('location'), { redirect: 'manual' });
      const cb = await req(authorize.headers.get('location'));
      return cb;
    },
  };
}

export const doc = (data = {}, v = 1) => JSON.stringify({ app: 'claude-mastery', v, updated: Date.now(), data: { completed: {}, highlights: [], ...data } });
