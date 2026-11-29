# Claude Mastery

A complete, step-by-step course for becoming:

- **fully effective as a developer using the Claude Code CLI**,
- **a fluent user of the Claude apps** (claude.ai, Projects, Artifacts, Cowork, Chrome, Office, Slack),
- **an architect of large-scale Claude-based applications** (API, tool use, MCP, agents, evals, security, enterprise platforms),
- **ready for every Claude certification**: Associate (CCAO-F), Developer (CCDV-F), Architect Foundations (CCAR-F) and Architect Professional (CCAR-P).

It comes as two clients with identical content and UI, both behind GrapesID single sign-on:

| Client | What | Where progress is stored |
|---|---|---|
| **macOS app** (`clients/mac`) | Native AppKit + WKWebView app | `~/Library/Application Support/Claude Mastery/state.json` |
| **Web app** (`clients/web`) | Responsive site for desktop and mobile, installable as a PWA, works offline, served at https://carlevato.net/claude-mastery/ by a small Node server | Browser localStorage |

With cloud sync (below) progress follows you between the Mac app and every browser. **Settings → Export / Import** makes a manual backup.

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

## Build, run & test

Requires Node.js 20+ (`npm ci` once).

```sh
# macOS app (requires Xcode command-line tools)
clients/mac/build.sh             # → clients/mac/dist/Claude Mastery.app
clients/mac/build.sh --install   # build and copy to /Applications

# Web app
clients/web/build.sh             # → clients/web/dist
clients/web/build.sh --serve     # preview at http://localhost:8080/claude-mastery/ (sign-in and sync disabled)

npm test                         # content validation + sync/merge unit tests + server tests (real GrapesCtx if its binary is built)
npm run e2e                      # macOS: two browsers syncing through the real UI, server and GrapesCtx
```

## Sign-in (GrapesID)

