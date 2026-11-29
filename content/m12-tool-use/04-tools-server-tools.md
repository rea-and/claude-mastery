---
id: tools-server-tools
title: "Server tools: web search, web fetch, code execution"
minutes: 40
level: intermediate
certs: ["CCDV-F:tools-mcp", "CCDV-F:apps-integration", "CCAR-F:5.6", "CCAR-P:integration"]
summary: "Configure Anthropic-hosted web search, web fetch (with dynamic filtering and domain controls) and code execution; read their result blocks, citations and in-band errors; handle pause_turn; and control their cost."
---

Server tools run on Anthropic's infrastructure inside the same API request: you declare them, Claude decides to use them, and the results come back as content blocks in the response. There is no tool function to implement, no `tool_result` to send, and no extra loop iteration on your side, except when the server-side loop pauses. They give an agent live web access and a sandboxed compute environment with a few lines of configuration. The trade-offs are cost, data-handling eligibility and a different error model: server-tool failures come back as **HTTP 200 with an error object inside the result block**, not as exceptions.

## How server tools work

```mermaid
sequenceDiagram
  participant App
  participant API as "Messages API"
  participant Srv as "Anthropic tool runtime"
  App->>API: messages + tools [web_search_20260209, web_fetch_20260209]
  API->>Srv: server_tool_use web_search(query)
  Srv-->>API: results (filtered in code when dynamic filtering runs)
  API->>Srv: server_tool_use web_fetch(url from results)
  Srv-->>API: page content
  API-->>App: content [text, server_tool_use, web_search_tool_result, server_tool_use, web_fetch_tool_result, text with citations] stop_reason end_turn
  Note over API,App: If the server loop hits its iteration limit: stop_reason pause_turn, resend to continue
```

Response blocks you will see:

- `server_tool_use`: Claude's call (`id` starts with `srvtoolu_`, `name`, `input`). **Never** return a `tool_result` for it.
- A result block: `web_search_tool_result`, `web_fetch_tool_result`, `bash_code_execution_tool_result`, `text_editor_code_execution_tool_result`, `tool_search_tool_result`.
- `usage.server_tool_use`: counters such as `web_search_requests` and `web_fetch_requests`.

Pass all of these back **unchanged** in later turns. Some carry encrypted content the API decrypts to restore context; editing or dropping it is a 400.

### `pause_turn`

The server runs its own sampling loop (search, read, search again). If it reaches its iteration limit (default 10), the response ends with `stop_reason: "pause_turn"`. Append the response content as an assistant message and send the request again with the same `tools` (and `container` ID if present). Do **not** add a "continue" user message; the trailing `server_tool_use` tells the API to resume. Cap continuations. The SDK tool runners resume paused turns automatically in current versions.

### Mixing server and client tools in one turn

If Claude calls a server tool and one of your client tools in the same group of parallel calls, the API returns `stop_reason: "tool_use"` **before** running the server tool. Return your client `tool_result`s as usual; the server tool runs on the next request.

## Web search

```python title="web_search.py"
resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    tools=[{
        "type": "web_search_20260209",
        "name": "web_search",
        "max_uses": 5,
        "allowed_domains": ["sec.gov", "investor.example.com"],        # or blocked_domains, never both
        "user_location": {"type": "approximate", "city": "Berlin", "country": "DE", "timezone": "Europe/Berlin"},
    }],
    messages=[{"role": "user", "content": "What did the company report as Q3 2026 revenue?"}],
)
```

```typescript title="web_search.ts"
const resp = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5, blocked_domains: ["contentfarm.example"] }],
  messages: [{ role: "user", content: "Summarize this week's Kubernetes CVEs with sources." }],
});
```

**Versions.** `web_search_20250305` is basic search. `web_search_20260209` adds **dynamic filtering** (Claude 4.6 and later models, Mythos Preview): Claude writes and runs code that filters results before they reach its context, improving accuracy and cutting tokens on search-heavy requests. `web_search_20260318` adds `response_inclusion: "excluded"`, which drops raw search blocks that a completed code-execution step already consumed from the response (token usage unchanged). Prefer the newest version your model and platform support.

**Dynamic filtering details.** On `_20260209` and later the tool's `allowed_callers` defaults to `["code_execution_20260120"]`, and the API provisions the code execution it needs automatically: **do not also declare the `code_execution` tool** unless your app needs code execution for its own purposes (two execution environments confuse the model). Code execution used this way costs nothing extra. Set `allowed_callers: ["direct"]` to search without filtering (required on models without programmatic tool calling). Dynamic filtering is not ZDR- or HIPAA-eligible; basic search is ZDR-eligible.

