---
id: cc-debugging-refactoring
title: "Debugging, refactoring and migrations"
minutes: 35
level: advanced
certs: ["CCAR-F:3.4", "CCAR-F:3.5", "CCDV-F:claude-code", "CCAO-F:workflows"]
summary: "Debug systematically with Claude (reproduce, hypothesize, instrument, verify), run large refactors and framework migrations as planned, verified batches, and use Claude for performance work and documentation without losing control."
---

Debugging and large-scale change are where Claude Code's agentic loop shines and where undisciplined use hurts most. A good debugging session is a scientific loop with a reproduction at its core; a bad one is a string of plausible-sounding patches that each "should fix it". A good migration is a plan executed in verified batches; a bad one is a single 300-file diff nobody can review. This lesson gives you the workflows, prompts and guardrails for both, plus performance work and documentation generation. It builds on [Explore → Plan → Code → Commit](lesson:cc-explore-plan-code) and [Test-driven and iterative refinement](lesson:cc-tdd-iteration).

## The debugging loop

```mermaid
flowchart TD
  R["1. Reproduce: a command or test that fails reliably"] --> H["2. Hypothesize: ranked list of causes with evidence for/against"]
  H --> I["3. Instrument: targeted logs, asserts, debugger, bisect"]
  I --> C{"Hypothesis confirmed?"}
  C -->|no| H
  C -->|yes| F["4. Fix the root cause (not the symptom)"]
  F --> V["5. Verify: repro passes, full suite green"]
  V --> T["6. Keep the repro as a regression test; remove temporary instrumentation"]
```

### 1. Reproduce

Everything else depends on a reliable reproduction. Give Claude the command, or ask it to build one:

```text
> Users report "refund exceeds captured amount" for partial captures. Reproduce it:
  write a failing test in src/refunds/refund-service.test.ts using the fixtures in
  tests/fixtures/, based on the Sentry event below. Don't fix anything yet.
  [pasted stack trace + request payload]
```

Tell Claude whether the failure is consistent or intermittent; for flaky failures ask it to loop the test (`for i in $(seq 50); do ...; done`) and capture the failing seed or timing.

### 2. Read stack traces and logs properly

Hand over raw evidence, not paraphrases:

- **Paste** the stack trace or error dialog (screenshots work too).
- **Run it in the prompt**: `! pnpm test src/refunds` puts the output in context and Claude responds to it.
- **Pipe** from your shell for one-off analysis: `tail -n 500 app.log | claude -p "group these errors by root cause, most frequent first"`.
- **Filter big logs before they enter context**: ask Claude to `grep` for the request ID or error code, or use a hook that trims test output to the last 100 lines ([Hooks](lesson:cc-hooks)). Ten thousand log lines in context cost tokens and attention on every later turn.
- **Watch live logs** with the Monitor tool: "tail the dev server log and tell me when the 500 appears while I click through checkout".

### 3. Hypothesize before patching

Ask for ranked hypotheses with evidence, and how to distinguish them:

```text
> Before changing code, list the 3 most likely root causes, the evidence for and
  against each, and the cheapest experiment that would rule each one out.
```

This is the single biggest quality lever in debugging with an agent: it prevents "patch the first plausible thing" behavior. For bugs in code you did not write, flaky tests, or concurrency, raise effort (`/effort high` or `xhigh`), or use Fable for genuinely ambiguous root-cause investigations; the extra investigation and verification is where higher effort pays off.

### 4. Instrument

- **Targeted logging**: "add temporary debug logs around the amount comparison in refund-service.ts, tagged `DEBUG-REFUND`, run the repro, show me the values". Remove them afterwards (the tag makes cleanup a one-line search).
- **Assertions** that make the invariant explicit, failing loudly where state goes wrong.
- **`git bisect`** for regressions: "this passed on v2.3.0 and fails on main. Use git bisect with the repro test as the check and tell me the first bad commit." Claude drives `git bisect run`.
- **Debuggers and profilers** via CLI (`node --inspect-brk`, `py-spy dump`, `dlv`), with Claude reading the output.

### 5-6. Fix, verify, keep the test

Fix the root cause, run the repro and the full suite, keep the repro as a regression test, delete the instrumentation, and have the fix reviewed independently (`/code-review`). If the fix is a one-file change with a clear trace, this is a direct-execution task; if the root cause turns out to be architectural, switch to plan mode before changing many files.

:::note `/debug` is for Claude Code itself
The bundled `/debug` skill turns on debug logging for the *Claude Code session* and analyzes that log (hooks not firing, MCP failures). Debugging your application is ordinary prompting with the loop above.
:::

:::pitfall The patch carousel
"Still failing" → new patch → "still failing" → another patch. Each failed attempt stays in context and biases the next. Stop after two misses: rewind (`Esc` `Esc`) to before the patches or `/clear`, and restart from the reproduction with ranked hypotheses and an instrumentation step.
:::

## Large refactors and codemods

### Plan the decomposition

