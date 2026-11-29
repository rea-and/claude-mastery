---
id: tools-advanced
title: "Tool search, programmatic calling, memory, computer use, advisor"
minutes: 50
level: advanced
certs: ["CCDV-F:tools-mcp", "CCDV-F:agents", "CCAR-F:2.3", "CCAR-P:solution-design"]
summary: "Scale to large tool catalogs with tool search and defer_loading, cut round trips with programmatic tool calling, persist knowledge with the memory tool, run bash/text-editor and computer-use toolsets safely, pair models with the advisor tool, and load Agent Skills via containers."
---

Basic tool use breaks down at the edges of scale: hundreds of tools blow up context and degrade selection; chains of dozens of calls pile intermediate data into the context window; agents forget everything between sessions; some tasks need a desktop or a shell; and some need more intelligence than the fast executor model has. Anthropic ships a tool for each of these edges. This lesson covers what each does, the exact request shapes, the constraints that bite, and when each is the wrong choice.

## Tool search: large catalogs without context bloat

Loading every tool definition up front costs tokens on every request (a GitHub + Slack + Sentry + Grafana + Splunk MCP setup can consume about 55K tokens of definitions) and hurts accuracy: selection degrades past roughly 30 to 50 tools. **Tool search** lets Claude discover tools on demand: you send the whole catalog, mark most of it `defer_loading: true`, and Claude searches it, loading only the 3 to 5 tools it needs (typically an 85%+ reduction in definition tokens).

```python title="tool_search.py"
tools = [
    {"type": "tool_search_tool_bm25_20251119", "name": "tool_search_tool_bm25"},   # never deferred
    get_customer_tool,                                    # top 3-5 frequent tools stay loaded
    *[{**t, "defer_loading": True} for t in catalog],    # hundreds or thousands of tools
]
resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000, tools=tools,
                              system="You can search for tools covering GitHub, Jira, Slack and billing.",
                              messages=[{"role": "user", "content": "Open a Jira bug for the failing deploy."}])
```

How it works:

1. Two variants: `tool_search_tool_regex_20251119` (Claude writes Python `re.search` patterns, case-insensitive, max 200 characters) and `tool_search_tool_bm25_20251119` (natural-language queries, max 500 characters). Both search names, descriptions, argument names and argument descriptions.
2. You still send **every** definition on every request; `defer_loading` controls what enters the model's context, not what you send.
3. Claude calls the search (`server_tool_use`); the result is a `tool_search_tool_result` holding `tool_reference` blocks (5 by default; Claude may set `limit`). The API expands references into full definitions automatically, appended inline so the cached prefix is preserved, and Claude then calls the discovered tool with a normal `tool_use`.
4. Pass the search blocks back unchanged; never answer the `srvtoolu_` ID. Discovered tools remain usable in later turns without re-searching.

Constraints: at least one tool must be non-deferred (the search tool itself must never be deferred), or you get a 400; up to 10,000 deferred tools per request; a deferred tool cannot carry `cache_control` (put breakpoints on non-deferred tools); a `tool_reference` to an undefined tool is a 400. For MCP connector toolsets, set `defer_loading` in the `mcp_toolset`'s `default_config` or per-tool `configs`. Tool search is not billed as a separate tool; loaded definitions count as input tokens. It works on every current model and all major platforms (Bedrock via InvokeModel).

**Custom search**: implement your own retrieval (embeddings, permissions-aware filtering) as a normal client tool whose `tool_result` content is a list of `{"type": "tool_reference", "tool_name": "..."}` blocks; the API expands them the same way.

**When to use**: 10+ tools, definitions over about 10K tokens, multiple MCP servers, or a growing library. Not worth it for a handful of small tools used on every request. Optimize discoverability with consistent namespacing (`github_`, `jira_`) and keyword-rich descriptions ([tool design](lesson:tools-design)).

**Tool search versus mid-conversation tool changes.** Tool search is *discovery* (Claude finds what it needs). Mid-conversation tool changes (beta `inline-tools-2026-09-15` or `mid-conversation-tool-changes-2026-07-01`) are *control*: your app appends a `role: "system"` message with `tool_addition` / `tool_removal` blocks when the tool set should change (a mode switch, a revoked capability), without editing `tools[]` and invalidating the cache. A tool added by reference must be declared up front, usually with `defer_loading: true`.

