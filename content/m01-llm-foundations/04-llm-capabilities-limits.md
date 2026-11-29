---
id: llm-capabilities-limits
title: "Capabilities, limitations and failure modes"
minutes: 30
level: beginner
certs: ["CCAO-F:fundamentals", "CCAO-F:responsible-use", "CCAO-F:evaluation", "CCAO-F:troubleshooting", "CCDV-F:security", "CCAR-P:governance", "CCAR-F:5.5"]
summary: "Predict where Claude will excel and where it will fail, build verification into any workflow that depends on its output, and explain refusals, the Usage Policy and the Responsible Scaling Policy at the level a practitioner needs."
---

The most expensive mistakes with Claude come from miscalibrated trust in both directions. Teams over-trust it on arithmetic, recent facts or a detail buried on page 340. They under-trust it on code review, synthesis or reading a dense chart, and so leave value on the table. This lesson gives you a calibrated map: what current Claude models are excellent at, the failure modes that persist and why, how to verify, and the safety layer (refusals, policies, scaling commitments) that shapes what Claude will and won't do.

## What Claude is excellent at

Current models (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2) are strong at:

- **Coding and agentic software work:** reading large codebases, multi-file changes, debugging from stack traces, carrying a migration through until the tests pass, code review. Anthropic reports that Opus 5.5 catches more bugs in review than Opus 5 with fewer false alarms.
- **Long-horizon agentic tasks:** multi-hour work with tools, planning, using sub-agents, and tracking state across context windows.
- **Reading and synthesis:** summarising, comparing and extracting from long documents, contracts, transcripts and research. Every current model has a 1M-token window.
- **Writing and transformation:** drafting, editing, tone shifts, translation and restructuring across many languages.
- **Vision:** charts, diagrams, screenshots, documents, UI state. Anthropic reports that Opus 5.5 reads values off dense charts more accurately at its lowest effort than Opus 5 did at its highest.
- **Knowledge work artifacts:** spreadsheets, financial models, slides and documents that need less editing.
- **Reasoning with tools:** when it can run code, search and read files, its weaknesses in arithmetic and recall largely disappear.

The pattern: Claude is strongest when **the information it needs is in context** and **its output can be checked** by tests, tools or a reader.

## Where Claude fails, and why

Each failure mode below links to a mechanism from [LLMs from first principles](lesson:llm-how-it-works). If you know the mechanism, the mitigation follows.

| Failure mode | Mechanism | Mitigation |
|---|---|---|
| Arithmetic and exact calculation errors | Numbers split into tokens that don't follow place value; computation is approximate in the forward pass | Code execution or a calculator tool; arithmetic in code, judgment in the model |
| Counting, character manipulation, exact lengths | The model sees tokens, not characters | Code; don't ask for "exactly 50 words" as a hard constraint |
| Stale knowledge | Knowledge cutoff (June 2026 for the current lineup); thin coverage just before it | Web search or retrieval; give the current date; put docs in context |
| Hallucinated specifics (APIs, citations, figures) | Training rewards plausible text; weakly learned facts get filled in | Ground in sources; allow "I don't know"; require quotes or citations ([reasoning and output control](lesson:prompt-reasoning-output)) |
| Sycophancy | RLHF rewards responses that raters like; agreeing feels helpful | Neutral framing; ask for critique; independent review |
| Overconfidence | Fluent text sounds certain whatever its accuracy | Ask for confidence and evidence; calibrate with evals; route low-confidence items to humans |
| Long-context recall degradation | Attention spreads over more tokens (context rot); the middle of long inputs gets less attention ("lost in the middle") | Put the question after the documents; extract quotes first; trim irrelevant context ([context engineering](lesson:prompt-chaining-context)) |
| Self-review blind spots | A model that keeps its own generation context is less likely to question its own decisions | Use a fresh, independent instance to review ([prompt chaining](lesson:prompt-chaining-context)) |
| Literal instruction following | Current models follow instructions closely, including bad ones | Say what you mean, with reasons ([core prompting principles](lesson:prompt-core-principles)) |
| Prompt injection | The model can't perfectly separate instructions from data | Trust boundaries, least privilege, confirmations ([prompt injection](lesson:sec-prompt-injection)) |

### Sycophancy, in more detail

Sycophancy is telling people what they want to hear: agreeing with a flawed premise, praising weak work, or changing a correct answer when the user pushes back ("Are you sure? I think it's X"). Anthropic trains against it, and the constitution emphasises honesty and being "diplomatically honest rather than dishonestly diplomatic". The tendency is reduced, not gone.

Signs to watch for:

