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

/** Web only: offline support through a service worker (clients/web/public/sw.js). */
export function registerServiceWorker() {
  if (!IS_WEB || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
