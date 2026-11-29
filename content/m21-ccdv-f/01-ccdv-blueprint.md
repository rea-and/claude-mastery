---
id: ccdv-blueprint
title: "CCDV-F blueprint and review map"
minutes: 35
level: intermediate
certs: ["CCDV-F:apps-integration", "CCDV-F:model-selection", "CCDV-F:agents", "CCDV-F:prompt-context", "CCDV-F:tools-mcp", "CCDV-F:security", "CCDV-F:claude-code", "CCDV-F:evals"]
summary: "Know exactly what the Claude Certified Developer — Foundations exam measures before and after the Dec 7 2026 change, map every sub-skill to the lesson that teaches it, and drill the high-yield facts."
---

The Claude Certified Developer — Foundations (CCDV-F) exam is for engineers who build applications on the Claude API: requests, tool use, agents, MCP, caching, evals, and enough Claude Code to work in a team. It is a broad exam and its weights move on **7 December 2026**. This lesson is a review map. It names what each domain tests, points to the lesson that teaches it, and ends with a checklist of facts that regularly separate a pass from a fail. Nothing is re-taught here. Follow the `lesson:` links for depth.

:::warning Source status (checked 2026-11-29)
Anthropic distributes the CCDV-F exam guide through the Claude Partner Network portal, which is not publicly readable. The numbers below come from third-party prep sites that quote the guide (aicertguides.com, claudecertifiedarchitects.com, aiskillcerts.com), and they agree with each other. **Download the official guide from the partner portal before you book.** If it disagrees with this page, the guide wins.
:::

## The exam at a glance

| | Through 6 Dec 2026 (guide v1.0, July 2026) | From 7 Dec 2026 (guide v1.1) |
|---|---|---|
| Items | 53 | **70, of which 60 are scored** and 10 are unscored pilot items |
| Item types | Multiple-choice and multiple-response (each item says how many answers to pick) | Same item types. Reported as **all scenario-based** |
| Time | 120 minutes | 120 minutes |
| Pass mark | Scaled 720 on a 100–1,000 scale | Scaled 720 |
| Fee | $125 USD | $125 USD (no change reported) |
| Validity | 12 months | 12 months |
| Delivery | Pearson VUE: online proctored or at a test centre | Same |
| Retake waits (reported) | 14 days after the 1st fail, 30 after the 2nd, 90 after the 3rd | Same |

**Time arithmetic for v1.1:** 120 minutes over 70 items is about 1 minute 43 seconds per item. Scenario stems are long, so allow roughly 90 seconds per item and keep about 15 minutes for flagged items. You cannot tell which 10 items are unscored, so give every item full effort. For pacing and elimination tactics, see [exam technique](lesson:cert-exam-technique). For pricing, eligibility and badges, see the [certification landscape](lesson:cert-landscape).

## What changed on 7 December, and why it matters for your study plan

| Domain | v1.0 weight | v1.1 weight | Change | Approx. scored items (of 60) in v1.1 |
|---|---|---|---|---|
| Applications & Integration | 33.1% | **20%** | −13.1 | 12 |
| Agents & Workflows | 14.7% | **17%** | +2.3 | 10 |
| Prompt & Context Engineering | 11.0% | **15%** | +4.0 | 9 |
| Model Selection & Optimization | 16.8% | **12%** | −4.8 | 7 |
| Eval, Testing & Debugging | 2.6% | **10%** | **+7.4** | 6 |
| Tools & MCP | 10.6% | **10%** | −0.6 | 6 |
| Claude Code | 3.1% | **8%** | **+4.9** | 5 |
| Security & Safety | 8.1% | **8%** | −0.1 | 5 |

```mermaid
flowchart LR
  A["v1.0: Apps-heavy (33%)"] --> B["v1.1: flatter blueprint"]
  B --> C["Evals x4 (2.6% to 10%)"]
  B --> D["Claude Code x2.5 (3.1% to 8%)"]
  B --> E["Prompt & Context +4"]
  B --> F["Agents +2.3"]
```

Three things follow from the new weights.

1. **No domain can be skipped.** Under v1.0, Evals and Claude Code together were under 6% and many candidates ignored them. Under v1.1 they make up 18%, about 11 scored items. That is more than enough to fail an otherwise strong candidate.
2. **"Builder judgment" outweighs API trivia.** The domains that grew (Evals, Prompt & Context, Agents) test decisions: what to measure, what goes into context, when to use an agent. Applications & Integration shrank, and it was the domain where field-name recall paid off most.
3. **Every item is a scenario.** Expect the [CCAR-F](lesson:ccarf-blueprint) style: a production situation, four plausible actions, one best answer. Most distractors are technically possible but wrong for the constraint the scenario sets.

