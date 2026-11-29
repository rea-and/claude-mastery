import { $, $$, esc } from '../dom.js';
import { L, order, moduleById } from '../course.js';
import { state, save } from '../state.js';
import { exportFile } from '../platform.js';
import { openNote } from '../highlights.js';

let filter = 'all';
const FILTERS = ['all', 'yellow', 'green', 'blue', 'pink', 'notes', 'detached'];
const filterLabel = f => ({ all: 'All', notes: '📝 With notes', detached: '⚠️ Detached' }[f] || `<span class="swatch sw-${f}"></span> ${f}`);

export function renderHighlightsPage() {
  const hs = state.highlights.filter(h => filter === 'all' || (filter === 'notes' ? h.note : filter === 'detached' ? h.detached : h.color === filter));
  const byLesson = {}; hs.forEach(h => (byLesson[h.lesson] = byLesson[h.lesson] || []).push(h));
  const lessonNotes = Object.entries(state.notes).filter(([id, v]) => v && v.trim() && L[id]);
  const bms = Object.keys(state.bookmarks).filter(id => L[id]);
  const detached = state.highlights.filter(h => h.detached).length;
  $('#view').innerHTML = `<h1 class="page-title">Highlights & notes</h1>
  <p class="page-sub">${state.highlights.length} highlights · ${lessonNotes.length} lesson notes · ${bms.length} bookmarks</p>
  ${bms.length ? `<h2 class="section-h">★ Bookmarks</h2><div class="chips">${bms.map(id => `<a class="chip chip-lg" href="#/lesson/${id}">${esc(L[id].title)}</a>`).join('')}</div>` : ''}
  <h2 class="section-h">🖍️ Highlights</h2>
  ${detached ? `<div class="callout callout-warning"><div class="callout-body">${detached} highlight${detached > 1 ? 's are' : ' is'} <b>detached</b>: the lesson text ${detached > 1 ? 'they were' : 'it was'} anchored to changed in a content update. The quote and note are kept here; delete ${detached > 1 ? 'them' : 'it'} or re-highlight the passage in the lesson.</div></div>` : ''}
  <div class="filters">${FILTERS.filter(f => f !== 'detached' || detached).map(f => `<button class="btn small ${filter === f ? 'on' : ''}" data-f="${f}">${filterLabel(f)}</button>`).join('')}
    <button class="btn small push-right" id="hl-export">Export as Markdown</button></div>
  ${hs.length ? order.filter(id => byLesson[id]).map(id => `<div class="hl-group"><h3>${esc(L[id].title)} <span class="muted hl-mod">${esc(moduleById[L[id].module].title)}</span></h3>
    ${byLesson[id].map(h => `<div class="hl-item ${h.detached ? 'detached' : ''}" data-href="#/lesson/${id}${h.detached ? '' : `?hl=${h.id}`}">
      <div class="stripe sw-${h.color}"></div>
      <div>${h.detached ? '<div class="detached-badge">Detached: text changed in a content update</div>' : ''}<div class="q">“${esc(h.text)}”</div>${h.note ? `<div class="n">📝 ${esc(h.note)}</div>` : ''}</div>
      <div class="hl-actions"><button class="btn small" data-note="${h.id}">Note</button><button class="btn small" data-del="${h.id}">Delete</button></div>
    </div>`).join('')}</div>`).join('')
    : `<div class="empty"><div class="e">🖍️</div>${state.highlights.length ? 'No highlights match this filter.' : 'No highlights yet. Select any text in a lesson to highlight it.'}</div>`}
  ${lessonNotes.length ? `<h2 class="section-h">📝 Lesson notes</h2>${lessonNotes.map(([id, v]) => `<div class="card note-card" data-href="#/lesson/${id}"><b>${esc(L[id].title)}</b><div class="note-text">${esc(v)}</div></div>`).join('')}` : ''}`;

  $$('[data-f]').forEach(b => { b.onclick = () => { filter = b.dataset.f; renderHighlightsPage(); }; });
  $$('[data-del]').forEach(b => { b.onclick = e => { e.stopPropagation(); state.highlights = state.highlights.filter(h => h.id !== b.dataset.del); save(); renderHighlightsPage(); }; });
  $$('[data-note]').forEach(b => { b.onclick = e => { e.stopPropagation(); openNote(state.highlights.find(h => h.id === b.dataset.note)); }; });
  $('#hl-export').onclick = () => exportFile('claude-mastery-highlights.md', toMarkdown());
}

function toMarkdown() {
  const md = ['# Claude Mastery: highlights & notes', ''];
  order.forEach(id => {
    const hh = state.highlights.filter(h => h.lesson === id); const n = state.notes[id];
    if (!hh.length && !n) return;
    md.push(`## ${L[id].title}`, '');
    hh.forEach(h => { md.push(`> ${h.text.replace(/\n/g, ' ')}`); if (h.note) md.push('', `**Note:** ${h.note}`); md.push(''); });
    if (n) md.push('**Lesson notes:**', '', n, '');
  });
  return md.join('\n');
}
