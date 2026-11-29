---
id: cert-exam-technique
title: "Exam technique for scenario-based questions"
minutes: 30
level: intermediate
certs: ["CCAR-F:1.4", "CCAR-F:2.1", "CCAR-F:5.2", "CCDV-F:agents", "CCAR-P:solution-design", "CCAO-F:troubleshooting"]
summary: "Read a Claude certification scenario, find the one principle it tests, and eliminate distractors systematically, using the recurring answer patterns Anthropic's exams reward."
---

Claude certification items are not trivia. Most give you a production setup, a symptom backed by numbers, and four answers that all sound like reasonable engineering. Usually two are defensible and one is *the best answer to this exact question*. Candidates who know the material still fail because they answer the question they expected instead of the one on the screen. This lesson is a repeatable method. It is built from the published CCAR-F guide's twelve sample items and explanations, which show how the item writers think, and it carries over to all four exams.

## Anatomy of an item

```mermaid
flowchart LR
  A["Scenario frame: shared across ~15 items"] --> B["Stem: concrete observation + numbers"]
  B --> C["Question: 'most effective', 'first step', 'root cause', 'where'"]
  C --> D["4 options: 1 key, 1 near-miss, 2 plausible-but-wrong"]
```

1. **Scenario frame.** CCAR-F shows 4 scenarios drawn at random from a published bank of 6, roughly 15 items each. The frame sets the constraints: a support agent targeting 80% first-contact resolution, a CI pipeline that must minimize false positives, and so on. Read it once properly. It's reused many times, and its constraints decide close calls.
2. **Stem.** A specific observation: "in 12% of cases…", "logs show…", "55% vs 80% target". The numbers are evidence that points at a root cause. They are not decoration.
3. **Question qualifier.** This is the most important phrase on the screen (see below).
4. **Options.** Typically one correct answer, one **near-miss** (a valid technique that doesn't fit this situation, or isn't the *first* step), and two distractors that are wrong-layer, over-engineered or nonexistent.

Multiple-response items say how many to select ("Choose two"). There is no partial credit to count on, so treat each selected option as a separate true/false judgment against the stem.

## The five-step method

### 1. Read the question line first, then the stem

Read the last sentence before the stem. Knowing you are hunting for a "root cause" versus a "first step" changes what you notice. Then read the stem and mark the evidence: numbers, the logs the stem cites, and words like *always*, *occasionally*, *must*, *guaranteed*.

### 2. Classify the qualifier

| Qualifier | What it rewards | Typical trap |
|---|---|---|
| **"Most effective"** | The fix that removes the root cause with the strongest guarantee | A cheaper partial fix |
| **"First step" / "most proportionate"** | The lowest-effort, high-leverage fix that targets the root cause; no new infrastructure | A correct-but-heavy architecture (classifier, routing layer, consolidation) |
| **"Most likely root cause"** | The component the evidence points at, often upstream | Blaming the downstream component that shows the symptom |
| **"Where should you…" / "Which flag…"** | Exact mechanism, file or flag | Plausible-sounding nonexistent features |
| **"Best enables…"** | The option that preserves information for the next decision-maker | Options that hide or discard context |

The official guide's tool-selection sample shows this. Consolidating two confusable tools into one is described as *a valid architectural choice* but more effort than a "first step" warrants. Expanding the tool descriptions wins. Same facts, different qualifier, different answer.

### 3. Name the tested principle in five words or fewer

Before you look at the options in detail, say what this item is about: "deterministic enforcement over prompts", "descriptions drive tool selection", "coordinator decomposition too narrow", "batch is not for blocking work". Most items test a single task-statement bullet. If you can name the bullet, the key is usually obvious. The [CCAR-F blueprint](lesson:ccarf-blueprint) lists every bullet.

### 4. Eliminate by pattern

Cross out options using the distractor catalogue below. Two usually go quickly. Between the remaining two, ask:
- Does it address the **root cause the stem evidences**, or a neighbouring problem?
- Does it fit the **qualifier**: first step vs. most effective?
- Does it give a **guarantee** where the stem implies money, security or compliance is at stake?

### 5. Re-read the stem against your choice

Check the exact words once. "Available to every developer when they clone the repo" means version-controlled project scope. "Regardless of location" means glob paths, not directories. "Without first attempting investigation" means honoring the customer's request immediately. Many wrong answers come from skipping one clause.

## The distractor catalogue

These patterns come straight from the official explanations. Learn to recognise each on sight.

### A. Prompt-only fix where a guarantee is required

> "Enhance the system prompt to state that X is mandatory." / "Add few-shot examples showing the agent always doing X."

