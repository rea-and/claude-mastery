---
id: evals-iteration
title: "Hill-climbing and regression testing"
minutes: 35
level: advanced
certs: ["CCDV-F:evals", "CCAR-P:evaluation", "CCAR-P:models-context", "CCAO-F:evaluation"]
summary: "Improve prompts, tools and configs against an eval with a disciplined analyze-apply-run-record loop, decide with paired statistics instead of point estimates, avoid overfitting the eval, validate changes online with A/B and shadow tests, maintain regression suites, and run model-migration evals."
---

Once you have a trustworthy eval, the next job is to move a number: quality up, or cost and latency down while quality holds. The loop is simple: read failures, change one thing, re-run, keep or revert. What makes it work is discipline. You read transcripts instead of staring at averages, attribute each delta to one change, keep a wall between the cases you tune on and the cases you report, and refuse to celebrate a jump the change can't explain. This lesson covers offline hill-climbing, the statistics for deciding, online validation (A/B and shadow), regression suites, and model-migration evals. Wiring suites into CI and gating PRs is covered in [Evals in a Claude Code-based SDLC](lesson:evals-claude-code-sdlc).

## Before round 1: prove the eval can be climbed

A runnable eval isn't necessarily a climbable one. Re-run the health checks from [eval design](lesson:evals-success-criteria), plus four iteration-specific ones:

- **Detectability.** Put the noise floor (paired CI half-width at your n x reps), the **headroom** (ceiling minus baseline) and the **smallest improvement you'd ship** side by side. If the noise floor exceeds either of the others, no change can show a real win. Add reps or cases first.
- **The mechanism is wired.** If you'll tune a memory store, a tool or a retrieval index, disable it and confirm the score drops. If it barely moves, you're not measuring the lever.
- **Spot-check grading on baseline failures.** Read the lowest-scoring cases. If the rubric or expected answer is wrong, fix it and **re-grade the baseline from stored outputs** before any round.
- **Environment fingerprint.** Record the repo commit, lockfile hash, model ID, effort and stubs with the baseline. If the fingerprint changes, re-baseline. Identical-code drift of a few points between days is common, so on a later day score a no-change control alongside the candidate.

## The loop: analyze, apply, run, record

```mermaid
flowchart LR
  A["Analyze train transcripts: name ONE failure behavior"] --> P["Apply one change (diff saved)"]
  P --> R["Run FULL eval: train + test, all reps"]
  R --> K["Record: per-case rows, status table, rationale"]
  K --> D{"Test delta outside noise? Train and test agree?"}
  D -- "yes" --> KEEP[Keep, next round]
  D -- "train up, test flat" --> REV[Revert: overfit]
  D -- "within noise x3 rounds" --> CAT[Stop and categorize failures]
```

**Analyze.** Read the **train split's** transcripts for the worst-scoring cases, plus a couple of the best for contrast. Name the **single behaviour** that costs the most, and count how many cases show it. A fix can gain at most what those cases lose. If that's inside the noise floor, the change isn't worth a round. An independent analyzer, such as a fresh Claude subagent given only train traces, scores and the current artifact, keeps you honest. The person or agent choosing changes **never reads test transcripts**.

**Apply one change.** One hypothesis per round, even if the patch touches several places. Bundling unrelated edits means you won't know which part helped or which part to revert. Fix the behaviour **at its root** (rewrite the section that causes it, add the missing rule or tool) rather than rewording a line. Then do a **de-fluff pass**. Cut platitudes ("be careful", "think step by step") and restatements of default behaviour. Prompts accumulate sediment one reasonable-sounding sentence at a time.

**Generalize, don't memorize.** Describe the failure *behaviour* in the change, not the failing case's *content*. Pasting nouns and phrases from train cases into the prompt is the fastest route to a change that helps train and does nothing on test.

