---
id: cc-git-github
title: "Git, GitHub and code review"
minutes: 35
level: intermediate
certs: ["CCAR-F:4.6", "CCAR-F:3.6", "CCDV-F:claude-code", "CCDV-F:security", "CCAO-F:workflows"]
summary: "Let Claude handle commits, branches, pull requests and merge conflicts safely, and review its work properly: /code-review levels and ultra cloud review, /security-review, /simplify, and independent-instance review."
---

Most engineers who use Claude Code daily let it drive git: it writes better commit messages than most of us, opens pull requests with real descriptions, digs through history to explain why code looks the way it does, and resolves tedious rebase conflicts. The other half of the story is review. The session that wrote the code is the worst reviewer of it, because it carries the reasoning that produced it. Claude Code ships several review tools and supports an "independent reviewer" pattern that certification exams test directly (CCAR-F task 4.6). This lesson covers both.

## Git through Claude

Claude Code gives Claude two pieces of git context by default: built-in instructions for writing commits and PRs, and a **git status snapshot** (current branch, main branch, `git status`, recent commits) taken when the conversation starts. You can turn both off with `"includeGitInstructions": false` if your own skills or `CLAUDE.md` define the workflow.

### Commits

```text
> commit this
● Bash(git status && git diff --staged && git log --oneline -10)
● Bash(git add src/refunds/limits.ts src/refunds/limits.test.ts db/migrations/0142_refund_limit.sql)
● Bash(git commit -m "feat(refunds): enforce per-merchant refund limits

  Adds merchants.refund_limit_cents (nullable) and checks the rolling 24h
  refund total in RefundService.create. Over-limit requests fail with 422.

  Co-Authored-By: ...")        # default trailer; text set by the attribution setting
```

Claude reads the diff and recent history so the message matches your repo's style (state your convention in `CLAUDE.md`: "Conventional Commits; scope = package name"). Commits get a `Co-Authored-By` trailer and PR descriptions an attribution line by default; customize or remove with the `attribution` setting (`{"commit": "...", "pr": "", "sessionUrl": false}`, or `false` to hide all). Your own `CLAUDE.md` instructions about attribution take precedence over these defaults unless they are set in managed settings.

### History and archaeology

Claude is good at questions that require reading history:

- "What changed in v1.4.0?" / "Summarize the commits since the last tag, user-facing changes only."
- "Who owns the retry logic in `src/queue/`, and why was the backoff changed?" (`git log -p`, `git blame`, `gh pr view`)
- "Find the commit that introduced the double-charge bug" (Claude can drive `git bisect` with a test script).

### Branches and pull requests

With the `gh` CLI installed and authenticated, Claude creates branches, pushes, and opens PRs with no extra explanation:

```text
> create a PR for these changes
● Bash(git checkout -b feat/refund-limits && git push -u origin feat/refund-limits)
● Bash(gh pr create --title "feat(refunds): per-merchant refund limits" --body "$(cat <<'EOF'
  ## Summary ...
  ## Test evidence
  pnpm vitest run src/refunds → 24 passed
  EOF
  )")
  ⎿ https://github.com/acme/payments/pull/912
```

- The session is **linked to the PR** when Claude creates it (`gh pr create`, or `glab mr create` for GitLab). Later, `claude --from-pr 912` opens the session picker filtered to it, or paste the PR URL into the `/resume` search.
- While your branch has an open PR, the footer shows a **PR badge** with review state (green approved, yellow pending, red changes requested, gray draft).
- Ask Claude to read and address review comments ("read the review comments on PR 912 and fix the ones about validation"); the old `/pr-comments` command was removed in favor of plain requests.
- For the GitHub App, Actions and `@claude` mentions see [Claude Code in CI/CD](lesson:cc-ci-cd); for unattended PR babysitting see [PR babysitting, loops and schedules](lesson:cc-pr-automation).

### Resolving merge conflicts

