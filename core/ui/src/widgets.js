// In-lesson widgets: quizzes, flashcard carousels and code copy buttons.
// Quiz items carry a content-derived `id` (set by build.mjs), so stored answers survive edits to other questions.
import { $, $$, fromB64, inlineMd } from './dom.js';
import { shuffleQ } from './course.js';
import { state, save } from './state.js';
import { copyText } from './platform.js';

document.addEventListener('click', e => {
  const b = e.target.closest('figure.code .copy'); if (!b) return;
  copyText(b.closest('figure').querySelector('code').innerText);
  b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = 'Copy'; }, 1400);
});

export function mountWidgets(root) {
  $$('.quiz', root).forEach(mountQuiz);
  $$('.flashcards', root).forEach(mountFlashcards);
}

function mountQuiz(el) {
  const qs = fromB64(el.dataset.q).map(shuffleQ);
  el.innerHTML = `<div class="quiz-card"><div class="quiz-head"><span>✅ Check your understanding</span><span class="qscore" aria-live="polite"></span></div>${qs.map((q, i) => `
    <div class="quiz-q" data-i="${i}" role="group" aria-label="Question ${i + 1}"><div class="qt">${i + 1}. ${inlineMd(q.q)}</div>${q.options.map((o, j) => `<button class="quiz-opt" data-j="${j}">${inlineMd(o)}</button>`).join('')}<div class="quiz-exp hidden" aria-live="polite"></div></div>`).join('')}</div>`;
  const score = () => {
    const ans = qs.map(q => state.quiz[q.id]).filter(Boolean);
    $('.qscore', el).textContent = ans.length ? `${ans.filter(a => a.correct).length}/${qs.length} correct` : '';
  };
  const reset = (qel) => { $$('.quiz-opt', qel).forEach(b => { b.disabled = false; b.classList.remove('correct', 'wrong'); }); $('.quiz-exp', qel).classList.add('hidden'); };
  const reveal = (qel, q, picked) => {
    $$('.quiz-opt', qel).forEach((b, j) => { b.disabled = true; if (j === q.answer) b.classList.add('correct'); else if (j === picked) b.classList.add('wrong'); });
    const ex = $('.quiz-exp', qel); ex.classList.remove('hidden');
    ex.innerHTML = `<b>${picked === q.answer ? '✓ Correct.' : '✗ Not quite.'}</b> ${inlineMd(q.explain || '')} <a href="#" class="retry">Retry</a>`;
    $('.retry', ex).onclick = ev => { ev.preventDefault(); delete state.quiz[q.id]; save(); reset(qel); score(); };
  };
  $$('.quiz-q', el).forEach(qel => {
    const q = qs[+qel.dataset.i];
    const prev = state.quiz[q.id];
    if (prev && prev.picked >= 0 && prev.picked < q.options.length) reveal(qel, q, prev.picked);
    $$('.quiz-opt', qel).forEach(b => { b.onclick = () => {
      const j = +b.dataset.j;
      state.quiz[q.id] = { correct: j === q.answer, picked: j, at: Date.now() }; save();
      reveal(qel, q, j); score();
    }; });
  });
  score();
}

function mountFlashcards(el) {
  const cards = fromB64(el.dataset.c); let k = 0;
  el.innerHTML = `<div class="fc-wrap"><div class="fc-head"><span>🃏 Flashcards</span><span class="muted fc-hint">Tap or click to flip · added to your review deck when the lesson is completed</span></div>
    <div class="fc" role="button" tabindex="0" aria-label="Flip card"><div class="fc-inner"><div class="fc-face fc-front"></div><div class="fc-face fc-back"></div></div></div>
    <div class="fc-nav"><button class="btn small" data-d="-1" aria-label="Previous card">← Prev</button><span class="fc-count"></span><button class="btn small" data-d="1" aria-label="Next card">Next →</button></div></div>`;
  const fc = $('.fc', el);
  const paint = () => { $('.fc-front', el).innerHTML = inlineMd(cards[k].front); $('.fc-back', el).innerHTML = inlineMd(cards[k].back); $('.fc-count', el).textContent = `${k + 1} / ${cards.length}`; };
  fc.onclick = () => fc.classList.toggle('flip');
  fc.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fc.classList.toggle('flip'); } };
  $$('[data-d]', el).forEach(b => { b.onclick = () => { k = (k + +b.dataset.d + cards.length) % cards.length; fc.classList.remove('flip'); setTimeout(paint, 120); }; });
  paint();
}
