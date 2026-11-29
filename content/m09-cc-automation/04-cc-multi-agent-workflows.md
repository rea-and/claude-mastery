---
id: cc-multi-agent-workflows
title: "Multi-agent workflows in Claude Code"
minutes: 35
level: advanced
certs: ["CCAR-F:1.2", "CCAR-F:1.6", "CCAR-F:4.6", "CCDV-F:agents", "CCDV-F:claude-code"]
summary: "Run work that is too big or too important for one context: write and operate dynamic Workflow scripts (agent, parallel, pipeline, phase), use ultracode and agent teams deliberately, build fan-out/fan-in with independent verification passes, and know when multi-agent is the wrong answer."
---

One Claude session has one context window and one line of reasoning. That limit hurts in three situations. The task is **wide**, such as auditing 300 route handlers, where one context fills up and attention dilutes. The task is **high-stakes**, such as a security finding you'll act on, where one pass's plausible-but-wrong answer goes unchallenged. Or the task is **repeatable**, such as the same review on every branch, where you want the orchestration to be a reviewable artifact rather than Claude's improvisation. Claude Code offers several multi-agent mechanisms for these cases. This lesson is about choosing between them and running them well, especially **dynamic workflows**: JavaScript scripts that orchestrate dozens to hundreds of subagents.

:::note Scope
The architecture theory lives in [Multi-agent architecture](lesson:agents-multi-agent): hub-and-spoke, context passing, result aggregation. The worker primitive (`.claude/agents/*.md`, built-in Explore/Plan agents, briefs, forks) is covered in [Subagents](lesson:cc-subagents). Running several sessions yourself in worktrees is covered in [Parallel work](lesson:cc-parallel-worktrees). This lesson builds on those.
:::

## Who holds the plan?

Every Claude Code multi-agent option is a set of Claude workers. They differ in **who decides what runs next** and **where intermediate results live**:

| | Subagents | Agent teams | Dynamic workflows |
|---|---|---|---|
| What it is | A worker Claude spawns via the Agent tool | A lead session supervising peer sessions | A script the runtime executes |
| Who decides what runs next | Claude, turn by turn | The lead, turn by turn | The script |
| Intermediate results | Claude's context window | A shared task list + messages | Script variables |
| Repeatable unit | The worker definition | The team definition | The orchestration itself |
| Scale | A few per turn (20 concurrent by default) | A handful of long-running peers | Dozens to hundreds per run (16 concurrent by default, 1,000 per run) |
| Interruption | Restarts the turn | Teammates keep running | Resumable in the same session |
| Status | GA | Experimental, off by default | Paid plans and API, Bedrock, Vertex, Foundry |

The key shift with workflows: **the plan moves into code**. With subagents, every result lands in the coordinator's context, and the coordinator decides the next step by reasoning about it. That is flexible, but it costs context and is non-deterministic. In a workflow, the loop, branching and fan-out are plain JavaScript. Intermediate results stay in variables, and Claude's context only receives the final return value.

```mermaid
flowchart LR
  subgraph S["Subagents: model-driven"]
    C1[Coordinator context] -->|Agent call| W1[Worker]
    W1 -->|summary into context| C1
    C1 -->|decides next| W2[Worker]
    W2 -->|summary into context| C1
  end
  subgraph WF["Workflow: script-driven"]
    SC[Script variables] --> P1[agent x N]
    P1 --> SC
    SC --> P2[verify x M]
    P2 --> SC
    SC -->|final return only| CTX[Claude context]
  end
```

:::exam
CCAR-F 1.2 and 1.6 test whether you match the orchestration style to the task. Use **fixed sequential pipelines / prompt chaining** for predictable multi-aspect work (per-file passes, then an integration pass). Use **dynamic adaptive decomposition** for open-ended investigation. Code-driven fan-out (a workflow) is the Claude Code realisation of the first, and a coordinator spawning subagents as it learns is the second. A frequent distractor is "give one agent all the tools and a bigger context window". Larger windows don't fix attention dilution, and more tools degrade tool selection.
:::

## Dynamic workflows

