---
id: tools-runner-loops
title: "Tool Runner and the manual agent loop"
minutes: 45
level: advanced
certs: ["CCAR-F:1.1", "CCAR-F:1.4", "CCDV-F:agents", "CCDV-F:tools-mcp"]
summary: "Run tool loops with the SDK Tool Runner (@beta_tool, betaZodTool) or a hand-written loop that handles every stop_reason, add approval gates and iteration limits, and stream large tool inputs safely with eager_input_streaming."
---

Once you understand the tool-use contract, the question is who writes the loop. The SDKs ship a **Tool Runner** that calls the API, executes your functions, feeds results back and repeats until Claude stops calling tools, with hooks for approval, interception, streaming and compaction. A **manual loop** gives total control at the price of owning every edge case: `pause_turn`, truncated tool inputs, refusals, iteration limits, parallel execution, preserved thinking. This lesson covers both, plus eager input streaming, which changes the validation contract for streamed tool inputs.

## Where these fit

```mermaid
flowchart LR
  A["Need a model-driven loop over YOUR tools, you host it"] --> B{"Need control the runner does not expose?"}
  B -- no --> R["SDK Tool Runner (beta)"]
  B -- yes --> M["Manual loop on messages.create / stream"]
  A2["Want a batteries-included coding agent with built-in file and shell tools"] --> S["Claude Agent SDK (separate product)"]
  A3["Want Anthropic to host the loop and sandbox"] --> MA["Managed Agents"]
```

The **Tool Runner is not the Claude Agent SDK**. The runner lives in the regular API SDK (`anthropic`, `@anthropic-ai/sdk`) as `client.beta.messages.tool_runner` / `toolRunner`; it loops over tools *you* define, with no built-in tools or sandbox. The Agent SDK is Claude Code packaged as a library, with built-in Read/Write/Bash/Grep tools, permissions, hooks and subagents ([Agent SDK](lesson:agents-agent-sdk)). [Managed Agents](lesson:agents-managed) adds Anthropic-hosted loop and sandbox.

## The Tool Runner

### Python: `@beta_tool`

```python title="runner_basic.py"
import anthropic
from anthropic import beta_tool
from anthropic.lib.tools import ToolError

client = anthropic.Anthropic()

@beta_tool
def get_order_status(order_id: str, include_items: bool = False) -> str:
    """Look up the fulfillment status of one order.

    Use when the user asks where an order is or when it will arrive. Not for returns.

    Args:
        order_id: Order ID like ORD-482913.
        include_items: Also return line items. Default false.
    """
    order = db.find_order(order_id)
    if order is None:
        raise ToolError(f"No order {order_id}. IDs are ORD- plus 6 digits; ask the user to confirm.")
    return order.to_json(include_items=include_items)

runner = client.beta.messages.tool_runner(
    model="claude-opus-5-5",
    max_tokens=16000,
    tools=[get_order_status],
    max_iterations=25,                       # safety net, not the stop mechanism
    messages=[{"role": "user", "content": "Where are orders ORD-482913 and ORD-482914?"}],
)

for message in runner:                       # one BetaMessage per API call
    log_usage(message.usage)
final = runner.until_done()                  # resumes if you broke out early; returns final message
print(final.stop_reason, final.content)
```

The decorator builds the JSON schema from the type hints and the docstring (summary becomes the description, `Args:` become property descriptions, `additionalProperties: false` is set). Use `@beta_async_tool` with `async def` for the async client. Raise `ToolError` (which accepts text or content blocks such as an error screenshot) for an intentional, unlogged error result with `is_error: true`; a plain exception is sent as its `repr()` and logged.

### TypeScript: `betaZodTool`

```typescript title="runner_basic.ts"
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ToolError } from "@anthropic-ai/sdk/resources/beta/messages";
import { z } from "zod";

const client = new Anthropic();

const getOrderStatus = betaZodTool({
  name: "get_order_status",
  description: "Look up the fulfillment status of one order. Use when the user asks where an order is. Not for returns.",
  inputSchema: z.object({
    order_id: z.string().describe("Order ID like ORD-482913"),
    include_items: z.boolean().optional(),
  }),
  run: async ({ order_id, include_items }) => {
    const order = await db.findOrder(order_id);
    if (!order) throw new ToolError(`No order ${order_id}. Ask the user to confirm the ID.`);
    return JSON.stringify(order.toJSON({ includeItems: include_items }));
  },
});

const runner = client.beta.messages.toolRunner({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  tools: [getOrderStatus],
  max_iterations: 25,
  messages: [{ role: "user", content: "Where are orders ORD-482913 and ORD-482914?" }],
});

for await (const message of runner) logUsage(message.usage);
const final = await runner.runUntilDone();      // or simply: await runner
```

