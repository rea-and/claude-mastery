import { $, $$, toast, today } from '../dom.js';
import { COURSE, L, available, lessonFiles } from '../course.js';
import { state, save, replaceState, exportable } from '../state.js';
import { IS_MAC, IS_WEB, bridge, exportFile, currentUser, signOut } from '../platform.js';
import { esc } from '../dom.js';
import { applySettings, setFontSize } from '../theme.js';
import { renderOutline } from '../outline.js';
import { syncAvailable, syncEnabled, syncNow, setSyncEnabled, cloudInfo, deleteCloudCopy, status as syncStatus, onSyncStatus, lastSynced } from '../sync.js';
import { route } from '../router.js';

/** Called by the mac shell after its open panel, and by the web file input. */
window.__importState = json => {
  try { replaceState(JSON.parse(json)); applySettings(); renderOutline(); route(); toast('Progress imported'); }
  catch { toast('That file is not a Claude Mastery backup'); }
};

export function renderSettings() {
  const s = state.settings;
  const words = Object.values(L).reduce((a, l) => a + (l.words || 0), 0);
  const offline = IS_WEB && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol);
  $('#view').innerHTML = `<h1 class="page-title">Settings</h1>
  <p class="page-sub">${syncAvailable() && syncEnabled() ? 'Your progress is kept on this device and synced to your GrapesID account, so the Mac app and the web app stay up to date.' : IS_MAC ? 'Your progress is stored on this Mac.' : 'Your progress is stored in this browser. Use Export / Import to move it between devices or to the Mac app.'}</p>
  <div class="card">
    <div class="setting-row"><div><b>Account</b><div class="muted small" id="acct-line">Signed in with GrapesID</div></div><div class="btn-row"><a class="btn hidden" id="acct-manage" target="_blank" rel="noopener">Manage account</a><button class="btn" id="acct-signout">Sign out</button></div></div>
    <div id="sync-card"></div>
    <div class="setting-row"><div><b>Appearance</b><div class="muted small">Follow the system or force a theme.</div></div><div class="seg">${['auto', 'light', 'dark'].map(t => `<button data-theme="${t}" class="${s.theme === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
    <div class="setting-row"><div><b>Lesson text size</b></div><div class="seg"><button data-fs="-1" aria-label="Smaller text">A−</button><button disabled>${s.fs}px</button><button data-fs="1" aria-label="Larger text">A+</button></div></div>
    ${offline ? `<div class="setting-row"><div><b>Offline access</b><div class="muted small">Lessons you open are cached automatically. Download everything (~${COURSE.offlineMB} MB) to study without a connection.</div></div><button class="btn" id="offline">Download all lessons</button></div>` : ''}
    <div class="setting-row"><div><b>Back up progress</b><div class="muted small">Export everything (progress, highlights, notes, flashcard schedule, exam history) to a JSON file.</div></div><div class="btn-row"><button class="btn" id="exp">Export…</button><button class="btn" id="imp">Import…</button></div></div>
    <div class="setting-row"><div><b>Reset progress</b><div class="muted small">Clears completion, quizzes, flashcard schedule and exam history. Highlights & notes are kept. With cloud sync on, the reset reaches your other devices too.</div></div><button class="btn danger" id="reset">Reset…</button></div>
  </div>
  <h2 class="section-h">About this course</h2>
  <div class="card grid g4"><div class="stat"><b>${available().length}</b><span>lessons</span></div><div class="stat"><b>${Math.round(words / 1000)}k</b><span>words</span></div><div class="stat"><b>${COURSE.flashcards.length}</b><span>flashcards</span></div><div class="stat"><b>${Object.values(COURSE.exams).reduce((a, b) => a + b.questions.length, 0)}</b><span>exam questions</span></div></div>
  <p class="muted small mt">Content built ${new Date(COURSE.builtAt).toLocaleString()}. Claude evolves quickly: verify flags, prices and limits against the official docs (code.claude.com/docs, platform.claude.com/docs) and exam guides on Anthropic's Partner Academy.<br>Shortcuts: ⌘K search · ←/→ previous/next lesson · M mark complete · space/1-4 in flashcards.</p>
  <input type="file" id="imp-file" accept="application/json" class="hidden">`;

  $$('[data-theme]', $('#view')).forEach(b => { b.onclick = () => { s.theme = b.dataset.theme; save(); applySettings(); renderSettings(); }; });
  $$('[data-fs]', $('#view')).forEach(b => { b.onclick = () => { setFontSize(s.fs + +b.dataset.fs); save(); renderSettings(); }; });
  $('#exp').onclick = () => exportFile(`claude-mastery-backup-${today()}.json`, JSON.stringify(exportable(), null, 1));
  $('#imp').onclick = () => { if (!bridge('import')) $('#imp-file').click(); };
  $('#imp-file').onchange = ev => { const f = ev.target.files[0]; if (f) f.text().then(window.__importState); };
  $('#reset').onclick = () => {
    if (!confirm('Reset all progress? This cannot be undone (export a backup first).')) return;
    Object.assign(state, { completed: {}, quiz: {}, cards: {}, exams: [], activity: {}, scroll: {}, visited: {}, lastLesson: null });
    save(); renderOutline(); toast('Progress reset');
  };
  if (offline) $('#offline').onclick = downloadAll;
  renderSyncCard();
  $('#acct-signout').onclick = signOut;
  currentUser().then(u => {
    if (!u || !$('#acct-line')) return;
    $('#acct-line').innerHTML = `Signed in with GrapesID as <b>${esc(u.name || u.username)}</b>${u.email ? ` (${esc(u.email)})` : ''}`;
    if (u.accountUrl) { const a = $('#acct-manage'); a.href = u.accountUrl; a.classList.remove('hidden'); }
  });
}

/** Fetches every lesson file (plus search index and mermaid); the service worker caches each response. */
async function downloadAll(e) {
  const btn = e.currentTarget; btn.disabled = true;
  const files = [...lessonFiles(), COURSE.searchFile, 'vendor/mermaid.min.js'];
  let done = 0, failed = 0;
  for (const f of files) {
    try { const r = await fetch(f); if (!r.ok) failed++; } catch { failed++; }
    btn.textContent = `Downloading… ${++done}/${files.length}`;
  }
  btn.textContent = failed ? `${failed} files failed, retry` : '✓ Available offline';
  btn.disabled = !failed;
}

let offStatus = () => {};
/** Cloud sync controls (only shown when this build/server has GrapesCtx sync configured). */
function renderSyncCard() {
  const card = $('#sync-card'); if (!card || !syncAvailable()) return;
  const on = syncEnabled();
  card.innerHTML = `<div class="setting-row"><div><b>Cloud sync</b><div class="muted small">Progress, highlights, notes and bookmarks are saved to your GrapesID account (GrapesCtx) and kept in sync between the Mac app and the web app. Theme and text size stay per device.</div><div class="muted small" id="sync-line"></div></div>
      <div class="btn-row"><button class="btn" id="sync-now" ${on ? '' : 'disabled'}>Sync now</button><button class="btn" id="sync-toggle">${on ? 'Turn off' : 'Turn on'}</button></div></div>
    <div class="setting-row"><div><b>Cloud storage</b><div class="muted small" id="sync-usage">Checking…</div></div><button class="btn danger" id="sync-delete">Delete cloud copy…</button></div>`;
  const line = () => {
    const el = $('#sync-line'); if (!el) return;
    const t = { off: 'Sync is off on this device.', syncing: 'Syncing…', ok: lastSynced() ? `Last synced ${new Date(lastSynced()).toLocaleString()}.` : 'Synced.', offline: 'Offline: will sync when you\'re back online.',
      signin: 'Please sign in again to sync.', quota: 'Your cloud storage is full.', newer: syncStatus.message, paused: 'Paused: this device holds another account\'s progress. Press Sync now to resolve.', error: `Problem: ${syncStatus.message}`, idle: '' }[syncStatus.code];
    el.textContent = t || '';
  };
  line(); offStatus(); offStatus = onSyncStatus(line);
  const usage = async () => {
    const i = await cloudInfo(); const el = $('#sync-usage'); if (!el) return;
    el.innerHTML = i ? `${i.file ? `${(i.file.size / 1024).toFixed(1)} KB of progress stored` : 'Nothing stored yet'} · ${(i.used_bytes / 1048576).toFixed(2)} of ${(i.quota_bytes / 1048576).toFixed(0)} MB used<div class="sync-bar"><div style="width:${Math.min(100, i.used_bytes / i.quota_bytes * 100)}%"></div></div>` : 'Unavailable right now.';
  };
  usage();
  $('#sync-now').onclick = async () => { await syncNow(); usage(); };
  $('#sync-toggle').onclick = () => { setSyncEnabled(!on); renderSettings(); };
  $('#sync-delete').onclick = async () => {
    if (!confirm('Delete your cloud copy of progress and highlights?\n\nNothing is removed from your devices: the next sync uploads them again. Turn sync off first if you want the cloud copy to stay deleted.')) return;
    toast(await deleteCloudCopy() ? 'Cloud copy deleted' : 'Could not delete the cloud copy'); usage();
  };
}
