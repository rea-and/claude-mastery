---
id: ccarf-blueprint
title: "CCAR-F blueprint: every task statement"
minutes: 45
level: advanced
certs: ["CCAR-F:1.1", "CCAR-F:1.2", "CCAR-F:1.3", "CCAR-F:1.4", "CCAR-F:1.5", "CCAR-F:1.6", "CCAR-F:1.7", "CCAR-F:2.1", "CCAR-F:2.2", "CCAR-F:2.3", "CCAR-F:2.4", "CCAR-F:2.5", "CCAR-F:3.1", "CCAR-F:3.2", "CCAR-F:3.3", "CCAR-F:3.4", "CCAR-F:3.5", "CCAR-F:3.6", "CCAR-F:4.1", "CCAR-F:4.2", "CCAR-F:4.3", "CCAR-F:4.4", "CCAR-F:4.5", "CCAR-F:4.6", "CCAR-F:5.1", "CCAR-F:5.2", "CCAR-F:5.3", "CCAR-F:5.4", "CCAR-F:5.5", "CCAR-F:5.6"]
summary: "Use the official CCAR-F blueprint as a checklist: every task statement 1.1-5.6 condensed, mapped to the lessons that teach it, with scope boundaries and format/scoring facts."
---

The CCAR-F exam guide (v1.1, effective November 2026, unchanged by the December 7 2026 update) says exam items "are written against these objectives." That makes this lesson your contract with the exam. Each of the 30 task statements below is condensed from the official *Knowledge of* and *Skills in* bullets and linked to the lessons that teach it. Use it as a checklist: if you can't explain a bullet and name its classic distractor, go to the linked lesson.

## Exam at a glance

| | |
|---|---|
| Credential | Claude Certified Architect – Foundations (CCAR-F) |
| Items | 60, multiple choice and multiple response; each item says how many to select |
| Structure | **4 scenarios drawn at random from a bank of 6** |
| Time | 120 minutes |
| Delivery | Proctored: Pearson OnVUE online or test center |
| Passing | Scaled **720** on 100–1,000, criterion-referenced |
| Fee / validity | $125 USD / 12 months, free on-time renewal assessment |
| Report | Pass/fail, scaled score, percent correct by domain (diagnostic only) |
| Target candidate | Solution architect, 6+ months hands-on with Claude API, Agent SDK, Claude Code and MCP |

| Domain | Weight | ≈ items of 60 |
|---|---|---|
| 1 Agentic Architecture & Orchestration | **27%** | 16 |
| 2 Tool Design & MCP Integration | 18% | 11 |
| 3 Claude Code Configuration & Workflows | 20% | 12 |
| 4 Prompt Engineering & Structured Output | 20% | 12 |
| 5 Context Management & Reliability | 15% | 9 |

```mermaid
flowchart LR
  S1["S1 Support agent"] --> D1["D1 Agentic"]
  S1 --> D2["D2 Tools/MCP"]
  S1 --> D5["D5 Context/Reliability"]
  S2["S2 Code gen w/ Claude Code"] --> D3["D3 Claude Code"]
  S2 --> D5
  S3["S3 Multi-agent research"] --> D1
  S3 --> D2
  S3 --> D5
  S4["S4 Dev productivity"] --> D2
  S4 --> D3
  S4 --> D1
  S5["S5 Claude Code in CI"] --> D3
  S5 --> D4["D4 Prompting/Structured"]
  S6["S6 Structured extraction"] --> D4
  S6 --> D5
```

The scenario-to-domain mapping is official ("primary domains"). Because you see only 4 of the 6 scenarios, prepare all six. Scenario deep-dives are in [scenarios 1–3](lesson:ccarf-scenarios-1) and [scenarios 4–6](lesson:ccarf-scenarios-2).

:::exam Exam terms vs. current product
The guide describes a few mechanisms in terms that have since moved on. Answer in the guide's terms:
- **Task tool**: current Agent SDK docs call the subagent tool `Agent`. It still appears as `Task` in the `system:init` tool list, and older SDKs used `Task` everywhere.
- **Forced `tool_choice`** (`"any"`, `{"type":"tool"}`): exam-valid, but it returns a 400 on Claude Opus 5.5, Sonnet 5.5 and Fable 5.1+. There you use `auto`, an explicit instruction, and `strict: true`, or `output_config.format` structured outputs.
- **`.claude/commands/`**: still works, but has been merged into skills (`.claude/skills/<name>/SKILL.md`).
- **Skill `allowed-tools`**: the guide treats it as restricting tools. Current docs describe it as *pre-approving* tools for the turn, with `disallowed-tools` removing them.
:::

---

## Domain 1: Agentic Architecture & Orchestration (27%)

### 1.1 Design and implement agentic loops for autonomous task execution
**Knowledge:** the loop lifecycle (send a request, inspect `stop_reason`, execute the requested tools, return results, repeat). Tool results are appended to the conversation history so the model can reason about its next action. Model-driven decisions (Claude picks the next tool from context) versus pre-configured decision trees.
**Skills:** continue while `stop_reason == "tool_use"` and terminate on `"end_turn"`. Append `tool_result` blocks between iterations. **Avoid** three anti-patterns: parsing natural language ("I'm done") to end the loop, an arbitrary iteration cap as the *primary* stop, and treating the presence of assistant text as completion.
**Distractor to expect:** "stop after N iterations" or "stop when the reply contains text".
**Lessons:** [loop design](lesson:agents-loop-design), [tool runner and manual loop](lesson:tools-runner-loops), [tool use fundamentals](lesson:tools-fundamentals)

