---
id: ctx-cost-latency
title: "Cost and latency optimization"
minutes: 40
level: advanced
certs: ["CCDV-F:model-selection", "CCDV-F:prompt-context", "CCAR-P:models-context", "CCAR-P:solution-design"]
summary: "Cut cost per completed task and time per completed task without losing quality: measure first, apply free wins (caching, input, loop and output hygiene, batching) before tradeoffs (effort, budgets, model choice, multi-model designs), and use streaming, fast mode, threads and parallelism where the wait actually is."
---

API spend and latency are optimized in units of **completed tasks**, not tokens or requests. A model with a higher sticker price can be cheaper if it finishes in fewer turns; a cheap model that fails still bills its tokens, then the retry, then whatever the failure costs downstream. A request that streams its first token in 300 ms can still belong to a task that takes four minutes. This lesson orders the levers the way Anthropic's own cost and latency guidance does: measure, then free wins, then tradeoffs, validating each change against an eval. Prices and token arithmetic basics are in [Models API, token counting and pricing math](lesson:api-models-tokens); the conceptual side of effort and thinking is in [Thinking, effort and speed](lesson:llm-thinking-effort).

## Measure before changing anything

You can't optimize what you haven't profiled, and you can't tell a saving from a regression without a quality check.

1. **Separate traffic classes.** An interactive support path and a nightly extraction job are different workloads even on the same key; profile, optimize and report them separately.
2. **Find the quality bar.** An eval, a test suite, a checker. Without one, free wins are still safe to propose, but every tradeoff lever (effort, model) needs an eval first (see [Success criteria and eval design](lesson:evals-success-criteria)).
3. **Build the token profile** from logged `response.usage` (or the organization's Usage and Cost Analytics API). Each request has four meters, each with its own price: uncached `input_tokens`, `cache_creation_input_tokens` (1.25x or 2x), `cache_read_input_tokens` (a small fraction), and `output_tokens` (which include thinking; `usage.output_tokens_details.thinking_tokens` meters thinking where present). Server-side steps such as compaction appear under `usage.iterations`.
4. **Roll up per task**, not per request.

```python title="cost_per_task.py"
from dataclasses import dataclass

# Claude Opus 5.5 list prices, USD per million tokens (verify on the pricing page before relying on them)
PRICE = {"input": 4.00, "write_5m": 5.00, "write_1h": 8.00, "read": 0.20, "output": 20.00}

@dataclass
class TaskCost:
    requests: int = 0
    dollars: float = 0.0

    def add(self, usage, batch: bool = False) -> None:
        cc = getattr(usage, "cache_creation", None)
        w1h = getattr(cc, "ephemeral_1h_input_tokens", 0) if cc else 0
        w5m = usage.cache_creation_input_tokens - w1h
        cost = (usage.input_tokens * PRICE["input"] + w5m * PRICE["write_5m"] + w1h * PRICE["write_1h"]
                + usage.cache_read_input_tokens * PRICE["read"]
                + usage.output_tokens * PRICE["output"]) / 1_000_000
        self.requests += 1
        self.dollars += cost * (0.5 if batch else 1.0)

# per task: tc = TaskCost(); for each response in the task: tc.add(response.usage)
# then report mean and p90 cost per *completed* task, with pass rate beside it
```

**Price the tail, not the median.** On typical tasks every model looks similar; the bill is decided by the hardest tenth, where retries and long loops live (in one Anthropic research run, two of twenty problems carried 43% of the spend).

## The lever order

```mermaid
flowchart LR
  M[Measure: profile + eval] --> F1[Prompt caching]
  F1 --> F2[Input hygiene]
  F2 --> F3[Agent-loop hygiene]
  F3 --> F4[Output hygiene]
  F4 --> F5[Batch what nobody waits for]
  F5 --> T1[Effort and task budgets]
  T1 --> T2[Model choice]
  T2 --> T3[Multi-model: advisor, orchestrator, routing]
  subgraph Free wins: no quality cost
    F1
    F2
    F3
    F4
    F5
  end
  subgraph Tradeoffs: validate on the eval
    T1
    T2
    T3
  end
```

The order is load-bearing: free wins lower cost without changing what the model can do, so they come first and stay on. Tradeoffs exchange capability for cost; apply them one at a time, each as its own change, keep or revert on the eval.

### 1. Prompt caching (first, and permanent)

The largest single lever on every model Anthropic measured: several-fold cheaper agent loops at high hit rates, plus lower time to first token. Use an explicit breakpoint on the static system prefix plus automatic caching for the conversation tail; pick the TTL from the gap distribution; hunt silent invalidators; verify with `cache_read_input_tokens`. All of it is in [Prompt caching in depth](lesson:ctx-prompt-caching). Mid-task cache breakers to audit: dynamic content above a breakpoint, changing `thinking`, top-level `effort`, `speed`, structured-output format or task budget mid-task, client-side history edits, and model switches.

### 2. Input hygiene: send what the task needs

| Where input goes | Lever | Skip when |
|---|---|---|
| Large reference document in every prompt | Move it behind a tool or Skill for on-demand retrieval, or keep it cached | Most calls need most of it (a cached document is cheap) |
| Prose restating tool schemas in the system prompt | Delete it; schemas already render | |
| Many or heavy tool schemas (MCP servers grow fast) | Tool search with `defer_loading` | Under roughly 10K schema tokens |
| Full-resolution images and PDFs | Downscale to what the task needs (cost scales with pixel area) | |
| Large tables inlined | Files API plus code execution: compute in the sandbox, return the answer | Nothing to compute |
| Broad data-dump tools | Narrow accessors, `fields`/`limit`/`date_range` parameters | |
| Chained tool calls with throwaway intermediates | Programmatic tool calling (filtering happens in code) | |
| Unbounded user input | `count_tokens` as an ingestion gate; truncate, summarize or route | |
| Prompt text written for older models | Audit it: dated over-prescriptive prompts make newer models over-work | Small, recently audited prompt |

Caveat: a smaller prefix is not automatically a cheaper task. Deferring context can cost discovery turns. Validate.

### 3. Agent-loop hygiene

Relevant only when the profile shows deep loops with bulky accumulating results:

- **Trim tool output at the source** before it accumulates (see [Managing long context](lesson:ctx-long-context)).
- **Context editing is a window tool, not a savings lever**: each clear rewrites the cached conversation; in Anthropic's measurement it cost more than it saved. Use high triggers and `clear_at_least`.
- **Compaction** pays only in sessions long enough to need it (roughly a third off on a long run, nothing on a short one).
- **Subagents** for self-contained bulky steps return one compact result, optionally on a cheaper model; they start a fresh cache prefix.
- **Programmatic tool calling** collapses many round trips into one script run.

### 4. Output hygiene

- **`max_tokens` is a backstop, not a tuning knob.** The model doesn't see it; hitting it truncates mid-thought (`stop_reason: "max_tokens"`), and the retry costs more than the cap saved. Anthropic's coding runs showed tight caps bought proportionally fewer solves at the same cost per solved task. Use generous values for agentic work (64K, streamed) and treat a `max_tokens` stop as a failed attempt.
- **Specify the output shape** (format, length, an example) to shorten visible responses; use effort, not `max_tokens`, to shorten reasoning.
- **Stop sequences as early exits**: a sentinel like `<CANNOT_REVIEW>` ends the response instead of a paragraph explaining why.
- **Structured outputs** remove chatty wrappers and retries from parse failures (see [Structured outputs and JSON](lesson:api-structured-outputs)).

### 5. Batch what nobody is waiting for

50% off every token including cache reads and writes, for evaluation runs, backfills, scheduled jobs. Results within 24 hours (expiry, not SLA); no client-side tool loops inside a request. Details and pipeline design in [Message Batches](lesson:ctx-batches).

### 6. Effort and task budgets: the first tradeoffs

**Effort** (`output_config: {effort: "low" | "medium" | "high" | "xhigh" | "max"}`) scales thinking depth and tool-call thoroughness within one model. Claude Opus 5.5 defaults to `medium`, and thinking can't be disabled on it, so effort is the control over thinking spend (parameters in [Adaptive thinking, effort and task budgets](lesson:api-thinking-effort)).

- **Sweep effort before touching the model.** Same model, byte-identical requests except `effort`, each setting in its own session (a mid-session top-level effort change invalidates the messages cache), on the eval, with repeat trials.
- What Anthropic's runs show: research and knowledge work has nearly flat curves (`medium` matched `high`; `low` cost a third to a half less for a few points); long-horizon coding is a real tradeoff (each step down costs a few points of pass rate for substantially lower cost); hard tasks don't automatically need high effort.
- **Re-run failures at higher effort** when you have a checker: run everything low, re-run only failures higher; in Anthropic's coding runs this matched all-high pass rates for a little over half the cost.
- **Per-message effort** (a system message with `content: []` and `output_config`, beta) varies effort between turns without the cache reset.
- **Task budgets** (`output_config.task_budget`, beta `task-budgets-2026-03-13`, minimum 20,000 tokens) tell the model its token allowance for an agentic loop so it paces itself; unlike `max_tokens`, the model sees it. Set from the loop's p90 usage, then tighten; tighter budgets trade pass rate for cost.
- **Tell the model time matters** and show elapsed time (appended as a new message, never by rewriting `system`) when wall-clock matters.

### 7. Model choice: last, deliberately

| Model (Nov 2026) | Input / output per MTok | Notes |
|---|---|---|
| Claude Fable 5.2 | $8 / $40 | Most capable widely released; thinking always on |
| Claude Opus 5.5 | $4 / $20 | Default flagship; cache reads $0.20 |
| Claude Sonnet 5.5 | $2 / $10 | Cache reads $0.10 |
| Claude Haiku 5.5 | $0.10 / $0.50 (prompts up to 100K) | High-volume, checkable outputs |

(Verify on the pricing page; prices change with releases. Model characteristics are in [The Claude model family](lesson:llm-claude-models).)

- **Check for an upgrade before a step-down.** A workload on an older model is often cheaper on the current one at lower effort; that is still a migration with its own breaking changes.
- **Compare candidates in cost per completed task on your own traffic**, including the larger model at lower effort. Per-token price lists don't predict the ranking: in one Anthropic coding subset, a model with twice the token prices of the tier below, run at `low` effort, matched that lower model at default effort for about 7% more per solved task.
- **Step down one notch at a time**: sweep effort on the current model; if `low` passes, drop one tier, reset effort to that tier's default, re-sweep. Confirm the target accepts the parameters you send.
- **Switch between conversations, not inside one**: caches are model-scoped, and the new model may be unable to read the old one's thinking blocks.
- **The smallest models** fit high-volume work with checkable outputs (classification, extraction with validation), not long agentic loops.

### Multi-model designs: routing, cascades, advisors, orchestrators

| Pattern | How it works | Pays when | Watch out |
|---|---|---|---|
| **Static routing** | Different endpoints/routes use different models (Haiku for tagging, Opus for analysis) | Traffic classes clearly differ in difficulty | Each route needs its own eval |
| **Classifier routing** | A cheap model or rules pick the model per request | Mixed difficulty with a cheap, reliable signal | The router's cost and mistakes count; misroutes on hard cases are expensive |
| **Cascade** | Try cheap first; escalate on failure signal (validator, low confidence) | A trustworthy automatic failure signal exists | Double latency and cost on escalations; forfeits cache reuse across models |
| **Advisor tool** | Cheaper executor runs the loop and consults a stronger model on hard decisions | Wide capability gap and the executor actually consults | Consult rate is fragile; Anthropic found the flagship pairing landed about on the executor's own effort curve, so sweep effort first |
| **Orchestrator-workers** | Frontier model plans; cheaper workers do bulk subtasks | Many independent pieces, more than one context can hold | For one dependent chain, the coordinator's model alone at lower effort came out ahead in every case Anthropic measured |

Before building any of these, measure the simpler alternative: **the most capable model at lower effort on the same tasks**. One model also means one cache namespace.

:::exam What CCDV-F model-selection and cost items test
- **Order of levers**: caching and input/output hygiene and batching (no quality cost) **before** effort and model downgrades (quality tradeoffs). Distractor: "switch to the smallest model" as the first move.
- **Cost per completed task**, not per token: a cheaper model that needs retries can cost more.
- **Batch** for latency-tolerant work; **synchronous** when a user or a merge waits.
- **Effort** tunes thinking and tool-call depth within a model; lower it for simple, high-volume routes; sweep it on an eval before changing models.
- **`max_tokens` doesn't make the model concise**; it truncates. Shape output in the prompt.
- **Caches are per model**: mid-conversation model switches and routing between models lose cache reuse.
:::

## Latency: where the wait comes from

Four measures name a wait: **time to first token** (TTFT, first token of any kind, thinking included), **time to first visible output** (first text or tool call, after any thinking), **time to finish**, and **output speed** (tokens per second). For a task:

> **task time ≈ calls × TTFT + output tokens ÷ output speed + everything outside the model** (tool execution, network, queues, retries, compaction, your own processing)

So there are five ways to shorten a task: fewer calls, shorter TTFT, fewer output tokens (thinking counts whether or not it is displayed), faster output, less time outside the model.

| Where the wait is | Reach for | Watch out |
|---|---|---|
| Long prompt re-read every call | Prompt caching (TTFT drops with the cached share); trim the prompt | On short prompts the saving can be invisible |
| First request after a quiet spell | Pre-warming (`max_tokens: 0`), 1-hour TTL, keep-alives | All billed; useless under steady traffic |
| Long growing conversation re-uploaded each call | Message threads, on top of caching | Not with compaction, most context editing, batches |
| Many sequential model calls | Prefetch known data, return more per call, move deterministic steps to code, programmatic tool calling | Prefetch can delay first output |
| Slow tools between calls | Run independent read-only tool calls concurrently; timeouts; cache repeated lookups | Tools with side effects or ordering |
| Independent subtasks run serially | Parallel subagents, each with its own model and effort | Costs can rise; concurrent requests don't share a cache |
| Long visible output | Output shape, structured outputs, no commentary between tool calls; then fast mode (paid) | Shorter replies change agent behavior |
| Thinking dominates | Lower effort (per message where turns differ) | Capability trade |
| Silence before the first visible output | **Streaming**, a thinking display (`display: "summarized"` or `"updates"`), status UI | Changes how long it *feels*, not how long it is |
| A few tasks far slower than the rest | Find why first; then limits, hedged requests, retry settings, rate-limit headroom | A hedge doubles cost on hedged tasks |
| Nobody waits | Not a latency problem: batch it | |

### Streaming

Streaming doesn't make generation faster, but it makes the first output visible as soon as it exists, which is what users perceive, and it avoids HTTP timeouts on long outputs (the SDKs require it for very large `max_tokens`). On models that think by default with `display: "omitted"`, a streamed response can still show a long pause; surface a summarized thinking display or progress updates if users watch. Details in [Streaming](lesson:api-streaming).

### Fast mode

Fast mode runs the **same model** at up to 2.5x higher output tokens per second, at premium pricing: on Claude Opus 5.5, `speed: "fast"` as a top-level parameter (no beta) at $8 / $40 per MTok, 2x standard. It speeds output, so it helps long-output tasks; it does little for a wait dominated by TTFT or tools. It has its own rate limit (fall back to standard speed on 429, which is a cold cache because switching speed invalidates it), isn't available with Batches or Priority Tier, and platform availability varies (on Microsoft Foundry it's a separate `-fast` deployment). Report it beside what the no-cost changes achieve, so the paid lever isn't the only option considered.

