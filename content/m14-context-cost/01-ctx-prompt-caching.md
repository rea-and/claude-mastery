---
id: ctx-prompt-caching
title: "Prompt caching in depth"
minutes: 40
level: advanced
certs: ["CCDV-F:prompt-context", "CCDV-F:model-selection", "CCAR-P:models-context"]
summary: "Design prompt assembly so caching works by construction: breakpoint placement, automatic vs explicit caching, TTL choice, per-model minimums, pricing break-even, silent invalidators, verification with usage fields and cache diagnostics, and pre-warming."
---

Every turn of a conversation or agent loop resends everything before it: tools, system prompt, all prior messages. A 40-turn agent task sends its first turn 40 times, so input cost grows roughly with the square of the turn count. Prompt caching does not stop the resending; it reprices the already-processed prefix to a small fraction of the input price and skips recomputing it, which also cuts time to first token. It is the single largest cost lever Anthropic has measured on every model, and it is free in the sense that it does not change what the model sees. It is also the easiest lever to break silently. This lesson is the mechanics; where caching sits among all levers is in [Cost and latency optimization](lesson:ctx-cost-latency).

## The one invariant

> **Caching is a prefix match. Any byte change anywhere in the prefix invalidates every cache entry after it.**

The cache key is derived from the exact bytes of the rendered prompt up to each breakpoint. The render order is fixed:

```mermaid
flowchart LR
  T["tools"] --> S["system"] --> M1["messages: turn 1"] --> M2["turn 2"] --> M3["..."] --> MN["latest turn"]
  BP1(["breakpoint on last system block caches tools + system"]) -.-> S
  BP2(["breakpoint on latest turn caches the whole prefix"]) -.-> MN
```

A timestamp interpolated into the system prompt, a tool list built in a different order, or a JSON dict serialized with unstable key order changes the bytes at an early position, and everything after it becomes a cache miss. Get the *ordering* of your prompt assembly right and caching mostly works for free; get it wrong and no number of `cache_control` markers helps.

**Design workflow** for any prompt-building path:

1. Trace where `tools`, `system` and `messages` are assembled and every input that flows into them.
2. Classify each input by stability: never changes; changes per session; changes per turn; changes per request (timestamps, UUIDs).
3. Make the rendered order match stability order: stable first, volatile last. Eliminate per-request values or move them after the last breakpoint.
4. Place breakpoints at the stability boundaries.
5. Audit for silent invalidators, then verify with usage fields.

## Breakpoints: explicit and automatic

### Explicit `cache_control`

Put `cache_control` on a content block to mark "cache everything up to and including this block":

```json
{"type": "text", "text": "<large shared prompt>", "cache_control": {"type": "ephemeral"}}
{"type": "text", "text": "<large shared prompt>", "cache_control": {"type": "ephemeral", "ttl": "1h"}}
```

- At most **4 breakpoints** per request.
- Allowed on tool definitions, system text blocks, and message content blocks (`text`, `image`, `document`, `tool_use`, `tool_result`).
- A breakpoint on the last system block caches tools and system together (tools render first).
- Earlier breakpoints remain valid read points, so in a growing conversation hits accrue incrementally.

### Automatic caching

A top-level `cache_control` on the request (not on a block) tells the API to place the breakpoint on the last cacheable block and move it forward as the conversation grows. If the last block isn't eligible it walks backward to the nearest eligible one. It uses one of the 4 slots, defaults to the 5-minute TTL (accepts `ttl: "1h"`), and composes with explicit markers, with two documented 400s: all four slots already used by explicit markers, or an explicit marker on the last block whose TTL differs from the top-level one.

Automatic caching is the right default for a single multi-turn conversation. Use explicit breakpoints when:

| Situation | Why automatic is wrong |
|---|---|
| The prompt ends in unique per-request content (retrieved rows, the one-off question) | The automatic breakpoint lands after the unique tail, so every request pays the write premium on bytes never read back. Mark the end of the **shared** portion instead. |
| Sections change at different rates (tools never, a reference doc daily, conversation per turn) | Automatic places one breakpoint; several boundaries need explicit ones. |
| You want 1-hour TTL on one block and 5-minute on another | Per-block TTL needs explicit markers, and longer TTLs must come before shorter ones. |
| A single turn appends more than ~20 positions | See the 20-block lookback below. |
| Platform or integration without automatic caching | Use explicit markers only. |

