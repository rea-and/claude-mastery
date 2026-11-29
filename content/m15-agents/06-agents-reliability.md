---
id: agents-reliability
title: "Reliability: errors, escalation and provenance"
minutes: 40
level: advanced
certs: ["CCAR-F:5.2", "CCAR-F:5.3", "CCAR-F:5.5", "CCAR-F:5.6", "CCAR-F:4.6", "CCDV-F:agents", "CCAR-P:solution-design", "CCAR-P:governance"]
summary: "Make agent systems fail informatively and escalate correctly: propagate structured errors with partial results, distinguish access failures from empty results, escalate on explicit criteria rather than sentiment, resolve ambiguity by asking, preserve claim-source provenance through synthesis, annotate conflicts, and route human review with calibrated, stratified confidence."
---

A reliable agent system doesn't succeed every time. Its failures, uncertainties and hand-offs are visible, structured and actionable. The failures that hurt in production are rarely crashes. They are quiet: a subagent swallows a timeout and reports "no results", a synthesizer drops the citation from a key statistic, a support agent picks the wrong "John Smith" out of three matches, a 97% accuracy dashboard hides a 60% failure rate on handwritten invoices. This lesson covers CCAR-F domain 5 reliability content (5.2, 5.3, 5.5, 5.6) as one design discipline.

## Part 1: Error propagation across agents

### The two anti-patterns

| Anti-pattern | What happens | Why it's bad |
|---|---|---|
| **Silent suppression** | Subagent catches a timeout and returns `[]` as if successful | The coordinator concludes "no evidence exists" and the report states a falsehood with confidence |
| **Fail the whole workflow** | One search times out, so the entire research run aborts | Throws away 90% good work; brittle under any transient failure |

The right behaviour sits between them: **recover locally where possible, propagate what you can't resolve, with enough context for the coordinator to decide.**

### Access failure vs valid empty result

These two look identical as `[]` but mean opposite things:

- **Access failure.** The query *did not run successfully* (timeout, 503, auth error, rate limit). The truth is unknown, and a retry or an alternative may succeed.
- **Valid empty result.** The query *ran successfully* and found nothing. That is information ("no recalls exist for this model").

Report them differently. Generic statuses such as `"search unavailable"` or `"error"` hide what the coordinator needs to decide. It can't tell whether to retry, try another source, or proceed and annotate the gap.

### Structured error context

```json title="subagent error report"
{
  "status": "partial_failure",
  "failure_type": "timeout",
  "retryable": true,
  "attempted": [
    {"query": "EU EV battery recycling capacity 2025", "tool": "web_search", "result": "ok", "hits": 7},
    {"query": "site:eurostat.ec.europa.eu battery recycling", "tool": "web_fetch", "result": "timeout after 3 retries"}
  ],
  "partial_results": [
    {"claim": "EU recycling capacity reached ~X kt in 2024", "source_url": "https://...", "published": "2025-03-02"}
  ],
  "alternatives": ["Use EEA dataset mirror", "Query national statistics offices (DE, FR)"],
  "coverage_impact": "Official Eurostat figures missing; only industry estimates available"
}
```

The fields: **failure type**, **what was attempted**, **partial results**, **potential alternatives**, and ideally the **coverage impact**. With these the coordinator can make an intelligent recovery decision: retry, re-delegate to another source, proceed with an annotated gap, or escalate. Tool-level error categories (`transient`/`validation`/`permission`, `isRetryable`) and MCP `isError` responses are covered in [tool design](lesson:tools-design) and [building MCP servers](lesson:mcp-build-server).

### Local recovery first

```python title="subagent_search.py"
async def search_with_recovery(query: str) -> dict:
    attempts = []
    for delay in (0, 2, 8):                                   # transient: retry locally with backoff
        await asyncio.sleep(delay)
        try:
            hits = await search_api(query, timeout=20)
            attempts.append({"query": query, "result": "ok", "hits": len(hits)})
            return {"status": "ok" if hits else "empty_valid", "results": hits, "attempted": attempts}
        except (Timeout, ServiceUnavailable) as e:
            attempts.append({"query": query, "result": type(e).__name__})
        except PermissionDenied as e:                         # not transient: don't retry
            return {"status": "failed", "failure_type": "permission", "retryable": False,
                    "attempted": attempts, "partial_results": [], "alternatives": ["different source"]}
    return {"status": "failed", "failure_type": "timeout", "retryable": True,
            "attempted": attempts, "partial_results": [], "alternatives": suggest_alternatives(query)}
```

