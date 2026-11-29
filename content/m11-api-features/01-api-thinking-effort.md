---
id: api-thinking-effort
title: "Adaptive thinking, effort and task budgets (API)"
minutes: 40
level: advanced
certs: ["CCDV-F:model-selection", "CCDV-F:prompt-context", "CCAR-P:models-context"]
summary: "Configure thinking and effort correctly per model, choose display modes, preserve thinking blocks across turns and tool loops, and use task budgets, per-message effort, fast mode and between_tools."
---

The thinking API changed more between 2025 and 2026 than any other part of the platform. The fixed `budget_tokens` dial is gone on current models; **adaptive thinking** decides how much to think, and **effort** is the knob you turn. Several models reject settings that used to be routine (`{type: "disabled"}` on Opus 5.5 is a 400), defaults moved (Opus 5.5 defaults to `medium` effort), the raw chain of thought is never returned, and thinking blocks are now cryptographically bound to the model and conversation that produced them. This lesson is the API-level reference; what thinking *is* and when it helps is in [thinking and effort concepts](lesson:llm-thinking-effort).

## The two controls: `thinking` and `output_config.effort`

```python
client.messages.create(
    model="claude-opus-5-5",
    max_tokens=64000,
    thinking={"type": "adaptive", "display": "summarized"},   # whether/how to think and show it
    output_config={"effort": "high"},                          # how hard to work overall
    messages=[...],
)
```

- **`thinking`** selects the mode. On current models the on-mode is `{"type": "adaptive"}`: Claude decides per request (and between tool calls, interleaved automatically, no header) whether and how much to think. `display` controls what text you see.
- **`output_config.effort`** (GA, no beta header) is one of `low`, `medium`, `high`, `xhigh`, `max`. It scales thinking depth **and** overall token spend: number of tool calls, preamble, verbosity of confirmations. It lives inside `output_config`, not at the top level.

Effort is the first quality-versus-cost lever after free wins like caching. Lower effort means fewer and more consolidated tool calls, less preamble, terser confirmations, shorter or skipped thinking. Higher effort means deeper reasoning and more thorough exploration.

## Per-model rules: what is accepted, what 400s

| Model | Omit `thinking` | `{type: "adaptive"}` | `{type: "disabled"}` | `budget_tokens` | Effort levels / default |
|---|---|---|---|---|---|
| **Claude Opus 5.5** | Runs adaptive | Accepted | **400 at every effort** | **400** | low to max; **default `medium`** |
| Claude Opus 5 | Runs adaptive | Accepted | Only at effort `high` or below (400 at `xhigh`/`max`) | 400 | low to max; default `high` |
| Opus 4.8 / 4.7 | Runs **without** thinking | Only on-mode | Accepted | 400 | low to max; default `high` |
| **Claude Sonnet 5.5** | Runs adaptive | Accepted | **400**: send `{type: "between_tools"}` instead | 400 | low to max; default `high` (recalibrated) |
| Claude Sonnet 5 | Runs adaptive | Accepted | Accepted | 400 | low to max; default `high` |
| **Claude Haiku 5.5** | Runs adaptive | Accepted | Only at `high` or below | 400 | low to max; **default `medium`** |
| Fable 5 / 5.1 / 5.2, Mythos | Runs adaptive (always on) | Accepted | **400** | 400 | low to max; default `high` |
| Opus 4.6 / Sonnet 4.6 | Set adaptive explicitly | Recommended | Accepted | Deprecated escape hatch | low/medium/high/max |
| Haiku 4.5 and older | No thinking | Not available | n/a | `{type: "enabled", budget_tokens: N}`, min 1024, less than `max_tokens` | Haiku 4.5: no effort |

Exact error on Opus 5.5: `"thinking.type.disabled" is not supported for this model. Use "thinking.type.adaptive" and "output_config.effort" to control thinking behavior.` The budget form gives the same message with `"thinking.type.enabled"`. These are deterministic 400s; never retry them.

### Migrating `budget_tokens` and "thinking off"

