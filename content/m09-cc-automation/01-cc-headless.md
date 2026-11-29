---
id: cc-headless
title: "Headless mode and scripting"
minutes: 30
level: intermediate
certs: ["CCAR-F:3.6", "CCAR-F:1.7", "CCDV-F:claude-code"]
summary: "Run Claude Code non-interactively with -p, control its tools and budget from the command line, parse its JSON and stream-json output, and manage sessions (resume, fork, isolate) from scripts."
---

Everything you do interactively in Claude Code can also run as one command that takes a prompt, does the work, prints a result and exits. That is **headless mode** (also called print mode), and it is what CI jobs, git hooks, cron jobs, editor integrations and your own shell pipelines are built on. The interactive REPL needs a person at the keyboard. A pipeline does not have one, so the flags in this lesson exist to replace that person: what Claude may do without asking, when to stop, how to return machine-readable output, and which conversation to continue.

The docs now describe `claude -p` as the **CLI form of the Claude Agent SDK**: it uses the same agent loop, tools and context management as the Python and TypeScript packages. When a script grows into an application, the move to the SDK is covered in [From Claude Code to the Agent SDK](lesson:cc-agent-sdk-bridge).

## The `-p` flag: the one switch that makes Claude scriptable

```bash
claude -p "What does the auth module do?"
```

`-p` (long form `--print`) processes the prompt, prints the response to stdout and exits. Without it, `claude "..."` opens an interactive session pre-filled with your prompt and **waits for input**. In a CI runner, that wait looks like a job that hangs until it times out.

Properties of a `-p` run that matter in automation:

- **Exit status.** 0 on success, non-zero when the run fails. An invalid flag is reported on stderr before the run starts. A failure *inside* the run, such as missing authentication, is printed as the result on stdout, so check both the exit code and the payload.
- **No workspace trust dialog.** Interactive sessions ask you to trust a new folder. `-p` skips that dialog (also when stdout isn't a TTY), and settings files that fail validation are silently ignored. A `-p` run in a cloned repository therefore runs that repository's project hooks and connects to its `.mcp.json` servers with no approval prompt. Only run `-p` in directories you trust, or use `--bare` (below).
- **Permission mode.** Since v2.1.302, a `-p` run that nothing assigns a mode to starts in **Manual** mode (`default`; `manual` is the alias). A tool call that would normally prompt is **denied**, unless something approves it: an `--allowedTools` entry, a `permissions.allow` rule, a `PermissionRequest` hook, or a `--permission-prompt-tool`. The run continues after the denial, so a missing permission shows up as a weaker result, not a crash.
- **Stdin.** Piped stdin becomes part of the prompt, with a 10 MB cap. Above the cap the run exits non-zero. For large inputs, write a file and name its path in the prompt.
- **Signals.** SIGTERM exits with code 143 and leaves the current turn unfinished. Only `SessionEnd` hooks run. Send SIGINT first if you want the turn to end cleanly.

:::exam The hanging pipeline
The classic CCAR-F item: a pipeline runs `claude "Analyze this PR for security issues"` and hangs waiting for input. The answer is **add `-p`**. The usual distractors: `CLAUDE_HEADLESS=true` (doesn't exist), `--batch` (doesn't exist), and `< /dev/null` (a Unix workaround, not the documented non-interactive mode). If an option names an environment variable or flag you've never seen in `claude --help`, it's almost certainly made up.
:::

### Slash commands and skills in `-p`

User-invoked skills and custom commands work in print mode. Put `/skill-name args` in the prompt string and Claude Code expands it before running, which is how CI reuses a team's review skill (see [Skills and custom slash commands](lesson:cc-skills-commands)). Terminal-only built-ins such as `/login` are unavailable. `/model sonnet`, `/effort high` and `/config key=value` accept their value as an argument. Skills served by MCP servers aren't supported in `-p`.

## Bare mode: reproducible runs that ignore the host machine

By default `claude -p` discovers everything an interactive session would: CLAUDE.md files, hooks, skills, custom commands, subagents, plugins, MCP servers, auto memory, from both the working directory and `~/.claude`. That's convenient on your laptop and a problem in CI, because the result depends on whatever happens to be on the runner.

```bash
export ANTHROPIC_API_KEY=...        # bare mode never reads OAuth or the keychain
claude --bare -p "Summarize README.md" --allowedTools "Read"
```

`--bare` skips hooks, LSP, plugin sync, auto memory, CLAUDE.md auto-discovery, keychain reads and background prefetches (it sets `CLAUDE_CODE_SIMPLE=1`). It still reads settings files and their permission rules. Claude gets Bash, file read and file edit tools, and you pass in exactly the context you want:

| To load | Flag |
|---|---|
| System prompt additions | `--append-system-prompt`, `--append-system-prompt-file` |
| Settings | `--settings <file-or-json>` |
| MCP servers | `--mcp-config <file-or-json>` (add `--strict-mcp-config` to ignore every other source) |
| Custom subagents | `--agents <file-or-json>` |
| Plugins | `--plugin-dir <path>`, `--plugin-url <url>` |
| CLAUDE.md from a directory | `--add-dir <dir>` |

Things bare mode turns off: hooks don't run, even ones passed with `--settings` or inside a plugin, and Agent SDK hook callbacks don't run either. Claude gets no system reminders (it isn't told when a file it edited changes on disk). Background commands and background subagents are unavailable. **If your pipeline depends on a hook, for example a PreToolUse guard, don't use `--bare`.** The docs recommend `--bare` for scripted calls that don't need hooks and say it will become the default for `-p` in a future release.

:::warning Bare mode and CLAUDE.md
CCAR-F 3.6 expects CI-invoked Claude Code to get project context (testing standards, fixture conventions, review criteria) from **CLAUDE.md**. Bare mode skips CLAUDE.md auto-discovery. Either run without `--bare` in a checked-out repository you trust, or pass the context explicitly with `--append-system-prompt-file CLAUDE.md` or `--add-dir .`.
:::

Two related modes: `--restricted` (meant for evaluation harnesses) removes Bash, other code-running tools and WebFetch, ignores user, project and local settings, and refuses `bypassPermissions`. `--safe-mode` turns off every customization so you can troubleshoot a broken configuration.

## Controlling what a headless run may do

Nobody is there to answer prompts, so you decide in advance what's allowed. There are three layers.

**1. Which tools exist.** `--tools "Read,Grep,Glob"` limits the built-in tool set (`""` means none, `"default"` means the default set). It doesn't affect MCP tools; to remove those, use `--disallowedTools "mcp__*"`.

**2. Which calls are pre-approved or forbidden.** `--allowedTools` / `--allowed-tools` and `--disallowedTools` / `--disallowed-tools` take [permission rule syntax](lesson:cc-permissions-sandbox), comma- or space-separated:

```bash
claude -p "Look at my staged changes and create an appropriate commit" \
  --allowedTools "Bash(git diff *),Bash(git log *),Bash(git status *),Bash(git commit *)"
```

The space before `*` matters: `Bash(git diff *)` matches `git diff` with or without arguments. `Bash(git diff*)` would also match `git diff-index`.

**3. The baseline mode.** `--permission-mode` accepts `default` (alias `manual`), `acceptEdits`, `plan`, `auto`, `dontAsk` and `bypassPermissions`:

| Mode | Headless behaviour | Typical use |
|---|---|---|
| `default` / `manual` | Calls that would prompt are denied unless an allow rule, hook or prompt tool approves them | Most scripts, together with `--allowedTools` |
| `dontAsk` | Every call that would prompt is denied. Reads in working directories, the read-only command set and allowed rules still run | Locked-down CI review jobs |
| `acceptEdits` | File writes and common filesystem commands (`mkdir`, `mv`, `cp`…) are auto-approved; other shell and network commands still need rules | Lint-fix and codemod jobs |
| `auto` | A classifier reviews each action | Unattended work where rules would be too long to write |
| `plan` | Read-only planning | Producing a plan artifact |
| `bypassPermissions` | No checks | Only in disposable, network-isolated sandboxes |

For unattended jobs, add `--permission-prompts none`. Anything that would wait on a permission host (an SDK `canUseTool` callback or a `--permission-prompt-tool`) is denied immediately, and Claude is told nobody can approve it. Tools that need a person, such as `AskUserQuestion`, are removed. Denials show up in the result's `permission_denials` array.

**Stop conditions.** `--max-turns N` caps agentic turns (no limit by default; the flag isn't listed in `claude --help` but is documented in the CLI reference). `--max-budget-usd 2.00` stops the run once the client-side cost estimate reaches the cap. Subagent spend counts toward it, and spend can overshoot, so leave headroom. A run that hits either cap ends with an error subtype, not a success (see below). `--fallback-model` names models to use when the main model is overloaded.

**System prompt.** `--append-system-prompt[-file]` adds your rules and keeps Claude Code's default prompt, which includes tool guidance and safety instructions. `--system-prompt[-file]` replaces it entirely, so you become responsible for everything the default provided. In a resumed conversation the original system prompt is reused until compaction, so changing the flag on resume doesn't take effect right away. For coding tasks, appending is almost always right.

## Output formats

`--output-format` takes `text` (default), `json` or `stream-json`.

### `json`: one result object

```bash
claude -p "Summarize this project" --output-format json
```

prints a single result message. Abridged:

```json title="result.json"
{
  "type": "result",
  "subtype": "success",
  "is_error": false,
  "result": "This project is a ...",
  "session_id": "8f1c2c1e-4d7a-4a40-9a51-0c7d3a2b9e11",
  "num_turns": 4,
  "duration_ms": 18234,
  "duration_api_ms": 15110,
  "total_cost_usd": 0.0731,
  "usage": { "input_tokens": 1520, "output_tokens": 812, "cache_read_input_tokens": 20480 },
  "modelUsage": { "claude-sonnet-...": { "costUSD": 0.0731 } },
  "permission_denials": [],
  "stop_reason": "end_turn"
}
```

Fields to rely on:

- `subtype`: `success`, or an error subtype: `error_max_turns`, `error_max_budget_usd`, `error_during_execution`, `error_max_structured_output_retries`. Error results carry an `errors` array and **have no `result` field**.
- `is_error`: boolean.
- `result`: the final text (success only).
- `session_id`: what you pass to `--resume` later.
- `total_cost_usd` and `modelUsage`: client-side cost estimates. With `--resume` or `--continue` they report the whole conversation's total, including earlier runs.
- `permission_denials`: tool calls that were refused. A non-empty array in CI usually means your `--allowedTools` is missing something.
- `structured_output`: present only when you passed `--json-schema` and the run produced valid output.

### `--json-schema`: validated structured output

```bash
claude -p "Extract the main function names from auth.py" \
  --output-format json \
  --json-schema '{"type":"object","properties":{"functions":{"type":"array","items":{"type":"string"}}},"required":["functions"]}' \
  | jq '.structured_output.functions'
```

Claude finishes its normal agentic work (reading files, running tools) and then returns output that validates against the schema in `structured_output`. Notes:

- An invalid schema stops the run with `Error: --json-schema is not a valid JSON Schema`. The `format` keyword (such as `"format": "email"`) is accepted but not enforced.
- If the run ends without valid output, for example Claude declined or validation retries ran out (`error_max_structured_output_retries`), **there is no `structured_output` field**. Check for it before use.
- `--json-schema` works only with `-p`. It's the CCAR-F answer to "machine-parseable findings that a script posts as inline PR comments" (see [Claude Code in CI/CD](lesson:cc-ci-cd)). Schema design itself (nullable fields, enums with an `other` option) is covered in [Structured outputs](lesson:api-structured-outputs).

### `stream-json`: newline-delimited events

```bash
claude -p "Explain recursion" --output-format stream-json --verbose --include-partial-messages \
  | jq -rj 'select(.type == "stream_event" and .event.delta.type? == "text_delta") | .event.delta.text'
```

Each line is one JSON object. You'll see:

- `{"type":"system","subtype":"init",...}`: model, tools, `mcp_servers` (each with `name` and `status`), `plugins`, and when present `plugin_errors` and `mcp_server_errors`. Fail a CI job when `mcp_server_errors` is non-empty, because an invalid `--mcp-config` entry is skipped silently and the run still exits 0.
- `assistant` and `user` messages: turns, tool_use and tool_result blocks. Messages from subagents and forked skills carry a non-null `parent_tool_use_id`. Add `--forward-subagent-text` to also get their text and thinking.
- `stream_event`: raw token deltas (needs `--include-partial-messages`).
- `system/api_retry`: a retryable API error, with `attempt`, `max_retries`, `retry_delay_ms`, `error_status` and an `error` category such as `rate_limit` or `overloaded`.
- `system/permission_denied` (with `--permission-prompts none`) and, with `--include-hook-events`, hook lifecycle events.
- `{"type":"result",...}`: the same shape as `json` output. **Find results by `type`**, because a background task notification can follow a result and start another turn.

`--input-format stream-json` is the matching input side: you write user messages as JSONL on stdin and keep the process alive across turns (`--replay-user-messages` echoes them back as acknowledgements). This is the protocol the Agent SDK uses internally. For anything beyond simple bidirectional use, switch to the SDK.

```mermaid
flowchart LR
  A["stdin / prompt arg"] --> B["claude -p"]
  B --> C{"--output-format"}
  C -->|text| D["final text on stdout"]
  C -->|json| E["single result object"]
  C -->|stream-json| F["JSONL: init, messages, stream_event, result"]
  E --> G["jq .result / .structured_output / .session_id"]
  F --> H["live UI, logs, CI gates on init errors"]
```

## Unix-style composition

Claude in `-p` mode behaves like a well-behaved Unix filter: text in, text out, meaningful exit codes.

```bash
# Explain a build failure
cat build-error.txt | claude -p 'concisely explain the root cause of this build error' > output.txt

# Typo linter as an npm script; piping the diff means Claude needs no Bash permission
#   "lint:claude": "git diff main | claude -p \"you are a typo linter. for each typo report filename:line then the issue. return nothing else.\""

# Security review of a PR, JSON for downstream tooling
gh pr diff "$1" | claude -p \
  --append-system-prompt "You are a security engineer. Review for vulnerabilities." \
  --output-format json | jq -r '.result'
```

Prefer piping data in over granting tools to fetch it. `git diff | claude -p` needs no `Bash(git diff *)` rule, gives Claude exactly the input you intend, and avoids a tool round trip.

A defensive wrapper for production scripts:

```bash title="claude-run.sh"
#!/usr/bin/env bash
set -euo pipefail
# usage: claude-run.sh "<prompt>" <schema.json>
out=$(claude -p "$1" \
  --output-format json \
  --json-schema "$(cat "$2")" \
  --permission-mode dontAsk \
  --allowedTools "Read,Grep,Glob" \
  --max-turns 15 \
  --max-budget-usd 1.50 \
  --no-session-persistence) || { echo "claude exited $?" >&2; exit 1; }

subtype=$(jq -r '.subtype' <<<"$out")
if [[ "$subtype" != "success" ]]; then
  echo "run failed: $subtype $(jq -c '.errors // []' <<<"$out")" >&2; exit 1
fi
if ! jq -e 'has("structured_output")' >/dev/null <<<"$out"; then
  echo "no structured output (declined or validation failed)" >&2; exit 1
fi
jq -c '.permission_denials' <<<"$out" | grep -q '^\[\]$' || echo "warning: tool denials" >&2
jq '.structured_output' <<<"$out"
```

:::pitfall Parsing the text output
Don't regex the `text` output to extract findings ("find lines starting with `- [HIGH]`"). The model's formatting varies run to run. Use `--output-format json --json-schema` and read `structured_output`, which has been validated against the schema.
:::

## Sessions in scripts: continue, resume, fork, isolate

Every `-p` run is a session with an ID and, by default, a transcript at `~/.claude/projects/<project>/<session-id>.jsonl`. Scripts control sessions with these flags:

| Flag | Effect |
|---|---|
| `-c`, `--continue` | Continue the most recent conversation in the current directory |
| `-r`, `--resume <id or name>` | Continue a specific session by ID, by **name**, or by absolute path to its `.jsonl` |
| `-n`, `--name <name>` | Give a session a display name you can later `--resume` |
| `--session-id <uuid>` | Choose the session ID up front (must be a valid UUID), so you don't have to parse it out |
| `--fork-session` | With `--resume`/`--continue`: copy the conversation into a **new** session ID and leave the original untouched |
| `--no-session-persistence` | Don't save the session at all; it can't be resumed (print mode only) |

```bash
# Capture an ID and continue later, even from another directory
sid=$(claude -p "Start a review of the payments module" --output-format json | jq -r '.session_id')
claude -p "Now focus on the database queries" --resume "$sid"

# Name a long-running investigation and pick it up tomorrow
claude -n "auth-investigation" -p "Map how session tokens are issued and validated"
claude --resume auth-investigation -p "Continue: which endpoints skip validation?"

# Pre-assign the ID (handy for parallel jobs)
id=$(uuidgen); claude -p --session-id "$id" "Analyze module A" >/dev/null
```

### Forking: divergent branches from one baseline

You've spent 40 turns building an analysis of a codebase and want to compare two refactoring strategies without one polluting the other:

```bash
base=$(claude -p "Analyze src/billing: data flow, invariants, test gaps. Do not edit." \
        --output-format json | jq -r .session_id)

claude -p --resume "$base" --fork-session --output-format json \
  "Propose a strategy-pattern refactor of the tax engine. Write it to plans/strategy.md" > a.json &
claude -p --resume "$base" --fork-session --output-format json \
  "Propose an event-sourced refactor of the tax engine. Write it to plans/events.md" > b.json &
wait
```

Both forks start with the full baseline analysis and then diverge in separate sessions. Without `--fork-session`, two concurrent resumes of the same session write to **one transcript** and messages can be lost. The docs say to add `--fork-session` whenever the same session is resumed in parallel. Interactively, `/branch` does the same thing. The SDK equivalent is `fork_session` (see [The Claude Agent SDK](lesson:agents-agent-sdk)).

```mermaid
flowchart TD
  B["Baseline session: codebase analysis"] -->|"--resume + --fork-session"| F1["Fork A: strategy pattern"]
  B -->|"--resume + --fork-session"| F2["Fork B: event sourcing"]
  B -->|"--resume (no fork)"| C["Same session continues"]
  F1 --> CMP["Compare plans"]
  F2 --> CMP
```

### Resume, or start fresh with a summary?

Resuming restores the conversation history, **including old tool results**. If files changed since then, those results are stale, and Claude may reason from a version of `auth.ts` that no longer exists. CCAR-F 1.7 tests exactly this judgment:

- **Resume** when the prior context is still mostly valid, such as continuing an investigation the next morning on unchanged code. If specific files changed, **tell the resumed session which ones**: "Since our last session, `src/auth/session.ts` and `src/auth/middleware.ts` were modified (commit abc123). Re-read those two before continuing." That gets a targeted re-analysis instead of a full re-exploration.
- **Start a new session with a structured summary** when much of the earlier tool output is stale, for example after a large refactor or a rebase. Have the old session write its findings to a file (`claude -p --resume "$sid" "Write a structured summary of findings, open questions and file:line references to notes/auth.md"`), then start fresh and inject that file. A clean context with a current summary beats a long context full of outdated tool results.

```bash
# Targeted re-analysis after code changed
changed=$(git diff --name-only "$LAST_ANALYZED_SHA"..HEAD -- src/auth)
claude --resume auth-investigation -p \
  "These files changed since your last analysis: ${changed//$'\n'/, }. Re-read only them and update your conclusions."
```

Other things to remember when resuming:

- **Flags aren't restored.** `--mcp-config`, `--plugin-dir`, `--add-dir`, `--settings`, `--tools`, `--allowedTools` and `--disallowedTools` must be passed again on every `--resume`/`--continue`.
- **Cost accumulates.** `total_cost_usd` on a resumed run includes earlier runs. Restored totals don't count toward `--max-budget-usd`.
- **Interrupted turns aren't continued** unless you set `CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1`.

### Session isolation

Isolation means each automated task gets its own context, with nothing inherited from a previous task that could bias it:

- In CI, **don't** `--continue` across jobs. `--continue` picks the most recent session in the directory, which on a shared runner might be someone else's job. Use explicit `--resume <id>` or, more often, no resume at all.
- Use `--no-session-persistence` for one-shot jobs, so nothing is written to disk and a later run can't resume it by accident.
- **A reviewer must not share the generator's session.** The session that wrote the code still holds its own reasoning and will tend to defend it. An independent `claude -p` with a fresh context catches more. CCAR-F 3.6 and 4.6 test this, and [Claude Code in CI/CD](lesson:cc-ci-cd) builds a pipeline around it.

:::exam Session questions on CCAR-F
- "Continue yesterday's named investigation" → `claude --resume <session-name>`.
- "Compare two approaches from one shared analysis" → fork (`--fork-session` / `fork_session`), not two fresh sessions that each redo the analysis, and not one session asked to do both.
- "Resume after teammates changed several files" → resume and **name the changed files** for targeted re-reading. Distractor: "resume and trust the earlier findings."
- "Prior tool results largely stale" → **new session plus structured summary**. Distractor: resume and ask Claude to "be careful about outdated information."
- "Review the code this session just generated" → a **separate** instance. Distractor: add "critically review your own work" to the same session, or turn up extended thinking.
:::

## Useful extras

- `--model sonnet|opus|<full-id>` and `--effort low..max` pin cost and quality per job. See [Models, effort, fast mode and permission modes](lesson:cc-models-modes).
- `--exclude-dynamic-system-prompt-sections` moves per-machine details (cwd, git status, memory paths) out of the system prompt. Use it for multi-user scripted workloads that should share a [prompt cache](lesson:ctx-prompt-caching).
- `--agents '{"reviewer":{"description":"...","prompt":"..."}}'` defines subagents inline for one run (see [Subagents](lesson:cc-subagents)).
- `--debug=hooks,mcp` / `--debug-file path` for diagnosing a pipeline without an interactive session.
- `BASH_DEFAULT_TIMEOUT_MS` raises the per-command timeout. When a long command moves to the background, a `-p` run can exit 0 before it finishes.

:::key Key takeaways
- `-p` / `--print` is the only documented non-interactive mode. Without it a pipeline hangs. `CLAUDE_HEADLESS` and `--batch` don't exist.
- Headless runs default to Manual mode, where unapproved calls are **denied**. Grant exactly what's needed with `--allowedTools`, and use `dontAsk` plus `--permission-prompts none` for locked-down jobs. Cap work with `--max-turns` and `--max-budget-usd`.
- `--output-format json` returns `result`, `session_id`, `subtype`, `total_cost_usd`, `usage` and `permission_denials`. Add `--json-schema` to get validated `structured_output`, and always check that the field exists.
- `stream-json` is JSONL. Gate CI on `system/init` errors (`mcp_server_errors`, `plugin_errors`) and find `result` messages by `type`.
- `--bare` gives reproducible runs but skips hooks and CLAUDE.md. Pass context explicitly when you use it.
- Use `--resume <name or id>` to continue, `--fork-session` to branch, and `--no-session-persistence` for one-shot jobs. Tell resumed sessions which files changed. Start fresh with a summary when old tool results are stale. Never review in the generating session.
:::

```quiz
[
  {"q": "A nightly job runs `claude \"Summarize open TODOs\"` and times out after 6 hours. Logs show Claude waiting for input. What is the correct fix?", "options": ["Set CLAUDE_HEADLESS=true in the job environment", "Run `claude -p \"Summarize open TODOs\"`", "Append `< /dev/null` to the command", "Add `--batch` to the command"], "answer": 1, "explain": "`-p`/`--print` is the documented non-interactive mode: it processes the prompt, prints and exits. CLAUDE_HEADLESS and --batch don't exist; redirecting stdin is a workaround, not the supported mode."},
  {"q": "Your script runs `claude -p ... --output-format json --json-schema schema.json`-style calls. Occasionally `jq '.structured_output.findings'` returns null and the downstream step crashes. What is the most robust handling?", "options": ["Retry the identical command until structured_output appears", "Check `subtype == \"success\"` and that `structured_output` exists before use; otherwise fail or fall back explicitly", "Switch to text output and parse it with regex", "Add 'always return JSON' to the prompt"], "answer": 1, "explain": "If Claude declines or validation retries run out (subtype error_max_structured_output_retries), the result has no structured_output field. Scripts must check subtype and field presence. Regex over text is less reliable, and prompt wording doesn't guarantee anything."},
  {"q": "You built a 30-turn analysis session of a legacy module and want to compare two migration strategies starting from that same analysis. Which approach fits best?", "options": ["Start two brand-new sessions that each re-run the full analysis from scratch", "Resume the session twice concurrently without extra flags so both share history", "Resume the analysis session twice with `--fork-session`, one per strategy", "Ask the original session to explore both strategies one after the other in order"], "answer": 2, "explain": "--fork-session copies the baseline into independent new sessions, so each branch keeps the shared analysis without contaminating the other. Concurrent resumes without forking write to one transcript and can lose messages; re-running wastes work; doing both in one session mixes the contexts."},
  {"q": "After a large refactor touched most files, a developer wants to continue yesterday's investigation session. What does the exam consider most reliable?", "options": ["`--resume` the session and continue as-is", "`--resume` and add 'be careful, some info may be outdated' so Claude re-verifies every stale fact on its own", "Have the old session write a structured summary, then start a new session seeded with it and current code", "Use `--continue` so the most recent context is used"], "answer": 2, "explain": "When most prior tool results are stale, a fresh session with an injected structured summary beats resuming with outdated tool outputs. Resuming is right only when prior context is mostly valid, and then you name the specific changed files."},
  {"q": "A CI review job passes `--bare` for reproducibility, but reviewers say Claude ignores the team's documented review criteria and a PreToolUse guard hook never fires. Why?", "options": ["--bare disables the Read tool, so Claude can only inspect files through Bash", "--bare skips CLAUDE.md auto-discovery and does not run hooks", "--bare only works with --output-format text, not JSON or stream-json", "--bare forces bypassPermissions mode for every tool call in the run"], "answer": 1, "explain": "Bare mode skips CLAUDE.md discovery, hooks (including ones passed with --settings), plugins and auto memory. Pass criteria with --append-system-prompt-file or --add-dir, and don't use --bare when the run depends on hooks."}
]
```

```flashcards
[
  {"front": "Flag that makes Claude Code non-interactive", "back": "`-p` / `--print`: process the prompt, print to stdout, exit"},
  {"front": "Three `--output-format` values", "back": "`text` (default), `json` (single result object), `stream-json` (JSONL events; add `--verbose`, and `--include-partial-messages` for token deltas)"},
  {"front": "Where `--json-schema` output appears", "back": "In the `structured_output` field of the JSON result. The field is absent if the run failed or declined, so check before use"},
  {"front": "Result error subtypes", "back": "`error_max_turns`, `error_max_budget_usd`, `error_during_execution`, `error_max_structured_output_retries` (success = `success`)"},
  {"front": "Default permission mode of a `claude -p` run (v2.1.302+)", "back": "Manual (`default`): calls that would prompt are denied unless an allow rule, hook or permission-prompt tool approves"},
  {"front": "Branch a resumed conversation into a new session ID", "back": "`--resume <id|name> --fork-session` (or `--continue --fork-session`); the original stays unchanged"},
  {"front": "Prevent a one-shot run from being saved or resumed", "back": "`--no-session-persistence` (print mode only)"},
  {"front": "What `--bare` skips", "back": "Hooks, plugins, MCP auto-discovery, CLAUDE.md, auto memory, keychain/OAuth, LSP, system reminders. Context must be passed with flags"},
  {"front": "Flags you must repeat on `--resume`", "back": "`--mcp-config`, `--plugin-dir`, `--add-dir`, `--settings`, `--fallback-model`, `--tools`, `--allowedTools`, `--disallowedTools`"},
  {"front": "Cap a headless run's work", "back": "`--max-turns N` and `--max-budget-usd X` (client-side estimate, subagents included; leave headroom)"}
]
```