Subagents handle **transient** failures themselves (bounded retries with backoff), and propagate only what they can't resolve, **including what was tried and any partial results**. The coordinator doesn't need to know about the first timeout that succeeded on retry. It does need to know about the source that stayed down.

### Coverage annotations in the output

The final synthesis says what it couldn't establish:

```markdown title="report excerpt"
## Coverage
| Sub-question | Support | Notes |
|---|---|---|
| Recycling capacity 2024 | Moderate | Industry estimates only; Eurostat unavailable (timeout) |
| Policy targets 2030 | Strong | 3 primary sources (EU Regulation 2023/1542) |
| Cost per kWh recycled | Gap | No credible source found (searches ran successfully, no data) |
```

Note the difference between "unavailable (timeout)" and "no data (searches succeeded)". That is the access-failure vs empty-result distinction, carried all the way to the reader.

:::exam CCAR-F 5.3 patterns
Correct: structured error context (type, attempted query, partial results, alternatives); access failures distinguished from valid empty results; local retry for transient errors; coordinators proceeding with partial results and annotating coverage gaps.
Distractors: "return an empty list so the workflow continues" (silent suppression), "abort the run on any subagent failure", "return a generic 'search unavailable' message", "retry forever".
:::

## Part 2: Escalation and ambiguity resolution

### Escalation triggers that work

Escalate on **explicit, checkable criteria**:

| Trigger | Example | Action |
|---|---|---|
| **Customer explicitly asks for a human** | "Let me talk to a person." | Escalate **immediately**. Don't investigate first or try to talk them out of it |
| **Policy exception or gap** | Customer asks for a competitor price match; policy covers only own-site price adjustments | Escalate. Policy is silent, so the agent must not invent policy |
| **Over authority** | Refund over the agent's limit | Escalate (ideally enforced by a hook or gate) |
| **No meaningful progress** | Same tool failing repeatedly, or the customer has rejected every available resolution | Escalate with what was tried |

What **doesn't** work as a trigger:

- **Sentiment.** A furious customer with a simple damaged-item replacement doesn't need a human. A calm customer asking for an unprecedented exception does. Sentiment doesn't correlate with case complexity.
- **Self-reported confidence scores.** "Rate your confidence 1-10 and escalate below 6" fails because LLM self-reported confidence is poorly calibrated. The agent that wrongly handles complex policy exceptions is *already confidently wrong* about them.
- **"Complexity" in the abstract.** Complex cases inside policy should be resolved. The trigger is policy gaps, not difficulty.

### Frustrated is not the same as "wants a human"

Distinguish an *explicit request* from *frustration*:

- "This is ridiculous, my order is two weeks late!" means frustration. **Acknowledge it and offer the resolution** if the issue is within capability ("I'm sorry, that's frustrating. I can reship today with express shipping at no cost, or refund you now."). Escalate if the customer then **reiterates** that they want a person.
- "I want to speak to a human." means an explicit request. **Honor it immediately**, with a structured handoff ([agent loop design](lesson:agents-loop-design)).

### Encoding criteria: explicit rules plus few-shot examples

When an agent escalates easy cases and handles hard ones itself, the decision boundary is unclear. The proportionate first fix is **explicit escalation criteria with few-shot examples in the system prompt**, before you build classifiers or ML infrastructure ([few-shot prompting](lesson:prompt-examples)).