A refactor touching dozens or hundreds of files is a plan-mode task. The plan should state the target pattern, the mechanical vs judgment-requiring parts, batch boundaries, ordering constraints, and the check per batch.

```text
> /plan Replace our custom EventBus with the typed emitter in src/lib/events.ts across the repo.
  Requirements: inventory every usage pattern first (subscribe, once, wildcard, async handlers);
  propose batches by package with a test command per batch; identify anything a codemod can't
  handle safely; keep a compatibility shim until the last batch.
```

### Split mechanical from judgment

| Kind of change | Best tool |
|---|---|
| Purely mechanical, uniform (rename import paths, swap an API with identical semantics) | A **codemod script** (jscodeshift, ts-morph, LibCST, comby, `sed` for trivial cases) that Claude writes and runs, then verified by tests |
| Mostly uniform with edge cases | Codemod for the 90%, then Claude handles the flagged remainder file by file |
| Semantic changes needing judgment per call site | Claude edits in batches with `Edit`, guided by the plan and examples of before/after |

Ask Claude to make the codemod report what it could not transform; that list becomes the manual batch. Remember that Bash-driven rewrites are not covered by checkpoints, so commit before each batch and rely on git to revert.

### Execute in verified batches

```mermaid
flowchart LR
  P[Approved plan + inventory] --> B1["Batch 1: packages/billing"]
  B1 --> T1{"Tests + typecheck green?"}
  T1 -->|yes| C1["Commit"] --> B2["Batch 2: packages/orders"]
  T1 -->|no| F1["Fix within batch"] --> T1
  B2 --> T2{"Green?"} -->|yes| C2["Commit"] --> BN["... final batch: remove shim"]
```

- **One batch, one check, one commit.** Each batch is small enough to review and revert.
- **Keep the plan file current** (`PLAN.md` checklist or the plan-mode file, which survives compaction); between batches, `/compact` keeping the plan, or start a fresh session that reads it.
- **Give the whole cross-package change to one session** when edits must be consistent (a shared type and all its call sites), so decisions are not re-derived per package; parallelize only truly independent batches.
- **Scale out when it is mechanical**: `/batch migrate src/ from moment to date-fns` decomposes into 5-30 worktree-isolated units that each test and open a PR; or a headless loop with `claude -p` per file, `--allowedTools` limited to `Read`, `Edit` and the test command, `--permission-mode dontAsk` and `--max-turns` ([Parallel work](lesson:cc-parallel-worktrees), [Headless mode](lesson:cc-headless)). Pilot on three files, fix the prompt, then run the rest.

## Framework and language migrations

Migrations (React class components to hooks, Python 2 to 3, Express to Fastify, JavaScript to TypeScript, a new major version of a framework) follow the same discipline, with extra emphasis on:

- **A written migration guide** in a skill or `CLAUDE.md` section: target patterns, before/after examples, banned legacy APIs, how to handle each known edge case. Examples beat prose, as always.
- **Incrementality**: a compatibility layer or strangler pattern so old and new code coexist and every intermediate commit builds and passes tests.
- **Characterization tests first** for legacy code without tests: have Claude write tests capturing current behavior before migrating, so "same behavior" is checkable.
- **Ordering by dependency graph**: leaf modules first, shared core last (or the reverse with a shim), as the plan dictates.
- **A path-scoped rule** for migrated areas ("files under `src/next/**` must not import from `src/legacy/**`") so new code does not regress ([Path-scoped rules](lesson:cc-rules-memory)).

Anthropic has written up how it runs large code migrations with Claude Code (linked from the official common-workflows page); the recurring themes are exactly these: inventory, plan, batch, verify, and parallelize only independent units.

## Performance work

Performance is a domain where agents confidently "optimize" the wrong thing. Make measurement the check:

1. **Define the target and dataset**: "p95 of GET /dashboard under 500 ms on the seeded staging dataset" or "bundle under 250 KB gzipped".
2. **Measure first**: have Claude write or run the benchmark and profile (`--cpu-prof`, `py-spy record`, `EXPLAIN ANALYZE`, Lighthouse) and report where time goes *before* changing code.
3. **One change at a time**, re-measuring after each, with the benchmark output as evidence.
4. **Guard correctness**: the test suite must stay green; performance changes love to break edge cases.
5. **Keep the benchmark** in the repo (and ideally CI) so regressions surface.

```text
> The /dashboard endpoint p95 is 2.4s. Measure first: run scripts/bench-dashboard.ts
  against the seeded DB and capture EXPLAIN ANALYZE for its queries. Report the top 3
  costs with numbers. Then fix the biggest one only, re-run the benchmark, and show
  before/after. Tests must stay green.
```

## Documentation generation

Claude writes good documentation when it has the code and a style target:

- **API docs and docstrings**: "find functions in src/auth/ without JSDoc, add JSDoc following the style in src/payments/charge.ts, including @throws and an example".
- **READMEs and onboarding docs** from actual commands that work (have Claude run the setup steps it documents).
- **Architecture notes and ADRs**: after a design discussion or plan, "write an ADR in docs/adr/ capturing the decision, alternatives considered, and consequences".
- **Changelogs and release notes** from git history and merged PRs.

