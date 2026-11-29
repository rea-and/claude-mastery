---
id: cc-parallel-worktrees
title: "Parallel work: worktrees and multiple sessions"
minutes: 30
level: advanced
certs: ["CCDV-F:claude-code", "CCDV-F:agents", "CCAR-F:1.7"]
summary: "Run several Claude Code sessions at once without edit collisions using git worktrees, background tasks and agent view, and choose the right fan-out and coordination pattern for parallel work."
---

Once a single session is running smoothly, the next multiplier is parallelism: one session builds a feature while another fixes a bug, a third investigates a flaky test, and a fourth reviews the first one's diff. The obstacle is physical: two agents editing the same checkout will trample each other's files, test runs and branches. Git worktrees remove that obstacle, and Claude Code integrates them deeply (`--worktree`, subagent isolation, background sessions). This lesson covers isolation, the ways to run work in parallel, background commands and monitors, fan-out patterns, and how parallel workers coordinate. Fully orchestrated multi-agent systems (dynamic workflows, agent teams) are in [Multi-agent workflows in Claude Code](lesson:cc-multi-agent-workflows).

## Git worktrees in one minute

A worktree is an additional working directory with its own files and branch, sharing the repository's history, objects and remotes with your main checkout. Each Claude session in its own worktree edits its own copy of the files.

```mermaid
flowchart TB
  G[".git (shared history, objects, remotes)"]
  G --- M["main checkout: ~/code/app (branch: main)"]
  G --- W1[".claude/worktrees/feature-auth (branch: worktree-feature-auth)"]
  G --- W2[".claude/worktrees/fix-1234 (branch: worktree-fix-1234)"]
  M -.- S0["You, reviewing"]
  W1 -.- S1["Session 1: feature"]
  W2 -.- S2["Session 2: bug fix"]
```

## Starting Claude in a worktree

```bash
claude --worktree feature-auth      # or: claude -w feature-auth
claude -w                           # auto-generated name, e.g. bright-running-fox
claude --worktree "#1234"           # worktree at the head of PR #1234 (quote the #)
claude -w hotfix --tmux             # open it in a tmux session (iTerm2 native panes when available)
```

- The worktree is created at **`.claude/worktrees/<name>/`** on a new branch **`worktree-<name>`**. Add `.claude/worktrees/` to `.gitignore`.
- By default it branches from the repository's default branch on the remote (`worktree.baseRef: "fresh"`). Set `"worktree": {"baseRef": "head"}` to branch from your current `HEAD` (carrying unpushed commits), useful for isolating subagents that work on in-progress code. For a specific existing branch, create the worktree with git yourself.
- Interactive runs need workspace trust (run `claude` once in the repo first); `claude -p --worktree` skips the check.
- You can also say "work in a worktree" mid-session and Claude calls the **`EnterWorktree`** tool; entering a path *outside* `.claude/worktrees/` asks for approval because it moves the session's working directory and write access.

### A fresh checkout needs setup

A worktree contains only tracked files: no `.env`, no `node_modules`. Fixes:

```text title=".worktreeinclude"
.env
.env.local
config/dev-credentials.json
```

`.worktreeinclude` (gitignore syntax, at the repo root) copies matching **gitignored** files into every worktree Claude Code creates. Keep it to small files; it copies rather than links. For big directories use `worktree.symlinkDirectories` (e.g. `["node_modules"]`), and in very large repos `worktree.sparsePaths` to check out only the directories a task needs. Or put the install command in `CLAUDE.md` so Claude runs it when it lands in a fresh checkout.

### Isolation is enforced