When errors have **financial, security or compliance consequences** and a step *must* happen in order, prompts are probabilistic and have "a non-zero failure rate". The answer is **programmatic enforcement**: a hook, or a prerequisite gate that blocks the downstream tool until the upstream one has returned. See [hooks](lesson:cc-hooks) and [loop design](lesson:agents-loop-design).

But don't overcorrect. When the problem is **judgment** (when to escalate, which tool fits an ambiguous request, how to format findings), the right first move *is* prompt work: explicit criteria plus few-shot examples. **Guarantee problems call for code; judgment problems call for criteria and examples.**

```mermaid
flowchart TD
  Q{"Is the failure a violated hard rule with real consequences?"} -->|"Yes: ordering, thresholds, identity, money"| H["Programmatic: hook / prerequisite gate / tool interception"]
  Q -->|"No: calibration, selection, format, tone"| P{"Have explicit criteria + examples been tried?"}
  P -->|No| E["Explicit criteria + 2-4 few-shot examples / better tool descriptions"]
  P -->|Yes, still failing| I["Then consider structural change: split tools, add a pass, add a reviewer instance"]
```

### B. Over-engineering

> "Deploy a separate classifier trained on historical tickets…" / "Implement a routing layer that parses user input and pre-selects the tool…" / "Build an ML model to…"

These are rarely right when a simpler targeted fix hasn't been tried. The official explanations use phrases like "over-engineered", "requires labeled data and ML infrastructure when prompt optimization hasn't been tried", and "bypasses the LLM's natural language understanding". Anthropic's house style is [start simple](lesson:agents-patterns).

### C. Wrong layer / wrong component

> The stem shows the coordinator decomposed a topic into three narrow subtasks; the options blame the search agent's queries or the synthesis agent's gap detection.

Follow the evidence upstream. If the downstream agents did their assigned work correctly, the defect is in **what they were assigned**. Similarly, a fix to tool *availability* doesn't solve a tool *ordering* problem.

### D. "Bigger model / bigger context window"

> "Switch to a higher-tier model with a larger context window so all 14 files get attention in one pass."

A larger window does not fix **attention dilution**, lost-in-the-middle, or context pollution. The fix is structural: per-file passes plus an integration pass, subagents for isolation, trimmed tool outputs, a case-facts block. See [long context](lesson:ctx-long-context).

### E. Unreliable proxies

> "Escalate when sentiment is negative" / "Have the model self-report confidence 1–10 and route below a threshold."

Sentiment doesn't correlate with case complexity. Self-reported confidence is poorly calibrated, and the agent is often *confidently wrong* on the hard cases. (The exception: field-level confidence **calibrated against a labeled validation set** is a legitimate routing signal in extraction pipelines. The word *calibrated* is what makes it right.)

### F. Information-destroying error handling

> "Return an empty result marked successful" / "Return a generic 'search unavailable' after retries" / "Terminate the whole workflow."

The coordinator or agent can only recover intelligently if it gets **structured context**: failure type, what was attempted, partial results, alternatives, retryable or not. Silent suppression and total termination are both named anti-patterns. See [agent reliability](lesson:agents-reliability).

### G. Arbitrary caps and text sniffing as loop control

> "Stop after 10 iterations" / "Stop when the assistant says 'done'" / "Stop when the response contains text."

The loop continues on `stop_reason == "tool_use"` and ends on `"end_turn"`. An iteration cap is a safety net, never the primary stop mechanism. See [tool runner and loops](lesson:tools-runner-loops).

### H. Shifting the burden to humans or process

> "Require developers to split PRs into 3–4 files" / "Ask customers to rephrase."

The exam wants you to improve the *system*, not push work onto users.

### I. Consensus voting that suppresses true positives

> "Run three passes and only report issues found in at least two."

This throws away real bugs that are caught intermittently. Better: independent review instances, focused passes, explicit criteria.

### J. Nonexistent features

> `CLAUDE_HEADLESS=true`, `--batch`, `.claude/config.json` with a commands array.

If you have used the tool you will spot these: the real mechanisms are `-p`/`--print`, `.claude/commands/` or `.claude/skills/`, and `.mcp.json`. When unsure, prefer the option naming a mechanism you have seen in docs. Nonexistent-feature distractors usually sound slightly too convenient.

### K. Over-provisioning

> "Give the synthesis agent all the web search tools so it never needs the coordinator."

Least privilege with a **scoped** cross-role tool for the high-frequency case beats both extremes. Too many tools (the guide contrasts 18 with 4–5) degrades selection.