Verify documentation like code: ask Claude to check every command and file path it mentions exists ("run each command in the README section you wrote"), and review for claims the code does not support. Documentation that describes intent the code doesn't implement is worse than none.

:::exam
CCAR-F scenario 2 ("code generation with Claude Code": refactoring, debugging, documentation) frames many questions here. Expected judgments: **plan mode for large refactors and migrations, direct execution for a single clear bug fix** (3.4); **test-driven iteration and specific input/expected-output cases for edge-case bugs**, and **one detailed message for interacting problems vs sequential fixes for independent ones** (3.5). Distractors favor big-bang changes, fixing symptoms without a reproduction, or more prose instead of examples and tests.
:::

:::key
- Debug as a loop: reproduce → ranked hypotheses → instrument → root-cause fix → verify → keep the regression test.
- Give raw evidence (stack traces, `! command` output, piped logs) but filter large logs before they enter context; use Monitor for live logs and `git bisect run` for regressions.
- After two failed patches, rewind or clear and restart from the reproduction with hypotheses.
- Large refactors: plan mode, inventory, codemod for the mechanical part, Claude for judgment calls, one verified commit per batch.
- Migrations: written guide with examples, characterization tests, compatibility layer, dependency order, path rules to prevent regression; parallelize only independent units (`/batch`, headless loops).
- Performance: measure first, change one thing, re-measure; docs: generate from code, then verify every command and claim.
:::

```quiz
[
  {"q": "Claude has proposed three different patches for an intermittent checkout failure; none worked. What is the best next step?", "options": ["Ask for a fourth patch with more detail about the error", "Rewind, build a reliable repro, rank hypotheses, instrument", "Switch to bypassPermissions so patches apply faster", "Ask Claude to add retries around the checkout call"], "answer": 1, "explain": "Repeated speculative patches bias the context. Restart from a reproduction, ranked hypotheses and targeted instrumentation; retries would only mask the root cause."},
  {"q": "You must replace a deprecated logging API in 400 files; 90% of call sites are mechanical, 10% pass unusual arguments. What is the most effective approach?", "options": ["Have Claude edit all 400 files by hand in one session", "Codemod uniform cases; Claude fixes the rest", "One big sed command over the whole repo, then commit", "Ask each team to migrate its own files manually"], "answer": 1, "explain": "Split mechanical from judgment: a codemod (verified by tests, committed per batch) handles uniform cases and reports exceptions, which Claude then migrates individually."},
  {"q": "A regression appeared somewhere between release v2.3.0 and main (180 commits). How can Claude find the offending commit efficiently?", "options": ["Read every diff between v2.3.0 and main one by one", "Run git bisect with the repro test as the automated check", "Revert the most recent commits one at a time until the test passes", "Search the commit messages for the word 'fix' and guess"], "answer": 1, "explain": "git bisect run with a reliable repro test performs a binary search over the history, finding the first bad commit in about log2(180) steps."},
  {"q": "For a performance task, what should Claude do before changing any code?", "options": ["Rewrite the hottest-looking function in a faster, leaner style", "Measure: run a benchmark and profile to find real costs", "Add caching to every endpoint that the task mentions", "Raise effort to max and ask for optimizations directly"], "answer": 1, "explain": "Measurement against a defined target and dataset identifies where time actually goes; changes are then made one at a time and re-measured."},
  {"q": "A 300-file framework migration is planned. How should execution be structured?", "options": ["A single commit containing all changes for one review", "Batches with tests and a commit after each green batch", "Edit everything first, then run the test suite at the end", "Let each subagent choose its own migration approach"], "answer": 1, "explain": "Verified batches keep each step reviewable and revertible and keep the build green; a shared plan keeps the approach consistent across batches."}
]
```

```flashcards
[
  {"front": "Debugging loop", "back": "Reproduce → hypothesize (ranked, with evidence) → instrument → fix root cause → verify → keep regression test"},
  {"front": "Prompt that prevents patch-the-first-idea behavior", "back": "\"List the 3 most likely root causes, evidence for/against, and the cheapest experiment to rule each out\""},
  {"front": "Find the commit that introduced a regression", "back": "`git bisect run <repro test>` driven by Claude"},
  {"front": "Watch live application logs during debugging", "back": "Monitor tool streaming filtered log lines back as events"},
  {"front": "What /debug is for", "back": "Debugging the Claude Code session itself (debug log), not your application"},
  {"front": "Mechanical vs judgment changes in refactors", "back": "Codemod script for uniform changes; Claude edits judgment-requiring call sites in batches"},
  {"front": "Rule for batch execution", "back": "One batch, one check (tests/typecheck), one commit"},
  {"front": "Legacy code without tests before migration", "back": "Write characterization tests capturing current behavior first"},
  {"front": "Performance work rule", "back": "Define target + dataset, measure first, change one thing, re-measure, keep tests green"},
  {"front": "Verify generated docs", "back": "Have Claude run every command and check every path it documented"}
]
```
