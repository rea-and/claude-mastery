// Server-side sessions. The browser only holds a random session id (HttpOnly cookie); the GrapesID tokens that
// GrapesCtx needs (access + refresh token) never leave the server. The store is kept in memory and persisted to
// one file, AES-256-GCM encrypted with a key derived from SESSION_SECRET (so a copied file or backup is useless
// without the secret), written atomically with mode 600. Sessions survive restarts and deploys.
import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

const key = secret => Buffer.from(hkdfSync('sha256', secret, 'claude-mastery', 'session-store', 32));
const idHash = sid => createHash('sha256').update(sid).digest('base64url'); // only hashes are stored, never the cookie value

function encrypt(k, text) {
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), body]);
}
function decrypt(k, buf) {
  if (buf[0] !== 1) throw new Error('unknown session store format');
  const d = createDecipheriv('aes-256-gcm', k, buf.subarray(1, 13)); d.setAuthTag(buf.subarray(13, 29));
  return Buffer.concat([d.update(buf.subarray(29)), d.final()]).toString('utf8');
}

export function createSessionStore({ dir, secret, days = 30, now = Date.now }) {
  const k = key(secret);
  const file = path.join(dir, 'sessions.enc');
  let map = new Map();
  let timer = null;

  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    map = new Map(Object.entries(JSON.parse(decrypt(k, fs.readFileSync(file)))));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(`claude-mastery: could not read the session store (${e.message}); starting empty (everyone signs in again)`);
  }

  function persist() {
    timer = null;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, encrypt(k, JSON.stringify(Object.fromEntries(map))), { mode: 0o600 }); fs.renameSync(tmp, file); }
    catch (e) { console.error(`claude-mastery: could not save sessions: ${e.message}`); }
  }
  const dirty = () => { if (!timer) timer = setTimeout(persist, 500); };
  function prune() { for (const [h, s] of map) if (s.exp <= now()) map.delete(h); }
  prune();

  return {
    /** Creates a session and returns the cookie value. `data` holds identity + tokens. */
    create(data) {
      prune();
      const sid = randomBytes(32).toString('base64url');
      map.set(idHash(sid), { ...data, exp: now() + days * 864e5 });
      dirty();
      return sid;
    },
    get(sid) {
      if (!sid) return null;
      const s = map.get(idHash(sid));
      if (!s) return null;
      if (s.exp <= now()) { map.delete(idHash(sid)); dirty(); return null; }
      return s;
    },
    update(sid, patch) { const s = map.get(idHash(sid)); if (s) { Object.assign(s, patch); dirty(); } },
    destroy(sid) { if (sid && map.delete(idHash(sid))) dirty(); },
    get size() { return map.size; },
    /** Write now (used on shutdown). */
    flush() { if (timer) { clearTimeout(timer); } persist(); },
  };
}
