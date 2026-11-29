// All user state lives in one JSON object, persisted by the mac shell (bridge "save") or localStorage.
import { bridge } from './platform.js';
import { COURSE, L, order } from './course.js';
import { DAY, today } from './dom.js';

const STATE_VERSION = 2;
const KEY = 'claude-mastery';
const defaults = () => ({
  version: STATE_VERSION, completed: {}, visited: {}, lastLesson: null, scroll: {}, highlights: [], notes: {},
  bookmarks: {}, quiz: {}, cards: {}, exams: [], activity: {}, settings: { theme: 'auto', fs: 17, sync: true },
  // cloud sync bookkeeping (device-local): which account the local data belongs to, and what the cloud held at `etag`
  sync: { sub: null, base: null, etag: null, last: 0 },
});

export let state = defaults();

function normalize(raw) {
  const s = Object.assign(defaults(), raw || {});
  s.settings = Object.assign(defaults().settings, s.settings || {});
  s.sync = Object.assign(defaults().sync, s.sync || {});
  return migrate(s);
}

/** v1 keyed quiz answers by position (`<lesson>#q<n>`) and flashcards by index (`<lesson>#<n>`), so inserting
 *  a question silently re-attributed answers. v2 uses content-derived ids (`#q<hash>`, `#c<hash>`); the old
 *  positional keys are mapped through the course order they were created with. */
function migrate(s) {
  if ((s.version || 1) >= 2) return s;
  const quiz = {}, cards = {};
  for (const [k, v] of Object.entries(s.quiz || {})) {
    const m = k.match(/^(.+)#q(\d{1,3})$/);
    const q = m && L[m[1]] && (L[m[1]].quiz || [])[+m[2]];
    if (q) quiz[q.id] = v; else if (!m) quiz[k] = v;
  }
  const byLesson = {};
  COURSE.flashcards.forEach(c => (byLesson[c.lesson] = byLesson[c.lesson] || []).push(c));
  for (const [k, v] of Object.entries(s.cards || {})) {
    const m = k.match(/^(.+)#(\d{1,3})$/);
    const c = m && (byLesson[m[1]] || [])[+m[2]];
    if (c) cards[c.id] = v; else if (!m) cards[k] = v;
  }
  return { ...s, quiz, cards, version: STATE_VERSION };
}

export function loadState() {
  let raw = window.__SAVED_STATE__;
  if (!raw) { try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { raw = null; } }
  const wasOld = raw && (raw.version || 1) < STATE_VERSION;
  state = normalize(raw);
  if (wasOld) save();
}

/** Import a backup. Its sync bookkeeping is discarded: the next sync treats the imported data as plain additions
 *  to whatever the cloud holds, so importing can never delete anything in the cloud. */
export function replaceState(raw) {
  if (!raw || !raw.version) throw new Error('not a backup');
  const keep = { settings: state.settings, sub: state.sync.sub };
  state = normalize({ ...raw, sync: { sub: keep.sub, base: null, etag: null, last: 0 }, settings: { ...raw.settings, sync: keep.settings.sync } });
  save();
}

/** The state as written to a backup file (no device-local sync bookkeeping). */
export function exportable() { const { sync, ...rest } = state; return rest; }

let timer;
const listeners = [];
/** Called (debounced) after every save, e.g. to schedule a cloud sync. */
export const onSaved = fn => listeners.push(fn);
export function save() {
  clearTimeout(timer);
  timer = setTimeout(() => { flush(); listeners.forEach(fn => fn()); }, 300);
}
export function flush() {
  clearTimeout(timer);
  const json = JSON.stringify(state);
  if (!bridge('save', { json })) { try { localStorage.setItem(KEY, json); } catch { /* quota: ignore */ } }
}

// ---- derived helpers
export const isDone = id => !!state.completed[id];
export const moduleProgress = m => { const ids = m.lessons.map(l => l.id); return ids.length ? ids.filter(isDone).length / ids.length : 0; };
export function bumpActivity(n = 1) { const k = today(); state.activity[k] = (state.activity[k] || 0) + n; save(); }
export function streak() {
  let s = 0, d = new Date();
  if (!state.activity[today(d)]) d = new Date(Date.now() - DAY);
  while (state.activity[today(d)]) { s++; d = new Date(d.getTime() - DAY); }
  return s;
}
export function nextLesson() {
  const last = state.lastLesson;
  if (last && L[last] && !isDone(last) && !L[last].missing) return last;
  const start = last ? order.indexOf(last) : -1;
  for (let i = 1; i <= order.length; i++) { const id = order[(start + i) % order.length]; if (!isDone(id) && !L[id].missing) return id; }
  return null;
}
export const deck = () => COURSE.flashcards.filter(c => state.completed[c.lesson]);
export const dueCards = () => { const now = Date.now(); return deck().filter(c => { const s = state.cards[c.id]; return !s || s.due <= now; }); };
