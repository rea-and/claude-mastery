---
id: ccarf-scenarios-2
title: "Scenario walk-throughs: dev productivity, CI, structured extraction"
minutes: 40
level: advanced
certs: ["CCAR-F:1.6", "CCAR-F:1.7", "CCAR-F:2.1", "CCAR-F:2.4", "CCAR-F:2.5", "CCAR-F:3.4", "CCAR-F:3.6", "CCAR-F:4.1", "CCAR-F:4.2", "CCAR-F:4.3", "CCAR-F:4.4", "CCAR-F:4.5", "CCAR-F:4.6", "CCAR-F:5.1", "CCAR-F:5.4", "CCAR-F:5.5"]
summary: "Know official CCAR-F scenarios 4-6 well enough to predict the questions: the architecture each implies, the decision points examiners probe, and the distractors that recur."
---

Scenarios 4–6 move the weight away from conversational agents. Scenario 4 is about tools and exploring codebases, scenario 5 about running Claude Code unattended and reviewing precisely, and scenario 6 about schema-driven extraction at scale. Together they carry most of Domain 4 (prompting and structured output) and a good share of Domains 2, 3 and 5. As in [part 1](lesson:ccarf-scenarios-1), each section gives the frame, the implied architecture, the decision points with the winning answer and the classic distractor, and practice items.

---

## Scenario 4: Developer Productivity with Claude

> You are building developer productivity tools using the **Claude Agent SDK**. The agent helps engineers **explore unfamiliar codebases**, understand **legacy systems**, generate **boilerplate**, and automate repetitive tasks. It uses the **built-in tools (Read, Write, Bash, Grep, Glob)** and integrates with **MCP servers**.
> Primary domains: 2 Tools/MCP, 3 Claude Code, 1 Agentic.

### What the frame tells you

- **Built-in tool selection is testable trivia with a principle underneath.** Grep searches content, Glob matches paths, Edit needs a unique anchor, and understanding is built incrementally.
- **"Unfamiliar" and "legacy" mean big codebases**, so questions on context degradation, subagent isolation, scratchpads, and adaptive decomposition.
- **MCP integration**: scoping, env expansion, community vs custom servers, resources for catalogs, and descriptions good enough to beat Grep.
- **Sessions**: multi-day investigations bring in resume by name, forking, and fresh-start-with-summary.

```mermaid
flowchart LR
  Q["Engineer question"] --> M["Main agent: keeps high-level map"]
  M -->|"Task: 'find all callers of PaymentGateway.charge'"| E1["Explore subagent: Grep → Read"]
  M -->|"Task: 'list test files and frameworks'"| E2["Explore subagent: Glob"]
  E1 --> SP[("scratchpad.md: key findings")]
  E2 --> SP
  SP --> M
  M --> MCP["MCP: Jira (community server), schema resources"]
  M --> OUT["Answer / plan / boilerplate"]
```

### Decision points and what wins