```text
> rebase on origin/main and resolve conflicts. For each conflict, explain what each side
  intended before choosing; keep both behaviors where they're compatible; run the tests after.
● Bash(git fetch && git rebase origin/main)
  ⎿ CONFLICT (content): Merge conflict in src/refunds/refund-service.ts
● Read(src/refunds/refund-service.ts)
  Ours: added the refund-limit check. Theirs (main): extracted validation into validateRefund().
  Resolution: move the limit check into validateRefund() so both changes survive.
● Edit(src/refunds/refund-service.ts)
● Bash(pnpm vitest run src/refunds && git add -A && git rebase --continue)
```

The key is asking Claude to state **each side's intent** before resolving, so it merges semantics rather than picking a side, and to verify with tests. Keep an eye on lockfiles and generated files: regenerate them rather than hand-merge.

:::warning Destructive git commands
Auto mode's classifier blocks force pushes over other people's work by default, but for anything that must never happen (pushing to `main`, `git reset --hard` on shared branches), use an `ask` or `deny` rule such as `"ask": ["Bash(git push *)"]` and protect branches on the server. Checkpoints do not undo pushed commits.
:::

## Reviewing Claude's diffs yourself

Before anything is committed, look at what changed:

- **`/diff`** in the session: changed files with line counts, per-file diffs, and **per-turn views** (`T1`, `T2`...) of exactly what each prompt changed. In fullscreen it is a live side panel with an `ask` button that attaches one file's diff to your next prompt.
- **`git diff`** / your IDE: the VS Code extension and JetBrains plugin open Claude's changes in the IDE diff viewer.
- **acceptEdits mode** suits "let it edit, I'll review the diff after"; **Manual mode** shows each edit inline before it lands.

Ask for a self-summary that is easy to check: "list every file you changed with a one-line reason, and anything you were unsure about".

## Built-in review commands

| Command | What it does | When |
|---|---|---|
| `/code-review [level] [flags] [target]` (alias `/review`) | Reviews for **correctness bugs** (plus cleanup at some levels) in a **fresh background subagent** with its own context | Before every PR |
| `/code-review ultra` | Deep **multi-agent review in a cloud sandbox** (ultrareview) | High-stakes changes |
| `/security-review` | Reviews the branch diff against origin's default branch for injection, auth issues, data exposure | Anything touching auth, input handling, secrets |
| `/simplify [target]` | Four parallel agents for reuse, simplification, efficiency, abstraction level; **applies fixes**; does not hunt bugs | Cleanup after it works |
| `/verify` | Builds and runs the app to observe the change working | Behavior the tests don't cover |

### `/code-review` in detail

```text
/code-review                         # current branch vs upstream + uncommitted changes
/code-review high 1234               # PR #1234 at high effort
/code-review low --fix               # few, high-confidence findings, then apply them
/code-review main...my-feature       # one branch against another
/code-review HEAD~15..HEAD           # last 15 commits
/code-review src/auth --comment      # a path; post findings as inline PR comments
/code-review --max-findings all      # report every finding instead of the usual limit
```

- **Effort trades coverage for confidence**: `low` reports only the findings it is most confident in (fewer false positives); `medium` through `max` broaden coverage. With no level typed, it **reuses the last level you typed** (even from an earlier session), or the session's effort if you never typed one.
- `--fix` applies findings through your permission mode. Because the review runs as a **background subagent**, its edits are outside your checkpoints: `/rewind` won't undo them; use git.
- `--comment` posts inline comments on a GitHub PR (or a note on a GitLab MR via `glab`).
- The review follows your **`CLAUDE.md`** (also in `-p` runs). It does not read `REVIEW.md`, which configures the separate managed Code Review service.
- Claude can start a review on its own when you ask in plain words; set `"skillOverrides": {"code-review": "user-invocable-only"}` to allow only manual invocation.

### Ultra: cloud multi-agent review

`/code-review ultra` (alias `/ultrareview`) runs a deeper, multi-agent review in a cloud sandbox, comparing your branch against the default branch plus uncommitted changes. It requires a claude.ai login, includes **3 free runs on Pro, Max and Ultra** and then needs usage credits, and is unavailable on Bedrock, Agent Platform, Foundry, with Zero Data Retention or the HIPAA configuration (where it falls back to a local review). `--post` preselects posting findings to a github.com PR; `claude ultrareview` runs it from scripts and waits for findings.