| Old pattern | Current replacement |
|---|---|
| `thinking: {type: "enabled", budget_tokens: 32000}` | `thinking: {type: "adaptive"}` + an effort level (start at the model default, sweep) |
| `thinking: {type: "disabled"}` for latency on Opus 5.5 | Omit `thinking`, set `output_config.effort: "low"`; measure TTFT and quality |
| Thinking off on Sonnet 5.5 | Prefer adaptive at `low`; if a route must stay thinking-off, `{type: "between_tools"}` at effort `high` or below |
| A prompt asking the model to "think step by step in the answer" as a substitute for thinking | Remove it; read `display: "summarized"` thinking instead. Prompts that push the model to reproduce internal reasoning can be declined with `stop_details.category: "reasoning_extraction"` |
| Rules like "do not think" | Delete them: the model cannot comply on always-on models, and such rules increase leaked thinking tags |

If you need a token ceiling on Opus 4.6 / Sonnet 4.6 legacy code, `budget_tokens` still works there as a transitional escape hatch; it is removed everywhere newer. When someone asks for "extended thinking with a budget", the current answer is adaptive thinking plus effort (and, for agent loops, a task budget).

### `between_tools` on Sonnet 5.5

`thinking: {"type": "between_tools"}` is Sonnet 5.5's lowest thinking setting: no extended thinking before responding; the short progress notes it writes between tool calls come back as `thinking` blocks with summary text. Constraints, each a 400: effort must be `high` or below; no other field inside `thinking` (`display`, `budget_tokens`, `block_binding`); no per-message effort changes; and **any other model rejects it**, so a router or retry that re-sends the same body to another model must drop the field first.

## Sizing `max_tokens` for thinking

Thinking counts toward `max_tokens` even when its text is not returned. A limit sized for "the visible answer" truncates replies (`stop_reason: "max_tokens"`, sometimes with no visible text at all). For long agentic coding turns, 64K is a reasonable starting point; anything that large needs [streaming](lesson:api-streaming). At a given effort, Opus 5.5 tends to think more per turn than Opus 5, especially at `xhigh` and `max`.

## Display modes: what you see versus what you pay for

| `display` | Behavior | Default on |
|---|---|---|
| `"omitted"` | Thinking blocks arrive with empty `thinking` text (signature still present) | Opus 5.5, Opus 5, Opus 4.8/4.7, Sonnet 5.5, Sonnet 5, Haiku 5.5, Fable/Mythos 5.x |
| `"summarized"` | A readable summary of the reasoning | Opus 4.6 / Sonnet 4.6 (was the default there) |
| `"updates"` (beta `thinking-display-updates-2026-08-18`) | Reasoning hidden; the model's short **progress notes between tool calls** come back as text | Opt-in; Opus 5.5, Sonnet 5.5, Fable 5.x |

Key facts:

- `display` changes **visibility only**: thinking happens and is billed identically under every setting. The raw chain of thought is never exposed on any current model.
- On Opus 5.5, notes longer than a sentence or two that the model writes between tool calls come back as progress-update `thinking` blocks rather than `text` blocks. Under `"omitted"` they are empty, so a UI that renders only `text` goes silent for a long agentic turn. Use `"updates"` and render each non-empty `thinking` block as a status line ahead of the `tool_use` it precedes. A response can contain zero or more of them.
- When a response stops on `max_tokens` or `stop_sequence` shortly after a tool call, the last block can be a progress block whose text is exactly `This part of the response was interrupted before it finished.`; continue by passing the turn back unchanged with tool results.

```typescript title="Progress updates in an agent UI"
const stream = client.beta.messages.stream({
  model: "claude-opus-5-5",
  max_tokens: 64000,
  betas: ["thinking-display-updates-2026-08-18"],
  thinking: { type: "adaptive", display: "updates" },
  tools,
  messages,
});
for await (const event of stream) {
  if (event.type === "content_block_delta" && event.delta.type === "thinking_delta" && event.delta.thinking) {
    ui.setStatus(event.delta.thinking);       // non-empty thinking under "updates" = progress note
  }
}
const message = await stream.finalMessage();
```

## Preserving thinking blocks across turns

**Always pass thinking blocks back unchanged**, with the rest of the assistant turn, on every request. In tool loops this is mandatory for continuity: the model's reasoning before a `tool_use` informs what it does with the `tool_result`. Concretely: append `response.content` verbatim; do not strip, reorder, edit or re-summarize thinking or `redacted_thinking` blocks.

Two bindings apply on Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable/Mythos 5.1+ ("preserved thinking"):