**Parameters.**

| Parameter | Meaning |
|---|---|
| `max_uses` | Cap on searches in this turn (failed searches count). Exceeding it yields a `max_uses_exceeded` error result |
| `allowed_domains` / `blocked_domains` | Bare domains with optional path (`example.com/blog`), no scheme; **both together is a 400** |
| `user_location` | `type: "approximate"` plus any of `city`, `region`, `country` (ISO 3166-1 alpha-2), `timezone` (IANA) |
| `allowed_callers` | `["direct"]` or the code-execution caller (dynamic filtering) |

Organization admins can disable web search or restrict domains in the Console; a request with the tool then fails with a 400 rather than an in-band error.

**Results and citations.** `web_search_tool_result.content` is a **list** of `web_search_result` items (`url`, `title`, `page_age`, `encrypted_content`). Citations are always on for web search: answer text blocks carry `web_search_result_location` citations with `url`, `title`, `encrypted_index` and up to 150 characters of `cited_text`; those fields do not count toward token usage. When showing outputs to end users, display the source citations.

**Errors** arrive in-band. On failure, `content` is a single **object** (not a list):

```python title="Branch on list versus error object"
for block in resp.content:
    if block.type == "web_search_tool_result":
        if isinstance(block.content, list):
            sources = [(r.title, r.url) for r in block.content]
        else:
            log.warning("web search error: %s", block.content.error_code)
            # too_many_requests | invalid_tool_input | max_uses_exceeded |
            # query_too_long | request_too_large | unavailable
```

An empty list is a successful search with no results, not an error.

**Cost**: $10 per 1,000 searches on the Claude API (failed searches are not billed) plus result content as input tokens, in this turn and in every later turn that carries it. The Batches API supports web search at the same price but throttles searches per organization.

## Web fetch

Web fetch retrieves the full content of a specific URL (HTML as text, PDFs as documents).

```python title="web_fetch.py"
resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    tools=[
        {"type": "web_search_20260209", "name": "web_search", "max_uses": 3},
        {"type": "web_fetch_20260209", "name": "web_fetch", "max_uses": 5,
         "allowed_domains": ["docs.python.org", "peps.python.org"],
         "citations": {"enabled": True},
         "max_content_tokens": 50000},
    ],
    messages=[{"role": "user", "content": "Read PEP 703 and explain how free-threading affects C extensions."}],
)
```

Key behavior:

- **URL validation (exfiltration defense).** Claude can only fetch URLs that already appeared in the conversation: in user messages, client-side tool results, or previous web search/fetch results. It cannot fetch URLs that appear only in its own output or only in the system prompt, nor URLs that look like they contain a credential you did not provide. `url_sources` lets you exclude sources (for example, results of a `run_code` tool that echoes model-written text). A blocked fetch returns `url_not_in_prior_context` or `url_not_allowed`.
- **Residual risk.** Enabling fetch where Claude processes untrusted content alongside sensitive data still carries exfiltration risk. Mitigate with `allowed_domains`, `max_uses`, `url_sources`, or by not enabling it ([prompt injection](lesson:sec-prompt-injection)).
- **Citations are optional** for fetch (off by default); enable with `citations: {enabled: true}` and you get `char_location` citations into the fetched document.
- **`max_content_tokens`** truncates large text content (approximate; not applied to PDFs). A fetched PDF that would push the request over PDF limits returns `content_too_large`.
- No JavaScript rendering; for real browsers use the client-side browser toolset.
- **Versions**: `web_fetch_20250910` basic; `_20260209` dynamic filtering; `_20260309` adds `use_cache: false` (cache bypass); `_20260318` adds `response_inclusion`.
- **Cost**: no fee beyond tokens (a 10 kB page is about 2,500 tokens; a 500 kB PDF about 125,000).

Result shape: `web_fetch_tool_result.content` is a `web_fetch_result` with `url`, `retrieved_at` and a `document` block. Error codes include `invalid_tool_input`, `url_too_long` (over 250 characters), `url_not_allowed`, `url_not_in_prior_context`, `url_not_accessible`, `too_many_requests`, `unsupported_content_type`, `content_too_large`, `max_uses_exceeded` and `unavailable`.

## Code execution

The code execution tool gives Claude a sandboxed container to run Bash and Python and to create and edit files.