`betaZodTool` validates every input against the Zod schema and never calls `run` on input that fails. Zod is optional: `betaTool()` from `@anthropic-ai/sdk/helpers/beta/json-schema` takes a raw JSON Schema, but does **not** validate at runtime, so validate inside `run`.

### What the runner does for you, and its hooks

Each iteration yields the assistant message **before** its tools run. Iteration is driven by `stop_reason`: on `tool_use` it executes the requested tools (all of them, results batched into one user message) and continues; on `pause_turn` (and compaction) it sends the turn back so the server resumes (Python 1.1.0+, TypeScript 0.121.0+; each resume counts toward `max_iterations`); on any other stop reason it yields that final message and stops. Hooks:

| Need | Python | TypeScript |
|---|---|---|
| Inspect the pending tool results before they go back | `runner.generate_tool_call_response()` | `runner.generateToolResponse()` |
| Change params (model, max_tokens) or messages mid-run | `runner.set_messages_params(...)` | `runner.setMessagesParams(...)` |
| Add messages | `runner.append_messages(...)` | `runner.pushMessages(...)` |
| Read current params | (mirror the history yourself) | `runner.params` |
| Bound the loop | `max_iterations=` | `max_iterations:` |
| Stream each turn | `stream=True` | `stream: true` |
| Add or remove tools without breaking cache (beta `inline-tools-2026-09-15`) | `add_tools()`, `remove_tools()` | `addTools()`, `removeTools()` |
| Compact when you choose (beta `compact-2026-09-04`) | `compact_before_next_turn()` | `compactBeforeNextTurn()` |

Two defaults worth knowing in current SDKs: the runner keeps its conversation in a [message thread](lesson:api-conversations) by default (pass `thread=False` / `thread: false` to resend full history), and `system` and `tools` cannot change mid-run unless threading is off; use the add/remove tool methods instead.

The runner accepts raw server-tool definitions (web search, code execution) alongside your functions; it never executes those, the API does.

**"I need control" is rarely a reason to leave the runner.** Approval gates, logging, error interception, result modification (for example adding `cache_control` to a big result), per-turn retries with a higher `max_tokens`, streaming and compaction all work with it. Drop to a manual loop when you need a custom transport, request shapes the SDK cannot build, to avoid the beta dependency, or control flow that does not fit per-turn hooks (interleaving unrelated work mid-loop).

## Approval gates

Tools with side effects (sending email, moving money, deleting data, deploying) must not run just because the model asked. Three places to gate:

1. **Inside the tool function** (works with runner and manual loop): check policy, ask a human, and return a declined result instead of executing.

```python title="Gate inside the tool"
@beta_tool
def issue_refund(order_id: str, amount_usd: float, reason: str) -> str:
    """Issue a refund to the original payment method. Requires approval above $100."""
    if amount_usd > 100 and not approvals.request_and_wait(order_id, amount_usd, reason, timeout_s=300):
        raise ToolError("A human reviewer declined this refund. Tell the customer it needs "
                        "manual review and offer to open a ticket. Do not retry.")
    return payments.refund(order_id, amount_usd, idempotency_key=f"refund:{order_id}:{amount_usd}")
```

2. **Before execution in a streaming runner**: with `stream=True, run_tools_eagerly=True` (Python), calls run as soon as they finish streaming unless you hold them with `runner.defer_tool_call(block)`; held calls are listed in `runner.deferred_tool_calls` after the stream, and you can `break` to never run them. Defer anything not safe to run twice.

3. **Inline in a manual loop**: check each `tool_use` before dispatch; on denial return `is_error: true` with "the user declined; do not retry", which the model handles gracefully.

Make side-effecting tools **idempotent** (keys derived from the call), because retries and replays happen. For policy that must hold regardless of what the model decides (identity verified before refund, amount limits), enforce it in code, not in the prompt: see [agent loop design](lesson:agents-loop-design). In Claude Code and the Agent SDK the same idea appears as permission modes and PreToolUse hooks ([hooks](lesson:cc-hooks)).

## The manual loop, done properly

