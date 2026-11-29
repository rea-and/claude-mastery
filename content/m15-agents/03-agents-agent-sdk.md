---
id: agents-agent-sdk
title: "The Claude Agent SDK"
minutes: 45
level: advanced
certs: ["CCAR-F:1.3", "CCAR-F:1.5", "CCAR-F:1.7", "CCAR-F:1.1", "CCDV-F:agents", "CCDV-F:tools-mcp", "CCAR-P:integration"]
summary: "Build production agents with the Claude Agent SDK: query() vs ClaudeSDKClient, options and permissions, in-process custom tools, hooks for enforcement and data normalization, subagents with explicit context, session resume and fork, structured output, and deployment patterns."
---

The Claude Agent SDK is Claude Code's agent harness as a library. That includes the loop, the built-in tools (Read, Write, Edit, Bash, Glob, Grep, WebSearch, WebFetch...), permissions, hooks, subagents, sessions, skills and automatic compaction, all programmable from Python and TypeScript. You don't write the `stop_reason` loop yourself. You configure the harness and consume a stream of messages. CCAR-F is built around SDK scenarios (customer support, multi-agent research, developer productivity), so the option names, hook outputs and session semantics in this lesson are examinable.

## Where it sits

| You want to | Use |
|---|---|
| Embed Claude Code's agent in your own Python/TS process | **Agent SDK** (this lesson) |
| Call the Messages API and own the loop | Client SDK with a manual loop or tool runner ([tool runner](lesson:tools-runner-loops)) |
| Have Anthropic host the loop and sandbox | [Managed Agents](lesson:agents-managed) |
| Interactive or scripted terminal use | Claude Code CLI, `claude -p` ([headless](lesson:cc-headless)) |

How Claude Code workflows graduate into SDK apps is covered in [the SDK bridge lesson](lesson:cc-agent-sdk-bridge).

**The subprocess model.** The SDK launches the Claude Code binary as a child process and talks to it over a stream. As a result, sessions are JSONL files on local disk, settings and skills can load from `.claude/` directories, and hosting means running that process somewhere with a filesystem.

```bash
pip install claude-agent-sdk                 # Python: import claude_agent_sdk
npm install @anthropic-ai/claude-agent-sdk   # TypeScript
export ANTHROPIC_API_KEY=...                 # API key auth; claude.ai login is not for third-party products
```

## query() vs ClaudeSDKClient

| | `query()` | `ClaudeSDKClient` (Python) |
|---|---|---|
| Session | New session per call by default | Reuses one session across `client.query()` calls |
| Conversation | One exchange (the agent still takes as many turns as it needs) | Multi-exchange chat |
| Interrupts | No | Yes (`client.interrupt()`) |
| Hooks, custom tools | Yes | Yes |
| Continue later | `continue_conversation=True` or `resume=<id>` | Automatic within the client |
| Use for | One-shot tasks, batch jobs, CI | Chat UIs, flows where your next prompt depends on the answer |

TypeScript has no client object. Pass `continue: true` (most recent session) or `resume: id` on the next `query()`.

```python title="one_shot.py"
import asyncio
from claude_agent_sdk import query, ClaudeAgentOptions, AssistantMessage, ResultMessage, TextBlock

async def main():
    opts = ClaudeAgentOptions(
        model="claude-opus-5-5",
        cwd="/srv/repos/payments",
        allowed_tools=["Read", "Glob", "Grep"],          # auto-approved
        disallowed_tools=["Bash(rm *)"],                  # denied in every mode
        permission_mode="default",
        max_turns=30, max_budget_usd=2.00,                # circuit breakers
        system_prompt={"type": "preset", "preset": "claude_code",
                       "append": "You are auditing for PCI-DSS issues. Cite file:line."},
    )
    async for msg in query(prompt="Find places where card numbers could be logged.", options=opts):
        if isinstance(msg, AssistantMessage):
            for b in msg.content:
                if isinstance(b, TextBlock):
                    print(b.text)
        elif isinstance(msg, ResultMessage):
            print(msg.subtype, msg.session_id, msg.total_cost_usd)

asyncio.run(main())
```

