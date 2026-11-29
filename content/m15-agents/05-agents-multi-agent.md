---
id: agents-multi-agent
title: "Multi-agent architecture"
minutes: 40
level: advanced
certs: ["CCAR-F:1.2", "CCAR-F:1.3", "CCAR-F:1.6", "CCAR-F:2.3", "CCAR-F:4.6", "CCAR-F:5.4", "CCDV-F:agents", "CCAR-P:solution-design"]
summary: "Design coordinator-subagent systems: decide when multi-agent is worth its token multiplier, decompose and partition work without gaps or duplication, pass context explicitly, scope tools per role, aggregate results through the coordinator, and build multi-pass review."
---

A multi-agent system splits work across several Claude instances, each with its own context window. Done well, it buys parallelism, focused attention and a clean coordinator context. Anthropic's research system beat a single agent by a wide margin. Done badly, you pay many times the tokens for agents that duplicate each other, miss half the topic, misuse tools outside their role, and lose citations during hand-offs. This lesson is the architecture layer. For implementation, see [Agent SDK subagents](lesson:agents-agent-sdk) and [Managed Agents multiagent](lesson:agents-managed). Claude Code's own multi-agent features (Workflow scripts, agent teams) are covered in [multi-agent workflows](lesson:cc-multi-agent-workflows).

## Why multi-agent works, and what it costs

Anthropic's engineering post on its multi-agent research system gives the numbers to know:

- A multi-agent system (a `claude-opus-4` lead with `claude-sonnet-4` subagents) **outperformed a single-agent Opus 4 by 90.2%** on an internal research eval.
- On BrowseComp, three factors explained **95%** of performance variance. **Token usage alone explained 80%**, with the number of tool calls and model choice making up the rest. Multi-agent works largely because it **spends more tokens in parallel across separate context windows**.
- The cost: agents use about **4x** the tokens of chat interactions, and **multi-agent systems about 15x**.

The economic rule follows. **Multi-agent is for high-value tasks with heavy parallelizable work**: broad research, many independent sources, large reading loads. It is a poor fit for tasks where all agents need the same context or there are many dependencies between steps. Most coding tasks fall here, with less real parallelism than research. Also skip it for one-question-at-a-time workloads, where extra solver or checker agents multiply the cost of every answer.

## Hub-and-spoke: the coordinator pattern

```mermaid
flowchart TB
  U[User query] --> C["Coordinator (lead): claude-opus-5-5"]
  C -->|"task + context + output format"| S1["Search subagent"]
  C -->|"task + context + output format"| S2["Search subagent"]
  C -->|"task + context"| D["Document analyst"]
  S1 -->|"structured findings / errors"| C
  S2 -->|"structured findings / errors"| C
  D -->|"structured findings / errors"| C
  C -->|"all findings with provenance"| Y["Synthesis subagent"]
  Y -->|"draft + coverage gaps"| C
  C --> R[Final cited report]
```

The coordinator owns four jobs:

1. **Decomposition.** Analyse the query and decide what subtasks exist, and how many.
2. **Delegation.** Choose *which* subagents to invoke based on query complexity. Not every query should go through the full pipeline.
3. **Communication and error handling.** All inter-agent information flows through the coordinator. Subagents don't talk to each other.
4. **Aggregation and quality control.** Merge results, detect gaps and contradictions, re-delegate, and decide when coverage is sufficient.

**Why route everything through the hub?** Observability (one place to trace what each agent saw and returned), **consistent error handling** (one policy for retries, partial results and escalation), and **controlled information flow** (the coordinator decides what each subagent needs, avoiding context bloat and leakage). Peer-to-peer meshes are harder to debug and tend to loop.

### Dynamic subagent selection

```text title="coordinator system prompt (excerpt)"
Scale effort to the query:
- Simple fact lookup: answer yourself or use 1 search subagent, 3-10 tool calls total.
- Direct comparison of a few items: 2-4 search subagents, one per item, 10-15 calls each.
- Broad research: 5+ subagents with clearly divided responsibilities.
Only invoke the document analyst when the user supplied documents.
Only invoke synthesis when there are findings from more than one subagent.
```

