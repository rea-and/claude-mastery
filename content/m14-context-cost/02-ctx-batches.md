---
id: ctx-batches
title: "Message Batches"
minutes: 35
level: intermediate
certs: ["CCAR-F:4.5", "CCDV-F:apps-integration", "CCDV-F:model-selection", "CCAR-P:solution-design"]
summary: "Use the Message Batches API for latency-tolerant work at 50% cost: request shape, lifecycle, custom_id correlation, per-item failure handling and resubmission, caching inside batches, SLA-driven submission cadence, and recognizing when batching is the wrong tool."
---

A large share of LLM traffic has no human waiting on it: nightly ticket summaries, weekly compliance audits, evaluation runs, backfilling metadata for a million documents, generating tests overnight. The **Message Batches API** processes such requests asynchronously at **50% of standard prices** for every token (input, output, cache writes and cache reads), with higher throughput than you could push through the synchronous endpoint. The price is latency: results arrive when the batch finishes, typically within an hour, guaranteed only within 24 hours. Choosing correctly between synchronous and batch processing, and building the pipeline so failures don't cost a second full run, is what this lesson covers. Where batching ranks among all cost levers is in [Cost and latency optimization](lesson:ctx-cost-latency).

## The facts to know

| Property | Value |
|---|---|
| Discount | 50% on all usage; stacks with prompt caching discounts |
| Size limit | 100,000 requests or 256 MB per batch, whichever comes first |
| Processing time | Most batches finish within 1 hour; requests not processed within **24 hours expire** |
| Latency guarantee | **None** below the 24-hour expiry; it's an expiry, not an SLA |
| Results retention | 29 days after creation |
| Result order | **Arbitrary**; correlate with `custom_id` |
| `custom_id` | 1 to 64 characters, `^[a-zA-Z0-9_-]{1,64}$`, unique within the batch |
| Scope | Per Console workspace; visible to anyone with access to it |
| Billing of failures | `errored`, `canceled` and `expired` requests are not billed |
| Not allowed in a batch request | `stream: true`, `speed` (fast mode), `fallbacks` (server-side refusal fallback), `max_tokens: 0` |
| Data retention | Not ZDR-eligible (results are stored for retrieval) |
| Platforms | Claude API, Claude Platform on AWS, Claude Models on Google Cloud (Anthropic managed); Bedrock and Vertex have their own batch offerings |

Almost everything else works inside a batch request: system prompts, vision, PDFs, multi-turn message histories, adaptive thinking, structured outputs, prompt caching, and **server-executed tools** (web search, web fetch, code execution, the MCP connector, tool search, advisor). An opt-in beta (`output-300k-2026-03-24`) raises `max_tokens` to 300,000 for batch requests on Opus 5.5, Sonnet 5.5, Haiku 5.5 and several earlier models, for book-length generation; such a request can itself take over an hour.

What a batch request **cannot** do is run a client-side tool loop. Each request is single-shot: if Claude returns `stop_reason: "tool_use"` for one of *your* tools, the batch has no way to execute it and continue. You get the `tool_use` block back as the result. Either pre-fetch the inputs the tool would have provided and put them in the prompt (flattening the loop), or run that workload synchronously.

## Lifecycle

```mermaid
stateDiagram-v2
  [*] --> in_progress: POST /v1/messages/batches
  in_progress --> canceling: cancel
  in_progress --> ended: all requests finished or 24h reached
  canceling --> ended: in-flight requests settle
  ended --> [*]: stream results within 29 days
  note right of ended
    each request: succeeded, errored, canceled or expired
  end note
```

- `processing_status` is `in_progress`, then `ended` (or `canceling` → `ended` after a cancel; canceled batches may contain partial results).
- `request_counts` tracks `processing`, `succeeded`, `errored`, `canceled`, `expired`.
- **Validation is asynchronous**: a malformed `params` object is reported as an `errored` result after the batch ends, not at submission. Test the request shape against the synchronous Messages API first.
- Results are a JSONL stream at `results_url`; the SDKs' `results()` iterator streams it so you never load a huge file at once.

## A production batch pipeline

This pipeline extracts structured fields from contracts. It tests the prompt on a sample synchronously first, submits a cached batch, polls, collects results keyed by `custom_id`, and resubmits only what failed, adapting each failure.

