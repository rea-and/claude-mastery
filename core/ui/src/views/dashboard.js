import { $, esc, ring, ringLabel, pct, today, DAY } from '../dom.js';
import { COURSE, L, order, moduleById, trackLessons } from '../course.js';
import { state, isDone, moduleProgress, streak, nextLesson, dueCards } from '../state.js';
import { readiness } from './certs.js';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const bar = (p, color) => `<div class="bar"><div style="width:${p * 100}%;--c:${color}"></div></div>`;

function heatmap() {
  const weeks = 18, cells = []; const end = new Date();
  const start = new Date(end.getTime() - (weeks * 7 - 1 + end.getDay()) * DAY);
  for (let d = new Date(start); d <= end; d = new Date(d.getTime() + DAY)) {
    const v = state.activity[today(d)] || 0;
    const l = v === 0 ? '' : v < 10 ? 'l1' : v < 30 ? 'l2' : v < 60 ? 'l3' : 'l4';
    cells.push(`<i class="${l}" title="${today(d)}: ${Math.round(v)} min"></i>`);
  }
  return `<div class="heat" role="img" aria-label="Study activity over the last ${weeks} weeks">${cells.join('')}</div>`;
}

export function renderDashboard() {
  const done = order.filter(isDone).length, total = order.length;
  const nx = nextLesson(), nxL = nx && L[nx];
  const minutesLeft = order.filter(id => !isDone(id)).reduce((a, id) => a + (L[id].minutes || 0), 0);
  const quizVals = Object.values(state.quiz);
  const acc = quizVals.length ? quizVals.filter(q => q.correct).length / quizVals.length : null;
  $('#view').innerHTML = `
  <h1 class="page-title">${greeting()}</h1>
  <p class="page-sub">Your path to mastering Claude Code, the Claude apps, platform architecture and every Claude certification.</p>
  <div class="hero">
    <div class="card continue-card">
      ${nxL ? `<div class="kicker">${done ? 'Continue learning' : 'Start here'} · ${esc(moduleById[nxL.module].title)}</div>
      <h2>${esc(nxL.title)}</h2><div class="continue-sum">${esc(nxL.summary || '')}</div>
      <button class="btn" data-href="#/lesson/${nx}">${done ? 'Continue' : 'Begin'} → <span class="dim">${nxL.minutes} min</span></button>`
      : `<div class="kicker">All done</div><h2>You completed every lesson 🎉</h2><button class="btn" data-href="#/certs">Take a practice exam →</button>`}
    </div>
    <div class="card big-ring">
      ${ringLabel(pct(done, total), 120, 10, 'var(--accent)', `${Math.round(pct(done, total) * 100)}%`, 'ring-xl')}
      <div class="grid stats-col">
        <div class="stat"><b>${done}<span class="stat-of"> / ${total}</span></b><span>lessons completed</span></div>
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
  <div class="card">${COURSE.syllabus.tracks.map(t => {
    const ids = trackLessons(t); const p = pct(ids.filter(isDone).length, ids.length);
    return `<div class="track-row" data-href="#/module/${t.modules[0].id}" style="--c:${t.color}">
      <div><b class="dot-c">●</b> <b>${esc(t.title)}</b><div class="muted track-desc">${esc(t.description)}</div></div>
      ${bar(p, t.color)}<div class="muted right">${Math.round(p * 100)}%</div></div>`;
  }).join('')}</div>
  <h2 class="section-h">Certification readiness</h2>
  <div class="grid g4">${COURSE.certs.map(c => { const r = readiness(c.id); return `
    <div class="card cert-mini" style="--c:${c.color}" data-href="#/cert/${c.id}">
      <div class="muted cert-code">${c.id}</div><h4>${esc(c.short)}</h4>
      <div class="cert-mini-row">${ring(r.score, 46, 5, c.color)}<div class="small"><b class="big-num">${Math.round(r.score * 100)}%</b><br><span class="muted">coverage ${Math.round(r.coverage * 100)}%</span></div></div>
    </div>`; }).join('')}</div>
  <h2 class="section-h">Activity: last 18 weeks</h2>
  <div class="card">${heatmap()}</div>
  <h2 class="section-h">All modules</h2>
  <div class="grid g3">${Object.values(moduleById).map(m => `
    <div class="card module-card" data-href="#/module/${m.id}">
      <div class="spread"><span class="icon">${m.icon}</span>${ring(moduleProgress(m), 30, 3.5, m.track.color)}</div>
      <h4>${esc(m.title)}</h4><div class="muted small">${esc(m.track.title)} · ${m.lessons.length} lessons</div>
    </div>`).join('')}</div>`;
}
