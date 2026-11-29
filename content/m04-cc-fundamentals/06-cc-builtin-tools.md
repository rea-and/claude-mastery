---
id: cc-builtin-tools
title: "Built-in tools Claude uses"
minutes: 30
level: intermediate
certs: ["CCAR-F:2.5", "CCDV-F:tools-mcp", "CCDV-F:claude-code", "CCAR-F:5.4"]
summary: "Know what each built-in tool does and how it behaves at the edges, pick the right search and edit strategy, and read Claude's tool calls well enough to steer them."
---

Tools are what make Claude Code agentic: without them the model can only write text; with them it reads, searches, edits, runs and delegates. You rarely call tools yourself, but you constantly see them (`Read(...)`, `Edit(...)`, `Bash(...)`), approve them, write permission rules and hooks against their exact names, and steer Claude toward better tool strategies. Knowing the edge behaviors, such as why an `Edit` fails, why a search misses gitignored files, or why a long command suddenly moved to the background, is what separates an operator from a passenger. CCAR-F task 2.5 tests tool selection directly.

## The tool inventory

Tool names below are the exact strings used in [permission rules](lesson:cc-permissions-sandbox), [hook matchers](lesson:cc-hooks) and subagent `tools` lists.

| Category | Tools | Prompts in Manual mode? |
|---|---|---|
| File read | `Read` | No (inside working dirs) |
| File write | `Write`, `Edit`, `NotebookEdit` | Yes |
| Search | `Glob`, `Grep` (see platform note below), `LSP` | No |
| Execution | `Bash` (or `PowerShell` on Windows), `Monitor` | Yes (except a built-in read-only command set) |
| Web | `WebFetch`, `WebSearch` | Yes |
| Delegation | `Agent` (subagents, forks, teammates), `Workflow`, `SendMessage`, `TaskStop` | Agent: no |
| Planning and tracking | `EnterPlanMode`, `ExitPlanMode`, `TaskCreate`/`TaskGet`/`TaskList`/`TaskUpdate`, `TodoWrite` | ExitPlanMode: yes |
| Interaction | `AskUserQuestion`, `PushNotification` | No |
| Isolation | `EnterWorktree`, `ExitWorktree` | Some cases |
| Extension plumbing | `Skill`, `ToolSearch`, `ListMcpResourcesTool`, `ReadMcpResourceTool` | Varies |
| Scheduling | `CronCreate`/`CronList`/`CronDelete`, `ScheduleWakeup`, `RemoteTrigger` | No |

Ask "What tools do you have access to?" in a session to see the exact set; `/mcp` lists MCP tool names. Your tool set depends on provider, platform, model and flags.

## Reading files: `Read`

- Returns contents with line numbers. Handles images (PNG, JPEG, GIF, WebP as visual content, downscaled if large), PDFs (long ones in page ranges up to 20 pages per call, needs `pdftoppm`), and Jupyter notebooks (all cells with outputs).
- One call returns at most **25,000 tokens** by default (`CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS`) and refuses whole files over **256 KB**; larger files are read in pages with `offset`/`limit`, or whole with `allow_large: true` on recent versions. Over-limit reads come back as a `PARTIAL view`.
- `Read` reads files, not directories (Claude uses `ls`), and refuses binary formats like `.xlsx` or `.zip`, suggesting a skill or script instead.
- Reading a file is also what triggers lazy-loaded context: a subdirectory `CLAUDE.md` and matching path-scoped rules load when Claude reads, writes or edits a file there (see [Path-scoped rules](lesson:cc-rules-memory)).

## Changing files: `Edit` vs `Write`

**`Edit`** performs exact string replacement: `old_string` → `new_string`. Three checks must pass:

1. **Read-before-edit**: Claude must have read the file in this conversation (a `PARTIAL view` does not count). Older models (Opus 4.6, Haiku 4.5 and earlier) always require it; newer models may edit an unread file when reading would not need a permission prompt. Viewing a single file via `cat`, `head`, `tail`, `sed -n 'X,Yp'`, `grep` or `rg` (no pipes) counts as a read.
2. **Exact match**: one whitespace or indentation difference misses.
3. **Uniqueness**: `old_string` must occur **exactly once**. If it occurs several times, Claude must include more surrounding context to pin one occurrence, or set `replace_all: true` to change all of them.

**`Write`** creates a file or overwrites it with complete content; it never appends or merges. Overwriting an existing file has the same read-first rule on older models (always on notebooks and partially read files).

```text
● Edit(src/billing/invoice.ts)
  ⎿ Error: Found 3 matches of the string to replace, but replace_all is false.
     To replace only one occurrence, provide more context to uniquely identify it.
● Read(src/billing/invoice.ts)
● Edit(src/billing/invoice.ts)   # old_string now includes the enclosing function signature
  ⎿ Updated src/billing/invoice.ts with 1 change
```

