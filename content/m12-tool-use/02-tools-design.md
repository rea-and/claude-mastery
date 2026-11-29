---
id: tools-design
title: "Designing great tools"
minutes: 40
level: advanced
certs: ["CCAR-F:2.1", "CCAR-F:2.2", "CCAR-F:2.3", "CCDV-F:tools-mcp", "CCDV-F:agents"]
summary: "Write tool descriptions that disambiguate, name and namespace tools, design input schemas and high-signal token-efficient outputs, return structured errors, and decide how many tools each agent gets."
---

Tools are a new kind of software: a contract between deterministic code and a non-deterministic agent. An API designed for programmers (many fine-grained endpoints, opaque IDs, terse errors) is often a poor tool for a model, which must choose among tools using only their names and descriptions, pay context tokens for every byte returned, and decide whether to retry from whatever an error message says. Tool design is the highest-leverage reliability work in most agents: misrouting, fabricated arguments, retry storms and context blow-ups usually trace back to the tool surface, not the model. This lesson distills Anthropic's guidance (including the "Writing effective tools for agents" engineering post) and the CCAR-F task statements 2.1 to 2.3.

## Descriptions are the selection mechanism

Claude chooses a tool from its name, description and schema. A minimal description ("Analyzes content") gives it nothing to separate that tool from its neighbors, and selection among similar tools becomes a coin flip. A good description answers, in a few sentences:

1. **What it does** and what it returns.
2. **When to use it**, phrased as trigger conditions ("Call this when the user asks about current prices or recent events"). Recent Opus models reach for tools conservatively; explicit triggers measurably raise the should-call rate.
3. **When not to use it**, naming the alternative tool.
4. **Input formats**, with an example value, and **edge cases** (what happens with an unknown ID, an empty query, a date range over a year).
5. **Boundaries**: scope limits, side effects, cost or latency notes.

```json title="Before: overlapping, minimal"
[
  {"name": "analyze_content",  "description": "Analyzes content and returns insights."},
  {"name": "analyze_document", "description": "Analyzes a document and returns insights."}
]
```

With near-identical descriptions, Claude misroutes: it sends uploaded PDFs to `analyze_content` and web results to `analyze_document`. The fix is not a stronger system prompt; it is to **rename and redescribe so the functions no longer overlap**, and to split generic tools into purpose-specific ones with explicit input/output contracts:

```json title="After: disjoint purposes, explicit contracts"
[
  {
    "name": "extract_web_results",
    "description": "Extract structured facts from web search results already in the conversation (title, URL, snippet). Use after web_search when you need specific data points from several results. Not for uploaded files; use extract_data_points for those. Returns a list of {fact, source_url}.",
    "input_schema": {"type": "object", "properties": {
      "result_urls": {"type": "array", "items": {"type": "string"}, "description": "URLs of search results to extract from"},
      "fields": {"type": "array", "items": {"type": "string"}, "description": "Facts to extract, e.g. ['founding year', 'CEO']"}},
      "required": ["result_urls", "fields"]}
  },
  {
    "name": "extract_data_points",
    "description": "Extract named fields from one uploaded document (PDF, DOCX converted to text). Use when the user asks for specific values from a file they provided. Returns {field: value|null}; null means the document does not state it.",
    "input_schema": {"type": "object", "properties": {
      "document_id": {"type": "string"}, "fields": {"type": "array", "items": {"type": "string"}}},
      "required": ["document_id", "fields"]}
  },
  {
    "name": "summarize_content",
    "description": "Summarize one uploaded document for a stated audience and length. Use for overviews, not for extracting specific values. Returns markdown.",
    "input_schema": {"type": "object", "properties": {
      "document_id": {"type": "string"}, "audience": {"type": "string"}, "max_words": {"type": "integer"}},
      "required": ["document_id"]}
  },
  {
    "name": "verify_claim_against_source",
    "description": "Check whether a single factual claim is supported, contradicted or not addressed by a given source. Use before stating a fact in a final report. Returns {verdict, supporting_quote}.",
    "input_schema": {"type": "object", "properties": {
      "claim": {"type": "string"}, "source_id": {"type": "string"}},
      "required": ["claim", "source_id"]}
  }
]
```

### The system prompt can override good descriptions

Keyword-sensitive instructions in the system prompt create unintended tool associations. "Always analyze every piece of content the user shares" nudges the model toward any tool with "analyze" in its name, regardless of descriptions. When debugging misrouting, **review the system prompt for words that echo tool names**, and make routing guidance explicit and consistent with descriptions ("For uploaded files use `extract_data_points`; for web results use `extract_web_results`").

## Naming and namespacing

