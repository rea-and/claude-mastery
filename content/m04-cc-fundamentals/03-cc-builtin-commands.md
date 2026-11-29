---
id: cc-builtin-commands
title: "Built-in slash commands tour"
minutes: 25
level: beginner
certs: ["CCDV-F:claude-code", "CCAR-F:3.1", "CCAR-F:5.4", "CCAO-F:workflows"]
summary: "Know which slash command to reach for at every stage of a session, from first setup to context management, review and recovery, and which commands are built-ins versus bundled skills."
---

Slash commands are the control surface of a Claude Code session: they switch models, free context, inspect what is loaded, configure permissions and run packaged workflows. There are more than a hundred, and the list changes with almost every release, so the goal of this lesson is not memorization but a mental map: what category of problem each command solves, the dozen you will use daily, and the handful that exams love. When in doubt, type `/` and filter, or `/help`.

## How commands work

- A command is recognized **only at the start of a message**; text after the name becomes its arguments (`/compact keep the API changes`).
- Sent while Claude is working, most commands are **queued** until the turn ends; a few run immediately (`/status`, `/tasks`, `/usage`, and setting changes like `/model`, `/effort`, `/fast`).
- The `/` menu mixes four kinds of entries: **built-in commands** coded into the CLI; **bundled skills** (prompts shipped with Claude Code, such as `/code-review`, `/simplify`, `/batch`, `/debug`, `/doctor`, `/loop`); your own **skills/commands** ([Skills and custom slash commands](lesson:cc-skills-commands)); and **MCP prompts** exposed by servers.
- You can complete a command mid-prompt (`run the tests, then /com` + `Tab`), but it only *runs* as a command when it starts the message. Up to six skills can be stacked at the start: `/skill-a /skill-b do XYZ`.
- Availability depends on platform, plan and provider. A few commands (e.g. `/heapdump`) are hidden until you type the full name.

```mermaid
flowchart LR
  A["Set up: /init /memory /mcp /permissions /config"] --> B["Work: /plan /model /effort /fast /btw"]
  B --> C["Manage context: /context /compact /clear /rewind"]
  C --> D["Ship: /diff /code-review /security-review /simplify"]
  D --> E["Between sessions: /resume /branch /rename /export"]
  E --> B
  F["Diagnose: /status /doctor /debug /usage /feedback"] -.-> B
```

## 1. Project setup and memory

| Command | What it does |
|---|---|
| `/init` | Analyzes the codebase and writes a starter `CLAUDE.md` (build/test commands, conventions). If one exists, it suggests improvements instead of overwriting. `CLAUDE_CODE_NEW_INIT=1` gives an interactive multi-phase flow that can also set up skills, hooks and a personal `CLAUDE.local.md`. |
| `/memory` | Lists your `CLAUDE.md` / `CLAUDE.local.md` / rules locations across user and project scope, opens any of them in your editor (creating it if missing), toggles **auto memory**, and opens the auto-memory folder. |
| `/context [all]` | Colored grid of what fills the context window (system prompt, tools, MCP, memory files, messages) with optimization suggestions. `/context all` expands the per-item breakdown, including the **Memory files** list. |
| `/import [codex\|gemini\|cursor]` | Bring another agent's config (instruction files, MCP servers, commands, subagents, skills) into Claude Code. |
| `/add-dir <path>`, `/cd <path>` | Grant access to another directory; move the session to a new working directory keeping the conversation. |

:::exam What exams ask about `/memory`
CCAR-F task 3.1 explicitly tests "using the `/memory` command to verify which memory files are loaded and diagnose inconsistent behavior across sessions". The current docs also point to `/context all` (the **Memory files** list) as the confirmation that a file loaded at launch. If a question asks how to check why a teammate does not get an instruction, the answer is to inspect loaded memory files with `/memory` (and notice the instruction lives in `~/.claude/CLAUDE.md`, which is personal), not to reinstall or re-run `/init`.
:::

## 2. Model, reasoning and mode

