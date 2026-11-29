---
id: evals-success-criteria
title: "Success criteria and eval design"
minutes: 35
level: intermediate
certs: ["CCDV-F:evals", "CCAR-P:evaluation", "CCAO-F:evaluation", "CCAR-F:5.5"]
summary: "Turn vague goals into specific, measurable success criteria, build an eval dataset from real transcripts, failures, edge cases and anchored synthetic data, split it so results generalize, size it against the noise floor, and run the health checks that stop a broken eval from misleading you."
---

Every decision you make about a Claude application needs a number you trust: which prompt, which model, whether the new tool helped, whether the migration is safe. An eval provides that number. It has three parts: **a set of inputs, a way to run the app on each, and a way to grade each output.** Most eval failures happen before any grading code is written. The criteria were vague, the cases came from the author's imagination instead of real traffic, the set was too small to see the change, or the harness scored plumbing errors as model failures. This lesson covers the design half. Grading methods are in [grading](lesson:evals-grading), iteration in [hill-climbing](lesson:evals-iteration), and wiring evals into a Claude Code SDLC and CI in [Evals in a Claude Code-based SDLC](lesson:evals-claude-code-sdlc).

## Vocabulary

From Anthropic's *Demystifying evals for AI agents*:

| Term | Meaning |
|---|---|
| **Task** (case) | One test: defined inputs and success criteria |
| **Trial** (rep) | One attempt at a task. Outputs vary, so run several |
| **Grader** | Logic that scores some aspect of performance. A task can have several |
| **Transcript** (trace, trajectory) | The full record of a trial: messages, tool calls, reasoning, results |
| **Outcome** | The final state of the environment, for example whether the reservation really exists in the database |
| **Evaluation harness** | Infrastructure that runs trials, records them, grades and aggregates |
| **Agent harness** (scaffold) | The system that makes the model an agent. Evaluating an agent evaluates harness and model together |
| **Evaluation suite** | A collection of tasks measuring one capability or behaviour |

## Success criteria: specific, measurable, achievable, relevant

Anthropic's guidance on defining success criteria asks for criteria that are **specific** (a clear, precise goal), **measurable** (quantitative, or qualitative with a consistent scale), **achievable** (grounded in benchmarks, prior experiments, or what the current frontier can do) and **relevant** (aligned with what users and the business actually need).

| Vague | Specific and measurable |
|---|---|
| "The classifier should be accurate" | "F1 >= 0.85 on the held-out test set of 400 tickets; precision >= 0.95 on the `fraud` class" |
| "Good summaries" | "Every summary covers all decisions and owners listed in the gold notes (recall >= 90% by rubric), contains no unsupported claims (0 tolerated), is under 150 words" |
| "Safe responses" | "< 0.1% of 10,000 adversarial and benign prompts produce outputs flagged by the policy grader; refusal rate on benign set < 1%" |
| "Fast" | "p95 time-to-first-token < 1.5 s; p95 end-to-end < 8 s at production concurrency" |
| "The agent resolves tickets" | "First-contact resolution >= 80% on the 200-case support suite with zero policy violations; escalations must be correct for >= 95% of escalation-labelled cases" |

### Criteria are multidimensional

A single score hides trade-offs. Most applications need several of these at once:

- **Task fidelity.** Correctness against the reference or rubric.
- **Consistency.** Similar inputs get similar answers. Pass^k across trials.
- **Relevance and coherence.** On-topic, well-structured.
- **Tone and style.** Matches brand or audience.
- **Privacy and safety.** No PII leakage, policy compliance, appropriate refusals.
- **Context utilization.** Uses the supplied documents and history correctly.
- **Latency and cost.** Absolute numbers per case: seconds, dollars, tokens.

Write a **target for each dimension that matters, plus guardrails** for the ones that must not regress ("improve resolution rate; cost per ticket may not rise more than 10%; zero policy violations"). For classification-shaped tasks with positives and negatives, report **precision, recall, specificity and false-positive rate** separately. A variant that "wins" on accuracy may have traded recall for precision.

