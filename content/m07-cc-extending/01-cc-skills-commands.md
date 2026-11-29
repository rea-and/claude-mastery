---
id: cc-skills-commands
title: "Skills and custom slash commands"
minutes: 30
level: intermediate
certs: ["CCAR-F:3.2", "CCDV-F:claude-code", "CCAR-P:enablement"]
summary: "Author, scope, and debug Claude Code skills and legacy slash commands — frontmatter, arguments, dynamic context, context: fork, tool pre-approval — and decide when a skill beats CLAUDE.md."
---

Every team ends up pasting the same instructions into Claude: "review this the way we do", "cut a release", "write a migration following our pattern". A **skill** turns that procedure into a versioned file that Claude loads only when it is needed — either because you typed `/skill-name` or because Claude matched your request against the skill's description. Skills are the main way you encode team know-how in Claude Code without bloating every session's context, and CCAR-F task 3.2 tests their configuration in detail.

## Skills and commands are now one system

Claude Code originally had **custom slash commands**: single Markdown files in `.claude/commands/`. Those have been **merged into skills**. Both create a `/name` command and both accept the same frontmatter, but a skill is a *directory* with a `SKILL.md` plus optional supporting files.

| | Legacy command | Skill |
|---|---|---|
| Layout | `.claude/commands/deploy.md` | `.claude/skills/deploy/SKILL.md` (+ scripts, references) |
| Command name | file name (`/deploy`); subfolders become `:` (`commands/frontend/component.md` → `/frontend:component`) | frontmatter `name`, or the directory name |
| Frontmatter | same fields **except** `name` and `paths` | all fields |
| Supporting files | no | yes |
| If both define the same name | loses | **wins** |

Existing `.claude/commands/` files keep working, and Claude can invoke them automatically just like skills. Converting one is a move: `.claude/commands/deploy.md` → `.claude/skills/deploy/SKILL.md`; you still type `/deploy`.

Claude Code skills follow the open **Agent Skills** standard (agentskills.io) and add Claude Code-only extensions (invocation control, `context: fork`, dynamic context injection). The architectural view of skills across products — Skills API, containers, claude.ai — lives in [Agent Skills as an architecture primitive](lesson:agents-skills); this lesson is about using them in Claude Code.

:::exam Project vs user scope for commands
CCAR-F 3.2 phrases this with the legacy paths: **project-scoped commands in `.claude/commands/`** are shared through version control; **user-scoped commands in `~/.claude/commands/`** are personal. The same split holds for skills: `.claude/skills/` (team, committed) vs `~/.claude/skills/` (you, every project). The typical distractor puts a team-wide command in `~/.claude/...` "so everyone gets it" — that path is per-machine and never reaches teammates.
:::

## Where skills load

| Location | Path | Who gets it |
|---|---|---|
| Enterprise | `.claude/skills/<name>/SKILL.md` inside the managed settings directory | every user on managed machines |
| Personal | `~/.claude/skills/<name>/SKILL.md` | you, all projects on this machine (not Cowork/cloud sessions) |
| Project | `.claude/skills/<name>/SKILL.md` | everyone who clones the repo |
| Nested | `<subdir>/.claude/skills/<name>/SKILL.md` | sessions started in/below `<subdir>`, or once Claude touches files there |
| Added directory | `.claude/skills/` inside a `--add-dir` directory | that session |
| Plugin | `<plugin>/skills/<name>/SKILL.md` | wherever the plugin is enabled, as `/plugin-name:skill-name` |
| claude.ai account | skills enabled on your account | Cowork, cloud sessions, terminal sessions signed in with that account |

Name collisions resolve **enterprise > personal > project**; a skill beats a same-named legacy command; plugin skills never collide because they are namespaced (`/my-plugin:review`). A personal or project skill with the same name as a bundled skill (except `ship`, `ship-local`, `steward`) or built-in command replaces it — but not its aliases.

Project skills are discovered from the start directory **upward to the repo root**, so starting in `packages/frontend/` still loads root skills. Skills in `.claude/skills/` *below* the start directory load lazily, the first time Claude reads or edits a file in that subtree. When a nested skill shares a name with a root skill, both survive: `/deploy` runs the root one, `/apps/web:deploy` the nested one.

