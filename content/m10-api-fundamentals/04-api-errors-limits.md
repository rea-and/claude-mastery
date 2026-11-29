---
id: api-errors-limits
title: "Errors, retries, rate limits and stop reasons"
minutes: 40
level: intermediate
certs: ["CCDV-F:apps-integration", "CCDV-F:evals", "CCAR-F:1.1", "CCAR-P:integration"]
summary: "Classify every API failure, retry only what is retryable, design around RPM/ITPM/OTPM limits and spend caps, and handle every stop_reason including refusals with server-side fallbacks."
---

A production integration fails in two very different ways. **Transport and API errors** arrive as non-2xx HTTP responses (or broken connections) and mean "this request did not produce a message". **Stop reasons** arrive inside successful 200 responses and mean "a message was produced, here is why it ended": finished, truncated, waiting for a tool, paused, or declined. Treating a refusal as success, or retrying a 400 forever, are the two most expensive mistakes teams make. This lesson gives you a complete taxonomy for both, the rate-limit model behind 429s, and the code patterns that handle them correctly.

## HTTP errors: the taxonomy

Every error body has the same shape: `{"type": "error", "error": {"type": "...", "message": "..."}, "request_id": "req_..."}`. Some carry `error.details.error_code` for finer classification.

| HTTP | `error.type` | Retry? | Typical cause | Fix |
|---|---|---|---|---|
| 400 | `invalid_request_error` | **No** | Malformed body, missing `max_tokens`, model-specific rejections (`budget_tokens`, `thinking.disabled` or forced `tool_choice` on Opus 5.5, prefill, sampling params on 2026-10-21), bad beta header, prompt too long for the context window, history-editing check on replayed thinking blocks, your own spend limit reached | Fix the request; it will fail identically every time |
| 401 | `authentication_error` | No | Missing/invalid/revoked key, OAuth token in `x-api-key`, stale env var shadowing the right credential | Fix credentials |
| 402 | `billing_error` | No | Payment problem | Billing settings |
| 403 | `permission_error` | No | Credential not allowed for this operation or workspace; region or verification requirement | Access settings |
| 404 | `not_found_error` | No | Typo in model ID, retired model, model your org cannot use (indistinguishable by design), wrong endpoint | Use exact IDs; check `GET /v1/models` |
| 413 | `request_too_large` | No | Body over the size limit (128 MB for Messages on the first-party API; partner platforms lower) | Use the Files API, shrink images, split documents |
| 429 | `rate_limit_error` | **Yes**, except spend-cap 429s | RPM/ITPM/OTPM exceeded, ramp limit, monthly tier spend cap | Back off per `retry-after`; see below |
| 500 | `api_error` | Yes | Transient service fault | Backoff and retry |
| 529 | `overloaded_error` | Yes | Temporary capacity pressure across users | Backoff, queue, spread load, consider fallback model |

Note what is **not** an HTTP error: refusals (200 with `stop_reason: "refusal"`), server-tool failures such as a failed web search (200 with an error object inside the result block), and truncation (200 with `stop_reason: "max_tokens"`).

Input longer than the context window is a 400 (`prompt is too long`), not a 413. A 413 is purely about request bytes.

## Typed exceptions and the catch chain

Never string-match error messages. Each SDK maps statuses to classes:

| HTTP | Python `anthropic.*` / TypeScript `Anthropic.*` |
|---|---|
| 400 | `BadRequestError` |
| 401 | `AuthenticationError` |
| 403 | `PermissionDeniedError` |
| 404 | `NotFoundError` |
| 422 | `UnprocessableEntityError` |
| 429 | `RateLimitError` |
| 5xx | `InternalServerError` |
| network | `APIConnectionError` (timeouts: `APITimeoutError`) |
| base | `APIError`; Python also has `APIStatusError` for any non-2xx |

Java uses `*Exception` names (`RateLimitException`, base `AnthropicServiceException`), C# `Anthropic*Exception`, Go a single `*anthropic.Error` you unwrap with `errors.As` and switch on `StatusCode`. Every status error also exposes `.type` (the `error.type` string), so you can branch on `"overloaded_error"` vs `"rate_limit_error"`.

Order clauses **most specific first**, with separate branches for retryable and non-retryable:

```python title="errors.py"
import anthropic

client = anthropic.Anthropic(max_retries=3, timeout=120.0)

try:
    msg = client.messages.create(model="claude-opus-5-5", max_tokens=16000, messages=msgs)
except anthropic.NotFoundError as e:            # bad or unavailable model ID
    alert(f"model config error: {e.message}")
    raise
except anthropic.RateLimitError as e:           # survived the SDK's own retries
    details = (e.body or {}).get("error", {}).get("details", {}) if isinstance(e.body, dict) else {}
    if details.get("error_code") == "enforced_spend_limit_reached":
        page_oncall("monthly spend cap hit: retries will fail until reset")
    else:
        requeue(msgs, delay=int(e.response.headers.get("retry-after", "30")))
except anthropic.BadRequestError as e:          # never retry unchanged
    log.error("invalid request %s: %s", e.request_id, e.message)
    raise
except anthropic.APIStatusError as e:           # other non-2xx (5xx, 529 after retries)
    log.warning("api error %s %s", e.status_code, e.type)
    raise
except anthropic.APIConnectionError:            # never got a response
    raise
```

```typescript title="errors.ts"
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ maxRetries: 3, timeout: 120_000 }); // ms in TS

try {
  const msg = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 16000, messages });
} catch (err) {
  if (err instanceof Anthropic.NotFoundError) {
    // bad model ID
  } else if (err instanceof Anthropic.RateLimitError) {
    const retryAfter = Number(err.headers?.get?.("retry-after") ?? 30);
  } else if (err instanceof Anthropic.APIConnectionError) {
    // check BEFORE APIError: in TS, APIConnectionError is a subclass of APIError
  } else if (err instanceof Anthropic.APIError) {
    console.error(err.status, err.message);
  } else {
    throw err;
  }
}
```

A single `except APIStatusError` catch-all is an anti-pattern: it erases the retryable/non-retryable distinction the class hierarchy exists to give you.

## Retries: what the SDK already does

The SDKs retry automatically, with exponential backoff and jitter, on connection errors, 408, 409, 429 and 5xx, **default `max_retries=2`**, and honor `retry-after`. The server can opt a response out with `x-should-retry: false`. Configure per client or per request:

```python
client = anthropic.Anthropic(max_retries=5)
client.with_options(max_retries=0, timeout=10.0).messages.create(...)   # latency-critical path
```

Design notes:

- **Do not stack your own retry loop on top** without reducing `max_retries`; three layers of retries multiply into thundering herds and long tails.
- **Timeouts are retried too**: worst-case wall clock is `timeout x (max_retries + 1)`. Size both together.
- **Idempotency is yours.** A retried request that timed out client-side may have completed server-side. Make side effects (tool executions, writes) idempotent, keyed by your own request ID.
- **529 vs 429**: 529 means global overload, not your quota. Backoff helps; so does shifting non-urgent work to the [Batches API](lesson:ctx-batches), which has its own limits.
- **Retrying a 400 is always wrong.** The most common "retry storms" come from a model-specific 400 (for example `thinking: {type: "disabled"}` on Opus 5.5) wrapped in a generic retry decorator.

## Rate limits: the model behind 429

Limits apply per **organization** (and optionally per workspace) per **model class**, in three dimensions:

- **RPM**: requests per minute.
- **ITPM**: input tokens per minute. **Cache-aware**: only `input_tokens` (after the last breakpoint) and `cache_creation_input_tokens` count; `cache_read_input_tokens` do **not**. With an 80% cache hit rate, a 2M ITPM limit effectively processes about 10M input tokens per minute.
- **OTPM**: output tokens per minute, counted in real time on tokens actually generated. `max_tokens` does not count, so a generous `max_tokens` has no rate-limit cost.

The algorithm is a **token bucket**: capacity refills continuously rather than resetting each minute, and limits may be enforced over shorter intervals (60 RPM can behave like 1 request per second), so bursts trip 429s even under the nominal per-minute number.

**Usage tiers.** Organizations are placed automatically: new or low-history orgs may start in an **Evaluation** tier with reduced limits, then move through **Start**, **Build** and **Scale** as usage history accrues, with **Custom** above that by arrangement. Monthly spend caps: Start $500, Build $1,000, Scale $200,000; Custom has none. Illustrative standard limits for Claude Opus 5.5:

| Tier | RPM | ITPM | OTPM |
|---|---|---|---|
| Start | 4,000 | 2,000,000 | 400,000 |
| Build | 10,000 | 5,000,000 | 1,000,000 |
| Scale | 13,000 | 10,000,000 | 2,000,000 |

Some models share a pool (Opus 4.8/4.7/4.6/4.5 share one; Fable 5.1 and 5 share one), while Opus 5.5, Sonnet 5.5 and Haiku 5.5 each have their own. Fast mode has separate limits. Check the Console's Rate limits page for your live numbers; they change.

