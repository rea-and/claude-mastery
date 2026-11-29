// Flashcard review with a simple SM-2 style scheduler. Cards are keyed by content-derived ids (build.mjs).
import { $, $$, esc, inlineMd, shuffle, DAY } from '../dom.js';
import { COURSE, L, moduleById } from '../course.js';
import { state, save, deck, dueCards, bumpActivity } from '../state.js';
import { current } from '../router.js';
import { renderOutline } from '../outline.js';

let queue = null, flipped = false, scope = 'due';

export function nextInterval(card, g) {
  const s = state.cards[card.id] || { reps: 0, ease: 2.5, interval: 0 };
  if (g === 1) return Math.max(1, s.interval * 1.2);
  if (g === 2) return s.reps === 0 ? 1 : s.reps === 1 ? 3 : s.interval * s.ease;
  return s.reps === 0 ? 4 : s.interval * s.ease * 1.3;
}
const fmtIv = d => (d < 1 ? '<1d' : d < 30 ? Math.round(d) + 'd' : Math.round(d / 30) + 'mo');

export function renderReview() {
  const all = deck(), due = dueCards();
  const newCount = due.filter(c => !state.cards[c.id]).length;
  if (!queue) {
    const pool = scope === 'due' ? due : scope === 'all' ? all : COURSE.flashcards.filter(c => L[c.lesson] && L[c.lesson].module === scope);
    queue = shuffle(pool.slice()).slice(0, 40);
  }
  const card = queue[0];
  const modules = [...new Set(COURSE.flashcards.map(c => L[c.lesson].module))];
  $('#view').innerHTML = `<h1 class="page-title">Flashcards</h1>
  <p class="page-sub">Spaced repetition over cards from lessons you've completed. ${all.length} cards in your deck · ${due.length} due (${newCount} new).</p>
  <div class="filters"><button class="btn small ${scope === 'due' ? 'on' : ''}" data-s="due">Due now</button><button class="btn small ${scope === 'all' ? 'on' : ''}" data-s="all">Cram all completed</button>
    <select class="btn small" id="mod-scope" aria-label="Practice a module"><option value="">Practice a module…</option>${modules.map(m => `<option value="${m}" ${scope === m ? 'selected' : ''}>${esc(moduleById[m].title)}</option>`).join('')}</select></div>
  <div class="review-stage">${card ? `
    <div class="muted small center mb">${queue.length} left · from <a href="#/lesson/${card.lesson}">${esc(L[card.lesson].title)}</a></div>
    <div class="fc ${flipped ? 'flip' : ''}" id="rv" role="button" tabindex="0" aria-label="${flipped ? 'Card answer' : 'Show answer'}"><div class="fc-inner"><div class="fc-face fc-front">${inlineMd(card.front)}</div><div class="fc-face fc-back">${inlineMd(card.back)}</div></div></div>
    ${flipped ? `<div class="grade"><button class="g-again" data-g="0">Again<small>&lt;10 min</small></button><button data-g="1">Hard<small>${fmtIv(nextInterval(card, 1))}</small></button><button class="g-good" data-g="2">Good<small>${fmtIv(nextInterval(card, 2))}</small></button><button data-g="3">Easy<small>${fmtIv(nextInterval(card, 3))}</small></button></div>`
      : '<div class="center mt-lg"><button class="btn primary" id="flip">Show answer <kbd class="kbd-on-primary">space</kbd></button></div>'}`
    : `<div class="empty"><div class="e">🎉</div>${all.length ? 'Nothing due right now. Come back later or cram all cards.' : 'Complete lessons to add their flashcards to your deck.'}</div>`}</div>`;
  $$('[data-s]').forEach(b => { b.onclick = () => setScope(b.dataset.s); });
  $('#mod-scope').onchange = e => { if (e.target.value) setScope(e.target.value); };
  const rv = $('#rv'); if (rv) { rv.onclick = () => { if (!flipped) flip(); }; rv.onkeydown = e => { if (e.key === 'Enter' && !flipped) flip(); }; }
  if ($('#flip')) { $('#flip').onclick = flip; $('#flip').focus(); }
  $$('[data-g]').forEach(b => { b.onclick = () => grade(+b.dataset.g); });
}
function setScope(s) { scope = s; queue = null; flipped = false; renderReview(); }
function flip() { flipped = true; renderReview(); }

function grade(g) {
  const card = queue[0]; const s = state.cards[card.id] || { reps: 0, ease: 2.5, interval: 0 };
  if (g === 0) { s.reps = 0; s.interval = 0; s.ease = Math.max(1.3, s.ease - 0.2); s.due = Date.now() + 10 * 60000; s.at = Date.now(); queue.push(card); }
  else { s.interval = nextInterval(card, g); s.reps++; s.ease = Math.max(1.3, s.ease + (g === 1 ? -0.15 : g === 3 ? 0.15 : 0)); s.due = Date.now() + s.interval * DAY; s.at = Date.now(); }
  state.cards[card.id] = s; queue.shift(); flipped = false;
  bumpActivity(0.5); save(); renderReview(); renderOutline();
}

export function initReviewKeys() {
  document.addEventListener('keydown', e => {
    if (current.view !== 'review' || e.target.matches('input,textarea,select')) return;
    if (e.key === ' ' && !flipped && $('#rv')) { e.preventDefault(); flip(); }
    else if (flipped && ['1', '2', '3', '4'].includes(e.key)) grade(+e.key - 1);
  });
}