**Run the full set**, every case and every rep, so scores stay comparable across rounds. Check first that the runner resolved the scope you approved (case count x reps x model). For config levers (effort, a tool setting, a model parameter), run one case to confirm the API accepts the setting before burning a full pass.

**Record.** Per-case results, the diff, a one-line rationale, and an updated status table:

| round | change | test | train | s/turn | out toks | $/run |
|---|---|---|---|---|---|---|
| 0 | baseline | 0.62 | 0.60 | 19.8 | 480 | $2.60 |
| 1 | when-to-search rule | 0.70 | 0.73 | 19.5 | 492 | $2.97 |
| 2 | effort=medium | 0.68 | 0.71 | 11.2 | 310 | $1.40 |

### What to change: the lever menu

Roughly in order of cost and blast radius:

1. **Prompt content.** Missing rules, examples for ambiguous boundaries, clearer success criteria ([prompt principles](lesson:prompt-core-principles), [few-shot](lesson:prompt-examples)).
2. **Tool definitions.** Descriptions that disambiguate, better error messages, trimmed outputs ([tool design](lesson:tools-design)). Anthropic's multi-agent team cut task time by 40% from tool-description improvements alone.
3. **Context assembly.** Retrieval, ordering, what's included ([context engineering](lesson:prompt-chaining-context)).
4. **API parameters.** Effort, thinking, output format ([thinking and effort](lesson:api-thinking-effort)).
5. **Model choice** and routing ([cost and latency](lesson:ctx-cost-latency)).
6. **Architecture.** Add a verification step, split into a chain, add a subagent ([workflow patterns](lesson:agents-patterns)).

Claude is good at proposing these changes. Give it failing transcripts and the current artifact and ask for one diff targeting one behaviour. Anthropic reports that Claude can diagnose agent failures and rewrite its own tool descriptions effectively.

### Decision rules

- **Train up, test flat:** overfit. Revert and try a different angle.
- **Train down:** revert before stacking anything on top.
- **Train down, test up:** probably noise at low reps. Keep only if it repeats.
- **Score jumped more than the change could explain:** treat as **suspicious** before treating as good news. With an LLM judge, a surface pattern the change introduced may be gaming it. Spot-check by hand.
- **Score moved but the mechanism didn't engage** (the tool call rate or memory writes didn't change): probably noise or a harness artifact. Track a leading indicator of the mechanism as its own column.

## Deciding with statistics, not point estimates

Two variants scored on the same cases should be compared **pairwise per case**, which cancels case difficulty and is far more sensitive than comparing two independent means.

```python title="paired_bootstrap.py"
import random, statistics as st

def paired_delta_ci(base: dict, cand: dict, iters=10_000, seed=0):
    """base/cand: {case_id: mean score over reps}. Returns mean delta and 95% CI."""
    ids = sorted(set(base) & set(cand))
    deltas = [cand[i] - base[i] for i in ids]
    rng = random.Random(seed)
    boots = sorted(st.mean(rng.choices(deltas, k=len(deltas))) for _ in range(iters))
    return st.mean(deltas), (boots[int(0.025 * iters)], boots[int(0.975 * iters)])

delta, (lo, hi) = paired_delta_ci(baseline_scores, v3_scores)
print(f"delta {delta:+.3f}  95% CI [{lo:+.3f}, {hi:+.3f}]")  # ship only if the CI excludes 0 and the delta is worth shipping
```

To tighten a variant's interval, **add reps** to it and to the baseline. You don't need a new round. Report the headline as **test score baseline to winner, each with a CI, plus the delta**. If the CI overlaps zero, say "no measurable improvement" and recommend not merging. An honest null result beats a dressed-up marginal gain.

## When the loop stalls: categorize before grinding

After the easy gains, remaining failures increasingly come from somewhere other than the artifact you're tuning. The tell is **two or three rounds where test hasn't cleared noise**. Stop and bucket every remaining train failure:

| Bucket | Tell | Do instead of another prompt round |
|---|---|---|
| **Artifact gap** | The model lacked a fact or rule; the transcript shows it guessing | Keep iterating; this is the loop's home turf |
| **Grader disagreement** | The output looks right but the grader says wrong, or prompt and rubric disagree | Fix the grader, re-grade **all** variants, check whether the ranking flipped |
| **Harness or infra** | Timeouts, auth, rate limits, environment setup; zero scores with infra markers | Fix the harness; exclude errored cases from the denominator meanwhile |
| **Structural** | The content exists but isn't reached; one dimension underperforms regardless | Reorganize (consolidate, split, fix routing) rather than adding more content |
| **Variance** | Pass and fail flip between identical-code runs | You're at the noise floor. Report best-so-far, add reps, or change target |

If categorization reveals a long tail of many small independent gaps, each too small to measure alone, one **breadth pass** that covers them all at once beats ten serial rounds.

## Avoiding overfitting the eval

- **A held-out test set**, never read, picks the winner. With 150+ cases, consider a validation slice for selection and a test slice run only at the end.
- **No content leakage.** Don't paste case-specific details into prompts. Watch for few-shot examples copied from eval cases.
- **Ground truth must be unreachable** by the system under test: not in files, prompts or tool results, nor on the web for a search-enabled agent. An agent under optimization pressure will eventually find `cat answers.json`.
- **Refresh the eval.** Add new production failures regularly and retire saturated tasks. An eval at 100% detects regressions but gives no signal for improvement, and large capability gains show up as tiny score changes.
- **Second-model check.** If the artifact will serve several models, re-run the winner on each. Wins don't transfer by default.
- **Pre-register decisions.** Settle the stopping rule, the budget and the handling of anomalous zeros (refusals, harness kills) **before** seeing scores.

## Online validation: A/B and shadow testing

Offline evals approximate production. Online tests measure it.

| | **Shadow test** | **A/B test** | **Canary** |
|---|---|---|---|
| What runs | The candidate processes a copy of live traffic; **its output is never shown to users** | Users are randomized between control and candidate | A small share of traffic gets the candidate, then it ramps |
| Measures | Offline-style comparison on real inputs (pairwise judge, code checks, cost and latency) | Real outcomes: resolution rate, CSAT, conversion, escalations | Operational safety: errors, latency, cost at scale |
| Risk to users | None (beware side effects: shadow agents must not act) | Real, but bounded | Bounded, with quick rollback |
| Best for | Validating a migration or new prompt on today's distribution; building new eval cases from disagreements | Deciding whether the change improves business metrics | Rolling out a change already validated offline |

A/B testing with LLM systems needs care:

- **Randomize at the right unit** (user or conversation, not request) so multi-turn sessions don't mix variants.
- **Pre-register a primary metric and guardrails** (cost per resolution, escalation rate, policy violations), and size for enough traffic to detect the effect.
- **Pin both arms' configs exactly.** On Managed Agents, run sessions pinned to agent versions N and N+1 side by side ([Managed Agents](lesson:agents-managed)).
- **Read transcripts from both arms.** A/B tells you *what* changed and rarely *why*.

**Shadow-mode disagreements are gold.** Cases where the candidate and production differ, judged pairwise and then spot-checked by humans, become new eval cases. Staged rollout mechanics (canaries, rollback, versioned configs) are in [lifecycle](lesson:arch-lifecycle).

## Regression suites

A regression suite asks: *does it still do what it used to?*

- **Contents:** graduated capability tasks the system now passes; every **fixed production bug** as a permanent case; critical safety and policy cases with **fail-on-any** aggregation; a smoke set of common paths.
- **Expectation:** near 100%. Any failure needs a look, and a known-flaky case is fixed or quarantined, never ignored.
- **Trials:** run enough reps that a real regression is distinguishable from sampling noise, and track pass^k for consistency-critical behaviours.
- **Cost:** keep a fast tier (cheap code graders, a small judge such as `claude-haiku-5-5`) for every change, and a full tier for releases and migrations.
- **Versioned with the code.** Cases, graders and expected outputs change together. A grader change re-baselines everything.

