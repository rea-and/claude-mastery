// Hash router. Views register themselves in main.js; each view renders into #view.
import { $, $$, notFound } from './dom.js';
import { state } from './state.js';

export const current = { view: null, lesson: null, token: 0 };
const views = {};
const leaveHooks = [];
let afterRender = () => {};

export const registerView = (name, fn) => { views[name] = fn; };
export const onLeave = fn => leaveHooks.push(fn);
export const setAfterRender = fn => { afterRender = fn; };
export const go = hash => { location.hash = hash; };

function parseHash() {
  const [p, q] = location.hash.replace(/^#\/?/, '').split('?');
  return { parts: p.split('/').filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(q || '')) };
}

export function route() {
  if (current.view === 'lesson' && current.lesson) state.scroll[current.lesson] = $('#main').scrollTop;
  leaveHooks.forEach(fn => fn());
  const { parts, query } = parseHash();
  const [v, ...args] = parts;
  current.view = v && views[v] ? v : (v ? 'notfound' : 'dashboard');
  current.lesson = null;
  current.token++; // async views compare this to detect that the user navigated away
  const nav = current.view === 'cert' || current.view === 'exam' ? 'certs' : current.view;
  $$('.mainnav a').forEach(x => x.classList.toggle('active', x.dataset.nav === nav));
  $('#progressbar div').style.width = '0';
  if (current.view === 'notfound') $('#view').innerHTML = notFound();
  else views[current.view](args, query);
  afterRender();
  if (current.view !== 'lesson') $('#main').scrollTop = 0;
}

window.addEventListener('hashchange', route);
document.addEventListener('click', e => { const b = e.target.closest('[data-href]'); if (b && !e.target.closest('button[data-note],button[data-del]')) go(b.dataset.href); });