- **Verb-object names** that read as actions: `get_order_status`, `create_refund`, `search_tickets`.
- **Namespace by service or resource** when tools come from several systems: `github_search_issues`, `jira_search_issues`, `slack_post_message`. Prefixes disambiguate same-named operations, make one tool-search query match a whole group, and scale to MCP aggregations. Whether to prefix or suffix has measurable effects on some evals; pick one scheme and apply it consistently.
- **Avoid generic names** (`query`, `run`, `process`, `fetch`) that collide semantically with everything.

## Input schema design

| Practice | Why |
|---|---|
| Unambiguous parameter names (`customer_id`, not `user` or `id`) | The model fills parameters from names as much as descriptions |
| A description on every property, with an example and the format | Fewer malformed arguments |
| `enum` for closed sets | Prevents invented values |
| Few required parameters, sensible documented defaults | Less to get wrong; behavior predictable when omitted |
| Structured filters over a free-text "query" when the backend supports them | `{"status": "open", "assignee": "me"}` beats a string the tool must parse |
| `strict: true` in production | Arguments guaranteed to validate (`additionalProperties: false`, `required`) |
| `input_examples` for complex schemas | Shows the model correctly filled-in calls, especially nested objects and optional combinations |
| Constrained tools for risky capabilities | Replace a generic `fetch_url` with `load_document(document_url)` that validates the URL is an approved document host |

## Choosing the right tools: consolidate versus split

Do not wrap every API endpoint one-to-one. An agent given `list_users`, `list_events` and `create_event` must make several calls, carry intermediate data through its context, and get each step right. A single `schedule_event` tool that finds availability and books the slot does the workflow in one call. Similarly `search_logs` (returns relevant lines with context) beats `read_logs` (dumps everything), and `get_customer_context` (recent orders, open tickets, plan, in one call) beats three lookups.

The opposite failure is the **overly generic tool**: one `analyze_document` that summarizes, extracts and verifies depending on a mode string has a blurry contract and a description that cannot say when to use it. Heuristic:

- **Consolidate** when steps always occur together, intermediate results are not useful to the model, or chaining them wastes context.
- **Split** when purposes differ, inputs and outputs differ, or the model must choose between them deliberately.
- **Programmatic tool calling** offers a third option when many calls are needed but intermediate data should never reach context ([advanced tools](lesson:tools-advanced)).

## Returning high-signal results

Every byte a tool returns is re-read on every subsequent turn. Optimize results for the agent, not for a programmer:

- **Meaningful context over technical identifiers.** Return names, titles and short descriptions alongside (or instead of) UUIDs, MIME types and internal codes. Agents reason far better over `"assignee": "Priya Shah"` than `"assignee_id": "8f14e45f-..."`. Keep IDs only where a later call needs them.
- **Only relevant fields.** Strip audit columns, nested metadata and HTML.
- **A `response_format` parameter** (`"concise"` or `"detailed"`) lets the agent ask for IDs and full records only when it plans a follow-up call.
- **Structured, predictable shape**, documented in the description, especially if results are processed by code (programmatic calling).

```json title="Same record, before and after"
{"before": {"id": "c0a8012e-7f3b-4c1e", "usr_fk": 88213, "st": 3, "ts_c": 1764201600, "meta": {"src": "web", "v": 2}},
 "after":  {"ticket": "Refund not received", "customer": "Dana Ortiz (Pro plan)", "status": "waiting_on_finance", "opened": "2026-11-27", "ticket_id": "T-55102"}}
```

## Token efficiency: pagination, filtering, truncation

Unbounded results are the most common cause of context blow-up in agents. Build limits in:

- **Pagination** with a cursor and a default page size; tell the agent in the result how to get more (`"next_cursor": "...", "note": "47 more results; call again with cursor to continue"`).
- **Filtering and range selection** parameters (date ranges, fields, line ranges) so the agent can ask narrowly.
- **Truncation with sensible defaults** and an explicit marker plus guidance: "Output truncated at 200 lines. Narrow the query (add a date range or path filter) for complete results." Claude Code, for reference, caps tool responses at about 25,000 tokens by default.
- **Steer toward efficient strategies** in descriptions: "Prefer several small targeted searches over one broad search."

```python title="Truncation that teaches"
def search_logs(query: str, since: str | None = None, limit: int = 50) -> dict:
    hits = log_index.search(query, since=since)
    shown = hits[:limit]
    result = {"matches": [summarize(h) for h in shown], "total_matches": len(hits)}
    if len(hits) > limit:
        result["note"] = (f"Showing {limit} of {len(hits)}. Add 'since' (ISO date) or a more "
                          "specific query to narrow results; raise 'limit' only if needed.")
    return result
```

## Structured error responses