These are Anthropic's own scaling heuristics. Early versions of their system **spawned 50 subagents for simple queries**. Explicit effort-scaling rules in the coordinator prompt fixed this.

## Task decomposition strategies

| Strategy | Shape | Use when |
|---|---|---|
| **Fixed sequential pipeline** (prompt chaining) | Predefined steps in code | The steps are known and stable: predictable multi-aspect reviews, extraction then validation then formatting |
| **Static fan-out** (sectioning) | Predefined parallel subtasks | Independent aspects known in advance |
| **Dynamic adaptive decomposition** | Coordinator generates subtasks from intermediate findings | Open-ended investigation where each step reveals what to do next |

**Choosing.** Use prompt chaining for predictable reviews and dynamic decomposition for open-ended investigation ([workflow patterns](lesson:agents-patterns)).

**Adaptive investigation plans.** Take "Add comprehensive tests to this legacy codebase." A fixed plan fails because you don't yet know the structure. An adaptive plan works in stages:

1. **Map the structure.** Have a subagent list modules, entry points and existing tests and summarise them.
2. **Identify high-impact areas.** Look at churn, complexity, critical paths (payments, auth) and untested public APIs.
3. **Create a prioritized plan** of subtasks.
4. **Adapt as you learn.** When a subtask finds that `billing` depends on an untested `rates` module, insert "characterize `rates`" ahead of it.

```python title="adaptive_plan.py"
plan = Plan(items=[Task("map structure and existing tests", priority=0)])
while (task := plan.next()):
    result = run_subagent(task, context=plan.summary())          # context passed explicitly
    plan.record(task, result)
    for new in result.get("discovered_subtasks", []):            # adapt as dependencies appear
        plan.insert(Task(new["description"], priority=new["priority"], blocked_by=task.id))
```

## Partitioning scope: no gaps, no duplicates

Two opposite failures dominate:

- **Overly narrow decomposition causes incomplete coverage.** Asked about "the impact of AI on creative industries", a coordinator spawns subagents for visual art, music and film, and the report misses writing, games, design and advertising. Every subagent did its job, and the topic still wasn't covered. **The coordinator's decomposition is the root cause**, not the subagents or the synthesizer.
- **Overlapping assignments duplicate work.** Three subagents told to "research the 2024 semiconductor shortage" run the same searches and return the same sources.

Partition along **explicit, disjoint dimensions** and say so in each task:

| Partition by | Example |
|---|---|
| Subtopic | Supply side / demand side / policy response |
| Source type | Academic papers / industry reports / news / regulatory filings |
| Time window | Pre-2020 / 2020-2022 / 2023-present |
| Entity | One competitor per subagent |

```text title="delegation message (Anthropic's recommended anatomy)"
OBJECTIVE: Find quantitative evidence on how the 2021-2023 chip shortage affected
EU automotive production volumes.
OUTPUT FORMAT: JSON list of {claim, evidence_excerpt, source_url, publisher,
published_date, figure_type}. Max 15 findings.
SOURCES/TOOLS: Prefer ACEA, Eurostat, company filings. Use web_search then web_fetch.
BOUNDARIES: Only automotive, only EU. Another agent covers consumer electronics and
another covers US/Asia. Do not research policy responses.
QUALITY BAR: Primary sources over secondary; include the measurement period for every figure.
```

That anatomy (objective, output format, tool and source guidance, boundaries) comes straight from Anthropic's lessons on teaching the orchestrator to delegate. Vague one-line tasks ("research the chip shortage") caused both duplication and misinterpretation.

**Specify goals and quality criteria, not step-by-step procedures.** Subagents are capable agents. "Find primary-source production figures for EU automotive 2021-2023; prefer ACEA and Eurostat" lets them adapt when a source is down. "Step 1: search X. Step 2: open the third result..." breaks on the first surprise.

