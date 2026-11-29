---
id: ccarf-scenarios-1
title: "Scenario walk-throughs: support agent, code generation, research system"
minutes: 40
level: advanced
certs: ["CCAR-F:1.1", "CCAR-F:1.2", "CCAR-F:1.3", "CCAR-F:1.4", "CCAR-F:1.5", "CCAR-F:2.1", "CCAR-F:2.2", "CCAR-F:2.3", "CCAR-F:3.1", "CCAR-F:3.2", "CCAR-F:3.3", "CCAR-F:3.4", "CCAR-F:5.1", "CCAR-F:5.2", "CCAR-F:5.3", "CCAR-F:5.6"]
summary: "Know official CCAR-F scenarios 1-3 well enough to predict the questions: the architecture each implies, the decision points examiners probe, and the distractors that recur."
---

Each CCAR-F scenario is a fixed production context that frames about 15 items. The six are published in the exam guide, so you can study them in advance and walk in already knowing the architecture, the constraints, and where the hard decisions sit. This lesson takes scenarios 1–3 in turn: what the frame says and implies, the decision points examiners probe (mapped to task statements), the classic distractors, and practice items. Scenarios 4–6 are in [the next lesson](lesson:ccarf-scenarios-2).

---

## Scenario 1: Customer Support Resolution Agent

> You are building a customer support resolution agent using the **Claude Agent SDK**. The agent handles **high-ambiguity** requests like returns, billing disputes, and account issues. It has access to your backend systems through custom **MCP tools** (`get_customer`, `lookup_order`, `process_refund`, `escalate_to_human`). Your target is **80%+ first-contact resolution** while knowing when to escalate.
> Primary domains: 1 Agentic, 2 Tools/MCP, 5 Context/Reliability.

### What the frame tells you

- **There are two competing goals**: resolve 80%+ without a human, *and* escalate correctly. Many items trade one against the other. Escalating everything kills FCR. Handling exceptions autonomously breaks policy.
- **One tool moves money.** `process_refund` makes this a deterministic-enforcement scenario: identity verification, amount thresholds, and policy rules belong in code.
- **The tools are custom MCP tools.** That opens up questions on tool descriptions (`get_customer` vs `lookup_order` confusion), structured `isError` responses, and verbose payloads.
- **Conversations are long and multi-issue.** Expect questions on summarization losing amounts and dates, case-facts blocks, and trimming tool output.

```mermaid
flowchart TD
  U["Customer message"] --> A["Agent loop (Agent SDK)"]
  A -->|"tool_use"| G["get_customer"]
  G -->|"verified customer_id"| GATE{"Prerequisite gate (hook)"}
  GATE -->|"verified"| L["lookup_order"]
  GATE -->|"verified + amount <= limit"| R["process_refund"]
  GATE -->|"amount > limit or policy gap"| E["escalate_to_human + structured handoff"]
  L --> P["PostToolUse: trim to relevant fields, normalize dates/status"]
  P --> A
  A -->|"end_turn"| OUT["Resolution message"]
  CF["Case facts block: IDs, amounts, dates, promises"] -.->|"injected every turn"| A
```

### Decision points and what wins

