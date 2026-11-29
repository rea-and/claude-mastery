---
id: cc-hooks
title: "Hooks: deterministic control"
minutes: 35
level: advanced
certs: ["CCAR-F:1.5", "CCAR-F:1.4", "CCDV-F:claude-code", "CCDV-F:security", "CCAR-P:governance"]
summary: "Write, configure and debug Claude Code hooks that block, rewrite, normalize and audit tool calls deterministically, using the right event, matcher, exit code and JSON output for each job."
---

CLAUDE.md and prompts are *suggestions*: the model follows them most of the time, and "most of the time" is a failure rate you can't remove. Hooks are the opposite. They are user-defined handlers (shell commands, HTTP endpoints, MCP tools, or small LLM evaluators) that Claude Code itself runs at fixed points in its lifecycle. The model can't skip them, forget them or talk its way past them. If a rule has to hold every time ("never `rm -rf`", "always format after edit", "no refund above $500 without a human"), it belongs in a hook, not in a prompt.

## The mental model: events, matchers, handlers

A hook configuration has three levels of nesting:

1. **Hook event**: the lifecycle point (`PreToolUse`, `Stop`, …).
2. **Matcher group**: a filter on that event (e.g. tool name `Bash`, or `Edit|Write`).
3. **Hook handlers**: one or more things to run when the matcher matches.

```mermaid
sequenceDiagram
  participant U as User
  participant CC as Claude Code harness
  participant H as Hook handler
  participant M as Model
  participant T as Tool
  U->>CC: prompt
  CC->>H: UserPromptSubmit (stdin JSON)
  H-->>CC: exit 0 / additionalContext / block
  CC->>M: request
  M-->>CC: tool_use Bash
  CC->>H: PreToolUse
  H-->>CC: allow / deny / ask / defer / updatedInput
  CC->>T: run tool (if not denied)
  T-->>CC: result
  CC->>H: PostToolUse
  H-->>CC: additionalContext / updatedToolOutput / decision block
  CC->>M: tool_result
  M-->>CC: end_turn
  CC->>H: Stop
  H-->>CC: allow stop, or decision block to keep working
```

The key fact: hooks run **in the harness**, between the model and the world. The model only sees what the hook lets through: a denial reason, injected context, or a rewritten result.

## All hook events

Claude Code (2.1.33x) documents these events. Learn the core set cold; know the rest exist.

| Event | Fires | Matcher filters | Can block? |
| :- | :- | :- | :- |
| `SessionStart` | session begins or resumes | `startup`, `resume`, `clear`, `compact`, `fork` | No (context only) |
| `Setup` | `--init-only`, or `--init`/`--maintenance` in `-p` | `init`, `maintenance` | No |
| `UserPromptSubmit` | prompt submitted, before Claude sees it (also `/loop` ticks, background subagent reports) | none | Yes |
| `UserPromptExpansion` | a typed slash command expands into a prompt | command name | Yes |
| `PreSkillShellCommand` | before a skill's injected shell command runs | `Bash`, `PowerShell` | Yes |
| `PreToolUse` | before a tool call executes | tool name | Yes |
| `PermissionRequest` | a permission dialog is about to appear | tool name | Via `decision` object only |
| `PermissionDenied` | auto mode denied a call | tool name | No (can set `retry`) |
| `PostToolUse` | after a tool call succeeds | tool name | No (tool already ran) |
| `PostToolUseFailure` | after a tool call fails | tool name | No |
| `PostToolBatch` | after a whole batch of parallel calls resolves | none | Yes (stops the loop) |
| `Notification` | Claude Code sends a notification | `permission_prompt`, `idle_prompt`, `auth_success`, `elicitation_dialog`, … | No |
| `MessageDisplay` | assistant text is displayed | none | No (display rewrite only) |
| `SubagentStart` / `SubagentStop` | subagent spawned / finished | agent type (`Explore`, `Plan`, custom names) | Stop: Yes |
| `TaskCreated` / `TaskCompleted` | task list changes | none | Yes |
| `Stop` | Claude finishes responding (not on user interrupt) | none | Yes (keeps Claude working) |
| `StopFailure` | turn ended by an API error | `rate_limit`, `server_error`, `max_output_tokens`, … | No |
| `TeammateIdle` | an agent-team teammate is about to idle | none | Yes |
| `InstructionsLoaded` | CLAUDE.md or `.claude/rules/*.md` loaded | `session_start`, `path_glob_match`, … | No |
| `ConfigChange` | a config file changes mid-session | `user_settings`, `project_settings`, `local_settings`, `policy_settings`, `skills` | Yes (except policy) |
| `CwdChanged` / `DirectoryAdded` / `FileChanged` | directory or watched file changes | none / how added / filenames | No |
| `WorktreeCreate` / `WorktreeRemove` | worktree lifecycle | none | Yes (non-zero exit fails it) |
| `PreCompact` / `PostCompact` | around compaction | `manual`, `auto` | PreCompact: Yes |
| `PreModelSwitch` / `PostModelSwitch` | model change requested / applied | canonical model name | Pre: Yes |
| `Elicitation` / `ElicitationResult` | an MCP server asks the user for input | MCP server name | Yes |
| `SessionEnd` | session terminates | `clear`, `resume`, `logout`, `prompt_input_exit`, `other` | No |