:::exam The tested principle behind most items
When a scenario describes a reliability failure, the best answer almost always moves enforcement **out of the prompt and into code**: a hook, a schema, a programmatic gate, or a permission rule. When it describes a quality question, the best answer is to **measure with an eval before changing anything**. The usual distractors are "add a stronger instruction to the system prompt" and "switch to a bigger model".
:::

## Domain-by-domain review map

The v1.0 guide splits the eight domains into **25 weighted sub-skills**. The v1.1 sub-skill weights have not been published on any site we could check, so the sub-skill weights below are v1.0. Use them to see what each domain contains. The v1.1 domain weight shown in each heading is what to budget study time against.

### 1. Applications & Integration — 20% (was 33.1%)

The largest domain. It tests whether you can design and ship a Claude-backed application that works in production.

| v1.0 sub-skill | Weight | What it tests | Review in |
|---|---|---|---|
| Claude Application Design | 8.6% | Picking the simplest tier (single call → workflow → agent), choosing a surface (Messages API, Tool Runner, Managed Agents, Agent SDK), shaping state in a stateless API | [Workflows vs agents](lesson:agents-patterns), [Conversations](lesson:api-conversations), [Reference architectures](lesson:arch-reference) |
| Software Engineering Foundations | 7.4% | Retries, idempotency, queues, timeouts, streaming UX, multi-tenant isolation | [Errors & retries](lesson:api-errors-limits), [Streaming](lesson:api-streaming), [Enterprise integration](lesson:arch-integration) |
| Claude API Mechanics | 6.8% | Request and response anatomy, content blocks, `stop_reason`, structured outputs, vision and PDFs, Files API, batches | [First calls](lesson:api-first-call), [Structured outputs](lesson:api-structured-outputs), [Vision & documents](lesson:api-vision-documents), [Batches](lesson:ctx-batches) |
| Configuration Management | 4.1% | API keys versus workload identity federation, credential resolution order, workspaces, platform clients (Bedrock Mantle, Vertex, Foundry) | [First calls](lesson:api-first-call), [Platforms](lesson:arch-platforms), [Secrets](lesson:sec-secrets-data) |
| Understanding Requirements | 3.4% | Turning vague asks into measurable success criteria, latency and cost budgets | [Success criteria](lesson:evals-success-criteria) |
| Systems Life Cycle | 2.8% | Model migrations, deprecations, versioned prompts, staged rollout | [Lifecycle](lesson:arch-lifecycle), [Models](lesson:llm-claude-models) |

### 2. Agents & Workflows — 17% (was 14.7%)

| v1.0 sub-skill | Weight | What it tests | Review in |
|---|---|---|---|
| Agent Architecture | 4.5% | Workflow patterns (chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer), coordinator–subagent designs, context isolation | [Workflows vs agents](lesson:agents-patterns), [Multi-agent](lesson:agents-multi-agent) |
| Agent Construction with Claude | 5.3% | The `stop_reason`-driven loop, Tool Runner, Agent SDK `query()`, Managed Agents agents/sessions/environments | [Agent loop](lesson:agents-loop-design), [Tool Runner](lesson:tools-runner-loops), [Agent SDK](lesson:agents-agent-sdk), [Managed Agents](lesson:agents-managed) |
| Agent Patterns and Frameworks | 4.9% | Human-in-the-loop gates, escalation criteria, error propagation, Skills as a reusable primitive | [Reliability](lesson:agents-reliability), [Agent Skills](lesson:agents-skills) |

### 3. Prompt & Context Engineering — 15% (was 11%)

| v1.0 sub-skill | Weight | What it tests | Review in |
|---|---|---|---|
| Prompt Engineering | 4.6% | Clear and direct prompts, giving the reason behind an instruction, XML structure, few-shot examples, avoiding over-steering on modern models | [Core principles](lesson:prompt-core-principles), [Structure](lesson:prompt-structure), [Examples](lesson:prompt-examples) |
| Context Engineering | 3.8% | What belongs in the window, just-in-time retrieval, context rot, compaction versus context editing, RAG versus agentic search | [Chaining & context](lesson:prompt-chaining-context), [Long context](lesson:ctx-long-context), [RAG](lesson:ctx-rag) |
| Output Handling | 2.6% | Structured outputs instead of prefill, validation-retry loops, parsing tool inputs as JSON, citations | [Reasoning & output](lesson:prompt-reasoning-output), [Structured outputs](lesson:api-structured-outputs) |