| Command | What it does |
|---|---|
| `/model [model]` | Switch model and save as default for new sessions; in the picker press `s` for "this session only"; left/right arrows adjust effort. Aliases: `opus`, `sonnet`, `haiku`, `fable`, `opusplan`, `default`, `best`. |
| `/effort [low\|medium\|high\|xhigh\|max\|auto\|status]` | Set reasoning effort (`max` is session-only). `/effort ultracode` toggles ultracode. |
| `/fast [on\|off]` | Toggle fast mode (higher price per token, up to ~2.5x faster on supported Opus/Fable models). |
| `/plan [description]` | Enter plan mode, optionally starting a task: `/plan migrate the date utils to Temporal`. |
| `/advisor [model\|off]` | Let Claude consult a second model at key moments. |
| `/output-style [style]` | Switch output style. |

Details and trade-offs are in [Models, effort, fast mode and permission modes](lesson:cc-models-modes).

## 3. Context and session management

| Command | What it does |
|---|---|
| `/compact [instructions]` | Summarize the conversation so far to free context, optionally with focus: `/compact keep the failing test names and the schema decisions`. |
| `/clear [name]` | Start a new conversation with empty context (aliases `/reset`, `/new`). The old one is saved; pass a name to label it in `/resume`. |
| `/rewind` | Roll back code and/or conversation to a checkpoint, or summarize from/up to a message (aliases `/checkpoint`, `/undo`; also `Esc` `Esc`). |
| `/autocompact [auto\|<tokens>]` | Set how full the window gets before auto-compaction (e.g. `/autocompact 500k`). |
| `/resume [session]` | Resume by ID or name, or open the picker (alias `/continue`). |
| `/rename [name]` | Name the session so `claude --resume <name>` finds it later. |
| `/branch [name]` | Branch the conversation at this point and switch into the copy; the original stays resumable. |
| `/fork [prompt]` | Copy the conversation into a new **background** session and keep working here. |
| `/subtask <task>` | Spawn a forked subagent that inherits the conversation and reports back here. |
| `/btw [question]` | Side question answered from context, never added to history. |
| `/export [filename]` | Export the conversation as plain text. |
| `/recap` | One-line summary of the session on demand. |

:::exam `/compact` vs `/clear` vs subagents
CCAR-F task 5.4 tests "using `/compact` to reduce context usage during extended exploration sessions when context fills with verbose discovery output". Know the decision: `/compact` keeps continuity as a summary; `/clear` drops everything (best between *unrelated* tasks, and free); delegating to a subagent or Explore keeps verbose output out of the main context *in the first place*. Distractor: "increase the context window" or "restart Claude Code".
:::

## 4. Configuration, permissions and extensions

| Command | What it does |
|---|---|
| `/config [key=value]` | Settings UI (alias `/settings`); `key=value` form works even in `-p` (e.g. `/config theme=dark`). |
| `/permissions` | View and edit allow/ask/deny rules by scope, working directories, and auto-mode **Recently blocked** actions (alias `/allowed-tools`). |
| `/sandbox` | Toggle sandboxed Bash on supported platforms. |
| `/hooks` | View hook configurations. |
| `/agents` | Prints a reminder to ask Claude to create subagents or edit `.claude/agents/` (the interactive manager was retired after v2.1.197). |
| `/skills`, `/reload-skills`, `/skill-doctor` | List skills (and cycle visibility), re-scan skill dirs, see skill context cost and usage. |
| `/mcp` | Manage MCP connections and OAuth; `/mcp reconnect all`. |
| `/plugin`, `/reload-plugins` | Manage plugins and marketplaces. |
| `/statusline`, `/theme`, `/keybindings`, `/terminal-setup`, `/tui` | Status line, color theme, key bindings, Shift+Enter install, renderer. |
| `/update-config` | Bundled skill: describe a settings change ("allow npm test") and Claude edits the right `settings.json`. |
| `/fewer-permission-prompts` | Bundled skill: scans transcripts for common read-only calls and adds an allowlist to `.claude/settings.json`. |
| `/ide` | Manage IDE integration. |

These belong to [Settings hierarchy](lesson:cc-settings), [Permissions and sandboxing](lesson:cc-permissions-sandbox), [Hooks](lesson:cc-hooks), [MCP](lesson:cc-mcp) and [Plugins](lesson:cc-plugins).