```python title="manual_loop.py"
import json, anthropic

client = anthropic.Anthropic()
MAX_TURNS = 40                                   # safety net; alert if reached

def run_agent(task: str, tools: list[dict], handlers: dict) -> anthropic.types.Message:
    messages = [{"role": "user", "content": task}]
    for turn in range(MAX_TURNS):
        resp = client.messages.create(
            model="claude-opus-5-5", max_tokens=32000,
            system=SYSTEM, tools=tools, messages=messages,
        )
        match resp.stop_reason:
            case "end_turn" | "stop_sequence":
                return resp
            case "pause_turn":                    # server-tool loop paused: resend unchanged
                messages.append({"role": "assistant", "content": resp.content})
                continue                          # no "please continue" user message
            case "refusal":
                raise Refused(resp.stop_details)  # never run tools from a refused turn
            case "max_tokens" | "model_context_window_exceeded":
                if any(b.type == "tool_use" for b in resp.content):
                    raise Truncated("tool input cut off; retry with more max_tokens")
                return resp                       # truncated text answer; caller decides
            case "tool_use":
                messages.append({"role": "assistant", "content": resp.content})  # full content
                results = [execute(b, handlers) for b in resp.content if b.type == "tool_use"]
                messages.append({"role": "user", "content": results})           # one message
    alert("agent hit MAX_TURNS")                  # investigate: runaway loop or bad tool
    raise TooManyTurns()

def execute(block, handlers) -> dict:
    try:
        if not approve(block):                    # policy / human gate
            return {"type": "tool_result", "tool_use_id": block.id, "is_error": True,
                    "content": "The user declined this action. Do not retry it."}
        out = handlers[block.name](**block.input)
        return {"type": "tool_result", "tool_use_id": block.id, "content": json.dumps(out)}
    except KeyError:
        return {"type": "tool_result", "tool_use_id": block.id, "is_error": True,
                "content": f"Unknown tool {block.name}."}
    except TransientError as e:
        return {"type": "tool_result", "tool_use_id": block.id, "is_error": True,
                "content": json.dumps({"error_category": "transient", "retryable": True, "message": str(e)})}
```

```typescript title="manual_loop.ts (core)"
for (let turn = 0; turn < MAX_TURNS; turn++) {
  const resp = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 32000, system, tools, messages });
  if (resp.stop_reason === "end_turn") return resp;
  if (resp.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: resp.content }); continue; }
  if (resp.stop_reason === "refusal") throw new Refused(resp.stop_details);
  const calls = resp.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  if (resp.stop_reason === "max_tokens" && calls.length) throw new Error("truncated tool input");
  if (!calls.length) return resp;
  messages.push({ role: "assistant", content: resp.content });
  const results = await Promise.all(calls.map((c) => execute(c)));   // parallel, then one message
  messages.push({ role: "user", content: results });
}
throw new Error("MAX_TURNS reached");
```

Checklist the code above encodes:

- **`stop_reason` drives everything**; text presence never decides completion.
- **Append the full assistant content**, including thinking blocks (they must be passed back unchanged in tool loops) and every `tool_use`.
- **All results in one user message**, results only, matched by `tool_use_id`; execute independent calls concurrently.
- **`pause_turn`**: append the paused assistant turn and resend with the same tools (and `container` ID if one was returned). Do not add a "continue" message; the API detects the trailing `server_tool_use` and resumes. Cap consecutive continuations (for example 5).
- **Never execute a `tool_use` from a turn that stopped on `max_tokens` or `refusal`**: its input may be cut off.
- **Iteration cap as a safety net** with an alert, not as the normal way to stop.
- Keep history **append-only** so caching works and thinking blocks stay valid.

## Eager input streaming

When you stream a request that defines client tools, the API by default **buffers and validates each tool-input parameter** before emitting any `input_json_delta` for it. For a `write_file` tool whose `contents` is 20,000 tokens, that is a multi-minute silence followed by a burst. Setting `eager_input_streaming: true` on the tool definition turns buffering off for that tool: fragments stream as they are generated. It is not a beta (no header, regular `client.messages.stream`); do not send the legacy `fine-grained-tool-streaming-2025-05-14` header. Set it on streaming requests with client tools; leave it off for non-streaming requests, server tools (invalid there), and proxies or older Bedrock deployments that reject the field.

What you give up: **the server no longer validates or coerces the input**. The accumulated JSON can be cut off at `max_tokens` or be malformed, and the SDKs' tolerant partial-JSON parsers may hand you a silently truncated object instead of raising. So:

1. **Validate the parsed input against the schema before running the tool.** `betaZodTool`, typed `@beta_tool` functions and the typed runners in other SDKs do this automatically; `betaTool()` and manual loops must validate themselves (Zod `safeParse`, Pydantic, explicit checks).
2. **Check `stop_reason`** before running anything: `max_tokens` with a `tool_use` present means truncated input (it often parses as a valid partial object); `refusal` can cut a block mid-input.
3. **Catch only the SDK's JSON error** (Python raises `ValueError` from the stream iterator; TypeScript rejects the iteration or `finalMessage()`), never its typed API errors, and cap retries.
4. When validation fails and you still hold the `tool_use` block, do not run it; return an error result so Claude can retry:

```json
{"type": "tool_result", "tool_use_id": "toolu_01...", "is_error": true,
 "content": "{\"INVALID_JSON\": \"<the unparseable input you received>\"}"}
```

Build that string with a JSON library so inner quotes are escaped. If the SDK raised before the block completed, there is no `tool_use_id` to answer: re-issue the turn.

```python title="Streaming manual loop with eager input streaming (core)"
tools = [{"name": "write_file", "description": "Write a text file inside the project.",
          "eager_input_streaming": True,
          "input_schema": {"type": "object", "properties": {
              "path": {"type": "string"}, "contents": {"type": "string"}},
              "required": ["path", "contents"]}}]
json_retries = 0
while True:
    try:
        with client.messages.stream(model="claude-opus-5-5", max_tokens=64000,
                                    tools=tools, messages=messages) as stream:
            for event in stream:
                if event.type == "input_json":
                    ui.show_progress(len(event.partial_json))
            resp = stream.get_final_message()
        json_retries = 0
    except ValueError:                          # unparseable tool JSON; API errors propagate
        json_retries += 1
        if json_retries > 2:
            raise
        continue
    if resp.stop_reason == "pause_turn":
        messages.append({"role": "assistant", "content": resp.content}); continue
    calls = [b for b in resp.content if b.type == "tool_use"]
    if resp.stop_reason == "refusal" or not calls:
        break
    if resp.stop_reason == "max_tokens":
        raise RuntimeError("tool input truncated; raise max_tokens")
    results = []
    for b in calls:
        args = b.input
        if not (isinstance(args, dict) and isinstance(args.get("path"), str) and isinstance(args.get("contents"), str)):
            results.append({"type": "tool_result", "tool_use_id": b.id, "is_error": True,
                            "content": json.dumps({"INVALID_JSON": json.dumps(args)})})
            continue
        target = (ROOT / args["path"]).resolve()            # path is untrusted model output
        if not target.is_relative_to(ROOT):
            results.append({"type": "tool_result", "tool_use_id": b.id, "is_error": True,
                            "content": "path escapes the project root"})
            continue
        target.write_text(args["contents"])
        results.append({"type": "tool_result", "tool_use_id": b.id, "content": "written"})
    messages += [{"role": "assistant", "content": resp.content}, {"role": "user", "content": results}]
```

Schema validation is not authorization: a schema-valid `path` can still be `../../etc/passwd`. Treat every model-supplied argument as untrusted input.

:::exam What the exams probe here
CCAR-F 1.1 scenarios check that your loop continues on `tool_use`, terminates on `end_turn`, appends results to history, and does not rely on text parsing or an iteration cap as the primary stop. CCAR-F 1.4 checks enforcement: consequential actions gated in code (prerequisites, approval) rather than by prompt instructions. CCDV-F items test the runner versus manual loop choice and `pause_turn` handling. Distractors: "add a user message saying continue after pause_turn", "execute the tool even though stop_reason was max_tokens", "rely on the system prompt telling the model to ask before refunds".
:::

:::key Key takeaways
- Default to the SDK Tool Runner (`@beta_tool` / `betaZodTool` + `tool_runner` / `toolRunner`); it handles execution, batching, `pause_turn` and offers hooks for approval, interception, streaming and compaction.
- Tool Runner is not the Agent SDK: it runs only your tools, in your process.
- Manual loops must handle every stop reason, append full content, batch results, and use an iteration cap only as a safety net.
- Gate side-effecting tools in code (inside the tool, deferred calls, or inline), return declined results with `is_error`, and make actions idempotent.
- `pause_turn`: resend the assistant turn unchanged, no extra user message, cap continuations.
- `eager_input_streaming: true` streams big tool inputs but moves validation to you: validate, check `max_tokens`/`refusal`, catch only JSON errors.
:::

