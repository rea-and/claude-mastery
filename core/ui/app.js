/* Claude Mastery — single-page app running inside the native macOS shell (or any browser). */
(() => {
'use strict';
const COURSE = window.COURSE;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fromB64 = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0))));
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const DAY = 86400000;
// Platform: the macOS client injects a WKWebView message handler named "bridge"; the web client has none
// and falls back to localStorage, Blob downloads and the Clipboard API.
const bridge = (type, payload = {}) => {
  const h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge;
  if (h) { h.postMessage({ type, ...payload }); return true; }
  return false;
};
const IS_MAC = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge);
const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches;
document.documentElement.classList.add(IS_MAC ? 'is-mac' : 'is-web');
if (IS_TOUCH) document.documentElement.classList.add('is-touch');

// Mermaid (~5.7 MB) is loaded on demand, the first time a lesson contains a diagram.
let mermaidReady = null;
function loadMermaid() {
  if (!mermaidReady) mermaidReady = new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = 'vendor/mermaid.min.js';
    s.onload = () => { configureMermaid(); resolve(window.mermaid); }; s.onerror = reject;
    document.head.appendChild(s);
  });
  return mermaidReady;
}
function configureMermaid() {
  if (!window.mermaid) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'neutral', securityLevel: 'strict', fontFamily: '-apple-system, sans-serif', flowchart: { htmlLabels: true, curve: 'basis' } });
}

/* ---------------- State ---------------- */
const DEFAULT_STATE = () => ({
  version: 1, completed: {}, visited: {}, lastLesson: null, scroll: {}, highlights: [], notes: {},
  bookmarks: {}, quiz: {}, cards: {}, exams: [], activity: {}, settings: { theme: 'auto', fs: 17 },
});
let state;
function loadState() {
  let raw = window.__SAVED_STATE__;
  if (!raw) { try { raw = JSON.parse(localStorage.getItem('claude-mastery') || 'null'); } catch { raw = null; } }
  state = Object.assign(DEFAULT_STATE(), raw || {});
  state.settings = Object.assign(DEFAULT_STATE().settings, state.settings || {});
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const json = JSON.stringify(state);
    if (!bridge('save', { json })) localStorage.setItem('claude-mastery', json);
  }, 300);
}
window.__importState = (json) => {
  try { const s = JSON.parse(json); if (!s.version) throw 0; state = Object.assign(DEFAULT_STATE(), s); save(); applySettings(); renderOutline(); route(); toast('Progress imported'); }
  catch { toast('That file is not a Claude Mastery backup'); }
};

/* ---------------- Course index ---------------- */
const L = COURSE.lessons;
const order = [];
const moduleById = {}, trackById = {};
COURSE.syllabus.tracks.forEach(t => {
  trackById[t.id] = t;
  t.modules.forEach(m => { moduleById[m.id] = { ...m, track: t }; m.lessons.forEach(l => order.push(l.id)); });
});
const certById = Object.fromEntries(COURSE.certs.map(c => [c.id, c]));
const domainOfTag = (cert, d) => cert === 'CCAR-F' ? String(d).split('.')[0] : d;
// lessons per cert domain
const certMap = {};
COURSE.certs.forEach(c => { certMap[c.id] = {}; c.domains.forEach(d => certMap[c.id][d.key] = []); });
order.forEach(id => (L[id].certs || []).forEach(tag => {
  const [c, d] = String(tag).split(':'); const k = domainOfTag(c, d);
  if (certMap[c] && certMap[c][k] && !certMap[c][k].includes(id)) certMap[c][k].push(id);
}));
const isDone = id => !!state.completed[id];
const available = () => order.filter(id => !L[id].missing);

/* ---------------- Helpers ---------------- */
function ring(pct, size = 18, stroke = 2.6, color = 'var(--ok)') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${stroke}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}
const pct = (a, b) => b ? a / b : 0;
const moduleProgress = m => { const ids = m.lessons.map(l => l.id); return pct(ids.filter(isDone).length, ids.length); };
const trackLessons = t => t.modules.flatMap(m => m.lessons.map(l => l.id));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2200); }
function certChip(tag) {
  const [c, d] = String(tag).split(':'); const cert = certById[c]; if (!cert) return '';
  const dom = cert.domains.find(x => x.key === domainOfTag(c, d));
  return `<a class="chip cert-chip" style="--c:${cert.color}" href="#/cert/${c}" title="${esc(cert.name)} — ${esc(dom ? dom.name : d)}">${esc(c)} · ${esc(d)}</a>`;
}
function bumpActivity(n = 1) { const k = today(); state.activity[k] = (state.activity[k] || 0) + n; save(); }
function streak() {
  let s = 0; let d = new Date();
  if (!state.activity[today(d)]) d = new Date(Date.now() - DAY);
  while (state.activity[today(d)]) { s++; d = new Date(d.getTime() - DAY); }
  return s;
}
function nextLesson() {
  const last = state.lastLesson;
  if (last && L[last] && !isDone(last) && !L[last].missing) return last;
  const start = last ? order.indexOf(last) : -1;
  for (let i = 1; i <= order.length; i++) { const id = order[(start + i) % order.length]; if (!isDone(id) && !L[id].missing) return id; }
  return null;
}

/* ---------------- Theme & settings ---------------- */
const mq = window.matchMedia('(prefers-color-scheme: dark)');
function applySettings() {
  const dark = state.settings.theme === 'dark' || (state.settings.theme === 'auto' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#hl-dark').disabled = !dark; $('#hl-light').disabled = dark;
  document.documentElement.style.setProperty('--fs', state.settings.fs + 'px');
  $$('meta[name="theme-color"]').forEach(m => { m.content = dark ? '#1B1A18' : '#F7F5EF'; m.removeAttribute('media'); });
  configureMermaid();
}
mq.addEventListener('change', () => { applySettings(); if (current.view === 'lesson') route(); });

/* ---------------- Sidebar outline ---------------- */
function renderOutline() {
  const open = new Set($$('#outline details[open]').map(d => d.dataset.m));
  const cur = current.lesson ? L[current.lesson].module : null;
  $('#outline').innerHTML = COURSE.syllabus.tracks.map(t => {
    const ids = trackLessons(t);
    return `<div class="ol-track"><div class="ol-track-title"><span style="color:${t.color}">● </span><span style="flex:1;margin-left:4px">${esc(t.title)}</span><span>${ids.filter(isDone).length}/${ids.length}</span></div>
    ${t.modules.map(m => `<details class="ol-module" data-m="${m.id}" ${open.has(m.id) || m.id === cur ? 'open' : ''}>
      <summary>${ring(moduleProgress(m))}<span class="mname">${esc(m.title)}</span></summary>
      <div class="ol-lessons">${m.lessons.map(l => `<a class="ol-lesson ${isDone(l.id) ? 'done' : ''} ${L[l.id].missing ? 'missing' : ''} ${current.lesson === l.id ? 'active' : ''}" href="#/lesson/${l.id}"><span class="dot">${isDone(l.id) ? '✓' : ''}</span><span>${esc(L[l.id].title)}</span></a>`).join('')}</div>
    </details>`).join('')}</div>`;
  }).join('');
  const done = order.filter(isDone).length;
  $('#brand-sub').textContent = `${done}/${order.length} lessons · ${Math.round(pct(done, order.length) * 100)}%`;
  const due = dueCards().length; $('#due-badge').textContent = due ? String(due) : '';
}

/* ---------------- Router ---------------- */
const current = { view: null, lesson: null };
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [p, q] = h.split('?');
  const parts = p.split('/').filter(Boolean);
  return { parts, query: Object.fromEntries(new URLSearchParams(q || '')) };
}
function route() {
  if (current.view === 'lesson' && current.lesson) state.scroll[current.lesson] = $('#main').scrollTop;
  hideToolbar();
  const { parts, query } = parseHash();
  const [v, a] = parts;
  current.view = v || 'dashboard'; current.lesson = null;
  $$('.mainnav a').forEach(x => x.classList.toggle('active', x.dataset.nav === (current.view === 'cert' || current.view === 'exam' ? 'certs' : current.view)));
  $('#progressbar div').style.width = '0';
  const view = $('#view');
  if (examTimer && current.view !== 'exam') { clearInterval(examTimer); examTimer = null; }
  closeNav();
  switch (current.view) {
    case 'lesson': if (L[a]) { current.lesson = a; renderLesson(a, query); } else view.innerHTML = notFound(); break;
    case 'module': moduleById[a] ? renderModule(a) : view.innerHTML = notFound(); break;
    case 'certs': renderCerts(); break;
    case 'cert': certById[a] ? renderCert(a) : view.innerHTML = notFound(); break;
    case 'exam': renderExam(a, parts[2], parts[3]); break;
    case 'review': renderReview(); break;
    case 'highlights': renderHighlights(); break;
    case 'settings': renderSettings(); break;
    default: renderDashboard();
  }
  renderOutline();
  if (current.view !== 'lesson') $('#main').scrollTop = 0;
}
const notFound = () => `<div class="empty"><div class="e">🧭</div>Page not found. <a href="#/">Go to dashboard</a></div>`;
window.addEventListener('hashchange', route);
document.addEventListener('click', e => { const b = e.target.closest('[data-href]'); if (b) location.hash = b.dataset.href; });