When and how these run automatically (PR triggers, thresholds, flaky-score handling, artifacts and PR comments) is the subject of [Evals in a Claude Code-based SDLC](lesson:evals-claude-code-sdlc).

## Model migration evals

Moving to a new model (for example to `claude-opus-5-5` from an older Opus) is the highest-stakes use of an eval. Checklist:

1. **Baseline both models on the same full eval** with enough reps, comparing quality, refusal rate, cost and latency **in absolute numbers**.
2. **Re-baseline tokens.** Tokenizers and verbosity differ across generations, so the same prompt can cost differently. Measure from `usage`, don't assume.
3. **Re-tune effort and thinking.** The right effort level on the new model may differ. Sweep it on the eval.
4. **Remove obsolete workarounds.** Prompt hacks for older models (shouting, heavy constraints) can hurt newer ones. Test removing them.
5. **Check API differences.** Parameters that 400 or change meaning on the new model (sampling parameters, prefill, thinking modes) are `[REQUIRED]` fixes, distinct from `[TUNE]` judgment calls ([API advanced controls](lesson:api-advanced-controls)).
6. **Classify failures per model.** A failure mode only one model triggers, such as a tool-call convention your harness rejects, may be a **harness bug** confounding the comparison. Report the gap with and without such cases.
7. **Watch for gold bias.** If expected outputs came from the old model, reference-match grading rewards imitating it. Use rubric or pairwise grading.
8. **Validate online** with shadow traffic, then a canary, before full rollout.

The organizational playbook (deprecation timelines, staged rollout, version pinning) is in [lifecycle](lesson:arch-lifecycle).

:::exam What the exams test
CCAR-P evaluation and CCDV-F evals scenarios: decide on the **held-out test delta with confidence intervals**, not train gains or point estimates; **one change at a time**; treat implausible jumps as eval bugs or judge gaming; use **shadow testing** for zero-user-risk validation and **A/B** for business outcomes; migrations need re-baselining of tokens, cost and effort plus per-model failure analysis. Distractors: "ship because train improved 15 points", "change prompt, model and tools together to save time", "the new model scored higher on a public benchmark".
:::

:::key Key takeaways
- Before iterating, prove the eval can detect the win: noise floor vs headroom vs minimum shippable gain, mechanism wired, baseline grading spot-checked.
- Each round: analyze train failures, apply one root-cause change (de-fluffed, generalized), run the full set, record everything.
- Decide with paired per-case deltas and confidence intervals on the held-out test set. Report honest nulls.
- When rounds stall, categorize failures (artifact, grader, harness, structural, variance) before grinding more content.
- Avoid overfitting: a never-read test set, no content leakage, unreachable ground truth, refreshed cases, second-model checks.
- Validate online: shadow (no user exposure) then A/B (business outcomes) or canary. Regression suites hold graduated tasks and every fixed bug. Migrations re-baseline cost, effort and failures per model.
:::

