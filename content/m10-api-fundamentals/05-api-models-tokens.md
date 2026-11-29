---
id: api-models-tokens
title: "Models API, token counting and pricing math"
minutes: 35
level: intermediate
certs: ["CCDV-F:model-selection", "CCDV-F:apps-integration", "CCAR-P:models-context", "CCAR-P:governance"]
summary: "Discover model capabilities at runtime with GET /v1/models, count tokens exactly before sending, compute per-request and per-task cost including caching and premiums, and measure real spend with the usage and cost analytics API."
---

Model choice, prompt size and caching strategy are cost decisions, and cost decisions need numbers. Hardcoded context windows go stale, `tiktoken` estimates are wrong for Claude, and "it costs about a cent" is not a capacity plan. This lesson gives you the three instruments: the **Models API** for live capability discovery, the **token counting endpoint** for exact pre-flight counts, and **pricing arithmetic** (including caching, batch and premium modifiers), plus the organization-level APIs that report what you actually spent. Choosing *which* model to use conceptually is covered in [Claude models](lesson:llm-claude-models); here we do the engineering.

## The Models API: capabilities at runtime

Two endpoints, no beta header: `GET /v1/models` (list, paginated with `after_id` / `before_id`, returning `has_more`, `first_id`, `last_id`) and `GET /v1/models/{model_id}`. Each model object carries:

| Field | Meaning |
|---|---|
| `id` | The model ID to send, e.g. `claude-opus-5-5` |
| `display_name` | Human name, e.g. "Claude Opus 5.5" |
| `created_at` | Release timestamp |
| `max_input_tokens` | The context window (there is no `context_window` field) |
| `max_tokens` | Maximum output tokens |
| `capabilities` | A nested tree with `supported: true/false` at every leaf: image input, structured outputs, thinking types, effort levels, context management strategies, server tools, and more |

The list only returns models **your organization can use**, which makes it the right tool for "why does this model 404?" and for runtime selection. The Models API is available on the Claude API and Claude Platform on AWS, not on Bedrock, Vertex AI or Foundry.

```python title="models_discovery.py"
import anthropic

client = anthropic.Anthropic()

m = client.models.retrieve("claude-opus-5-5")
print(m.display_name, m.max_input_tokens, m.max_tokens)

caps = m.capabilities                     # a plain dict: use bracket access
print(caps["image_input"]["supported"])
print(caps["thinking"]["types"]["adaptive"]["supported"])
print(caps["effort"]["max"]["supported"])
print(caps["server_tools"]["web_search"]["supported"])

# Iterate the page object directly: it auto-paginates. Do not use .data (first page only).
long_ctx_vision = [
    x.id for x in client.models.list()
    if x.capabilities["image_input"]["supported"] and x.max_input_tokens >= 1_000_000
]
```

```typescript title="models_discovery.ts"
import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic();

const m = await client.models.retrieve("claude-opus-5-5");
console.log(m.display_name, m.max_input_tokens, m.max_tokens);

for await (const model of client.models.list()) {      // auto-paginates
  const caps = model.capabilities as any;
  if (caps.structured_outputs?.supported) console.log(model.id);
}
```

