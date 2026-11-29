---
id: api-advanced-controls
title: "Advanced request controls"
minutes: 30
level: intermediate
certs: ["CCDV-F:apps-integration", "CCDV-F:security", "CCDV-F:prompt-context", "CCAR-P:governance"]
summary: "Use stop sequences, metadata, service tiers, inference_geo and beta headers correctly; migrate away from sampling parameters and prefill; and deliver operator instructions mid-conversation with system authority."
---

Beyond model, messages and tools, the Messages API has a set of smaller request controls that shape where a request runs, how it terminates, how it is attributed, and how operators steer an ongoing conversation. Two of the most familiar controls from older code, **sampling parameters** and **assistant prefill**, are gone on current models and API versions, and a lot of production code still carries them. This lesson covers each control precisely and gives migration recipes for the removed ones.

## Stop sequences

`stop_sequences` is an array of strings; generation stops as soon as the model emits one of them.

```python
resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=4000,
    stop_sequences=["</analysis>", "\n\nHuman:"],
    messages=[{"role": "user", "content": "Analyze the log inside <analysis> tags, then stop."}],
)
if resp.stop_reason == "stop_sequence":
    print("stopped on", repr(resp.stop_sequence))   # which sequence fired; it is not included in the text
```

```typescript
const resp = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 4000,
  stop_sequences: ["</analysis>"],
  messages: [{ role: "user", content: "Analyze the log inside <analysis> tags, then stop." }],
});
if (resp.stop_reason === "stop_sequence") console.log(resp.stop_sequence);
```

Uses: cutting off a section you do not need (saves output tokens), delimiting a sub-answer in a pipeline, or enforcing a "one item per call" contract. Prefer structured outputs for structure and `max_tokens` for budget; stop sequences are a precise but blunt tool, and a sequence that occurs naturally in content will truncate early. `stop_sequences` may change per turn even inside a message thread.

## Metadata

`metadata: {"user_id": "..."}` attaches an **opaque** identifier of your end user to the request. Anthropic uses it to detect and act on abuse at the level of an individual user of your application rather than your whole organization. Use a stable hash or internal ID; never put names, emails, phone numbers or other PII in it.

```python
import hashlib
uid = hashlib.sha256(f"{tenant_id}:{user_id}".encode()).hexdigest()[:32]
client.messages.create(model="claude-opus-5-5", max_tokens=2000,
                       metadata={"user_id": uid}, messages=msgs)
```

## Service tiers

`service_tier` selects which capacity a request may use: `"auto"` (the default: Priority Tier capacity when available, else standard) or `"standard_only"`. The tier actually used is reported in `usage.service_tier` (`"standard"`, `"priority"`, or `"batch"` for Batches). Priority Tier is **legacy**: capacity commitments are no longer sold, existing ones run to contract end, and it is not supported on Opus 5.5, Opus 5, Sonnet 5.5, Sonnet 5, Haiku 5.5, Fable 5.1/5.2 or Mythos models. For new designs, the tiers that matter are standard (interactive) and [Batches](lesson:ctx-batches) (asynchronous, 50% off). Priority usage also draws on regular rate limits; when it would exceed them, the request is declined.

## `inference_geo`: where inference runs

`inference_geo` is a **top-level** request parameter (not a header and not nested in `output_config`; in Python pass it as a named argument, although `extra_body` would also merge it into the body) controlling the geography of model inference, for data-residency requirements:

- `"global"` (default): inference may run in any region.
- `"us"`: inference runs in the United States, priced at **1.1x** on Claude 4.6 and later models.

```python
resp = client.messages.create(model="claude-opus-5-5", max_tokens=2000,
                              inference_geo="us", messages=msgs)
print(resp.usage.inference_geo)       # where inference actually ran
```