```python title="loop.py"
messages = [{"role": "user", "content": task}]
while True:
    resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000,
                                  tools=TOOLS, messages=messages)
    messages.append({"role": "assistant", "content": resp.content})
    if resp.stop_reason != "tool_use":          # "end_turn" (or pause/refusal/max_tokens handling)
        break
    results = [run_tool(b) for b in resp.content if b.type == "tool_use"]
    messages.append({"role": "user", "content": results})  # all results, one message
```

### 1.2 Orchestrate multi-agent systems with coordinator-subagent patterns
**Knowledge:** in **hub-and-spoke**, the coordinator owns all inter-subagent communication, error handling and routing. Subagents have **isolated context** and don't inherit the coordinator's history. The coordinator decomposes, delegates, aggregates, and decides which subagents a query needs. **Overly narrow decomposition** leaves gaps in coverage.
**Skills:** pick subagents dynamically per query instead of always running the full pipeline. Partition scope (by subtopic or source type) to avoid duplication. Run **iterative refinement**: evaluate the synthesis for gaps, re-delegate targeted queries, re-synthesize. Route all communication through the coordinator for observability and consistent error handling.
**Distractor:** blaming a downstream agent when the coordinator's decomposition was too narrow; letting subagents talk peer-to-peer.
**Lessons:** [multi-agent architecture](lesson:agents-multi-agent), [workflow vs agent patterns](lesson:agents-patterns)

### 1.3 Configure subagent invocation, context passing, and spawning
**Knowledge:** subagents are spawned through the **Task tool** (now `Agent`), so the coordinator's `allowedTools` must include it. Context must be **passed explicitly in the prompt**: there is no automatic inheritance and no shared memory between invocations. `AgentDefinition` holds the description, system prompt and tool restrictions for each subagent type. **Fork-based sessions** explore divergent approaches from a shared baseline.
**Skills:** put the *complete* findings from earlier agents in the next subagent's prompt. Use structured formats that separate content from metadata (URL, document, page) so attribution survives. Spawn parallel subagents by emitting **multiple Task calls in one coordinator response**. Write coordinator prompts that state **goals and quality criteria**, not step-by-step procedures.
**Distractor:** "the synthesis agent can read the search agent's results from shared context"; spawning subagents sequentially across turns.
**Lessons:** [multi-agent architecture](lesson:agents-multi-agent), [Agent SDK](lesson:agents-agent-sdk), [Claude Code subagents](lesson:cc-subagents)

### 1.4 Implement multi-step workflows with enforcement and handoff patterns
**Knowledge:** **programmatic enforcement** (hooks, prerequisite gates) versus prompt guidance for ordering. When compliance must be deterministic (identity before money), prompts alone have a **non-zero failure rate**. Structured handoff protocols for mid-process escalation carry customer details, root cause and recommended action.
**Skills:** block downstream tools until prerequisites have returned (for example, no `process_refund` until `get_customer` returns a verified ID). Decompose multi-concern requests into items, investigate them in parallel with shared context, then synthesize one resolution. Compile **structured handoff summaries** (customer ID, root cause, amount, recommended action) for humans who can't see the transcript.
**Distractor:** "make verification mandatory in the system prompt" or "add few-shot examples of verifying first".
**Lessons:** [loop design](lesson:agents-loop-design), [hooks](lesson:cc-hooks), [reliability and escalation](lesson:agents-reliability)

### 1.5 Apply Agent SDK hooks for tool call interception and data normalization
**Knowledge:** **PostToolUse** hooks transform tool results before the model sees them. Hooks on *outgoing* calls (PreToolUse) enforce compliance, for example blocking refunds above a threshold. Hooks give deterministic guarantees; prompts give probabilistic compliance.
**Skills:** normalize heterogeneous formats (Unix timestamps, ISO 8601, numeric status codes) from different MCP tools in PostToolUse. Intercept and block policy violations (refund > $500) and **redirect** to an alternative workflow such as human escalation. Choose hooks whenever business rules need guaranteed compliance.
**Distractor:** normalizing via system-prompt instructions; asking the model to convert timestamps.
**Lessons:** [Agent SDK](lesson:agents-agent-sdk), [hooks](lesson:cc-hooks), [guardrails](lesson:sec-guardrails)

```python title="refund_guard.py"
async def refund_guard(input_data, tool_use_id, context):
    args = input_data["tool_input"]
    if input_data["tool_name"] == "mcp__billing__process_refund" and args.get("amount", 0) > 500:
        return {"hookSpecificOutput": {
            "hookEventName": input_data["hook_event_name"],
            "permissionDecision": "deny",
            "permissionDecisionReason": "Refunds over $500 require a human. Call escalate_to_human with a handoff summary."}}
    return {}

options = ClaudeAgentOptions(hooks={"PreToolUse": [HookMatcher(matcher="mcp__billing__.*", hooks=[refund_guard])]})
```

