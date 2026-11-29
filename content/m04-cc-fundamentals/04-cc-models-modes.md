---
id: cc-models-modes
title: "Models, effort, fast mode and permission modes"
minutes: 30
level: intermediate
certs: ["CCDV-F:claude-code", "CCDV-F:model-selection", "CCDV-F:security", "CCAR-F:3.4", "CCAO-F:workflows"]
summary: "Choose the model, effort level, speed and permission mode that fit each task, know how each setting is resolved, and switch between them deliberately mid-session."
---

Four dials decide how a Claude Code session behaves: **which model** reasons, **how much effort** it spends per step, **how fast** tokens come back, and **how much autonomy** it has before asking you. The defaults are good (Opus 5.5, medium effort, standard speed, auto mode on recent versions), but experts move these dials per task: low effort for a quick rename, Fable for an ambiguous outage investigation, plan mode before a 40-file migration, Manual mode in an unfamiliar repo. This lesson covers the Claude Code side of each dial; the underlying concepts are in [Thinking, effort and speed](lesson:llm-thinking-effort) and [The Claude model family](lesson:llm-claude-models).

## Dial 1: the model

### Aliases and what they resolve to

| Alias | Meaning |
|---|---|
| `default` | Not a model: clears overrides and uses the account default. Opus 5.5 on Pro, Max, Ultra, Team, Enterprise, the Anthropic API, Bedrock, Agent Platform and Claude Platform on AWS; Sonnet 5.5 on Microsoft Foundry (or an org-configured default) |
| `opus` / `best` | Latest Opus (Opus 5.5 on the Anthropic API) |
| `sonnet` | Latest Sonnet for daily coding (Sonnet 5.5 on the Anthropic API; older on some providers, e.g. Sonnet 4.5 on Bedrock) |
| `haiku` | Fast, cheap model for simple tasks (Haiku 5.5 on the Anthropic API) |
| `fable` | Fable 5.2: the most capable tier, for long, ambiguous, autonomous work. Never a default; select explicitly |
| `opusplan` | Opus while in plan mode, Sonnet for execution |
| `sonnet[1m]`, `opus[1m]`, `opusplan[1m]` | Request a 1M window where the model does not have one natively |

Aliases move forward over time; pin a version with a full ID (`claude-opus-5-5`) or `ANTHROPIC_DEFAULT_OPUS_MODEL`. Most current models (Fable, Sonnet 5+, Haiku 5.5, Opus 4.7+) have a native 1M-token context window.

### How the active model is chosen

Highest priority first:

1. `/model <alias|name>` during the session (saves as your default for new sessions; press `s` in the picker for session-only)
2. `claude --model <alias|name>` at startup
3. `ANTHROPIC_MODEL` environment variable
4. `model` in a settings file
5. `ANTHROPIC_DEFAULT_MODEL` (default for new sessions)

```bash
claude --model sonnet                 # this session only
claude --model claude-fable-5-2       # full ID
```

```text
> /model haiku          # switch now and save as default
> /model                # picker: arrows to choose, ←/→ adjust effort, s = this session only
```

`Option+P` / `Alt+P` switches model without clearing your prompt. A `/model` switch also changes subagents that inherit the main model, so switching to Opus before Claude delegates research makes that research run on Opus too. Switching models mid-conversation can invalidate the prompt cache (Claude Code may warn you); see [Prompt caching](lesson:ctx-prompt-caching).

### Choosing a model per task

- **Opus 5.5 (default)**: handles most coding well; strong at multi-file changes and architecture.
- **Sonnet**: cheaper on routine, well-scoped work.
- **Haiku**: subagents doing simple jobs (collecting files that import a module, link checking). Set `model: haiku` in a custom subagent definition.
- **Fable**: hand it the *outcome*, not the steps: root-cause investigations, outage debugging, architecture decisions, tasks bigger than one sitting. It verifies its own work more, so drop "remember to test" reminders. Fable usage may bill to usage credits depending on plan.
- **`opusplan`**: a planning/execution split when you want Opus-grade planning but Sonnet-priced execution.

## Dial 2: effort

Effort controls adaptive reasoning: the model decides per step whether and how much to think. Higher effort means more edge cases checked and more verification, at more tokens and latency.

| Level | Use it for |
|---|---|
| `low` | Quick back-and-forth where you review every result: brainstorming, first sketches, small renames |
| `medium` | Default on Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5. Day-to-day feature work with a clear scope |
| `high` | Bugs in code you did not write, flaky tests, schema changes where every reader must be found |
| `xhigh` | Deeper reasoning at higher spend (default on Opus 4.7) |
| `max` | Hard problems you want worked through without you (e.g. hunting a security vulnerability). Prone to overthinking on ordinary tasks; session-only |