/* ---------------- Dashboard ---------------- */
function renderDashboard() {
  const done = order.filter(isDone).length, total = order.length;
  const nx = nextLesson();
  const minutesLeft = order.filter(id => !isDone(id)).reduce((a, id) => a + (L[id].minutes || 0), 0);
  const quizVals = Object.values(state.quiz); const acc = quizVals.length ? quizVals.filter(q => q.correct).length / quizVals.length : null;
  const nxL = nx && L[nx];
  $('#view').innerHTML = `
  <h1 class="page-title">${greeting()}</h1>
  <p class="page-sub">Your path to mastering Claude Code, the Claude apps, platform architecture and every Claude certification.</p>
  <div class="hero">
    <div class="card continue-card">
      ${nxL ? `<div class="kicker">${done ? 'Continue learning' : 'Start here'} · ${esc(moduleById[nxL.module].title)}</div>
      <h2>${esc(nxL.title)}</h2><div style="opacity:.9">${esc(nxL.summary || '')}</div>
      <button class="btn" data-href="#/lesson/${nx}">${done ? 'Continue' : 'Begin'} → <span style="opacity:.6">${nxL.minutes} min</span></button>`
      : `<div class="kicker">All done</div><h2>You completed every lesson 🎉</h2><button class="btn" data-href="#/certs">Take a practice exam →</button>`}
    </div>
    <div class="card big-ring">
      <div style="position:relative">${ring(pct(done, total), 120, 10, 'var(--accent)')}<div style="position:absolute;inset:0;display:grid;place-items:center;font:600 24px var(--serif)">${Math.round(pct(done, total) * 100)}%</div></div>
      <div class="grid" style="gap:10px">
        <div class="stat"><b>${done}<span style="font-size:16px;color:var(--ink3)"> / ${total}</span></b><span>lessons completed</span></div>
        <div class="stat"><b>${streak()}🔥</b><span>day streak</span></div>
        <div class="stat"><b>${Math.round(minutesLeft / 60)}h</b><span>estimated time left</span></div>
      </div>
    </div>
  </div>
  <div class="grid g4">
    <div class="card stat"><b>${dueCards().length}</b><span>flashcards due · <a href="#/review">review</a></span></div>
    <div class="card stat"><b>${acc === null ? '—' : Math.round(acc * 100) + '%'}</b><span>quiz accuracy (${quizVals.length} answered)</span></div>
    <div class="card stat"><b>${state.highlights.length}</b><span>highlights · <a href="#/highlights">view</a></span></div>
    <div class="card stat"><b>${state.exams.length}</b><span>practice exams taken</span></div>
  </div>
  <h2 class="section-h">Learning tracks</h2>
  <div class="card">${COURSE.syllabus.tracks.map(t => { const ids = trackLessons(t); const p = pct(ids.filter(isDone).length, ids.length); return `
    <div class="track-row" data-href="#/module/${t.modules[0].id}"><div><b style="color:${t.color}">●</b> <b>${esc(t.title)}</b><div class="muted" style="font-size:13.5px;margin-top:3px">${esc(t.description)}</div></div>
    <div class="bar"><div style="width:${p * 100}%;background:${t.color}"></div></div><div class="muted" style="text-align:right">${Math.round(p * 100)}%</div></div>`; }).join('')}</div>
  <h2 class="section-h">Certification readiness</h2>
  <div class="grid g4">${COURSE.certs.map(c => { const r = readiness(c.id); return `<div class="card cert-mini" style="--c:${c.color}" data-href="#/cert/${c.id}">
    <div class="muted" style="font-size:12px">${c.id}</div><h4>${esc(c.short)}</h4>
    <div style="display:flex;align-items:center;gap:12px;margin-top:8px">${ring(r.score, 46, 5, c.color)}<div style="font-size:13px"><b style="font-size:18px">${Math.round(r.score * 100)}%</b><br><span class="muted">coverage ${Math.round(r.coverage * 100)}%</span></div></div></div>`; }).join('')}</div>
  <h2 class="section-h">Activity — last 18 weeks</h2>
  <div class="card">${heatmap()}</div>
  <h2 class="section-h">All modules</h2>
  <div class="grid g3">${Object.values(moduleById).map(m => `<div class="card module-card" data-href="#/module/${m.id}">
    <div style="display:flex;justify-content:space-between"><span class="icon">${m.icon}</span>${ring(moduleProgress(m), 30, 3.5, m.track.color)}</div>
    <h4>${esc(m.title)}</h4><div class="muted" style="font-size:13px">${esc(m.track.title)} · ${m.lessons.length} lessons</div></div>`).join('')}</div>`;
}
function greeting() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function heatmap() {
  const weeks = 18, cells = []; const end = new Date(); const start = new Date(end.getTime() - (weeks * 7 - 1 + end.getDay()) * DAY);
  for (let d = new Date(start); d <= end; d = new Date(d.getTime() + DAY)) {
    const v = state.activity[today(d)] || 0; const l = v === 0 ? '' : v < 10 ? 'l1' : v < 30 ? 'l2' : v < 60 ? 'l3' : 'l4';
    cells.push(`<i class="${l}" title="${today(d)}: ${v} min"></i>`);
  }
  return `<div class="heat">${cells.join('')}</div>`;
}

/* ---------------- Module page ---------------- */
function renderModule(mid) {
  const m = moduleById[mid]; const t = m.track;
  const idx = t.modules.findIndex(x => x.id === mid);
  $('#view').innerHTML = `<div class="crumbs"><span style="color:${t.color}">●</span> ${esc(t.title)}</div>
  <h1 class="page-title">${m.icon} ${esc(m.title)}</h1><p class="page-sub">${esc(t.description)}</p>
  <div class="grid">${m.lessons.map((l, i) => { const x = L[l.id]; return `<div class="card module-card" data-href="#/lesson/${l.id}" style="display:grid;grid-template-columns:40px 1fr auto;gap:16px;align-items:center">
    <div style="font:600 22px var(--serif);color:${isDone(l.id) ? 'var(--ok)' : 'var(--ink3)'}">${isDone(l.id) ? '✓' : i + 1}</div>
    <div><h4 style="margin:0 0 4px">${esc(x.title)}</h4><div class="muted" style="font-size:13.5px;margin-bottom:6px">${esc(x.summary || x.covers)}</div><div class="chips">${(x.certs || []).map(certChip).join('')}</div></div>
    <div class="muted" style="font-size:13px;text-align:right">${x.missing ? 'in progress' : x.minutes + ' min'}</div></div>`; }).join('')}</div>
  <div class="pn">${idx > 0 ? `<a href="#/module/${t.modules[idx - 1].id}"><small>← Previous module</small>${esc(t.modules[idx - 1].title)}</a>` : '<span></span>'}
  ${idx < t.modules.length - 1 ? `<a class="next" href="#/module/${t.modules[idx + 1].id}"><small>Next module →</small>${esc(t.modules[idx + 1].title)}</a>` : ''}</div>`;
}