### 4. Model Selection & Optimization — 12% (was 16.8%)

| v1.0 sub-skill | Weight | What it tests | Review in |
|---|---|---|---|
| Technical Fundamentals | 6.1% | Context windows, max output, adaptive thinking and effort, fast mode, per-model API rules | [Thinking & effort (API)](lesson:api-thinking-effort), [Models API & tokens](lesson:api-models-tokens) |
| LLM Fundamentals | 5.2% | Tokens, non-determinism, hallucination, knowledge cutoff, why counts differ across tokenizers | [How LLMs work](lesson:llm-how-it-works), [Capabilities & limits](lesson:llm-capabilities-limits) |
| Cost and Token Management | 2.8% | Prompt caching economics, batches, `count_tokens`, cost per completed task | [Prompt caching](lesson:ctx-prompt-caching), [Cost & latency](lesson:ctx-cost-latency) |
| Model Selection and Tradeoffs | 2.7% | Opus versus Sonnet versus Haiku versus Fable, effort before cascades, routing | [Model family](lesson:llm-claude-models), [Thinking concepts](lesson:llm-thinking-effort) |

### 5. Eval, Testing & Debugging — 10% (was 2.6%)

v1.0 listed a single sub-skill here, Debugging and Error Handling (2.6%). The fourfold weight increase is the most important change in v1.1. Expect items that ask you to design an eval, choose a grader, catch a regression, and diagnose a production failure from logs.

| Topic expected in v1.1 | Review in |
|---|---|
| Measurable success criteria, building eval datasets, train/validation/test splits | [Success criteria](lesson:evals-success-criteria) |
| Code graders versus LLM-as-judge versus humans, judge calibration | [Grading](lesson:evals-grading) |
| Regression suites in CI, model-migration evals, A/B and shadow tests | [Hill-climbing & regression](lesson:evals-iteration) |
| Debugging tool-use failures, tracing, logging `usage`, failure clustering | [Observability](lesson:evals-observability), [Errors](lesson:api-errors-limits) |

### 6. Tools & MCP — 10% (was 10.6%)

| v1.0 sub-skill | Weight | What it tests | Review in |
|---|---|---|---|
| Tool Implementation | 4.4% | Tool definitions, the `tool_use` → `tool_result` loop, parallel results in one message, `is_error`, strict tools, server tools | [Tool use fundamentals](lesson:tools-fundamentals), [Server tools](lesson:tools-server-tools) |
| Agentic Customization | 4.1% | Tool descriptions that disambiguate, structured errors, tool count per agent, tool search with `defer_loading`, programmatic tool calling | [Tool design](lesson:tools-design), [Advanced tools](lesson:tools-advanced) |
| MCP Server Development | 2.1% | Primitives (tools, resources, prompts), transports, FastMCP and the TypeScript SDK, the MCP connector in the API | [MCP architecture](lesson:mcp-architecture), [Build servers](lesson:mcp-build-server), [Integrating MCP](lesson:mcp-integration) |

### 7. Claude Code — 8% (was 3.1%)

v1.0 listed only Claude Code Operation (3.1%). At 8% you need working command of the following.

| Topic | Review in |
|---|---|
| CLAUDE.md hierarchy, path-scoped rules | [CLAUDE.md](lesson:cc-claude-md), [Rules & memory](lesson:cc-rules-memory) |
| Permission modes, settings precedence, allow/deny rules | [Models & modes](lesson:cc-models-modes), [Settings](lesson:cc-settings), [Permissions](lesson:cc-permissions-sandbox) |
| Skills, subagents, hooks, MCP in Claude Code | [Skills](lesson:cc-skills-commands), [Subagents](lesson:cc-subagents), [Hooks](lesson:cc-hooks), [MCP in CC](lesson:cc-mcp) |
| Headless `claude -p` and CI | [Headless](lesson:cc-headless), [CI/CD](lesson:cc-ci-cd) |

### 8. Security & Safety — 8% (was 8.1%)