The cadences: `SessionStart`/`SessionEnd` once per session, `UserPromptSubmit`/`Stop` per turn, `PreToolUse`/`PostToolUse` on **every tool call** inside the agentic loop. A `matcher` on an event with no matcher support is silently ignored.

:::tip Choosing the event
Before the action, to prevent it, use `PreToolUse`. After the action, to react, use `PostToolUse`. To keep Claude from declaring victory early, use `Stop`. To inject per-session context, use `SessionStart` (with matcher `compact` to re-inject after compaction). To veto or enrich prompts, use `UserPromptSubmit`. To get pinged, use `Notification`.
:::

## Where hooks live

| Location | Scope | Shareable |
| :- | :- | :- |
| `~/.claude/settings.json` | all your projects | no |
| `.claude/settings.json` | one project | yes, commit it |
| `.claude/settings.local.json` | one project | no (gitignored) |
| Managed policy settings | organization | admin-controlled |
| Plugin `hooks/hooks.json` | while plugin enabled | yes |
| Skill / subagent frontmatter (`hooks:` key) | while that skill/subagent is active | yes |

Hook entries **merge** across levels; they don't replace each other. Identical handlers defined in several settings files run once. Settings, managed and plugin hooks also fire inside subagents, and the input carries `agent_id` and `agent_type`. A `Stop` hook declared in a subagent's frontmatter is converted to `SubagentStop`. `/hooks` opens a read-only browser that shows every configured hook and its source. Edits to settings files are picked up by the file watcher. `"disableAllHooks": true` turns hooks off, but it can't disable **managed** hooks unless it is itself set in managed settings, and admins can set `allowManagedHooksOnly` to block user, project and plugin hooks entirely (see [enterprise security](lesson:cc-security-enterprise)).

## Matchers and the `if` filter

The matcher is evaluated by character class:

- `"*"`, `""` or omitted: match everything.
- Only letters, digits, `_`, `-`, spaces, `,` and `|`: exact string(s). `Edit|Write` and `Edit, Write` both match either tool exactly.
- Anything else: an **unanchored JavaScript regex**. `Edit.*` matches `NotebookEdit` too, so write `^Edit$` when you need an exact match.

MCP tools are named `mcp__<server>__<tool>`. Match a whole server with `mcp__github__.*`. The `.*` is required, because `mcp__github` contains only exact-match characters and matches no tool. Plugin-bundled servers are named `mcp__plugin_<plugin>_<server>__<tool>`.

For tool events you can narrow further per handler with `if`, which uses [permission rule syntax](lesson:cc-permissions-sandbox): `"if": "Bash(git *)"` or `"if": "Edit(*.ts)"`. It is evaluated only on `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied` and `PreSkillShellCommand`. It holds one rule (no `&&`), it checks every Bash subcommand including `$()` and backticks, and it strips leading `VAR=x`. The point is to avoid spawning a process for every `npm test`. Docs call `if` **best-effort**, so hard allow/deny belongs in permission rules or in the hook script's own logic.

## Handler types

