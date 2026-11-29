import { $, $$, esc, toast, notFound } from '../dom.js';
import { L, order, moduleById, lessonBody } from '../course.js';
import { state, save, isDone, bumpActivity } from '../state.js';
import { loadMermaid, checkSession } from '../platform.js';
import { current } from '../router.js';
import { renderOutline } from '../outline.js';
import { setFontSize } from '../theme.js';
import { mountWidgets } from '../widgets.js';
import { applyHighlights, textNodes } from '../highlights.js';
import { certChip } from './certs.js';

export async function renderLesson([id], query) {
  const x = L[id]; if (!x) { $('#view').innerHTML = notFound(); return; }
  current.lesson = id;
  const token = current.token;
  const m = moduleById[x.module], t = m.track;
  const i = order.indexOf(id); const prev = L[order[i - 1]], next = L[order[i + 1]];
  state.visited[id] = Date.now(); state.lastLesson = id; save();

  $('#view').innerHTML = `<div class="lesson-wrap"><article>
    <div class="crumbs"><span class="dot-c" style="--c:${t.color}">●</span> ${esc(t.title)} › <a href="#/module/${m.id}">${esc(m.title)}</a> › Lesson ${m.lessons.findIndex(l => l.id === id) + 1} of ${m.lessons.length}</div>
    <header class="lesson-head"><h1>${esc(x.title)}</h1>
      <div class="lesson-meta"><span class="chip">⏱ ${x.minutes} min</span><span class="chip">${esc(x.level || '')}</span>${(x.certs || []).map(certChip).join('')}</div>
      ${x.summary ? `<p class="lesson-summary">${esc(x.summary)}</p>` : ''}
      <div class="lesson-actions">
        <button class="btn ${isDone(id) ? 'ok' : 'primary'}" id="btn-complete">${isDone(id) ? '✓ Completed' : 'Mark complete'}</button>
        <button class="btn" id="btn-bookmark" aria-pressed="${!!state.bookmarks[id]}">${state.bookmarks[id] ? '★ Bookmarked' : '☆ Bookmark'}</button>
        <span class="muted kbd-hint">Select text to highlight<span class="desktop-only"> · <kbd>⌘K</kbd> search · <kbd>←</kbd><kbd>→</kbd> navigate</span></span>
      </div></header>
    <div id="detached-note"></div>
    <div class="lesson-body" id="lesson-body"><div class="loading">Loading lesson…</div></div>
    <div class="lesson-foot">
      <div class="notes-box"><h3>📝 My notes</h3><textarea id="lesson-notes" aria-label="My notes for this lesson" placeholder="Write your own notes for this lesson; they're saved automatically.">${esc(state.notes[id] || '')}</textarea></div>
      ${x.missing ? '' : `<div class="complete-banner"><div><b>${isDone(id) ? 'Lesson completed' : 'Finished reading?'}</b><div class="muted small">${isDone(id) ? 'Nice work. Keep the momentum going.' : 'Mark it complete to track progress and unlock its flashcards for review.'}</div></div>
        <button class="btn ${isDone(id) ? '' : 'ok'}" id="btn-complete2">${isDone(id) ? 'Mark incomplete' : '✓ Mark complete'}</button></div>`}
      <div class="pn">${prev ? `<a href="#/lesson/${prev.id}"><small>← Previous</small>${esc(prev.title)}</a>` : '<span></span>'}${next ? `<a class="next" href="#/lesson/${next.id}"><small>Next →</small>${esc(next.title)}</a>` : ''}</div>
    </div></article>
    <aside class="toc" aria-label="On this page"><div id="toc-links"></div>
      <div class="toc-tools"><div class="toc-h">Text size</div><div class="seg"><button data-fs="-1" aria-label="Smaller text">A−</button><button data-fs="0" aria-label="Reset text size">${state.settings.fs}</button><button data-fs="1" aria-label="Larger text">A+</button></div></div></aside></div>`;

  const toggle = (announceNext) => {
    const keep = $('#main').scrollTop; state.scroll[id] = keep;
    if (isDone(id)) delete state.completed[id];
    else { state.completed[id] = Date.now(); bumpActivity(1); toast(announceNext && next ? 'Completed ✓ · Up next: ' + next.title : 'Lesson completed ✓'); }
    save(); renderOutline(); refreshCompletion(id);
  };
  $('#btn-complete').onclick = () => toggle(false);
  const c2 = $('#btn-complete2'); if (c2) c2.onclick = () => toggle(true);
  $('#btn-bookmark').onclick = e => {
    if (state.bookmarks[id]) delete state.bookmarks[id]; else state.bookmarks[id] = Date.now();
    save(); e.currentTarget.textContent = state.bookmarks[id] ? '★ Bookmarked' : '☆ Bookmark'; e.currentTarget.setAttribute('aria-pressed', !!state.bookmarks[id]);
  };
  $('#lesson-notes').addEventListener('input', e => { if (e.target.value) state.notes[id] = e.target.value; else delete state.notes[id]; save(); });
  $$('.toc [data-fs]').forEach(b => { b.onclick = () => { const d = +b.dataset.fs; setFontSize(d === 0 ? 17 : state.settings.fs + d); save(); b.parentElement.children[1].textContent = state.settings.fs; }; });

  // ---- body (lazy)
  let body;
  try { body = await lessonBody(id); }
  catch {
    checkSession(); // an expired web session makes lazy files fail with 401: go back to sign-in
    if (token !== current.token) return;
    $('#lesson-body').innerHTML = `<div class="missing-box">Couldn't load this lesson. Check your connection and <button class="btn small" id="retry-load">retry</button></div>`;
    $('#retry-load').onclick = () => location.reload();
    return;
  }
  if (token !== current.token) return; // navigated away while loading
  const bodyEl = $('#lesson-body');
  bodyEl.innerHTML = x.missing
    ? `<div class="missing-box"><h3>✍️ This lesson is being written</h3><p>It will cover: ${esc(x.covers)}</p></div>`
    : body.html;
  $('#toc-links').innerHTML = body.toc && body.toc.length
    ? `<div class="toc-h">On this page</div>${body.toc.filter(h => h.depth >= 2).map(h => `<a href="#" data-sec="${h.id}" class="d${h.depth}">${esc(h.text)}</a>`).join('')}` : '';
  $$('.toc a[data-sec]').forEach(a => { a.onclick = e => { e.preventDefault(); const el = document.getElementById(a.dataset.sec); if (el) el.scrollIntoView({ behavior: 'smooth' }); }; });

  mountWidgets(bodyEl);
  const detached = applyHighlights(bodyEl, id);
  if (detached) $('#detached-note').innerHTML = `<div class="callout callout-warning detached-note"><div class="callout-body">⚠️ ${detached} of your highlight${detached > 1 ? 's' : ''} in this lesson couldn't be re-attached after a content update. ${detached > 1 ? 'They are' : 'It is'} kept with ${detached > 1 ? 'their' : 'its'} notes on the <a href="#/highlights">Highlights page</a>.</div></div>`;
  renderMermaid(bodyEl);

  requestAnimationFrame(() => {
    const main = $('#main');
    if (query.hl) { const mk = bodyEl.querySelector(`mark[data-id="${query.hl}"]`); if (mk) { mk.scrollIntoView({ block: 'center' }); mk.classList.add('flash'); return; } }
    if (query.q && flashText(bodyEl, query.q)) return;
    if (query.sec) { const el = document.getElementById(query.sec); if (el) { el.scrollIntoView(); return; } }
    main.style.scrollBehavior = 'auto'; main.scrollTop = state.scroll[id] || 0; main.style.scrollBehavior = '';
  });
}