**Three kinds of 429, three responses:**

| 429 flavor | Signal | Right response |
|---|---|---|
| Rate limit | `retry-after` header present | Wait, retry; smooth traffic; cache more |
| Ramp limit | `error.details.error_code: "ramp_limit_exceeded"` | Hold at the level that succeeds, grow by at most one step per minute; start bulk jobs slowly |
| Monthly spend cap | `error.details.error_code: "enforced_spend_limit_reached"`, **no** `retry-after` | Do not retry: fails until the next month or a tier increase. Alert humans. |

A spend limit **you** set below the tier cap returns a **400** `invalid_request_error` ("You have reached your specified API usage limits"), not a 429.

**Headers** on every response let you throttle proactively: `anthropic-ratelimit-requests-{limit,remaining,reset}`, `anthropic-ratelimit-input-tokens-*`, `anthropic-ratelimit-output-tokens-*`, `anthropic-ratelimit-tokens-*` (the most restrictive limit in effect), plus `retry-after` on 429s. Resets are RFC 3339 timestamps.

```python title="Proactive throttling from headers"
raw = client.messages.with_raw_response.create(model="claude-opus-5-5", max_tokens=1024, messages=msgs)
remaining = int(raw.headers.get("anthropic-ratelimit-input-tokens-remaining", "0"))
if remaining < 200_000:
    scheduler.slow_down()          # before you hit the wall, not after
message = raw.parse()
```

Capacity planning levers, in order: prompt caching (cached reads do not count toward ITPM), smoothing bursts with a queue, workspace limits to isolate noisy workloads, batch for offline work, and requesting a tier increase. See [integration patterns](lesson:arch-integration) for rate-limit-aware schedulers.

## Stop reasons: every way a 200 can end

```mermaid
flowchart TD
  R["200 response"] --> S{"stop_reason"}
  S -- end_turn --> A["Use the answer"]
  S -- tool_use --> B["Run tools, append results, call again"]
  S -- pause_turn --> C["Append content unchanged, resend (server tool loop)"]
  S -- max_tokens --> D["Truncated: raise max_tokens or continue; never run a cut-off tool_use"]
  S -- model_context_window_exceeded --> E["Context full: treat as truncated, compact or trim"]
  S -- stop_sequence --> F["Read stop_sequence, act on it"]
  S -- refusal --> G["Declined: read stop_details, fall back or explain"]
```

| `stop_reason` | Meaning | Handling |
|---|---|---|
| `end_turn` | Natural completion | Use the response |
| `max_tokens` | Hit your `max_tokens` | Output is truncated. Raise the limit (stream if large). If the last block is an incomplete `tool_use`, **do not execute it**; retry with more room |
| `stop_sequence` | One of your `stop_sequences` fired | `response.stop_sequence` says which |
| `tool_use` | Claude wants a client tool run | The agent loop: [How tool use works](lesson:tools-fundamentals) |
| `pause_turn` | A server-tool sampling loop hit its iteration limit (default 10) | Append `response.content` as an assistant message and resend with the same tools; add no "continue" message. See [server tools](lesson:tools-server-tools) |
| `refusal` | Claude declined (safety classifier or model refusal) | HTTP 200; content empty or partial. Read `stop_details`; fall back or explain |
| `model_context_window_exceeded` | The response filled the context window | Treat as truncated; reduce context ([long context](lesson:ctx-long-context)) |

Two traps:

- **Empty `end_turn` after tool results.** Usually caused by adding text blocks after `tool_result` blocks every turn, or by resending Claude's completed turn unchanged. Send tool results as the only content of the user message; do not retry the empty response unmodified.
- **Using text presence as a completion signal.** Assistant text often appears *alongside* `tool_use` blocks ("Let me check that..."). Only `stop_reason` tells you whether the loop is done.

## Refusals, stop_details and server-side fallbacks

Current models run safety classifiers. A decline returns **HTTP 200** with `stop_reason: "refusal"` and a `stop_details` object: `{type: "refusal", category, explanation}`. Categories form an open set (`"cyber"`, `"bio"`, `"reasoning_extraction"`, `"frontier_llm"`, `"general_harms"`, or `null`); Opus 5.5 classifies `cyber`, `bio` and `reasoning_extraction`. Rules:

- **Branch on `stop_reason`, never on `stop_details`.** `stop_details` is informational, can be `null` even on a refusal, and `explanation` is not guaranteed.
- A classifier can fire **before any output** (empty `content`, still counts against rate limits) or **mid-stream** (partial output billed normally; discard it).
- `reasoning_extraction` declines come from prompts that ask the model to reproduce its internal reasoning in the answer. Fix the prompt (use `display: "summarized"` thinking instead); these are **not** retried on fallback models.

Benign workloads (security tooling, life sciences) can hit false positives, so **opt into fallbacks from day one** on models that can refuse. The preferred mechanism is the server-side `fallbacks` parameter (beta), available on the Claude API, Claude Platform on AWS and Claude Models on Google Cloud (Anthropic managed):

```python title="Server-side refusal fallback (default routing)"
response = client.beta.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    betas=["server-side-fallback-2026-07-01"],
    fallbacks="default",          # Anthropic routes by refusal category
    messages=messages,
)

if response.stop_reason == "refusal":
    show_policy_message(response.stop_details)        # the whole chain declined
else:
    fell_back = any(i.type == "fallback_message" for i in (response.usage.iterations or []))
    if fell_back:
        log.info("served by %s", response.model)       # top-level model = who answered
```

```typescript title="Same in TypeScript (array form, naming the target)"
const response = await client.beta.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: [{ model: "claude-opus-5" }],   // must be in the model's allowed_fallback_models
  messages,
});
for (const block of response.content) {
  if (block.type === "fallback") console.log(`${block.from.model} -> ${block.to.model}`);
}
```

How it behaves:

- On a **policy decline only** (never on 429/529/5xx), the API re-runs the same request on the fallback model inside the same call. `"default"` picks Anthropic's recommended model per category, so you never maintain a list; the array form (1 to 3 entries) names your own, and each entry may override `max_tokens`, `thinking`, `output_config` or `speed`. Valid targets are published as `allowed_fallback_models` on the model's `/v1/models` entry.
- A `fallback` content block marks each switch point; the reliable served-by signal is a `fallback_message` entry in `usage.iterations`, and `response.model` names the model that produced the message. `usage.iterations` is the per-attempt billing truth; the fallback attempt bills at the fallback model's rates.
- **Sticky routing**: once a conversation falls back, later requests with `fallbacks` are served by the fallback model for about an hour (best-effort).
- The fallback model cannot read Opus 5.5's thinking blocks; the API drops them silently (unbilled), so the continuation runs without that reasoning.
- Not available on the Batches API, Amazon Bedrock, Vertex AI or Microsoft Foundry: there, register the SDK's client-side `BetaRefusalFallbackMiddleware` with a `BetaFallbackState` per conversation. Claude Haiku 5.5 has no server-side fallback at all.

For hand-rolled retries on another model, the **fallback credit** beta (`fallback-credit-2026-07-01`) returns a `fallback_credit_token` in `stop_details` that reprices the retry's previously cached span at cache-read rates. [Guardrails](lesson:sec-guardrails) covers refusal UX and policy.

:::exam What the exams probe here
CCDV-F and CCAR-F scenarios test: which errors to retry (429, 500, 529, network) versus fix (400, 401, 403, 404, 413); that the SDK already retries with backoff; that cached reads do not count toward ITPM; and that loops branch on `stop_reason`. Classic distractors: "retry 400 errors with exponential backoff", "treat a refusal as an exception", "detect completion by checking whether the response contains text", "raise max_tokens to avoid 429s" (OTPM counts actual output, not max_tokens), and "a 413 means the prompt exceeds the context window" (that is a 400).
:::

