---
id: cc-sessions-context
title: "Sessions, context window and cost"
minutes: 30
level: intermediate
certs: ["CCDV-F:claude-code", "CCDV-F:prompt-context", "CCAR-F:1.7", "CCAR-F:5.1", "CCAR-F:5.4", "CCAO-F:workflows"]
summary: "Understand what fills Claude Code's context window, when to compact, clear, rewind, resume or fork, and how these choices drive quality and cost."
---

Every request Claude Code sends carries the whole conversation: system prompt, memory files, tool definitions, every file it read and every command output. That is why session hygiene is the single biggest lever on both answer quality and spend. Current models have a 1M-token window and compact automatically, so you rarely *run out*, but you still pay for and get distracted by context you no longer need. This lesson explains the mechanics (what loads, what survives compaction, where sessions live, what a checkpoint restores) and the decisions built on them.

## What fills the window

```mermaid
flowchart LR
  subgraph Startup["Before you type"]
    S1[System prompt] --> S2["CLAUDE.md files (managed, user, project, local)"]
    S2 --> S3["Unscoped .claude/rules"] --> S4["Auto memory: MEMORY.md first 200 lines / 25KB"]
    S4 --> S5["Tool names, MCP tool names, skill descriptions"]
  end
  subgraph Work["As Claude works"]
    W1[Your prompts] --> W2["File reads + path-scoped rules + nested CLAUDE.md"]
    W2 --> W3[Command output, hook output] --> W4[Claude's replies and thinking]
  end
  Startup --> Work --> C{"Near the auto-compact threshold?"}
  C -->|yes| K["Compaction: history replaced by a structured summary"]
```

The official context-window walkthrough gives illustrative numbers: system prompt ~4.2k tokens, a project `CLAUDE.md` ~1.8k, MCP tool names ~0.1k, skill descriptions ~0.5k, then each file read 1-2.5k, an `npm test` run ~1.2k. A subagent's research (here ~9.9k tokens of file reads) stays in *its* window; only its ~0.4k summary comes back. The lesson: file reads and tool output dominate, and delegation keeps them out of the main thread.

Check reality any time:

```text
> /context
  Context usage · claude-opus-5-5 · 74.2k / 1M (7%)
  ⛁ System prompt   4.4k   ⛁ System tools   9.1k   ⛁ MCP tools   0.6k
  ⛁ Memory files    2.3k   ⛁ Skills         0.9k   ⛁ Messages   56.9k
  Suggestions: 3 large Bash outputs in Messages · consider /compact
```

(Format illustrative.) `/context all` expands the per-item list, including which memory files loaded. Configure the [status line](lesson:cc-customization) to show context usage continuously.

## Compaction

Claude Code compacts automatically as you approach the limit: the conversation is replaced by a structured summary and work continues. On models with a native 1M window, auto-compaction triggers at roughly **967K tokens** by default; Sonnet 4.6/Opus 4.6 without extended context (or `CLAUDE_CODE_DISABLE_1M_CONTEXT=1`) compact at the 200K boundary. Change the trigger with `/autocompact 500k`, the `autoCompactWindow` setting, `--autocompact`, or `CLAUDE_CODE_AUTO_COMPACT_WINDOW`.

You can act earlier, which usually gives a better summary than the automatic guess:

```text
> /compact keep the root cause, the three failing test names, and the decision to keep the v1 endpoint
```

You can also put standing guidance in your project `CLAUDE.md`:

```markdown title="CLAUDE.md (excerpt)"
# Compact instructions
When compacting, preserve test output, file paths changed, and open TODOs. Drop exploratory grep output.
```

### What survives compaction

| Mechanism | After compaction |
|---|---|
| System prompt, output style | Still apply |
| Project-root `CLAUDE.md`, unscoped rules, auto memory | **Re-injected from disk** |
| The plan written in plan mode | Re-injected from disk |
| Path-scoped rules, nested subdirectory `CLAUDE.md` | Summarized away; reload **on demand** when a matching file is touched again |
| Files Claude read/edited | Up to 5 most recently modified re-read (files over 5k tokens come back as a path reference) |
| Invoked skill bodies | Re-injected, capped at 5k tokens per skill, 25k total |
| Background commands and subagents | Keep running; Claude is reminded which are active |
| Instructions you gave only in chat | Summarized, possibly lost |