## Programmatic tool calling

With ordinary tool use, each call is a model round trip and every result lands in context. **Programmatic tool calling** lets Claude write a script that calls your tools from inside the code execution container: when the script calls a tool, the container pauses, you run the tool and return the result **to the running code**, and only the script's final output reaches Claude's context.

```python title="programmatic_calling.py"
tools = [
    {"type": "code_execution_20260120", "name": "code_execution"},
    {"name": "query_database",
     "description": "Run a read-only SQL query. Returns a JSON array of row objects.",
     "input_schema": {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"]},
     "allowed_callers": ["code_execution_20260120"]},          # callable from code
]
resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000, tools=tools,
                              messages=[{"role": "user", "content": "Top 5 customers by Q3 revenue, per region."}])

while resp.stop_reason == "tool_use":
    calls = [b for b in resp.content if b.type == "tool_use"]
    results = [{"type": "tool_result", "tool_use_id": c.id, "content": run_sql(c.input["sql"])}
               for c in calls]                                   # caller.type == "code_execution_20260120"
    messages += [{"role": "assistant", "content": resp.content},
                 {"role": "user", "content": results}]           # ONLY tool_result blocks
    resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000, tools=tools,
                                  container=resp.container.id, messages=messages)
```

Mechanics:

- `allowed_callers`: `["direct"]` (default), `["code_execution_20260120"]` (either `_20260120` or `_20260521` is accepted and interchangeable), or both. Prefer one per tool. It guides presentation but is **not a security boundary**: be ready for a direct call anyway.
- Every `tool_use` carries `caller`: `{"type": "direct"}` or `{"type": "code_execution_20260120", "tool_id": "srvtoolu_..."}` linking it to the code run.
- In the script, tools are async Python functions taking one dict and returning the result string (`rows = json.loads(await query_database({"sql": ...}))`), so Claude can fan out with `asyncio.gather`.
- When answering pending programmatic calls, the user message must contain **only** `tool_result` blocks (no text), each with string or text content (no images or documents).
- A pending call times out after about 4 minutes, raising `TimeoutError` inside the code; each REPL cell has a 90-second wall-clock limit. Containers live up to 30 days; pass the `container` ID back.
- Not compatible with `strict: true` tools, forced `tool_choice`, or `disable_parallel_tool_use: true`; MCP connector tools and the computer/browser toolsets cannot be called programmatically; recursive `$ref` schemas fail.
- Tool results from programmatic calls do not count as input/output tokens; you pay code-execution pricing. Treat returned strings as untrusted (code-injection risk if your tool echoes external data).

**When it pays**: fan-out across many items, large results that should be filtered or aggregated before Claude sees them, agentic search. Anthropic measured roughly 38% fewer billed input tokens on a 75-tool benchmark and 20 to 40% typical savings for requests with 10 to 49 tools. **When it does not**: strictly sequential workflows where each call needs Claude's reasoning about the previous one (one benchmark cost about 8% more), a few small calls, or steps needing user feedback between calls. Measure with and without `allowed_callers` on real traffic. Available on the Claude API, Claude Platform on AWS, Google Cloud (Anthropic managed) and Foundry hosted on Anthropic; not Bedrock, Vertex AI or Haiku 4.5.

## The memory tool

The memory tool (`memory_20250818`) gives Claude a file directory, `/memories`, that persists across conversations. It is a **client-side** tool: Claude issues file commands; your code stores the files wherever you choose (disk, database, object store). When it is enabled, Claude checks its memory directory before starting work and records progress and learnings as it goes.