| Decision point | Task | Preferred answer | Classic distractor |
|---|---|---|---|
| Agent sometimes acts before verifying identity | 1.4 | **Programmatic prerequisite**: block `lookup_order`/`process_refund` until `get_customer` returns a verified ID | Stronger system prompt; few-shot "always verify first" |
| Refunds above a policy limit | 1.5 | **PreToolUse interception** that denies and redirects to `escalate_to_human` | Prompt rule; post-hoc audit |
| Mixed date/status formats across MCP tools | 1.5 | **PostToolUse normalization** before the model sees results | Asking the model to convert formats |
| Wrong tool chosen between similar tools | 2.1 | **Rich descriptions**: inputs, example queries, boundaries, "use X instead when…" | Routing classifier; merging tools as a first step |
| Backend errors all say "Operation failed" | 2.2 | **Structured errors**: `errorCategory`, `isRetryable`, customer-safe message | Retry everything; generic error |
| Order not found vs order service down | 2.2 / 5.3 | **Distinguish valid empty from access failure** | Return `[]` for both |
| Escalation over- and under-triggering | 5.2 | **Explicit criteria + few-shot examples** in the system prompt | Sentiment thresholds; self-reported confidence; separate ML classifier |
| Customer says "I want a human" | 5.2 | **Escalate immediately**, no investigation first | "Try to resolve first to protect FCR" |
| Frustrated customer, simple issue | 5.2 | **Acknowledge, offer resolution**; escalate if they repeat the request | Escalate on frustration alone |
| Policy silent (competitor price match) | 5.2 | **Escalate**: a policy gap is a trigger | Agent improvises a policy decision |
| `get_customer` returns 3 matches for "J. Smith" | 5.2 | **Ask for another identifier** (email, order number) | Pick the most recent or most active account |
| Long chat forgets the refund amount promised earlier | 5.1 | **Case facts block** outside the summarized history | Bigger context window; summarize more often |
| Each `lookup_order` returns 40+ fields | 5.1 | **Trim to the relevant fields** (hook or tool design) | Leave it; the window is big |
| Escalation handoff to humans who can't see the chat | 1.4 | **Structured handoff**: customer ID, root cause, amount, actions taken, recommended action | Paste the full transcript; "customer needs help" |
| Message with three separate problems | 1.4 | **Decompose** into items, investigate each (in parallel), give one unified reply | Handle only the first; ask the customer to send three tickets |

### Escalation logic, precisely

Scenario 1 asks more escalation questions than any other part of the exam. The model answer:

```mermaid
flowchart TD
  S["New turn"] --> H{"Explicit request for a human?"}
  H -->|Yes| X["Escalate now with handoff summary"]
  H -->|No| P{"Policy covers this request?"}
  P -->|"No / ambiguous"| X
  P -->|Yes| C{"Within agent's authority and tools?"}
  C -->|No| X
  C -->|Yes| M{"Making progress?"}
  M -->|"No, stuck after reasonable attempts"| X
  M -->|Yes| R["Resolve autonomously (acknowledge frustration if present)"]
```

Note what's **missing** from that tree: sentiment, self-rated confidence, and "complexity" in the abstract. A complex case that policy covers and the tools can handle should be resolved. A simple-looking request that policy is silent on gets escalated.

:::pitfall The FCR trap
Options that "protect the 80% target" by delaying a requested escalation or improvising on a policy gap are always wrong. The target is FCR *while knowing when to escalate*. The fix for low FCR is calibration (criteria and examples), not suppressing legitimate escalations.
:::

### Practice items (Scenario 1)

The quiz at the end includes items in this style. Two worked ones:

**Item.** Logs show the agent sometimes calls `process_refund` twice for the same order after a timeout, because it retried a call that had actually succeeded on the backend. What best prevents duplicate refunds?
*Key:* make the refund operation **idempotent** (an idempotency key per order and refund) and return a structured error or status that says whether the earlier attempt committed. The agent can't reliably decide whether to retry without that information. **Distractor:** "Tell the agent never to retry refunds." That prompt-only rule also blocks legitimate retries of real transient failures.

**Item.** After a multi-issue chat, the human agent receiving the escalation spends 6 minutes re-asking the customer for details. Fix?
*Key:* a **structured handoff summary** passed to `escalate_to_human`: customer ID, the issues, root cause, what was tried, amounts, recommended action (task 1.4). **Distractor:** attaching the full transcript, which is slow to read and buries the facts.

---

## Scenario 2: Code Generation with Claude Code

> You are using **Claude Code** to accelerate software development. Your team uses it for code generation, refactoring, debugging, and documentation. You need to integrate it into your workflow with **custom slash commands**, **CLAUDE.md configurations**, and understand **when to use plan mode vs direct execution**.
> Primary domains: 3 Claude Code, 5 Context/Reliability.

### What the frame tells you

This scenario is mostly about **mechanics**. Unlike scenarios 1 and 3, the items here have exact-fact answers: where a file goes, which frontmatter key does what, which mode suits which task. A senior developer who uses Claude Code daily can score heavily here. Someone who has only read about it gets caught by plausible fakes.

