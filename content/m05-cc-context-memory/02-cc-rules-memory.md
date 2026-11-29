---
id: cc-rules-memory
title: "Path-scoped rules and auto memory"
minutes: 30
level: intermediate
certs: ["CCAR-F:3.3", "CCAR-F:3.1", "CCDV-F:claude-code", "CCDV-F:prompt-context"]
summary: "Split instructions into topic rule files, scope them with paths globs so they load only for matching files, and manage the auto memory Claude writes for itself."
---

A single `CLAUDE.md` stops scaling once a codebase has distinct areas with distinct conventions: Terraform, React components, database migrations, test files scattered everywhere. Loading all of it into every session wastes context and dilutes adherence. `.claude/rules/` solves this: topic-focused files that load either always or **only when Claude works on matching files**. Alongside the instructions you write, Claude keeps its own notes in **auto memory**. This lesson covers both, and they are examined heavily: CCAR-F task 3.3 is entirely about path-scoped rules, and 3.1 includes splitting a monolithic `CLAUDE.md` into rule files.

## Organizing rules in `.claude/rules/`

```text
your-project/
├── CLAUDE.md                 # short: commands, universal conventions
└── .claude/
    └── rules/
        ├── code-style.md     # no frontmatter → loads every session
        ├── testing.md        # paths: test files anywhere
        ├── api-conventions.md
        ├── deployment.md
        └── infra/
            └── terraform.md  # subdirectories are discovered recursively
```

- Every `.md` file under `.claude/rules/` is discovered **recursively**, so you can group by `frontend/`, `backend/`, `infra/`.
- One topic per file with a descriptive name (`testing.md`, `api-conventions.md`, `deployment.md`), exactly the split CCAR-F 3.1 describes as the alternative to a monolithic `CLAUDE.md`.
- A rule **without** `paths` frontmatter loads at launch with the same priority as `.claude/CLAUDE.md`. That is pure organization; it costs the same context as having it in `CLAUDE.md`.
- A rule **with** `paths` frontmatter is conditional: it loads only when Claude touches a matching file.
- Personal rules for every project go in `~/.claude/rules/`; they load before project rules (neither overrides the other, so keep them consistent).

## Path-scoped rules

```markdown title=".claude/rules/api-conventions.md"
---
paths:
  - "src/api/**/*.ts"
---

# API development rules
- Validate request bodies with the zod schemas in src/api/schemas/; don't hand-roll checks
- Use the standard error envelope from src/api/errors.ts ({ error: { code, message } })
- Every new endpoint needs an entry in openapi.yaml; CI fails without it
```

```markdown title=".claude/rules/infra/terraform.md"
---
paths: ["terraform/**/*"]
---

- Every resource must carry the `owner` and `cost_center` tags from locals.tf
- Never hardcode account IDs or regions; use variables from env/*.tfvars
- Run `terraform fmt -recursive` and `terraform validate` after edits
- State is remote (S3 + DynamoDB lock); never run `terraform state` subcommands
```

```markdown title=".claude/rules/testing.md"
---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/__tests__/**"
---

- Use the builders in tests/builders/ (aCustomer(), anOrder()); never construct fixtures inline
- One behavior per test; name tests "does X when Y"
- Mock network with msw handlers from tests/msw/; never mock fetch directly
- Snapshot tests are banned for logic; allowed only for serialized API contracts
```

### When a scoped rule loads

A path-scoped rule loads when Claude uses **Read, Write or Edit** on a matching file, or views a single matching file with a Bash command that counts as a read (`cat`, `head`, `tail`, `sed -n`, `grep`/`rg` on one file). Matching also works through symlinked checkouts. Exam material often says rules load "when editing matching files"; precisely, *any* read, write or edit of a matching file triggers it. Merely listing a directory or searching across many files does not.

```mermaid
sequenceDiagram
  participant U as You
  participant C as Claude
  participant H as Harness
  U->>C: "add a tag to the S3 bucket module"
  C->>H: Read(terraform/modules/s3/main.tf)
  H-->>C: file contents + rule terraform.md (paths match)
  C->>H: Edit(terraform/modules/s3/main.tf)
  Note over C: follows tagging rule from terraform.md
  U->>C: "now fix the button color"
  C->>H: Read(src/components/Button.tsx)
  H-->>C: contents only (terraform rule not re-sent, testing rule not triggered)
```