### L. Same-session self-review

> "Ask the generating session to review its own code more carefully" / "Turn on extended thinking for the review."

A model that keeps its generation reasoning is less likely to question its own decisions. Use a **separate instance** without that context. See [multi-instance review](lesson:cc-git-github).

## Recurring "Anthropic-preferred answer" patterns

When two options survive, these tie-breakers settle most items:

1. **Deterministic beats probabilistic** for anything with consequences.
2. **Fix the root cause the evidence shows**, at the component that caused it.
3. **Proportionate first step**: descriptions, criteria and examples before new infrastructure.
4. **Explicit, categorical criteria beat vague dispositions.** "Flag only when the comment contradicts the code" beats "be conservative" or "only high-confidence findings".
5. **Preserve information across boundaries**: structured errors, claim–source mappings, dates, case-facts blocks, full findings passed explicitly to subagents.
6. **Isolation**: subagents and `context: fork` for verbose work, independent reviewers, fresh sessions with summaries over stale resumed context.
7. **Scope things correctly**: project versus user config, path-scoped rules, least-privilege tool sets.
8. **Honor the human**: an explicit request for a human is honored immediately, ambiguous policy escalates, and multiple matches mean asking for an identifier, never guessing.
9. **Match the API to the latency requirement**: batch for overnight work, synchronous for blocking work.
10. **Annotate rather than choose**: keep conflicting values with their sources, mark coverage gaps, separate well-established from contested findings.

:::exam Exam facts vs. today's product
The CCAR-F guide (unchanged on Dec 7 2026) describes a few mechanisms that have since evolved: the `Task` tool is now named `Agent` in the Agent SDK; forced `tool_choice` (`"any"` / named tool) returns a 400 on Claude Opus 5.5, Sonnet 5.5 and Fable 5.1+; `.claude/commands/` has been merged into skills (still works). **Answer the exam in its own terms**: the blueprint is what's scored. The relevant lessons note the current behaviour.
:::

## Worked example: applying the method

> *Scenario: Customer Support Resolution Agent.* Over a week, 9% of refunds above $500 were issued without the human approval your policy requires. The system prompt already says "Never issue refunds above $500; escalate instead." Which change most effectively prevents this?
> A. Move the $500 rule to the top of the system prompt in bold capitals.
> B. Add a PreToolUse hook that rejects `process_refund` calls with amount > 500 and returns an instruction to call `escalate_to_human`.
> C. Add five few-shot examples of the agent escalating large refunds.
> D. Fine-tune a classifier to detect high-value refund intents before the agent runs.

1. Qualifier: **most effectively prevents**, so we want the strongest guarantee.
2. Principle: a hard financial rule with a non-zero prompt failure rate, which is a **deterministic enforcement** problem.
3. Eliminate: A and C are prompt-only (pattern A), and shouting in capitals is also counter-productive on modern models. D is over-engineered (pattern B), and classifiers are probabilistic too.
4. Key: **B**. The hook intercepts the outgoing tool call and redirects to the escalation workflow. This is task statement 1.5 almost verbatim.

## Time management

CCAR-F gives you 120 minutes for 60 items, so 2 minutes each. Budget like this:

| Phase | Time |
|---|---|
| First pass: answer everything, flag anything over 2.5 min | ~85 min |
| Review flagged items | ~25 min |
| Final sweep: unanswered items, multiple-response counts | ~10 min |

- **Never leave a blank.** No penalty for wrong answers is stated, so guess, flag, and move on.
- **Spend scenario-reading time once.** The first item of each scenario takes longer, and the rest go faster.
- **Don't change answers on vague unease.** Change only when you find a specific clause you misread.
- **Watch multiple-response counts.** "Select two" with three checked is wrong.
- Scratch paper, if allowed, is provided by the proctor. You can't bring your own.

## Preparing for the format, not just the content

- Do the per-scenario walk-throughs ([1–3](lesson:ccarf-scenarios-1), [4–6](lesson:ccarf-scenarios-2)) and then the practice bank in timed blocks of 15 (one scenario).
- After each block, for every miss, write down **which distractor pattern caught you**. Misses cluster. Most candidates have one or two favourite traps (usually B or E).
- Do the [hands-on labs](lesson:ccarf-labs). Candidates who have actually configured `.claude/rules/` or written a PreToolUse hook spot nonexistent-feature distractors instantly.

