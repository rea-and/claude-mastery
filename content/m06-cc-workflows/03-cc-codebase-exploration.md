---
id: cc-codebase-exploration
title: "Understanding large and unfamiliar codebases"
minutes: 35
level: advanced
certs: ["CCAR-F:5.4", "CCAR-F:2.5", "CCAR-F:3.4", "CCAR-F:1.7", "CCDV-F:claude-code", "CCDV-F:agents"]
summary: "Onboard to an unfamiliar or very large codebase with Claude Code: ask the right questions, trace flows efficiently, delegate verbose discovery, persist findings, and recognize and prevent context degradation in long explorations."
---

Codebase Q&A is where many engineers first fall in love with Claude Code: questions you would have asked a senior colleague ("how do we add an endpoint here?", "why does this call `foo()` instead of `bar()`?") get answered in seconds with file references. On a large or legacy codebase, though, a naive exploration fills the context with thousands of lines of grep output and file dumps, and after an hour Claude starts answering from "typical patterns" instead of the specific classes it found earlier. This lesson covers both halves: how to explore effectively, and how to keep a long exploration sharp. It maps to CCAR-F task 5.4 (context management in large codebase exploration), with support from 2.5 (tool selection) and 3.4 (Explore subagent).

## Start broad, then narrow

Launch from the repository root for cross-cutting questions, or from a package directory when your work is scoped there (which also limits which `CLAUDE.md` files load and what Claude can touch). Then ask questions that progressively narrow:

```text
> give me an overview of this codebase: purpose, main components, how they communicate, how to run it and its tests
> what are the key data models and where are they defined?
> how is authentication handled? trace a login request from the HTTP layer to the database
> how do I add a new API endpoint here? show me the files I'd touch, using an existing endpoint as the example
> what does `await using` on line 134 of src/jobs/runner.ts do?
> what edge cases does CustomerOnboardingFlowImpl handle?
> why does BillingService call chargeLegacy() instead of charge()? check git log and blame for the history
> build a glossary of project-specific terms (domain names, abbreviations) with file references
```

Good onboarding questions, from the official workflow guides: architecture patterns, key data models, how a cross-cutting concern works (logging, auth, config, feature flags), how to perform a common change, conventions used, and **why** something is the way it is (Claude can read `git log`, `git blame` and PR descriptions via `gh`). Use the project's own domain language in your questions; it makes searches hit.

## Tracing flows efficiently

Claude's search-then-read strategy is the core skill (see [Built-in tools](lesson:cc-builtin-tools)):

1. **Find entry points with content search**: route definitions, CLI command registrations, event handler subscriptions, `main` functions, an error message string from a log.
2. **Read the entry point**, then **follow imports and calls** one hop at a time.
3. **Locate implementations of interfaces** by searching for `implements X`, registrations in DI containers, or factory maps.
4. **Handle indirection explicitly**: for wrapper modules and re-exports, enumerate all exported names (including aliases) first, then search for each.
5. Never "read every file first". It is slow, expensive, and drowns the signal.

For typed languages, install a **code intelligence plugin** (`/plugin install typescript-lsp@claude-plugins-official` and siblings for Python, Go, Rust...): the `LSP` tool gives jump-to-definition and find-references in one call instead of a grep followed by several candidate reads, and reports type errors after edits.

```mermaid
flowchart TD
  Q["Question: how does a refund reach the PSP?"] --> S1["Search: route registration for /refunds"]
  S1 --> R1["Read routes/refunds.ts → RefundService.create"]
  R1 --> S2["Search: class RefundService / DI binding"]
  S2 --> R2["Read refund-service.ts → PaymentGateway.refund (interface)"]
  R2 --> S3["Search: implements PaymentGateway"]
  S3 --> R3["Read stripe-gateway.ts, adyen-gateway.ts"]
  R3 --> A["Answer with file:line references + note to scratchpad"]
```

## Keep the main context clean: delegate discovery

Exploration produces verbose output you will not reference again. Keep it out of the main conversation:

