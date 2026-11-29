---
id: cc-prompting-for-code
title: "Prompting Claude Code effectively"
minutes: 30
level: intermediate
certs: ["CCAR-F:3.5", "CCAO-F:prompting", "CCDV-F:prompt-context", "CCDV-F:claude-code"]
summary: "Write coding prompts that give Claude what it cannot see, a way to verify its work, concrete examples and clear scope, and use the interview pattern and early course-correction to avoid rework."
---

Claude Code reads your repository extremely well: file layout, conventions, test framework, how existing components are built. What it cannot read is everything that was never written down: the symptom a user reported, which of two reasonable approaches you prefer, what "done" means today, how ambitious you want the result to be. Effective prompting for code is mostly about supplying exactly that missing information, plus a check Claude can run. General prompt-design principles live in [Core prompting principles](lesson:prompt-core-principles); this lesson is the Claude Code-specific craft, and it maps directly to CCAR-F task 3.5 (iterative refinement).

## Specific beats vague

The official best-practices guide frames a good prompt as one that names the file, describes the symptom, and says what "fixed" looks like:

| Instead of | Try |
|---|---|
| "fix the login bug" | "users report login fails after the session times out. look at token refresh in src/auth/, write a failing test that reproduces it, then fix it" |
| "add a calendar widget" | "follow the pattern in HotDogWidget.php and build a calendar widget that lets you pick a month and page between years. no new libraries" |
| "add tests for foo.py" | "write tests for foo.py covering the edge case where the user is logged out. avoid mocks; use the fixtures in tests/conftest.py" |
| "make the dashboard faster" | "the /dashboard API p95 is 2.4s; profile the handler in src/api/dashboard.ts, find the N+1 queries, and get p95 under 500ms on the seeded dataset" |

Each improved prompt contributes four things: **location** (file or directory), **symptom or goal** (observable behavior), **constraints** (no new libraries, keep the public API, avoid mocks), and **a definition of done** (a failing test turns green, a latency target). Vague prompts also cost more: "improve this codebase" triggers broad scanning, while a precise one lets Claude work with few file reads.

Vagueness is fine when you are genuinely exploring: "what would you improve in this file?" is a legitimate prompt. You will correct more as you go; that is the trade.

## Hand over what you have instead of describing it

| You have | Do this |
|---|---|
| A relevant file | `@src/billing/invoice.ts` in the prompt (content attached, nearby `CLAUDE.md` loaded) |
| A screenshot, mockup or error dialog | Paste it (`Ctrl+V`) or drag it in; refer to `[Image #1]` |
| Command output or logs | `! npm test` in the prompt, or pipe from your shell: `cat error.log \| claude -p "what's going on here"` |
| A URL (docs, issue, RFC) | Paste it; Claude fetches it with WebFetch |
| A CLI Claude has not seen | "run `mytool --help` first" is usually enough |
| An external system without a CLI | Connect an [MCP server](lesson:cc-mcp) |

## Give Claude a check to run

Claude stops when the work *looks* done. Without something that returns pass or fail, "looks done" is all it has, and you become the test suite. With a check, Claude closes the loop: change, run, read the failure, fix, re-run.

Verification targets, from cheapest to strongest:

- A **test** (existing, or one Claude writes first: [Test-driven and iterative refinement](lesson:cc-tdd-iteration))
- A **build or typecheck exit code**, a linter
- A **script that diffs output against a fixture**
- A **screenshot** compared to the mockup (via Claude in Chrome or pasted images)
- **Expected input/output pairs** written in the prompt

Then ask for **evidence**: "show me the command you ran and its output". "All tests pass" on its own tells you little. The strictness ladder goes from a prompt instruction ("run the auth tests after, and keep going until they pass") to `/goal` (an evaluator checks a condition after every turn) to a `Stop` hook (the harness refuses to end the turn until the check passes); see [Hooks](lesson:cc-hooks).

## Concrete input/output examples

When a prose description of a transformation keeps being interpreted inconsistently, stop rewording the prose and **show 2-3 concrete examples**. Examples remove ambiguity that adjectives cannot.

```text
> Normalize phone numbers in the CSV importer (src/import/phone.ts).
  Examples of input → expected output:
  "(415) 555-0134"        → "+14155550134"
  "415.555.0134 ext. 22"  → "+14155550134;ext=22"
  "+44 20 7946 0958"      → "+442079460958"
  "n/a" or ""             → null (do not throw)
  Add these as test cases first, confirm they fail, then implement.
```

This works because every example is a precise, checkable specification of an edge case (extensions, international prefixes, junk values), and turning them into tests makes them permanent. When fixing a specific edge case, the same move applies: "the migration crashes on rows where `discount` is NULL; given `{id: 7, discount: null}` the output row must be `{id: 7, discount_cents: 0}`" beats "handle nulls better".

:::exam Examples vs more prose
CCAR-F 3.5: "concrete input/output examples are the most effective way to communicate expected transformations when prose descriptions are interpreted inconsistently", with **2-3 examples** as the recommended move. Distractors: "rewrite the instructions in more detail", "add IMPORTANT", "switch to a larger model". Also: providing **specific test cases with example input and expected output** to fix edge-case handling (e.g. null values in migration scripts).
:::