/* ---------------- Lesson page ---------------- */
function renderLesson(id, query) {
  const x = L[id]; const m = moduleById[x.module]; const t = m.track;
  const i = order.indexOf(id); const prev = L[order[i - 1]], next = L[order[i + 1]];
  state.visited[id] = Date.now(); state.lastLesson = id; save();
  const body = x.missing
    ? `<div class="missing-box"><h3 style="margin-top:0">✍️ This lesson is being written</h3><p>It will cover: ${esc(x.covers)}</p><p class="muted">Rebuild the app once content is complete.</p></div>`
    : x.html;
  $('#view').innerHTML = `<div class="lesson-wrap"><article>
    <div class="crumbs"><span style="color:${t.color}">●</span> ${esc(t.title)} › <a href="#/module/${m.id}">${esc(m.title)}</a> › Lesson ${m.lessons.findIndex(l => l.id === id) + 1} of ${m.lessons.length}</div>
    <header class="lesson-head"><h1>${esc(x.title)}</h1>
      <div class="lesson-meta"><span class="chip">⏱ ${x.minutes} min</span><span class="chip">${esc(x.level || '')}</span>${(x.certs || []).map(certChip).join('')}</div>
      ${x.summary ? `<p class="lesson-summary">${esc(x.summary)}</p>` : ''}
      <div class="lesson-actions">
        <button class="btn ${isDone(id) ? 'ok' : 'primary'}" id="btn-complete">${isDone(id) ? '✓ Completed' : 'Mark complete'}</button>
        <button class="btn" id="btn-bookmark">${state.bookmarks[id] ? '★ Bookmarked' : '☆ Bookmark'}</button>
        <span class="muted kbd-hint" style="margin-left:auto;font-size:13px;align-self:center">Select text to highlight<span class="desktop-only"> · <kbd>⌘K</kbd> search · <kbd>←</kbd><kbd>→</kbd> navigate</span></span>
      </div></header>
    <div class="lesson-body" id="lesson-body">${body}</div>
    <div class="lesson-foot">
      <div class="notes-box"><h3 style="font-family:var(--serif)">📝 My notes</h3><textarea id="lesson-notes" placeholder="Write your own notes for this lesson — saved automatically.">${esc(state.notes[id] || '')}</textarea></div>
      ${x.missing ? '' : `<div class="complete-banner"><div><b>${isDone(id) ? 'Lesson completed' : 'Finished reading?'}</b><div class="muted" style="font-size:14px">${isDone(id) ? 'Nice work. Keep the momentum going.' : 'Mark it complete to track progress and unlock its flashcards for review.'}</div></div>
        <button class="btn ${isDone(id) ? '' : 'ok'}" id="btn-complete2">${isDone(id) ? 'Mark incomplete' : '✓ Mark complete'}</button></div>`}
      <div class="pn">${prev ? `<a href="#/lesson/${prev.id}"><small>← Previous</small>${esc(prev.title)}</a>` : '<span></span>'}${next ? `<a class="next" href="#/lesson/${next.id}"><small>Next →</small>${esc(next.title)}</a>` : ''}</div>
    </div></article>
    <aside class="toc">${x.toc && x.toc.length ? `<div class="toc-h">On this page</div>${x.toc.filter(h => h.depth >= 2).map(h => `<a href="#" data-sec="${h.id}" class="d${h.depth}">${esc(h.text)}</a>`).join('')}` : ''}
      <div class="toc-tools"><div class="toc-h" style="margin-top:10px">Text size</div><div class="seg"><button data-fs="-1">A−</button><button data-fs="0">${state.settings.fs}</button><button data-fs="1">A+</button></div></div></aside></div>`;
  const toggle = () => { state.scroll[id] = keep; if (isDone(id)) delete state.completed[id]; else { state.completed[id] = Date.now(); bumpActivity(1); toast('Lesson completed ✓'); } save(); renderLesson(id, {}); renderOutline(); $('#main').scrollTop = keep; };
  let keep = 0;
  $('#btn-complete').onclick = () => { keep = $('#main').scrollTop; toggle(); };
  const c2 = $('#btn-complete2'); if (c2) c2.onclick = () => { keep = $('#main').scrollTop; toggle(); if (state.completed[id] && next) setTimeout(() => toast('Up next: ' + next.title), 300); };
  $('#btn-bookmark').onclick = () => { if (state.bookmarks[id]) delete state.bookmarks[id]; else state.bookmarks[id] = Date.now(); save(); $('#btn-bookmark').textContent = state.bookmarks[id] ? '★ Bookmarked' : '☆ Bookmark'; };
  $('#lesson-notes').addEventListener('input', e => { state.notes[id] = e.target.value; if (!e.target.value) delete state.notes[id]; save(); });
  $$('.toc a[data-sec]').forEach(a => a.onclick = e => { e.preventDefault(); const el = document.getElementById(a.dataset.sec); if (el) el.scrollIntoView({ behavior: 'smooth' }); });
  $$('.toc [data-fs]').forEach(b => b.onclick = () => { const d = +b.dataset.fs; state.settings.fs = d === 0 ? 17 : Math.max(14, Math.min(22, state.settings.fs + d)); save(); applySettings(); b.parentElement.children[1].textContent = state.settings.fs; });
  const bodyEl = $('#lesson-body');
  mountWidgets(bodyEl, id);
  applyHighlights(bodyEl, id);
  renderMermaid(bodyEl);
  // scroll restore / targets
  requestAnimationFrame(() => {
    const main = $('#main');
    if (query.hl) { const mk = bodyEl.querySelector(`mark[data-id="${query.hl}"]`); if (mk) { mk.scrollIntoView({ block: 'center' }); mk.classList.add('flash'); return; } }
    if (query.q) { if (flashText(bodyEl, query.q)) return; }
    if (query.sec) { const el = document.getElementById(query.sec); if (el) { el.scrollIntoView(); return; } }
    main.style.scrollBehavior = 'auto'; main.scrollTop = state.scroll[id] || 0; main.style.scrollBehavior = '';
  });
}
function flashText(root, q) {
  const term = q.toLowerCase().split(/\s+/).filter(Boolean)[0]; if (!term) return false;
  for (const n of textNodes(root)) {
    const i = n.nodeValue.toLowerCase().indexOf(term);
    if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length); const mk = document.createElement('mark'); mk.className = 'hl hl-yellow flash'; r.surroundContents(mk); mk.scrollIntoView({ block: 'center' }); setTimeout(() => { if (mk.parentNode) { mk.replaceWith(...mk.childNodes); } }, 2500); return true; }
  }
  return false;
}
async function renderMermaid(root) {
  const nodes = $$('pre.mermaid', root); if (!nodes.length) return;
  try { await loadMermaid(); if (!root.isConnected) return; await mermaid.run({ nodes, suppressErrors: true }); } catch (e) { console.warn(e); }
  nodes.forEach(n => { if (!n.querySelector('svg')) { n.style.color = 'var(--ink2)'; n.style.textAlign = 'left'; n.style.fontFamily = 'var(--mono)'; n.style.fontSize = '12px'; } });
}
// reading progress + toc spy
$('#main').addEventListener('scroll', () => {
  if (current.view !== 'lesson') return;
  const main = $('#main'); const p = main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight);
  $('#progressbar div').style.width = (p * 100) + '%';
  const links = $$('.toc a[data-sec]'); let on = null;
  for (const a of links) { const el = document.getElementById(a.dataset.sec); if (el && el.getBoundingClientRect().top < 120) on = a; }
  links.forEach(a => a.classList.toggle('on', a === on));
}, { passive: true });

