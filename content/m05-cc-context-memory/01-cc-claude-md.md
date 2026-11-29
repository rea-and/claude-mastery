---
id: cc-claude-md
title: "CLAUDE.md hierarchy and design"
minutes: 35
level: intermediate
certs: ["CCAR-F:3.1", "CCAR-F:3.6", "CCDV-F:claude-code", "CCDV-F:prompt-context", "CCAR-P:enablement"]
summary: "Place instructions at the right level of the CLAUDE.md hierarchy, keep them modular with @imports, write files Claude actually follows, and diagnose why an instruction is or is not loaded."
---

Every Claude Code session starts with a blank context window. `CLAUDE.md` files are how knowledge survives from one session to the next and from one teammate to another: build commands, conventions, decisions that never made it into the code. Because these files are loaded into every session, *where* an instruction lives decides who receives it, and *how* it is written decides whether Claude follows it. CCAR-F domain 3 (task 3.1) tests this hierarchy directly, usually as a diagnosis scenario: "a new team member is not getting the instructions everyone else gets". This lesson gives you the full model. Path-scoped rules and auto memory continue in [Path-scoped rules and auto memory](lesson:cc-rules-memory).

## The four scopes

| Scope | Location | Shared with | Use for |
|---|---|---|---|
| **Managed policy** | macOS `/Library/Application Support/ClaudeCode/CLAUDE.md`; Linux/WSL `/etc/claude-code/CLAUDE.md`; Windows `C:\Program Files\ClaudeCode\CLAUDE.md` (or the `claudeMd` key in managed settings) | Every user on the machine | Company coding standards, security and compliance reminders, deployed by IT via MDM/Ansible |
| **User** | `~/.claude/CLAUDE.md` | **Only you**, in every project | Personal style, your tooling shortcuts |
| **Project** | `./CLAUDE.md` **or** `./.claude/CLAUDE.md` | The team, **via version control** | Architecture decisions, build/test commands, conventions, workflows |
| **Local** | `./CLAUDE.local.md` (add to `.gitignore`) | Only you, this project | Your sandbox URLs, preferred test data |

On top of these, **subdirectory** `CLAUDE.md` files (e.g. `packages/api/CLAUDE.md`) scope instructions to part of the tree, and `.claude/rules/*.md` split instructions into topic files (next lesson). `~/.claude/rules/` holds personal rules for all projects.

:::exam The classic hierarchy diagnosis
A new developer clones the repo and Claude ignores conventions that work for everyone else. The cause CCAR-F expects you to spot: the instructions were written into a senior engineer's **user-level `~/.claude/CLAUDE.md`**, which is personal and never shared through git. Fix: move them into the **project** `CLAUDE.md` (or `.claude/rules/`) and commit. Distractors: "re-run `/init` on the new machine", "increase the context window", "add the instructions to the new developer's local file" (works for one person, not the team).
:::

## How files load

```mermaid
flowchart TD
  M["Managed CLAUDE.md (cannot be excluded)"] --> U["~/.claude/CLAUDE.md + ~/.claude/rules"]
  U --> A["Ancestor dirs: /repo/CLAUDE.md, then CLAUDE.local.md"]
  A --> C["Launch dir: /repo/packages/api/CLAUDE.md, then CLAUDE.local.md"]
  C --> R["Unscoped .claude/rules/*.md (same priority as .claude/CLAUDE.md)"]
  R --> S((Session starts))
  S --> L["Later, on demand: /repo/packages/api/src/db/CLAUDE.md loads when Claude reads/edits a file in src/db/"]
```

The rules, straight from the memory docs:

1. **Walk up at launch.** Claude Code loads `CLAUDE.md` and `CLAUDE.local.md` from the working directory *and every directory above it*. Start in `foo/bar/` and you get `foo/CLAUDE.md` and `foo/bar/CLAUDE.md` plus any `CLAUDE.local.md` beside them.
2. **Concatenate, don't override.** All discovered files are joined into context, ordered from the filesystem root down to your working directory, with `CLAUDE.local.md` appended after `CLAUDE.md` at each level. Instructions closer to where you launched are read *last*. There is no "the more specific file wins" mechanism; contradictory instructions leave Claude to pick one arbitrarily, so remove conflicts.
3. **Subdirectories load lazily.** `CLAUDE.md` files *below* the working directory load the first time Claude reads, writes or edits a file in that subdirectory (including viewing it with `cat`/`head`). A `Loaded <path>` line appears in the terminal when that happens.
4. **Delivered as context, not configuration.** `CLAUDE.md` content arrives as a user message after the system prompt. Claude reads it and tries to follow it, but there is no guarantee of strict compliance. Anything that must *always* or *never* happen belongs in a [hook](lesson:cc-hooks) or [permission rule](lesson:cc-permissions-sandbox).

Where you launch therefore changes what loads: start at the repo root and you get the root file at launch plus subdirectory files as Claude touches them; start in `packages/api/` and you get that package's file plus all ancestors, and nothing from `packages/web/`.

:::note Directories added with `--add-dir`
Extra directories grant file access, but their `CLAUDE.md` files are **not** loaded unless you set `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` (then their `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` and unscoped rules load). The `additionalDirectories` setting never loads them.
:::

## Imports: keeping CLAUDE.md modular

Any memory file can pull in other files with `@path` syntax:

```markdown title="CLAUDE.md"
See @README.md for the project overview and @package.json for available scripts.

# Workflow
- Git conventions: @docs/git-instructions.md
- API style guide: @docs/standards/api.md

# Individual preferences (file lives outside the repo)
- @~/.claude/my-payments-prefs.md
```

Import mechanics:

- Relative paths resolve **relative to the file containing the import**, not the working directory. Absolute and `~/` paths work.
- Imports can nest, to a **maximum depth of four hops**.
- Paths with spaces need backslash escapes (`@Design\ Docs/api.md`); quoted paths are not imported.
- Imports inside code spans and fenced code blocks are ignored, so `` `@README` `` stays literal.
- An import that resolves **outside the working directory** from a project file is "external": the first time, Claude Code shows an approval dialog listing those files (protection against a malicious repo importing your secrets). Imports in your own user-level files load without the dialog.

:::warning Imports organize, they do not save tokens
Imported files load together with the file that imports them. Splitting a 600-line `CLAUDE.md` into five `@imports` makes it easier to maintain but costs exactly the same context. To *reduce* what loads, use path-scoped rules (load only when matching files are touched) or skills (load only when invoked).
:::

### Package-level imports in a monorepo

CCAR-F 3.1 describes "using @import to selectively include relevant standards files in each package's CLAUDE.md based on maintainer domain knowledge". The pattern: one shared standards directory, each package owner importing only what applies.

```text
monorepo/
  CLAUDE.md                      # repo-wide: commit style, never edit generated code
  docs/standards/
    typescript.md  python.md  api-design.md  db-migrations.md  react.md
  packages/
    billing-api/CLAUDE.md        # @../../docs/standards/typescript.md @../../docs/standards/api-design.md @../../docs/standards/db-migrations.md
    web/CLAUDE.md                # @../../docs/standards/typescript.md @../../docs/standards/react.md
    ml-scoring/CLAUDE.md         # @../../docs/standards/python.md
```

The billing team never loads the React rules; the ML team never loads TypeScript rules; the standards stay single-sourced.

## Local and personal instructions

`CLAUDE.local.md` sits next to `CLAUDE.md`, loads after it, and should be in `.gitignore`. One catch: it exists only in the checkout where you created it, so parallel **git worktrees** do not see it. For personal per-project notes that follow you across worktrees, import a file from your home directory instead (`@~/.claude/my-project-instructions.md`).

## Bootstrapping with `/init`

`/init` analyzes the codebase and writes a starting `CLAUDE.md` with build and test commands and conventions it discovers; if one exists it suggests improvements instead of overwriting. With `CLAUDE_CODE_NEW_INIT=1`, it runs an interactive flow: asks which artifacts to set up (CLAUDE.md files, skills, hooks), explores with a subagent, asks follow-up questions, and shows a reviewable proposal before writing. `/init` also migrates `.cursor/rules`, `.cursorrules` and `.github/copilot-instructions.md` content.