### 1.6 Design task decomposition strategies for complex workflows
**Knowledge:** use fixed sequential **prompt chaining** for predictable work and **dynamic adaptive decomposition** when the next steps depend on what you find. Chaining reviews means per-file analysis first, then a cross-file integration pass. Adaptive investigation plans generate subtasks from each discovery.
**Skills:** chaining for predictable multi-aspect reviews, dynamic decomposition for open-ended investigation. Split large reviews into per-file passes plus an integration pass to avoid **attention dilution**. For open-ended tasks ("add comprehensive tests to a legacy codebase"), map the structure, find high-impact areas, then build a prioritized plan that adapts as dependencies surface.
**Distractor:** a single giant pass, or a fixed pipeline for an open-ended investigation.
**Lessons:** [workflow patterns](lesson:agents-patterns), [prompt chaining](lesson:prompt-chaining-context), [large codebases](lesson:cc-codebase-exploration)

### 1.7 Manage session state, resumption, and forking
**Knowledge:** named resumption with `--resume <session-name>`. `fork_session` (`--fork-session`) creates independent branches from a shared baseline. Tell the agent which files changed when you resume after edits. A **fresh session with a structured summary** is more reliable than resuming with stale tool results.
**Skills:** resume named investigation sessions across workdays. Fork to compare two strategies from one analysis. Resume when prior context is mostly valid; start fresh with an injected summary when tool results are stale. Name the specific changed files for targeted re-analysis instead of full re-exploration.
**Distractor:** resuming a session whose file reads are hours out of date and expecting correct answers.
**Lessons:** [sessions and context](lesson:cc-sessions-context), [Agent SDK sessions](lesson:agents-agent-sdk), [headless scripting](lesson:cc-headless)

---

## Domain 2: Tool Design & MCP Integration (18%)

### 2.1 Design effective tool interfaces with clear descriptions and boundaries
**Knowledge:** tool **descriptions are the primary mechanism** for tool selection, and minimal descriptions make selection among similar tools unreliable. Good descriptions include input formats, example queries, edge cases and boundaries. Overlapping descriptions cause misrouting (`analyze_content` vs `analyze_document`). Keyword-heavy system-prompt wording can create unintended tool associations.
**Skills:** write descriptions that separate purpose, inputs, outputs and "use this instead of X when…". Rename tools and rewrite descriptions to remove overlap (`analyze_content` → `extract_web_results`). Split generic tools into purpose-specific ones with clear contracts (`extract_data_points`, `summarize_content`, `verify_claim_against_source`). Audit system prompts for keyword triggers that override good descriptions.
**Distractor:** a routing classifier, or consolidating tools as the *first* step.
**Lessons:** [designing great tools](lesson:tools-design)

### 2.2 Implement structured error responses for MCP tools
**Knowledge:** the MCP **`isError`** flag. The error classes are **transient** (timeouts, service unavailable), **validation** (bad input), **business** (policy violations) and **permission**. A uniform "Operation failed" prevents a sensible recovery. Distinguish retryable from non-retryable errors, and use metadata to avoid wasted retries.
**Skills:** return `errorCategory`, an `isRetryable` boolean and a human-readable description. For business-rule violations, return `retriable: false` plus a customer-friendly explanation. Recover from transient failures locally inside the subagent, and propagate only unresolved errors, with partial results and what was attempted. Distinguish **access failures** from **valid empty results**.
**Distractor:** a generic error string; returning `[]` when the backend timed out.
**Lessons:** [building MCP servers](lesson:mcp-build-server), [designing tools](lesson:tools-design), [reliability](lesson:agents-reliability)

```json title="tool_result (isError)"
{"isError": true,
 "content": [{"type": "text", "text": "{\"errorCategory\":\"business\",\"isRetryable\":false,\"message\":\"Order 8812 is outside the 30-day return window (delivered 2026-09-14).\",\"customerMessage\":\"This order is past our 30-day return window, but I can check warranty options.\"}"}]}
```

### 2.3 Distribute tools appropriately across agents and configure tool choice
**Knowledge:** too many tools (the guide contrasts 18 with 4–5) degrades selection. Agents with tools outside their role misuse them (a synthesis agent running web searches). Use scoped access, with limited cross-role tools for high-frequency needs. `tool_choice` takes `"auto"`, `"any"` or a forced `{"type":"tool","name":…}`.
**Skills:** restrict each subagent's tools to its role. Replace generic tools with constrained ones (`fetch_url` → `load_document`, which validates URLs). Give scoped cross-role tools (`verify_fact`) for the common case, and route complex cases through the coordinator. Force a specific first tool (`extract_metadata` before enrichment), then handle follow-up turns. Use `"any"` to guarantee a tool call instead of text.
**Distractor:** giving every agent every tool.
**Current-model note:** forced/`any` `tool_choice` returns a 400 on Opus 5.5, Sonnet 5.5 and Fable 5.1+ (see the callout above).
**Lessons:** [designing tools](lesson:tools-design), [tool use fundamentals](lesson:tools-fundamentals), [multi-agent](lesson:agents-multi-agent)