A generic `"Operation failed"` leaves the agent guessing: retry, change input, ask the user, or give up? Return structured metadata so it can choose the right recovery:

| `error_category` | Example | `retryable` | Agent should |
|---|---|---|---|
| `transient` | Timeout, 503 from a dependency, lock contention | true | Retry (maybe after a delay) |
| `validation` | Malformed ID, date out of range, missing field | false | Fix the input and call again |
| `business` | Refund exceeds policy limit, account frozen | false | Stop; explain to the user in policy terms |
| `permission` | Caller lacks access to the record | false | Escalate or ask for authorization |

```json title="Business-rule violation the agent can explain"
{
  "type": "tool_result",
  "tool_use_id": "toolu_01...",
  "is_error": true,
  "content": "{\"error_category\": \"business\", \"retryable\": false, \"message\": \"Refund of $1,250 exceeds the $500 self-service limit for this plan.\", \"customer_message\": \"Refunds over $500 need a quick review by our billing team; I can open that request for you.\", \"suggested_action\": \"offer_escalation\"}"
}
```

Rules:

- Set `is_error: true` (in MCP servers, the `isError` flag on the tool result; see [building MCP servers](lesson:mcp-build-server)).
- Include a `retryable` flag so the agent does not burn attempts on permanent failures; include a customer-friendly explanation for business errors so the agent communicates appropriately.
- **Distinguish access failures from valid empty results.** A timeout talking to the order database is an error (retry decision needed); "no orders for this customer" is a successful, empty result. Returning both as "no results" causes silent wrong answers; returning both as errors causes pointless retries.
- **Recover locally, propagate the rest.** In multi-agent systems, a subagent should retry transient failures itself and propagate to the coordinator only what it cannot resolve, together with partial results and what it attempted, never a bare "failed" ([reliability](lesson:agents-reliability)).

## How many tools per agent, and which

Tool selection reliability degrades as the number of tools and their overlap grow: an agent with 18 tools makes more wrong choices than one with the 4 or 5 its role needs, and Anthropic's tool-search guidance notes accuracy degrading beyond roughly 30 to 50 tools. Tool definitions also cost tokens on every request.

**Scope tools to roles.** In a multi-agent system, give each subagent only the tools for its job:

```mermaid
flowchart TD
  C["Coordinator: plan, delegate, verify"] --> R["Research agent: web_search, web_fetch, extract_web_results"]
  C --> A["Analysis agent: query_warehouse, run_sql_readonly"]
  C --> S["Synthesis agent: verify_fact (scoped), write_report"]
  S -. "complex verification" .-> C
```

- Agents holding tools outside their specialization tend to misuse them; a synthesis agent with web search starts researching instead of synthesizing.
- **Limited cross-role tools** for high-frequency needs are fine: a narrow `verify_fact` for the synthesis agent, while complex cases route back through the coordinator.
- **Replace generic tools with constrained ones** (`load_document` that validates URLs instead of a raw `fetch_url`).
- When an agent genuinely needs a large catalog (MCP aggregations, hundreds of integrations), use **tool search with deferred loading** rather than loading everything ([advanced tools](lesson:tools-advanced)).

Restricting which tools exist is also your strongest **security** control: an agent cannot misuse a capability it was never given ([prompt injection](lesson:sec-prompt-injection)).

## Evaluate and iterate on tools

Treat tool definitions like prompts: build a set of realistic tasks, run the agent, and read transcripts for wrong tool choices, malformed arguments, redundant calls and oversized results. Track metrics such as tool-call accuracy, calls per task, tokens per task and error rates. Claude itself is a good reviewer: paste transcripts and ask it to improve descriptions and schemas, then re-run the eval ([evals](lesson:evals-iteration)).

:::exam What the exams probe here
CCAR-F 2.1: descriptions are the primary selection mechanism; fix misrouting by differentiating descriptions, renaming overlapping tools (`analyze_content` to `extract_web_results`), splitting generic tools, and removing keyword-sensitive system-prompt wording. CCAR-F 2.2: structured errors with category, `isRetryable`/`retryable`, human-readable and customer-facing messages; access failures versus valid empty results; local recovery in subagents with partial results propagated. CCAR-F 2.3: fewer tools per agent, scoped by role, limited cross-role tools, constrained alternatives. Distractors: "add more examples to the system prompt" when descriptions overlap, "return a generic error to avoid leaking details", "give every agent every tool for flexibility", "retry all errors three times".
:::