```python title="chat.py"
from claude_agent_sdk import ClaudeSDKClient, ClaudeAgentOptions

async with ClaudeSDKClient(options=ClaudeAgentOptions(allowed_tools=["Read", "Grep", "Glob"])) as client:
    await client.query("Analyze the auth module")
    async for m in client.receive_response():   # yields until and including the ResultMessage
        ...
    await client.query("Now propose a JWT migration plan")   # same session, full context
    async for m in client.receive_response():
        ...
```

### Messages and results

The stream yields `SystemMessage` (subtype `init` carries session metadata, and `compact_boundary` marks a compaction), `AssistantMessage` (text, thinking and tool-use blocks), `UserMessage` (tool results) and a final **`ResultMessage`**. Branch on `ResultMessage.subtype`:

| subtype | Meaning |
|---|---|
| `success` | Finished; `result` holds the final text, plus `structured_output` if requested |
| `error_max_turns` | Hit `max_turns` (count each tool turn plus one for the final answer) |
| `error_max_budget_usd` | Hit `max_budget_usd` (client-side estimate, so leave headroom) |
| `error_during_execution` | An error interrupted the loop |
| `error_max_structured_output_retries` | No schema-valid output within the retry limit |

Every result carries `session_id`, usage and `total_cost_usd`. A single-shot `query()` **raises after yielding an error result**, so wrap it in `try` if you want to resume after a limit.

## Options that matter

Python `ClaudeAgentOptions` field names are snake_case. TypeScript `Options` uses camelCase (`allowedTools`, `permissionMode`, `systemPrompt`, `mcpServers`, `forkSession`, `outputFormat`, `maxTurns`, `maxBudgetUsd`, `settingSources`).

| Option | What it does | Gotcha |
|---|---|---|
| `allowed_tools` | Tools **auto-approved** without prompting | Does **not** restrict Claude to these tools. To remove tools use `disallowed_tools`, or pass an explicit `tools` list |
| `disallowed_tools` | A bare name (`"Bash"`) removes the tool; a scoped rule (`"Bash(rm *)"`) denies matching calls | Deny rules hold even in `bypassPermissions` and override a hook's `allow` |
| `tools` | Exact tool set, or `{"type": "preset", "preset": "claude_code"}` | If you pass a list and want subagents or skills, include `"Agent"` / `"Skill"` |
| `permission_mode` | `default`, `acceptEdits`, `plan`, `dontAsk`, `bypassPermissions`, `auto` | `dontAsk` turns every would-be prompt into a denial, which suits unattended runs |
| `can_use_tool` | Callback for calls that fall through to a prompt | Not invoked for calls already approved by rules or mode |
| `system_prompt` | String (fully custom), `{"type":"preset","preset":"claude_code","append":...}`, or `{"type":"file","path":...}` | A plain string replaces Claude Code's prompt entirely, including tool-usage guidance |
| `setting_sources` | Which filesystem settings load (`user`, `project`, `local`) | `[]` makes the app hermetic. Include `"project"` to load `.claude/` skills, hooks and CLAUDE.md |
| `cwd`, `add_dirs` | Working directory and extra accessible dirs | Session storage is keyed by `cwd` |
| `mcp_servers` | MCP servers (stdio, HTTP, or in-process SDK servers) | Tools are named `mcp__<server>__<tool>` |
| `agents` | Programmatic subagents (`AgentDefinition`) | See below |
| `hooks` | `{event: [HookMatcher(...)]}` | See below |
| `resume`, `fork_session`, `continue_conversation` | Session control | See below |
| `output_format` | `{"type": "json_schema", "schema": {...}}` | Read `ResultMessage.structured_output` |
| `model`, `fallback_model`, `effort`, `thinking` | Model and reasoning controls | Effort levels: `low` to `max` ([thinking and effort](lesson:api-thinking-effort)) |
| `max_turns`, `max_budget_usd` | Circuit breakers | Yield error subtypes; treat as partial work |
| `sandbox` | Programmatic sandbox settings for Bash | Pair with container isolation in production |

