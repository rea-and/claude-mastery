// Highlight engine. A highlight is stored as text offsets over the lesson's text nodes plus the quoted text
// and 40 chars of prefix/suffix. Text inside SKIP elements (widgets, diagrams, code captions) is excluded so
// offsets don't depend on dynamic content. When content changes, locate() re-anchors by quote; a highlight
// that can no longer be found is marked `detached` (kept, with its note, and listed on the highlights page).
import { $, $$, toast } from './dom.js';
import { state, save } from './state.js';
import { IS_TOUCH } from './platform.js';
import { current, onLeave } from './router.js';

const SKIP = '.quiz, .flashcards, .diagram, figcaption, .no-hl';
let onNoteSaved = () => {};
export const setOnNoteSaved = fn => { onNoteSaved = fn; };

export function textNodes(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const out = []; let n; while ((n = w.nextNode())) out.push(n); return out;
}
const fullText = nodes => nodes.map(n => n.nodeValue).join('');

function rangeToOffsets(root, range) {
  const nodes = textNodes(root); let acc = 0, start = null, end = null;
  for (const n of nodes) {
    const len = n.nodeValue.length;
    if (range.intersectsNode(n)) {
      if (start === null) start = acc + (n === range.startContainer ? range.startOffset : 0);
      end = acc + (n === range.endContainer ? range.endOffset : len);
    }
    acc += len;
  }
  if (start === null || end <= start) return null;
  const full = fullText(nodes);
  return { start, end, text: full.slice(start, end), prefix: full.slice(Math.max(0, start - 40), start), suffix: full.slice(end, end + 40) };
}

function locate(full, h) {
  if (full.slice(h.start, h.end) === h.text) return [h.start, h.end];
  let best = null, bestScore = -1, i = -1;
  while ((i = full.indexOf(h.text, i + 1)) !== -1) {
    let s = 0; const pre = full.slice(Math.max(0, i - 40), i), suf = full.slice(i + h.text.length, i + h.text.length + 40);
    for (let k = 1; k <= Math.min(pre.length, h.prefix.length) && pre[pre.length - k] === h.prefix[h.prefix.length - k]; k++) s++;
    for (let k = 0; k < Math.min(suf.length, h.suffix.length) && suf[k] === h.suffix[k]; k++) s++;
    if (s > bestScore) { bestScore = s; best = i; }
  }
  return best === null ? null : [best, best + h.text.length];
}

function wrap(root, start, end, h) {
  const segs = []; let acc = 0;
  for (const n of textNodes(root)) {
    const len = n.nodeValue.length;
    if (acc + len > start && acc < end) segs.push([n, Math.max(0, start - acc), Math.min(len, end - acc)]);
    acc += len; if (acc >= end) break;
  }
  for (let [n, s, e] of segs) {
    if (!n.nodeValue.slice(s, e).trim() && /^(TABLE|TBODY|THEAD|TR|UL|OL)$/.test(n.parentNode.nodeName)) continue;
    if (e < n.nodeValue.length) n.splitText(e);
    if (s > 0) n = n.splitText(s);
    const mk = document.createElement('mark');
    mk.className = `hl hl-${h.color}${h.note ? ' has-note' : ''}`; mk.dataset.id = h.id; if (h.note) mk.title = h.note;
    n.parentNode.insertBefore(mk, n); mk.appendChild(n);
  }
}
function unwrap(root, id) {
  $$(`mark.hl[data-id="${id}"]`, root).forEach(mk => { const p = mk.parentNode; mk.replaceWith(...mk.childNodes); p.normalize(); });
}

/** Paints the lesson's highlights; returns how many could not be re-anchored (detached). */
export function applyHighlights(root, lessonId) {
  const hs = state.highlights.filter(h => h.lesson === lessonId);
  if (!hs.length) return 0;
  const full = fullText(textNodes(root)); // resolve all positions against the unmodified text first
  let changed = false, detached = 0;
  const placed = hs.map(h => {
    const pos = locate(full, h);
    if (!pos) detached++;
    if (!!h.detached !== !pos) { h.detached = !pos; changed = true; }
    if (pos && (pos[0] !== h.start || pos[1] !== h.end)) { h.start = pos[0]; h.end = pos[1]; changed = true; } // self-heal offsets
    return pos && { h, pos };
  }).filter(Boolean);
  placed.forEach(({ h, pos }) => wrap(root, pos[0], pos[1], h));
  if (changed) save();
  return detached;
}