## 5. Review and shipping

| Command | What it does |
|---|---|
| `/diff` | Review working-tree changes and per-turn edits. |
| `/code-review [level] [--fix] [--comment] [target]` | Bundled skill reviewing the diff or a PR/branch/path for correctness bugs in a fresh background subagent; `ultra` runs a multi-agent cloud review (alias `/review`). |
| `/security-review` | Reviews your branch's diff against origin's default branch for vulnerabilities. |
| `/simplify [target]` | Four parallel review agents for reuse, simplification, efficiency and abstraction level; applies fixes; does not hunt bugs. |
| `/batch <instruction>` | Decomposes a large change into 5-30 units, each in its own worktree subagent that opens a PR. |
| `/verify`, `/run` | Build and run the app to confirm a change actually works. |
| `/install-github-app` | Install the Claude GitHub App and optionally set up Actions. |
| `/ship`, `/steward`, `/autofix-pr` | PR babysitting workflows. |

How to use these well is the subject of [Git, GitHub and code review](lesson:cc-git-github) and [PR babysitting, loops and schedules](lesson:cc-pr-automation).

## 6. Parallel and background work

`/tasks` (alias `/bashes`) lists background shells and subagents in this session; `/background` (alias `/bg`) detaches the whole session into a background agent; `claude agents` (a shell command, not `/agents`) opens agent view; `/workflows` watches dynamic workflows; `/loop` repeats a prompt on an interval; `/schedule` creates cloud scheduled tasks; `/goal <condition>` keeps Claude working across turns until a condition holds. See [Parallel work](lesson:cc-parallel-worktrees) and [Multi-agent workflows](lesson:cc-multi-agent-workflows).

## 7. Account, usage and diagnostics

| Command | What it does |
|---|---|
| `/usage` | Session cost (API users), plan usage bars, attribution of usage to skills/subagents/MCP, and recommendations; `/cost` and `/stats` are aliases. |
| `/status` | Version, model, account, connectivity, loaded setting sources; runs while Claude is responding. |
| `/doctor [prompt-audit [path]]` | In-session setup checkup that proposes fixes (alias `/checkup`); `prompt-audit` finds stale or contradictory instructions. |
| `/debug [description]` | Turn on debug logging mid-session and analyze the log. |
| `/insights` | HTML report on how you use Claude Code and where sessions go wrong. |
| `/login`, `/logout`, `/upgrade`, `/usage-credits`, `/rate-limit-options` | Account and limit management. |
| `/feedback`, `/bug` | Report problems with optional session context. |
| `/help`, `/release-notes`, `/powerup` | Help, changelog, interactive feature lessons. |
| `/exit` | Exit (alias `/quit`). |

## Removed or renamed commands (watch for stale material)

| Old | Now |
|---|---|
| `/vim` | `/config` → Editor mode (removed v2.1.92) |
| `/pr-comments` | Ask Claude to read PR comments (removed v2.1.91) |
| `/ultraplan` | Removed; use plan mode |
| `/cost` as a separate command | Alias of `/usage` |
| `/agents` interactive manager | Prints a reminder; edit `.claude/agents/` or ask Claude |
| `/extra-usage` | `/usage-credits` |
| `/simplify` as a bug finder | Bug finding moved to `/code-review --fix`; `/simplify` is cleanup only |

## A day in commands: realistic transcript

```text
$ claude -n refund-limits
> /init
  ● Wrote CLAUDE.md (38 lines): commands, conventions, gotchas
> /memory                         # open CLAUDE.md, trim two generic lines
> /plan enforce per-merchant refund limits from merchant_settings
  ... plan presented, approved with "Yes, manually approve edits" ...
> /context
  ⛁ 61k / 1M tokens · Messages 38k · Memory files 2.1k · MCP tools 0.4k
> /compact keep the approved plan, schema decisions and failing test names
> /diff
> /code-review high
  ● Review running in background…  3 findings (1 correctness, 2 cleanup)
> fix finding 1, ignore the cleanups
> /usage
> /clear refund-limits-done       # label the old session, start fresh
```

