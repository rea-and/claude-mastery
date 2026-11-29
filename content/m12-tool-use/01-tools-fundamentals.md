---
id: tools-fundamentals
title: "How tool use works"
minutes: 40
level: intermediate
certs: ["CCAR-F:1.1", "CCAR-F:2.3", "CCAR-F:4.3", "CCDV-F:tools-mcp", "CCDV-F:agents"]
summary: "Define tools, run the request -> tool_use -> tool_result loop correctly, distinguish client and server tools, configure tool_choice (including what newest models reject), handle parallel calls and report failures with is_error."
---

Tool use is how Claude acts: querying databases, calling APIs, editing files, searching the web. Mechanically it is simple. You describe tools; Claude decides to call one by emitting a `tool_use` block and stopping with `stop_reason: "tool_use"`; your code runs the tool and returns a `tool_result`; Claude continues. Every agent, from a two-tool assistant to a multi-agent research system, is built from this loop. Most production bugs come from small violations of its contract: orphaned results, results split across messages, completion detected from text, errors swallowed instead of reported. This lesson nails the contract.

## Anatomy of a tool definition

```json title="A user-defined (client) tool"
{
  "name": "get_order_status",
  "description": "Look up the current fulfillment status of a single customer order by its order ID (format ORD-123456). Use this whenever the user asks where an order is, whether it shipped, or its delivery date. Do not use it for refunds or returns; use start_return for those. Returns status, carrier, tracking number and estimated delivery date, or an error if the order does not exist.",
  "input_schema": {
    "type": "object",
    "properties": {
      "order_id": {"type": "string", "description": "Order ID in the form ORD- followed by 6 digits, e.g. ORD-482913"},
      "include_items": {"type": "boolean", "description": "Also return line items. Default false; set true only if the user asks what was in the order."}
    },
    "required": ["order_id"]
  }
}
```

| Field | Purpose |
|---|---|
| `name` | Identifier Claude uses in `tool_use.name`. Letters, digits, `_` and `-`, up to 64 characters. Use clear, namespaced verbs (`crm_get_customer`). |
| `description` | **The primary signal Claude uses to decide whether and when to call the tool.** What it does, when to use it (and when not), input formats, what it returns, edge cases. Several sentences is normal. |
| `input_schema` | JSON Schema for the arguments, with a description on every property and `enum` for closed sets. |

Optional fields you will meet: `strict: true` (arguments guaranteed to validate; requires `additionalProperties: false` and `required`, see [structured outputs](lesson:api-structured-outputs)), `input_examples` (sample inputs that show the model how to fill complex schemas), `cache_control`, `eager_input_streaming` (see [Tool Runner and loops](lesson:tools-runner-loops)), `defer_loading` and `allowed_callers` (see [advanced tools](lesson:tools-advanced)). How to write descriptions and schemas that make the model choose correctly is the subject of [Designing great tools](lesson:tools-design).

Tools are rendered into a system-prompt section ahead of your own system prompt, so they cost input tokens on every request (tool use also adds a small fixed overhead) and sit at the very front of the cache prefix. Keep the tool list **deterministic** (same tools, same order, same text) across requests in a conversation.

## The loop

```mermaid
sequenceDiagram
  participant App
  participant Claude as "Messages API"
  participant Tool as "Your tool code"
  App->>Claude: messages + tools
  Claude-->>App: content [text?, tool_use id=toolu_1 name=get_order_status] stop_reason=tool_use
  App->>App: append assistant turn (full content)
  App->>Tool: get_order_status(order_id)
  Tool-->>App: result or error
  App->>Claude: user turn [tool_result tool_use_id=toolu_1 ...]
  Claude-->>App: content [text answer] stop_reason=end_turn
  Note over App,Claude: Repeat while stop_reason is tool_use, stop on end_turn (handle pause_turn, max_tokens, refusal)
```

The lifecycle, as the CCAR-F guide states it:

1. Send the request with `tools`.
2. Inspect `stop_reason`. If it is `"tool_use"`, the response contains one or more `tool_use` blocks (`id`, `name`, `input`).
3. **Append the full assistant content** (text, thinking, every `tool_use`) to the history.
4. Execute each requested tool.
5. Append **one user message** containing a `tool_result` for every `tool_use`, each with the matching `tool_use_id`.
6. Call the API again. The model now reasons over the results and either calls more tools or finishes.
7. Terminate when `stop_reason` is `"end_turn"`.

One round trip in code (the full production loop, with streaming, approval gates and iteration limits, is in [Tool Runner and the manual agent loop](lesson:tools-runner-loops)):

