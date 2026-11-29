---
id: arch-reference
title: "Reference architectures"
minutes: 50
level: advanced
certs: ["CCAR-P:solution-design", "CCAR-P:models-context", "CCAR-P:integration", "CCAR-P:evaluation", "CCAR-F:1.2", "CCAR-F:4.5", "CCAR-F:5.2", "CCAR-F:5.5", "CCDV-F:agents"]
summary: "Apply five battle-tested reference architectures — customer support agent, multi-agent research system, document extraction pipeline, internal coding agent platform, enterprise knowledge assistant — each with components, data flow, model choices, caching, guardrails, evals, and a cost model you can adapt."
---

Most enterprise Claude systems are variations of a handful of shapes. Knowing those shapes cold lets you move fast in design reviews, spot missing components (where is the eval set? where is the approval gate?), and produce credible cost estimates on a whiteboard. Each architecture below uses the same template — **components, data flow, model choices, caching, guardrails, evals, cost** — and links to the lessons that teach each building block in depth. Prices use the Claude API rate card at the time of writing (Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50 per MTok for prompts up to 100K tokens; cache reads 0.05x on Opus 5.5 and Sonnet 5.5, 0.1x on Haiku 5.5; 5-minute cache writes 1.25x; Batch API 50% off). Re-price with current numbers before quoting.

:::tip How to use these numbers
Every cost model below is a template: replace token counts with measurements from a pilot (`response.usage`), not guesses. The structure of the calculation — which tokens are cached, which are written, which are output — is what transfers.
:::

## 1. Customer support agent

**Problem.** Resolve customer requests (order status, returns, billing questions, account changes) over chat, escalating to humans when appropriate.

```mermaid
flowchart LR
  U["Customer (chat widget)"] --> GW["App backend / gateway: auth, PII redaction, rate limits"]
  GW --> MOD["Haiku 5.5: moderation + intent screen"]
  MOD --> AG{"Support agent: Sonnet 5.5 (effort medium)"}
  AG -->|search_kb| KB[("Help center index (hybrid search)")]
  AG -->|get_order / get_customer| SOR[("Order and CRM APIs, user-scoped token")]
  AG -->|issue_refund| POL["Policy engine: verify-first gate, caps, approvals"]
  POL --> PAY[("Payments")]
  AG -->|escalate_to_human| Q["Human queue with case summary"]
  AG --> OUT["Output checks: links, PII, grounding"]
  OUT --> U
  GW -.-> LOG[("Audit + transcripts for evals")]
```

**Components.** Chat backend that owns conversation state; a moderation/intent screen; one agent with 5–8 well-described tools ([tool design](lesson:tools-design)); a policy engine at the tool boundary; a human-handoff queue that receives a structured case summary (customer ID, issue, steps taken, what is needed) so humans do not re-ask.

**Model choices.** Sonnet 5.5 at `medium` effort is the default workhorse for multi-turn tool use; measure Opus 5.5 at `low`/`medium` on your hardest slice before assuming you need it, and Haiku 5.5 for the screen. One main model keeps one cache namespace (caches are model-scoped).

**Caching.** Stable prefix: tools → system prompt (policies, tone, escalation rules) → conversation so far. Use a 1-hour TTL on the tools+system breakpoint if traffic is bursty; keep history append-only so each turn reads the previous turns from cache ([prompt caching](lesson:ctx-prompt-caching)). Never put timestamps or customer names in the system prompt; pass them in the user turn.

**Guardrails.**
- Programmatic prerequisites: `issue_refund` and `update_account` blocked until `verify_identity` succeeded for that customer ([guardrails](lesson:sec-guardrails)).
- Refund caps by tier; human approval above them.
- Escalation criteria written explicitly with examples: escalate **immediately** when the customer asks for a human; escalate when policy is silent or ambiguous on the request (e.g., a competitor price-match when policy covers only own-site adjustments) or when the agent cannot make progress. Do not escalate on sentiment alone; acknowledge frustration and offer resolution, escalating if the customer reiterates. When a lookup returns multiple matching customers, ask for another identifier instead of guessing.
- Ticket comments and emails are untrusted content ([prompt injection](lesson:sec-prompt-injection)).