Two practical rules follow. First, **anything that must persist belongs in a file** (`CLAUDE.md`, a spec, a plan, a progress note), not only in conversation. Second, compaction is itself a big request: it reads the entire conversation, more expensive once the cache has expired. If you do not need continuity, `/clear` is free.

:::warning Summaries lose specifics
Progressive summarization tends to blur exact values: numbers, dates, IDs, error codes and stated constraints. If those matter, write them to a scratch file (`notes/investigation.md`) or name them in your `/compact` instructions. This is the same risk CCAR-F 5.1 describes for long customer conversations; the API-level patterns are in [Managing long context](lesson:ctx-long-context).
:::

## Clear, compact, rewind or delegate?

| Situation | Do this | Why |
|---|---|---|
| Switching to an unrelated task | `/clear` (optionally `/clear old-task-name`) | Free; next task stops paying for and being distracted by old history |
| Same task, history bloated with discovery output | `/compact <focus>` | Keeps continuity as a summary |
| One verbose detour (a long debugging tangent) | `/rewind` → pick message → **Summarize from here** | Compresses just that span; earlier instructions stay verbatim |
| Two corrections failed, still wrong | `/clear` + one better prompt with what you learned | A third correction adds more failed attempts for Claude to re-read |
| Upcoming search will read dozens of files | Delegate: "use a subagent to find…" | Reads stay in the subagent's window |
| A quick question about what is already known | `/btw` | Never enters history |

## Sessions: where they live and how to return

A session is a saved conversation tied to a project directory, written continuously as JSONL to `~/.claude/projects/<project>/<session-id>.jsonl` (`<project>` is the working-directory path with non-alphanumerics replaced by `-`). Transcripts are kept for `cleanupPeriodDays` (default **30**). Sessions are independent: a new one starts with a fresh window, carrying knowledge only via `CLAUDE.md` and auto memory.

| Command | Effect |
|---|---|
| `claude -c` / `--continue` | Reopen the most recent session in this directory |
| `claude -r` / `--resume` | Session picker |
| `claude --resume <name>` / `<session-id>` | Resume directly (IDs work from any directory) |
| `claude -n auth-refactor` | Name a session at startup |
| `/rename auth-refactor` | Name it mid-session (shown on the prompt bar) |
| `/resume [name]` | Switch sessions from inside one |
| `claude --from-pr 1234` | Picker filtered to sessions linked to that PR |
| `claude --continue --fork-session` | Resume as a **new** session ID, original untouched |
| `/branch [name]` | Branch the conversation here and switch into the copy |

Picker keys: `Space` preview, `Ctrl+R` rename, `/` search (paste a PR URL to find the session that created it), `Ctrl+W` all worktrees, `Ctrl+A` all projects, `Ctrl+B` current git branch only. Sessions from `claude -p` and the Agent SDK are omitted from the picker and from `--continue`, but resume by ID works.

A resumed session restores conversation history, the model, the permission mode (for direct terminal resumes), an active `/goal`, and checkpoints. It does **not** restore launch flags: pass `--mcp-config`, `--plugin-dir`, `--add-dir`, `--settings`, `--allowedTools`/`--disallowedTools`/`--tools` again. Do not resume the same session in two terminals at once (both write one transcript); add `--fork-session` to each.

### Resume, fork, or start fresh?

```mermaid
flowchart TD
  R[Returning to earlier work] --> Q1{"Is the earlier context still accurate?"}
  Q1 -->|"yes, little changed"| RES["claude --resume name"]
  Q1 -->|"some files changed since"| RES2["Resume, then tell Claude exactly which files changed and ask it to re-read them"]
  Q1 -->|"much is stale: big refactor, new main"| FRESH["New session seeded with a written summary or progress file"]
  R --> Q2{"Want to try two approaches from the same analysis?"}
  Q2 -->|yes| FORK["claude --resume name --fork-session (or /branch) per approach"]
```

Claude's earlier tool results reflect files as they *were*. After you edit code between sittings, a resumed session may reason from stale reads. Either point it at the specific changes ("I changed `src/auth/session.ts` and deleted `legacy_token.py`; re-read those before continuing") or, if much has moved, start fresh and inject a structured summary. That fresh start is often more reliable than resuming into a pile of outdated tool output.

