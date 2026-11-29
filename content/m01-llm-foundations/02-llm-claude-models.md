---
id: llm-claude-models
title: "The Claude model family"
minutes: 30
level: beginner
certs: ["CCAO-F:fundamentals", "CCAO-F:products", "CCDV-F:model-selection", "CCAR-P:models-context", "CCAR-P:solution-design"]
summary: "Name every current Claude model with its ID, limits and price, pick the right one for a workload with cost math to back it up, and handle aliases, snapshots, deprecations and retirements without breaking production."
---

Choosing a model is the decision with the largest effect on cost, latency and quality in any Claude system, and it is the one teams most often make by habit. This lesson is the reference map. It covers the tiers, the current versions and their exact IDs, context and output limits, prices, a selection method you can defend in an architecture review, and how models move through their lifecycle until retirement. Values are as of 29 November 2026 from Anthropic's models overview, pricing and deprecation pages. Prices and lineups change, so check the live docs before you commit a budget.

## The tiers

Anthropic ships Claude in **lines** (tiers). Each line trades capability against speed and price:

```mermaid
flowchart LR
  H["Haiku: fastest, cheapest, high volume"] --> S["Sonnet: best balance of speed and intelligence"]
  S --> O["Opus: long-running agentic coding and knowledge work, the default"]
  O --> F["Fable: most capable model open to all customers"]
  F -->|"same model, verified orgs only"| M["Mythos"]
```