Opus 4.6 and Sonnet 4.6 support `low/medium/high/max`; an unsupported level falls back to the highest supported one below it. Other effort-capable models default to `high`.

**Resolution order** (first match wins): `CLAUDE_CODE_EFFORT_LEVEL` env var → a level you pick in the session (`/effort`, `/model` picker) → `--effort` at launch → settings (`modelSettings` per model, or `effortLevel`) → the model's default.

```text
> /effort high          # save as default for this model
> /effort               # slider; Enter saves, s applies to this session only
> /effort status        # print the active level
> /effort auto          # clear your saved level for the active model
```

### `ultrathink` and the end of "think hard"

Older guides taught a ladder of trigger words ("think" < "think hard" < "think harder" < "ultrathink"). In current Claude Code, **only `ultrathink` is a recognized keyword**: it adds an instruction for deeper reasoning on that one turn (and, in the terminal on v2.1.311+, raises that turn to `xhigh`; the word renders in rainbow colors when it will). "Think", "think hard" and "be thorough" are ordinary prompt text that nudges Claude *within* its effort setting but cannot lift it. The control for "think harder" is `/effort`.

Extended thinking cannot be turned off on Opus 5.5, Sonnet 5.5, Haiku 5.5 or Fable (`Option+T` has no effect there); press `Ctrl+O` to see the reasoning.

:::tip Pick effort by how closely you are watching
If you are reviewing each step, lower effort gets you a starting point sooner and your steering supplies the rigor. If you are walking away, raise effort so Claude checks more on its own.
:::

## Dial 3: fast mode

Fast mode runs the **same model** on an API configuration that prioritizes speed: up to about 2.5x faster output at a higher price per token, with identical quality. On the Anthropic API it is supported on Fable 5.2, Opus 5.5, Opus 5 and Opus 4.8 (not Sonnet or Haiku). Published fast-mode prices per MTok input/output: $16/$80 on Fable 5.2, $8/$40 on Opus 5.5.

- Toggle with `/fast` (or `Option+O`); `↯` shows while it is on. Turning it on with an unsupported model switches you to Opus.
- On subscriptions, fast mode bills to **usage credits only**, not your included limits; Team/Enterprise need an Owner to enable it.
- Enable it **at the start** of a session: the first time you turn it on, the whole existing context is charged at the uncached fast-mode input price, and fast and standard speed keep separate caches.

Use it for live debugging and rapid iteration where your waiting time dominates; turn it off for long autonomous runs where cost dominates.

## Dial 4: permission modes

A permission mode sets the baseline for what Claude may do without asking. [Permission rules](lesson:cc-permissions-sandbox) layer on top: **deny rules apply in every mode, including `bypassPermissions`**.

| Mode (config value) | Runs without asking | Best for |
|---|---|---|
| Manual (`default`, alias `manual`) | Reads inside working dirs, read-only commands, starting subagents | Sensitive work, unfamiliar code |
| `acceptEdits` | Plus file edits and `mkdir`, `touch`, `rm`, `rmdir`, `mv`, `cp`, `sed` inside working dirs | Iterating on code you review via `git diff` afterwards |
| `plan` | Reads and exploration; **no source edits** until you approve a plan | Exploring and designing before changing anything |
| `auto` | Everything, with a classifier model reviewing actions first | Long tasks, reducing prompt fatigue |
| `dontAsk` | Only pre-approved tools; anything that would prompt is denied | Locked-down CI and scripts |
| `bypassPermissions` | Everything (except a few protected cases) | Isolated containers/VMs only |

Status-bar labels: `⏸ manual mode on`, `⏵⏵ accept edits on`, `⏸ plan mode on`, `⏵⏵ auto mode on`, `⏵⏵ don't ask on`, `⏵⏵ bypass permissions on`.

### Which mode a session starts in

1. `--permission-mode <mode>` (or `--dangerously-skip-permissions`)
2. `permissions.defaultMode` in a settings file (but `auto` and `bypassPermissions` are **ignored in project** `.claude/settings.json` / `settings.local.json`, so a cloned repo cannot grant itself autonomy)
3. The built-in default: **`auto`** for interactive terminal and VS Code sessions on v2.1.283+ (when auto mode is available); **`default` (Manual) for `claude -p` and the Agent SDK**, where anything needing approval is denied unless allowed by rules, hooks or a permission-prompt tool

```bash
claude --permission-mode manual        # see every edit and command first
claude --permission-mode plan          # research and plan only
claude -p "run the test suite" --permission-mode dontAsk --allowedTools "Bash(npm test)" "Read"
```