(Error wording illustrative.) The decision tree Claude follows, and you should expect:

```mermaid
flowchart TD
  A[Need to change a file] --> B{"Small, local change?"}
  B -->|yes| C["Edit with a unique old_string"]
  C --> D{"Edit failed: not unique?"}
  D -->|"same change everywhere"| E["Edit with replace_all: true"]
  D -->|"one specific spot"| F["Add surrounding context to old_string and retry"]
  F --> G{"Still no reliable anchor (generated or repetitive file)?"}
  G -->|yes| H["Read the full file, then Write the complete new content"]
  B -->|"no: rewrite most of the file / new file"| H
```

:::exam Edit uniqueness and the Read + Write fallback
CCAR-F 2.5 states it directly: `Edit` makes targeted modifications using **unique text matching**; when `Edit` fails because the anchor text is not unique, **use `Read` to load the full file and `Write` the result** as a reliable fallback. Distractors: "retry the same Edit", "use Bash `sed -i`" (bypasses checkpoints and is fragile), or "use Grep to edit".
:::

`NotebookEdit` changes Jupyter cells by `cell_id` with modes `replace` (default), `insert` (needs `cell_type`) and `delete`. `Edit`/`NotebookEdit` refuse non-UTF-8 files (except UTF-16 LE with BOM) rather than corrupt them.

## Searching: content vs paths

The conceptual split that exams test, and that makes Claude efficient, is simple:

| Question | Tool concept | Examples |
|---|---|---|
| "Which **files contain** this text?" | **Content search** (`Grep`) | callers of `chargeCard(`, an error message string, `import .* from 'legacy-auth'`, TODOs |
| "Which **files are named** like this?" | **Path/name matching** (`Glob`) | `**/*.test.tsx`, `src/**/migrations/*.sql`, `*.{json,yaml}` |
| "What does this file say?" | `Read` | follow the code once you know where to look |
| "Where is this symbol defined / referenced?" (typed languages) | `LSP` via a code-intelligence plugin | jump to definition, find references, type errors after edits |

**Grep** is built on ripgrep (ripgrep regex syntax, so escape metacharacters: `interface\{\}`). Output modes: `files_with_matches` (default, paths only), `content` (lines with numbers), `count`. It scopes with `glob` (e.g. `**/*.tsx`) or `type` (`py`, `rust`), supports `multiline: true`, and **respects `.gitignore`**.

**Glob** supports `**` recursion, returns up to **100** paths sorted by modification time (with a truncation flag), and does **not** respect `.gitignore` by default (`CLAUDE_CODE_GLOB_NO_IGNORE=false` changes that).

:::note Platform reality on current versions
On macOS, Linux and WSL, recent Claude Code versions leave `Glob` and `Grep` *out* of the default tool set: Claude searches with `find` and `grep` through `Bash`, which run embedded `bfs` and `ugrep` implementations, and those searches reach your hooks and permission rules as `Bash` calls. Windows keeps both tools by default. You get them back by naming them in `--tools` or `--allowedTools`, when `Bash` is removed (deny rule, `--disallowedTools`, `--restricted`), or for a subagent that lists them without `Bash`. The *selection logic* is identical whichever implementation runs; the Agent SDK scenarios in exams name `Grep` and `Glob` explicitly.
:::

### Building understanding incrementally

The efficient pattern, and the one CCAR-F 2.5 describes, is **search to find entry points, then read to follow the flow**, never "read every file up front":

```text
> How does a refund get from the API to the payment provider?

● Search(pattern: "refund", glob: "src/**/routes/*.ts", output: files_with_matches)
  ⎿ src/api/routes/refunds.ts
● Read(src/api/routes/refunds.ts)              # entry point: POST /refunds -> RefundService.create
● Search(pattern: "class RefundService")
● Read(src/services/refund-service.ts)         # calls gateway.refund() via PaymentGateway interface
● Search(pattern: "implements PaymentGateway")
● Read(src/gateways/stripe-gateway.ts)
  The flow is: route -> RefundService.create (validates against captured amount)
  -> PaymentGateway.refund -> StripeGateway (idempotency key = refund.id) ...
```

For **wrapper modules and re-exports**, first identify every exported name, then search for each across the codebase. If `src/lib/http/index.ts` re-exports `request` as both `httpRequest` and `apiCall`, a search for `request(` alone misses callers. The prompt that gets this right: "list everything `src/lib/http/index.ts` exports, including aliases, then find all call sites of each name".

The same discipline at scale (subagents, scratchpad files) is the subject of [Understanding large and unfamiliar codebases](lesson:cc-codebase-exploration).

## Running commands: `Bash`

