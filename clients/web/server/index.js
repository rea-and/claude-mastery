// Claude Mastery web server: serves the built web client (clients/web/dist) only to people signed in with GrapesID,
// and syncs their progress through GrapesCtx. Zero npm dependencies (Node 20+). Runs behind Apache, which proxies
// https://carlevato.net/claude-mastery/ to it.
//
// Environment (clients/web/.env on the server; see .env.example):
//   GRAPESID_ISSUER, GRAPESID_CLIENT_ID, GRAPESID_CLIENT_SECRET   from: scripts/register-app.mjs claude-mastery https://carlevato.net/claude-mastery --refresh
//   PUBLIC_URL      https://carlevato.net/claude-mastery   (the redirect URI is PUBLIC_URL + /api/auth/grapesid/callback)
//   SESSION_SECRET  random string; encrypts the session store (deploy.sh --setup generates it)
//   GRAPES_CTX_URL, GRAPES_CTX_APP_ID, GRAPES_CTX_APP_SECRET      from: scripts/app.sh add claude-mastery   (cloud sync is off without them)
//   PORT (8791), HOST (127.0.0.1), WEB_ROOT (../dist), DATA_DIR (../data), SESSION_DAYS (30)
//   ALLOWED_USERS   optional comma list of usernames, emails or GrapesID ids; empty = every GrapesID account
//   AUTH_DISABLED=1 local preview only (clients/web/build.sh --serve); refused when NODE_ENV=production
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSessionStore } from './sessions.js';
import { createCtx } from './ctx.js';
import { createSync } from './sync.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
loadEnvFile(path.join(HERE, '..', '.env'));

const AUTH_DISABLED = process.env.AUTH_DISABLED === '1';
if (AUTH_DISABLED && process.env.NODE_ENV === 'production') fail('AUTH_DISABLED=1 is not allowed in production');
if (!AUTH_DISABLED && !process.env.GRAPESID_ISSUER) fail('GRAPESID_ISSUER is not set: sign-in is required. Register the app in GrapesID and fill clients/web/.env (see .env.example)');
const SESSION_SECRET = process.env.SESSION_SECRET || '';
if (!AUTH_DISABLED && SESSION_SECRET.length < 32) fail('SESSION_SECRET must be at least 32 characters (deploy.sh --setup generates one)');
const grapesid = AUTH_DISABLED ? null : await import('./grapesid.js');

