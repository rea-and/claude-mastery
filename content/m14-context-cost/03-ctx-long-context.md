---
id: ctx-long-context
title: "Managing long context: compaction, editing, threads, memory"
minutes: 45
level: advanced
certs: ["CCAR-F:5.1", "CCAR-F:5.4", "CCDV-F:prompt-context", "CCDV-F:agents", "CCAR-P:models-context"]
summary: "Keep long conversations and agent runs accurate and affordable: trim tool output at the source, pin critical facts outside summarized history, counter position effects, and apply context editing, server-side compaction, message threads, the memory tool and fresh starts where each fits."
---

Claude's current models accept up to 1M tokens, but a bigger window is not a better one. As context grows, recall of specific details degrades ("context rot"), information buried in the middle of long inputs is used less reliably than information at the start or end, and every token is re-billed on every turn. Long-running agents hit all three: tool results pile up, early facts get diluted, and cost climbs quadratically. This lesson is the engineering toolkit for keeping the *right* tokens in context. The discipline of context engineering in general (just-in-time retrieval, minimal high-signal prompts) is introduced in [Prompt chaining and context engineering](lesson:prompt-chaining-context); Claude Code's own `/compact` and `/clear` are in [Sessions, context window and cost](lesson:cc-sessions-context).

## Why long context fails, concretely

| Failure | What it looks like | Root cause |
|---|---|---|
| **Detail loss through progressive summarization** | "The customer was promised a refund" instead of "$212.40 refund promised by 2026-12-05, case #48213" | Each summary pass compresses numbers, dates, percentages and stated expectations into vague prose |
| **Lost in the middle** | A research synthesis omits a key finding from report 7 of 14 | Models attend most reliably to the beginning and end of long inputs |
| **Tool-result bloat** | 30 order lookups × 40 fields each fill 120K tokens; only 5 fields per lookup mattered | Raw API payloads accumulate and are re-sent every turn |
| **Context degradation in long sessions** | The agent starts citing "typical patterns" instead of the specific class it found an hour ago | Relevant early findings are drowned out by later exploration output |
| **Incoherence from dropped history** | Claude re-asks for information the user already gave | The application didn't send the full prior conversation (the API is stateless) |

The last one is basic but examinable: **the Messages API is stateless**. Coherence across turns requires sending the complete relevant history on every request (or using a mechanism that does it for you, like message threads or compaction blocks). See [Conversations, roles and statelessness](lesson:api-conversations).

## The toolbox at a glance

```mermaid
flowchart TD
  A[Context growing or quality slipping] --> B{Where do the tokens come from?}
  B -->|Bulky tool results| C[Trim at the source: return only needed fields]
  C --> D{Still large over a long loop?}
  D -->|Yes| E["Context editing: clear old tool results / thinking"]
  B -->|Long conversation history| F{Near the window or quality dropping?}
  F -->|Yes| G["Compaction: on-demand or threshold, server-side summary"]
  B -->|Facts must survive summarization| H[Case facts block outside summarized history]
  B -->|State must survive sessions or restarts| I[Memory tool / progress and manifest files]
  B -->|Self-contained bulky subtask| J[Subagent returns a compact structured result]
  A --> K{Task changed or context contaminated?}
  K -->|Yes| L[Start fresh with a handoff summary]
  A --> M{Only upload size and TTFT hurt?}
  M -->|Yes| N["Message threads: send only new messages"]
```