While a session is isolated in a worktree, Claude Code blocks `Edit`/`Write`/`NotebookEdit` on paths in the main checkout, Bash commands whose working directory resolves to the main checkout, and git redirects into it (`git -C`, `GIT_DIR`, `cd ..` then git). Subagents spawned from the session inherit the same checks. Note what is *shared*: the `.git` directory, project-scope plugins, and "don't ask again" permission approvals (saved to the main checkout's `.claude/settings.local.json`).

### Cleanup and resume

On exit from an interactive worktree session:

- **Clean** (no changes, no new commits): an unnamed session's worktree and branch are removed automatically; a named session asks first.
- **Has work**: you choose keep or remove (removing deletes uncommitted work). Gitignored files like `.env` do not count as work and can be lost; copy out what you need.
- `-p` runs never prompt, so clean those up yourself: `git worktree remove <path>` (`git worktree unlock <path>` first if locked).
- Return to a kept worktree with `claude --worktree <name> --resume <session-id>`; resuming a session that ended inside its worktree puts it back there.

Subagent and background-session worktrees left behind are swept automatically once older than `cleanupPeriodDays` and holding no work.

## Ways to run work in parallel

| Approach | You get | Use when |
|---|---|---|
| **Multiple terminals with `--worktree`** | Full sessions you drive yourself, isolated checkouts | Two or three substantial tasks you want to steer |
| **Agent view** (`claude agents`, research preview) | One screen to dispatch and monitor background sessions; peek, reply, attach | Several independent tasks you hand off and check on |
| **Background a session** (`/background`, `claude --bg "task"`) | The session keeps running detached; manage with `claude attach`, `claude logs`, `claude stop` | Free your terminal without stopping work |
| **`/fork [prompt]`** | Copy of the conversation as a new background session; it moves into its own worktree before editing | Try an alternative while continuing here |
| **Subagents** (incl. `isolation: worktree`) | Delegated workers inside one session that return summaries | Side tasks and parallel research Claude coordinates |
| **`/batch <instruction>`** | 5-30 worktree-isolated subagents for one large mechanical change, each opening a PR | Codebase-wide migrations |
| **Desktop app** | Parallel sessions with built-in Git isolation and visual diff review | You prefer a GUI for many sessions |
| **Cloud sessions** (`claude --cloud`, claude.ai/code) | Parallel sessions on cloud VMs that survive your laptop closing | Long tasks that don't need local resources |

```bash
claude --bg "investigate why test_refund_concurrency is flaky; write findings to notes/flaky.md"
claude agents            # dashboard: needs input / working / completed
claude attach flaky      # open it (part of the name works)
claude logs flaky        # recent output without attaching
```

:::tip Writer and reviewer in parallel
The cheapest independent reviewer is a second session: session A implements in `.claude/worktrees/rate-limit`, session B (fresh context, read-only intent) reviews A's diff against `SPEC.md`, and you paste findings back. It is the parallel form of the pattern in [Git, GitHub and code review](lesson:cc-git-github).
:::

### Forking a conversation for parallel exploration

When two approaches should start from the same analysis (say, two testing strategies after a 40-minute investigation), fork rather than re-explore:

```bash
claude --resume payments-analysis --fork-session -n strategy-contract-tests
claude --resume payments-analysis --fork-session -n strategy-property-tests
```

Each fork gets its own session ID; the original stays intact. Combine with `--worktree` so their edits do not collide. (`/branch` does the same inside a session; `fork_session` is the Agent SDK equivalent.)

## Background commands and Monitor

Parallelism also happens *inside* one session:

- **Background Bash**: Claude starts dev servers and watch builds with `run_in_background: true`, or you press **`Ctrl+B`** on a running command. Output streams to a file Claude reads later; `/tasks` lists and stops background work. Commands that exceed their timeout move to the background automatically.
- **Monitor**: Claude writes a small watcher (or opens a WebSocket) and receives **each output line as an event** while the conversation continues: tail logs and flag errors, poll CI until it changes state, watch a directory. Deadline 5 minutes by default, up to 30.
- **Background subagents**: subagents run in the background by default; their permission prompts surface in your main session, naming the subagent. `Ctrl+X Ctrl+K` stops all background subagents.

```text
> run the full e2e suite in the background, and meanwhile refactor the date utils.
  When the suite finishes, summarize failures that touch dates.
● Bash(pnpm e2e, run_in_background: true)   ⎿ background task b3
● Read(src/utils/date.ts) …
● Monitor(tail -F e2e.log | grep --line-buffered -E "FAIL|Error")
```

## Fan-out patterns

```mermaid
flowchart LR
  P["Plan: split work into independent units (files, packages, issues)"] --> F{"Fan out"}
  F --> A1["Worker 1 (worktree)"]
  F --> A2["Worker 2 (worktree)"]
  F --> A3["Worker N (worktree)"]
  A1 & A2 & A3 --> V["Verify each: tests, lint"]
  V --> I["Fan in: merge PRs / aggregate results"]
```

1. **Scripted headless fan-out**: loop over a task list calling `claude -p` per item with a restricted tool allowlist and a turn cap. Test the prompt on two or three items, fix it, then run the rest.

```bash
for f in $(cat files-to-migrate.txt); do
  claude --bare -p "Migrate $f to the new logger API and commit. Reply OK or FAIL." \
    --allowedTools "Read,Edit,Bash(git add *),Bash(git commit *)" \
    --permission-mode dontAsk --max-turns 20 >> migrate.log
done
```

2. **`/batch`**: Claude researches, decomposes into 5-30 independent units, shows the plan, then runs one background subagent per unit in its own worktree; each implements, tests and opens a PR or reports.
3. **Worktree-isolated subagents**: a custom subagent with `isolation: worktree` always gets its own checkout, so several can edit in parallel.
4. **Many interactive sessions**: you as the coordinator, one worktree per task, agent view to watch them.

Headless flags and output parsing are covered in [Headless mode and scripting](lesson:cc-headless).

## Coordinating parallel workers through files

Parallel sessions do not share context. Coordinate through artifacts on disk (or [cross-session messaging](lesson:cc-multi-agent-workflows) when enabled):

- **A shared plan/checklist** (`PLAN.md` with one line per unit and an owner/status) that each worker updates when it finishes.
- **Handoff notes** per worker (`notes/<task>.md`): findings, decisions, open questions; the next worker or reviewer starts by reading it.
- **Interface contracts first**: when workers touch connected code, agree on the interface (types, API schema) in a committed file before fanning out.
- **Partition by file ownership**: assign disjoint files or packages to workers; overlapping edits are where parallel work fails, even with worktrees (you still have to merge).
- **Single integrator**: one session (or you) merges branches in a defined order and runs the full test suite after each merge.

## Costs and limits

Parallelism multiplies token usage: every session and subagent sends its own requests against the same plan limits or bill. By default at most 20 subagents run concurrently in a session. Before scaling out, make sure each unit is genuinely independent and has its own check; otherwise you pay N times for N conflicting answers.

:::pitfall Two sessions, one checkout
Two terminals running `claude` in the same directory: one runs `git checkout -b` while the other is mid-edit, a formatter rewrites files the other session just read, and test runs see half-applied changes. Use `claude -w <name>` for every concurrent session that edits.
:::

:::key
- `claude -w <name>` creates `.claude/worktrees/<name>/` on branch `worktree-<name>`, from the default branch (`baseRef: "head"` to branch from your HEAD).
- `.worktreeinclude` copies gitignored files (like `.env`) into new worktrees; `symlinkDirectories` and `sparsePaths` keep big repos fast.
- Isolation is enforced: no edits, commands or git redirects into the main checkout from a worktree session.
- Parallel options: multiple worktree terminals, agent view (`claude agents`, `--bg`, `/background`, `/fork`), subagents, `/batch`, Desktop, cloud sessions.
- Inside a session: background Bash (`Ctrl+B`, `/tasks`) and Monitor for event streams.
- Coordinate via files (plan checklist, handoff notes, interface contracts), partition by file ownership, and integrate in one place.
:::

```quiz
[
  {"q": "You want two Claude sessions to work on a feature and a bug fix at the same time in the same repository. What is the right setup?", "options": ["Two terminals in the same checkout on separate branches", "Start each session with claude --worktree <name>", "One session that alternates between the two tasks", "Two sessions with acceptEdits mode in one directory"], "answer": 1, "explain": "Each worktree is a separate checkout on its own branch sharing history, so concurrent edits, branch switches and test runs don't collide. Two sessions in one checkout trample each other."},
  {"q": "New worktrees fail to start the app because .env is missing. What is the cleanest fix?", "options": ["Commit .env to the repository so it is tracked", "List .env in a .worktreeinclude file at the root", "Symlink the whole repository into each worktree", "Disable worktrees and use git stash between tasks"], "answer": 1, "explain": ".worktreeinclude copies matching gitignored files into every worktree Claude Code creates, without committing secrets."},
  {"q": "Subagents must work on your unpushed feature branch state, not on origin's default branch. Which setting achieves this?", "options": ["worktree.sparsePaths set to the feature folder", "worktree.baseRef set to \"head\"", "worktree.symlinkDirectories set to .git", "isolation: none in each subagent definition"], "answer": 1, "explain": "baseRef \"fresh\" (default) branches from the remote default branch; \"head\" branches from your current local HEAD, carrying unpushed commits."},
  {"q": "After a 40-minute shared analysis, you want to evaluate two refactoring approaches independently. Which approach preserves the baseline for both?", "options": ["Continue in one session and try both approaches in turn", "Fork the analysis session twice with --fork-session", "Use /clear and redo the analysis for each approach", "Ask /btw about the second approach while doing the first"], "answer": 1, "explain": "Forking creates independent sessions from the same baseline (the CLI counterpart of fork_session); pairing each with a worktree keeps edits apart."},
  {"q": "You ran `claude -p --worktree tmp-audit` in a script. What happens to the worktree when the run ends?", "options": ["It is removed automatically when the run exits", "It stays; remove it with git worktree remove", "It is merged into main and then deleted", "It is converted into a background session"], "answer": 1, "explain": "Non-interactive runs have no exit prompt, so Claude doesn't clean up their worktrees; remove them with git worktree remove (unlocking first if needed)."}
]
```

```flashcards
[
  {"front": "Start Claude in a new worktree", "back": "`claude --worktree <name>` (or `-w`): `.claude/worktrees/<name>/` on branch `worktree-<name>`"},
  {"front": "Worktree from a pull request", "back": "`claude --worktree \"#1234\"` (quote the #) → `.claude/worktrees/pr-1234`"},
  {"front": "Copy .env into new worktrees", "back": "List it in `.worktreeinclude` (gitignore syntax) at the repo root"},
  {"front": "worktree.baseRef values", "back": "`\"fresh\"` (default: remote default branch) or `\"head\"` (your current HEAD)"},
  {"front": "Dashboard for background sessions", "back": "`claude agents` (agent view); start one with `claude --bg \"task\"`, open with `claude attach`"},
  {"front": "Copy the conversation into a background session", "back": "`/fork [prompt]` (it isolates itself in a worktree before editing)"},
  {"front": "Background a running command", "back": "`Ctrl+B`; list/stop background work with `/tasks`"},
  {"front": "Monitor tool use case", "back": "Stream each output line of a background watcher (logs, CI polling) back to Claude as events"},
  {"front": "/batch", "back": "Splits a large change into 5-30 worktree-isolated background subagents, each opening a PR"},
  {"front": "Coordinate parallel sessions without shared context", "back": "Files: shared PLAN.md checklist, per-task handoff notes, committed interface contracts"}
]
```