```python title="one_round_trip.py"
import json, anthropic
client = anthropic.Anthropic()

messages = [{"role": "user", "content": "Where is order ORD-482913?"}]
resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000,
                              tools=[order_tool], messages=messages)

while resp.stop_reason == "tool_use":
    messages.append({"role": "assistant", "content": resp.content})
    results = []
    for block in resp.content:
        if block.type != "tool_use":
            continue
        try:
            output = TOOLS[block.name](**block.input)           # dispatch by name
            results.append({"type": "tool_result", "tool_use_id": block.id,
                            "content": json.dumps(output)})
        except OrderNotFound as e:
            results.append({"type": "tool_result", "tool_use_id": block.id,
                            "is_error": True, "content": f"No order {e.order_id}. Ask the user to confirm the ID."})
    messages.append({"role": "user", "content": results})         # ALL results, ONE message
    resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000,
                                  tools=[order_tool], messages=messages)

print(next(b.text for b in resp.content if b.type == "text"))
```

```typescript title="one_round_trip.ts"
import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic();

const messages: Anthropic.MessageParam[] = [{ role: "user", content: "Where is order ORD-482913?" }];
let resp = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 16000, tools: [orderTool], messages });

while (resp.stop_reason === "tool_use") {
  messages.push({ role: "assistant", content: resp.content });
  const results: Anthropic.ToolResultBlockParam[] = await Promise.all(
    resp.content
      .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
      .map(async (b) => {
        try {
          return { type: "tool_result", tool_use_id: b.id, content: JSON.stringify(await tools[b.name](b.input)) };
        } catch (e) {
          return { type: "tool_result", tool_use_id: b.id, is_error: true, content: String(e) };
        }
      }),
  );
  messages.push({ role: "user", content: results });
  resp = await client.messages.create({ model: "claude-opus-5-5", max_tokens: 16000, tools: [orderTool], messages });
}
```

(Production loops also branch on `pause_turn`, `max_tokens` and `refusal`; this sketch omits them for clarity.)

### Model-driven versus pre-configured control

In this loop **the model decides** which tool to call next based on what it has learned so far. That is different from a pre-configured decision tree or fixed tool sequence written in code ("always call A, then B, then C"). Model-driven loops handle open-ended tasks and surprises; code-driven sequences are more predictable and are the right choice when the steps are known, or when a step is a hard prerequisite (identity verification before a refund). Many systems mix both: code enforces gates and invariants, the model chooses within them. Design guidance: [agent loop design](lesson:agents-loop-design) and [agent patterns](lesson:agents-patterns).

### Loop anti-patterns (heavily examined)

| Anti-pattern | Why it fails | Correct approach |
|---|---|---|
| Parsing assistant text for "done" / "I have finished" to stop | Natural language is not a protocol; text often accompanies tool calls | Branch on `stop_reason` |
| Treating "response contains text" as completion | A turn can contain text **and** `tool_use` | Continue while `stop_reason == "tool_use"` |
| An arbitrary iteration cap as the *primary* stop mechanism | Cuts off legitimate long tasks or masks runaway loops | Stop on `end_turn`; keep a generous cap only as a safety net, and alert when hit |
| Appending only the text of the assistant turn | Drops `tool_use` (orphaning results) and thinking | Append `response.content` in full |
| Not returning results for some calls | API rejects unanswered `tool_use` blocks | One `tool_result` per `tool_use`, even on failure |

## Client tools versus server tools

| | Client tools | Server tools |
|---|---|---|
| Who executes | Your code | Anthropic's infrastructure |
| Response | `tool_use` block, `stop_reason: "tool_use"`; you return `tool_result` | `server_tool_use` + a result block (e.g. `web_search_tool_result`) in the **same** response |
| Examples | Your own functions; Anthropic-defined schema-less client tools: bash (`bash_20250124`), text editor (`text_editor_20250728`), memory (`memory_20250818`), computer use (`computer_toolset_20260801`) | Web search, web fetch, code execution, tool search, advisor |
| Definition | `name` + `description` + `input_schema` (or `type` + `name` for Anthropic-defined) | `type` + `name` (+ options) |
| Loop-level stop reason | `tool_use` | `pause_turn` when the server loop hits its iteration limit |
| Errors | You return `is_error: true` | HTTP 200 with an error object inside the result block |

Anthropic-defined client tools have **built-in schemas** the model is trained on: declare them by `type` and `name` only, with no `input_schema`. A custom tool you happen to name `"bash"` is a different, ordinary tool. Server tools are covered in [server tools](lesson:tools-server-tools); bash, text editor, memory, computer use, tool search and the advisor in [advanced tools](lesson:tools-advanced). Remote MCP servers can be attached as tools via the MCP connector ([MCP integration](lesson:mcp-integration)).

## `tool_choice`

