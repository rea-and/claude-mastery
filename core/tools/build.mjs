// Shared build: compiles content/ (lessons, exam banks, certs) and bundles it with the shared UI (core/ui)
// into a self-contained static folder that every client (mac, web) ships.
// Usage: node core/tools/build.mjs <out-dir> [--extra <dir>]...
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import matter from 'gray-matter';
import * as esbuild from 'esbuild';
import { Marked } from 'marked';
import hljs from 'highlight.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const args = process.argv.slice(2);
const EXTRA = [];
for (let i = args.indexOf('--extra'); i !== -1; i = args.indexOf('--extra')) EXTRA.push(...args.splice(i, 2).slice(1));
if (!args[0]) { console.error('usage: node core/tools/build.mjs <out-dir> [--extra <dir>]...'); process.exit(2); }
const OUT = path.resolve(args[0]);
const C = p => path.join(root, 'content', p);
const syllabus = JSON.parse(fs.readFileSync(C('syllabus.json'), 'utf8'));
const certs = JSON.parse(fs.readFileSync(C('certs.json'), 'utf8'));

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const b64 = o => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');
const slug = s => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60);

const LANG_ALIAS = { sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', ts: 'typescript', js: 'javascript', py: 'python', yml: 'yaml', jsonc: 'json', md: 'markdown', text: 'plaintext', txt: 'plaintext' };
const CALLOUT_ICONS = { note: 'ℹ️', tip: '💡', warning: '⚠️', exam: '🎯', lab: '🧪', key: '🔑', pitfall: '🕳️' };
const CALLOUT_DEFAULT = { note: 'Note', tip: 'Tip', warning: 'Warning', exam: 'Exam focus', lab: 'Hands-on lab', key: 'Key takeaways', pitfall: 'Pitfall' };

const problems = [];

const hash = (s, n = 8) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, n);
/** Content-derived ids for quiz questions (`<lesson>#q<hash>`) and flashcards (`<lesson>#c<hash>`): stored
 *  answers and review schedules stay attached when other questions are added, removed or reordered.
 *  Authors may pin an id with an explicit "id" field (useful when rewording a question). */
function stableId(ctx, kind, seed) {
  let id = `${ctx.id}#${kind}${hash(seed)}`, n = 2;
  while (ctx.usedIds.has(id)) id = `${ctx.id}#${kind}${hash(seed)}-${n++}`;
  ctx.usedIds.add(id);
  return id;
}

function makeMarked(ctx) {
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      code({ text, lang: info }) {
        const [rawLang, ...rest] = (info || '').trim().split(/\s+/);
        const lang = (rawLang || '').toLowerCase();
        const meta = rest.join(' ');
        if (lang === 'quiz') {
          try {
            const qs = JSON.parse(text).map(q => ({ ...q, id: stableId(ctx, 'q', q.id || q.q) }));
            qs.forEach(q => ctx.quiz.push(q));
            return `<div class="quiz" data-q="${b64(qs)}"></div>`;
          } catch (e) { problems.push(`${ctx.id}: quiz JSON ${e.message}`); return `<div class="callout callout-warning">Quiz failed to load.</div>`; }
        }
        if (lang === 'flashcards') {
          try {
            const cards = JSON.parse(text).map(c => ({ ...c, id: stableId(ctx, 'c', c.id || c.front) }));
            cards.forEach(c => ctx.cards.push(c));
            return `<div class="flashcards" data-c="${b64(cards)}"></div>`;
          } catch (e) { problems.push(`${ctx.id}: flashcards JSON ${e.message}`); return ''; }
        }
        if (lang === 'mermaid') return `<div class="diagram"><pre class="mermaid">${esc(text)}</pre></div>`;
        const title = (meta.match(/title="([^"]+)"/) || [])[1];
        const l = LANG_ALIAS[lang] || lang;
        let html;
        try { html = l && hljs.getLanguage(l) ? hljs.highlight(text, { language: l, ignoreIllegals: true }).value : esc(text); }
        catch { html = esc(text); }
        const label = title || (l && l !== 'plaintext' ? l : '');
        return `<figure class="code"><figcaption><span class="code-label">${esc(label)}</span><button class="copy" title="Copy">Copy</button></figcaption><pre><code class="hljs language-${esc(l)}">${html}</code></pre></figure>`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (href && href.startsWith('lesson:')) {
          const id = href.slice(7);
          if (!ctx.allIds.has(id)) problems.push(`${ctx.id}: link to unknown lesson ${id}`);
          return `<a class="xref" href="#/lesson/${esc(id)}">${text}</a>`;
        }
        return `<a href="${esc(href)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`;
      },
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        let id = slug(text) || 'h';
        while (ctx.ids.has(id)) id += '-x';
        ctx.ids.add(id);
        if (depth <= 3) ctx.toc.push({ id, depth, text: text.replace(/<[^>]+>/g, '') });
        return `<h${depth} id="${id}">${text}</h${depth}>`;
      },
    },
  });
  return marked;
}