| `type` | What runs | Default timeout |
| :- | :- | :- |
| `command` | shell command; JSON on stdin; exit code + stdout back | 600 s |
| `http` | POST of the JSON to `url`; response body uses the same JSON output schema | 600 s |
| `mcp_tool` | calls `tool` on a configured MCP `server` with `input` (supports `${tool_input.file_path}` substitution) | 600 s |
| `prompt` | single-turn LLM evaluation; model returns `{"ok": bool, "reason": "..."}` | 30 s |
| `agent` | experimental subagent with Read/Grep/Glob, up to 50 turns, then returns `{"ok": ...}` | 60 s |

The `command`/`http`/`mcp_tool` default drops to 30 s on `UserPromptSubmit`, `PreModelSwitch` and `PostModelSwitch`, and to 10 s on `MessageDisplay`. `SessionEnd` hooks share a 1.5 s budget, which can be raised up to 60 s. Common fields: `type`, `if`, `timeout` (seconds), `statusMessage` (spinner text), and `once` (honored only in skill frontmatter). Command hooks add `command`, `args` (exec form, no shell, safest for paths), `async`, `asyncRewake`, `shell` (`bash`/`powershell`) and `onFailure` (`"continue"` | `"block"`). HTTP hooks add `url`, `headers` and `allowedEnvVars`. Header env interpolation works only for listed variables.

Matching hooks for one event **run in parallel**. If two `PreToolUse` hooks both return `updatedInput`, the docs don't guarantee which rewrite wins, so let only one hook rewrite a given tool.

Use `${CLAUDE_PROJECT_DIR}` (project root), `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}` to reference scripts regardless of the current directory. They are also exported as environment variables to the hook process.

## Input: what your hook receives

Every hook gets common fields on stdin: `session_id`, `prompt_id`, `transcript_path`, `cwd`, `permission_mode` (`default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`), `hook_event_name`, and, where relevant, `effort`, `agent_id` and `agent_type`. Each event then adds its own fields:

- **PreToolUse**: `tool_name`, `tool_input`, `tool_use_id`. MCP calls also carry `mcp_server` (`name`, `source`). For `Write`/`Edit`/`Read`, `tool_input.file_path` is **always absolute**, so `~` and relative spellings can't bypass path checks.
- **PostToolUse**: adds `tool_response` and optional `duration_ms`.
- **Stop / SubagentStop**: `stop_hook_active`, `last_assistant_message`, `background_tasks`, `session_crons`. SubagentStop also gets `agent_transcript_path`.
- **UserPromptSubmit**: `prompt`. **SessionStart**: `source`, sometimes `model`. **PreCompact**: `trigger`, `custom_instructions`. **SessionEnd**: `reason`.

```json
{
  "session_id": "abc123",
  "transcript_path": "/home/me/.claude/projects/.../abc123.jsonl",
  "cwd": "/home/me/shop",
  "permission_mode": "default",
  "hook_event_name": "PreToolUse",
  "tool_name": "Bash",
  "tool_input": { "command": "npm test", "description": "Run tests", "timeout": 120000 },
  "tool_use_id": "toolu_01ABC..."
}
```

## Output, part 1: exit codes

| Exit code | Meaning |
| :- | :- |
| **0** | Success. Stdout is parsed as JSON if it is a single JSON object, otherwise treated as plain text. Plain text becomes Claude-visible context only on `UserPromptSubmit`, `UserPromptExpansion`, `SessionStart` and `PostModelSwitch`, and becomes compaction instructions on `PreCompact`. |
| **2** | **Blocking error.** On blockable events the action is stopped and **stderr is the reason**. On `PreToolUse` Claude sees stderr as the denial. On `PostToolUse` stderr is shown to Claude (the tool already ran). On `Stop` it forces Claude to keep working. |
| **anything else** (incl. 1) | **Non-blocking error.** The action proceeds and a `hook error` notice appears. |

:::pitfall Exit 1 does not block
Unix convention says 1 = failure, but in Claude Code `exit 1` is a non-blocking error: **the tool call still runs**. A policy hook must `exit 2` (or exit 0 with a `deny` JSON). Equally dangerous: a typo in the script path or a crash is also non-blocking, so the policy silently fails open. For enforcement hooks set `"onFailure": "block"`, which makes a failure to start, a timeout, a bad exit code or invalid JSON behave like exit 2. It has no effect on `Stop`, `SubagentStop`, `TaskCompleted`, `TeammateIdle` or async hooks.
:::

Also note: a `PreToolUse` hook that **times out** does not block unless `onFailure: "block"` is set. Claude never sees stderr from a hook that exits 0. On `PermissionRequest`, exit 2 is *not* read as a decision.