```python title="code_execution.py"
upload = client.files.upload(file=("sales.csv", open("sales.csv", "rb"), "text/csv"))

resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    tools=[{"type": "code_execution_20260521", "name": "code_execution"}],
    messages=[{"role": "user", "content": [
        {"type": "text", "text": "Find the three regions with the steepest QoQ decline and chart them."},
        {"type": "container_upload", "file_id": upload.id},
    ]}],
)

for block in resp.content:
    if block.type == "bash_code_execution_tool_result":
        r = block.content
        if r.type == "bash_code_execution_result":
            print(r.return_code, r.stdout[:500], r.stderr[:200])
            for f in r.content or []:                      # files Claude created
                meta = client.files.retrieve_metadata(f.file_id)
                safe = os.path.basename(meta.filename)     # never trust the path
                client.files.download(f.file_id).write_to_file(os.path.join(OUT_DIR, safe))
        else:
            print("tool error:", r.error_code)

container_id = resp.container.id     # reuse for follow-ups: client.messages.create(container=container_id, ...)
```

**Versions** (no beta header on any): `code_execution_20250825` (Bash and file operations), `code_execution_20260120` (adds REPL state persistence and [programmatic tool calling](lesson:tools-advanced)), `code_execution_20260521` (same runtime, tells Claude about the 90-second per-cell limit in programmatic calling). The current web search/fetch tools require `_20260120` or later as their execution version. The Go SDK is a special case that reaches `_20260521` through its beta namespace.

**What Claude gets**: `bash_code_execution` (run commands) and `text_editor_code_execution` (view, create, edit files). Results arrive as `bash_code_execution_tool_result` (`stdout`, `stderr`, `return_code`, output files) and `text_editor_code_execution_tool_result`; there is no bare `code_execution_tool_result` for these versions. Errors are in-band (`unavailable`, `execution_time_exceeded`, `too_many_requests`, ...).

**Environment**: 1 CPU, about 5 GiB RAM and 5 GiB disk, Python with data-science and document libraries pre-installed (pandas, numpy, scipy, scikit-learn, matplotlib, seaborn, openpyxl, python-docx, python-pptx, pypdf, pillow, sympy and more). **No internet access** at all, so no runtime package installs: only pre-installed libraries are available. Containers last up to 30 days (checkpointed after about 5 minutes idle, restored when referenced); pass `container=<id>` to reuse files, variables and state. Not ZDR-eligible (container data retained up to 30 days).

**Files in and out**: send inputs with `container_upload` blocks referencing Files API uploads; download generated files by the `file_id`s in results with `client.files.download`. Only files created by code execution or skills are downloadable. Sanitize filenames (`basename`) before writing to disk.

**Cost**: free in any request that includes `web_search_20260209`/`web_fetch_20260209` or later; otherwise 1,550 free container-hours per organization per month, then $0.05 per container-hour.

**Availability**: Claude API, Claude Platform on AWS, Google Cloud (Anthropic managed), Foundry hosted on Anthropic; not Bedrock or Vertex AI. Web search is on Vertex AI only as basic `web_search_20250305`; web fetch is not on Vertex AI or Bedrock. Check before designing for a partner platform ([platforms](lesson:arch-platforms)).

## Cost and design considerations

| Lever | Effect |
|---|---|
| `max_uses` on search and fetch | Bounds fees and result tokens per turn |
| Dynamic filtering (`_20260209`+) | Filters results in code before they enter context; fewer tokens on search-heavy work |
| `max_content_tokens` on fetch | Caps large pages |
| `allowed_domains` | Quality (authoritative sources) and safety |
| `response_inclusion: "excluded"` (`_20260318`) | Smaller responses when code already consumed raw results |
| Context editing / compaction | Search and fetch results stay in history and are re-read every turn; clear stale ones ([long context](lesson:ctx-long-context)) |
| Effort | Lower effort tends to mean fewer searches |

Search results become input tokens on every later turn, so a research agent's cost is often dominated by accumulated results, not by search fees. Measure with `usage` and the cost API ([pricing math](lesson:api-models-tokens)).

:::exam What the exams probe here
CCDV-F items test that server tools need no client execution, that their errors arrive as 200 responses with error objects in result blocks (branch on list versus object for web search), how to handle `pause_turn`, domain filters (allowed or blocked, not both), and that web fetch only fetches URLs already in context. Distractors: "catch the exception thrown when web search fails", "send a tool_result for the srvtoolu ID", "add a 'continue' message after pause_turn", "declare code_execution alongside web_search_20260209 to enable filtering".
:::