Patterns are relative to the rule's base directory: for project rules, the directory containing the `.claude` folder; for user rules in `~/.claude/rules/`, the session's primary working directory.

| Pattern | Matches |
|---|---|
| `**/*.ts` | `.ts` files anywhere under the base directory |
| `src/**/*` | Everything under `src/` |
| `*.md` | `.md` files anywhere under the base directory |
| `/*.md` | `.md` files directly in the base directory only |
| `src/components/*.tsx` | `.tsx` files directly in `src/components/`, not subfolders |
| `src/**/*.{ts,tsx}` | Brace expansion: both extensions |

Frontmatter facts worth knowing:

- `paths` is the **only** field Claude Code reads from a rule; other fields are silently ignored, and the frontmatter is stripped before the rule enters context.
- `paths` accepts a YAML list or a comma-separated string.
- If the YAML does not parse, the frontmatter is ignored and the rule loads **as if it had no `paths`** (i.e. always). Run `claude --debug` to see the parse error. A broken scoped rule silently becomes a global rule.
- A literal `[` must be escaped (`'photos \[2024/**'`), otherwise it starts a bracket expression.
- Brace expansion shares a budget of 1,000 expanded patterns per rule.

### Size limits for on-demand files

Rules that load on demand (and subdirectory `CLAUDE.md` files) have a **per-file character limit**: 40,000 characters in a 200K context window; 150,000 characters on recent 1M-window models (200,000 on Opus 4.6/Sonnet 4.6). Beyond that, Claude receives only the start plus a note to Read the rest. Check with `wc -m .claude/rules/testing.md`; split oversized rules into several files, each of which counts separately.

## Choosing the right mechanism

| Need | Best mechanism | Why |
|---|---|---|
| Universal facts every session needs (commands, core conventions) | Root `CLAUDE.md` | Always loaded, survives compaction |
| Conventions for **one directory** owned by one team | Subdirectory `CLAUDE.md` | Versioned with that code, maintained by its owners |
| Conventions for a **file type spread across the tree** (all tests, all `.sql`, all Terraform) | Path-scoped rule with globs | One central file applies wherever matching files live |
| Many conventions you want in one central, reviewable place | `.claude/rules/` (scoped or not) | Modular, topic-per-file |
| A multi-step procedure or reference used occasionally (release, migration review) | [Skill](lesson:cc-skills-commands) | Only description loads until invoked |
| Must always / never happen | [Hook](lesson:cc-hooks) or deny rule | Deterministic enforcement |

:::exam Path-scoped rules vs subdirectory CLAUDE.md
CCAR-F 3.3's signature question: test files are spread throughout the codebase (`src/**/__tests__/`, `*.test.tsx` next to components) and should follow the same conventions. The correct answer is a `.claude/rules/` file with `paths: ["**/*.test.tsx"]`-style globs, because `CLAUDE.md` files are **directory-bound** and you would need one in every folder. Distractors: "put everything in root CLAUDE.md under headers and rely on Claude to infer which applies" (loads everything always, inference is unreliable), "a CLAUDE.md in each subdirectory" (duplication, drifts), "a skill" (on-demand, not automatic for every matching edit). Also know the payoff the guide names: scoped rules **reduce irrelevant context and token usage**.
:::

### Rules and compaction

Path-scoped rules and nested `CLAUDE.md` files enter **message history** when their trigger file is touched, so compaction summarizes them away; they reload the next time Claude touches a matching file. Root `CLAUDE.md` and unscoped rules are re-injected from disk. If a rule must persist through compaction regardless of which files are touched, drop its `paths` or move it to the root file.

### Sharing rules across repositories

`.claude/rules/` supports symlinks (circular links are handled):

```bash
ln -s ~/company-standards/rules .claude/rules/shared
ln -s ~/company-standards/security.md .claude/rules/security.md
```

A symlink pointing outside the working directory is treated like an external import: it needs the one-time approval dialog, and even then only rules *without* `paths` load from it. To share personal rules without approval, keep them in `~/.claude/rules/`. For organization-wide distribution, a [plugin](lesson:cc-plugins) is usually better.

## Auto memory: notes Claude writes for itself