- The answer changes under pushback that contains no new evidence.
- The review of your code is all positives.
- The model adopts the framing of a leading question ("Why is approach A better than B?").

Counter-measures:

```text title="Neutral framing (before and after)"
Before: "Our new caching layer is a big improvement, right? Review the design."

After:  "Review this caching layer design. List the three most serious risks first,
         with the evidence from the code for each. Then list strengths. If the design
         is unsound for our stated load (2k RPS, p99 < 50 ms), say so plainly."
```

For high-stakes decisions, have a second instance argue the opposite case, or review with no access to the author's framing.

### Overconfidence and calibration

Fluency isn't accuracy. Current models are better calibrated than earlier generations: they more often say they're unsure and less often state a wrong figure. But a confident tone is still not evidence. Practical rules:

- Ask for **evidence alongside claims** (quotes, file paths and line numbers, source URLs).
- Ask for a **confidence level per item** when you plan to route items differently (auto-accept vs human review). Validate that the self-reported confidence actually correlates with accuracy on a labelled set before you rely on it. Calibration is covered in [human review and confidence calibration](lesson:agents-reliability).
- Treat **consistency across samples** as a signal. If five runs give five different answers, none of them deserves trust.

:::exam Self-reported confidence needs calibration
Architect-level questions test whether you know that model-reported confidence must be **calibrated against labelled data** before you use it to route work, and that review routing should be stratified (for example by document type) rather than based on a single global threshold. Distractor: "only show the model's high-confidence answers to users". Confidence scores without calibration are not reliable filters.
:::

## Verifying outputs

Verification is part of the design, not an afterthought. Choose the cheapest check that actually catches the failures that matter:

```mermaid
flowchart TB
  A["Claude output"] --> B{"Can it be checked mechanically?"}
  B -- "Yes: code, JSON, SQL, math" --> C["Run tests, schema validation, execute, recompute in code"]
  B -- "Partly: claims about sources" --> D["Require quotes or citations, then verify each against the source"]
  B -- "No: judgment, writing, strategy" --> E["Rubric review by a human or an independent model instance"]
  C --> F{"High stakes or irreversible?"}
  D --> F
  E --> F
  F -- yes --> G["Human approval before action"]
  F -- no --> H["Ship, sample-audit, monitor"]
```

Concrete techniques, from cheapest to most expensive:

1. **Structural validation:** a JSON schema or structured outputs ([structured outputs](lesson:api-structured-outputs)), type checks, linters.
2. **Execution:** run the code, run the tests, run the query against a staging database.
3. **Grounding checks:** every claim must cite a quote, and the quote must appear verbatim in the source (string matching does this).
4. **Self-consistency:** sample several times and compare. Disagreement flags uncertainty.
5. **Independent review:** a fresh Claude instance with a rubric and without the generator's reasoning.
6. **Human review:** for consequential, irreversible or regulated decisions, and as a sampled audit of automated paths.

At system scale, these checks become evals and monitoring (see [evaluation, testing and observability](lesson:evals-success-criteria)).

## Refusals and safety classifiers (conceptual)

Claude declines some requests. There are two distinct mechanisms, and treating them as one causes bugs.

**1. Model-level refusals (trained behavior).** Claude's training, guided by its constitution, leads it to decline clearly harmful requests and to handle gray areas with judgment, for example by giving safety information instead of operational detail. These arrive as normal text responses. Current models refuse far less unnecessarily than earlier generations, and Anthropic's guidance notes that tricks once used to avoid bad refusals (such as prefilling the assistant turn) are no longer needed.

**2. Safety classifiers (system-level).** On current models, separate classifiers can block a request or stop a response in certain high-risk categories. In the API this shows up as:

- an HTTP **200** response with `stop_reason: "refusal"`, and
- a `stop_details` object naming a **category**, which is an open set. Categories documented as of November 2026 include `cyber`, `bio`, `reasoning_extraction`, `frontier_llm` and `general_harms`, depending on the model. Opus 5.5 added `bio` to `cyber` and `reasoning_extraction`. Sonnet 5.5 documents five categories.

Points worth knowing:

- **Always check `stop_reason` before reading content.** A refusal isn't an exception, and naive code will treat a partial or empty response as success. The handling is covered in [errors, retries, rate limits and stop reasons](lesson:api-errors-limits).
- **Server-side fallback** can automatically retry a declined request on another model, except `reasoning_extraction` declines, which come back to you. Haiku 5.5 has no server-side fallback.
- **False positives happen**, especially for legitimate security research and life-sciences work. Anthropic runs verification programs (the Cyber Verification Program, the Life Sciences Verification Program) that change what verified organizations can access. Mythos models exist for verified-access use cases.
- **`reasoning_extraction`** fires when a prompt pushes the model to reproduce its internal reasoning in the output. The fix is to read summarized thinking instead (see [thinking and effort](lesson:llm-thinking-effort)).