**The robust combination for agent loops**: one explicit breakpoint on the last block of the static system prefix (a guaranteed read point that survives anything happening in `messages`) plus top-level automatic caching for the growing tail. Many independent conversations sharing one static prefix (a support queue) then share the system-prefix entry; automatic caching alone only amortizes within one conversation.

```python title="cached_agent_loop.py"
import anthropic

client = anthropic.Anthropic()

SYSTEM_PROMPT = open("support_playbook.md").read()   # large, frozen, no timestamps
TOOLS = sorted(load_tool_definitions(), key=lambda t: t["name"])  # deterministic order

def run_turn(messages: list[dict]) -> anthropic.types.Message:
    response = client.messages.create(
        model="claude-opus-5-5",
        max_tokens=16000,
        cache_control={"type": "ephemeral"},              # automatic: caches the growing tail
        tools=TOOLS,
        system=[{
            "type": "text",
            "text": SYSTEM_PROMPT,
            "cache_control": {"type": "ephemeral"},       # explicit: tools + system, shared across conversations
        }],
        messages=messages,
    )
    u = response.usage
    total_in = u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens
    print(f"prompt={total_in} read={u.cache_read_input_tokens} "
          f"write={u.cache_creation_input_tokens} uncached={u.input_tokens}")
    return response
```

If you use the 1-hour TTL, set `ttl: "1h"` on both the explicit marker and the top-level field: a 1-hour automatic entry after a 5-minute explicit marker breaks the longer-first ordering rule (the reverse, a 1-hour marker with a 5-minute tail, is allowed).

### Shared prefix, varying suffix

For "same big context, different question" workloads (document Q&A, classification with long few-shot examples):

```python
messages = [{"role": "user", "content": [
    {"type": "text", "text": SHARED_CONTEXT, "cache_control": {"type": "ephemeral"}},
    {"type": "text", "text": question},          # no marker: different every time
]}]
```

If the first ~1K tokens differ per request, there is no reusable prefix: leave caching off, since a marker only pays the write premium.

## TTLs and how long entries live

| TTL | Write price | When it pays |
|---|---|---|
| 5 minutes (default) | 1.25x base input | Requests sharing the prefix start less than 5 minutes apart: continuous traffic, agent loops whose turns generate well under 5 minutes |
| 1 hour | 2x base input | Start-to-start gaps of 5 to 60 minutes: a user who replies after 20 minutes, batch jobs, side tasks that run longer than 5 minutes |
| Neither | | Gaps over an hour: re-warm on a schedule or accept the cold miss |

Facts that decide the choice:

- **A read refreshes the timer for free**, on either TTL. Requests less than 5 minutes apart keep a 5-minute entry warm indefinitely; the 1-hour TTL buys nothing there.
- **Lifetime counts from the start of the request** that wrote or read the entry. A 4-minute generation leaves about 1 minute for the next request to start.
- **Decide from the distribution of gaps, not the average.** Simulate the TTL walk on your request timestamps if you have them.
- **Keep-alive alternative**: on models where reads are very cheap, re-sending the previous request with `max_tokens: 0` shortly before expiry refreshes the entry for the price of a cache read, which can beat the 2x write of the 1-hour TTL for pauses well short of an hour.

## Minimum cacheable length

A prefix shorter than the model's minimum silently doesn't cache: no error, just `cache_creation_input_tokens: 0`.

| Model | Minimum cacheable prefix |
|---|---:|
| Claude Opus 5.5, Opus 5, Fable 5 / 5.1 / 5.2, Mythos 5 / 5.1 / 5.2, Sonnet 5.5, Haiku 5.5 | 512 tokens |
| Opus 4.8, Sonnet 5, Sonnet 4.6, Sonnet 4.5, Opus 4.1, Opus 4, Sonnet 4 | 1,024 tokens |
| Opus 4.7, Mythos Preview, Haiku 3.5 | 2,048 tokens |
| Opus 4.6, Opus 4.5, Haiku 4.5 | 4,096 tokens |