## Independent-instance review

Why does `/code-review` use a fresh subagent? Because **self-review is weak**: a model that just generated code retains the reasoning that produced it, so in the same session it tends to confirm its own decisions. An independent instance, without the generator's context, catches subtle issues that "now review your work carefully" or extra thinking in the same session misses.

```mermaid
flowchart LR
  subgraph S1["Session A: writer"]
    W["Implements feature from SPEC.md"]
  end
  subgraph S2["Session B or subagent: reviewer (fresh context)"]
    R["Reviews diff against SPEC.md, read-only tools"]
  end
  W -->|"diff + SPEC.md only"| R
  R -->|"findings: correctness gaps, confidence"| W
  W --> F["Fix, re-run tests"]
```

Ways to get an independent reviewer in Claude Code:

1. **`/code-review`**: a fresh subagent that never saw your conversation.
2. **A custom reviewer subagent** with read-only tools, enforced by the harness:

```markdown title=".claude/agents/reviewer.md"
---
name: reviewer
description: Reviews changed files against the spec they were built from. Use after implementing a feature, before opening the PR.
tools: Read, Grep, Glob
---
You're reviewing code you didn't write. Compare the changed files against the spec you're given,
check that every requirement is implemented and the listed edge cases have tests,
and report only the gaps that affect correctness. Skip style. For each finding give
file:line, the failure scenario, and your confidence (high/medium/low).
```

3. **A second session**: one session writes the rate limiter; another reviews `@src/middleware/rateLimiter.ts` against `@SPEC.md` without having watched it being written; paste the findings back. Same idea as `/code-review`, with you carrying the messages.
4. **In CI**: an independent `claude -p` review job on every PR ([Claude Code in CI/CD](lesson:cc-ci-cd)).

Two refinements from CCAR-F 4.6:

- **Multi-pass review for large changes**: split a big multi-file review into **per-file passes** for local issues plus a separate **cross-file integration pass** for data flow between modules. One giant pass suffers attention dilution and can produce contradictory findings.
- **Confidence per finding**: have the reviewer self-report confidence alongside each finding so you can route high-confidence ones to automatic fixing and low-confidence ones to a human.

And one warning from Anthropic's best-practices guide: **a reviewer asked to find problems will always find something**. Tell it to report correctness gaps and skip style, or you will end up with extra abstraction layers and tests for impossible cases.

:::exam Independent review
CCAR-F 4.6 knowledge: **self-review limitations** (the generating session retains its reasoning context and is less likely to question its decisions); **independent review instances outperform self-review instructions or extended thinking**; **multi-pass review** (per-file local passes + cross-file integration pass). CCAR-F 3.6 restates it for CI: the session that generated code is less effective at reviewing its own changes than an independent instance. Distractors: "ask the same session to review its work more carefully", "enable max effort for self-review", "one review pass over all 40 files".
:::

## A complete ship sequence

```text
> /diff                                  # eyeball the change
> /code-review high                      # independent correctness review (background)
> /security-review                       # touches auth → security pass
  ● 1 finding: refund amount not validated as positive (high confidence)
> fix the security finding; ignore the cleanup suggestions
> /simplify src/refunds                  # optional cleanup, applies fixes
> run the full test suite and show me the output
> commit, push a branch, open a PR with the test evidence in the description
```

:::pitfall Reviewing in the same breath as writing
"Implement X, then review your implementation" in one prompt produces a review that mostly re-justifies the implementation. Run the review as a separate step in a fresh context (`/code-review`, a reviewer subagent, or another session).
:::

