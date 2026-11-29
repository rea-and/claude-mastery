---
id: cc-pr-automation
title: "PR babysitting, loops and schedules"
minutes: 30
level: advanced
certs: ["CCDV-F:claude-code", "CCAR-P:enablement"]
summary: "Choose and safely operate Claude Code's long-running autonomy features: /ship and /steward watches, /loop, /goal, session cron, cloud and Desktop scheduled tasks, Remote Control and cloud sessions, with guardrails that hold when nobody is watching."
---

Most of Claude Code is turn-based: you type, Claude works, Claude stops. A growing set of features break that rhythm. They keep a session working on a pull request for days, re-run a prompt every few minutes, wake up a cloud agent at 3 a.m., or let you steer a laptop session from your phone. They differ on four things: **where the work runs**, **what starts the next turn**, **whose identity and quota it uses**, and **what stops it**. If you pick the wrong one you get a loop that dies when the laptop sleeps, or a cloud job that can't see your local files. If you skip the guardrails you get an unattended agent pushing to a branch with your credentials. This lesson maps the features and gives you the operating rules for each.

:::note Scope
CI pipelines you write yourself (GitHub Actions, GitLab, `claude -p` in a job) belong to [Claude Code in CI/CD](lesson:cc-ci-cd) and [headless mode](lesson:cc-headless). One-shot local review (`/code-review`, `/security-review`) is in [Git, GitHub and code review](lesson:cc-git-github). Permission modes (auto, acceptEdits, bypassPermissions) are explained in [Models, effort, fast mode and permission modes](lesson:cc-models-modes). Here we only cover how they interact with long-running work.
:::

## The decision map

```mermaid
flowchart TD
  A[Work that should continue without you typing] --> B{"Tied to one PR?"}
  B -- yes --> C{"Want a review first?"}
  C -- yes --> SHIP["/ship"]
  C -- no --> STEW["/steward"]
  B -- no --> D{"What starts the next turn?"}
  D -- "a time interval" --> E{"Must survive laptop closed?"}
  E -- no --> LOOP["/loop or session cron"]
  E -- "yes, needs local files" --> DESK[Desktop scheduled task]
  E -- "yes, fresh clone OK" --> CLOUD["/schedule cloud task"]
  D -- "previous turn finished, until a condition holds" --> GOAL["/goal"]
  D -- "an external event" --> EV{"Into which session?"}
  EV -- "the one already open" --> CH[Channels]
  EV -- "a new cloud session" --> TRIG[Cloud task with API or GitHub trigger]
  A --> F{"Just need to steer from another device?"}
  F -- "local machine keeps running" --> RC[Remote Control]
  F -- "run it in the cloud" --> WEB["Cloud session: --cloud, --teleport"]
```

| Feature | Runs on | Next turn starts when | Identity / billing | Ends when |
|---|---|---|---|---|
| `/ship`, `/steward` | Your machine, your session | PR events (checks, comments, conflicts) | Your `gh`/`git` sign-ins, your usage | PR merged/closed, 7 days, `/ship stop`, Esc, checkout change, and more |
| PR Steward (Claude Ship agent) | Anthropic cloud session | PR events | Claude GitHub App, org usage credits | Label removed, `@claude stop` |
| `/loop` | Your machine, open session | Interval elapses (fixed or Claude-chosen) | Your session | Cancelled, Esc (self-paced only), 30-day expiry |
| `/goal` | Your session | Previous turn finishes | Your session | Evaluator says met/impossible, `/goal clear` |
| Desktop scheduled task | Your machine, no open session needed | Cron schedule | Local | You disable it |
| `/schedule` cloud task | Anthropic cloud (or self-hosted env) | Schedule, API `/fire`, GitHub event | Your claude.ai account, your connectors | One-off completes, you disable it |
| Remote Control | Your machine | You, from phone/browser | Local session | You stop the server |

## /ship and /steward: a watch on your pull request

`/ship` is the "I'm done, take it from here" command. From the CLI, in your local clone, it runs through four steps:

1. **Pull request**: it can commit your uncommitted work, push the branch and open the PR **as you**. On the default branch it commits on a new branch and switches your checkout to it.
2. **Review**: it runs [`/code-review`](lesson:cc-git-github) on the change. The effort defaults to `high`, so `/ship low` asks for a cheaper review.
3. **Watch**: the session keeps checking the PR. It works on failing checks, merge conflicts, reviewer comments and its own review findings, and pushes fixes.
4. **Merge**: you do this yourself. Claude is designed never to merge.

`/steward` skips steps 1 and 2 and starts the watch straight away. Use it on your own already-open PR when you don't want a review, or to restart a watch that ended.

```mermaid
sequenceDiagram
  participant You
  participant CC as Claude Code session
  participant GH as GitHub
  You->>CC: /ship
  CC->>GH: commit, push, gh pr create (as you)
  CC->>CC: /code-review at high effort
  loop Watch, up to 7 days
    GH-->>CC: failing check / comment / conflict
    CC->>CC: diagnose and fix
    CC->>GH: push commit, reply, resolve thread, re-request review
  end
  CC-->>You: checks green, comments answered
  You->>GH: merge
```

### Prerequisites that actually bite

- Claude Code v2.1.330 or later. GitHub CLI 2.63 or later, signed in with `gh auth login`. git 2.38 or later.
- **Permission mode.** Use auto mode if you want the watch to run unattended. In Manual or `acceptEdits` mode, Claude waits at every prompt. In `bypassPermissions` mode, **no watch starts**. `/ship` also doesn't start in plan mode.
- **It must be your PR**, with its branch checked out. If someone else's PR is open for the branch, `/ship` doesn't commit or push anything.
- Neither command exists in cloud sessions. They are terminal-CLI only. No watch starts on native Windows or in a background session.
- **What gets committed.** `/ship` can commit *all* uncommitted changes, new files included. It refuses only when a file *name* looks like a secret (such as `.env`) in a non-public repo. It does not look inside files, and a `Read(...)` deny rule does not keep a file out of the commit. Run `git status` and stash stray files (`git stash push -u -- <file>`) first.
- `/ship` proceeds without a confirmation dialog. Before the commit and before the push it shows a line ending `Esc to cancel`, and continues after a few seconds if you do nothing.

### What happens during a watch