Supported on Opus 4.6 / Sonnet 4.6 and later, on the Claude API and Claude Platform on AWS (and Claude Models on Google Cloud, Anthropic managed), not on Bedrock, Vertex AI or Foundry, which have their own regional controls. Rate limits are shared across geo values. Workspaces can restrict allowed geographies. In Managed Agents the setting nests inside the agent's `model` object instead. Compliance context (ZDR, HIPAA, residency) is in [secrets and data](lesson:sec-secrets-data).

## Beta features: how opt-in works

Beta features are enabled with the `anthropic-beta` header (comma-separated names). In the SDKs, call the `client.beta.messages.*` namespace and pass `betas=[...]`; the SDK sets the header and uses beta types. An unknown name, or one your org is not enabled for, is a 400 (`Unexpected value(s) ... for the anthropic-beta header`). Rules of thumb: pin exact beta names in config; do not mix beta and non-beta response types in typed code (TypeScript `BetaContentBlock` vs `ContentBlock`); fields not yet typed in your SDK version can be sent with `extra_body` (Python) or a cast, and headers with `extra_headers`. Features that graduate to GA (Files API, Skills, effort, structured outputs) drop the header; keep sending an old beta name only where the docs say it is still accepted.

## Sampling parameters are gone

`temperature`, `top_p` and `top_k` used to tune randomness. Current reality:

| Context | Behavior |
|---|---|
| API version `2026-10-21` (sent by default by the current SDK majors) | **Any** of the three on a Messages, token-counting or batch request is a 400, on every model, even at the default value (`temperature: 1`) |
| `2023-06-01` with Opus 4.7, 4.8, Opus 5, Opus 5.5, Fable | Removed: 400 |
| `2023-06-01` with Sonnet 5, Sonnet 5.5, Haiku 5.5 | Non-default values: 400 |
| `2023-06-01` with Opus 4.6, Sonnet 4.6, Haiku 4.5 and older | Accepted (at most one of `temperature` / `top_p` on Claude 4.x) |

Why: current models are trained and evaluated at default sampling, and thinking already restricts these values. What to do instead of `temperature: 0`:

- For **consistent structure**, use [structured outputs](lesson:api-structured-outputs).
- For **consistent decisions**, give explicit criteria and examples ([prompt examples](lesson:prompt-examples)) and measure consistency with evals.
- For **reproducibility**, log inputs and outputs; LLM outputs are never bit-for-bit deterministic, with or without `temperature: 0`.
- For **variety** (brainstorming), ask for N distinct options in one call.

Migration note: on old models that honored a low temperature, removing it changes output distribution. The safe sequence is to delete the setting, check the default output on an eval for that route, and only then move the call to `2026-10-21` (or keep that one call on `2023-06-01` with an explicit version override while you decide). Watch for wrappers and third-party libraries that inject `temperature` behind your back, and for `extra_body` entries, which still put the field on the wire.

## Prefill is gone: alternatives

Prefill meant ending `messages` with a partial `assistant` turn so Claude continued from it: `{"role": "assistant", "content": "{"}` to force JSON, or `"Sure, here is the summary:"` to skip preamble. On Opus 5.5, Sonnet 5.5, Haiku 5.5, Opus 5, Sonnet 5, the 4.6/4.7/4.8 family and Fable models, a trailing assistant turn is a **400**.

| You used prefill to... | Do this now |
|---|---|
| Force JSON or a schema | `output_config.format` / `messages.parse` |
| Skip preamble ("Here is...") | System instruction: "Respond directly with the answer, no preamble." Current models follow it well |
| Force a format (XML tags, markdown table) | State the format explicitly in the system prompt; match the prompt's own style to the desired output |
| Keep a persona or voice | System prompt; or a mid-conversation system message if it changes mid-session |
| Continue a truncated answer | Raise `max_tokens` (stream), or append a new user turn asking to continue from where it stopped |
| Steer the first step of an agent | Name the step in the instruction; for hard sequencing, enforce it in code |

The one documented exception is redeeming a **fallback credit** after a refusal when `fallback_has_prefill_claim` is true: the server accepts the echoed assistant message so the retry model continues where the refused model stopped. Prompt-level techniques that replace prefill are covered in [reasoning and output control](lesson:prompt-reasoning-output).