## Context passing: subagents start empty

A subagent does **not** inherit the coordinator's conversation history, earlier tool results or system prompt, and it shares no memory across invocations (except persistent threads in Managed Agents, which still never see the coordinator's conversation). Everything it needs must be in the task message or in files it is pointed to.

- **Include complete prior findings directly.** The synthesis subagent's prompt must contain the web search results *and* the document analysis output, not "use the research so far".
- **Separate content from metadata with structure.** Pass `{claim, excerpt, source_url, document, page, date}` objects, not prose summaries. Otherwise attribution is lost at every hop ([provenance](lesson:agents-reliability)).
- **Prefer structured, compact returns.** When the downstream agent's context budget is limited, upstream agents should return key facts, citations and relevance scores, not verbose reasoning chains. Anthropic's context-engineering guidance has subagents return condensed summaries, often 1,000-2,000 tokens, of work that may have consumed tens of thousands.
- **Use the filesystem for bulk.** Have subagents write full outputs to files or external storage and return lightweight references. This avoids a "game of telephone" in which the coordinator paraphrases a subagent's output for the next one.

## Parallel spawning

Emit **several subagent invocations in a single coordinator response**. In the Agent SDK that means several `Agent` (formerly `Task`) tool calls in one turn. Spawning one per turn serialises the work. Anthropic's system has the lead spin up **3-5 subagents in parallel**, and each subagent uses **3+ tools in parallel**. Together these cut research time **by up to 90%** on complex queries.

```mermaid
sequenceDiagram
  participant C as Coordinator
  participant A as Subagent A
  participant B as Subagent B
  participant D as Subagent C
  C->>A: Agent(task A)
  C->>B: Agent(task B)
  C->>D: Agent(task C)
  Note over C,D: one coordinator turn, three tool_use blocks
  A-->>C: findings A
  B-->>C: findings B
  D-->>C: error + partial results
  C->>C: aggregate, detect gaps
```

The coordinator **must have the spawning tool available**. The CCAR-F guide phrases this as "`allowedTools` must include `Task`". Today the tool is named `Agent`, and if you pass an explicit tool list it must include it.

## Iterative refinement: coordinator as quality gate

One pass of search, then synthesis, often leaves gaps. Build a loop in the coordinator:

```mermaid
flowchart LR
  P[Plan] --> S["Parallel search/analysis"] --> Y["Synthesis draft with coverage map"]
  Y --> E{"Coordinator: gaps or weak claims?"}
  E -- "yes: targeted queries" --> S
  E -- "coverage sufficient" --> F[Final report]
```

The synthesis output should include a **coverage map**: which sub-questions are well supported, which rest on one source, which have none. The coordinator re-delegates *targeted* queries for the gaps, then re-runs synthesis, and stops when coverage meets the bar (or the budget runs out, in which case it reports remaining gaps honestly).

## Tool distribution per role

Give every agent **only the tools for its role**.

- **Too many tools degrade selection.** An agent with 18 tools picks the wrong one more often than an agent with 4-5. Decision complexity grows with near-duplicates.
- **Out-of-role tools get misused.** A synthesis agent with web search starts re-searching instead of synthesizing, adds unvetted sources, and bypasses the coordinator's quality control.
- **Constrain generic tools.** Replace a generic `fetch_url` with `load_document`, which validates that the URL is an approved document source.
- **Allow scoped cross-role tools for high-frequency needs.** Give the synthesizer a narrow `verify_fact(claim, source_url)` for quick checks, and route anything complex back through the coordinator.

| Role | Tools | Explicitly not |
|---|---|---|
| Coordinator | `Agent`, `Read`, `Write` (plan and manifest files) | Bulk web tools (keeps its context clean) |
| Search subagent | `web_search`, `web_fetch` (domain-scoped) | Write access to the repo |
| Document analyst | `Read`, `Grep`, `Glob`, `load_document` | Web |
| Synthesizer | `Write`, `verify_fact` | `web_search` |