1. **Model binding.** Each block records which model wrote it. A model that cannot read a block has it dropped by the API before the model sees it: the request succeeds and dropped blocks are not billed. Opus 5.5 reads blocks from Opus 5 and earlier Opus/Sonnet/Haiku models, but only Fable/Mythos 5.2 (and on the Claude API, Fable/Mythos 5.1) read Opus 5.5's blocks. So a router switch or refusal fallback from Opus 5.5 to Opus 5 continues **without** Opus 5.5's reasoning. Keep passing blocks back anyway; never strip them yourself.
2. **Conversation binding.** A block's signature records the conversation prefix that produced it: the top-level `system`, the set of `tools`, and every earlier message. If any of that changes and you replay the block, the API rejects the request with 400 `Invalid signature in thinking block ... bound to a different conversation`. This is enforced for accounts created on or after 2026-08-31 on Opus 5.5 and Fable 5.1, and for every account on Fable/Mythos 5.2. Retrying the same body never clears it, and `count_tokens` returns the same 400.

What breaks the prefix: editing or deleting earlier turns (including old tool results), injecting a per-request reminder into an earlier turn and removing it later, rebuilding `system` or `tools` mid-conversation, removing a thinking block from the middle, or a URL that serves different bytes later. What is safe: append-only history, appended `role: "system"` messages, reordering `tools` without changing them, changing parameters outside `system`/`tools`/`messages` (including `effort`, `max_tokens`, `tool_choice`), moving cache markers, and server-side compaction or context editing.

Recovery and testing: strip every `thinking`/`redacted_thinking` block and retry once (a one-time recovery, not a steady state), or send `thinking.block_binding.prefix_mismatch_behavior: "drop_block"` under beta `thinking-binding-controls-2026-08-01`, which drops the first mismatched block and every later one and reports each in a top-level `input_transformations` array. Setting the field (even to `"error"`) opts an older account into enforcement, which is how you test compatibility in CI. The append-only replacements for each kind of edit are tabulated in [conversations](lesson:api-conversations).

```python title="Detect history edits during development"
resp = client.beta.messages.create(
    model="claude-opus-5-5", max_tokens=16000,
    betas=["thinking-binding-controls-2026-08-01"],
    thinking={"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}},
    messages=history,
)
for t in resp.input_transformations or []:
    if t.type == "thinking_dropped" and t.reason == "prefix_binding_mismatch":
        log.error("harness edited history before %s", t.path)   # a bug to fix
```

## Choosing an effort level

| Workload | Starting point | Notes |
|---|---|---|
| Chat, classification, extraction, high-volume routes | `low` | Often holds quality; measure |
| General knowledge work, most coding on Opus 5.5 | `medium` (the Opus 5.5 default) | In Anthropic's testing Opus 5.5 at `medium` beats Opus 5 at `high` on coding and knowledge work |
| Intelligence-sensitive or long-horizon agentic work | `high` | Give the full task spec up front |
| Hard coding/agentic work where you measured a gain | `xhigh` | Use only with evidence |
| Correctness matters far more than cost or time | `max` | Uncapped; measure the ceiling |

Rules of thumb: tune **per route**, not globally; sweep neighboring levels on a sample of real traffic against an eval; set effort explicitly (defaults differ by model, so an unset effort silently changes when you migrate); and to get less thinking, **lower effort before adding "think less" instructions**. Before building a multi-model cascade, test the most capable model at lower effort: it often matches or beats a smaller model at high effort, with one cache namespace. Judge on cost per completed task ([cost engineering](lesson:ctx-cost-latency)).

### Per-message effort without breaking the cache

Changing the **top-level** `effort` between requests invalidates the messages cache (and steers less reliably, since earlier replies were written at the old level). On Opus 5.5, Opus 5, Sonnet 5.5, Haiku 5.5 and Fable/Mythos 5.1+ (thinking on), append an effort-only system message instead (beta `mid-conversation-output-config-2026-07-01`):

```python
messages = history + [
    {"role": "system", "content": [], "output_config": {"effort": "xhigh"}},   # raise for the hard turn
    {"role": "user", "content": "Now design the migration for the sharded tables."},
]
resp = client.beta.messages.create(
    model="claude-opus-5-5", max_tokens=64000,
    betas=["mid-conversation-output-config-2026-07-01"],
    output_config={"effort": "medium"},       # session default stays unchanged
    messages=messages,
)
```

Placed right after a user turn with new input, it applies to that reply; elsewhere it takes effect at the next user turn with new input (a user turn of only `tool_result` blocks does not count). It holds until another such message changes it. Keep it in place on later requests; moving or deleting it invalidates later thinking blocks. Lowering is reliable; raising works best in large jumps.