| Value | Behavior | Availability |
|---|---|---|
| `{"type": "auto"}` | Claude decides whether to call tools (default when tools are present) | All models |
| `{"type": "none"}` | Claude cannot call tools this turn | All models |
| `{"type": "any"}` | Claude must call at least one tool, choosing which | **400 on Opus 5.5, Sonnet 5.5, Fable 5.1/5.2, Mythos 5.1/5.2**; accepted on Opus 5, Sonnet 5, Haiku 5.5 and older |
| `{"type": "tool", "name": "x"}` | Claude must call tool `x` | Same as `any` |

Any value can add `"disable_parallel_tool_use": true`: with `auto`, Claude calls **at most one** tool per response; with `any`/`tool` (where accepted), **exactly one**.

On models that reject forcing (the error is `tool_choice: type "tool" and "any" are not supported for this model.`, also on `count_tokens` and Batches), migrate by intent:

- **Steering toward a tool:** keep `auto`, name the tool in the instruction ("Use `get_order_status` to answer"), put trigger conditions in its description, add `strict: true` for schema-valid arguments, and **verify a call happened** (re-prompt once, then fail loudly). `auto` never guarantees a call.
- **Forced call used only to get JSON:** use `output_config.format` instead.
- **"This step must run first":** sequence it in code as its own request; programmatic enforcement beats prompt-level steering anyway.

```python title="auto + strict + verification (Opus 5.5)"
resp = client.messages.create(
    model="claude-opus-5-5", max_tokens=16000,
    tools=[{**t, "strict": True} for t in tools],          # schemas set additionalProperties: false
    tool_choice={"type": "auto"},
    messages=[{"role": "user", "content": f"{question}\n\nUse extract_metadata first."}],
)
if not any(b.type == "tool_use" and b.name == "extract_metadata" for b in resp.content):
    resp = retry_with_reminder(...)                          # bounded; then escalate
```

## Parallel tool use

By default Claude may emit **several `tool_use` blocks in one response** when calls are independent ("check stock in three warehouses"). Your obligations:

1. Execute them, concurrently where safe (`asyncio.gather` / `Promise.all`).
2. Return **all** `tool_result` blocks together in **one** user message. Splitting results across several user messages is accepted, but it trains the conversation into a pattern of one call per turn and Claude stops parallelizing.
3. Put the `tool_result` blocks **first** in that user message's content; any extra text goes after them (and usually should not be there at all).
4. Match each result by `tool_use_id`; order does not have to match, IDs do.

Use `disable_parallel_tool_use: true` only when calls must be serialized (they mutate shared state) or your executor cannot run them concurrently. Effort also matters: lower effort tends to produce fewer, more consolidated tool calls.

## `tool_result` content and `is_error`

`content` may be a string or an array of blocks: `text`, `image` (screenshots, charts), `document`, or `search_result` (citable RAG results). Return **high-signal, compact** results; large raw dumps cost tokens on every later turn ([tool design](lesson:tools-design)).

When a tool fails, still return a `tool_result`, with `"is_error": true` and an informative message: what went wrong, whether retrying could help, and what to do instead. Claude will typically adapt: fix the input, try another approach, or ask the user. Do not raise an exception out of your loop (the conversation becomes invalid) and do not return an empty success (the model will assume it worked).

```json title="Actionable error result"
{
  "type": "tool_result",
  "tool_use_id": "toolu_01A09q90qw90lq917835lq9",
  "is_error": true,
  "content": "{\"error_category\": \"validation\", \"retryable\": false, \"message\": \"order_id 'ORD-48291' has 5 digits; IDs have 6 (e.g. ORD-482913). Ask the user to re-check the confirmation email.\"}"
}
```

Distinguish **errors** from **valid empty results**: "no orders match" is a successful query with zero results, not an `is_error`. Conflating them makes the agent retry pointlessly or report outages that did not happen. The structured error taxonomy (transient, validation, business, permission) is developed in [tool design](lesson:tools-design).

:::exam What the exams probe here
CCAR-F 1.1 tests the loop: continue on `stop_reason == "tool_use"`, terminate on `"end_turn"`, append tool results to history between iterations, and avoid the anti-patterns (parsing text for completion, arbitrary iteration caps as the main stop, text presence as a completion signal). CCAR-F 2.3 and 4.3 test `tool_choice`: `auto` may return text, `any` forces some tool, a named tool forces that one; the guide's scenarios use forcing to guarantee a call or an ordering. Know the platform reality too: Opus 5.5 and Sonnet 5.5 reject `any`/named forcing, so the equivalent there is structured outputs, code-level sequencing, or `auto` + strict + verification.
:::