```quiz
[
  {"q": "A team writes a manual loop only because they need human approval before a send_email tool runs. What does Anthropic's guidance suggest?",
   "options": ["A manual loop is required for any approval gate", "Keep the Tool Runner; gate inside the tool's function", "Use the Claude Agent SDK, the only one with permissions", "Put 'ask before sending' in the system prompt"],
   "answer": 1,
   "explain": "Approval gates work with the runner: gate in the tool function (return a declined result) or intervene before tools run. Prompt instructions are not enforcement."},
  {"q": "A response with web_search returns stop_reason 'pause_turn'. What should the loop send next?",
   "options": ["The same history plus a user message 'Please continue'", "The history with the paused assistant turn appended", "Only the original user message, without the paused turn", "A tool_result answering the server_tool_use id"],
   "answer": 1,
   "explain": "Append the paused assistant content unchanged and resend with the same tools; the API resumes from the trailing server_tool_use. Never answer srvtoolu IDs or add 'continue'."},
  {"q": "A streamed turn ends with stop_reason 'max_tokens' and contains a write_file tool_use whose input parses as a valid object. What should the harness do?",
   "options": ["Run it anyway, since the input JSON parsed successfully", "Do not run it; retry the turn with more max_tokens", "Run it but mark the tool_result as is_error", "Strip the tool_use block and continue the loop"],
   "answer": 1,
   "explain": "Truncated inputs often parse as valid partial objects (e.g. half a file). Never execute tools from a max_tokens or refusal turn."},
  {"q": "With eager_input_streaming enabled on a betaTool() JSON-Schema tool, what must the developer add?",
   "options": ["The fine-grained-tool-streaming beta request header", "Runtime validation of the input inside run()", "disable_parallel_tool_use: true on the request", "Nothing; the server still validates all inputs"],
   "answer": 1,
   "explain": "Eager streaming disables server-side validation, and betaTool() does not validate at runtime (betaZodTool does). The legacy beta header must not be sent."},
  {"q": "Which statement about the Tool Runner is correct?",
   "options": ["It ships built-in bash and file tools", "It loops over your tools, inside the API SDK", "It hosts the loop on Anthropic's servers", "It is the same thing as the Agent SDK"],
   "answer": 1,
   "explain": "client.beta.messages.tool_runner / toolRunner is a harness helper in the regular API SDK for tools you define; you host it. Built-in tools are the Agent SDK; hosted loops are Managed Agents."},
  {"q": "An agent loop's only stop condition is 'after 10 iterations'. Why is this an anti-pattern?",
   "options": ["The API rejects loops longer than 10 turns", "It cuts long tasks short and hides runaway loops", "Iteration counts are not visible to the client", "It disables prompt caching after turn 10"],
   "answer": 1,
   "explain": "Stop on end_turn; keep a generous cap only as a safety net with alerting. An arbitrary cap as the primary mechanism truncates legitimate work and conceals bugs."}
]
```

```flashcards
[
  {"front": "Python Tool Runner entry points", "back": "`@beta_tool` (or `@beta_async_tool`) + `client.beta.messages.tool_runner(...)`; iterate, or `runner.until_done()`"},
  {"front": "TypeScript Tool Runner entry points", "back": "`betaZodTool` (validated) or `betaTool` (raw JSON Schema, not validated) + `client.beta.messages.toolRunner(...)`; `await runner` / `runUntilDone()`"},
  {"front": "How to return an intentional tool error from a runner tool", "back": "Raise/throw `ToolError` (text or content blocks); sent with is_error: true"},
  {"front": "Runner hook to inspect results before they go back", "back": "Python `generate_tool_call_response()`, TS `generateToolResponse()`"},
  {"front": "Runner parameter to bound the loop", "back": "`max_iterations` (safety net; pause_turn resumes count toward it)"},
  {"front": "Correct pause_turn handling", "back": "Append the paused assistant content unchanged, resend with same tools (and container ID); no 'continue' message; cap continuations"},
  {"front": "Never execute tool_use from these stop reasons", "back": "`max_tokens` (truncated input) and `refusal`"},
  {"front": "What eager_input_streaming changes", "back": "Streams tool-input fragments immediately; server stops validating/coercing, so the client must validate"},
  {"front": "Error result shape for unparseable streamed input", "back": "tool_result with is_error: true and content `{\"INVALID_JSON\": \"<raw input>\"}` built with a JSON library"}
]
```