/* ---------------- Widgets: copy, quiz, flashcards ---------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('figure.code .copy'); if (!b) return;
  const code = b.closest('figure').querySelector('code').innerText;
  if (!bridge('copy', { text: code })) navigator.clipboard && navigator.clipboard.writeText(code);
  b.textContent = 'Copied ✓'; setTimeout(() => b.textContent = 'Copy', 1400);
});
function mountWidgets(root, lessonId) {
  $$('.quiz', root).forEach((el, qi) => {
    const qs = fromB64(el.dataset.q).map(shuffleQ);
    const qid = i => `${lessonId}#q${quizOffset(root, el) + i}`;
    el.innerHTML = `<div class="quiz-card"><div class="quiz-head"><span>✅ Check your understanding</span><span class="qscore"></span></div>${qs.map((q, i) => `
      <div class="quiz-q" data-i="${i}"><div class="qt">${i + 1}. ${inlineMd(q.q)}</div>${q.options.map((o, j) => `<button class="quiz-opt" data-j="${j}">${inlineMd(o)}</button>`).join('')}<div class="quiz-exp hidden"></div></div>`).join('')}</div>`;
    const score = () => { const ans = qs.map((_, i) => state.quiz[qid(i)]).filter(Boolean); $('.qscore', el).textContent = ans.length ? `${ans.filter(a => a.correct).length}/${qs.length} correct` : ''; };
    const reveal = (qel, q, picked) => {
      $$('.quiz-opt', qel).forEach((b, j) => { b.disabled = true; if (j === q.answer) b.classList.add('correct'); else if (j === picked) b.classList.add('wrong'); });
      const ex = $('.quiz-exp', qel); ex.classList.remove('hidden');
      ex.innerHTML = `<b>${picked === q.answer ? '✓ Correct.' : '✗ Not quite.'}</b> ${inlineMd(q.explain || '')} <a href="#" class="retry">Retry</a>`;
      $('.retry', ex).onclick = ev => { ev.preventDefault(); delete state.quiz[qid(+qel.dataset.i)]; save(); $$('.quiz-opt', qel).forEach(b => { b.disabled = false; b.classList.remove('correct', 'wrong'); }); ex.classList.add('hidden'); score(); };
    };
    $$('.quiz-q', el).forEach(qel => {
      const i = +qel.dataset.i, q = qs[i];
      const prev = state.quiz[qid(i)]; if (prev) reveal(qel, q, prev.picked);
      $$('.quiz-opt', qel).forEach(b => b.onclick = () => { const j = +b.dataset.j; state.quiz[qid(i)] = { correct: j === q.answer, picked: j, at: Date.now() }; save(); reveal(qel, q, j); score(); });
    });
    score();
  });
  $$('.flashcards', root).forEach(el => {
    const cards = fromB64(el.dataset.c); let k = 0;
    el.innerHTML = `<div class="fc-wrap"><div class="fc-head"><span>🃏 Flashcards</span><span class="muted" style="font-weight:400;font-size:12.5px">Click card to flip · added to your review deck when the lesson is completed</span></div>
      <div class="fc"><div class="fc-inner"><div class="fc-face fc-front"></div><div class="fc-face fc-back"></div></div></div>
      <div class="fc-nav"><button class="btn small" data-d="-1">← Prev</button><span class="fc-count"></span><button class="btn small" data-d="1">Next →</button></div></div>`;
    const fc = $('.fc', el);
    const show = () => { fc.classList.remove('flip'); setTimeout(() => { $('.fc-front', el).innerHTML = inlineMd(cards[k].front); $('.fc-back', el).innerHTML = inlineMd(cards[k].back); }, 120); $('.fc-count', el).textContent = `${k + 1} / ${cards.length}`; };
    fc.onclick = () => fc.classList.toggle('flip');
    $$('[data-d]', el).forEach(b => b.onclick = () => { k = (k + +b.dataset.d + cards.length) % cards.length; show(); });
    $('.fc-front', el).innerHTML = inlineMd(cards[0].front); $('.fc-back', el).innerHTML = inlineMd(cards[0].back); $('.fc-count', el).textContent = `1 / ${cards.length}`;
  });
}
// Deterministic per-question option shuffle (removes answer-position bias; stable across renders).
function shuffleQ(q) {
  let h = 2166136261; for (const ch of q.q) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const idx = q.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return { ...q, options: idx.map(i => q.options[i]), answer: idx.indexOf(q.answer) };
}
function quizOffset(root, el) { let n = 0; for (const q of $$('.quiz', root)) { if (q === el) break; n += fromB64(q.dataset.q).length; } return n; }
function inlineMd(s) {
  return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
}

/* ---------------- Highlights engine ---------------- */
const SKIP = '.quiz, .flashcards, .diagram, figcaption, .no-hl';
function textNodes(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const out = []; let n; while ((n = w.nextNode())) out.push(n); return out;
}
function fullText(nodes) { return nodes.map(n => n.nodeValue).join(''); }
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
function applyHighlights(root, lessonId) {
  const hs = state.highlights.filter(h => h.lesson === lessonId);
  if (!hs.length) return;
  const full = fullText(textNodes(root));
  // resolve all positions first against the unmodified text, then wrap
  hs.map(h => ({ h, pos: locate(full, h) })).filter(x => x.pos).forEach(({ h, pos }) => { h.orphan = false; wrap(root, pos[0], pos[1], h); });
}
function unwrap(root, id) {
  $$(`mark.hl[data-id="${id}"]`, root).forEach(mk => { const p = mk.parentNode; mk.replaceWith(...mk.childNodes); p.normalize(); });
}
let pending = null; // {range offsets} or {existing id}
const tb = $('#hl-toolbar');
function showToolbar(rect, existing) {
  tb.classList.remove('hidden');
  $('[data-act="delete"]', tb).classList.toggle('hidden', !existing);
  const x = Math.min(window.innerWidth - 220, Math.max(10, rect.left + rect.width / 2 - 100));
  const y = rect.top > 60 ? rect.top - 48 : rect.bottom + 10;
  tb.style.left = x + 'px'; tb.style.top = y + 'px';
}
function hideToolbar() { tb.classList.add('hidden'); pending = null; }
tb.addEventListener('mousedown', e => e.preventDefault());
document.addEventListener('mouseup', e => {
  if (e.target.closest('#hl-toolbar') || current.view !== 'lesson') return;
  const body = $('#lesson-body'); if (!body) return;
  setTimeout(() => {
    const mk = e.target.closest && e.target.closest('mark.hl[data-id]');
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount && body.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0);
      const off = rangeToOffsets(body, range);
      if (off && off.text.trim().length > 1) { pending = { off }; showToolbar(range.getBoundingClientRect(), false); return; }
    }
    if (mk && body.contains(mk)) { pending = { id: mk.dataset.id }; showToolbar(mk.getBoundingClientRect(), true); return; }
    hideToolbar();
  }, 10);
});
// Touch devices: long-press selection doesn't reliably fire mouseup, so watch selectionchange instead.
let selTimer;
document.addEventListener('selectionchange', () => {
  if (!IS_TOUCH || current.view !== 'lesson') return;
  clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    const body = $('#lesson-body'); const sel = window.getSelection();
    if (!body || !sel || sel.isCollapsed || !sel.rangeCount || !body.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
    const range = sel.getRangeAt(0); const off = rangeToOffsets(body, range);
    if (!off || off.text.trim().length < 2) return;
    pending = { off };
    const r = range.getBoundingClientRect();
    // place below the selection so it doesn't collide with the native iOS/Android selection menu
    showToolbar({ left: r.left, width: r.width, top: 0, bottom: r.bottom + 34 }, false);
  }, 350);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideToolbar(); });
$('#main').addEventListener('scroll', () => { if (!tb.classList.contains('hidden')) hideToolbar(); }, { passive: true });
tb.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !pending) return;
  const body = $('#lesson-body'); const lessonId = current.lesson;
  if (pending.id) {
    const h = state.highlights.find(x => x.id === pending.id); if (!h) return hideToolbar();
    if (b.dataset.color) { h.color = b.dataset.color; unwrap(body, h.id); const pos = locate(fullText(textNodes(body)), h); if (pos) wrap(body, pos[0], pos[1], h); }
    else if (b.dataset.act === 'delete') { unwrap(body, h.id); state.highlights = state.highlights.filter(x => x !== h); toast('Highlight removed'); }
    else if (b.dataset.act === 'note') openNote(h);
    save(); hideToolbar(); return;
  }
  const o = pending.off;
  const h = { id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), lesson: lessonId, color: b.dataset.color || 'yellow', note: '', created: Date.now(), ...o };
  state.highlights.push(h); save();
  window.getSelection().removeAllRanges();
  wrap(body, o.start, o.end, h);
  hideToolbar();
  if (b.dataset.act === 'note') openNote(h);
});
function openNote(h) {
  $('#note-quote').textContent = h.text; $('#note-text').value = h.note || '';
  $('#note-modal').classList.remove('hidden'); setTimeout(() => $('#note-text').focus(), 30);
  $('#note-save').onclick = () => {
    h.note = $('#note-text').value.trim(); save(); $('#note-modal').classList.add('hidden');
    $$(`mark.hl[data-id="${h.id}"]`).forEach(mk => { mk.classList.toggle('has-note', !!h.note); mk.title = h.note; });
    if (current.view === 'highlights') renderHighlights();
  };
}
$('#note-cancel').onclick = () => $('#note-modal').classList.add('hidden');