| Decision point | Task | Preferred answer | Classic distractor |
|---|---|---|---|
| Find every call site of `legacyAuth()` | 2.5 | **Grep** for the function name | Glob `**/*auth*` (matches names, not contents) |
| Find all Storybook files | 2.5 | **Glob** `**/*.stories.tsx` | Grep "stories" |
| Edit fails: anchor text appears 6 times | 2.5 | **Read + Write** the whole file (or a longer unique anchor) | Retry Edit with the same string |
| Agent reads 300 files upfront and runs out of context | 2.5 / 5.4 | **Incremental**: Grep entry points, Read along imports | Bigger window |
| Function re-exported through barrel and wrapper modules | 2.5 | **List the exported names first**, then Grep each across the repo | Grep only the original name |
| Agent uses Grep instead of the richer code-search MCP tool | 2.4 | **Improve the MCP tool's description** (capabilities, outputs, when to prefer it) | Remove Grep |
| Team needs Jira access | 2.4 | **Existing community MCP server** | Build a custom Jira server |
| Shared server needs a token | 2.4 | `.mcp.json` with **`${JIRA_TOKEN}`** expansion | Token committed in the file |
| Personal experimental server | 2.4 | **User scope** in `~/.claude.json` | Add it to the team `.mcp.json` |
| Agent makes 20 exploratory calls to learn the DB schema | 2.4 | Expose schemas as **MCP resources** | Paste the schema into the system prompt every time |
| After 2 hours, answers refer to "typical service patterns" | 5.4 | **Context degradation**: scratchpad of findings, subagents, `/compact` or fresh session with summary | Keep pushing; switch model |
| "Add tests to this legacy monolith" | 1.6 | **Adaptive decomposition**: map structure, find high-impact areas, prioritized plan that adapts | Fixed per-directory pipeline |
| Continue yesterday's investigation | 1.7 | `--resume auth-audit` (**named session**) | Start over |
| Files changed since the session's analysis | 1.7 | Resume and **name the changed files** for targeted re-analysis, or start fresh with a summary if much is stale | Resume silently and trust old reads |
| Compare two refactoring strategies | 1.7 | **Fork** from the shared analysis (`--fork-session` / `fork_session`) | Two unrelated sessions that both redo the analysis |
| Long multi-agent job crashes midway | 5.4 | Each agent **exports state**; coordinator loads a **manifest** on resume | Restart from scratch |

:::tip Resume vs fresh: one rule
**Resume** when prior context is mostly still true. Tell it what changed. **Start fresh with an injected summary** when much of the prior tool output is stale. A resumed session trusts old `Read` results, which is how you get confident wrong answers about code that no longer exists.
:::

### Practice item (Scenario 4)

**Item.** Engineers ask "where is the retry policy for outbound webhooks configured?" The agent Globs `**/*webhook*`, finds 2 files, reads them, and answers incorrectly: the policy lives in `http/clientDefaults.ts`. Most effective improvement?
*Key:* guide the agent (through its system prompt or a skill) to **Grep file contents** for the relevant identifiers (`retry`, `backoff`, the webhook client name) and then follow imports with Read (task 2.5). **Distractors:** "Glob more broadly" (still matches names), "read every file in `src/`" (exhausts context), "add a vector index" (out of scope and over-engineered).

---

## Scenario 5: Claude Code for Continuous Integration

> You are integrating **Claude Code into your CI/CD pipeline**. The system runs automated **code reviews**, **generates test cases**, and provides **feedback on pull requests**. You need to design prompts that provide **actionable feedback** and **minimize false positives**.
> Primary domains: 3 Claude Code, 4 Prompting/Structured.

### What the frame tells you

- **Unattended execution**: `-p`, structured JSON output, CLAUDE.md as the context channel.
- **"Minimize false positives"** is the heart of task 4.1: explicit categorical criteria, not "be conservative". Also few-shot examples separating acceptable patterns from real issues (4.2), and `detected_pattern` fields for analysing dismissals (4.4).
- **Review architecture**: an independent reviewer instance, per-file plus integration passes (4.6, 1.6).
- **Cost and latency fit**: batch for nightly jobs, synchronous for merge gates (4.5).

```mermaid
flowchart TD
  PR["PR opened / updated"] --> J["CI job"]
  J --> P1["Per-file passes: claude -p, local issues"]
  P1 --> P2["Integration pass: cross-file data flow"]
  P2 --> V["Verification pass: confidence per finding"]
  V --> F["--output-format json + --json-schema → findings.json"]
  F --> D{"New or still-unaddressed vs prior findings?"}
  D -->|new| C["Post inline PR comments"]
  D -->|duplicate| X["Suppress"]
  N["Nightly: test generation over changed modules"] --> B["Message Batches (50% cheaper, ≤24h)"]
  MD["CLAUDE.md: review criteria, severity examples, test standards, fixtures"] -.-> P1
  MD -.-> P2
```

### Decision points and what wins