```python title="batch_extract.py"
import json
import time

import anthropic
from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
from anthropic.types.messages.batch_create_params import Request

client = anthropic.Anthropic()
MODEL = "claude-opus-5-5"

SYSTEM = [
    {"type": "text", "text": "You extract contract terms. Use null when a field is absent; never guess."},
    {"type": "text", "text": open("extraction_guide.md").read(),           # long, shared by every request
     "cache_control": {"type": "ephemeral", "ttl": "1h"}},                  # batches can outlive 5 minutes
]

SCHEMA = {
    "type": "object",
    "properties": {
        "counterparty": {"type": "string"},
        "effective_date": {"type": ["string", "null"], "description": "ISO date or null"},
        "termination_notice_days": {"type": ["integer", "null"]},
        "auto_renews": {"type": ["boolean", "null"]},
        "governing_law": {"type": ["string", "null"]},
    },
    "required": ["counterparty", "effective_date", "termination_notice_days", "auto_renews", "governing_law"],
    "additionalProperties": False,
}


def params_for(text: str) -> MessageCreateParamsNonStreaming:
    return MessageCreateParamsNonStreaming(
        model=MODEL,
        max_tokens=4000,
        system=SYSTEM,
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
        messages=[{"role": "user", "content": f"<contract>\n{text}\n</contract>"}],
    )


def submit(docs: dict[str, str]) -> str:
    """docs maps custom_id -> contract text. Returns the batch id."""
    batch = client.messages.batches.create(
        requests=[Request(custom_id=cid, params=params_for(text)) for cid, text in docs.items()]
    )
    return batch.id


def wait(batch_id: str, poll_seconds: int = 60):
    while True:
        batch = client.messages.batches.retrieve(batch_id)
        if batch.processing_status == "ended":
            return batch
        c = batch.request_counts
        print(f"{batch_id}: processing={c.processing} succeeded={c.succeeded} errored={c.errored}")
        time.sleep(poll_seconds)


def collect(batch_id: str):
    ok: dict[str, dict] = {}
    retry_as_is: list[str] = []      # transient server errors, expired
    needs_change: dict[str, str] = {}  # custom_id -> reason
    for r in client.messages.batches.results(batch_id):     # arbitrary order: key by custom_id
        match r.result.type:
            case "succeeded":
                msg = r.result.message
                if msg.stop_reason == "max_tokens":
                    needs_change[r.custom_id] = "truncated"
                elif msg.stop_reason == "refusal":
                    needs_change[r.custom_id] = "refusal"
                else:
                    text = next(b.text for b in msg.content if b.type == "text")
                    ok[r.custom_id] = json.loads(text)
            case "errored":
                if r.result.error.type == "invalid_request":
                    needs_change[r.custom_id] = "invalid_request"   # e.g. too long: fix, don't resend as-is
                else:
                    retry_as_is.append(r.custom_id)                 # server-side error: safe to retry
            case "expired" | "canceled":
                retry_as_is.append(r.custom_id)
    return ok, retry_as_is, needs_change


if __name__ == "__main__":
    docs = load_contracts()                         # {"ctr-000001": "...", ...}

    # 1. Refine the prompt on a sample synchronously before paying for 50,000 requests.
    for cid in list(docs)[:20]:
        sample = client.messages.create(**params_for(docs[cid]))
        print(cid, next(b.text for b in sample.content if b.type == "text"))

    # 2. Submit in chunks that respect the 100k request / 256 MB limits.
    batch_id = submit(docs)
    wait(batch_id)
    ok, retry_as_is, needs_change = collect(batch_id)

    # 3. Resubmit only the failures, modified where the failure demands it.
    second_round = {cid: docs[cid] for cid in retry_as_is}
    for cid, reason in needs_change.items():
        if reason in ("invalid_request", "truncated"):
            for i, part in enumerate(split_into_sections(docs[cid])):   # chunk oversized documents
                second_round[f"{cid}_p{i}"] = part                       # suffix keeps the lineage
        else:
            route_to_human_review(cid, reason)
    if second_round:
        retry_id = submit(second_round)
        wait(retry_id)
        more_ok, _, _ = collect(retry_id)
        ok.update(merge_parts(more_ok))
```

Design decisions worth copying:

- **`custom_id` is your join key.** Use a stable business identifier (document ID, ticket ID), never an array index; results come back in any order. Encode lineage for derived requests (`ctr-000123_p0`).
- **Classify every non-success.** `errored` with `invalid_request` means *the request* is wrong (bad parameter, document over the context limit): resending it unchanged fails again, so fix or chunk it. Other errors and `expired` are safe to resend unchanged. `succeeded` can still be unusable (`max_tokens` truncation, `refusal`), so check `stop_reason` before parsing.
- **Resubmit only failures.** Re-running the whole batch to fix 2% of items doubles cost for nothing.
- **Refine on a sample first.** A prompt bug discovered after 50,000 requests costs a full second run; 20 synchronous calls catch most of them and raise first-pass success.
- **Structured output instead of forced tools.** Opus 5.5 rejects forced `tool_choice` (`any` / `tool`) with a 400, in batches too; use `output_config.format` (see [Structured outputs and JSON](lesson:api-structured-outputs)).
- **Make processing idempotent.** Store results keyed by `custom_id` so a crashed collector can re-stream results (available for 29 days) without double-writing.