### 2.4 Integrate MCP servers into Claude Code and agent workflows
**Knowledge:** scoping: **project** (`.mcp.json`, committed, shared) versus **user** (`~/.claude.json`, personal or experimental). Local scope is the default for `claude mcp add` and is also stored in `~/.claude.json`, under the project path. Environment-variable expansion in `.mcp.json` (`${GITHUB_TOKEN}`, `${VAR:-default}`) keeps secrets out of git. Tools from all configured servers are discovered at connection and available together. **MCP resources** expose content catalogs (issue summaries, doc trees, DB schemas) and cut down exploratory calls.
**Skills:** commit shared servers in `.mcp.json` with env expansion. Put personal servers in `~/.claude.json`. Expand MCP tool descriptions so the agent doesn't fall back to built-in Grep. **Prefer existing community servers** (for example Jira) over custom ones for standard integrations. Expose catalogs as resources.
**Distractor:** a hard-coded token in a committed `.mcp.json`; building a custom Jira server.
**Lessons:** [MCP in Claude Code](lesson:cc-mcp), [MCP architecture](lesson:mcp-architecture), [integrating MCP](lesson:mcp-integration)

### 2.5 Select and apply built-in tools effectively
**Knowledge:** **Grep** searches file *contents* (function names, error strings, imports). **Glob** matches file *paths* (`**/*.test.tsx`). **Read/Write** handle whole files; **Edit** makes targeted changes anchored on unique text. When Edit fails on non-unique text, fall back to Read + Write.
**Skills:** Grep for callers and error messages. Glob for naming patterns. Read + Write when there's no unique anchor. Build understanding **incrementally**: Grep to find entry points, then Read to follow imports, not read everything upfront. Trace usage through wrapper modules by first listing the exported names, then grepping for each.
**Distractor:** Glob for content searches; reading the whole repo upfront.
**Lessons:** [built-in tools](lesson:cc-builtin-tools), [large codebases](lesson:cc-codebase-exploration)

---

## Domain 3: Claude Code Configuration & Workflows (20%)

### 3.1 Configure CLAUDE.md files with appropriate hierarchy, scoping, and modular organization
**Knowledge:** the hierarchy: **user** (`~/.claude/CLAUDE.md`), **project** (`./CLAUDE.md` or `./.claude/CLAUDE.md`) and **directory-level** (subdirectory `CLAUDE.md`, loaded on demand when Claude touches files there). User-level files are *not* shared through version control. **`@import`** (`@path/to/file`, up to four hops) keeps things modular. `.claude/rules/` is an alternative to one monolithic file.
**Skills:** diagnose hierarchy bugs, such as a new teammate missing instructions that live in someone's user-level file. `@import` the relevant standards into each package's CLAUDE.md. Split big files into `.claude/rules/testing.md`, `api-conventions.md`, `deployment.md`. Use **`/memory`** to see which memory files are loaded (`/context` also lists them).
**Distractor:** "put team standards in `~/.claude/CLAUDE.md`".
**Lessons:** [CLAUDE.md hierarchy](lesson:cc-claude-md), [rules and memory](lesson:cc-rules-memory)

### 3.2 Create and configure custom slash commands and skills
**Knowledge:** project commands live in `.claude/commands/` (shared through git); personal ones in `~/.claude/commands/`. Skills live in `.claude/skills/<name>/SKILL.md`, with frontmatter such as **`context: fork`**, **`allowed-tools`** and **`argument-hint`**. `context: fork` runs the skill in an isolated subagent so its output doesn't pollute the main conversation. Personal variants go in `~/.claude/skills/` **under a different name**. A personal skill with the same name overrides the project one.
**Skills:** create team commands in `.claude/commands/`. Use `context: fork` for verbose analysis or brainstorming. Limit tools through `allowed-tools`. Use `argument-hint` to prompt for required parameters. Choose **skills for on-demand task workflows** and **CLAUDE.md for always-loaded universal standards**.
**Distractor:** a command defined in CLAUDE.md or in an invented `.claude/config.json`.
**Lessons:** [skills and commands](lesson:cc-skills-commands)

```markdown title=".claude/skills/arch-survey/SKILL.md"
---
name: arch-survey
description: Survey a package's architecture and return a one-page summary. Use before planning cross-package changes.
context: fork
argument-hint: "[package-path]"
allowed-tools: Read Grep Glob
---
Survey $ARGUMENTS: entry points, module boundaries, external deps, test layout.
Return at most 40 lines. Do not edit files.
```

### 3.3 Apply path-specific rules for conditional convention loading
**Knowledge:** `.claude/rules/*.md` files with YAML **`paths`** globs load only when Claude works on matching files. That saves context and tokens. Globs beat directory CLAUDE.md files for conventions that **span directories** (test files everywhere).
**Skills:** write rules like `paths: ["terraform/**/*"]`. Apply conventions by file type wherever the file lives (`**/*.test.tsx`). Prefer path rules over subdirectory CLAUDE.md for scattered files.
**Distractor:** one CLAUDE.md per directory; a skill per code type (skills need invocation).
**Lessons:** [path-scoped rules](lesson:cc-rules-memory)

### 3.4 Determine when to use plan mode vs direct execution
**Knowledge:** **plan mode** is for large-scale, multi-file, architectural changes with several valid approaches. It lets you explore safely before committing and prevents rework. **Direct execution** suits simple, well-scoped changes. The **Explore subagent** keeps verbose discovery out of the main context and returns a summary.
**Skills:** plan mode for microservice restructuring, a library migration across 45+ files, or a choice between integration approaches with different infrastructure needs. Direct execution for a single-file fix with a clear stack trace or a one-condition validation. Use Explore in discovery-heavy phases. **Combine** them: plan the migration, then execute it directly.
**Distractor:** "start direct, switch to plan if it gets complex" when the complexity is already stated.
**Lessons:** [explore-plan-code](lesson:cc-explore-plan-code), [permission modes](lesson:cc-models-modes), [subagents](lesson:cc-subagents)

