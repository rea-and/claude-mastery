---
id: prompt-core-principles
title: "Core prompting principles"
minutes: 30
level: beginner
certs: ["CCAO-F:prompting", "CCAO-F:troubleshooting", "CCDV-F:prompt-context", "CCAR-F:4.1", "CCAR-P:solution-design"]
summary: "Write prompts that current Claude models follow precisely: clear and direct, with context and motivation, explicit success criteria, positive instructions at normal volume, and a disciplined loop for iterating against test cases."
---

Most prompt failures aren't clever-technique failures. They are communication failures: the model wasn't told what success looks like, why a constraint exists, or who the output is for. Current Claude models follow instructions closely and literally, which makes them easy to steer when you are precise and easy to mis-steer when you aren't. This lesson covers the principles everything else in this module builds on, using Anthropic's current prompting guidance for the 4.6-and-later generation through Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5.

:::note Before you prompt-engineer
Anthropic's prompt engineering overview assumes three things: (1) a clear definition of success criteria, (2) a way to test against them empirically, and (3) a first-draft prompt. Without the first two you can't tell whether a change helped. Also, not every problem is a prompt problem: latency and cost are often better solved by choosing a different model or effort level ([model family](lesson:llm-claude-models), [thinking and effort](lesson:llm-thinking-effort)).
:::

## The mental model: a brilliant new employee

Anthropic's framing: **think of Claude as a brilliant but new employee who lacks context on your norms and workflows.** They are highly capable, but they:

- don't know your company, users, codebase conventions or quality bar
- don't know *why* you want something, so they can't make good judgment calls at the edges
- will do exactly what you ask, so ambiguity gets resolved by their defaults, not your intent

**The colleague test:** show your prompt to a colleague with minimal context on the task and ask them to follow it. If they would be confused or would need to ask questions, Claude will be too, except that Claude usually won't ask; it will guess.

```text title="Vague (what most first drafts look like)"
Summarize this incident report.
```

```text title="Clear and direct"
Summarize this incident report for the weekly engineering leadership review.

Audience: VPs who were not involved; they read ~15 of these per week and skim.
Goal: let them decide in under a minute whether this needs their attention.

Include, in this order:
1. One-sentence impact statement (who was affected, how long, how badly).
2. Root cause in plain language (no internal service names without a gloss).
3. Whether the follow-up actions are owned and dated. Name any that are not.

Keep it under 150 words. If the report doesn't state the customer impact, say
"Impact not stated" rather than estimating it.
```

The second prompt names the audience, the purpose, the decision the output supports, the content and order, and what to do when information is missing.

## Be clear and direct, and ask for what you actually want

Current models are trained for precise instruction following. Two consequences:

**1. They do what you say, not what you meant.** Anthropic's own example: "Can you suggest some changes to improve this function?" may produce *suggestions*, not edits, even when you wanted edits. Say "Change this function to improve its performance."

**2. If you want more than the minimum, ask for it explicitly.** Earlier models sometimes over-delivered unprompted. Current models scope to the request:

```text
Less effective:  Create an analytics dashboard.
More effective:  Create an analytics dashboard. Include as many relevant features and
                 interactions as possible. Go beyond the basics to create a fully-featured
                 implementation.
```

Be specific about **output format and constraints**. Use numbered steps **only when order or completeness actually matters** (a deployment checklist, a regulated procedure). For judgment tasks, describe the goal and let the model plan.

## Give context and motivation: explain the why

Instructions with reasons generalise. Instructions without them get applied rigidly or inconsistently.

```text
Less effective:  NEVER use ellipses.

More effective:  Your response will be read aloud by a text-to-speech engine, so never use
                 ellipses, since the text-to-speech engine will not know how to pronounce them.
```

With the reason, Claude also avoids *other* things a TTS engine would stumble on (stray symbols, markdown tables, URLs read character by character) without a rule for each. Anthropic: "Claude can generalize from the explanation."

Useful context to include:

| Context | Example |
|---|---|
| Audience | "Readers are on-call SREs at 3 a.m. on a phone." |
| Purpose and downstream use | "This JSON is parsed by a billing job; a missing field halts invoicing." |
| Quality bar | "This goes to a regulator. Precision beats completeness." |
| Environment facts | "Python 3.12, no network access, pandas available." |
| What the user already knows or tried | "We already ruled out DNS; the issue persists with IPs." |
| Why a constraint exists | "Don't modify `migrations/`: they're applied in production and immutable." |