## Task budgets (beta)

`max_tokens` is a hard per-response cap the model **cannot see**. A **task budget** is the opposite: an advisory token budget for a whole agentic loop that the model **is told about** and paces itself against, wrapping up gracefully instead of being cut off. Supported on Opus 5.5, Opus 5, Sonnet 5.5, Haiku 5.5, Opus 4.8/4.7 and Fable/Mythos 5.x (not Sonnet 5); beta header `task-budgets-2026-03-13`; minimum `total` is 20,000.

```python title="task_budget.py"
with client.beta.messages.stream(
    model="claude-opus-5-5",
    max_tokens=128000,
    betas=["task-budgets-2026-03-13"],
    output_config={"effort": "high", "task_budget": {"type": "tokens", "total": 64000}},
    tools=tools,
    messages=messages,
) as stream:
    response = stream.get_final_message()
```

```typescript title="task_budget.ts"
const response = await client.beta.messages
  .stream({
    model: "claude-opus-5-5",
    max_tokens: 128000,
    betas: ["task-budgets-2026-03-13"],
    output_config: { effort: "high", task_budget: { type: "tokens", total: 64000 } },
    tools,
    messages,
  })
  .finalMessage();
```

Semantics: the server injects a countdown the model sees during generation; the budget counts what Claude generates plus the tool results it reads in this turn, not the full history you resend. **Leave `remaining` unset** in a normal loop (the server tracks it); pass `remaining` only after you compact or rewrite history so the server can no longer derive prior spend. Too tight a budget yields less thorough work, with the model citing the budget. Do not confuse task budgets with Managed Agents session budgets, which are hard, dollar-denominated, platform-enforced caps.

## Fast mode

Fast mode runs the same model at up to 2.5x output tokens per second, at premium pricing. On **Claude Opus 5.5** set `speed: "fast"` as a top-level parameter, no beta header, at $8 / $40 per MTok (2x standard), on the Claude API, Managed Agents, Claude Models on Google Cloud (Anthropic managed), and Foundry (where it is a separate `claude-opus-5-5-fast` deployment and you omit `speed`). Fable 5.2 supports it at $16 / $80; Opus 5 is a research preview behind beta `fast-mode-2026-02-01`.

```python
resp = client.messages.create(model="claude-opus-5-5", max_tokens=4096, speed="fast", messages=msgs)
print(resp.usage.speed)          # which speed actually served the request
```

Fast mode has its own rate limits (`anthropic-fast-*` headers). On a fast-mode 429, wait per `retry-after` or drop `speed` to fall back to standard; switching speed invalidates the prompt cache. Not available with Batches or Priority Tier. Use it where a human is waiting on long outputs and the premium is justified; latency trade-offs are in [cost and latency](lesson:ctx-cost-latency).

:::exam What the exams probe here
CCDV-F model-selection items test that effort lives in `output_config`, that adaptive thinking replaces `budget_tokens` on current models, that thinking tokens are billed as output and count toward `max_tokens`, and when to raise or lower effort. Typical distractors: "set `budget_tokens: 32000` on Opus 5.5", "disable thinking on Opus 5.5 to cut latency" (a 400; lower effort instead), "display: omitted reduces cost" (it does not), and "strip thinking blocks before resending to save tokens".
:::

:::key Key takeaways
- On current models: `thinking: {type: "adaptive"}` (or omit) plus `output_config.effort`. `budget_tokens` 400s; `disabled` 400s on Opus 5.5, Sonnet 5.5 and Fable.
- Opus 5.5 and Haiku 5.5 default to `medium` effort; set effort explicitly and sweep per route.
- `display` controls visibility only; `omitted` is the default on current models; `updates` shows progress between tool calls.
- Pass thinking blocks back unchanged; keep histories append-only or replayed blocks 400 on enforced accounts.
- Task budgets are model-visible loop budgets (min 20K, beta); `max_tokens` is an invisible hard cap.
- Per-message effort changes avoid cache invalidation; fast mode is `speed: "fast"` at 2x price on Opus 5.5.
:::