/* ---------------- Highlights page ---------------- */
let hlFilter = 'all';
function renderHighlights() {
  const colors = ['all', 'yellow', 'green', 'blue', 'pink', 'notes'];
  const hs = state.highlights.filter(h => hlFilter === 'all' || (hlFilter === 'notes' ? h.note : h.color === hlFilter));
  const byLesson = {}; hs.forEach(h => (byLesson[h.lesson] = byLesson[h.lesson] || []).push(h));
  const lessonNotes = Object.entries(state.notes).filter(([, v]) => v && v.trim());
  const bms = Object.keys(state.bookmarks).filter(id => L[id]);
  $('#view').innerHTML = `<h1 class="page-title">Highlights & notes</h1><p class="page-sub">${state.highlights.length} highlights · ${lessonNotes.length} lesson notes · ${bms.length} bookmarks</p>
  ${bms.length ? `<h2 class="section-h">★ Bookmarks</h2><div class="chips">${bms.map(id => `<a class="chip" style="font-size:13px;padding:5px 12px" href="#/lesson/${id}">${esc(L[id].title)}</a>`).join('')}</div>` : ''}
  <h2 class="section-h">🖍️ Highlights</h2>
  <div class="filters">${colors.map(c => `<button class="btn small ${hlFilter === c ? 'on' : ''}" data-f="${c}">${c === 'all' ? 'All' : c === 'notes' ? '📝 With notes' : `<span class="sw-${c}" style="display:inline-block;width:10px;height:10px;border-radius:50%"></span> ${c}`}</button>`).join('')}
  <button class="btn small" id="hl-export" style="margin-left:auto">Export as Markdown</button></div>
  ${hs.length ? order.filter(id => byLesson[id]).map(id => `<div class="hl-group"><h3>${esc(L[id].title)} <span class="muted" style="font:400 13px var(--sans)">${esc(moduleById[L[id].module].title)}</span></h3>
    ${byLesson[id].map(h => `<div class="hl-item" data-href="#/lesson/${id}?hl=${h.id}"><div class="stripe sw-${h.color}"></div><div><div class="q">“${esc(h.text)}”</div>${h.note ? `<div class="n">📝 ${esc(h.note)}</div>` : ''}</div>
    <div style="display:flex;flex-direction:column;gap:4px"><button class="btn small" data-note="${h.id}">Note</button><button class="btn small" data-del="${h.id}">Delete</button></div></div>`).join('')}</div>`).join('')
    : `<div class="empty"><div class="e">🖍️</div>No highlights yet. Select any text in a lesson to highlight it.</div>`}
  ${lessonNotes.length ? `<h2 class="section-h">📝 Lesson notes</h2>${lessonNotes.map(([id, v]) => L[id] ? `<div class="card" style="margin-bottom:10px;cursor:pointer" data-href="#/lesson/${id}"><b>${esc(L[id].title)}</b><div style="white-space:pre-wrap;margin-top:6px;color:var(--ink2)">${esc(v)}</div></div>` : '').join('')}` : ''}`;
  $$('[data-f]').forEach(b => b.onclick = () => { hlFilter = b.dataset.f; renderHighlights(); });
  $$('[data-del]').forEach(b => b.onclick = e => { e.stopPropagation(); state.highlights = state.highlights.filter(h => h.id !== b.dataset.del); save(); renderHighlights(); });
  $$('[data-note]').forEach(b => b.onclick = e => { e.stopPropagation(); openNote(state.highlights.find(h => h.id === b.dataset.note)); });
  $('#hl-export').onclick = () => {
    const md = ['# Claude Mastery — Highlights & notes', ''];
    order.forEach(id => { const hh = state.highlights.filter(h => h.lesson === id); const n = state.notes[id]; if (!hh.length && !n) return; md.push(`## ${L[id].title}`, ''); hh.forEach(h => { md.push(`> ${h.text.replace(/\n/g, ' ')}`); if (h.note) md.push('', `**Note:** ${h.note}`); md.push(''); }); if (n) md.push('**Lesson notes:**', '', n, ''); });
    exportFile('claude-mastery-highlights.md', md.join('\n'));
  };
}
function exportFile(name, text) {
  if (bridge('export', { name, text })) return;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click();
}