```text title="system prompt: escalation section"
<escalation_policy>
Escalate (call escalate_to_human) when ANY of these is true:
1. The customer explicitly asks for a human or manager. Do this immediately.
2. The request is not covered by policy, or policy is ambiguous for this case.
3. A refund exceeds $500, or an action requires an exception to policy.
4. You have tried the available resolutions and cannot make progress.
Do NOT escalate because the customer is upset, or because the case has many steps.
Resolve cases that policy covers, even when the customer is frustrated.
</escalation_policy>

<examples>
<example>Customer: "Package arrived crushed, photos attached, I want a replacement." (angry tone)
Decision: RESOLVE. Damage with photo evidence is covered by policy 4.2. Acknowledge frustration, ship the replacement.</example>
<example>Customer: "Amazon has it $40 cheaper, match it."
Decision: ESCALATE (policy_gap). Price policy covers own-site adjustments only; competitor matching is not addressed.</example>
<example>Customer: "I don't want to deal with a bot, get me a person."
Decision: ESCALATE (customer_requested) immediately, without investigating first.</example>
<example>Customer: "This is the third time I'm asking, where is my refund??"
Decision: RESOLVE first. Look up the refund status and give a concrete answer. Escalate if they then ask for a human or the refund is stuck.</example>
</examples>
```

The examples teach the **boundary** (angry but covered: resolve; calm but uncovered: escalate), which rules alone convey poorly.

### Ambiguity: ask, don't guess