| v1.0 sub-skill | Weight | What it tests | Review in |
|---|---|---|---|
| AI Application Security | 3.2% | Direct and indirect prompt injection, trust boundaries, least-privilege tools | [Prompt injection](lesson:sec-prompt-injection), [MCP security](lesson:mcp-advanced) |
| Guardrails and Safe Deployment | 2.3% | Policy enforced in code, `refusal` handling and fallbacks, PII handling, human confirmation for consequential actions | [Guardrails](lesson:sec-guardrails) |
| Identity, Secrets, and Key Management | 1.6% | Key rotation, workload identity federation, vault credentials in Managed Agents, data retention and ZDR | [Secrets & data](lesson:sec-secrets-data) |
| Claude Hooks | 1.0% | Hooks as deterministic guardrails (exit 2 blocks) | [Hooks](lesson:cc-hooks) |

## Study budget

Split your hours roughly by v1.1 weight, then add extra time to Evals and Claude Code if you have built mostly on the raw API:

| Hours (of 30) | Area |
|---|---|
| 6 | Applications & Integration |
| 5 | Agents & Workflows |
| 5 | Prompt & Context |
| 3.5 | Model Selection |
| 3.5 | Evals (more if you have never built an eval set) |
| 3 | Tools & MCP |
| 2.5 | Claude Code (more if you don't use it daily) |
| 1.5 | Security |

Finish with the CCDV-F practice bank (70 items weighted like v1.1) and the [scenario drills](lesson:ccdv-scenarios).

## High-yield facts checklist

Each item below is a fact that a scenario answer often depends on. Model facts reflect the current API reference as of November 2026. If a fact here conflicts with the exam guide, check the guide's stated version date.

### API and models
- [ ] **Everything goes through `POST /v1/messages`.** Tools, structured outputs and server tools are features of that one endpoint. Batches, Files, `count_tokens` and Models are supporting endpoints.
- [ ] **The API is stateless.** You resend the full history on each request, or use a message thread (beta), which is best-effort, so keep your own copy.
- [ ] **Current lineup and prices per MTok (input/output):** Opus 5.5 $4/$20 (the default choice), Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50, Fable 5.2 $8/$40 (most capable widely released model). All four have 1M context and up to 128K output (very large `max_tokens` values need streaming). Haiku 5.5's price applies to prompts up to 100K tokens.
- [ ] **Thinking is adaptive.** Use `thinking: {type: "adaptive"}`. `budget_tokens` returns a 400 on current models. On Opus 5.5, `{type: "disabled"}` also returns a 400. Depth is set with `output_config.effort` (`low`→`max`). **Opus 5.5 defaults to `medium`**, while most models default to `high`.
- [ ] **Sonnet 5.5 turns thinking off with `{type: "between_tools"}`**, not `disabled`.
- [ ] **Forced `tool_choice` (`any` or `tool`) returns a 400 on Opus 5.5, Sonnet 5.5 and Fable 5.1+.** Use `auto` with `strict: true` and an instruction, or use `output_config.format` when you only need JSON.
- [ ] **Assistant prefill returns a 400 on current models.** Use structured outputs or system instructions instead.
- [ ] **Sampling parameters** (`temperature`, `top_p`, `top_k`) return a 400 on every model from API version `2026-10-21`.
- [ ] **Stop reasons:** `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn` (resume by sending the conversation back), `refusal` (read `stop_details.category`). Check `stop_reason` before you read `content`.
- [ ] **Retryable versus not:** 429, 5xx, 529 overloaded and connection errors are retryable, with backoff and `retry-after`. 400, 401, 403 and 404 are not. SDK `max_retries` defaults to 2.
- [ ] **Models API** returns `max_input_tokens`, `max_tokens` and `capabilities`. There is no `context_window` field.

### Caching, batches, cost
- [ ] **A cache hit requires an exact prefix match** in render order `tools` → `system` → `messages`. You can set at most 4 breakpoints. Use top-level `cache_control` for automatic caching.
- [ ] **Cache costs:** a 5-minute write costs 1.25× base input, a 1-hour write costs 2×, and reads cost about 0.1× (0.05× on Opus 5.5 and Sonnet 5.5).
- [ ] **Prefixes below the model's minimum silently don't cache.** Confirm hits with `usage.cache_read_input_tokens`. Common invalidators are timestamps in the system prompt, unsorted JSON and a changing tool list. **Caches are scoped to one model.**
- [ ] **Batches** cost 50% less, take up to 100,000 requests or 256 MB, finish within 24 hours (most within 1 hour), keep results for 29 days, and return results in any order. Match results by `custom_id`. Don't use batches for user-facing latency.
- [ ] **Order of cost levers:** caching and input/output hygiene first, then batch, then effort, then model choice. Measure **cost per completed task**, not cost per request.

### Tools and MCP
- [ ] **Return all parallel `tool_result` blocks in a single user message.** Mark failures with `is_error: true`. Never drop a result.
- [ ] **Server tool errors** (web search, web fetch) arrive as HTTP 200 with an error object in the result block. Nothing is raised.
- [ ] **Tool search:** mark rarely used tools `defer_loading: true`. Never defer every tool.
- [ ] **The MCP connector needs both halves:** `mcp_servers` and an `mcp_toolset` entry in `tools`.
- [ ] **MCP primitives:** servers expose tools, resources and prompts. Clients expose sampling, roots and elicitation. Transports are stdio and Streamable HTTP.
- [ ] **Tool Runner is not the Agent SDK.** Tool Runner is an SDK helper that loops over *your* tools. The Agent SDK is the Claude Code harness as a library, with built-in tools. Managed Agents adds Anthropic-hosted deployment on top of a harness.

### Agents
- [ ] **Start simple:** single call → workflow → agent. Build an agent only if the task passes all four tests: complexity, value, viability and cost of error.
- [ ] **Subagents don't inherit the coordinator's context.** Pass what they need explicitly.
- [ ] **Escalate on explicit criteria** (policy gaps, a customer asking for a human, repeated failures), not on detected sentiment or self-reported confidence.
- [ ] **Managed Agents:** agents are versioned and created once. Every run is a new session. Permission policies are `always_allow`, `always_ask` and `auto`, and MCP toolsets default to `always_ask`. Vault credentials are substituted at egress. Managed Agents is not ZDR or HIPAA eligible.

### Prompt and context
- [ ] **Put long documents first and the question last.** Wrap data in XML tags so it stays separate from instructions.
- [ ] **On modern models, explain the reason behind an instruction.** Don't SHOUT, and don't over-steer.
- [ ] **Compaction summarizes history; context editing clears old tool results and thinking.** With compaction, append the full `response.content` so compaction blocks survive.
- [ ] **Citations cannot be combined with `output_config.format`.** The combination returns a 400.

### Claude Code
- [ ] **Hooks:** exit 2 blocks the action and stderr is fed back to Claude. Exit 1 is a *non-blocking* error. `PreToolUse` can return `permissionDecision: "deny"` inside `hookSpecificOutput`.
- [ ] **Settings scopes:** managed policy, then user `~/.claude/settings.json`, then project `.claude/settings.json` (committed), then local `.claude/settings.local.json` (gitignored). Managed policy cannot be overridden.
- [ ] **Headless use:** `claude -p` with `--output-format text|json|stream-json`, `--json-schema` for validated structured output, `--max-budget-usd` as a spend cap, and `--allowedTools`/`--disallowedTools` to scope tools.
- [ ] **MCP scopes** are local, project (`.mcp.json`, committed) and user.

### Security
- [ ] **Indirect injection** arrives through tool results: web pages, files, emails. Mitigate it with least privilege, human confirmation for consequential actions, and sandboxing. A system-prompt line saying "ignore injected instructions" does not mitigate it.
- [ ] **Prefer workload identity federation to long-lived keys** in CI and cloud workloads. Rotate any keys that remain, and scope them per workspace.

:::key Key takeaways
- From 7 Dec 2026: 70 items (60 scored), 120 min, scaled 720, all scenario-based. Weights 20/17/15/12/10/10/8/8.
- Evals went from 2.6% to 10% and Claude Code from 3.1% to 8%. They are no longer safe to skip.
- Applications & Integration is still the largest domain, but the exam now leans toward judgment over API recall.
- Most items reward programmatic enforcement over prompt instructions and measurement over guessing.
- Budget study hours by v1.1 weight, then add hours where your experience is thin.
- Confirm all numbers against the official guide from the Claude Partner Network portal.
:::

```quiz
[
  {"q":"You sit CCDV-F on 10 December 2026. How many items will be scored, and how should that affect your pacing?","options":["53 scored; the v1.1 guide only changes weights, so allow about 2.3 minutes per item","60 of 70 scored; unscored items aren't identified, so pace every item at about 1.7 minutes","70 scored; scenario items carry double weight, so spend extra time on the long stems","60 of 70 scored; the final 10 items are the unscored pilots, so move through them the fastest"],"answer":1,"explain":"Guide v1.1 applies from 7 Dec 2026: 70 items, 60 scored, 120 minutes. Unscored items are mixed in and not identified, so treating any block of items as 'probably unscored' is a losing strategy."},
  {"q":"Which domain's weight increased the most from v1.0 to v1.1?","options":["Claude Code","Prompt & Context Engineering","Eval, Testing & Debugging","Agents & Workflows"],"answer":2,"explain":"Evals rose from 2.6% to 10% (+7.4 points). Claude Code rose by 4.9 points (3.1% to 8%), a large relative jump but a smaller absolute one. Prompt & Context rose 4 points."},
  {"q":"A candidate studied with a v1.0 plan that put a third of the time on Applications & Integration and skipped Evals and Claude Code. For a v1.1 sitting, about how many scored items does that leave unprepared?","options":["About 2 items (Evals plus Claude Code at v1.0 weight)","About 5 items (Claude Code alone at the v1.1 weight)","About 11 (Evals 10% plus Claude Code 8% of 60 scored items)","About 20 items (Evals, Claude Code and Security domains together)"],"answer":2,"explain":"Evals (10%) plus Claude Code (8%) is 18% of 60 scored items, about 11. That is enough to drop a borderline candidate below 720."},
  {"q":"A practice item describes an agent that sometimes calls `process_refund` before verifying the customer, even though the system prompt says to verify first. Which answer pattern is the exam most likely to reward?","options":["Restate the rule in capitals at both the top and the bottom of the system prompt","Move the agent from Sonnet to Opus, which follows multi-step instructions better","Add few-shot transcripts showing verification happening before every refund","Gate `process_refund` in the tool handler until a verification call for that customer has succeeded"],"answer":3,"explain":"When a step is required, the reliable fix is to enforce it in code: a programmatic gate, a hook, or a check inside the tool handler. Prompt emphasis and examples help but stay probabilistic. A bigger model is the classic over-spend distractor."},
  {"q":"Which statement about current-model API behaviour is correct?","options":["On Opus 5.5, `thinking: {type: \"disabled\"}` is a 400; lower `output_config.effort` instead","On Opus 5.5, `budget_tokens` remains the supported way to put a hard cap on reasoning tokens","On Sonnet 5.5, `tool_choice: {type: \"any\"}` is the recommended way to force a JSON tool call","On current models, prefilling the assistant turn with `{` is the preferred way to force JSON"],"answer":0,"explain":"Opus 5.5 always thinks. Both `disabled` and `budget_tokens` return a 400, and effort (default `medium`) is the control. Forced `tool_choice` and prefill also return a 400 on current models. Use `auto` with `strict: true`, or structured outputs."}
]
```

```flashcards
[
  {"front": "CCDV-F format from 7 Dec 2026", "back": "70 items (60 scored, 10 unscored), 120 min, scaled 720/1000, all scenario-based, multiple-choice and multiple-response"},
  {"front": "CCDV-F format through 6 Dec 2026", "back": "53 items, 120 min, scaled 720; guide v1.0 (July 2026)"},
  {"front": "CCDV-F v1.1 weights, largest to smallest", "back": "Apps & Integration 20, Agents 17, Prompt & Context 15, Model Selection 12, Evals 10, Tools & MCP 10, Claude Code 8, Security 8"},
  {"front": "CCDV-F v1.0 weights", "back": "Apps 33.1, Model Selection 16.8, Agents 14.7, Prompt & Context 11.0, Tools & MCP 10.6, Security 8.1, Claude Code 3.1, Evals 2.6"},
  {"front": "Biggest v1.0 to v1.1 movers", "back": "Evals +7.4 (x4), Claude Code +4.9, Prompt & Context +4.0; Apps & Integration −13.1, Model Selection −4.8"},
  {"front": "How many weighted sub-skills in the CCDV-F v1.0 blueprint?", "back": "25, across 8 domains. The three largest are Claude Application Design 8.6%, Software Engineering Foundations 7.4% and Claude API Mechanics 6.8%"},
  {"front": "Default effort on Claude Opus 5.5", "back": "`medium` (most other current models default to `high`). Set it explicitly in `output_config.effort`"},
  {"front": "Exit code that makes a Claude Code hook block an action", "back": "2. stderr is fed back to Claude. Exit 1 is a non-blocking error"}
]
```