| Tool | Scope | Changes what Claude sees? | Breaks prompt cache? | Best for |
|---|---|---|---|---|
| Trim tool output at the source | Every call | Yes, by design | No (it's never added) | Always; the cheapest fix |
| Case facts block | Every turn | Adds a small pinned block | No, if appended or kept after the cached prefix | Transactional facts that must stay exact |
| Context editing (beta) | Within a conversation | Removes old tool results / thinking | Yes, at each clear | Long tool loops where old results are stale |
| Compaction (beta) | Within a conversation | Replaces history with a summary | Yes, once per compaction | Conversations approaching the window |
| Message threads (beta) | Within a conversation | No | No (caching still configured by you) | Upload size and TTFT in long loops |
| Memory tool / files | Across sessions | Claude reads what it saved | No | Persistent knowledge, crash recovery |
| Subagents | Per subtask | Main agent sees only the result | Subagent has its own prefix | Exploration that would flood the main context |
| Start fresh | Task boundary | Everything | Yes | New task, polluted context |

## Trim tool output before it enters context

The highest-leverage fix is not a context-management feature at all: **don't let irrelevant tokens in.** A tool that returns 40 fields when the task needs 5 costs those 35 fields on every subsequent turn.

```python title="trim_tool_results.py"
RETURN_FIELDS = ("order_id", "status", "total", "delivered_on", "return_eligible_until")

def lookup_order_for_returns(order_id: str) -> dict:
    raw = orders_api.get(order_id)            # 40+ fields: warehouse codes, SKU metadata, audit trail...
    trimmed = {k: raw.get(k) for k in RETURN_FIELDS}
    trimmed["items"] = [{"sku": i["sku"], "name": i["name"], "qty": i["qty"]} for i in raw["items"]]
    return trimmed                             # ~120 tokens instead of ~2,500
```

Design tools with narrow accessors (`get_return_status(order_id)` rather than `get_order_everything`), `fields` or `detail` parameters, pagination and limits (see [Designing great tools](lesson:tools-design)). Where a tool must stay generic (a third-party MCP server), filter in a hook or wrapper before the result is appended (the Agent SDK's `PostToolUse` hooks are built for this; see [The Claude Agent SDK](lesson:agents-agent-sdk)), or let programmatic tool calling filter intermediate results in code ([Tool search, programmatic calling, memory](lesson:tools-advanced)).

## Pin critical facts outside summarized history

Summaries are lossy by nature. Amounts, dates, order numbers, statuses and promises made to the customer are exactly what summaries blur, and exactly what a support agent must get right. The fix is architectural: **extract transactional facts into a structured "case facts" block that is re-sent with every request, separate from the conversation history that may get summarized or compacted.**

```python title="case_facts.py"
import json
import anthropic

client = anthropic.Anthropic()

case_facts = {
    "customer": {"id": "C-88123", "name": "Dana Ortiz", "tier": "gold"},
    "issues": [
        {"issue_id": 1, "order_id": "A-1001", "type": "damaged_item", "amount": 212.40,
         "status": "refund_approved", "promised": "refund to card by 2026-12-05"},
        {"issue_id": 2, "order_id": "A-1007", "type": "late_delivery", "amount": None,
         "status": "investigating", "promised": "update by end of day 2026-11-30"},
    ],
    "customer_expectations": ["Wants refund on the original card, not store credit"],
}

def update_facts(tool_name: str, result: dict) -> None:
    """Called by the tool loop: copy authoritative values from tool results into the facts block."""
    if tool_name == "issue_refund":
        for issue in case_facts["issues"]:
            if issue["order_id"] == result["order_id"]:
                issue.update(status="refunded", amount=result["refunded_amount"],
                             refund_id=result["refund_id"])

def ask(history: list[dict]) -> anthropic.types.Message:
    facts_msg = {
        "role": "system",   # mid-conversation system message: after the cached history (Opus 5.5 supports it)
        "content": "<case_facts>\n" + json.dumps(case_facts, indent=1) + "\n</case_facts>\n"
                   "These facts are authoritative. Quote amounts, dates and IDs from here, "
                   "not from the conversation summary.",
    }
    return client.messages.create(
        model="claude-opus-5-5",
        max_tokens=16000,
        cache_control={"type": "ephemeral"},
        system=[{"type": "text", "text": SUPPORT_SYSTEM_PROMPT, "cache_control": {"type": "ephemeral"}}],
        messages=history + [facts_msg],        # a fresh copy each turn; history stays append-only
    )
```

Why this works:

- The facts are **extracted deterministically** from tool results (code, not the model's memory), so they stay exact.
- For **multi-issue sessions**, a structured per-issue layer (order IDs, amounts, statuses) prevents issue 2's details bleeding into issue 1 when history is summarized.
- Because it is re-sent each turn *after* the cached prefix, it doesn't invalidate the cache. (On models without mid-conversation system messages, append it as a text block in the latest user turn.) If you previously sent an older copy, leave it in history rather than deleting it; deleting earlier messages is a history edit.
- When you compact, the facts block survives untouched; you can even tell the compaction `instructions` to defer to it.

:::exam CCAR-F 5.1 patterns
- Summaries lose **numbers, percentages, dates and customer-stated expectations** → keep a **persistent case facts block** outside the summarized history. Distractor: "ask the summarizer to be more careful" or "summarize more often".
- Multi-issue sessions → **separate structured layer per issue** (order IDs, amounts, statuses).
- Tool results consume tokens out of proportion to relevance (40+ fields, 5 needed) → **trim to relevant fields before they accumulate**.
- **Lost in the middle** → put **key findings summaries at the beginning** of aggregated input and organize details with **explicit section headers**.
- Downstream agents with limited context → have **upstream agents return structured data** (key facts, citations, relevance scores) instead of verbose reasoning, and include **metadata** (dates, source locations, method) for synthesis.
- Coherence across turns requires **passing the complete conversation history** on each request.
:::

## Counter position effects when aggregating

When you combine many inputs (subagent reports, retrieved documents, test results) into one prompt:

```text
<key_findings>
1. Revenue recognition change (report 7, p.12): adopted ASC 606 early, +$4.1M Q3.
2. Two auditors disagree on inventory valuation (reports 3 and 11).
3. No material weakness found in controls (all reports).
</key_findings>

## Report 1: Revenue (source: 10-Q 2026-Q3, analyst: subagent-revenue, retrieved 2026-11-20)
...
## Report 2: Inventory (source: auditor memo A, dated 2026-10-02)
...
```

- **Summary first**: a short, structured digest at the top, so the most important content sits in the most reliably attended region.
- **Explicit section headers** with source metadata make middle sections addressable and citable.
- **Place documents before the question** in long prompts, and ask Claude to quote relevant passages before answering (see [Structure: system prompts, roles and XML](lesson:prompt-structure)).

The same applies upstream: instruct subagents to return compact, structured results with metadata, for example:

```json
{"finding": "ASC 606 adopted early", "impact_usd": 4100000, "period": "2026-Q3",
 "source": {"doc": "10-Q 2026-Q3", "page": 12}, "confidence": "high",
 "method": "read revenue footnote; cross-checked MD&A"}
```

rather than three paragraphs of their reasoning. That keeps the coordinator's context small and preserves provenance (see [Reliability: errors, escalation and provenance](lesson:agents-reliability) and [Multi-agent architecture](lesson:agents-multi-agent)).

## Context editing: clear stale tool results and thinking

Context editing (beta header `context-management-2025-06-27`, on `client.beta.messages`) removes old content server-side before the model sees the request. It **prunes**, it does not summarize.

```python title="context_editing.py"
response = client.beta.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    betas=["context-management-2025-06-27"],
    tools=[*TOOLS, {"type": "memory_20250818", "name": "memory"}],
    context_management={
        "edits": [
            # When combining strategies, clear_thinking must come first.
            {"type": "clear_thinking_20251015", "keep": {"type": "thinking_turns", "value": 2}},
            {
                "type": "clear_tool_uses_20250919",
                "trigger": {"type": "input_tokens", "value": 120000},   # default 100,000
                "keep": {"type": "tool_uses", "value": 5},              # default 3 most recent pairs
                "clear_at_least": {"type": "input_tokens", "value": 30000},  # skip clears not worth a cache rewrite
                "exclude_tools": ["memory", "get_case_facts"],          # never clear these
                # "clear_tool_inputs": True,  # also clear the tool_use parameters (default false)
            },
        ]
    },
    messages=messages,
)
for edit in response.context_management.applied_edits:
    print(edit.type, edit.cleared_input_tokens)
```

| Strategy | Parameters (defaults) |
|---|---|
| `clear_tool_uses_20250919` | `trigger` (100,000 input tokens; or `tool_uses`), `keep` (3 tool uses), `clear_at_least` (none), `exclude_tools` (none), `clear_tool_inputs` (false) |
| `clear_thinking_20251015` | `keep`: `{type: "thinking_turns", value: N}` (1 when the strategy is present) or `"all"` |

Operational rules:

- **Every clear rewrites the cached conversation** from the clearing point, so context editing is a *window* tool, not a savings lever. In Anthropic's measurements it can cost more than it saves if it fires often. Set the trigger high and use `clear_at_least` so clears happen rarely and in big chunks.
- **Pair it with the memory tool**: as the context approaches the threshold, Claude receives an automatic warning so it can save important results to memory files before they are cleared.
- Server-side clearing is the safe way to prune on models that run the preserved-thinking check: the check compares the conversation *as you sent it*, so server-side edits don't count as history edits, whereas the same trim done client-side invalidates later thinking blocks.

## Compaction: server-side summarization

Compaction replaces older turns with a summary Claude writes on the server. Two beta forms exist; Anthropic recommends **on-demand** where available.

### Compaction on demand (`compact-2026-09-04`)

Your code decides when. Send the conversation as it stands with a top-level `compaction` parameter; the response is a single `compaction` block (summary text plus a `signature`) with `stop_reason: "compaction"` and no reply.

```python title="compact_on_demand.py"
from anthropic.types.beta import BetaMessageParam

COMPACT_AT = 600_000      # your input budget, well below the 1M window

def total_input(u) -> int:
    return u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens

def maybe_compact(history: list[BetaMessageParam], last_usage) -> list[BetaMessageParam]:
    if total_input(last_usage) + last_usage.output_tokens < COMPACT_AT:
        return history
    summary = client.beta.messages.create(
        model="claude-opus-5-5",
        max_tokens=8000,                         # caps thinking + summary; allow thousands
        betas=["compact-2026-09-04"],
        system=SUPPORT_SYSTEM_PROMPT,            # same system and tools as the conversation
        tools=TOOLS,
        messages=history,                        # last assistant turn must not end in an unanswered tool call
        compaction={
            "type": "summarize",
            "instructions": ("Summarize this support case. Preserve every order ID, amount, date, "
                             "promise made to the customer and open question verbatim. "
                             "Do not call tools; respond with the summary only."),
        },
    )
    if summary.stop_reason != "compaction":      # max_tokens, tool_use, refusal...: keep history, retry later
        return history
    return [{"role": "assistant", "content": summary.content}]   # block goes FIRST; summarized turns removed
```

Rules: send the `compact-2026-09-04` header on the compaction request **and every later request** carrying the block; send the block exactly as returned (signature included) and exactly one block; remove the summarized messages (leaving some in front of the block is a 400 `compaction_block_misplaced`; leaving them after it silently re-sends them); `instructions` (up to 16,384 characters) **replaces** the default summarization prompt, so state what must be retained; images, documents and fetched URLs inside the summarized range are gone afterwards; you can't combine `compaction` with `context_management` on one request; usage is reported under `usage.iterations` (top-level counts are zero). Variants keep recent turns verbatim or compact in the background while the conversation continues. The SDK tool runner can do it for you with `compact_before_next_turn()` (Python) / `compactBeforeNextTurn()` (TypeScript).

### Compaction at a token threshold (`compact-2026-01-12`)

The API decides: when input reaches the trigger, it summarizes inside the request and returns a `compaction` block at the start of the response.

```python
response = client.beta.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    betas=["compact-2026-01-12"],
    context_management={"edits": [{
        "type": "compact_20260112",
        "trigger": {"type": "input_tokens", "value": 300000},   # default 150,000; minimum 50,000
        "instructions": "Preserve all IDs, amounts, dates and commitments verbatim.",
        # "pause_after_compaction": True,  # returns stop_reason "compaction" so you can reinsert turns
    }]},
    messages=messages,
)
messages.append({"role": "assistant", "content": response.content})   # append ALL content, not just text
```

**The critical bug to avoid**: appending only the text of the response. The `compaction` block must be passed back; the API uses it to drop what came before. Extract only `text` and you silently lose the compaction state (and keep paying for the full history). Sum `usage.iterations` to get the true billed tokens, since the compaction step is a separate sampling iteration.

Compaction pays in sessions long enough to need it (roughly a third off the bill on a long run in Anthropic's measurements, nothing on short runs). Make any model or effort change on the first request *after* a compaction, where the cache is already cold.

## Message threads: stop re-sending the conversation

Message threads (beta `message-threads-2026-08-12`) are about **upload size and time to first token**, not context size. With a `thread` field, the API holds the conversation briefly so each later request sends only new messages:

```python title="threads.py"
thread = client.beta.messages.thread(
    model="claude-opus-5-5",
    max_tokens=16000,
    cache_control={"type": "ephemeral"},     # threads don't cache for you
    system="You are a support agent for Acme. Keep replies short.",
    unsupported_request_behavior="continue_unthreaded",
)
thread.send({"role": "user", "content": "Hi! I have a question about an order."})   # creates
reply = thread.send({"role": "user", "content": "How long does standard shipping take?"})  # continues
```

- Model sees the **same full conversation**; pricing and rate limits are unchanged.
- **Best-effort**: threads expire 5 minutes after the last request (deleted within an hour). A continue can fail with `thread_not_found`; your application must keep its own copy and replay. The SDK helper does this in memory.
- `system`, `tools`, `model`, `thinking`, `context_management`, `output_config` and other fixed fields can't change within a thread.
- **Not combinable** with compaction, most context editing (only `clear_thinking_20251015` with `keep: "all"`), Message Batches or token counting. To compact, start a new thread from a summary you write. Not ZDR-eligible.

Use threads on top of caching for long, append-only loops; use compaction or editing when the *context itself* is the problem.

## Memory: state that outlives the context window

### The memory tool

The memory tool (`{"type": "memory_20250818", "name": "memory"}`) is a client-side tool: Claude issues `view`, `create`, `str_replace`, `insert`, `delete` and `rename` commands against a `/memories` directory, and **your code** implements the storage (Python and TypeScript SDKs provide `BetaAbstractMemoryTool` / `betaMemoryTool` helpers). Claude typically checks memory at the start of a task and records progress, decisions and learned facts as it goes, so knowledge survives context clears, compaction and new sessions.

Security requirements: constrain every path to the memory root (prevent `../` traversal), keep per-user directories with authentication in multi-user systems, never store secrets, and treat memory contents as untrusted on read (a poisoned memory file is a persistent prompt injection).

### External state files

The same idea without a special tool, common in coding agents and long-horizon tasks:

- **Progress files** (`PROGRESS.md`, `TODO.md`): what's done, what's next, decisions made. A fresh context resumes from them.
- **Scratchpad notes** during exploration: key findings with file paths and class names, re-read before answering later questions, which counters "typical patterns" drift in long sessions.
- **Structured state for crash recovery**: each agent exports state to a known location (`state/agent-<name>.json`); on resume the coordinator loads a manifest and injects the relevant state into each agent's prompt.
- **Git** as memory: commits and messages record what changed and why.

Phase-based exploration combines these: explore with subagents that each return a compact summary, write the summaries to a notes file, then start the next phase with that summary injected into fresh context (see [Understanding large and unfamiliar codebases](lesson:cc-codebase-exploration) and [Designing the agent loop](lesson:agents-loop-design)).

## Summarization strategies that don't lose facts

When you must summarize (compaction instructions, your own summarizer, handoffs between agents):

1. **Separate facts from narrative.** Facts go into the structured block, verbatim; narrative can be compressed.
2. **Tell the summarizer what must survive**: identifiers, amounts, dates, commitments, open questions, user preferences, decisions and their reasons.
3. **Summarize hierarchically**: recent turns verbatim, older turns summarized, oldest turns summarized more aggressively.
4. **Prefer one compaction to many**: each pass loses detail; summarizing a summary of a summary compounds it.
5. **Verify**: for critical workflows, check that every ID and amount in the facts block still appears correctly in the model's next answer (an eval, not a hope).

If you write your own summarizer on a model with preserved thinking, the thinking blocks in turns you rewrite fail the prefix check; the API's compaction handles this for you.

## When to start fresh

Sometimes the best context management is a new conversation:

- **The task changed.** A new feature, a new customer, a new question unrelated to the last hour of work. Old context is noise that costs tokens and attention.
- **The context is contaminated**: a wrong assumption the model keeps returning to, failed approaches it keeps retrying, injected content from an untrusted source.
- **Quality is drifting** despite compaction: answers turn generic, earlier specifics get contradicted.
- **A clean review is needed**: an independent instance without the generator's reasoning catches more issues than self-review in the same context (see [Git, GitHub and code review](lesson:cc-git-github)).

Start fresh with a **handoff**: a compact brief (goal, constraints, decisions made, current state, open questions, pointers to files and notes) rather than the raw transcript. That is also how good subagent briefs are written.

:::key Key takeaways
- Long context degrades recall, buries mid-context information and multiplies cost; manage what enters, not just how much fits.
- First line of defense: trim tool output to the fields the task needs before it accumulates.
- Keep transactional facts (IDs, amounts, dates, promises, statuses) in a structured case facts block re-sent each turn outside the summarized history; use per-issue layers in multi-issue sessions.
- Put key findings first and use explicit, sourced section headers to counter lost-in-the-middle; have upstream agents return structured facts with metadata.
- Context editing prunes old tool results/thinking (trigger, keep, clear_at_least, exclude_tools); compaction summarizes (on-demand `compaction: {type: "summarize"}` or threshold `compact_20260112`, default 150K) and its block must be passed back intact.
- Message threads cut upload size and TTFT but not context, and can't be combined with compaction or batches. Memory tool and state files carry knowledge across sessions; start fresh with a handoff brief when the task changes.
:::

```quiz
[
  {"q": "After a support conversation is summarized to save context, the agent tells a customer 'your refund is being processed' instead of '$212.40 refunded to your card by Dec 5'. What is the most robust fix?",
   "options": ["Tell the summarizer to keep all numbers", "Pin a case facts block outside the history", "Summarize more often so each pass is smaller", "Switch to a model with a larger context window"],
   "answer": 1,
   "explain": "Summaries are lossy by nature. Extracting transactional facts deterministically into a block re-sent every turn keeps them exact regardless of what happens to the history. Prompting the summarizer helps but doesn't guarantee it."},
  {"q": "An order-lookup tool returns 45 fields per order, and a returns agent needs only 5. After 25 lookups the context is huge. What should you change first?",
   "options": ["Enable context editing with a low trigger", "Trim the tool output to needed fields", "Compact the conversation every five turns", "Move order data into the memory tool"],
   "answer": 1,
   "explain": "Trimming at the source keeps irrelevant tokens from ever accumulating and doesn't break the cache. Editing and compaction treat the symptom and rewrite the cached prefix each time they fire."},
  {"q": "A coordinator combines 14 subagent reports and keeps omitting findings that appear in the middle reports. Which restructuring helps most?",
   "options": ["Concatenate the reports in random order", "Lead with key findings and use sourced headers", "Raise max_tokens on the synthesis request", "Append the key report at the very end twice"],
   "answer": 1,
   "explain": "Models attend best to the beginning and end of long inputs. A structured digest at the top plus explicit headers makes every report's key points prominent and addressable."},
  {"q": "With threshold compaction enabled, an app appends only the text of each response to its history. What goes wrong?",
   "options": ["Nothing; the server tracks compaction state itself", "The compaction block is lost with its state", "The request fails with a compaction_block_misplaced error", "Compaction switches from threshold to on-demand mode"],
   "answer": 1,
   "explain": "The compaction block must be passed back in response.content; the API uses it to replace the older history. Keeping only text silently loses the compaction state."},
  {"q": "A long agent loop's main problem is that each request uploads a 400K-token conversation, slowing time to first token; context size and quality are fine. Which feature targets this?",
   "options": ["Compaction on demand", "Message threads", "Context editing", "Memory tool"],
   "answer": 1,
   "explain": "Threads let later requests send only new messages while the model still sees the full conversation. The other three change what the model sees, which isn't the problem here."}
]
```

```flashcards
[
  {"front": "Case facts block (CCAR-F 5.1)", "back": "Structured, deterministically extracted IDs, amounts, dates, statuses and promises re-sent each turn outside the summarized history"},
  {"front": "Lost-in-the-middle mitigation", "back": "Key findings summary at the start of aggregated input; explicit section headers with sources; documents before the question"},
  {"front": "Context editing beta header and strategies", "back": "context-management-2025-06-27; clear_tool_uses_20250919 and clear_thinking_20251015 (thinking listed first)"},
  {"front": "clear_tool_uses_20250919 defaults", "back": "trigger 100,000 input tokens; keep 3 tool uses; clear_at_least none; exclude_tools none; clear_tool_inputs false"},
  {"front": "Threshold compaction", "back": "Beta compact-2026-01-12, edit compact_20260112; trigger default 150K, minimum 50K; pass the compaction block back in response.content"},
  {"front": "On-demand compaction", "back": "Beta compact-2026-09-04; top-level compaction: {type: summarize}; returns one signed block with stop_reason compaction; put it first in messages"},
  {"front": "Where compaction usage is reported", "back": "usage.iterations (a compaction iteration plus the message iteration); sum them for billed tokens"},
  {"front": "Message threads in one line", "back": "Beta message-threads-2026-08-12: later requests send only new messages; same price; best-effort; not combinable with compaction or batches"},
  {"front": "Memory tool", "back": "memory_20250818, client-side: view/create/str_replace/insert/delete/rename under /memories; you implement and secure storage"},
  {"front": "When to start a fresh context", "back": "New task, contaminated context, drifting quality, or a need for independent review; hand off a compact brief, not the transcript"}
]
```