// Replace :::callouts with placeholders (handles nesting by recursion), respecting code fences.
function renderBody(src, ctx) {
  const lines = src.split('\n');
  const out = [];
  const callouts = [];
  let i = 0, fence = null;
  while (i < lines.length) {
    const line = lines[i];
    const f = line.match(/^(`{3,}|~{3,})/);
    if (f) { if (!fence) fence = f[1]; else if (line.startsWith(fence) && line.trim() === fence) fence = null; out.push(line); i++; continue; }
    const m = !fence && line.match(/^:::(note|tip|warning|exam|lab|key|pitfall)\b\s*(.*)$/);
    if (m) {
      let depth = 1, j = i + 1, innerFence = null; const inner = [];
      while (j < lines.length) {
        const l = lines[j];
        const ff = l.match(/^(`{3,}|~{3,})/);
        if (ff) { if (!innerFence) innerFence = ff[1]; else if (l.trim() === innerFence) innerFence = null; }
        else if (!innerFence) {
          if (/^:::(note|tip|warning|exam|lab|key|pitfall)\b/.test(l)) depth++;
          else if (/^:::\s*$/.test(l) && --depth === 0) break;
        }
        inner.push(l); j++;
      }
      const type = m[1], title = m[2] || CALLOUT_DEFAULT[type];
      const innerHtml = renderBody(inner.join('\n'), ctx);
      callouts.push(`<aside class="callout callout-${type}"><div class="callout-title"><span class="callout-icon">${CALLOUT_ICONS[type]}</span>${esc(title)}</div><div class="callout-body">${innerHtml}</div></aside>`);
      out.push('', `<!--CALLOUT:${callouts.length - 1}:${ctx.nonce}-->`, '');
      i = j + 1; continue;
    }
    out.push(line); i++;
  }
  let html = ctx.marked.parse(out.join('\n'));
  html = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
  html = html.replace(new RegExp(`<!--CALLOUT:(\\d+):${ctx.nonce}-->`, 'g'), (_, n) => callouts[+n]);
  return html;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

const allIds = new Set();
syllabus.tracks.forEach(t => t.modules.forEach(m => m.lessons.forEach(l => allIds.add(l.id))));

// index lesson files by id
const fileById = new Map();
for (const f of walk(path.join(root, 'content')).filter(f => f.endsWith('.md') && !f.endsWith('AUTHORING.md'))) {
  try { const { data } = matter(fs.readFileSync(f, 'utf8')); if (data.id) fileById.set(data.id, f); } catch (e) { problems.push(`${f}: ${e.message}`); }
}