## Point at references and patterns

Claude follows patterns in your code eagerly when you name them:

- "Build the `/invoices` endpoint the same way `/orders` is built in src/api/orders.ts, including pagination and the error envelope."
- "Look at how existing widgets are implemented on the home page (HotDogWidget.php is a good example), then follow that pattern."
- "Look through ExecutionFactory's git history and summarize how its API came to be" (git history as a reference for *why*).

Naming the exemplar is far more reliable than describing the conventions in prose.

## Say how ambitious you want the result to be

Claude tends to read requests conservatively and build the smallest thing that satisfies them, because it cannot see how much you were hoping for. When you want the fuller version, say so explicitly:

```text
> build the settings page from the mockup. be ambitious: empty and error states,
  the save flow wired up, keyboard navigation, not just the layout
```

Conversely, constrain scope when you want minimal change: "only modify src/auth/session.ts; don't refactor callers; no new dependencies".

## Ask for a plan, or ask to be interviewed

For anything non-trivial, separate thinking from doing:

- **Plan first**: "Read src/payments/ and propose a plan for adding partial refunds. Don't write code yet." Or use plan mode (`Shift+Tab`, `/plan`). Full workflow in [Explore → Plan → Code → Commit](lesson:cc-explore-plan-code).
- **Interview pattern**: when *you* have not worked out the requirements, or you are in an unfamiliar domain, have Claude ask the questions first:

```text
> I want to add rate limiting to the public API but haven't thought it through.
  Interview me until you could write the spec, then write it to SPEC.md.
```

Claude responds with multiple-choice questions (via the `AskUserQuestion` tool) about what you have not pinned down: per-user vs per-key limits, what happens to over-limit requests, burst handling, how limits are stored and invalidated across instances, what is out of scope. It keeps asking until the answers add up to a spec. Then **start a fresh session to build from `SPEC.md`**, so implementation begins with a clean context and a written definition of done (and the reviewer later checks against the same file).

```mermaid
flowchart LR
  A["Vague idea"] --> B["Interview: Claude asks AskUserQuestion multiple-choice questions"]
  B --> C["SPEC.md written: decisions, edge cases, out of scope"]
  C --> D["/clear or new session"]
  D --> E["Implement from @SPEC.md with tests"]
  E --> F["Independent review against SPEC.md"]
```

:::exam The interview pattern
CCAR-F 3.5 lists "having Claude ask questions to surface considerations the developer may not have anticipated before implementing", with examples such as **cache invalidation strategies and failure modes** in unfamiliar domains. When a scenario says the developer is unsure of requirements or new to a domain, the interview pattern is the expected answer, not "implement a first version and iterate".
:::

## One message or several? Interacting vs independent issues

When you have multiple problems to fix, how you batch them matters:

- **Interacting issues** (a fix to one affects the others, e.g. a date-parsing change that alters both validation and the timezone display, or three failing tests sharing one root cause): describe them **all in one detailed message** so Claude designs a single coherent fix instead of oscillating.
- **Independent issues** (a typo in the README, an unrelated lint error, a CSS spacing bug): fix them **sequentially**, one per message, verifying each; failures stay isolated and the diff stays reviewable.

```text
# Interacting: one message
> Three problems in the invoice export, all connected to how we round:
  1) totals differ from the UI by 1 cent on multi-line invoices
  2) tax line uses banker's rounding but the PDF shows half-up
  3) the CSV exporter re-rounds already-rounded line totals
  Pick one rounding strategy (half-up, at line level, in integer cents) and apply it
  consistently across src/invoice/{calc,pdf,csv}.ts. Tests for all three first.
```

:::exam
CCAR-F 3.5 also tests "when to provide all issues in a single message (interacting problems) versus fixing them sequentially (independent problems)". The trap answer is always one extreme: "always batch everything" or "always one issue at a time".
:::

## Course-correct early

- Watch the first minute. If the plan or first edits go the wrong way, press `Esc` and redirect; work so far is kept.
- Add information mid-turn by typing and pressing `Enter` (queued, not interrupting).
- Use `Esc` `Esc` / `/rewind` to try the bold approach and roll back cleanly if it fails.
- After **two failed corrections**, `/clear` and write one better prompt that folds in what you learned; a third correction just adds another failed attempt for Claude to re-read.

## Reasoning depth: effort, not magic words

Phrases like "think step by step", "think hard" or "be thorough" are ordinary prompt text in current Claude Code: they nudge within the effort setting but do not raise it. The control is the effort level (`/effort high` for tricky correctness work, `low` for quick iteration). For one hard question in an otherwise routine session, include `ultrathink`, the only recognized keyword, which deepens reasoning for that turn. See [Models, effort, fast mode and permission modes](lesson:cc-models-modes).

Similarly, drop old habits: ALL-CAPS emphasis makes current models over-apply rules; "don't be lazy, keep going until done" tends to cause over-work. A check to pass is the reliable version of "keep going".