- **Explore subagent.** Claude delegates broad searches to the built-in Explore agent automatically: read-only (Write/Edit denied), fast, with a thoroughness level of *quick*, *medium* or *very thorough*. You can request it: "use the Explore agent, very thorough, to find every consumer of the `orders.status` column". Only its summary returns. Explore skips your `CLAUDE.md`, so restate any constraint it must respect ("ignore `vendor/` and `generated/`").
- **Targeted investigator subagents.** Give each a specific question: "find all test files that touch the refund flow", "trace refund flow dependencies on external services", "list every place that reads `merchant.refund_limit`". The main agent keeps high-level coordination and synthesizes.
- **Parallel investigation.** Independent questions can run at once: "research the auth, billing and notification modules in parallel using separate subagents, each returning a one-page summary with file references". Each returns a summary; many detailed returns can still fill context, so ask for concise, structured results.
- **Smaller models for mechanical discovery.** A custom subagent named `Explore` (or any search-only agent) with `model: haiku` runs cheap discovery ([Subagents](lesson:cc-subagents)).

```text
> I need to change how refunds are capped. Before planning, use parallel subagents:
  (1) Explore, very thorough: every read/write of refund amounts and limits;
  (2) find all tests covering refunds and what they assert;
  (3) list external services the refund path calls and how failures are handled.
  Each: max 25 bullets, file:line references, no code dumps.
```

:::exam Subagents for exploration
CCAR-F 5.4: **spawn subagents to investigate specific questions** (e.g. "find all test files", "trace refund flow dependencies") while the main agent preserves high-level coordination; **subagent delegation isolates verbose exploration output**. CCAR-F 3.4 adds the **Explore subagent** for verbose discovery phases to prevent context-window exhaustion in multi-phase tasks. Distractor: "read all relevant files into the main session first so Claude has full context".
:::

## Persist findings: scratchpad files

Conversation is a lossy store: compaction summarizes it, `/clear` drops it, a new session never sees it. Files are durable. Have Claude maintain a scratchpad and consult it for later questions.

```markdown title="notes/refund-exploration.md"
# Refund flow exploration (updated by Claude; read before answering refund questions)

## Entry points
- POST /refunds → src/api/routes/refunds.ts:41 → RefundService.create (src/services/refund-service.ts:88)

## Key facts (exact)
- Limit check compares against *authorized* amount (refund-service.ts:132) — bug: should be *captured*
- Refund idempotency key = refund.id (stripe-gateway.ts:57)
- Max refunds per charge: 10 (config/payments.yaml:12)
- Tables: refunds(id, charge_id, amount_cents, status), charges(captured_cents, authorized_cents)

## Open questions
- Does adyen-gateway.ts retry on 5xx? (unverified)

## Decisions
- Use captured_cents as the cap; keep authorized check for pre-capture refunds (agreed 2026-11-29)
```

```text
> keep notes/refund-exploration.md updated as we go: exact file:line facts, numbers,
  open questions, decisions. Before answering any refund question, re-read it.
```

Why this works: exact values (amounts, limits, line numbers, table names) are precisely what summaries blur. A scratchpad re-anchors Claude to specifics instead of generalities, survives compaction and session boundaries, and doubles as onboarding documentation. Note that auto memory is *not* a substitute: it records preferences and corrections, and skips facts derivable from the code.

## Context degradation in long explorations

Even with a 1M-token window and automatic compaction, very long sessions degrade. The symptoms CCAR-F describes are recognizable:

- Answers become **inconsistent** with earlier ones.
- Claude refers to **"typical patterns"** ("services like this usually...") instead of the specific classes and files it discovered.
- Earlier constraints and decisions stop being applied.
- Re-discovery: it searches again for things it already found.

```mermaid
flowchart TD
  D{"Symptoms: inconsistent answers, generic 'typical patterns', re-searching"} --> A["Re-anchor: 'read notes/... and answer from it'"]
  D --> B["/compact with focus: keep scratchpad facts, decisions, open questions"]
  D --> C["Phase boundary: write a phase summary, /clear or new session, inject the summary"]
  D --> E["Push remaining discovery into subagents"]
```

Remedies, in order of escalation:

1. **Re-anchor to the scratchpad**: "re-read `notes/refund-exploration.md` and answer only from facts there or verified by new reads".
2. **`/compact` with focus** when context fills with discovery output: `/compact keep the scratchpad contents, the list of call sites, and the open questions; drop raw grep output`. CCAR-F 5.4 lists `/compact` for exactly this situation.
3. **Phase summaries**: at the end of an exploration phase, have Claude write a structured summary (findings, exact facts, decisions, open questions). Start the next phase (a fresh session, or the next round of subagents) with that summary **injected into its initial context**. Summaries passed forward beat raw history carried forward.
4. **Fresh session with a summary** when the old one is cluttered or stale, rather than resuming into outdated tool results ([Sessions, context window and cost](lesson:cc-sessions-context)). If you do resume after code changes, tell Claude exactly which files changed so it re-reads only those.

:::exam Context degradation
CCAR-F 5.4 knowledge: models in extended sessions **start giving inconsistent answers and referencing "typical patterns" rather than specific classes discovered earlier**; **scratchpad files persist key findings across context boundaries**; **summarize key findings from one phase before spawning sub-agents for the next, injecting the summaries into their initial context**; **`/compact`** reduces usage when context fills with verbose discovery output. The tempting wrong answer is "switch to a model with a larger context window", which does not fix degraded attention or stale facts.
:::

### Structured state for long or crash-prone runs

When exploration is run by multiple agents over a long period (an Agent SDK pipeline, a [dynamic workflow](lesson:cc-multi-agent-workflows), a long `/goal`), make progress **recoverable**: each agent exports its state (findings, completed items, pending items) to a known location, and the coordinator keeps a **manifest** listing them. On resume after a crash or restart, the coordinator loads the manifest and injects the relevant state into each agent's prompt rather than starting over. In interactive Claude Code, the same idea is simply: progress files in the repo (`notes/`, `PLAN.md`, a checklist) that any new session reads first.

```json title="notes/exploration-manifest.json"
{
  "task": "map refund flow for limit change",
  "phases": [
    {"name": "entry-points", "status": "done", "summary": "notes/phase1-entry-points.md"},
    {"name": "external-calls", "status": "done", "summary": "notes/phase2-external.md"},
    {"name": "test-coverage", "status": "in_progress", "partial": "notes/phase3-tests.partial.md"}
  ],
  "updated": "2026-11-29T15:20:00Z"
}
```

## Configure Claude Code for large repositories

A few settings make exploration cheaper and more focused (details in the official monorepo guide):

| Setting | Effect |
|---|---|
| Start Claude in the package you work on | Only that package's and ancestors' `CLAUDE.md` load; file access scoped to the subtree |
| `claudeMdExcludes` in `.claude/settings.local.json` | Skip other teams' `CLAUDE.md` and rules files |
| `Read` deny rules (`Read(./**/dist/**/*)`, `Read(./**/vendor/**/*)`) | Keep generated and vendored code out of reads; searches already respect `.gitignore` |
| Code intelligence plugin | Definition/reference lookups instead of file scans |
| `--add-dir ../shared` or `additionalDirectories` | Access sibling packages when a change spans them |
| Per-directory skills (`packages/api/.claude/skills/…`) or a codebase-overview skill | Domain knowledge on demand instead of re-exploring each session |
| `worktree.sparsePaths` | Sparse checkouts for worktree sessions and subagents |

## Documenting what you learn

Exploration is wasted if the next person (or session) must redo it:

- Promote durable, non-obvious findings into the right place: gotchas and misleading code into `CLAUDE.md`, area conventions into path-scoped rules, procedures into skills ([CLAUDE.md hierarchy and design](lesson:cc-claude-md)).
- Ask Claude to write an `ARCHITECTURE.md` or onboarding doc with file references, and review it like code.
- `/team-onboarding` generates an onboarding guide from your recent Claude Code usage that teammates can paste as a first message.
- Do *not* paste directory trees and architecture overviews into `CLAUDE.md`; Claude can read those itself, and they go stale.

:::pitfall The 3-hour monologue
One session, forty questions, every file read into the main thread, no notes. By hour three, answers contradict each other and cite "a typical repository pattern" rather than `RefundService`. Prevention costs little: a scratchpad from minute one, subagents for wide searches, and a phase summary plus fresh session whenever you change sub-topics.
:::

:::key
- Start broad, then narrow; ask how, where and *why* (git history) questions in the project's domain language.
- Trace flows by searching for entry points, reading, and following imports; enumerate re-exports before searching; add an LSP plugin for typed languages.
- Delegate verbose discovery to the Explore subagent or targeted investigators; the main agent coordinates and synthesizes.
- Persist exact findings in a scratchpad file and have Claude re-read it; summaries blur numbers and names.
- Degradation symptoms: inconsistent answers and "typical patterns" instead of specific classes; fix with re-anchoring, focused `/compact`, phase summaries injected into the next phase, or a fresh session.
- For long multi-agent runs, export state to known files with a manifest the coordinator reloads on resume.
:::

