---
id: arch-build-options
title: "How to build: SDKs, harnesses, frameworks and gateways compared"
minutes: 45
level: advanced
certs: ["CCDV-F:apps-integration", "CCDV-F:agents", "CCAR-P:solution-design", "CCAR-P:integration"]
summary: "Choose how to build a Claude application (raw Messages API, Tool Runner, Agent SDK, Managed Agents, Claude Code headless, third-party frameworks, gateways, or no-code) by weighing control, feature access, hosting, state, cost, lock-in, observability and compliance, and combine that choice with the platform decision."
---

"Use Claude" is not one decision. There are at least eight ways to put Claude behind a product: a hand-written loop over the Messages API, the SDK's Tool Runner, the Claude Agent SDK, Claude Managed Agents, Claude Code run headless, a third-party framework, an LLM gateway, or no code at all. They differ in who owns the agent loop, who runs the sandbox where tools execute, who stores state, how you pay, and which Claude features you can actually reach. Pick the wrong layer and you either maintain a harness you never needed, or you hide the features that made Claude the right model in the first place. This lesson is the trade-off guide for **how** to build. **Where** the requests go (Claude API, Claude Platform on AWS, Bedrock, Vertex AI, Foundry) is the separate [deployment platform](lesson:arch-platforms) decision; the two meet in the decision tree further down.

## Four questions that separate the options

Every option answers four questions differently:

1. **Who writes the harness?** The harness is the agent loop plus context management: calling the model, running tools, appending results, deciding when to stop, compacting when the window fills.
2. **Who hosts the deployment?** Where the loop process runs and where tools execute (a sandbox with a filesystem and shell, or just your functions).
3. **What sits between your code and the API?** Nothing (official SDK), a framework abstraction, a translation shim, or a gateway.
4. **Who is the user?** A developer shipping a product, a pipeline in CI, or a knowledge worker in a chat UI.

```mermaid
flowchart LR
  subgraph You["Your code and infra"]
    APP["Application"]
    FW["Framework / shim (optional)"]
    GW["Gateway (optional)"]
  end
  subgraph Harness["Who runs the loop"]
    H1["You: manual loop"]
    H2["SDK: Tool Runner"]
    H3["SDK: Claude Code harness (Agent SDK, claude -p)"]
    H4["Anthropic: Managed Agents"]
  end
  APP --> FW --> GW --> API["Messages API on the chosen platform"]
  APP --> H1 & H2 & H3 --> API
  APP -->|"sessions + events"| H4 --> API
```

The skill-level summary from Anthropic's own guidance is worth memorizing: the Tool Runner and the Agent SDK are both **harness-only** (you host them); Managed Agents is **harness plus deployment** (Anthropic runs the loop and a per-session container). The Tool Runner loops over tools *you* define; the Agent SDK ships Claude Code's built-in file, shell and search tools. Those are different packages with different jobs. The deep mechanics live in [Tool Runner and the manual loop](lesson:tools-runner-loops), [the Agent SDK](lesson:agents-agent-sdk) and [Managed Agents](lesson:agents-managed). This lesson compares them.

## The options in one paragraph each

**Raw Messages API + manual loop.** You call `messages.create` with the official SDK and write the `while stop_reason == "tool_use"` loop yourself. Maximum control, no beta dependency for the loop, every request parameter in reach on day one. You own retries, `pause_turn`, refusal handling, parallel tool results, context growth, and persistence.

**SDK Tool Runner** (`client.beta.messages.tool_runner` in Python, `toolRunner` in TypeScript, equivalents in all seven SDKs). Same API, but the SDK drives the loop over decorated or Zod-typed functions. Per-turn hooks still let you gate approvals, intercept errors, modify results (for example to add `cache_control`) and compact. It is beta. It still sends a plain Messages request, so every request parameter (thinking, effort, server tools, betas) stays in reach.

**Claude Agent SDK** (`claude-agent-sdk` / `@anthropic-ai/claude-agent-sdk`). Claude Code as a library. It bundles the Claude Code binary and gives you `query()` with built-in Read/Write/Edit/Bash/Glob/Grep/WebSearch/WebFetch tools, permissions, hooks, subagents, sessions you can resume or fork, MCP, and `.claude/` skills and settings. You host it, and you are responsible for sandboxing the shell it runs. It authenticates with API keys or cloud-provider credentials. Third-party products may not offer claude.ai login unless Anthropic has approved it.

**Claude Managed Agents** (REST, beta header `managed-agents-2026-04-01`, set automatically by the SDKs). You create a versioned **agent** (model, system prompt, tools, MCP servers, skills) once, an **environment** (`cloud`, or `self_hosted` to run tool execution on your own infrastructure), then a **session** per run. Anthropic runs the loop and the per-session container. You exchange events over SSE. Vaults hold credentials, permission policies (`always_allow` / `always_ask` / `auto`) gate tools, and outcomes, scheduled deployments, multi-agent workflows and session budgets come built in.

**Claude Code headless / GitHub Action.** `claude -p "…" --output-format json` with `--allowedTools` and `--max-turns`, or `anthropics/claude-code-action@v1` in a workflow. The same harness as the Agent SDK, driven from a shell or CI with no application code. Best when the "app" is really a repository task: review, triage, test generation. See [headless mode](lesson:cc-headless) and [CI/CD](lesson:cc-ci-cd).

**Third-party frameworks.** LangChain/LangGraph (`langchain-anthropic`), LlamaIndex (`llama-index-llms-anthropic`), the Vercel AI SDK (`@ai-sdk/anthropic`), Pydantic AI (Anthropic model class). They give you graph orchestration, RAG plumbing, UI streaming hooks, or typed agents, and a provider-neutral message model. Their Anthropic integrations have become fairly deep: at the time of writing, LangChain's `ChatAnthropic` exposes adaptive thinking, effort, `cache_control`, citations, server tools, context management and the MCP connector, and the AI SDK exposes most of the same through `providerOptions.anthropic`. But each new Claude feature reaches them later, and only through provider-specific escape hatches.

