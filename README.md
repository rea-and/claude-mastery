<div align="center">

# ✳︎ Claude Mastery

**The complete, step-by-step course for mastering Claude: Claude Code, the Claude apps, large-scale Claude architecture, and every Claude certification.**

[![Lessons](https://img.shields.io/badge/lessons-104-D97757?style=flat-square)](#the-course)
[![Words](https://img.shields.io/badge/words-295k-D97757?style=flat-square)](#the-course)
[![Flashcards](https://img.shields.io/badge/flashcards-958-D97757?style=flat-square)](#features)
[![Practice questions](https://img.shields.io/badge/practice%20questions-852-D97757?style=flat-square)](#certification-coverage)
[![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Web%20%C2%B7%20Mobile-1F1E1B?style=flat-square)](#getting-started)
[![Node](https://img.shields.io/badge/node-%E2%89%A520-5FA04E?style=flat-square&logo=node.js&logoColor=white)](#getting-started)
[![Tests](https://img.shields.io/badge/tests-54%20passing-2EA043?style=flat-square)](#testing)

[The course](#the-course) · [Screenshots](#screenshots) · [Features](#features) · [Certifications](#certification-coverage) · [Getting started](#getting-started) · [Sign-in & sync](#sign-in-and-cloud-sync) · [Deploy](#deploy-the-web-app) · [Contributing](#editing-the-content)

<br>

<img src="docs/images/dashboard.png" alt="Claude Mastery dashboard: progress ring, streak, flashcards due, learning tracks" width="900">

</div>

> **Unofficial.** Claude Mastery is an independent learning project. It is not affiliated with or endorsed by Anthropic. "Claude" is a trademark of Anthropic. See [Accuracy and disclaimer](#accuracy-and-disclaimer).

## Why this exists

Claude moves fast, and the knowledge you need is scattered: product docs, API references, engineering posts, exam guides. Claude Mastery turns it into one ordered path with **no repetition** (every topic is taught in exactly one lesson and linked from everywhere else), then makes sure it sticks with quizzes, spaced-repetition flashcards, highlights and timed mock exams for all four Claude certifications.

It is built for one person's study, so it is a real app and not a website of notes: a native Mac app and a mobile-friendly web app, sharing every line of content and UI, with progress and highlights synced between them.

## What you will be able to do

| Goal | Where it is taught |
|---|---|
| **Be completely effective as a developer using the Claude Code CLI**: memory and `CLAUDE.md` design, plan mode, TDD and review workflows, worktrees, skills, subagents, hooks, MCP, plugins, permissions and sandboxing, headless mode, CI/CD, multi-agent workflows | *Claude Code Mastery* (29 lessons) |
| **Be fluent in the other Claude tools**: claude.ai, Projects, Artifacts, connectors, Skills, Cowork, Claude in Chrome, Office and Slack, admin and privacy | *Claude Apps Fluency* (8 lessons) |
| **Architect large-scale Claude applications**: Messages API, tool use, MCP servers, prompt caching and cost, agents and orchestration, evals (including **evals inside a Claude Code SDLC**), security and governance, **platform trade-offs** (Claude API vs Bedrock vs Vertex vs Foundry) and **build-option trade-offs** (raw API vs Tool Runner vs Agent SDK vs Managed Agents vs frameworks and gateways) | *Building on the Claude Platform* (45 lessons) |
| **Pass every Claude certification**: blueprints mapped lesson by lesson, scenario walk-throughs, hands-on labs, exam technique, and 293 original practice questions | *Certification Prep* (12 lessons) + the certification centre in the app |

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/images/lesson.png" alt="A lesson in dark mode with a highlight, certification tags and a table of contents"><br><sub><b>Lessons</b>: highlights, notes, certification tags, scroll-spy table of contents</sub></td>
<td width="50%"><img src="docs/images/lesson-code.png" alt="Lesson code blocks with syntax highlighting and copy buttons"><br><sub><b>Real code</b>: syntax-highlighted, copyable, verified against current docs</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/exam.png" alt="Practice exam question with a scenario, answer feedback and question navigator"><br><sub><b>Scenario-based practice exams</b>: modelled on the real exams, with explanations</sub></td>
<td width="50%"><img src="docs/images/certs.png" alt="Certification page with readiness, practice modes and per-domain coverage"><br><sub><b>Certification centre</b>: readiness score, mock exams, domain drills, weak spots</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/flashcards.png" alt="Spaced-repetition flashcard review"><br><sub><b>Spaced repetition</b>: flashcards unlock as you complete lessons</sub></td>
<td width="50%" align="center"><img src="docs/images/mobile-dashboard.png" alt="Mobile dashboard" width="190">&nbsp;<img src="docs/images/mobile-lesson.png" alt="Mobile lesson with a highlight" width="190"><br><sub><b>Mobile</b>: the same app, responsive, installable, works offline</sub></td>
</tr>
</table>

## The course

| Track | Modules | Lessons | Study time | For |
|---|---|---|---|---|
| **Foundations** | 2 | 10 | ~5 h | Everyone: the mental model behind everything else |
| **Claude Apps Fluency** | 1 | 8 | ~4 h | Knowledge workers and the Associate exam |
| **Claude Code Mastery** | 6 | 29 | ~15 h | Developers using the Claude Code CLI |
| **Building on the Claude Platform** | 9 | 45 | ~30 h | Developers and architects building with Claude |
| **Certification Prep** | 5 | 12 | ~11 h | All four certification exams |

**104 lessons · 23 modules · ~65 hours · ~295,000 words · 165 diagrams · 559 lesson quiz questions · 958 flashcards · 293 exam-style questions.**

Every lesson has a "why it matters" opening, deep content with realistic code, `exam focus` callouts that name what the exams tend to test and the usual distractor, key takeaways, a quiz and flashcards. Lessons are tagged with the certification domains they prepare you for.

<details>
<summary><b>Full course outline</b> (click to expand)</summary>

### Foundations (10 lessons)

How Claude works and how to communicate with it. Everything else builds on this.

| Module | Lessons | Covers |
|---|---|---|
| 🧠 **How Claude Works** | 5 | LLMs from first principles · The Claude model family · Thinking, effort and speed — the concepts · Capabilities, limitations and failure modes · AI Fluency: the 4D framework |
| ✍️ **Prompt & Context Engineering** | 5 | Core prompting principles · Structure: system prompts, roles and XML · Few-shot examples done right · Reasoning and output control · Prompt chaining and context engineering |

### Claude Apps Fluency (8 lessons)

Be a power user of claude.ai, the desktop & mobile apps, Cowork, Chrome, Office and Slack integrations.

| Module | Lessons | Covers |
|---|---|---|
| 💬 **Claude Apps & Workspace Tools** | 8 | claude.ai essentials · Projects, knowledge and memory · Artifacts and published pages · Connectors, extensions and Skills in the apps · Cowork, Claude in Chrome and computer use · Claude in Office, Slack and on mobile · Team & Enterprise administration and privacy · Choosing the right Claude surface |

### Claude Code Mastery (29 lessons)

From first session to running fleets of agents in CI. Become completely effective with the Claude Code CLI.

| Module | Lessons | Covers |
|---|---|---|
| ⌨️ **Claude Code Fundamentals** | 6 | Install, authenticate and pick a surface · The interactive interface · Built-in slash commands tour · Models, effort, fast mode and permission modes · Sessions, context window and cost · Built-in tools Claude uses |
| 📚 **Memory & Project Context** | 3 | CLAUDE.md hierarchy and design · Path-scoped rules and auto memory · Prompting Claude Code effectively |
| 🔁 **Core Development Workflows** | 6 | Explore → Plan → Code → Commit · Test-driven and iterative refinement · Understanding large and unfamiliar codebases · Git, GitHub and code review · Parallel work: worktrees and multiple sessions · Debugging, refactoring and migrations |
| 🧩 **Extending Claude Code** | 6 | Skills and custom slash commands · Subagents · Hooks: deterministic control · MCP servers in Claude Code · Plugins and marketplaces · Output styles, status line and keybindings |
| 🛡️ **Configuration, Permissions & Security** | 3 | Settings hierarchy · Permissions and sandboxing · Security model and enterprise deployment |
| 🚀 **Automation, CI/CD & Scale** | 5 | Headless mode and scripting · Claude Code in CI/CD · PR babysitting, loops and schedules · Multi-agent workflows in Claude Code · From Claude Code to the Agent SDK |

### Building on the Claude Platform (45 lessons)

Architect and ship large-scale Claude applications: API, tools, MCP, agents, evals, security and enterprise architecture.

| Module | Lessons | Covers |
|---|---|---|
| 🔌 **Messages API Fundamentals** | 5 | Your first calls: SDKs, auth and the request shape · Conversations, roles and statelessness · Streaming · Errors, retries, rate limits and stop reasons · Models API, token counting and pricing math |
| 🎛️ **Model Features & Multimodality** | 4 | Adaptive thinking, effort and task budgets (API) · Structured outputs and JSON · Vision, PDFs, Files API and citations · Advanced request controls |
| 🛠️ **Tool Use Deep Dive** | 5 | How tool use works · Designing great tools · Tool Runner and the manual agent loop · Server tools: web search, web fetch, code execution · Tool search, programmatic calling, memory, computer use, advisor |
| 🔗 **Model Context Protocol** | 4 | MCP architecture and primitives · Building MCP servers · Advanced MCP: remote servers, auth and production · Integrating MCP everywhere |
| ⚡ **Context, Caching & Cost Engineering** | 5 | Prompt caching in depth · Message Batches · Managing long context: compaction, editing, threads, memory · Retrieval and knowledge systems · Cost and latency optimization |
| 🤖 **Agents & Orchestration** | 7 | Workflows vs agents: the building blocks · Designing the agent loop · The Claude Agent SDK · Claude Managed Agents · Multi-agent architecture · Reliability: errors, escalation and provenance · Agent Skills as an architecture primitive |
| 📏 **Evaluation, Testing & Observability** | 5 | Success criteria and eval design · Grading: code, models and humans · Hill-climbing and regression testing · Observability and debugging in production · Evals in a Claude Code–based SDLC |
| 🔐 **Security, Safety & Governance** | 4 | Prompt injection and untrusted content · Guardrails and safe application design · Secrets, data privacy and compliance · Organizational governance |
| 🏛️ **Enterprise Architecture & Lifecycle** | 6 | Deployment platforms and their trade-offs · How to build: SDKs, harnesses, frameworks and gateways compared · Reference architectures · Enterprise integration patterns · Lifecycle: migrations, rollout and operations · Stakeholders, ROI and enablement |

### Certification Prep (12 lessons)

Targeted review, exam strategy and practice exams for every Claude certification.

| Module | Lessons | Covers |
|---|---|---|
| 🎓 **Certification Strategy** | 2 | The Claude certification landscape · Exam technique for scenario-based questions |
| 🟢 **Associate — Foundations (CCAO-F)** | 2 | CCAO-F blueprint and review map · CCAO-F scenario drills |
| 🔵 **Developer — Foundations (CCDV-F)** | 2 | CCDV-F blueprint and review map · CCDV-F scenario drills |
| 🟣 **Architect — Foundations (CCAR-F)** | 4 | CCAR-F blueprint: every task statement · Scenario walk-throughs: support agent, code generation, research system · Scenario walk-throughs: dev productivity, CI, structured extraction · Hands-on preparation labs |
| 🟠 **Architect — Professional (CCAR-P)** | 2 | CCAR-P blueprint and review map · CCAR-P enterprise case studies |

</details>

## Certification coverage

Four proctored Claude certifications exist (delivered through Pearson, with Credly badges). Each lesson is tagged to the domains it prepares you for, and the app tracks your coverage and practice accuracy per domain.

| Certification | Audience | Exam | Domains (weight) | Questions here |
|---|---|---|---|---|
| **CCAO-F**<br>Associate — Foundations | Professionals who use Claude as a productivity tool (no coding required). | 70 items (60 scored) from Dec 7 2026 · 120 min · scaled 720/1000 | AI & Claude fundamentals; Prompting & communication; Product & feature selection; Workflows & integration; Evaluating outputs; Responsible & safe use; Troubleshooting & optimization | 60 |
| **CCDV-F**<br>Developer — Foundations | Engineers building applications with the Claude API, tool use and agents. | 70 items (60 scored) from Dec 7 2026 · 120 min · scaled 720/1000 | Applications & Integration (20%); Agents & Workflows (17%); Prompt & Context Engineering (15%); Model Selection & Optimization (12%); Eval, Testing & Debugging (10%); Tools & MCP (10%); Claude Code (8%); Security & Safety (8%) | 70 |
| **CCAR-F**<br>Architect — Foundations | Solution architects designing and building agent systems with Claude. | 60 scenario-based questions (4 of 6 scenarios) · 120 min · scaled 720/1000 | Agentic Architecture & Orchestration (27%); Tool Design & MCP Integration (18%); Claude Code Configuration & Workflows (20%); Prompt Engineering & Structured Output (20%); Context Management & Reliability (15%) | 93 |
| **CCAR-P**<br>Architect — Professional | Senior architects delivering Claude at enterprise scale. | 63 → 70 items from Dec 7 2026 · 120 min · scaled 720/1000 | Solution Design & Architecture (17%); Models, Prompting & Context Engineering (13%); Integration (19%); Evaluation, Testing & Optimisation (16%); Governance, Safety & Risk (14%); Stakeholder Communication & Lifecycle (14%); Developer Productivity & Enablement (7%) | 70 |

The CCAR-F blueprint is built from Anthropic's official exam guide (all 30 task statements, the six official scenarios, the preparation labs). For the other exams, official guides are not public, so their blueprints come from consistent third-party sources and are flagged as such in the lessons. Several exams change on 7 December 2026; the lessons cover both versions. Always check the current guide on Anthropic's Partner Academy before booking.

## Features

**Learning**
- Rich lessons: syntax-highlighted code with copy buttons, mermaid diagrams, callouts (tip, warning, **exam focus**, hands-on lab, pitfall, key takeaways), table of contents with scroll-spy
- **Highlighting** in four colours with notes (select text, or long-press on mobile), a highlights page you can filter and export to Markdown, lesson notes and bookmarks
- ⌘K full-text search over lessons and your highlights; light, dark and automatic themes; adjustable text size

**Practice**
- A quiz in every lesson, with explanations. Answer options are shuffled deterministically and quiz authoring is checked for answer-length bias, so the longest option is not a giveaway
- **Flashcards with spaced repetition**, unlocked as you complete lessons
- **Certification centre**: readiness score, timed mock exams weighted by domain and sized like the real exam, quick quizzes, domain drills, weak-spot retry, exam history

**Progress**
- Completion, module rings, day streak, an 18-week activity heatmap, resume where you left off
- **Cloud sync** of progress, highlights, notes and bookmarks between the Mac app and every browser, merged per item so nothing is lost ([details](#cloud-sync-grapesctx))
- Progress survives content updates: answers are keyed by content-derived IDs, and highlights whose text changed are kept and flagged as detached instead of disappearing

**Platforms**
- **macOS app**: native window, Keychain-stored sign-in, native menus, export and import
- **Web app**: responsive, installable (PWA), lessons load on demand, a service worker makes it work offline

## Architecture

One content set and one UI codebase, two thin shells, two small services:

```mermaid
flowchart LR
  subgraph shared["Shared"]
    CT["content/<br/>lessons, quizzes, exam banks"] --> BUILD["core/tools/build.mjs"]
    UI["core/ui<br/>ES modules, CSS"] --> BUILD
  end
  BUILD --> MAC["macOS app<br/>AppKit + WKWebView"]
  BUILD --> WEB["Web app<br/>Node server behind Apache"]
  MAC -- "OIDC + PKCE" --> ID[("GrapesID<br/>single sign-on")]
  WEB -- "OIDC, confidential client" --> ID
  MAC -- "bearer token" --> WEB
  WEB -- "app secret + user token" --> CTX[("GrapesCtx<br/>per-person storage")]
```

- **Build**: `core/tools/build.mjs` compiles the markdown (marked + highlight.js), bundles the UI with esbuild into one classic script, and emits content-hashed per-lesson files that load on demand. Both clients ship the same output.
- **Platform bridge**: the UI is platform-agnostic; the Mac shell injects a native message handler (storage, clipboard, file panels, sign-in, sync transport) and the web falls back to browser APIs.
- **Sync**: DOM-free three-way merge and engine (`core/ui/src/sync-*.js`), unit-tested with a simulated cloud and two devices.

## Getting started

Requires **Node.js 20+** (`npm ci` once). The Mac app also needs the Xcode command-line tools.

```sh
npm ci

# Web app: build and preview (sign-in and sync are disabled in preview)
clients/web/build.sh --serve              # http://localhost:8080/claude-mastery/

# macOS app
clients/mac/build.sh                      # -> clients/mac/dist/Claude Mastery.app
clients/mac/build.sh --install            # build and copy to /Applications
```

> The production apps require signing in with GrapesID (below). The preview server and its `AUTH_DISABLED` mode exist only for local development and are refused in production.

### Testing

```sh
npm test      # content validation (108 files) + 54 tests: merge/engine unit tests and server tests
npm run e2e   # macOS: two isolated browsers syncing through the real UI, server and GrapesCtx
```

The server tests run against a fake GrapesID and either a fake GrapesCtx or, when its binary is built next to this repo, the **real Rust GrapesCtx**.

## Sign-in and cloud sync

### Sign-in (GrapesID)

Both clients require signing in with **GrapesID** ([account.carlevato.net](https://account.carlevato.net), OpenID Connect) before the course opens. This is a personal project wired to the author's own GrapesID instance; it is only tested against GrapesID (Zitadel) and the issuer is configurable (`GRAPESID_ISSUER`).

- **Web**: a small dependency-free Node server (`clients/web/server`) runs the sign-in as a confidential client (Authorization Code + PKCE, verified ID token, email-verified gate) and serves the app only to signed-in sessions. Sessions live in an encrypted server-side store; the browser only holds an opaque cookie. Optional `ALLOWED_USERS` limits access to specific accounts.
- **macOS**: a native public client. The sign-in runs in the system browser (`ASWebAuthenticationSession`, PKCE), so it shares your GrapesID session. The session is stored in the Keychain and refreshed automatically; if you are offline, the last session keeps working.
- Signing out also ends the GrapesID session.

<details>
<summary>Registering the apps with GrapesID</summary>

On the GrapesID server (`~/projects/grapes-id`):

```sh
# web: prints the GRAPESID_* settings for clients/web/.env. register-app keeps only the origin of the URL,
# so the path goes in --callback and --logout-redirect; --refresh lets cloud sync outlive the access token.
scripts/register-app.mjs claude-mastery https://carlevato.net \
  --callback /claude-mastery/api/auth/grapesid/callback --logout-redirect https://carlevato.net/claude-mastery/ --refresh

# macOS: prints a client id; put it in clients/mac/grapesid.conf (GRAPESID_MAC_CLIENT_ID) and rebuild
scripts/register-app.mjs claude-mastery-mac --type native \
  --redirect net.carlevato.claude-mastery:/oauth2redirect --logout-redirect net.carlevato.claude-mastery:/logout
```

`clients/web/deploy.sh` does the web registration itself when GrapesID runs on the same machine.
</details>

### Cloud sync (GrapesCtx)

Progress, highlights, notes and bookmarks are saved to your account in **GrapesCtx** (one private 5 MB space per person per app) and kept in sync between the Mac app and every browser. Theme, text size and scroll position stay per device.

- **How it works**: GrapesCtx is backend-only (it needs the app secret plus your GrapesID access token), so the web server calls it for you and holds your tokens server-side, refreshing them automatically. The Mac app sends its own access token to the same server, which forwards it, so both end up in the same space.
- **Merging, not overwriting**: each item is merged three-way against the last synced copy, so highlights from your phone and quiz answers from your Mac both survive, and deletions (a removed highlight, a retried quiz) propagate. Conflicts resolve per item: the later answer or review wins, notes edited on two devices are both kept, and a delete never discards an edit made elsewhere.
- **When**: at launch, about 10 seconds after a change, every 90 seconds while open, and when you return to the app or come back online. The status shows under your name; Settings has *Sync now*, an on/off switch, storage use and *Delete cloud copy*.
- **Safety rails**: a device holding another account's progress asks before merging; importing a backup only ever adds to the cloud; a cloud copy written by a newer app version is never overwritten.

When GrapesCtx runs on the same machine, `clients/web/deploy.sh` registers the app with it and fills in `GRAPES_CTX_*` itself. Otherwise run `scripts/app.sh add claude-mastery` on the GrapesCtx server and paste the three printed lines into `clients/web/.env`. Without them everything works, just without sync.

## Deploy the web app

Target: an Ubuntu server running Apache with HTTPS, serving `https://carlevato.net/claude-mastery/`. Prerequisites: git, Node.js 20+, Apache with `mod_proxy`, and sudo for your user.

```sh
# on the server, once
git clone https://github.com/rea-and/claude-mastery.git ~/claude-mastery && cd ~/claude-mastery
clients/web/deploy.sh --setup     # creates clients/web/.env (with a session secret); fill in anything it could not
clients/web/deploy.sh --setup     # again: build, systemd unit, Apache conf snippet, start, health checks

# every update (after pushing from your laptop)
ssh <server> 'cd ~/claude-mastery && clients/web/deploy.sh'
```

The script pulls (fast-forward only), installs dependencies when the lockfile changed, validates the content, builds and swaps the new build in atomically, keeps the `claude-mastery` systemd unit (a hardened service on `127.0.0.1:8791`) and an Apache proxy snippet in sync, restarts, and checks that anonymous visitors are sent to sign-in. Your existing Apache site and certbot files are never edited. Options: `--no-pull`, `--host <name>`, `--path <url-path>`.

## Repository layout

| Path | Purpose |
|---|---|
| `content/` | **Shared course content**: `syllabus.json`, lessons (`<module>/NN-<lesson>.md`), `exams/<CERT>.json`, `certs.json`, `AUTHORING.md` (the authoring spec) |
| `core/ui/` | **Shared UI**: `index.html`, `login.html`, `app.css`, and `src/` (ES modules bundled by esbuild) |
| `core/tools/` | `build.mjs`, `validate.mjs`, `bias.mjs` (quiz answer-length bias), `snap.swift`, `seed-state.mjs`, `screenshots.sh` (offscreen UI snapshots; they generate the screenshots above) |
| `core/tests/` | Unit tests for the sync merge and engine |
| `docs/images/` | README screenshots, regenerated with `core/tools/screenshots.sh` |
| `clients/mac/` | Native shell (`main.swift`), GrapesID client + Keychain (`GrapesID.swift`), `build.sh` |
| `clients/web/` | Node server (sign-in, sessions, GrapesCtx sync API, static files) and its tests, `build.sh`, `deploy.sh`, `deploy/` (systemd, Apache), `public/` (PWA manifest, icons, service worker) |

## Editing the content

1. Edit or add markdown under `content/` following [`content/AUTHORING.md`](content/AUTHORING.md). For a new lesson, add it to `content/syllabus.json` first, which also assigns the topic to exactly one lesson.
2. Run `npm run validate` (and `npm run bias` if you touched quizzes).
3. Rebuild the client(s).

`CLAUDE.md` documents the architecture and the easy-to-break parts for anyone (human or Claude Code) working in the repo.

## Accuracy and disclaimer

Claude changes quickly. Lessons were written and verified against the official documentation ([code.claude.com/docs](https://code.claude.com/docs), [platform.claude.com/docs](https://platform.claude.com/docs)) as of **November 2026**; where sources disagreed or something could not be verified, the lesson says so. Practice questions are original (none are copied from published exams) and were audited for correctness and answer-length bias. Exam information that comes from third-party sources is marked as such. Verify flags, prices, limits and exam details against the official pages, and check Anthropic's Partner Academy for the current exam guides, before relying on them.

No open-source licence has been chosen for this repository yet.
