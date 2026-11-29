# Claude Mastery

A complete, step-by-step course for becoming:

- **fully effective as a developer using the Claude Code CLI**,
- **a fluent user of the Claude apps** (claude.ai, Projects, Artifacts, Cowork, Chrome, Office, Slack),
- **an architect of large-scale Claude-based applications** (API, tool use, MCP, agents, evals, security, enterprise platforms),
- **ready for every Claude certification**: Associate (CCAO-F), Developer (CCDV-F), Architect Foundations (CCAR-F) and Architect Professional (CCAR-P).

It comes as two clients with identical content and UI:

| Client | What | Where progress is stored |
|---|---|---|
| **macOS app** (`clients/mac`) | Native AppKit + WKWebView app | `~/Library/Application Support/Claude Mastery/state.json` |
| **Web app** (`clients/web`) | Static, responsive site for desktop and mobile, installable as a PWA, works offline, served at https://carlevato.net/claude-mastery/ | Browser localStorage |

Progress can be moved between clients with **Settings → Export / Import**.

## The course

5 tracks · 23 modules · 104 lessons (~295k words) · ~960 flashcards · 293 practice-exam questions · 165 diagrams.

| Track | Modules |
|---|---|
| Foundations | How Claude works · Prompt & context engineering |
| Claude Apps Fluency | Claude apps & workspace tools |
| Claude Code Mastery | Fundamentals · Memory & project context · Core workflows · Extending (skills, subagents, hooks, MCP, plugins) · Configuration & security · Automation, CI/CD & scale |
| Building on the Claude Platform | Messages API · Model features · Tool use · MCP · Context, caching & cost · Agents · Evals (incl. evals in a Claude Code SDLC) · Security & governance · Enterprise architecture (incl. platform and build-option trade-offs) |
| Certification Prep | Strategy & exam technique · CCAO-F · CCDV-F · CCAR-F (every task statement, six scenarios, labs) · CCAR-P |

No topic is taught twice: `content/syllabus.json` assigns each topic to exactly one lesson, and other lessons link to it.

## Features

- Rich lessons: syntax-highlighted code with copy buttons, mermaid diagrams, callouts (tip, warning, **exam focus**, lab, pitfall, key takeaways), table of contents with scroll-spy
- **Highlighting** in four colours with notes (select text, or long-press on mobile); a highlights page you can filter and export to Markdown
- Lesson notes, bookmarks, reading progress, resume where you left off
- **Progress tracking**: completion, module rings, streak, 18-week activity heatmap
- A quiz in every lesson; **flashcards** with spaced repetition, unlocked as you complete lessons
- **Certification centre**: lessons tagged to exam domains, per-domain coverage, a readiness score, timed mock exams weighted by domain, quick quizzes, domain drills, weak-spot retry, exam history
- Fast on mobile: lessons, search index and diagram library load on demand; a service worker caches what you open (or everything, from Settings) for offline study
- Progress survives content updates: quiz answers and flashcard schedules are keyed by content-derived IDs, and highlights whose text changed are kept and flagged as detached
- ⌘K full-text search over lessons and your highlights; light, dark and auto themes; adjustable text size

## Build & run

Requires Node.js 20+ (`npm ci` once).

```sh
# macOS app (requires Xcode command-line tools)
clients/mac/build.sh             # → clients/mac/dist/Claude Mastery.app
clients/mac/build.sh --install   # build and copy to /Applications

# Web app
clients/web/build.sh             # → clients/web/dist
clients/web/build.sh --serve     # preview at http://localhost:8080/claude-mastery/
```

## Deploy the web app (Ubuntu + Apache)

Prerequisites on the server: git, Node.js 20+, Apache with HTTPS already working for carlevato.net, rsync, and sudo for your user.

```sh
# on the server, once
git clone <this-repo> ~/claude-mastery && cd ~/claude-mastery
clients/web/deploy.sh --setup     # build, publish to /var/www/claude-mastery, enable the Apache conf snippet

# every update (after pushing from your laptop)
ssh <server> 'cd ~/claude-mastery && clients/web/deploy.sh'
```

The script pulls (fast-forward only), installs dependencies when the lockfile changes, validates content, builds, swaps the new version in atomically and health-checks `https://carlevato.net/claude-mastery/`. It adds `/etc/apache2/conf-available/claude-mastery.conf` (an Alias restricted to carlevato.net) and never edits your existing site or certbot files. Options: `--no-pull`, `--host <name>`, `--path <url-path>`, and `WEBROOT=/other/dir`.

## Repository layout

| Path | Purpose |
|---|---|
| `content/` | **Shared course content**: `syllabus.json`, lessons (`<module>/NN-<lesson>.md`), `exams/<CERT>.json`, `certs.json`, `AUTHORING.md` (the authoring spec) |
| `core/ui/` | **Shared UI** used by both clients: `index.html`, `app.css`, and `src/` (ES modules bundled into `app.js` by esbuild) |
| `core/tools/` | `build.mjs` (content + UI → static bundle with lazily loaded, content-hashed lesson files), `validate.mjs`, `bias.mjs` (quiz answer-length bias), `snap.swift` (offscreen UI snapshots) |
| `clients/mac/` | `main.swift` (native shell: persistence, clipboard, export/import, menus), `make-icon.swift`, `build.sh` |
| `clients/web/` | `build.sh`, `deploy.sh`, `deploy/apache-claude-mastery.conf`, `public/` (PWA manifest, icons) |

## Editing content

1. Edit or add markdown under `content/` following `content/AUTHORING.md`. For a new lesson, add it to `content/syllabus.json` first.
2. Run `npm run validate` (and `npm run bias` if you touched quizzes).
3. Rebuild the client(s).

Claude changes quickly. Lessons were verified against the official docs (code.claude.com/docs, platform.claude.com/docs) as of November 2026, and exam blueprints against the information available then. Check the current exam guides on Anthropic's Partner Academy before booking an exam.