The minimum is **not monotonic** across generations: a 3K-token prompt caches on Opus 5.5 and silently does not on Opus 4.6 or Haiku 4.5. Re-check after every model change, and confirm current values in the prompt caching docs.

## Pricing and break-even

Writes cost a premium; reads cost a fraction of base input. The read multiplier differs by model:

| | Multiplier | Claude Opus 5.5 ($4 / MTok base input) |
|---|---|---|
| Uncached input | 1x | $4.00 / MTok |
| Cache write, 5-minute TTL | 1.25x | $5.00 / MTok |
| Cache write, 1-hour TTL | 2x | $8.00 / MTok |
| Cache read | 0.05x on Opus 5.5 and Sonnet 5.5; 0.025x on Fable 5.1/5.2; ~0.1x on most others | $0.20 / MTok |

Worked example on Opus 5.5 with a 50,000-token prefix reused across 100 requests within 5 minutes of each other:

- Uncached: 100 × 50K × $4/MTok = **$20.00**
- Cached (5-minute): 1 write (50K × $5/MTok = $0.25) + 99 reads (99 × 50K × $0.20/MTok = $0.99) = **$1.24**, about 94% less, plus lower time to first token on 99 requests.

Break-even: with 5-minute TTL, the first reuse already pays (1.25 + 0.05 = 1.30 versus 2.0 for two uncached requests). With 1-hour TTL you need at least three requests sharing the prefix (2 + 0.05 + 0.05 = 2.10 versus 3.0). Batch discounts stack on top: the [Message Batches](lesson:ctx-batches) 50% applies to cache writes and reads too. On the Claude API, cache reads also don't count toward input-tokens-per-minute rate limits on most models, so caching raises effective throughput.

Caches are **isolated per workspace** (Claude API, Claude Platform on AWS, Microsoft Foundry; per organization on Bedrock and Google Cloud) and never shared across organizations. Traffic for the same prompt spread across workspaces writes separate entries.

:::exam Caching facts exams like
Render order **tools → system → messages**; **max 4 breakpoints**; **5-minute default TTL, 1-hour optional at 2x write**; writes cost **1.25x**, reads a small fraction; **prefix must be byte-identical**; below the **minimum length** nothing caches, silently. Classic distractor: "the cache matches semantically similar prompts" or "put the per-user greeting at the top of the system prompt and cache it." Another: assuming `input_tokens` is the whole prompt (it is only the uncached tail).
:::

## What invalidates what

Not every change throws away everything. The cache has three tiers, and a change invalidates its own tier and those after it:

| Change | Tools cache | System cache | Messages cache |
|---|:---:|:---:|:---:|
| Tool definitions added, removed, reordered | invalidated | invalidated | invalidated |
| Model switch (caches are model-scoped) | invalidated | invalidated | invalidated |
| `speed`, web search or citations toggled | kept | invalidated | invalidated |
| System prompt content | kept | invalidated | invalidated |
| `tool_choice`, images | kept | kept | invalidated |
| `thinking` or top-level `effort` change | model-specific | model-specific | invalidated |
| Earlier message content edited | kept | kept | invalidated from that point |

Cache-preserving forms of common "edits" (each moves the change after the cached prefix):

| Instead of... | Do this | Availability |
|---|---|---|
| Editing top-level `system` mid-conversation | Append a `{"role": "system", "content": "..."}` message to `messages` | Opus 5.5, Opus 5, Opus 4.8, Fable/Mythos 5+, Sonnet 5.5, Haiku 5.5 (not Sonnet 5); no beta |
| Injecting a reminder and deleting it next turn | A turn-scoped system message with `clear_at: "next_user_message"` (beta `mid-conversation-system-clear-at-2026-08-21`), never deleted | Same models |
| Changing top-level `effort` between turns | A system message with `content: []` and `output_config: {effort: ...}` (beta `mid-conversation-output-config-2026-07-01`) | Opus 5.5, Opus 5, Fable/Mythos 5.1+, Sonnet 5.5, Haiku 5.5 with thinking on |
| Adding or removing tools mid-conversation | Tool search (appends definitions) or `tool_addition`/`tool_removal` blocks (beta) | See [Tool search and advanced tools](lesson:tools-advanced) |
| Switching to a cheaper model for a sub-task | Spawn a subagent on the cheaper model; keep the main loop on one model | Any |