**Evals.** Build from real transcripts ([success criteria](lesson:evals-success-criteria)): resolution correctness (LLM judge with rubric + human calibration), policy adherence (code-checkable: no refund without verification, caps respected), escalation precision/recall against labeled cases, groundedness of policy statements, turns-to-resolution, and cost per resolved conversation. Run the suite on every prompt, tool, or model change.

**Cost model (per conversation, Sonnet 5.5).** Assume 6 model calls; each averages 20,000 input tokens (17,000 cache reads, 1,500 cache writes, 1,500 uncached) and 500 output tokens.

| Item | Calculation | Per call |
|---|---|---|
| Cache reads | 17,000 × $0.10/M | $0.0017 |
| Cache writes (5m) | 1,500 × $2.50/M | $0.00375 |
| Uncached input | 1,500 × $2.00/M | $0.0030 |
| Output | 500 × $10/M | $0.0050 |
| **Per call** | | **$0.0135** |
| **Per conversation (6 calls) + Haiku screen** | | **≈ $0.082** |

At 1M conversations/month ≈ $82K. The same shape on Opus 5.5 is ≈ $0.16 per conversation; without caching, Sonnet 5.5 input alone would be 20,000 × $2/M = $0.04 per call, roughly tripling cost. ROI framing for this architecture is in [stakeholders, ROI and enablement](lesson:arch-stakeholders).

## 2. Multi-agent research system

**Problem.** Answer open-ended research questions ("compare the regulatory regimes for X across five markets") that require many searches, reading, and synthesis with citations.

```mermaid
flowchart TB
  Q["User question"] --> LEAD["Lead agent: Opus 5.5 (plans, decomposes, synthesizes)"]
  LEAD -->|"task brief 1..n (objective, scope, output format, tools)"| S1["Subagent: Sonnet 5.5 + web search"]
  LEAD --> S2["Subagent: Sonnet 5.5 + web search"]
  LEAD --> S3["Subagent: Sonnet 5.5 + internal search"]
  S1 -->|"condensed findings + sources"| LEAD
  S2 --> LEAD
  S3 --> LEAD
  LEAD --> MEM[("Plan / memory file")]
  LEAD --> CIT["Citation pass: map claims to sources"]
  CIT --> R["Report with citations"]
```