## A prompt template for non-trivial changes

```text
Goal: <observable outcome, e.g. "partial refunds up to the captured amount">
Context: @<files> ; reference pattern: <file to imitate> ; background: <ticket/URL>
Constraints: <files you may touch, no new deps, keep public API, perf budget>
Examples: <2-3 input → output pairs or edge cases>
Done when: <tests X pass, typecheck clean, screenshot matches [Image #1]>
Process: plan first and wait for my OK / or: write failing tests first, then implement
Report: commands run + output, files changed, open questions
```

You will not need every line for every task; use the ones that carry information Claude cannot get from the repo.

:::pitfall Over-specifying what Claude can read
Prompts that re-explain the framework, file layout and coding style waste tokens and can contradict what the code actually does. Spend your words on what is *not* in the repo: intent, preferences, constraints, acceptance criteria.
:::

:::key
- Name the location, symptom, constraints and definition of done; hand over files, screenshots, logs and URLs instead of describing them.
- Always give Claude a pass/fail check and ask for evidence (commands and output).
- When prose is interpreted inconsistently, give 2-3 concrete input/output examples, ideally turned into tests.
- Use the interview pattern (write SPEC.md, then build in a fresh session) when requirements or the domain are unclear.
- Batch interacting issues into one detailed message; fix independent issues sequentially.
- Correct early with Esc; after two failed corrections, /clear and re-prompt; control depth with effort, not phrases.
:::

```quiz
[
  {"q": "A developer has described a date-normalization rule in three increasingly detailed paragraphs, and Claude's output keeps handling edge cases differently. What is the most effective next step?", "options": ["Write a fourth, even more detailed paragraph", "Provide 2-3 concrete input/output examples", "Restate the rule in capitals with IMPORTANT", "Switch to Fable and re-send the same prose"], "answer": 1, "explain": "Concrete input/output examples remove ambiguity that prose cannot, and they can become test cases. More prose, emphasis or a bigger model do not address the ambiguity."},
  {"q": "You must add caching to a service in a domain you know poorly, and you are unsure about invalidation and failure behavior. What should you do before implementation?", "options": ["Ask Claude to implement a first version, then fix it", "Have Claude interview you, then write SPEC.md", "Use max effort and ask for code right away", "Copy a caching layer from another team's service"], "answer": 1, "explain": "The interview pattern surfaces considerations you have not anticipated (invalidation strategy, failure modes) before code exists. Build from SPEC.md in a fresh session afterwards."},
  {"q": "Three bugs all stem from inconsistent rounding across calculation, PDF and CSV code. How should you request the fix?", "options": ["One message per bug, verifying each one separately", "One detailed message covering all three together", "Fix only the most visible bug for now", "Ask three subagents to fix one bug each in parallel"], "answer": 1, "explain": "Interacting issues should be described together so Claude designs one consistent fix. Sequential fixes suit independent problems; parallel subagents would likely produce inconsistent rounding strategies."},
  {"q": "Your prompt says 'think very hard about this' but behavior seems unchanged. What actually raises reasoning depth for the session?", "options": ["Repeating the phrase at the start and end", "Raising the effort level, e.g. /effort high", "Putting the phrase in CLAUDE.md as well", "Prefixing the prompt with a ! character"], "answer": 1, "explain": "Effort controls reasoning depth; 'think' phrases are ordinary text. ultrathink is the only keyword, and it applies to a single turn."},
  {"q": "You have corrected Claude twice on the same misunderstanding and the output is still wrong. What does Anthropic's guidance recommend?", "options": ["Correct it a third time with more emphasis", "/clear, then write one better, fuller prompt", "Switch to bypassPermissions so it moves faster", "Run /compact and repeat the same correction"], "answer": 1, "explain": "A third correction adds another failed attempt to the context Claude keeps re-reading. A fresh session with an improved prompt works better almost every time."}
]
```

```flashcards
[
  {"front": "Four ingredients of a strong coding prompt", "back": "Location (files), symptom/goal, constraints, definition of done"},
  {"front": "Fix for prose that Claude interprets inconsistently", "back": "Give 2-3 concrete input/output examples (ideally as tests)"},
  {"front": "Interview pattern", "back": "\"Interview me until you could write the spec, then write it to SPEC.md\"; then build from SPEC.md in a fresh session"},
  {"front": "Tool behind Claude's multiple-choice questions", "back": "`AskUserQuestion`"},
  {"front": "Interacting vs independent issues", "back": "Interacting → one detailed message; independent → fix sequentially"},
  {"front": "Phrase that tells Claude you want the fuller version", "back": "\"be ambitious\" (plus the specifics: error states, edge cases, follow-ons)"},
  {"front": "Rule of thumb after two failed corrections", "back": "`/clear` and write a better prompt instead of a third correction"},
  {"front": "What to ask for along with \"done\"", "back": "Evidence: the commands run and their output, or a screenshot"},
  {"front": "Pipe a log into a one-off question", "back": "`cat error.log | claude -p \"what's going on here\"`"}
]
```
