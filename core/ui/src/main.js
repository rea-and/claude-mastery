/* Claude Mastery: shared UI entry point (bundled by core/tools/build.mjs into app.js for both clients). */
import { $, esc } from './dom.js';
import { order } from './course.js';
import { state, loadState, flush, bumpActivity } from './state.js';
import { registerServiceWorker, currentUser, signOut, IS_WEB } from './platform.js';
import { initSync, onSyncStatus, onRemoteApplied, syncNow, status as syncStatus, lastSynced } from './sync.js';
import { registerView, setAfterRender, onLeave, route, current, go } from './router.js';
import { renderOutline, initNav, closeNav } from './outline.js';
import { applySettings, darkQuery } from './theme.js';
import { initHighlighting, setOnNoteSaved } from './highlights.js';
import { initSearch, openPalette } from './search.js';
import { renderDashboard } from './views/dashboard.js';
import { renderModule } from './views/module.js';
import { renderLesson, initLessonScroll } from './views/lesson.js';
import { renderCerts, renderCert } from './views/certs.js';
import { renderExam } from './views/exam.js';
import { renderReview, initReviewKeys } from './views/review.js';
import { renderHighlightsPage } from './views/highlights.js';
import { renderSettings } from './views/settings.js';

registerView('dashboard', renderDashboard);
registerView('module', renderModule);
registerView('lesson', renderLesson);
registerView('certs', renderCerts);
registerView('cert', renderCert);
registerView('exam', renderExam);
registerView('review', renderReview);
registerView('highlights', renderHighlightsPage);
registerView('settings', renderSettings);
setAfterRender(renderOutline);
onLeave(closeNav);
setOnNoteSaved(() => { if (current.view === 'highlights') renderHighlightsPage(); });

initNav();
initSearch();
initHighlighting();
initLessonScroll();
initReviewKeys();

darkQuery.addEventListener('change', () => { applySettings(); if (current.view === 'lesson') route(); });

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.target.matches('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (current.view !== 'lesson') return;
  const i = order.indexOf(current.lesson);
  if (e.key === 'ArrowRight' && order[i + 1]) go('#/lesson/' + order[i + 1]);
  else if (e.key === 'ArrowLeft' && order[i - 1]) go('#/lesson/' + order[i - 1]);
  else if (e.key.toLowerCase() === 'm' && $('#btn-complete')) $('#btn-complete').click();
});

// Hooks used by the mac shell's menus.
window.__navigate = go;
window.__openSearch = openPalette;

// Activity: one minute per focused minute on a lesson.
setInterval(() => { if (document.hasFocus() && !document.hidden && current.view === 'lesson') bumpActivity(1); }, 60000);
const persist = () => { if (current.lesson) state.scroll[current.lesson] = $('#main').scrollTop; flush(); };
window.addEventListener('beforeunload', persist);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); }); // mobile Safari rarely fires beforeunload

function renderAccount(user) {
  if (!user) return;
  const label = user.name || user.username || user.email || 'Signed in';
  $('#account').innerHTML = `<div class="avatar" aria-hidden="true">${esc(label.trim()[0] || '?').toUpperCase()}</div>
    <div class="who"><b>${esc(label)}</b><span>${esc(user.email || user.username || '')}</span></div>
    <button class="btn small" id="signout">Sign out</button>`;
  $('#signout').onclick = signOut;
}

// ---- cloud sync: status line, and refreshing the screen when another device's changes arrive
const ago = ts => { const s = Math.round((Date.now() - ts) / 1000); return s < 45 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(ts).toLocaleDateString(); };
function renderSyncStatus() {
  const el = $('#sync-status'); const { code, message } = syncStatus;
  const text = { syncing: '↻ Syncing…', ok: `☁️ Synced ${lastSynced() ? ago(lastSynced()) : ''}`, offline: '☁️ Offline: will sync later',
    signin: '⚠︎ Sign in again to sync', quota: '⚠︎ Cloud storage is full', newer: '⚠︎ Update the app to keep syncing',
    paused: '⏸ Sync paused (other account)', error: '⚠︎ Sync problem: tap to retry' }[code];
  el.classList.toggle('hidden', !text);
  el.textContent = text || ''; el.title = message || 'Progress and highlights are kept in sync across your devices';
  el.dataset.code = code;
}
$('#sync-status').onclick = () => { if (syncStatus.code === 'signin' && IS_WEB) location.href = 'login'; else syncNow(); };
onSyncStatus(renderSyncStatus);
setInterval(renderSyncStatus, 30000);
onRemoteApplied(() => {
  renderOutline();
  const v = current.view;
  if (v === 'exam') return; // never disturb an exam in progress
  const typing = document.activeElement && document.activeElement.matches('textarea,input,select');
  const busy = !$('#hl-toolbar').classList.contains('hidden') || !$('#note-modal').classList.contains('hidden') || !$('#palette').classList.contains('hidden');
  if (v === 'lesson' && (typing || busy)) return; // picked up the next time the lesson is opened
  route();
});

loadState();
applySettings();
route();
currentUser().then(renderAccount);
initSync();
registerServiceWorker();
