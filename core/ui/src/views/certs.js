import { $, esc, ring, ringLabel, pct, notFound } from '../dom.js';
import { COURSE, L, moduleById, certById, certMap, domainOfTag, shuffleQ } from '../course.js';
import { state, isDone } from '../state.js';

export function certChip(tag) {
  const [c, d] = String(tag).split(':'); const cert = certById[c]; if (!cert) return '';
  const dom = cert.domains.find(x => x.key === domainOfTag(c, d));
  return `<a class="chip cert-chip" style="--c:${cert.color}" href="#/cert/${c}" title="${esc(cert.name)}: ${esc(dom ? dom.name : d)}">${esc(c)} · ${esc(d)}</a>`;
}

/** Exam-bank questions (options shuffled deterministically), with their domain key. */
export const certQuestions = cid => ((COURSE.exams[cid] && COURSE.exams[cid].questions) || [])
  .map(q => ({ ...shuffleQ(q), dom: domainOfTag(cid, q.domain), src: 'bank' }));

/** Lesson quiz questions from lessons tagged for a cert (optionally one domain). */
export function lessonQuizFor(cid, dom) {
  const ids = dom ? certMap[cid][dom] || [] : Object.values(certMap[cid]).flat();
  return [...new Set(ids)].flatMap(id => (L[id].quiz || []).map(q => ({ ...shuffleQ(q), lesson: id, dom: dom || '', src: 'lesson' })));
}

export function readiness(cid) {
  const ids = [...new Set(Object.values(certMap[cid]).flat())];
  const coverage = pct(ids.filter(isDone).length, ids.length);
  const exams = state.exams.filter(e => e.cert === cid).slice(-3);
  const qa = ids.flatMap(id => (L[id].quiz || []).map(q => state.quiz[q.id]).filter(Boolean));
  const practice = exams.length ? exams.reduce((a, e) => a + e.score / e.total, 0) / exams.length
    : qa.length >= 5 ? qa.filter(q => q.correct).length / qa.length : null;
  return { coverage, practice, score: practice === null ? coverage * 0.5 : coverage * 0.4 + practice * 0.6 };
}

/** Mock exams mirror the real exam's length and time (certs.json: examItems, examMinutes), capped by the bank size. */
const examItems = cid => certById[cid].examItems || 60;
export const mockSize = cid => Math.min(examItems(cid), certQuestions(cid).length);
export const mockMinutes = cid => Math.round((certById[cid].examMinutes || 120) * mockSize(cid) / examItems(cid));

export function renderCerts() {
  $('#view').innerHTML = `<h1 class="page-title">Certifications</h1><p class="page-sub">Four proctored Claude certifications (delivered via Pearson, Credly badge, valid 12 months; currently for Claude Partner Network members). Each lesson is tagged to the exam domains it prepares you for.</p>
  <div class="grid g2">${COURSE.certs.map(c => { const r = readiness(c.id); return `
    <div class="card cert-mini" style="--c:${c.color}" data-href="#/cert/${c.id}">
      <div class="spread gap"><div><div class="muted cert-code">${c.id}</div><h3 class="cert-name">${esc(c.name)}</h3><div class="muted small">${esc(c.audience)}</div></div>
      ${ringLabel(r.score, 70, 7, c.color, `${Math.round(r.score * 100)}%`, 'ring-md')}</div>
      <div class="chips mt"><span class="chip">${esc(c.format)}</span><span class="chip">${certQuestions(c.id).length} practice questions</span><span class="chip">${c.domains.length} domains</span></div>
    </div>`; }).join('')}</div>
  <div class="callout callout-note mt-lg"><div class="callout-title">ℹ️ About readiness</div><div class="callout-body">Readiness blends lesson coverage for the exam's domains (40%) with your recent practice-exam or quiz accuracy (60%). Aim for 80%+ on full mock exams before booking. Always confirm the current official exam guide on Anthropic's Partner Academy, because blueprints change (several update on Dec 7, 2026).</div></div>`;
}