**Components.** A lead (orchestrator) that writes an explicit plan, spawns 3–5 parallel subagents with self-contained briefs (subagents do not inherit the lead's context), and synthesizes; subagents with search tools that return **condensed** findings plus source URLs; a citation pass that attaches sources to claims; a memory/plan file so the lead survives context limits. Patterns and pitfalls (duplicated work, vague briefs, over-spawning) are in [multi-agent systems](lesson:agents-multi-agent) and provenance handling in [agent reliability](lesson:agents-reliability).

**Build vs host.** On the Claude API you can implement this with your own loop, or use Managed Agents multiagent workflows (a lead agent with a roster of worker agents, Anthropic-hosted) ([Managed Agents](lesson:agents-managed)).

**Model choices.** Strong planner/synthesizer (Opus 5.5) + cheaper parallel readers (Sonnet 5.5; Haiku 5.5 for pure extraction). Anthropic's engineering write-up of its own research system reported that a multi-agent Opus-lead/Sonnet-subagent configuration substantially outperformed a single agent on its internal research eval, that token usage explained most of the performance variance, and that multi-agent runs used on the order of 15x the tokens of a chat interaction — so reserve this architecture for high-value questions.

**Caching.** Each subagent has its own cacheable prefix (tools + system); within a subagent's loop, history reads hit cache. Briefs differ per subagent, so cross-subagent cache reuse is limited to the shared tools/system prefix.

**Guardrails.** Web content is untrusted: subagents have **no write or egress tools** besides search/fetch with domain filters; the lead never receives raw pages, only condensed findings (an injection must survive summarization). Source-quality rules (prefer primary sources), max subagents and max tool calls per subagent, task budgets, and an overall spend cap per query.

**Evals.** Small and early: start with ~20 representative queries; an LLM judge with a rubric (factual accuracy, citation accuracy, completeness, source quality, tool efficiency) calibrated against human ratings ([grading](lesson:evals-grading)); human review for subtle failures (e.g., preferring SEO content over authoritative sources). Track tokens and cost per query alongside quality.

**Cost model (illustrative, per query).** Four Sonnet 5.5 subagents, each ~10 tool iterations processing ~300K input tokens cumulatively (250K cache reads, 50K writes/uncached ≈ $2.2/M blended), 8K output, 10 web searches ($10 per 1,000): ≈ $0.025 + $0.11 + $0.08 + $0.10 ≈ **$0.32 each, $1.28 total**. Lead on Opus 5.5: ~100K input mostly cached and ~10K output ≈ **$0.45**. Total ≈ **$1.75 per research question** — trivial against an analyst-hour, prohibitive for a chatbot FAQ.

## 3. Document extraction pipeline

**Problem.** Extract structured data from high volumes of documents (invoices, claims, contracts) into a system of record with measurable accuracy.

```mermaid
flowchart LR
  IN["Ingest (S3 / email / scan)"] --> PRE["Preprocess: OCR if needed, split, dedupe, hash"]
  PRE --> CLS["Haiku 5.5: classify doc type (batch)"]
  CLS --> EX["Sonnet 5.5: extract with structured outputs (batch)"]
  EX --> VAL{"Validate: schema + business rules + cross-field checks"}
  VAL -->|fail| RETRY["Retry with specific validation errors (max 2)"]
  RETRY --> EX
  VAL -->|pass, high confidence| AUTO[("System of record")]
  VAL -->|low confidence / conflict| HR["Human review queue"]
  AUTO --> SAMP["Stratified random sample to QA"]
  HR --> AUTO
  SAMP --> METRICS["Accuracy by doc type and field"]
```

**Components.** Preprocessing (PDFs go in natively as `document` blocks; [vision and documents](lesson:api-vision-documents)); a classifier; per-type extraction schemas with [structured outputs](lesson:api-structured-outputs) (nullable fields so the model can say "not present" instead of inventing values; enums with an `other` option); deterministic validators (totals equal sum of line items, dates parse, vendor exists); a retry loop that feeds back the *specific* validation failure; confidence-based routing to human review.

**Model choices.** Haiku 5.5 for classification; Sonnet 5.5 for extraction; escalate hard document types to Opus 5.5 only where evals show a gap. Effort `low`/`medium` for extraction usually suffices; measure.

**Batch and caching.** This is the canonical Batch API workload: 50% off, results within 24 hours (usually much faster), keyed by `custom_id` ([batches](lesson:ctx-batches)). Put the long, stable extraction instructions and examples in a cached prefix; caching discounts stack with the batch discount. Batches are not available on Bedrock, Vertex, or Foundry ([platforms](lesson:arch-platforms)) and are not ZDR-eligible ([data](lesson:sec-secrets-data)).

**Guardrails.** Treat document text as untrusted (a contract can contain "ignore previous instructions"); the extractor has no tools with side effects. Validation before write; idempotent writes keyed by document hash ([integration patterns](lesson:arch-integration)). Note that citations cannot be combined with `output_config.format` — if you need source locations, ask for quoted evidence spans as schema fields and verify them in code.

**Evals and human review.** Accuracy must be measured **per document type and per field**: a 97% aggregate can hide a 70% field on one vendor's invoice layout. Have the model emit field-level confidence, but **calibrate thresholds on a labeled validation set** rather than trusting raw self-reported confidence. Route low-confidence or contradictory extractions to humans, and keep a **stratified random sample of high-confidence auto-approved** results flowing to QA to measure the real error rate and catch novel failure patterns before reducing review.

**Cost model (per document, Sonnet 5.5 on Batch).** 20,000 input tokens of document + 3,000 cached instructions; 1,500 output tokens.

| Item | Calculation | Cost |
|---|---|---|
| Document input (batch $1/M) | 20,000 × $1/M | $0.0200 |
| Cached instructions (read, batch-discounted) | 3,000 × $0.05/M | $0.00015 |
| Output (batch $5/M) | 1,500 × $5/M | $0.0075 |
| Haiku classification (batch) | ~20,000 × $0.05/M + small output | ~$0.0011 |
| Retries (assume 5% of docs) | 0.05 × $0.0276 | ~$0.0014 |
| **Total** | | **≈ $0.031 per document, ≈ $31 per 1,000** |

Human review dominates total cost if 20% of documents route to people; improving calibration so only 5% route is usually worth more than any model-cost optimization.

## 4. Internal coding agent platform

**Problem.** Give 2,000 engineers AI coding assistance (interactive and automated) with central governance, budgets, and security.

```mermaid
flowchart TB
  DEV["Developers: Claude Code CLI / IDE / desktop"] --> GWY["LLM gateway: SSO identity, budgets, logging, routing"]
  CI["CI: claude-code-action, scheduled jobs"] --> GWY
  GWY --> API["Claude API / Bedrock / Vertex / Foundry"]
  DEV -.-> MS["Managed settings: permissions, hooks, MCP allowlist, model defaults"]
  CI -.-> MS
  DEV --> MCP["Internal MCP servers: tickets, docs, deploy status (OAuth)"]
  CI --> SBX["Ephemeral sandboxes: no prod creds, egress allowlist"]
  GWY --> OTEL["OpenTelemetry + usage analytics"]
  CI --> PR["Pull requests: human review + approvals policy"]
```

**Components.** Claude Code for interactive work; the Claude Agent SDK or headless Claude Code for automation ([headless](lesson:cc-headless), [CI/CD](lesson:cc-ci-cd)); org-wide **managed settings** (deny rules for secrets paths and dangerous commands, required hooks, allowed MCP servers, default model and effort) ([Claude Code security](lesson:cc-security-enterprise)); internal MCP servers with OAuth; a gateway or direct Console workspaces for budgets and attribution; ephemeral sandboxes for autonomous runs; PR governance (Claude Approvals policies, required human review) ([git and GitHub](lesson:cc-git-github)).

**Model choices.** Opus 5.5 as the default for agentic coding, with effort tuned per workflow (raise for hard refactors, lower for routine edits); Haiku 5.5 or Sonnet 5.5 for subagents doing search and summarization. Let teams override within policy.

**Caching.** Claude Code manages caching automatically; your platform's job is not to break it (e.g., a gateway that rewrites system prompts or reorders tools per request destroys hit rates). Monitor cache-read share as a platform health metric.

**Guardrails.** Permissions and sandboxing ([permissions and sandbox](lesson:cc-permissions-sandbox)); hooks that block edits to protected paths and run secret scanners; CI agents get scoped, short-lived tokens (WIF) and no production credentials; repository content and issue text are untrusted input; spend limits per workspace/team plus iteration caps on automated runs.

**Evals.** An internal benchmark of real tasks from your repos (bug fixes with tests, small features) scored by test pass rate; online metrics: PR acceptance rate, review-comment rate on AI PRs, revert rate, time-to-merge, adoption and retention per team ([stakeholders](lesson:arch-stakeholders)).

**Cost model.** Coding-agent spend is driven by session length and cached context, not by seats. Measure cost per active developer per day from the Usage and Cost Analytics API (grouped by `actor` or API key) during a pilot, and set budgets from the p90, not the mean — a few heavy agentic users dominate.

## 5. Enterprise knowledge assistant

**Problem.** Let employees ask questions across wikis, drives, tickets, and policies, with answers grounded in documents they are allowed to see.

```mermaid
flowchart LR
  E["Employee (SSO)"] --> APP["Assistant app"]
  APP --> RET["Retrieval service"]
  RET --> ACL{"ACL filter using the user's identity"}
  ACL --> HY["Hybrid search: contextual embeddings + BM25"]
  HY --> RR["Rerank top 100 to top 15"]
  RR --> GEN["Sonnet 5.5: answer with citations"]
  GEN --> CHK["Citation and abstention checks"]
  CHK --> E
  SRC["Connectors: Confluence, Drive, SharePoint, tickets"] --> IDX["Ingest: chunk, contextualize (Haiku 5.5), embed, index with ACLs"]
  IDX --> HY
```

**Components.** Connectors that sync content **with permissions**; an ingestion pipeline that chunks, adds chunk context, embeds, and indexes; hybrid retrieval with reranking; generation with the citations feature; abstention when retrieval is weak. Anthropic's contextual retrieval write-up reported that contextual embeddings plus contextual BM25 cut retrieval failures substantially (roughly half), and adding reranking cut them further (roughly two-thirds) on their benchmarks ([RAG](lesson:ctx-rag)). For some corpora, agentic search via MCP tools beats a vector index; evaluate both.

**Build vs buy.** Claude Enterprise with connectors and Projects covers much of this out of the box ([product selection](lesson:apps-product-selection)); build when you need custom ACL logic, embedding in your own product, or domain-specific retrieval. Make the call explicitly ([stakeholders](lesson:arch-stakeholders)).

**Model choices.** Sonnet 5.5 for answers; Haiku 5.5 for chunk contextualization at ingest (a one-time batch cost, and prompt caching of the full document makes per-chunk context cheap); Opus 5.5 for complex analytical questions via routing.

**Caching.** At ingest, cache each document once while generating context for its chunks. At query time, cache the system prompt and tools; retrieved chunks vary per query and usually are not worth caching.

**Guardrails.** **Permission-aware retrieval is the critical control**: filter by the requesting user's identity at query time; never rely on the model to withhold documents it was given. Documents are untrusted (a wiki page can carry an injection). Abstain when no retrieved passage supports the answer. Citation verification in code.

**Evals.** Separate retrieval and generation: retrieval recall@k on labeled question→document pairs; answer faithfulness and citation accuracy (LLM judge + human calibration); abstention correctness on unanswerable questions; **ACL leakage tests** (questions designed to elicit content the test user cannot see — target: zero).

**Cost model (per question, Sonnet 5.5).** 4K cached system/tools (read: $0.0004), 12K retrieved chunks uncached ($0.024), 600 output ($0.006) ≈ **$0.03**. 5,000 employees × 10 questions/workday × 21 days ≈ 1.05M questions ≈ **$32K/month**, plus retrieval infrastructure. Compare against seat pricing for a bought solution on the same usage profile.

## Cross-cutting patterns

| Concern | Support | Research | Extraction | Coding | Knowledge |
|---|---|---|---|---|---|
| Shape | Single agent + tools | Orchestrator–workers | Workflow (chain) | Agent harness | RAG workflow |
| Latency | Interactive | Minutes OK | Hours OK (batch) | Interactive + async | Interactive |
| Main model | Sonnet 5.5 | Opus 5.5 lead / Sonnet 5.5 workers | Sonnet 5.5 | Opus 5.5 | Sonnet 5.5 |
| Key control | Verify-first gate, caps | No egress for readers, budgets | Validation + calibrated review | Managed settings, sandbox | ACL-filtered retrieval |
| Key eval | Policy adherence, escalation precision | Rubric judge, citation accuracy | Field accuracy by type, stratified sampling | Test pass rate, PR acceptance | Recall@k, faithfulness, ACL leakage |

:::exam Choosing the shape
Exam scenarios often hinge on not over-engineering: a fixed sequence of steps (classify → extract → validate) is a **workflow**, not an autonomous agent; bulk, latency-tolerant work belongs on the **Batch API**; and human review should be driven by **calibrated confidence plus stratified sampling**, not by aggregate accuracy. For support agents, escalation follows explicit criteria (customer request, policy gap, no progress), not sentiment or self-reported confidence. Multi-agent is justified by parallelizable breadth, and its token multiplier must be justified by task value.
:::

:::key Key takeaways
- Use a consistent template for every design: components, data flow, model choices, caching, guardrails, evals, cost.
- Support agent: Sonnet-class agent, cached prefix, verify-first and cap gates in code, explicit escalation criteria; ~$0.08/conversation in the worked example.
- Research system: Opus lead + parallel Sonnet subagents with condensed returns; powerful but token-hungry (~15x chat) — reserve for high-value questions.
- Extraction: workflow on Batch API with structured outputs, validation-retry, calibrated confidence routing, and stratified QA sampling by document type and field.
- Coding platform: managed settings, sandboxes, gateway attribution, PR governance; budget from p90 users.
- Knowledge assistant: permission-aware hybrid retrieval with reranking, citations, abstention, and ACL leakage tests.
:::

```quiz
[
  {"q": "An invoice extraction pipeline reports 97% overall field accuracy, and the team proposes removing human review for all high-confidence extractions. What should happen first?",
   "options": ["Remove review for documents scoring above 0.9 confidence immediately", "Measure accuracy per doc type and field, then calibrate confidence thresholds per field", "Ask the model to double-check its own confidence scores before approval", "Switch extraction from Sonnet 5.5 to Opus 5.5 and then remove review"],
   "answer": 1,
   "explain": "Aggregate accuracy can hide weak segments, and raw self-reported confidence is not calibrated. Validate by segment and calibrate thresholds against labeled data, then keep stratified sampling of auto-approved results."},
  {"q": "In a multi-agent research system, subagents keep duplicating each other's searches and returning long raw page dumps. Which change addresses both problems?",
   "options": ["Give each subagent the lead's full conversation history for context", "Briefs with distinct scopes plus a condensed, summarized output format", "Replace all subagents with a single agent that runs at `max` effort", "Increase the number of subagents so coverage overlaps less often"],
   "answer": 1,
   "explain": "Subagents need self-contained briefs that divide the work and specify a compact return format; that prevents duplication and keeps the lead's context lean. Sharing full history bloats context, and more subagents worsen duplication."},
  {"q": "A support agent sometimes escalates calm customers with simple problems and fails to escalate when policy does not cover the request. What is the best fix?",
   "options": ["Escalate whenever detected customer sentiment drops below a threshold", "Escalate when the model's self-reported confidence falls under 70%", "Explicit criteria: human requested, policy gap, or no progress made", "Escalate every conversation that exceeds a fixed count of six turns"],
   "answer": 2,
   "explain": "Sentiment and self-reported confidence are unreliable proxies for complexity. Explicit criteria with few-shot examples target the real triggers: an explicit request for a human, policy gaps or ambiguity, and inability to make progress."},
  {"q": "An enterprise knowledge assistant must never reveal HR documents to employees outside HR. Where should this be enforced?",
   "options": ["In the system prompt, instructing Claude to withhold HR content", "In retrieval, by filtering on the user's ACLs", "In an output classifier that blocks answers mentioning HR topics", "In the embedding model, by training it to down-rank HR documents"],
   "answer": 1,
   "explain": "Permission-aware retrieval guarantees the model never sees documents the user cannot access. Prompt instructions and output classifiers are probabilistic and leak under pressure; ranking is not access control."},
  {"q": "Which workload is the best fit for the Message Batches API?",
   "options": ["A live customer chat that needs replies within five seconds", "Nightly extraction of 500,000 contracts due by morning", "An IDE coding agent that runs interactive multi-step edits", "A voice assistant that streams spoken responses to callers"],
   "answer": 1,
   "explain": "Batches suit high-volume, latency-tolerant work: 50% off, results within 24 hours. Interactive, streaming, or multi-step agent loops need the synchronous Messages API."}
]
```

```flashcards
[
  {"front": "Reference-architecture template", "back": "Components, data flow, model choices, caching, guardrails, evals, cost model."},
  {"front": "Support agent: key deterministic controls", "back": "Verify-identity prerequisite gate before account changes/refunds, refund caps with human approval, structured handoff to humans."},
  {"front": "Valid escalation triggers for a support agent", "back": "Customer explicitly asks for a human (escalate immediately), policy gap or ambiguity, inability to make progress. Not sentiment or self-reported confidence."},
  {"front": "Research system token multiplier (Anthropic write-up)", "back": "Multi-agent runs used roughly 15x the tokens of a chat interaction; justify with task value."},
  {"front": "Extraction pipeline review strategy", "back": "Field-level confidence calibrated on labeled data, route low-confidence/conflicting to humans, stratified random sampling of auto-approved results, accuracy by doc type and field."},
  {"front": "Why not combine citations with structured outputs in extraction?", "back": "Citations are incompatible with `output_config.format` (400). Use quoted evidence fields in the schema and verify them in code."},
  {"front": "Knowledge assistant critical control", "back": "Permission-aware retrieval: filter chunks by the requesting user's ACLs before generation; test for ACL leakage."},
  {"front": "Contextual retrieval components", "back": "Contextual embeddings + contextual BM25 (hybrid), plus reranking; chunk context generated cheaply with a small model and prompt caching."}
]
```
