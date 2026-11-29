// Course index built from window.COURSE (content.js, produced by core/tools/build.mjs).
// content.js holds only metadata; each lesson's HTML lives in its own content-hashed script
// (lessons/<id>.<hash>.js) and the search index in search.<hash>.js, both loaded on demand.
import { loadScript } from './platform.js';

export const COURSE = window.COURSE;
export const L = COURSE.lessons;            // lesson metadata by id (no HTML)
export const order = [];                     // lesson ids in course order
export const moduleById = {};
COURSE.syllabus.tracks.forEach(t => t.modules.forEach(m => {
  moduleById[m.id] = { ...m, track: t };
  m.lessons.forEach(l => order.push(l.id));
}));
export const certById = Object.fromEntries(COURSE.certs.map(c => [c.id, c]));
export const domainOfTag = (cert, d) => (cert === 'CCAR-F' ? String(d).split('.')[0] : d);

/** certMap[cert][domainKey] = [lessonIds tagged for that domain] */
export const certMap = {};
COURSE.certs.forEach(c => { certMap[c.id] = {}; c.domains.forEach(d => { certMap[c.id][d.key] = []; }); });
order.forEach(id => (L[id].certs || []).forEach(tag => {
  const [c, d] = String(tag).split(':'); const k = domainOfTag(c, d);
  if (certMap[c] && certMap[c][k] && !certMap[c][k].includes(id)) certMap[c][k].push(id);
}));

export const trackLessons = t => t.modules.flatMap(m => m.lessons.map(l => l.id));
export const available = () => order.filter(id => !L[id].missing);

// ---- lazy lesson bodies: lessons/<id>.<hash>.js calls window.__lesson(id, {html, toc})
const bodies = new Map();
window.__lesson = (id, data) => bodies.set(id, data);
export async function lessonBody(id) {
  const meta = L[id];
  if (meta.missing) return { html: '', toc: [] };
  if (!bodies.has(id)) await loadScript(meta.file);
  return bodies.get(id);
}
export const lessonFiles = () => order.filter(id => L[id].file).map(id => L[id].file);

// ---- lazy search index: search.<hash>.js calls window.__search([[id, text], ...])
let searchRows = null;
window.__search = rows => { searchRows = rows; };
export async function searchIndex() {
  if (!searchRows) await loadScript(COURSE.searchFile);
  return searchRows;
}

/** Deterministic per-question option shuffle (seeded by question text): removes answer-position bias
 *  and stays stable across renders, so stored answers (displayed index) remain valid. */
export function shuffleQ(q) {
  let h = 2166136261;
  for (const ch of q.q) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const idx = q.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return { ...q, options: idx.map(i => q.options[i]), answer: idx.indexOf(q.answer) };
}
