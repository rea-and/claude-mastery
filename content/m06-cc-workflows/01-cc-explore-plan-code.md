---
id: cc-explore-plan-code
title: "Explore → Plan → Code → Commit"
minutes: 35
level: intermediate
certs: ["CCAR-F:3.4", "CCAR-F:5.4", "CCDV-F:claude-code", "CCAO-F:workflows"]
summary: "Run the canonical explore-plan-code-commit workflow, master plan mode end to end, and decide confidently when a task needs a plan and when direct execution is the better call."
---

Left to itself, any capable coding agent is tempted to start editing on the first turn. For a one-line fix that is exactly right; for a change that crosses services, has several valid designs or touches dozens of files, it is how you end up reviewing a confident 30-file diff built on the wrong assumption. Anthropic's long-standing recommendation is a four-phase loop: **explore** the relevant code, **plan** the change, **code** it with verification, **commit**. Plan mode is the harness feature that makes the first two phases safe. CCAR-F task 3.4 ("plan mode vs direct execution") is one of the most frequently examined judgments in domain 3.

## The four phases

```mermaid
flowchart LR
  E["Explore: read relevant code, no edits"] --> P["Plan: approach, files, risks, test strategy"]
  P -->|"you review, edit, approve"| C["Code: implement in steps, run checks"]
  C -->|"tests fail"| C
  C --> K["Commit: message, branch, PR"]
  P -->|"plan reveals wrong framing"| E
```

1. **Explore.** Ask Claude to read the relevant files, images or URLs and explicitly *not* write code yet: "read src/payments/ and the refund tests; tell me how refunds are validated today. Don't change anything." For broad discovery, have it use a subagent so the file dumps stay out of your main context ("use a subagent to find every place that reads `merchant.refund_limit`").
2. **Plan.** Ask for a concrete plan: approach, files to change, data and API changes, risks, migration/rollback, how it will be verified. This is where plan mode, and for hard problems higher effort, pay off. Persist the plan (plan mode writes a file for you; otherwise ask for `PLAN.md`) so you can reset context and keep the plan.
3. **Code.** Approve and implement, ideally test-first, with Claude running the checks and showing evidence. Have it check each step against the plan.
4. **Commit.** Have Claude write the commit message and open the PR, and update any docs or changelog the plan called for ([Git, GitHub and code review](lesson:cc-git-github)).

Skipping explore and plan is fine for small changes; the official guidance is explicit that plans add overhead and that for a change you could describe in one sentence (fix a typo, add a log line, rename a variable), you should just ask for it.

## Plan mode in depth

### What plan mode does

In plan mode Claude **researches and proposes without editing your source**. It reads files, runs exploratory shell commands, and writes a plan; edits stay blocked until you approve. Shell commands during planning are handled in one of three ways:

- With auto mode available and `useAutoModeDuringPlan` on (default): the classifier reviews commands instead of prompting you.
- Without auto mode (or with that setting off): commands outside the built-in read-only set prompt for approval.
- In interactive sessions started with bypass permissions available: planning commands run without checks.

When Claude needs to understand the codebase while planning, it delegates research to the built-in read-only **Plan** subagent, so exploration output lives in a separate context window.

### Entering and leaving

| Action | How |
|---|---|
| Enter mid-session | `Shift+Tab` until the status bar shows `⏸ plan mode on` |
| Enter with a task | `/plan migrate date handling from moment to date-fns` |
| Start a session in plan mode | `claude --permission-mode plan` |
| Make it a project default | `"permissions": {"defaultMode": "plan"}` in `.claude/settings.json` |
| Leave without approving | `Shift+Tab` again (when no approval prompt is open) |
| Claude switches itself | It can call `EnterPlanMode` when it judges a task needs design first |

### The plan file

The plan is written to a Markdown file, by default in `~/.claude/plans/` (named after your prompt, e.g. `fix-auth-race-snug-otter.md`), or in a project folder you choose with the `plansDirectory` setting (e.g. `"./plans"`, resolved relative to the project root). Because the plan lives on disk, **it is re-injected after compaction**, which is why the large-codebase guide recommends planning first for cross-package changes: the plan survives where conversation history may not.

### Reviewing and approving

When the plan is ready, Claude calls `ExitPlanMode`, which presents it and asks how to proceed:

- **Yes, and use auto mode**: approve and continue in auto mode (reads "Yes, auto-accept edits" when auto mode is unavailable).
- **Yes, manually approve edits**: approve, then review every edit.
- **No, keep planning**: stay in plan mode and say what to change.

Press **`Ctrl+G`** to open the plan in your editor and change it directly before approving; your edits become the plan. With `showClearContextOnPlanAccept` enabled, an extra first option approves and **clears the planning context**, so implementation starts lean from the plan alone. Two key details: at the approval prompt, `Shift+Tab` *approves* the plan (press `Esc` first if you meant to leave plan mode), and accepting a plan gives an unnamed session a title based on the plan.

