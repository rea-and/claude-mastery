// Pure three-way merge of the synced part of the user state (no DOM, unit-tested in core/tests).
//
// merge(base, local, remote): `base` is the last state both sides agreed on (what the cloud held at our last
// successful sync), `local` the current device state, `remote` the cloud state. A key changed on one side only
// takes that side's change (a missing key on a changed side is a deletion). When both sides changed it, a
// per-collection `resolve` picks a winner; if one side deleted and the other modified, the modification wins
// (we never lose progress to a stale delete). All resolvers are deterministic and idempotent, so repeating a merge
// after a failed upload cannot change the result.

/** Fields of the state that are synced. Everything else (scroll, settings, sync metadata) stays on the device. */
export const SYNCED = ['completed', 'visited', 'bookmarks', 'notes', 'quiz', 'cards', 'highlights', 'exams', 'activity'];

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => k in b && deepEqual(a[k], b[k]));
}

export function mergeMap(base, local, remote, resolve) {
  base = base || {}; local = local || {}; remote = remote || {};
  const out = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const hasB = k in base, hasL = k in local, hasR = k in remote;
    const lChanged = hasL !== hasB || (hasL && !deepEqual(local[k], base[k]));
    const rChanged = hasR !== hasB || (hasR && !deepEqual(remote[k], base[k]));
    if (lChanged && rChanged) {
      if (hasL && hasR) out[k] = deepEqual(local[k], remote[k]) ? local[k] : resolve(local[k], remote[k], base[k]);
      else if (hasL) out[k] = local[k];   // remote deleted it, local modified it: keep
      else if (hasR) out[k] = remote[k];  // local deleted it, remote modified it: keep
      // deleted on both sides: gone
    } else if (lChanged) { if (hasL) out[k] = local[k]; }
    else if (rChanged) { if (hasR) out[k] = remote[k]; }
    else if (hasL) out[k] = local[k];
  }
  return out;
}

// ---- resolvers (both sides changed the same key)
const latest = (l, r) => (r >= l ? r : l);
const byAt = (l, r) => ((l.at || 0) > (r.at || 0) ? l : (r.at || 0) > (l.at || 0) ? r : l);
const note = (l, r) => (l.includes(r) ? l : r.includes(l) ? r : `${l}\n\n— merged from another device —\n\n${r}`);
const card = (l, r) => {
  if ((l.at || 0) !== (r.at || 0)) return (l.at || 0) > (r.at || 0) ? l : r;
  if ((l.reps || 0) !== (r.reps || 0)) return (l.reps || 0) > (r.reps || 0) ? l : r;
  return (l.due || 0) >= (r.due || 0) ? l : r;
};
const highlight = (l, r) => ((l.modified || l.created || 0) > (r.modified || r.created || 0) ? l : r);

/** A highlight's identity for comparison: derived, device-local fields (offsets, detached flag) are ignored. */
const hlCore = h => ({ id: h.id, lesson: h.lesson, color: h.color, note: h.note || '', text: h.text, prefix: h.prefix, suffix: h.suffix, created: h.created, modified: h.modified || 0 });

const toMap = (arr, key) => Object.fromEntries((arr || []).map(x => [key(x), x]));
export const examKey = e => `${e.cert}|${e.at}`;

function mergeHighlights(base, local, remote) {
  const [b, l, r] = [base, local, remote].map(a => toMap(a, h => h.id));
  // compare on the core fields only, but keep each side's full object (offsets) in the result
  const norm = m => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, hlCore(v)]));
  const merged = mergeMap(norm(b), norm(l), norm(r), highlight);
  return Object.keys(merged).map(id => {
    const src = [l[id], r[id]].filter(Boolean).find(h => deepEqual(hlCore(h), merged[id])) || l[id] || r[id];
    return src;
  }).sort((a, b2) => (a.created || 0) - (b2.created || 0) || (a.id < b2.id ? -1 : 1));
}

/** merge(base, local, remote) over the SYNCED fields. Inputs are plain data objects; returns a new object. */
export function merge(base, local, remote) {
  base = base || {}; local = local || {}; remote = remote || {};
  const out = {
    completed: mergeMap(base.completed, local.completed, remote.completed, latest),
    visited: mergeMap(base.visited, local.visited, remote.visited, latest),
    bookmarks: mergeMap(base.bookmarks, local.bookmarks, remote.bookmarks, latest),
    notes: mergeMap(base.notes, local.notes, remote.notes, note),
    quiz: mergeMap(base.quiz, local.quiz, remote.quiz, byAt),
    cards: mergeMap(base.cards, local.cards, remote.cards, card),
    activity: mergeMap(base.activity, local.activity, remote.activity, latest), // max: idempotent, never double-counts
    highlights: mergeHighlights(base.highlights, local.highlights, remote.highlights),
  };
  const ex = mergeMap(toMap(base.exams, examKey), toMap(local.exams, examKey), toMap(remote.exams, examKey), byAt);
  out.exams = Object.values(ex).sort((a, b) => a.at - b.at);
  return out;
}

/** Copies the synced fields out of a state object (deep copy, so later edits can't alias the base). */
export function snapshot(state) {
  const out = {};
  for (const k of SYNCED) out[k] = JSON.parse(JSON.stringify(state[k] ?? (k === 'highlights' || k === 'exams' ? [] : {})));
  return out;
}
export const isEmptyData = d => !d || SYNCED.every(k => Array.isArray(d[k]) ? !d[k].length : !Object.keys(d[k] || {}).length);