const lessons = {};      // metadata (goes into content.js)
const bodies = {};       // id -> { html, toc } (one content-hashed file per lesson, loaded on demand)
const searchRows = [];   // [id, plain text] (search.<hash>.js, loaded on first search)
const flashcards = [];
let totalWords = 0, written = 0, nonceN = 0;
for (const t of syllabus.tracks) for (const m of t.modules) for (const l of m.lessons) {
  const f = fileById.get(l.id);
  const base = { id: l.id, title: l.title, module: m.id, track: t.id, covers: l.covers };
  if (!f) { lessons[l.id] = { ...base, missing: true, minutes: 0, certs: [], quiz: [], words: 0 }; continue; }
  const { data, content } = matter(fs.readFileSync(f, 'utf8'));
  const ctx = { id: l.id, quiz: [], cards: [], toc: [], ids: new Set(), usedIds: new Set(), allIds, nonce: 'n' + (nonceN++) };
  ctx.marked = makeMarked(ctx);
  const html = renderBody(content, ctx);
  const text = content.replace(/```(quiz|flashcards)[\s\S]*?```/g, ' ').replace(/[#*`>|\[\]():_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const words = text.split(' ').length;
  totalWords += words; written++;
  ctx.cards.forEach(c => flashcards.push({ lesson: l.id, ...c }));
  bodies[l.id] = { html, toc: ctx.toc };
  searchRows.push([l.id, text]);
  lessons[l.id] = {
    ...base, title: data.title || l.title, minutes: data.minutes || 15, level: data.level || 'intermediate',
    certs: data.certs || [], summary: data.summary || '', words,
    quiz: ctx.quiz.map(q => ({ lesson: l.id, ...q })),
  };
}

const exams = {};
for (const f of walk(path.join(root, 'content/exams')).filter(f => f.endsWith('.json'))) {
  try { const b = JSON.parse(fs.readFileSync(f, 'utf8')); exams[b.cert] = b; } catch (e) { problems.push(`${f}: ${e.message}`); }
}

// ---- emit: shared UI + compiled content + vendor assets (+ optional client-specific extras)
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'vendor'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'lessons'), { recursive: true });
const UI_SRC = path.join(root, 'core/ui/src');
fs.cpSync(path.join(root, 'core/ui'), OUT, { recursive: true, filter: src => src !== UI_SRC && !src.startsWith(UI_SRC + path.sep) });
for (const dir of EXTRA) fs.cpSync(path.resolve(dir), OUT, { recursive: true });

// UI: core/ui/src (ES modules) → one classic script, so it also runs from file:// inside the mac shell.
try { esbuild.buildSync({
  entryPoints: [path.join(root, 'core/ui/src/main.js')], bundle: true, format: 'iife', target: ['safari15', 'chrome100', 'firefox100'],
  outfile: path.join(OUT, 'app.js'), minify: false, sourcemap: false, logLevel: 'silent', legalComments: 'none',
}); } catch (e) { (e.errors || [{ text: e.message }]).forEach(x => problems.push(`app.js: ${x.text}${x.location ? ` (${x.location.file}:${x.location.line})` : ''}`)); }

// Content-hashed lazy files (safe to cache forever; the hash changes when the content does).
const writeHashed = (dir, name, payload) => {
  const h = hash(payload, 10); const rel = `${dir ? dir + '/' : ''}${name}.${h}.js`;
  fs.writeFileSync(path.join(OUT, rel), payload); return rel;
};
let lazyBytes = 0;
for (const [id, body] of Object.entries(bodies)) {
  const payload = `window.__lesson(${JSON.stringify(id)},${JSON.stringify(body)});\n`;
  lessons[id].file = writeHashed('lessons', id, payload); lazyBytes += payload.length;
}
const searchPayload = `window.__search(${JSON.stringify(searchRows)});\n`;
const searchFile = writeHashed('', 'search', searchPayload); lazyBytes += searchPayload.length;

const offlineMB = Math.round((lazyBytes + fs.statSync(path.join(root, 'node_modules/mermaid/dist/mermaid.min.js')).size) / 1e6);
const course = { builtAt: new Date().toISOString(), syllabus, certs, lessons, exams, flashcards, searchFile, offlineMB };
fs.writeFileSync(path.join(OUT, 'content.js'), 'window.COURSE=' + JSON.stringify(course) + ';\n');

const vend = (from, to) => fs.copyFileSync(path.join(root, 'node_modules', from), path.join(OUT, 'vendor', to));
vend('mermaid/dist/mermaid.min.js', 'mermaid.min.js');
vend('highlight.js/styles/github.css', 'hl-light.css');
vend('highlight.js/styles/github-dark.css', 'hl-dark.css');

const examQ = Object.values(exams).reduce((a, b) => a + b.questions.length, 0);
console.log(`Built ${written}/${allIds.size} lessons, ~${totalWords.toLocaleString()} words, ${flashcards.length} flashcards, ${examQ} exam questions.`);
if (problems.length) { console.log("Problems:"); problems.forEach(p => console.log("  - " + p)); process.exit(1); }
