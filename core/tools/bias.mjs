// Reports answer-length bias in lesson quizzes and exam banks.
// Usage: node tools/bias.mjs [files...]   (no args = all). Per file: n, % correct-is-longest, % correct-is-shortest.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
let files = process.argv.slice(2).map(f => path.resolve(f));
if (!files.length) files = walk(path.join(root, 'content')).filter(f => /\/m\d\d-[^/]+\/\d\d-.*\.md$|exams\/[^_].*\.json$/.test(f));
const tot = { n: 0, lo: 0, sh: 0 };
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  let qs = [];
  if (f.endsWith('.json')) qs = JSON.parse(src).questions;
  else for (const m of src.matchAll(/```quiz\n([\s\S]*?)```/g)) qs.push(...JSON.parse(m[1]));
  let lo = 0, sh = 0;
  for (const q of qs) { const L = q.options.map(o => o.length); if (L[q.answer] === Math.max(...L)) lo++; if (L[q.answer] === Math.min(...L)) sh++; }
  tot.n += qs.length; tot.lo += lo; tot.sh += sh;
  const flag = qs.length && (lo / qs.length > 0.4 || sh / qs.length > 0.4) ? '  <-- skewed' : '';
  console.log(`${path.relative(root, f).padEnd(62)} n=${String(qs.length).padStart(3)} longest=${String(Math.round(lo / qs.length * 100)).padStart(3)}% shortest=${String(Math.round(sh / qs.length * 100)).padStart(3)}%${flag}`);
}
console.log(`TOTAL n=${tot.n} longest=${Math.round(tot.lo / tot.n * 100)}% shortest=${Math.round(tot.sh / tot.n * 100)}%`);