`CLAUDE.md` and rules are written by you. **Auto memory** is written by Claude, from your corrections and preferences, so the next session does not repeat the same mistake.

| | CLAUDE.md / rules | Auto memory |
|---|---|---|
| Author | You | Claude |
| Content | Instructions, conventions | Learnings: your preferences, corrections, project context not derivable from code |
| Scope | Org, user, project | Per repository, shared across its worktrees, **machine-local** |
| Loaded | Every session (scoped rules on demand) | First **200 lines or 25 KB** of `MEMORY.md` at session start; topic files on demand |

Claude records four kinds of memory (a `type` field in each file's frontmatter): `user` (your role, expertise, preferences), `feedback` (corrections you gave and approaches you confirmed), `project` (ongoing work, deadlines, decisions not in code or git), and `reference` (where external information lives, e.g. the issue tracker or a dashboard). It deliberately skips anything derivable from the codebase and anything your `CLAUDE.md` already says.

```text
~/.claude/projects/<project>/memory/
├── MEMORY.md            # index, one line per memory, loaded at session start
├── user_role.md
├── feedback_testing.md
└── project_q4_freeze.md
```

You see it working as `Saved 2 memories` / `Recalled 2 memories` in the transcript. When `MEMORY.md` approaches its limits, Claude Code tells Claude to keep it to one line per entry and move details into topic files; content past the limit is dropped on next load.

### Controlling auto memory

- **Toggle**: `/memory` has an auto-memory toggle (saved as `autoMemoryEnabled` in `~/.claude/settings.json`); per project, set `"autoMemoryEnabled": false` in project settings; or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`. It is on by default in local sessions.
- **Location**: `autoMemoryDirectory` (absolute or `~/` path) moves it.
- **Retention**: memory files are excluded from the 30-day transcript cleanup; they stay until edited or deleted.
- **Subagents** do not receive the main conversation's auto memory (forks do); a subagent can have its own via the `memory` field.
- **`--bare`** mode skips auto memory entirely, which is what you want in reproducible scripts.

### Asking Claude to remember

| You say | Where it goes |
|---|---|
| "Remember that the API tests require a local Redis instance" | Auto memory |
| "Always use pnpm, not npm" (as a preference) | Auto memory |
| "Add to CLAUDE.md: integration tests need Redis on :6379" | Project `CLAUDE.md` (shared with the team once committed) |
| Open the file yourself | `/memory` → pick a file → your editor |

The old `#`-prefix shortcut for adding memories was removed; use the phrasing above. The key judgment: **team knowledge belongs in `CLAUDE.md` or rules** (version-controlled, reviewable, shared); auto memory is personal and machine-local, so a teammate never sees it.

### Memory hygiene

```text
> /memory
  ❯ Project memory   ./CLAUDE.md
    Project rules    ./.claude/rules/ (5 files)
    User memory      ~/.claude/CLAUDE.md
    Local memory     ./CLAUDE.local.md (not created)
    Auto memory      on · open folder
```

(Menu illustrative.) Review auto memory periodically: delete stale `project` entries after a deadline passes, promote any `feedback` that the whole team needs into `CLAUDE.md`, and correct wrong learnings directly (they are plain Markdown). Audit instruction files with `/doctor prompt-audit`, and use an `InstructionsLoaded` hook to log which rule loaded and why when debugging scoped rules.

:::pitfall The rule that never fires
A rule with `paths: src/api/**.ts` (missing a slash) or with a YAML typo either matches nothing or, worse, loads globally because the frontmatter failed to parse. Test new rules: start a session, ask Claude to read a matching file, and confirm the behavior (or log loads with an `InstructionsLoaded` hook / `claude --debug`).
:::

:::key
- `.claude/rules/*.md` (recursive) splits instructions by topic; unscoped rules load every session like `.claude/CLAUDE.md`.
- `paths:` frontmatter with globs makes a rule conditional: it loads when Claude reads, writes or edits a matching file.
- Use globs like `**/*.test.tsx` for conventions spread across directories; subdirectory CLAUDE.md files are directory-bound.
- `paths` is the only frontmatter field read; invalid YAML makes the rule load unconditionally.
- Scoped rules reload on demand after compaction; root CLAUDE.md and unscoped rules are re-injected.
- Auto memory: Claude's own notes in `~/.claude/projects/<project>/memory/`, MEMORY.md first 200 lines/25 KB loaded, machine-local, per repo; toggle via `/memory`.
:::

```quiz
[
  {"q": "Test files live next to components throughout a large React codebase and must all follow the same testing conventions. What is the most maintainable configuration?", "options": ["A separate CLAUDE.md in every folder containing test files", "A .claude/rules file with paths such as **/*.test.tsx", "A testing section in root CLAUDE.md for Claude to infer", "A testing skill that developers invoke before each edit"], "answer": 1, "explain": "Glob-scoped rules apply conventions by file type regardless of directory and load only when matching files are touched. Directory CLAUDE.md files would need duplicating everywhere; root CLAUDE.md loads always and relies on inference."},
  {"q": "A rule file has frontmatter `paths: [\"terraform/**/*\"]`. When does its content enter Claude's context?", "options": ["At every session start, like CLAUDE.md does", "When Claude reads or edits a file under terraform/", "Only after you type the rule's name as a command", "Only when the session is in plan mode for infra"], "answer": 1, "explain": "Path-scoped rules load when Claude uses Read, Write or Edit (or a single-file read via Bash) on a matching file, keeping irrelevant conventions out of context otherwise."},
  {"q": "A developer's scoped rule seems to load in every session, even when no matching file is touched. What is a likely cause?", "options": ["Scoped rules always load once per session regardless", "The YAML frontmatter failed to parse, so paths was ignored", "The rule file is in a subdirectory of .claude/rules", "The rule has a descriptive filename instead of rule.md"], "answer": 1, "explain": "If the frontmatter does not parse, Claude Code ignores it and loads the rule as if it had no paths. claude --debug shows the parse error. Subdirectories are discovered recursively and are fine."},
  {"q": "You tell Claude: 'remember that our staging DB resets nightly at 02:00 UTC'. Where is this stored by default?", "options": ["In the committed project CLAUDE.md", "In auto memory under ~/.claude/projects", "In .claude/rules/memory.md for the team", "In the session transcript only, then lost"], "answer": 1, "explain": "Asking Claude to remember saves to auto memory, which is personal and machine-local. Say 'add this to CLAUDE.md' if the team should share it."},
  {"q": "After a long session compacts, Claude stops applying a path-scoped rule until it opens a matching file again. How do you make that rule persist regardless?", "options": ["Raise the autocompact threshold to its maximum value", "Drop its paths field or move it to root CLAUDE.md", "Rename the rule file to CLAUDE.local.md", "Add IMPORTANT to the first line of the rule"], "answer": 1, "explain": "Scoped rules live in message history and are summarized by compaction, reloading on demand. Unscoped rules and root CLAUDE.md are re-injected from disk after compaction."}
]
```

```flashcards
[
  {"front": "Frontmatter field that scopes a rule", "back": "`paths:` with glob patterns (YAML list or comma-separated string); the only field Claude Code reads"},
  {"front": "When a path-scoped rule loads", "back": "When Claude reads, writes or edits a matching file (or views one file with cat/head etc.)"},
  {"front": "Rule with no paths frontmatter", "back": "Loads at launch every session, same priority as .claude/CLAUDE.md"},
  {"front": "Why globs beat subdirectory CLAUDE.md for test conventions", "back": "CLAUDE.md files are directory-bound; a glob like **/*.test.tsx matches files anywhere"},
  {"front": "Rule YAML fails to parse", "back": "Frontmatter ignored → rule loads unconditionally; see error with claude --debug"},
  {"front": "Personal rules for all projects", "back": "`~/.claude/rules/` (loaded before project rules)"},
  {"front": "Auto memory location", "back": "`~/.claude/projects/<project>/memory/` with a MEMORY.md index plus topic files"},
  {"front": "How much of MEMORY.md loads", "back": "First 200 lines or 25 KB, whichever comes first; topic files are read on demand"},
  {"front": "Four auto memory types", "back": "user, feedback, project, reference"},
  {"front": "Turn auto memory off", "back": "/memory toggle (autoMemoryEnabled), project setting autoMemoryEnabled: false, or CLAUDE_CODE_DISABLE_AUTO_MEMORY=1"}
]
```