:::key
- Claude reads the diff and history to write commits in your repo's style; attribution is configurable via `attribution`.
- With `gh` installed Claude opens PRs; sessions link to PRs (`claude --from-pr <n>`), and the footer badge shows review state.
- Resolve conflicts by having Claude state each side's intent, merge semantics, and run tests.
- `/code-review [low..max|ultra] [--fix] [--comment] [target]` reviews in a fresh background subagent; `low` = fewer, higher-confidence findings.
- `/security-review` for vulnerabilities, `/simplify` for cleanup (no bug hunting), `/verify` to run the app.
- Independent review beats self-review; split large reviews into per-file and cross-file passes, ask for confidence, skip style.
:::

```quiz
[
  {"q": "A session has just implemented a complex caching layer. What gives the most reliable review of that code?", "options": ["Ask the same session to carefully review its own work", "Review it in a fresh instance without the generator's context", "Raise the effort to max and request a self-review pass", "Ask the same session to list every potential bug it can imagine"], "answer": 1, "explain": "The generating session retains its reasoning and tends to confirm its decisions. An independent instance (/code-review, a reviewer subagent or a second session) catches subtle issues self-review misses, even with more thinking."},
  {"q": "A PR changes 38 files across four modules. How should the automated review be structured to avoid diluted, contradictory findings?", "options": ["One review pass over all 38 files at the same time", "Per-file passes plus a separate cross-file integration pass", "Review only the five largest files in the change set", "Review only the files changed by the most recent commit"], "answer": 1, "explain": "Multi-pass review splits local analysis per file from a cross-file pass for data flow, avoiding attention dilution in one giant pass."},
  {"q": "You want only the findings /code-review is most confident about, with fewer false positives. Which invocation fits?", "options": ["/code-review max", "/code-review low", "/code-review ultra", "/simplify"], "answer": 1, "explain": "At low effort the review reports its most confident findings; medium through max broaden coverage. ultra is a deeper cloud review; /simplify is cleanup only."},
  {"q": "After running /code-review --fix in a terminal session, you want to undo its edits. What should you use?", "options": ["/rewind, which restores all review edits", "git, since its edits skip checkpoints", "/clear, which reverts the working tree", "Esc Esc, which undoes the last subagent"], "answer": 1, "explain": "The review runs as a background subagent whose --fix edits are applied outside your session's checkpoints, so /rewind only restores files Claude already edited in your conversation. Revert with git."},
  {"q": "What is the most effective way to have Claude resolve a rebase conflict between your feature and a refactor on main?", "options": ["Always keep 'ours' to preserve the feature work", "Have it state each side's intent, merge, then run tests", "Always keep 'theirs', since main is the single source of truth", "Abort the rebase and re-implement on a fresh branch"], "answer": 1, "explain": "Explaining both sides' intent lets Claude merge semantics (e.g. move the new check into the extracted function) instead of discarding one side, and tests verify the result."}
]
```

```flashcards
[
  {"front": "Customize or remove commit/PR attribution", "back": "`attribution` setting: `{\"commit\": \"...\", \"pr\": \"\", \"sessionUrl\": false}` or `false`"},
  {"front": "Find the session that created PR 912", "back": "`claude --from-pr 912`, or paste the PR URL into the /resume search"},
  {"front": "/code-review effort levels", "back": "low (fewest, most confident findings) … max (broadest); `ultra` = multi-agent cloud review"},
  {"front": "Where does /code-review run?", "back": "In a fresh background subagent with its own context; follows CLAUDE.md"},
  {"front": "/security-review compares what?", "back": "Your branch's diff against origin's default branch (needs an origin remote)"},
  {"front": "/simplify", "back": "Four parallel agents for reuse, simplification, efficiency, abstraction; applies fixes; doesn't hunt bugs"},
  {"front": "Why independent review beats self-review", "back": "The generator retains its reasoning context and is less likely to question its own decisions"},
  {"front": "Multi-pass review", "back": "Per-file passes for local issues + a cross-file integration pass for data flow"},
  {"front": "Ultrareview free runs", "back": "3 on Pro, Max and Ultra, then usage credits; needs claude.ai login"},
  {"front": "Read-only reviewer subagent", "back": "`.claude/agents/reviewer.md` with `tools: Read, Grep, Glob` (harness-enforced)"}
]
```