Treat the generated file as a draft. The official guidance: from there the work is **mostly removing lines**.

## What to put in, and what to leave out

The test from Anthropic's best-practices guide: before adding a line, ask (1) could Claude find this by reading the code, and (2) would it actually go and look? If both are yes, leave it out. Add a line when Claude makes the same mistake twice, when review catches something Claude should have known, or when a new teammate would need it.

| Include | Leave out |
|---|---|
| Exact commands: install, build, typecheck, lint, **run a single test file** | Directory trees and architecture overviews Claude can read itself |
| Conventions that differ from defaults ("use the error helpers in `src/lib/errors.ts`, never throw raw strings") | Generic advice ("write clean code", "follow best practices") |
| Misleading code ("`src/legacy/` is live but don't copy its patterns") | Dependency lists, file-by-file descriptions |
| Decisions not in the repo (which helper the team chose, how deploys work, what needs migration review) | Long multi-step procedures (put them in a [skill](lesson:cc-skills-commands)) |
| Gotchas ("integration tests need `DATABASE_URL`, see `.env.example`") | Rules for one part of the tree (put them in a path-scoped rule) |
| Anything you have corrected twice | Must-never rules that need enforcement (hooks, deny rules) |

A file that passes the test stays short:

```markdown title="CLAUDE.md"
# Commands
- Install: pnpm install
- Run one test file: pnpm vitest run path/to/file.test.ts
- Typecheck: pnpm tsc --noEmit
- Lint: pnpm lint --fix

# Conventions
- Use the error helpers in src/lib/errors.ts; never throw raw strings
- Money is integer minor units (cents) everywhere; never floats
- src/legacy/ is still live but don't copy its patterns into new code

# Gotchas
- Integration tests need DATABASE_URL set; see .env.example
- Never edit files under src/gen/ (regenerate with pnpm codegen)

# Testing standards
- Every bug fix starts with a failing test reproducing it
- Use the fixtures in tests/fixtures/ (customer(), order()); don't build objects by hand

<!-- maintainers: keep this under 60 lines; procedures go in .claude/skills -->
```

Notes on this example: block-level HTML comments are **stripped** before injection, so they are free notes for humans. The testing-standards section matters beyond interactive use: when Claude Code runs in CI with `-p`, `CLAUDE.md` is how it learns your testing standards, fixtures and review criteria (CCAR-F 3.6; see [Claude Code in CI/CD](lesson:cc-ci-cd)).

### Writing instructions Claude follows

- **Concrete and verifiable**: "Use 2-space indentation", not "format code properly"; "Run `npm test` before committing", not "test your changes".
- **Short**: target **under 200 lines per file**. Longer files consume more context and reduce adherence; Claude Code warns at startup and in `/status` when a file is over the recommended length. A file over 4 MiB is skipped entirely.
- **Structured**: headers and bullets beat dense paragraphs.
- **Consistent**: review root, nested and rules files for contradictions; `/doctor prompt-audit` finds outdated, conflicting or dangling instructions and proposes edits; `/doctor` proposes trims for content Claude can derive from the code.
- **No shouting**: piling on IMPORTANT or ALL CAPS makes current models over-apply rules. If a plainly worded line keeps being missed, either the file is too long or the rule needs a hook.

:::pitfall The 900-line CLAUDE.md
A team pastes its entire engineering handbook into `CLAUDE.md`. Every request carries it, adherence drops ("the line gets lost"), and a release runbook weighs on every unrelated bug fix. Fix: keep universal facts in `CLAUDE.md`, move area-specific rules to `.claude/rules/` with `paths:`, move procedures (release, migration review) into skills, and enforce must-never rules with hooks.
:::

## Large teams and monorepos

- **Exclude irrelevant files**: `claudeMdExcludes` (glob patterns against absolute paths, arrays merge across settings layers) skips other teams' `CLAUDE.md` and rules files. Put personal exclusions in `.claude/settings.local.json`. The managed `CLAUDE.md` cannot be excluded.

```json title=".claude/settings.local.json"
{
  "claudeMdExcludes": ["**/packages/web/**", "**/packages/legacy-*/**"]
}
```