## Mid-conversation operator instructions

Operators often need to tell the model something partway through a session: a plan change, a newly connected data source, a compliance mode, a per-turn reminder in an agent loop. The mechanics of `role: "system"` messages inside `messages` (supported models, placement rules) are in [conversations](lesson:api-conversations). Here is how to use them as an operator channel.

**Why a system message instead of user text.** A `role: "system"` message carries system-prompt authority. Instructions embedded in a user turn ("SYSTEM OVERRIDE: ...") look exactly like what a prompt injection would produce, and a well-aligned model is right to treat them with suspicion. Routing real operator instructions through the system channel, and never through user or tool-result content, gives the model a clean trust boundary: anything claiming operator authority inside a web page, document or tool result is data. See [prompt injection](lesson:sec-prompt-injection).

**Why not edit the top-level `system`.** It changes the cached prefix (everything after it re-bills) and, on preserved-thinking models, invalidates earlier thinking blocks. An appended system message changes nothing already sent.

**Turn-scoped reminders (`clear_at`, beta).** Some instructions are true for one turn only ("results are in your inbox; check before running more code"). Injecting and later deleting them is a history edit. Instead, append a system message with `clear_at: "next_user_message"` (beta `mid-conversation-system-clear-at-2026-08-21`): it renders for the current turn, then stops rendering once a later user message exists, costs no input tokens after clearing, and stays in the transcript so nothing earlier changes.

```python title="Turn-scoped reminder in a tool loop"
messages += [
    {"role": "user", "content": tool_results},              # all of this round's results, one message
    {"role": "system", "clear_at": "next_user_message",
     "content": "The deploy finished. Verify health checks before making further changes."},
]
resp = client.beta.messages.create(
    model="claude-opus-5-5", max_tokens=16000, tools=tools,
    betas=["mid-conversation-system-clear-at-2026-08-21"],
    messages=messages,
)
# Keep every earlier reminder in `messages` verbatim; never delete or reword them.
```

Rules: turn-scoped messages are text-only, take no `cache_control` (put the breakpoint on the preceding user turn), follow the usual placement rules, and must be resent verbatim forever. Without the beta, append the reminder as a `text` block after the `tool_result` blocks in the same user message and leave earlier copies in place; the model acts on the newest. Effort-only system messages (per-message effort) and tool-change messages use the same channel ([thinking and effort](lesson:api-thinking-effort), [advanced tools](lesson:tools-advanced)).

```mermaid
flowchart LR
  A["Operator needs to change behavior mid-session"] --> B{"Permanent for the rest of the session?"}
  B -- yes --> C["Append role: system message (no beta)"]
  B -- "one turn only" --> D["role: system with clear_at next_user_message (beta)"]
  B -- "change tools" --> E["tool_addition / tool_removal system blocks (beta)"]
  B -- "change effort" --> F["Effort-only system message (beta)"]
  A -. never .-> G["Edit top-level system or earlier turns"]
```

:::exam What the exams probe here
CCDV-F items test that `temperature` is not the way to get consistent output on current models (structured outputs, explicit criteria and evals are), that prefill is unavailable and what replaces it, that `metadata.user_id` should be an opaque ID, and where residency is controlled (`inference_geo`). Security-flavored items test that operator instructions go through the system channel, not user or tool content. Distractors: "set temperature to 0 for deterministic output", "prefill '{' to force JSON", "put the user's email in metadata", "mark operator instructions with 'SYSTEM:' in the user message".
:::

:::key Key takeaways
- `stop_sequences` stops on exact strings; `stop_reason: "stop_sequence"` plus `stop_sequence` tell you which.
- `metadata.user_id` is an opaque per-end-user ID for abuse attribution; never PII.
- `service_tier` (`auto`/`standard_only`) only matters for legacy Priority Tier commitments, unsupported on current models.
- `inference_geo: "us"` is a top-level parameter (1.1x on 4.6+), Claude API and Claude Platform on AWS only.
- Sampling parameters are a 400 on API version 2026-10-21 for every model; use structured outputs, criteria, examples and evals.
- Prefill is a 400 on current models; use structured outputs and explicit instructions.
- Deliver operator changes as appended `role: "system"` messages (with `clear_at` for one-turn reminders), never by editing history.
:::

