---
id: cc-agent-sdk-bridge
title: "From Claude Code to the Agent SDK"
minutes: 25
level: advanced
certs: ["CCAR-F:1.1", "CCAR-F:1.3", "CCDV-F:agents", "CCAR-P:solution-design"]
summary: "Map every Claude Code concept you already use (CLAUDE.md, skills, hooks, subagents, permissions, sessions, MCP) onto Agent SDK options, decide when a Claude Code workflow should graduate into an SDK application, avoid the migration gotchas, and publish session output as artifacts."
---

Everything in this course so far has been Claude Code the product: a terminal, IDE or desktop app where you steer. The **Claude Agent SDK** is the same engine as a library. It provides the same agent loop, built-in tools, permission system, hooks, sessions and context management, programmable from Python or TypeScript. The SDK runs the Claude Code binary underneath. So the question is never "Claude Code *or* the SDK". It is "at what point does this workflow need to live inside *my* process, with *my* UI, data and controls?" This lesson is the bridge. It shows how each harness concept maps across, when to move, and what changes when you do. The full SDK API is in [The Claude Agent SDK](lesson:agents-agent-sdk).

## One engine, four ways to drive it

| You want | Use | What you get |
|---|---|---|
| Interactive development, ad-hoc tasks | Claude Code CLI / IDE / Desktop | The full product UI; you are the human in the loop |
| A scripted one-shot from any language, or CI | `claude -p` ([headless](lesson:cc-headless)) with `--output-format json` | Same loop, shell interface, stdout results |
| Claude Code's agent embedded in your own Python/TS app, in a process you operate | **Agent SDK** (`claude-agent-sdk` / `@anthropic-ai/claude-agent-sdk`) | Typed messages, callbacks, programmatic hooks, custom in-process tools |
| Anthropic hosts the loop and sandbox; you call an API | [Managed Agents](lesson:agents-managed) | Server-side sessions, environments, vaults |
| Full control of every request; you write the loop | Client SDK + [tool runner or manual loop](lesson:tools-runner-loops) | No built-in tools, no harness |

```mermaid
flowchart TB
  subgraph Harness["Claude Code harness (shared engine)"]
    LOOP[Agent loop] --> TOOLS["Built-in tools: Read Edit Bash Grep Glob Agent ..."]
    LOOP --> PERM[Permission evaluation]
    LOOP --> HOOKS[Hooks]
    LOOP --> SESS[Sessions and compaction]
    CFG["Filesystem config: CLAUDE.md, .claude/ skills agents settings, .mcp.json"] --> LOOP
  end
  CLI["claude (interactive)"] --> Harness
  P["claude -p"] --> Harness
  SDK["Agent SDK query()"] --> Harness
  APP[Your application: UI, auth, DB, queues] --> SDK
```

## The concept map

If you've built it in Claude Code, you already know what the SDK equivalent is for:

| Claude Code concept | Agent SDK equivalent (Python / TypeScript) |
|---|---|
| `claude -p "…"` | `query(prompt=…, options=ClaudeAgentOptions(…))` / `query({ prompt, options })` |
| CLAUDE.md, `.claude/rules/` | Loaded via `setting_sources` / `settingSources` (`"project"`, `"user"`, `"local"`) |
| Skills in `.claude/skills/` | Discovered via setting sources; `skills="all"` or a list; include `"Skill"` if you pass an explicit `tools` list |
| `.claude/agents/*.md` | `agents={"name": AgentDefinition(description, prompt, tools, model, …)}`, plus filesystem agents via setting sources |
| Agent (formerly Task) tool | `"Agent"` in `allowed_tools`; detect `tool_use` blocks named `"Agent"` (older versions: `"Task"`) |
| `--allowedTools` / `--disallowedTools` | `allowed_tools` / `disallowed_tools` |
| `--permission-mode` | `permission_mode` (`default`, `acceptEdits`, `plan`, `dontAsk`, `auto`, `bypassPermissions`) |
| Permission prompt | `can_use_tool` / `canUseTool` callback |
| Hooks in settings.json | Still run (if their source is loaded) **plus** programmatic `hooks={"PreToolUse": [HookMatcher(...)]}` callbacks |
| `.mcp.json`, `claude mcp add` | `mcp_servers` / `mcpServers`; in-process tools via `@tool` + `create_sdk_mcp_server` |
| `--max-turns`, `--max-budget-usd` | `max_turns`, `max_budget_usd` |
| `--json-schema` | `output_format` / `outputFormat`; read `structured_output` on the result |
| `--resume`, `--continue`, `--fork-session` | `resume`, `continue_conversation`, `fork_session` |
| `--append-system-prompt` | `system_prompt={"type": "preset", "preset": "claude_code", "append": "…"}` |
| `--add-dir` | `add_dirs` / `additionalDirectories` |