- **Organization-wide guidance**: deploy a managed `CLAUDE.md` (or the `claudeMd` string in `managed-settings.json`). Use it for behavioral guidance; enforce technical policy with managed settings (`permissions.deny`, `sandbox.enabled`), which the client applies regardless of what Claude decides.
- **Review CLAUDE.md in pull requests** like documentation, and revisit it after major model releases: workarounds for an older model's weakness become overhead later.

## AGENTS.md interoperability

Claude Code reads `AGENTS.md` (v2.1.277+) when your working directory and its ancestors contain **no** `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md`. If both exist, only `CLAUDE.md` loads by default. To share one file across tools, put `@AGENTS.md` at the top of `CLAUDE.md` and add Claude-specific lines below it, or change **Project instructions** in `/config` (`claude-md-or-agents-md` default, `claude-md-and-agents-md`, `claude-md`, `managed-only`). Note that adding a personal `CLAUDE.local.md` to an `AGENTS.md`-only repo stops `AGENTS.md` from loading for you.

## Diagnosing "Claude isn't following my CLAUDE.md"

```mermaid
flowchart TD
  P["Instruction not followed"] --> A{"Listed under Memory files in /context all (or in /memory)?"}
  A -->|no| B{"Where does it live?"}
  B -->|"~/.claude/CLAUDE.md of someone else"| F1["Move to project CLAUDE.md and commit"]
  B -->|"subdirectory CLAUDE.md"| F2["Loads lazily: only after Claude touches a file there"]
  B -->|"--add-dir directory"| F3["Set CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1"]
  B -->|"excluded / AGENTS.md conflict"| F4["Check claudeMdExcludes and Project instructions setting"]
  A -->|yes| C{"Specific? Non-conflicting? File short?"}
  C -->|no| F5["Rewrite concretely, remove conflicts, trim the file"]
  C -->|yes| D{"Must it happen every time?"}
  D -->|yes| F6["Make it a hook or deny rule"]
  D -->|no| F7["Check built-in guidance it competes with (e.g. includeGitInstructions)"]
```

Tools for the diagnosis: `/memory` lists your user and project memory files (and opens them in your editor), `/context all` shows **Memory files** actually loaded at launch, and an `InstructionsLoaded` hook can log every `CLAUDE.md` and rules file load with the reason. Remember that subdirectory files never appear in the launch list; to test one, create it from your shell, then ask Claude to read a file in that directory and watch for the `Loaded` line.

Also: project-root `CLAUDE.md` **survives compaction** (re-read from disk); instructions you only typed in chat may not. If something matters across a long session, put it in the file.

Subagents receive the full `CLAUDE.md` hierarchy at startup, except the built-in **Explore** and **Plan** agents (and subagents with `omitClaudeMd: true`), which skip it to stay fast. If a delegated search must respect a rule ("ignore `vendor/`"), restate it in the delegation prompt.

:::key
- Scopes: managed policy → user `~/.claude/CLAUDE.md` (personal, not shared) → project `./CLAUDE.md` or `./.claude/CLAUDE.md` (shared via git) → `CLAUDE.local.md` (personal, gitignored); plus subdirectory files and `.claude/rules/`.
- Ancestor files load at launch and are concatenated root-to-cwd; subdirectory files load lazily when Claude touches files there.
- `@path` imports resolve relative to the importing file, nest up to 4 hops, and do not reduce context cost.
- Keep each file under ~200 lines of concrete, verifiable, non-conflicting facts Claude cannot derive from the code.
- CLAUDE.md is guidance, not enforcement: use hooks and deny rules for must-always / must-never.
- Diagnose with `/memory` and `/context all`; the common bug is team instructions living in someone's user-level file.
:::