### Cycling with Shift+Tab

From `auto`, the first `Shift+Tab` goes to Manual, then `acceptEdits` → `plan`, with optional modes slotting in after plan (`bypassPermissions` first, `auto` last). `bypassPermissions` only appears if you launched with a bypass flag; `dontAsk` never appears in the cycle. At a Bash permission prompt in Manual or acceptEdits you may also see **"Yes, and switch to auto mode"**.

### Auto mode in practice

A separate classifier model checks each action before it runs and concentrates on what you would want a person to stop: `curl | bash`, production deploys and migrations, force pushes over others' work, sensitive data leaving to external endpoints, and actions that look driven by content Claude read rather than by you (prompt injection). Behavior to know:

- A blocked action shows a notification and appears under **Recently blocked** in `/permissions`, where you can approve a retry.
- After **3 blocks in a row or 20 in total**, auto mode pauses and goes back to prompting (in `-p` runs it just denies and continues).
- Saying "don't push until I've reviewed" in chat is treated as a block signal, but it lives in the transcript and can be lost to compaction. Anything that matters belongs in a deny rule.
- Tune trusted infrastructure with `autoMode.environment` / `autoMode.allow` in **`~/.claude/settings.json` only** (always keep `"$defaults"` in each list); `/auto-mode-setup` drafts entries for you.
- Organizations can remove it with `permissions.disableAutoMode: "disable"` in managed settings.

:::warning Auto mode is judgment, not enforcement
The classifier can be wrong. Never rely on it for "must never happen" rules; those belong in deny rules, hooks or the sandbox. Use `bypassPermissions` only inside a disposable container or VM, never on your laptop with credentials loaded.
:::

### Plan mode in one paragraph

Plan mode tells Claude to research and propose changes without editing source. Enter with `Shift+Tab` or `/plan <task>`, or start with `--permission-mode plan`. When the plan is ready you choose **Yes, and use auto mode** (or "Yes, auto-accept edits" when auto is unavailable), **Yes, manually approve edits**, or **No, keep planning**; `Ctrl+G` opens the plan in your editor first. When to use it versus direct execution is the core of [Explore → Plan → Code → Commit](lesson:cc-explore-plan-code).

## Putting the dials together

```mermaid
flowchart TD
  T[New task] --> Q1{"Scope clear and small?"}
  Q1 -->|yes| D["Direct execution: auto or acceptEdits, medium or low effort"]
  Q1 -->|no| Q2{"Multiple approaches or architectural impact?"}
  Q2 -->|yes| P["Plan mode first; consider opusplan or Fable; high effort for tricky analysis"]
  Q2 -->|no| E["Explore read-only (Explore subagent), then decide"]
  D --> W{"Watching closely?"}
  W -->|yes| F["Consider /fast and low effort"]
  W -->|no| A["Auto mode + a verification check + higher effort"]
```

| Scenario | Model | Effort | Speed | Mode |
|---|---|---|---|---|
| Rename a prop across 6 files | default or Sonnet | low | standard | auto / acceptEdits |
| Fix bug with clear stack trace in one function | default | medium | standard | auto (direct execution) |
| Migrate 45 files to a new HTTP client | default or `opusplan` | high for planning | standard | plan → approve → auto |
| Production incident root cause, live with team | Fable or Opus | high | fast | Manual (you approve each command) |
| Unattended dependency audit in CI | Sonnet | medium | standard | `dontAsk` + allowlist, or a container with `bypassPermissions` |

:::pitfall `defaultMode: "auto"` in the repo does nothing
Teams commit `"permissions": {"defaultMode": "auto"}` to `.claude/settings.json` and wonder why sessions start in Manual. `auto` and `bypassPermissions` are ignored from project and local settings by design. Put `auto` in `~/.claude/settings.json` (or managed settings for organizations).
:::

:::exam
For CCAR-F 3.4, the tested judgment is **plan mode for complex, multi-file, multi-approach or architectural tasks; direct execution for simple, well-scoped changes**. Distractors include "always use plan mode for safety" (wastes time on trivial fixes) and "start direct and switch to plan if surprised" for a known-large migration. For CCDV-F model selection, expect "Haiku for simple high-volume subagent work, Opus/Fable for complex reasoning" and "effort, not prompt phrases, controls reasoning depth".
:::