### Two migration gotchas

**1. The system prompt is different by default.** `claude -p` uses the full Claude Code system prompt. The SDK, when you don't set `system_prompt`, uses a **minimal prompt** that covers tool calling but omits the rest of the Claude Code preset, *including its security and safety instructions*. If you're porting a CLI workflow and want the same behaviour, set the `claude_code` preset explicitly, and use `append` for your own rules. A fully custom prompt is right only when the surface, identity or permission model really differs (a chat UI, non-coding automation).

**2. `allowed_tools` approves; it does not restrict.** Listing tools in `allowed_tools` auto-approves them. Tools you don't list fall through to `permission_mode` and `can_use_tool`, not to "unavailable". To *remove* a tool, use `disallowed_tools`, or set `tools` to define the base tool set. Deny rules win even over `bypassPermissions` and hook `allow`. The SDK evaluates in this order: **hooks → deny rules → ask rules → permission mode → allow rules → `can_use_tool`**.

:::exam
The CCAR-F guide (1.3) states the coordinator's `allowedTools` must include **"Task"** to spawn subagents. In current Claude Code the subagent tool is named **`Agent`**. It still appears as `"Task"` in the `system:init` tools list, and versions before v2.1.63 emitted `"Task"` in `tool_use` blocks. Read exam items that say "Task tool" as "the subagent-spawning tool". The tested principles don't change: the coordinator needs that tool available and approved; **subagents don't inherit the parent's conversation**, so findings must be passed explicitly in the prompt; each `AgentDefinition` carries its own description, prompt and tool restrictions; and parallel subagents come from **multiple tool calls in one coordinator response**.
:::

## settingSources: what your SDK agent inherits from Claude Code

When you omit `setting_sources`, `query()` reads the same filesystem configuration as the CLI: user, project and local settings, CLAUDE.md files, and `.claude/` skills, agents and commands. That's convenient on a developer laptop. It's dangerous on a server.

| Source | Loads |
|---|---|
| `"project"` | `<cwd>/.claude/settings.json` and hooks; CLAUDE.md and `.claude/rules/*.md` in cwd and parents; project skills, commands, subagents |
| `"user"` | `~/.claude/settings.json`, `~/.claude/CLAUDE.md`, user rules, skills, commands, agents |
| `"local"` | `CLAUDE.local.md`, `.claude/settings.local.json` |

`setting_sources=[]` turns those off. Some inputs are **still read regardless**: managed policy settings, `~/.claude.json`, auto memory under `~/.claude/projects/<project>/memory/`, claude.ai connectors when authenticated with a claude.ai login, and sandbox credential restrictions. For multi-tenant services, the docs prescribe a separate filesystem per tenant, `setting_sources=[]`, and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` in `env`. Otherwise one tenant's agent can pick up host-level config or another tenant's memory.

The upside: your team's investment carries over. Load `"project"` and the SDK agent follows the same CLAUDE.md conventions, uses the same [skills](lesson:cc-skills-commands), and runs the same [hooks](lesson:cc-hooks) as developers in the CLI.

## A worked port: the review command becomes a service

Suppose your team has a `/review` skill and a `security-reviewer` subagent in the repo, and runs `claude -p` in CI. Product now wants a reviewer service that a web app calls. It needs per-tenant config, a hard block on network tools, an audit log, and structured results stored in a database. Here is the core in Python:

```python title="review_service.py"
import asyncio, json
from claude_agent_sdk import (
    query, ClaudeAgentOptions, AgentDefinition, HookMatcher, ResultMessage,
)