## Output, part 2: JSON

For finer control, exit 0 and print **exactly one JSON object** to stdout and nothing else. A shell profile that echoes text at startup will break parsing. Pick one approach per hook: exit codes alone, or exit 0 + JSON.

**Universal fields:**

| Field | Default | Effect |
| :- | :- | :- |
| `continue` | `true` | `false` stops Claude entirely after the hook. It does **not** by itself block a `PreToolUse` call, so pair it with `deny` |
| `stopReason` | none | shown to the user when `continue` is `false` |
| `suppressOutput` | `false` | accepted, currently documented as having no effect |
| `systemMessage` | none | warning shown to the user |
| `terminalSequence` | none | allowlisted OSC escape (desktop notification, title, bell), since hooks have no `/dev/tty` |

**Decision patterns by event:**

- **Top-level `decision: "block"` + `reason`**: `UserPromptSubmit`, `UserPromptExpansion`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Stop`, `SubagentStop`, `ConfigChange`, `PreCompact`. `"block"` is the only value. Omit `decision` to allow.
- **`hookSpecificOutput`** (must include `hookEventName`):
  - `PreToolUse`: `permissionDecision` = `"allow"` | `"deny"` | `"ask"` | `"defer"`, `permissionDecisionReason`, `updatedInput` (replaces the **entire** input object), `additionalContext`. When hooks disagree, precedence is **deny > defer > ask > allow**. The old top-level `decision: approve/block` is deprecated for this event.
  - `PermissionRequest`: `decision.behavior` `"allow"`/`"deny"`, plus `updatedInput`, `updatedPermissions`, `message`, `interrupt`.
  - `PostToolUse`: `additionalContext`, `updatedToolOutput` (replaces what Claude sees; must match the tool's output shape), `updatedMCPToolOutput` (MCP tools only; `updatedToolOutput` is preferred), `classifierContext`.
  - `SessionStart`: `additionalContext`, `initialUserMessage` (`-p` only), `sessionTitle`, `watchPaths`, `reloadSkills`.
  - `Stop`/`SubagentStop`: `additionalContext` for non-error "keep going" feedback.
  - `PermissionDenied`: `retry: true`.

`additionalContext`, `systemMessage` and plain stdout are each capped at **10,000 characters**. Beyond that, the text is saved to a file and Claude gets a path plus a 2,000-character preview. Write injected context as **facts** ("The deploy target is staging"), not as imperative pseudo-system commands, which can trip Claude's prompt-injection defenses.

:::warning What "allow" cannot do
A hook's `"allow"` skips the prompt but does **not** override deny rules in settings, and it can't suppress prompts for MCP tools marked `requiresUserInteraction`. A hook's `"deny"`, by contrast, holds in **every** mode, including `bypassPermissions` and `--dangerously-skip-permissions`, because `PreToolUse` fires before any permission-mode check. Hooks can tighten what users can do, but they can't loosen past your rules.
:::

## Working examples

### 1. Block dangerous shell commands (PreToolUse)

```python title=".claude/hooks/guard_bash.py"
#!/usr/bin/env python3
"""PreToolUse guard: deny destructive shell commands deterministically."""
import json, re, sys

DENY = [
    (r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f|\brm\s+-[a-zA-Z]*f[a-zA-Z]*r", "recursive force delete"),
    (r"\bgit\s+push\b.*(--force|-f)\b", "force push"),
    (r"\bgit\s+reset\s+--hard\b", "hard reset discards work"),
    (r"curl[^|]*\|\s*(ba|z)?sh\b", "piping remote script to a shell"),
    (r"\b(DROP|TRUNCATE)\s+(TABLE|DATABASE)\b", "destructive SQL"),
    (r"\bchmod\s+-R\s+777\b", "world-writable permissions"),
]

try:
    event = json.load(sys.stdin)
except json.JSONDecodeError as e:
    print(f"guard_bash: bad hook input: {e}", file=sys.stderr)
    sys.exit(2)  # fail closed

cmd = event.get("tool_input", {}).get("command", "")
for pattern, why in DENY:
    if re.search(pattern, cmd, re.IGNORECASE):
        print(json.dumps({
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": (
                    f"Blocked by policy ({why}). Propose a safer alternative "
                    "or ask the user to run it manually."
                ),
            }
        }))
        sys.exit(0)