You rarely write a workflow from scratch. Claude writes the script for your task, and a runtime executes it **in the background** while your session stays responsive. There are three ways in:

1. **Ask in the prompt.** Use "use a workflow to …" or the keyword `ultracode`:
   ```text
   ultracode: audit every API endpoint under src/routes/ for missing auth checks
   ```
   The keyword counts as an opt-in only in prompts you type yourself (terminal, IDE, Remote Control, or an SDK app that stamps input as `origin: {kind: "human"}`). It does **not** trigger from `claude -p` prompts, scheduled-task prompts, or PR comments relayed into the session, so untrusted text can't launch a fleet. Put it in backticks to use the word literally.
2. **Turn on ultracode for the session.** `/effort ultracode` (or `claude --effort ultracode`, which also sets effort to `xhigh`) makes Claude plan a workflow for *every substantive task*. A single request may become three workflows: understand, change, verify. Expect much higher token use. While ultracode is on, the `Large workflow` warning, the concurrent-subagent limit and the first-launch approval in auto mode are all skipped. Turn it off with `/effort ultracode off`. The `ultracode` setting makes it the default.
3. **Run a named workflow**: the bundled `/deep-research <question>` (web fan-out, cross-checked and voted claims, cited report), one you saved, or one from a plugin (`/plugin-name:workflow-name`).

### Approval and permissions

Before a run, the CLI shows the planned phases with **Yes, run it** / **View raw script** / **No**, and `Ctrl+G` opens the script in your editor. In auto mode you're asked on the first launch only. In Manual and acceptEdits mode you're asked every run unless you chose "don't ask again" for a named workflow. In `claude -p` and the Agent SDK nobody is prompted. The `Workflow` tool call goes through normal permission evaluation, so allow it with a rule:

```json title=".claude/settings.json"
{
  "permissions": {
    "allow": ["Workflow(review-branch)", "Read", "Grep", "Glob", "Bash(npm test *)"]
  }
}
```

`Workflow` alone allows every workflow, and `Workflow(<name>)` allows one saved workflow. The subagents a workflow spawns use your permission rules, so **pre-allow the tools they'll need** or a 40-agent run will stall on prompts. In auto mode, prompts computed by the script don't count as requests from you when the classifier reviews subagent actions.

### The script API

A saved workflow is a `.js` file that starts with a pure-literal `meta` block, followed by a body with top-level `await`:

| Hook | Semantics |
|---|---|
| `agent(prompt, opts?)` | Spawn one subagent. Returns its final text, or a validated object if `opts.schema` (JSON Schema) is given. Returns `null` if stopped or on an unrecoverable API error. Options: `label`, `phase`, `schema`, `model`, `effort`, `isolation: 'worktree'`, `agentType`, `stallMs` |
| `pipeline(items, stage1, stage2, …)` | Each item flows through all stages independently with **no barrier**. Stages receive `(prevResult, originalItem, index)`. A throwing stage turns that item into `null` |
| `parallel(thunks)` | Run tasks concurrently and wait for **all** of them (a barrier). Never rejects. Failed thunks become `null` |
| `phase(title)` | Group the following agents under a title in the progress view |
| `log(message)` | Narrator line above the progress tree |
| `args` | Input passed at invocation (`Run /triage-issues on 1024, 1025`) |
| `budget` | `total`, `spent()`, `remaining()` against a "+500k"-style token target, which is a hard ceiling |
| `workflow(nameOrRef, args?)` | Run another workflow inline (one level of nesting) |

Constraints worth memorising: it is plain JavaScript (no TypeScript annotations, no `import()`, no filesystem or shell from the script itself, since agents do the work). `Date.now()`, `Math.random()` and argument-less `new Date()` **throw** so that a resumed run replays deterministically, so pass timestamps via `args`. A single `parallel`/`pipeline` call accepts up to 4,096 items, with up to 16 concurrent agents by default (`CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS`, 1–256) and 1,000 agents per run. A schema'd agent that still fails validation after five attempts errors (`MAX_STRUCTURED_OUTPUT_RETRIES`).

### A complete review workflow: fan-out, verify, fan-in