| Line | Positioning (Anthropic's wording, paraphrased) | Typical role |
|---|---|---|
| **Fable** | Most capable widely released model, for demanding reasoning and long-horizon agentic work | Hardest problems, after Opus at higher effort has been measured and falls short |
| **Mythos** | The same model as the matching Fable release, offered only to organizations verified through Anthropic programs such as the Cyber Verification Program, with safeguards that depend on the access program | Specialised work (for example security research) that needs the verified-access profile |
| **Opus** | Long-running agentic coding and knowledge work. **Claude Opus 5.5 is the recommended starting point for most workloads.** | Default for agents, coding, analysis |
| **Sonnet** | The best combination of speed and intelligence | Interactive products, everyday coding, high-volume agentic work |
| **Haiku** | High-volume, latency-sensitive tasks such as classification, extraction and routing | Classifiers, routers, sub-agents, bulk pipelines |

:::note The "start with Opus" shift
Older guidance (and older exam prep) said "start with Sonnet, move up if needed." Anthropic's current models overview says: *if you're unsure, start with Claude Opus 5.5 for most workloads; use Claude Fable 5.2 for demanding reasoning and long-horizon agentic work, or when your evals on Opus 5.5 at higher effort still fall short.* Opus 5.5 costs less than Opus 5 did, and lowering effort on a strong model often beats a weaker model at high effort.
:::

## Current models at a glance

The four models Anthropic presents as the "latest" lineup:

| | Claude Fable 5.2 | Claude Opus 5.5 | Claude Sonnet 5.5 | Claude Haiku 5.5 |
|---|---|---|---|---|
| Claude API ID | `claude-fable-5-2` | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` |
| Input / output price (per MTok) | $8 / $40 | $4 / $20 | $2 / $10 | $0.10 / $0.50 (prompts up to 100K tokens); $0.50 / $2.50 above |
| Cache read price | $0.20 (0.025x) | $0.20 (0.05x) | $0.10 (0.05x) | $0.01 (0.1x), $0.05 above 100K |
| Batch (50% off) | $4 / $20 | $2 / $10 | $1 / $5 | $0.05 / $0.25 (up to 100K) |
| Context window | 1M | 1M | 1M | 1M |
| Max output (sync) | 128K | 128K | 128K | 128K |
| Thinking | Adaptive, always on | Adaptive, always on | Adaptive (on by default) | Adaptive (on by default) |
| Default effort | `high` | `medium` | `high` | `medium` |
| Comparative latency | Moderate | Moderate | Fast | Fastest |
| Reliable knowledge cutoff | Jun 2026 | Jun 2026 | Jun 2026 | Jun 2026 |
| Retirement (Anthropic platforms) | Not sooner than 9 Nov 2027 | Not sooner than 22 Sep 2027 | Not sooner than 28 Sep 2027 | Not sooner than 7 Oct 2027 |

Prompt cache **writes** cost 1.25x base input for the 5-minute TTL and 2x for the 1-hour TTL on every model. Cache **reads** are 0.1x on most models, but cheaper on the newest: 0.05x on Opus 5.5 and Sonnet 5.5, 0.025x on Fable 5.2/5.1. The full mechanics are in [prompt caching in depth](lesson:ctx-prompt-caching).

### Other models you will still encounter

| Model | ID | Context / max output | Price in / out | Status (29 Nov 2026) |
|---|---|---|---|---|
| Claude Mythos 5.2 | `claude-mythos-5-2` | 1M / 128K | $8 / $40 | Active, verified orgs only |
| Claude Fable 5.1 / Mythos 5.1 | `claude-fable-5-1` / `claude-mythos-5-1` | 1M / 128K | $10 / $50 | Active (prefer 5.2 for new work) |
| Claude Fable 5 / Mythos 5 | `claude-fable-5` / `claude-mythos-5` | 1M / 128K | $10 / $50 | Active |
| Claude Opus 5 | `claude-opus-5` | 1M / 128K | $5 / $25 | Active |
| Claude Opus 4.8 / 4.7 / 4.6 | `claude-opus-4-8` / `-4-7` / `-4-6` | 1M / 128K | $5 / $25 | Active |
| Claude Sonnet 5 | `claude-sonnet-5` | 1M / 128K | $2 / $10 | Active |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | 1M / 128K | $3 / $15 | Active |
| Claude Haiku 4.5 | `claude-haiku-4-5` → `claude-haiku-4-5-20251001` | 200K / 64K | $1 / $5 | Active (no effort parameter; manual `budget_tokens` thinking) |
| Claude Opus 4.5 | `claude-opus-4-5-20251101` | 200K / 64K | $5 / $25 | **Deprecated** 23 Nov 2026, retires 22 Jan 2027 → `claude-opus-5-5` |
| Claude Sonnet 4.5 | `claude-sonnet-4-5-20250929` | 200K / 64K | $3 / $15 | **Deprecated**, retires **30 Nov 2026** → `claude-sonnet-5-5` |

:::warning Facts that are easy to get wrong
- **Fable/Mythos 5.2 cost less than 5.1** ($8/$40 vs $10/$50). Opus 5.5 costs less than Opus 5 ($4/$20 vs $5/$25). Newer isn't always pricier.
- **Haiku 5.5 is priced by prompt length.** A request whose total prompt (including cache reads and writes) exceeds 100,000 tokens pays the higher rate for the whole request.
- **Mythos is not a separate, stronger model.** Each Mythos release is the same model as the matching Fable release, with restricted access.
- **Every current model has a 1M window at standard pricing**, with no long-context premium (Haiku 5.5's 100K tier is the exception to "flat").
:::

## Model IDs, aliases and snapshots

How IDs work has changed, and it matters for reproducibility:

- **From the 4.6 generation on, IDs are dateless and every ID is a pinned snapshot.** `claude-opus-5-5` will always refer to the same model weights. There is no hidden upgrade behind it. To get a newer model, change the ID.
- **Before 4.6, models had dated IDs** (for example `claude-haiku-4-5-20251001`) plus a convenience **alias** without the date (`claude-haiku-4-5`) that resolves to the dated snapshot.
- **Never construct IDs.** `claude-opus-5-5-20260401` doesn't exist and returns an error. Copy IDs from the docs or discover them through the Models API.
- **Platform IDs differ.** On Amazon Bedrock IDs carry an `anthropic.` prefix (for example `anthropic.claude-opus-5-5`, or `global.anthropic.claude-fable-5-2` for Fable 5.2). Google Cloud, Microsoft Foundry and Claude Platform on AWS use the Claude API IDs. Partner-operated platforms set their own lifecycle dates. Platforms are covered in [deployment platforms](lesson:arch-platforms).

:::exam Pinned IDs and migrations
Know that current Claude IDs are pinned snapshots, so moving to a new model is an explicit, testable change, never a silent alias drift. Typical distractor: "use the alias so you automatically get improvements." For current-generation models there is no floating alias, and in regulated or eval-gated systems you want explicit pins anyway.
:::

## Choosing a model

Choose with criteria and measurement, not brand loyalty.

### Step 1: define what "good enough" means

Write success criteria first: accuracy target, latency (time to first token and total), cost per *completed task*, volume, and failure cost (see [success criteria and eval design](lesson:evals-success-criteria)).

### Step 2: start from the default, then move along two axes

```mermaid
flowchart TB
  A["Start: Claude Opus 5.5 at default effort, medium"] --> B{"Meets quality bar on evals?"}
  B -- "No, quality short" --> C["Raise effort to high or xhigh"]
  C --> D{"Still short?"}
  D -- yes --> E["Try Claude Fable 5.2 at high"]
  D -- no --> K["Ship with measured setting"]
  B -- "Yes, but too slow or expensive" --> F["Lower effort to low"]
  F --> G{"Still meets bar?"}
  G -- yes --> K
  G -- no --> H["Try Sonnet 5.5, or Haiku 5.5 for simple high-volume routes"]
  H --> K
```

Effort (thinking depth within one model) and model choice (which model) are separate controls. Effort is conceptually covered in [thinking, effort and speed](lesson:llm-thinking-effort). Anthropic's cost guidance is explicit: before building a multi-model cascade, measure the simpler alternative, which is the most capable model at lower effort. Lower effort on the newest models often matches or beats older models at high effort. One model also means one cache namespace (caches are model-scoped), and you only have one set of behaviors to evaluate.

### Step 3: heuristics by workload

| Workload | Good starting point | Why |
|---|---|---|
| Long-running coding agent, multi-hour migrations | Opus 5.5 (medium to high), Fable 5.2 when evals justify it | Strongest sustained agentic work; Fable for the hardest |
| Code review, complex analysis, financial modelling | Opus 5.5 | Anthropic reports fewer wrong figures and citations |
| Customer-facing chat with tools | Sonnet 5.5 (low to medium effort) or Opus 5.5 at low | Latency matters; measure both |
| Classification, routing, extraction at scale | Haiku 5.5 (low to medium) | $0.10/$0.50, fastest; built for this |
| Sub-agents that read a lot and summarise | Haiku 5.5 or Sonnet 5.5 | Cheap reading; the lead model keeps the judgment |
| LLM-as-judge in evals | Same or stronger tier than the system under test | Judges need to be at least as capable as what they grade |
| Batch backfills (not latency sensitive) | Any model via Message Batches at 50% off | See [Message Batches](lesson:ctx-batches) |

### Step 4: do the cost math per completed task

Per-request cost = input tokens × input price + output tokens × output price (thinking tokens bill as output).

Example: a support-ticket triage call with a 6,000-token prompt (instructions plus ticket) and 800 output tokens including thinking.

| Model | Input cost | Output cost | Per call | Per 1M tickets |
|---|---|---|---|---|
| Haiku 5.5 | 6,000 × $0.10/1M = $0.0006 | 800 × $0.50/1M = $0.0004 | $0.0010 | $1,000 |
| Sonnet 5.5 | 6,000 × $2/1M = $0.012 | 800 × $10/1M = $0.008 | $0.020 | $20,000 |
| Opus 5.5 | 6,000 × $4/1M = $0.024 | 800 × $20/1M = $0.016 | $0.040 | $40,000 |

If 5,000 of those 6,000 input tokens are a stable cached system prompt, Opus 5.5's input cost drops to 1,000 × $4/1M + 5,000 × $0.20/1M = $0.005, and the per-call total falls to about $0.021. Caching often shifts the comparison more than switching models does.

Then add the quality side. If Haiku misroutes 4% of tickets and each misroute costs a human five minutes, that can outweigh the savings. "Cost per completed task" includes retries, extra turns and human cleanup.

```python title="cost_estimate.py"
PRICES = {  # USD per million tokens (input, output), 29 Nov 2026 - verify on the pricing page
    "claude-haiku-5-5": (0.10, 0.50),   # prompts <= 100K tokens
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-opus-5-5": (4.00, 20.00),
    "claude-fable-5-2": (8.00, 40.00),
}

def cost(model: str, input_tokens: int, output_tokens: int) -> float:
    pin, pout = PRICES[model]
    return input_tokens / 1e6 * pin + output_tokens / 1e6 * pout

for m in PRICES:
    print(f"{m:20s} ${cost(m, 6_000, 800):.4f} per call")
```

:::exam Model selection logic
Scenario questions often pair a cheap, high-volume task (classify 10M documents overnight) with options like "use the most capable model for accuracy", "use Haiku via the Batch API", or "fine-tune". The expected answer weighs volume, latency tolerance and task difficulty: simple and non-urgent points to a small model plus batch. For a hard, high-stakes agentic task, the expected answer is a capable model with effort tuning, not the cheapest one. Watch for the over-engineering distractor of a multi-model cascade when a single model at lower effort hasn't been measured.
:::

## Lifecycle: active, legacy, deprecated, retired

Anthropic retires older models to free capacity. Its lifecycle terms:

```mermaid
stateDiagram-v2
  [*] --> Active
  Active --> Legacy: no further updates
  Active --> Deprecated: replacement named, retirement date set
  Legacy --> Deprecated
  Deprecated --> Retired: requests fail (404 not_found_error on the Claude API)
  Retired --> [*]
```

- **Active:** fully supported and recommended.
- **Legacy:** no longer receives updates; may be deprecated later.
- **Deprecated:** still works but isn't recommended. Anthropic names a replacement and sets a retirement date. Deprecated models may be less reliable than active ones.
- **Retired:** no longer available. On the Claude API, requests return a **404 `not_found_error`**.

Commitments and mechanics:

- Anthropic gives **at least 60 days' notice** before retiring a publicly released model, by email to customers with active deployments and in the docs.
- The published dates apply to **Anthropic-operated platforms**: the Claude API, Claude Platform on AWS, Claude Models on Google Cloud (Anthropic managed) and Microsoft Foundry. **Amazon Bedrock and Google-managed Vertex set their own schedules.** A model retired on the Claude API can still be available on Bedrock, and the reverse can happen too.
- New models list a "not sooner than" retirement date at launch (for example Opus 5.5: not sooner than 22 September 2027), which you can use for planning.
- To find stragglers, export usage from the Console Usage page (broken down by API key and model).
- Anthropic has committed to preserving the weights of retired models long-term and lists model welfare among the downsides of deprecation.

Recent history worth knowing: Claude Sonnet 4 and Opus 4 retired 15 June 2026; Opus 4.1 retired 5 August 2026; Sonnet 4.5 retires 30 November 2026 (replacement `claude-sonnet-5-5`); Opus 4.5 was deprecated 23 November 2026 and retires 22 January 2027 (replacement `claude-opus-5-5`).

:::tip Migration is more than an ID swap
Moving to a new model changes the tokenizer (sometimes), the defaults (Opus 5.5 defaults to `medium` effort where Opus 5 defaulted to `high`), accepted parameters (forced `tool_choice` and disabled thinking return 400s on Opus 5.5 and Sonnet 5.5), and behavior that prompts were tuned for. Treat every migration as a project with an eval gate. The playbook is in [lifecycle: migrations, rollout and operations](lesson:arch-lifecycle).
:::

## Capability discovery with the Models API (concept)

Hard-coding a table like the ones above into an application goes stale. The **Models API** (`GET /v1/models`, `GET /v1/models/{id}`) returns, for every model your key can access:

- `id`, `display_name`, `created_at`
- `max_input_tokens` (the context window) and `max_tokens` (the output cap)
- a `line` field naming the model line (for example `opus`), which is better than parsing IDs
- a `capabilities` tree with `supported: true/false` leaves: image input, structured outputs, thinking types (adaptive, disabled, between_tools), effort levels, context management features, server tools

Use it for model pickers, feature gating ("does this model accept `effort: max`?") and startup checks that fail fast when a configured model is retired or lacks a feature. Request and response details are in [Models API, token counting and pricing math](lesson:api-models-tokens).

## Model identity in your own app

Claude only knows which model it is if you tell it. If your product shows "Powered by Claude Opus 5.5" or asks Claude to pick a model for sub-tasks, say so in the system prompt. Anthropic's suggested form is: *"The assistant is Claude, created by Anthropic. The current model is Claude Opus 5.5."* Include exact model strings when the model writes code that calls the API.

:::key Key takeaways
- Lines: Haiku (fast and cheap), Sonnet (balance), Opus (the default for agentic and knowledge work), Fable (most capable for everyone), Mythos (same model as Fable, verified organizations only).
- Current IDs and prices per MTok: `claude-fable-5-2` $8/$40, `claude-opus-5-5` $4/$20, `claude-sonnet-5-5` $2/$10, `claude-haiku-5-5` $0.10/$0.50 (≤100K-token prompts). All have 1M context and 128K max output.
- From the 4.6 generation on, IDs are dateless pinned snapshots. Never construct an ID; copy it or discover it with the Models API.
- Choose by measuring: start with Opus 5.5, tune effort first, then change models. Compare cost per completed task, including caching and failure costs.
- Lifecycle: Active, Legacy, Deprecated, Retired. At least 60 days' notice; retired models return 404 on the Claude API; Bedrock and Vertex keep their own schedules.
- A migration changes defaults, accepted parameters and sometimes tokenization. Gate it with evals.
:::

```quiz
[
  {"q": "A team needs to classify 20 million short support emails overnight into 12 categories. Latency per item doesn't matter. Which approach best fits Anthropic's guidance?",
   "options": ["Claude Fable 5.2 synchronously, since accuracy on every email matters most", "Claude Haiku 5.5 via Message Batches, validated on an eval sample first", "A Haiku, then Sonnet, then Opus cascade designed before any measurement", "Claude Opus 5.5 at max effort to keep misclassifications near zero"],
   "answer": 1,
   "explain": "Simple, high-volume, latency-tolerant work points to a small fast model plus the 50% batch discount, checked on an eval sample. The cascade adds complexity before anyone has measured whether one model is enough."},
  {"q": "What happens when your application sends a request to a model that has been retired on the Claude API?",
   "options": ["It is routed silently to the named replacement model", "It succeeds but returns a deprecation warning header", "It fails with a 404 not_found_error", "It is served at reduced rate limits for 60 more days"],
   "answer": 2,
   "explain": "Retired models are unavailable and the Messages API returns 404 not_found_error. The 60 days is the minimum notice before retirement, not a grace period after it."},
  {"q": "Which statement about the ID claude-opus-5-5 is correct?",
   "options": ["It is an alias that moves to newer Opus snapshots automatically", "It is a pinned snapshot; a newer model needs a new ID", "Production use requires appending a date suffix such as -20260922", "It is the Bedrock form; the Claude API uses a dated variant"],
   "answer": 1,
   "explain": "From the 4.6 generation on, dateless IDs are pinned snapshots. A made-up date suffix produces an invalid ID, and Bedrock is the platform that uses an anthropic. prefix."},
  {"q": "Per million input tokens, which of these models is cheapest?",
   "options": ["Claude Opus 5 at $5", "Claude Opus 5.5 at $4", "Claude Fable 5.1 at $8", "Claude Fable 5.2 at $10"],
   "answer": 1,
   "explain": "Opus 5.5 is $4/$20, Opus 5 is $5/$25, Fable 5.2 is $8/$40 and Fable 5.1 is $10/$50. The distractors swap the Fable prices."},
  {"q": "Before building a Haiku-then-Sonnet-then-Opus cascade to cut costs, what does Anthropic recommend measuring first?",
   "options": ["Whether fine-tuning Haiku on your labels would beat the cascade", "The most capable model at a lower effort level on the same tasks", "Whether a larger max_tokens reduces the retry rate on hard inputs", "The cost of running every request on all three models in parallel"],
   "answer": 1,
   "explain": "Lower effort on the newest models often matches older or smaller models at higher effort. A single model also keeps one cache namespace and one set of behaviors to evaluate."},
  {"q": "Claude Haiku 5.5 receives a request whose prompt is 140,000 tokens, of which 120,000 are cache reads. How is it priced?",
   "options": ["Only the 20,000 uncached tokens count toward the threshold, so standard rates apply", "The whole request is billed at the over-100K rates, cache reads included", "Requests over 100K tokens are rejected on Haiku 5.5 with a 400 error", "Uncached tokens pay the higher rate while cache reads stay at $0.01"],
   "answer": 1,
   "explain": "Prompt length counts all input tokens, including cache reads and writes. Over 100K, the whole request pays the higher tier ($0.50/$2.50, cache reads $0.05)."}
]
```

```flashcards
[
  {"front": "Default model when unsure (Anthropic guidance, Nov 2026)", "back": "Claude Opus 5.5 (`claude-opus-5-5`). Move to Fable 5.2 when evals at higher effort still fall short."},
  {"front": "Claude Opus 5.5 price and default effort", "back": "$4 input / $20 output per MTok; cache reads $0.20 (0.05x); default effort medium."},
  {"front": "Claude Fable 5.2 price", "back": "$8 / $40 per MTok (cheaper than Fable 5.1 at $10/$50); cache reads $0.20 (0.025x)."},
  {"front": "Claude Sonnet 5.5 price", "back": "$2 / $10 per MTok; cache reads $0.10 (0.05x); default effort high."},
  {"front": "Claude Haiku 5.5 price", "back": "$0.10 / $0.50 per MTok for prompts up to 100K tokens; $0.50 / $2.50 above that."},
  {"front": "What is Mythos?", "back": "The same model as the matching Fable release, available only to organizations verified through programs such as the Cyber Verification Program."},
  {"front": "Model lifecycle stages", "back": "Active, Legacy (no more updates), Deprecated (replacement and retirement date named), Retired (requests fail with 404)."},
  {"front": "Minimum retirement notice", "back": "At least 60 days for publicly released models, on Anthropic-operated platforms. Bedrock and Vertex set their own schedules."},
  {"front": "Cache write and read multipliers", "back": "Writes: 1.25x (5-minute TTL), 2x (1-hour TTL). Reads: 0.1x on most models, 0.05x on Opus 5.5 and Sonnet 5.5, 0.025x on Fable 5.2 and 5.1."},
  {"front": "Models API fields for capability discovery", "back": "max_input_tokens (context), max_tokens (output cap), line, and a capabilities tree with supported flags."}
]
```