:::key
- Model priority: `/model` > `--model` > `ANTHROPIC_MODEL` > `model` setting > `ANTHROPIC_DEFAULT_MODEL`; `opusplan` = Opus in plan mode, Sonnet for execution.
- In Claude Code, effort defaults to `medium` on the 5.5 family and Fable 5.2 (the raw API differs: Sonnet 5.5 and Fable 5.2 default to `high` there); raise for tricky correctness, lower for fast iteration; `max` is session-only.
- Only `ultrathink` is a recognized keyword; "think hard" is plain text. Use `/effort` to change depth.
- Fast mode: same model, ~2.5x faster, higher price, usage credits on subscriptions; enable at session start.
- Modes: Manual, acceptEdits, plan, auto, dontAsk, bypassPermissions; deny rules beat every mode.
- Interactive sessions start in auto (v2.1.283+); `-p` and the SDK start in Manual; `auto`/`bypass` cannot be set from project settings.
:::

```quiz
[
  {"q":"You want Opus-level reasoning while designing a change but cheaper execution once the plan is approved, with no manual switching. What do you set?","options":["/model fable","/model opusplan","/effort max","/fast on"],"answer":1,"explain":"opusplan uses Opus during plan mode and switches to Sonnet for execution automatically."},
  {"q":"A teammate adds 'think harder about edge cases' to every prompt but reasoning depth does not change. What is the correct explanation?","options":["The phrase only works when written in all capital letters","Depth is set by effort; only ultrathink is a keyword","Extended thinking is disabled by default on Opus 5.5","Thinking phrases are honored only while in plan mode"],"answer":1,"explain":"Current Claude Code passes 'think', 'think hard' etc. through as ordinary text. Effort (/effort high) is the control; ultrathink is the only keyword and applies to one turn."},
  {"q":"Your repository's .claude/settings.json sets permissions.defaultMode to \"auto\", yet sessions start in Manual. Why?","options":["Auto mode is only available when using Fable models","Project settings cannot set auto or bypassPermissions","defaultMode is only read from managed settings files","The accepted value is spelled \"automatic\" instead"],"answer":1,"explain":"By design a repository cannot grant itself autonomy: auto and bypassPermissions from .claude/settings.json or settings.local.json do not take effect. Set auto in ~/.claude/settings.json."},
  {"q":"Which permission mode is designed for locked-down CI where only an explicit allowlist may run and everything else must be refused without prompting?","options":["acceptEdits","plan","dontAsk","auto"],"answer":2,"explain":"dontAsk runs pre-approved tools and denies anything that would prompt, which suits CI with --allowedTools."},
  {"q":"When is fast mode most cost-effective to turn on?","options":["Late in a long conversation, just before a final question","At session start, before much context has accumulated","Only while in plan mode, since execution ignores it","Any time; it is priced the same as standard speed"],"answer":1,"explain":"The first enable in a conversation pays uncached fast-mode input price for the entire context, and fast/standard keep separate caches, so the charge is smallest at the start."},
  {"q":"What happens after the auto-mode classifier blocks actions 3 times in a row in an interactive session?","options":["The session ends and must be resumed","Auto mode pauses and prompting resumes","Claude switches to bypassPermissions","The classifier is disabled for 24 hours"],"answer":1,"explain":"3 consecutive or 20 total blocks make auto mode fall back to prompting; approving the prompted action resumes auto mode."}
]
```

```flashcards
[
  {"front": "opusplan", "back": "Model alias: Opus in plan mode, Sonnet during execution"},
  {"front": "Claude Code default effort on Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 5.2", "back": "`medium` in Claude Code (Opus 4.7 defaults to `xhigh`; other effort models `high`). Raw API defaults differ: Sonnet 5.5 and Fable 5.2 default to `high`."},
  {"front": "Effort resolution order", "back": "CLAUDE_CODE_EFFORT_LEVEL > level picked in session > --effort > settings (modelSettings/effortLevel) > model default"},
  {"front": "The only recognized thinking keyword", "back": "`ultrathink` (one turn deeper; can raise that turn to xhigh in the terminal)"},
  {"front": "Fast mode in one line", "back": "Same model, up to ~2.5x faster, higher per-token price; `/fast`; usage credits only on subscriptions"},
  {"front": "Six permission modes", "back": "default (Manual), acceptEdits, plan, auto, dontAsk, bypassPermissions"},
  {"front": "Built-in starting mode for claude -p", "back": "`default` (Manual): calls needing approval are denied unless allowed"},
  {"front": "Auto mode fallback thresholds", "back": "3 blocks in a row or 20 total → resumes prompting (not configurable)"},
  {"front": "Where autoMode.environment/allow must live", "back": "`~/.claude/settings.json` (ignored in project settings); keep `\"$defaults\"` in each list"},
  {"front": "Do deny rules apply in bypassPermissions?", "back": "Yes. Deny rules block in every mode; allow rules have no effect in bypassPermissions."}
]
```
