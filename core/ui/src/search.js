// ⌘K palette: lesson full-text search (index loaded on first query), modules, and your highlights.
import { $, $$, esc } from './dom.js';
import { L, order, moduleById, searchIndex } from './course.js';
import { state } from './state.js';
import { go } from './router.js';

let index = null, sel = 0, items = [], lastFocus = null, seq = 0;

async function ensureIndex() {
  if (index) return index;
  const rows = await searchIndex();
  const text = Object.fromEntries(rows);
  index = order.map(id => ({ id, title: L[id].title, tl: L[id].title.toLowerCase(), text: text[id] || '', lt: (text[id] || '').toLowerCase() }));
  return index;
}

export function openPalette() {
  lastFocus = document.activeElement;
  $('#palette').classList.remove('hidden');
  const i = $('#palette-input'); i.value = ''; i.focus();
  run('');
  ensureIndex().catch(() => {}); // warm up
}
export function closePalette() {
  $('#palette').classList.add('hidden');
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

async function run(q) {
  const my = ++seq;
  const terms = q.toLowerCase().split(/\s+/).filter(t => t.length > 1);
  if (!terms.length) {
    items = [...Object.keys(state.visited).sort((a, b) => state.visited[b] - state.visited[a]).filter(id => L[id]).slice(0, 6)
      .map(id => ({ kind: 'Recent', title: L[id].title, sub: esc(moduleById[L[id].module].title), href: `#/lesson/${id}` })),
    ...[['Dashboard', '#/'], ['Flashcards', '#/review'], ['Certifications', '#/certs'], ['Highlights & notes', '#/highlights']].map(([title, href]) => ({ kind: 'Go to', title, href }))];
    sel = 0; draw(); return;
  }
  let idx;
  try { idx = await ensureIndex(); } catch { items = []; draw('Search index unavailable offline. Open Settings → Download all lessons while online.'); return; }
  if (my !== seq) return; // a newer query superseded this one
  const res = [];
  for (const s of idx) {
    let score = 0, first = -1, ok = true;
    for (const t of terms) {
      const inTitle = s.tl.includes(t); let c = 0, i = -1;
      while ((i = s.lt.indexOf(t, i + 1)) !== -1 && c < 30) { if (first < 0) first = i; c++; }
      if (!inTitle && !c) { ok = false; break; }
      score += (inTitle ? 40 : 0) + c;
    }
    if (ok) res.push({ kind: 'Lesson', title: s.title, sub: snippet(s.text, first, terms), score, href: `#/lesson/${s.id}?q=${encodeURIComponent(terms[0])}` });
  }
  for (const h of state.highlights) {
    const tx = (h.text + ' ' + (h.note || '')).toLowerCase();
    if (L[h.lesson] && terms.every(t => tx.includes(t))) res.push({ kind: 'Highlight', title: '“' + h.text.slice(0, 90) + '”', sub: esc(L[h.lesson].title), score: 50, href: `#/lesson/${h.lesson}${h.detached ? '' : `?hl=${h.id}`}` });
  }
  for (const m of Object.values(moduleById)) {
    if (terms.every(t => m.title.toLowerCase().includes(t))) res.push({ kind: 'Module', title: m.icon + ' ' + m.title, sub: esc(m.track.title), score: 100, href: `#/module/${m.id}` });
  }
  items = res.sort((a, b) => b.score - a.score).slice(0, 30);
  sel = 0; draw();
}

function snippet(text, i, terms) {
  if (i < 0) return '';
  let s = esc(text.slice(Math.max(0, i - 70), i + 130));
  terms.forEach(t => { s = s.replace(new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<b>${m}</b>`); });
  return '…' + s + '…';
}

function draw(message) {
  $('#palette-results').innerHTML = items.length
    ? items.map((r, i) => `<div class="pr ${i === sel ? 'sel' : ''}" data-i="${i}" role="option" aria-selected="${i === sel}"><div class="k">${r.kind}</div><div class="t">${esc(r.title)}</div>${r.sub ? `<div class="s">${r.sub}</div>` : ''}</div>`).join('')
    : `<div class="empty pad">${message || 'No results'}</div>`;
  $$('.pr').forEach(el => { el.onclick = () => { go(items[+el.dataset.i].href); closePalette(); }; });
  const s = $('.pr.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
}

export function initSearch() {
  $('#palette-input').addEventListener('input', e => run(e.target.value));
  $('#palette-input').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter' && items[sel]) { go(items[sel].href); closePalette(); }
    else if (e.key === 'Escape') closePalette();
    else if (e.key === 'Tab') e.preventDefault(); // keep focus inside the dialog
  });
  $('#palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') closePalette(); });
  $('#search-trigger').onclick = openPalette;
  $('#topbar-search').onclick = openPalette;
}