In auto mode, Claude does all of the following without asking: works on review findings it judges real, posts one summary comment, pushes commits, merges the base branch into yours, re-runs failed checks, answers comments, resolves threads and re-requests reviews. By default it reads comments only from you and from people with write access (plus Claude's own bot on github.com). To include another bot, pass `/steward +my-lint-bot`.

Arguments combine with the effort level first, for example `/ship low 41 +my-lint-bot`:

| Argument | Meaning |
|---|---|
| `low` … `max` | Review effort for `/ship` (default `high`) |
| `41` or PR URL | Target that PR (yours, branch checked out) |
| `+botname` | Also read that bot's comments (repeat on restart) |
| `origin/main` | Base branch on non-GitHub hosts |
| `stop` | End the watch |
| `terms` | Show what Claude may do and what limits it |

To check on a watch, run `/tasks`. A running watch appears as a scheduled task whose name starts with `/steward --tend`. To end it, type `/ship stop`. If Claude is mid-turn, whatever it pushes in that turn still lands, so press `Esc` to stop the turn too. A single `Esc` or `Ctrl+C` can end a watch with no confirmation.

A watch also ends when you check out another branch, change git settings (`git push -u`, `git branch -u`), run `/clear`, `/resume` or `/branch`, start another watch or a `/loop`, the session ends, or seven days pass. Keep working in a **second clone** with its own session. Claude edits files in the same checkout as the watch.

### The guardrails, and where they leak

When Claude acts without a message from you, Claude Code **blocks** `gh`/`git` commands that merge, approve, enable auto-merge or force-push. It also narrows git/gh to a short list and refuses tools the watch doesn't need (connectors, `WebFetch`, `WebSearch`). Know where those limits stop:

- **Auto-merge.** If auto-merge is on, a fix Claude pushes can satisfy the branch rules and GitHub merges by itself. Turn it off with `gh pr merge --disable-auto <number>`.
- **You typing while Claude is idle.** The limits are off while Claude answers *your* message. In auto mode Claude may then be allowed to merge.
- **Code from others runs with your credentials.** Claude merges the base branch (including scripts that run on their own) and teammates' pushes, then runs your tests. Your hooks also run. Anyone who can merge to the repo can write `.claude/skills/steward/SKILL.md`, which the watch follows as instructions. The docs' rule is to run a watch only where you trust everyone who can merge to the base branch or push to your branch.
- **Permission interplay.** A deny rule `Bash(git push *)` stops `/ship`'s own push and prevents any watch from starting. An *ask* rule on `Bash(git push *)` doesn't match the watch's `git -c core.hooksPath=/dev/null push` form, so it adds no prompt. An ask rule on `Bash(git *)` does match, and the watch waits at each prompt even in auto mode. `PreToolUse` hooks don't apply to the gh/git commands Claude Code runs itself, and repository git hooks don't run on the watch's own fetch, merge, commit and push.
- **"Ask me first" is a request, not a control.** Typing "don't push without asking me" changes Claude's behaviour, but Claude Code doesn't enforce it. For an enforced control, use permission rules or managed settings.

Per-repo instructions for watches live in `.claude/skills/steward/SKILL.md`. The organization-level PR Steward agent reads the same file:

```markdown title=".claude/skills/steward/SKILL.md"
---
name: steward
description: How to look after pull requests in this repository
---
- Required checks: `test`, `typecheck`. Ignore `preview-deploy` failures; they are flaky infra.
- Run tests with `pnpm test --filter <package>` for the package you touched, never the whole monorepo.
- Never edit files under `migrations/`; reply to the reviewer and ask a human instead.
- Keep fix commits small; one commit per review thread.
```

Admins can switch both commands off for everyone in managed settings. `ship-local` is the skill behind `/ship`:

```json title="managed-settings.json"
{
  "skillOverrides": { "ship-local": "off", "steward": "off" },
  "env": { "CLAUDE_CODE_DISABLE_SHIP": "1" }
}
```

### /steward vs PR Steward vs Auto-fix

These are three different products, and they're easy to confuse:

- **`/steward` / `/ship`** run in *your* terminal session, act as *you*, and use *your* usage.
- **PR Steward** is a [Claude Ship](https://code.claude.com/docs/en/claude-ship) agent (public beta, Team/Enterprise). It runs in a cloud session as the **Claude GitHub App**, bills the org's usage credits, and has no spend limit until an Owner sets one. It starts on PR open/reopen/ready-for-review, depending on the repo setting. It adds the `claude-pr-steward-watching` label. Remove the label or comment `@claude stop` to halt it. Where PR Steward is already watching, `/steward` won't start a watch.
- **Auto-fix** runs in a cloud session for one PR. Turn it on in the session's Changes card or run `/autofix-pr` from your terminal on the PR branch. It needs the Claude GitHub App installed.

None of these approves or merges by design. Branch protection, required reviews and (optionally) [Claude Approvals](lesson:cc-security-enterprise) decide what merges.

:::exam
Typical item: "An unattended watch merged a PR without human review. Which control was missing?" The right answer is a repository-level control: branch protection requiring an approving review, or auto-merge disabled. The tempting distractor is a prompt instruction ("tell Claude never to merge") or a session-level ask rule. Prompts are probabilistic, and the watch already blocks merge commands. The leak came from GitHub auto-merge or branch rules that let *you* merge alone.
:::

## /loop: recurring prompts inside a session

`/loop` is a bundled skill that re-runs a prompt while the session stays open. What you pass determines the mode:

| You type | Behaviour |
|---|---|
| `/loop 5m check the deploy` | Fixed interval: converted to cron (`*/5 * * * *`) |
| `/loop check whether CI passed and address review comments` | **Self-paced**: after each iteration Claude picks a delay between 1 minute and 1 hour and prints why |
| `/loop` or `/loop 15m` | Runs the built-in **maintenance prompt** (or your `loop.md`) |

Units are `s`, `m`, `h`, `d`. Cron has one-minute granularity, so seconds round up, and odd steps like `7m` or `90m` round to the nearest clean step (Claude tells you which). The prompt can be a skill, as in `/loop 20m /review-pr 1234`. But a scheduled fire only runs skills Claude may invoke itself. Built-in commands, `disable-model-invocation: true` skills and MCP prompts arrive as plain text.

The **built-in maintenance prompt** continues unfinished work, then tends the current branch's PR (comments, failed CI, conflicts), then runs cleanup passes. Replace it with `.claude/loop.md` (project, wins) or `~/.claude/loop.md` (user). This is plain Markdown, re-read every iteration, and truncated beyond 25,000 bytes.

```markdown title=".claude/loop.md"
Check the open PR for the current branch.
- If CI is red: fetch the failing job log, find the root cause, push the smallest fix.
- If there are new review comments: address each, reply, resolve the thread.
- If nothing changed since the last iteration: reply with one line, "quiet".
Never force-push. Never touch files outside src/ and tests/.
```

**How it fires.** Underneath, Claude uses `CronCreate`, `CronList` and `CronDelete`. A session holds at most 50 tasks, each with an 8-character ID. Fires are queued between turns, never mid-response, and use local time. There is no catch-up: if three fires are missed while Claude is busy, one runs afterwards. **Jitter** spreads load. Recurring tasks run late by up to half their period, capped at 30 minutes. The exception is `*/5 * * * *`, which runs 15 seconds *early* so the 5-minute prompt cache is still warm. One-shot tasks at `:00`/`:30` can fire up to 90 seconds early, so schedule `3 9 * * *` rather than `0 9 * * *` when timing matters. Recurring tasks **expire after 30 days**. They fire once more, then delete themselves.

**Stopping.** You stop a self-paced loop with `Esc` on an empty prompt while it waits. Claude can also end it itself via `ScheduleWakeup` with `stop: true`. You stop a fixed-interval loop by asking Claude to cancel it. `Esc` does **not** stop it.

One-off reminders don't need `/loop`. Just say it: "in 45 minutes, check whether the integration tests passed" creates a single-fire task that deletes itself. To disable the scheduler entirely, set `CLAUDE_CODE_DISABLE_CRON=1`.

:::tip Prefer events to polling when you can
Polling burns tokens on "nothing changed" turns. If a script can emit lines when something happens, ask for a self-paced loop and Claude may use the **Monitor** tool to stream output instead of re-prompting. If an external system can push, use **Channels**: an MCP server, installed as a plugin, that pushes events (CI results, chat messages) into the open session. Channels are in research preview.
:::

## /goal: keep going until a condition holds

`/goal all tests in test/auth pass and lint is clean` starts a turn immediately. After every turn, a **separate evaluator model** checks the condition against what the transcript shows. If the condition isn't met, another turn starts. The goal clears when the condition is met, judged impossible, or a turn hits an error you must fix. You can also run `/goal clear`. Each session has one goal, and the condition can be up to 4,000 characters.

The evaluator doesn't run commands or read files. Write conditions that Claude's own output can prove ("`npm test` exits 0"), add constraints ("no other test file modified"), and bound it ("or stop after 20 turns"). `/goal` doesn't change permission mode. Auto mode removes per-tool prompts, and `/goal` removes per-turn prompts. A **Stop hook** is the persistent, settings-file equivalent ([hooks](lesson:cc-hooks)).

## Durable schedules: cloud and Desktop scheduled tasks

Session-scoped tasks die with the session. For anything that must run reliably, move it out.

**Cloud scheduled tasks** (formerly *routines*; research preview) are a saved configuration: a prompt, one or more GitHub repos, an environment and connectors. They run as full Claude Code cloud sessions on Anthropic infrastructure, or on your org's self-hosted environment. Create them at claude.ai/code/routines, in the Desktop app, or from the CLI with `/schedule` (alias `/routines`):

```text
/schedule daily PR review at 9am
/schedule tomorrow at 9am, summarize yesterday's merged PRs
/schedule in 2 weeks, open a cleanup PR that removes the feature flag
/schedule list
/schedule update
/schedule run
/schedule why did my nightly review do nothing this morning?
```

Key facts:

- **Triggers**: schedule (recurring or one-off), **API** (POST to the task's `/fire` endpoint with a bearer token) and **GitHub events** (pull request, release, issue, with PR filters on author, branches, labels, draft and so on). One task can combine triggers. `/schedule` creates schedule triggers. Add API triggers on the web. GitHub triggers need the Claude GitHub App installed.
- **Minimum interval is 1 hour**. Custom cron expressions that fire more often are rejected. Bare 5-field cron is in **UTC** unless prefixed `CRON_TZ=`.
- **Fresh clone each run**, so there are no local files. Claude pushes to `claude/`-prefixed branches. Network follows the environment. The Default environment is *Limited* with package managers allowed.
- **Permissions**: runs start in **auto mode** where available. A run still stops and waits on an ask-rule match or after repeated classifier blocks, and you answer from the run's session page.
- **Identity**: tasks belong to your individual account. Commits, PRs and Slack posts appear as you. All your connectors are included by default, so remove the ones the task doesn't need.
- **Fire payloads are untrusted.** The `text` field of an API fire arrives wrapped in a `<routine-fire-payload>` block labelled untrusted. Your saved prompt must explicitly opt in ("investigate the alert in the routine-fire-payload block"). A leaked token can't inject instructions directly.
- **Limits**: 100 scheduled runs per hour per account. Run now and API fires are capped at 30 per hour per task. Runs draw subscription usage, and usage credits enable overage.
- `/schedule` needs a claude.ai subscription login. It is unavailable with a Console API key, on Bedrock/Vertex/Foundry, or inside a cloud session.

```bash title="fire-from-alerting.sh"
curl -X POST "https://api.anthropic.com/v1/claude_code/routines/$TRIGGER_ID/fire" \
  -H "Authorization: Bearer $ROUTINE_TOKEN" \
  -H "anthropic-beta: experimental-cc-routine-2026-04-01" \
  -H "anthropic-version: 2023-06-01" \
  -H "Content-Type: application/json" \
  -d '{"text": "Sentry SEN-4521: NullPointerException in checkout, 212 events/5m"}'
# -> {"type":"routine_fire","claude_code_session_id":"session_...","claude_code_session_url":"https://claude.ai/code/session_..."}
```

**Desktop scheduled tasks** run on your machine from the Desktop app, with no open session needed but the machine on. They have access to local files and your MCP config. Permission prompts are configurable per task. The minimum is 1 minute when Claude sets it, or 1 hour in the forms. Choose them when the job needs your local checkout, databases or tools.

:::exam
Scheduling items test the run-location trade-off. "Nightly job must run with the laptop closed" points to a cloud scheduled task (or a CI `schedule` trigger). "Needs the local dev database" points to a Desktop task. "Poll a deploy for the next hour" points to `/loop`. A common distractor is `/loop 1d` for a long-lived nightly job. It dies with the session and expires after 30 days.
:::

## Remote Control and cloud sessions

**Remote Control** connects claude.ai/code or the Claude mobile app to a session **running on your machine**. Your filesystem, MCP servers and tools stay local. The phone or browser is only a window onto that session. It needs a claude.ai subscription (API keys unsupported), and on Team/Enterprise an Owner enables it. It is unavailable on Bedrock, Vertex or Foundry, or when `ANTHROPIC_BASE_URL` points at a gateway.

```bash
claude remote-control --name "payments-api" --spawn worktree   # server mode (alias: claude rc)
claude --remote-control "payments-api"                          # interactive session, also remote
# inside an existing session:
/remote-control payments-api                                     # alias /rc
```

Server mode waits for connections, prints a URL and shows a QR code (spacebar). `--spawn same-dir|worktree|session` controls whether on-demand sessions share the directory or get their own git worktree. `--capacity` caps concurrency (default 32). Other flags are `--permission-mode` and `--settings <file>`. With Remote Control active, `/config` can enable **Push when Claude decides** and **Push when actions required**, so your phone is notified when a long task finishes or needs approval. You can also ask "notify me when the tests finish".

**Cloud sessions** run on Anthropic infrastructure instead. `claude --cloud "fix the flaky checkout test"` creates one for the current repo. `claude --teleport` (or `/teleport`, `/tp`) pulls a cloud session's conversation and branch into your terminal. The handoff is one-way: you cannot push a local session to the cloud.

For terminal notifications without Remote Control, use a `Notification` hook ([hooks](lesson:cc-hooks)) or terminal bell settings ([customization](lesson:cc-customization)).

## Guardrails for long-running autonomy

Treat every unattended run as a small production system:

1. **Bound it.** Use the 7-day watch limit, 30-day loop expiry, `/goal ... or stop after N turns` and spend limits on PR Steward. Never rely on "it will finish".
2. **Least privilege.** Scope repos, connectors and environment network access per cloud task. Use auto mode rather than `bypassPermissions`. Add `deny` rules for irreversible actions (`Bash(git push --force *)`, production CLIs) in managed or project settings.
3. **Enforce at the right layer.** Merge safety belongs to branch protection and required reviews. Command safety belongs to permission rules and hooks. Prompts and `loop.md` shape behaviour but guarantee nothing.
4. **Mind the trust boundary.** A watch merges and runs code from anyone who can push to the branch or base. Cloud fire payloads and PR comments are untrusted input ([prompt injection](lesson:sec-prompt-injection)).
5. **Make it observable.** Use `/tasks`, `/workflows`, the run history on claude.ai, push notifications, and a one-line "quiet" output when nothing happened, so silence means "checked" rather than "dead".
6. **Isolate the checkout.** Run the watch in one clone or [worktree](lesson:cc-parallel-worktrees) and your next change in another.

:::pitfall Forgotten loops cost money
A `/loop 5m` that reads a large CI log every iteration can consume a meaningful share of a weekly limit overnight. Prefer self-paced loops (they back off when idle), have the prompt exit early on "no change", and cancel loops when the PR merges. Ask "what scheduled tasks do I have?" before walking away.
:::

:::key
- `/ship` = PR (as you) → `/code-review` (default `high`) → watch. `/steward` = watch only. Neither merges. Both need auto mode to run unattended, refuse to start in `bypassPermissions`, and end after 7 days or on merge/close.
- The watch blocks merge, approve, auto-merge and force-push when acting on its own, but GitHub auto-merge, permissive branch rules and code from other pushers can still lead to a merge. Branch protection is the real control.
- `/loop` is session-scoped: fixed interval → cron, no interval → self-paced 1m–1h, no prompt → maintenance prompt or `loop.md`. It has jitter, no catch-up, 50 tasks max and 30-day expiry.
- `/goal` re-prompts after each turn until an independent evaluator judges the condition met. A Stop hook is the persistent equivalent.
- Cloud scheduled tasks (`/schedule`) run without your machine on a fresh clone, with triggers for schedule (≥1 h, UTC cron), API `/fire` and GitHub events. They start in auto mode, and fire text arrives wrapped as untrusted.
- Remote Control is a remote window onto a *local* session. Cloud sessions run remotely, and `--teleport` brings them local.
:::

```quiz
[
  {"q": "You run /ship in a session started with --permission-mode bypassPermissions so the watch never stops for prompts. What happens?",
   "options": ["The watch runs fully unattended, which is the recommended setup", "No watch starts; use auto mode for unattended watches", "The watch runs but cannot push commits", "Claude Code silently downgrades the session to acceptEdits"],
   "answer": 1,
   "explain": "The docs state that in bypassPermissions mode no watch starts. Auto mode is the supported unattended mode: a classifier approves routine actions, and the watch's own limits block merge, approve and force-push."},
  {"q": "A team needs a job that every weeknight reads new issues, labels them and posts a Slack summary, even when every laptop is closed. Which feature fits best?",
   "options": ["/loop 1d with the triage prompt", "A Desktop scheduled task", "A cloud scheduled task created with /schedule, with the issue tracker and Slack connectors", "A /goal whose condition is 'all new issues are labelled'"],
   "answer": 2,
   "explain": "Cloud scheduled tasks run on Anthropic infrastructure without your machine. /loop dies with the session and expires after 30 days. Desktop tasks need the machine on. /goal is session-scoped and turn-driven, not time-driven."},
  {"q": "During a /steward watch, a teammate's push to your branch adds a test script that runs `gh pr merge --admin`. Why is this a real risk despite the watch's merge block?",
   "options": ["It isn't: Claude Code blocks every gh pr merge regardless of who runs it", "Only the launching command is checked; programs it starts run with your credentials and can merge", "Watches run in a sandbox with no network access", "PR Steward will revert the merge automatically"],
   "answer": 1,
   "explain": "Claude Code checks the command that starts a program (for example `npm test`) under the session's permission mode, not what that program does internally. Code from anyone who can push to the branch or base therefore runs with your gh/git credentials. That is why the docs say to run watches only where you trust all pushers and mergers."},
  {"q": "You start `/loop 5m check the deploy` and later press Esc on an empty prompt. What is the state of the loop?",
   "options": ["Stopped, with a 'Pending wakeup cancelled' notice, because Esc on an empty prompt ends any loop", "Still scheduled: fixed-interval loops must be cancelled by asking Claude (CronDelete)", "Paused until you press Esc again, after which the 5-minute schedule resumes where it left off", "Converted into a self-paced loop that picks its own next wakeup instead of every 5 minutes"],
   "answer": 1,
   "explain": "Esc stops only a self-paced loop that is waiting for its next wakeup. Fixed-interval loops and tasks you scheduled directly persist until you ask Claude to cancel them, or until the 30-day expiry."},
  {"q": "Your monitoring system fires a cloud scheduled task's /fire endpoint with an alert body in `text`. The run ignores the alert details. What is the most likely cause?",
   "options": ["The text field must be JSON, not a plain string, or the endpoint discards it before the run starts", "The saved prompt doesn't tell Claude to act on the routine-fire-payload block, so the text is treated as inert data", "API fires don't pass any payload to the session; only the saved prompt runs, so alert details must go in a connector", "The beta header was missing, so the payload was dropped"],
   "answer": 1,
   "explain": "Fire text arrives wrapped in a <routine-fire-payload> block labelled as untrusted. Claude acts on it only if the task's saved prompt opts in, for example 'Investigate the alert described in the routine-fire-payload block'."},
  {"q": "Which statement about Remote Control is correct?",
   "options": ["It moves your session to Anthropic's cloud so the laptop can be closed while the task keeps running there", "It works with Console API keys and Bedrock as well as claude.ai subscriptions, with no extra setup required", "Execution and files stay on your machine; the phone or browser is just a window onto the local session", "It requires the Claude GitHub App to be installed on the repository so the session can be relayed to you"],
   "answer": 2,
   "explain": "Remote Control sessions run locally; the claude process and the machine must stay on. Cloud sessions (--cloud, teleport) are the remote-execution option. Remote Control needs a claude.ai subscription and is unavailable with API keys or third-party providers."}
]
```

```flashcards
[
  {"front": "`/ship` vs `/steward`", "back": "`/ship`: commit/push/open PR as you → `/code-review` (default effort high) → watch. `/steward`: start the watch only, on your own open PR."},
  {"front": "What ends a /ship watch?", "back": "PR merged/closed, 7 days, `/ship stop`, Esc/Ctrl+C, checking out another branch or changing git config, `/clear` `/resume` `/branch`, session end, starting another watch or /loop, errors or usage limits."},
  {"front": "Commands a watch blocks when Claude acts on its own", "back": "gh/git merge, approve, enable auto-merge, force-push. Also restricts gh/git to a short list and refuses connectors, WebFetch, WebSearch."},
  {"front": "Where repo-specific watch / PR Steward instructions live", "back": "`.claude/skills/steward/SKILL.md`, read by both /steward watches and the PR Steward agent"},
  {"front": "`/loop` with no interval", "back": "Self-paced: Claude picks a 1 minute to 1 hour delay after each iteration (may use Monitor). Stop with Esc while waiting, or Claude calls ScheduleWakeup with stop: true."},
  {"front": "`/loop` with no prompt", "back": "Runs the built-in maintenance prompt (continue work → tend PR → cleanup), or `.claude/loop.md` / `~/.claude/loop.md` if present (project wins, 25,000-byte cap)."},
  {"front": "Session cron limits", "back": "50 tasks per session, 8-char IDs, local time, fires only between turns while idle, no catch-up, jitter up to half the period (max 30 min), recurring tasks expire after 30 days."},
  {"front": "Cloud scheduled task triggers and minimum interval", "back": "Schedule (recurring or one-off), API POST to /fire with bearer token, GitHub events (PR, release, issue). Minimum interval 1 hour; bare cron in UTC."},
  {"front": "`/goal` evaluator", "back": "A separate model checks the condition after every turn using only the transcript (it does not run commands). Clears when met, judged impossible, an error needs you, or `/goal clear`."},
  {"front": "Remote Control vs cloud session", "back": "Remote Control: local execution, remote window (`claude remote-control`, `--remote-control`, `/rc`). Cloud session: runs on Anthropic infra (`--cloud`), pull local with `--teleport`."}
]
```