## Replace vague instructions with explicit success criteria

Vague quality words ("be thorough", "be accurate", "be conservative", "only report important issues") give the model nothing to act on. It already tries to be accurate. Define the criteria that separate a good output from a bad one.

This is a tested principle for code review and classification. A classic case from the Architect certification material:

```text title="Vague criterion - produces noise and misses"
Review the code comments and check that they are accurate.
Be conservative and only report high-confidence findings.
```

```text title="Explicit categorical criteria"
Review the code comments. Report a comment only when the behavior it claims
contradicts what the code actually does (wrong parameter names, wrong return
behavior, stale description of a branch that no longer exists).

Do not report:
- style, grammar, or tone of comments
- comments that are incomplete but not wrong
- TODOs

For each finding give: file:line, the comment text, what the code actually does,
and a one-line suggested correction.
```

"Be conservative" or "only high-confidence findings" **doesn't** reliably improve precision. Specific categorical criteria (what to report, what to skip) do. For severity, define each level with a concrete example, so that "high" means the same thing every time.

:::exam Explicit criteria over confidence filtering (CCAR-F 4.1)
Questions describe a review or classification system with too many false positives and offer options like "tell the model to be more conservative", "add 'only report high-confidence issues'", "raise the confidence threshold" or "define explicit criteria for which issue categories to report and which to skip". The expected answer is explicit categorical criteria, often with examples per severity. A related tested idea: high false-positive categories erode trust in the accurate ones, so temporarily disabling a noisy category while you fix its prompt is a legitimate move.
:::

## Positive instructions beat negative ones

Tell Claude what to do instead of what not to do. A prohibition names the unwanted behavior and can anchor toward it. It also leaves the desired behavior unspecified.

| Instead of | Try |
|---|---|
| "Do not use markdown in your response." | "Write your response as smoothly flowing prose paragraphs." |
| "Don't be too verbose." | "Keep responses to the length the question needs: one short paragraph for simple questions." |
| "Don't make things up." | "Answer only from the provided documents. If they don't contain the answer, say so." |
| "Never start with 'Certainly!'" | "Begin directly with the answer." |

Negative constraints are fine when they encode a **real boundary**: a business rule, a compliance requirement, a destructive action. Anthropic's audit guidance draws exactly this line. Keep prohibitions that encode observable constraints (refund caps, data rules, actions that need confirmation), ideally with the reason next to them. Rewrite style prohibitions with no provenance as one positive statement.

## Prompting modern models: less shouting, less scripting

Prompts written for older models are often actively harmful on current ones. Anthropic's guidance and prompt-audit material identify several patterns.

### Pressure language over-triggers

Older models needed forcefulness. Current models are highly responsive to the system prompt, so the same text over-applies.

```text
Old:  CRITICAL: You MUST use the search tool when the user asks ANY question!!!
New:  Use the search tool when the question depends on information after June 2026
      or on our internal docs.
```

Anthropic notes that prompts designed to fix *under*-triggering of tools on earlier models now cause *over*-triggering. The fix is to soften the language: "Use this tool when…" instead of "CRITICAL: You MUST use this tool when…". When several instructions are each marked CRITICAL, the markers stop carrying information, and **the prompt's register becomes the output's register**: an anxious prompt produces a cautious, hedging model.

Hedges cut the other way. "Try to include a summary if possible" is now read literally as optional. If it's required, say "Include a summary."

### Over-steering and anti-laziness prompts

Lines like "Be thorough. Do not be lazy. Do not stop early. If in doubt, use [tool]" were written for models that under-delivered. Current models are proactive by default, and these lines cause over-exploration, over-tool-use and wasted tokens. Anthropic's guidance for these cases:

- Replace blanket defaults ("Default to using [tool]") with targeted conditions ("Use [tool] when it would enhance your understanding of the problem").
- Remove over-prompting such as "If in doubt, use [tool]".
- If the model is still too aggressive, **lower effort** rather than adding more prose.

There are model-specific exceptions. Some models have particular tendencies (Fable 5.2 can go quiet during long tool runs; Haiku 5.5 at low effort may stop early in long agent prompts), and Anthropic's per-model prompting pages carry targeted snippets for them. Read the page for the model you deploy. Generic "be thorough" text isn't the fix.

### Over-specification