Details of mid-conversation system messages are in [Advanced request controls](lesson:api-advanced-controls). On models with preserved thinking (Opus 5.5 among them), an edit to `system`, `tools` or earlier messages also invalidates earlier thinking blocks, so the same append-only discipline protects both the cache and the model's reasoning; see [Adaptive thinking, effort and task budgets](lesson:api-thinking-effort).

**Fork operations** (summarizers, subagents, side computations) miss the parent's cache unless they copy the parent's `model`, `tools` and `system` byte for byte and append their own content at the end.

## Silent invalidators

Grep your prompt-assembly code for these:

| Pattern | Why it breaks caching | Fix |
|---|---|---|
| `datetime.now()` / `Date.now()` in the system prompt | Prefix changes every request | Put the date in the latest user turn or a mid-conversation system message |
| `uuid4()`, request IDs early in content | Every request unique | Remove, or move after the last breakpoint |
| `json.dumps(d)` without `sort_keys=True`, iterating a `set` | Non-deterministic bytes | Deterministic serialization |
| User or session ID interpolated into system | Per-user prefix, no sharing | Pass identity in messages |
| `if flag: system += ...` | Each flag combination is a separate prefix | Stable system; flags as message content |
| `tools=build_tools(user)` varying per user | Tools render at position 0 | One deterministic tool set; gate in code, or tool search |
| Re-serializing assistant turns or tool results differently on resend | `messages_changed` from that point | Append `response.content` verbatim |
| Client-side trimming of old turns every request | New miss every turn | Server-side context editing or compaction with infrequent triggers (see [Managing long context](lesson:ctx-long-context)) |
| MCP servers returning tools in unstable order | Tool block changes | Deterministic ordering (the 2026-07-28 MCP spec asks servers for it) |

## Two subtle mechanics

**The 20-block lookback.** Each breakpoint walks backward at most 20 positions looking for a previous entry. On the Claude API, a run of consecutive `tool_use` blocks counts as one position, and so does a run of `tool_result` blocks, so parallel tool calls are fine; but a single turn that appends more than 20 positions of other content (long sequential tool loops, many text or image blocks) pushes the previous entry out of reach, and every request rewrites the whole conversation even though the payloads are byte-identical. Fix: an intermediate breakpoint every ~15 positions in long turns.

**Concurrent requests don't share.** An entry becomes readable only after the first response **begins streaming**. Fire 50 parallel requests with the same prefix and all 50 pay full price. For fan-out, send one request, wait for its first streamed token, then send the remaining N-1. In multi-agent designs, N workers with slightly different prompts over the same context write N separate entries; fewer lanes over a byte-identical prefix turn writes into reads.

## Verifying: usage fields and cache diagnostics

The `usage` object is the only ground truth:

| Field | Meaning |
|---|---|
| `cache_creation_input_tokens` | Written to cache this request (paid the write premium); `usage.cache_creation` splits it into `ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` |
| `cache_read_input_tokens` | Served from cache (paid the read price) |
| `input_tokens` | The uncached remainder after the last breakpoint, at full price |

Total prompt size = `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. An agent that ran for hours showing `input_tokens: 4000` was mostly cached; check the sum.

**Healthy-loop signature** in a steady multi-turn loop: `cache_read_input_tokens` covers the whole prior prefix and grows each turn; `cache_creation_input_tokens` is roughly the previous assistant output plus newly appended input; `input_tokens` is just the tail. If writes are near the full conversation size every turn, something upstream of the breakpoint changes, or the 20-block lookback is being exceeded.

**Make it a standing check.** The costly caching failure is a regression months later: someone adds a field to the system prompt and every request misses, with no error. Add an integration test asserting that a second identical request shows `cache_read_input_tokens > 0`, and monitor the usage fields in production (see [Observability and debugging in production](lesson:evals-observability)).

```python title="test_cache_probe.py"
def test_prefix_is_cacheable():
    msgs = [{"role": "user", "content": "Where is order A-1001?"}]
    first = run_turn(msgs)     # writes
    second = run_turn(msgs)    # must read
    assert second.usage.cache_read_input_tokens > 0, "prefix not cached: look for a silent invalidator"