:::key Key takeaways
- Descriptions decide selection: state what, when, when not (naming the alternative), input formats, edge cases and outputs.
- Fix overlap by renaming and splitting into purpose-specific tools; check the system prompt for keywords that bias routing.
- Namespace names by service; use unambiguous parameter names, enums, strict schemas and input examples.
- Consolidate multi-step workflows into one tool; split blurry generic tools.
- Return meaningful, compact results with pagination, filtering and instructive truncation.
- Errors carry category, retryable flag and messages; empty results are not errors; subagents recover locally and propagate partial results.
- Keep each agent to the few tools its role needs; use tool search for large catalogs.
:::

```quiz
[
  {"q": "An agent has analyze_content and analyze_document with near-identical descriptions and routes web results to the wrong one about 30% of the time. What is the most effective fix?", "options": ["Add few-shot routing examples to the system prompt", "Rename and redescribe so purposes no longer overlap", "Raise effort so the model deliberates longer", "Merge both into one tool with a mode parameter"], "answer": 1, "explain": "Descriptions are the selection mechanism. Renaming (e.g. extract_web_results) and writing disjoint descriptions removes the ambiguity at its source; prompt examples and effort treat symptoms; a mode-switch tool blurs the contract further."},
  {"q": "After a system prompt change saying 'always analyze user-provided content thoroughly', the agent starts calling analyze_sentiment on every message. What is the likely cause?", "options": ["The tool description became outdated", "'analyze' in the prompt biases routing", "Parallel tool use triggers extra tool calls", "The model's tool-call budget ran out"], "answer": 1, "explain": "Keyword-sensitive system prompt wording creates unintended tool associations that can override good descriptions. Review the system prompt for terms echoing tool names."},
  {"q": "A refund tool rejects requests above a policy limit. Which error response best supports correct agent behavior?", "options": ["{\"error\": \"Operation failed\"} with is_error true", "Category business, not retryable, customer text", "A transient error so the agent retries it later", "An empty success result so the agent continues"], "answer": 1, "explain": "A business-rule violation is not retryable. Structured metadata plus a customer-facing explanation lets the agent stop retrying and communicate appropriately."},
  {"q": "A customer lookup returns no rows because the customer has no orders, but the harness reports it as is_error 'lookup failed'. What goes wrong?", "options": ["Nothing; both cases mean no data is available", "The agent treats a valid empty result as a failure", "The API rejects tool results that contain zero rows", "Caching breaks because errors are not cacheable"], "answer": 1, "explain": "Distinguish access failures (retry decision needed) from valid empty results (a successful query with no matches); conflating them causes pointless retries or wrong conclusions."},
  {"q": "A synthesis subagent was given web_search 'just in case' and now spends most turns searching instead of writing. Best redesign?", "options": ["Instruct it to search only when really needed", "Remove web_search; add a scoped verify_fact tool", "Give it every research tool so it can finish alone", "Set disable_parallel_tool_use on that subagent"], "answer": 1, "explain": "Scope tools to roles. Agents with tools outside their specialization misuse them. A narrow cross-role verify_fact covers the frequent need; complex cases route via the coordinator."},
  {"q": "A list_events tool returns 5,000 rows and the agent's context fills within a few turns. Which change best follows tool-design guidance?", "options": ["Raise the model's context window setting", "Paginate, filter, and note how to narrow", "Return the rows as compressed base64 text", "Tell the agent in the prompt to read less"], "answer": 1, "explain": "Build limits into the tool: pagination, filtering and truncation with guidance on how to narrow. Prompt pleas do not bound tool output; encoding wastes tokens."}
]
```

```flashcards
[
  {"front": "Five things a strong tool description states", "back": "What it does/returns, when to use (triggers), when not (and the alternative), input formats with examples, edge cases/boundaries"},
  {"front": "CCAR-F fix for overlapping tools", "back": "Rename and redescribe to eliminate overlap (e.g. analyze_content -> extract_web_results); split generic tools into purpose-specific ones"},
  {"front": "Hidden cause of misrouting outside tool definitions", "back": "Keyword-sensitive system prompt wording that echoes a tool name"},
  {"front": "Consolidate vs split heuristic", "back": "Consolidate steps that always co-occur (schedule_event); split tools whose purposes or contracts differ"},
  {"front": "High-signal result practices", "back": "Names over opaque IDs, only relevant fields, response_format concise/detailed, documented stable shape"},
  {"front": "Token-efficiency controls in tools", "back": "Pagination with cursors, filters/ranges, truncation with a marker and guidance on narrowing"},
  {"front": "Structured error fields", "back": "error_category (transient/validation/business/permission), retryable flag, message, customer-facing explanation"},
  {"front": "Error vs empty result", "back": "Access failure = error needing a retry decision; zero matches = successful empty result"},
  {"front": "Tool count guidance", "back": "Give each agent the few tools its role needs (4-5, not 18); selection degrades beyond ~30-50 tools; use tool search for big catalogs"}
]
```