**OpenAI-compatible shims.** Point the OpenAI SDK at `https://api.anthropic.com/v1/`. Anthropic documents this layer as a way to **test and compare** models, not a long-term production path. Prompt caching is not supported. The tool `strict` flag is ignored. `{"type": "adaptive"}` thinking returns a 400 and thinking is not returned. System messages are hoisted and concatenated. No OpenTelemetry spans are emitted. Audio and file inputs return a 400. It is available on the Claude API only.

**LLM gateways and proxies.** LiteLLM, cloud API-management products, Portkey-style hosted gateways, or an in-house proxy. A gateway is a **traffic layer**, not a harness: it centralizes keys, quotas, metering, policy and routing. It can sit in front of any code-based option above. The critical question is whether it **passes the native Anthropic request through** or **translates** from an OpenAI-style schema. Gateway responsibilities and Claude-specific gateway pitfalls are covered in [enterprise integration patterns](lesson:arch-integration).

**No-code.** claude.ai Projects (instructions and knowledge), Artifacts (including AI-powered and published pages), Cowork (agentic desktop work over files), connectors and Skills. No harness, no hosting, per-seat pricing, admin controls from the Team/Enterprise console. The "app" is a configured workspace. See [Projects](lesson:apps-projects-memory), [Artifacts](lesson:apps-artifacts) and [Cowork](lesson:apps-cowork-chrome-computer).

## The big comparison table

Two tables, same rows. Read each row as "what you get, and what you sign up for".

### Control, features, hosting, state

