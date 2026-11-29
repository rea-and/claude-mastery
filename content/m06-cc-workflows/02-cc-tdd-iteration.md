---
id: cc-tdd-iteration
title: "Test-driven and iterative refinement"
minutes: 30
level: intermediate
certs: ["CCAR-F:3.5", "CCDV-F:claude-code", "CCDV-F:evals", "CCAO-F:workflows"]
summary: "Use tests, screenshots and concrete examples as the target Claude iterates against, so it can verify its own work and converge on the right result without you acting as the test suite."
---

The most important sentence in Anthropic's Claude Code guidance is simple: give Claude something it can run that comes back pass or fail. An agent with a target iterates on its own: change, check, read the failure, fix, check again. An agent without one stops when the work *looks* done, and you discover the gap later. Test-driven development is the strongest form of this, because the tests are written before the code, agreed by you, and impossible to "interpret generously". Visual targets (screenshots against a mockup) and concrete input/output examples extend the same idea to UI and data transformations. CCAR-F task 3.5 covers exactly these techniques.

## Why test-first works so well with an agent

- **Unambiguous spec.** A failing test pins behavior more precisely than any paragraph.
- **Closed loop.** Claude can run the test itself, read the assertion diff, and correct without you.
- **Progress is measurable.** "4 of 9 failing" is information; "almost done" is not.
- **Regression net.** The same tests protect the change after it ships.
- **Review is cheaper.** You review a small test file for intent, then trust the green run for the implementation.

## The TDD workflow with Claude

This is the workflow from Anthropic's best-practices post, adapted to current tooling:

```mermaid
flowchart TD
  A["1. Write tests from expected input/output; say this is TDD, no implementation, no mocks of the unit under test"] --> B["2. Run them and confirm they fail (for the right reason)"]
  B --> C["3. Commit the tests"]
  C --> D["4. Implement until tests pass; do not modify the tests"]
  D --> E{"All green?"}
  E -->|"no: share failures, iterate"| D
  E -->|yes| F["5. Independent check that the code isn't overfitted to the tests"]
  F --> G["6. Commit the implementation"]
```

1. **Write the tests first.** Be explicit that you are doing TDD, so Claude does not write stub implementations or mock away the thing under test. Cover expected behavior, edge cases and, where it matters, performance requirements.
2. **Confirm they fail.** A test that passes before the code exists is testing nothing. Check that it fails *for the right reason* (missing function, wrong value), not because of a syntax error in the test.
3. **Commit the tests.** This freezes the spec and makes any later test edits visible in the diff.
4. **Implement without touching the tests.** Tell Claude the tests are the specification. It will iterate: write code, run, read failures, adjust. You can ask it to keep going until everything passes.
5. **Check for overfitting.** Have a separate reviewer (a subagent or a second session that did not write the code) confirm the implementation is general, not special-cased to the test inputs.
6. **Commit.**

```text
> We're doing TDD for a new function parseDuration(s: string): number (milliseconds)
  in src/time/parse-duration.ts. Write tests ONLY, in src/time/parse-duration.test.ts:
  "90s" → 90000, "1h30m" → 5400000, "250ms" → 250, "2d" → 172800000,
  " 5m " → 300000 (trim), "" → throws InvalidDuration, "5x" → throws InvalidDuration,
  and a perf test: 100k parses in < 200 ms. Don't write the implementation.
● Write(src/time/parse-duration.test.ts)
> run them and confirm they fail
● Bash(pnpm vitest run src/time/parse-duration.test.ts)
  ⎿ FAIL  8 failed · Cannot find module './parse-duration'
> good. commit the tests, then implement until they pass. don't modify the test file.
● Bash(git commit -m "test(time): specify parseDuration")
● Write(src/time/parse-duration.ts)
● Bash(pnpm vitest run src/time/parse-duration.test.ts)
  ⎿ FAIL  2 failed · " 5m " → NaN ; "5x" did not throw
● Edit(src/time/parse-duration.ts)
● Bash(pnpm vitest run src/time/parse-duration.test.ts)
  ⎿ PASS  8 passed (31 ms)
```

### Sharing failures drives progress

When you iterate yourself, paste or run the **actual failure output** rather than describing it ("still broken"). `! pnpm test` in the prompt puts the output in context and Claude responds to it directly. The assertion diff (expected vs received) is the highest-signal feedback you can give.

### Fixing edge cases with specific test cases

When a bug report says "the migration breaks on nulls", turn it into a precise example before asking for a fix:

```text
> The order migration script crashes on legacy rows with NULL discount.
  Add a test: input row {id: 7, total: 1200, discount: null} must produce
  {id: 7, total_cents: 1200, discount_cents: 0}; and {discount: ""} the same.
  Confirm it fails, then fix migrate_orders.py.
```

