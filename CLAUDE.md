# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Git identity (important)

All commits in this repo are authored as **Andrea Carlevato <andrea.carlevato+github@gmail.com>** (GitHub account `rea-and`). Never add `Co-Authored-By`, `Claude-Session` or any other Claude/Anthropic attribution to commit messages or PR descriptions, and do not override the author. `andrea.carlevato@gmail.com` is linked to a different GitHub account (`rea-and-zz`): a commit with it shows up as a foreign contributor. `.githooks/` enforces this (rejects other author emails, strips Claude trailers); `npm ci` and `clients/web/deploy.sh` enable it with `git config core.hooksPath .githooks`, and `.claude/settings.json` turns off Claude Code's attribution. Before the first commit in a fresh clone, make sure `git config user.email` is the address above.

## What this is

Claude Mastery is a course app (≈104 lessons, flashcards, practice exams for the four Claude certifications) shipped as two clients that share **all** content and **all** UI code:

- `clients/mac/`: native macOS app (AppKit window + WKWebView, `main.swift`).
- `clients/web/`: responsive web app at `https://carlevato.net/claude-mastery/`, served by a small Node server.

Both require GrapesID sign-in (OIDC, `https://account.carlevato.net`; integration guide in `~/Projects/grapes-id/INTEGRATION.md`).

## Commands

```sh
npm ci                                   # once (marked, highlight.js, mermaid, gray-matter, esbuild)
npm run validate                         # validate every lesson + exam bank
npm test                                 # validate + node --test: core/tests (merge/engine) and clients/web/server/tests (needs no network)
npm run e2e                              # macOS only: builds the web client, drives two WebKit "devices" through sign-in and sync
node core/tools/validate.mjs content/m07-cc-extending/03-cc-hooks.md   # validate specific files
node core/tools/build.mjs /tmp/out        # build the shared bundle only (fails on content/JS errors)
npm run bias                             # answer-length bias report for quizzes/exam banks
core/tools/screenshots.sh                # macOS only: regenerate docs/images (README screenshots) from a seeded state; rerun after UI changes
clients/web/build.sh                     # → clients/web/dist (static)
clients/web/build.sh --serve [port]      # preview at http://localhost:8080/claude-mastery/ (AUTH_DISABLED=1)
clients/mac/build.sh [--open|--install]  # → clients/mac/dist/Claude Mastery.app (macOS only)
clients/web/deploy.sh [--setup|--no-pull]   # ON THE UBUNTU SERVER: pull, build, publish to /var/www/claude-mastery
```

`validate.mjs` is the content gate (both build scripts run it and abort on errors); sync logic is covered by `npm test` (the server tests also run against the real GrapesCtx Rust binary at `../grapes-apps-ctx/target/debug/grapes-ctx` or `$GRAPES_CTX_BIN` when present, else a fake), and `core/tools/build.mjs` exits non-zero on broken quiz/flashcard JSON or `lesson:` links. UI changes can be checked offscreen on macOS with `core/tools/snap.swift` (renders a built folder at a given route and size, runs JS, saves a PNG, e.g. 390×844 for mobile). CSS transitions don't advance in its offscreen window.

## Architecture

**One build, two shells.** `core/tools/build.mjs <out> [--extra dir]` compiles `content/` (markdown → HTML with marked + highlight.js at build time), bundles the UI (`core/ui/src/*.js` ES modules → one classic-script `app.js` via esbuild, so it also runs from `file://` in the mac shell), copies `core/ui/{index.html,app.css}` and vendor assets, and writes:
- `content.js`: `window.COURSE` = syllabus, certs, lesson *metadata* (incl. quiz items), exam banks, flashcards (~1 MB);
- `lessons/<id>.<hash>.js`: one file per lesson calling `window.__lesson(id, {html, toc})`, loaded on demand (`course.js: lessonBody`);
- `search.<hash>.js`: `window.__search([[id, text]…])`, loaded on first search.
Hashed files are immutable (Apache caches them for a year; the web service worker caches them cache-first and prunes unreferenced ones). The mac build bundles the output folder into `Contents/Resources/web`; the web build adds `clients/web/public` (PWA manifest, icons, `sw.js`). Never put client-specific code in `content/`.

**Platform abstraction** (`core/ui/src/platform.js`). The mac shell injects a `window.webkit.messageHandlers.bridge` handler and `window.__SAVED_STATE__` (from `~/Library/Application Support/Claude Mastery/state.json`). `bridge(type, payload)` returns false on the web, which falls back to localStorage, Blob downloads, file input and the Clipboard API. Bridge message types: `save`, `copy`, `export`, `import`, `signin`, `signout` (handled in `clients/mac/main.swift`, which calls back `window.__importState`). `<html>` gets `is-mac`/`is-web` and `is-touch` classes; mobile layout is the `@media (max-width: 860px)` block at the end of `core/ui/app.css`. Layout lives in CSS classes; the only inline styles left are data-driven CSS variables (`--c`, bar widths). The mac shell accepts `--route=#/…` and `--eval=<js>` for testing.

