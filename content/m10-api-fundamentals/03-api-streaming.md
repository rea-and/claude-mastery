---
id: api-streaming
title: "Streaming"
minutes: 30
level: intermediate
certs: ["CCDV-F:apps-integration", "CCDV-F:model-selection", "CCAR-P:integration"]
summary: "Consume the Messages API as server-sent events: every event and delta type, the SDK stream helpers, streaming as a timeout strategy for long outputs, mid-stream errors and responsive streaming UX."
---

Streaming is not only a UX nicety. On current models a single hard request can think for minutes and emit tens of thousands of tokens; a non-streaming HTTP request that sits idle that long gets cut by proxies, load balancers and the SDKs' own guards. Streaming keeps the connection alive, gets the first token to the user in hundreds of milliseconds instead of after the whole answer, and lets you react to tool calls and stop reasons as they happen. The default for anything with long input, long output or a high `max_tokens` is: stream, and call `get_final_message()` / `finalMessage()` if you do not need the individual events.

## How it works on the wire

Set `"stream": true` (or use the SDK's `.stream()` helper) and the response becomes a `text/event-stream` of server-sent events. Each event has a name and a JSON `data` payload.

```mermaid
sequenceDiagram
  participant C as Client
  participant API as "Messages API"
  C->>API: "POST /v1/messages (stream: true)"
  API-->>C: message_start (id, model, usage so far)
  API-->>C: content_block_start index 0 (thinking)
  API-->>C: content_block_delta thinking_delta / signature_delta
  API-->>C: content_block_stop index 0
  API-->>C: content_block_start index 1 (text)
  loop tokens
    API-->>C: content_block_delta text_delta
  end
  API-->>C: content_block_stop index 1
  API-->>C: message_delta (stop_reason, cumulative usage)
  API-->>C: message_stop
  Note over C,API: ping events can appear anywhere, an error event can arrive after HTTP 200
```

| Event | Fires | Payload highlights |
|---|---|---|
| `message_start` | once, first | A `message` object with `id`, `model`, empty `content`, initial `usage` (input tokens) |
| `content_block_start` | per block | `index` and the block skeleton (`text`, `thinking`, `tool_use` with `id`/`name`, `server_tool_use`, or a complete server-tool result block) |
| `content_block_delta` | many per block | `index` and a typed `delta` (table below) |
| `content_block_stop` | per block | `index`; the block is complete |
| `message_delta` | near the end | top-level changes: `stop_reason`, `stop_sequence`, and **cumulative** `usage` (output tokens so far) |
| `message_stop` | once, last | end of stream |
| `ping` | any time | keep-alive; ignore |
| `error` | any time | e.g. `overloaded_error` mid-stream, even though the HTTP status was 200 |

Delta types inside `content_block_delta`:

| `delta.type` | Belongs to | Contains |
|---|---|---|
| `text_delta` | `text` blocks | `text` fragment |
| `input_json_delta` | `tool_use` / `server_tool_use` | `partial_json` string fragment of the tool input; concatenate and parse at `content_block_stop` |
| `thinking_delta` | `thinking` blocks | reasoning summary fragment (empty-text blocks under the default display) |
| `signature_delta` | `thinking` blocks | the signature, sent just before the block stops |
| `citations_delta` | `text` blocks | one citation to append to the current text block's `citations` |

Two details matter for correctness. First, `usage` in `message_delta` is **cumulative**, not incremental: overwrite, do not add. Second, `stop_reason` is unknown until `message_delta`; anything you do on tool calls must wait for the block to stop (and ideally for the stop reason).

```text title="Raw SSE (abridged)"
event: message_start
data: {"type":"message_start","message":{"id":"msg_01...","type":"message","role":"assistant","model":"claude-opus-5-5","content":[],"usage":{"input_tokens":25,"output_tokens":1}}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}

event: content_block_stop
data: {"type":"content_block_stop","index":0}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":12}}

event: message_stop
data: {"type":"message_stop"}
```

## The SDK helpers

You should almost never parse SSE by hand. The SDK stream helpers accumulate every delta into a correct `Message`, expose convenient iterators, and surface errors as typed exceptions.

### Python

```python title="stream_basic.py"
import anthropic

client = anthropic.Anthropic()

with client.messages.stream(
    model="claude-opus-5-5",
    max_tokens=64000,
    messages=[{"role": "user", "content": "Write a design doc for a rate limiter."}],
) as stream:
    for text in stream.text_stream:          # just the text deltas
        print(text, end="", flush=True)
    final = stream.get_final_message()       # fully accumulated Message

print("\n", final.stop_reason, final.usage.output_tokens)
```

Iterate `for event in stream:` instead of `text_stream` when you need block-level events (thinking, tool use, citations). The low-level alternative, `client.messages.create(..., stream=True)`, yields raw events with lower memory overhead but does **no** accumulation; you rebuild the message yourself. Async: `async with async_client.messages.stream(...)` and `async for`.

### TypeScript

```typescript title="stream_basic.ts"
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();

const stream = client.messages.stream({
  model: "claude-opus-5-5",
  max_tokens: 64000,
  messages: [{ role: "user", content: "Write a design doc for a rate limiter." }],
});

stream.on("text", (delta) => process.stdout.write(delta));

const final = await stream.finalMessage(); // resolves with the complete Message
console.log("\n", final.stop_reason, final.usage.output_tokens);
```

Use `for await (const event of stream)` for typed events. Do **not** wrap `.on("message")` / `.on("error")` in a hand-made `new Promise()`; `finalMessage()` already handles completion, error and abort.

### Handling every block type

```python title="stream_blocks.py"
with client.messages.stream(
    model="claude-opus-5-5",
    max_tokens=64000,
    thinking={"type": "adaptive", "display": "summarized"},
    messages=[{"role": "user", "content": "Is 2^61 - 1 prime? Explain briefly."}],
) as stream:
    for event in stream:
        if event.type == "content_block_start":
            kind = event.content_block.type
            if kind == "thinking":
                print("\n[thinking]")
            elif kind == "text":
                print("\n[answer]")
            elif kind == "tool_use":
                print(f"\n[tool call: {event.content_block.name}]")
        elif event.type == "content_block_delta":
            d = event.delta
            if d.type == "thinking_delta":
                print(d.thinking, end="", flush=True)
            elif d.type == "text_delta":
                print(d.text, end="", flush=True)
            elif d.type == "input_json_delta":
                pass  # accumulate; parse only after content_block_stop
    message = stream.get_final_message()
```

```typescript title="stream_blocks.ts"
for await (const event of stream) {
  if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
    console.log(`\n[tool call: ${event.content_block.name}]`);
  } else if (event.type === "content_block_delta") {
    if (event.delta.type === "thinking_delta") process.stdout.write(event.delta.thinking);
    if (event.delta.type === "text_delta") process.stdout.write(event.delta.text);
  }
}
const message = await stream.finalMessage();
```

## Streaming as a timeout strategy

| Situation | Non-streaming | Streaming |
|---|---|---|
| `max_tokens` around 16K, moderate input | Fine | Fine |
| `max_tokens` 64K to 128K | SDK raises before sending (estimates more than ~10 minutes) unless you override the timeout | Required |
| Long agentic turn at high effort | Idle connection risks being dropped by intermediaries | Keep-alive pings hold the connection |
| You only need the final result | `create()` | `stream()` + `get_final_message()`: same result, timeout-safe |

SDK timeout facts worth memorizing: the default is 10 minutes; units differ (Python and Ruby in **seconds**, TypeScript in **milliseconds**); timeouts are retried, so worst-case wall clock is `timeout x (max_retries + 1)`. The Python SDK refuses large non-streaming requests with a `ValueError` rather than letting them hang. Override per call with `client.with_options(timeout=...)` (Python) or the second options argument (TypeScript), but the robust fix is streaming.

## Errors and interruptions mid-stream

A stream can fail in three places, and each needs different handling:

1. **Before the stream opens** (4xx/5xx status): ordinary typed exceptions; the SDK retries retryable ones automatically.
2. **After HTTP 200, as an `error` event** (for example `overloaded_error`): the SDK raises when it reads the event. Automatic retries do not apply to a stream that already started delivering content.
3. **Connection drop mid-stream**: you hold partial content and no `message_stop`.

There is no "resume from byte N". Prefilling the partial answer as a trailing assistant turn is not an option either: current models reject prefill. The correct recovery is to **re-issue the request** (bounded, with backoff) and, in UIs, replace the partial output rather than appending to it. Treat any partial content without a final `stop_reason` as incomplete, never as an answer.

```python title="Retrying a broken stream"
import time, anthropic

def stream_with_retry(params: dict, attempts: int = 3):
    for i in range(attempts):
        try:
            with client.messages.stream(**params) as s:
                for text in s.text_stream:
                    yield ("delta", text)
                yield ("final", s.get_final_message())
                return
        except (anthropic.APIConnectionError, anthropic.InternalServerError) as e:
            if i == attempts - 1:
                raise
            yield ("reset", None)            # tell the UI to clear partial text
            time.sleep(2 ** i)
```

A refusal can also happen mid-stream: the stream ends with `stop_reason: "refusal"` after partial output. Discard the partial; do not show it as complete. With server-side fallbacks enabled, the fallback model continues on the **same** stream after a `fallback` content block (see [errors and stop reasons](lesson:api-errors-limits)).

## Streaming UX that feels fast

- **Time to first token (TTFT)** is what users perceive. Streaming makes it visible; [latency engineering](lesson:ctx-cost-latency) covers how to shrink it (smaller prompts, caching, lower effort, fast mode).
- **Thinking looks like silence.** On Opus 5.5 the default `display` is `"omitted"`: thinking blocks stream with empty text, which reads as a long pause before the answer. If you show reasoning, request `display: "summarized"`; if you only want progress, use `display: "updates"` (beta) to get short notes between tool calls. Configuration lives in [thinking and effort](lesson:api-thinking-effort).
- **Render incrementally but sanely.** Buffer a few tokens before touching the DOM; re-render markdown on a cadence rather than per delta; avoid layout thrash with code blocks that open but have not closed.
- **Let users cancel.** Closing the stream (exiting the context manager, `stream.abort()` / an `AbortController` in TypeScript) stops generation; you pay for tokens already generated.
- **Proxy through your backend.** Never ship an API key to a browser. Your server opens the stream to Claude and relays text deltas to the client over SSE or WebSockets, which is also where you enforce auth, quotas and logging.

```typescript title="Relaying deltas to a browser (Node, simplified)"
app.get("/chat/stream", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  const stream = client.messages.stream({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    messages: await loadHistory(req.query.conversationId as string),
  });
  req.on("close", () => stream.abort());               // user navigated away
  stream.on("text", (t) => res.write(`data: ${JSON.stringify({ t })}\n\n`));
  const final = await stream.finalMessage();
  await saveAssistantTurn(final);                        // persist full content blocks
  res.write(`data: ${JSON.stringify({ done: true, stop: final.stop_reason })}\n\n`);
  res.end();
});
```

## Streaming tool calls: eager input streaming (concept)

By default the API buffers and validates each tool-input parameter before emitting any `input_json_delta` for it. For a tool whose input is a whole file or document, that means a long silent gap followed by a burst. Setting `eager_input_streaming: true` on a client tool streams those fragments as they are generated, at the cost that the server no longer validates them: your code must validate the parsed input against the schema, and must not run a tool whose input was cut off by `max_tokens` or a refusal. The full pattern, including guards and retries, is in [Tool Runner and the manual agent loop](lesson:tools-runner-loops).

:::exam What the exams probe here
CCDV-F items ask when to stream (long outputs, large `max_tokens`, interactive UX, avoiding timeouts), which event carries `stop_reason` (`message_delta`), and how to get a complete message from a stream (`get_final_message()` / `finalMessage()`). A common distractor is "increase the timeout to 60 minutes" as the primary fix for long generations, or "parse the stream yourself with string matching" instead of using SDK helpers.
:::

:::key Key takeaways
- Default to streaming for long inputs, long outputs or high `max_tokens`; use `get_final_message()` / `finalMessage()` when you only need the result.
- Events: `message_start`, `content_block_start/delta/stop`, `message_delta` (stop_reason, cumulative usage), `message_stop`, plus `ping` and `error`.
- Delta types: `text_delta`, `input_json_delta`, `thinking_delta`, `signature_delta`, `citations_delta`.
- Errors can arrive after HTTP 200; a broken stream cannot be resumed, so re-issue the request and discard partial output.
- Default thinking display on Opus 5.5 streams empty thinking; choose `summarized` or `updates` deliberately.
- Relay streams through your backend; never expose keys to the browser.
:::

```quiz
[
  {"q": "Which streaming event tells you why generation stopped?", "options": ["content_block_stop", "message_delta", "message_stop", "message_start"], "answer": 1, "explain": "`message_delta` carries `stop_reason`, `stop_sequence` and cumulative usage. `message_stop` only signals the end; `content_block_stop` ends one block."},
  {"q": "A Python job requests max_tokens=100000 with messages.create() and gets a ValueError before any network call. What is the right fix?", "options": ["Lower max_tokens to 4096 and retry", "Use messages.stream() with get_final_message()", "Set max_retries=0 so the guard is skipped", "Add an anthropic-beta streaming header to the call"], "answer": 1, "explain": "The SDK refuses non-streaming requests it estimates will exceed about 10 minutes. Streaming with the final-message helper gives the same result without the timeout risk. Lowering max_tokens risks truncation; no beta header exists for streaming."},
  {"q": "Your stream handler sums `usage.output_tokens` from every message_delta event and reports inflated costs. Why?", "options": ["Its usage is cumulative: overwrite it, never sum it", "output_tokens in message_delta includes input tokens", "ping events also carry usage that gets double-counted", "The API counts thinking tokens twice in each delta"], "answer": 0, "explain": "Usage in `message_delta` is cumulative. Take the latest value (or read `get_final_message().usage`)."},
  {"q": "Mid-stream, after 600 tokens of text, the connection drops. What should a chat UI do?", "options": ["Show the 600 tokens as the final answer", "Send the partial text back as an assistant prefill and ask the model to continue", "Re-issue the request with backoff and replace the partial output", "Wait for the API to resend the missing events"], "answer": 2, "explain": "Streams cannot be resumed, and prefill is rejected on current models. Re-issue the request and treat the partial as incomplete."},
  {"q": "Users complain that responses from claude-opus-5-5 'hang' for many seconds before any text appears, though the stream is open. What is the most likely explanation?", "options": ["Streaming is disabled for Opus models by default", "It is thinking, and default display sends empty thinking", "message_start is delayed by organization rate limits", "The SDK buffers the entire response before emitting"], "answer": 1, "explain": "Opus 5.5 always thinks, and the default `display: omitted` sends thinking blocks without text. Use `summarized` or `updates` to show reasoning or progress, or lower effort to shorten thinking."}
]
```

```flashcards
[
  {"front": "SSE event order for a simple text response", "back": "message_start, content_block_start, content_block_delta (xN), content_block_stop, message_delta, message_stop"},
  {"front": "Delta type for tool input fragments", "back": "`input_json_delta` with `partial_json`; concatenate and parse at content_block_stop"},
  {"front": "Is message_delta usage incremental or cumulative?", "back": "Cumulative: overwrite, never sum"},
  {"front": "Python helper to get the complete message from a stream", "back": "`stream.get_final_message()` (TypeScript: `await stream.finalMessage()`)"},
  {"front": "Why stream even if you only need the final result?", "back": "Avoids HTTP timeouts on long generations; the SDK refuses large non-streaming requests (~10 min estimate)"},
  {"front": "Can an error occur after HTTP 200 in a stream?", "back": "Yes, as an `error` event (e.g. overloaded_error); the SDK raises when it reads it"},
  {"front": "Timeout units by SDK", "back": "Python/Ruby: seconds; TypeScript: milliseconds; default 10 minutes"},
  {"front": "Delta type that adds citations while streaming", "back": "`citations_delta`, one citation per delta for the current text block"}
]
```
