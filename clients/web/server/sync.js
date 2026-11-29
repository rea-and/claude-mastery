// Cloud sync API: a deliberately narrow facade over GrapesCtx (not a generic proxy).
//
//   GET    api/sync        the person's progress document (ETag; If-None-Match -> 304; 404 if none yet)
//   PUT    api/sync        replace it (If-Match / If-None-Match: * for optimistic concurrency; 412 on conflict)
//   DELETE api/sync        delete the cloud copy
//   GET    api/sync/info   { used_bytes, quota_bytes, file }
//
// Callers: the web client (session cookie; this server holds and refreshes the person's GrapesID tokens) and the
// macOS app (Authorization: Bearer <its own GrapesID access token>). Either way the token is forwarded to GrapesCtx,
// which identifies the person from it, so one person can only ever reach their own space.
import { createHash } from 'node:crypto';

/** Proxies (Apache's mod_deflate, CDNs) may rewrite an ETag they pass on: "abc" -> "abc-gzip" or W/"abc". A conditional
 *  request that carries such a tag must still match the ETag GrapesCtx issued, so map it back before forwarding. */
export const normalizeEtag = v => String(v).replace(/^W\//, '').replace(/-(gzip|br|deflate)"$/, '"');

const MAX_BODY = 4 * 1024 * 1024; // GrapesCtx's default quota is 5 MB per person
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function createSync({ ctx, grapesid, sessions, allowed, readSession, cookieName, cookieOf, send, publicOrigin, limiter, now = Date.now }) {
  const refreshing = new Map();   // sid -> in-flight refresh
  const userinfoCache = new Map(); // sha256(token) -> { identity, until }

  /** A usable access token for this web session, refreshing it if needed. Returns null if the person must sign in again.
   *  `staleToken` is a token GrapesCtx just rejected: if another request has already replaced it we reuse the new one
   *  instead of refreshing again (many parallel requests with one expired token cause a single refresh). */
  async function sessionToken(sid, { staleToken = null } = {}) {
    const s = sessions.get(sid);
    if (!s || !s.at) return null;
    if (staleToken ? s.at !== staleToken : s.atExp - 60e3 > now()) return s.at;
    if (!s.rt) { sessions.destroy(sid); return null; }
    if (!refreshing.has(sid)) {
      refreshing.set(sid, (async () => {
        try {
          const t = await grapesid.refreshTokens(s.rt);
          sessions.update(sid, { at: t.accessToken, rt: t.refreshToken, atExp: now() + t.expiresIn * 1000 });
          return t.accessToken;
        } catch (e) {
          if (e.code === 'invalid_grant') { sessions.destroy(sid); return null; }
          throw e;
        } finally { refreshing.delete(sid); }
      })());
    }
    return refreshing.get(sid);
  }

  async function bearerIdentity(token) {
    const k = createHash('sha256').update(token).digest('base64url');
    const hit = userinfoCache.get(k);
    if (hit && hit.until > now()) return hit.identity;
    const identity = await grapesid.userinfo(token);
    if (userinfoCache.size > 2000) userinfoCache.clear();
    userinfoCache.set(k, { identity, until: now() + (identity ? 60e3 : 10e3) });
    return identity;
  }

  /** Who is calling and with which token. Returns { error: <status> } or { kind, token, identity, sid }. */
  async function authorize(req) {
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
    if (bearer) {
      let identity;
      try { identity = await bearerIdentity(bearer[1]); } catch { return { error: 502 }; }
      if (!identity) return { error: 401 };
      if (!allowed({ sub: identity.sub, username: identity.username, email: identity.email })) return { error: 403 };
      return { kind: 'bearer', token: bearer[1], identity };
    }
    const sid = cookieOf(req, cookieName);
    const s = readSession(req);
    if (!s || !sid) return { error: 401 };
    let token;
    try { token = await sessionToken(sid); } catch { return { error: 502 }; }
    if (!token) return { error: 401 };
    return { kind: 'cookie', token, sid, identity: { sub: s.sub } };
  }

  async function readBody(req) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > MAX_BODY) return null; chunks.push(c); }
    return Buffer.concat(chunks).toString('utf8');
  }

  /** Runs `op(token)` against GrapesCtx; on an expired user token refreshes once (web sessions) and retries. */
  async function withToken(a, op) {
    let r = await op(a.token);
    if (ctx.isUserTokenProblem(r) && a.kind === 'cookie') {
      const fresh = await sessionToken(a.sid, { staleToken: a.token }).catch(() => null);
      if (fresh) r = await op(fresh);
    }
    return r;
  }

  const fail = (res, r) => {
    if (r.status === 502 || r.status >= 500) return send(res, 502, { error: 'sync_unavailable' });
    if (ctx.isUserTokenProblem(r)) return send(res, 401, { error: 'signin_required' });
    if (ctx.isAppCredentialProblem(r)) { console.error(`claude-mastery: GrapesCtx rejected our app credentials (HTTP ${r.status}): ${r.text.slice(0, 200)}`); return send(res, 502, { error: 'sync_misconfigured' }); }
    if (r.status === 413) return send(res, 413, safeJson(r.text) || { error: 'quota_exceeded' });
    if (r.status === 412) return send(res, 412, { error: 'precondition_failed' });
    return send(res, 502, { error: 'sync_unavailable' });
  };
  const safeJson = t => { try { return JSON.parse(t); } catch { return null; } };
  const etagHeader = r => (r.etag ? { ETag: r.etag } : {});

  /** Handles api/sync and api/sync/info. `p` is the path below the app base ("api/sync" or "api/sync/info"). */
  return async function handle(req, res, p) {
    if (!ctx.enabled) return send(res, 404, { error: 'sync_disabled' });
    const m = req.method;
    const info = p === 'api/sync/info';
    if (!(p === 'api/sync' && ['GET', 'PUT', 'DELETE'].includes(m)) && !(info && m === 'GET')) return send(res, 405, { error: 'method not allowed' });

    const a = await authorize(req);
    if (a.error) return send(res, a.error, { error: a.error === 401 ? 'signin_required' : a.error === 403 ? 'forbidden' : 'sync_unavailable' });

    // CSRF: browser requests carry a cookie, so state-changing ones must come from our own page (custom header + same origin).
    if (a.kind === 'cookie' && m !== 'GET') {
      const origin = req.headers.origin;
      if (req.headers['x-cm-sync'] !== '1' || (origin && origin !== publicOrigin)) return send(res, 403, { error: 'forbidden' });
    }
    if (limiter(`sync:${a.identity.sub}`, 240)) return send(res, 429, { error: 'too_many_requests' });

    try {
      if (info) {
        const r = await withToken(a, t => ctx.list(t));
        if (r.status !== 200) return fail(res, r);
        const body = safeJson(r.text) || {};
        const f = (body.files || []).find(x => x.name === 'progress.json');
        return send(res, 200, { used_bytes: body.used_bytes ?? 0, quota_bytes: body.quota_bytes ?? 0, file: f ? { size: f.size, modified: f.modified } : null });
      }
      if (m === 'GET') {
        const cond = req.headers['if-none-match'] ? { 'If-None-Match': normalizeEtag(req.headers['if-none-match']) } : {};
        const r = await withToken(a, t => ctx.get(t, cond));
        if (r.status === 200) return send(res, 200, r.text, { ...JSON_HEADERS, ...etagHeader(r) });
        if (r.status === 304) { res.writeHead(304, { ...etagHeader(r), 'Cache-Control': 'no-store' }); return res.end(); }
        if (r.status === 404) return send(res, 404, { error: 'not_found' });
        return fail(res, r);
      }
      if (m === 'DELETE') {
        const r = await withToken(a, t => ctx.del(t));
        if (r.status === 204 || r.status === 404) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
        return fail(res, r);
      }
      // PUT: validate the document, then forward with the caller's concurrency headers
      const text = await readBody(req);
      if (text === null) return send(res, 413, { error: 'too_large' });
      const doc = safeJson(text);
      if (!doc || doc.app !== 'claude-mastery' || typeof doc.v !== 'number' || typeof doc.data !== 'object' || !doc.data) return send(res, 400, { error: 'bad_document' });
      const cond = {};
      if (req.headers['if-match']) cond['If-Match'] = normalizeEtag(req.headers['if-match']);
      if (req.headers['if-none-match']) cond['If-None-Match'] = normalizeEtag(req.headers['if-none-match']);
      const r = await withToken(a, t => ctx.put(t, text, cond));
      if (r.status === 200 || r.status === 201) return send(res, r.status, { ok: true }, etagHeader(r));
      return fail(res, r);
    } catch (e) {
      console.error(`claude-mastery: sync error: ${e.message}`);
      return send(res, 502, { error: 'sync_unavailable' });
    }
  };
}