:::key Key takeaways
- A tool is `name` + `description` + `input_schema`; the description is the main signal for selection.
- Loop: request, branch on `stop_reason`, append full assistant content, execute, return all results in one user message, repeat until `end_turn`.
- Client tools return `tool_use`/`tool_result`; server tools run inside the request and report errors in result blocks.
- `tool_choice`: `auto`, `none` everywhere; `any`/named tool forcing is rejected on Opus 5.5, Sonnet 5.5 and Fable 5.1+.
- Parallel calls: execute concurrently, return every result together, results first, matched by ID.
- Failures return `is_error: true` with actionable text; empty results are successes, not errors.
:::

```quiz
[
  {"q": "An agent loop stops whenever the assistant's latest message contains the phrase 'task complete'. Occasionally it stops mid-task or runs forever. What is the correct termination logic?", "options": ["Use a regex that matches more completion phrasings", "Continue on tool_use; stop on end_turn", "Stop after a fixed 10 iterations every time", "Stop as soon as any text block appears"], "answer": 1, "explain": "stop_reason is the protocol signal. Text parsing is unreliable, a fixed cap is only a safety net, and text frequently accompanies tool calls."},
  {"q": "Claude returns three tool_use blocks in one response. The harness sends three separate user messages, one tool_result each. Over time Claude stops making parallel calls. Why?", "options": ["Parallel tool use is disabled after three calls", "Split results teach a one-call-per-turn pattern", "tool_use_ids expire unless answered at once", "The API rejects split results after three turns"], "answer": 1, "explain": "Return all results in a single user message. Splitting them is accepted, but the history then models one call per turn and Claude stops parallelizing."},
  {"q": "A database tool times out. What should the harness send back?", "options": ["Nothing; skip that tool_use and move on", "A tool_result with is_error and clear text", "An empty tool_result so the model moves on", "Raise the exception and end the session"], "answer": 1, "explain": "Every tool_use needs a tool_result. is_error with a clear message (transient, retryable) lets Claude retry or adapt. Skipping breaks the request; empty success misleads the model."},
  {"q": "On claude-opus-5-5, a pipeline needs extract_metadata to run before enrichment tools. tool_choice {type: 'tool'} returns 400. Which approach is most robust?", "options": ["Switch to tool_choice {type: 'any'}", "Run extraction as its own request, gated in code", "Prefill an assistant turn containing the tool call", "Describe extract_metadata as 'ALWAYS CALL FIRST'"], "answer": 1, "explain": "Opus 5.5 rejects both any and named forcing. Code-level sequencing (a dedicated request, e.g. with output_config.format) deterministically enforces order. Prefill is a 400; all-caps prompting is not enforcement."},
  {"q": "Which is a server tool rather than a client tool?", "options": ["bash_20250124", "memory_20250818", "web_search_20260209", "text_editor_20250728"], "answer": 2, "explain": "Web search runs on Anthropic's infrastructure and returns results in the same response. Bash, memory and text editor are Anthropic-defined client tools your code executes."},
  {"q": "A search_customers tool finds zero matches for a valid query. How should the result be returned?", "options": ["As is_error: true with the message 'not found'", "As a normal result stating zero matches", "As an exception so the harness retries", "Omitted, so the model asks a follow-up"], "answer": 1, "explain": "A valid empty result is a success. Marking it as an error causes pointless retries or false outage reports."}
]
```

```flashcards
[
  {"front": "Three required parts of a user-defined tool", "back": "`name`, `description`, `input_schema` (JSON Schema)"},
  {"front": "Primary mechanism Claude uses to choose a tool", "back": "The tool description (what, when, when not, inputs, outputs, edge cases)"},
  {"front": "Loop continuation and termination signals", "back": "Continue while `stop_reason == \"tool_use\"`; terminate on `\"end_turn\"`"},
  {"front": "Where do tool results go?", "back": "In ONE user message after the assistant turn: a tool_result per tool_use, matching tool_use_id, results first"},
  {"front": "tool_choice values", "back": "auto, none, any, tool (+ name); any/tool are 400 on Opus 5.5, Sonnet 5.5, Fable 5.1/5.2, Mythos 5.1/5.2"},
  {"front": "disable_parallel_tool_use with auto", "back": "At most one tool call per response"},
  {"front": "How to report a tool failure", "back": "tool_result with `is_error: true` and an actionable message"},
  {"front": "How to declare Anthropic-defined client tools", "back": "By `type` and `name` only (e.g. `{type: \"bash_20250124\", name: \"bash\"}`), no input_schema"},
  {"front": "Replacement for forcing a tool on Opus 5.5", "back": "auto + tool named in the prompt + strict: true + verify the call; or output_config.format; or sequence in code"}
]
```