FINDINGS_SCHEMA = {
    "type": "object",
    "required": ["findings"],
    "properties": {"findings": {"type": "array", "items": {
        "type": "object",
        "required": ["file", "line", "severity", "category", "message"],
        "properties": {
            "file": {"type": "string"}, "line": {"type": "integer"},
            "severity": {"type": "string", "enum": ["critical", "high", "medium"]},
            "category": {"type": "string", "enum": ["bug", "security", "data-loss"]},
            "message": {"type": "string"},
        }}}},
}

async def audit(input_data, tool_use_id, context):
    # Deterministic: every tool call is logged, whichever agent made it.
    print(json.dumps({"agent": input_data.get("agent_type", "main"),
                      "tool": input_data["tool_name"]}))
    return {}  # no decision: normal permission flow continues

async def block_writes_outside_reports(input_data, tool_use_id, context):
    path = input_data.get("tool_input", {}).get("file_path", "")
    if not path.startswith("reports/"):
        return {"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": "Reviewer may only write under reports/",
        }}
    return {}

async def review(repo_dir: str, base: str) -> dict:
    options = ClaudeAgentOptions(
        cwd=repo_dir,
        setting_sources=["project"],            # repo CLAUDE.md, skills, hooks
        system_prompt={"type": "preset", "preset": "claude_code",
                       "append": "You are running as an unattended review service."},
        allowed_tools=["Read", "Grep", "Glob", "Agent", "Bash(git diff *)"],
        disallowed_tools=["WebFetch", "WebSearch"],
        permission_mode="dontAsk",              # anything not allowed is denied, never prompted
        agents={
            "security-reviewer": AgentDefinition(
                description="Security specialist. Use for auth, injection, secrets and crypto issues.",
                prompt="Review only for security vulnerabilities. Cite file and line; quote the vulnerable code.",
                tools=["Read", "Grep", "Glob"],
                model="sonnet",
            ),
        },
        hooks={
            "PreToolUse": [
                HookMatcher(hooks=[audit]),
                HookMatcher(matcher="Write|Edit", hooks=[block_writes_outside_reports]),
            ],
        },
        output_format={"type": "json_schema", "schema": FINDINGS_SCHEMA},
        max_turns=30,
        max_budget_usd=2.00,
    )
    prompt = (f"Review the changes in `git diff {base}...HEAD`. Delegate security analysis "
              "to security-reviewer, passing it the list of changed files. "
              "Report only bugs, security issues and data loss; skip style.")
    async for message in query(prompt=prompt, options=options):
        if isinstance(message, ResultMessage):
            if message.subtype == "success" and message.structured_output:
                return message.structured_output
            raise RuntimeError(f"review failed: {message.subtype}")
    raise RuntimeError("no result")

if __name__ == "__main__":
    print(json.dumps(asyncio.run(review(".", "origin/main")), indent=2))