### Smaller prompts and smaller models

Every uncached input token adds prefill time to TTFT; trimming the prompt and caching the rest both help. A smaller model usually has a lower TTFT floor and higher output speed, but **a faster model is not automatically a faster task**: if it needs more turns or fails more often, the task takes longer. Sweep model and effort together on the eval.

### Parallelism

- **Parallel tool use**: Claude can request several tool calls in one turn; execute independent ones concurrently and return all results in a single user message (see [How tool use works](lesson:tools-fundamentals)).
- **Concurrent subagents** cut wall-clock for independent subtasks at a token cost (see [Multi-agent architecture](lesson:agents-multi-agent)).
- **Fan-out with caching**: send one request, wait for its first streamed token, then fire the rest so they read its cache entry.
- **Throughput jobs**: run independent items concurrently up to your rate limits, or batch them if nobody waits.

## Running an optimization like an engineer

- **One lever per change**, so effects attribute and reverts are clean.
- **Compare within one run**: time the current setup beside the change, interleaved, same tasks, same client. Service speed drifts by the hour; never compare against last week's number.
- **Repeat trials and respect noise**: differences of a task or two, or a few cents, are within noise on single runs. "Can't tell" and "no changes recommended" are valid results.
- **Validate caching changes with a warm cache**: measure from the second request, or the 1.25x writes make a free win look like a regression.
- **Read cost and quality together**: plot score versus cost per task and choose from the Pareto frontier. A change that saves money and loses accuracy is not an optimization.
- **Confirm after cutover** in production usage data, and keep the eval running.