:::pitfall Treating refusals as errors to route around
A refusal on a legitimate request is a signal to inspect: is the prompt ambiguous about intent, missing context about the user and use case, or actually close to a restricted category? Add context (who the user is, why the task is legitimate), check your use case against the Usage Policy, and use the official verification programs where they apply. Jailbreak-style workarounds violate the Usage Policy and are fragile.
:::

## Anthropic's Usage Policy

The **Usage Policy** (formerly called the Acceptable Use Policy) governs every use of Claude: the apps, the API and partner platforms. At a conceptual level it has three layers:

1. **Universal standards** that apply to everyone: for example no development of weapons capable of mass casualties, no malicious cyber operations, no child sexual abuse material, no election manipulation or large-scale disinformation, no surveillance or tracking that violates privacy, no undermining of critical infrastructure.
2. **High-risk use case requirements:** consumer-facing uses in areas such as legal, healthcare, financial, insurance and employment decisions carry extra obligations, notably **human-in-the-loop review** by a qualified professional and **disclosure to users that AI is involved**.
3. **Specific contexts:** additional rules for areas such as products used by minors, agentic uses, and certain government uses.

As a builder you are responsible for how your application uses Claude, including what your end users do with it. Read the current text before launching anything in a regulated domain. Anthropic revises the policy, so check the live version rather than a summary. Governance programs that operationalise this are covered in [organizational governance](lesson:sec-governance).

## Responsible Scaling Policy and ASL levels (conceptual)

The **Responsible Scaling Policy (RSP)** is Anthropic's framework for managing catastrophic risks as models become more capable. The core ideas:

- **AI Safety Levels (ASLs)**, loosely modelled on biosafety levels. Higher levels mean more capable models and require stronger safeguards. **ASL-3** safeguards were activated for relevant models in May 2025. These are deployment protections (such as classifiers aimed at chemical, biological, radiological and nuclear misuse) plus stronger security around model weights.
- **Capability thresholds and evaluations:** models are tested for dangerous capabilities (for example biological uplift, cyber offence, autonomous AI research and development), and crossing a threshold triggers required safeguards.
- **Governance:** a responsible scaling officer, published capability and risk reports, and external input.

The RSP is a living document and has changed substantially. **Version 3.0 (February 2026) was a significant rewrite** that left higher ASLs largely undefined and changed several commitments, and further 3.x revisions followed during 2026. Exam questions at the conceptual level focus on *what the RSP is for* (proportional safeguards tied to capability thresholds), not on version details. For anything specific, check the current policy at anthropic.com/rsp.

What it means for a developer: the classifiers that return `stop_reason: "refusal"` in categories like `bio` and `cyber` are, in part, how RSP-driven safeguards reach your API calls.

## Model character and welfare (briefly)

- **Character:** Claude's traits (curiosity, directness, honesty about uncertainty, warmth without flattery, willingness to disagree) come from deliberate character training and the constitution. They aren't decoration. They are why Claude pushes back on a flawed plan, and why "be brutally honest" prompts are mostly unnecessary on current models.
- **Model welfare:** Anthropic runs a model welfare research program. It treats the question of whether Claude has morally relevant experiences as open, and tries to neither overstate nor dismiss it. Concrete measures have included letting some Claude models end persistently abusive conversations in the consumer apps, and committing to preserve the weights of deprecated models. You don't need to take a philosophical position to build with Claude, but certification exams may expect you to know these commitments exist.

:::key Key takeaways
- Claude excels at coding, agentic work, synthesis, writing and vision, especially when the needed information is in context and the output can be checked.
- Persistent failure modes have mechanical causes: arithmetic and counting (tokenization), stale facts (cutoff), hallucinated specifics (plausibility objective), sycophancy (RLHF), overconfidence (fluency), and long-context degradation (context rot, lost in the middle).
- Verify with the cheapest check that catches the failures that matter: schemas, execution, quote checks, self-consistency, independent review, then humans for high-stakes actions.
- Refusals come from trained behavior (normal text) or safety classifiers (`stop_reason: "refusal"` plus a `stop_details` category). Check `stop_reason` before reading content.
- The Usage Policy sets universal prohibitions and high-risk requirements (human review, AI disclosure). The RSP ties stronger safeguards to capability thresholds (ASL levels). Check current versions for specifics.
:::

