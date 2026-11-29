---
id: cc-subagents
title: "Subagents"
minutes: 30
level: intermediate
certs: ["CCAR-F:1.3", "CCAR-F:2.3", "CCAR-F:5.4", "CCDV-F:claude-code", "CCDV-F:agents"]
summary: "Define, scope, brief and spawn Claude Code subagents — built-in and custom — to isolate context, parallelize work and enforce tool restrictions, and know when a subagent makes things worse."
---

A subagent is a separate Claude instance that the main conversation launches through the **Agent tool** (formerly the Task tool). It has its own context window, its own system prompt, its own tool set, and it returns only a final summary. That one property — *the main conversation sees the result, not the work* — is why subagents are the primary context-management tool in Claude Code, and why CCAR-F asks about them across three domains (spawning and context passing, tool distribution, large-codebase exploration). This lesson covers the Claude Code mechanics; the general coordinator–subagent architecture is in [Multi-agent architecture](lesson:agents-multi-agent).

## How delegation works

```mermaid
sequenceDiagram
  participant U as User
  participant M as Main conversation
  participant A as Agent tool
  participant S1 as Subagent: test-runner
  participant S2 as Subagent: Explore
  U->>M: "Fix failing tests and find all callers of parseDate"
  M->>A: Agent(subagent_type=test-runner, prompt=...)
  M->>A: Agent(subagent_type=Explore, prompt=...)
  Note over M,A: Both calls emitted in ONE response = parallel
  A->>S1: fresh context: system prompt + task message + CLAUDE.md
  A->>S2: fresh context: Explore prompt + task message
  S1-->>M: summary: 2 failures fixed, diff in src/date.ts
  S2-->>M: summary: 14 call sites with file:line
  M->>U: synthesized answer
```