### The configuration map you must know cold

| Need | Mechanism | Shared via git? |
|---|---|---|
| Team-wide standards always loaded | `./CLAUDE.md` or `./.claude/CLAUDE.md` | Yes |
| Personal preferences, all projects | `~/.claude/CLAUDE.md` | No |
| Personal, this project only | `./CLAUDE.local.md` (gitignored) | No |
| Package-specific instructions | `packages/x/CLAUDE.md` (loads on demand) and/or `@import` of standards files | Yes |
| Conventions for file *types* across directories | `.claude/rules/*.md` with `paths:` globs | Yes |
| Team slash command | `.claude/commands/name.md` (legacy, works) or `.claude/skills/name/SKILL.md` | Yes |
| Personal command or skill variant | `~/.claude/skills/<different-name>/` | No |
| Verbose skill isolated from the main context | `context: fork` in SKILL.md | — |
| Prompt for a missing argument | `argument-hint: "[ticket-id]"` | — |
| Check which memory files loaded | `/memory` (and `/context`) | — |

### Decision points and what wins

| Decision point | Task | Preferred answer | Classic distractor |
|---|---|---|---|
| New hire's Claude ignores team conventions | 3.1 | The conventions live in someone's `~/.claude/CLAUDE.md`. **Move them to project CLAUDE.md** | Ask the new hire to copy the file |
| Monolithic 900-line CLAUDE.md | 3.1 / 3.3 | **Split into `.claude/rules/`** topic files, path-scoped where relevant | Shorter wording in the same file |
| Package A needs API standards, package B needs data standards | 3.1 | **`@import`** the relevant standards file in each package's CLAUDE.md | Everything in root CLAUDE.md |
| "Claude behaves differently on my machine" | 3.1 | **`/memory`** to see which files loaded | Reinstall Claude Code |
| Codebase-analysis skill floods the main context | 3.2 | **`context: fork`** | `/clear` after every run |
| Developers run a skill without its required ticket ID | 3.2 | **`argument-hint`** | Long instructions in CLAUDE.md |
| Want a personal tweak of a team skill | 3.2 | Personal copy in `~/.claude/skills/` **under a new name** (a same-name personal skill would shadow the team one) | Edit the team skill in git |
| Team checklist that applies only when invoked | 3.2 | **Skill or command** (on-demand), not CLAUDE.md (always loaded) | Put the checklist in CLAUDE.md |
| Terraform conventions in only `infra/` and `modules/` | 3.3 | Rule with `paths: ["**/*.tf"]` | Two CLAUDE.md copies |
| Migrating 60 files to a new ORM | 3.4 | **Plan mode** first, then direct execution of the plan | Direct execution, fix as you go |
| One-line null check, stack trace known | 3.4 | **Direct execution** | Plan mode (wasted ceremony) |
| Discovery output fills the window mid-task | 3.4 / 5.4 | **Explore subagent** for discovery; `/compact` if already full | Bigger model |
| Prose spec for a date-format transformation keeps being misread | 3.5 | **2–3 concrete input/output examples** | Re-explain in more prose |
| Unfamiliar domain (cache invalidation) | 3.5 | **Interview pattern**: have Claude ask questions first | Ask for an implementation and iterate |
| Three bugs that interact | 3.5 | **One detailed message** covering all three | Fix one at a time |
| Long session now answers vaguely ("typically…") | 5.4 | **Scratchpad file** of findings; fresh session or `/compact`; subagents for exploration | Keep going |

:::exam Skills vs CLAUDE.md vs rules: the triangle the exam keeps probing
- **CLAUDE.md**: universal and always loaded. Commands, conventions, architecture.
- **Rules with `paths`**: conditional and automatic. They load when matching files are touched.
- **Skills**: on-demand workflows, invoked by `/name` or chosen by the model from the description.
If the stem says "automatically applies when editing X files", the answer is rules. If it says "available when someone runs it", the answer is a skill or command. If it says "every session, every developer", the answer is project CLAUDE.md.
:::

### Practice item (Scenario 2)