```quiz
[
  {"q": "A senior engineer's Claude follows the team's API conventions, but a new hire's Claude does not. Both use the same repo commit. What is the most likely cause?", "options": ["The new hire's Claude Code version is out of date", "They live in the senior's ~/.claude/CLAUDE.md", "The project CLAUDE.md exceeds the 4 MiB size limit", "The new hire launched Claude from a subdirectory"], "answer": 1, "explain": "User-level ~/.claude/CLAUDE.md applies only to that user and is not shared via version control. Moving the conventions to the project CLAUDE.md (or .claude/rules/) and committing fixes it for everyone."},
  {"q": "You run Claude from /repo/services/orders. Which CLAUDE.md files load at launch?", "options": ["Only /repo/services/orders/CLAUDE.md, the closest file", "/repo/CLAUDE.md and /repo/services/orders/CLAUDE.md", "Every CLAUDE.md anywhere under /repo, eagerly", "Only /repo/CLAUDE.md, since it is the project root"], "answer": 1, "explain": "Claude Code walks up from the working directory and loads every ancestor's CLAUDE.md (and CLAUDE.local.md), concatenated root-first. Files in subdirectories below the working directory load lazily."},
  {"q": "A team splits a 700-line CLAUDE.md into seven @imported files to cut token usage. What is the effect on context cost?", "options": ["It drops sharply, since imports load lazily", "It stays the same; imports load with the importer", "It doubles, because each import is loaded twice", "It drops only for imports nested four hops deep"], "answer": 1, "explain": "Imports help organization but imported files load together with the CLAUDE.md that references them. Path-scoped rules or skills are the tools that reduce what loads."},
  {"q": "In a monorepo, how should each package get only the standards relevant to it while keeping standards single-sourced?", "options": ["Copy every standard into each package's CLAUDE.md", "Have each package CLAUDE.md @import the relevant shared files", "Put all standards in ~/.claude/CLAUDE.md for each developer", "Paste all standards into the root CLAUDE.md under headings"], "answer": 1, "explain": "Package maintainers @import only the shared standards files that apply (e.g. TypeScript + API design for the billing API), avoiding duplication and irrelevant context."},
  {"q": "A rule 'never edit files in migrations/' is in CLAUDE.md, yet Claude edited a migration once. What is the appropriate fix?", "options": ["Rewrite the rule in capitals with IMPORTANT", "Enforce it with a PreToolUse hook or deny rule", "Move the rule into the CLAUDE.local.md file instead", "Duplicate the rule in three CLAUDE.md files"], "answer": 1, "explain": "CLAUDE.md is context, not enforced configuration. A rule with zero exceptions belongs in deterministic configuration such as a PreToolUse hook that blocks those paths or an Edit deny rule."},
  {"q": "Which command shows whether a project CLAUDE.md was actually loaded at session start?", "options": ["/context all, under Memory files", "/status, under the Model row", "/init, which rescans the repo", "/doctor, in its prompt-audit output"], "answer": 0, "explain": "/context all lists the memory files loaded at launch; /memory lists and opens memory file locations. /init generates a file; prompt-audit reviews content quality, not loading."}
]
```

```flashcards
[
  {"front": "Project CLAUDE.md locations", "back": "`./CLAUDE.md` or `./.claude/CLAUDE.md` (committed, shared via git)"},
  {"front": "User-level CLAUDE.md", "back": "`~/.claude/CLAUDE.md`: applies to all your projects, never shared with teammates"},
  {"front": "Managed CLAUDE.md on macOS", "back": "`/Library/Application Support/ClaudeCode/CLAUDE.md` (Linux: `/etc/claude-code/CLAUDE.md`); cannot be excluded"},
  {"front": "Load order across directories", "back": "Concatenated from filesystem root down to the working directory; CLAUDE.local.md after CLAUDE.md at each level; closest is read last"},
  {"front": "When do subdirectory CLAUDE.md files load?", "back": "Lazily, when Claude reads, writes or edits a file in that subdirectory"},
  {"front": "@import resolution and depth", "back": "Relative to the importing file; max 4 hops; skipped inside code spans/blocks"},
  {"front": "Do @imports reduce context usage?", "back": "No. Imported files load with the importer. Use path-scoped rules or skills to reduce context."},
  {"front": "Recommended CLAUDE.md size", "back": "Under 200 lines per file; files over 4 MiB are skipped"},
  {"front": "Skip other teams' CLAUDE.md files", "back": "`claudeMdExcludes` glob patterns (e.g. in .claude/settings.local.json)"},
  {"front": "Built-in subagents that skip CLAUDE.md", "back": "Explore and Plan (and subagents with omitClaudeMd: true)"}
]
```