```text
> /plan add per-merchant refund limits enforced at refund creation

● Plan subagent: researching refund flow…
● Read(src/services/refund-service.ts) · Read(db/schema/merchants.sql) · Search("refund_limit")

  ## Plan: per-merchant refund limits
  1. Migration 0142: add merchants.refund_limit_cents BIGINT NULL (null = no limit)
  2. RefundService.create: sum refunds in rolling 24h; reject with RefundLimitExceeded (HTTP 422)
  3. Admin API: PATCH /merchants/:id accepts refund_limit_cents (validate >= 0)
  4. Tests first: service unit tests (under/at/over limit, null limit), API contract test
  5. Risks: concurrent refunds → do the sum + insert in one SERIALIZABLE transaction
  Files: 5 changed, 2 new. Out of scope: UI, notifications.

  ❯ 1. Yes, and use auto mode
    2. Yes, manually approve edits
    3. No, keep planning
  ctrl+g to edit in your editor
```

Plan approvals can be automated for trusted contexts with a `PermissionRequest` hook matching `ExitPlanMode` (see [Hooks](lesson:cc-hooks)), and the `opusplan` model alias runs planning on Opus and execution on Sonnet ([Models, effort, fast mode and permission modes](lesson:cc-models-modes)).

## Plan mode vs direct execution

Plan mode is designed for complex tasks: **large-scale changes, multiple valid approaches, architectural decisions, multi-file modifications**. Direct execution is right for **simple, well-scoped changes**. The value of plan mode is that it enables safe exploration and design before committing to changes, preventing costly rework; its cost is time and tokens on tasks that did not need it.

| Task | Choose | Why |
|---|---|---|
| Single-file bug fix with a clear stack trace | Direct | Scope and cause are known; a plan adds nothing |
| Add a date-validation conditional to one function | Direct | Well understood, one place |
| Rename a variable, fix a typo, add a log line | Direct | Describable in one sentence |
| Migrate a library used across 45+ files | **Plan** | Large scale; ordering, compatibility shims, batch strategy matter |
| Restructure a monolith module into a microservice | **Plan** | Architectural; data ownership and contracts must be designed |
| Choose between integration approaches with different infrastructure needs (webhooks vs polling vs queue) | **Plan** | Multiple valid approaches with trade-offs you must decide |
| Unfamiliar code area, unclear where the change belongs | **Plan** (or explore read-only first) | You need understanding before edits |
| Schema change with many readers of the old shape | **Plan** | Must find every reader; migration sequencing |

```mermaid
flowchart TD
  T[Task] --> A{"Describable in one sentence, one place, cause known?"}
  A -->|yes| D[Direct execution]
  A -->|no| B{"Multiple valid approaches, architectural impact, or many files?"}
  B -->|yes| P["Plan mode: explore + design, approve"]
  B -->|unsure| X["Explore read-only (Explore subagent), then decide"]
  X --> B
  P --> I["Implement the approved plan with direct execution"]
```

The best pattern for big work **combines both**: plan mode for investigation and design, then direct execution (auto or acceptEdits) to implement the approved plan. For example: plan a library migration in plan mode, approve, then let Claude execute the planned batches with tests after each.

:::exam Plan mode vs direct execution
CCAR-F 3.4 skills to recognize instantly:
- **Plan mode** for architectural implications: microservice restructuring, library migrations affecting 45+ files, choosing between integration approaches with different infrastructure requirements.
- **Direct execution** for well-understood changes: a single-file bug fix with a clear stack trace, adding a date-validation conditional.
- **Combine**: plan for investigation, direct execution for implementation.
- **Explore subagent** for verbose discovery phases, so the main context is not exhausted during multi-phase tasks.
Typical distractors: "start in direct execution and switch to plan mode only if problems appear" for a task already known to be large; "use plan mode for every change to be safe"; "skip planning because the model is capable".
:::

## Keeping the main context clean during exploration

Exploration is the noisiest phase: grep results, file reads, test logs. Even with a 1M-token window, irrelevant history costs money and attention on every later turn. Tools for keeping it clean:

- **Explore subagent**: Claude delegates broad searches to the built-in read-only Explore agent automatically, and you can ask explicitly ("use the Explore agent, very thorough, to map every consumer of the events table"). Only the summary returns.
- **Plan subagent** does the same during plan mode.
- **Write findings down**: ask Claude to record key findings in the plan or a notes file, so a later `/compact` or `/clear` cannot lose them.
- **Compact between phases**: `/compact keep the approved plan and the list of call sites` before implementation, or approve with the clear-context option.

Large-codebase techniques (scratchpad files, phase summaries, parallel investigators) are covered in [Understanding large and unfamiliar codebases](lesson:cc-codebase-exploration).

## Keeping scope tight

Plans drift and implementations sprawl unless you bound them:

- **Put an "Out of scope" section in the plan** and keep it there when editing with `Ctrl+G`.
- **One feature per session**; `/clear` between unrelated tasks.
- **Name the files Claude may touch** for surgical changes ("only src/auth/session.ts and its test").
- **Define done** in the plan: tests, typecheck, a manual check.
- **Check against the plan**: "before committing, compare the diff with the approved plan and list any deviations".
- **Watch for gold-plating**: when a reviewer is asked to "find problems", it always finds something; ask for correctness gaps and skip style.