| Pattern | Problem on current models | Better |
|---|---|---|
| `STEP 1 … STEP 7` scripts for judgment tasks | The model's own plan is usually better; scripts degrade quality | State outcome, constraints and how to verify |
| Long prohibition lists | Anchor toward the failures; flatten priorities | Keep real constraints with reasons; state the rest positively |
| Restating virtues ("be helpful, accurate, clear") | Wasted tokens; trained defaults already | Delete; spend the words on hard judgment calls |
| "You will be graded on…" | Describes the grader, not the requirement | State every requirement directly |
| Identity stub as the only context ("You are a helpful assistant") | Substitutes for audience, product and quality bar | Keep a one-line role if useful, then add real context |

Anthropic's audit framing: **"every token earns its place"**, not "make it short". The highest-value words are context only you know (audience, environment, quality bar, reasons). Generic instructions the model would follow anyway are the lowest-value words.

:::pitfall Copying a prompt written for another model
A prompt tuned for a 2024 model, or for a different vendor, carries that model's workarounds: emphatic caps, "think step by step", assistant prefill, rigid scripts. On current Claude models those patterns cause over-triggering, rigidity, or outright 400 errors (prefill is rejected on 4.6-and-later models). Treat inherited prompts as drafts to audit, not assets to reuse.
:::

## Iterating on prompts

Prompt engineering is empirical. The loop:

```mermaid
flowchart LR
  A["Define success criteria"] --> B["Build test cases: typical, edge, adversarial"]
  B --> C["Draft prompt"]
  C --> D["Run all cases (several samples each)"]
  D --> E["Read failures; classify the cause"]
  E --> F["Change one thing"]
  F --> D
  D --> G{"Meets criteria on held-out cases?"}
  G -- yes --> H["Version and ship; keep the test set as a regression suite"]
```

Practices that separate this from guessing:

1. **Test cases before tweaks.** Twenty realistic inputs, including edge cases and the ones that failed in production, beat any amount of playground poking.
2. **Several samples per case.** Outputs are non-deterministic ([LLMs from first principles](lesson:llm-how-it-works)). Measure pass rates.
3. **Read the failures and name the cause.** Missing context? Ambiguous instruction? Wrong format? A capability limit (an effort or model problem, not a prompt problem)?
4. **Change one variable at a time**, so you know what helped.
5. **Prefer removing text to adding it.** Each added patch line is a special case. Test removals as rigorously as additions.
6. **Hold out cases** you don't look at while tuning, so you don't overfit the prompt to your examples.
7. **Version prompts like code** (git, changelog, linked eval results).

Measurement at scale belongs to the evals module ([success criteria](lesson:evals-success-criteria), [hill-climbing and regression testing](lesson:evals-iteration)). Tools that draft and improve prompts are covered in [prompt chaining and context engineering](lesson:prompt-chaining-context).

## A worked rewrite

```text title="Before: system prompt for an internal support bot"
You are a helpful assistant. You MUST ALWAYS be accurate!!! NEVER make things up.
IMPORTANT: Be concise. Do not use bullet points. Do not mention competitors.
If you don't know, try to say so if possible. Think step by step.
```

```text title="After"
You answer questions from Acme employees about our internal HR and IT policies.
Most people ask from a phone between meetings, so answer the actual question first
in two or three sentences, then add detail only if the policy has conditions they
need to know.

Answer only from the policy documents provided in <policies>. If they don't
cover the question, say that the policies don't address it and point to
hr-help@acme.example; don't fill gaps with general knowledge, because employees
act on these answers.

Write in plain prose. A short list is fine when the policy has discrete steps.

Don't compare Acme benefits with other employers' benefits: we can't verify
other companies' terms and comparisons have caused HR complaints.
```

What changed: a real audience and purpose replaced the identity stub; caps and "!!!" are gone; the hedge became an explicit behavior; the formatting rule became positive and conditional; the competitor rule got its reason; "think step by step" was removed (the model thinks adaptively, controlled by effort).

:::key Key takeaways
- Treat Claude as a brilliant new employee with no context. Pass the colleague test.
- Ask directly for what you want, including ambition ("go beyond the basics") and action ("change", not "suggest").
- Explain the why. Reasons let Claude generalise beyond the literal rule.
- Replace vague quality words with explicit, categorical success criteria. "Be conservative" doesn't improve precision; defined report/skip criteria do.
- State what to do rather than what not to do. Keep prohibitions only for real constraints, with their reasons.
- Current models follow instructions literally. Drop ALL-CAPS pressure, anti-laziness boilerplate and step scripts for judgment tasks, and use effort to control depth.
- Iterate empirically: test cases, several samples, one change at a time, held-out cases, versioned prompts.
:::