:::exam CCAR-F 4.5 patterns
- **Match the API to latency needs**: blocking pre-merge checks and anything a user waits on → **synchronous API**; overnight reports, weekly audits, nightly test generation → **Batches**. Distractor: "use batch for the pre-merge check to save 50%".
- **Batches don't support multi-turn tool calling within a request**: a request can't execute your tools mid-request and continue.
- **`custom_id`** correlates requests and results; results are unordered.
- **Failures**: resubmit **only the failed `custom_id`s**, with modifications where needed (for example, **chunk documents that exceeded the context limit**).
- **Refine the prompt on a sample** before batch-processing large volumes.
- **SLA math**: up to 24 hours of processing plus however long a document waits for the next submission.
:::

## Designing submission cadence around an SLA

Because a batch may take up to 24 hours, the worst-case latency for a single item is:

> **worst case = time waiting for the next submission + 24 h processing + your post-processing time**

Example: the business promises results within **30 hours** of a document arriving, and post-processing takes about 1 hour.

- Submitting once a day: an item arriving just after a submission waits ~24 h, then up to 24 h of processing: 48 h. Violates the SLA.
- Budget for waiting: 30 h − 24 h processing − 1 h post-processing = **5 h maximum wait**.
- Submit every **4 hours**: worst case 4 + 24 + 1 = 29 h, inside the 30 h SLA with a margin. That is the standard answer to "how often must we submit to guarantee a 30-hour SLA with 24-hour batch processing".

In practice most batches finish far faster, so typical latency is a few hours; but you design to the guarantee. If the SLA is tighter than about 24 hours plus a reasonable window, batching cannot guarantee it: use synchronous requests, or a hybrid that batches by default and escalates items nearing their deadline to the synchronous API.

Other cadence considerations:

- **Rate limits** apply to batch HTTP requests and to the number of queued requests awaiting processing; very large submissions can be slowed under load and see more expirations. Spread work across batches.
- **Spend limits**: because of concurrency, batches can slightly exceed a workspace spend limit.
- **Expired requests** are unbilled; have the pipeline resubmit them automatically.

## Caching inside batches

The discounts stack: a cache read inside a batch costs half the already-reduced read price. But batch requests run concurrently and asynchronously, so cache hits are **best-effort**; Anthropic cites typical hit rates of **30% to 98%** depending on traffic patterns. To maximize them:

- Put the shared material (instructions, reference documents, few-shot examples) **first and byte-identical** in every request, with the `cache_control` breakpoint at the end of the shared part (see [Prompt caching in depth](lesson:ctx-prompt-caching)).
- Use the **1-hour TTL**: batches often run longer than 5 minutes, so 5-minute entries expire between requests.
- Keep per-item content (the document, the question) after the breakpoint.
- You can't pre-warm inside a batch (`max_tokens: 0` is rejected); a synchronous warm-up request with the same prefix and the 1-hour TTL just before submitting can help.

## When batching is the wrong choice

| Situation | Why not batch | Use instead |
|---|---|---|
| A developer waits on a pre-merge review | No latency guarantee; could block for hours | Synchronous API (possibly cheaper model or effort) |
| Interactive chat, support agents, voice | Users are waiting | Synchronous + streaming |
| Agent loops with client-side tools | No mid-request tool execution | Synchronous loop, or flatten by pre-fetching inputs |
| Steps that depend on the previous step's output within minutes | Each step adds up to 24 h | Synchronous chain, or batch each *stage* across many items |
| Fast mode or server-side refusal fallbacks required | Not supported in batches | Synchronous; handle refusals by resubmitting adjusted requests |
| Tiny volumes | Pipeline complexity outweighs savings | Synchronous |
| ZDR-required data | Batches are not ZDR-eligible | Synchronous under a ZDR arrangement |

Multi-stage pipelines can still batch: run stage 1 (classification) for all items as one batch, then stage 2 (extraction) for the items that need it as another. Each stage adds batch latency, so this suits overnight or weekly cadences.

:::tip Batch your evals
Evaluation runs are the ideal batch workload: hundreds of fixed prompts, nobody waiting, results compared offline. Halving eval cost makes it affordable to run them on every prompt change (see [Hill-climbing and regression testing](lesson:evals-iteration)).
:::

