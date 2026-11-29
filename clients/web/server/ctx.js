// Client for GrapesCtx (https://ctx.carlevato.net): per-person, per-app file storage for GrapesID apps.
// See grapes-apps-ctx/INTEGRATION.md. Backend-only: the app secret never leaves this server. Every call carries the
// person's own GrapesID access token (X-User-Token), which GrapesCtx checks with GrapesID.
//
// Claude Mastery stores exactly one file per person: progress.json.
export const FILE = 'progress.json';

export class CtxError extends Error {
  constructor(status, body) { super(`GrapesCtx ${status}: ${body?.message || body?.error || ''}`); this.status = status; this.body = body; this.code = body?.error; }
}

export function createCtx({ url, appId, appSecret, fetchImpl = fetch }) {
  const base = String(url || '').replace(/\/+$/, '');
  const auth = 'Basic ' + Buffer.from(`${appId}:${appSecret}`).toString('base64');
  const enabled = !!(base && appId && appSecret);

  /** Low-level call. Resolves with { status, headers, text } for any status; throws CtxError('unreachable') on network failure. */
  async function call(userToken, method, path, { body, headers } = {}) {
    let res;
    try {
      res = await fetchImpl(`${base}${path}`, { method, body, headers: { Authorization: auth, 'X-User-Token': userToken, ...headers }, signal: AbortSignal.timeout(15_000) });
    } catch (e) { throw new CtxError(502, { error: 'unreachable', message: e.message }); }
    return { status: res.status, etag: res.headers.get('etag'), text: await res.text() };
  }

  /** True when a 401 means "the user's token is bad/expired" (refresh it) rather than "our app credentials are wrong". */
  const isUserTokenProblem = r => {
    if (r.status !== 401) return false;
    let m = ''; try { m = JSON.parse(r.text).message || ''; } catch { /* not JSON */ }
    return /user token|x-user-token/i.test(m);
  };
  const isAppCredentialProblem = r => r.status === 401 && !isUserTokenProblem(r) || r.status === 403;

  return {
    enabled, call, isUserTokenProblem, isAppCredentialProblem,
    get: (t, h) => call(t, 'GET', `/v1/files/${FILE}`, { headers: h }),
    put: (t, body, h) => call(t, 'PUT', `/v1/files/${FILE}`, { body, headers: h }),
    del: t => call(t, 'DELETE', `/v1/files/${FILE}`),
    list: t => call(t, 'GET', '/v1/files'),
  };
}