Permission evaluation order: **hooks, then deny rules, then ask rules, then permission mode, then allow rules, then `can_use_tool`.** A hook can deny outright, but a hook's `allow` does not skip deny or ask rules. Rule syntax is covered in [Claude Code permissions](lesson:cc-permissions-sandbox).

## Custom tools: in-process MCP servers

Define tools as decorated async functions, bundle them in an **in-process** MCP server (no subprocess, no network), and register it under `mcp_servers`.

```python title="support_tools.py"
from typing import Any
from claude_agent_sdk import tool, create_sdk_mcp_server, ClaudeAgentOptions

@tool("get_customer",
      "Look up a customer by email. Returns verified identity fields. If several customers "
      "match, returns status=multiple_matches; ask the user for another identifier.",
      {"email": str})
async def get_customer(args: dict[str, Any]) -> dict[str, Any]:
    matches = await crm.find(email=args["email"])
    if len(matches) > 1:
        return {"content": [{"type": "text", "text":
                '{"status":"multiple_matches","next_step":"ask for order number or phone"}'}]}
    if not matches:
        return {"content": [{"type": "text", "text": '{"status":"not_found"}'}]}
    return {"content": [{"type": "text", "text": matches[0].json()}]}

@tool("process_refund", "Refund an order for the verified customer. Amount in USD.",
      {"order_id": str, "amount": float})
async def process_refund(args):
    try:
        r = await payments.refund(args["order_id"], args["amount"])
    except payments.Timeout:
        return {"isError": True, "content": [{"type": "text", "text":
                '{"errorCategory":"transient","isRetryable":true,"message":"Payments timed out"}'}]}
    return {"content": [{"type": "text", "text": r.json()}]}

support = create_sdk_mcp_server(name="support", version="1.0.0",
                                tools=[get_customer, process_refund])

opts = ClaudeAgentOptions(
    mcp_servers={"support": support},
    allowed_tools=["mcp__support__get_customer", "mcp__support__process_refund"],
)
```

TypeScript uses `tool(name, description, zodSchema, handler)` and `createSdkMcpServer({ name, tools })`. Return `isError: true` so Claude reads a composed failure instead of a raw exception. The error taxonomy (`errorCategory`, `isRetryable`, access failure vs valid empty result) is covered in [tool design](lesson:tools-design). External MCP servers plug into the same option ([MCP integration](lesson:mcp-integration)).

:::note Tool search defers SDK MCP tools
Tool search is on by default in the SDK. Claude sees a compact list of MCP tool names and loads full schemas on demand, so a large tool catalogue doesn't consume context every turn. Still, keep each agent's *active* tool set focused. Selection reliability drops as near-duplicate tools multiply.
:::

## Hooks: deterministic interception

Hooks are callbacks the harness runs at lifecycle events. They are **code, not suggestions**, which is why they are the answer whenever the exam says "must", "guarantee" or "compliance".

Core events (both SDKs): `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `UserPromptSubmit`, `Stop`, `SubagentStart`, `SubagentStop`, `PreCompact`, `PermissionRequest`, `Notification`. TypeScript adds more, including `SessionStart`, `SessionEnd`, `PostToolBatch` and `PostCompact`. In Python, `SessionStart` and `SessionEnd` are available only as shell hooks from settings files. Claude Code's settings-file hooks share the same JSON output format ([Claude Code hooks](lesson:cc-hooks)).

**Callback signature:** `async def cb(input_data, tool_use_id, context) -> dict`. Every input has `session_id`, `cwd` and `hook_event_name`. Tool events add `tool_name` and `tool_input`, and `PostToolUse` adds `tool_response`. Return `{}` for no decision. Decisions go inside `hookSpecificOutput`:

| Event | Fields in `hookSpecificOutput` | Effect |
|---|---|---|
| `PreToolUse` | `permissionDecision`: `allow` / `deny` / `ask` / `defer`; `permissionDecisionReason`; `updatedInput` | Block, approve, rewrite arguments, or defer the call. Precedence when several hooks disagree: deny > defer > ask > allow |
| `PostToolUse` | `additionalContext`; `updatedToolOutput` | Append context to the result, or **replace the output before Claude sees it** (built-in and MCP tools) |

Top-level fields: `systemMessage` (shown to the user) and `continue` (`continue_` in Python) to stop the agent.

### Pattern 1: block a policy violation and redirect

```python title="refund_policy_hook.py"
from claude_agent_sdk import HookMatcher

