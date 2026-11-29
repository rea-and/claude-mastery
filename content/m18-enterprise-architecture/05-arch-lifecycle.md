---
id: arch-lifecycle
title: "Lifecycle: migrations, rollout and operations"
minutes: 45
level: advanced
certs: ["CCAR-P:solution-design", "CCAR-P:models-context", "CCAR-P:evaluation", "CCAR-P:governance", "CCDV-F:model-selection", "CCDV-F:evals"]
summary: "Run Claude applications as long-lived production systems: execute a model migration playbook (re-baseline tokens, re-tune effort, eval gates), version prompts and configs as immutable bundles, roll out with canaries, respond to incidents, track deprecations, plan capacity, and design SLOs around provider SLAs."
---

Models change faster than most enterprise software. In the past year alone, the Claude lineup moved through several Opus, Sonnet, and Haiku releases, with breaking API changes (thinking modes, forced tool choice, preserved thinking), new tokenizers, different effort defaults, and retirement dates on older models. A production system that hard-codes `model="claude-sonnet-4-5"` is a system with an expiration date. This lesson treats the model, prompt, and configuration as a release train with gates, and covers the operational disciplines — rollout, incidents, capacity, SLAs — that keep it running.

## The model lifecycle

Anthropic uses four lifecycle states: **Active** (supported and recommended), **Legacy** (no further updates, may be deprecated), **Deprecated** (still works, replacement named, retirement date assigned), and **Retired** (requests fail; the Messages API returns `404 not_found_error`). For publicly released models, Anthropic commits to **at least 60 days' notice** before retirement, by email to customers with active deployments and on the [model deprecations page](https://platform.claude.com/docs/en/about-claude/model-deprecations). Dates apply to Anthropic-operated platforms (Claude API, Claude Platform on AWS, Anthropic-managed Google Cloud, Foundry); **Bedrock and Vertex set their own schedules**.

A live example at the time of writing: Claude Sonnet 4.5 (`claude-sonnet-4-5-20250929`) is deprecated with a retirement date of **November 30, 2026**; its recommended replacement is Claude Sonnet 5.5. Any route still calling it the next day fails.

**Find your exposure before the email arrives:**

```python title="model_inventory.py"
# Which models (and which keys/workspaces) did we call in the last 30 days?
rows = admin.beta.organization.analytics.usage.list(
    starting_at="2026-10-30T00:00:00Z", ending_at="2026-11-29T00:00:00Z",
    group_by=["model", "workspace_id", "api_key_id"], limit=1000,
)
DEPRECATED = {"claude-sonnet-4-5", "claude-sonnet-4-5-20250929"}
for r in rows:
    if r.group.model in DEPRECATED:
        print("MIGRATE:", r.group.workspace_id, r.group.api_key_id, r.group.model)
```