Both clients require signing in with **GrapesID** (https://account.carlevato.net, OpenID Connect) before the course opens.

- **Web:** a small Node server (`clients/web/server`, no dependencies) runs the sign-in as a confidential client and serves the app only to signed-in sessions (HMAC-signed, HttpOnly cookie, 30 days). Visitors without a session are redirected to the sign-in page. Optional `ALLOWED_USERS` limits access to specific accounts.
- **macOS:** a native public client. The sign-in runs in the system browser (`ASWebAuthenticationSession`, PKCE), so it shares your GrapesID session. The session is stored in the Keychain and refreshed at launch; if you're offline, the last session keeps working.
- Sign out from the sidebar, from Settings, or (on the Mac) from the app menu. Signing out also ends the GrapesID session.

Register both apps once, on the GrapesID server (`~/projects/grapes-id`):

```sh
# web: prints GRAPESID_ISSUER / GRAPESID_CLIENT_ID / GRAPESID_CLIENT_SECRET for clients/web/.env on the web server.
# register-app keeps only the origin of the URL, so the path goes in --callback and --logout-redirect; --refresh lets
# cloud sync outlive the access token. (clients/web/deploy.sh does all of this for you when GrapesID runs on the same machine.)
scripts/register-app.mjs claude-mastery https://carlevato.net \
  --callback /claude-mastery/api/auth/grapesid/callback --logout-redirect https://carlevato.net/claude-mastery/ --refresh

# macOS: prints a client id: put it in clients/mac/grapesid.conf (GRAPESID_MAC_CLIENT_ID) and rebuild
scripts/register-app.mjs claude-mastery-mac --type native \
  --redirect net.carlevato.claude-mastery:/oauth2redirect --logout-redirect net.carlevato.claude-mastery:/logout
```

## Cloud sync (GrapesCtx)

Progress, highlights, notes and bookmarks are saved to your account in **GrapesCtx** (https://ctx.carlevato.net, one private 5 MB space per person per app) and kept in sync between the Mac app and every browser. Theme, text size and scroll position stay per device.

- **How it works:** GrapesCtx is backend-only (it needs the app secret plus your GrapesID access token), so the web server calls it for you and holds your tokens server-side (encrypted session store, refreshed automatically). The Mac app sends its own access token to the same server, which forwards it, so both end up in the same space.
- **Merging, not overwriting:** each item is merged three-way against the last synced copy, so highlights from your phone and quiz answers from your Mac both survive, and deletions (a removed highlight, a retried quiz) propagate. Conflicts resolve per item: the later answer or review wins, notes edited on two devices are both kept, a delete never discards an edit made elsewhere.
- **When:** at launch, about 10 seconds after a change, every 90 seconds while open, when you return to the app or come back online. Status is shown under your name; Settings has Sync now, on/off, storage use, and "Delete cloud copy" (devices keep their data and re-upload it, unless sync is off).
- **Safety rails:** a device that holds another account's progress asks before merging; importing a backup only ever adds to the cloud; a cloud copy written by a newer app version is never overwritten.

When GrapesCtx runs on the same machine as the web server (`~/projects/grapes-apps-ctx`, or `GRAPES_CTX_DIR`), `clients/web/deploy.sh` registers the app with it and fills in `GRAPES_CTX_*` in `clients/web/.env` itself (an app whose secret we don't hold gets a new one). Otherwise run `scripts/app.sh add claude-mastery` on the GrapesCtx server and paste the three printed lines into `.env`. Without the `GRAPES_CTX_*` settings everything works, just without sync.

## Deploy the web app (Ubuntu + Apache)

Prerequisites on the server: git, Node.js 20+, Apache with HTTPS already working for carlevato.net (mod_proxy available), and sudo for your user.

```sh
# on the server, once
git clone https://github.com/rea-and/claude-mastery.git ~/claude-mastery && cd ~/claude-mastery
clients/web/deploy.sh --setup     # creates clients/web/.env (with a session secret) and stops: add the GRAPESID_* and GRAPES_CTX_* lines
clients/web/deploy.sh --setup     # again: build, systemd unit, Apache conf snippet, start, health checks

# every update (after pushing from your laptop)
ssh <server> 'cd ~/claude-mastery && clients/web/deploy.sh'
```

The script:

1. Pulls (fast-forward only) and installs dependencies when the lockfile changes.
2. Validates the content and builds, swapping the new build in atomically.
3. Keeps the `claude-mastery` systemd unit in sync. The unit runs on `127.0.0.1:8791`; change the port with `PORT` in `.env`.
4. Restarts the service and checks that `https://carlevato.net/claude-mastery/` sends anonymous visitors to sign-in.

Apache gets a proxy snippet in `/etc/apache2/conf-available/claude-mastery.conf`, restricted to carlevato.net; your existing site and certbot files are not edited. Options: `--no-pull`, `--host <name>`, `--path <url-path>`.

## Repository layout

| Path | Purpose |
|---|---|
| `content/` | **Shared course content**: `syllabus.json`, lessons (`<module>/NN-<lesson>.md`), `exams/<CERT>.json`, `certs.json`, `AUTHORING.md` (the authoring spec) |
| `core/ui/` | **Shared UI** used by both clients: `index.html`, `app.css`, and `src/` (ES modules bundled into `app.js` by esbuild) |
| `core/tests/` | Unit tests for the sync merge and engine (`npm test`) |
| `core/tools/` | `build.mjs` (content + UI → static bundle with lazily loaded, content-hashed lesson files), `validate.mjs`, `bias.mjs` (quiz answer-length bias), `snap.swift` (offscreen UI snapshots) |
| `clients/mac/` | `main.swift` (native shell: persistence, clipboard, export/import, menus), `GrapesID.swift` (native OIDC client + Keychain), `grapesid.conf`, `make-icon.swift`, `build.sh` |
| `clients/web/` | `server/` (Node server: GrapesID sign-in, session store, GrapesCtx sync API, static files; `server/tests` for its tests), `build.sh`, `deploy.sh`, `deploy/` (systemd unit, Apache snippet), `.env.example`, `public/` (PWA manifest, icons, service worker) |

## Editing content

1. Edit or add markdown under `content/` following `content/AUTHORING.md`. For a new lesson, add it to `content/syllabus.json` first.
2. Run `npm run validate` (and `npm run bias` if you touched quizzes).
3. Rebuild the client(s).

Claude changes quickly. Lessons were verified against the official docs (code.claude.com/docs, platform.claude.com/docs) as of November 2026, and exam blueprints against the information available then. Check the current exam guides on Anthropic's Partner Academy before booking an exam.