This is the multi-pass review architecture from CCAR-F 4.6, written as a workflow. It runs per-file local passes, then an **independent** adversarial verification of each finding, then a cross-file integration pass, then synthesis.

```javascript title=".claude/workflows/review-branch.js"
export const meta = {
  name: 'review-branch',
  description: 'Per-file review, adversarial verification, cross-file integration pass',
  whenToUse: 'Before opening a PR with more than a handful of changed files',
  phases: [
    { title: 'Scope', detail: 'list changed files' },
    { title: 'Local review', detail: 'one reviewer per file' },
    { title: 'Verify', detail: '3 independent skeptics per finding' },
    { title: 'Integration', detail: 'cross-file data flow' },
  ],
}

const FINDINGS = {
  type: 'object', required: ['findings'],
  properties: { findings: { type: 'array', items: {
    type: 'object', required: ['file', 'line', 'category', 'severity', 'claim', 'evidence'],
    properties: {
      file: { type: 'string' }, line: { type: 'integer' },
      category: { type: 'string', enum: ['bug', 'security', 'data-loss', 'concurrency'] },
      severity: { type: 'string', enum: ['critical', 'high', 'medium'] },
      claim: { type: 'string' }, evidence: { type: 'string' },
    } } } },
}
const VERDICT = {
  type: 'object', required: ['refuted', 'reason'],
  properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } },
}

phase('Scope')
const base = (args && args.base) || 'origin/main'
const scope = await agent(`Run git diff --name-only ${base}...HEAD and return the changed source files (exclude lockfiles, generated code, snapshots).`, {
  schema: { type: 'object', required: ['files'], properties: { files: { type: 'array', items: { type: 'string' } } } },
  effort: 'low',
})
if (!scope || scope.files.length === 0) return 'No reviewable changes.'
log(`${scope.files.length} files in scope`)

const CRITERIA = `Report ONLY: logic bugs, security vulnerabilities, data loss, race conditions.
Do NOT report: style, naming, missing comments, patterns used consistently elsewhere in the repo.
Each finding must cite the exact line and quote the code that proves it.`

// Local passes and per-finding verification flow item-by-item: no barrier needed.
const perFile = await pipeline(scope.files,
  file => agent(`Review ${file} in the diff against ${base}.\n${CRITERIA}`, { phase: 'Local review', label: file, schema: FINDINGS }),
  async result => {
    const kept = []
    for (const f of (result ? result.findings : [])) {
      const votes = await parallel([0, 1, 2].map(i => () =>
        agent(`Skeptic #${i + 1}. Try to REFUTE this finding by reading the code yourself. Default to refuted=true if you cannot confirm it.\n${JSON.stringify(f)}`,
          { phase: 'Verify', label: `${f.file}:${f.line} #${i + 1}`, schema: VERDICT })))
      const upheld = votes.filter(Boolean).filter(v => !v.refuted).length
      if (upheld >= 2) kept.push(f)
    }
    return kept
  },
)
const local = perFile.filter(Boolean).flat()

// Integration pass genuinely needs ALL files at once, so it runs after the barrier above.
phase('Integration')
const integration = await agent(`These files changed together: ${scope.files.join(', ')}.
Look only for cross-file issues: broken contracts between caller and callee, inconsistent validation, data-flow bugs across modules.
${CRITERIA}`, { schema: FINDINGS, effort: 'high' })