(The Console's Usage page also exports a CSV by API key and model.) Combine with a code search for model strings and your config registry; usage data catches scripts nobody remembers.

## The model migration playbook

```mermaid
flowchart LR
  A["0 Inventory routes and configs"] --> B["1 Read target migration guide; list breaking changes"]
  B --> C["2 Re-baseline tokens with count_tokens"]
  C --> D["3 Fix breaking changes; audit prompts"]
  D --> E["4 Effort sweep on eval set"]
  E --> F{"5 Offline eval gate by segment"}
  F -->|fail| D
  F -->|pass| G["6 Shadow traffic"]
  G --> H["7 Canary 1-5-25-100%"]
  H --> I["8 Decommission old config"]
  H -->|"regression"| R["Rollback to previous bundle"]
```

### Step 1 — Breaking changes and silent changes

Read the target's migration guide ([Anthropic migration guides](https://platform.claude.com/docs/en/about-claude/models/migration-guide)) and classify each item as **blocks** (400 errors, broken loops) or **tunes** (quality, cost). For example, moving Claude Opus 5 → Claude Opus 5.5:

| Change | Type | Action |
|---|---|---|
| Thinking cannot be disabled (`{type: "disabled"}` returns 400 at every effort) | Blocks | Remove disabled-thinking config; lower effort instead |
| Forced `tool_choice` (`any` / `tool`) returns 400 | Blocks | Use `auto` + `strict: true` + prompt steering, or structured outputs |
| Thinking blocks tied to model and conversation (preserved thinking) | Blocks for history-editing harnesses | Make history append-only; check fallback behavior |
| Computer use only via `computer_toolset_20260801` on the Claude API and Google Cloud | Blocks | Migrate tool definitions |
| Default effort is `medium` (Opus 5 defaulted to `high`) | Silent | Set effort explicitly and re-sweep |
| Broader safety classifiers (`bio` added) | Silent | Ensure refusal handling and fallbacks on every path |
| Price $4/$20 vs $5/$25; cache reads 0.05x | Cost | Update cost model; a cold cache costs relatively more |
| Separate rate-limit pool | Capacity | Check the new pool's limits before moving volume |

Coming from much older models, changes stack (prefill removal, sampling parameters removed, `budget_tokens` → adaptive thinking, new tool versions); apply each intermediate section in order.

### Step 2 — Re-baseline tokens

Tokenizers change across generations: Claude 4.7-and-later models use a newer tokenizer that Anthropic says produces roughly 30% more tokens for the same text (content-dependent; about 1x–1.35x coming from Opus 4.6 / Sonnet 4.6 / Haiku 4.5). Your per-request cost, `max_tokens` headroom, context budgets, compaction thresholds, and ITPM forecasts all move. Measure on a representative sample with the token counting endpoint rather than assuming:

```python title="rebaseline.py"
import statistics
def count(model, req):
    return client.messages.count_tokens(model=model, system=req["system"],
                                        tools=req.get("tools", []), messages=req["messages"]).input_tokens

ratios = [count("claude-sonnet-5-5", r) / count("claude-sonnet-4-5", r) for r in sample_requests]
print(f"median ratio {statistics.median(ratios):.2f}, p95 {sorted(ratios)[int(.95*len(ratios))]:.2f}")
```

Then update: cost per task, rate-limit plan, `max_tokens` (thinking counts toward it — 64K is a reasonable starting point for long agentic turns on Opus 5.5), and any hard-coded truncation limits.

### Step 3 — Prompt audit

Prompts accrete workarounds for older models: ALL-CAPS emphasis, "CRITICAL: you MUST use tool X," prefill tricks, requests for a visible `<thinking>` section (which can now trigger `reasoning_extraction` refusals). Newer models follow instructions more literally and can over-trigger on aggressive language. Strip cruft and re-test ([prompting principles](lesson:prompt-core-principles)). Claude Code users can run `/claude-api migrate` and the prompt-audit workflow to automate much of steps 1–3.

### Step 4 — Effort sweep

Effort names do not mean the same amount of thinking across models; levels were recalibrated (Anthropic reports Opus 5.5 at `medium` exceeding Opus 5 at `high` on its coding and knowledge-work evals). Run the eval at two or three adjacent levels and pick per route on **cost per successful task**, not per request. Concepts in [thinking and effort](lesson:llm-thinking-effort); parameters in [API thinking and effort](lesson:api-thinking-effort).

| Route | Candidate levels | Typical outcome |
|---|---|---|
| Chat / classification | low, medium | low often holds quality |
| Agentic coding, multi-step tool use | medium, high, xhigh | medium/high; xhigh only where measured gain |
| Hard analysis, rare high-stakes | high, xhigh, max | reserve max for measured headroom |

### Step 5 — Eval gates

A migration ships only when it passes pre-agreed gates ([evals iteration](lesson:evals-iteration)):

```yaml title="gates/support-agent.yaml"
candidate: bundles/support-agent@2026.12.0   # model, effort, prompt, tools pinned
baseline:  bundles/support-agent@2026.11.3
gates:
  - metric: resolution_correct          # LLM judge, calibrated
    rule: candidate >= baseline - 0.01
    by_segment: [intent, language]      # no segment may drop more than 3 points
    segment_rule: candidate >= baseline - 0.03
  - metric: policy_violations           # code-checked
    rule: candidate == 0
  - metric: escalation_f1
    rule: candidate >= baseline - 0.02
  - metric: refusal_rate
    rule: candidate <= baseline + 0.005
  - metric: cost_per_resolved_usd
    rule: candidate <= baseline * 1.10
  - metric: p95_latency_s
    rule: candidate <= baseline * 1.20
```

Segment-level gates matter: an aggregate win can hide a regression for one language or document type.

### Steps 6–8 — Shadow, canary, decommission

Covered below under rollout. Keep the old bundle deployable until the canary completes **and** before the old model's retirement date; after retirement, rollback to it is impossible, so start migrations early (budget 2–6 weeks for eval, tuning, and staged rollout).

:::pitfall Model switches invalidate caches and thinking
Changing the model string starts a cold prompt cache (first requests pay cache writes), and thinking blocks produced by one model are generally not readable by another. Mid-conversation switches — including refusal fallbacks — must be tested with real multi-turn transcripts.
:::

## Versioning prompts and configuration

Treat the **behavior-defining configuration** as one immutable, versioned bundle:

```yaml title="bundles/support-agent@2026.12.0.yaml"
name: support-agent
version: 2026.12.0
model: claude-sonnet-5-5
fallback: { mode: server_side, value: default }
output_config: { effort: medium }
max_tokens: 4096
system_prompt: prompts/support/system.md      # content-hashed at build: sha256:4be1...
tools: tools/support/v14.json                  # schema version
retrieval: { index: helpcenter, version: 2026-11-28 }
guardrails: { refund_cap_tier1: 500, moderation: haiku-screen@3 }
evals: { suite: support-regression@22, last_pass: 2026-11-27 }
```

Practices:
- **Store in git, review like code**, build into an immutable artifact; the running service loads a bundle by version, never a mutable "latest."
- **Log the bundle version on every request** (see the audit event in [governance](lesson:sec-governance)) so any output can be traced to its exact configuration.
- **Changing any field is a release**: model, effort, prompt text, tool descriptions, retrieval index, guardrail thresholds.
- **Separate content owners from deployers**: product or policy teams can edit prompt text through review; the release pipeline runs gates.
- **Managed Agents** stores agents as versioned objects (sessions pin to a version) and supports config-as-code with `ant apply`, which maps directly onto this model ([Managed Agents](lesson:agents-managed)).
- **Pin model IDs explicitly** (current IDs like `claude-opus-5-5` are complete as-is); know which aliases, if any, move under you.

## Staged rollout and canaries

```mermaid
stateDiagram-v2
  [*] --> Shadow: offline gates pass
  Shadow --> Canary1: shadow diff within bounds
  Canary1 --> Canary5: metrics healthy 24h
  Canary5 --> Canary25: healthy 48h
  Canary25 --> Full: healthy 72h
  Canary1 --> Rollback: breach
  Canary5 --> Rollback: breach
  Canary25 --> Rollback: breach
  Rollback --> [*]
  Full --> [*]
```

- **Shadow mode**: send a copy of live traffic to the candidate, discard its outputs (never execute its side-effecting tool calls), and compare with an LLM judge or diff metrics. Catches distribution-shift problems the offline set misses. Costs real tokens; sample (e.g., 5%).
- **Canary**: route a small, sticky cohort (by user or tenant hash, so a conversation does not flip models mid-session) through the candidate via feature flags.
- **Online metrics to watch**: task success proxies (resolution, user thumbs, re-asks), sampled LLM-judge quality, refusal rate and category mix, tool error rate, escalation rate, latency (TTFT and total), cost per task, cache-read share.
- **Automated rollback** on predefined breaches; humans decide whether to proceed, machines decide to stop.
- **A/B tests** for product questions (does the new prompt improve conversion?) need proper sample sizes; canaries are for safety, not statistical proof.

## Incident response

LLM systems fail in ways classic monitoring misses — notably, quality regressions with **zero errors**. Prepare runbooks per incident class:

| Incident | Detection signal | Immediate action | Follow-up |
|---|---|---|---|
| Provider degradation / outage | 5xx and `529 overloaded_error` spikes, latency p95 | Backoff; fail over to secondary platform or model; degrade features | Check Anthropic's status page; post-incident review of failover |
| Rate limiting | 429 `rate_limit_error`; `ramp_limit_exceeded` | Shed or defer bulk; honor `retry-after`; reduce concurrency | Capacity plan, workspace limits, caching, tier request |
| Spend cap hit | 429 `enforced_spend_limit_reached` (no `retry-after`), or 400 spend-limit message | Stop retries; raise limit/tier via authorized owner | Budget alerts at 50/80/95% |
| Quality regression | Judge scores, user feedback, escalation or re-ask rate shift; no errors | Roll back bundle; freeze changes | Add failing cases to eval set |
| Refusal spike | `stop_reason: refusal` rate by category | Verify fallbacks on every path; inspect prompt changes (e.g., `reasoning_extraction`) | Report false positives with request IDs |
| Security incident (injection exploited, data leak) | Screen hits, policy blocks, anomalous tool calls, egress alerts | **Kill switch**: disable affected tools / read-only mode / route to humans; revoke tokens | Forensics from audit log; red-team case; risk register update |
| Cost runaway | Spend velocity alert from gateway metering | Cap iterations, disable offending route, lower effort | Task budgets, loop caps, per-tenant quotas |

Build **kill switches** before you need them: per-tool disable flags, per-route "human only" mode, and a global read-only mode for agents. Capture `request-id` in logs; Anthropic support needs it.

## Capacity planning

Forecast in tokens, not users:

```text
peak_calls_per_min = active_users_at_peak × sessions_per_user_per_hour / 60 × calls_per_session
counted_ITPM       = peak_calls_per_min × (uncached_input + cache_write_tokens)
OTPM               = peak_calls_per_min × output_tokens
```

Worked example: 20,000 concurrent support users at peak, 2 sessions/hour each, 6 calls/session → 20,000 × 2 / 60 × 6 = **4,000 calls/min**. At 3,000 counted input and 500 output tokens per call: **12M counted ITPM** and **2M OTPM**, above Opus 5.5 / Sonnet 5.5 Scale-tier limits (10M ITPM / 2M OTPM at the time of writing) with no headroom. Levers, in order: raise cache hit rate (fewer counted tokens), trim prompts and outputs, route simple intents to Haiku 5.5 (a separate pool), spread across platforms, and request a Custom tier well before launch. Plan **30–50% headroom** over forecast peak, and remember ramp limits: a launch that jumps from zero to peak in seconds can be throttled even within limits — warm up traffic.

Other planning items: separate pools per model (migrations move load between pools), Batch API queue limits for bulk, Managed Agents endpoint limits (separate per-org limits on create/read endpoints), and fast mode's own limits. Priority Tier commitments are legacy and no longer sold; for guaranteed capacity, Anthropic directs customers to sales.

## SLAs and SLOs

**Provider SLAs are contractual.** Whether you have an uptime commitment, its percentage, its exclusions, and its remedies depend on your agreement with Anthropic or your cloud provider; do not assume one exists on standard self-serve terms — ask your account team and read the contract.

**Your SLOs are your design.** Define them per route:

| SLO | Example target | Measured as |
|---|---|---|
| Availability | 99.9% of chat turns return a non-error response in 30 s | Successful responses / attempts (fallback-served counts as success) |
| Latency | p95 time-to-first-token < 2 s; p95 total < 12 s | From gateway timestamps |
| Quality | ≥ 92% judge-rated correct on a daily sample | Sampled online eval |
| Freshness (batch) | 99% of documents processed within 6 h | Job timestamps |

**Composite availability math.** Serial dependencies multiply: if your stack is 99.95% and a single model provider path is 99.9%, the route is at most 0.9995 × 0.999 ≈ **99.85%**. With an independent secondary path that is also 99.9% and fast failover, the model tier's unavailability is roughly 0.001 × 0.001 = 10⁻⁶ in theory — in practice correlated failures, cold caches, and feature gaps make it far less, but failover still moves the needle. Spend the resulting error budget deliberately: risky releases consume it, and a burned budget freezes changes.

:::exam Lifecycle questions
The exam rewards **evaluation-gated change**: any model, effort, or prompt change goes through an eval suite with segment-level thresholds before staged rollout, with rollback ready. Distractors: "upgrade immediately because newer is better," "keep the old model forever to avoid risk" (retirement makes this impossible), "compare only aggregate accuracy," or "set the same effort level as before" (effort levels are recalibrated across models). Re-baselining token counts on a tokenizer change is a frequent detail.
:::

:::key Key takeaways
- Lifecycle: Active → Legacy → Deprecated → Retired (404). At least 60 days' notice on Anthropic-operated platforms; Bedrock/Vertex set their own dates. Inventory usage by model proactively.
- Migration playbook: breaking-change list → re-baseline tokens with `count_tokens` → prompt audit → effort sweep → segment-level eval gates → shadow → canary → decommission.
- Model switches start cold caches and break thinking-block continuity; test multi-turn behavior.
- Version the full behavior bundle (model, effort, prompt hash, tools, index, thresholds); log its version on every request.
- Roll out with sticky canaries and automated rollback; watch quality, refusals, tool errors, latency, and cost per task.
- Prepare runbooks and kill switches for outages, rate limits, spend caps, quality regressions, refusal spikes, security incidents, and cost runaways.
- Capacity plans are token math with headroom and ramp-up; SLAs are contractual, SLOs are yours, and failover improves composite availability.
:::

```quiz
[
  {"q": "A team migrates from Claude Sonnet 4.5 to Sonnet 5.5 and copies its old cost model unchanged. A month later the bill is about 30% higher than forecast. What step did they skip?",
   "options": ["Enabling the Batch API on the interactive routes", "Re-baselining token counts and costs for the new tokenizer", "Requesting a higher usage tier before the migration", "Switching every route to Haiku 5.5 to offset the change"],
   "answer": 1,
   "explain": "Claude 4.7-and-later models use a newer tokenizer that produces roughly 30% more tokens for the same text. Measure on representative traffic and update cost, limits, and budgets."},
  {"q": "After moving from Claude Opus 5 to Opus 5.5 with no parameter changes, agent quality is slightly lower on hard tasks. What is the most likely cause to check first?",
   "options": ["Opus 5.5 rejects the `tools` parameter on agentic routes", "Default effort fell from `high` to `medium` on Opus 5.5", "Prompt caching is not supported on Opus 5.5 for tool calls", "Opus 5.5 has a smaller context window than Opus 5"],
   "answer": 1,
   "explain": "Opus 5.5 defaults to `medium` effort where Opus 5 defaulted to `high`. Set effort explicitly and run a sweep; both models have 1M context and support caching and tools."},
  {"q": "A new prompt version improves the overall eval score by 2 points but drops Spanish-language conversations by 6 points. Under a well-designed gate, what happens?",
   "options": ["Ship it, because the aggregate improved by two points", "Block it: a segment gate failed", "Ship to Spanish speakers only after a one-week delay", "Replace the eval set's Spanish cases with English ones"],
   "answer": 1,
   "explain": "Segment-level gates exist so aggregate gains cannot hide regressions for a language, intent, or document type."},
  {"q": "During a canary, users in the candidate cohort sometimes see their conversation switch models between turns. What should change?",
   "options": ["Assign canary cohorts stickily by user or conversation hash", "Increase the canary percentage so switches happen less often", "Disable prompt caching for every canary cohort request", "Route all multi-turn conversations to the baseline only"],
   "answer": 0,
   "explain": "Cohorts must be sticky so a conversation stays on one bundle; switching mid-conversation breaks thinking-block continuity, cold-starts caches, and confounds metrics."},
  {"q": "Your stack is 99.95% available and depends serially on one model provider path at 99.9%. What is the approximate upper bound on the route's availability?",
   "options": ["99.95%, since your stack is the limiting factor", "99.85%, the product of the two availabilities", "99.90%, the lower of the two availabilities", "99.99%, because retries mask provider failures"],
   "answer": 1,
   "explain": "Serial dependencies multiply: 0.9995 × 0.999 ≈ 0.9985. Retries help with transient errors but not sustained outages; failover to an independent path is what raises the bound."}
]
```

```flashcards
[
  {"front": "Claude model lifecycle states", "back": "Active, Legacy, Deprecated (replacement + retirement date), Retired (requests fail; 404 on the Messages API)."},
  {"front": "Minimum deprecation notice (publicly released models)", "back": "At least 60 days before retirement, on Anthropic-operated platforms. Bedrock and Vertex set their own schedules."},
  {"front": "Claude Sonnet 4.5 retirement date and replacement", "back": "November 30, 2026; recommended replacement Claude Sonnet 5.5."},
  {"front": "Why re-baseline tokens on migration?", "back": "Tokenizers change (4.7+ models: roughly 30% more tokens for the same text), shifting cost, max_tokens headroom, context budgets, and ITPM."},
  {"front": "Opus 5 → Opus 5.5 blocking changes", "back": "Thinking can't be disabled; forced tool_choice 400s; thinking blocks tied to model+conversation; computer use via computer_toolset_20260801. Silent: default effort medium."},
  {"front": "What belongs in a versioned behavior bundle?", "back": "Model ID, fallback config, effort, max_tokens, system prompt (hashed), tool schema version, retrieval index version, guardrail thresholds, eval suite version."},
  {"front": "Shadow mode rule", "back": "Send copied traffic to the candidate, compare outputs, never execute its side-effecting tool calls."},
  {"front": "Incident class with zero errors", "back": "Quality regression — detect via sampled judge scores, user feedback, escalation/re-ask rates; respond by bundle rollback."},
  {"front": "Capacity formula", "back": "Peak calls/min × (uncached + cache-write tokens) = counted ITPM; × output tokens = OTPM; add 30-50% headroom and ramp gradually."},
  {"front": "Provider SLA vs your SLO", "back": "SLA: contractual commitment from Anthropic/cloud provider (check your agreement). SLO: your per-route availability, latency, quality targets with error budgets."}
]
```