```

**Cache diagnostics** (stable on the Claude API and Claude Models on Google Cloud, Anthropic managed) localizes the break server-side. Include a `diagnostics` object on **every** request: `previous_message_id: null` on the first, the previous response's `id` after that. The response's `diagnostics` is `null` when nothing diverged, or carries a `cache_miss_reason` naming the earliest divergence:

```python
r2 = client.beta.messages.create(
    model="claude-opus-5-5", max_tokens=1024,
    cache_control={"type": "ephemeral"}, system=SYSTEM,
    messages=history,
    diagnostics={"previous_message_id": r1.id},
)
if r2.diagnostics and r2.diagnostics.cache_miss_reason:
    print(r2.diagnostics.cache_miss_reason.type)   # e.g. "system_changed"
```

| `cache_miss_reason.type` | Meaning |
|---|---|
| `model_changed` / `system_changed` / `tools_changed` / `messages_changed` | First divergence point, with an estimate of `cache_missed_input_tokens` |
| `previous_message_not_found` | No fingerprint stored (previous request lacked `diagnostics`, different workspace, or too long ago); not evidence of a change |
| `unavailable` | Other prompt-affecting parameters changed (`tool_choice`, `thinking`, `output_config`, betas...) or the divergence is beyond the comparison horizon |

`diagnostics: null` with zero cache reads means the requests matched but the entry had expired or the prefix is under the minimum. Elsewhere, log consecutive request bodies, strip `cache_control` markers, and diff adjacent pairs: the first divergence inside the overlapping region is the culprit.

## Pre-warming

To remove the cold-write latency from the *first* user-visible request, send a `max_tokens: 0` request at startup. The API runs prefill, writes the cache at your breakpoint, and returns `content: []` with `stop_reason: "max_tokens"`; no output tokens are billed.

```python title="prewarm.py"
client.messages.create(
    model="claude-opus-5-5",
    max_tokens=0,
    thinking={"type": "adaptive"},            # match your real traffic's thinking and effort,
    output_config={"effort": "medium"},       # which are rendered into the prompt
    tools=TOOLS,
    system=[{"type": "text", "text": SYSTEM_PROMPT, "cache_control": {"type": "ephemeral"}}],
    messages=[{"role": "user", "content": "warmup"}],   # placeholder; never answered
)
```

- Put the breakpoint on the **last block shared with real requests**, not on the placeholder and not via automatic caching (which would key the entry to the placeholder).
- Worth it only when first-request latency is user-visible, the prefix is large, and there is a moment before traffic (boot, deploy, start of business hours). Skip it for continuous traffic, small or per-user prefixes, or speculative warming of many prefixes.
- `max_tokens: 0` is rejected with `stream: true`, `thinking.type: "enabled"`, `output_config.format`, forced `tool_choice`, the top-level `compaction` parameter, and inside Message Batches.
- TTL still applies: re-warm under 5 minutes or use the 1-hour TTL for bursty traffic with idle gaps.

:::key Key takeaways
- Caching is a byte-exact prefix match over tools → system → messages; order prompt assembly from most stable to most volatile.
- Up to 4 breakpoints; automatic top-level caching for conversation tails, explicit markers at stability boundaries and at the end of shared prefixes; combine both in agent loops.
- 5-minute TTL (1.25x write) for gaps under 5 minutes; 1-hour (2x write) for 5 to 60 minute gaps; reads refresh the timer and cost a small fraction (0.05x on Opus 5.5).
- Prefixes under the model's minimum (512 tokens on Opus 5.5, 4,096 on Opus 4.6/Haiku 4.5) silently don't cache.
- Use append-only forms (mid-conversation system messages, per-message effort, tool search) instead of editing system, tools or history.
- Verify with `cache_read_input_tokens`, a standing test, and cache diagnostics; pre-warm with `max_tokens: 0` only when first-request latency matters.
:::

```quiz
[
  {"q": "A team's system prompt begins with 'Current time: {now}' followed by 30K tokens of policy, with a cache breakpoint at the end. cache_read_input_tokens is always 0. What is the fix?",
   "options": ["Switch the breakpoint to the 1-hour TTL", "Move the timestamp after the cached prefix", "Add a second breakpoint after the policy text", "Shorten the policy below the cache minimum"],
   "answer": 1,
   "explain": "The timestamp changes the first bytes of the prefix on every request, invalidating everything after it. Move it to the latest user turn or a mid-conversation system message. A longer TTL or extra breakpoints don't fix a changing prefix."},
  {"q": "Each request to a document Q&A service has a fixed 60K-token manual followed by a different user question, and uses only top-level automatic caching. Usage shows large cache writes on every request and few reads. Why?",
   "options": ["Automatic caching only works on the system prompt", "The breakpoint lands on the varying question", "The manual is below the minimum cacheable length", "Automatic caching always uses 1-hour TTLs"],
   "answer": 1,
   "explain": "Automatic caching places the breakpoint on the last cacheable block, which is the varying question, so every request writes a distinct entry. Put an explicit breakpoint at the end of the shared manual."},
  {"q": "Users of a chat assistant typically reply 10 to 30 minutes apart, and the 40K-token system prompt keeps missing the cache between turns. Which change addresses this most directly?",
   "options": ["Use the 1-hour TTL on the system prompt", "Add more breakpoints to the conversation history", "Pre-warm the cache once at application startup", "Lower the effort setting on follow-up turns"],
   "answer": 0,
   "explain": "Gaps of 5 to 60 minutes are exactly where the 1-hour TTL (2x write) pays off. More breakpoints don't extend lifetime, a startup pre-warm expires in 5 minutes, and an effort change can itself invalidate the messages cache."},
  {"q": "An orchestrator fires 20 subagent requests in parallel, all sharing an identical 80K-token prefix. All 20 show full cache writes and no reads. What explains it?",
   "options": ["Caches are scoped per request, never shared by prefix", "Entries are readable only once a response starts streaming", "Parallel requests always bypass prompt caching entirely", "The 20-block lookback window was exceeded"],
   "answer": 1,
   "explain": "None of the concurrent requests can read an entry the others are still writing. Send one request, wait for its first streamed token, then send the remaining 19."},
  {"q": "Mid-conversation, an app must switch Claude into a terse mode without losing the cached history on Claude Opus 5.5. What should it do?",
   "options": ["Edit the top-level system prompt to add the rule", "Append a role system message to messages", "Change the tools array to include a mode tool", "Start a new conversation with the rule"],
   "answer": 1,
   "explain": "A mid-conversation system message sits after the cached history and carries operator authority. Editing top-level system or the tools array changes the prefix ahead of the whole history."}
]
```

```flashcards
[
  {"front": "Prompt cache render order", "back": "tools → system → messages"},
  {"front": "Max cache breakpoints per request", "back": "4 (top-level automatic caching uses one slot)"},
  {"front": "Cache TTLs and write prices", "back": "5 minutes (default) at 1.25x input; 1 hour at 2x input. Reads refresh the timer for free"},
  {"front": "Cache read price on Claude Opus 5.5", "back": "0.05x base input: $0.20 / MTok vs $4 / MTok"},
  {"front": "Minimum cacheable prefix on Opus 5.5 vs Opus 4.6", "back": "512 tokens vs 4,096 tokens (not monotonic across generations)"},
  {"front": "Total prompt tokens from usage", "back": "input_tokens + cache_creation_input_tokens + cache_read_input_tokens"},
  {"front": "Cache diagnostics opt-in", "back": "diagnostics: {previous_message_id: null | <prev id>} on every request; response names model/system/tools/messages_changed"},
  {"front": "Pre-warming", "back": "max_tokens: 0 request with the breakpoint on the last shared block; no output billed; not allowed with stream, Batches, output_config.format"},
  {"front": "20-block lookback", "back": "A breakpoint looks back at most 20 positions for a prior entry; tool_use and tool_result runs count as one each"},
  {"front": "Cache-safe way to change instructions mid-conversation", "back": "Append a role: system message instead of editing top-level system"}
]
```
