// Sidebar: course outline with progress, plus the mobile navigation drawer.
import { $, $$, esc, ring, pct } from './dom.js';
import { COURSE, L, order, trackLessons } from './course.js';
import { isDone, moduleProgress, dueCards } from './state.js';
import { current } from './router.js';

export function renderOutline() {
  const open = new Set($$('#outline details[open]').map(d => d.dataset.m));
  const cur = current.lesson ? L[current.lesson].module : null;
  $('#outline').innerHTML = COURSE.syllabus.tracks.map(t => {
    const ids = trackLessons(t);
    return `<div class="ol-track"><div class="ol-track-title"><span class="dot-c" style="--c:${t.color}">●</span><span class="grow">${esc(t.title)}</span><span>${ids.filter(isDone).length}/${ids.length}</span></div>
    ${t.modules.map(m => `<details class="ol-module" data-m="${m.id}" ${open.has(m.id) || m.id === cur ? 'open' : ''}>
      <summary>${ring(moduleProgress(m))}<span class="mname">${esc(m.title)}</span></summary>
      <div class="ol-lessons">${m.lessons.map(l => `<a class="ol-lesson ${isDone(l.id) ? 'done' : ''} ${L[l.id].missing ? 'missing' : ''} ${current.lesson === l.id ? 'active' : ''}" href="#/lesson/${l.id}"${current.lesson === l.id ? ' aria-current="page"' : ''}><span class="dot" aria-hidden="true">${isDone(l.id) ? '✓' : ''}</span><span>${esc(L[l.id].title)}</span></a>`).join('')}</div>
    </details>`).join('')}</div>`;
  }).join('');
  const done = order.filter(isDone).length;
  $('#brand-sub').textContent = `${done}/${order.length} lessons · ${Math.round(pct(done, order.length) * 100)}%`;
  const due = dueCards().length;
  $('#due-badge').textContent = due ? String(due) : '';
}

export const closeNav = () => $('#app').classList.remove('nav-open');
export function initNav() {
  $('#menu-btn').onclick = () => $('#app').classList.toggle('nav-open');
  $('#scrim').onclick = closeNav;
}