```quiz
[
  {"q": "Code migrated from claude-opus-5 sends thinking={'type': 'disabled'} to claude-opus-5-5 for a latency-sensitive route and gets a 400. What is the correct change?", "options": ["Send thinking={'type': 'between_tools'} instead", "Omit thinking; set effort to low", "Send budget_tokens=1024 as the minimum budget", "Keep disabled and add the fast-mode beta header"], "answer": 1, "explain": "Opus 5.5 always thinks; disabled and budget_tokens both 400. Effort is the control: low keeps thinking short. between_tools is accepted only by Sonnet 5.5."},
  {"q": "A team sets display: 'omitted' on claude-opus-5-5 expecting lower bills. What actually happens?", "options": ["Thinking is skipped entirely, cutting costs", "Thinking still runs and is billed; text is hidden", "Thinking tokens are billed at the input rate", "The request fails; omitted requires a beta"], "answer": 1, "explain": "display controls visibility only. Thinking tokens are output tokens, billed the same under every display mode. omitted is already the default on Opus 5.5."},
  {"q": "An agent loop on an account created in September 2026 edits an old tool_result to remove PII, then resends the history with thinking blocks to claude-opus-5-5. What happens?", "options": ["It succeeds; the prompt cache simply misses", "A 400: later thinking is bound to the old prefix", "The API silently drops just the edited tool_result", "The model re-thinks the affected turns for free"], "answer": 1, "explain": "Preserved thinking binds blocks to the prefix that produced them. On enforced accounts, editing earlier content and replaying later blocks is a 400. Use server-side context editing, or drop_block / strip-and-retry once."},
  {"q": "What distinguishes a task budget from max_tokens?", "options": ["Task budgets are hard caps, while max_tokens is only advisory", "The model sees and paces to a task budget; max_tokens is hidden", "Task budgets count input tokens only, never generated output", "max_tokens spans the whole agent loop, task budgets one reply"], "answer": 1, "explain": "A task budget is an advisory, model-visible countdown for an agentic loop (beta, min 20,000). max_tokens is an enforced per-response cap the model is not told about."},
  {"q": "Midway through a cached conversation, you want one hard turn at xhigh effort on claude-opus-5-5 without invalidating the messages cache. How?", "options": ["Change top-level output_config.effort just for that request", "Append an effort-only role: system message (beta)", "Add 'think very hard about this' to the user message", "Start a separate conversation configured at xhigh effort"], "answer": 1, "explain": "A role: system message with empty content and output_config.effort (beta mid-conversation-output-config-2026-07-01) changes effort without touching the cached prefix. A top-level change invalidates the messages cache."},
  {"q": "A router re-sends a failed claude-sonnet-5-5 request body, which includes thinking: {type: 'between_tools'}, to claude-opus-5-5. What happens?", "options": ["It works; between_tools is a model-agnostic mode", "A 400: no model except Sonnet 5.5 accepts it", "Opus 5.5 silently converts it to adaptive thinking", "It works as long as effort is high or below"], "answer": 1, "explain": "between_tools is Sonnet 5.5-only; every other model rejects it. Routers must drop the field before switching models."}
]
```

```flashcards
[
  {"front": "Where does effort go in the request?", "back": "`output_config: {effort: \"low\"|\"medium\"|\"high\"|\"xhigh\"|\"max\"}`; GA, no beta header"},
  {"front": "Opus 5.5 default effort", "back": "`medium` (Opus 5 and most others default to `high`)"},
  {"front": "What replaces budget_tokens on current models?", "back": "`thinking: {type: \"adaptive\"}` plus effort; budget_tokens is a 400 on Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable"},
  {"front": "How to turn thinking off on Sonnet 5.5", "back": "`thinking: {type: \"between_tools\"}` at effort high or below, no other thinking fields; or prefer adaptive at low effort"},
  {"front": "Default thinking display on current models", "back": "`\"omitted\"`: thinking blocks have empty text; billing unchanged"},
  {"front": "Beta for progress-update display", "back": "`thinking-display-updates-2026-08-18` with `display: \"updates\"`"},
  {"front": "Task budget essentials", "back": "beta `task-budgets-2026-03-13`; `output_config.task_budget: {type: \"tokens\", total}`; min 20,000; leave `remaining` unset normally"},
  {"front": "Beta for per-message effort", "back": "`mid-conversation-output-config-2026-07-01`: role system, empty content, output_config.effort"},
  {"front": "drop_block control", "back": "`thinking.block_binding.prefix_mismatch_behavior: \"drop_block\"` under beta `thinking-binding-controls-2026-08-01`; reports drops in input_transformations"},
  {"front": "Fast mode on Opus 5.5", "back": "Top-level `speed: \"fast\"`, no beta; $8/$40 per MTok; own rate limits; `usage.speed` reports it"}
]
```