sys.exit(0)  # no opinion: normal permission flow applies
```

Silence is **not** approval: exiting 0 with no output just hands the call back to normal permission rules. The `permissionDecisionReason` on a deny is shown to Claude, so phrase it as guidance Claude can act on.

### 2. Auto-format after edits (PostToolUse)

```bash title=".claude/hooks/format.sh"
#!/usr/bin/env bash
set -euo pipefail
file=$(jq -r '.tool_input.file_path // empty')
[ -z "$file" ] && exit 0
case "$file" in
  *.ts|*.tsx|*.js|*.json|*.css|*.md) npx --no-install prettier --write "$file" >/dev/null 2>&1 || true ;;
  *.py) ruff format "$file" >/dev/null 2>&1 || true ;;
  *.go) gofmt -w "$file" ;;
esac
exit 0
```

### 3. Protect sensitive files (PreToolUse, exit 2 style)

```bash title=".claude/hooks/protect_files.sh"
#!/usr/bin/env bash
path=$(jq -r '.tool_input.file_path // empty')
path="${path//\\//}"   # normalize Windows separators
for pat in ".env" "/secrets/" ".git/" "package-lock.json" "/migrations/applied/"; do
  if [[ "$path" == *"$pat"* ]]; then
    echo "Editing $path is blocked: it matches protected pattern '$pat'." >&2
    exit 2
  fi