Uses that pay off: validating configuration at deploy time (fail fast if a configured model is unavailable to this workspace), gating features per model (do not send `effort: "max"` where the capability leaf says unsupported), choosing fallback targets (`allowed_fallback_models` appears on a model's entry when a `server-side-fallback-*` beta header is sent), and keeping dashboards honest about context limits.

### Models in one table

Prices are first-party Claude API list prices per million tokens (MTok); partner platforms price separately. Treat this as a snapshot and query the Models API and pricing page for live data.

| Model | ID | Context / max output | Input | Output | Cache read | Notes |
|---|---|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | 1M / 128K | $8 | $40 | $0.20 | Most capable widely released; thinking always on |
| Claude Opus 5.5 | `claude-opus-5-5` | 1M / 128K | $4 | $20 | $0.20 | Default; effort default `medium` |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | 1M / 128K | $2 | $10 | $0.10 | Speed and capability for everyday work |
| Claude Haiku 5.5 | `claude-haiku-5-5` | 1M / 128K | $0.10 | $0.50 | | Prompts up to 100K tokens; $0.50 / $2.50 above |
| Claude Haiku 4.5 | `claude-haiku-4-5` | 200K / 64K | $1 | $5 | $0.10 | Previous generation, still served |

Mythos models (verified organizations only) mirror Fable pricing. Use exact IDs; never append date suffixes.

## Token counting

`POST /v1/messages/count_tokens` takes the same shape as a Messages request (model, system, messages, tools, images, PDFs, thinking config) and returns `{"input_tokens": N}`. It is free to use, rate-limited separately by RPM, and should be your only source of truth for Claude token counts.

```python title="count_tokens.py"
count = client.messages.count_tokens(
    model="claude-opus-5-5",                     # counts are model-specific
    system=SYSTEM_BLOCKS,
    tools=TOOLS,
    messages=[{"role": "user", "content": open("contract.md").read()}],
)
print(count.input_tokens)
```

```typescript title="count_tokens.ts"
const count = await client.messages.countTokens({
  model: "claude-opus-5-5",
  system: SYSTEM_BLOCKS,
  tools: TOOLS,
  messages: [{ role: "user", content: contractText }],
});
console.log(count.input_tokens);
```

```bash title="CLI one-liner"
ant messages count-tokens --model claude-opus-5-5 \
  --message '{role: user, content: "@./CLAUDE.md"}' --transform input_tokens -r
```

What to know:

- **Do not use `tiktoken`** or any OpenAI tokenizer. It undercounts Claude tokens by roughly 15 to 20 percent on prose and far more on code and non-English text.
- **Tokenizers differ across generations.** The tokenizer introduced with Opus 4.7 (used by Opus 4.8, Opus 5/5.5 and Fable) produces about 1.0x to 1.35x the tokens of the Opus 4.6-era tokenizer; Sonnet 5/5.5 and Haiku 5.5 count about 30% more than Sonnet 4.6 / Haiku 4.5. When migrating, **re-baseline** prompts, budgets and cost models with `count_tokens` on the new model.
- **Tools, images and documents count.** Tool definitions are often the largest hidden input; images cost about `ceil(w/28) x ceil(h/28)` visual tokens after resizing; PDF pages cost text tokens plus up to 1,568 image tokens per page.
- The count is an estimate that can differ slightly from billed usage, and the API adds a small system-prompt overhead when you use tools.
- The endpoint runs the same validation as Messages: on Opus 5.5 a forced `tool_choice` returns the same 400; a history whose thinking blocks fail the preserved-thinking check returns the same 400. It does not work with message threads.
- Diffing two prompt versions: count each and subtract; the endpoint is stateless.

Common uses: pre-flight checks against `max_input_tokens`, routing (send oversized inputs to a chunking path), budgeting batch jobs, and measuring the token cost of a CLAUDE.md or tool-schema change in CI.

## Pricing math

### The billing components

For one request:

```text
cost = uncached_input  x input_price
     + cache_writes_5m x input_price x 1.25
     + cache_writes_1h x input_price x 2.0
     + cache_reads     x cache_read_price
     + output_tokens   x output_price          (thinking tokens are output tokens)
     + server tool fees (web search $10 per 1,000 searches; code execution hours)
```

Read the components from `usage`: `input_tokens` (uncached, after the last breakpoint), `cache_creation_input_tokens` (split by TTL in `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens`), `cache_read_input_tokens`, `output_tokens` (with `output_tokens_details.thinking_tokens` where present), and `server_tool_use.web_search_requests`.

**Cache read multipliers vary by model**: 0.1x base input on most models, 0.05x on Opus 5.5 and Sonnet 5.5, 0.025x on Fable 5.1/5.2 and Mythos 5.1/5.2. Deeper read discounts make cache *misses* relatively more expensive, which raises the value of append-only histories and stable prefixes ([prompt caching](lesson:ctx-prompt-caching)).

**Modifiers:**

| Modifier | Effect |
|---|---|
| Message Batches | 50% off input and output ([batches](lesson:ctx-batches)) |
| Fast mode (`speed: "fast"`) | Opus 5.5 at $8 / $40 (2x); Fable 5.2 at $16 / $80 |
| `inference_geo: "us"` | 1.1x on Claude 4.6 and later models |
| Haiku 5.5 over 100K prompt tokens | $0.50 / $2.50 instead of $0.10 / $0.50 |
| Web search | $10 per 1,000 searches plus result tokens as input |
| Web fetch | No fee beyond tokens |
| Code execution | 1,550 free hours per org per month, then $0.05 per container-hour; free in requests that include web search/fetch `_20260209` or later |
| Refusals | A mid-stream decline bills at normal rates; fallback attempts bill at the fallback model's rates |

### Worked example: a cached support assistant on Opus 5.5

A support assistant sends a 50,000-token stable prefix (system prompt, policies, tool schemas) with a cache breakpoint, plus about 2,000 new tokens per turn, and produces about 900 output tokens per turn (thinking included).

| Line | Tokens | Rate | Cost |
|---|---|---|---|
| First request: cache write (5m) | 50,000 | $4 x 1.25 = $5/MTok | $0.2500 |
| First request: new input | 2,000 | $4/MTok | $0.0080 |
| First request: output | 900 | $20/MTok | $0.0180 |
| **Later request: cache read** | 50,000 | $0.20/MTok | $0.0100 |
| Later request: new input | 2,000 | $4/MTok | $0.0080 |
| Later request: output | 900 | $20/MTok | $0.0180 |

Without caching, every request would pay 52,000 x $4/MTok = $0.208 for input alone. With caching, steady-state input costs $0.018: an order-of-magnitude difference that also frees ITPM headroom, because cache reads do not count toward input rate limits. Note that output dominates the cached request; that is why [effort](lesson:api-thinking-effort) and output-length control are the next levers.

### Cost per completed task, not per request

An agent that finishes in 6 turns at $0.05 each beats one that needs 15 turns at $0.03. Compare models and settings on **cost per successfully completed task**, measured on an eval set, including retries and failures. In Anthropic's guidance, the most capable model at lower effort frequently matches a cheaper model at higher effort with fewer turns, and keeps one cache namespace. The full lever ordering (caching, input hygiene, output hygiene, batch, effort, model choice, routing) is in [cost and latency engineering](lesson:ctx-cost-latency).

## Priority Tier (legacy)

Priority Tier gave committed capacity with prioritized processing (targeting 99.5% uptime) via `service_tier: "auto"` (use priority when available, the default) or `"standard_only"`, reported in `usage.service_tier`. It is now **legacy**: commitments are no longer sold, existing contracts run to their end date, and it is **not supported** on Opus 5.5, Opus 5, Sonnet 5.5, Sonnet 5, Haiku 5.5, Fable 5.1/5.2 or the Mythos models. Priority usage draws down commitments with cache reads at 0.1, 5-minute writes at 1.25 and 1-hour writes at 2.0 tokens per token. Details of the parameter: [advanced controls](lesson:api-advanced-controls).

## Measuring real spend: usage and cost analytics, Admin API

`usage` on each response is the per-request truth; aggregate it in your own logs (by route, tenant, feature). For organization-wide numbers, use the **Usage and Cost Analytics API** (beta, header `analytics-usage-cost-2026-08-24`):

- `GET /v1/organizations/analytics/usage`: token and request counts.
- `GET /v1/organizations/analytics/cost`: USD amounts (decimal strings in cents; `amount` after discounts, `list_amount` at list price).
- Group by up to five dimensions (`model`, `workspace_id`, `api_key_id`, `service_tier`, `product`, ...); `/cost` can also split by `cost_type` and `token_type` to show the cache split in dollars.
- Constraints: `starting_at` on or after 2026-01-01 and within the last 365 days, at most 31 days per request, optional `time_bucket_width` of `1m`, `1h` or `1d`; data typically lands within 4 hours (up to 24). An empty `data` with `data_refreshed_at: null` means "not landed yet", not zero spend.

```bash title="Daily cost by model for one week"
curl --globoff "https://api.anthropic.com/v1/organizations/analytics/cost?starting_at=2026-11-20T00:00:00Z&ending_at=2026-11-27T00:00:00Z&time_bucket_width=1d&group_by[]=model&group_by[]=token_type" \
  -H "x-api-key: $ANTHROPIC_ADMIN_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "anthropic-beta: analytics-usage-cost-2026-08-24"
```

These endpoints require an **admin credential**: an Admin API key (`sk-ant-admin...`) or an `org:admin` OAuth token for Console organizations (Claude Enterprise organizations use a scoped `read:analytics` key). The older `usage_report/messages` and `cost_report` endpoints are legacy, raw-HTTP only, and still useful for dates before 2026.

**Admin API overview.** The Admin API (`/v1/organizations/*`, beta, in all seven SDKs under `client.beta.organization` and in `ant beta:organization`) manages the organization itself: members and invites, workspaces and workspace members, API keys (list, rename, deactivate), rate-limit reports, service accounts and federation rules for WIF, CMEK keys, and spend limits. Admin credentials do not work on the Messages API and regular keys do not work on the Admin API; keep privileged work on a dedicated profile. Governance design (RBAC, spend limits, audit) is in [governance](lesson:sec-governance).

:::exam What the exams probe here
CCDV-F model-selection items test that you discover capabilities via the Models API (`max_input_tokens`, `max_tokens`, `capabilities`) rather than hardcoding, count tokens with `count_tokens` on the target model (never `tiktoken`), and reason about cost with caching and batch discounts. Expect distractors like "use tiktoken for a quick estimate", "context window is in the `context_window` field", "cache reads count toward ITPM", or "choose the cheapest model per request" when cost per completed task is the right metric.
:::

:::key Key takeaways
- `GET /v1/models` returns only models you can use, with `max_input_tokens`, `max_tokens` and a `capabilities` tree; iterate the list to auto-paginate.
- `POST /v1/messages/count_tokens` is the only correct Claude token count; it is model-specific, free, and runs the same validation as Messages.
- Re-baseline token counts when changing model generations; tokenizers differ by up to about 35%.
- Cost = uncached input + cache writes (1.25x / 2x) + cache reads (0.025x to 0.1x by model) + output (including thinking) + tool fees, with batch, fast mode and geo modifiers.
- Optimize cost per completed task, not cost per request.
- Org-wide spend: Usage and Cost Analytics API with an admin credential; per-request truth: `response.usage`.
:::

```quiz
[
  {"q": "A service hardcodes a 200K context window for routing decisions. After switching to claude-opus-5-5, large documents are needlessly chunked. What is the robust fix?", "options": ["Hardcode 1,000,000 tokens in the routing config", "Read max_input_tokens from the Models API at startup", "Read a context_window field from each Messages response", "Call count_tokens once to discover the model's window"], "answer": 1, "explain": "The Models API exposes `max_input_tokens` (the context window) per model, so configuration stays correct across model changes. There is no `context_window` field, and count_tokens measures input, not limits."},
  {"q": "A team estimates prompt sizes with tiktoken and keeps hitting 'prompt is too long' errors near the limit. Why?", "options": ["tiktoken overcounts Claude tokens, so limits look closer", "tiktoken is another tokenizer and undercounts Claude tokens", "The API measures prompt length in characters, not tokens", "The errors come from max_tokens, not from input length"], "answer": 1, "explain": "tiktoken is OpenAI's tokenizer and undercounts Claude tokens. Use `messages.count_tokens` with the target model."},
  {"q": "On claude-opus-5-5 ($4 input, $0.20 cache read per MTok), a request reads a 100,000-token cached prefix and sends 1,000 uncached tokens. What is the input cost?", "options": ["$0.404", "$0.024", "$0.020", "$0.004"], "answer": 1, "explain": "100,000 x $0.20/MTok = $0.020 plus 1,000 x $4/MTok = $0.004, total $0.024. Without caching it would be 101,000 x $4/MTok = $0.404."},
  {"q": "Migrating a workload from claude-sonnet-4-6 to claude-sonnet-5-5, what should you do with token budgets and cost forecasts?", "options": ["Keep them unchanged, since a token is a token", "Re-baseline with count_tokens: it counts ~30% more", "Halve them, since newer models are more efficient", "Convert them with a fixed 4-characters-per-token rule"], "answer": 1, "explain": "Tokenizers change across generations; Sonnet 5.x counts roughly 30% more tokens for the same text than Sonnet 4.6. Measure, do not assume."},
  {"q": "A finance team wants last month's spend by model and workspace, in dollars. Which API and credential?", "options": ["Messages API usage fields with a workspace API key", "analytics/cost endpoint with an admin credential", "GET /v1/models with any key and a billing filter", "count_tokens replayed over every historical prompt"], "answer": 1, "explain": "The Usage and Cost Analytics API reports organization spend grouped by dimensions; it requires an admin credential (or a scoped analytics key for Claude Enterprise)."}
]
```

```flashcards
[
  {"front": "Models API field for the context window", "back": "`max_input_tokens` (output cap is `max_tokens`; there is no context_window field)"},
  {"front": "Correct way to iterate all models in the SDK", "back": "Iterate `client.models.list()` directly (auto-paginates); `.data` is only the first page"},
  {"front": "Token counting endpoint", "back": "`POST /v1/messages/count_tokens` (SDK: `messages.count_tokens` / `messages.countTokens`); free, RPM-limited"},
  {"front": "Why never tiktoken for Claude?", "back": "Different tokenizer; undercounts ~15-20% on prose and more on code/non-English"},
  {"front": "Cache write multipliers", "back": "5-minute TTL: 1.25x base input; 1-hour TTL: 2x base input"},
  {"front": "Cache read multiplier on Opus 5.5 and Sonnet 5.5", "back": "0.05x base input ($0.20 and $0.10 per MTok)"},
  {"front": "Opus 5.5 list price", "back": "$4 input / $20 output per MTok; fast mode $8 / $40"},
  {"front": "Web search fee", "back": "$10 per 1,000 searches plus result tokens as input; failed searches not billed"},
  {"front": "Beta header for usage and cost analytics", "back": "`analytics-usage-cost-2026-08-24`; needs an admin credential"}
]
```