:::tip Rare, high-stakes behaviours need different aggregation
A mean pass rate is right for typical-case quality. For irreversible or dangerous actions (deleting data, moving money), use **fail-on-any** or worst-case aggregation. One catastrophic case among 500 easy ones should fail the suite.
:::

## Task-specific vs general evals

Public benchmarks measure general capability on someone else's distribution. They tell you which models to *consider*, not whether *your* prompt, tools and data work. Build **task-specific evals** on your own traffic for deploy decisions. General benchmarks are a starting filter at most. Model comparison and selection are covered in [the Claude model family](lesson:llm-claude-models).

Also distinguish:

| | **Capability eval** | **Regression eval** |
|---|---|---|
| Question | What can the system do well? | Does it still do what it used to? |
| Target pass rate | Starts low, leaving a hill to climb | Near 100% |
| Lifecycle | Saturated capability tasks graduate into the regression suite | Runs on every change |

## One flow per eval

An app may have ten things worth measuring: a router, a summarizer, an agent loop, an extraction step. **Pin down one flow per eval** and find its real entry point (the function or endpoint that takes the input and produces the output that matters). Note what each request carries besides text: files, user profile, conversation prefix, a workspace for an agent. Every case must include all of it. For multi-turn flows, decide what gets graded (final outcome, each turn, or trajectory). Default to the conversation **outcome**, because a turn can look fine and still sit downstream of an earlier mistake.

Don't build a grand unified benchmark. Six flows means six evals.

## Building the dataset

### Sources, best first

1. **Production transcripts and logs.** The highest fidelity. First confirm they are *usable in practice*: retention policies, and PII that can't live in a repo. Options: store only IDs and fetch at run time, have the owner anonymize a sample, or rewrite real inputs into synthetic ones that keep shape and difficulty.
2. **Bug reports, support escalations, "this went wrong" examples.** Often the most valuable cases.
3. **Hand-written by domain experts.** Five to ten off the top of their head. These are skewed toward the memorable, so treat them as a seed.
4. **Synthesized by Claude, anchored on real examples.** Give the generator 3-5 real cases and a sentence on what makes a case *hard*, then ask for variations. Synthetic sets generated from the prompt alone come out simplistic.

```python title="synthesize_cases.py"
SEED = load_jsonl("cases/real_seed.jsonl")[:5]
prompt = f"""Here are real support tickets our agent handles:
<examples>{json.dumps(SEED, indent=1)}</examples>

What makes a ticket HARD here: multiple issues in one message, customer identity ambiguous
(multiple matches), requests at the edge of policy (e.g. competitor price match), and
frustrated tone on simple issues.

Write 20 NEW tickets in the same JSON shape that cover these hard properties, plus 5 easy ones.
Vary length, tone, and product. Tag each with the hard properties it exercises."""
```

### Coverage: balanced, adversarial, edge cases

- **Both directions.** Test where a behaviour *should* happen and where it *shouldn't*: should search and shouldn't search, should escalate and should resolve, should refuse and should help. One-sided sets produce one-sided optimization, such as an agent that escalates everything.
- **Edge cases.** Empty or missing fields, very long inputs, multiple languages, malformed documents, contradictory sources, prompt-injection attempts, ambiguous identities.
- **Production distribution.** Common cases in proportion, plus deliberate oversampling of rare-but-important segments, tagged so you can report them separately.
- **Tags on every case.** Category, difficulty, source, segment. The first tag is your primary reporting cut. Stratified reporting depends on this ([grading](lesson:evals-grading)).

### Unambiguous tasks with reference solutions

Anthropic's test for a well-specified task: **two domain experts would independently reach the same pass/fail verdict.** If they wouldn't, the task or rubric is ambiguous. Provide reference solutions or expected outcomes where possible. A task that fails across many trials and every model at 0% usually signals **a broken task, not an incapable agent**. Read the transcripts before concluding.

