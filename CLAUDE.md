# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Claude Mastery is a course app (≈104 lessons, flashcards, practice exams for the four Claude certifications) shipped as two clients that share **all** content and **all** UI code:

- `clients/mac/`: native macOS app (AppKit window + WKWebView, `main.swift`).
- `clients/web/`: static site deployed at `https://carlevato.net/claude-mastery/`, usable on mobile.

## Commands

```sh
npm ci                                   # once (marked, highlight.js, mermaid, gray-matter)
npm run validate                         # validate every lesson + exam bank (also `npm test`)
node core/tools/validate.mjs content/m07-cc-extending/03-cc-hooks.md   # validate specific files
npm run bias                             # answer-length bias report for quizzes/exam banks
clients/web/build.sh                     # → clients/web/dist (static)
clients/web/build.sh --serve [port]      # preview at http://localhost:8080/claude-mastery/
clients/mac/build.sh [--open|--install]  # → clients/mac/dist/Claude Mastery.app (macOS only)
clients/web/deploy.sh [--setup|--no-pull]   # ON THE UBUNTU SERVER: pull, build, publish to /var/www/claude-mastery
```

There is no unit-test suite; `validate.mjs` is the correctness gate (both build scripts run it and abort on errors), and `core/tools/build.mjs` exits non-zero on broken quiz/flashcard JSON or `lesson:` links. UI changes can be checked offscreen on macOS with `core/tools/snap.swift` (renders a built folder at a given route and size, runs JS, saves a PNG, e.g. 390×844 for mobile). CSS transitions don't advance in its offscreen window.

## Architecture

**One build, two shells.** `core/tools/build.mjs <out> [--extra dir]` compiles `content/` (markdown → HTML with marked + highlight.js at build time), writes `content.js` (`window.COURSE = {syllabus, certs, lessons, exams, flashcards}`), copies the shared UI from `core/ui/` and vendor assets (mermaid, hljs themes) into `<out>`. The mac build bundles that folder into `Contents/Resources/web`; the web build adds `clients/web/public` (PWA manifest, icons). Never put client-specific code in `content/`; keep client differences inside `core/ui/app.js` behind the platform check.

**Platform abstraction lives in `core/ui/app.js`.** The mac shell injects a `window.webkit.messageHandlers.bridge` handler and `window.__SAVED_STATE__` (from `~/Library/Application Support/Claude Mastery/state.json`). `bridge(type, payload)` returns false on the web, which then falls back to localStorage, Blob downloads, file input and the Clipboard API. Bridge message types: `save`, `copy`, `export`, `import` (handled in `clients/mac/main.swift`, which calls back `window.__importState`). `<html>` gets `is-mac`/`is-web` and `is-touch` classes; mobile layout is the `@media (max-width: 860px)` block at the end of `core/ui/app.css`. The mac shell also accepts `--route=#/…` and `--eval=<js>` for testing.

**app.js** is a dependency-free hash-router SPA (`#/`, `#/lesson/<id>?hl=|q=|sec=`, `#/module/<id>`, `#/certs`, `#/cert/<CERT>`, `#/exam/<CERT>/<full|quick|domain|missed>[/<domain>]`, `#/review`, `#/highlights`, `#/settings`). All user state is one JSON object (`state`: completed, highlights, notes, quiz answers, SM-2 card schedule, exam history, activity, settings) saved via `save()`. Things that are easy to break:
- **Highlights** are stored as text offsets + 40-char prefix/suffix over the lesson's text nodes, *excluding* `.quiz, .flashcards, .diagram, figcaption` (`SKIP`). Changing which elements are rendered/skipped in lesson HTML shifts offsets; `locate()` re-anchors by quote matching.
- **Quiz/exam options are shuffled deterministically** per question (`shuffleQ`, seeded by question text) and stored answers use the displayed index. Editing a question's text changes its shuffle and invalidates a stored answer for it.
- Quiz IDs are `<lessonId>#q<n>` in order of appearance across all quiz blocks in a lesson; flashcard IDs `<lessonId>#<n>`.
- Mermaid is lazy-loaded (`loadMermaid()`) only when a lesson has diagrams.

## Content

- `content/syllabus.json` is the source of truth for tracks → modules → lessons and **topic ownership** (`covers`). The course rule is zero repetition: each topic is taught in exactly one lesson; others link with `[text](lesson:<id>)`.
- Lessons: `content/<module-id>/NN-<lesson-id>.md`, where NN must equal the lesson's 1-based position in the syllabus (the validator enforces this; reordering means renaming files and editing the syllabus together).
- `content/AUTHORING.md` is the binding authoring spec: frontmatter (`id, title, minutes, level, certs, summary`), callouts `:::note|tip|warning|exam|lab|key|pitfall`, fenced ```` ```quiz ```` / ```` ```flashcards ```` blocks containing strict JSON (exactly 4 options, 0-based `answer`), ```` ```mermaid ```` diagrams, `title="file"` on code fences.
- Cert tags `CERT:domain`: CCAR-F uses task-statement numbers (`CCAR-F:3.2`); CCAO-F/CCDV-F/CCAR-P use the domain keys listed in AUTHORING.md and `content/certs.json` (domains + weights drive mock-exam composition and readiness).
- Exam banks: `content/exams/<CERT>.json`. Keep the correct option from being systematically the longest or shortest (`npm run bias` should show roughly 20–35% each); never reference option letters in explanations, because options are shuffled.
- In mermaid `sequenceDiagram` messages a `;` ends the statement; use commas.
- `content/exams/_ccar-f-official-guide.txt` (gitignored) is Anthropic's official CCAR-F exam guide text, used as an authoring reference.
- Facts about Claude (models, API parameters, Claude Code flags) go stale fast; lessons were verified against code.claude.com/docs and platform.claude.com/docs as of 2026-11-29. Verify before changing them.

## Deployment

`clients/web/deploy.sh` runs on the Ubuntu server from a git checkout (mirrors the Ignite deploy pattern): refuses to run as root or on macOS, `git pull --ff-only`, `npm ci` when the lockfile changed, builds via `clients/web/build.sh` into a temp dir, rsyncs to `$WEBROOT.next` and atomically swaps into `/var/www/claude-mastery`. `--setup` (and any later template change) installs `clients/web/deploy/apache-claude-mastery.conf` as `/etc/apache2/conf-available/claude-mastery.conf` (Alias + host restriction, enabled with `a2enconf`), so the existing carlevato.net site/certbot files are never edited. No backend or systemd service: the web app is fully static.