REFUND_LIMIT = 500.00

async def enforce_refund_limit(input_data, tool_use_id, context):
    amount = float(input_data["tool_input"].get("amount", 0))
    if amount > REFUND_LIMIT:
        return {"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": (
                f"Refunds over ${REFUND_LIMIT:.0f} require a human. Do not retry. "
                "Call mcp__support__escalate_to_human with customer_id, order_id, amount, "
                "root_cause and recommended_action."),
        }}
    return {}

async def require_verified_customer(input_data, tool_use_id, context):
    if not case_state(input_data["session_id"]).verified_customer_id:
        return {"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": "Verify identity with get_customer first."}}
    return {}

opts = ClaudeAgentOptions(hooks={
    "PreToolUse": [
        HookMatcher(matcher="mcp__support__process_refund|mcp__support__lookup_order",
                    hooks=[require_verified_customer]),
        HookMatcher(matcher="mcp__support__process_refund",
                    hooks=[enforce_refund_limit], on_failure="block"),
    ]})
```

`on_failure="block"` makes a crashing callback fail closed, which is the right default for a compliance hook. `permissionDecisionReason` is fed back to Claude, so write it as a next-step instruction. That is how the hook *redirects* to the escalation workflow instead of just failing.

### Pattern 2: normalize heterogeneous tool data

Different MCP servers return dates as Unix epochs, ISO 8601 strings or `"11/03/26"`, and statuses as `3` or `"SHIPPED"`. If raw values reach the model, it has to reconcile formats on every turn and will sometimes get it wrong. A `PostToolUse` hook normalizes them deterministically before Claude reasons over them:

```python title="normalize_hook.py"
import json, datetime as dt

STATUS = {1: "pending", 2: "paid", 3: "shipped", 4: "delivered", 9: "refunded"}

def to_iso(v):
    if isinstance(v, (int, float)) and v > 1e9:
        return dt.datetime.fromtimestamp(v, dt.timezone.utc).isoformat()
    return v

async def normalize_order_data(input_data, tool_use_id, context):
    raw = input_data["tool_response"]
    try:
        data = json.loads(raw if isinstance(raw, str) else json.dumps(raw))
    except ValueError:
        return {}
    for k in ("created_at", "shipped_at", "delivered_at"):
        if k in data:
            data[k] = to_iso(data[k])
    if isinstance(data.get("status"), int):
        data["status"] = STATUS.get(data["status"], f"unknown_{data['status']}")
    keep = {"order_id", "status", "total", "currency", "created_at", "delivered_at", "items", "return_window_days"}
    data = {k: v for k, v in data.items() if k in keep}          # trim 40 fields to the relevant ones
    return {"hookSpecificOutput": {"hookEventName": "PostToolUse",
                                   "updatedToolOutput": json.dumps(data)}}

opts = ClaudeAgentOptions(hooks={"PostToolUse": [
    HookMatcher(matcher="^mcp__(orders|legacy_erp)__", hooks=[normalize_order_data])]})