:::key Key takeaways
- Optimize cost and time per **completed task**, per traffic class, with an eval as the quality bar; profile the four usage meters first.
- Free wins first, in order: caching, input hygiene, loop hygiene, output hygiene, batching. Then tradeoffs: effort sweeps and task budgets, then model choice, then multi-model designs.
- `max_tokens` truncates rather than shortens; shape output in the prompt and control reasoning with effort.
- Before routing or cascading, measure the strongest model at lower effort; one model keeps one cache.
- Task time ≈ calls × TTFT + output tokens ÷ speed + time outside the model; pick latency levers by which term dominates.
- Streaming improves perceived latency; caching cuts TTFT; fast mode (Opus 5.5, $8/$40) speeds output for a price; parallel tools and subagents cut wall-clock.
:::

```quiz
[
  {"q": "An agent's monthly bill doubled. It has a 25K-token static system prompt, no cache_control, runs synchronously, and nobody has built an eval yet. What should come first?",
   "options": ["Switch the agent to the smallest model tier", "Add prompt caching and verify cache reads", "Lower effort to low on every request", "Cap max_tokens at 1,000 to limit output"],
   "answer": 1,
   "explain": "Caching is a free win with no quality cost and the largest measured lever. Model and effort changes are tradeoffs that need an eval first, and a tight max_tokens truncates answers rather than saving money per completed task."},
  {"q": "Model A costs half as much per token as model B. On your eval, A solves 60% of tasks and often needs three attempts; B solves 92% in one. Which statement is correct?",
   "options": ["A is cheaper because per-token prices decide cost", "Compare cost per completed task, including retries", "B is always cheaper because it is more capable", "Average the two models' prices to get the real cost"],
   "answer": 1,
   "explain": "Cost is judged per completed task: failed attempts, retries and downstream failure costs count. Neither price nor capability alone decides it."},
  {"q": "Users of a report generator wait about 90 seconds; profiling shows most of the time is the model streaming 6,000 output tokens after a short TTFT. Which lever targets the dominant term?",
   "options": ["Prompt caching of the system prompt", "Tighter output shape, then fast mode", "Message threads for the conversation", "Pre-warming the cache at startup"],
   "answer": 1,
   "explain": "The wait is output tokens divided by output speed. Fewer output tokens (an output shape) and faster output (fast mode, paid) move that term; caching, threads and pre-warming act on TTFT."},
  {"q": "A team plans a cascade that routes each request to Haiku and escalates to Opus when a validator fails. What should they measure before building it?",
   "options": ["Haiku's average latency on easy prompts", "Opus at lower effort on the same tasks", "The number of tools exposed to each model", "Output token counts at the default max_tokens"],
   "answer": 1,
   "explain": "The simpler alternative, the stronger model at lower effort, often matches or beats a cascade, keeps one cache namespace and avoids double latency on escalations."},
  {"q": "To make a support bot's answers shorter and cheaper, a developer cuts max_tokens from 4,000 to 300. What is the likely result?",
   "options": ["Claude writes complete answers within 300 tokens", "Some answers are cut off mid-sentence", "Effort drops automatically to match", "Thinking is disabled to fit the limit"],
   "answer": 1,
   "explain": "The model doesn't see max_tokens; it simply stops when the cap is hit, with stop_reason max_tokens. Shape the output in the prompt and use effort to control reasoning."}
]
```

