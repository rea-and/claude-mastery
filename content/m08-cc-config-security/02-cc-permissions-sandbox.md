---
id: cc-permissions-sandbox
title: "Permissions and sandboxing"
minutes: 35
level: advanced
certs: ["CCDV-F:security", "CCDV-F:claude-code", "CCAR-P:governance"]
summary: "Write exact allow/ask/deny rules for every tool, configure the auto mode classifier and the OS-level Bash sandbox, and choose safe settings for autonomous and unattended runs."
---

Claude Code has three independent safety layers: **permission rules** (which tool calls may run, evaluated by the harness before execution), the **auto mode classifier** (a second model judging actions that rules don't settle), and the **sandbox** (the operating system confining what shell commands can touch once they run). Each fails in a different way, and robust setups combine them. This lesson is the precise reference: rule syntax down to wildcard semantics, the evaluation order, and sandbox configuration.

What each permission *mode* (Manual/`default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`) feels like day to day is in [Models, effort, fast mode and permission modes](lesson:cc-models-modes). Where rules live and how files merge is in [Settings hierarchy](lesson:cc-settings).

## The baseline: what asks by default

| Tool type | Example | Prompt in Manual mode? | "Yes, and don't ask again" |
| :- | :- | :- | :- |
| Read-only | Read, Grep, Glob | No, inside working + additional directories | n/a |
| Bash | Shell commands | Yes, except a built-in read-only set (`ls`, `cat`, `grep`, `find`, `git status`…) | Saved permanently per repo and command |
| File modification | Edit, Write | Yes | Until session end only |
| WebFetch | Fetch a URL | Yes, except preapproved documentation domains | Saved permanently per repo and domain |
| WebSearch | Search | Yes | Saved permanently per repo |

Permanent approvals are written as `allow` rules to `.claude/settings.local.json` at the repo root. Manage everything interactively with `/permissions`, which lists each rule with the file it came from and applies edits from the next tool call onward.

:::note Rules are enforced by Claude Code, not by the model
"Don't touch production" in a prompt or `CLAUDE.md` shapes what Claude *tries*. A `deny` rule, a `PreToolUse` hook, or the sandbox determines what *can happen*. Exam questions frequently contrast these.
:::

## Evaluation order

Rules are evaluated **deny → ask → allow; the first match in that order decides**, and rule specificity never reorders them.

- A broad deny such as `Bash(aws *)` blocks `aws s3 ls` even if `Bash(aws s3 ls)` is allowed. An allow can't carve an exception out of a deny.
- A matching ask rule prompts even when a more specific allow also matches.
- Rules from all settings scopes and CLI flags are merged first, so a deny from *any* scope wins. A managed deny cannot be undone by `--allowedTools`; `--disallowedTools` can add restrictions.
- A **bare tool name** in deny (`"Bash"`, or `Bash(*)`) removes the tool from Claude's context entirely. A scoped deny (`Bash(rm *)`) leaves the tool visible and blocks matching calls.

```mermaid
flowchart TD
  A["Tool call proposed"] --> H{"PreToolUse hook"}
  H -->|"exit 2 / deny"| X["Blocked"]
  H -->|"allow / ask / no opinion"| D{"Deny rule matches?"}
  D -->|yes| X
  D -->|no| K{"Ask rule matches?"}
  K -->|yes| P["Prompt user"]
  K -->|no| L{"Allow rule matches<br/>or mode auto-approves?"}
  L -->|yes| R["Run"]
  L -->|no| M{"Permission mode"}
  M -->|"auto"| C{"Classifier"}
  C -->|safe| R
  C -->|risky| X
  M -->|"default / acceptEdits"| P
  M -->|"dontAsk"| X
  R --> S["Bash runs inside sandbox if enabled"]
```

Hooks interact with rules in two directions. A hook that exits with code 2 (or returns `permissionDecision: "deny"`) blocks *before* rules are evaluated, so it beats an allow rule. But a hook returning `"allow"` does **not** bypass deny or ask rules — deny-first precedence is preserved, including managed denies. Hook mechanics are in [the hooks lesson](lesson:cc-hooks).

## Rule syntax

Format: `Tool` or `Tool(specifier)`. Use canonical tool names from the tools reference (e.g. `TaskStop`, not the transcript label "Stop Task").

### Bash

A `*` matches any text including spaces; a rule without `*` is an exact match.

| Rule | Matches | Doesn't match |
| :- | :- | :- |
| `Bash(npm run build)` | `npm run build` | `npm run build --watch` |
| `Bash(npm run *)` | `npm run build`, `npm run test --watch`, `npm run` | `npm install` |
| `Bash(git log * main)` | `git log --oneline main` | `git log main` |
| `Bash(ls *)` | `ls -la`, `ls` | `lsof` |
| `Bash(ls*)` | `ls -la`, `lsof` | |
| `Bash(* --version)` | `node --version` | `node -v` |

Key semantics:

- **Put the `*` after the subcommand.** Everything before the first `*` is matched literally, so `Bash(git log *)` allows only `git log`, while `Bash(git *)` allows every git command including `git -c core.fsmonitor=<script> …`. Claude Code warns at startup about allow rules like `Bash(git * main)`.
- A trailing ` *` (space then star) also matches the bare command; the space is significant (`ls *` vs `ls*`).
- `:*` is an equivalent trailing wildcard: `Bash(npm run test:*)` ≡ `Bash(npm run test *)`. It is recognised only at the end of a pattern.
- **Compound commands** are split on `&&`, `||`, `;`, `|`, `|&`, `&` and newlines. *Every* subcommand must be allowed for the whole to run without a prompt, so `Bash(safe-cmd *)` never approves `safe-cmd && rm -rf x`. Deny and ask rules match any subcommand, including inside `$(…)`, subshells and loop bodies.
- **Wrappers stripped before matching:** `timeout`, `time`, `nice`, `nohup`, `stdbuf`, `command`, `builtin`, zsh `noglob`, flagless `xargs`, and leading assignments of known-safe env vars. So `Bash(npm test *)` matches `timeout 30 npm test`. Runners like `npx`, `docker exec`, `devbox run`, `mise exec` are *not* stripped — `Bash(devbox run *)` would allow `devbox run rm -rf .`.
- Exec wrappers (`watch`, `setsid`, `flock`) and `find` with `-exec`/`-delete` can't be auto-approved by a prefix rule.
- Output redirects (`> file`) are checked against your `Edit` rules and working directories; input redirects against `Read` rules.

:::warning A Bash rule is not a security boundary
Rules match the command *text*. `Bash(curl *)` in deny stops `curl https://x` but not `/usr/bin/curl https://x` or `sh -c 'curl https://x'`; `Bash(git push *)` doesn't stop `git -C . push`. For guarantees about files or network, use the **sandbox**; for custom inspection logic, use a **PreToolUse hook**. To restrict network: deny `curl`/`wget`, allow `WebFetch(domain:...)` for approved hosts, and enforce with the sandbox network allowlist.
:::

### Read and Edit (gitignore-style paths)

`Edit` rules apply to every built-in file-editing tool (Edit, Write, NotebookEdit…). `Read` deny rules are applied best-effort to Read, Grep, Glob, `@file` mentions, and IDE context — and also block Edit/Write on the same path. `Write(path)`, `Grep(path)` and `Glob(path)` rules are accepted but never match; write `Edit(...)` or `Read(...)` instead. A `.claudeignore` file has no effect.

| Pattern | Meaning | Example |
| :- | :- | :- |
| `//path` | Absolute from filesystem root | `Read(//Users/alice/secrets/**)` |
| `~/path` | From home directory | `Read(~/.aws/**)` |
| `/path` | Relative to the **settings source** | `Edit(/src/**/*.ts)` in project settings → `<project>/src/…` |
| `path` or `./path` | Relative to current directory | `Read(*.env)`, `Read(./.env)` |

The trap: **`/Users/alice/file` is not absolute.** A single leading slash anchors at the settings source — the primary working directory for project/local files, but `~/.claude/` for the user file. So `Read(/secrets/**)` in `~/.claude/settings.json` protects `~/.claude/secrets`, not your project. Use `//` or `~/` for user-level rules meant to apply everywhere.

Depth: `*` matches within one path segment, `**` across directories. Bare filenames match at any depth (`Read(.env)` ≡ `Read(**/.env)`). A single-segment directory pattern like `src/**` matches only `<cwd>/src` as an **allow** rule, but any `src` at any depth as a **deny/ask** rule — deny errs towards covering more.

:::pitfall Read deny doesn't cover everything
Read/Edit rules govern Claude's built-in tools and Bash commands Claude Code can analyse (`cat`, `head`, `sed`, redirects). They don't stop `grep -r secret .` from the parent directory or a Python script that opens files itself. For OS-level enforcement, enable the sandbox with `filesystem.denyRead` or `credentials` entries.
:::

### WebFetch

`WebFetch(domain:example.com)` matches that host only; add `WebFetch(domain:*.example.com)` for subdomains at any depth (it does not match the apex). A `*` elsewhere matches only within one label, so `example.*` can't match `example.evil.com`. A bare `WebFetch` rule and `WebFetch(domain:*)` both cover all URLs, but only the `domain:` form also feeds the sandbox network allow/deny lists. Note: WebFetch rules don't restrict Bash — if `curl` is allowed, Claude can still reach any URL.

### MCP tools

- `mcp__github` or `mcp__github__*` — every tool from the `github` server
- `mcp__github__get_issue` — one tool
- `"mcp__*"` in deny — every MCP tool from every server
- Allow globs must keep a literal server segment: `mcp__github__get_*` works; `mcp__*` as an allow is skipped.
- Server names with `.` or spaces become `_`; plugin servers use `mcp__plugin_<plugin>_<server>__*`.
- Don't add a specifier to MCP allow rules (they then match nothing); to block particular arguments, use a deny rule via `--disallowedTools` with parameter matching.

### Agent (subagents) and parameter matching

`Agent(Explore)`, `Agent(Plan)`, `Agent(my-reviewer)` control which subagents Claude may launch; typically used in deny. Deny and ask rules can also match a **top-level scalar input parameter** on built-in tools with `Tool(param:value)`:

```json
{
  "permissions": {
    "ask": ["Agent(model:opus)", "Bash(run_in_background:true)", "Bash(dangerouslyDisableSandbox:true)"],
    "deny": ["Agent(isolation:worktree)"]
  }
}
```

You can't parameter-match a tool's primary content field (`command`, `file_path`, `url`…) — `Bash(command:rm *)` is ignored with a warning because compound commands would bypass it.

## Working directories and `additionalDirectories`

Claude's file tools work freely in the directory you launched from. Extend access with `--add-dir <path>` at startup, `/add-dir` during the session, or persistently:

```json
{ "permissions": { "additionalDirectories": ["../shared-lib/", "~/notes/"] } }
```

Additional directories grant **file access, not configuration**: their `.claude/settings.json`, hooks and `CLAUDE.md` are not loaded (flag-added directories do load skills, commands and subagents). In a project file, `additionalDirectories` waits for workspace trust. To harden the boundary in *every* mode including bypass, set `permissions.blockReadsOutsideWorkingDirectories` and/or `permissions.blockWritesOutsideWorkingDirectories` to `true` — a `true` from any scope is honoured.

## `defaultMode` and unattended runs

`permissions.defaultMode` accepts `default` (alias `manual`), `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`. `auto` and `bypassPermissions` are ignored from project/local files. `--permission-mode` overrides it per session.

For unattended runs where nobody can answer a prompt:

- **`dontAsk` mode** auto-denies anything not pre-approved by rules — an allowlist-only posture, good for CI.
- **`permissions.denyInsteadOfPrompting: true`** (user/managed/`--settings`) works *with* whatever mode you're in: anything that would prompt is denied and the turn continues. Pair with `defaultMode: auto`.
- **`--permission-prompts none`** does the same for a single `-p` run; `--permission-prompt-tool` delegates prompts to an MCP tool. Headless details are in [the headless lesson](lesson:cc-headless).

## Auto mode and its classifier

In auto mode a separate classifier model reviews actions before they run. The decision order is:

1. Your allow/ask/deny rules resolve first (with exceptions: protected-path writes still go to the classifier; content ask rules like `Bash(git push *)` still prompt; no allow rule approves critical-path `rm`).
2. Read-only actions and edits inside the working directory are auto-approved.
3. Everything else goes to the classifier.

By default the classifier trusts only the working directory and the repo's configured remotes. It blocks things like `curl | bash`, sending sensitive data externally, production deploys and migrations, force push, `git reset --hard`, `terraform destroy`, IAM grants, merging un-reviewed PRs, and actions that follow hostile content Claude read. It reads `CLAUDE.md`, so "never force push" steers both Claude and the classifier.

If the classifier blocks **3 times in a row or 20 times in a session**, auto mode pauses and prompting resumes (thresholds aren't configurable). Blocked actions appear in `/permissions` → **Recently blocked**.

Tune it with the `autoMode` block — read only from **user settings, managed settings, or `--settings`**, never from the repo (a cloned repo must not whitelist its own exfiltration target). Entries are prose, not patterns; `"$defaults"` splices the built-in list in place:

```json title="~/.claude/settings.json or managed settings"
{
  "autoMode": {
    "environment": [
      "$defaults",
      "Source control: github.com/acme-corp and all repos under it",
      "Trusted cloud buckets: s3://acme-build-artifacts",
      "Trusted internal domains: *.corp.acme.com"
    ],
    "soft_deny": ["$defaults", "Running database migrations against any shared environment"],
    "hard_deny": ["$defaults", "Deleting any S3 bucket"],
    "allow": ["$defaults", "Publishing preview builds to s3://acme-previews"]
  }
}
```

Inside the classifier: `hard_deny` always blocks; `soft_deny` blocks unless an `allow` exception or **explicit, specific user intent** clears it ("force-push this branch" counts; "clean up the repo" doesn't). Inspect with `claude auto-mode defaults`, `claude auto-mode config`, and `claude auto-mode critique`. Administrators can remove auto mode with `permissions.disableAutoMode: "disable"`. Because a developer's `allow` can override an org `soft_deny`, use **`permissions.deny` in managed settings** for hard organizational blocks — it runs before the classifier.

## The Bash sandbox

The sandbox is OS-enforced isolation around Bash, PowerShell and Monitor commands **and their child processes**: Seatbelt on macOS, bubblewrap + socat on Linux/WSL2 (native Windows runs unsandboxed). It is off by default; enable with `/sandbox` or `sandbox.enabled: true`. Built on the open-source `@anthropic-ai/sandbox-runtime`.

| Access | Default | Change with |
| :- | :- | :- |
| Writes | Working dir, per-user temp dir (`$TMPDIR`), added directories; protected paths stay denied | `filesystem.allowWrite`, `filesystem.denyWrite` |
| Reads | Most of the machine — **including `~/.ssh`, `~/.aws/credentials`** | `filesystem.denyRead`, `filesystem.allowRead`, `credentials` |
| Network | No direct route; all traffic through a local proxy checking hostnames against `allowedDomains` (starts empty) | `network.allowedDomains`, `network.deniedDomains` |
| Env vars | Inherited, including secrets | `credentials.envVars`, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` |

**What runs outside it:** built-in Read/Edit/Write/WebFetch (governed by permission rules instead — `denyRead` doesn't stop the Read tool), hooks, local MCP servers, LSP servers, status line and `apiKeyHelper` commands, mods, and commands you type at the `!` prompt. To put *everything* behind one boundary, run Claude Code itself in a dev container, VM or the sandbox runtime.

### Sandbox modes

- **Auto-allow:** sandboxed commands run without a prompt (the boundary substitutes for the prompt). Still enforced: Bash deny rules, content ask rules like `Bash(git push *)`, critical-path `rm`. Set via `sandbox.autoAllowBashIfSandboxed`.
- **Regular permissions:** sandboxed commands still go through normal prompts.

### The escape hatch and strict mode

When a command fails in the sandbox, Claude may retry it with `dangerouslyDisableSandbox`; that retry runs **unsandboxed** after a prompt titled "Bash command (unsandboxed)" (auto mode: classifier; `dontAsk`: denied; bypass: no prompt). Set `"allowUnsandboxedCommands": false` to remove the hatch. A `false` from user settings, `--settings`, or managed settings beats a project `true`; from managed settings or `--settings` it also makes the sandbox **admin-required**, so repository settings that loosen the sandbox (including `excludedCommands`) are ignored. `failIfUnavailable: true` makes Claude Code refuse to start if the sandbox can't run, instead of silently running unsandboxed.

### `excludedCommands`, filesystem and network

- `excludedCommands: ["docker compose *"]` runs matching calls fully outside the sandbox (no FS limits, no proxy). Same syntax as Bash rules; *every* command in the call must match; matching is textual. Prefer `allowWrite`/`allowedDomains` when a tool just needs one path or host — an excluded interpreter is a full escape.
- Sandbox paths use normal conventions: `/tmp/build` is absolute, `~/.kube` is home, `.` is relative to the settings file's location. (Unlike permission rules' `//` and `/`.) Overlapping read rules: the narrower path wins; a `denyRead` inside a broad `allowRead` holds.
- Protected paths remain write-denied even inside writable directories: `.claude` settings/skills/agents/commands/hooks, `.mcp.json`, shell rc files, `.gitconfig`, `.git/hooks` and `.git/config`, `~/.claude`. Otherwise a sandboxed command could grant itself permissions or plant a hook that runs unsandboxed.
- Network: tools honouring `HTTP(S)_PROXY` (curl, npm, git over HTTPS) work once their host is allowed; tools ignoring proxy vars (plain `ssh`, most DB drivers) and non-TCP traffic can't connect. `WebFetch(domain:…)` allow rules are merged into the allowlist. `strictAllowlist: true` denies unknown hosts instead of prompting; managed `allowManagedDomainsOnly` locks the list.
- `credentials` can `deny` or `mask` credential files and env vars inside the sandbox; masking substitutes real values at the proxy and requires experimental `network.tlsTerminate`.

:::warning Sandbox limitations
The proxy decides from the client-supplied hostname and doesn't inspect TLS by default, so broad entries like `github.com` open exfiltration paths (domain fronting). Allowing `/var/run/docker.sock` via `allowUnixSockets` is effectively host access. `enableWeakerNestedSandbox` (for Docker without privileged namespaces) and `allowNestedUserNamespaces` considerably weaken isolation. Effective sandboxing needs **both** filesystem and network isolation.
:::

## Reducing prompts safely: `/fewer-permission-prompts`

Prompt fatigue leads people to click "yes" blindly or reach for bypass mode. `/fewer-permission-prompts` is a bundled skill that scans your recent transcripts for common **read-only** Bash and MCP calls and adds a prioritised allowlist to the project `.claude/settings.json`. Review the diff before committing — it is a starting point. Other prompt reducers, in order of preference: precise allow rules for your build/test commands, sandbox auto-allow, and auto mode.

## `--dangerously-skip-permissions` and its safeguards

`--dangerously-skip-permissions` ≡ `--permission-mode bypassPermissions`. It skips prompts *and* protected-path checks. `--allow-dangerously-skip-permissions` makes the mode available in the Shift+Tab cycle without starting in it. Safeguards that remain:

- **Deny rules still apply** in every mode, including bypass.
- "Actions no mode auto-approves" still prompt or deny: explicit ask rules, `AskUserQuestion`, MCP tools marked `requiresUserInteraction`, recognised critical-path `rm`/`rmdir` (e.g. `rm -rf ~`), reads/writes outside working dirs when the block keys are on.
- A first-run warning dialog (acceptance stored as `skipDangerousModePermissionPrompt` in user settings); no dialog in `-p`.
- Refuses to run as **root/sudo** on Linux/macOS unless inside a recognised sandbox.
- Cloud sessions ignore `bypassPermissions`/`dontAsk` from settings files.
- Admins disable it with `permissions.disableBypassPermissionsMode: "disable"` (rejects the flag and the subagent `permissionMode: bypassPermissions` frontmatter).

Bypass offers no protection against prompt injection. Use it only in an isolated container/VM without credentials or broad network — and prefer auto mode or sandbox auto-allow for "fewer prompts".

## Complete example: a hardened project configuration

```json title=".claude/settings.json"
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "allow": [
      "Bash(npm run lint)",
      "Bash(npm run test *)",
      "Bash(npm run build)",
      "Bash(git status)",
      "Bash(git diff *)",
      "Bash(git log *)",
      "Bash(git add *)",
      "Bash(git commit *)",
      "Edit(/src/**)",
      "Edit(/tests/**)",
      "WebFetch(domain:docs.python.org)",
      "WebFetch(domain:*.npmjs.com)",
      "mcp__github__get_issue",
      "mcp__github__list_pull_requests"
    ],
    "ask": [
      "Bash(git push *)",
      "Bash(npm publish *)",
      "Bash(dangerouslyDisableSandbox:true)",
      "mcp__github__create_pull_request"
    ],
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Read(./secrets/**)",
      "Read(**/*.pem)",
      "Edit(/.github/workflows/**)",
      "Bash(curl *)",
      "Bash(wget *)",
      "Bash(rm -rf *)",
      "Agent(isolation:worktree)"
    ],
    "additionalDirectories": ["../shared-types/"]
  },
  "sandbox": {
    "enabled": true,
    "autoAllowBashIfSandboxed": true,
    "allowUnsandboxedCommands": false,
    "excludedCommands": ["docker compose *"],
    "filesystem": {
      "allowWrite": ["~/.cache/npm"],
      "denyRead": ["~/.aws", "~/.ssh"]
    },
    "network": {
      "allowedDomains": ["registry.npmjs.org", "*.githubusercontent.com"]
    }
  }
}
```

Read it as layers: allow rules remove routine prompts for build/test/git; ask rules keep a human on irreversible or outward-facing actions; deny rules protect secrets and CI definitions; the sandbox guarantees that whatever Bash runs can't read cloud credentials or reach hosts beyond npm and GitHub content — even if a prompt injection convinces Claude to try. (Because this file is in the repo, a developer with a user-level `allowUnsandboxedCommands: false` keeps strict mode; an admin would set it in managed settings to make the sandbox admin-required.)

:::exam What gets tested
- **Order:** deny > ask > allow; first match wins; specificity doesn't matter. Distractor: "the more specific allow wins".
- **Programmatic vs prompt enforcement:** when compliance must be guaranteed, use deny rules/hooks/sandbox, not `CLAUDE.md` instructions (non-zero failure rate).
- **Path anchors:** `//` absolute, `~/` home, `/` settings-relative, bare relative to cwd.
- **Least privilege:** grant `Bash(npm run test *)` rather than `Bash`; scope MCP allows to specific tools.
- **Sandbox vs rules:** rules match text and can be bypassed by alternate invocations; the sandbox is OS-enforced but only covers shell commands.
- **Bypass mode** belongs in isolated containers; deny rules still apply in it.
:::

:::lab Prove each layer
1. Add `"deny": ["Bash(curl *)"]`, ask Claude to run `curl https://example.com` (blocked), then `/usr/bin/curl https://example.com` (not matched by the rule — observe the prompt).
2. Enable the sandbox with empty `allowedDomains` and repeat: the request now fails at the proxy regardless of spelling.
3. Ask Claude to run `touch ~/sandbox-probe`; confirm `Operation not permitted` (macOS) / `Read-only file system` (Linux). Decline any unsandboxed retry.
4. Put `Read(/secrets/**)` in `~/.claude/settings.json`, create `./secrets/a.txt`, and verify Claude *can* read it; change to `Read(//**/secrets/**)` and retry.
5. Run `claude auto-mode defaults --label 'Git Destructive'` and read the rule text.
:::

:::key
- Evaluation is **deny → ask → allow**, first match wins, across merged scopes; a bare-name deny removes the tool from context.
- Bash rules match command text (with compound splitting and wrapper stripping); they are not a security boundary — the sandbox is.
- Path rules: `//abs`, `~/home`, `/settings-relative`, `relative`; `Write/Grep/Glob(path)` rules never match — use `Edit`/`Read`.
- `autoMode` (classifier config) is read only from user, managed and `--settings`; hard org blocks belong in managed `permissions.deny`.
- The sandbox confines Bash/PowerShell/Monitor and children at the OS level; reads of `~/.ssh` are allowed by default; hooks, MCP servers and file tools run outside it.
- `allowUnsandboxedCommands: false` + `failIfUnavailable: true` = strict, fail-closed sandboxing.
- Bypass mode still honours deny rules and critical-path checks; disable it org-wide with `disableBypassPermissionsMode: "disable"`.
:::

```quiz
[
  {"q": "Settings contain `allow: [\"Bash(git *)\"]` and `deny: [\"Bash(git push *)\"]`. Claude runs `git -C . push origin main`. What happens?", "options": ["Denied, because deny rules are evaluated first", "Allowed without a prompt: the deny rule doesn't match this spelling, and the broad allow rule does", "Prompted, because the rules conflict", "Denied, because compound commands are rejected"], "answer": 1, "explain": "Bash rules match command text. `git -C . push` doesn't start with `git push`, so the deny doesn't match, while `Bash(git *)` does. This is why the docs say a Bash rule isn't a security boundary and why the `*` belongs after the subcommand."},
  {"q": "You put `Read(/secrets/**)` in `~/.claude/settings.json` intending to protect `secrets/` in every project. What does it actually protect?", "options": ["Every `secrets` directory on the machine", "`<project>/secrets/**` in every project", "`~/.claude/secrets/**`", "Nothing; leading slashes are invalid"], "answer": 2, "explain": "A single leading slash anchors at the settings source. For user settings that is `~/.claude/`. Use `//` for absolute paths or `~/` for home-relative, e.g. `Read(//**/secrets/**)`."},
  {"q": "A security team must guarantee that shell commands Claude runs can never read `~/.aws/credentials`, even under prompt injection. Which control is appropriate?", "options": ["A `CLAUDE.md` instruction never to read AWS credentials", "`Read(~/.aws/**)` in permissions.deny alone, which also covers every Bash subprocess", "Sandbox `filesystem.denyRead` for `~/.aws` plus `allowUnsandboxedCommands: false`", "Switch to auto mode so the classifier blocks credential reads"], "answer": 2, "explain": "Instructions are probabilistic; Read deny rules cover built-in tools and recognized commands but not arbitrary subprocesses; the classifier is a judgment call. The OS-enforced sandbox with the escape hatch disabled is the guarantee for shell commands."},
  {"q": "Where can the `autoMode.environment` trusted-infrastructure list be configured so the classifier reads it?", "options": ["Only in `.claude/settings.json` so the team shares it", "User settings, managed settings, or `--settings`/SDK inline settings, not project or local files", "Only in `CLAUDE.md`", "Any settings file"], "answer": 1, "explain": "The classifier ignores `autoMode` in `.claude/settings.json` and `.claude/settings.local.json` because a checked-in repo could otherwise whitelist its own exfiltration targets."},
  {"q": "Which statement about `--dangerously-skip-permissions` is correct?", "options": ["It also disables deny rules", "It equals `--permission-mode bypassPermissions`; deny rules and rm safety checks still apply, and admins can disable it", "It is the recommended way to cut prompts on a developer laptop, because the sandbox is automatically enabled alongside it", "It works as root on Linux"], "answer": 1, "explain": "Bypass skips prompts and protected-path checks but deny rules and the actions no mode auto-approves remain. It refuses to run as root/sudo outside a recognized sandbox and should only be used in isolated environments."},
  {"q": "Sandbox is enabled in auto-allow mode. Which command still triggers a prompt?", "options": ["`npm test` run inside the project's working directory with sandbox on", "`ls -la` in the current working directory, which only reads metadata", "`git push origin main` when `Bash(git push *)` is an ask rule", "`cat README.md` to read a documentation file inside the repository"], "answer": 2, "explain": "Auto-allow skips prompts for sandboxed commands, but content-scoped ask rules like `Bash(git push *)`, Bash deny rules, and critical-path rm checks still apply."}
]
```

```flashcards
[
  {"front": "Permission rule evaluation order", "back": "deny → ask → allow; first match wins; specificity doesn't reorder."},
  {"front": "Effect of a bare `Bash` (or `Bash(*)`) deny rule", "back": "Removes the Bash tool from Claude's context entirely."},
  {"front": "`//path` vs `/path` vs `~/path` in Read/Edit rules", "back": "`//` = filesystem root; `/` = relative to the settings file's anchor (project root, or `~/.claude` for user settings); `~/` = home."},
  {"front": "`Bash(ls *)` vs `Bash(ls*)`", "back": "With the space: matches `ls` and `ls -la`, not `lsof`. Without: also matches `lsof`."},
  {"front": "Rule to allow every tool of MCP server `github`", "back": "`mcp__github__*` (or `mcp__github`)."},
  {"front": "Which tools does the sandbox confine?", "back": "Bash, PowerShell and Monitor commands plus their child processes. Not Read/Edit/WebFetch, hooks, MCP servers, or `!` commands."},
  {"front": "Two settings for strict, fail-closed sandboxing", "back": "`sandbox.allowUnsandboxedCommands: false` (no retry escape) and `sandbox.failIfUnavailable: true` (refuse to start without sandbox)."},
  {"front": "Auto mode fallback thresholds", "back": "3 consecutive or 20 total classifier blocks pause auto mode and resume prompting (not configurable)."},
  {"front": "What does `/fewer-permission-prompts` do?", "back": "Scans recent transcripts for common read-only Bash/MCP calls and adds a prioritized allowlist to project `.claude/settings.json`."},
  {"front": "Org-wide kill switch for bypass mode", "back": "`permissions.disableBypassPermissionsMode: \"disable\"` (typically in managed settings)."}
]
```