**UI modules** (`core/ui/src`): `main.js` (boot, view registration, global keys) · `router.js` (hash routes `#/`, `#/lesson/<id>?hl=|q=|sec=`, `#/module/<id>`, `#/certs`, `#/cert/<CERT>`, `#/exam/<CERT>/<full|quick|domain|missed>[/<domain>]`, `#/review`, `#/highlights`, `#/settings`; `current.token` lets async views detect navigation) · `state.js` (single persisted `state` object, schema `version` + migrations) · `course.js` (index, lazy loaders, `shuffleQ`) · `highlights.js` (engine + toolbar) · `widgets.js` (quiz/flashcards/copy) · `views/*`. Things that are easy to break:
- **Stable IDs.** Quiz questions and flashcards get content-derived ids at build time (`<lesson>#q<sha1(question)[:8]>`, `<lesson>#c<sha1(front)[:8]>`, or an explicit `"id"` in the JSON). Stored answers/SRS schedules are keyed by these. Rewording a question gives it a new id (its old answer is dropped); add `"id"` with the old value to keep it. State v1 used positional ids; `state.js: migrate()` maps them.
- **Highlights** are text offsets + quote + 40-char prefix/suffix over the lesson's text nodes, *excluding* `.quiz, .flashcards, .diagram, figcaption` (`SKIP`). `locate()` re-anchors by quote and self-heals offsets; unresolvable ones get `detached: true` (shown in the lesson and on the highlights page, never deleted automatically).
- **Quiz/exam options are shuffled deterministically** per question (`shuffleQ`, seeded by question text); stored answers use the displayed index.
- Mermaid is lazy-loaded (`loadMermaid()`) only when a lesson has diagrams. Mock exams use `examItems`/`examMinutes` from `content/certs.json`.

## Content