```flashcards
[
  {"front": "Unit of cost and latency optimization", "back": "Per completed task (including retries and failures), per traffic class, never blended"},
  {"front": "Free-win levers, in order", "back": "Prompt caching, input hygiene, agent-loop hygiene, output hygiene, batching"},
  {"front": "Tradeoff levers, in order", "back": "Effort and task budgets, then model choice, then multi-model designs (advisor, orchestrator, routing)"},
  {"front": "Claude Opus 5.5 default effort", "back": "medium (thinking can't be disabled; effort is the control)"},
  {"front": "Task budget vs max_tokens", "back": "Task budget: advisory token allowance the model sees and paces to (beta, min 20K). max_tokens: hard cut-off the model doesn't see"},
  {"front": "Latency equation", "back": "task time ≈ calls × TTFT + output tokens ÷ output speed + time outside the model"},
  {"front": "Fast mode on Opus 5.5", "back": "speed: fast, up to 2.5x output speed, $8/$40 per MTok, own rate limit, no Batches, switching speed invalidates cache"},
  {"front": "What streaming improves", "back": "Perceived latency (time to first visible output) and avoids HTTP timeouts; not total generation time"},
  {"front": "Before building a model cascade", "back": "Measure the most capable model at lower effort; caches are per model"},
  {"front": "Re-run failures at higher effort", "back": "Run all at low effort, re-run only checker failures higher: matched all-high pass rate for a little over half the cost in Anthropic's runs"}
]
```