1. Claude reads the **descriptions** of all available subagents (they're in its context) and decides — from your request, the descriptions, and current context — whether to delegate.
2. It calls the Agent tool with a `subagent_type`, a short `description`, and a **`prompt`**: the delegation message Claude writes. Optional parameters include a per-invocation `model` alias and `isolation: "worktree"`.
3. The subagent runs its own agentic loop with its own tools.
4. Only its final message comes back to the parent as the tool result.

The Task tool was renamed **Agent** in v2.1.63; `Task(...)` in settings and agent definitions still works as an alias. In the Agent SDK the same rule applies to a coordinator: its `allowedTools` must include the Agent (Task) tool or it cannot spawn subagents at all — see [The Claude Agent SDK](lesson:agents-agent-sdk).

## Subagents start blank — the briefing is everything

A non-fork subagent **does not inherit the parent conversation**. It doesn't see your history, the files Claude already read, or skills already invoked. Its initial context is:

| Loaded | Notes |
|---|---|
| Its own system prompt | the agent file's Markdown body (not the Claude Code system prompt) + environment details |
| Task message | the `prompt` Claude wrote when delegating |
| CLAUDE.md hierarchy | all levels — **except** built-in Explore, Plan and web-fetch, and agents with `omitClaudeMd: true` |
| Git status snapshot | not for Explore/Plan |
| Preloaded skills | full content of skills listed in its `skills` field |

Never reaching it: output style, the main session's auto memory, and any context the parent didn't write into the prompt. Each invocation is also a new instance — subagents don't share memory between calls unless you resume one (see "Resuming and persistent memory" below).

Consequence: **context must be passed explicitly in the prompt.** If a synthesis step depends on findings from two earlier subagents, the coordinator must paste those findings — ideally structured, with source metadata kept separate from content — into the synthesis subagent's prompt.

```text
Weak brief:  "Now write the report."
Strong brief:
  Goal: a 1-page summary of why checkout latency regressed in v4.2.
  Inputs (from prior agents):
    <findings source="perf-agent" file="traces/2026-11-28.json">
      p95 /checkout 420ms -> 1.9s; 78% of time in PriceService.recalc()
    </findings>
    <findings source="git-agent">
      commit a1b2c3 (Nov 26) removed memoization in recalc()
    </findings>
  Constraints: read-only; don't re-run profiling; cite file:line.
  Done when: root cause, evidence, recommended fix, open questions.
```

Brief subagents like a capable colleague who just walked in: state the goal and quality bar, what's already ruled out, the inputs, constraints, and the shape of the answer you want back. Specify *goals and criteria* rather than a rigid step list so the subagent can adapt.

:::exam No inherited context
The core CCAR-F 1.3 fact: "subagent context must be explicitly provided in the prompt — subagents do not automatically inherit parent context or share memory between invocations." Typical wrong answers: "the subagent can read the coordinator's conversation history", "enable shared memory between subagents", or "the synthesis agent will see the search agent's results automatically". The right answer passes complete prior findings directly in the subagent's prompt.
:::

## Built-in subagents

| Agent | Model | Tools | Use |
|---|---|---|---|
| **Explore** | parent's model (with subscription/Console auth, Fable sessions run it on Opus) | read-only; Write/Edit denied | fast codebase search; Claude passes a thoroughness: quick / medium / very thorough |
| **Plan** | inherits | read-only | research during [plan mode](lesson:cc-explore-plan-code) |
| **general-purpose** | inherits | every tool available to subagents | multi-step tasks that explore *and* modify |
| claude | model order | all subagent tools | catch-all; default for dispatched background sessions |
| statusline-setup / claude-code-guide / web-fetch | Sonnet / Haiku / Haiku | specialized | `/statusline`, questions about Claude Code, reading web pages |

Explore and Plan skip CLAUDE.md and git status to stay cheap. A user/project agent named `Explore` overrides the built-in (e.g., to pin it to `haiku`). To restrict built-ins: deny `Agent(Explore)` in `permissions.deny`, deny the `Agent` tool entirely, set `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1`, or in `-p`/SDK runs `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS=1`.

## Defining custom subagents

A subagent is a Markdown file with YAML frontmatter; the body is its system prompt.

| Location | Scope | Priority |
|---|---|---|
| managed settings directory `.claude/agents/` | organization | 1 (highest) |
| `--agents '<json>'` CLI flag (or a JSON file path in `-p`) | this session | 2 |
| `.claude/agents/` | project (commit it) | 3 |
| `~/.claude/agents/` | you, all projects | 4 |
| plugin `agents/` | where plugin enabled | 5 |

Directories are scanned recursively; identity comes **only** from the `name` field, not the filename or folder. Files are watched — edits apply on the next delegation without restart. `/agents` in current versions just reminds you to ask Claude or edit these directories (v2.1.197 and earlier had an interactive wizard).

### Frontmatter reference

Only `name` and `description` are required. Multi-word keys are **camelCase** (`disallowedTools`, `maxTurns`) — unlike skills' hyphenated keys — and unknown keys are silently ignored.

| Field | Purpose |
|---|---|
| `name` | unique id (≤256 chars, no `:`, can't start with `-`); hooks receive it as `agent_type` |
| `description` | **when Claude should delegate** — the routing signal |
| `tools` | allowlist (comma string or YAML list); omitted = inherit all subagent tools |
| `disallowedTools` | denylist applied first; `Bash(git push *)` here still removes all of Bash |
| `model` | `sonnet`, `opus`, `haiku`, `fable`, full ID like `claude-opus-5-5`, or `inherit` |
| `permissionMode` | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan` |
| `maxTurns` | cap on agentic turns; output marked partial, resumable |
| `skills` | skills whose **full content** is preloaded at startup |
| `mcpServers` | server names or inline configs scoped to this agent |
| `hooks` | lifecycle hooks scoped to this agent |
| `memory` | persistent memory: `user`, `project`, `local` |
| `background` | always run in background |
| `isolation` | `worktree` = temporary git worktree copy of the repo |
| `effort`, `omitClaudeMd`, `autoCompactWindow`, `color`, `initialPrompt` | effort level, skip CLAUDE.md, earlier compaction, UI color, auto-first-turn with `--agent` |

Plugin-provided agents ignore `hooks`, `mcpServers` and `permissionMode` for security. A file with no `name`, a `name` without `description`, or unparseable YAML is skipped (check with `claude --debug` or `claude plugin validate .claude/agents`).

### A complete agent definition

```markdown title=".claude/agents/migration-reviewer.md"
---
name: migration-reviewer
description: Reviews database migration files for safety before merge. Use proactively whenever a file under db/migrations/ is created or modified, or when the user asks if a migration is safe to deploy.
tools: Read, Grep, Glob, Bash(git diff *), Bash(git log *)
disallowedTools: Write, Edit
model: sonnet
permissionMode: dontAsk
maxTurns: 25
skills:
  - postgres-migration-rules
memory: project
color: orange
---

You are a senior database reliability engineer reviewing Postgres migrations
for a service with 40M-row tables and zero-downtime deploys.

## Inputs
The delegation message names the migration file(s). If it doesn't, run
`git diff --name-only origin/main...HEAD -- db/migrations/` to find them.
Check your memory for patterns flagged in earlier reviews before starting.

## Report ONLY these categories
1. Locking: ALTER TABLE that takes ACCESS EXCLUSIVE on large tables
   (adding a column with a volatile default, type changes, non-CONCURRENTLY indexes).
2. Irreversibility: DROP COLUMN/TABLE without a documented backfill or down migration.
3. Data loss: narrowing types, NOT NULL without default on populated tables.
4. Ordering: migration depends on application code not yet deployed.

Do NOT report naming, formatting, or style. If nothing qualifies, say
"No blocking issues" — an empty report is a valid result.

## Output format
For each finding:
- severity: BLOCKER | WARNING
- file:line
- what breaks in production and why (one sentence)
- the safe rewrite (SQL)
End with a one-line verdict. After finishing, record any new pattern in memory.
```

Design notes: the description says **what and when** (including "use proactively", which encourages automatic delegation); tools are least-privilege, with Bash narrowed to read-only git commands via permission-rule syntax; explicit report/skip categories keep false positives down (see [Claude Code in CI/CD](lesson:cc-ci-cd)); the output format makes the summary the parent receives compact and parseable.

### Model, permissions and effort resolution

Model order: per-invocation `model` parameter on the Agent call → the agent's `model` field → `CLAUDE_CODE_SUBAGENT_MODEL` → parent's model. Route high-volume, low-judgment work (log triage, search) to `haiku`; keep judgment-heavy review on a stronger model.

`permissionMode` only applies when the main session is in `default` or `dontAsk`. If the parent runs `bypassPermissions`, `acceptEdits` or `auto`, the subagent uses that mode; if the parent is in `plan`, the subagent stays in plan. A subagent never escalates to `bypassPermissions` on its own. Built-ins inherit the parent's permission rules.

## Tool scoping: fewer tools, better agents

`tools` is an allowlist and `disallowedTools` a denylist (applied first). MCP tools can be granted or withheld per server: `mcp__github__*` in `tools`, `mcp__github` or `mcp__*` in `disallowedTools`. Some tools are never available to subagents (`AskUserQuestion`, `EnterPlanMode`, `Workflow`, …), and background subagents get a narrower built-in set (they keep Read, Grep, Glob, Bash, Edit, Write, WebFetch, Skill, all MCP tools and a few others).

Why restrict at all?
- **Selection reliability.** An agent with 18 tools picks the wrong one more often than an agent with 4–5. Every tool description is another option to weigh.
- **Specialization.** A synthesis agent that has WebSearch will start searching instead of synthesizing. Give it only what its role needs, plus a narrow cross-role tool for frequent needs (e.g., a `verify_fact` lookup) rather than the full search stack.
- **Safety.** A reviewer without Edit/Write can't "helpfully" fix things. Note `tools: Read, Grep, Glob, Bash` still lets it modify files through Bash — narrow Bash with rules or omit it.

:::exam Tool distribution (2.3)
Expect: "The synthesis subagent keeps issuing web searches and its reports drift." Fix: restrict each subagent's `tools` to its role (remove search from synthesis; optionally add a constrained `verify_fact` tool). Distractors: "add a prompt telling it not to search" (probabilistic), "give every agent every tool for flexibility" (degrades selection), "merge all agents into one" (loses specialization and isolation).
:::

### Restricting which subagents can spawn

When an agent runs as the **main thread** (`claude --agent coordinator`), `tools: Agent(worker, researcher), Read, Bash` allowlists which subagent types it may spawn; plain `Agent` allows any; omitting `Agent` means no spawning. Inside an ordinary subagent definition the parenthesized list is ignored — listing `Agent` just enables nesting.

Nesting: subagents can spawn their own subagents up to **three layers** below the main conversation by default (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`; `1` disables nesting). At most **20** subagents run concurrently by default (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`).

## Invoking subagents

- **Automatic**: Claude matches the task to descriptions. Keep descriptions short and distinct — combined custom descriptions over 15,000 tokens trigger a startup warning; put detail in the body, which loads only when the agent runs.
- **Natural language**: "Use the migration-reviewer subagent on the new migration."
- **@-mention**: `@"migration-reviewer (agent)" check V42` (or type `@agent-migration-reviewer`); guarantees that agent runs for this task.
- **Whole session**: `claude --agent migration-reviewer` or `"agent": "migration-reviewer"` in `.claude/settings.json` — the agent's prompt *replaces* the default system prompt and its tool restrictions apply to the main thread.
- **Ad hoc**: `claude --agents '{"reviewer": {"description": "...", "prompt": "...", "tools": ["Read","Grep"], "model": "sonnet"}}'` for scripts and experiments.

### Parallel spawning

Parallelism comes from Claude emitting **multiple Agent tool calls in a single response**. Calls spread across separate turns run sequentially, each waiting for the previous result. Prompt for it explicitly when the work is independent:

```text
Research the auth, billing and notifications modules in parallel using
three separate Explore subagents. Each returns: entry points, external
dependencies, and anything touching user PII, with file:line refs.
```

Remember each subagent's summary lands in the main context — ten verbose reports can cost as much context as doing the work inline. Ask for tight, structured returns.

### Foreground, background and waiting

Subagents Claude spawns from the main conversation start in the **background** by default: you keep working, permission prompts surface in the main session naming the asking agent, and results arrive as a completion notification. With fork mode on (the default in interactive sessions), Claude can't block waiting on a subagent; set `CLAUDE_CODE_FORK_SUBAGENT=0` if you want it to wait. Under `claude -p` and the Agent SDK, Claude can wait. `/tasks` lists running and recently finished subagents and opens their transcripts.

## Forks: inheriting the conversation

A **fork** is the exception to "subagents start blank": it inherits the full conversation, system prompt, tools and model, so it reuses the parent's **prompt cache** and costs less than a fresh subagent for context-heavy work. Only its final result comes back.

| | Fork | Regular subagent |
|---|---|---|
| Context | full conversation history | fresh, prompt only |
| System prompt / tools | parent's | from its definition |
| Model | parent's | subagent model order |
| Prompt cache | shared with parent | separate |

Start one yourself with `/subtask <task>` (e.g. `/subtask draft unit tests for the parser changes so far`); Claude can also fork on its own while fork mode is on. A fork can be given `isolation: "worktree"` and can't spawn further forks. To stop forks: deny `Agent(fork)` or set `CLAUDE_CODE_FORK_SUBAGENT=0`.

Use forks to explore **divergent approaches from a shared baseline** — e.g., after a long analysis, fork twice to prototype two refactoring strategies and compare. That's the in-session cousin of the SDK's `fork_session` and CLI `--fork-session` covered in [Sessions, context window and cost](lesson:cc-sessions-context).

:::warning `context: fork` is not a fork
A skill with `context: fork` runs in a **fresh** subagent with no history — see [Skills and custom slash commands](lesson:cc-skills-commands). Only `/subtask` and Claude-initiated forks inherit the conversation.
:::

## Resuming and persistent memory

Each Agent call creates a new instance. To continue a subagent's work with its full history (tool calls, results, reasoning), ask Claude to continue it; Claude uses `SendMessage` with the agent's ID or name. Explore and Plan may not return a resumable ID — use general-purpose or a custom agent for work you'll continue. Transcripts live at `~/.claude/projects/{project}/{sessionId}/subagents/agent-{agentId}.jsonl`, survive main-conversation compaction, and are deleted after `cleanupPeriodDays` (30 by default).

The `memory` field gives a subagent a directory that survives across sessions (`project` → `.claude/agent-memory/<name>/`, recommended and committable; `user` → `~/.claude/agent-memory/<name>/`; `local` → `.claude/agent-memory-local/<name>/`). The first 200 lines / 25KB of its `MEMORY.md` load into its system prompt.

## Subagents for large-codebase exploration

CCAR-F 5.4 is about keeping the main context clean during exploration. The pattern:

```mermaid
flowchart LR
  M["Main: plan and decide"] -->|"focused question"| E1["Explore: where is X?"]
  M -->|"focused question"| E2["Explore: who calls Y?"]
  E1 -->|"file:line summary"| M
  E2 -->|"file:line summary"| M
  M -->|"brief + findings"| G["general-purpose: implement"]
  G -->|"diff summary"| M
```

- Delegate verbose discovery (grep sweeps, test logs, doc fetching) to subagents that return **distilled facts**, so the main conversation keeps room for decisions.
- Ask for structured returns (file:line, one-line claims) and persist key findings to a scratchpad file for long tasks — workflow details in [Understanding large and unfamiliar codebases](lesson:cc-codebase-exploration).
- Don't delegate what needs tight back-and-forth or shares heavy context across phases; a fresh subagent must rebuild that context, adding latency and tokens.

## When subagents hurt

| Symptom | Cause | Fix |
|---|---|---|
| Subagent re-reads everything the main thread already knew | non-fork subagent starts blank | pass findings in the brief, or use a fork |
| Main context fills with subagent reports | verbose returns ×N | demand compact structured output |
| Wrong agent picked / never delegated | overlapping or vague descriptions | one distinct "what + when" per agent; @-mention when it matters |
| Token bill spikes | every subagent is a full model session | delegate only isolatable work; cheaper models for grunt work |
| Quick fix takes minutes | delegation overhead | do small, targeted edits in the main conversation |
| Subagent "fixes" things during review | too many tools | read-only tool set |

Prefer the main conversation for iterative refinement and quick targeted changes; prefer a [skill](lesson:cc-skills-commands) when you want a reusable prompt in the main context; prefer [agent teams or Workflow scripts](lesson:cc-multi-agent-workflows) for coordinated multi-session work; prefer `/btw` for a side question about what's already in context.

:::lab Parallel exploration with a custom reviewer
1. Save the `migration-reviewer` agent above to `.claude/agents/` and a trivial migration under `db/migrations/`.
2. Ask: "Check the new migration and, in parallel, use Explore to list every query touching the `orders` table." Confirm two Agent calls appear in one response.
3. Open `/tasks` and inspect each transcript; compare with what reached the main conversation.
4. Remove `description` from the agent file and run `claude --debug`; find the skip message.
:::

:::key Key takeaways
- Subagents are spawned through the Agent tool (formerly Task); a coordinator needs that tool allowed to delegate.
- Non-fork subagents start with a blank context: pass every needed finding explicitly in the prompt.
- Delegation is description-driven — write a distinct "what + when" per agent; @-mention or `--agent` to force it.
- Scope `tools`/`disallowedTools` to the role: 4–5 relevant tools beat 18, and specialists misuse out-of-role tools.
- Emit multiple Agent calls in one response for parallelism; demand compact structured summaries back.
- Forks (`/subtask`) inherit the conversation and share the prompt cache; `context: fork` skills do not.
- Agent files: `.claude/agents/` (team) vs `~/.claude/agents/` (personal); camelCase keys; only `name` and `description` required.
:::

```quiz
[
  {"q": "A coordinator delegates to a synthesis subagent after a web-search subagent finished. The synthesis output ignores the search results. Most likely cause and fix?", "options": ["The synthesis subagent's context window is too small; switch it to a larger model", "Subagents don't inherit parent context; pass the search findings in the synthesis prompt", "Enable shared memory between subagents in settings.json so results carry over", "Run both subagents in the same turn so they share the same state"], "answer": 1, "explain": "Non-fork subagents start fresh with only their system prompt, the delegation message and CLAUDE.md. Prior findings must be passed explicitly in the prompt; there's no implicit shared memory."},
  {"q": "You want three independent module investigations to run concurrently. What must happen?", "options": ["Claude emits three Agent tool calls in a single response", "Claude spawns one subagent per turn across three consecutive turns", "You set `maxTurns: 3` on the Explore agent so it runs three at once", "You enable `isolation: worktree` for each so they run side by side"], "answer": 0, "explain": "Parallelism comes from multiple Agent calls in one response. Calls across separate turns run sequentially. maxTurns and worktree isolation don't create concurrency."},
  {"q": "A research synthesis agent was given all 18 tools of the system and keeps running web searches instead of synthesizing. Best fix?", "options": ["Add 'never search the web, only synthesize what you were given' to its system prompt", "Restrict its `tools` to synthesis needs, perhaps plus a narrow verify-fact tool", "Switch it to a stronger model that follows its role description better", "Raise its maxTurns so it finishes searching sooner and moves on to synthesis"], "answer": 1, "explain": "Scoped tool access improves selection reliability and prevents cross-specialization misuse. A prompt instruction is probabilistic; model and turn changes don't address the cause."},
  {"q": "Which statement about a skill with `context: fork` versus `/subtask` is correct?", "options": ["Both inherit the full conversation history, since both create forked subagents", "`context: fork` runs in a fresh subagent without history; `/subtask` forks and inherits it", "`/subtask` starts blank without history; `context: fork` forks and inherits the conversation", "Neither creates a subagent; both run the skill inline in the main conversation"], "answer": 1, "explain": "Despite its name, `context: fork` hands the skill content to a fresh subagent. `/subtask` creates a true fork that inherits history, tools and model and shares the prompt cache."},
  {"q": "In `.claude/agents/reviewer.md`, you write `disallowed-tools: Write, Edit` but the reviewer still edits files. Why?", "options": ["Plugin agents ignore tool restrictions, and this reviewer is loaded through a plugin", "Subagent keys are camelCase; the key is `disallowedTools`, and unknown keys are silently ignored", "disallowedTools only takes effect when the agent also sets model: inherit", "Edits come from the main conversation's permissions, which subagents can't restrict"], "answer": 1, "explain": "Subagent frontmatter keys are camelCase (`disallowedTools`, `maxTurns`), while skills use hyphenated keys. Misspelled keys are ignored without error; `claude --debug` reports unrecognized fields."},
  {"q": "When is a subagent the WRONG choice?", "options": ["Running a test suite whose verbose output you don't need in the main thread", "Enforcing a read-only tool set for a reviewer that must never edit files", "A one-line fix needing back-and-forth with you on exact wording", "Searching a large codebase for every call site of a widely used function"], "answer": 2, "explain": "Iterative, tightly coupled, quick work belongs in the main conversation; a fresh subagent adds latency and must rebuild context. The others are textbook subagent uses: isolation of verbose output, tool restriction, exploration."}
]
```

```flashcards
[
  {"front": "Tool that spawns subagents in Claude Code", "back": "`Agent` (renamed from `Task` in v2.1.63; `Task(...)` still works as an alias). Coordinators need it in allowed tools."},
  {"front": "What a non-fork subagent starts with", "back": "Its own system prompt + Claude's delegation message + CLAUDE.md (not for Explore/Plan) + git status + preloaded skills. NOT the parent's history."},
  {"front": "Required subagent frontmatter fields", "back": "`name` and `description` (keys are camelCase, e.g. `disallowedTools`, `maxTurns`)"},
  {"front": "Subagent file locations and priority", "back": "Managed > `--agents` CLI JSON > `.claude/agents/` (project) > `~/.claude/agents/` (user) > plugin `agents/`"},
  {"front": "How to get parallel subagents", "back": "Multiple Agent tool calls in a single assistant response"},
  {"front": "Built-in Explore agent", "back": "Read-only (Write/Edit denied), skips CLAUDE.md and git status, thoroughness quick/medium/very thorough"},
  {"front": "Fork vs regular subagent", "back": "Fork inherits full conversation, system prompt, tools, model and shares the prompt cache; start with `/subtask`. Regular subagent starts fresh."},
  {"front": "Restrict which subagents a main-thread agent can spawn", "back": "`tools: Agent(worker, researcher)` when running via `claude --agent`; deny specific ones anywhere with `permissions.deny: [\"Agent(name)\"]`"},
  {"front": "Default nesting depth and concurrency limits", "back": "3 layers below main (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`); 20 concurrent (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`)"},
  {"front": "Subagent model resolution order", "back": "Agent-call `model` param > definition `model` > `CLAUDE_CODE_SUBAGENT_MODEL` > parent's model"}
]
```