```python title="memory_tool.py"
from pathlib import Path
from anthropic.lib.tools import BetaAbstractMemoryTool, ToolError

class TenantMemory(BetaAbstractMemoryTool):
    def __init__(self, tenant_id: str):
        self.root = Path(f"/srv/memory/{tenant_id}").resolve()      # per-tenant isolation
    def _safe(self, p: str) -> Path:
        target = (self.root / p.removeprefix("/memories").lstrip("/")).resolve()
        if not target.is_relative_to(self.root):
            raise ToolError("path escapes the memory directory")
        return target
    def view(self, command): ...        # list directory or return file contents (optional view_range)
    def create(self, command): ...      # write file_text to path
    def str_replace(self, command): ... # replace exactly one occurrence of old_str
    def insert(self, command): ...      # insert insert_text after insert_line
    def delete(self, command): ...
    def rename(self, command): ...

runner = client.beta.messages.tool_runner(
    model="claude-opus-5-5", max_tokens=16000,
    tools=[TenantMemory(tenant_id), *business_tools],
    messages=[{"role": "user", "content": "Continue the vendor audit from where we left off."}],
)
```

TypeScript: `betaMemoryTool(handlers)` from `@anthropic-ai/sdk/helpers/beta/memory` with a `MemoryToolHandlers` object. Declared raw, the tool is just `{"type": "memory_20250818", "name": "memory"}` on the regular `messages.create`.

Design notes: confine every path to the tenant's root (`..`, symlinks, encoded traversal); never store secrets; treat PII according to your retention obligations; isolate per user or tenant; and consider what memory a malicious document could poison. Memory pairs naturally with context editing and compaction for long-horizon work: clear stale tool results from context while durable facts live in memory files. Strategy is in [long context](lesson:ctx-long-context).

## Bash and text editor tools

Anthropic-defined, schema-less, **client-executed**: declare by `type` and `name` only, never with an `input_schema`.

| Tool | Declaration | Inputs Claude sends |
|---|---|---|
| Bash | `{"type": "bash_20250124", "name": "bash"}` | `{"command": "..."}` or `{"restart": true}` (check `restart` first) |
| Text editor | `{"type": "text_editor_20250728", "name": "str_replace_based_edit_tool"}` (optional `max_characters` for `view`) | `command`: `view` (path, optional `view_range`), `create` (path, `file_text`), `str_replace` (path, `old_str`, `new_str`; exactly one match or error), `insert` (path, `insert_line`, `insert_text`; 0 = start) |

Your code keeps the shell session and filesystem between turns. Anthropic hosts no sandbox for these, so you must: run in a container or VM with least privilege; for bash, allowlist executables, reject shell operators where possible, set timeouts and resource limits, and log every command (a blocklist is not enough); for the editor, canonicalize every `path` and reject anything outside the project root. Return failures as `tool_result` with `is_error: true`. In TypeScript, let the `tools` array infer the union type; annotating it as `Anthropic.Tool[]` fails, because `Tool` is only the custom-tool variant.

## Computer use: the computer toolset

Computer use lets Claude operate a desktop via screenshots, mouse and keyboard. It is client-side: your app provides the (sandboxed) environment and executes actions.

```python title="computer_toolset.py"
resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=8000,
    tools=[{"type": "computer_toolset_20260801",                 # no name, no display size
            "configs": {"zoom": {"enabled": False}}}],          # optional: disable members
    messages=[{"role": "user", "content": "Open System Settings and enable dark mode."}],
)
results = []
for b in resp.content:
    if b.type == "tool_use" and getattr(b, "toolset_name", None) == "computer":
        if b.name in ("screenshot", "zoom"):
            img = vm.screenshot(fit_to_model_limits=True)        # API rejects oversized images here
            results.append({"type": "tool_result", "tool_use_id": b.id, "toolset_name": "computer",
                            "content": [{"type": "image", "source": {"type": "base64",
                                         "media_type": "image/png", "data": img}}]})
        else:
            vm.perform(b.name, b.input)                          # left_click, type, key, scroll...
            results.append({"type": "tool_result", "tool_use_id": b.id,
                            "toolset_name": "computer", "content": "OK"})
```