- Each command runs in a **separate process**. A `cd` carries over in the main session only from a foreground command that exits 0 and ends inside the project or an added directory. **Environment variables do not persist** between commands (use `CLAUDE_ENV_FILE` or a `SessionStart` hook). Claude Code sources `~/.zshrc`/`~/.bashrc` once and applies aliases and functions; activate your virtualenv *before* launching.
- **Timeouts**: 2 minutes by default (`BASH_DEFAULT_TIMEOUT_MS`), Claude can request up to 10 minutes (`BASH_MAX_TIMEOUT_MS`). A foreground command that hits its timeout is **moved to the background** instead of killed (unless it starts with `sleep`).
- **Output**: valid results inline up to ~30,000 characters, beyond that a file path plus a preview; failures get a ~10,000-character head-and-tail excerpt. Exit code 1 is treated as benign only for search-like commands (`grep`, `rg`, `find`, `diff`, `test`, `git diff`, `git grep`).
- **Background commands**: Claude sets `run_in_background: true` for dev servers and watch builds, or you press `Ctrl+B` on a running command. Output goes to a file Claude reads with `Read`; `/tasks` lists and stops them. Interactive local sessions have no time limit on background commands; unattended runs (`-p`, CI, cloud) cap them (30 minutes by default, 10 for text-prompt `-p` runs, max 2 hours).

```text
> start the dev server and then check that /health returns 200
● Bash(npm run dev, run_in_background: true)
  ⎿ Running in background (ID: b1) · output: ~/.claude/.../b1.log
● Bash(curl -s -o /dev/null -w "%{http_code}" localhost:3000/health)
  ⎿ 200
```

## Watching things: `Monitor`

`Monitor` runs a command (or opens a WebSocket) in the background and feeds **each output line back to Claude as an event**, so Claude can react mid-conversation: tail a log and flag errors, poll a CI job, watch a directory. Each watch has a deadline: 5 minutes by default, 30 maximum (10 in a single-prompt `-p` run). It follows the same permission rules as Bash. Use it for "tell me when the deploy finishes" rather than having Claude sleep-loop.

## The web: `WebFetch` and `WebSearch`

- `WebSearch` returns result titles and URLs from Anthropic's search backend (up to eight backend searches per call, `allowed_domains`/`blocked_domains`), without fetching pages. An interactive session has a 200-search limit that refills over time.
- `WebFetch` reads a URL; for most pages a separate model call reads the page and answers Claude's question about it, so Claude often sees a focused extract rather than the raw page. Permission rules use `WebFetch(domain:example.com)`.
- Content from the web is untrusted input; auto mode's classifier specifically watches for actions driven by content Claude read.

## Delegation and coordination tools