:::key Key takeaways
- Server tools run inside the request; results are content blocks you pass back unchanged; never answer a `srvtoolu_` ID.
- `pause_turn`: resend the assistant turn as-is with the same tools; no "continue" message.
- Web search `_20260209` adds dynamic filtering via automatic code execution; do not also declare `code_execution` for it; set `allowed_callers: ["direct"]` to opt out.
- Errors are in-band with `error_code`; search success is a list, failure an object; empty list is not an error.
- Web fetch only fetches URLs already in context, supports domain filters, optional citations, `max_content_tokens`; no extra fee.
- Code execution: sandbox without internet, files via `container_upload` and Files API downloads, reusable containers; free alongside the new web tools, else $0.05/hour after 1,550 free hours.
:::

```quiz
[
  {"q": "A team wraps web search calls in try/except to catch failures, but their logs never show errors even when searches clearly failed. Why?", "options": ["The SDK silently retries any failed web searches", "Errors come back in-band inside a 200 response", "Search never fails because results are pre-cached", "Failures surface only in the usage counters field"], "answer": 1, "explain": "Server-tool errors are in-band: web_search_tool_result.content becomes an error object with error_code. Branch on list versus object."},
  {"q": "To get dynamic filtering with web_search_20260209 on claude-opus-5-5, what must you add?", "options": ["A code_execution tool next to web_search", "Nothing; filtering provisions execution itself", "The code-execution beta header on the request", "allowed_callers: ['direct'] set on the search tool"], "answer": 1, "explain": "Dynamic filtering is built into the _20260209+ versions; the API provisions code execution automatically. Adding a separate code_execution tool creates a second environment; ['direct'] disables filtering."},
  {"q": "Claude tries to fetch a URL it constructed itself in its reasoning; the fetch returns url_not_in_prior_context. What is happening?", "options": ["The site blocks Anthropic's crawler via robots.txt", "Fetch only allows URLs already seen in context", "max_uses was exceeded earlier in this turn", "The URL exceeded the 250-character limit"], "answer": 1, "explain": "To limit exfiltration, web fetch only retrieves URLs from user messages, client tool results or prior search/fetch results, not URLs that appear only in Claude's output."},
  {"q": "A research request returns stop_reason 'pause_turn' after several searches. Correct handling?", "options": ["Treat the partial answer as final and return it", "Append the turn unchanged and resend with same tools", "Append a user message: 'Please continue the search'", "Return a tool_result block for each server_tool_use id"], "answer": 1, "explain": "The server loop hit its iteration limit. Resend with the paused assistant content appended; the API resumes automatically."},
  {"q": "A code-execution step fails with ModuleNotFoundError for a niche library. What is the likely fix?", "options": ["Have Claude pip install it in the sandbox", "Use pre-installed libraries or run it client-side", "Enable the code execution networking beta", "Upload the package wheel with a document block"], "answer": 1, "explain": "The container has no internet access, so packages cannot be installed at runtime; only pre-installed libraries are available."},
  {"q": "Which configuration returns a 400?", "options": ["web_search with max_uses: 3 and user_location", "web_search with both allowed_ and blocked_domains", "web_fetch with citations enabled and max_content_tokens", "web_search_20260209 with allowed_callers: ['direct']"], "answer": 1, "explain": "allowed_domains and blocked_domains are mutually exclusive on the web tools. The others are valid configurations."}
]
```

```flashcards
[
  {"front": "Current web search / fetch types with dynamic filtering", "back": "`web_search_20260209` and `web_fetch_20260209` (later: `_20260318` adds response_inclusion; fetch `_20260309` adds use_cache)"},
  {"front": "Default allowed_callers on web_search_20260209+", "back": "`[\"code_execution_20260120\"]` (dynamic filtering); set `[\"direct\"]` to opt out"},
  {"front": "Web search price", "back": "$10 per 1,000 searches + result tokens as input; failed searches not billed"},
  {"front": "Web search error vs success shape", "back": "Success: content is a list of web_search_result; error: a single object with error_code"},
  {"front": "Web fetch URL rule", "back": "Only URLs already in the conversation (user messages, client tool results, prior search/fetch results)"},
  {"front": "Citation type from web search", "back": "`web_search_result_location` (url, title, encrypted_index, cited_text up to 150 chars); always on"},
  {"front": "Code execution result block (current versions)", "back": "`bash_code_execution_tool_result` with stdout, stderr, return_code (and text_editor_code_execution_tool_result)"},
  {"front": "Code execution sandbox facts", "back": "1 CPU, ~5 GiB RAM/disk, no internet, pre-installed Python libs, containers up to 30 days, reuse via container id"},
  {"front": "Code execution pricing", "back": "Free with web search/fetch _20260209+; else 1,550 free hours/org/month then $0.05 per container-hour"},
  {"front": "Server + client tool called in the same parallel group", "back": "API returns stop_reason tool_use first; return client results; the server tool runs on the next request"}
]
```