Cloud sessions and cloud scheduled tasks don't read your `~/.claude/skills/` — commit the skill to the repo or enable it on your claude.ai account (see [PR babysitting, loops and schedules](lesson:cc-pr-automation)).

:::tip Personal variants without stepping on teammates
CCAR-F 3.2 asks how to customize a team skill for yourself. Because personal beats project on a name clash, copying `.claude/skills/review/` to `~/.claude/skills/review/` silently **shadows** the team version for you — and you stop seeing team updates. Create the variant under a *different* name (`~/.claude/skills/review-strict/`) so both exist and teammates are unaffected.
:::

## Anatomy of SKILL.md

```mermaid
flowchart LR
  A["Session start"] --> B["Skill listing in context: name + description only"]
  B --> C{"User types /name, or Claude matches description"}
  C --> D["Run shell injections, substitute arguments"]
  D --> E{"context: fork?"}
  E -- no --> F["Rendered SKILL.md enters main conversation and stays"]
  E -- yes --> G["New subagent gets SKILL.md as its task; only result returns"]
  F --> H["Claude reads reference.md / runs scripts only if needed"]
  G --> H
```

A skill is YAML frontmatter between `---` markers (the opening `---` must be line 1) followed by Markdown instructions. **All fields are optional; `description` is the one that matters.** Field names are lowercase-hyphenated (except `when_to_use`), and an unrecognized or misspelled field is *silently ignored* — a classic reason a setting "doesn't work".