```quiz
[
  {"q": "An automated PR reviewer flags many trivial issues and developers have started ignoring it. Which prompt change most directly improves precision?",
   "options": ["Add 'Be conservative and only report findings you are highly confident about'", "Define which issue categories to report and which to skip, with severity examples", "Add 'IMPORTANT: Do NOT report minor issues under any circumstances!!!'", "Ask the model to score each finding 1-10 and only keep scores above 8"],
   "answer": 1,
   "explain": "Explicit categorical criteria give the model something concrete to act on. Confidence-based instructions and uncalibrated self-scores don't reliably improve precision, and emphatic caps cause rigid over-application rather than clarity."},
  {"q": "A team migrating to Claude Opus 5.5 sees its agent call the search tool on nearly every turn. The system prompt says 'CRITICAL: You MUST use search when in doubt.' What is the best first fix?",
   "options": ["Add a counter-rule: 'NEVER search when the question is trivial'", "State plainly when search helps and drop 'when in doubt'", "Set tool_choice to none for all turns after the first one", "Raise effort to max so the model weighs each search more carefully"],
   "answer": 1,
   "explain": "Pressure language written for older, under-triggering models over-triggers on current ones. State the condition at normal volume. A counter-rule stacks contradictions, and higher effort tends to make more tool calls, not fewer."},
  {"q": "Why does 'Your response will be read aloud by a text-to-speech engine, so never use ellipses' outperform 'NEVER use ellipses'?",
   "options": ["Longer instructions always receive proportionally more attention from the model", "The reason lets Claude generalise to other things TTS can't read", "Claude deprioritises instructions written in capital letters", "Mentioning text-to-speech switches the API into an audio mode"],
   "answer": 1,
   "explain": "Context and motivation let the model infer the underlying goal and apply it beyond the literal rule, for example avoiding symbols and tables too."},
  {"q": "A developer asks Claude 'Can you suggest some improvements to this function?' and receives a list of ideas, though they wanted the code changed. What does this illustrate?",
   "options": ["The model was being lazy and needs an anti-laziness instruction", "Precise instruction following: ask for the change directly", "Effort was set too low for the model to apply edits", "The function exceeded what fits in a single output turn"],
   "answer": 1,
   "explain": "Current models honour the literal request. To get edits, say 'Change this function to…'."},
  {"q": "Which iteration practice best guards against a prompt that looks great in testing but fails in production?",
   "options": ["Tune until every test case passes, then ship that version", "Run each case once to keep the iteration loop fast and cheap", "Hold out cases during tuning and score pass rates over samples", "Add one new rule to the prompt for every failure you observe"],
   "answer": 2,
   "explain": "Held-out cases detect overfitting to the tuning set, and multiple samples account for non-determinism. Patch-per-failure accretes special cases that fail unpredictably."}
]
```

```flashcards
[
  {"front": "Anthropic's mental model for Claude in prompting", "back": "A brilliant but new employee who lacks context on your norms and workflows."},
  {"front": "The colleague test", "back": "Show the prompt to a colleague with minimal context. If they'd be confused, Claude will be too."},
  {"front": "Why explain the reason behind an instruction?", "back": "Claude generalises from the explanation and handles cases the literal rule doesn't cover."},
  {"front": "'Be conservative' vs explicit criteria", "back": "Vague confidence instructions don't reliably raise precision. Categorical report/skip criteria with examples do."},
  {"front": "Positive vs negative instructions", "back": "Say what to do ('write flowing prose') rather than what not to do ('no markdown'). Keep prohibitions for real constraints, with reasons."},
  {"front": "Effect of 'CRITICAL: You MUST…' on current models", "back": "Over-triggering and rigid behavior. Use normal phrasing: 'Use X when…'."},
  {"front": "Hedges like 'try to… if possible' on current models", "back": "Read literally as optional. If it's required, state it plainly."},
  {"front": "Prompt iteration loop", "back": "Success criteria, then test cases, then draft, run with several samples, classify failures, change one thing, check held-out cases, version."},
  {"front": "Getting ambitious output from current models", "back": "Ask explicitly, e.g. 'Include as many relevant features as possible. Go beyond the basics.'"}
]
```