function refreshCompletion(id) {
  const done = isDone(id);
  const b1 = $('#btn-complete'); b1.className = `btn ${done ? 'ok' : 'primary'}`; b1.textContent = done ? '✓ Completed' : 'Mark complete';
  const b2 = $('#btn-complete2'); if (!b2) return;
  b2.className = `btn ${done ? '' : 'ok'}`; b2.textContent = done ? 'Mark incomplete' : '✓ Mark complete';
  const banner = b2.parentElement.firstElementChild;
  banner.innerHTML = `<b>${done ? 'Lesson completed' : 'Finished reading?'}</b><div class="muted small">${done ? 'Nice work. Keep the momentum going.' : 'Mark it complete to track progress and unlock its flashcards for review.'}</div>`;
}

function flashText(root, q) {
  const term = q.toLowerCase().split(/\s+/).filter(Boolean)[0]; if (!term) return false;
  for (const n of textNodes(root)) {
    const i = n.nodeValue.toLowerCase().indexOf(term);
    if (i < 0) continue;
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length);
    const mk = document.createElement('mark'); mk.className = 'hl hl-yellow flash'; r.surroundContents(mk);
    mk.scrollIntoView({ block: 'center' });
    setTimeout(() => { if (mk.parentNode) { const p = mk.parentNode; mk.replaceWith(...mk.childNodes); p.normalize(); } }, 2500);
    return true;
  }
  return false;
}

async function renderMermaid(root) {
  const nodes = $$('pre.mermaid', root); if (!nodes.length) return;
  try { const mermaid = await loadMermaid(); if (!root.isConnected) return; await mermaid.run({ nodes, suppressErrors: true }); }
  catch (e) { console.warn(e); }
  nodes.forEach(n => { if (!n.querySelector('svg')) n.classList.add('mermaid-failed'); });
}

/** Reading progress bar + table-of-contents scroll spy. */
export function initLessonScroll() {
  $('#main').addEventListener('scroll', () => {
    if (current.view !== 'lesson') return;
    const main = $('#main'); const p = main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight);
    $('#progressbar div').style.width = (p * 100) + '%';
    const links = $$('.toc a[data-sec]'); let on = null;
    for (const a of links) { const el = document.getElementById(a.dataset.sec); if (el && el.getBoundingClientRect().top < 120) on = a; }
    links.forEach(a => a.classList.toggle('on', a === on));
  }, { passive: true });
}