Forcing a specific first tool with `tool_choice` and descriptions that separate similar tools are covered in [tool design](lesson:tools-design) and [tool use fundamentals](lesson:tools-fundamentals).

## Result aggregation

Aggregation is a design task, not concatenation:

- **De-duplicate** findings by source and claim.
- **Preserve provenance.** Every merged claim keeps its source list.
- **Surface conflicts** rather than picking a winner. Annotate both values with their sources and let the coordinator reconcile ([reliability](lesson:agents-reliability)).
- **Order for attention.** Put a key-findings summary first and use explicit section headers for details, which mitigates the lost-in-the-middle effect on long aggregated inputs ([long context](lesson:ctx-long-context)).
- **Track coverage and failures.** Record which subtasks succeeded, failed or returned empty, so the report can carry coverage annotations.

## Multi-pass and multi-instance review

Reviews are a decomposition problem too.

**Attention dilution.** One pass over a 40-file PR produces shallow, inconsistent findings. Issues in the middle files get missed, and the same pattern is flagged in one file but not another. Split it:

```mermaid
flowchart LR
  PR[Large PR] --> F1["Pass 1..N: per-file local review (parallel)"]
  F1 --> I["Integration pass: cross-file data flow, API contracts, call sites"]
  I --> V["Verification pass: each finding + confidence"]
  V --> R{"Route by confidence"}
  R -- high --> Post[Post comments]
  R -- low --> H[Human triage]
```

- **Per-file local passes** catch local bugs with full attention on one file.
- **A separate cross-file integration pass** reviews data flow between modules, changed signatures and their call sites, and invariants spanning files. It receives the per-file findings and the diff summary.
- **A verification pass** has the model attach a confidence to each finding, which enables calibrated routing: post the high-confidence findings, send the rest to humans. Calibrate thresholds on labelled data ([reliability](lesson:agents-reliability)).

**Self-review is weak.** A model reviewing code it generated in the same session keeps its generation reasoning and tends not to question its own decisions. "Review your work carefully" or extra thinking in the same context helps less than **an independent instance without the generator's context**: a fresh session or subagent that sees only the diff and the review criteria. This is the evaluator-optimizer principle applied to code ([CI review](lesson:cc-ci-cd), [git and review in Claude Code](lesson:cc-git-github)).

:::exam CCAR-F 4.6 and 1.6 traps
- "Ask the same session to self-review" or "enable extended thinking for self-review" is weaker than an independent reviewer instance.
- "Use a model with a bigger context window to review all 40 files at once" doesn't fix attention dilution. Per-file passes plus an integration pass do.
- "Narrow decomposition missed topics" is the coordinator's fault. Don't blame the search or synthesis agents.
:::

## Persistence and crash recovery

Long multi-agent runs need state that survives context limits and crashes:

- **The lead saves its plan to memory or a file early.** Anthropic's lead agent persists its research plan because contexts beyond about 200k tokens get truncated.
- **Each agent exports its state to a known location**, for example `state/<agent>/<task-id>.json` with status, findings and what was attempted.
- **The coordinator maintains a manifest** listing tasks, owners, status and output paths. On resume it **loads the manifest and injects the relevant state into each agent's prompt** instead of restarting from zero.
- **Resume from the failure point.** Agents are stateful, so restarting from scratch is expensive. Combine model adaptability ("this tool is failing; adapt") with deterministic retries and checkpoints.
- **Summarise each phase before spawning the next.** Inject the summary as initial context for the next phase's subagents. Scratchpad-file discipline for single long explorations is covered in [codebase exploration](lesson:cc-codebase-exploration).

```json title="state/manifest.json"
{"run_id": "r-2026-11-29-ai-creative", "phase": "search",
 "tasks": [
  {"id": "t1", "agent": "web-search", "scope": "music industry, 2023-2026", "status": "done",
   "output": "state/t1.json"},
  {"id": "t2", "agent": "web-search", "scope": "publishing/writing", "status": "failed",
   "error": {"type": "timeout", "attempted": ["publisher revenue AI 2025"], "partial": "state/t2.partial.json"}},
  {"id": "t3", "agent": "doc-analyst", "scope": "uploaded WIPO report", "status": "pending"}]}
```