// ---- selection toolbar
let pending = null; // { off } for a new selection, or { id } for an existing highlight
const tb = $('#hl-toolbar');
function showToolbar(rect, existing) {
  tb.classList.remove('hidden');
  $('[data-act="delete"]', tb).classList.toggle('hidden', !existing);
  const x = Math.min(window.innerWidth - 230, Math.max(10, rect.left + rect.width / 2 - 100));
  const y = rect.top > 60 ? rect.top - 52 : rect.bottom + 10;
  tb.style.left = x + 'px'; tb.style.top = y + 'px';
}
export function hideToolbar() { tb.classList.add('hidden'); pending = null; }
onLeave(hideToolbar);

const lessonBodyEl = () => (current.view === 'lesson' ? $('#lesson-body') : null);
function selectionInBody() {
  const body = lessonBodyEl(); const sel = window.getSelection();
  if (!body || !sel || sel.isCollapsed || !sel.rangeCount || !body.contains(sel.getRangeAt(0).commonAncestorContainer)) return null;
  const range = sel.getRangeAt(0); const off = rangeToOffsets(body, range);
  return off && off.text.trim().length > 1 ? { range, off } : null;
}

export function initHighlighting() {
  tb.addEventListener('mousedown', e => e.preventDefault()); // keep the selection while clicking the toolbar
  document.addEventListener('mouseup', e => {
    if (e.target.closest('#hl-toolbar') || !lessonBodyEl()) return;
    setTimeout(() => {
      const s = selectionInBody();
      if (s) { pending = { off: s.off }; showToolbar(s.range.getBoundingClientRect(), false); return; }
      const mk = e.target.closest && e.target.closest('mark.hl[data-id]');
      if (mk && lessonBodyEl().contains(mk)) { pending = { id: mk.dataset.id }; showToolbar(mk.getBoundingClientRect(), true); return; }
      hideToolbar();
    }, 10);
  });
  // Touch: long-press selection doesn't reliably fire mouseup; watch selectionchange and place the toolbar
  // below the selection so it doesn't collide with the native selection menu.
  let selTimer;
  document.addEventListener('selectionchange', () => {
    if (!IS_TOUCH || !lessonBodyEl()) return;
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const s = selectionInBody(); if (!s) return;
      pending = { off: s.off };
      const r = s.range.getBoundingClientRect();
      showToolbar({ left: r.left, width: r.width, top: 0, bottom: r.bottom + 34 }, false);
    }, 350);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hideToolbar(); });
  $('#main').addEventListener('scroll', () => { if (!tb.classList.contains('hidden')) hideToolbar(); }, { passive: true });

  tb.addEventListener('click', e => {
    const b = e.target.closest('button'); const body = lessonBodyEl();
    if (!b || !pending || !body) return;
    if (pending.id) {
      const h = state.highlights.find(x => x.id === pending.id); if (!h) return hideToolbar();
      if (b.dataset.color) { h.color = b.dataset.color; h.modified = Date.now(); unwrap(body, h.id); const pos = locate(fullText(textNodes(body)), h); if (pos) wrap(body, pos[0], pos[1], h); }
      else if (b.dataset.act === 'delete') { unwrap(body, h.id); state.highlights = state.highlights.filter(x => x !== h); toast('Highlight removed'); }
      else if (b.dataset.act === 'note') openNote(h);
      save(); hideToolbar(); return;
    }
    const o = pending.off;
    const h = { id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), lesson: current.lesson,
      color: b.dataset.color || 'yellow', note: '', created: Date.now(), ...o };
    state.highlights.push(h); save();
    window.getSelection().removeAllRanges();
    wrap(body, o.start, o.end, h);
    hideToolbar();
    if (b.dataset.act === 'note') openNote(h);
  });
  $('#note-cancel').onclick = closeNote;
  $('#note-modal').addEventListener('keydown', e => {
    if (e.key === 'Escape') closeNote();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#note-save').click();
  });
}

let lastFocus = null;
export function openNote(h) {
  lastFocus = document.activeElement;
  $('#note-quote').textContent = h.text; $('#note-text').value = h.note || '';
  $('#note-modal').classList.remove('hidden'); setTimeout(() => $('#note-text').focus(), 30);
  $('#note-save').onclick = () => {
    h.note = $('#note-text').value.trim(); h.modified = Date.now(); save(); closeNote();
    $$(`mark.hl[data-id="${h.id}"]`).forEach(mk => { mk.classList.toggle('has-note', !!h.note); mk.title = h.note; });
    onNoteSaved();
  };
}
function closeNote() { $('#note-modal').classList.add('hidden'); if (lastFocus) lastFocus.focus(); }
