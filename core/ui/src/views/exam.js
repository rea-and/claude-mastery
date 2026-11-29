import { $, $$, esc, inlineMd, shuffle, notFound } from '../dom.js';
import { COURSE, L, certById } from '../course.js';
import { state, save, bumpActivity } from '../state.js';
import { onLeave, route } from '../router.js';
import { certQuestions, lessonQuizFor, mockSize, mockMinutes } from './certs.js';

let exam = null, timer = null;
onLeave(() => { if (timer) { clearInterval(timer); timer = null; } });
const MODE_LABEL = { full: 'Mock exam', quick: 'Quick 15', domain: 'Domain drill', missed: 'Weak spots' };
const fmtTime = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function buildExam(cid, mode, dom) {
  const c = certById[cid]; const bank = certQuestions(cid); let qs = [];
  if (mode === 'full') {
    const N = mockSize(cid); const totalW = c.domains.reduce((a, d) => a + (d.weight || 1), 0);
    c.domains.forEach(d => qs.push(...shuffle(bank.filter(q => q.dom === d.key)).slice(0, Math.round(N * (d.weight || 1) / totalW))));
    const rest = shuffle(bank.filter(q => !qs.includes(q)));
    while (qs.length < N && rest.length) qs.push(rest.pop());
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
    endsAt: timed ? Date.now() + mockMinutes(cid) * 60000 : null, startedAt: Date.now() };
}

export function renderExam([cid, mode, dom]) {
  if (!certById[cid] || !MODE_LABEL[mode]) { $('#view').innerHTML = notFound(); return; }
  if (!exam || exam.cid !== cid || exam.mode !== mode || exam.dom !== dom) exam = buildExam(cid, mode, dom);
  if (!exam.qs.length) { $('#view').innerHTML = `<div class="empty"><div class="e">🎯</div>No questions available for this selection yet. <a href="#/cert/${cid}">Back</a></div>`; exam = null; return; }
  draw();
  if (exam.timed && !exam.submitted && !timer) timer = setInterval(() => {
    const t = $('#timer'); if (!t) return;
    const left = exam.endsAt - Date.now();
    if (left <= 0) submit(); else t.textContent = fmtTime(left);
  }, 1000);
}