- `content/syllabus.json` is the source of truth for tracks → modules → lessons and **topic ownership** (`covers`). The course rule is zero repetition: each topic is taught in exactly one lesson; others link with `[text](lesson:<id>)`.
- Lessons: `content/<module-id>/NN-<lesson-id>.md`, where NN must equal the lesson's 1-based position in the syllabus (the validator enforces this; reordering means renaming files and editing the syllabus together).
- `content/AUTHORING.md` is the binding authoring spec: frontmatter (`id, title, minutes, level, certs, summary`), callouts `:::note|tip|warning|exam|lab|key|pitfall`, fenced ```` ```quiz ```` / ```` ```flashcards ```` blocks containing strict JSON (exactly 4 options, 0-based `answer`), ```` ```mermaid ```` diagrams, `title="file"` on code fences.
- Cert tags `CERT:domain`: CCAR-F uses task-statement numbers (`CCAR-F:3.2`); CCAO-F/CCDV-F/CCAR-P use the domain keys listed in AUTHORING.md and `content/certs.json` (domains + weights drive mock-exam composition and readiness).
- Exam banks: `content/exams/<CERT>.json`. Keep the correct option from being systematically the longest or shortest (`npm run bias` should show roughly 20–35% each); never reference option letters in explanations, because options are shuffled.
- In mermaid `sequenceDiagram` messages a `;` ends the statement; use commas.
- `content/exams/_ccar-f-official-guide.txt` (gitignored) is Anthropic's official CCAR-F exam guide text, used as an authoring reference.
- Facts about Claude (models, API parameters, Claude Code flags) go stale fast; lessons were verified against code.claude.com/docs and platform.claude.com/docs as of 2026-11-29. Verify before changing them.

## Authentication (GrapesID)

- **Web** (`clients/web/server/index.js`, zero deps): confidential OIDC client using the vendored `server/grapesid.js` (copied from `grapes-id/clients/node/grapesid.js`; local change: `finishLogin` returns `emailVerified`). Routes under `PUBLIC_URL` (`/claude-mastery`): `api/auth/grapesid/start`, `api/auth/grapesid/callback`, `api/logout` (POST, returns the end-session URL), `api/me`, `api/health`, `api/sync*`. Sessions live in the encrypted server-side store (`data/sessions.enc`), referenced by the opaque `cm_session` cookie. Only `login(.html)`, `login.js`, `app.css`, `manifest.webmanifest`, `icons/*` are public; anonymous HTML requests get 302 to `login`, others 401. It refuses to start without GrapesID settings unless `AUTH_DISABLED=1` (local preview only; rejected with `NODE_ENV=production`). Config: `clients/web/.env` (see `.env.example`, gitignored).
- **macOS** (`clients/mac/GrapesID.swift`): native public client (PKCE, `ASWebAuthenticationSession`, redirect `net.carlevato.claude-mastery:/oauth2redirect`), session in the Keychain, refreshed at launch (`invalid_grant` → sign-in; network errors → keep the session offline). Checks ID-token claims (iss, aud/azp, exp, nonce, email_verified), not the signature, as GrapesID allows for native apps. `main.swift` loads `login.html` until signed in, then `index.html` with `window.__AUTH__` injected. Config: `clients/mac/grapesid.conf` → Info.plist keys `GrapesID*`.
- **Shared UI**: `core/ui/login.html` + `login.js` (button → `api/auth/grapesid/start` on the web, bridge `signin` on the mac). `platform.js: currentUser()/signOut()/checkSession()`; signing out on the web also deletes the service-worker cache.

## Cloud sync (GrapesCtx)

GrapesCtx (`~/Projects/grapes-apps-ctx`, see its INTEGRATION.md) is per-person, per-app file storage, **backend-only** (app secret + the person's GrapesID *access* token as `X-User-Token`). We store one file, `progress.json` (`{app:'claude-mastery', v:1, updated, data}`), per person.
- **Server** (`clients/web/server`): `sessions.js` (server-side sessions, tokens AES-GCM-encrypted at rest with a key from `SESSION_SECRET`; the cookie is an opaque id), `ctx.js` (GrapesCtx client), `sync.js` (narrow facade: `GET/PUT/DELETE api/sync`, `GET api/sync/info`; ETag/`If-Match` passthrough; cookie sessions refresh their access token and retry once on a user-token 401, deduplicated via `staleToken`; `Authorization: Bearer` callers (the mac app) are checked with GrapesID userinfo and `ALLOWED_USERS`; cookie PUT/DELETE need the `X-CM-Sync: 1` header and same origin). Vendored `grapesid.js` gained `refreshTokens`, `userinfo` and `offline_access` (`GRAPESID_OFFLINE_ACCESS`).
- **Never compress `/api/` in Apache** (`SetEnvIf Request_URI "/api/" no-gzip` in the snippet): `mod_deflate` rewrites the ETag of a compressed response (`"abc"` → `"abc-gzip"`), the client sends it back in `If-Match`/`If-None-Match`, GrapesCtx no longer recognises it, and every upload fails with 412 (shown in the app as "Uploads keep being refused"). `sync.js: normalizeEtag` also maps `-gzip`/`W/` back as a second line of defence. `tests/apache.test.mjs` runs a real Apache with the production snippet (skipped if Apache isn't installed); the in-process server tests bypass Apache, which is how this slipped through the first time.
- **Client** (`core/ui/src`): `sync-merge.js` (pure three-way merge over `SYNCED` fields; keys changed on one side win, a modification beats a delete, per-collection resolvers that must stay idempotent: later `at`/`modified` wins, notes concatenate once, activity takes max) and `sync-engine.js` (GET with If-None-Match → merge against `state.sync.base` → apply → PUT with If-Match, retry on 412; invariant: `base` is exactly the cloud document at `etag`, advanced only after a successful no-op or PUT) are DOM-free and unit-tested. `sync.js` schedules (debounce 10 s, min gap 30 s, poll 90 s, online/visibility), applies results in place, guards account switches (`state.sync.sub`), and exposes Settings actions. Anything new that must sync has to be added to `SYNCED` and given a resolver; items need a timestamp (`at`/`modified`) when conflicts matter. Not synced on purpose: settings, scroll, `lastLesson` (derived from `visited`).
- **Transport** (`platform.js: syncRequest`): web = same-origin fetch; mac = bridge message `sync` → `main.swift` calls the web backend with the keychain session's access token (refreshing through one shared in-flight `refreshSession()`, because GrapesID rotates refresh tokens), only for the two fixed endpoints of `CMSyncURL`, and answers `window.__syncResult`.

## Deployment

`clients/web/deploy.sh` runs on the Ubuntu server from a git checkout (mirrors the Ignite deploy pattern): refuses to run as root or on macOS; requires the GrapesID values in `clients/web/.env` (`--setup` creates the file with `SESSION_SECRET`; when GrapesID / GrapesCtx run on this machine it registers the app with them and fills `GRAPESID_*` / `GRAPES_CTX_*` itself (`register-app.mjs` keeps only the URL's origin, so the callback and logout paths are passed explicitly, plus `--refresh`), otherwise it stops until they're filled; `GRAPES_CTX_*` are optional but all-or-nothing); `git pull --ff-only`; `npm ci` when the lockfile changed; builds via `clients/web/build.sh` into `dist.next` and swaps it into `clients/web/dist`; installs/updates the `claude-mastery` systemd unit (`deploy/claude-mastery.service`, port 8791) and the Apache snippet `/etc/apache2/conf-available/claude-mastery.conf` (`<Location>` + ProxyPass + host restriction, enabled with `a2enconf`, so the carlevato.net site/certbot files are never edited); restarts and checks `api/health` (`"auth":true`) and that the public URL redirects anonymous visitors to `login`.