return { verified_local: local, integration: integration ? integration.findings : [] }
```

Design points this example demonstrates:

- **Explicit criteria, not "be conservative".** The reviewer prompt lists categories to report and to skip. That is what reduces false positives (CCAR-F 4.1). Confidence-based filtering alone doesn't.
- **Independent verification.** The skeptics never saw the reviewer's reasoning. An instance without the generator's context is more likely to catch its mistakes than self-review or more thinking in the same context.
- **Per-file plus integration passes.** Splitting avoids attention dilution and contradictory findings across a 14-file PR. The separate integration pass catches what per-file passes structurally can't.
- **`pipeline` by default, barrier only when needed.** Item A can be in verification while item B is still being reviewed. Only the integration pass needs everything.
- **Structured output.** Schemas give machine-checkable results with `file`, `line` and `evidence` kept separate from the claim, ready to post as inline comments ([CI/CD](lesson:cc-ci-cd)).
- **Cheap stages run cheaply.** `effort: 'low'` for scoping, and the expensive tier only where judgment matters.

Other shapes Claude commonly writes: **migrate** (discover sites, then transform each with `isolation: 'worktree'` so parallel edits don't conflict, then verify each), **fix-until-green** ("run `tsc --noEmit`, fix, repeat until it passes or two rounds make no progress"), **loop-until-dry** discovery (keep finding until K rounds yield nothing new) and **judge panels** (N independent plans from different angles, scored by parallel judges).

### Operating a run

- **Watch**: `/workflows` lists runs. Drill into phases and agents, `p` pauses, `x` stops an agent or the run, `r` restarts an agent, `s` saves the script.
- **Save**: to `.claude/workflows/` (shared via git) or `~/.claude/workflows/` (personal). Either way it becomes `/<name>`, and the project copy wins on name clashes. Ship workflows to other teams in a [plugin](lesson:cc-plugins)'s `workflows/` directory.
- **Resume**: completed agents return cached results on relaunch. The first agent whose prompt changed (or that failed) runs live, and **so does every agent after it**. Mid-fan-out failures therefore re-run finished siblings that start later. Leaving the session doesn't keep the run going. You resume it with `claude --resume`, then ask Claude to relaunch.
- **Stalls**: a silent agent restarts from the same prompt (up to 5 restarts). Give slow agents `stallMs`.
- **Usage limits**: on an interactive subscription session with `autoContinueAtUsageLimit`, the run pauses and continues after the reset. In `-p`, SDK and background sessions, affected agents fail instead.

## Cost, and how to keep it sane

A workflow can spend far more than the same task done conversationally. Controls:

- **Pilot on a slice**: one directory, or a narrow question. `/workflows` shows per-agent token use live.
- **Size guideline**: `workflowSizeGuideline` is `small` (<5 agents), `medium` (<10, the default except on Pro), `large` (<50) or `unrestricted`. This is advice to Claude, not a cap. A run that schedules more than 25 agents or projects more than 1.5M tokens shows a `Large workflow` warning, which is advisory only.
- **Model and effort per stage**: agents inherit the session model unless the script names one. Use lighter tiers for mechanical stages.
- **Prompt caching in fan-out**: sibling agents with identical model, effort, agent type, tools, schema and cwd share a cached prefix. Claude Code briefly holds siblings until the first response starts (`CLAUDE_CODE_WORKFLOW_PREFIX_STAGGER_MS`, default 5000 ms) so they read rather than rebuild it. See [prompt caching](lesson:ctx-prompt-caching).
- **Kill switch**: `disableWorkflows: true` (user or managed settings) or `CLAUDE_CODE_DISABLE_WORKFLOWS=1`. This also removes ultracode.

## Agent teams

Agent teams (experimental, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`) are the conversational alternative. A **lead** session spawns **teammates**, each a full Claude Code instance with its own context. They coordinate through a **shared task list** and **message each other directly**, and you can talk to any teammate. Display them in-process (arrow keys in the agent panel) or in split panes (tmux / iTerm2).

```text
Spawn three teammates to investigate the checkout latency regression:
one profiles the API, one inspects the DB query plans, one plays devil's advocate
against whichever hypothesis the others converge on. Share findings before concluding.
```

Use teams when the workers **need to talk**: competing-hypothesis debugging, cross-layer features where frontend, backend and test owners negotiate an interface, or research where peers challenge each other. The limitations are real: in-process teammates aren't restored by `/resume`, task status can lag, there is one team per session, and teammates can't spawn teammates. Teammates also **aren't isolated in worktrees**, so partition files by owner. Teams need an interactive session. Under `-p` and the SDK, Claude spawns plain subagents instead.

## Choosing, including "none of the above"