- **`Agent`** spawns a subagent with its own context window; only its final result returns. Built-in types include **Explore** (read-only, fast codebase search with quick/medium/very thorough levels, skips your `CLAUDE.md`), **Plan** (read-only research during plan mode) and **general-purpose**. Launching a subagent does not prompt; its own tool calls do. Details in [Subagents](lesson:cc-subagents).
- **Task tools** (`TaskCreate`, `TaskUpdate`, ...) back the `Ctrl+T` checklist; `TodoWrite` is the legacy single tool (`CLAUDE_CODE_ENABLE_TASKS=0`). They are default only on older models; opt in with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`.
- **`AskUserQuestion`** asks you multiple-choice questions; it is how the "interview me" pattern works ([Prompting Claude Code effectively](lesson:cc-prompting-for-code)).
- **`EnterPlanMode` / `ExitPlanMode`**: Claude can switch into plan mode and present a plan for approval; `ExitPlanMode` is the approval prompt you see.
- **`EnterWorktree` / `ExitWorktree`**: create or enter an isolated git worktree mid-session ([Parallel work](lesson:cc-parallel-worktrees)).
- **`Skill`** runs a skill; **`ToolSearch`** loads deferred MCP tool definitions on demand so dozens of MCP tools do not bloat context.

## Controlling the tool set

```bash
claude --tools "Read,Edit,Bash"                    # restrict built-ins to these ("" = none, "default" = all)
claude --allowedTools "Bash(npm test)" "Read"      # pre-approve (no prompt) specific calls
claude --disallowedTools "WebFetch" "Bash(git push *)"   # remove/deny
```

Persistent control belongs in `permissions.allow/ask/deny` in settings, and in a subagent's `tools`/`disallowedTools` frontmatter (a read-only reviewer with `tools: Read, Grep, Glob` cannot edit, enforced by the harness).

:::pitfall Fighting the tools with Bash
Asking Claude to "just use sed" for multi-line source edits bypasses checkpoints (Bash-only changes are not rewindable), skips the read-before-edit safety check, and fails silently on regex mistakes. Let Claude use `Edit`/`Write` for source changes; reserve shell rewrites for genuinely mechanical codemods you will verify with tests and git.
:::

:::key
- Content search (Grep / `grep`) finds files *containing* text; path matching (Glob / `find`) finds files by *name pattern*; Read follows the flow once you know where to look.
- Build understanding incrementally: search for entry points, read, follow imports; for wrappers, enumerate exported names then search each.
- `Edit` needs an exact, unique `old_string` (or `replace_all`); when no unique anchor exists, `Read` the whole file and `Write` it back.
- Grep respects `.gitignore`; Glob does not by default and caps at 100 results.
- Bash: separate processes, env vars don't persist, 2-minute default timeout then auto-background, ~30k chars inline output.
- Monitor streams background output lines back as events; WebFetch summarizes pages via a separate model call.
:::

```quiz
[
  {"q":"You need every component test file in a React monorepo, wherever it lives. Which tool concept fits?","options":["Grep for describe( calls","Glob **/*.test.tsx","Read the src folder","WebSearch the repo name"],"answer":1,"explain":"Finding files by naming pattern is path matching (Glob). Grep searches file contents and would also hit non-test files or miss tests without describe."},
  {"q":"Claude's Edit fails with 'found 4 matches' when changing one specific return statement. What is the correct recovery?","options":["Set replace_all: true so every one of the matches is changed","Retry the identical Edit call a second time","Add unique context, or fall back to Read + Write","Use Glob to locate the exact line number"],"answer":2,"explain":"Edit requires a unique match. replace_all would change all four. More surrounding context, or reading the full file and writing it back, gives a reliable modification."},
  {"q":"An agent must find all callers of `formatMoney`, which is re-exported from src/lib/index.ts as both `formatMoney` and `fmt`. What strategy finds them all?","options":["Grep for 'formatMoney(' across the entire repo","Read every file under src/ from the top","List the wrapper's exports, search each name","Glob for files whose names contain money"],"answer":2,"explain":"Tracing usage across wrapper modules requires enumerating exported names (including aliases) first; searching only the original name misses aliased call sites."},
  {"q":"A `npm run build` command exceeds the Bash tool's default timeout in an interactive session. What happens?","options":["It is killed and reported to Claude as a failure","It moves to the background and keeps going","Claude Code exits with a timeout error","The timeout is silently doubled once"],"answer":1,"explain":"Foreground commands that hit their timeout move to the background instead of being stopped (unless they start with sleep or background tasks are disabled); output is written to a file."},
  {"q":"Why might Grep miss a match that a Glob listing shows exists in dist/bundle.js?","options":["Grep cannot parse minified JavaScript files","Grep honors .gitignore; Glob does not by default","Glob reads file contents while Grep reads names","Grep only searches the current directory level"],"answer":1,"explain":"Grep skips gitignored files; Glob includes them by default. To search a gitignored file, pass its path directly."},
  {"q":"On a current macOS install, a PreToolUse hook matching 'Grep' never fires during searches. Why?","options":["Hooks are not supported for any search tool","Searches run via find/grep inside the Bash tool","Searches always run inside the Explore subagent instead","The hook must use the wildcard matcher '*'"],"answer":1,"explain":"On macOS, Linux and WSL, Glob and Grep are absent by default; Claude searches with find/grep through Bash, so the calls reach hooks as Bash unless Grep/Glob are restored with --tools/--allowedTools or Bash is removed."}
]
```

```flashcards
[
  {"front": "Grep vs Glob in one line", "back": "Grep = search file *contents* (ripgrep regex); Glob = match file *paths/names* (e.g. **/*.test.tsx)"},
  {"front": "Three checks for Edit to apply", "back": "File read in this conversation (older models), exact match of old_string, old_string unique (or replace_all: true)"},
  {"front": "Fallback when Edit can't find a unique anchor", "back": "Read the full file, then Write the complete new content"},
  {"front": "Read tool default limits", "back": "25,000 tokens per call; whole files over 256 KB refused (use offset/limit or allow_large)"},
  {"front": "Glob result cap and .gitignore behavior", "back": "Up to 100 paths sorted by mtime; does not respect .gitignore by default (Grep does)"},
  {"front": "Bash default and max timeouts", "back": "2 minutes default (BASH_DEFAULT_TIMEOUT_MS), 10 minutes max (BASH_MAX_TIMEOUT_MS); timed-out commands move to background"},
  {"front": "Do env vars persist between Bash calls?", "back": "No. Each command is a separate process; use CLAUDE_ENV_FILE or a SessionStart hook"},
  {"front": "Monitor tool", "back": "Runs a background command or WebSocket and feeds each output line back to Claude as an event; 5 min default deadline, 30 max"},
  {"front": "Explore subagent", "back": "Built-in read-only search agent (Write/Edit denied), skips CLAUDE.md, thoroughness quick/medium/very thorough"},
  {"front": "Restrict built-in tools for a session", "back": "`--tools \"Read,Edit,Bash\"`; pre-approve with `--allowedTools`, remove with `--disallowedTools`"}
]
```