When `get_customer("John Smith")` returns three matches, choosing "the most recent" or "the one in the customer's stated city" is **heuristic selection**. It is right most of the time and catastrophic otherwise (refunding the wrong account, leaking another customer's data). **Request an additional identifier** instead: order number, email, last four digits of a phone number.

Build this into both layers:

- **Tool result:** return `{"status": "multiple_matches", "count": 3, "next_step": "ask for order number or email"}` rather than a list for the model to pick from.
- **Prompt:** "If a lookup returns multiple matches, ask the customer for an additional identifier. Never choose among matches yourself."

The same principle applies to ambiguous *requests*. If "cancel my subscription" could mean two active plans, ask which one. Clarifying questions are cheap. Irreversible wrong actions are not.

:::exam CCAR-F 5.2 decision table
- Explicit human request: escalate now (don't investigate first).
- Frustration with a solvable issue: acknowledge and offer resolution, escalate only if the request for a human is reiterated.
- Policy silent or ambiguous: escalate (for example, competitor price matching).
- Multiple matches: ask for an identifier, never pick heuristically.
- Poor calibration: add explicit criteria plus few-shot examples first. Sentiment analysis, self-confidence thresholds and separate trained classifiers are the classic distractors (wrong signal, poorly calibrated, or over-engineered as a first step).
:::

## Part 3: Provenance through synthesis

### How attribution dies

```mermaid
flowchart LR
  S1["Source A: 'EV sales +35% (2024, IEA)'"] --> X["Subagent summary: 'EV sales grew strongly'"]
  S2["Source B: '+28% (2024, BNEF)'"] --> X
  X --> Y["Synthesis: 'EV sales grew ~30%'"]
  Y --> R["Report: uncited, blended, unverifiable"]
```

Each summarization step compresses findings and drops the **claim-to-source mapping**. Two credible figures get averaged into a number neither source reported, and the final report can't be checked.

### Structured claim-source mappings

Require every subagent to return findings as **structured records that separate content from metadata**, and require downstream agents to **preserve and merge** them, never re-summarize them away.

```python title="schemas.py"
from pydantic import BaseModel, HttpUrl
from datetime import date
from typing import Literal

class Finding(BaseModel):
    claim: str                         # one atomic claim
    value: float | None = None         # numeric value if any, unrounded
    unit: str | None = None
    evidence_excerpt: str              # verbatim supporting text
    source_url: HttpUrl | None = None
    document: str | None = None        # e.g. "IEA Global EV Outlook 2025"
    page: int | None = None
    published: date | None = None      # publication date
    data_period: str | None = None     # e.g. "calendar 2024", "Q3 2025"
    methodology: str | None = None     # e.g. "registrations, incl. PHEV"
    confidence: Literal["high", "medium", "low"]

class Conflict(BaseModel):
    topic: str
    findings: list[Finding]            # all competing values, each with its source
    possible_explanation: str | None   # e.g. "BNEF excludes PHEV"
```

Pass these objects between agents verbatim. The synthesizer's instructions say: *Every claim in the report must reference at least one finding ID. Do not merge numeric values from different sources into one figure.* A final citation pass, like Anthropic's CitationAgent, can verify that each sentence maps to a source location. With [search result blocks and citations](lesson:api-vision-documents), the API can anchor claims to exact source spans.

### Conflicting sources: annotate, don't arbitrate silently

When two credible sources disagree (IEA +35%, BNEF +28%):

- **Wrong:** pick one, average them, or drop the outlier quietly.
- **Right:** keep both values **with attribution and methodological context**. Let the document-analysis step complete *with conflicts included and explicitly annotated*, and let the **coordinator** decide how to reconcile before synthesis, possibly by delegating a targeted check of the methodology difference.

### Temporal data is not a contradiction

"Unemployment 4.1%" (published January, data for November) and "3.9%" (published June, data for May) may both be correct. Without `published` and `data_period` fields, a synthesizer reads them as contradictory, or blends them. **Require publication and collection dates in structured outputs** so the system interprets differences in time correctly.

### Structure the report by certainty, and format by content type

- Separate **well-established findings** (several independent primary sources agree) from **contested findings** (credible sources disagree, with each side's characterization and methodology preserved) and **gaps**.
- **Render content types appropriately.** Financial data goes in tables, news developments in prose, technical findings in structured lists. Don't flatten everything into one uniform format, which loses the structure that makes each type readable.

```markdown title="report skeleton"
## Key findings (well established)
- EU battery recycling targets: 50% lithium recovery by 2027 [F3, F7] (Regulation (EU) 2023/1542)

## Contested
| Metric | IEA | BNEF | Likely reason |
|---|---|---|---|
| 2024 EV sales growth | +35% [F1] | +28% [F2] | BNEF excludes PHEV (methodology notes) |

## Recent developments
Two recyclers announced capacity expansions in Q3 2025 [F9, F11]; neither has disclosed...

## Gaps
Cost per kWh recycled: searches succeeded, no credible source found.
```

:::exam CCAR-F 5.6 patterns
Know: attribution is lost when summaries drop claim-source mappings; require structured mappings (URL, document, excerpt, page, date) that synthesis preserves; annotate conflicting statistics with sources rather than choosing one; require dates so temporal differences aren't read as contradictions; distinguish established from contested findings; render each content type in its natural format. The distractor is usually "have the synthesizer choose the most authoritative source" or "average the values".
:::

## Part 4: Human review and confidence calibration

### Aggregate accuracy hides segment failures

An extraction pipeline reports **97% accuracy**. Broken down by segment:

| Document type | Share | Field accuracy |
|---|---|---|
| Typed invoices | 80% | 99.4% |
| Scanned receipts | 15% | 93% |
| Handwritten forms | 5% | 71% |

The headline is dominated by the easy majority. Automating "everything above the confidence threshold" on the strength of 97% would ship systematic errors on handwritten forms. **Validate accuracy by document type and by field** before reducing human review. The same analysis appears as stratified metrics in [grading](lesson:evals-grading).

### Field-level confidence, calibrated

Have the model output a confidence **per field**, not per document. Then **calibrate thresholds on a labelled validation set**. Raw self-reported confidence is not a probability, so measure what accuracy each confidence band actually achieves.

```python title="calibrate.py"
from collections import defaultdict

def calibration_table(preds, labels, bins=(0.0, 0.5, 0.7, 0.85, 0.95, 1.01)):
    """preds: [{doc_type, field, value, confidence}], labels: {(doc_id, field): truth}"""
    table = defaultdict(lambda: [0, 0])                       # (doc_type, field, bin) -> [correct, total]
    for p in preds:
        b = next(i for i in range(len(bins) - 1) if bins[i] <= p["confidence"] < bins[i + 1])
        key = (p["doc_type"], p["field"], b)
        table[key][0] += p["value"] == labels[(p["doc_id"], p["field"])]
        table[key][1] += 1
    return {k: c / n for k, (c, n) in table.items() if n >= 30}   # ignore thin cells

def auto_accept_threshold(table, doc_type, field, target=0.99):
    """Lowest confidence bin whose measured accuracy meets the target for THIS segment."""
    ok = [b for (d, f, b), acc in table.items() if d == doc_type and f == field and acc >= target]
    return min(ok) if ok else None                            # None: always human review
```

The threshold is set **per segment** (document type and field) from **measured** accuracy. A segment that never reaches the target always goes to humans.

### Routing limited reviewer capacity

Route to human review when any of these holds:

- **Low calibrated confidence** for that field and segment.
- **Ambiguous or contradictory sources**, for example an invoice total that doesn't match its line items, or two documents disagreeing.
- **High-stakes fields** (amounts over a threshold, legal names), regardless of confidence.

Prioritize the queue by expected error cost so limited reviewers see the riskiest items first.

### Stratified sampling of the "confident" stream

High-confidence extractions that skip review still need monitoring. Draw a **stratified random sample** (by document type, field and confidence band) of auto-accepted items for periodic human audit. This:

1. **Measures the real error rate** of the automated stream, per segment.
2. **Detects novel error patterns**: new vendor layouts, drift in input quality, a model or prompt change.
3. **Re-calibrates thresholds** over time.

Sampling uniformly from all traffic under-samples rare segments, which is exactly where failures hide. Stratify so each segment gets enough audits to estimate its error rate.

```mermaid
flowchart LR
  X["Extraction + field confidence"] --> Q{"Calibrated threshold for (doc type, field)?"}
  Q -- "below / conflict / high-stakes" --> H["Human review queue (prioritized)"]
  Q -- "above" --> A["Auto-accept"]
  A --> SS["Stratified random audit sample"]
  SS --> M["Per-segment error rate + novel patterns"]
  M -->|"recalibrate"| Q
  H -->|"labels"| M
```

### Confidence in review findings

The same mechanism applies to code review. A **verification pass** in which the model attaches confidence to each finding enables routing: auto-post high-confidence findings and send low-confidence ones to human triage ([multi-agent review](lesson:agents-multi-agent)). Calibrate on labelled historical findings, measuring whether reviewers accepted each one, before trusting the bands.

:::warning Self-reported confidence: when it is and isn't usable
For **escalation** decisions in conversation, raw self-reported confidence is an unreliable proxy, so don't gate on it. For **extraction and review routing**, per-field confidence can be useful **after calibration against labelled data, per segment**. The exam tests both statements, and they are consistent: uncalibrated self-confidence is the problem.
:::

:::exam CCAR-F 5.5 patterns
- "97% overall, so remove human review" is wrong. Analyse by document type and field first.
- Stratified random sampling of high-confidence extractions measures ongoing error rates and catches novel patterns.
- Field-level confidence with thresholds calibrated on a labelled validation set.
- Route low-confidence or contradictory-source items to humans, prioritizing limited capacity.
:::

:::key Key takeaways
- Never convert failures into empty successes, and never abort a whole run on one failure. Recover transient errors locally and propagate structured context (type, attempts, partial results, alternatives).
- An access failure (unknown) is not a valid empty result (known nothing). Carry the distinction into coverage annotations in the final output.
- Escalate on explicit criteria: human requested (immediately), policy gap, over authority, no progress. Never escalate on sentiment or uncalibrated self-confidence. Ask for identifiers instead of guessing among matches.
- Provenance survives only as structured claim-source records preserved through every hop. Annotate conflicts with sources, and capture publication and data-period dates.
- Report by certainty (established, contested, gaps) and format by content type.
- Aggregate accuracy hides segment failures. Use per-field confidence calibrated on labelled data per segment, plus stratified audits of the auto-accepted stream.
:::

```quiz
[
  {"q": "A search subagent hits a timeout and returns an empty list marked success. What failure does this create downstream?",
   "options": ["The coordinator retries the search too many times", "The coordinator reports that no evidence exists", "The synthesizer crashes on the empty input it receives", "The run aborts and discards all completed work"],
   "answer": 1,
   "explain": "Silent suppression turns an unknown into a false negative. The coordinator needs a structured error saying the query did not complete."},
  {"q": "Which subagent response best enables coordinator recovery after a source stays unavailable?",
   "options": ["status error, message 'search unavailable'", "Failure type, queries tried, partial results, alternatives", "An empty result set so the overall workflow can continue", "An exception that stops the entire research workflow"],
   "answer": 1,
   "explain": "Structured error context lets the coordinator choose between retrying, re-delegating, proceeding with annotated gaps, or escalating."},
  {"q": "A customer writes: 'This is absurd, my package is a week late!' The delay is covered by policy, and the agent can reship. What should it do?",
   "options": ["Escalate at once, since the customer is clearly frustrated", "Acknowledge the frustration and offer the reshipment", "Ask the customer to rate their frustration from 1 to 10", "Escalate only if a sentiment model passes a threshold"],
   "answer": 1,
   "explain": "Frustration is not a request for a human. Resolve issues within capability, and escalate if the customer then asks for a person."},
  {"q": "A support agent escalates simple damage claims but handles policy exceptions on its own. What is the proportionate first fix?",
   "options": ["Self-reported confidence scores with a routing threshold", "Explicit escalation criteria plus few-shot examples", "A classifier trained on past tickets", "Sentiment analysis that escalates when anger is high"],
   "answer": 1,
   "explain": "The decision boundary is unclear, so state it and illustrate it. Self-confidence is poorly calibrated, a classifier is over-engineered as a first step, and sentiment is the wrong signal."},
  {"q": "Two credible sources report 2024 EV sales growth of 35% and 28%. What should the synthesis do?",
   "options": ["Average them and report about 31% as the consensus", "Keep both values with sources and annotate the conflict", "Report the figure from the more authoritative source", "Omit the statistic, since the sources disagree on it"],
   "answer": 1,
   "explain": "Preserve both with attribution and methodological context, and let the coordinator reconcile, for example by checking whether one excludes PHEVs."},
  {"q": "An extraction system shows 97% overall accuracy. The team wants to stop human review of high-confidence items. What should happen first?",
   "options": ["Nothing, since 97% already exceeds the target", "Measure accuracy by document type and field", "Raise the confidence threshold to 0.99 everywhere", "Switch to a larger model and re-measure the total"],
   "answer": 1,
   "explain": "Aggregates can hide poor segments such as handwritten forms. Validate per segment, calibrate per-field thresholds on labelled data, and keep stratified audits."}
]
```

```flashcards
[
  {"front": "Access failure vs valid empty result", "back": "Access failure: the query didn't complete (timeout, 503), truth unknown, may need a retry. Valid empty: the query succeeded and found nothing, which is real information."},
  {"front": "Structured error context fields", "back": "Failure type, what was attempted, partial results, alternatives, and ideally coverage impact."},
  {"front": "Two error-handling anti-patterns", "back": "Silently returning empty results as success, and terminating the entire workflow on a single failure."},
  {"front": "Valid escalation triggers", "back": "Explicit request for a human (immediate), policy gap or ambiguity, action beyond authority, inability to make progress."},
  {"front": "Why not escalate on sentiment or self-confidence?", "back": "Sentiment doesn't track case complexity. LLM self-reported confidence is poorly calibrated."},
  {"front": "Multiple customer matches", "back": "Ask for an additional identifier (order number, email). Never pick heuristically."},
  {"front": "Provenance-preserving finding schema", "back": "claim, value/unit, verbatim excerpt, source URL or document, page, published date, data period, methodology, confidence."},
  {"front": "Conflicting statistics", "back": "Keep all values with attribution and methodology. Annotate the conflict and let the coordinator reconcile. Never silently pick or average."},
  {"front": "Why require dates in findings?", "back": "So differences from different time periods aren't misread as contradictions."},
  {"front": "Safe reduction of human review", "back": "Validate accuracy per document type and field, use per-field confidence calibrated on labelled data per segment, and audit auto-accepted items with stratified random sampling."}
]
```