| Decision point | Task | Preferred answer | Classic distractor |
|---|---|---|---|
| Developers ignore bot comments: 40% are style nits | 4.1 | **Explicit report/skip criteria** (report bugs and security; skip style and local patterns) | "Only report high-confidence findings" |
| One category (naming) is 70% false positives and tanks trust | 4.1 | **Temporarily disable that category** while you fix its prompt | Keep it on; add a disclaimer |
| Severity labels inconsistent across runs | 4.1 / 4.2 | **Severity definitions with concrete code examples per level** | Ask for a 1–10 score |
| Output format varies (some comments lack a fix) | 4.2 | **Few-shot examples** in the target format (location, issue, severity, suggested fix) | Longer format instructions |
| Flags an idiomatic pattern the team accepts | 4.2 | **Few-shot pairs**: acceptable pattern vs genuine issue, with reasoning | Hard-code an ignore list |
| Can't tell why developers dismiss findings | 4.4 | Add a **`detected_pattern`** field to findings and analyse dismissals by pattern | Survey developers |
| Re-run after new commits re-posts the same 12 comments | 3.6 | Pass **prior findings**; report only new or still-unaddressed issues | Delete old comments first |
| Generated tests duplicate existing ones | 3.6 | Put **existing test files** in context | "Avoid duplicates" in the prompt |
| Generated tests are low-value (getters, trivial mocks) | 3.6 | **Document testing standards, valuable-test criteria and fixtures in CLAUDE.md** | Lower the test count |
| Findings must become inline PR comments | 3.6 | **`--output-format json` + `--json-schema`** | Regex the prose output |
| Same session writes and reviews code; misses its own bugs | 3.6 / 4.6 | **Independent reviewer instance** without the generator's context | "Review carefully" instruction; extended thinking |
| Large PR review is shallow and contradictory | 4.6 / 1.6 | **Per-file passes + an integration pass** | Bigger model; consensus voting across runs |
| Route which findings need human attention | 4.6 | **Verification pass** with a confidence score per finding | Show everything |
| Nightly full-repo test generation is expensive | 4.5 | **Message Batches** (50% off) | Batch the blocking PR check too |

:::exam Precision questions: the trap words
"Be conservative", "only report issues you are confident about", "use your judgment" and "avoid false positives" are all **non-answers** in the guide's terms, because they don't change what counts as an issue. The winning options **define categories** ("report: null-dereference, injection, auth bypass, data loss; do not report: naming, formatting, patterns consistent with the surrounding file") and **show examples**.
:::

```markdown title="CLAUDE.md (review section)"
## Automated review criteria
Report ONLY:
- Correctness bugs (null/undefined deref, off-by-one, wrong condition, unhandled promise rejection)
- Security (injection, authz bypass, secrets in code, unsafe deserialization)
- Data loss or corruption risks
Do NOT report: naming, formatting, import order, or patterns that match the surrounding file.
Severity:
- critical: exploitable or data-destroying. Example: `db.query("... WHERE id=" + req.params.id)`
- major: wrong result in a reachable path. Example: `if (items.length > 0 || user)` where `&&` is intended
- minor: edge-case robustness. Example: missing timeout on outbound fetch
Test standards: integration tests use fixtures in `test/fixtures/`; don't test trivial getters.
```

### Practice item (Scenario 5)

