// Platform abstraction. The macOS client injects a WKWebView message handler named "bridge" (handled in
// clients/mac/main.swift); the web client has none and falls back to localStorage, Blob downloads, a file
// input and the Clipboard API.
const handler = () => window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge;

export const IS_MAC = !!handler();
export const IS_WEB = !IS_MAC;
export const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches;
document.documentElement.classList.add(IS_MAC ? 'is-mac' : 'is-web');
if (IS_TOUCH) document.documentElement.classList.add('is-touch');

/** Sends a message to the native shell. Returns false on the web (caller uses its fallback). */
export function bridge(type, payload = {}) {
  const h = handler();
  if (h) { h.postMessage({ type, ...payload }); return true; }
  return false;
}

export function exportFile(name, text) {
  if (bridge('export', { name, text })) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export function copyText(text) {
  if (!bridge('copy', { text }) && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
}

/** Loads a classic script once (works from file:// in the mac shell and over http on the web). */
const scripts = new Map();
export function loadScript(src) {
  if (!scripts.has(src)) scripts.set(src, new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = resolve; s.onerror = () => { scripts.delete(src); s.remove(); reject(new Error('Failed to load ' + src)); };
    document.head.appendChild(s);
  }));
  return scripts.get(src);
}

// Mermaid (~5.7 MB) is loaded on demand, the first time a lesson contains a diagram.
export function configureMermaid() {
  if (!window.mermaid) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  window.mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'neutral', securityLevel: 'strict',
    fontFamily: '-apple-system, sans-serif', flowchart: { htmlLabels: true, curve: 'basis' } });
}
export const loadMermaid = () => loadScript('vendor/mermaid.min.js').then(() => { configureMermaid(); return window.mermaid; });

// ---- Account (GrapesID). Both clients require sign-in before the app loads: the web server only serves the
// app to signed-in sessions; the mac shell only loads it after its own GrapesID sign-in and injects
// window.__AUTH__ = { sub, username, name, email, accountUrl }.
let userPromise = null;
export function currentUser() {
  if (!userPromise) userPromise = IS_MAC
    ? Promise.resolve(window.__AUTH__ || null)
    : fetch('api/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(r => { if (r.status === 401) { location.href = 'login'; return null; } return r.ok ? r.json() : null; })
      .catch(() => null); // offline: the cached app keeps working
  return userPromise;
}

/** Called when a lazily loaded file fails: if the session has expired, go back to the sign-in page. */
export async function checkSession() {
  if (IS_MAC) return;
  try { const r = await fetch('api/me', { credentials: 'same-origin', cache: 'no-store' }); if (r.status === 401) location.href = 'login'; } catch { /* offline */ }
}

// ---- Cloud sync transport. Web: same-origin fetch (the session cookie authenticates). macOS: the page is file://,
// so requests go through the native shell, which adds the person's GrapesID access token (and refreshes it).
// Always resolves to { status, etag, json } (status 0 = offline / unreachable).
let syncSeq = 0;
const syncPending = new Map();
window.__syncResult = (id, r) => { const p = syncPending.get(id); if (p) { syncPending.delete(id); p(r); } };

export function syncRequest(method, { path = 'sync', headers = {}, body } = {}) {
  if (IS_MAC) {
    return new Promise(resolve => {
      const id = ++syncSeq;
      const timer = setTimeout(() => { syncPending.delete(id); resolve({ status: 0 }); }, 45000);
      syncPending.set(id, r => { clearTimeout(timer); resolve(parseSyncResult(r)); });
      bridge('sync', { id, method, path, headers, body: body ?? null });
    });
  }
  return fetch(`api/${path}`, { method, body, credentials: 'same-origin', cache: 'no-store', headers: { 'X-CM-Sync': '1', ...headers } })
    .then(async r => parseSyncResult({ status: r.status, etag: r.headers.get('etag'), body: r.status === 200 ? await r.text() : await r.text().catch(() => '') }))
    .catch(() => ({ status: 0 }));
}
function parseSyncResult(r) {
  let json = null;
  try { json = r.body ? JSON.parse(r.body) : null; } catch { /* not JSON */ }
  return { status: r.status || 0, etag: r.etag || null, json };
}

export async function signOut() {
  if (bridge('signout')) return;
  let logoutUrl = null;
  try { const r = await fetch('api/logout', { method: 'POST', credentials: 'same-origin' }); logoutUrl = (await r.json()).logoutUrl; } catch { /* offline */ }
  if (window.caches) { try { for (const k of await caches.keys()) await caches.delete(k); } catch { /* ignore */ } } // no offline copy after sign-out
  location.href = logoutUrl || 'login';
}

/** Web only: offline support through a service worker (clients/web/public/sw.js). */
export function registerServiceWorker() {
  if (!IS_WEB || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