| Option | Control | New Claude features | Loop hosted by | Tool sandbox | State / sessions |
|---|---|---|---|---|---|
| Manual loop | Total: every byte of every request | Day one (any param, any beta header) | You | You (if you need one) | You persist `messages` |
| Tool Runner | High: per-turn hooks, raw params | Day one for request params; runner helpers can trail slightly | You | You | You persist; runner holds in-memory history |
| Agent SDK | Medium: options, hooks, permissions; the harness builds requests | As fast as Claude Code ships them; you cannot hand-tune every request field | You | You (container/VM you provide) | Local session files; resume/fork |
| Managed Agents | Medium: agent config, policies, events; Anthropic builds requests | Fast on Anthropic surfaces; beta product | Anthropic | Anthropic container, or `self_hosted` | Server-side sessions, versioned agents, memory stores |
| Claude Code headless / Action | Low to medium: flags, CLAUDE.md, settings | Same as Claude Code | CI runner or your box | CI runner | `--resume`, or stateless per run |
| Framework (native provider) | Medium: framework graph + provider options | Lags: weeks to months for new betas; via escape hatches | You | You | Framework's checkpointer/memory |
| OpenAI shim | Low: OpenAI schema only | Poor: many features unreachable by design | You | You | You |
| Gateway | Adds policy control; no loop control | Pass-through: unchanged. Translating: lowest common denominator | N/A (traffic layer) | N/A | N/A (may add caching/logging) |
| No-code | Configuration only | Product release cadence | Anthropic | Anthropic (Cowork runs on the user's desktop) | Chats, project memory |

### Cost, latency, lock-in, observability, compliance, skills

| Option | Cost model | Latency profile | Lock-in | Observability | Compliance notes | Team skills / maintenance |
|---|---|---|---|---|---|---|
| Manual loop | Tokens only | Lowest overhead; you add threads/streaming | Anthropic API shape (portable across the six platforms via platform clients) | You log `usage`, `request-id`; OTel API spans (beta, 1P/P-AWS) | Inherits per-feature ZDR/HIPAA eligibility | Highest: you own loop bugs |
| Tool Runner | Tokens only | Same as manual | Same | Same plus hook points | Same | Low to moderate |
| Agent SDK | Tokens only (plus your compute) | Process startup per query; long autonomous runs | Claude Code harness | Hooks, transcripts, Claude Code telemetry (check docs) | Follows Claude Code's eligibility (check current terms) | Moderate: sandbox ops, permissions |
| Managed Agents | Tokens **plus session runtime** ($0.08 per session-hour while `running`, at the time of writing) | Container provisioning at session start; streaming events | Highest: Anthropic-only API, 1P / P-AWS / Anthropic-managed Google Cloud only | Console session viewer, event history, OTel destinations (beta) | Not currently ZDR or HIPAA-eligible; history kept until deleted | Lowest code: no harness, no scheduler |
| Headless / Action | Tokens plus CI minutes | Batch-like; minutes per run | Claude Code | CI logs, JSON output | As Claude Code | Low |
| Framework | Tokens plus framework SaaS (optional tracing) | Small overhead; depends on graph | Framework lock-in replaces provider lock-in | Strong ecosystem (LangSmith, Langfuse, etc.) | Depends on features passed through | Moderate; upgrade churn |
| OpenAI shim | Tokens, **no cache discounts** | No caching means higher TTFT on long prefixes | Feels portable; isn't production-grade | No OTel API spans | Claude API only | Low, until it breaks |
| Gateway | Tokens plus gateway cost | Adds a hop; must stream unbuffered | Gateway config; can reduce provider lock-in | Central metering, logs | Can enforce feature allowlists (e.g. block non-ZDR features) | Platform team owns it |
| No-code | Per seat | Interactive | Product-level | Admin analytics, audit logs | Plan-dependent; consumer/Team UIs are not ZDR | None (configuration) |

:::exam "Simplest option that meets the requirements"
CCDV-F and CCAR-P stems often describe a modest need ("summarize each support ticket", "review every PR for missing tests") and offer an over-built answer: a LangGraph multi-agent system, a custom gateway, a self-hosted harness. The right answer is the **least machinery that satisfies every stated constraint**: a single Messages call, a workflow in code, the GitHub Action, or Managed Agents for a genuine agent. Escalate only when a constraint forces it (ZDR, a platform without Managed Agents, a control flow the hooks cannot express). Over-engineering is the most common distractor.
:::

## What abstractions hide or break

Feature access is the dimension teams underestimate. A layer can break a Claude feature in three ways: it **can't express** it (no field in its schema), it **drops** it silently (strips unknown fields or blocks), or it **corrupts** it (rewrites history so caches and thinking blocks stop matching).

| Claude feature | Manual / Tool Runner | Framework (native provider) | OpenAI shim | Translating gateway |
|---|---|---|---|---|
| Adaptive thinking, `output_config.effort` ([API details](lesson:api-thinking-effort)) | Direct | Usually exposed via provider options; check the version | `adaptive` returns 400; thinking not returned; `reasoning_effort` ignored | Often mapped crudely or dropped |
| Prompt caching breakpoints ([caching](lesson:ctx-prompt-caching)) | Exact placement, up to 4 breakpoints | Exposed per block, but framework re-serialization can shift the prefix | **Not supported** | Breaks if it reorders tools, re-serializes JSON, or injects per-request text |
| Thinking-block replay / preserved thinking | You append `response.content` unchanged | Risk: message models that drop or rebuild blocks | Not returned, so cannot be replayed | Risk |
| Compaction blocks ([long context](lesson:ctx-long-context)) | Append full content; works | Some expose `compact_20260112`; verify round-trip | No | Usually dropped |
| Server tools: web search/fetch, code execution ([server tools](lesson:tools-server-tools)) | Declare the dated tool type | Provider-specific tool factories, sometimes on older type versions | No | Only if passed through |
| Citations ([documents](lesson:api-vision-documents)) | Native blocks | Exposed in most native providers | `file` input returns 400; no citation blocks | Usually lost |
| Strict tools / structured outputs | Native | Usually | `strict` ignored; only `json_schema` + strict accepted for `response_format` | Varies |
| Mid-conversation system messages | Native | Rarely modeled | Hoisted to top-level system | Rarely |
| Beta headers (`anthropic-beta`) | `betas=[…]` | Escape hatch, if any | Workspace header only | Must be allowlisted |

The pattern: the closer you stay to the native request, the more of Claude you get. Frameworks are not "bad". Their native provider packages pass through a lot. But **portability and feature access trade against each other**. The day you set `providerOptions.anthropic.cacheControl` or a dated web search tool type, that code path is Claude-specific anyway, so you are paying the abstraction tax without collecting the portability dividend.

A subtler hazard is **history editing**. On current models, thinking blocks are bound to the conversation that produced them, and caches are prefix matches. A framework memory that trims, summarizes or reorders past turns, or a gateway that rewrites the system prompt, invalidates both. Your harness should be append-only (or use the API's own compaction and context editing). Check that whatever layer you adopt round-trips `response.content` byte-for-byte.

:::exam Don't hide provider features behind a lowest-common-denominator abstraction
Typical stem: "The team wraps Claude behind an OpenAI-compatible interface 'for portability'; costs are high and citations are missing." The tested principle: a lowest-common-denominator layer forfeits prompt caching, citations, thinking and server tools. The fix is the native SDK (optionally behind a **pass-through** gateway) with portability achieved at the **platform** level, through the official platform clients. The distractor is "switch to a different framework that also abstracts providers".
:::

## Same task, four ways

The task: a support assistant looks up an order with `get_order_status(order_id)` and drafts a reply. Watch how much code you own in each version, and which knobs stay visible.

### 1. Manual loop (you own everything)

```python title="manual_loop.py"
import json
import anthropic

client = anthropic.Anthropic()

TOOLS = [{
    "name": "get_order_status",
    "description": "Look up shipping status for an order ID like ORD-1234.",
    "input_schema": {
        "type": "object",
        "properties": {"order_id": {"type": "string"}},
        "required": ["order_id"],
        "additionalProperties": False,
    },
    "strict": True,
}]

def get_order_status(order_id: str) -> dict:
    return {"order_id": order_id, "status": "shipped", "eta": "2026-12-02"}

SUPPORT_POLICY = open("support_policy.md").read()   # thousands of tokens, never changes per request
messages = [{"role": "user", "content": "Where is ORD-1234? Draft a reply to the customer."}]

for _ in range(10):                                   # hard iteration cap
    resp = client.beta.messages.create(
        model="claude-opus-5-5",
        max_tokens=16000,
        system=[{"type": "text", "text": SUPPORT_POLICY,  # long, stable policy text: cache it
                 "cache_control": {"type": "ephemeral"}}],
        output_config={"effort": "medium"},           # Opus 5.5 default is medium; set it explicitly
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",                          # refusal fallback, 1P/P-AWS only
        tools=TOOLS,
        messages=messages,
    )
    messages.append({"role": "assistant", "content": resp.content})  # full content, never just text
    if resp.stop_reason == "pause_turn":
        continue                                      # server tool paused; resend to resume
    if resp.stop_reason != "tool_use":
        break                                         # end_turn, max_tokens, refusal: handle each
    results = []
    for block in resp.content:
        if block.type == "tool_use":
            out = get_order_status(**block.input)
            results.append({"type": "tool_result", "tool_use_id": block.id,
                            "content": json.dumps(out)})
    messages.append({"role": "user", "content": results})  # all results in ONE user message
```

Every request field is yours: caching breakpoints, effort, fallbacks, betas. So is every bug. Forget the `pause_turn` branch, or split parallel results across messages, and you have a subtle production defect.

### 2. Tool Runner (the SDK owns the loop)

```python title="tool_runner.py"
import anthropic
from anthropic import beta_tool

client = anthropic.Anthropic()

@beta_tool
def get_order_status(order_id: str) -> str:
    """Look up shipping status for an order.

    Args:
        order_id: Order ID like ORD-1234.
    """
    return '{"status": "shipped", "eta": "2026-12-02"}'

runner = client.beta.messages.tool_runner(
    model="claude-opus-5-5",
    max_tokens=16000,
    output_config={"effort": "medium"},
    tools=[get_order_status],
    messages=[{"role": "user", "content": "Where is ORD-1234? Draft a reply to the customer."}],
)
final = runner.until_done()        # or `for message in runner:` to inspect/gate each turn
print(final.content[-1].text)
```

Same request surface, a fraction of the code. You can still gate a risky tool inside its function, or inspect pending `tool_use` blocks in the `for message in runner:` body and adjust params. You still host the process and persist history.

### 3. Claude Agent SDK (Claude Code's harness, your host)

```python title="agent_sdk.py"
import asyncio
from typing import Any
from claude_agent_sdk import (query, ClaudeAgentOptions, ResultMessage,
                              tool, create_sdk_mcp_server)

@tool("get_order_status", "Look up shipping status for an order ID", {"order_id": str})
async def get_order_status(args: dict[str, Any]) -> dict[str, Any]:
    return {"content": [{"type": "text", "text": '{"status": "shipped", "eta": "2026-12-02"}'}]}

orders = create_sdk_mcp_server(name="orders", version="1.0.0", tools=[get_order_status])

async def main():
    options = ClaudeAgentOptions(
        model="claude-opus-5-5",
        tools=[],                                     # remove built-in file/shell tools for this job
        mcp_servers={"orders": orders},
        allowed_tools=["mcp__orders__get_order_status"],
        system_prompt="You are a support agent. Be concise and accurate.",
    )
    async for message in query(prompt="Where is ORD-1234? Draft a reply.", options=options):
        if isinstance(message, ResultMessage) and message.subtype == "success":
            print(message.result)

asyncio.run(main())
```

For this task the Agent SDK is **overkill**. You have stripped out the built-in tools that are its reason to exist, and you are paying for a subprocess and a harness that composes its own requests. It becomes the right choice when the agent needs to read and edit files, run commands, use subagents, or reuse your `.claude/` skills, and you must host it yourself.

### 4. Managed Agents (Anthropic owns the loop and the sandbox)

```python title="managed_agent.py"
import anthropic, json

client = anthropic.Anthropic()

# --- setup, once (better: a version-controlled file synced with `ant apply`) ---
agent = client.beta.agents.create(
    name="Support Assistant",
    model="claude-opus-5-5",
    system="You are a support agent. Be concise and accurate.",
    tools=[{
        "type": "custom",
        "name": "get_order_status",
        "description": "Look up shipping status for an order ID like ORD-1234.",
        "input_schema": {"type": "object",
                         "properties": {"order_id": {"type": "string"}},
                         "required": ["order_id"]},
    }],
)
# store agent.id / agent.version, plus an environment created once with
# client.beta.environments.create(...); never create agents per request
AGENT_ID, ENV_ID = agent.id, "env_..."

# --- runtime, every conversation ---
session = client.beta.sessions.create(agent=AGENT_ID, environment_id=ENV_ID)
with client.beta.sessions.events.stream(session_id=session.id) as stream:   # stream first
    client.beta.sessions.events.send(session_id=session.id, events=[{
        "type": "user.message",
        "content": [{"type": "text", "text": "Where is ORD-1234? Draft a reply."}]}])
    for event in stream:
        if event.type == "agent.custom_tool_use":
            client.beta.sessions.events.send(session_id=session.id, events=[{
                "type": "user.custom_tool_result",
                "custom_tool_use_id": event.id,
                "content": [{"type": "text", "text": json.dumps({"status": "shipped"})}]}])
        elif event.type == "agent.message":
            print("".join(b.text for b in event.content if b.type == "text"))
        elif event.type == "session.status_idle" and event.stop_reason.type != "requires_action":
            break
        elif event.type == "session.status_terminated":
            break
```

No loop, no history persistence, no scheduler. The session lives server-side and can be resumed, inspected in the Console, capped with a budget, or fired on a cron schedule. The price: a beta, Anthropic-only API, runtime billing, a narrower compliance envelope, and a different programming model (events, not request/response). For a single order lookup this is also more than you need. Managed Agents earns its keep on long, multi-turn, tool-heavy work that needs a workspace.

The fifth variant, Claude Code headless, is a one-liner. It suits repository tasks, not customer chat: `claude -p "Triage issue #812 and label it" --output-format json --allowedTools "Bash(gh issue:*)" --max-turns 8`.

## Cost model: tokens versus session runtime

Every code-based option pays **tokens** at the platform's rates. Managed Agents adds **session runtime**: at the time of writing, $0.08 per session-hour, metered only while the session is `running`. Idle time waiting for your message or a tool confirmation is not billed. Check the pricing page before budgeting. Web searches cost $10 per 1,000 everywhere.

Worked example, one 20-minute active agent session on Claude Opus 5.5 ($4 input, $20 output, $0.20 cache reads per MTok, per the current model table):

| Line item | Quantity | Cost |
|---|---|---|
| Cache reads | 300K tokens | $0.06 |
| Uncached input + cache writes (approximated at input rate) | 50K tokens | $0.20 |
| Output (including thinking) | 20K tokens | $0.40 |
| Session runtime | 1/3 hour × $0.08 | ≈ $0.03 |
| **Total** | | **≈ $0.69** |

The runtime fee is rarely the deciding number. The real comparison is **runtime fee vs. what you would spend to host it yourself**: containers, a sandbox hardened against prompt-injected shell commands, a session store, a scheduler, on-call. For a self-hosted Agent SDK fleet that is mostly engineering time. Two levers matter more than the harness choice. The first is **caching**: a shim with no caching can cost several times more on long prefixes. The second is **effort**. The full lever order is in [cost and latency optimization](lesson:ctx-cost-latency); the Batch API (50% off) applies only to Messages API requests on platforms that have it, never to Managed Agents sessions.

Latency follows the same logic. The raw API has the least overhead, and message threads (beta, Messages API only, not ZDR-eligible) shrink request size in long loops. The Agent SDK pays process startup. Managed Agents pays container provisioning at session start, then streams. Gateways add a hop and must not buffer streams. A translating shim with no cache is slowest on long prompts.

## Security and compliance differences

Compliance is often the constraint that overrides "simplest". The details live in [secrets, data privacy and compliance](lesson:sec-secrets-data). The build-option consequences are:

- **ZDR and HIPAA follow features, not vendors.** Messages API features are individually eligible or not. Managed Agents is currently **not** ZDR or HIPAA-eligible (Anthropic's guidance notes self-hosted sandboxes as a partial exception for ZDR; check the live eligibility page). Message threads, code execution, the Files API, Batches and the MCP connector are not ZDR-eligible either. A ZDR or HIPAA requirement for an agent therefore pushes you to a **self-hosted loop** (manual, Tool Runner, or Agent SDK) using only eligible features.
- **Who holds state.** Managed Agents keeps session history server-side until you delete it. That is great for audit and resumption, and a data-retention question for legal. Self-hosted harnesses keep state wherever you put it.
- **Who holds credentials.** Managed Agents vaults substitute secrets at egress, so the sandbox sees a placeholder. Self-hosted harnesses need your own secret handling. Gateways let apps never see an Anthropic key at all.
- **Who sandboxes the shell.** With the Agent SDK or headless Claude Code, *you* must isolate Bash: an ephemeral container per session, network egress limits, least-privilege tokens. Managed Agents gives you a per-session container plus `limited` networking and permission policies. See [prompt injection](lesson:sec-prompt-injection).
- **Platform reach.** Managed Agents exists only on the Claude API, Claude Platform on AWS and Claude Models on Google Cloud (Anthropic managed). The Agent SDK and Tool Runner run against Bedrock, Vertex AI and Foundry too (`CLAUDE_CODE_USE_BEDROCK=1`, `CLAUDE_CODE_USE_VERTEX=1`, `CLAUDE_CODE_USE_FOUNDRY=1`, or `CLAUDE_CODE_USE_ANTHROPIC_AWS=1` for the Agent SDK, and the platform client classes for the Tool Runner).

## The layered decision tree

Make the decision in layers. Pick the tier first, then the harness, then decide whether a framework or gateway earns a place, then reconcile with the platform.

```mermaid
flowchart TD
  S["New Claude use case"] --> Q0{"Knowledge workers using it interactively, nothing to ship?"}
  Q0 -->|Yes| NC["No-code: Projects, Artifacts, Cowork"]
  Q0 -->|No| Q1{"Repository or CI task?"}
  Q1 -->|Yes| CC["Claude Code GitHub Action or claude -p"]
  Q1 -->|No| Q2{"Single call or code-driven workflow?"}
  Q2 -->|Yes| API["Messages API via official SDK"]
  Q2 -->|"No: model-driven agent"| Q3{"ZDR/HIPAA, Bedrock/Vertex/Foundry only, or must own the loop?"}
  Q3 -->|No| MA["Managed Agents"]
  Q3 -->|Yes| Q4{"Needs files, shell, code editing, subagents?"}
  Q4 -->|Yes| SDK["Agent SDK on your infra"]
  Q4 -->|No| Q5{"Control flow the runner hooks cannot express?"}
  Q5 -->|No| TR["Tool Runner"]
  Q5 -->|Yes| ML["Manual loop"]
```

Then two cross-cutting layers apply to every code path:

- **Framework layer.** Adopt one only for what it uniquely gives you: a durable graph runtime with checkpoints, an existing RAG stack, React streaming primitives, typed agent ergonomics. Use its **native Anthropic provider**, never an OpenAI-compatible route. Keep Claude-specific options (caching, effort, server tools) in one adapter module.
- **Gateway layer.** If the organization mandates one, require **native pass-through** of `/v1/messages`: beta headers, `output_config`, `cache_control`, unbuffered streaming, untouched prefixes. Translation to a common schema is acceptable only for low-stakes, cache-insensitive traffic.

### How the build choice combines with the platform choice

The [platform decision](lesson:arch-platforms) can veto a build option, and vice versa.

| If the platform must be… | Build options available | Typical pick for an agent |
|---|---|---|
| Claude API (1P) | All | Managed Agents, unless ZDR/HIPAA or loop ownership |
| Claude Platform on AWS | All (typically same-day parity, with exceptions); no HIPAA readiness | Managed Agents with AWS billing and IAM |
| Claude Models on Google Cloud (Anthropic managed) | All, in a new Anthropic org (ZDR does not carry over) | Managed Agents |
| Amazon Bedrock | Manual loop, Tool Runner (Mantle client), Agent SDK, headless; no Managed Agents, Batches, code execution or web fetch | Agent SDK or Tool Runner |
| Vertex AI | Same as Bedrock; basic web search only | Agent SDK or Tool Runner |
| Microsoft Foundry | Manual, Tool Runner, Agent SDK; server tools only on Hosted on Anthropic | Agent SDK or Tool Runner |

Read it in both directions. "We must use Managed Agents' scheduled deployments" forces an Anthropic-operated platform. "We must keep everything inside Bedrock" removes Managed Agents from the menu before the build discussion starts.

:::exam Platform constraints eliminate build options
A CCAR-P favourite combines both decisions: "Agent must run on Amazon Bedrock under the company's AWS BAA and needs a sandboxed shell." Managed Agents is out (not on Bedrock, not HIPAA-eligible). The answer is a self-hosted harness, typically the Agent SDK in an isolated container with `CLAUDE_CODE_USE_BEDROCK=1`. The distractor is Managed Agents with a self-hosted sandbox, which still runs the loop on Anthropic's platform.
:::

## Migration paths

The options form a ladder. Most moves are cheap if you kept your **tools**, **prompts** and **evals** independent of the harness.

```mermaid
flowchart LR
  NC["No-code prototype"] -->|"prompts + knowledge become system prompt + tools"| API["Messages API"]
  SHIM["OpenAI shim / LCD framework"] -->|"swap client, restore caching, thinking"| API
  API -->|"replace while-loop"| TR["Tool Runner"]
  TR -->|"need hosted sandbox, sessions, schedules"| MA["Managed Agents"]
  TR -->|"need files/shell harness on own infra"| SDK["Agent SDK"]
  CLI["claude -p scripts"] -->|"same harness as a library"| SDK
  SDK -->|"stop hosting; compliance allows"| MA
  MA -->|"ZDR/HIPAA or platform change"| SDK
```

Practical notes per move:

- **No-code → API.** Project instructions become the system prompt. Knowledge files become retrieval or cached documents. Connectors become MCP servers or tools. Re-evaluate, because the claude.ai product adds its own system prompt and features your API call lacks.
- **Shim → native SDK.** Replace the client and message mapping. Then add `cache_control`, adaptive thinking with explicit effort, strict tools and citations, all of which the shim silently dropped. Expect lower cost and different (usually better) output; re-run evals.
- **Manual loop → Tool Runner.** Turn tool handlers into `@beta_tool` / `betaZodTool` functions. Move approval gates into the tool or the per-turn body. Delete the loop. Low risk, since the request shape is unchanged.
- **Tool Runner → Managed Agents.** Tool definitions become `custom` tools on the agent (or move into the hosted toolset/MCP). The request loop becomes an event loop. Conversation storage moves server-side. Credentials move into vaults. Verify that compliance allows it.
- **`claude -p` → Agent SDK.** The same harness, so CLAUDE.md, skills, hooks and MCP config carry over. You gain typed messages, in-process tools and programmatic permission callbacks. See [from Claude Code to the Agent SDK](lesson:cc-agent-sdk-bridge).
- **Managed Agents → self-hosted.** Usually forced by ZDR/HIPAA or a platform move. Keep the agent config as a version-controlled file (`ant apply`) so the system prompt and tool schemas port directly. Rebuild sessions, sandboxing and scheduling yourself.
- **Framework → native.** Do it route by route behind a feature flag, starting with the highest-volume route, where caching pays most.

## Worked scenarios

**1. Ticket classifier, 40K tickets per day, latency-insensitive.** No agent: one call per ticket with structured outputs, through the Batch API on the Claude API or Claude Platform on AWS. Not Managed Agents (no loop needed), and no framework. *Pick: Messages API + Batches.* If the platform is Bedrock (no Batches), build a throttled queue instead.

**2. Internal "research analyst" that browses, runs Python and writes a report nightly.** Model-driven, long-running, needs a workspace, a schedule and a quality bar. Nothing says ZDR, and the company is on the Claude API. *Pick: Managed Agents* with web tools restricted to listed hosts, an outcome rubric for the report, and a scheduled deployment. Writing that harness, sandbox and cron yourself is the over-built option.

**3. Healthcare intake assistant handling PHI, organization has HIPAA readiness.** Agentic (looks up records, schedules) but Managed Agents is not HIPAA-eligible, and unsupported features return 400 in a HIPAA-ready org. No file system needed, only business tools. *Pick: Tool Runner* (or a manual loop if you need custom control flow) with only eligible features, a gateway enforcing a feature allowlist, and state in your own HIPAA-compliant store.

**4. Coding agent embedded in a product, customers' repos, company runs everything in AWS Bedrock.** Needs Read/Edit/Bash, subagents, permissions, and Bedrock. *Pick: Agent SDK* with `CLAUDE_CODE_USE_BEDROCK=1`, one ephemeral container per customer session, egress limits, and hooks for audit. Note the branding rule: don't call the product "Claude Code", and don't offer claude.ai login.

**5. Next.js chat product with tool calls and generative UI; the team already uses the Vercel AI SDK.** The framework's React streaming primitives are worth keeping. *Pick: Vercel AI SDK with `@ai-sdk/anthropic`*, with caching and effort set via `providerOptions.anthropic` in one adapter. Plan a native-SDK escape route for features the provider has not exposed yet. Do not route through the OpenAI-compatible endpoint "to keep options open".

**6. Org-wide platform: 30 teams, chargeback, model allowlist, DLP.** A gateway is justified, as policy infrastructure rather than a harness. *Pick: pass-through gateway* (LiteLLM or an API-management product configured for native Anthropic routes, or in-house). Teams keep using the official SDKs, Agent SDK or Claude Code via `ANTHROPIC_BASE_URL`. Validate that cache hit rates don't drop after the gateway goes live.

**7. PR review on every pull request, flag missing tests.** *Pick: `anthropics/claude-code-action@v1`* with a `prompt` and `claude_args` for tool limits. Zero application code. Building an Agent SDK service for this is the over-engineered answer.

**8. Marketing team wants a campaign brief generator using brand docs.** Nobody needs an API. *Pick: a claude.ai Project* with brand guidelines as knowledge, possibly a shared Artifact as the form. Move to the API only if it must be embedded in another system ([choosing a surface](lesson:apps-product-selection)).

:::tip Write down why you did not pick the simpler option
For every design, record in the ADR which simpler rung you rejected and the constraint that forced it ("not Managed Agents: HIPAA"; "not Tool Runner: needs a shell sandbox"). When the constraint changes (an eligibility update, a platform move), you know exactly which migration becomes possible.
:::

## Anti-patterns

- **OpenAI-compatible endpoint in production "for portability".** You lose caching, adaptive thinking, citations, strict tools and OTel spans. Fix: native SDK. Get portability from the official platform clients, and keep a thin internal interface at *your* domain boundary (e.g. `draft_reply(ticket)`), not at the chat-completion boundary.
- **Agent SDK as a generic chatbot backend.** You strip its tools, then fight its harness to set request fields. Fix: Tool Runner or Managed Agents.
- **Hand-rolled harness when Managed Agents fits.** Months spent on session storage, sandboxing and cron for an internal agent with no ZDR constraint. Fix: start with Managed Agents. Self-host only when a constraint forces it.
- **Managed Agents for a single-shot task.** Paying session provisioning and an event protocol to classify text. Fix: one Messages call.
- **Framework memory that rewrites history.** Trimming or summarizing turns client-side silently kills cache hits and invalidates thinking blocks. Fix: append-only history, plus the API's compaction or context editing.
- **Translating gateway with a strict schema.** New parameters (`output_config`, `fallbacks`, beta headers) are rejected or stripped, so features "don't work" for every team. Fix: pass-through routes and a parameter denylist rather than an allowlist of known fields.
- **One abstraction for everything.** Forcing a classifier, a coding agent and a chat UI through the same framework. Fix: choose per workload. Shared concerns (keys, metering, policy) belong in the gateway, not in a harness.
- **`agents.create()` in the request path.** That produces orphaned agents and lost versioning. Fix: create once (ideally `ant apply`), then a session per run.
- **Unsandboxed Agent SDK.** Running Bash-capable agents on a shared host with production credentials. Fix: an ephemeral container per session, least privilege, egress limits, hooks.

:::pitfall "We'll abstract it later" rarely happens
Teams often start on an abstraction expecting to "drop down to native when needed". In practice, prompts get tuned to the abstraction's quirks (hoisted system messages, no caching) and evals bake them in. If Claude-specific features are in your requirements, start native and abstract at your domain boundary.
:::

## Observability and team fit

Observability tracks the harness. On the raw API you log `usage` (cache reads and writes, output tokens) and the `request-id`, and optionally receive API-side OpenTelemetry spans (beta, Anthropic-operated platforms only). With the Agent SDK you get hooks at every tool call plus transcripts. Managed Agents gives you a Console session viewer with no setup, plus OTel destinations. Frameworks bring their own tracing ecosystems. The OpenAI shim emits no API spans at all. Production practice is covered in [observability](lesson:evals-observability).

Team fit is a legitimate criterion, not a soft one. A Python data team with LangGraph experience will ship a durable workflow faster in LangGraph than in a hand-written state machine, and that is fine if Claude-specific features stay reachable. A two-person team should not own a sandbox fleet. A platform team that already runs an API gateway should extend it rather than add a second one. Weigh the maintenance burden over two years, not the first demo.

:::key
- Separate **how to build** (harness, deployment, abstraction, traffic layer) from **where to host** (platform). Each can veto options in the other.
- Tool Runner and Agent SDK are harness-only (you host). Managed Agents is harness plus deployment (Anthropic hosts the loop and a per-session container). The Agent SDK is Claude Code as a library, not a loop helper.
- Default to the simplest rung that meets every constraint: single call, then workflow, then Managed Agents for genuine agents. Self-host (Tool Runner, manual loop, Agent SDK) when ZDR/HIPAA, the platform, or loop control forces it.
- Native access beats abstraction for Claude-specific value: caching breakpoints, adaptive thinking/effort, compaction, server tools and citations are the first things shims and translating gateways lose.
- Managed Agents bills tokens plus session runtime (only while running). The runtime fee is usually small next to tokens and the ops cost of self-hosting.
- Gateways are traffic infrastructure. Insist on native pass-through, unbuffered streaming and untouched prompt prefixes.
- Keep tools, prompts and evals harness-independent so migrations up and down the ladder stay cheap.
:::

```quiz
[
  {"q": "A team on the Claude API needs an internal agent that researches competitors weekly, runs Python to build charts, and produces a report that must meet a rubric. There is no ZDR requirement and the team has two engineers. Which build option best fits?",
   "options": ["Claude Managed Agents, using an outcome rubric plus a weekly scheduled deployment", "Claude Agent SDK in a self-managed container fleet with a cron scheduler", "LangGraph agent behind an OpenAI-compatible gateway for future portability", "A manual Messages API loop with a hand-built Python sandbox and job queue"],
   "answer": 0,
   "explain": "The workload is a genuine long-running agent that needs a workspace, a schedule and a quality bar, and no constraint forces self-hosting. Managed Agents supplies the loop, sandbox, outcomes and scheduled deployments with the least code. The Agent SDK and manual-loop options make a two-person team build and operate hosting for no stated reason. The gateway option adds lowest-common-denominator abstraction."},
  {"q": "A healthcare company whose Claude organization has HIPAA readiness enabled wants an agent that looks up patient records and books appointments through internal APIs. No filesystem or shell is needed. What is the most appropriate approach?",
   "options": ["Managed Agents with a self-hosted sandbox so tool execution stays inside the company network", "The Agent SDK with Bash enabled so the agent can call the internal APIs through curl commands", "The SDK Tool Runner on company infrastructure, with only HIPAA-eligible API features", "The OpenAI-compatible endpoint, because it avoids sending stateful features to Anthropic"],
   "answer": 2,
   "explain": "Managed Agents is not currently HIPAA-eligible, and a self-hosted sandbox still runs the loop on Anthropic's platform. The task needs only business tools, so a self-hosted Tool Runner with eligible features is the simplest compliant option. The Agent SDK adds an unneeded shell and a harder-to-gate tool surface. The compatibility layer is a testing aid, not a compliance mechanism."},
  {"q": "After migrating from the native Anthropic SDK to the OpenAI SDK pointed at Anthropic's compatibility endpoint, a team sees input costs rise sharply on a chatbot with a 30K-token system prompt. What is the most likely cause?",
   "options": ["The compatibility layer bills tokens at a premium rate compared with the native API", "Prompt caching is not supported through the compatibility layer, so the prefix is billed in full", "The OpenAI SDK resends the system prompt twice because system messages are duplicated", "Adaptive thinking is forced on through the compatibility layer, adding hidden thinking tokens"],
   "answer": 1,
   "explain": "Anthropic documents that prompt caching is not supported through the OpenAI compatibility layer, so a large stable prefix that used to be read from cache is now billed as uncached input. Rates are not marked up. System messages are hoisted and concatenated, not duplicated. Setting adaptive thinking through the layer returns a 400 rather than being forced on."},
  {"q": "An enterprise must run all Claude traffic through Amazon Bedrock. A product team wants a coding agent that edits customer repositories with file and shell tools. Which option is available and appropriate?",
   "options": ["Managed Agents configured with Bedrock as the inference provider for its sessions", "The Agent SDK in isolated per-session containers with CLAUDE_CODE_USE_BEDROCK=1 set", "The OpenAI-compatible endpoint using Bedrock credentials in the Authorization header", "A claude.ai Project with the GitHub connector enabled for every customer repository"],
   "answer": 1,
   "explain": "Managed Agents is not available on Bedrock, and the compatibility endpoint exists on the Claude API only. The Agent SDK provides the Claude Code harness with file and shell tools, runs on your infrastructure, and supports Bedrock through an environment variable. You must sandbox it yourself. A claude.ai Project is a knowledge-worker surface, not an embeddable product backend."},
  {"q": "A platform team introduces an LLM gateway that validates requests against a fixed JSON schema of known Messages API fields and re-serializes them. Which symptom should they expect first?",
   "options": ["Streaming responses become faster because the gateway can buffer and forward complete messages", "Model outputs become non-deterministic because the gateway alters sampling defaults", "New parameters are stripped and cache hit rates drop as prefixes stop matching byte-for-byte", "Rate limits are shared across teams, so every team's requests start returning 529 errors"],
   "answer": 2,
   "explain": "A strict schema blocks fields it doesn't know (new output_config options, fallbacks, beta features), and non-deterministic re-serialization changes the cached prefix, so cache reads turn into writes. Buffering slows streaming rather than speeding it up. Sampling defaults are not a gateway side effect. 529 means server overload, not a gateway quota artifact."},
  {"q": "A team must flag missing tests on every pull request in GitHub, with as little new code to maintain as possible. Which option best matches the requirement?",
   "options": ["The Claude Code GitHub Action, with a review prompt and tool limits set in claude_args", "A Managed Agents scheduled deployment that polls the repository for new pull requests", "An Agent SDK service on Kubernetes that receives GitHub webhooks and posts comments", "A LangChain agent with a GitHub toolkit, deployed as a serverless function behind a gateway"],
   "answer": 0,
   "explain": "The GitHub Action runs the Claude Code harness directly in CI on pull-request events with no application code. It is the simplest option that meets the requirement. The other options all work, but each adds hosting, polling or framework code the requirement does not call for, which is the over-engineering distractor exams favor."}
]
```

```flashcards
[
  {"front": "Tool Runner vs Agent SDK: the one-line difference", "back": "Tool Runner (in the `anthropic` SDK) loops over tools YOU define; the Agent SDK is Claude Code as a library with built-in file, shell and search tools. Both are harness-only: you host them."},
  {"front": "What does Managed Agents add over the Agent SDK?", "back": "Deployment: Anthropic runs the loop and a per-session container (or you self-host tool execution), plus server-side sessions, versioned agents, vaults, outcomes, schedules and budgets."},
  {"front": "Managed Agents cost model", "back": "Standard token rates plus session runtime, $0.08 per session-hour while `running` at the time of writing. Idle time is not billed. Batch discounts don't apply."},
  {"front": "Platforms where Managed Agents is available", "back": "Claude API, Claude Platform on AWS, Claude Models on Google Cloud (Anthropic managed). Not Bedrock, Vertex AI or Foundry."},
  {"front": "Four things the OpenAI compatibility layer loses", "back": "Prompt caching; `strict` tools (ignored); adaptive thinking (400) and returned thinking; OpenTelemetry spans. Documented as test-and-compare, not production."},
  {"front": "ZDR/HIPAA requirement for an agent: which build options remain?", "back": "Self-hosted loops (manual, Tool Runner, Agent SDK) using only eligible features. Managed Agents is not currently ZDR or HIPAA-eligible."},
  {"front": "Gateway rule for Claude", "back": "Native pass-through of /v1/messages: beta headers and new params untouched, unbuffered streaming, prompt prefix byte-identical so caching survives."},
  {"front": "Why append-only history matters for frameworks", "back": "Caches are prefix matches and thinking blocks are bound to the conversation. Client-side trimming or rewriting breaks both. Use API compaction or context editing instead."},
  {"front": "Agent SDK on Bedrock / Vertex / Foundry", "back": "Set CLAUDE_CODE_USE_BEDROCK=1, CLAUDE_CODE_USE_VERTEX=1 or CLAUDE_CODE_USE_FOUNDRY=1 (or CLAUDE_CODE_USE_ANTHROPIC_AWS=1) and configure that cloud's credentials."},
  {"front": "Exam heuristic for build-option questions", "back": "Pick the least machinery that meets every stated constraint; don't hide Claude features behind lowest-common-denominator abstractions."}
]
```