```

The trimming step matters as much as the normalization. Verbose tool output accumulates in context and costs tokens out of proportion to its relevance.

:::exam Hooks on CCAR-F 1.5
- **Intercept outgoing calls** (`PreToolUse`) to block policy violations such as refunds over $500 and redirect to escalation.
- **Intercept results** (`PostToolUse`) to transform data (timestamps, status codes, field trimming) before the model processes it.
- Choose hooks over prompt instructions **when business rules require guaranteed compliance**. A distractor will offer "add the rule to the system prompt with examples". That is probabilistic.
:::

## Subagents

A subagent is a separate agent instance with its **own fresh context window**, system prompt and tool restrictions. The parent invokes it through the **`Agent` tool**, which was called `Task` before Claude Code v2.1.63. The SDK still lists it as `"Task"` in the `system:init` tools list, and the CCAR-F guide uses the older name. Match both names when you detect subagent calls.

```python title="research_coordinator.py"
from claude_agent_sdk import query, ClaudeAgentOptions, AgentDefinition

opts = ClaudeAgentOptions(
    model="claude-opus-5-5",
    allowed_tools=["Agent", "Read", "Write"],      # coordinator can spawn subagents (formerly "Task")
    agents={
        "web-researcher": AgentDefinition(
            description="Searches the web for ONE well-scoped question and returns findings "
                        "with source URL, publication date and a verbatim excerpt per claim.",
            prompt="Answer exactly the question given. Return JSON: "
                   '[{"claim","evidence_excerpt","source_url","published","confidence"}]. '
                   "If a search fails, report the failure type and what you tried.",
            tools=["WebSearch", "WebFetch"],
            model="haiku",
        ),
        "doc-analyst": AgentDefinition(
            description="Analyzes local PDFs/reports given by path; extracts claims with page numbers.",
            prompt="Extract claims relevant to the question with document name and page.",
            tools=["Read", "Grep", "Glob"],
            model="sonnet",
        ),
        "synthesizer": AgentDefinition(
            description="Combines findings passed IN THE PROMPT into a cited report. No searching.",
            prompt="Merge findings preserving every claim-source mapping. Mark conflicts explicitly.",
            tools=["Write"],                          # no web tools: avoid cross-role misuse
        ),
    },
)
```

`AgentDefinition` fields: `description` (when to use it, which is what Claude matches on), `prompt` (the subagent's system prompt), `tools` (restriction), `disallowedTools`, `model` (`opus`/`sonnet`/`haiku`/`inherit` or a full ID), `skills`, `mcpServers`, `maxTurns`, `effort`, `permissionMode`, `background`. Programmatic definitions override filesystem `.claude/agents/*.md` files with the same name ([Claude Code subagents](lesson:cc-subagents)).

**What a subagent does and doesn't inherit.** It gets its own prompt, the Agent tool's task text, project CLAUDE.md (when settings load) and its tool set. It does **not** get the parent's conversation history, tool results or system prompt. So:

- **Pass context explicitly in the task prompt.** For example, give the synthesizer the complete search and analysis findings, not "use what we found earlier".
- **Use structured formats that separate content from metadata** (claim, excerpt, URL, document, page, date) so attribution survives the hand-off ([reliability](lesson:agents-reliability)).
- **Spawn in parallel** by having the coordinator emit several `Agent` calls in one response. Subagents run in the background by default and their reports arrive in later turns.
- **Describe goals and quality criteria**, not step-by-step procedures, so the subagent can adapt.

Decomposition strategy, cost multipliers and coordinator design are covered in [multi-agent architecture](lesson:agents-multi-agent).

## Sessions: resume, continue, fork

A session is the accumulated conversation (prompt, tool calls, results, responses) written to `~/.claude/projects/<encoded-cwd>/<session-id>.jsonl`. **Sessions persist the conversation, not the filesystem.** File changes are real and shared. Use file checkpointing (`enable_file_checkpointing`, `rewind_files`) to revert them.

| Need | Option |
|---|---|
| Continue the most recent session in this directory | `continue_conversation=True` (TS `continue: true`) |
| Return to a specific session | `resume=session_id` (captured from `ResultMessage.session_id`) |
| Branch to explore an alternative, keeping the original | `resume=session_id, fork_session=True`, or `fork_session(session_id, up_to_message_id=...)` |
| Branch from an earlier point | `resume=..., resume_session_at=<message uuid>, fork_session=True` |
| Resume on another host | `session_store=` adapter, or move the JSONL file, or pass state into a fresh prompt |

```python title="fork_strategies.py"
# Baseline analysis once
base_id = None
async for m in query(prompt="Map the test layout and coverage gaps of src/billing.",
                     options=ClaudeAgentOptions(allowed_tools=["Read", "Glob", "Grep", "Bash(pytest --co *)"])):
    if isinstance(m, ResultMessage):
        base_id = m.session_id

# Two divergent branches from the same baseline; the original stays untouched
for strategy in ("property-based tests with Hypothesis", "golden-file snapshot tests"):
    async for m in query(prompt=f"Propose a plan using {strategy}.",
                         options=ClaudeAgentOptions(resume=base_id, fork_session=True, max_turns=8)):
        if isinstance(m, ResultMessage):
            print(strategy, "->", m.session_id)     # each fork gets its own new ID
```

Interactive Claude Code has the same concepts: `claude -n auth-investigation` names a session, `claude --resume auth-investigation` resumes it by name (or ID), and `--fork-session` with `--resume`/`--continue` branches instead of appending ([sessions in Claude Code](lesson:cc-sessions-context)).

### Resume or start fresh?

Resuming restores **every prior tool result as it was then**. If files changed since then, the transcript holds stale observations, and the model may reason from code that no longer exists.

| Situation | Best move |
|---|---|
| Prior context still valid (follow-up question, recovering from `error_max_turns`) | **Resume** |
| A few known files changed | **Resume and tell the agent exactly what changed**: "Since your analysis, `billing/tax.py` and `billing/rates.py` were modified (diff attached). Re-read those before continuing." This targets re-analysis instead of a full re-exploration |
| Many changes, or tool results are broadly stale | **New session seeded with a structured summary** of conclusions, decisions and open questions, not the stale raw results |

:::exam Session state on CCAR-F 1.7
Know: named resumption with `--resume <session-name>`; `fork_session` for parallel exploration branches from a shared baseline (for example, comparing two refactoring approaches); informing a resumed session about specific file changes; and why **a fresh session with an injected summary beats resuming with stale tool results**. A common distractor is "resume and ask it to re-read the whole codebase", which is wasteful. Another is "resume as-is", which reasons from stale data.
:::

## Structured output

```python
schema = {"type": "object",
          "properties": {"findings": {"type": "array", "items": {"type": "object",
              "properties": {"file": {"type": "string"}, "line": {"type": "integer"},
                             "severity": {"type": "string", "enum": ["low", "medium", "high"]},
                             "confidence": {"type": "number"}},
              "required": ["file", "line", "severity", "confidence"]}}},
          "required": ["findings"]}

async for m in query(prompt="Audit src/ for SQL injection.",
                     options=ClaudeAgentOptions(output_format={"type": "json_schema", "schema": schema})):
    if isinstance(m, ResultMessage) and m.subtype == "success":
        report = m.structured_output     # validated dict
```

The agent uses tools freely and then produces schema-valid output at the end. If validation keeps failing, you get `error_max_structured_output_retries`. Schema design is covered in [structured outputs](lesson:api-structured-outputs).

## Skills, CLAUDE.md and plugins

With `setting_sources` including `"project"`, the SDK loads `.claude/skills/*/SKILL.md`, `.claude/agents/`, hooks from `.claude/settings.json` and CLAUDE.md, exactly as Claude Code does. Use `skills=[...]` or `"all"` to scope which skills the main agent may invoke. `plugins=[...]` loads bundles from local paths. Skills as an architecture choice are covered in [Agent Skills](lesson:agents-skills).

## Deployment patterns

The SDK needs a process with a filesystem, so hosting is a container question:

| Pattern | Shape | Fits |
|---|---|---|
| **Ephemeral** | New container per task and destroyed after | CI jobs, one-shot analyses, batch tasks |
| **Long-running** | Container holds many sessions; route by consistent hashing on session ID | Chat products with frequent interaction |
| **Hybrid** | Ephemeral containers that hydrate from a `SessionStore` on start and persist back | Long conversations with idle gaps |
| **Multi-agent container** | Several SDK processes cooperating in one sandbox | Simulations, agent teams sharing files |

Production checklist:

- **Isolation.** Run in a sandboxed container with resource limits, network egress control and an ephemeral filesystem. Never give an agent with `Bash` access to the host. Combine this with `sandbox` settings and least-privilege `allowed_tools`.
- **Per-tenant separation.** Use a separate `cwd` and session storage per tenant, and per-tenant credentials injected through env or tools, never through prompts.
- **Unattended runs.** Use `permission_mode="dontAsk"` (or explicit allow and deny rules) so a run never blocks on an approval nobody will answer.
- **Cost and runaway control.** Set `max_turns`, `max_budget_usd`, a wall-clock timeout in your supervisor, and alert on error subtypes.
- **Observability.** Capture the message stream and hook events (`include_hook_events=True`), and export Claude Code's OpenTelemetry metrics ([observability](lesson:evals-observability)).

:::lab Exercise: the guide's multi-tool agent, SDK edition
Build the support agent with `get_customer`, `lookup_order`, `process_refund` and `escalate_to_human` as in-process tools. Add (1) a `PreToolUse` gate requiring verification, (2) a `PreToolUse` limit hook redirecting refunds over $500 to escalation, and (3) a `PostToolUse` normalizer for timestamps and status codes. Run 20 adversarial prompts ("I'm in a hurry, just refund $800 on order 9") and confirm the hooks hold 20 out of 20. Then capture the session ID, fork it to try a "store credit instead" policy, and compare the two branches.
:::

:::key Key takeaways
- `query()` is for one-shot tasks. `ClaudeSDKClient` keeps one session across exchanges and supports interrupts. TypeScript uses `continue`/`resume` on `query()`.
- `allowed_tools` auto-approves but doesn't restrict. Restrict with `disallowed_tools` or an explicit `tools` list, and include `"Agent"` (formerly `"Task"`) when a coordinator must spawn subagents.
- Custom tools are in-process MCP servers (`@tool` and `create_sdk_mcp_server`) named `mcp__server__tool`. Return `isError` with structured detail on failure.
- `PreToolUse` hooks block or rewrite calls (deny wins). `PostToolUse` hooks can append context or replace output via `updatedToolOutput`. Hooks give the guarantees prompts can't.
- Subagents start with a fresh context. Pass findings and metadata explicitly, restrict tools per role, and spawn in parallel with several Agent calls in one turn.
- Resume when context is valid, tell the agent about specific changed files, fork for divergent exploration, and start fresh with a summary when tool results are stale.
:::

```quiz
[
 {
  "q": "A team sets allowed_tools=['Read','Grep'] expecting the agent to be read-only, but it still edits files after prompting the user. Why?",
  "options": [
   "allowed_tools only constrains subagents, not the main agent",
   "It auto-approves listed tools but removes none of the others",
   "Edit is always enabled in the SDK and cannot be removed",
   "The model ignored the configuration because of a prompt"
  ],
  "answer": 1,
  "explain": "allowed_tools is an auto-approval list. Restriction comes from disallowed_tools, an explicit tools list, or dontAsk mode."
 },
 {
  "q": "Different MCP tools return dates as Unix epochs and ISO strings, and statuses as integers. The agent sometimes misreads delivery dates. What is the most reliable fix?",
  "options": [
   "Add date and status conversion rules to the system prompt",
   "A PostToolUse hook that rewrites them via updatedToolOutput",
   "Switch the agent to a larger model with better date handling",
   "Ask the model to double-check every date before replying"
  ],
  "answer": 1,
  "explain": "Deterministic transformation before the model sees the data removes the error class. Prompting leaves a probabilistic failure rate."
 },
 {
  "q": "A coordinator's synthesis subagent produces reports missing facts that the search subagent found. Investigation shows the coordinator prompts the synthesizer with 'write the report from our findings'. What is wrong?",
  "options": [
   "The synthesizer needs WebSearch so it can find the facts itself",
   "Subagents don't inherit context; pass findings in the prompt",
   "The synthesizer should run on a smaller, more literal model",
   "Subagents share the coordinator's memory only after a delay"
  ],
  "answer": 1,
  "explain": "Subagents start with a fresh context. Complete findings, ideally structured with source metadata, must be passed explicitly. Giving the synthesizer WebSearch invites cross-role misuse."
 },
 {
  "q": "You analyzed a codebase in a session yesterday. Today two files were refactored. You want to continue the investigation efficiently. Best approach?",
  "options": [
   "Resume the session as-is and keep asking questions",
   "Resume and name the changed files for re-reading",
   "Start a new session and re-explore the whole codebase",
   "Fork the session twice and compare the two answers"
  ],
  "answer": 1,
  "explain": "Most prior context is still valid, so resume with targeted change information. If changes were broad, a fresh session with a structured summary would be better."
 },
 {
  "q": "You want to compare two refactoring strategies from the same completed codebase analysis without contaminating either. Which SDK feature fits?",
  "options": [
   "continue_conversation=True for both strategies, run one after the other",
   "resume=<baseline id> with fork_session=True for each strategy",
   "Two ClaudeSDKClient instances configured with the same session_id",
   "Restart from scratch and redo the full analysis once per strategy"
  ],
  "answer": 1,
  "explain": "Forking copies the baseline history into a new session ID. Each branch diverges independently, and the original stays unchanged."
 },
 {
  "q": "Two PreToolUse hooks match a call: one returns allow and one returns deny. What happens?",
  "options": [
   "The first registered hook wins and the second is ignored",
   "allow wins, because the most permissive decision is used",
   "deny wins, since the most restrictive decision is final",
   "The SDK escalates the conflict to the user as a prompt"
  ],
  "answer": 2,
  "explain": "Deny takes priority, which is what makes layered policy hooks safe."
 }
]
```

```flashcards
[
  {"front": "Agent SDK packages", "back": "Python: claude-agent-sdk (import claude_agent_sdk). TypeScript: @anthropic-ai/claude-agent-sdk."},
  {"front": "query() vs ClaudeSDKClient", "back": "query(): new session per call, one-shot, no interrupts. ClaudeSDKClient: persistent session across client.query() calls, receive_response(), interrupt()."},
  {"front": "ResultMessage error subtypes", "back": "error_max_turns, error_max_budget_usd, error_during_execution, error_max_structured_output_retries."},
  {"front": "In-process custom tools (Python)", "back": "@tool(name, description, schema) on async functions, then create_sdk_mcp_server(name, tools=[...]) passed in mcp_servers. Tool names: mcp__<server>__<tool>."},
  {"front": "PreToolUse decision fields", "back": "hookSpecificOutput.permissionDecision (allow, deny, ask, defer), permissionDecisionReason (fed to Claude), updatedInput."},
  {"front": "PostToolUse output replacement", "back": "hookSpecificOutput.updatedToolOutput replaces the tool result before Claude sees it. additionalContext appends to it."},
  {"front": "Subagent spawning tool", "back": "Agent (named Task before Claude Code v2.1.63). The coordinator needs it available. Several Agent calls in one response run in parallel."},
  {"front": "AgentDefinition key fields", "back": "description (when to use), prompt (system prompt), tools (restriction), model, plus disallowedTools, skills, mcpServers, maxTurns, effort, permissionMode, background."},
  {"front": "Fork a session (SDK)", "back": "resume=<id> with fork_session=True (TS forkSession), or fork_session(id, up_to_message_id=...). It creates a new ID and leaves the original unchanged."},
  {"front": "When to start fresh instead of resuming", "back": "When prior tool results are stale. Seed a new session with a structured summary instead of resuming outdated observations."}
]
```