```mermaid
flowchart TD
  T[Task] --> Q1{"Fits one context and one pass is trustworthy enough?"}
  Q1 -- yes --> SOLO[Single session, maybe plan mode]
  Q1 -- no --> Q2{"Side task would flood context with output you won't reuse?"}
  Q2 -- yes --> SUB[Subagent, e.g. Explore]
  Q2 -- no --> Q3{"Workers must discuss and negotiate?"}
  Q3 -- yes --> TEAM[Agent team]
  Q3 -- no --> Q4{"Many items, deterministic shape, or needs cross-checking?"}
  Q4 -- yes --> WFL[Dynamic workflow]
  Q4 -- no --> SUB
```

**Don't go multi-agent when:**

- **The task is sequential or tightly coupled.** Ten agents editing one module produce merge conflicts and inconsistent designs. Coupled work wants one context.
- **The task is small.** Orchestration overhead (spawn, brief, summarise) dominates. A single-file bug fix doesn't need a fleet.
- **Workers would need the coordinator's context.** Subagents and workflow agents start fresh except for CLAUDE.md. If the brief would have to restate the whole conversation, do it inline or use a forked subagent.
- **You need sign-off between stages.** Workflows accept no mid-run input. Run each stage as its own workflow and review in between.
- **The quality bar is "plausible".** Fan-out without a verification stage just produces more unverified output faster. The value is in the cross-check, not the count.
- **Cost or rate limits are tight.** Every agent is a full model conversation.

:::pitfall Consensus voting that hides real bugs
"Run three identical reviews and keep only issues found by at least two" sounds rigorous. It actually suppresses genuine bugs that a single pass catches intermittently. Use voting to **refute** specific claims (skeptics trying to disprove one finding), not to require that independent finders rediscover the same bug. For discovery, use loop-until-dry or perspective-diverse finders and union the results.
:::

:::key
- Subagents = model-driven, results in context. Agent teams = peers with shared tasks and messaging (experimental). Workflows = script-driven, results in variables, dozens to hundreds of agents, resumable.
- Start a workflow with "use a workflow…" or the `ultracode` keyword (human-typed prompts only), make it session-wide with `/effort ultracode`, or run `/deep-research` or a saved `/<name>`.
- Script API: `agent()` (with `schema`, `model`, `effort`, `isolation: 'worktree'`), `pipeline()` (no barrier, the default), `parallel()` (barrier), `phase()`, `log()`, `args`, `budget`. No `Date.now()`/`Math.random()`, no imports, no direct filesystem access.
- Quality comes from structure: explicit report/skip criteria, independent verifiers without generator context, per-file passes plus an integration pass, schema'd output.
- In `-p`/SDK, allow `Workflow` or `Workflow(<name>)` and pre-allow the agents' tools. Use `disableWorkflows` to turn it off org-wide.
- Skip multi-agent for small, sequential, tightly coupled or sign-off-gated work.
:::