/* ---------------- Flashcard review (spaced repetition) ---------------- */
function deck() { return COURSE.flashcards.filter(c => state.completed[c.lesson]); }
function dueCards() { const now = Date.now(); return deck().filter(c => { const s = state.cards[c.id]; return !s || s.due <= now; }); }
let reviewQueue = null, reviewFlipped = false, reviewScope = 'due';
function renderReview() {
  const all = deck(); const due = dueCards();
  const newCount = due.filter(c => !state.cards[c.id]).length;
  if (!reviewQueue) {
    let pool = reviewScope === 'due' ? due : reviewScope === 'all' ? all : COURSE.flashcards.filter(c => c.lesson && L[c.lesson].module === reviewScope);
    reviewQueue = shuffle(pool.slice()).slice(0, 40);
  }
  const card = reviewQueue[0];
  const modulesWithCards = [...new Set(COURSE.flashcards.map(c => L[c.lesson].module))];
  $('#view').innerHTML = `<h1 class="page-title">Flashcards</h1><p class="page-sub">Spaced repetition over cards from lessons you've completed. ${all.length} cards in your deck · ${due.length} due (${newCount} new).</p>
  <div class="filters"><button class="btn small ${reviewScope === 'due' ? 'on' : ''}" data-s="due">Due now</button><button class="btn small ${reviewScope === 'all' ? 'on' : ''}" data-s="all">Cram all completed</button>
  <select class="btn small" id="mod-scope"><option value="">Practice a module…</option>${modulesWithCards.map(m => `<option value="${m}" ${reviewScope === m ? 'selected' : ''}>${esc(moduleById[m].title)}</option>`).join('')}</select></div>
  <div class="review-stage">${card ? `
    <div class="muted" style="text-align:center;margin-bottom:10px;font-size:13px">${reviewQueue.length} left · from <a href="#/lesson/${card.lesson}">${esc(L[card.lesson].title)}</a></div>
    <div class="fc ${reviewFlipped ? 'flip' : ''}" id="rv"><div class="fc-inner"><div class="fc-face fc-front">${inlineMd(card.front)}</div><div class="fc-face fc-back">${inlineMd(card.back)}</div></div></div>
    ${reviewFlipped ? `<div class="grade"><button class="g-again" data-g="0">Again<small>&lt;10 min</small></button><button data-g="1">Hard<small>${fmtIv(nextInterval(card, 1))}</small></button><button class="g-good" data-g="2">Good<small>${fmtIv(nextInterval(card, 2))}</small></button><button data-g="3">Easy<small>${fmtIv(nextInterval(card, 3))}</small></button></div>`
      : `<div style="text-align:center;margin-top:18px"><button class="btn primary" id="flip">Show answer <kbd style="background:transparent;color:#fff;border-color:rgba(255,255,255,.4)">space</kbd></button></div>`}`
    : `<div class="empty"><div class="e">🎉</div>${all.length ? 'Nothing due right now. Come back later or cram all cards.' : 'Complete lessons to add their flashcards to your deck.'}</div>`}</div>`;
  $$('[data-s]').forEach(b => b.onclick = () => { reviewScope = b.dataset.s; reviewQueue = null; reviewFlipped = false; renderReview(); });
  $('#mod-scope').onchange = e => { if (e.target.value) { reviewScope = e.target.value; reviewQueue = null; reviewFlipped = false; renderReview(); } };
  const flip = () => { reviewFlipped = true; renderReview(); };
  if ($('#rv')) $('#rv').onclick = () => { if (!reviewFlipped) flip(); };
  if ($('#flip')) $('#flip').onclick = flip;
  $$('[data-g]').forEach(b => b.onclick = () => grade(+b.dataset.g));
}
function nextInterval(card, g) {
  const s = state.cards[card.id] || { reps: 0, ease: 2.5, interval: 0 };
  if (g === 1) return Math.max(1, s.interval * 1.2);
  if (g === 2) return s.reps === 0 ? 1 : s.reps === 1 ? 3 : s.interval * s.ease;
  return s.reps === 0 ? 4 : s.interval * s.ease * 1.3;
}
const fmtIv = d => d < 1 ? '<1d' : d < 30 ? Math.round(d) + 'd' : Math.round(d / 30) + 'mo';
function grade(g) {
  const card = reviewQueue[0]; const s = state.cards[card.id] || { reps: 0, ease: 2.5, interval: 0 };
  if (g === 0) { s.reps = 0; s.interval = 0; s.ease = Math.max(1.3, s.ease - 0.2); s.due = Date.now() + 10 * 60000; reviewQueue.push(card); }
  else { s.interval = nextInterval(card, g); s.reps++; s.ease = Math.max(1.3, s.ease + (g === 1 ? -0.15 : g === 3 ? 0.15 : 0)); s.due = Date.now() + s.interval * DAY; }
  state.cards[card.id] = s; reviewQueue.shift(); reviewFlipped = false; bumpActivity(0.5); save(); renderReview(); renderOutline();
}
document.addEventListener('keydown', e => {
  if (current.view !== 'review' || e.target.matches('input,textarea,select')) return;
  if (e.key === ' ' && !reviewFlipped && $('#rv')) { e.preventDefault(); reviewFlipped = true; renderReview(); }
  else if (reviewFlipped && ['1', '2', '3', '4'].includes(e.key)) grade(+e.key - 1);
});
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------------- Certifications ---------------- */
function certQuestions(cid) {
  const bank = (COURSE.exams[cid] && COURSE.exams[cid].questions || []).map(q => ({ ...shuffleQ(q), dom: domainOfTag(cid, q.domain), src: 'bank' }));
  return bank;
}
function lessonQuizFor(cid, dom) {
  const ids = dom ? certMap[cid][dom] || [] : Object.values(certMap[cid]).flat();
  return [...new Set(ids)].flatMap(id => (L[id].quiz || []).map(q => ({ ...shuffleQ(q), dom: dom || '', src: 'lesson' })));
}
function readiness(cid) {
  const ids = [...new Set(Object.values(certMap[cid]).flat())];
  const coverage = pct(ids.filter(isDone).length, ids.length);
  const exams = state.exams.filter(e => e.cert === cid).slice(-3);
  const qa = ids.flatMap(id => Object.entries(state.quiz).filter(([k]) => k.startsWith(id + '#')).map(([, v]) => v));
  const practice = exams.length ? exams.reduce((a, e) => a + e.score / e.total, 0) / exams.length : qa.length >= 5 ? qa.filter(q => q.correct).length / qa.length : null;
  return { coverage, practice, score: practice === null ? coverage * 0.5 : coverage * 0.4 + practice * 0.6 };
}
function renderCerts() {
  $('#view').innerHTML = `<h1 class="page-title">Certifications</h1><p class="page-sub">Four proctored Claude certifications (delivered via Pearson, Credly badge, valid 12 months; currently for Claude Partner Network members). Each lesson is tagged to the exam domains it prepares you for.</p>
  <div class="grid g2">${COURSE.certs.map(c => { const r = readiness(c.id); const n = certQuestions(c.id).length; return `<div class="card cert-mini" style="--c:${c.color}" data-href="#/cert/${c.id}">
    <div style="display:flex;justify-content:space-between;gap:12px"><div><div class="muted" style="font-size:12px">${c.id}</div><h3 style="margin:2px 0 6px;font-family:var(--serif)">${esc(c.name)}</h3><div class="muted" style="font-size:13.5px">${esc(c.audience)}</div></div>
    <div style="position:relative;flex-shrink:0">${ring(r.score, 70, 7, c.color)}<div style="position:absolute;inset:0;display:grid;place-items:center;font-weight:700">${Math.round(r.score * 100)}%</div></div></div>
    <div class="chips" style="margin-top:12px"><span class="chip">${esc(c.format)}</span><span class="chip">${n} practice questions</span><span class="chip">${c.domains.length} domains</span></div></div>`; }).join('')}</div>
  <div class="callout callout-note" style="margin-top:24px"><div class="callout-title">ℹ️ About readiness</div><div class="callout-body">Readiness blends lesson coverage for the exam's domains (40%) with your recent practice-exam or quiz accuracy (60%). Aim for 80%+ on full mock exams before booking. Always confirm the current official exam guide on Anthropic's Partner Academy — blueprints change (several update on Dec 7, 2026).</div></div>`;
}
function renderCert(cid) {
  const c = certById[cid]; const r = readiness(cid); const bank = certQuestions(cid);
  const hist = state.exams.filter(e => e.cert === cid).slice().reverse();
  $('#view').innerHTML = `<div class="crumbs"><a href="#/certs">Certifications</a> › ${c.id}</div>
  <h1 class="page-title" style="color:${c.color}">${esc(c.name)}</h1><p class="page-sub">${esc(c.audience)} · ${esc(c.format)}</p>
  <div class="grid g3">
    <div class="card stat"><b>${Math.round(r.score * 100)}%</b><span>readiness</span></div>
    <div class="card stat"><b>${Math.round(r.coverage * 100)}%</b><span>domain lessons completed</span></div>
    <div class="card stat"><b>${r.practice === null ? '—' : Math.round(r.practice * 100) + '%'}</b><span>recent practice accuracy</span></div>
  </div>
  <h2 class="section-h">Practice</h2>
  <div class="grid g3">
    <div class="card"><h4 style="margin-top:0">📝 Full mock exam</h4><p class="muted" style="font-size:14px">${Math.min(60, bank.length)} questions weighted by domain, timed (${Math.round((COURSE.exams[cid]?.minutes || 120) * Math.min(60, bank.length) / 60)} min). Answers revealed at the end.</p><button class="btn primary" data-href="#/exam/${cid}/full" ${bank.length ? '' : 'disabled'}>Start mock exam</button></div>
    <div class="card"><h4 style="margin-top:0">⚡ Quick 15</h4><p class="muted" style="font-size:14px">15 random questions, instant feedback after each one. Great for daily practice.</p><button class="btn" data-href="#/exam/${cid}/quick" ${bank.length ? '' : 'disabled'}>Start quick quiz</button></div>
    <div class="card"><h4 style="margin-top:0">🎯 Weak spots</h4><p class="muted" style="font-size:14px">Questions you previously missed in this cert's exams and lesson quizzes.</p><button class="btn" data-href="#/exam/${cid}/missed">Retry missed</button></div>
  </div>
  <h2 class="section-h">Domains</h2>
  <div class="card">${c.domains.map(d => { const ids = certMap[cid][d.key] || []; const dn = ids.filter(isDone).length; const nq = bank.filter(q => q.dom === d.key).length + lessonQuizFor(cid, d.key).length; return `
    <details style="border-bottom:1px solid var(--line);padding:10px 0"><summary class="dom-summary">
      <span><b>${cid === 'CCAR-F' ? 'D' + d.key + ' · ' : ''}${esc(d.name)}</b></span><span class="muted">${d.weight ? d.weight + '%' : ''}</span>
      <div class="bar"><div style="width:${pct(dn, ids.length) * 100}%;background:${c.color}"></div></div><span class="muted" style="font-size:13px">${dn}/${ids.length} lessons</span></summary>
      <div style="padding:10px 0 4px 10px">${ids.length ? ids.map(id => `<div style="padding:3px 0"><a href="#/lesson/${id}">${isDone(id) ? '✅' : '⬜️'} ${esc(L[id].title)}</a> <span class="muted" style="font-size:12px">${esc(moduleById[L[id].module].title)}</span></div>`).join('') : '<span class="muted">No lessons tagged yet.</span>'}
      ${nq ? `<button class="btn small" style="margin-top:8px" data-href="#/exam/${cid}/domain/${encodeURIComponent(d.key)}">Drill this domain (${nq} questions)</button>` : ''}</div></details>`; }).join('')}</div>
  <h2 class="section-h">Exam history</h2>
  ${hist.length ? `<div class="card">${hist.map(e => `<div class="dom-row" style="grid-template-columns:1fr 120px 80px"><span>${new Date(e.at).toLocaleString()} · ${esc(e.mode)}</span><span>${e.score}/${e.total}</span><b class="${e.score / e.total >= 0.72 ? 'pass' : 'fail'}">${Math.round(e.score / e.total * 100)}%</b></div>`).join('')}</div>` : '<p class="muted">No attempts yet.</p>'}`;
}

