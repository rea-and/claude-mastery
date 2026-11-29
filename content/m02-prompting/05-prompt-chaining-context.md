---
id: prompt-chaining-context
title: "Prompt chaining and context engineering"
minutes: 35
level: advanced
certs: ["CCAO-F:prompting", "CCAO-F:workflows", "CCDV-F:prompt-context", "CCDV-F:evals", "CCAR-F:4.6", "CCAR-F:5.1", "CCAR-F:1.6", "CCAR-P:solution-design", "CCAR-P:models-context"]
summary: "Split complex work into chained prompts with inspectable steps and independent review passes, treat the context window as a scarce attention budget to curate, and use metaprompting, the Console prompt tools and evals to improve prompts safely."
---

A single well-written prompt goes a long way on current models. Adaptive thinking and native sub-agent orchestration mean Claude handles most multistep reasoning inside one call. But production systems hit two limits that one prompt can't solve. Sometimes you need to **see, check or branch on intermediate results**. And as tasks get longer, **what is in the context window** matters more than how the instructions are worded. This lesson covers both: prompt chaining as an engineering tool, and context engineering, which Anthropic calls the natural progression of prompt engineering.

## When to chain prompts

**Prompt chaining** breaks a task into sequential API calls, where each call's output becomes (part of) the next call's input. Anthropic's current guidance is measured: with adaptive thinking and sub-agent orchestration, Claude handles most multistep reasoning internally, so chain when you need to:

- **Inspect intermediate outputs:** log, evaluate or show them to a human before continuing.
- **Enforce a specific pipeline structure:** compliance steps that must happen in order, a gate that must pass.
- **Branch:** route to different prompts or models depending on an intermediate result.
- **Use different settings per step:** a cheap fast model for extraction, a stronger one for judgment, different tools or effort levels.
- **Keep each step's context focused:** a step sees only what it needs, not the accumulated history.

Don't chain when a single call with clear criteria does the job. Every extra call adds latency, cost and a place for information to get lost between steps.

```mermaid
flowchart LR
  A["Input documents"] --> B["Call 1: extract facts and quotes"]
  B --> C{"Code check: required fields present?"}
  C -- no --> B2["Call 1b: targeted re-extraction"]
  B2 --> C
  C -- yes --> D["Call 2: analyse extracted facts"]
  D --> E["Call 3: independent review against rubric"]
  E --> F{"Passes?"}
  F -- no --> G["Call 4: revise using review feedback"]
  G --> E
  F -- yes --> H["Output with provenance"]
```

How to pass data between steps:

- **Wrap handoffs in XML tags** (`<extracted_facts>`, `<draft>`, `<review>`) so each step knows exactly what it received.
- **Pass structured data, not prose.** If step 2 needs amounts, dates and sources, have step 1 return them in a schema ([structured outputs](lesson:api-structured-outputs)) so nothing gets paraphrased away.
- **Carry provenance forward.** Every fact keeps its source and quote through each step. Summaries that drop attribution are a classic failure in multi-step synthesis.
- **Validate in code between steps.** Code is the cheapest gate: schema checks, required fields, value ranges.

The broader catalogue of workflow patterns (routing, parallelization, orchestrator-workers, evaluator-optimizer) and when to move from workflows to agents is in [workflows vs agents](lesson:agents-patterns).

## Self-correction chains

Anthropic names **self-correction** as the most common chaining pattern: generate a draft, have Claude review it against criteria, then have Claude refine it based on the review. Each step is a separate call, so you can log, evaluate or branch at any point.