**Item.** Your team's `/release-notes` skill reads 200 commits and prints a long analysis before writing the notes. Developers complain that afterwards Claude's answers about their current task get worse. Most effective fix?
*Key:* add **`context: fork`** to the skill's frontmatter so the commit analysis runs in an isolated subagent and only the result comes back (task 3.2). **Distractors:** "add 'be concise'" (the reading still fills the context), "tell developers to `/clear` after running it" (that pushes the burden onto people and loses their task context), "move the logic into CLAUDE.md" (always loaded, which is worse).

---

## Scenario 3: Multi-Agent Research System

> You are building a **multi-agent research system** using the **Claude Agent SDK**. A **coordinator** delegates to specialized subagents: one **searches the web**, one **analyzes documents**, one **synthesizes findings**, and one **generates reports**. The system produces comprehensive, **cited** reports.
> Primary domains: 1 Agentic, 2 Tools/MCP, 5 Context/Reliability.

### What the frame tells you

- **Hub and spoke is a given.** The coordinator owns routing, decomposition, error handling and aggregation. Peer-to-peer subagent chat is the wrong answer.
- **"Comprehensive"** points at coverage and decomposition questions: narrow decomposition, duplicated work, refinement loops.
- **"Cited"** points at provenance questions: claim-source mappings, dates, conflicts, coverage annotations.
- **Specialized subagents** point at tool-distribution questions: least privilege, scoped cross-role tools.

```mermaid
sequenceDiagram
  participant C as Coordinator
  participant W as Web search agent
  participant D as Doc analysis agent
  participant S as Synthesis agent
  participant R as Report agent
  C->>C: Decompose topic into distinct subtopics and source types
  par Parallel Task calls in one response
    C->>W: Subtopic A + B queries, goals, quality bar
    C->>D: Papers X, Y with analysis criteria
  end
  W-->>C: Findings [claim, excerpt, url, date] + errors {type, query, partial}
  D-->>C: Findings [claim, excerpt, doc, page, date], conflicts annotated
  C->>S: ALL findings passed explicitly in prompt
  S-->>C: Draft + coverage gaps
  alt Gaps found
    C->>W: Targeted re-queries
    W-->>C: New findings
    C->>S: Re-synthesize
  end
  C->>R: Synthesis with claim-source map
  R-->>C: Cited report (well-established vs contested sections)
```

### Decision points and what wins

| Decision point | Task | Preferred answer | Classic distractor |
|---|---|---|---|
| Report misses whole sub-areas; subagents all succeeded | 1.2 | **Coordinator decomposition too narrow**; fix decomposition | Blame search queries or synthesis |
| Two search agents return the same sources | 1.2 | **Partition scope** by subtopic or source type | Dedupe afterwards and accept the cost |
| Simple factual query runs all four agents | 1.2 | **Coordinator selects subagents dynamically** by query complexity | Always run the full pipeline for consistency |
| Synthesis lacks the search results | 1.3 | **Pass the full findings explicitly** in the synthesis prompt | "Subagents share the coordinator's context" |
| Coordinator never spawns subagents | 1.3 | `allowedTools` lacks **Task** (now `Agent`) | Rewrite the subagent descriptions |
| Sequential subagent calls are slow | 1.3 | **Multiple Task calls in one response** (parallel) | Bigger model; async polling layer |
| Coordinator prompt lists 14 rigid steps; subagents can't adapt | 1.3 | State **goals and quality criteria**, not procedures | Even more detailed steps |
| Synthesis agent starts doing its own web searches | 2.3 | **Restrict its tools** to its role | More instructions telling it not to |
| Synthesis needs frequent simple fact checks | 2.3 | **Scoped cross-role tool** for the common case, coordinator for complex cases | Give it every search tool |
| Search times out | 2.2 / 5.3 | **Structured error**: type, attempted query, partial results, alternatives; local retry for transient errors first | Empty success; generic "unavailable"; kill the workflow |
| Report has no citations after synthesis | 5.6 | **Structured claim-source mappings** preserved through synthesis | "Add citations at the end" |
| Two credible sources disagree (12% vs 19%) | 5.6 | **Keep both, attributed and dated**; label as contested | Pick the newer one; average them |
| 2019 vs 2025 statistic flagged as a "contradiction" | 5.6 | **Require publication/collection dates** in subagent output | Drop the older source |
| A source category was unavailable | 5.3 | **Coverage annotations**: well-supported vs gaps | Present the partial report as complete |
| Synthesis context overflows with verbose analyses | 5.1 | Upstream agents return **structured facts, citations, relevance scores**, not reasoning chains | Bigger window; truncate |
| Long aggregated input loses mid-section findings | 5.1 | **Key findings summary first**, explicit section headers | Repeat everything twice |
| Financial data rendered as prose paragraphs | 5.6 | **Render by content type**: tables for financials, prose for news, lists for technical findings | Uniform format |

