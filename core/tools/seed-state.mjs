// Writes a realistic saved state for screenshots: about a third of the course completed, quiz history, flashcards due,
// exam attempts and a study streak. Usage: node core/tools/seed-state.mjs <out.json>   (needs clients/web/dist built)
import fs from 'node:fs';
const src = fs.readFileSync('clients/web/dist/content.js', 'utf8').replace(/^window\.COURSE=/, '').replace(/;\s*$/, '');
const C = JSON.parse(src);
const ids = C.syllabus.tracks.flatMap(t => t.modules.flatMap(m => m.lessons.map(l => l.id)));
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const now = Date.now(), H = 3600e3, D = 24 * H;
const done = ids.slice(0, 34);
const s = { version: 2, completed: {}, visited: {}, lastLesson: ids[34], scroll: {}, highlights: [], notes: {}, bookmarks: {}, quiz: {}, cards: {}, exams: [], activity: {}, settings: { theme: 'auto', fs: 17, sync: true }, sync: { sub: null, base: null, etag: null, last: 0 } };
done.forEach((id, i) => { const t = now - (done.length - i) * 7 * H; s.completed[id] = t; s.visited[id] = t;
  (C.lessons[id].quiz || []).forEach(q => { s.quiz[q.id] = { correct: rnd() < 0.82, picked: Math.floor(rnd() * 4), at: t }; }); });
for (const c of C.flashcards.filter(c => s.completed[c.lesson])) { if (rnd() < 0.68) s.cards[c.id] = { reps: 2 + Math.floor(rnd() * 3), ease: 2.5, interval: 3 + Math.floor(rnd() * 20), due: now + (1 + rnd() * 14) * D, at: now - D }; }
for (let d = 0; d < 56; d++) { const day = new Date(now - d * D); const k = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`; const v = d < 9 ? 20 + rnd() * 70 : rnd() < 0.55 ? rnd() * 80 : 0; if (v) s.activity[k] = Math.round(v); }
s.bookmarks[ids[11]] = now; s.bookmarks[ids[20]] = now;
const exam = (cert, mode, score, total, ago) => { const doms = C.certs.find(c => c.id === cert).domains; const byDomain = {}; let left = score; doms.forEach((d, i) => { const n = Math.floor(total / doms.length); const ok = Math.min(n, Math.max(0, Math.round(n * (0.55 + rnd() * 0.4)))); byDomain[d.key] = { ok, n }; });
  s.exams.push({ cert, mode, at: now - ago * D, score, total, byDomain, missed: [], minutes: 48 }); };
exam('CCAR-F', 'full', 38, 60, 6); exam('CCAR-F', 'quick', 11, 15, 3); exam('CCDV-F', 'quick', 12, 15, 2);
fs.writeFileSync(process.argv[2] || 'seed-state.json', JSON.stringify(s));
console.log(`seeded: ${done.length} lessons, ${Object.keys(s.quiz).length} quiz answers, ${Object.keys(s.cards).length} cards, ${Object.keys(s.activity).length} active days`);