```python title="self_correct.py"
import anthropic

client = anthropic.Anthropic()
MODEL = "claude-opus-5-5"

def text_of(resp) -> str:
    return "".join(b.text for b in resp.content if b.type == "text")

def call(system: str, user: str, effort: str = "medium") -> str:
    resp = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=system,
        output_config={"effort": effort},
        messages=[{"role": "user", "content": user}],
    )
    if resp.stop_reason == "refusal":
        raise RuntimeError(f"Declined: {resp.stop_details}")
    return text_of(resp)

RUBRIC = """1. Every number matches the source data exactly.
2. Each recommendation names an owner and a date.
3. Risks are stated with likelihood and impact.
4. Readable by a non-technical executive in under three minutes."""

def write_report(source: str) -> str:
    draft = call(
        "You write incident postmortems for executives.",
        f"<source>\n{source}\n</source>\n\nWrite the postmortem.",
    )
    # Fresh call: the reviewer never sees the drafting conversation.
    review = call(
        "You are a meticulous reviewer. You did not write this draft.",
        f"<source>\n{source}\n</source>\n<draft>\n{draft}\n</draft>\n<rubric>\n{RUBRIC}\n</rubric>\n\n"
        "Check the draft against each rubric item. For each failure, quote the "
        "offending text and state the fix. If everything passes, reply exactly PASS.",
        effort="high",
    )
    if review.strip() == "PASS":
        return draft
    return call(
        "You write incident postmortems for executives.",
        f"<source>\n{source}\n</source>\n<draft>\n{draft}\n</draft>\n<review>\n{review}\n</review>\n\n"
        "Revise the draft to fix every issue in the review. Change nothing else.",
    )
```

Design notes:

- **The reviewer runs in a fresh call** with only the source, draft and rubric. It doesn't see the generator's conversation or reasoning.
- **The rubric is explicit and checkable**, following [core principles](lesson:prompt-core-principles). "Is it good?" produces vague reviews.
- **Loops are bounded.** Cap revision rounds (often one or two). Unbounded review loops waste money and can oscillate.

### Why independent review beats self-review

A model that keeps its generation context is anchored to its earlier decisions. Asked to "double-check your work" in the same conversation, it tends to confirm itself. The Architect exam guide states the principle directly: **independent review instances, without the generator's reasoning context, catch subtle issues more effectively than self-review instructions or extended thinking.**

Two related patterns from the same task statement:

- **Multi-pass review for large inputs:** instead of one pass over a 40-file pull request (attention dilution, contradictory findings), run **focused per-file passes** for local issues, plus a separate **integration pass** for cross-file data flow.
- **Confidence alongside findings:** have the verification pass report a confidence per finding to support review routing, once calibrated ([capabilities and limitations](lesson:llm-capabilities-limits)).

:::exam Multi-instance and multi-pass review (CCAR-F 4.6)
Scenario: a code-review or extraction system misses subtle bugs, and the current design asks the same session to "review your output carefully". Options include "add 'be very careful' to the prompt", "raise effort", "add a second independent instance with no access to the generator's context" and "split a large review into per-file passes plus an integration pass". The last two are the tested answers, depending on whether the problem is anchoring (use an independent instance) or attention dilution over a large input (use multiple passes).
:::

## Context engineering as a discipline

Anthropic defines **context engineering** as curating and maintaining the optimal set of tokens during LLM inference: the whole context, not just the instructions. Prompt engineering is about writing good instructions. Context engineering is about deciding, on every call, **what goes in the window at all**. It's iterative: it happens each time something is passed to the model, which in an agent loop is every turn.

### Why it matters: context rot and the attention budget

Two observations from Anthropic's engineering writing drive the discipline:

- **Context rot:** as the number of tokens grows, the model's ability to accurately recall information from that context decreases. This shows up across all models, to varying degrees. A 1M-token window is a capacity, not a target.
- **Attention budget:** every token competes for the model's attention. Each irrelevant token you add depletes a finite budget.

The guiding principle: **find the smallest possible set of high-signal tokens that maximise the likelihood of the desired outcome.**

### What goes in the window

```mermaid
flowchart TB
  subgraph W["Context window for one call"]
    S["System prompt: right altitude"]
    T["Tool definitions: few, distinct, token-efficient"]
    X["Examples: canonical and diverse"]
    H["Message history: trimmed and compacted"]
    R["Retrieved data: just in time"]
    N["Notes and state: case facts, progress files"]
  end
  Q["Question for this turn"] --> W
  W --> O["Model output"]
```

For each component, Anthropic's guidance and the related exam material:

| Component | Principle | Anti-pattern |
|---|---|---|
| **System prompt** | The "right altitude": specific enough to guide behavior, flexible enough to let the model use judgment. Start minimal and add instructions for observed failures. | Brittle if-else logic hard-coded in prose; or vague platitudes that assume shared context |
| **Tools** | Self-contained, robust to error, clear about their intended use, token-efficient in what they return ([designing great tools](lesson:tools-design)) | Bloated, overlapping tool sets where even a human couldn't say which tool to use |
| **Examples** | A curated set of diverse, canonical examples ([few-shot examples](lesson:prompt-examples)) | A laundry list of edge-case rules |
| **History and tool results** | Keep what's relevant; trim verbose tool outputs to the fields that matter | 40-field order lookups accumulating when 5 fields are relevant |
| **Retrieved data** | Load at runtime via lightweight references (paths, IDs, queries) | Preloading every possibly relevant document |
| **Critical facts** | Keep transactional facts (amounts, dates, IDs, statuses) in a persistent "case facts" block outside summarised history | Letting summaries blur "$1,284.50 refund on order 7731" into "a refund was discussed" |

### Just-in-time retrieval

Rather than stuffing everything up front, agents can keep **lightweight references** (file paths, stored queries, links) and load content when it's needed, using tools. Metadata helps too: folder structure, file names and timestamps tell the agent what something is before it reads it. Claude Code works this way. It doesn't pre-load the repo; it uses glob, grep and read to pull in what it needs.