## Case study: Anthropic's research system

| Element | Design choice | Lesson |
|---|---|---|
| Architecture | Orchestrator-worker: a lead researcher plans and spawns parallel subagents; a CitationAgent attributes claims at the end | Hub-and-spoke with a final provenance pass |
| Models | Opus lead, Sonnet workers | A strong planner, with cheaper models for bulk reading |
| Delegation | Objective, output format, tools and sources, boundaries per task | Vague tasks cause duplication and gaps |
| Effort scaling | Explicit rules in the prompt (1 agent for facts, 2-4 for comparisons, 10+ for complex) | Stops over-spawning |
| Search strategy | Start wide, then narrow | Agents defaulted to overly specific queries |
| Tools | Distinct purposes; better descriptions cut task time by 40% | Claude can rewrite its own tool descriptions after diagnosing failures |
| Thinking | Extended thinking to plan; interleaved thinking after tool results | Visible reasoning improves delegation |
| Evaluation | Started with about 20 real queries; an LLM judge scoring factual accuracy, citation accuracy, completeness, source quality and tool efficiency (single call, 0.0-1.0 plus pass/fail); human testers for edge cases | Small evals are enough early; effects are large ([eval design](lesson:evals-success-criteria)) |
| Production | Resume from failure point; rainbow deployments so running agents aren't broken by updates; observability on decision patterns, not conversation contents | Agents are long-lived stateful processes |
| Known limitation | Synchronous subagents block the lead | Async execution is the next step |

A full reference architecture for this kind of system (components, model choices, caching, data flow) is in [reference architectures](lesson:arch-reference).

## Cost and token multipliers in practice

- Budget roughly **15x chat tokens** for a multi-agent run, and verify with measured usage ([cost and latency](lesson:ctx-cost-latency)).
- Use **cheaper worker models** for reading-heavy subtasks (`claude-haiku-5-5`, or `claude-sonnet-5-5` when judgment is needed) and keep `claude-opus-5-5` for planning, verification and synthesis. Each subagent is a separate context, so per-agent model choice doesn't break the coordinator's prompt cache.
- **Cap spawning**: maximum subagents per query, maximum depth (one delegation level is the norm), and a hard budget per run.
- **Measure value per run.** If a single agent at higher effort reaches the same eval score, the multi-agent design is overhead.