:::tip Build your own commands for anything you type twice
If you find yourself pasting the same multi-line instruction ("run lint, typecheck, then tests for touched packages and summarize failures"), make it a project skill in `.claude/skills/<name>/SKILL.md` so the whole team gets `/<name>`. That is covered in [Skills and custom slash commands](lesson:cc-skills-commands).
:::

:::key
- Commands only run when they start a message; most are queued while Claude works, a few apply immediately.
- Setup: `/init`, `/memory`, `/context all`; settings: `/config`, `/permissions`, `/hooks`, `/mcp`.
- Context: `/compact [focus]` keeps a summary, `/clear` starts fresh (free), `/rewind` restores checkpoints.
- Sessions: `/rename` + `/resume <name>`, `/branch` to try another direction, `/fork` for a background copy.
- Review: `/diff`, `/code-review` (alias `/review`), `/security-review`, `/simplify`.
- `/cost` is now an alias of `/usage`; `/vim`, `/pr-comments` and `/ultraplan` are gone.
:::

```quiz
[
  {"q":"A new teammate reports that Claude ignores the team's 'use pnpm' instruction that works for everyone else. What is the best first diagnostic step?","options":["Reinstall Claude Code with the native installer","Check loaded memory files with /memory or /context all","Run /clear and retry the same request again","Switch their session to /model opus and retry"],"answer":1,"explain":"Inspecting loaded memory files reveals hierarchy problems, such as the instruction living in someone's personal ~/.claude/CLAUDE.md rather than the committed project CLAUDE.md."},
  {"q":"During a long exploration, context fills with verbose grep and file-read output but you want to keep the thread of the investigation. Which command fits?","options":["/clear with a session name","/compact with focus notes","/export to a text file","/exit and claude --continue"],"answer":1,"explain":"/compact replaces history with a summary, and focus instructions steer what it keeps. /clear discards everything, which loses the investigation; continuing a session restores the same bloated history."},
  {"q":"Which statement about `/cost` on a current version is correct?","options":["It shows only the dollar cost of the session","It is an alias of /usage","It was removed in v2.1.92","It only works inside -p runs"],"answer":1,"explain":"/cost and /stats are aliases of /usage, which shows session cost, plan usage limits and activity stats."},
  {"q":"You want to explore an alternative implementation without losing the current conversation, and keep working interactively in the alternative. Which command?","options":["/fork","/branch","/btw","/subtask"],"answer":1,"explain":"/branch creates a copy of the conversation at this point and switches you into it, preserving the original. /fork copies it into a background session while you stay here; /subtask spawns a forked subagent."},
  {"q":"What does /init do when the project already has a CLAUDE.md?","options":["Overwrites it with a fresh scan","Suggests improvements instead","Refuses and prints an error","Moves it into .claude/CLAUDE.md"],"answer":1,"explain":"Per the memory docs, if a CLAUDE.md already exists /init suggests improvements rather than overwriting it."}
]
```

```flashcards
[
  {"front": "/clear aliases", "back": "`/reset`, `/new`. `/clear <name>` labels the session you leave."},
  {"front": "/rewind aliases", "back": "`/checkpoint`, `/undo` (also `Esc` `Esc` on empty prompt)"},
  {"front": "/usage aliases", "back": "`/cost` and `/stats`"},
  {"front": "/code-review alias", "back": "`/review`; `/code-review ultra` runs a multi-agent cloud review"},
  {"front": "Show what fills the context window", "back": "`/context` (`/context all` expands the breakdown, incl. Memory files)"},
  {"front": "Interactive multi-phase /init", "back": "Set `CLAUDE_CODE_NEW_INIT=1` before running `/init`"},
  {"front": "/branch vs /fork", "back": "/branch: copy conversation and switch into it. /fork: copy into a new background session and keep working here."},
  {"front": "Enter plan mode with a task in one go", "back": "`/plan <description>`, e.g. `/plan fix the auth bug`"},
  {"front": "Where did /vim go?", "back": "Removed in v2.1.92; use `/config` → Editor mode"},
  {"front": "Bundled skill that edits settings.json from a description", "back": "`/update-config`"}
]
```