**Item.** Your PR-review job posts findings as comments. After the team added "Only report findings you are at least 90% confident in," precision barely moved and recall dropped. What should you do instead?
*Key:* replace the confidence filter with **explicit categorical criteria** (what to report, what to skip) and add **few-shot examples** that contrast accepted patterns with genuine issues (tasks 4.1 and 4.2). **Distractors:** raise the threshold to 95% (same broken mechanism), use a larger model (doesn't define what counts as an issue), require two of three runs to agree (suppresses real but intermittent findings).

---

## Scenario 6: Structured Data Extraction

> You are building a **structured data extraction** system using Claude. The system extracts information from **unstructured documents**, **validates the output using JSON schemas**, and maintains **high accuracy**. It must **handle edge cases gracefully** and **integrate with downstream systems**.
> Primary domains: 4 Prompting/Structured, 5 Context/Reliability.

### What the frame tells you

- **Schema mechanics**: tool use or structured outputs for guaranteed syntax; nullable fields; enums with `"other"`/`"unclear"`; semantic validation on top.
- **Retry logic**: what retries can fix (format, structure) and what they can't (missing information).
- **Scale**: batch strategy, `custom_id` failure handling, refining prompts on a sample first.
- **Accuracy claims**: aggregate vs segmented metrics, calibrated field-level confidence, stratified sampling, human review routing.

```mermaid
flowchart TD
  DOC["Documents"] --> S["Sample run: refine prompt + few-shot"]
  S --> BATCH["Message Batches: custom_id per document"]
  BATCH --> EX["Extraction via schema-enforced tool or output_config.format"]
  EX --> VAL{"Semantic validation (Pydantic): totals sum? fields plausible?"}
  VAL -->|"format/structure error"| RETRY["Retry with doc + failed output + specific errors"]
  RETRY --> VAL
  VAL -->|"info absent from source"| NULL["Accept null / flag missing; no retry"]
  VAL -->|"pass"| CONF{"Field confidence ≥ calibrated threshold?"}
  CONF -->|no| HR["Human review queue (prioritized)"]
  CONF -->|yes| DS["Downstream system"]
  DS -.->|"stratified random sample"| QA["QA: error rate by doc type × field"]
```

### Decision points and what wins

| Decision point | Task | Preferred answer | Classic distractor |
|---|---|---|---|
| Occasional malformed JSON breaks the parser | 4.3 | **Schema-enforced output** (tool use with JSON schema / strict / structured outputs) | Regex repair; "return valid JSON" in caps |
| Model invents a PO number when none exists | 4.3 | Make the field **nullable/optional** and say null is expected when absent | Make it required "so it's always filled" |
| New invoice categories keep appearing | 4.3 | Enum with **`"other"` + detail** string (and `"unclear"`) | Free-text category; ever-growing enum |
| Line items don't sum to the total | 4.3 / 4.4 | **Semantic validation**: extract `calculated_total` alongside `stated_total`; flag discrepancies | Assume strict schema prevents it |
| Unknown document type; several schemas | 4.3 | Offer all extraction tools and require a tool call (`tool_choice: "any"`, exam-valid; on the newest models use `auto` + instruction + `strict`) | `auto`, then parse text replies |
| Validation fails on a date format | 4.4 | **Retry with the specific error**, original doc and failed output | Retry with the identical prompt |
| Field fails because the info is only in a referenced annex not provided | 4.4 | **Don't retry**; return null and flag it or fetch the annex | Retry 3× with a stronger prompt |
| Source states two different totals | 4.4 | **`conflict_detected` boolean** plus both values | Pick the larger value |
| Empty extractions on documents with unusual layouts | 4.2 | **Few-shot examples covering the varied structures** (tables vs narrative, inline vs bibliography) | Raise effort; longer instructions |
| Informal measurements ("about two dozen") | 4.2 / 4.3 | **Normalization rules in the prompt** + examples | Expect the schema alone to normalize |
| 50k docs/week, results needed within 30 h | 4.5 | **Batch API**, submitting at least every 6 h (e.g. 4-hour windows) | Synchronous calls; one daily batch |
| 300 of 10,000 batch items failed (too long) | 4.5 | **Resubmit only failed `custom_id`s**, chunked | Resubmit the whole batch |
| First-pass error rate is high on a large backlog | 4.5 | **Refine the prompt on a sample** before the bulk batch | Run everything and fix by retries |
| "97% accurate, so let's stop human review" | 5.5 | **Segment accuracy by doc type and field** first | Trust the aggregate |
| Need ongoing error measurement for auto-approved extractions | 5.5 | **Stratified random sampling** of high-confidence outputs | Review only low-confidence ones |
| Reviewers can only check 5% of volume | 5.5 | Route **low calibrated confidence + contradictory sources** first | Random 5% |
| Confidence scores don't predict errors | 5.5 | **Calibrate thresholds on a labeled validation set** | Trust the raw self-reported confidence |
| Long contracts: clauses mid-document missed | 5.1 | **Position-aware layout**: key sections or summary first, headers; or chunked passes | Bigger window |

:::warning Retry economics
The exam's favourite Scenario 6 trap is retrying a failure that no retry can fix. Before you retry, ask: *is the information in the document I sent?* If it is, and the output was malformed or misplaced, retry with the specific error. If it isn't, retrying only buys you a more confident fabrication. Return null, flag it, or supply the missing source.
:::

```python title="validate_retry.py"
def extract_with_retry(doc: str, max_attempts: int = 2) -> Invoice:
    out = call_extractor(doc)                      # schema-enforced tool/structured output
    for _ in range(max_attempts):
        errors = semantic_checks(out)              # e.g. abs(calculated_total - stated_total) > 0.01
        if not errors:
            return out
        if all(e.kind == "absent_in_source" for e in errors):
            return out.with_flags(errors)          # retries can't conjure missing data
        out = call_extractor(doc, feedback={"previous": out.model_dump(), "errors": [e.msg for e in errors]})
    return out.with_flags(semantic_checks(out), route="human_review")
```

### Practice item (Scenario 6)

**Item.** Accuracy is 98.1% overall on 20,000 labeled documents. Operations wants to auto-approve everything above a model confidence of 0.9. Analysis shows handwritten delivery notes (4% of volume) have 71% field accuracy on `quantity`. Best next step?
*Key:* **segment by document type and field**: keep human review for handwritten notes (or at least their `quantity` field), calibrate the confidence threshold per segment on labeled data, and run **stratified sampling** on auto-approved output (task 5.5). **Distractors:** approve because 98.1% clears the bar (the aggregate hides the bad segment), raise the global threshold to 0.97 (uncalibrated, and still hides the segment), drop handwritten notes from the eval set (hides the problem).

---

## Cross-scenario patterns in 4–6

1. **Measure and route by segment, never by aggregate** (Scenario 6, and Scenario 5's false-positive categories).
2. **Define what counts, then show examples.** Explicit criteria plus few-shot beats disposition words (Scenario 5).
3. **Schemas guarantee shape, not truth.** Add semantic checks, nullable fields, and conflict flags (Scenario 6).
4. **Isolation keeps quality up**: subagents and scratchpads for exploration (Scenario 4), independent reviewers (Scenario 5).
5. **Match the API to the latency need**: batch for overnight work, synchronous for gates (Scenarios 5 and 6).

:::key Key takeaways
- Scenario 4: Grep for contents, Glob for paths, Read + Write when Edit lacks a unique anchor; incremental exploration; better MCP descriptions, community servers, resources for catalogs; resume by name, fork for alternatives, fresh-with-summary when stale; manifests for crash recovery.
- Scenario 5: `-p`, `--output-format json` and `--json-schema`; CLAUDE.md carries criteria and test standards; prior findings and existing tests go in context; explicit categories, not confidence filters; disable noisy categories temporarily; independent reviewer; per-file plus integration passes.
- Scenario 6: schema-enforced output, nullable fields, `other`/`unclear` enums; semantic validation (`calculated_total`, `conflict_detected`); retry only fixable errors; batch with `custom_id` resubmission and SLA-driven cadence; segmented accuracy, calibrated confidence, stratified sampling.
:::

```quiz
[
  {"q": "Scenario 4: The agent must find every file that imports from '@acme/billing'. Which built-in tool should it use first?", "options": ["Glob with the pattern **/*billing*.ts", "Grep for '@acme/billing'", "Read each file under src/ and check its import block", "Bash running ls -R piped into grep billing"], "answer": 1, "explain": "Task 2.5: Grep searches file contents, which is where import statements are. Glob matches file paths, so it would find files with billing in the name, not the files that import from the package."},
  {"q": "Scenario 5: Re-running the review after a developer pushes fixes produces 9 comments, 7 of them identical to the previous run's. Best fix?", "options": ["Delete every earlier bot comment on the PR before each new review run starts", "Pass prior findings; report only new or unaddressed ones", "Raise the confidence threshold a finding must meet before it is posted", "Run the review once, on the first push only, and skip later commits"], "answer": 1, "explain": "Task 3.6: give the re-run the earlier findings so it can tell new issues from repeats and mark addressed ones. Deleting comments loses discussion history and still re-posts duplicates."},
  {"q": "Scenario 5: The code-generation step and the review step share one Claude session, and reviews rarely flag problems in the generated code. Why, and what fixes it?", "options": ["The model tier is too small for careful review; move the review step to a larger model tier", "The session anchors on its own generation reasoning; review with a separate fresh instance", "Thinking effort is too low; raise effort to max for the review turn only", "The review prompt lacks a firm instruction to be critical and thorough"], "answer": 1, "explain": "Task 4.6: self-review in the same session is weak because the reasoning context carries over. An independent instance catches more than self-review instructions or extended thinking."},
  {"q": "Scenario 6: A validation error says 'contract_end_date missing'. The contract says the term is 'as defined in Master Agreement §4', and that agreement was not provided. What should happen?", "options": ["Retry once with the specific validation error appended to the prompt", "Retry up to three times, each with firmer extraction instructions", "Don't retry: return null with a missing-source flag, or supply the agreement", "Mark the field required in the schema so the model must populate it"], "answer": 2, "explain": "Task 4.4: retries can't fix information that isn't in the source. Retrying, or making the field required, invites a fabricated date."},
  {"q": "Scenario 6: You must process documents within a 36-hour SLA using the Batch API, whose processing can take up to 24 hours. What is the longest safe interval between submissions?", "options": ["The full 36 hours", "24 hours", "12 hours", "1 hour"], "answer": 2, "explain": "Worst case, a document arrives just after a submission, waits one interval, then takes up to 24 hours to process. The interval must therefore be at most 36 - 24 = 12 hours, and shorter windows add margin."},
  {"q": "Scenario 6: The model fills `discount_code` with plausible-looking codes on invoices that have no discount. Most direct fix?", "options": ["Add 'NEVER INVENT VALUES' in capitals at the top of the system prompt", "Make discount_code nullable and state that null is expected when absent", "Add a post-processor that deletes codes not found in the promotions table", "Move extraction to a larger model tier with higher effort"], "answer": 1, "explain": "Task 4.3: when a field is required, the model is pushed to satisfy it. Making it nullable and stating that null is expected removes that pressure. Capitalized prompt rules are probabilistic and also counterproductive on current models."}
]
```

```flashcards
[
  {"front": "Grep vs Glob", "back": "Grep: search file CONTENTS (callers, error strings, imports). Glob: match file PATHS (**/*.test.tsx)"},
  {"front": "Edit fails: non-unique anchor →", "back": "Read the full file, then Write it (or use a longer unique anchor)"},
  {"front": "MCP agent prefers Grep over a better MCP tool →", "back": "Improve the MCP tool's description: capabilities, outputs, when to prefer it"},
  {"front": "CI re-run duplicates comments →", "back": "Pass prior findings; report only new or still-unaddressed issues"},
  {"front": "Precision fix that does NOT work", "back": "'Be conservative' / 'only high-confidence findings'; use categorical criteria + examples instead"},
  {"front": "detected_pattern field purpose", "back": "Lets you analyse which code constructs trigger dismissed findings (false-positive patterns)"},
  {"front": "Self-check fields in extraction", "back": "calculated_total next to stated_total; conflict_detected boolean for inconsistent sources"},
  {"front": "Batch submission interval from SLA", "back": "Interval ≤ SLA − 24h max processing (30h SLA → ≤6h; the guide uses 4h windows for margin)"},
  {"front": "Before reducing human review", "back": "Check accuracy per document type and field; stratified sampling; calibrate confidence on labeled data"}
]
```