:::exam
CCAR-F 1.7 tests exactly this: **named resumption** (`--resume <session-name>`), **forking** to explore divergent approaches from a shared baseline (`--fork-session` in the CLI, `fork_session` in the Agent SDK), **informing a resumed session about specific file changes** for targeted re-analysis, and **starting fresh with a structured summary when prior tool results are stale**. The distractor is "resume and ask Claude to re-explore the whole codebase", which wastes context and still risks mixing stale and fresh facts.
:::

## Checkpoints and rewind

Claude Code snapshots files edited by its file tools. **Every prompt that starts a turn creates a checkpoint**; the 100 most recent are kept, saved with the conversation (so `/rewind` works after resume) and cleaned up by the retention sweep.

`/rewind` (or `Esc` `Esc` on an empty prompt) lists your prompts; pick one and choose:

- **Restore code and conversation**
- **Restore conversation** (keep current code)
- **Restore code** (keep the conversation)
- **Summarize from here** / **Summarize up to here** (with optional guidance text)
- **Never mind**

Limitations you must know:

- Files changed **only by Bash** commands are not tracked (a `sed -i` or a codegen script); once Claude has edited a file with its file tools, later Bash changes to that file are covered.
- **Subagent edits** are generally not captured (except a foreground `context: fork` skill).
- Restoring can discard changes you or another session made to a tracked file after the checkpoint.
- Symlinked and hard-linked files are skipped.
- Remote side effects (databases, deployments, pushed commits) cannot be rewound.

Checkpoints are session-level undo, **not a replacement for git**. Commit at milestones.

:::tip Try the bold approach first
Because rewind is cheap, you can ask for the ambitious refactor, look at the result, and roll back code *and* conversation in two keystrokes if it does not pan out. Then re-prompt with what you learned.
:::

## Cost and usage awareness

`/usage` (aliases `/cost`, `/stats`) shows:

- **Session block** (most meaningful for API billing): estimated cost at list price, API and wall duration, lines changed, and tokens by model, including cache reads/writes, plus a `Prompt cache (main)` line (requests, % input from cache, misses, warm/cold).
- **Plan usage** (Pro, Max, Ultra, Team, Enterprise): usage bars, attribution to skills, subagents, plugins and MCP servers, heaviest `/loop` tasks, and recommendations (e.g. "Trim CLAUDE.md · 49k tokens per request"); press `f` to apply the ones Claude can.

Why a long session gets expensive even when you type little: every request resends the conversation (discounted only while the prompt cache is warm, about **1 hour on a subscription, 5 minutes on an API key or cloud provider**); your first message after a long break misses the cache; and background work such as `/loop`, `/goal` check-ins, subagents and teammates keeps sending requests. On a subscription, a session past ~200K tokens left idle is compacted shortly before the cache expires. Across enterprise deployments Anthropic reports an average of roughly $13 per developer per active day ($150-250 per month), under $30/day for 90% of users.

Cost levers in order of impact: `/clear` between tasks, specific prompts (vague requests trigger broad scanning), the right model and effort, fewer always-on MCP servers (prefer CLIs like `gh`), moving long `CLAUDE.md` procedures into skills, delegating verbose operations, and `--max-budget-usd` / `--max-turns` for unattended `-p` runs ([Headless mode](lesson:cc-headless)).

When a subscription usage limit stops Claude mid-task, the open session waits and **continues automatically after the reset** (up to three automatic continuations); `/rate-limit-options` shows alternatives such as usage credits.

:::pitfall The all-day session
One terminal, nine unrelated tasks since morning. Each new question re-sends hours of history, the cache misses after every coffee break, and Claude keeps "remembering" an approach you abandoned at 10am. Rename and clear between tasks; resume by name when you genuinely need the old context.
:::

:::key
- Startup context: system prompt, CLAUDE.md hierarchy, unscoped rules, MEMORY.md (200 lines/25KB), tool/MCP names, skill descriptions; file reads and tool output dominate after that.
- Compaction re-injects root CLAUDE.md, unscoped rules, auto memory and the plan file; path-scoped rules and nested CLAUDE.md reload on demand; chat-only instructions can be lost.
- `/clear` for unrelated work (free), `/compact <focus>` for continuity, `/rewind` → Summarize for one noisy span.
- Sessions live in `~/.claude/projects/<project>/*.jsonl` for 30 days; `-c`, `-r`, `--resume <name>`, `-n`, `/rename`, `--fork-session`, `/branch`.
- After code changes, tell a resumed session which files changed, or start fresh with a written summary when context is stale.
- Checkpoints per prompt (last 100); Bash-only and subagent edits are not restored; keep using git.
:::