## The commit phase

```text
> tests and typecheck pass. commit with a conventional message referencing the plan,
  push a branch, and open a PR whose description summarizes the plan and lists the test evidence
● Bash(git checkout -b feat/merchant-refund-limits)
● Bash(git add -A && git commit -m "feat(refunds): enforce per-merchant refund limits ...")
● Bash(gh pr create --title "..." --body "...")
  ⎿ https://github.com/acme/payments/pull/912
```

Claude Code adds attribution to commits and PRs by default (configurable with `attribution`), and links the session to the PR so `claude --from-pr 912` finds it later.

:::pitfall Planning a typo fix, coding a migration blind
The two failure modes mirror each other. Plan mode for a one-line fix wastes minutes and tokens; direct execution for a 45-file migration produces a sprawling diff whose approach you never agreed to and must now unwind. Ask "could I describe the full change in one sentence?" before you start.
:::

:::key
- Canonical loop: explore (no edits) → plan (approach, files, risks, verification) → code (with checks) → commit.
- Plan mode blocks source edits until approval; enter with Shift+Tab, `/plan <task>` or `--permission-mode plan`.
- The plan is a file (`~/.claude/plans/` or `plansDirectory`), editable with Ctrl+G and re-injected after compaction.
- Approval options: auto mode, manually approve edits, keep planning; Shift+Tab at the prompt approves.
- Plan for large-scale, multi-approach, architectural, multi-file work; direct execution for simple, well-scoped fixes; combine them for big changes.
- Use Explore/Plan subagents and written notes to keep verbose discovery out of the main context.
:::

```quiz
[
  {"q": "A team must replace their HTTP client library, which is imported in 52 files, with different retry and timeout semantics. How should they approach it in Claude Code?", "options": ["Direct execution file by file, fixing breakage as it shows up", "Plan mode to design the migration, then execute the plan", "Direct execution first, switching to plan mode only if stuck", "Have five subagents each edit ten files with no shared plan"], "answer": 1, "explain": "A library migration affecting 45+ files with semantic differences is a large-scale, multi-file change with design choices; plan first, then implement the approved plan with direct execution."},
  {"q": "A stack trace points to a null dereference on line 88 of one file, and the fix is a guard clause. What is the appropriate mode?", "options": ["Plan mode, so the fix is reviewed first", "Direct execution of the single-file fix", "An Explore subagent to map the repo", "Plan mode with the opusplan alias on"], "answer": 1, "explain": "Well-understood, single-file changes with a clear stack trace suit direct execution; plan mode would add overhead without value."},
  {"q": "You are at the plan approval prompt and press Shift+Tab intending to leave plan mode. What happens?", "options": ["Plan mode exits and the plan is discarded", "The plan is approved and implementation starts", "Nothing happens until you press Esc twice", "The plan opens in your external editor"], "answer": 1, "explain": "At the plan approval prompt Shift+Tab approves the plan. Press Esc first to dismiss the prompt if you meant to leave plan mode."},
  {"q": "Why does the large-codebase guide recommend plan mode for long cross-package changes specifically?", "options": ["Plan mode raises the context window to 2M tokens", "The plan file is re-injected after each compaction", "Plan mode disables auto-compaction for the session", "Plan mode runs every edit inside a separate worktree"], "answer": 1, "explain": "Plan mode writes the plan to a file, and Claude Code re-injects it after compaction, so the plan survives where conversation history may be summarized away."},
  {"q": "During a multi-phase task, the discovery phase will read hundreds of files. How do you protect the main conversation's context?", "options": ["Read every file in the main session, then /clear", "Delegate discovery to the Explore subagent", "Turn off auto memory before discovery starts", "Increase effort to max for the discovery phase"], "answer": 1, "explain": "The Explore subagent isolates verbose discovery output in its own context and returns a summary. /clear afterwards would also discard the findings."}
]
```

```flashcards
[
  {"front": "Canonical Claude Code workflow", "back": "Explore → Plan → Code → Commit"},
  {"front": "Three ways to enter plan mode", "back": "Shift+Tab (until ⏸ plan mode on), `/plan <task>`, `claude --permission-mode plan`"},
  {"front": "Where plan files are stored", "back": "`~/.claude/plans/` by default, or the project folder set in `plansDirectory`"},
  {"front": "Edit the plan before approving", "back": "`Ctrl+G` opens it in your default editor"},
  {"front": "Plan approval options", "back": "Yes, and use auto mode · Yes, manually approve edits · No, keep planning (+ optional clear-context option)"},
  {"front": "Tool Claude calls to present a plan", "back": "`ExitPlanMode` (EnterPlanMode to switch in)"},
  {"front": "When plan mode fits", "back": "Large-scale changes, multiple valid approaches, architectural decisions, multi-file modifications"},
  {"front": "When direct execution fits", "back": "Simple, well-scoped changes, e.g. single-file bug fix with a clear stack trace"},
  {"front": "Subagent that researches during plan mode", "back": "The built-in read-only Plan subagent"},
  {"front": "Why plan files help long sessions", "back": "Re-injected from disk after compaction"}
]
```