### 3.5 Apply iterative refinement techniques for progressive improvement
**Knowledge:** concrete **input/output examples** beat prose when prose is read inconsistently. Test-driven iteration: write tests first, then share the failures. The **interview pattern**: Claude asks questions to surface what you missed. Send **interacting** problems in one message and fix **independent** ones sequentially.
**Skills:** give 2–3 I/O examples for transformations. Write tests that cover behaviour, edge cases and performance before implementing. Interview before building in unfamiliar territory (cache invalidation, failure modes). Give specific failing test cases for edge cases (nulls in migrations). Batch interacting fixes into one detailed message.
**Distractor:** rewording the prose instructions again; fixing interacting bugs one at a time.
**Lessons:** [TDD and iteration](lesson:cc-tdd-iteration), [prompting Claude Code](lesson:cc-prompting-for-code)

### 3.6 Integrate Claude Code into CI/CD pipelines
**Knowledge:** **`-p` / `--print`** runs non-interactively. **`--output-format json`** with **`--json-schema`** gives structured CI output. CLAUDE.md supplies project context (test standards, fixtures, review criteria) to CI runs. **Session isolation**: the session that wrote the code is a worse reviewer of it than an independent instance.
**Skills:** run with `-p` so nothing hangs waiting for input. Emit schema-validated JSON findings and post them as inline PR comments. On re-runs, include the **prior findings** and report only new or still-unaddressed issues. Put the **existing test files** in context so generated tests don't duplicate them. Document testing standards and fixtures in CLAUDE.md.
**Distractor:** `CLAUDE_HEADLESS`, `--batch`, redirecting stdin from `/dev/null`.
**Lessons:** [headless mode](lesson:cc-headless), [CI/CD](lesson:cc-ci-cd), [git and review](lesson:cc-git-github)

```bash title="ci-review.sh"
claude -p "Review the diff in $PR_DIFF against CLAUDE.md review criteria. Prior findings: $(cat prior.json). Report only new or unaddressed issues." \
  --output-format json \
  --json-schema "$(cat findings.schema.json)" > findings.json
```

---

## Domain 4: Prompt Engineering & Structured Output (20%)

### 4.1 Design prompts with explicit criteria to improve precision and reduce false positives
**Knowledge:** explicit criteria ("flag a comment only when its claimed behaviour contradicts the code") beat vague ones ("check comments are accurate"). "Be conservative" or "only high-confidence findings" doesn't improve precision. A **high false-positive category erodes trust in the accurate ones**.
**Skills:** define what to report (bugs, security) and what to skip (minor style, local patterns), instead of filtering on confidence. **Temporarily disable** high-FP categories while you fix their prompts. Give explicit severity definitions with **code examples per level**.
**Lessons:** [core prompting principles](lesson:prompt-core-principles), [CI/CD review](lesson:cc-ci-cd)

### 4.2 Apply few-shot prompting to improve output consistency and quality
**Knowledge:** few-shot is the most effective fix when detailed instructions still produce inconsistent format. Examples show how to handle **ambiguous cases** and help the model **generalize** judgment to new patterns. They also reduce extraction hallucination (informal measurements, varied structures).
**Skills:** write 2–4 targeted examples that show **why** one action beat the plausible alternatives. Demonstrate the exact format (location, issue, severity, suggested fix). Show acceptable patterns next to genuine issues to cut false positives. Cover varied document structures (inline citations vs bibliography). Add examples that fix empty or null extraction of required fields.
**Lessons:** [few-shot done right](lesson:prompt-examples)