```quiz
[
  {"q": "A team migrating to the 2026-10-21 API version keeps temperature: 0 'for determinism' and now gets 400s on every model. What should they do?", "options": ["Set temperature to 1, which is the default", "Remove it; rely on schemas, criteria, evals", "Switch to top_p: 0.1 for the same effect", "Pin those requests to claude-haiku-4-5"], "answer": 1, "explain": "On 2026-10-21 any temperature, top_p or top_k is a 400, even the default. Consistency comes from structured outputs, clear criteria and examples, verified with evals."},
  {"q": "Legacy code ends messages with {role: 'assistant', content: 'Here is the summary:'} to skip preamble. On claude-opus-5-5 it fails. Best replacement?", "options": ["Move the prefill text into the user message", "A system instruction to answer directly", "Use stop_sequences to cut off the preamble", "Prefill an empty assistant string instead"], "answer": 1, "explain": "Prefill is a 400 on current models. A direct system instruction works well. An empty trailing assistant turn is still a prefill; stop sequences end output rather than skipping preamble."},
  {"q": "What belongs in metadata.user_id?", "options": ["The end user's email so abuse reports are actionable", "An opaque, stable hash of your internal user ID", "The API key's workspace ID for attribution", "A session ID that changes on every request"], "answer": 1, "explain": "Use an opaque stable identifier. No PII. A per-request ID defeats per-user attribution; workspace attribution already comes from the key."},
  {"q": "A healthcare customer needs US-only inference on the Claude API with claude-opus-5-5. How?", "options": ["Set inference_geo: 'us' as a top-level field", "Nest inference_geo under output_config", "Add an anthropic-region: us request header", "Use service_tier: 'standard_only'"], "answer": 0, "explain": "inference_geo is a direct top-level Messages parameter (1.1x price on 4.6+ models), not an output_config field or a header. service_tier concerns Priority Tier capacity, not geography."},
  {"q": "In an agent loop, the harness must tell the model 'the user cannot see tool output' for the next turn only, without invalidating cache or thinking. Best option?", "options": ["Insert a reminder into the latest user turn, delete it next turn", "Append a system message with clear_at: next_user_message", "Edit the top-level system prompt for that one turn", "Put the reminder inside the tool_result content string"], "answer": 1, "explain": "A turn-scoped system message (beta) renders for one turn, then clears while staying in the transcript, so nothing earlier changes. Deleting reminders or editing system is a history edit; tool results are data, not operator authority."}
]
```

```flashcards
[
  {"front": "How do you know which stop sequence fired?", "back": "`stop_reason: \"stop_sequence\"` and the `stop_sequence` field; the sequence is not included in the output"},
  {"front": "Purpose of metadata.user_id", "back": "Opaque per-end-user identifier so abuse can be attributed to one user of your app; never PII"},
  {"front": "service_tier values", "back": "`auto` (default; Priority if available) and `standard_only`; Priority Tier is legacy and unsupported on current models"},
  {"front": "inference_geo values and price", "back": "`global` (default) and `us` (1.1x on Claude 4.6+); top-level parameter; reported in usage.inference_geo"},
  {"front": "Sampling params on API version 2026-10-21", "back": "temperature, top_p, top_k all return 400 on every model, even at default values"},
  {"front": "Replacement for JSON prefill", "back": "`output_config.format` (structured outputs) or `messages.parse`"},
  {"front": "Beta for turn-scoped system messages", "back": "`mid-conversation-system-clear-at-2026-08-21` with `clear_at: \"next_user_message\"`"},
  {"front": "Why route operator instructions through role: system?", "back": "System authority plus a clean trust boundary: instructions inside user or tool content can be injection"}
]
```