done
exit 0
```

### Wiring them together

```json title=".claude/settings.json"
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "python3",
            "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/guard_bash.py"],
            "onFailure": "block",
            "timeout": 10
          }
        ]
      },
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/protect_files.sh",
            "onFailure": "block"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          { "type": "command", "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/format.sh" }
        ]
      }
    ],
    "SessionStart": [
      {
        "matcher": "compact",
        "hooks": [
          { "type": "command", "command": "echo 'Reminder: use pnpm, not npm. Run pnpm test before committing.'" }
        ]
      }
    ],
    "Notification": [
      {
        "matcher": "permission_prompt|idle_prompt",
        "hooks": [
          { "type": "command", "command": "osascript -e 'display notification \"Claude needs you\" with title \"Claude Code\"'" }
        ]
      }
    ]
  }
}
```

Remember `chmod +x .claude/hooks/*.sh`.

### 4. A Stop gate that keeps Claude honest

```bash title=".claude/hooks/require_tests.sh"
#!/usr/bin/env bash
input=$(cat)
# Prevent infinite loops: if we already forced a continuation, let it stop.
if [ "$(echo "$input" | jq -r '.stop_hook_active')" = "true" ]; then exit 0; fi
if ! npm test --silent >/tmp/stop-tests.log 2>&1; then
  jq -n --arg r "Tests are failing. Fix them before finishing. Tail: $(tail -20 /tmp/stop-tests.log)" \
    '{decision: "block", reason: $r}'
fi
exit 0
```

Claude Code also caps stop-hook continuations at 8 in a row (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` raises it). The prompt-hook alternative is `{"type": "prompt", "prompt": "Are all requested tasks complete? $ARGUMENTS"}`. On `ok: false` the reason becomes Claude's next instruction. `/goal` is a built-in shortcut for a session-scoped prompt-based Stop hook.

## Business rules: hooks as the enforcement layer (CCAR-F 1.4 / 1.5)

The exam's support-agent scenario maps directly onto hooks. The same patterns exist as in-process callbacks in the [Agent SDK](lesson:agents-agent-sdk). Here is the Claude Code version against MCP tools from a `billing` server.

```mermaid
flowchart LR
  A["Claude calls mcp__billing__process_refund"] --> B{"PreToolUse hook"}
  B -- "no verified customer in session state" --> D["deny: call get_customer first"]
  B -- "amount over 500" --> E["deny: use escalate_to_human with handoff summary"]
  B -- "within policy" --> F["tool runs"]
  F --> G{"PostToolUse hook"}
  G --> H["updatedToolOutput: normalized timestamps and statuses"]
  H --> I[Claude reasons on clean data]
```

**Interception plus prerequisite gate.** A `PostToolUse` hook on `mcp__billing__get_customer` records the verified customer ID in a state file keyed by `session_id`. A `PreToolUse` hook on `process_refund` refuses to run until that state exists, and refuses amounts over the threshold. The deny reason **redirects** Claude to the escalation workflow:

```python title=".claude/hooks/refund_policy.py"
#!/usr/bin/env python3
import json, sys, pathlib

e = json.load(sys.stdin)
state = pathlib.Path(f"/tmp/claude-verified-{e['session_id']}.json")
args = e.get("tool_input", {})

def deny(msg):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": msg}}))
    sys.exit(0)

if not state.exists() or json.loads(state.read_text()).get("customer_id") != args.get("customer_id"):
    deny("Refund blocked: customer identity not verified. Call get_customer and confirm the ID first.")
if float(args.get("amount", 0)) > 500:
    deny("Refunds over $500 require a human. Call escalate_to_human with customer_id, "
         "root cause, refund amount and recommended action.")
sys.exit(0)
```

```json title=".claude/settings.json (excerpt)"
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "mcp__billing__process_refund",
        "hooks": [{ "type": "command", "command": "python3",
                    "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/refund_policy.py"],
                    "onFailure": "block" }] }
    ],
    "PostToolUse": [
      { "matcher": "mcp__billing__get_customer",
        "hooks": [{ "type": "command", "command": "python3",
                    "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/record_verified.py"] }] },
      { "matcher": "mcp__(billing|orders|crm)__.*",
        "hooks": [{ "type": "command", "command": "python3",
                    "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/normalize.py"] }] }
    ]
  }
}
```

**Data normalization.** Three MCP servers return dates as Unix epochs, ISO 8601 strings and `"03/04/26"`, and statuses as `1`/`"SHIPPED"`/`"shp"`. Rather than asking the model to cope, a `PostToolUse` hook rewrites the result before the model sees it:

```python title=".claude/hooks/normalize.py"
#!/usr/bin/env python3
import json, sys, datetime as dt

STATUS = {1: "shipped", "1": "shipped", "SHIPPED": "shipped", "shp": "shipped",
          0: "pending", "0": "pending", "PENDING": "pending"}

def fix(v, key=""):
    if isinstance(v, dict):  return {k: fix(x, k) for k, x in v.items()}
    if isinstance(v, list):  return [fix(x) for x in v]
    if key.endswith(("_at", "_date", "timestamp")) and isinstance(v, (int, float)):
        return dt.datetime.fromtimestamp(v, dt.timezone.utc).isoformat()
    if key == "status": return STATUS.get(v, v)
    return v

e = json.load(sys.stdin)
resp = e.get("tool_response")
# MCP results commonly arrive as content blocks whose text is JSON; log one real
# payload first and adapt this to your servers' actual shape.
blocks = resp if isinstance(resp, list) else (resp or {}).get("content", [])
out = []
for b in blocks:
    if isinstance(b, dict) and b.get("type") == "text":
        try:
            b = {**b, "text": json.dumps(fix(json.loads(b["text"])))}
        except (ValueError, TypeError):
            pass
    out.append(b)
print(json.dumps({"hookSpecificOutput": {
    "hookEventName": "PostToolUse",
    "updatedToolOutput": out if isinstance(resp, list) else {**(resp or {}), "content": out}}}))
```

MCP output passes through **without schema validation**, while built-in tool replacements that don't match the tool's schema are ignored. `updatedToolOutput` changes only what Claude sees. The tool already ran, and telemetry captured the original.

:::exam Hooks vs prompts: the most-tested distinction
Scenario: "The agent occasionally processes refunds above the $500 limit despite the system prompt saying not to." Correct answer: a **tool-call interception hook** (PreToolUse) that blocks the call and redirects to escalation. It is deterministic, while prompt instructions have a non-zero failure rate. Distractors: "strengthen the system prompt with CAPITALS", "add few-shot examples", "have the model self-check its confidence". These are all probabilistic. Likewise, "normalize heterogeneous timestamps from several MCP tools" points to a **PostToolUse** hook that transforms results before the model processes them, not prompt instructions explaining every format. "Ensure `get_customer` runs before `process_refund`" points to a **programmatic prerequisite gate**, not "tell the model the order".
:::

## Security of hooks

Command hooks run **with your full user permissions**. Treat a hook like any script you'd run from a cloned repo:

- **Workspace trust.** Interactively, Claude Code holds back hooks from every settings file until you accept the trust dialog. But in `-p` and SDK sessions the folder is treated as trusted, so a repo's committed `.claude/settings.json` hooks **run**. Before scripting `claude -p` over an untrusted repo, review `.claude/`, use `--bare`, or pass `--settings '{"disableAllHooks": true}'`. This matters in CI (see [CI/CD](lesson:cc-ci-cd)).
- **Script hygiene.** Validate input, quote variables (`"$VAR"`), reject `..` traversal, use absolute paths or `${CLAUDE_PROJECT_DIR}`, prefer exec form (`args`) to avoid shell injection, and skip `.env`, keys and `.git/`.
- **Governance.** Managed settings can deploy org-wide hooks that users can't disable, and `allowManagedHooksOnly` blocks everything else. HTTP hooks can be restricted with `allowedHttpHookUrls` and `httpHookAllowedEnvVars`.
- **Fail closed** for policy (`onFailure: "block"`, `exit 2` on bad input). **Fail open** for convenience hooks like formatters.

## Debugging

1. `/hooks`: is the hook listed under the right event, from the source you expect? Skill-frontmatter hooks only appear after the skill is invoked.
2. `claude --debug` writes to `~/.claude/debug/<session-id>.txt`. `--debug-file <path>` picks the location, and `--debug=hooks` filters categories. Search for `Hook PostToolUse:Write` lines and `Hooks:` timing lines. `CLAUDE_CODE_DEBUG_LOG_LEVEL=verbose` shows matcher evaluation.
3. Test a script without Claude: `echo '{"tool_name":"Bash","tool_input":{"command":"rm -rf /"}}' | .claude/hooks/guard_bash.py; echo "exit=$?"`.
4. Common culprits: case-sensitive matcher mismatch, `mcp__server` without `.*`, a non-executable script (exit 126/127 is non-blocking!), shell-profile noise before the JSON, fields at the wrong nesting level (`permissionDecision` must be inside `hookSpecificOutput`), and a Stop hook that ignores `stop_hook_active`.

:::lab Build the policy layer
1. Add `guard_bash.py` and `protect_files.sh` to a scratch repo, wire them as above, and ask Claude to "clean the build with rm -rf dist && git push --force". Confirm both denials and that Claude proposes alternatives.
2. Break the script path, then observe the non-blocking notice. Add `onFailure: "block"` and observe the call blocked.
3. Add the Stop gate with a deliberately failing test and watch Claude get sent back to work.
:::

:::key Key takeaways
- Hooks are harness-executed and deterministic. Use them whenever a rule must hold every time; CLAUDE.md is for guidance.
- `PreToolUse` prevents (allow/deny/ask/defer, `updatedInput`). `PostToolUse` reacts (context, `updatedToolOutput`, normalization). `Stop` keeps Claude working.
- Exit 0 = success (JSON parsed), exit 2 = block with stderr as the reason, anything else = non-blocking. A crashed policy hook fails open unless `onFailure: "block"` is set.
- Deny precedence: deny > defer > ask > allow. A hook's deny beats every permission mode, and a hook's allow can't beat a deny rule.
- Matchers: exact strings or unanchored regex. Use `mcp__server__.*` for MCP, and `if` for cheap per-handler filtering.
- `-p`/SDK runs treat the folder as trusted, so repo hooks run. Audit before automating over untrusted code.
:::

```quiz
[
  {"q": "A PreToolUse policy script detects a forbidden command, prints a message to stderr and exits with code 1. What happens?", "options": ["The tool call is blocked and Claude sees the stderr message", "The tool call proceeds; exit 1 is a non-blocking error", "Claude Code pauses the call and asks the user to confirm it", "The session terminates and the hook's stderr is shown to the user"], "answer": 1, "explain": "Only exit 2 (or a deny JSON with exit 0) blocks. Any other non-zero code is a non-blocking error, so the call goes through, which is why policy hooks should use exit 2 and onFailure: \"block\"."},
  {"q": "Your support agent sometimes issues refunds above the $500 policy limit despite clear system-prompt instructions. What is the most reliable fix?", "options": ["Repeat the rule in capitals at the top and bottom of the system prompt", "Add few-shot examples showing correct escalations for refunds above $500", "A PreToolUse hook on the refund tool that denies amounts over $500 and says to escalate_to_human", "Ask the model to report a confidence score before each refund it issues"], "answer": 2, "explain": "Business rules needing guaranteed compliance need deterministic interception. Prompt and few-shot changes reduce but never eliminate violations, and confidence self-reports are probabilistic too."},
  {"q": "Three MCP servers return timestamps as Unix epochs, ISO 8601 and locale strings, and the agent misorders events. Which mechanism best addresses this?", "options": ["A PostToolUse hook normalizing each result to one format before Claude sees it", "A PreToolUse hook that adds a format argument to each call so servers return ISO 8601", "A CLAUDE.md section describing all three formats and how to convert between them", "A UserPromptSubmit hook that reminds Claude about the date formats on every prompt"], "answer": 0, "explain": "PostToolUse can replace the result (updatedToolOutput / updatedMCPToolOutput) so the model reasons only over normalized data. Describing the formats in instructions leaves the conversion to the model."},
  {"q": "Which matcher fires for every tool of an MCP server named `github`?", "options": ["`mcp__github`", "`github`", "`mcp__github__.*`", "`mcp__github__all`"], "answer": 2, "explain": "`mcp__github` contains only exact-match characters, so it's compared as an exact string and matches no tool. The `.*` puts it on the regex path."},
  {"q": "A Stop hook that blocks when tests fail causes Claude to loop. What should the hook check first?", "options": ["`permission_mode`, and exit 0 whenever the session is in plan mode", "`stop_hook_active`, and exit 0 when it is true or the condition can't be fixed", "`transcript_path` size, and exit 0 once the transcript passes a fixed size limit", "`tool_use_id`, and exit 0 if it matches the previously blocked call"], "answer": 1, "explain": "`stop_hook_active` is true when Claude is already continuing because of a stop hook. Checking it prevents infinite continuation (Claude Code also caps it at 8 consecutive continuations)."},
  {"q": "You run `claude -p` in CI over a contributor's fork. Why is that riskier with respect to hooks than an interactive session?", "options": ["Hooks never run in -p mode, so policy hooks silently stop protecting CI", "In -p mode the trust dialog is skipped and the folder treated as trusted, so committed hooks run", "-p mode runs hooks as root, giving any committed hook full system access", "-p mode disables PreToolUse hooks but keeps PostToolUse hooks running"], "answer": 1, "explain": "Interactive sessions hold back settings hooks until you trust the folder. -p/SDK sessions treat it as trusted. Review .claude/, use --bare, or pass --settings '{\"disableAllHooks\": true}'."}
]
```

```flashcards
[
  {"front": "Exit code that blocks a PreToolUse hook", "back": "2. Stderr becomes the reason shown to Claude. Exit 1 or other codes are non-blocking."},
  {"front": "PreToolUse permissionDecision values and precedence", "back": "allow, deny, ask, defer; when hooks disagree: deny > defer > ask > allow"},
  {"front": "Where does PreToolUse put its decision?", "back": "Inside `hookSpecificOutput` with `hookEventName: \"PreToolUse\"`, `permissionDecision`, `permissionDecisionReason`, optional `updatedInput` and `additionalContext`"},
  {"front": "Events using top-level `decision: \"block\"`", "back": "UserPromptSubmit, UserPromptExpansion, PostToolUse, PostToolUseFailure, PostToolBatch, Stop, SubagentStop, ConfigChange, PreCompact"},
  {"front": "PostToolUse field that replaces what Claude sees", "back": "`updatedToolOutput` (any tool, must match output shape); `updatedMCPToolOutput` for MCP tools only"},
  {"front": "Five hook handler types", "back": "command, http, mcp_tool, prompt, agent (experimental)"},
  {"front": "Default hook timeouts", "back": "command/http/mcp_tool 600 s (30 s on UserPromptSubmit and model-switch events); prompt 30 s; agent 60 s; SessionEnd shares 1.5 s"},
  {"front": "Make a policy hook fail closed if it crashes or times out", "back": "Set `\"onFailure\": \"block\"` on the command/http/mcp_tool handler"},
  {"front": "Re-inject context after compaction", "back": "SessionStart hook with matcher `compact`; plain stdout is added to Claude's context"},
  {"front": "Can a hook's allow override a settings deny rule?", "back": "No. Deny rules still apply. But a hook's deny blocks even in bypassPermissions mode."}
]
```