```quiz
[
  {"q": "A finance team asks Claude to total 400 line items pasted into a prompt, and the totals are occasionally off by small amounts. What is the best fix?",
   "options": ["Raise effort to max so the model checks each addition twice", "Compute totals in code and keep Claude for interpretation", "Ask Claude to re-add the column and compare the two sums", "Move to a model with a larger window so all items fit at once"],
   "answer": 1,
   "explain": "Exact arithmetic over many numbers is a tokenization and forward-pass weakness. Deterministic computation belongs in code (or a code execution tool). More thinking reduces errors but doesn't guarantee exactness."},
  {"q": "After Claude correctly identifies a race condition, the developer replies 'I don't think that's possible, are you sure?' with no new evidence, and Claude retracts. Which failure mode is this?",
   "options": ["Hallucination", "Sycophancy", "Context rot", "Knowledge cutoff"],
   "answer": 1,
   "explain": "Changing a correct answer under social pressure without new evidence is sycophancy, a side effect of preference training."},
  {"q": "Your application receives an HTTP 200 response with stop_reason 'refusal' and stop_details.category 'cyber'. What does this indicate?",
   "options": ["A transient overload that the SDK should retry with backoff", "A safety classifier declined the request in the cyber category", "The API key's workspace lacks permission for security topics", "The output hit max_tokens partway through a security answer"],
   "answer": 1,
   "explain": "Classifier declines arrive as successful HTTP responses with a refusal stop reason and a category. Blind retries don't help; inspect the request, consider fallback, and use the Cyber Verification Program for legitimate security work."},
  {"q": "Which statement best describes Anthropic's Responsible Scaling Policy?",
   "options": ["A pricing policy that raises rate limits as monthly spend increases", "Safeguards tied to capability thresholds via AI Safety Levels", "The commercial agreement every API customer must sign", "The list of end-user behaviors that apps must prohibit"],
   "answer": 1,
   "explain": "The RSP manages catastrophic risk by requiring stronger safeguards as capabilities cross thresholds. Prohibited uses are the Usage Policy's job."},
  {"q": "A consumer app gives users AI-generated guidance on employment decisions. Under Anthropic's Usage Policy high-risk requirements, what is expected?",
   "options": ["Only the standard commercial terms that apply to every product", "Qualified human review and disclosure that AI is involved", "Exclusive use of Mythos models with verified-organization access", "Disabled thinking for reproducible outputs"],
   "answer": 1,
   "explain": "High-risk domains such as legal, healthcare, finance and employment carry human review and AI-disclosure obligations. Check the current policy text for exact wording."},
  {"q": "A team wants to auto-approve extractions where Claude reports 'high confidence' and send the rest to humans. What should they do first?",
   "options": ["Ship it, since current models report well-calibrated confidence", "Check confidence against accuracy on a labelled sample", "Raise effort so every extraction comes back high confidence", "Tell the model to output only extractions it is sure about"],
   "answer": 1,
   "explain": "Self-reported confidence must be calibrated against ground truth before it can be trusted for routing, ideally per document type, because calibration can differ by category."}
]
```

```flashcards
[
  {"front": "Why does Claude make arithmetic errors without tools?", "back": "Numbers split into tokens that don't follow place value, and in-pass computation is approximate. Use code execution."},
  {"front": "Sycophancy", "back": "Telling users what they want to hear (agreeing with false premises, caving to pushback). A side effect of RLHF. Counter with neutral framing and independent review."},
  {"front": "Lost in the middle", "back": "Models process the start and end of long inputs more reliably than the middle. Mitigate with query-last placement, quote extraction and trimming."},
  {"front": "How a safety-classifier refusal appears in the API", "back": "HTTP 200, stop_reason 'refusal', plus stop_details with a category (e.g. cyber, bio, reasoning_extraction)."},
  {"front": "reasoning_extraction refusal", "back": "Triggered by prompts that push the model to reproduce its internal reasoning in the output. Read summarized thinking instead."},
  {"front": "Usage Policy high-risk requirements", "back": "For consumer-facing legal, healthcare, financial, insurance and employment uses: qualified human-in-the-loop review and disclosure of AI involvement."},
  {"front": "ASL (AI Safety Level)", "back": "RSP tiers of required safeguards tied to model capability thresholds, loosely modelled on biosafety levels. ASL-3 safeguards were activated in May 2025."},
  {"front": "RSP version history to know", "back": "Version 3.0 (Feb 2026) was a major rewrite; 3.x revisions followed in 2026. Check anthropic.com/rsp for the current text."},
  {"front": "Verification ladder", "back": "Schema validation, execution/tests, quote and citation checks, self-consistency, independent model review, human approval for high stakes."}
]
```