Anthropic also describes a **hybrid** strategy: retrieve some data up front for speed (for example a project's instructions file) and let the agent explore for the rest. The trade-off: just-in-time is slower per step but keeps context clean; pre-loading is faster but costs attention. The guidance remains "do the simplest thing that works". For retrieval architectures (RAG, embeddings, contextual retrieval) see [retrieval and knowledge systems](lesson:ctx-rag).

### Long-horizon techniques (pointers)

For tasks that outgrow one window, Anthropic describes three techniques. Each is owned by a later lesson:

- **Compaction:** summarise history near the limit and continue from the summary. Server-side compaction, context editing and threads are in [managing long context](lesson:ctx-long-context).
- **Structured note-taking:** the agent writes persistent notes or progress files outside the window and reads them back ([designing the agent loop](lesson:agents-loop-design)).
- **Sub-agent architectures:** specialised sub-agents explore in clean windows and return condensed summaries to a lead agent ([multi-agent architecture](lesson:agents-multi-agent)).

:::exam Context management in long interactions (CCAR-F 5.1)
Recurring tested facts: progressive summarisation loses exact numbers, dates and customer-stated expectations, so extract them into a persistent case-facts block; trim tool outputs to relevant fields before they accumulate; put key-findings summaries at the start of aggregated inputs to counter lost-in-the-middle effects; have upstream agents return structured facts with metadata (dates, sources) rather than verbose prose when downstream context is limited. A frequent distractor is "use a model with a larger context window", which treats capacity as a fix for attention.
:::

```python title="case_facts.py"
# Keep exact facts out of the summarised history, re-rendered every turn.
def render_context(case_facts: dict, summary: str, recent_turns: list[dict]) -> tuple[str, list[dict]]:
    facts_block = "\n".join(f"- {k}: {v}" for k, v in case_facts.items())
    system = (
        "You are a support agent for Acme.\n\n"
        f"<case_facts>\n{facts_block}\n</case_facts>\n"
        "Treat case_facts as authoritative; they override anything in the summary."
    )
    messages = [{"role": "user", "content": f"<conversation_summary>\n{summary}\n</conversation_summary>"},
                {"role": "assistant", "content": "Understood."}] + recent_turns
    return system, messages

facts = {"order_id": "7731", "refund_amount": "$1,284.50", "customer_expectation": "refund by Friday 4 Dec"}
```

This simple stateless pattern rebuilds the context each turn. Rebuilding `system` every turn changes the prompt prefix. On models with preserved thinking (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2/5.1) that invalidates earlier thinking blocks, and it defeats caching. In those harnesses, deliver changing facts through append-only mid-conversation system messages or server-side context management instead. See [managing long context](lesson:ctx-long-context).

## Metaprompting: using Claude to write prompts

**Metaprompting** means using a model to draft or improve prompts. It's effective because Claude knows prompting conventions well and doesn't get tired of writing thorough first drafts.

Tools Anthropic provides:

- **Prompt generator (Claude Console):** describe the task and get a first-draft prompt template, with `{{variables}}` for the inputs, following prompting best practices. Anthropic also publishes the underlying **metaprompt** as a notebook in the Claude Cookbook ("Prompt generator notebook" in the prompt engineering overview), which you can run and adapt.
- **Prompt improver (Claude Console):** takes an existing prompt (and optionally feedback and examples) and rewrites it. Anthropic's original description has it identify examples, restructure the prompt with clear sections and XML tags, add explicit reasoning instructions, and enhance the examples. Anthropic noted that the improved prompts produce more thorough but longer and slower responses.
- **Test case generation and evaluation in the Console:** generate test inputs, run prompt versions side by side, and grade outputs.

:::warning Check what the tools produce against current guidance
The Console's documentation pages for these tools have been reorganised, so check the current Console for their exact behavior. Whatever generates your draft, audit it against current-model guidance before you ship. Improver-style output that adds step-by-step reasoning scaffolds, written-out chain-of-thought sections or heavy emphasis can be counter-productive on Opus 5.5 or Fable 5.2: it can cause over-thinking, over-prescription, or `reasoning_extraction` refusals ([reasoning and output control](lesson:prompt-reasoning-output)). Treat generated prompts as drafts to evaluate, not finished artifacts.
:::

A metaprompt you can use directly:

```text title="Metaprompt for drafting a system prompt"
I'm building a Claude-powered feature and need a system prompt for it.

<feature>
{{DESCRIPTION: who uses it, what they're trying to do, where the output goes}}
</feature>
<constraints>
{{BUSINESS RULES, WITH THE REASON FOR EACH}}
</constraints>
<sample_inputs>
{{3-5 REAL INPUTS, INCLUDING A HARD ONE}}
</sample_inputs>

Write a system prompt for Claude Opus 5.5. Explain the audience, purpose and quality
bar in prose; keep each rule with its reason; use XML tags only for reference data.
Don't add step-by-step reasoning instructions or emphatic capitals. Then list the
three ambiguous cases you think the prompt handles worst, so I can add test cases.
```

Asking for weak spots at the end turns metaprompting from "write it for me" into "help me test it".

## Evaluating prompt changes

Every technique in this module is a hypothesis until it's measured. The minimum discipline:

1. **Keep a test set** of realistic inputs with known-good outputs or grading criteria, including past failures.
2. **Run old and new prompts on the same set**, with several samples per input.
3. **Grade consistently**: code checks where possible, a rubric-based model grader where not, humans to calibrate the grader.
4. **Look at per-category results**, not just the average. A change can raise the mean while breaking one category.
5. **Keep the set as a regression suite** for future prompt edits and model migrations.

Building eval sets, graders and regression pipelines is the subject of the evals module: [success criteria and eval design](lesson:evals-success-criteria), [grading](lesson:evals-grading), [hill-climbing and regression testing](lesson:evals-iteration).

:::pitfall Optimising the prompt you can see instead of the context you send
Teams polish wording for weeks while the real problem is context: 60K tokens of irrelevant tool output per turn, a stale summary that dropped the order number, or eight overlapping tools. Before rewording a failing prompt, dump the **full request** the model actually received and read it as the model would.
:::

:::key Key takeaways
- Chain prompts when you need to inspect, gate, branch or vary settings between steps. Otherwise let one call with adaptive thinking do the work.
- Pass structured data with provenance between steps, and validate in code at each handoff.
- Self-correction (draft, review, revise) works best when the reviewer is an independent fresh call with an explicit rubric. Split large reviews into per-file passes plus an integration pass.
- Context engineering curates everything in the window. Context rot and the attention budget make "the smallest set of high-signal tokens" the goal.
- Put system prompts at the right altitude, use few distinct tools, canonical examples, trimmed tool results, just-in-time retrieval, and persistent case-facts blocks for exact values.
- Metaprompting and the Console's generator and improver produce strong drafts. Audit them for outdated scaffolding and evaluate every change on a test set before shipping.
:::

```quiz
[
  {"q": "A contract-analysis system asks Claude, in the same conversation that produced an analysis, to 'carefully review your analysis for errors', but subtle misreadings still slip through. What is the most effective change?", "options": ["Add 'be extremely careful and thorough' to the review instruction", "Review with a fresh instance given only the contract and a rubric", "Raise effort to max for the drafting call so fewer errors are made", "Ask the same conversation to review the analysis two more times"], "answer": 1, "explain": "A model that keeps its generation context is anchored to its earlier reasoning. An independent instance with an explicit rubric catches more. More effort or repeated self-review doesn't remove the anchoring."},
  {"q": "A support agent's conversation summaries keep turning 'refund of $1,284.50 on order 7731 by Friday' into 'customer wants a refund'. What fixes this?", "options": ["Switch to a model with a larger context window and skip summarising", "Keep amounts, IDs and deadlines in a separate case-facts block", "Summarise more often so that each summary covers fewer turns", "Tell the summariser to be detailed and to never lose information"], "answer": 1, "explain": "Progressive summarisation blurs exact values. Persist transactional facts separately and include them every turn. A bigger window treats capacity as a fix for attention."},
  {"q": "Which statement best captures Anthropic's guiding principle for context engineering?", "options": ["Fill the window as fully as possible, because more context means fewer gaps", "Use the smallest set of high-signal tokens that makes the outcome likely", "Put every instruction in the system prompt and every bit of data in tools", "Rewrite the system prompt each turn so instructions stay fresh in attention"], "answer": 1, "explain": "Context rot and a finite attention budget make curation, not volume, the goal. Rewriting the system prompt each turn also breaks caching and, on newer models, invalidates earlier thinking blocks."},
  {"q": "A 45-file pull request review produces shallow, sometimes contradictory findings. What design does the Architect guidance favour?", "options": ["One pass over all files with a bigger max_tokens and max effort", "Per-file passes for local issues, plus one integration pass", "Reviewing only the five largest files to keep the context small", "Asking the model to rank all its findings by stated confidence"], "answer": 1, "explain": "Multi-pass review avoids attention dilution over large inputs while still catching cross-file issues in a dedicated integration pass."},
  {"q": "You used the Console's prompt improver and the result adds 'think step by step inside <thinking> tags before answering'. You deploy on Claude Opus 5.5. What should you do?", "options": ["Ship it, since tools from Anthropic always match current guidance", "Test it, and drop the written-reasoning scaffold if it hurts results", "Add more emphasis so the model follows the reasoning steps reliably", "Disable thinking so the written reasoning replaces native thinking"], "answer": 1, "explain": "Generated prompts are drafts. On Opus 5.5 thinking is always on, written-reasoning requests can trigger reasoning_extraction declines, and thinking can't be disabled. Evaluate and remove scaffolding that doesn't help."}
]
```

```flashcards
[
  {"front": "When to chain prompts (Anthropic)", "back": "When you need to inspect intermediate outputs or enforce a pipeline structure, branch, or vary models and settings per step."},
  {"front": "Most common chaining pattern", "back": "Self-correction: generate a draft, review it against criteria, refine. Each step is a separate call."},
  {"front": "Why independent review beats self-review", "back": "A model that keeps its generation context is anchored to its own reasoning. A fresh instance without that context catches more subtle issues."},
  {"front": "Multi-pass review", "back": "Per-file passes for local issues plus a separate integration pass for cross-file data flow, to avoid attention dilution."},
  {"front": "Context engineering (Anthropic definition)", "back": "Curating and maintaining the optimal set of tokens during inference: everything in the window, not just the instructions."},
  {"front": "Context rot", "back": "Recall accuracy decreases as the number of tokens in context grows, across all models."},
  {"front": "Guiding principle of context engineering", "back": "The smallest possible set of high-signal tokens that maximises the likelihood of the desired outcome."},
  {"front": "Right altitude for a system prompt", "back": "Between brittle hard-coded logic and vague guidance: specific enough to guide, flexible enough for judgment. Start minimal, add for observed failures."},
  {"front": "Just-in-time retrieval", "back": "Keep lightweight references (paths, IDs, queries) and load content with tools when needed, instead of pre-loading everything."},
  {"front": "Case-facts block", "back": "Persistent block of exact transactional facts (amounts, dates, IDs, statuses) included every turn, outside summarised history."}
]
```