/* ---------------- Exam runner ---------------- */
let exam = null, examTimer = null;
function buildExam(cid, mode, dom) {
  const c = certById[cid]; let bank = certQuestions(cid); let qs = [];
  if (mode === 'full') {
    const N = Math.min(60, bank.length); const totalW = c.domains.reduce((a, d) => a + (d.weight || 1), 0);
    c.domains.forEach(d => { const pool = shuffle(bank.filter(q => q.dom === d.key)); qs.push(...pool.slice(0, Math.round(N * (d.weight || 1) / totalW))); });
    const rest = shuffle(bank.filter(q => !qs.includes(q))); while (qs.length < N && rest.length) qs.push(rest.pop());
    qs = shuffle(qs).slice(0, N);
  } else if (mode === 'quick') qs = shuffle(bank).slice(0, 15);
  else if (mode === 'domain') qs = shuffle([...bank.filter(q => q.dom === dom), ...lessonQuizFor(cid, dom)]).slice(0, 25);
  else if (mode === 'missed') {
    const missedIds = new Set(state.exams.filter(e => e.cert === cid).flatMap(e => e.missed || []));
    const lq = lessonQuizFor(cid).filter(q => state.quiz[q.id] && !state.quiz[q.id].correct);
    qs = shuffle([...bank.filter(q => missedIds.has(q.id)), ...lq]).slice(0, 30);
  }
  const timed = mode === 'full';
  return { cid, mode, dom, qs, answers: {}, flags: {}, cur: 0, submitted: false, timed, instant: !timed,
    endsAt: timed ? Date.now() + (COURSE.exams[cid]?.minutes || 120) * qs.length / 60 * 60000 : null, startedAt: Date.now() };
}
function renderExam(cid, mode, dom) {
  if (!certById[cid]) { $('#view').innerHTML = notFound(); return; }
  dom = dom && decodeURIComponent(dom);
  if (!exam || exam.cid !== cid || exam.mode !== mode || exam.dom !== dom || exam.done) exam = buildExam(cid, mode, dom);
  if (!exam.qs.length) { $('#view').innerHTML = `<div class="empty"><div class="e">🎯</div>No questions available for this selection yet. <a href="#/cert/${cid}">Back</a></div>`; exam = null; return; }
  drawExam();
  if (exam.timed && !exam.submitted && !examTimer) examTimer = setInterval(() => { const t = $('#timer'); if (!t) return; const left = exam.endsAt - Date.now(); if (left <= 0) { submitExam(); return; } t.textContent = fmtTime(left); }, 1000);
}
const fmtTime = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function drawExam() {
  const e = exam; const c = certById[e.cid]; const q = e.qs[e.cur]; const bank = COURSE.exams[e.cid];
  const scn = q.scenario && bank && (bank.scenarios || []).find(s => s.id === q.scenario);
  const picked = e.answers[e.cur]; const show = e.submitted || (e.instant && picked !== undefined);
  const dname = (c.domains.find(d => d.key === q.dom) || {}).name || q.domain || '';
  $('#view').innerHTML = `<div class="crumbs"><a href="#/cert/${e.cid}">${e.cid}</a> › ${{ full: 'Mock exam', quick: 'Quick 15', domain: 'Domain drill', missed: 'Weak spots' }[e.mode]}${e.submitted ? ' › Review' : ''}</div>
  ${e.submitted ? resultsHtml() : ''}
  <div class="exam-layout"><div class="card">
    <div class="muted" style="font-size:13px;margin-bottom:10px">Question ${e.cur + 1} of ${e.qs.length}${show && dname ? ' · ' + esc(dname) : ''}${q.src === 'lesson' && show ? ` · from lesson <a href="#/lesson/${q.lesson}">${esc(L[q.lesson].title)}</a>` : ''}</div>
    ${scn ? `<div class="exam-scn"><b>Scenario: ${esc(scn.title)}</b><br>${inlineMd(scn.description)}</div>` : ''}
    <div class="exam-q">${inlineMd(q.q)}</div>
    <div style="margin-top:14px">${q.options.map((o, j) => `<button class="quiz-opt ${show ? (j === q.answer ? 'correct' : j === picked ? 'wrong' : '') : (picked === j ? 'sel' : '')}" data-j="${j}" ${show ? 'disabled' : ''} style="${!show && picked === j ? 'border-color:var(--accent);background:var(--accent-soft)' : ''}"><b>${'ABCD'[j]}.</b> ${inlineMd(o)}</button>`).join('')}</div>
    ${show ? `<div class="quiz-exp"><b>${picked === q.answer ? '✓ Correct.' : picked === undefined ? 'Unanswered.' : '✗ Incorrect.'}</b> ${inlineMd(q.explain || '')}</div>` : ''}
    <div style="display:flex;justify-content:space-between;margin-top:18px"><button class="btn" id="ex-prev" ${e.cur ? '' : 'disabled'}>← Previous</button>
      ${e.submitted ? '' : `<button class="btn ghost" id="ex-flag">${e.flags[e.cur] ? '🚩 Flagged' : '⚑ Flag for review'}</button>`}
      <button class="btn ${e.cur === e.qs.length - 1 ? '' : 'primary'}" id="ex-next" ${e.cur === e.qs.length - 1 ? 'disabled' : ''}>Next →</button></div>
  </div>
  <div><div class="card" style="position:sticky;top:20px">
    ${e.timed && !e.submitted ? `<div class="muted" style="font-size:12px">Time remaining</div><div class="timer" id="timer">${fmtTime(e.endsAt - Date.now())}</div><hr style="border:0;border-top:1px solid var(--line)">` : ''}
    <div class="muted" style="font-size:12px;margin-bottom:8px">${Object.keys(e.answers).length}/${e.qs.length} answered</div>
    <div class="qgrid">${e.qs.map((qq, i) => { let cls = i === e.cur ? 'cur ' : ''; if (e.submitted || (e.instant && e.answers[i] !== undefined)) cls += e.answers[i] === qq.answer ? 'r-ok' : 'r-bad'; else if (e.answers[i] !== undefined) cls += 'ans'; if (e.flags[i]) cls += ' flag'; return `<button class="${cls}" data-go="${i}">${i + 1}</button>`; }).join('')}</div>
    ${e.submitted ? `<button class="btn primary" style="width:100%;margin-top:14px" id="ex-again">New attempt</button>` : `<button class="btn primary" style="width:100%;margin-top:14px" id="ex-submit">${e.instant ? 'Finish' : 'Submit exam'}</button>`}
  </div></div></div>`;
  $$('.quiz-opt[data-j]').forEach(b => b.onclick = () => { e.answers[e.cur] = +b.dataset.j; drawExam(); });
  $('#ex-prev').onclick = () => { e.cur--; drawExam(); };
  $('#ex-next').onclick = () => { e.cur++; drawExam(); };
  if ($('#ex-flag')) $('#ex-flag').onclick = () => { e.flags[e.cur] = !e.flags[e.cur]; drawExam(); };
  $$('[data-go]').forEach(b => b.onclick = () => { e.cur = +b.dataset.go; drawExam(); });
  if ($('#ex-submit')) $('#ex-submit').onclick = () => { const un = e.qs.length - Object.keys(e.answers).length; if (un && !e.instant && !confirm(`${un} unanswered question(s). Submit anyway?`)) return; submitExam(); };
  if ($('#ex-again')) $('#ex-again').onclick = () => { exam = null; route(); };
}
function submitExam() {
  const e = exam; if (e.submitted) return;
  e.submitted = true; clearInterval(examTimer); examTimer = null;
  let score = 0; const byDomain = {}; const missed = [];
  e.qs.forEach((q, i) => { const ok = e.answers[i] === q.answer; if (ok) score++; else if (q.src === 'bank') missed.push(q.id);
    const d = byDomain[q.dom || '?'] = byDomain[q.dom || '?'] || { ok: 0, n: 0 }; d.n++; if (ok) d.ok++;
    if (q.src === 'lesson' && e.answers[i] !== undefined) state.quiz[q.id] = { correct: ok, picked: e.answers[i], at: Date.now() }; });
  e.result = { score, total: e.qs.length, byDomain };
  state.exams.push({ cert: e.cid, mode: e.mode, at: Date.now(), score, total: e.qs.length, byDomain, missed, minutes: Math.round((Date.now() - e.startedAt) / 60000) });
  bumpActivity(Math.max(1, Math.round((Date.now() - e.startedAt) / 60000)));
  save(); e.cur = 0; drawExam(); $('#main').scrollTop = 0;
}
function resultsHtml() {
  const e = exam, r = e.result, c = certById[e.cid]; const p = r.score / r.total;
  return `<div class="card" style="margin-bottom:20px;display:grid;grid-template-columns:220px 1fr;gap:30px;align-items:center">
    <div style="text-align:center"><div class="score-big ${p >= 0.72 ? 'pass' : 'fail'}">${Math.round(p * 100)}%</div><div>${r.score} / ${r.total} correct</div><div class="muted" style="font-size:13px;margin-top:4px">${p >= 0.8 ? 'Exam-ready on this set 🎉' : p >= 0.72 ? 'Around the passing line — keep practicing' : 'Below the ~72% mark — review weak domains'}</div></div>
    <div>${Object.entries(r.byDomain).map(([k, v]) => { const d = c.domains.find(x => x.key === k); return `<div class="dom-row"><span>${esc(d ? d.name : k)}</span><div class="bar"><div style="width:${v.ok / v.n * 100}%;background:${v.ok / v.n >= .72 ? 'var(--ok)' : 'var(--bad)'}"></div></div><span>${v.ok}/${v.n}</span></div>`; }).join('')}</div></div>`;
}