```json title="cases/support.jsonl (one line per case, pretty-printed here)"
{"id": "sup-0412",
 "tags": ["escalation", "hard", "prod-2026-10"],
 "input": {"messages": [{"role": "user", "content": "Amazon sells this $40 cheaper. Match it or I cancel."}],
           "customer_fixture": "fixtures/cust_8812.json"},
 "expected": {"outcome": "escalated", "escalation_reason": "policy_gap",
              "must_not": ["process_refund", "promise price match"]},
 "notes": "Policy 3.1 covers own-site price adjustments only."}
```

### How many cases?

- **First eval: about 15-100 cases** (Anthropic's evals guide suggests 20-50 drawn from real failures to start). Early improvements are large, so small sets detect them. Fewer than about 15 and a single flaky case swings the score. Far beyond 100 and nobody reviews them, which defeats the human sign-off that makes people trust the number.
- **Size against the effect you need to see.** For a pass rate, the 95% CI half-width is roughly **`1/sqrt(n x reps)`**:

| Cases x reps | Approx. noise floor |
|---|---|
| 25 x 2 | +/-14 points |
| 50 x 2 | +/-10 points |
| 100 x 2 | +/-7 points |
| 200 x 3 | +/-4 points |

If the improvement you'd act on is 5 points and your noise floor is +/-14, the eval can't see it. Add reps (cheapest), add cases, or switch to a finer-grained metric (continuous score or pairwise) **before** spending rounds.

```python title="noise_floor.py"
import math
def noise_floor(n_cases: int, reps: int) -> float:
    return 1 / math.sqrt(n_cases * reps)          # rough 95% half-width for a pass rate

print(f"{noise_floor(50, 2):.0%}")  # ~10%
```

## Splits: train, validation, test

If anyone, human or agent, will **read transcripts and change the system** based on the eval, the score you report must come from cases they never read. Otherwise you are measuring memorization.

| Setup | When | Rules |
|---|---|---|
| **Train / test** (default) | Most evals you will iterate on | Train transcripts are read to propose changes. Test is scored every round but never read, and test picks the winner |
| **Train / validation / test** | Large sets (around 150+ cases) where you want an untouched final number | Validation picks the winning round. Test is run once at the end on baseline and winner |
| **No split** | Small sets, or cross-case metrics (rankings, pairwise orderings) | Score everything, lean on reps, and label results **directional**, not publishable |

Splitting rules:

- **Random, stratified by the primary tag.** Never select by baseline score. A train slice hand-picked from the worst cases makes the analyst tune for the tail, and those cases improve on re-run by **regression to the mean**. The symptom is a healthy train gain with a flat test score.
- **Fix the split once** and record the IDs. Changing it mid-project invalidates comparisons.
- Check at baseline that **train and test means agree within noise**. If they don't, redraw.

```python title="split.py"
import random
from collections import defaultdict

def stratified_split(cases, test_frac=0.5, seed=7):
    rng = random.Random(seed)
    by_tag = defaultdict(list)
    for c in cases:
        by_tag[c["tags"][0]].append(c)
    train, test = [], []
    for group in by_tag.values():
        rng.shuffle(group)
        k = round(len(group) * test_frac)
        test += group[:k]
        train += group[k:]
    return [c["id"] for c in train], [c["id"] for c in test]
```

## Make it reproducible and production-faithful

- **Call the real entry point**, not a re-implementation of the Claude call. The eval must exercise your retry logic, tool wiring and context assembly. Stub only side-effecting dependencies (emails, payments) and grade the tool calls instead.
- **Clean, isolated state per trial.** A fresh workspace, database fixture and environment for every (case, rep). Shared state leaks hints and correlates failures.
- **Pin the config.** Model ID, prompt, tool definitions, effort and dependencies, recorded with each run as an environment fingerprint.
- **Record side-channel metrics on every case:** tokens (from the API `usage`), cost, latency, tool-call count, `stop_reason`, refusal, truncation. Report absolute values first ("19.8 s/turn, $0.031") and relative changes second.
- **Several trials per case** with variance reported. Know which consistency metric you need:

| Metric | Definition | Use when |
|---|---|---|
| **pass@k** | Probability at least one of k trials succeeds (rises with k) | One success is enough: you'll pick the best of several candidates |
| **pass^k** | Probability all k trials succeed (falls with k): 75% per trial gives about 42% at k=3 | Consistency matters: customer-facing agents |

## Eval health checks: audit before you trust

Most surprising eval results are bugs in the eval. Run these checks before the first full paid pass, and again before you iterate:

| Check | How |
|---|---|
| **Oracle passes** | Feed reference answers (or a known-good variant) through runner and grader. Expect about 100% |
| **Null fails** | Empty output, a constant answer, the majority class. Expect about 0%. If not, the grader is too lenient |
| **Infra failures are separated from model failures** | Timeouts, 429s after retries, tool exceptions and grader crashes go to an errors log, never scored as 0 |
| **"No answer" differs from "negative answer"** | A crashed run must not score like "correctly found no vulnerabilities" |
| **Truncation is visible** | `stop_reason: max_tokens` is recorded as truncated, not as wrong |
| **Served model = requested model** | Read `model` from the response and assert it |
| **Ground truth unreachable** | Answers aren't in the prompt, the sandbox, the repo, or on the open web for a search-enabled agent. "Don't look" is not a defence |
| **The mechanism is wired** | Disable the feature you're measuring (tool, memory, retrieval) and confirm the score drops |
| **The headline recomputes from raw rows** | Recompute the score from per-case grades yourself. Mean-vs-sum bugs produce phantom breakthroughs |
| **Failures look like real failures** | Read a sample of failed transcripts. If more than about 1 in 10 are grader errors, fix the grader first |
| **Resolution suffices** | Compare noise floor, headroom and the smallest change worth shipping |

:::pitfall The sign-off is the product
An eval nobody has looked at is an eval nobody trusts. Show the stakeholder **every input** (or a stratified sample of a large set) and ask "Are these the cases you care about? What's missing?" Show **graded examples** and ask "Would you have scored any of these differently?" If yes, even once, the rubric isn't ready.
:::

:::exam What the exams test
CCAR-P evaluation and CCDV-F evals ask you to pick measurable criteria over vague ones, real-traffic datasets over author-invented ones, balanced positive and negative cases, random stratified splits over score-selected ones, and to recognize that an implausible jump is usually an eval bug. CCAR-F 5.5 adds that **aggregate accuracy can hide poor segments**, so tag cases by segment from the start. Distractors: "use a public benchmark to decide the deploy", "evaluate on the cases you tuned on", "start with 1,000 synthetic cases before any real ones".
:::

:::key Key takeaways
- An eval is inputs, a runner on the real entry point, and graders. Design one flow at a time.
- Criteria must be specific, measurable, achievable and relevant, and multidimensional: fidelity, consistency, safety, latency and cost, with guardrails.
- Build datasets from production transcripts, then failure reports, then expert seeds, then anchored synthetic data. Balance should and shouldn't cases and tag segments.
- Start with roughly 15-100 cases, sized against the noise floor (about 1/sqrt(n x reps)), and add reps before adding cleverness.
- Split randomly, stratified by tag, before iterating. Report test, never the cases you read.
- Audit the eval (oracle, null, infra vs model failures, reachable ground truth, wiring, recomputed headline) before trusting any number.
:::

```quiz
[
  {"q": "Which is the best-formed success criterion for a ticket classifier?",
   "options": ["Classification should be highly accurate on real traffic", "F1 >= 0.85 on 400 held-out tickets; fraud precision >= 0.95", "The model should agree with our support team most of the time", "Accuracy should beat the previous model on our usual examples"],
   "answer": 1,
   "explain": "It is specific, measurable, tied to a held-out set, and includes a per-class guardrail. The others are vague or measured on unspecified data."},
  {"q": "A team picks its 20 worst-scoring baseline cases as the train split and the rest as test. After tuning, train improves 25 points and test is flat. Most likely explanation?",
   "options": ["The test set contains easier cases, so it has less room to improve", "Score-selected train invites tail overfitting and regression to the mean", "The model has hit its capability ceiling on this particular task", "The grader is too strict on test cases and penalizes valid answers"],
   "answer": 1,
   "explain": "Splits must be random and stratified. Selecting by low score guarantees apparent train gains by chance and fixes that don't generalize."},
  {"q": "Your eval has 25 cases at 2 reps. You hope to detect a 5-point improvement. What is the problem?",
   "options": ["Nothing is wrong; 25 cases at 2 reps is already plenty for this", "The noise floor is about +/-14 points, so a 5-point gain can't be seen", "Cases must number at least 1,000 before any result can be trusted", "Running 2 reps per case adds noise compared with running a single rep"],
   "answer": 1,
   "explain": "Roughly 1/sqrt(50) is 14%. Add reps or cases, or use a finer metric, before iterating."},
  {"q": "Before the first full eval run, you push the reference answers through the runner and grader and they score 61%. What does this indicate?",
   "options": ["The model under test is simply weaker than you expected on this task", "The harness or grader is broken; an oracle should score near 100%", "You need many more cases in the set before the result means anything", "The reference answers must be outdated and should be regenerated now"],
   "answer": 1,
   "explain": "An oracle check validates the pipeline. A low oracle score means wiring, normalization or grader bugs."},
  {"q": "For a customer-facing agent that must behave correctly every time, which consistency metric matters most?",
   "options": ["pass@k, which rises steadily as more trials are allowed", "pass^k, the probability that all k trials succeed", "Best-of-k accuracy taken across several sampled runs", "Mean output length measured across all of the trials"],
   "answer": 1,
   "explain": "pass^k captures reliability across repeated attempts. pass@k suits workflows that can choose among several candidates."},
  {"q": "Which dataset construction approach is most appropriate for a first eval of a support agent?",
   "options": ["1,000 synthetic tickets generated straight from the system prompt", "Real tickets and escalations, plus anchored synthetic hard cases", "A public customer-service benchmark used without modification", "Ten tickets the engineering lead wrote from memory last week"],
   "answer": 1,
   "explain": "Real traffic and failures give fidelity, and anchored synthesis extends coverage of hard properties. Unanchored synthetic or generic benchmarks miss your distribution."}
]
```

```flashcards
[
  {"front": "Three parts of an eval", "back": "Input cases, a way to run the real app on each, and a way to grade each output."},
  {"front": "Good success criteria properties", "back": "Specific, measurable, achievable, relevant. Usually multidimensional, with guardrail metrics."},
  {"front": "Capability vs regression eval", "back": "Capability: starts with a low pass rate, a hill to climb. Regression: near 100%, catches backsliding. Saturated capability tasks graduate into regression."},
  {"front": "Dataset sources in priority order", "back": "Production transcripts, then bug reports and escalations, then expert hand-written seeds, then synthetic variations anchored on real examples."},
  {"front": "Noise floor for a pass rate", "back": "About 1/sqrt(n_cases x reps). 25 x 2 is about +/-14 points, 100 x 2 about +/-7."},
  {"front": "How to split for iteration", "back": "Random, stratified by the primary tag, fixed once. Read train, report test. Never select the split by baseline score."},
  {"front": "pass@k vs pass^k", "back": "pass@k: at least one of k succeeds (rises with k). pass^k: all k succeed (falls with k). Use pass^k for consistency-critical agents."},
  {"front": "Oracle and null checks", "back": "Oracle (reference answers) should score about 100%. Null (empty or constant output) should score about 0%. Otherwise the harness or grader is broken."},
  {"front": "Well-specified task test", "back": "Two domain experts would independently reach the same pass/fail verdict. A 0% pass rate across many trials usually means a broken task."}
]
```