```

The same idea in TypeScript, using an in-process custom tool so the agent can fetch ticket context from your system without a separate MCP server process:

```typescript title="review-service.ts"
import { query, tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

const tickets = createSdkMcpServer({
  name: "tickets",
  version: "1.0.0",
  tools: [
    tool(
      "get_ticket",
      "Fetch the acceptance criteria for a ticket ID such as PAY-123. Use before judging whether a change is complete.",
      { id: z.string().regex(/^[A-Z]+-\d+$/) },
      async ({ id }) => ({
        content: [{ type: "text", text: JSON.stringify(await loadTicket(id)) }],
      }),
    ),
  ],
});

for await (const msg of query({
  prompt: "Check whether the diff against origin/main satisfies ticket PAY-123.",
  options: {
    settingSources: ["project"],
    systemPrompt: { type: "preset", preset: "claude_code" },
    mcpServers: { tickets },
    allowedTools: ["Read", "Grep", "Glob", "Bash(git diff *)", "mcp__tickets__get_ticket"],
    permissionMode: "dontAsk",
    maxTurns: 20,
  },
})) {
  if (msg.type === "result") {
    console.log(msg.subtype === "success" ? msg.result : `failed: ${msg.subtype}`);
  }
}

declare function loadTicket(id: string): Promise<unknown>;
```

Compared with the CLI version, notice what you gained: typed result handling, a schema-validated payload, an audit trail from a callback in your own process, path policy enforced in code, per-request budget caps, and custom tools backed by your own services. The repo's CLAUDE.md, skills and `.claude/settings.json` hooks still apply because `"project"` is loaded.

## Sessions: resume and fork in code

CLI sessions map directly. Capture `session_id` from the `ResultMessage` (or the init message), then:

- `resume=session_id` continues that conversation. It's equivalent to `claude --resume`.
- `resume=session_id, fork_session=True` branches a **new** session from the same history, so you can explore an alternative (OAuth2 vs JWT, two refactoring strategies) without disturbing the original. Forking branches the *conversation*, not the filesystem. File edits in a fork are real. Use file checkpointing or worktrees to isolate them.

Resuming is the right call when prior context is still valid. When files changed underneath the session, tell the resumed agent exactly which files changed. If tool results are mostly stale, start a fresh session seeded with a structured summary instead. Details in [Sessions, context window and cost](lesson:cc-sessions-context) and [The Claude Agent SDK](lesson:agents-agent-sdk).

## When to graduate a Claude Code workflow

Stay in Claude Code (interactive, `-p`, CI actions, scheduled tasks) while a human is the consumer and the repo is the unit of work. Move to the SDK when one or more of these is true:

| Signal | Why the SDK |
|---|---|
| The consumer is **another program or end users**, not a developer at a terminal | You need your own UI or API, typed messages, streaming into your frontend |
| **Policy must be code**: approvals routed to Slack, per-tenant rules, audit trails | `can_use_tool` and programmatic hooks run in your process with access to your systems |
| **Proprietary data or actions** | In-process custom tools (`@tool`, `create_sdk_mcp_server`) instead of shelling out |
| **Multi-tenant or production hosting** | Explicit `setting_sources`, `cwd`, sandbox and per-request budgets. See [Hosting / secure deployment](https://code.claude.com/docs/en/agent-sdk/secure-deployment) |
| **Complex control flow around the agent**: queues, retries, human review steps, persistence | Your code owns the outer loop and calls `query()` as a step |
| You've outgrown shell parsing of `claude -p` JSON | Typed SDK messages replace `jq` pipelines |

Don't graduate just because "SDK sounds more serious". If `claude -p --output-format json` in a GitHub Action already does the job, the SDK adds code to maintain and doesn't improve the result. If you don't want to operate the runtime at all, compare [Managed Agents](lesson:agents-managed), where Anthropic hosts the loop and sandbox. For a language other than Python or TypeScript, the documented path is to run `claude -p` as a subprocess with `--output-format json`.

```mermaid
flowchart TD
  A[Working Claude Code workflow] --> B{"Consumer is a human developer?"}
  B -- yes --> C{"Needs to run unattended?"}
  C -- no --> K[Keep interactive: skills, subagents, hooks]
  C -- yes --> D["claude -p in CI, or a scheduled task"]
  B -- "no: app, API, end users" --> E{"Want to operate the runtime yourself?"}
  E -- yes --> F["Agent SDK in your service"]
  E -- no --> G[Managed Agents]
```

:::tip Prototype in Claude Code, harden in the SDK
Build the skill, subagent definitions, CLAUDE.md and hooks interactively first, where iteration is cheap. Then load them unchanged into the SDK with `setting_sources=["project"]`, and add only what the product needs: callbacks, custom tools, schema, budgets. One source of truth serves both developers and the service.
:::

## Publishing output as artifacts

Sometimes the "app" you need is just a page. From an interactive Claude Code session signed in with a claude.ai account (Pro, Max, Ultra, Team, Enterprise), Claude can publish an **artifact**: a live, self-contained web page at a private claude.ai URL that updates in place as the session continues. Examples are an annotated PR walkthrough, a dashboard from data the session pulled, options compared side by side, or an investigation timeline that fills in during a long task.

```text
Make an artifact that walks through this PR with the diff annotated inline, and keep it updated as you fix review comments.
```

Operational facts. The artifact is private until you share it from the page header (organization or public link). `Ctrl+]` reopens the latest one, `/artifacts` lists them, and `CLAUDE_CODE_ARTIFACT_AUTO_OPEN=0` stops the browser opening. To update an artifact from another session, give Claude its URL. Otherwise a new session creates a new artifact. Claude Code asks before publishing in plan mode, when the page declares runtime capabilities (such as live connector calls), when changing a publicly shared artifact, and when the turn was started by a session-scoped scheduled task rather than your prompt. Cloud scheduled tasks in auto mode publish once the classifier allows it.

An artifact is a single page with **no backend**. When you need routes, auth or a database, that's the signal to build an application, possibly on the SDK. For how artifacts work across claude.ai see [Artifacts and published pages](lesson:apps-artifacts).

:::key
- The Agent SDK is Claude Code's engine as a library: the same loop, tools, permissions, hooks, sessions and filesystem config, driven from Python/TS with `query()` and `ClaudeAgentOptions`.
- Omitting `setting_sources` loads user, project and local config like the CLI. Use `[]` (plus per-tenant filesystems and auto memory off) for multi-tenant isolation. `"project"` brings CLAUDE.md, skills, agents and hooks along.
- The SDK's default system prompt is minimal. Set `{"type": "preset", "preset": "claude_code"}` (optionally with `append`) to match `claude -p` behaviour, including its safety instructions.
- `allowed_tools` auto-approves and does not restrict. Restrict with `disallowed_tools`/`tools`. The evaluation order is hooks → deny → ask → mode → allow → `can_use_tool`.
- Subagents: `agents={name: AgentDefinition(...)}` with `"Agent"` (historically `"Task"`) allowed. Pass context explicitly, since subagents don't inherit the parent conversation.
- Graduate when the consumer is software or end users, policy must be code, or you need custom tools and hosting control. Otherwise `claude -p` is enough.
:::

```quiz
[
  {"q": "You port a working `claude -p` review script to the Agent SDK without setting system_prompt. Reviews become noticeably less careful about unsafe commands. What is the most likely cause?",
   "options": ["The SDK uses a smaller model by default", "Without system_prompt the SDK uses a minimal prompt lacking Claude Code's tool and safety guidance; set the claude_code preset", "The SDK ignores CLAUDE.md", "Hooks don't run in the SDK"],
   "answer": 1,
   "explain": "claude -p uses the full Claude Code system prompt by default; the SDK's default is minimal. CLAUDE.md is controlled by setting sources (loaded by default), and filesystem hooks run when their source is loaded."},
  {"q": "An SDK agent has allowed_tools=[\"Read\", \"Grep\"]. A developer assumes Bash is therefore unavailable. What actually happens when Claude calls Bash?",
   "options": ["The call is rejected because Bash isn't in the list, since allowed_tools works as a strict allowlist", "It falls through to permission_mode and can_use_tool; block it with disallowed_tools", "Bash runs automatically because Read is allowed and both are classed as read-only built-in tools", "The SDK raises a configuration error at startup because Bash was neither allowed nor disallowed"],
   "answer": 1,
   "explain": "allowed_tools auto-approves the listed tools and doesn't restrict the rest. Unlisted tools go to the mode and callback; dontAsk mode would deny them. disallowed_tools (deny rules) blocks them outright."},
  {"q": "A coordinator SDK agent never delegates to its configured subagents. Which fix addresses the most likely cause?",
   "options": ["Increase max_turns so the coordinator has turns left to reach the delegation step after its own research", "Allow and approve the Agent (formerly Task) tool for the coordinator and give each AgentDefinition a clear description", "Move the subagent prompts into CLAUDE.md", "Set fork_session=True"],
   "answer": 1,
   "explain": "Delegation goes through the Agent/Task tool. If the coordinator can't use it, or descriptions don't tell it when to delegate, it does the work itself. CLAUDE.md doesn't define subagents, and fork_session is for branching sessions."},
  {"q": "You're deploying an SDK-based agent that serves many customers from one host. Which configuration best prevents cross-tenant configuration and memory leakage?",
   "options": ["Default query() options with a different system prompt per tenant, so each request is its own session", "A separate filesystem per tenant, setting_sources=[], and CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 in env", "setting_sources=[\"project\"] with a shared repo", "permission_mode=\"plan\""],
   "answer": 1,
   "explain": "Default options read user, project and local config. Even with setting_sources=[], auto memory and ~/.claude.json are still read, so the docs prescribe per-tenant filesystems plus disabling auto memory."},
  {"q": "Which situation most clearly justifies moving a Claude Code workflow into an Agent SDK application?",
   "options": ["A developer wants to run the same review locally a bit faster", "A CI job already posts structured review comments via claude -p and works well, and the team prefers Python code", "End users trigger it from your web app, approvals route to your ticketing system, results go to your database", "You want to use a different Claude model"],
   "answer": 2,
   "explain": "Non-developer consumers, policy-as-code callbacks and integration with your own systems are the graduation signals. A working claude -p CI job doesn't need the extra code, and model choice is available everywhere."}
]
```

```flashcards
[
  {"front": "Agent SDK packages", "back": "Python: `claude-agent-sdk` (`pip install claude-agent-sdk`). TypeScript: `@anthropic-ai/claude-agent-sdk`. Both run the Claude Code binary."},
  {"front": "Default `setting_sources`", "back": "Omitted = `[\"user\", \"project\", \"local\"]`, the same as the CLI. `[]` disables those, but managed settings, ~/.claude.json and auto memory are still read."},
  {"front": "SDK default system prompt vs `claude -p`", "back": "SDK default: minimal (tool calling only, no preset safety text). `claude -p`: full Claude Code prompt. Match with `{type: preset, preset: claude_code, append?}`."},
  {"front": "SDK permission evaluation order", "back": "Hooks → deny rules → ask rules → permission mode → allow rules → can_use_tool callback. Deny wins even in bypassPermissions."},
  {"front": "`AgentDefinition` required fields", "back": "`description` (when to use) and `prompt` (system prompt). Optional: tools, disallowedTools, model, skills, mcpServers, maxTurns, effort, permissionMode…"},
  {"front": "Subagent tool name: Agent vs Task", "back": "Current tool_use blocks say `Agent`; system:init lists `Task`; before v2.1.63 tool_use said `Task`. Match both when detecting delegation."},
  {"front": "Fork a session in the SDK", "back": "`resume=session_id, fork_session=True` creates a new session ID with the same history. It branches the conversation, not files."},
  {"front": "In-process custom tools", "back": "`@tool` (Py) / `tool()` (TS) → `create_sdk_mcp_server` / `createSdkMcpServer` → pass in `mcp_servers`; allow as `mcp__<server>__<tool>`."},
  {"front": "Artifact from Claude Code", "back": "A live, single-page, backend-less claude.ai page published from a claude.ai-signed-in session. Private until shared. `Ctrl+]` reopens, `/artifacts` lists, pass the URL to update from another session."}
]
```