### 4.3 Enforce structured output using tool use and JSON schemas
**Knowledge:** `tool_use` with a JSON schema is the most reliable way to get schema-compliant output with **no syntax errors**. `tool_choice` `"auto"` lets the model reply in text, `"any"` forces some tool, and named forcing picks one. Strict schemas stop **syntax** errors but not **semantic** ones (line items that don't sum, values in the wrong field). Schema design: required vs optional fields, and enums with `"other"` + a detail string.
**Skills:** define extraction tools and read the `tool_use` input. Use `"any"` when there are several schemas and the document type is unknown. Force `extract_metadata` before enrichment. Make fields **nullable** when the source may lack them, so the model doesn't fabricate to fill a required field. Add `"unclear"` and `"other"` + detail. Put format-normalization rules in the prompt alongside the schema.
**Current API:** structured outputs via `output_config.format` and `strict: true` on tools are today's guaranteed-schema mechanisms; forced `tool_choice` 400s on the newest models.
**Lessons:** [structured outputs](lesson:api-structured-outputs), [tool use fundamentals](lesson:tools-fundamentals)

```json title="extract_invoice input_schema (excerpt)"
{"type": "object", "additionalProperties": false,
 "required": ["vendor_name", "stated_total", "calculated_total", "po_number", "category"],
 "properties": {
   "vendor_name": {"type": "string"},
   "po_number": {"type": ["string", "null"], "description": "null if no PO appears in the document"},
   "stated_total": {"type": "number"},
   "calculated_total": {"type": "number", "description": "Sum of line items as you computed them"},
   "category": {"type": "string", "enum": ["hardware", "software", "services", "unclear", "other"]},
   "category_detail": {"type": ["string", "null"], "description": "Required when category is other"}}}
```

### 4.4 Implement validation, retry, and feedback loops for extraction quality
**Knowledge:** **retry with error feedback**: put the specific validation errors in the retry. Retries **don't help when the information isn't in the source**; they do help with format and structure errors. Feedback loops: a **`detected_pattern`** field lets you analyse why developers dismiss findings. Semantic validation errors differ from the syntax errors tool use already eliminates.
**Skills:** send the follow-up with the original document, the failed extraction and the exact errors. Recognise futile retries (the data lives in an external document you didn't provide). Add `detected_pattern` to findings. Design self-checks: extract `calculated_total` next to `stated_total`, and add a `conflict_detected` boolean.
**Lessons:** [structured outputs](lesson:api-structured-outputs), [evals iteration](lesson:evals-iteration)

### 4.5 Design efficient batch processing strategies
**Knowledge:** the Message Batches API costs **50% less**, processes within **up to 24 hours**, and has **no latency SLA**. It suits non-blocking work (overnight reports, weekly audits, nightly test generation), not blocking pre-merge checks. There is **no multi-turn tool calling within one request**. **`custom_id`** correlates requests with results, which arrive in any order.
**Skills:** synchronous API for blocking checks, batch for overnight work. Work out submission cadence from the SLA: with a 30-hour SLA and up to 24 hours of processing, submit at least every **6 hours**. The guide's example uses 4-hour windows to leave margin. Resubmit **only failed `custom_id`s**, with fixes (chunk oversized docs). Refine the prompt on a sample before the big run.
**Lessons:** [Message Batches](lesson:ctx-batches)

### 4.6 Design multi-instance and multi-pass review architectures
**Knowledge:** self-review is weak because the model keeps its generation reasoning. **Independent instances** catch more than self-review instructions *or extended thinking*. Multi-pass means per-file local passes plus cross-file integration passes, which avoids dilution and contradictory findings.
**Skills:** have a second instance review without the generator's context. Split big reviews into per-file and integration passes. Run verification passes where the model **self-reports confidence per finding** so findings can be routed.
**Lessons:** [git and code review](lesson:cc-git-github), [grading](lesson:evals-grading), [CI/CD](lesson:cc-ci-cd)

---

## Domain 5: Context Management & Reliability (15%)

### 5.1 Manage conversation context to preserve critical information across long interactions
**Knowledge:** progressive summarization blurs numbers, percentages, dates and customer expectations. **Lost in the middle**: the start and end of long inputs are processed reliably, the middle less so. Tool results pile up tokens out of proportion to their relevance (40+ fields when 5 matter). Pass the **complete conversation history** on every API call.
**Skills:** keep a persistent **"case facts" block** (amounts, dates, order IDs, statuses) in every prompt, outside the summarized history. Keep a separate structured issue layer for multi-issue sessions. **Trim tool outputs** to the relevant fields before they accumulate. Put key-findings summaries **first** and use clear section headers. Require subagents to include metadata (dates, sources, method). Have upstream agents return **structured facts** instead of verbose reasoning when downstream context budgets are tight.
**Lessons:** [long context](lesson:ctx-long-context), [prompt structure](lesson:prompt-structure), [conversations](lesson:api-conversations)

### 5.2 Design effective escalation and ambiguity resolution patterns
**Knowledge:** valid triggers are an explicit request for a human, a **policy exception or gap** (not just complexity), and an inability to make progress. Escalate immediately on an explicit demand, but offer a resolution when a frustrated customer's issue is simple. Sentiment and self-reported confidence are unreliable proxies. **Multiple customer matches** call for clarification, not a heuristic pick.
**Skills:** put explicit escalation criteria with few-shot examples in the system prompt. Honor a request for a human **without investigating first**. Acknowledge frustration and offer resolution, escalating if the customer repeats the request. Escalate when policy is **silent or ambiguous** (competitor price-match when policy covers only own-site). Ask for more identifiers on multiple matches.
**Lessons:** [reliability and escalation](lesson:agents-reliability), [few-shot](lesson:prompt-examples)

### 5.3 Implement error propagation strategies across multi-agent systems
**Knowledge:** structured error context (failure type, the query attempted, partial results, alternatives) lets the coordinator recover intelligently. Access failures differ from valid empty results. Generic statuses hide context. **Silent suppression** and **killing the whole workflow** are both anti-patterns.
**Skills:** return structured error context. Distinguish access failures from empty results. Recover locally from transient errors and propagate only what you can't resolve. Annotate the synthesis with **coverage**: which findings are well-supported and which areas have gaps from unavailable sources.
**Lessons:** [reliability](lesson:agents-reliability), [multi-agent](lesson:agents-multi-agent)

### 5.4 Manage context effectively in large codebase exploration
**Knowledge:** **context degradation** in long sessions shows up as inconsistent answers and talk of "typical patterns" instead of the specific classes found earlier. **Scratchpad files** persist findings across context boundaries. Subagent delegation isolates verbose exploration. For **crash recovery**, each agent exports its state to a known location and the coordinator loads a **manifest** on resume.
**Skills:** spawn subagents for specific questions ("find all test files", "trace refund flow dependencies"). Keep scratchpad files and consult them later. Summarize a phase before spawning the next phase's subagents, and inject that summary. Design manifest-based recovery. Use **`/compact`** when verbose discovery fills the context.
**Lessons:** [large codebases](lesson:cc-codebase-exploration), [sessions and context](lesson:cc-sessions-context), [long context](lesson:ctx-long-context)

### 5.5 Design human review workflows and confidence calibration
**Knowledge:** an aggregate figure (97% overall) can **mask** poor segments. Use **stratified random sampling** of high-confidence extractions to measure error rates and catch new error patterns. Field-level confidence must be **calibrated on labeled validation sets**. Validate per document type and per field before automating.
**Skills:** sample the high-confidence slice continuously. Analyse accuracy by doc type × field before reducing review. Output field-level confidence and set thresholds from labeled data. Send low-confidence or contradictory extractions to the limited human capacity first.
**Lessons:** [grading](lesson:evals-grading), [success criteria](lesson:evals-success-criteria)

### 5.6 Preserve information provenance and handle uncertainty in multi-source synthesis
**Knowledge:** attribution gets lost when summaries compress claims without their sources. Structured **claim-source mappings** must be preserved and merged. For conflicting credible statistics, **annotate the conflict with sources**; don't pick one. Require publication or collection **dates** so that time differences aren't mistaken for contradictions.
**Skills:** subagents output claim → URL / document / excerpt mappings that survive synthesis. Reports separate **well-established** from **contested** findings and keep the original characterizations and methodological context. Analysis finishes with conflicts annotated, and the coordinator reconciles. Require dates. Render each content type appropriately: financial data as tables, news as prose, technical findings as lists.
**Lessons:** [reliability and provenance](lesson:agents-reliability), [retrieval and citations](lesson:ctx-rag), [citations](lesson:api-vision-documents)

---

## Technologies list (appendix, condensed)

Agent SDK (agent definitions, loops, `stop_reason`, hooks, Task spawning, `allowedTools`). MCP (servers, tools, resources, `isError`, descriptions, `.mcp.json`, env expansion). Claude Code (CLAUDE.md hierarchy, `.claude/rules/` paths, `.claude/commands/`, `.claude/skills/` with `context: fork`, `allowed-tools`, `argument-hint`, plan mode, `/memory`, `/compact`, `--resume`, `fork_session`, Explore). CLI (`-p`, `--output-format json`, `--json-schema`). Claude API (`tool_use` + JSON schemas, `tool_choice`, `stop_reason`, `max_tokens`, system prompts). Message Batches (50%, 24h, `custom_id`, polling, no multi-turn tools). JSON Schema (required/optional, enums, nullable, other + detail, strict). Pydantic validation-retry. Built-in tools. Few-shot. Prompt chaining. Context management (lost in the middle, scratchpads). Sessions. Confidence calibration and stratified sampling.

## In scope vs out of scope

| In scope (explicitly tested) | Out of scope (will not appear) |
|---|---|
| Agentic loop control via `stop_reason`, tool result handling, termination | Fine-tuning or training custom models |
| Coordinator–subagent orchestration, decomposition, parallel subagents, iterative refinement | API authentication, billing, account management |
| Explicit context passing, structured state persistence, manifest-based crash recovery | Language/framework implementation detail beyond tool and schema config |
| Tool descriptions, split vs consolidate, naming to reduce ambiguity | Deploying or hosting MCP servers (infra, networking, containers) |
| MCP resources for catalogs, tools for actions, description quality | Claude's internal architecture, training, weights |
| MCP config: project vs user scope, env expansion, simultaneous servers | Constitutional AI, RLHF, safety training |
| Structured errors: transient / validation / business / permission, local recovery | Embedding models, vector DB internals |
| Escalation: explicit criteria, honoring requests, policy gaps | Computer use |
| CLAUDE.md hierarchy, `@import`, `.claude/rules/` globs | Vision / image analysis |
| Commands and skills: scope, `context: fork`, `allowed-tools`, `argument-hint` | Streaming / SSE implementation |
| Plan mode vs direct execution | Rate limits, quotas, pricing calculations |
| Iterative refinement: I/O examples, TDD, interview, batching interacting issues | OAuth, key rotation, auth protocols |
| Structured output via `tool_use`, `tool_choice`, nullable fields | Cloud-provider-specific configuration (AWS, GCP, Azure) |
| Few-shot for ambiguity, format, false-positive reduction | Benchmarks and model comparison metrics |
| Batch API fit, latency tolerance, `custom_id` failure handling | Prompt caching implementation (beyond knowing it exists) |
| Context optimization: trimming, fact extraction, position-aware ordering | Token counting and tokenization |
| Human review: calibration, stratified sampling, segment accuracy | |
| Provenance: claim-source maps, dates, conflict annotation, coverage gaps | |

:::tip Use the out-of-scope list for elimination
If an option's merit depends on an out-of-scope topic ("enable prompt caching to fix the inconsistency", "use a vision model", "add an embedding index"), it is very unlikely to be the key. Out-of-scope topics can still show up as distractors.
:::

## Study plan from this blueprint

1. **Weeks 1–2:** Domain 1 and Domain 3 lessons (47% of the exam combined). Do [labs 1 and 2](lesson:ccarf-labs).
2. **Week 3:** Domains 2 and 4. Do labs 3 and 4.
3. **Week 4:** Domain 5, then the scenario walk-throughs, then the practice bank in 15-item timed blocks per scenario. Retake missed task statements until you are at 90%+.

:::key Key takeaways
- 60 items, 120 minutes, 4 of 6 scenarios, scaled 720. D1 27%, D3 and D4 20% each, D2 18%, D5 15%.
- 30 task statements. Each tests a principle with a predictable distractor: prompt vs enforcement, vague vs explicit criteria, generic vs structured errors, bigger window vs restructuring.
- Domain 1 hinges on `stop_reason` loops, hub-and-spoke with explicit context passing, hooks for guarantees, and resume vs fresh-with-summary.
- Domain 3 is all exact mechanics: file locations, scopes, frontmatter keys, CLI flags. Know them cold.
- Domains 4 and 5 reward preserving information (nullable fields, case facts, claim-source maps, dates, coverage annotations) and measuring by segment.
- Answer in the guide's terms (Task tool, forced `tool_choice`) but know the current product equivalents.
:::

```quiz
[
  {"q": "Which domain carries the most weight on CCAR-F?", "options": ["Claude Code Configuration & Workflows", "Agentic Architecture & Orchestration", "Prompt Engineering & Structured Output", "Tool Design & MCP Integration"], "answer": 1, "explain": "Domain 1, Agentic Architecture & Orchestration, is 27%. Domains 3 and 4 are 20% each, Domain 2 is 18% and Domain 5 is 15%."},
  {"q": "Which topic is explicitly out of scope for CCAR-F?", "options": ["MCP resources for content catalogs", "Message Batches failure handling by custom_id", "Prompt caching implementation details", "Path-scoped rules with glob patterns"], "answer": 2, "explain": "Prompt caching is out of scope beyond knowing it exists. The other three are listed in-scope topics."},
  {"q": "With a 30-hour end-to-end SLA and batch processing that can take up to 24 hours, what is the maximum interval between batch submissions that still guarantees the SLA for a document arriving just after a submission?", "options": ["24 hours", "12 hours", "6 hours", "30 hours"], "answer": 2, "explain": "Worst case, a document waits a full submission interval and then up to 24 hours of processing, so the interval must be at most 30 - 24 = 6 hours. The guide's example uses 4-hour windows for margin."},
  {"q": "Under task statement 3.3, why are .claude/rules/ files with paths globs preferred over subdirectory CLAUDE.md files for test conventions?", "options": ["Rules files are loaded at startup in every session, so conventions are never missed", "Subdirectory CLAUDE.md files are ignored unless they are @imported from the root file", "Globs match files by type in any directory, while CLAUDE.md files are bound to one directory", "Rules files travel through git, whereas subdirectory CLAUDE.md files stay local"], "answer": 2, "explain": "Tests scattered next to the code they test span many directories. A **/*.test.tsx glob matches them all. Path-scoped rules load on demand when Claude touches matching files, not at startup, and both file types can be committed."},
  {"q": "Which statement about strict JSON schemas via tool use is correct (task 4.3)?", "options": ["They eliminate both malformed JSON and semantically wrong values such as bad totals", "They stop syntax errors, not semantic ones", "They add nothing if the system prompt already asks for valid JSON output", "They require every property to be listed as required and non-nullable"], "answer": 1, "explain": "Schema enforcement guarantees structure, not meaning. That's why you add calculated_total next to stated_total and validation-retry loops. Optional or nullable fields are encouraged to prevent fabrication."}
]
```

```flashcards
[
  {"front": "CCAR-F domain weights", "back": "D1 Agentic 27%, D2 Tools/MCP 18%, D3 Claude Code 20%, D4 Prompting/Structured 20%, D5 Context/Reliability 15%"},
  {"front": "1.1 loop anti-patterns", "back": "Parsing natural language for 'done', arbitrary iteration caps as the primary stop, treating assistant text as completion"},
  {"front": "1.3 how parallel subagents are spawned", "back": "Multiple Task (now Agent) tool calls in ONE coordinator response; allowedTools must include the tool"},
  {"front": "2.2 four error categories", "back": "Transient, validation, business (policy), permission; plus isRetryable and a human-readable message"},
  {"front": "2.4 MCP scopes", "back": "Project: .mcp.json (committed, ${VAR} expansion). User/local: ~/.claude.json (personal)"},
  {"front": "3.2 context: fork", "back": "Runs a skill in an isolated subagent context so verbose output doesn't pollute the main conversation"},
  {"front": "3.6 CI flags", "back": "-p/--print (non-interactive), --output-format json, --json-schema (print mode only)"},
  {"front": "4.4 when retries fail", "back": "When the information is absent from the source (e.g. in an external doc not provided); retries fix format/structure errors"},
  {"front": "5.5 why 97% overall accuracy can mislead", "back": "Aggregates mask weak document types and fields; validate per segment and stratify-sample high-confidence outputs"},
  {"front": "5.6 conflicting statistics from credible sources", "back": "Keep both with source attribution and dates; mark the finding as contested rather than picking one"}
]
```