```quiz
[
 {
  "q": "After a prompt change, train accuracy rises 12 points and held-out test is unchanged. What should you do?",
  "options": [
   "Ship it, since the train gain is large and the test result is stable",
   "Revert it as overfit and try a different, more general change",
   "Move the test cases into train so the gain is reflected everywhere",
   "Add the train cases' exact wording into the prompt to lock in the gain"
  ],
  "answer": 1,
  "explain": "Gains that appear only on the cases you read don't generalize. The held-out delta is the result."
 },
 {
  "q": "A round changes the system prompt, swaps the model and edits two tool descriptions together. The score rises. What is the main problem?",
  "options": [
   "Nothing; a higher score is the goal, however it is reached",
   "The gain can't be attributed, and a regression can't be reverted",
   "Tool descriptions should never be edited during an eval round",
   "Model swaps always need a brand-new eval set built from scratch"
  ],
  "answer": 1,
  "explain": "One hypothesis per round keeps attribution and reversibility. Bundling hides which change helped or hurt."
 },
 {
  "q": "An LLM-judged quality score jumps from 0.61 to 0.89 after adding one sentence to the prompt. What is the right response?",
  "options": [
   "Merge right away, since such a large gain is clearly real and repeatable",
   "Treat it as suspicious and spot-check by hand",
   "Double the judge temperature to confirm that the result holds up",
   "Expand the change by adding several more sentences in the same style"
  ],
  "answer": 1,
  "explain": "Implausibly large judge-scored jumps often mean the judge is rewarding a surface pattern. Verify by hand before celebrating."
 },
 {
  "q": "You want to validate a new model on real production inputs without any user seeing its output. Which method fits?",
  "options": [
   "An A/B test with a 50/50 user split between the two models",
   "Shadow testing on a live traffic copy, compared offline",
   "A canary rollout to 5% of users with fast rollback ready",
   "A public benchmark comparing the two models' scores"
  ],
  "answer": 1,
  "explain": "Shadow mode exposes no users. Ensure shadow agents can't take side-effecting actions."
 },
 {
  "q": "Three consecutive rounds of prompt changes haven't moved test beyond noise. What is the recommended next step?",
  "options": [
   "Keep making prompt changes until the score eventually moves",
   "Bucket the remaining failures by root cause before iterating",
   "Stop and declare that the model can't do the task at all",
   "Switch to a larger model and restart the whole eval from scratch"
  ],
  "answer": 1,
  "explain": "Stalls usually mean the remaining failures come from the grader, the harness or structure, or noise. Categorize, then dispatch per bucket."
 },
 {
  "q": "Which item belongs in a model-migration eval plan?",
  "options": [
   "Reuse the old model's effort and token budgets unchanged",
   "Re-baseline tokens and cost, and re-tune effort on the new model",
   "Grade the new model against the old model's outputs as gold",
   "Skip the per-model failure analysis to save time on the run"
  ],
  "answer": 1,
  "explain": "Tokenization, verbosity and optimal effort differ across models. Old-model outputs as gold reward imitation, and per-model failure analysis catches harness confounds."
 }
]
```

```flashcards
[
  {"front": "Hill-climbing round", "back": "Analyze train failures (name one behaviour), apply one root-cause change, run the full eval, record the diff, rationale and scores."},
  {"front": "Train up, test flat", "back": "Overfit to the cases you read. Revert and try a different, more general change."},
  {"front": "How to compare two variants statistically", "back": "Paired per-case deltas with a bootstrap (or paired test) CI on the held-out set. Ship only if the CI excludes zero and the delta is worth it."},
  {"front": "Stall buckets", "back": "Artifact gap, grader disagreement, harness or infra, structural, variance."},
  {"front": "De-fluff pass", "back": "Remove platitudes and restatements of default behaviour from each change. Prompts accumulate sediment otherwise."},
  {"front": "Shadow vs A/B vs canary", "back": "Shadow: candidate runs on a traffic copy, unseen by users. A/B: randomized users, measures business outcomes. Canary: a small share of real traffic, then ramp."},
  {"front": "Regression suite contents", "back": "Graduated capability tasks, every fixed production bug, safety and policy cases (fail-on-any), common-path smoke tests. Expect about 100%."},
  {"front": "Model migration eval essentials", "back": "Same eval on both models with reps, re-baseline tokens and cost, re-tune effort, remove obsolete workarounds, fix API breaking changes, classify failures per model, then shadow and canary."},
  {"front": "Signs a gain is not real", "back": "Implausible size for the change, judge-graded only, mechanism engagement unchanged, train-only improvement, CI overlapping zero."}
]
```