### Protecting the tests from being "fixed"

An agent under pressure to turn tests green may edit the test instead of the code. Defenses, from soft to hard:

- Say it plainly: "the tests are the spec; do not modify files under `tests/`".
- Commit tests first so any change shows up in `git diff`.
- Review the diff for test changes before accepting.
- Enforce it: a `PreToolUse` hook that blocks `Edit|Write` on test paths during implementation, or an `Edit` deny rule (see [Hooks](lesson:cc-hooks)).

:::exam Test-driven iteration
CCAR-F 3.5 expects you to know: **write test suites first** (expected behavior, edge cases, performance requirements), then **iterate by sharing test failures**; and provide **specific test cases with example input and expected output** to fix edge cases such as null values in migration scripts. Distractors usually propose describing the bug in more words, or "asking Claude to be more careful".
:::

## Concrete input/output examples as the target

Not every transformation has a test harness yet. When prose descriptions produce inconsistent results, 2-3 concrete examples are the fastest way to converge; the general technique is covered in [Prompting Claude Code effectively](lesson:cc-prompting-for-code). In a TDD workflow, examples and tests are the same thing: put the examples in a table-driven test and you have both the communication and the verification.

```python title="tests/test_slugify.py"
import pytest
from app.text import slugify

@pytest.mark.parametrize("raw, expected", [
    ("Hello, World!",          "hello-world"),
    ("  Ünïcödé  Tëxt ",       "unicode-text"),
    ("C++ & Rust: 2026 guide", "c-rust-2026-guide"),
    ("---",                    ""),
])
def test_slugify(raw, expected):
    assert slugify(raw) == expected
```

## Visual iteration with screenshots

For UI work, the target is visual. The loop:

```mermaid
sequenceDiagram
  participant You
  participant Claude
  participant App as Running app
  You->>Claude: mockup [Image #1] + "implement this, then screenshot and compare"
  Claude->>App: implement component, start dev server
  Claude->>App: take screenshot (Claude in Chrome / Playwright MCP / script)
  App-->>Claude: screenshot
  Claude->>Claude: compare with mockup, list differences
  Claude->>App: adjust CSS/markup
  Note over Claude,App: repeat 2-3 times until it matches
  Claude-->>You: final screenshot + list of remaining deviations
```

- **Give the target**: paste the mockup or a screenshot (`Ctrl+V`, drag-and-drop, or a file path).
- **Give Claude eyes**: Claude in Chrome (`claude --chrome`, `/claude-in-chrome`), a browser-automation MCP server, or a script that saves screenshots Claude reads with `Read`. The desktop app's preview pane also lets Claude verify its own changes.
- **Iterate**: results typically improve markedly over two or three compare-and-fix rounds. Ask Claude to list remaining differences each round.
- **Verify the real app**: `/verify` (bundled skill) builds and runs your app and observes the result, catching problems tests and typechecks miss; `/run` launches it.

```text
> Here's the design for the pricing card [Image #1]. Implement it in
  src/components/PricingCard.tsx using our Tailwind tokens. Then open
  http://localhost:5173/pricing in Chrome, screenshot it, compare with the mockup,
  and fix differences. Iterate up to 3 times and show me the final screenshot.
```

## Iterative refinement loops in general

The same pattern works for any measurable target:

| Target | Check Claude runs |
|---|---|
| Performance budget | Benchmark script; "p95 under 500 ms on the seeded dataset" |
| Output format | Script that diffs output against a golden fixture |
| Type safety | `tsc --noEmit` / `mypy --strict` exit code |
| Lint cleanliness | Linter exit code |
| Bundle size | Build stats compared to a threshold |
| Accessibility | axe/Lighthouse score |

### Enforcement levels for "keep going until it passes"

| Level | Mechanism | Who decides "done" |
|---|---|---|
| Prompt | "run the auth tests and keep going until they pass" | Claude |
| Goal | `/goal all tests in test/auth pass and lint is clean` | A separate evaluator model checks after each turn |
| Stop hook | `Stop` hook running `pnpm tsc --noEmit 1>&2 \|\| exit 2` | The harness: Claude cannot end the turn while it fails |
| CI | Required checks on the PR | Your pipeline, independent of Claude |

```json title=".claude/settings.json"
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "command": "pnpm vitest run --changed 1>&2 || exit 2" } ] }
    ]
  }
}
```

A `/goal` condition should contain one measurable end state, a stated check, and constraints ("`npm test` exits 0 and no test file is modified, or stop after 20 turns"); the evaluator judges only what appears in the transcript, so the check must be something Claude runs.

## Verification-first culture

The habit that distinguishes effective teams: **nothing counts as done without evidence**.