```quiz
[
  {"q": "Two hours into exploring a legacy billing system, Claude starts describing 'how services like this typically handle invoices' rather than the InvoiceAssembler class it found earlier. What does this indicate and what helps most?", "options": ["Claude lacks billing knowledge; switch to a larger model tier", "Context degradation; re-anchor on a findings scratchpad file", "A tool failure; re-run all the earlier searches in this session", "Normal behavior that will correct itself if you just keep asking"], "answer": 1, "explain": "Generic 'typical patterns' answers are the classic sign of degradation in extended sessions. Persisted findings (and focused /compact or a fresh session with a summary) restore specificity; a bigger model does not fix stale, diluted context."},
  {"q": "You need to know every place that writes to the orders.status column across a 2-million-line monorepo, then plan a change. How do you keep the main session effective?", "options": ["Read all candidate files into the main session first", "Delegate the search to Explore and get a summary back", "Run /clear before each new search inside the session", "Paste the entire repository tree into the first prompt"], "answer": 1, "explain": "Subagent delegation isolates verbose discovery output; the main agent keeps high-level coordination with just the summary."},
  {"q": "Phase 1 of a multi-phase investigation is done; phase 2 will use new subagents. What is the recommended handoff?", "options": ["Let phase 2 subagents rediscover everything independently", "Inject a structured phase-1 summary into their initial prompts", "Give each subagent the full phase-1 conversation transcript", "Rely on auto memory to pass findings to the subagents"], "answer": 1, "explain": "Summarizing key findings before spawning the next phase's subagents and injecting the summaries into their initial context avoids rediscovery and context bloat. Auto memory is not loaded into subagents and skips code-derivable facts."},
  {"q": "A multi-agent exploration pipeline crashes midway. Which design lets it resume without redoing completed work?", "options": ["Keep all agent state in process memory and restart from scratch", "Agents export state to known files listed in a manifest", "Increase each agent's max turns so it never stops early", "Rerun everything with a higher effort level next time"], "answer": 1, "explain": "Structured state exports plus a manifest the coordinator loads on resume (and injects into agent prompts) is the crash-recovery pattern CCAR-F 5.4 describes."},
  {"q": "To find all callers of a function exported through a barrel file under three aliases, what should Claude do first?", "options": ["Search for the original function name only", "Enumerate the barrel's exported names, then search each", "Read every file that imports from the barrel module", "Glob for files whose names contain the function name"], "answer": 1, "explain": "Tracing usage through wrapper modules starts by identifying all exported names, then searching for each across the codebase."}
]
```

```flashcards
[
  {"front": "Exploration strategy in one line", "back": "Search for entry points, read, follow imports; never read everything up front"},
  {"front": "Explore subagent thoroughness levels", "back": "quick, medium, very thorough (read-only, skips CLAUDE.md)"},
  {"front": "Symptoms of context degradation", "back": "Inconsistent answers; references to 'typical patterns' instead of specific classes found earlier; re-searching known facts"},
  {"front": "Scratchpad file purpose", "back": "Persist exact findings (file:line, numbers, decisions) across compaction and sessions; re-read before answering"},
  {"front": "Phase handoff pattern", "back": "Summarize phase findings, then inject the summary into the next phase's subagents or fresh session"},
  {"front": "/compact during exploration", "back": "Use with focus instructions when context fills with verbose discovery output"},
  {"front": "Crash recovery for multi-agent runs", "back": "Each agent exports state to a known location; coordinator loads a manifest on resume and injects state into prompts"},
  {"front": "Cheaper lookups in typed codebases", "back": "Code intelligence (LSP) plugin: go-to-definition and find-references instead of grep + reads"},
  {"front": "Keep generated/vendored code out of reads", "back": "`Read` deny rules like `Read(./**/vendor/**/*)`; searches already respect .gitignore"},
  {"front": "Ask 'why' questions about code", "back": "Have Claude read git log / git blame / PR descriptions (via gh)"}
]
```