### The handoff payload that keeps provenance alive

```json title="finding (subagent → coordinator)"
{"claim": "EU heat-pump installations fell year over year in 2025",
 "evidence_excerpt": "…sales declined 21% compared with 2024…",
 "source": {"type": "web", "url": "https://example.org/report-2026", "title": "Market Report 2026",
            "published": "2026-02-11", "data_period": "2025"},
 "confidence_basis": "industry association survey, n=14 countries",
 "conflicts_with": ["finding-0412"]}
```

Every field here maps to an exam bullet. `evidence_excerpt` and `source` form the claim-source mapping (5.6). `published` and `data_period` handle temporal interpretation (5.6). `confidence_basis` keeps the methodological context (5.6). `conflicts_with` gives explicit conflict annotation (5.6). Separating content from metadata is task 1.3.

### Practice item (Scenario 3)

**Item.** The document-analysis agent occasionally hits a PDF parse failure. It currently raises an exception that the coordinator catches and turns into "analysis failed", and the coordinator then drops all of that agent's findings, including the 7 of 9 documents that parsed fine. Best redesign?
*Key:* the subagent handles the failure locally and returns its **partial results** (7 analyses) plus a **structured error** for the 2 failures (type, documents, attempted method, suggested alternative such as OCR). The coordinator then decides whether to retry or proceed, and annotates the coverage gap (tasks 2.2 and 5.3). **Distractors:** retry the whole batch until it succeeds (wasteful, and may never succeed), skip failed documents silently (hides a gap), fail the entire research run (total termination anti-pattern).

---

## Cross-scenario patterns in 1–3

1. **Money or identity gives you code-level enforcement** (Scenario 1).
2. **A wrong component at the end of a pipeline usually means a fault at the start** (Scenario 3 decomposition).
3. **Information must survive every boundary**: agent to agent (explicit context, claim maps), agent to human (handoff summary), turn to turn (case facts).
4. **Exact mechanics decide Scenario 2.** Practise in a real repository.

:::key Key takeaways
- Scenario 1: hooks and prerequisite gates for refunds and identity; structured MCP errors; escalation on explicit request, policy gap or no progress, never on sentiment; clarify multiple matches; case facts and trimmed outputs.
- Scenario 2: know where every config file lives and what `context: fork`, `argument-hint`, `paths` and `@import` do; plan mode for architectural or multi-file work, direct execution for scoped fixes; I/O examples and the interview pattern.
- Scenario 3: coordinator decomposition and dynamic selection; explicit full context to subagents; parallel Task calls in one turn; scoped tools; structured errors with partial results; claim-source maps, dates, conflict and coverage annotations.
- The classic distractors repeat: prompt-only fixes, blaming downstream components, generic or silent errors, over-provisioned tools.
:::