- Every task prompt includes its check, and every completion includes the command and its output (or the screenshot).
- `CLAUDE.md` holds the exact commands for tests, single-file tests, typecheck and lint, because that single line lets Claude verify itself in every session.
- Reviews come from someone who did not write the code: `/code-review` runs in a fresh subagent, or a second session reviews against `SPEC.md` ([Git, GitHub and code review](lesson:cc-git-github)).
- Tests that matter are run in CI, so the final word is deterministic.

:::pitfall "All tests pass" with no output
Claude reports success after running a subset, a cached run, or the wrong package. Ask for the exact command and its output, and prefer checks that cannot be satisfied by skipping (e.g. a coverage threshold or a named test file).
:::

:::key
- Give Claude a pass/fail target; it then iterates without you acting as the test suite.
- TDD loop: write tests (behavior, edge cases, performance) → confirm they fail → commit → implement without editing tests → iterate on failures → independent overfitting check → commit.
- Share real failure output, and turn edge-case bug reports into specific input/expected-output tests.
- UI work: mockup in, screenshots out, 2-3 compare-and-fix rounds; `/verify` runs the real app.
- Escalate "keep going" from prompt to `/goal` to a `Stop` hook to CI depending on how much it must be guaranteed.
- Always ask for evidence: the command and its output.
:::

```quiz
[
  {"q": "You are starting TDD with Claude on a new parser. Which sequence best follows the recommended workflow?", "options": ["Implement, then write tests that match what the code does", "Write tests, confirm they fail, commit, then implement", "Write tests and implementation together in one step", "Implement, run manual checks, then add a smoke test"], "answer": 1, "explain": "Tests come first and must fail for the right reason; committing them freezes the spec, and implementation proceeds without modifying them."},
  {"q": "A migration script mishandles legacy rows where `discount` is NULL. What input most effectively gets Claude to fix it?", "options": ["Ask Claude to be more careful with null handling overall", "A test with a NULL-discount row and its expected output", "Paste the entire legacy table schema without comments", "Ask Claude to rewrite the migration script from scratch"], "answer": 1, "explain": "Specific test cases with example input and expected output pin down edge-case behavior precisely and leave a regression test behind."},
  {"q": "During implementation, Claude makes a failing test pass by changing its expected value. What is the most robust prevention?", "options": ["Ask Claude politely in each prompt to leave the tests", "Commit tests first and block test edits with a hook", "Switch to plan mode for the rest of the implementation", "Lower the effort level so Claude edits fewer files"], "answer": 1, "explain": "Committing makes edits visible, and a PreToolUse hook (or Edit deny rule) on test paths enforces the rule deterministically rather than relying on instructions."},
  {"q": "What makes the screenshot loop effective for UI work?", "options": ["Claude can't see images, so it guesses from CSS", "Claude compares screenshots to the mockup and iterates", "Screenshots replace the need for any component tests", "It works only in the Desktop app's preview pane"], "answer": 1, "explain": "With a visual target and a way to screenshot the result (Claude in Chrome, MCP, scripts), Claude compares, lists differences and fixes them, usually converging within two or three rounds."},
  {"q": "You want the harness itself to refuse to end Claude's turn until typecheck passes. Which mechanism provides that guarantee?", "options": ["A line in CLAUDE.md saying always typecheck", "A Stop hook that exits 2 when tsc fails", "The phrase 'keep going until done' in the prompt", "A /btw reminder sent while Claude is working"], "answer": 1, "explain": "A Stop hook is enforced by Claude Code: exit code 2 blocks the stop and feeds stderr back to Claude. CLAUDE.md lines and prompt phrases are guidance only."}
]
```

```flashcards
[
  {"front": "Core TDD steps with Claude", "back": "Write tests → confirm failing → commit tests → implement without changing tests → iterate on failures → check for overfitting → commit"},
  {"front": "Why confirm new tests fail first?", "back": "A test that passes before the code exists tests nothing; it must fail for the right reason"},
  {"front": "Best feedback when iterating on failures", "back": "The actual failure output (assertion diff), e.g. via `! pnpm test`"},
  {"front": "Fix an edge case precisely", "back": "Add a test with the exact problematic input and expected output, confirm it fails, then fix"},
  {"front": "Visual iteration loop", "back": "Mockup in → implement → screenshot → compare → fix; repeat 2-3 times"},
  {"front": "Bundled skill that runs the real app to verify", "back": "`/verify` (and `/run` to launch)"},
  {"front": "Harness-enforced 'don't finish until green'", "back": "A Stop hook whose command exits 2 on failure (stderr goes back to Claude)"},
  {"front": "/goal condition ingredients", "back": "One measurable end state, a stated check Claude runs, constraints (and optionally a turn/time bound)"},
  {"front": "Prevent the agent from editing tests", "back": "Commit tests first, instruct clearly, and enforce with a PreToolUse hook or Edit deny rule"}
]
```