export function renderCert([cid]) {
  const c = certById[cid]; if (!c) { $('#view').innerHTML = notFound(); return; }
  const r = readiness(cid); const bank = certQuestions(cid);
  const hist = state.exams.filter(e => e.cert === cid).slice().reverse();
  $('#view').innerHTML = `<div class="crumbs"><a href="#/certs">Certifications</a> › ${c.id}</div>
  <h1 class="page-title cert-title" style="--c:${c.color}">${esc(c.name)}</h1><p class="page-sub">${esc(c.audience)} · ${esc(c.format)}</p>
  <div class="grid g3">
    <div class="card stat"><b>${Math.round(r.score * 100)}%</b><span>readiness</span></div>
    <div class="card stat"><b>${Math.round(r.coverage * 100)}%</b><span>domain lessons completed</span></div>
    <div class="card stat"><b>${r.practice === null ? '—' : Math.round(r.practice * 100) + '%'}</b><span>recent practice accuracy</span></div>
  </div>
  <h2 class="section-h">Practice</h2>
  <div class="grid g3">
    <div class="card"><h4 class="card-h">📝 Full mock exam</h4><p class="muted small">${mockSize(cid)} questions weighted by domain, timed (${mockMinutes(cid)} min). Answers revealed at the end.</p><button class="btn primary" data-href="#/exam/${cid}/full" ${bank.length ? '' : 'disabled'}>Start mock exam</button></div>
    <div class="card"><h4 class="card-h">⚡ Quick 15</h4><p class="muted small">15 random questions, instant feedback after each one. Great for daily practice.</p><button class="btn" data-href="#/exam/${cid}/quick" ${bank.length ? '' : 'disabled'}>Start quick quiz</button></div>
    <div class="card"><h4 class="card-h">🎯 Weak spots</h4><p class="muted small">Questions you previously missed in this cert's exams and lesson quizzes.</p><button class="btn" data-href="#/exam/${cid}/missed">Retry missed</button></div>
  </div>
  <h2 class="section-h">Domains</h2>
  <div class="card">${c.domains.map(d => {
    const ids = certMap[cid][d.key] || []; const dn = ids.filter(isDone).length;
    const nq = bank.filter(q => q.dom === d.key).length + lessonQuizFor(cid, d.key).length;
    return `<details class="dom-details"><summary class="dom-summary">
      <span><b>${cid === 'CCAR-F' ? 'D' + d.key + ' · ' : ''}${esc(d.name)}</b></span><span class="muted">${d.weight ? d.weight + '%' : ''}</span>
      <div class="bar"><div style="width:${pct(dn, ids.length) * 100}%;--c:${c.color}"></div></div><span class="muted small">${dn}/${ids.length} lessons</span></summary>
      <div class="dom-body">${ids.length ? ids.map(id => `<div class="dom-lesson"><a href="#/lesson/${id}">${isDone(id) ? '✅' : '⬜️'} ${esc(L[id].title)}</a> <span class="muted tiny">${esc(moduleById[L[id].module].title)}</span></div>`).join('') : '<span class="muted">No lessons tagged yet.</span>'}
      ${nq ? `<button class="btn small mt" data-href="#/exam/${cid}/domain/${encodeURIComponent(d.key)}">Drill this domain (${nq} questions)</button>` : ''}</div></details>`;
  }).join('')}</div>
  <h2 class="section-h">Exam history</h2>
  ${hist.length ? `<div class="card">${hist.map(e => `<div class="dom-row hist-row"><span>${new Date(e.at).toLocaleString()} · ${esc(e.mode)}</span><span>${e.score}/${e.total}</span><b class="${e.score / e.total >= 0.72 ? 'pass' : 'fail'}">${Math.round(e.score / e.total * 100)}%</b></div>`).join('')}</div>` : '<p class="muted">No attempts yet.</p>'}`;
}