:::key Key takeaways
- Read the question line first. "First step", "most effective" and "root cause" pick different answers from the same facts.
- Name the tested principle before weighing options; most items test one blueprint bullet.
- Guarantee problems call for programmatic enforcement; judgment problems call for explicit criteria plus few-shot examples.
- Reflexively distrust: classifiers and routing layers, bigger models or windows, sentiment or self-confidence routing, silent or generic errors, iteration caps, consensus voting, self-review, and features that sound too convenient.
- Tie-breakers: root cause at the right layer, proportionality, preserve information, isolate context, scope correctly, honor the human.
- 2 minutes per item; never leave blanks; change answers only for a concrete misread.
:::

```quiz
[
  {"q": "Your agent escalates simple cases and handles policy-exception cases alone. The question asks for the 'most proportionate first step'. Which answer pattern is most likely correct?", "options": ["Train a classifier on six months of labeled tickets to predict escalation", "Add explicit escalation criteria with few-shot examples of escalate-versus-resolve decisions", "Route to humans whenever the model's self-rated confidence drops below 7/10", "Add a PreToolUse hook that blocks any resolution not approved by a human"], "answer": 1, "explain": "Escalation calibration is a judgment problem, and 'first step' rewards the lowest-effort root-cause fix: explicit criteria with examples. A classifier is over-engineered, self-reported confidence is poorly calibrated, and blocking all resolutions destroys first-contact resolution."},
  {"q": "Which situation calls for programmatic enforcement rather than better prompting?", "options": ["The agent sometimes picks lookup_order when get_customer was the right tool", "Review comments vary in structure and field order from one run to the next", "No account change may precede identity verification", "The agent's tone feels too formal and wordy for a live chat channel"], "answer": 2, "explain": "Ordering rules with security or financial consequences need deterministic guarantees, such as a prerequisite gate or hook. Tool selection, formatting and tone are judgment and format problems, best fixed with descriptions, criteria and examples."},
  {"q": "A stem shows every subagent completed its assigned task correctly, yet the final report misses whole subtopics. Which distractor pattern should you be most suspicious of?", "options": ["Options that rework how the coordinator splits the topic", "Options that blame a downstream agent's queries or filtering", "Options that add structured error context to subagent results", "Options that keep all communication routed through the coordinator"], "answer": 1, "explain": "When downstream agents did their assigned work correctly, the defect is in what they were assigned. Blaming downstream components is the classic wrong-layer distractor."},
  {"q": "Which option is most likely a nonexistent-feature distractor on a Claude Code CI item?", "options": ["Running claude -p with --output-format json for findings", "Exporting CLAUDE_HEADLESS=true before invoking claude", "Committing .mcp.json reading the token via ${TOKEN}", "Adding .claude/rules/testing.md scoped with a paths glob"], "answer": 1, "explain": "-p/--print with --output-format json, .mcp.json env expansion, and path-scoped rules are real mechanisms. CLAUDE_HEADLESS is not a documented Claude Code setting."},
  {"q": "With 20 minutes left you have 6 unanswered items and 4 flagged. Best use of the time?", "options": ["Revisit the 4 flagged items first, since they're half-solved", "Answer all 6 blank items first, then return to the 4 flagged ones", "Leave the 6 blank so that wrong guesses cannot pull your scaled score down", "Re-read all four scenario frames so the remaining answers rest on full context"], "answer": 1, "explain": "Blank items score zero and no wrong-answer penalty is stated, so get an answer on every item first. Then use the remaining time on flagged items."}
]
```

```flashcards
[
  {"front": "Qualifier 'first step' rewards…", "back": "The proportionate, low-effort fix that targets the root cause, e.g. better tool descriptions or explicit criteria, before new infrastructure"},
  {"front": "Guarantee problem vs judgment problem", "back": "Guarantee (ordering, thresholds, money, identity) → hooks/prerequisite gates. Judgment (selection, escalation calibration, format) → explicit criteria + few-shot"},
  {"front": "Why 'bigger context window' is usually wrong", "back": "It doesn't fix attention dilution or lost-in-the-middle; structural splitting, isolation or trimming does"},
  {"front": "Two unreliable escalation proxies", "back": "Sentiment, and uncalibrated self-reported confidence"},
  {"front": "Two error-handling anti-patterns", "back": "Silently returning empty results as success, and terminating the whole workflow on one failure (plus generic error messages)"},
  {"front": "Correct agent loop termination", "back": "Continue on stop_reason 'tool_use', stop on 'end_turn'; iteration caps are only a safety net"},
  {"front": "Why consensus voting across review passes is a trap", "back": "It suppresses real bugs that are caught only intermittently"},
  {"front": "CCAR-F time budget", "back": "120 min / 60 items = 2 min each; first pass ~85 min, review ~25, final sweep ~10"}
]
```
