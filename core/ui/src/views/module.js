import { $, esc, notFound } from '../dom.js';
import { L, moduleById } from '../course.js';
import { isDone } from '../state.js';
import { certChip } from './certs.js';

export function renderModule([mid]) {
  const m = moduleById[mid]; if (!m) { $('#view').innerHTML = notFound(); return; }
  const t = m.track; const idx = t.modules.findIndex(x => x.id === mid);
  const prev = t.modules[idx - 1], next = t.modules[idx + 1];
  $('#view').innerHTML = `<div class="crumbs"><span class="dot-c" style="--c:${t.color}">●</span> ${esc(t.title)}</div>
  <h1 class="page-title">${m.icon} ${esc(m.title)}</h1><p class="page-sub">${esc(t.description)}</p>
  <div class="grid">${m.lessons.map((l, i) => { const x = L[l.id]; return `
    <div class="card module-card lesson-row" data-href="#/lesson/${l.id}">
      <div class="lesson-num ${isDone(l.id) ? 'done' : ''}">${isDone(l.id) ? '✓' : i + 1}</div>
      <div><h4>${esc(x.title)}</h4><div class="muted lesson-row-sum">${esc(x.summary || x.covers)}</div><div class="chips">${(x.certs || []).map(certChip).join('')}</div></div>
      <div class="muted lesson-row-min">${x.missing ? 'in progress' : x.minutes + ' min'}</div>
    </div>`; }).join('')}</div>
  <div class="pn">${prev ? `<a href="#/module/${prev.id}"><small>← Previous module</small>${esc(prev.title)}</a>` : '<span></span>'}
  ${next ? `<a class="next" href="#/module/${next.id}"><small>Next module →</small>${esc(next.title)}</a>` : ''}</div>`;
}