Key facts for `computer_toolset_20260801` (GA, no beta header): one entry with no `name` and no display dimensions; all 17 member tools (including `zoom`) on by default, toggled via `configs`; Claude's calls are `tool_use` blocks whose **`name` is the action** (not `input.action`), carrying `toolset_name: "computer"`, often several per turn (batch actions); return one `tool_result` per call, **each echoing `toolset_name: "computer"`** (omitting it is rejected); only `screenshot` and `zoom` need images; coordinates are in the pixel space of the full screenshots you return; screenshots must already fit model image limits (they are rejected, not downscaled). On the Claude API and Google Cloud, **Opus 5.5 and Sonnet 5.5 accept only the toolset**; the older `computer_20251124` tool (beta `computer-use-2025-11-24`, `name: "computer"`, `display_width_px`/`display_height_px`, `input.action`) returns a 400 there, though Bedrock still accepts it. Run computer use in a dedicated VM or container with minimal privileges, no access to secrets, and human confirmation for consequential actions: screens are a prompt-injection surface ([prompt injection](lesson:sec-prompt-injection)). The browser toolset (`browser_toolset_20260801`) follows the same pattern for browsers.

## The advisor tool (beta)

The advisor tool pairs a fast, cheaper **executor** (the request's `model`) with a more capable **advisor** (the `model` inside the tool) that the executor consults mid-generation for planning and hard decisions. The executor does most of the token generation; the advisor contributes strategic guidance.

```python title="advisor.py"
resp = client.beta.messages.create(
    model="claude-sonnet-5-5",                                    # executor
    max_tokens=32000,
    betas=["advisor-tool-2026-03-01"],
    tools=[{"type": "advisor_20260301", "name": "advisor", "model": "claude-opus-5-5",
            "max_uses": 3, "max_tokens": 4000,
            "caching": {"type": "ephemeral", "ttl": "5m"}}, *tools],
    system="Consult the advisor before committing to a migration plan or when tests fail twice.",
    messages=messages,
)
for b in resp.content:
    if b.type == "advisor_tool_result":
        kind = b.content.type      # advisor_result | advisor_redacted_result | advisor_tool_result_error
```

Rules:

- **The advisor must be at least as capable as the executor**; invalid pairs are a 400. Examples: a `claude-sonnet-5-5` executor accepts Opus 5.5, Opus 5, Sonnet 5.5 and Fable/Mythos advisors (not Opus 4.8/4.7/4.6, Sonnet 5 or Sonnet 4.6); a `claude-opus-5-5` executor accepts Opus 5.5, Opus 5 or Fable/Mythos; a Fable 5.2 executor accepts only Fable 5.2 or Mythos 5.2. Check the pairing table before deploying.
- **Payload shape depends on the advisor**: `advisor_result` (plaintext `text`, e.g. Opus 4.8 advisors) or `advisor_redacted_result` (`encrypted_content`, from Opus 5.5, Opus 5, Sonnet 5.5, Haiku 5.5 and Fable/Mythos advisors), or `advisor_tool_result_error` (`max_uses_exceeded`, `overloaded`, ...). Switch on `content.type`; encrypted advice cannot be read, only replayed.
- Options: `max_uses` per request, `max_tokens` per consultation (advice truncated with a note at the cap), `caching` for the advisor's own prompt.
- Executors that reject forced `tool_choice` (Sonnet 5.5, Opus 5.5) must be **nudged from the prompt** to consult.
- Multi-turn: append full content including `advisor_tool_result` blocks; set `caching` once and do not change or remove the advisor mid-conversation (an edit to `tools` that invalidates thinking blocks where the history check is enforced).
- Beta on the Claude API and Claude Platform on AWS only. Managed Agents offers an advisor through its `multiagent` configuration instead.

Use it when most of a task is routine but a few decisions need top-tier judgment; compare against simply running the stronger model at lower effort, measured as cost per completed task ([model selection](lesson:ctx-cost-latency)).

## Agent Skills via the container

Agent Skills package instructions, scripts and resources that Claude loads when relevant (Anthropic's pre-built `pptx`, `xlsx`, `docx`, `pdf` skills, or your own uploaded via the Skills API). On the Messages API, skills run inside the code execution container:

```typescript title="skills_via_container.ts"
const resp = await client.beta.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  betas: ["code-execution-2025-08-25"],
  container: { skills: [{ type: "anthropic", skill_id: "pptx", version: "latest" }] },
  tools: [{ type: "code_execution_20260521", name: "code_execution" }],
  messages: [{ role: "user", content: "Create a 5-slide deck summarizing Q3 results." }],
});
// Generated files appear as file IDs in the code execution results: download with client.files.download(id)
```

Requirements: the beta messages endpoint with `code-execution-2025-08-25`, `container.skills` listing skills (`type: "anthropic"` or your custom skill IDs, with versions), and the code execution tool. The Skills API is out of beta (no `skills-2025-10-02` header; `GET /v1/skills` lists them). This is not Managed Agents: no `client.beta.agents` or sessions are involved. Availability matches code execution (not Bedrock or Vertex AI). Skill authoring and organizational strategy are in [Agent Skills](lesson:agents-skills).

```mermaid
flowchart TD
  Q["What limit are you hitting?"] --> A{"Too many tools?"}
  A -- yes --> TS["Tool search + defer_loading"]
  A -- no --> B{"Many chained calls with bulky intermediate data?"}
  B -- yes --> PTC["Programmatic tool calling"]
  B -- no --> C{"Needs to remember across sessions?"}
  C -- yes --> MEM["Memory tool (+ context editing)"]
  C -- no --> D{"Needs a GUI or shell?"}
  D -- GUI --> CU["Computer / browser toolset in a sandbox"]
  D -- shell --> BT["Bash + text editor in a sandbox"]
  D -- no --> E{"Mostly routine but a few hard decisions?"}
  E -- yes --> ADV["Advisor tool (validate the pairing)"]
  E -- no --> F{"Need document generation recipes?"}
  F -- yes --> SK["Agent Skills via container"]
```

:::exam What the exams probe here
CCDV-F tools-mcp items test: `defer_loading` with tool search (and that the search tool itself is never deferred), programmatic tool calling via `allowed_callers` and the "only tool_result blocks" rule, the memory tool as client-side storage you must secure, schema-less declaration of bash/text-editor tools, and advisor pairing direction (advisor at least as capable as executor). CCAR-F 2.3 frames large tool sets as a reliability problem: scope tools per agent, and use discovery rather than loading everything. Distractors: "defer every tool including the search tool", "allowed_callers is a security boundary", "add text to the tool_result message for programmatic calls", "define a custom tool named bash with your own schema to get Anthropic's bash behavior".
:::

:::key Key takeaways
- Tool search (regex or BM25) plus `defer_loading: true` scales to thousands of tools; keep 3-5 frequent tools and the search tool non-deferred.
- Programmatic tool calling (`allowed_callers: ["code_execution_20260120"]`) keeps intermediate results out of context; reply with only `tool_result` blocks; it is not a security boundary.
- The memory tool (`memory_20250818`) is client-side file storage under `/memories`: isolate per tenant and confine paths.
- Bash and text editor are schema-less client tools; you own the sandbox, allowlists and path checks.
- Computer use on Opus 5.5 / Sonnet 5.5 (Claude API, Google Cloud) requires `computer_toolset_20260801`: no name, action in `tool_use.name`, echo `toolset_name` in every result.
- Advisor (beta `advisor-tool-2026-03-01`): advisor at least as capable as executor; switch on the result content type; nudge via prompt on models without forced tool_choice.
- Agent Skills on the Messages API run through `container.skills` + code execution with beta `code-execution-2025-08-25`.
:::

```quiz
[
  {"q": "A team sets defer_loading: true on every tool, including tool_search_tool_bm25, and gets a 400. Why?", "options": ["BM25 search also requires the regex variant", "The search tool itself must stay non-deferred", "Every deferred tool must carry cache_control", "Tool search needs a beta header they omitted"], "answer": 1, "explain": "The API rejects requests where all tools are deferred. The search tool itself must never be deferred; keeping the most-used tools loaded is also recommended."},
  {"q": "An agent must check 200 endpoints and report only failing ones. Each check returns a large JSON payload. Which feature best reduces tokens and round trips?", "options": ["Parallel tool use with 200 tool_use blocks per turn", "Programmatic tool calling from code execution", "Tool search with every check tool deferred", "The advisor tool with an Opus 5.5 advisor"], "answer": 1, "explain": "Programmatic calling lets a script fan out, filter and aggregate in the container; only the final summary reaches Claude's context."},
  {"q": "While answering pending programmatic tool calls, a harness appends a text block 'Here are the results' after the tool_result blocks. What happens?", "options": ["The text is ignored and execution continues", "Rejected: only tool_result blocks are allowed", "The text is piped to the running code as stdin", "Claude answers the text instead of the code"], "answer": 1, "explain": "When programmatic calls are pending, the user message must contain only tool_result blocks with string or text content."},
  {"q": "A multi-tenant SaaS enables the memory tool. Which control is most important?", "options": ["Encrypt memory files with the tenant's Anthropic API key", "Per-tenant roots with every path confined to them", "Restrict Claude to only the view and create commands", "Store memories inside the system prompt instead of files"], "answer": 1, "explain": "The memory tool is client-side; your handler must isolate tenants and canonicalize paths to prevent traversal. The reference implementations have no access control."},
  {"q": "Code using computer_20251124 with display_width_px fails on claude-opus-5-5 via the Claude API. What is required?", "options": ["Add the computer-use-2025-11-24 beta header", "Use computer_toolset_20260801 and echo toolset_name", "Switch the tool type to browser_toolset_20260801 instead", "Name the tool 'computer' and drop the display size"], "answer": 1, "explain": "Opus 5.5 accepts only the computer toolset on the Claude API and Google Cloud. The entry has no name or display size; actions arrive as tool_use names; every result must echo toolset_name: computer."},
  {"q": "Which advisor configuration is valid?", "options": ["Executor claude-opus-5-5, advisor claude-sonnet-5-5", "Executor claude-sonnet-5-5, advisor claude-opus-5-5", "Executor claude-sonnet-5-5, advisor claude-opus-4-8", "Executor claude-fable-5-2, advisor claude-opus-5-5"], "answer": 1, "explain": "The advisor must be at least as capable as the executor, per the pairing table. Sonnet 5.5 rejects Opus 4.8 advisors; Fable 5.2 accepts only Fable 5.2 or Mythos 5.2; Sonnet 5.5 cannot advise Opus 5.5."}
]
```

```flashcards
[
  {"front": "Tool search tool types", "back": "`tool_search_tool_regex_20251119` (Python regex, max 200 chars) and `tool_search_tool_bm25_20251119` (natural language, max 500 chars)"},
  {"front": "What a tool search returns", "back": "A tool_search_tool_result with tool_reference blocks (5 by default) that the API expands into full definitions"},
  {"front": "Tool search limits", "back": "Up to 10,000 deferred tools; at least one non-deferred; deferred tools cannot carry cache_control"},
  {"front": "Enable programmatic calling on a tool", "back": "Add code execution (`_20260120`+) and set `allowed_callers: [\"code_execution_20260120\"]` on the tool"},
  {"front": "PTC incompatibilities", "back": "strict: true tools, forced tool_choice, disable_parallel_tool_use, MCP connector tools, computer/browser toolsets"},
  {"front": "Memory tool declaration and commands", "back": "`{type: \"memory_20250818\", name: \"memory\"}`; view, create, str_replace, insert, delete, rename under /memories (client-side)"},
  {"front": "Bash and text editor declarations", "back": "`{type: \"bash_20250124\", name: \"bash\"}`, `{type: \"text_editor_20250728\", name: \"str_replace_based_edit_tool\"}`; no input_schema"},
  {"front": "Computer toolset essentials", "back": "`{type: \"computer_toolset_20260801\"}` (no name/size), action = tool_use.name, results echo `toolset_name: \"computer\"`, 17 members via configs"},
  {"front": "Advisor tool type and beta", "back": "`advisor_20260301` with `model`, beta `advisor-tool-2026-03-01`; advisor >= executor capability"},
  {"front": "Agent Skills on the Messages API", "back": "beta messages + `code-execution-2025-08-25`, `container: {skills: [...]}`, code_execution tool; download outputs via Files API"}
]
```