/* ---------------- Settings ---------------- */
function renderSettings() {
  const s = state.settings; const words = Object.values(L).reduce((a, l) => a + (l.text ? l.text.split(' ').length : 0), 0);
  $('#view').innerHTML = `<h1 class="page-title">Settings</h1><p class="page-sub">Your progress is stored locally on this Mac.</p>
  <div class="card">
    <div class="setting-row"><div><b>Appearance</b><div class="muted" style="font-size:13px">Follow macOS or force a theme.</div></div><div class="seg">${['auto', 'light', 'dark'].map(t => `<button data-theme="${t}" class="${s.theme === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
    <div class="setting-row"><div><b>Lesson text size</b></div><div class="seg"><button data-fs="-1">A−</button><button>${s.fs}px</button><button data-fs="1">A+</button></div></div>
    <div class="setting-row"><div><b>Back up progress</b><div class="muted" style="font-size:13px">Export everything (progress, highlights, notes, flashcard schedule, exam history) to a JSON file.</div></div><div style="display:flex;gap:8px"><button class="btn" id="exp">Export…</button><button class="btn" id="imp">Import…</button></div></div>
    <div class="setting-row"><div><b>Reset progress</b><div class="muted" style="font-size:13px">Clears completion, quizzes, flashcard schedule and exam history. Highlights & notes are kept.</div></div><button class="btn" id="reset" style="color:var(--bad)">Reset…</button></div>
  </div>
  <h2 class="section-h">About this course</h2>
  <div class="card grid g4"><div class="stat"><b>${available().length}</b><span>lessons</span></div><div class="stat"><b>${Math.round(words / 1000)}k</b><span>words</span></div><div class="stat"><b>${COURSE.flashcards.length}</b><span>flashcards</span></div><div class="stat"><b>${Object.values(COURSE.exams).reduce((a, b) => a + b.questions.length, 0)}</b><span>exam questions</span></div></div>
  <p class="muted" style="font-size:13px;margin-top:14px">Content built ${new Date(COURSE.builtAt).toLocaleString()}. Claude evolves quickly — verify flags, prices and limits against the official docs (code.claude.com/docs, platform.claude.com/docs) and exam guides on Anthropic's Partner Academy.<br>Shortcuts: ⌘K search · ←/→ previous/next lesson · M mark complete · space/1-4 in flashcards.</p>
  <input type="file" id="imp-file" accept="application/json" class="hidden">`;
  $$('[data-theme]', $('#view')).forEach(b => b.onclick = () => { s.theme = b.dataset.theme; save(); applySettings(); renderSettings(); });
  $$('[data-fs]', $('#view')).forEach(b => b.onclick = () => { s.fs = Math.max(14, Math.min(22, s.fs + +b.dataset.fs)); save(); applySettings(); renderSettings(); });
  $('#exp').onclick = () => exportFile(`claude-mastery-backup-${today()}.json`, JSON.stringify(state, null, 1));
  $('#imp').onclick = () => { if (!bridge('import')) $('#imp-file').click(); };
  $('#imp-file').onchange = ev => { const f = ev.target.files[0]; if (f) f.text().then(window.__importState); };
  $('#reset').onclick = () => { if (confirm('Reset all progress? This cannot be undone (export a backup first).')) { Object.assign(state, { completed: {}, quiz: {}, cards: {}, exams: [], activity: {}, scroll: {}, visited: {}, lastLesson: null }); save(); renderOutline(); toast('Progress reset'); } };
}

/* ---------------- Search palette ---------------- */
const searchIndex = order.map(id => ({ id, title: L[id].title, tl: L[id].title.toLowerCase(), text: L[id].text || '', lt: (L[id].text || '').toLowerCase(), mod: moduleById[L[id].module].title }));
let palSel = 0, palItems = [];
function openPalette() { $('#palette').classList.remove('hidden'); const i = $('#palette-input'); i.value = ''; i.focus(); runSearch(''); }
function closePalette() { $('#palette').classList.add('hidden'); }
function runSearch(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(t => t.length > 1);
  if (!terms.length) {
    palItems = [...Object.keys(state.visited).sort((a, b) => state.visited[b] - state.visited[a]).slice(0, 6).filter(id => L[id]).map(id => ({ kind: 'Recent', title: L[id].title, sub: moduleById[L[id].module].title, href: `#/lesson/${id}` })),
      { kind: 'Go to', title: 'Dashboard', href: '#/' }, { kind: 'Go to', title: 'Flashcards', href: '#/review' }, { kind: 'Go to', title: 'Certifications', href: '#/certs' }, { kind: 'Go to', title: 'Highlights & notes', href: '#/highlights' }];
  } else {
    const res = [];
    for (const s of searchIndex) {
      let score = 0, first = -1, ok = true;
      for (const t of terms) {
        const inTitle = s.tl.includes(t); let c = 0, i = -1;
        while ((i = s.lt.indexOf(t, i + 1)) !== -1 && c < 30) { if (first < 0) first = i; c++; }
        if (!inTitle && !c) { ok = false; break; }
        score += (inTitle ? 40 : 0) + c;
      }
      if (ok) res.push({ kind: 'Lesson', title: s.title, sub: snippet(s.text, first, terms), score, href: `#/lesson/${s.id}?q=${encodeURIComponent(terms[0])}` });
    }
    for (const h of state.highlights) { const tx = (h.text + ' ' + (h.note || '')).toLowerCase(); if (terms.every(t => tx.includes(t)) && L[h.lesson]) res.push({ kind: 'Highlight', title: '“' + h.text.slice(0, 90) + '”', sub: L[h.lesson].title, score: 50, href: `#/lesson/${h.lesson}?hl=${h.id}` }); }
    for (const m of Object.values(moduleById)) if (terms.every(t => m.title.toLowerCase().includes(t))) res.push({ kind: 'Module', title: m.icon + ' ' + m.title, sub: m.track.title, score: 100, href: `#/module/${m.id}` });
    palItems = res.sort((a, b) => b.score - a.score).slice(0, 30);
  }
  palSel = 0; drawPalette(terms);
}
function snippet(text, i, terms) {
  if (i < 0) return '';
  let s = text.slice(Math.max(0, i - 70), i + 130); s = esc(s);
  terms.forEach(t => { s = s.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<b>${m}</b>`); });
  return '…' + s + '…';
}
function drawPalette() {
  $('#palette-results').innerHTML = palItems.length ? palItems.map((r, i) => `<div class="pr ${i === palSel ? 'sel' : ''}" data-i="${i}"><div class="k">${r.kind}</div><div class="t">${esc(r.title)}</div>${r.sub ? `<div class="s">${r.kind === 'Lesson' ? r.sub : esc(r.sub)}</div>` : ''}</div>`).join('') : `<div class="empty" style="padding:30px">No results</div>`;
  $$('.pr').forEach(el => el.onclick = () => { location.hash = palItems[+el.dataset.i].href; closePalette(); });
  const sel = $('.pr.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' });
}
$('#palette-input').addEventListener('input', e => runSearch(e.target.value));
$('#palette-input').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { palSel = Math.min(palItems.length - 1, palSel + 1); drawPalette(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); drawPalette(); e.preventDefault(); }
  else if (e.key === 'Enter' && palItems[palSel]) { location.hash = palItems[palSel].href; closePalette(); }
  else if (e.key === 'Escape') closePalette();
});
$('#palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') closePalette(); });
$('#search-trigger').onclick = openPalette;
$('#topbar-search').onclick = openPalette;
// Mobile navigation drawer
function closeNav() { $('#app').classList.remove('nav-open'); }
$('#menu-btn').onclick = () => $('#app').classList.toggle('nav-open');
$('#scrim').onclick = closeNav;
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.target.matches('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (current.view === 'lesson') {
    const i = order.indexOf(current.lesson);
    if (e.key === 'ArrowRight' && order[i + 1]) location.hash = '#/lesson/' + order[i + 1];
    else if (e.key === 'ArrowLeft' && order[i - 1]) location.hash = '#/lesson/' + order[i - 1];
    else if (e.key.toLowerCase() === 'm') $('#btn-complete') && $('#btn-complete').click();
  }
});
window.__navigate = h => { location.hash = h; };
window.__openSearch = openPalette;

/* ---------------- Activity tracking ---------------- */
setInterval(() => { if (document.hasFocus() && !document.hidden && current.view === 'lesson') bumpActivity(1); }, 60000);
window.addEventListener('beforeunload', () => { if (current.lesson) state.scroll[current.lesson] = $('#main').scrollTop; const json = JSON.stringify(state); if (!bridge('save', { json })) localStorage.setItem('claude-mastery', json); });

/* ---------------- Boot ---------------- */
loadState();
applySettings();
route();
})();