function draw() {
  const e = exam, c = certById[e.cid], q = e.qs[e.cur], bank = COURSE.exams[e.cid];
  const scn = q.scenario && bank && (bank.scenarios || []).find(s => s.id === q.scenario);
  const picked = e.answers[e.cur]; const show = e.submitted || (e.instant && picked !== undefined);
  const dname = (c.domains.find(d => d.key === q.dom) || {}).name || q.domain || '';
  const optCls = j => (show ? (j === q.answer ? 'correct' : j === picked ? 'wrong' : '') : picked === j ? 'sel' : '');
  $('#view').innerHTML = `<div class="crumbs"><a href="#/cert/${e.cid}">${e.cid}</a> › ${MODE_LABEL[e.mode]}${e.submitted ? ' › Review' : ''}</div>
  ${e.submitted ? resultsHtml() : ''}
  <div class="exam-layout"><div class="card">
    <div class="muted small exam-meta">Question ${e.cur + 1} of ${e.qs.length}${show && dname ? ' · ' + esc(dname) : ''}${q.src === 'lesson' && show ? ` · from lesson <a href="#/lesson/${q.lesson}">${esc(L[q.lesson].title)}</a>` : ''}</div>
    ${scn ? `<div class="exam-scn"><b>Scenario: ${esc(scn.title)}</b><br>${inlineMd(scn.description)}</div>` : ''}
    <div class="exam-q">${inlineMd(q.q)}</div>
    <div class="exam-opts" role="group" aria-label="Answer options">${q.options.map((o, j) => `<button class="quiz-opt ${optCls(j)}" data-j="${j}" ${show ? 'disabled' : ''} aria-pressed="${picked === j}"><b>${'ABCD'[j]}.</b> ${inlineMd(o)}</button>`).join('')}</div>
    ${show ? `<div class="quiz-exp" aria-live="polite"><b>${picked === q.answer ? '✓ Correct.' : picked === undefined ? 'Unanswered.' : '✗ Incorrect.'}</b> ${inlineMd(q.explain || '')}</div>` : ''}
    <div class="exam-nav"><button class="btn" id="ex-prev" ${e.cur ? '' : 'disabled'}>← Previous</button>
      ${e.submitted ? '' : `<button class="btn ghost" id="ex-flag" aria-pressed="${!!e.flags[e.cur]}">${e.flags[e.cur] ? '🚩 Flagged' : '⚑ Flag for review'}</button>`}
      <button class="btn ${e.cur === e.qs.length - 1 ? '' : 'primary'}" id="ex-next" ${e.cur === e.qs.length - 1 ? 'disabled' : ''}>Next →</button></div>
  </div>
  <div><div class="card exam-side">
    ${e.timed && !e.submitted ? `<div class="muted tiny">Time remaining</div><div class="timer" id="timer" role="timer">${fmtTime(e.endsAt - Date.now())}</div><hr class="sep">` : ''}
    <div class="muted tiny mb">${Object.keys(e.answers).length}/${e.qs.length} answered</div>
    <div class="qgrid">${e.qs.map((qq, i) => {
      let cls = i === e.cur ? 'cur ' : '';
      if (e.submitted || (e.instant && e.answers[i] !== undefined)) cls += e.answers[i] === qq.answer ? 'r-ok' : 'r-bad';
      else if (e.answers[i] !== undefined) cls += 'ans';
      if (e.flags[i]) cls += ' flag';
      return `<button class="${cls}" data-go="${i}" aria-label="Question ${i + 1}">${i + 1}</button>`;
    }).join('')}</div>
    ${e.submitted ? '<button class="btn primary block mt" id="ex-again">New attempt</button>' : `<button class="btn primary block mt" id="ex-submit">${e.instant ? 'Finish' : 'Submit exam'}</button>`}
  </div></div></div>`;
  $$('.quiz-opt[data-j]').forEach(b => { b.onclick = () => { e.answers[e.cur] = +b.dataset.j; draw(); }; });
  $('#ex-prev').onclick = () => { e.cur--; draw(); };
  $('#ex-next').onclick = () => { e.cur++; draw(); };
  if ($('#ex-flag')) $('#ex-flag').onclick = () => { e.flags[e.cur] = !e.flags[e.cur]; draw(); };
  $$('[data-go]').forEach(b => { b.onclick = () => { e.cur = +b.dataset.go; draw(); }; });
  if ($('#ex-submit')) $('#ex-submit').onclick = () => {
    const un = e.qs.length - Object.keys(e.answers).length;
    if (un && !e.instant && !confirm(`${un} unanswered question(s). Submit anyway?`)) return;
    submit();
  };
  if ($('#ex-again')) $('#ex-again').onclick = () => { exam = null; route(); };
}

function submit() {
  const e = exam; if (e.submitted) return;
  e.submitted = true; clearInterval(timer); timer = null;
  let score = 0; const byDomain = {}, missed = [];
  e.qs.forEach((q, i) => {
    const ok = e.answers[i] === q.answer; if (ok) score++; else if (q.src === 'bank') missed.push(q.id);
    const d = byDomain[q.dom || '?'] = byDomain[q.dom || '?'] || { ok: 0, n: 0 }; d.n++; if (ok) d.ok++;
    if (q.src === 'lesson' && e.answers[i] !== undefined) state.quiz[q.id] = { correct: ok, picked: e.answers[i], at: Date.now() };
  });
  const minutes = Math.round((Date.now() - e.startedAt) / 60000);
  e.result = { score, total: e.qs.length, byDomain };
  state.exams.push({ cert: e.cid, mode: e.mode, at: Date.now(), score, total: e.qs.length, byDomain, missed, minutes });
  bumpActivity(Math.max(1, minutes));
  save(); e.cur = 0; draw(); $('#main').scrollTop = 0;
}

function resultsHtml() {
  const e = exam, r = e.result, c = certById[e.cid]; const p = r.score / r.total;
  return `<div class="card result-card">
    <div class="center"><div class="score-big ${p >= 0.72 ? 'pass' : 'fail'}">${Math.round(p * 100)}%</div><div>${r.score} / ${r.total} correct</div>
      <div class="muted small">${p >= 0.8 ? 'Exam-ready on this set 🎉' : p >= 0.72 ? 'Around the passing line, keep practicing' : 'Below the ~72% mark: review weak domains'}</div></div>
    <div>${Object.entries(r.byDomain).map(([k, v]) => { const d = c.domains.find(x => x.key === k); return `<div class="dom-row"><span>${esc(d ? d.name : k)}</span><div class="bar"><div style="width:${v.ok / v.n * 100}%;--c:${v.ok / v.n >= 0.72 ? 'var(--ok)' : 'var(--bad)'}"></div></div><span>${v.ok}/${v.n}</span></div>`; }).join('')}</div>
  </div>`;
}