:::key Key takeaways
- Retryable: 429 (except spend cap), 500, 529, connection errors. Non-retryable: 400, 401, 402, 403, 404, 413. The SDK retries retryable ones twice by default.
- Catch most-specific first; in TypeScript check `APIConnectionError` before `APIError`.
- Rate limits are RPM, ITPM (uncached input plus cache writes only) and OTPM (actual output) per model class, enforced as a token bucket; ramp limits and spend caps are distinct 429s.
- Refusals, truncation and server-tool errors all arrive as HTTP 200: branch on `stop_reason` and inspect result blocks.
- Opt into `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) on models that can refuse; use the SDK middleware on Bedrock, Vertex and Foundry.
- Never execute a `tool_use` from a response that stopped on `max_tokens` or `refusal`.
:::

```quiz
[
  {"q": "A batch job wraps every API call in a retry decorator with exponential backoff. One request keeps failing for hours with HTTP 400 'thinking.type.disabled is not supported for this model'. What is the correct change?", "options": ["Increase max retries and raise the exponential backoff ceiling", "Omit thinking (use effort) and stop retrying 4xx errors", "Move the job to the Batches API so that retries are free", "Catch the error and retry the same call from another region"], "answer": 1, "explain": "400s are deterministic: the same body fails every time. On Opus 5.5 thinking cannot be disabled; omit `thinking` and use `output_config.effort`. Retry logic should exclude 4xx (except 429)."},
  {"q": "An org has a 2,000,000 ITPM limit on a model. Its requests have a 90% cache hit rate on large shared prefixes. Which statement is true?", "options": ["Cached tokens count fully toward ITPM, so caching cannot raise throughput", "Cache reads are excluded from ITPM, so effective input throughput is far above 2M", "Cache writes are free and excluded from ITPM, but cache reads count fully", "ITPM applies only to output tokens, so input caching is irrelevant to limits"], "answer": 1, "explain": "ITPM is cache-aware: `cache_read_input_tokens` do not count; uncached input and cache writes do. High hit rates multiply effective throughput."},
  {"q": "A 429 arrives with error.details.error_code = 'enforced_spend_limit_reached' and no retry-after header. What should the system do?", "options": ["Retry after 60 seconds with jitter until it succeeds", "Retry immediately with a much smaller max_tokens value", "Stop retrying and alert humans; access resumes later", "Resubmit the same requests through the Batches API"], "answer": 2, "explain": "The monthly tier spend cap pauses usage; retries (including SDK retries) fail until reset. It needs human action, not backoff."},
  {"q": "An agent loop considers the task complete whenever the assistant response contains a text block. It sometimes stops right after 'Let me look that up.' Why?", "options": ["The model hallucinated that the task was finished", "Text can accompany tool_use; only stop_reason decides", "The response was truncated by the max_tokens limit", "Text blocks are only ever emitted on end_turn turns"], "answer": 1, "explain": "Assistant text often precedes tool calls in the same turn. Continue on `tool_use`, finish on `end_turn`; never infer completion from text presence."},
  {"q": "A claude-opus-5-5 request returns HTTP 200 with stop_reason 'refusal' and stop_details null. How should the code treat it?", "options": ["As success, because stop_details is null", "As a refusal: stop_reason is authoritative", "As a transport error to retry immediately", "As truncation that needs a larger max_tokens"], "answer": 1, "explain": "Branch on `stop_reason`. `stop_details` can be null even on refusals. Handle with fallbacks or a user-facing message."},
  {"q": "Which fallback approach should a team on Amazon Bedrock use for claude-opus-5-5 refusals?", "options": ["fallbacks: 'default' with the server-side-fallback beta header", "BetaRefusalFallbackMiddleware plus a per-conversation state", "Retry the identical request on the same model after a short delay", "Prefill the refused answer so the model is forced to continue it"], "answer": 1, "explain": "Server-side fallbacks are not available on Bedrock, Vertex or Foundry; the SDK's client-side middleware provides the equivalent behavior."}
]
```

```flashcards
[
  {"front": "Retryable API errors", "back": "429 (except spend-cap), 500, 529 overloaded, connection errors/timeouts (SDK also retries 408, 409)"},
  {"front": "Default SDK max_retries", "back": "2, with exponential backoff, honoring retry-after and x-should-retry"},
  {"front": "What counts toward ITPM?", "back": "input_tokens (after last cache breakpoint) + cache_creation_input_tokens; cache reads do NOT count"},
  {"front": "Does max_tokens count toward OTPM?", "back": "No. OTPM counts output tokens actually generated, in real time."},
  {"front": "error_code for a ramp-limit 429", "back": "`ramp_limit_exceeded`: grow traffic by at most one step per minute"},
  {"front": "Status for a request over the context window vs over the byte limit", "back": "Context window: 400 'prompt is too long'. Byte size: 413 request_too_large."},
  {"front": "All stop_reason values", "back": "end_turn, max_tokens, stop_sequence, tool_use, pause_turn, refusal, model_context_window_exceeded"},
  {"front": "Server-side fallback opt-in", "back": "beta `server-side-fallback-2026-07-01` + `fallbacks: \"default\"` (or an array of up to 3 models)"},
  {"front": "Served-by signal after a fallback", "back": "A `fallback_message` entry in `usage.iterations`; `response.model` names who answered"},
  {"front": "TypeScript catch-order gotcha", "back": "Check APIConnectionError before APIError (it is a subclass in TS, a sibling in Python)"}
]
```