const PORT = Number(process.env.PORT || 8791);
const HOST = process.env.HOST || '127.0.0.1';
const WEB_ROOT = path.resolve(process.env.WEB_ROOT || path.join(HERE, '..', 'dist'));
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(HERE, '..', 'data'));
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}/claude-mastery`).replace(/\/+$/, '');
const PUBLIC_ORIGIN = new URL(PUBLIC_URL).origin;
const BASE = new URL(PUBLIC_URL).pathname.replace(/\/+$/, ''); // "/claude-mastery"
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const COOKIE = 'cm_session';
const ALLOWED = (process.env.ALLOWED_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const PUBLIC_FILES = new Set(['login.html', 'login.js', 'app.css', 'manifest.webmanifest']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY',
};

function fail(msg) { console.error(`claude-mastery: ${msg}`); process.exit(1); }
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

// ---------------------------------------------------------------- sessions + cloud sync
const sessions = AUTH_DISABLED ? null : createSessionStore({ dir: DATA_DIR, secret: SESSION_SECRET, days: SESSION_DAYS });
const ctx = createCtx({ url: process.env.GRAPES_CTX_URL, appId: process.env.GRAPES_CTX_APP_ID, appSecret: process.env.GRAPES_CTX_APP_SECRET });
const half = [process.env.GRAPES_CTX_URL, process.env.GRAPES_CTX_APP_ID, process.env.GRAPES_CTX_APP_SECRET].filter(Boolean).length;
if (half && half < 3) fail('GRAPES_CTX_URL, GRAPES_CTX_APP_ID and GRAPES_CTX_APP_SECRET must be set together');
const SYNC_ON = ctx.enabled && !AUTH_DISABLED;

function cookieOf(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return v.join('='); }
  return null;
}
function readSession(req) {
  if (AUTH_DISABLED) return { sub: 'local', u: 'local preview', n: 'Local preview', e: null };
  return sessions.get(cookieOf(req, COOKIE));
}
const isHttps = req => req.headers['x-forwarded-proto'] === 'https' || PUBLIC_URL.startsWith('https:');
const cookieAttrs = (req, p = `${BASE}/`) => `HttpOnly; SameSite=Lax; Path=${p}${isHttps(req) ? '; Secure' : ''}`;
const allowed = id => !ALLOWED.length || [id.sub, id.username, id.email].filter(Boolean).some(v => ALLOWED.includes(String(v).toLowerCase()));

// small fixed-window rate limiter (per key, per minute)
const hits = new Map();
function limited(key, max = 30) {
  const now = Date.now(); const h = hits.get(key) || { n: 0, reset: now + 60e3 };
  if (now > h.reset) { h.n = 0; h.reset = now + 60e3; }
  h.n++; hits.set(key, h); if (hits.size > 5000) hits.clear();
  return h.n > max;
}
const clientIp = req => (req.socket.remoteAddress === '127.0.0.1' && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;

// ---------------------------------------------------------------- responses
function send(res, status, body, headers = {}) {
  const isJson = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', ...(isJson ? { 'Content-Type': 'application/json' } : {}), ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
}
const redirect = (res, location, cookies = []) => send(res, 302, '', { Location: location, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
const loginUrl = error => `${BASE}/login${error ? `?error=${encodeURIComponent(error)}` : ''}`;

const syncApi = createSync({ ctx, grapesid, sessions, allowed, readSession, cookieName: COOKIE, cookieOf, send, publicOrigin: PUBLIC_ORIGIN, limiter: limited });

function serveFile(req, res, rel) {
  const file = path.resolve(WEB_ROOT, rel || 'index.html');
  if (file !== WEB_ROOT && !file.startsWith(WEB_ROOT + path.sep)) return send(res, 404, { error: 'not found' });
  let st; try { st = fs.statSync(file); } catch { return send(res, 404, { error: 'not found' }); }
  if (st.isDirectory()) return serveFile(req, res, path.join(rel, 'index.html'));
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const cache = /\.[0-9a-f]{10}\.js$/.test(file) ? 'private, max-age=31536000, immutable'
    : /\/(vendor|icons)\//.test(file) ? 'private, max-age=604800' : 'no-cache';
  const headers = { ...SECURITY_HEADERS, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache, ETag: etag, 'Last-Modified': st.mtime.toUTCString() };
  if (path.basename(file) === 'sw.js') headers['Service-Worker-Allowed'] = `${BASE}/`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

// ---------------------------------------------------------------- routes
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === BASE) return redirect(res, `${BASE}/`);
  if (!url.pathname.startsWith(`${BASE}/`)) return send(res, 404, { error: 'not found' });
  const p = decodeURIComponent(url.pathname.slice(BASE.length + 1)); // path relative to the app, no leading slash
  const m = req.method;

  if (p === 'api/health') return send(res, 200, { app: 'claude-mastery', auth: !AUTH_DISABLED, sync: SYNC_ON, version: readVersion() });

  // ---- cloud sync (session cookie or a native client's bearer token; does its own authentication)
  if (p === 'api/sync' || p === 'api/sync/info') return SYNC_ON ? syncApi(req, res, p) : send(res, 404, { error: 'sync_disabled' });

  // ---- GrapesID sign-in (Authorization Code + PKCE, confidential client)
  if (grapesid && p === 'api/auth/grapesid/start' && m === 'GET') {
    if (limited(`auth:${clientIp(req)}`)) return send(res, 429, 'Too many attempts, wait a minute.', { 'Content-Type': 'text/plain' });
    try {
      const { url: to, state, maxAge } = await grapesid.startLogin();
      return redirect(res, to, [`${grapesid.STATE_COOKIE}=${state}; ${cookieAttrs(req, `${BASE}/api/auth/grapesid`)}; Max-Age=${maxAge}`]);
    } catch (e) { console.error(`grapesid: ${e.message}`); return redirect(res, loginUrl('GrapesID is not reachable right now. Please try again in a minute.')); }
  }
  if (grapesid && `/${p}` === grapesid.CALLBACK_PATH && m === 'GET') {
    if (limited(`auth:${clientIp(req)}`)) return send(res, 429, 'Too many attempts, wait a minute.', { 'Content-Type': 'text/plain' });
    const clearState = `${grapesid.STATE_COOKIE}=; ${cookieAttrs(req, `${BASE}/api/auth/grapesid`)}; Max-Age=0`;
    if (url.searchParams.get('error')) return redirect(res, loginUrl(url.searchParams.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'Sign-in failed. Please try again.'), [clearState]);
    let id;
    try { id = await grapesid.finishLogin({ code: url.searchParams.get('code'), state: url.searchParams.get('state'), cookieState: cookieOf(req, grapesid.STATE_COOKIE) }); }
    catch (e) { console.error(`grapesid: ${e.message}`); return redirect(res, loginUrl(e.message.startsWith('This sign-in link') ? e.message : 'Sign-in failed. Please try again.'), [clearState]); }
    if (!id.emailVerified) return redirect(res, loginUrl('Please verify your email address in GrapesID, then sign in again.'), [clearState]);
    if (!allowed(id)) { console.log(`claude-mastery: refused ${id.username} (${id.sub}): not in ALLOWED_USERS`); return redirect(res, loginUrl(`The account ${id.username} doesn't have access to Claude Mastery. Ask the owner to add you.`), [clearState]); }
    console.log(`claude-mastery: signed in ${id.username} (${id.sub})`);
    sessions.destroy(cookieOf(req, COOKIE)); // a new sign-in replaces any previous session on this browser
    const sid = sessions.create({ sub: id.sub, u: id.username, n: id.name, e: id.email, it: id.idToken, at: id.accessToken, atExp: Date.now() + id.expiresIn * 1000, rt: id.refreshToken });
    return redirect(res, `${BASE}/`, [clearState, `${COOKIE}=${sid}; ${cookieAttrs(req)}; Max-Age=${SESSION_DAYS * 86400}`]);
  }
  if (p === 'api/logout' && m === 'POST') {
    const origin = req.headers.origin;
    if (origin && origin !== PUBLIC_ORIGIN) return send(res, 403, { error: 'cross-origin' });
    const s = readSession(req);
    const logoutUrl = grapesid ? await grapesid.logoutUrl(s?.it).catch(() => null) : null;
    sessions?.destroy(cookieOf(req, COOKIE));
    return send(res, 200, { ok: true, logoutUrl }, { 'Set-Cookie': `${COOKIE}=; ${cookieAttrs(req)}; Max-Age=0` });
  }

  // ---- public files (the sign-in page and what it needs)
  const session = readSession(req);
  if (p === 'login' || p === 'login.html') return session ? redirect(res, `${BASE}/`) : serveFile(req, res, 'login.html');
  if (PUBLIC_FILES.has(p) || p.startsWith('icons/')) return serveFile(req, res, p);

  // ---- everything else requires a session
  if (!session) {
    const wantsHtml = p === '' || p === 'index.html' || (req.headers.accept || '').includes('text/html');
    return wantsHtml ? redirect(res, loginUrl()) : send(res, 401, { error: 'signin_required', login: loginUrl() });
  }
  if (p === 'api/me') return send(res, 200, { sub: session.sub, username: session.u, name: session.n, email: session.e, accountUrl: grapesid?.accountUrl || null, sync: SYNC_ON && !!session.at });
  if (p.startsWith('api/')) return send(res, 404, { error: 'not found' });
  if (m !== 'GET' && m !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
  return serveFile(req, res, p);
}

let version = null;
function readVersion() { if (version === null) { try { version = fs.readFileSync(path.join(WEB_ROOT, 'VERSION'), 'utf8').trim(); } catch { version = 'dev'; } } return version; }

const server = http.createServer((req, res) => handle(req, res).catch(e => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'internal error' }); }));
server.listen(PORT, HOST, () => console.log(`claude-mastery: http://${HOST}:${PORT}${BASE}/ (auth ${AUTH_DISABLED ? 'DISABLED (local preview)' : 'GrapesID'}, sync ${SYNC_ON ? 'GrapesCtx' : 'off'}, serving ${WEB_ROOT})`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { sessions?.flush(); server.close(); process.exit(0); });