```quiz
[
  {"q": "Scenario 1: get_customer returns two accounts matching the name and postcode a customer gave. The agent picks the account with the most recent order and proceeds. What should change?", "options": ["Select the account with the higher lifetime value, since it is likelier to be active", "Have the agent ask the customer for another identifier, such as an email or order number", "Escalate every multi-match lookup to a human agent with both account IDs attached", "Merge the two accounts automatically when name and postcode both match exactly"], "answer": 1, "explain": "Task 5.2: multiple matches call for clarification with more identifiers, not heuristic selection. Escalating every multi-match case is disproportionate and hurts first-contact resolution when one question resolves it."},
  {"q": "Scenario 1: A customer writes 'This is the third time I've contacted you, just get me a person.' The issue is a simple address change the agent could do. What should the agent do?", "options": ["Make the address change first, then offer a human", "Escalate to a human immediately with a structured handoff summary", "Acknowledge frustration and explain it can fix this faster itself", "Ask the customer to confirm they really want a human"], "answer": 1, "explain": "An explicit request for a human is honored immediately without investigating first. 'Acknowledge and offer to resolve' applies to frustrated customers who have NOT asked for a human."},
  {"q": "Scenario 2: Test conventions should apply to *.spec.ts files spread across 30 directories, and only when those files are edited. Best mechanism?", "options": ["A CLAUDE.md in each of the 30 directories", "A .claude/rules/testing.md file with paths: [\"**/*.spec.ts\"]", "A /test-conventions skill developers run before editing tests", "A section in root CLAUDE.md headed 'Testing'"], "answer": 1, "explain": "Path-scoped rules load automatically when matching files are touched, wherever they live. Per-directory CLAUDE.md files don't scale, a skill needs invoking, and root CLAUDE.md loads every time and relies on inference."},
  {"q": "Scenario 3: Your coordinator's subagent calls run one after another across four turns, and each takes ~40 s. The subtasks are independent. What reduces latency most directly?", "options": ["Switch every subagent to a smaller, faster model at low effort", "Emit all four Task calls in one response", "Merge the four subagents into a single generalist agent with all tools", "Cache each subagent's results so repeated topics skip the search entirely"], "answer": 1, "explain": "Task 1.3: emitting multiple Task (Agent) tool calls in one coordinator response runs the subagents in parallel, so independent work finishes in the time of the slowest one. Merging the subagents loses specialization and context isolation."},
  {"q": "Scenario 3: Two reputable sources give different adoption figures (31% and 44%) for the same market. What should the synthesis do?", "options": ["Report only the more recently published figure and cite that source", "Report a 37.5% midpoint and cite both sources as its basis", "Show both figures with source and date, marked as contested", "Omit the statistic entirely because credible sources disagree on it"], "answer": 2, "explain": "Task 5.6: annotate conflicts with source attribution instead of picking one value. Including dates also reveals whether the difference is just temporal. Averaging invents a number no source reported."},
  {"q": "Scenario 1: Support staff receiving escalations can't see the chat transcript and re-ask customers for everything. Which fix matches the exam's preferred pattern?", "options": ["Give staff read access to the full raw transcript of every escalated chat", "Make escalate_to_human require a structured case summary", "Tell the agent to escalate earlier so less context builds up before handoff", "Have customers fill in an escalation form restating their issue and order IDs"], "answer": 1, "explain": "Task 1.4: structured handoff protocols give a human with no transcript the facts they need to act. Raw transcripts are slow and bury the facts, and making customers repeat themselves shifts the burden onto them."}
]
```

```flashcards
[
  {"front": "Scenario 1 tools", "back": "get_customer, lookup_order, process_refund, escalate_to_human (custom MCP tools, Agent SDK); target 80%+ FCR"},
  {"front": "Scenario 1: 4 legitimate escalation triggers", "back": "Explicit request for a human, policy gap/ambiguity, outside the agent's authority, no meaningful progress"},
  {"front": "Scenario 1: structured handoff contents", "back": "Customer ID, issues, root cause, actions taken, amounts, recommended action"},
  {"front": "Scenario 2: 'automatically applies when editing X files' →", "back": ".claude/rules/*.md with paths globs"},
  {"front": "Scenario 2: on-demand team workflow →", "back": "Skill (.claude/skills/) or command (.claude/commands/), not CLAUDE.md"},
  {"front": "Scenario 3: report misses sub-areas but every subagent succeeded →", "back": "Coordinator task decomposition too narrow"},
  {"front": "Scenario 3: finding payload fields for provenance", "back": "Claim, evidence excerpt, source URL/doc/page, publication and data-period dates, methodological context, conflicts"},
  {"front": "Scenario 3: synthesis agent misusing web search →", "back": "Restrict its tools to its role; add only a scoped cross-role tool (e.g. verify_fact) for frequent simple needs"}
]
```