:::key Key takeaways
- Multi-agent wins by spending more tokens in parallel across isolated contexts (+90.2% on Anthropic's research eval) at about 15x chat token cost. Reserve it for high-value, parallelizable work.
- The coordinator owns decomposition, dynamic subagent selection, all communication, error handling and aggregation. Route everything through it.
- Partition along explicit disjoint dimensions to avoid duplication, and audit decomposition breadth, because narrow decomposition causes coverage gaps.
- Subagents inherit nothing. Pass complete findings with structured metadata, and spawn in parallel with several Agent calls in one turn.
- Scope tools per role (4-5, not 18), constrain generic tools, and add narrow cross-role tools only for high-frequency needs.
- Large reviews: per-file passes, a cross-file integration pass, confidence-scored verification, and independent reviewer instances rather than self-review.
- Persist plans, per-agent state and a manifest so runs resume from the failure point.
:::

```quiz
[
  {"q": "A research system's report on 'AI in creative industries' covers only visual art, music and film. Logs show each subagent completed its task well. What is the root cause?",
   "options": ["The search subagents used too few tool calls per query", "The coordinator decomposed the topic too narrowly", "The synthesis agent dropped findings from its input", "The worker model was too small to search broadly"],
   "answer": 1,
   "explain": "Every subagent succeeded at what it was assigned. The gap was created at decomposition. Blaming search depth or synthesis is a common distractor."},
  {"q": "Three subagents assigned to 'research the semiconductor shortage' return mostly the same sources. Best fix?",
   "options": ["Give each subagent a disjoint slice by subtopic or source type", "Run the subagents one after another instead of in parallel", "Raise each subagent's search budget so it finds more", "Add a final de-duplication pass inside the synthesizer"],
   "answer": 0,
   "explain": "Duplication comes from overlapping assignments. De-duplicating afterwards still pays for the wasted work, and running sequentially only adds latency."},
  {"q": "A coordinator spawns its four subagents in four consecutive turns. How do you cut latency?",
   "options": ["Use a faster model for the coordinator so each turn is quicker", "Emit all four Agent tool calls in one coordinator response", "Merge the four subagents into one agent that does everything", "Lower max_turns so the coordinator spends fewer turns"],
   "answer": 1,
   "explain": "Several Agent/Task calls in one response run in parallel. Anthropic reports up to 90% time reduction from parallel subagents and parallel tools."},
  {"q": "Your synthesis agent keeps running web searches and adding unvetted sources. What is the best change?",
   "options": ["Tell the synthesizer in its prompt to avoid searching", "Remove web search; give it a narrow verify_fact tool", "Move the synthesizer to a larger, smarter model", "Let the synthesizer search but cap it at three calls"],
   "answer": 1,
   "explain": "Out-of-role tools get misused. Scope tools to the role and provide a constrained cross-role tool for the frequent need."},
  {"q": "A single review pass over a 45-file PR flags an issue in one file but misses the identical pattern in others. What architecture fixes this?",
   "options": ["Use a model with a larger context and review all files in one pass", "Ask the same session to review its findings a second time", "Per-file passes plus a separate cross-file integration pass", "Enable extended thinking so the single pass is more careful"],
   "answer": 2,
   "explain": "Attention dilution in one big pass causes inconsistent findings. Focused per-file passes with a dedicated integration pass address it. More context or self-review in the same session doesn't."},
  {"q": "Why is an independent reviewer instance better than self-review in the generating session?",
   "options": ["Independent instances always run on a stronger model", "The generator keeps its reasoning and rarely questions it", "Self-review cannot see the code it just generated", "Independent instances cost fewer tokens per review"],
   "answer": 1,
   "explain": "Retained reasoning context biases the model toward its own decisions. A fresh instance that sees only the artifact and criteria catches more subtle issues."}
]
```

```flashcards
[
  {"front": "Anthropic multi-agent research results", "back": "Opus lead with Sonnet subagents beat single-agent Opus by 90.2%. Token usage explained 80% of BrowseComp variance (95% with tool calls and model choice)."},
  {"front": "Token multipliers", "back": "Agents use about 4x chat tokens. Multi-agent systems use about 15x."},
  {"front": "Coordinator responsibilities", "back": "Decomposition, dynamic choice of which subagents to invoke, routing all communication, error handling, aggregation, gap detection and re-delegation."},
  {"front": "Delegation message anatomy", "back": "Objective, output format, tool and source guidance, task boundaries (what other agents cover), quality bar."},
  {"front": "Do subagents inherit coordinator context?", "back": "No. Pass complete findings and structured metadata explicitly in the task prompt or via files."},
  {"front": "How to spawn subagents in parallel", "back": "Emit several Agent (formerly Task) tool calls in a single coordinator response."},
  {"front": "Effort scaling heuristics", "back": "Fact-finding: 1 agent, 3-10 calls. Comparisons: 2-4 subagents, 10-15 calls each. Complex research: 10+ subagents."},
  {"front": "Multi-pass review structure", "back": "Per-file local passes, then a cross-file integration pass, then a verification pass with per-finding confidence for routing."},
  {"front": "Crash recovery for multi-agent runs", "back": "Each agent exports state to a known location. The coordinator keeps a manifest, loads it on resume, and injects state into agent prompts."},
  {"front": "Too many tools per agent", "back": "18 tools instead of 4-5 degrades selection reliability. Scope tools per role."}
]
```