```quiz
[
  {"q":"Yesterday you analyzed a payments module in a named session. Overnight a teammate merged a large refactor touching most of its files. What is the most reliable way to continue?","options":["Resume the named session and continue from its earlier file reads","Start fresh, seeded with a written summary of yesterday's findings","Fork the old session and tell Claude to trust its earlier reads","Run /compact on the old session, then keep working inside it"],"answer":1,"explain":"When prior tool results are largely stale, starting fresh with an injected summary is more reliable than resuming into outdated file reads. If only a few files changed, resuming and naming those files would be fine."},
  {"q":"You want to compare two refactoring strategies starting from the same 40-minute codebase analysis without either attempt polluting the other. What do you do?","options":["Run both strategies one after another in one session","Fork the analysis session once per strategy to try","Use /clear between the two strategy attempts","Ask about the second strategy through /btw"],"answer":1,"explain":"Forking (claude --resume analysis --fork-session, or /branch) copies the shared baseline into independent sessions with their own IDs, the CLI analogue of fork_session in the Agent SDK."},
  {"q":"After auto-compaction, Claude stops following a rule in .claude/rules/api.md scoped with paths: [\"src/api/**\"]. Why?","options":["Compaction deletes rule files from the .claude directory","Scoped rules are summarized and reload on the next match","Compaction disables every rule until the session restarts","Path-scoped rules are only ever loaded during plan mode"],"answer":1,"explain":"Root CLAUDE.md and unscoped rules are re-injected from disk; path-scoped rules and nested CLAUDE.md load into history when a matching file is touched, so compaction summarizes them and they reload on demand."},
  {"q":"Claude ran a codegen script via Bash that rewrote 30 files Claude had never edited with its file tools. You choose Restore code in /rewind. What happens to those files?","options":["They are restored to the checkpoint","They stay as the script left them","They are deleted from the working tree","Rewind refuses to run at all"],"answer":1,"explain":"Checkpoints cover files edited with Claude's file tools; a file only Bash touched is not tracked. Use git to revert it."},
  {"q":"Which statement about /clear versus /compact is correct?","options":["/clear costs more because it re-reads the history","/compact is a large request; /clear is free","Both keep the full history in the context window","/compact deletes the session transcript on disk"],"answer":1,"explain":"Compaction reads the whole conversation to summarize it, which is itself a big request. /clear costs nothing and saves the old session for /resume."}
]
```

```flashcards
[
  {"front": "Where session transcripts are stored", "back": "`~/.claude/projects/<project>/<session-id>.jsonl`, kept `cleanupPeriodDays` (default 30)"},
  {"front": "Resume a named session from the shell", "back": "`claude --resume <name>` (name with `-n` at start or `/rename`)"},
  {"front": "Resume as a new session ID, leaving the original intact", "back": "`claude --continue --fork-session` (or `--resume <x> --fork-session`); `/branch` inside a session"},
  {"front": "Default auto-compaction point on native-1M models", "back": "About 967K tokens; change with `/autocompact`, `autoCompactWindow`, `--autocompact`"},
  {"front": "Re-injected from disk after compaction", "back": "Project-root CLAUDE.md, unscoped rules, auto memory, the plan file, skill descriptions"},
  {"front": "Reload on demand after compaction", "back": "Path-scoped rules and nested subdirectory CLAUDE.md files"},
  {"front": "When is a checkpoint created?", "back": "Every prompt that starts a turn; last 100 kept per session"},
  {"front": "Two things checkpoints don't restore", "back": "Files changed only by Bash, and (most) subagent edits; also remote side effects"},
  {"front": "Prompt cache lifetime in Claude Code", "back": "~1 hour on a subscription; 5 minutes on API key, cloud provider or usage credits"},
  {"front": "Flags you must pass again on --resume", "back": "--mcp-config, --plugin-dir, --add-dir, --settings, --fallback-model, --tools/--allowedTools/--disallowedTools"}
]
```