```quiz
[
  {"q": "A single-pass automated review of a 14-file PR gives deep feedback on some files, superficial comments on others, and contradictory verdicts on identical code. What is the best restructuring?",
   "options": ["Switch to a model with a larger context window", "Per-file local review passes plus a separate cross-file integration pass", "Run three full-PR reviews and keep findings reported by at least two", "Require authors to split PRs into 3-4 files"],
   "answer": 1,
   "explain": "The root cause is attention dilution. Focused per-file passes give consistent depth, and a dedicated integration pass catches cross-file data-flow issues. Bigger windows don't fix attention. Consensus across identical runs suppresses intermittently caught real bugs. Splitting PRs shifts the burden without fixing the system."},
  {"q": "In a workflow script, stage 2 (verify each finding) only needs the single finding produced by stage 1 for that file. Which construct should connect them?",
   "options": ["await parallel(...) for stage 1, then await parallel(...) for stage 2", "pipeline(files, reviewStage, verifyStage)", "A for-loop awaiting each agent sequentially", "Two separate workflow runs"],
   "answer": 1,
   "explain": "pipeline() has no barrier between stages. Each item proceeds independently, so wall-clock time is the slowest single chain. A parallel() barrier is justified only when a stage needs cross-item context, such as dedup across all findings or an integration pass."},
  {"q": "Your nightly `claude -p` job asks Claude to 'ultracode: audit src/ for injection bugs', but no workflow runs. Why?",
   "options": ["Workflows are unavailable in non-interactive mode", "ultracode only opts in from human-typed prompts, not -p; ask explicitly or invoke a saved workflow and allow the Workflow tool", "ultracode requires the Opus model", "The keyword must be in uppercase"],
   "answer": 1,
   "explain": "Workflows do work in -p and the SDK, but the keyword trigger is ignored for -p prompts, scheduled prompts and relayed PR comments, so untrusted text can't launch fleets. Run a named workflow and allow it with a `Workflow(<name>)` permission rule, since nobody is prompted in -p."},
  {"q": "Why does the workflow runtime make Date.now() and Math.random() throw?",
   "options": ["To prevent timing side-channel attacks between concurrently running agents that share a host", "So a relaunched run replays the same agent() calls and can reuse cached results", "Because the script runs in a browser sandbox", "To force scripts to use the budget object"],
   "answer": 1,
   "explain": "Resume works by matching the sequence of agent() prompts against saved results. Non-deterministic values would change prompts and invalidate the cache. Pass timestamps in via args instead."},
  {"q": "Which task is the WORST fit for a multi-agent approach?",
   "options": ["Migrating 400 components from JS to TS, each in its own worktree branch", "Cross-checking claims from 30 independent sources for a research report", "Renaming a function and updating its four call sites in one module", "Auditing every route handler in a large API for missing auth checks"],
   "answer": 2,
   "explain": "A small, tightly coupled edit fits in one context. Orchestration overhead and coordination risk outweigh any benefit. The other three are wide, repetitive or verification-heavy, which is where workflows earn their cost."},
  {"q": "When do agent teams beat subagents?",
   "options": ["When you need the cheapest possible parallelism for many independent, identical tasks", "When workers must share findings, challenge each other and self-coordinate", "When running under claude -p in CI, where no human is around to coordinate them", "When teammates need isolated git worktrees created for them automatically on launch"],
   "answer": 1,
   "explain": "Teams add peer messaging and a shared task list at higher token cost. Subagents are cheaper and simply report back. Teams don't spawn under -p/SDK and don't isolate teammates in worktrees."}
]
```

```flashcards
[
  {"front": "Workflow vs subagents: where do intermediate results live?", "back": "Workflow: in script variables, and only the final return reaches Claude's context. Subagents: each result returns into the coordinator's context."},
  {"front": "`pipeline()` vs `parallel()`", "back": "pipeline: per-item stage chains, no barrier (the default). parallel: runs thunks concurrently and waits for all (a barrier). Use it only for cross-item needs like dedup or integration."},
  {"front": "`agent()` options", "back": "label, phase, schema (returns a validated object), model, effort, isolation: 'worktree', agentType, stallMs. Returns null if stopped or on a terminal API error."},
  {"front": "Workflow runtime limits", "back": "16 concurrent agents by default (env, 1-256), 1,000 agents per run, 4,096 items per parallel/pipeline, no imports, no fs/shell from the script, no Date.now/Math.random."},
  {"front": "Three ways to start a workflow", "back": "Ask ('use a workflow…' or the `ultracode` keyword in a human-typed prompt); `/effort ultracode` for the session; run a named one (`/deep-research`, saved `/<name>`, plugin `/plugin:name`)."},
  {"front": "Allowing a workflow in claude -p / SDK", "back": "Permission rule `Workflow` (all) or `Workflow(<name>)`, auto mode, bypass, a PreToolUse hook returning allow, or the host's canUseTool / --permission-prompt-tool."},
  {"front": "Where saved workflows live", "back": "`.claude/workflows/` (project, shared, wins on clash) or `~/.claude/workflows/` (personal); plugins via `workflows/` dir, namespaced `/plugin:name`."},
  {"front": "Agent teams: enable and key limits", "back": "`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. One team per session, no nested teams, in-process teammates not restored by /resume, no worktree isolation, not under -p/SDK."},
  {"front": "Why independent verifiers beat self-review", "back": "The generator keeps its reasoning context and rarely questions its own decisions. A fresh instance without that context catches subtle issues more reliably than self-review instructions or more thinking."}
]
```