:::key Key takeaways
- Batches cost 50% of standard prices on every token, finish mostly within an hour, and expire unprocessed requests at 24 hours; there is no latency SLA.
- Up to 100,000 requests or 256 MB per batch; results in arbitrary order for 29 days, so correlate by `custom_id`.
- No client-side tool loops inside a request; server tools (including the MCP connector) work. No `stream`, `speed`, `fallbacks` or `max_tokens: 0`.
- Handle failures per item: resubmit only failed `custom_id`s, fixing `invalid_request` items (for example chunking oversized documents), resending server errors and expirations as-is, and checking `stop_reason` on successes.
- Refine prompts on a sample before large runs; use the 1-hour cache TTL for shared prefixes; expect best-effort cache hits.
- Size submission frequency from the SLA: wait window + 24 h + post-processing ≤ SLA. Keep blocking and user-facing work synchronous.
:::

```quiz
[
  {"q": "A team wants to cut costs on two workloads: a code-review check that blocks merging until it passes, and a weekly dependency audit report. What is the right split?",
   "options": ["Batch both, since each tolerates some delay", "Sync for the merge check, batch for the audit", "Batch the merge check, synchronous for the audit", "Synchronous for both, since batches lack tool use"],
   "answer": 1,
   "explain": "Batches have no latency guarantee below 24 hours, so a blocking pre-merge check must be synchronous. The weekly audit is latency-tolerant and ideal for the 50% batch discount."},
  {"q": "A batch of 10,000 document extractions ends with 9,850 succeeded, 120 errored with invalid_request because documents exceeded the context window, and 30 expired. What should the pipeline do next?",
   "options": ["Resubmit the entire 10,000-request batch with a larger max_tokens", "Chunk the 120 oversized ones; resend them with the 30 expired", "Resubmit all 150 failures unchanged in a new batch", "Retry the 120 errored requests synchronously unchanged"],
   "answer": 1,
   "explain": "Resubmit only failures, identified by custom_id. invalid_request failures need modification (chunking) or they fail again; expired requests can be resent as-is. Re-running everything wastes money."},
  {"q": "Documents arrive continuously and must be processed within 30 hours. Batches can take up to 24 hours, and post-processing takes about 1 hour. Which submission cadence guarantees the SLA?",
   "options": ["Once every 24 hours at midnight", "Every 4 hours", "Every 12 hours", "Once when 100,000 documents queue up"],
   "answer": 1,
   "explain": "Worst case equals the wait for the next submission plus 24 h processing plus post-processing. Every 4 hours gives 4 + 24 + 1 = 29 h. Twelve- and 24-hour cadences exceed 30 h, and volume-triggered submission has no time bound."},
  {"q": "A batch request defines a client-side lookup_inventory tool. Several results come back with stop_reason tool_use. What does this indicate?",
   "options": ["The batch resumes once you upload the tool results file", "Batches can't run your tools and continue mid-request", "The request was billed but its result was discarded", "Tool use is rejected inside batches as a validation error"],
   "answer": 1,
   "explain": "Each batch request is single-shot; a client tool call ends the request. Pre-fetch the data into the prompt or run the workload synchronously. Server tools are the exception, since Anthropic executes them."},
  {"q": "Every request in a nightly batch shares a 20K-token instruction block, but cache hit rates are low. Which change most improves them?",
   "options": ["Use the 1-hour TTL on the shared block's breakpoint", "Send the batch as many small batches of 10 requests", "Put the per-item document before the instruction block", "Enable stream: true so entries become readable sooner"],
   "answer": 0,
   "explain": "Batches run longer than 5 minutes, so 5-minute entries expire between requests; the 1-hour TTL keeps them alive. The shared block must stay first, and stream is not allowed in batches."}
]
```

```flashcards
[
  {"front": "Message Batches discount", "back": "50% on all usage, including cache writes and reads (stacks with caching)"},
  {"front": "Batch limits", "back": "100,000 requests or 256 MB per batch; expires unprocessed requests after 24 hours; results kept 29 days"},
  {"front": "Batch result types", "back": "succeeded, errored, canceled, expired (the last three are not billed)"},
  {"front": "Why custom_id matters", "back": "Results return in arbitrary order; custom_id (1-64 chars, [a-zA-Z0-9_-]) correlates request and result"},
  {"front": "Parameters not allowed in batch requests", "back": "stream: true, speed (fast mode), fallbacks, max_tokens: 0"},
  {"front": "Batches and tool use", "back": "No client-side tool loop within a request; server tools (web search, code execution, MCP connector) work"},
  {"front": "Errored with invalid_request vs other errors", "back": "invalid_request: fix or chunk before resubmitting. Server errors and expired: resend unchanged"},
  {"front": "SLA formula for batch cadence", "back": "Submission interval + 24 h max processing + post-processing must fit within the SLA (e.g. every 4 h for 30 h)"},
  {"front": "Typical cache hit rate in batches", "back": "Best-effort, 30% to 98%; use the 1-hour TTL and identical shared prefixes"}
]
```
