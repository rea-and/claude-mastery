// Cloud sync glue: decides when to sync, runs the engine against the cloud copy (GrapesCtx via the web server),
// applies merged data to the live state and reports status. What is synced: progress (completed lessons, quiz
// answers, flashcard schedule, exam history, activity), highlights, notes and bookmarks. Device settings (theme, text
// size) and scroll positions stay on the device. The merge rules are in sync-merge.js, the protocol in sync-engine.js.
import { state, save, onSaved } from './state.js';
import { SYNCED, snapshot, deepEqual } from './sync-merge.js';
import { syncOnce, SyncError } from './sync-engine.js';
import { syncRequest, currentUser } from './platform.js';
import { L } from './course.js';

/** code: off | idle | syncing | ok | offline | signin | quota | newer | paused | error */
export const status = { code: 'off', message: '' };
const listeners = [];
/** Subscribe to status changes; returns an unsubscribe function. */
export const onSyncStatus = fn => { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; };
let remoteApplied = () => {};
export const onRemoteApplied = fn => { remoteApplied = fn; };
const set = (code, message = '') => { status.code = code; status.message = message; listeners.forEach(fn => fn(status)); };

let available = false, running = false, again = false, timer = null, lastRun = 0, declinedAccount = false;
const DEBOUNCE = 10e3, MIN_GAP = 30e3, POLL = 90e3, RETRY = 60e3;

export const syncAvailable = () => available;
export const syncEnabled = () => available && state.settings.sync !== false;
export const lastSynced = () => state.sync.last || 0;
const isDirty = () => !deepEqual(snapshot(state), state.sync.base || {});

export function scheduleSync(delay = DEBOUNCE) {
  if (!syncEnabled()) return;
  clearTimeout(timer);
  timer = setTimeout(() => run(false), Math.max(delay, lastRun + MIN_GAP - Date.now()));
}

function applyMerged(m) {
  const local = new Map(state.highlights.map(h => [h.id, h]));
  for (const k of SYNCED) {
    const copy = JSON.parse(JSON.stringify(m[k]));
    state[k] = k === 'highlights'
      ? copy.map(h => { const l = local.get(h.id); return l && l.text === h.text ? { ...h, start: l.start, end: l.end, detached: l.detached } : h; })
      : copy;
  }
  // "continue where you left off" follows the most recently read lesson on any device
  let best = null, t = -1;
  for (const [id, ts] of Object.entries(state.visited)) if (L[id] && ts > t) { best = id; t = ts; }
  if (best) state.lastLesson = best;
}

/** A device that holds another account's progress must not silently merge it into this account. */
function accountOk(me) {
  if (!state.sync.sub || state.sync.sub === me.sub) return true;
  if (declinedAccount) return false;
  const replace = confirm('This device holds progress from a different GrapesID account.\n\nOK: replace it with this account\'s cloud progress.\nCancel: keep it here and pause syncing.');
  if (!replace) { declinedAccount = true; return false; }
  for (const k of SYNCED) state[k] = k === 'highlights' || k === 'exams' ? [] : {};
  state.sync = { sub: me.sub, base: null, etag: null, last: 0 };
  return true;
}

export async function syncNow() { declinedAccount = false; return run(true); }

async function run(manual) {
  if (!syncEnabled()) return;
  if (running) { again = true; return; }
  running = true; again = false;
  set('syncing');
  try {
    const me = await currentUser();
    if (!me || !me.sub) { set('signin'); return; }
    if (!accountOk(me)) { set('paused', 'This device holds another account\'s progress'); return; }
    const r = await syncOnce({
      request: (method, o) => syncRequest(method, o),
      read: () => snapshot(state),
      apply: applyMerged,
      meta: state.sync,
    });
    state.sync.sub = me.sub; state.sync.last = Date.now();
    save();
    set('ok');
    if (r.pulled) remoteApplied();
  } catch (e) {
    const code = e instanceof SyncError ? e.code : 'error';
    if (code === 'offline') set('offline');
    else if (code === 'signin') set('signin');
    else if (code === 'quota') set('quota', e.message);
    else if (code === 'newer') set('newer', e.message);
    else set('error', e.message);
    if (code === 'offline' || code === 'error' || code === 'conflict') timer = setTimeout(() => run(false), RETRY);
  } finally {
    running = false; lastRun = Date.now();
    if (again) scheduleSync(2000);
  }
}

// ---- Settings actions
/** Usage of the person's cloud space: { used_bytes, quota_bytes, file } or null. */
export async function cloudInfo() {
  const r = await syncRequest('GET', { path: 'sync/info' });
  return r.status === 200 ? r.json : null;
}
/** Deletes the cloud copy only. Data on devices is kept and will be uploaded again by the next sync. */
export async function deleteCloudCopy() {
  const r = await syncRequest('DELETE', {});
  if (r.status === 204 || r.status === 200) { state.sync.base = null; state.sync.etag = null; save(); return true; }
  return false;
}
export function setSyncEnabled(on) {
  state.settings.sync = !!on; save();
  if (on) syncNow(); else { clearTimeout(timer); set('off'); }
}

export async function initSync() {
  const me = await currentUser();
  available = !!(me && me.sync);
  if (!available) return set('off');
  // listeners are always registered; each one checks syncEnabled(), so the toggle in Settings works at any time
  onSaved(() => { if (syncEnabled() && isDirty()) scheduleSync(); });
  window.addEventListener('online', () => scheduleSync(500));
  document.addEventListener('visibilitychange', () => {
    if (!syncEnabled()) return;
    if (document.hidden) { if (isDirty()) run(false); } // best effort before the app is backgrounded
    else if (Date.now() - lastRun > 60e3) scheduleSync(500);
  });
  setInterval(() => { if (!document.hidden) scheduleSync(0); }, POLL); // a cheap conditional GET (304) when nothing changed
  if (syncEnabled()) run(false); else set('off');
}