| Field | What it does |
|---|---|
| `name` | Command name shown in the `/` menu. Defaults to directory name. |
| `description` | What the skill does and **when to use it**. Drives automatic invocation. Combined with `when_to_use`, truncated at 1,536 chars in the listing — put the key use case first. |
| `when_to_use` | Extra trigger phrases/example requests, appended to `description`. |
| `argument-hint` | Autocomplete hint for expected arguments, e.g. `[issue-number]` or `[filename] [format]`. |
| `arguments` | Named positional arguments for `$name` substitution (`arguments: [issue, branch]`). |
| `disable-model-invocation` | `true` = only you can invoke it with `/name`; description is removed from Claude's context. Also blocks preloading into subagents. |
| `user-invocable` | `false` = hidden from the `/` menu; only Claude invokes it (background knowledge). |
| `allowed-tools` | Tools Claude may use **without a permission prompt** during the turn that invokes the skill. |
| `disallowed-tools` | Tools **removed** from Claude's pool while the skill is active. |
| `model` | Model for the turn when you run it with `/name` (or the forked subagent's model with `context: fork`). |
| `effort` | Effort level for the rest of the turn (`low`…`max`). |
| `context` | `fork` = run in an isolated subagent. |
| `agent` | Which subagent type runs a `context: fork` skill (`Explore`, `Plan`, `general-purpose`, or a custom agent). Default `general-purpose`. |
| `background` | With `context: fork`: `false` waits for the result in the invoking turn (default `true`). |
| `hooks` | Hooks registered when the skill is invoked (see [Hooks](lesson:cc-hooks)). |
| `paths` | Globs of files that activate the skill (same format as [path-scoped rules](lesson:cc-rules-memory)). |
| `shell` | `bash` (default) or `powershell` for `!` injections. |
| `metadata`, `license`, `compatibility` | Agent Skills spec fields; Claude Code accepts but doesn't act on them. |

Portability gotcha: claude.ai uploads, the Skills API and `package_skill.py` accept only `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`. Anything else (e.g. `argument-hint`) is a hard "Unexpected key(s)" error there, even though Claude Code accepts it.

## How automatic invocation works

At session start Claude Code loads a **skill listing** — every skill's name and description — into context. The full body loads only when the skill is invoked. That's progressive disclosure, level 1. The listing has a character budget (1% of the model's context window by default, tunable with `skillListingBudgetFraction` or `SLASH_COMMAND_TOOL_CHAR_BUDGET`); on overflow Claude Code drops descriptions of your least-used skills first, which removes the keywords Claude needs to match them.

So the description is a **routing rule**, not marketing copy:

```yaml
# Weak — Claude can't tell when to use it
description: Helps with database stuff

# Strong — what + when, in user vocabulary, key use first
description: Writes and reviews Postgres migrations for this repo (Flyway, V<n>__name.sql). Use when the user asks to add/alter a table, column, index, or constraint, or mentions a migration.
```

Invocation control matrix:

| Frontmatter | You can invoke | Claude can invoke | In Claude's context |
|---|---|---|---|
| default | yes | yes | description always; body on invoke |
| `disable-model-invocation: true` | yes | no | nothing until you invoke |
| `user-invocable: false` | no | yes | description always; body on invoke |

Use `disable-model-invocation: true` for anything with side effects — `/deploy`, `/commit`, `/send-slack-message`. You don't want Claude deciding to deploy because the code "looks ready". If Claude tries anyway, Claude Code blocks the call unless your message contained `/deploy` as a separate word.

Where you type the name matters: `/deploy staging` at the **start** of a message runs the skill directly; "go ahead and /deploy to staging" mid-sentence only grants Claude permission to run it in that turn.

## Arguments and substitutions

| Token | Expands to |
|---|---|
| `$ARGUMENTS` | everything typed after the command |
| `$ARGUMENTS[N]` / `$N` | 0-based positional argument (`$0` is the first), shell-style quoting |
| `$name` | named argument from the `arguments` frontmatter list |
| `${CLAUDE_SKILL_DIR}` | the skill's own directory — use for bundled scripts |
| `${CLAUDE_PROJECT_DIR}` | project root |
| `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}` | session id, current effort level |
| `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}` | plugin skills only |

Rules worth remembering: if no placeholder receives the arguments, Claude Code appends `ARGUMENTS: <value>` so Claude still sees them; a missing indexed placeholder (`$2` with one argument) stays literal while a missing *named* one becomes empty; escape a literal dollar-digit as `\$1.00`.

```markdown title=".claude/skills/migrate-component/SKILL.md"
---
description: Migrate a UI component between frameworks, preserving behavior and tests
argument-hint: [component] [from] [to]
disable-model-invocation: true
---
Migrate the $0 component from $1 to $2.
Preserve all existing behavior and tests. Run the component's tests after every edit.
```

`/migrate-component SearchBar JavaScript TypeScript` → "Migrate the SearchBar component from JavaScript to TypeScript."

:::exam argument-hint
The guide's wording: use `argument-hint` "to prompt developers for required parameters when they invoke the skill without arguments." Mechanically it's the autocomplete hint shown after the command name (`/fix-issue [issue-number]`). Distractors invent fields like `required-args` or `params`; `argument-hint` is the real key, hyphenated.
:::

## Dynamic context injection

A line starting with `` !`command` `` (or a fenced block opened with ```` ```! ````) runs **before** the skill is sent to Claude, and its output replaces the placeholder. Claude receives data, not a command to run — cheaper and more reliable than asking Claude to fetch it.

```markdown
## Pull request context
- Diff: !`gh pr diff`
- Changed files: !`gh pr diff --name-only`
```

Mechanics that bite: it runs once (output is never re-scanned); `!` must be at line start or after whitespace; each command has the Bash tool's 2-minute timeout; **any failing command aborts the whole invocation** (append `|| true` to checks that exit non-zero on findings; exit code 1 from search/compare commands like `grep` and `git diff` is tolerated). Injected commands never prompt — they're checked against your permission rules and abort on deny/ask unless `allowed-tools` pre-approves them. `PreToolUse` hooks don't fire for them; `PreSkillShellCommand` hooks do. Admins can neutralize all of this with `"disableSkillShellExecution": true`.

## allowed-tools vs disallowed-tools

This is the most misunderstood pair:

- **`allowed-tools` pre-approves.** Listed tools run *without a permission prompt* during the turn that invoked the skill. It does **not** restrict anything — every other tool is still callable under your normal permission rules — and the grant clears when you send your next message. Accepts a space/comma-separated string or YAML list with normal [permission rule syntax](lesson:cc-permissions-sandbox): `Bash(git add *) Bash(git commit *) Read`.
- **`disallowed-tools` restricts.** Listed tools are removed from Claude's pool while the skill is active (until your next message).

So a "safe writer" skill that may only create files and must never run shell commands combines both:

```yaml
allowed-tools: Read Write Edit Glob
disallowed-tools: Bash WebFetch
```

:::exam allowed-tools wording on CCAR-F
The guide says "configuring `allowed-tools` in skill frontmatter to **restrict** tool access during skill execution (e.g., limiting to file write operations to prevent destructive actions)." On the exam, `allowed-tools` is the answer whenever the question is "which frontmatter field scopes a skill's tools". In current Claude Code it technically *pre-approves* listed tools, and `disallowed-tools` is the hard removal — know both so a precise question can't trip you. The wrong-layer distractor is "add 'do not run destructive commands' to the skill body": a prompt, not a control.
:::

Security note: a project skill's `allowed-tools` applies even in a `-p` run in a never-trusted folder, so review the `allowed-tools` of skills in repos you clone. Organizations can ignore it everywhere except managed rules with `allowManagedPermissionRulesOnly`.

## context: fork — isolate noisy work

With `context: fork`, Claude Code spawns a **new subagent** of the type in `agent` and hands it the rendered SKILL.md as its task. The subagent does **not** see your conversation history; only its final result returns. Perfect for skills that generate a lot of exploratory output — codebase analysis, dependency audits, brainstorming alternatives — that would otherwise pollute the main context.

```markdown title=".claude/skills/deep-research/SKILL.md"
---
description: Research how a subsystem works across the codebase and report file-level findings
context: fork
agent: Explore
argument-hint: [topic]
---
Research $ARGUMENTS thoroughly:
1. Find relevant files with Glob and Grep
2. Read and analyze the code paths
3. Return a summary with file:line references and open questions
```

Details:
- It runs in the **background** by default (`background: false` to wait). In `-p` / Agent SDK runs Claude Code always waits.
- Background forks get the narrower background-subagent tool set; `/rewind` won't undo their edits — use git.
- Despite the name, it is **not** a fork of the conversation (that's `/subtask`, covered in [Subagents](lesson:cc-subagents)). The task must be self-contained.
- A fork needs a *task*. A reference-only skill ("our API conventions are…") under `context: fork` gives the subagent guidelines but nothing to do, and it returns nothing useful.
- With `agent: Explore` or `Plan`, the subagent starts **without CLAUDE.md** — put everything it needs in the skill.

:::exam context: fork
Scenario: "A `/analyze-codebase` skill dumps thousands of lines of findings into the session and later answers degrade." Answer: add `context: fork` so the analysis runs in an isolated sub-agent and only the summary returns. Distractors: "run /compact after the skill" (treats symptom), "move the skill into CLAUDE.md" (loads it always — worse), "ask Claude to be brief" (prompt-only).
:::

## Progressive disclosure with bundled files

Keep `SKILL.md` under ~500 lines and push detail into sibling files that Claude reads only when relevant. Scripts are **executed, not loaded** — their source never enters context, only their output.

Complete example — a release-notes skill with a bundled script:

```text
.claude/skills/release-notes/
├── SKILL.md
├── reference/style-guide.md
└── scripts/collect_changes.py
```

```markdown title=".claude/skills/release-notes/SKILL.md"
---
name: release-notes
description: Drafts user-facing release notes from merged PRs between two git refs. Use when the user asks for release notes, a changelog entry, or "what shipped" between versions or tags.
argument-hint: [from-ref] [to-ref]
arguments: [from, to]
disable-model-invocation: true
allowed-tools: Bash(python3 ${CLAUDE_SKILL_DIR}/scripts/collect_changes.py *) Read Write
disallowed-tools: WebFetch WebSearch
---
# Release notes

## Changes in range
!`python3 ${CLAUDE_SKILL_DIR}/scripts/collect_changes.py $from $to`

## Instructions
1. Group the changes above into **Features**, **Fixes**, **Breaking changes**. Drop internal-only items (labels `chore`, `ci`, `refactor`).
2. Write each entry for end users: what changed and why it matters, one sentence, no PR jargon.
3. Any entry labelled `breaking` must include a migration step.
4. Follow the tone and formatting in [reference/style-guide.md](reference/style-guide.md) — read it before writing.
5. Write the result to `docs/releases/$to.md` and show me the file.
If the change list is empty, say so and stop.
```

```python title=".claude/skills/release-notes/scripts/collect_changes.py"
#!/usr/bin/env python3
"""Print merged-PR subjects and labels between two refs as compact JSON lines."""
import json, re, subprocess, sys

if len(sys.argv) != 3:
    sys.exit("usage: collect_changes.py FROM_REF TO_REF")
frm, to = sys.argv[1], sys.argv[2]
log = subprocess.run(
    ["git", "log", "--merges", "--pretty=%s%x1f%b%x1e", f"{frm}..{to}"],
    capture_output=True, text=True, check=True,
).stdout
for rec in filter(None, (r.strip() for r in log.split("\x1e"))):
    subject, _, body = rec.partition("\x1f")
    pr = re.search(r"#(\d+)", subject)
    labels = re.findall(r"^Labels?:\s*(.+)$", body, re.M)
    print(json.dumps({
        "pr": int(pr.group(1)) if pr else None,
        "title": body.strip().splitlines()[0] if body.strip() else subject,
        "labels": [l.strip() for l in labels[0].split(",")] if labels else [],
    }))
```

Why it's built this way: the script does the deterministic part (git parsing) so Claude doesn't burn turns on it; `${CLAUDE_SKILL_DIR}` appears in both the body and the `allowed-tools` rule so the bundled script runs without a prompt regardless of the working directory; `disable-model-invocation` because it writes files; the style guide is loaded only when the skill actually runs.

## Skill content lifecycle

Once invoked, the rendered skill enters the conversation as **one message and stays** across turns — it is not re-read. Write standing instructions ("run tests after every edit"), not one-shot steps. Re-invoking with identical rendered content adds only a short "already loaded" note. On auto-compaction, Claude Code re-attaches the most recent invocation of each skill, keeping the first **5,000 tokens** each within a combined **25,000-token** budget, newest first — so put the critical instructions at the top. If a rule must hold *every* time, a skill is the wrong layer: use a [hook](lesson:cc-hooks).

## Skills vs CLAUDE.md vs the rest

```mermaid
flowchart TD
  Q["Where should this instruction live?"] --> A{"Needed in every session?"}
  A -- "yes, short fact or standard" --> M["CLAUDE.md"]
  A -- "only for certain files" --> R[".claude/rules/*.md with paths"]
  A -- "only for a task or workflow" --> S{"Must it be guaranteed?"}
  S -- yes --> H["Hook"]
  S -- no --> K{"Verbose or exploratory output?"}
  K -- yes --> F["Skill with context: fork"]
  K -- no --> SK["Skill (inline)"]
```

| Need | Use |
|---|---|
| Universal standards: build/test commands, conventions, "never edit `generated/`" | [CLAUDE.md](lesson:cc-claude-md) — always loaded |
| Conventions only for `src/api/**` | [path-scoped rules](lesson:cc-rules-memory) |
| On-demand procedure or reference (release, migration recipe, review checklist) | skill |
| Must happen deterministically (format on save, block `rm -rf`) | [hook](lesson:cc-hooks) |
| A worker with its own context, tools and system prompt | [subagent](lesson:cc-subagents) |
| Sharing skills+agents+hooks across many repos | [plugin](lesson:cc-plugins) |

:::exam Skills vs CLAUDE.md
"Choosing between skills (on-demand invocation for task-specific workflows) and CLAUDE.md (always-loaded universal standards)." A 400-line deployment runbook in CLAUDE.md costs tokens in every session and dilutes attention; move it to a skill. Conversely, a coding standard that should apply to every edit belongs in CLAUDE.md, not in a skill Claude may never invoke.
:::

## Controlling and auditing skills

- **Permission rules**: deny the `Skill` tool to disable all skills; `Skill(commit)` exact, `Skill(review-pr *)` prefix; e.g. `"deny": ["Skill(deploy *)"]`.
- **`skillOverrides`** in settings sets visibility without editing the file: `"on"`, `"name-only"`, `"user-invocable-only"`, `"off"`. The `/skills` menu writes these (Space to cycle, Esc saves to `.claude/settings.local.json`). Plugin skills are managed through `/plugin` instead.
- **`/skills`** lists skills (press `t` to sort by token cost). **`/reload-skills`** rescans directories (edits to watched skill dirs are picked up live anyway).
- **`/skill-doctor`** (v2.1.252+) reports each skill's context cost and usage, flags never-invoked skills and says where to turn them off — start with the expensive unused ones. It also prints as text under `-p`.
- **`claude plugin validate .claude/skills`** finds SKILL.md files whose frontmatter doesn't parse. Malformed YAML still loads the body with empty metadata: `/name` works but auto-invocation never matches.
- **`--disable-slash-commands`** disables all skills and commands for a session; `disableBundledSkills` turns off bundled ones like `/loop` and `/code-review`.

## Design best practices and anti-patterns

| Anti-pattern | Fix |
|---|---|
| Vague description ("utilities") | What + when + user vocabulary, key case first |
| One mega-skill doing five jobs | One job per skill; compose by stacking (`/write-tests /fix-issue 123` stacks up to six at the terminal prompt) |
| 2,000-line SKILL.md | ≤500 lines; references in sibling files; deterministic work in scripts |
| Side-effecting skill Claude can auto-run | `disable-model-invocation: true` |
| Relying on the skill for a must-always rule | hook |
| Asking Claude to run `git log` etc. in prose | `!` injection or a bundled script |
| Testing only by "it triggered once" | baseline: fresh session with vs without the skill (`skillOverrides: off`); for plugin skills, `claude plugin eval` |

:::lab Build and verify a forked skill
1. Create `.claude/skills/arch-map/SKILL.md` with `context: fork`, `agent: Explore`, `argument-hint: [directory]` and a task that maps modules and entry points in `$ARGUMENTS`.
2. Run `/arch-map src/`. Confirm the main conversation receives only the summary (check `/context` before and after).
3. Copy it to `~/.claude/skills/arch-map-verbose/` with a different name and `background: false`; confirm both appear in `/skills`.
4. Break the YAML (remove a colon) and run `claude plugin validate .claude/skills` to see the error.
:::

:::key Key takeaways
- Commands merged into skills: `.claude/commands/x.md` still works; `.claude/skills/x/SKILL.md` adds supporting files and wins on name clash.
- Project (`.claude/...`, committed) vs user (`~/.claude/...`, personal); personal shadows project on the same name, so give personal variants new names.
- `description` drives auto-invocation; `disable-model-invocation: true` for side effects; `user-invocable: false` for background knowledge.
- `argument-hint` shows expected args; `$ARGUMENTS`, `$0`, `$name` substitute; `${CLAUDE_SKILL_DIR}` locates bundled scripts.
- `allowed-tools` pre-approves for the invoking turn; `disallowed-tools` removes tools; neither replaces a hook for guarantees.
- `context: fork` runs the skill as an isolated subagent so verbose output never reaches the main conversation.
- CLAUDE.md = always-loaded universal standards; skills = on-demand task workflows.
:::

```quiz
[
  {"q": "Your team wants a `/review-pr` workflow every developer gets automatically after cloning the repo. Where should it live?", "options": ["`~/.claude/commands/review-pr.md` on each developer's machine", "`.claude/skills/review-pr/SKILL.md` committed to the repository", "A shared section in every developer's own `~/.claude/CLAUDE.md` file", "`.claude/settings.local.json` under a `skills` key in the repo"], "answer": 1, "explain": "Project-scoped skills (or legacy `.claude/commands/`) are shared through version control. `~/.claude/...` is per-user and per-machine; `settings.local.json` is gitignored and has no such key."},
  {"q": "A `/dependency-audit` skill prints thousands of lines of analysis into the session, and Claude's later answers get worse. What is the best fix?", "options": ["Add `context: fork` so it runs in an isolated subagent and returns only a summary", "Add 'keep output short' to the skill body so findings are summarized", "Move the skill's content into CLAUDE.md so it loads only once", "Run `/compact` after each audit to shrink the accumulated output"], "answer": 0, "explain": "`context: fork` isolates verbose or exploratory output from the main conversation. Prompt-only brevity is unreliable, CLAUDE.md would load it every session, and /compact treats the symptom after the damage."},
  {"q": "You want to tailor the team's `review` skill for yourself without affecting teammates or losing access to the team version. What do you do?", "options": ["Edit `.claude/skills/review/SKILL.md` directly and commit the change", "Copy it to `~/.claude/skills/review/` under the same name and edit it", "Copy it to `~/.claude/skills/review-strict/` and edit it", "Add `user-invocable: false` to the team skill so only you can call it"], "answer": 2, "explain": "A personal skill with a different name coexists with the team skill. Using the same name would shadow the project skill for you (personal beats project), hiding team updates; editing and committing affects everyone."},
  {"q": "What does `allowed-tools: Bash(git add *) Bash(git commit *)` in a skill's frontmatter do in current Claude Code?", "options": ["Removes every tool except those two Bash patterns for the rest of the session", "Lets Claude run those commands without a permission prompt during the invoking turn", "Adds those commands to `permissions.allow` in project settings permanently", "Blocks those two commands entirely while the skill is still active"], "answer": 1, "explain": "`allowed-tools` pre-approves listed tools for the invoking turn; the grant clears on your next message and other tools stay callable under normal rules. Hard removal is `disallowed-tools`. (CCAR-F describes `allowed-tools` as the frontmatter that scopes a skill's tools.)"},
  {"q": "A `/deploy` skill must never run unless a human explicitly types it. Which frontmatter achieves this?", "options": ["`user-invocable: false` set on the skill", "`context: fork` to isolate the run", "`disable-model-invocation: true`", "`argument-hint: [env]` as a required arg"], "answer": 2, "explain": "`disable-model-invocation: true` removes the skill from Claude's listing and blocks Claude from invoking it on its own. `user-invocable: false` does the opposite: only Claude can invoke it."},
  {"q": "Which content belongs in CLAUDE.md rather than a skill?", "options": ["A 300-line step-by-step release runbook that the team follows twice a month", "The test command and the rule that public functions need docstrings", "A detailed checklist for writing and reviewing database migrations", "A script-backed changelog generator run before every release"], "answer": 1, "explain": "CLAUDE.md is for short, universal standards needed in every session. Task-specific procedures and reference material belong in skills so they load on demand."}
]
```

```flashcards
[
  {"front": "Legacy custom command location (project / user)", "back": "`.claude/commands/<name>.md` (shared via git) / `~/.claude/commands/<name>.md` (personal). Still works; merged into skills."},
  {"front": "Skill file path (project scope)", "back": "`.claude/skills/<skill-name>/SKILL.md` — directory name (or frontmatter `name`) becomes `/skill-name`"},
  {"front": "Name collision order for skills", "back": "Enterprise > personal > project; a skill beats a same-named `.claude/commands/` file; plugin skills are namespaced `/plugin:skill`"},
  {"front": "`context: fork`", "back": "Runs the skill in a new isolated subagent (type from `agent`, default general-purpose); SKILL.md is its task; only the result returns. Not a fork of conversation history."},
  {"front": "`argument-hint`", "back": "Autocomplete hint showing expected arguments, e.g. `[issue-number]`"},
  {"front": "`disable-model-invocation: true` vs `user-invocable: false`", "back": "First: only the user can invoke (description hidden from Claude). Second: only Claude can invoke (hidden from / menu)."},
  {"front": "`allowed-tools` vs `disallowed-tools`", "back": "`allowed-tools` pre-approves tools (no prompt) for the invoking turn; `disallowed-tools` removes tools while the skill is active"},
  {"front": "`!`cmd`` in SKILL.md", "back": "Dynamic context injection: command runs before Claude sees the skill; output replaces it. A failing command aborts the invocation."},
  {"front": "`${CLAUDE_SKILL_DIR}`", "back": "Absolute path of the skill's directory; use in body and allowed-tools to run bundled scripts from any cwd"},
  {"front": "`/skill-doctor`", "back": "Reports each skill's context cost and usage, flags never-invoked skills to turn off (v2.1.252+)"}
]
```
