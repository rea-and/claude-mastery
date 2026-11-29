---
id: cc-settings
title: "Settings hierarchy"
minutes: 25
level: intermediate
certs: ["CCDV-F:claude-code", "CCAR-P:governance"]
summary: "Place every Claude Code setting in the right file, predict which value wins when scopes collide, and roll out team and organization configuration that behaves the same on every machine."
---

Claude Code reads its behaviour from up to five JSON layers plus environment variables and CLI flags. Most "Claude ignored my config" bugs are precedence bugs: a key set in the wrong file, a list you expected to override that actually merged, or a value your organization locked. This lesson gives you the model to predict the effective configuration before you start a session, and the patterns teams use to share settings without stepping on each other.

Permission rule syntax and sandboxing are covered in [Permissions and sandboxing](lesson:cc-permissions-sandbox); managed-settings delivery and enterprise policy in [Security model and enterprise deployment](lesson:cc-security-enterprise). Memory files (`CLAUDE.md`) are a separate system, covered in [CLAUDE.md hierarchy and design](lesson:cc-claude-md).

## The four settings files

| Scope | File | Who it affects | Typical contents |
| :- | :- | :- | :- |
| User | `~/.claude/settings.json` | You, in every project on this machine | Theme, default model, personal permission rules, status line |
| Shared project | `.claude/settings.json` | Everyone who works in the repo (commit it) | Team permissions, hooks, enabled plugins, project `env` |
| Project local | `.claude/settings.local.json` | You, in this repo only (kept out of git) | Personal overrides, experiments before sharing |
| Managed | `managed-settings.json`, MDM profile, or server-managed settings | Everyone your organization deploys it to | Security policy, compliance locks |

Details worth knowing precisely:

- **Settings are strict JSON.** A `//` comment or trailing comma is a syntax error; Claude Code reports a *Settings Error* at the next interactive start and offers to fix it, exit, or continue without the file. A single malformed entry (e.g. a bad permission rule) is a *Settings Warning*: that entry is skipped and the rest stays in effect.
- **Add `$schema`.** `"$schema": "https://json.schemastore.org/claude-code-settings.json"` gives autocomplete and validation in VS Code, Cursor and any JSON-schema-aware editor.
- **`settings.local.json` lives at the git repository root**, even when you start in a subdirectory (current behaviour since v2.1.211; exceptions include Windows and repos not owned by your user). When Claude Code first writes it, it adds `**/.claude/settings.local.json` to your *global* git excludes. If you create the file by hand, add it to `.gitignore` yourself.
- **Shared `.claude/settings.json` is read from the session's primary working directory** with no parent-directory fallback. Start Claude Code at the repo root if that is where the file is committed.
- **`~/.claude.json` is not a settings file.** It is Claude Code's own state: account details, user/local-scope MCP servers, per-project trust decisions, and a handful of "global config" keys. You rarely edit it by hand.
- `CLAUDE_CONFIG_DIR` relocates the whole `~/.claude` home (settings, history, plugins).

Claude Code *writes* to two of these files for you: `~/.claude/settings.json` when you save a user preference (theme, `/model` default), and `.claude/settings.local.json` when you answer a permission prompt with "Yes, and don't ask again".

## Precedence: which value wins

```mermaid
flowchart TB
  M["1. Managed settings<br/>server-managed / MDM / managed-settings.json"] --> C["2. Command line<br/>--settings file-or-json"]
  C --> L["3. Project local<br/>.claude/settings.local.json"]
  L --> P["4. Shared project<br/>.claude/settings.json"]
  P --> U["5. User<br/>~/.claude/settings.json"]
  E["Env vars and flags<br/>decided per key, not a level"] -.-> C
```

Highest first:

1. **Managed settings.** Nothing in your files or `--settings` overrides a managed key; a flag such as `--model` can only pick among models the organization allows.
2. **Command line** — JSON passed with `--settings <file-or-json>` for that session only. It overrides the same key in local, project and user files.
3. **Project local** (`.claude/settings.local.json`).
4. **Shared project** (`.claude/settings.json`).
5. **User** (`~/.claude/settings.json`).

Two refinements turn this from a list into an accurate model:

**Lists merge; scalars override.** For array keys such as `permissions.allow`, `permissions.deny`, or `sandbox.filesystem.allowWrite`, Claude Code concatenates the arrays from every scope rather than picking one. So a team's committed `deny` rule cannot be removed by your local file — you can only add. A few model-related keys have their own rules: `fallbackModel` (ordered chain, taken whole from the highest scope), `modelPicker` (taken whole, ignored in project/local), `availableModels` (a managed list is applied as-is), and `modelSettings` (resolved per model together with `effortLevel`).

**Environment variables are not a level.** When a behaviour has both a variable and a key, precedence is defined pair by pair. Examples from the docs:

- `ANTHROPIC_MODEL` exported in your shell beats the `model` key in *any* file; `--model` beats both for one session; but `ANTHROPIC_DEFAULT_MODEL` applies only when no file sets `model`.
- `CLAUDE_CODE_EFFORT_LEVEL` beats `--effort`, which beats the `effortLevel` key.

When in doubt, the key's entry in the settings reference lists its per-session overrides.

:::exam Precedence questions
Expect a scenario like "the team file allows X, a developer's local file denies X — what happens?" For permission rules the answer is driven by **evaluation order (deny > ask > allow) across merged lists**, not by file precedence: a deny anywhere wins. For a scalar key (e.g. `model`, `spinnerTipsEnabled`), file precedence decides: local beats project beats user, managed beats all. The common distractor is "user settings win because they are personal" — user is the *lowest* file scope.
:::

### Security keys that honour the stricter value

For a small set of restrictive keys Claude Code honours a stricter value from a scope that normally could not override managed settings. Examples: `disableClaudeAiConnectors: true` from any scope; `permissions.blockReadsOutsideWorkingDirectories: true` from any scope; `permissions.denyInsteadOfPrompting: true` from user settings or `--settings`; `maxEffortLevel` where the lowest cap wins. The principle: anyone can make their own session *safer*; only administrators can make it *looser*.

### Keys a repository cannot set

A repository is untrusted input, so some keys are ignored from `.claude/settings.json` and `.claude/settings.local.json`:

- `permissions.defaultMode` values `auto` and `bypassPermissions` (set them in user or managed settings, or pass `--permission-mode`).
- `autoMode` (the classifier's trusted-infrastructure config) — read only from user, managed and `--settings`.
- Telemetry exporter variables inside `env` (`CLAUDE_CODE_ENABLE_TELEMETRY`, `OTEL_*_EXPORTER`, `OTEL_EXPORTER_OTLP_*_ENDPOINT/HEADERS`, `OTEL_LOG_*`), except values that turn telemetry *off*. A cloned repo must not be able to ship your prompts to its own collector.
- Variables that relocate Claude Code's files (`CLAUDE_CONFIG_DIR`, `HOME`, `TMPDIR`…) or set sign-in (`CLAUDE_CODE_OAUTH_TOKEN`).
- Keys whose reference scope says `User`, `User or managed`, `Managed` or `Global config`.

### Keys that wait for workspace trust

Some committed keys grant capability, so they apply only after each developer accepts the **workspace trust dialog** for that folder: `permissions.allow`, `permissions.additionalDirectories`, `extraKnownMarketplaces`, and most `env` values. Deny and ask rules apply immediately because they only restrict. Your own untracked `settings.local.json` skips the trust step. Note that `claude -p` and SDK runs never show the trust dialog — the security implications are in [the security lesson](lesson:cc-security-enterprise).

## Changing settings: four ways

**1. `/config`** opens a tabbed dialog (Config, Status…) with a short list of personal options — theme, editor mode, verbose output, output style. Most choices are saved to `~/.claude/settings.json`; output style goes to `.claude/settings.local.json`; global-config options to `~/.claude.json`. You can set one directly: `/config verbose=true`.

**2. Edit the file.** Claude Code watches settings files and hot-reloads most edits — including `permissions`, `hooks`, and `apiKeyHelper` — into the running session. Exceptions read only at startup include `model` and `effortLevel`/`modelSettings` (use `/model` and `/effort` mid-session). A `ConfigChange` hook fires on direct file edits, which is how security teams audit or block mid-session configuration changes ([hooks lesson](lesson:cc-hooks)).

**3. One session only:**

```bash
# Inline JSON (or a path to a JSON file); above user/project/local, below managed
claude --settings '{"model": "opus", "sandbox": {"enabled": true}}'

# Dedicated flags for common keys
claude --model sonnet --effort high --permission-mode plan

# Load only some file scopes (useful in CI or untrusted repos)
claude -p "summarize the diff" --setting-sources user
```

**4. Environment variables**, exported in the shell or placed in the `env` key (next section).

### Confirming what loaded

- `/status` → the **Setting sources** line lists every settings file loaded, and names the managed source if one applies (e.g. `Enterprise managed settings (file)`).
- `claude doctor` lists entries Claude Code rejected and why.
- In a `-p` run there is no dialog; with text output, stderr lists files or entries that were skipped, e.g. `Invalid permission rule "Bash(ls) x" was skipped`. Always check stderr in CI.
- `/permissions` shows every permission rule *and the file it came from* — the fastest way to debug a rule.

## The `env` key

`env` sets environment variables for every session and every subprocess Claude Code starts (Bash commands, hooks, stdio MCP servers):

```json title=".claude/settings.json"
{
  "env": {
    "BASH_DEFAULT_TIMEOUT_MS": "300000",
    "DISABLE_AUTO_COMPACT": "1",
    "NODE_ENV": "development"
  }
}
```

Rules to remember:

- A value in `env` overwrites the same variable exported in your shell; across files, the highest-precedence file wins. Set a variable to `""` to cancel a shell export.
- Values are **plain text** and reach every subprocess. Never put long-lived secrets here; use `apiKeyHelper` for API credentials and `otelHeadersHelper` for rotating OTLP headers.
- Project/local `env` applies after you trust the workspace (or immediately in `-p` mode, which never asks).
- Setting network variables (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`) in `env` rather than your shell ensures background agents get them too.

Commonly used variables (verify the full list in the env-vars reference):

| Variable | Effect |
| :- | :- |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | Credential sent as `X-Api-Key` / `Authorization: Bearer` |
| `ANTHROPIC_BASE_URL` | Route requests to a gateway or proxy |
| `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL` | Model selection and alias pinning |
| `CLAUDE_CODE_EFFORT_LEVEL` | Effort for the session (beats `--effort`) |
| `CLAUDE_CODE_USE_BEDROCK` / `_VERTEX` / `_FOUNDRY` | Select a cloud provider |
| `BASH_DEFAULT_TIMEOUT_MS` | Default Bash tool timeout |
| `DISABLE_TELEMETRY`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | Opt out of operational telemetry / all nonessential traffic |
| `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` | Strip credentials from subprocess environments |
| `CLAUDE_CONFIG_DIR` | Relocate `~/.claude` |

## Model and effort defaults

- **`model`** — alias (`opus`, `sonnet`, `haiku`, `opusplan`…) or full ID such as `claude-opus-5-5`. Per-session override order: `--model` > `ANTHROPIC_MODEL` > `model` key. Running `/model` saves your choice as the user default (press `s` in the picker to switch without saving).
- **`effortLevel`** — `"low"`, `"medium"`, `"high"`, or `"xhigh"`. Since v2.1.251, `/effort` saves a per-model level under `modelSettings` instead of writing `effortLevel`; Opus 5.5 and newer models ignore a user-file `effortLevel` and start at their own default until you save a level for them. In project, local and managed files, `effortLevel` still applies to every model.
- **`maxEffortLevel`** caps effort; the lowest cap from any scope applies.
- **`availableModels`**, **`deniedModels`**, **`enforceAvailableModels`** let administrators restrict the model picker; **`fallbackModel`** names backups when the primary is overloaded.

What each model and effort level is good for is covered in [Models, effort, fast mode and permission modes](lesson:cc-models-modes); here you only need to know *where* to set the default.

## `apiKeyHelper`: dynamic credentials

`apiKeyHelper` is a shell command whose stdout becomes the credential. Claude Code runs it through `/bin/sh` (macOS/Linux) or `cmd` (Windows) and sends the output as **both** `X-Api-Key` and `Authorization: Bearer`. Use it for short-lived tokens from a vault or an internal token service instead of a static key in an env file.

```bash title="~/bin/claude-key.sh"
#!/usr/bin/env bash
# Fetch a short-lived key from Vault; print ONLY the key on stdout.
set -euo pipefail
vault kv get -field=api_key secret/team/claude-code
```

```json title="~/.claude/settings.json"
{
  "apiKeyHelper": "~/bin/claude-key.sh",
  "env": { "CLAUDE_CODE_API_KEY_HELPER_TTL_MS": "900000" }
}
```

Caching behaviour: the value is cached for five minutes by default (or `CLAUDE_CODE_API_KEY_HELPER_TTL_MS`), and re-fetched early when the API returns `401`/`403` or when a cached JWT has expired. A helper declared in project or local settings does not run in an interactive session until you accept workspace trust.

Where it sits in the credential order: cloud-provider credentials (when `CLAUDE_CODE_USE_BEDROCK/VERTEX/FOUNDRY` is set) → `ANTHROPIC_AUTH_TOKEN` → `ANTHROPIC_API_KEY` → **`apiKeyHelper`** → `CLAUDE_CODE_OAUTH_TOKEN` → Anthropic profile/federation credentials → `/login` subscription OAuth. So an exported `ANTHROPIC_API_KEY` silently beats your helper — a classic "why is my helper never called?" bug. Note also that while a helper or gateway credential is active, requests do not consume the developer's claude.ai subscription limits.

:::pitfall Helper prints extra text
The helper's entire stdout is the credential. A stray `echo "fetching key..."` or a CLI that prints a banner corrupts it and produces 401s. Send diagnostics to stderr (`>&2`).
:::

## Other keys you will actually use

| Key | Purpose |
| :- | :- |
| `permissions` | `allow` / `ask` / `deny`, `defaultMode`, `additionalDirectories` ([next lesson](lesson:cc-permissions-sandbox)) |
| `sandbox` | OS-level Bash isolation ([next lesson](lesson:cc-permissions-sandbox)) |
| `hooks` | Lifecycle hooks ([hooks lesson](lesson:cc-hooks)) |
| `enabledPlugins`, `extraKnownMarketplaces` | Plugin rollout ([plugins lesson](lesson:cc-plugins)) |
| `enableAllProjectMcpServers`, `enabledMcpjsonServers`, `disabledMcpjsonServers` | Approve/reject `.mcp.json` servers ([MCP lesson](lesson:cc-mcp)) |
| `statusLine`, `outputStyle`, `theme` | Presentation ([customization lesson](lesson:cc-customization)) |
| `cleanupPeriodDays` | Days to keep local transcripts (default `30`, minimum `1`) |
| `attribution` | Change or hide commit trailers / PR attribution |
| `autoCompactEnabled`, `autoCompactWindow` | Compaction behaviour |
| `companyAnnouncements` | Messages shown at startup |
| `disableAllHooks` | Turn off hooks, custom status line and file-suggestion command at once |
| `plansDirectory` | Where plan mode writes plan files |

## Settings for teams: a worked layout

A pattern that scales: **policy in managed, conventions in project, taste in user, experiments in local.**

```json title=".claude/settings.json (committed)"
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "model": "sonnet",
  "permissions": {
    "allow": [
      "Bash(npm run lint)",
      "Bash(npm run test *)",
      "Bash(git status)",
      "Bash(git diff *)",
      "Bash(git commit *)"
    ],
    "ask": ["Bash(git push *)"],
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Read(./secrets/**)",
      "Bash(curl *)"
    ]
  },
  "env": {
    "BASH_DEFAULT_TIMEOUT_MS": "300000"
  },
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/format.sh" }
        ]
      }
    ]
  },
  "enabledPlugins": {
    "code-review@acme-tools": true
  },
  "extraKnownMarketplaces": {
    "acme-tools": {
      "source": { "source": "github", "repo": "acme/claude-plugins" }
    }
  },
  "cleanupPeriodDays": 14
}
```

```json title=".claude/settings.local.json (yours, untracked)"
{
  "model": "opus",
  "permissions": {
    "allow": ["Bash(docker compose *)"]
  }
}
```

```json title="~/.claude/settings.json (personal, every project)"
{
  "theme": "dark",
  "permissions": {
    "defaultMode": "auto",
    "deny": ["Read(~/.ssh/**)", "Read(~/.aws/**)"]
  },
  "statusLine": { "type": "command", "command": "~/.claude/statusline.sh" }
}
```

Effective result in this repo: model `opus` (local beats project), permission lists merged from all three files (so `curl` is still denied even though nothing local mentions it), default mode `auto` (only honoured because it came from the user file — the same key in the project file would be ignored), and the formatter hook runs for everyone once they trust the folder.

:::tip Settings vs CLAUDE.md
Settings are *enforced by the harness*; `CLAUDE.md` is *read by the model*. "Never read .env" in `CLAUDE.md` is a suggestion that can fail; `Read(./.env)` in `permissions.deny` is a guarantee for the Read tool. Put conventions in memory, put guarantees in settings (and hooks).
:::

## Settings in cloud sessions

A cloud session (claude.ai/code) runs on a fresh clone, so: your user file and `settings.local.json` are **not** read; the committed `.claude/settings.json` **is** read for single-repo sessions; device MDM/file policies do **not** apply — only server-managed settings reach the cloud. To configure a cloud session, commit to the repo or set environment variables on the cloud environment.

:::lab Map your effective configuration
1. In a repo, create `.claude/settings.json` with `"spinnerTipsEnabled": true` and `~/.claude/settings.json` with `false`. Start Claude Code and observe tips (project beats user).
2. Add `"spinnerTipsEnabled": false` to `.claude/settings.local.json`; restart; tips disappear (local beats project).
3. Run `claude --settings '{"spinnerTipsEnabled": true}'` — tips return for that session only.
4. Add `"Bash(ls) x"` to `permissions.allow`, run `claude -p "hi"` and read stderr; then run `claude doctor`.
5. Run `/status` and `/permissions` and identify which file each rule came from.
:::

:::key
- Five layers, highest first: **managed > `--settings` > local > project > user**. Env vars and flags override specific keys pair-by-pair, not as a layer.
- **Arrays merge across scopes**; scalars override. A deny rule anywhere cannot be undone by another file.
- Repositories are untrusted: they cannot set `auto`/`bypassPermissions` default modes, `autoMode`, telemetry exporters, or sign-in variables, and their `allow` rules wait for workspace trust.
- `settings.local.json` is per-developer, lives at the repo root, and is git-excluded automatically when Claude Code creates it.
- `apiKeyHelper` provides rotating credentials; it ranks below `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_API_KEY`, and its stdout must be only the key.
- Verify with `/status` (sources), `/permissions` (rule origins), `claude doctor` (rejected entries), and stderr in `-p` runs.
:::

```quiz
[
  {"q": "A team commits `\"model\": \"sonnet\"` in `.claude/settings.json`. A developer puts `\"model\": \"opus\"` in `~/.claude/settings.json`. No managed settings or env vars exist. Which model does the developer's session in this repo start with?", "options": ["opus, because personal settings always override shared team settings", "sonnet, because shared project settings rank above user settings", "Whichever of the two settings files was modified most recently wins", "Claude Code refuses to start until the model conflict is resolved manually"], "answer": 1, "explain": "File precedence is managed > --settings > local > project > user. User is the lowest file scope. To override the team value for themselves only, the developer should use `.claude/settings.local.json`."},
  {"q": "Project settings allow `Bash(npm run *)`; the developer's user settings deny `Bash(npm run deploy)`. What happens when Claude runs `npm run deploy`?", "options": ["It runs without a prompt because project settings outrank user settings", "It is denied, because permission lists merge and deny is evaluated before allow", "It prompts, because conflicting rules from different scopes fall back to ask", "It runs, because the more specific rule wins regardless of which settings file holds it"], "answer": 1, "explain": "Permission arrays merge across all scopes and are evaluated deny, then ask, then allow; specificity and file precedence don't change that. A deny at any level blocks the call."},
  {"q": "A repository's `.claude/settings.json` sets `permissions.defaultMode` to `bypassPermissions`. What happens when a developer starts an interactive session there?", "options": ["The session starts in bypassPermissions mode after the trust dialog", "Project settings can't set that mode; the session starts in the normal default mode", "Claude Code refuses to start until the unsafe setting is removed from the file", "bypassPermissions applies only to subagents spawned in that repository, not the main session"], "answer": 1, "explain": "`auto` and `bypassPermissions` don't take effect from project or local settings (since v2.1.257 for bypass). They must come from user or managed settings or the `--permission-mode` flag, so a cloned repo cannot silently disable permission checks."},
  {"q": "You configured `apiKeyHelper` but logs show requests use a static key. What is the most likely cause?", "options": ["apiKeyHelper only runs on Bedrock", "`ANTHROPIC_API_KEY` is exported in the shell and ranks above apiKeyHelper in the credential order", "The helper must be in managed settings", "apiKeyHelper only runs once per day"], "answer": 1, "explain": "Credential order is cloud provider > ANTHROPIC_AUTH_TOKEN > ANTHROPIC_API_KEY > apiKeyHelper > CLAUDE_CODE_OAUTH_TOKEN > profiles > /login. An exported API key wins silently."},
  {"q": "Which statement about the `env` settings key is correct?", "options": ["It is the recommended place to store long-lived API keys, since values are encrypted at rest for the team", "A repository's `env` can turn on OpenTelemetry export to its own collector", "Values reach every subprocess and are stored in plain text, so secrets belong in a helper", "`env` values are ignored by hooks and MCP servers"], "answer": 2, "explain": "`env` values are plain text and inherited by Bash, hooks and stdio MCP servers. Telemetry exporter variables are ignored from project/local settings (except off values). Use apiKeyHelper or otelHeadersHelper for credentials."}
]
```

```flashcards
[
  {"front": "Settings precedence, highest first", "back": "Managed > command line (`--settings`) > project local (`.claude/settings.local.json`) > shared project (`.claude/settings.json`) > user (`~/.claude/settings.json`)"},
  {"front": "How do array keys like `permissions.allow` combine across scopes?", "back": "They merge (concatenate) instead of overriding; each scope can only add entries."},
  {"front": "What is `~/.claude.json`?", "back": "Claude Code's own state file: account, user/local MCP servers, per-project trust, global config keys. Not a settings layer."},
  {"front": "Which committed keys wait for the workspace trust dialog?", "back": "`permissions.allow`, `permissions.additionalDirectories`, `extraKnownMarketplaces`, and most `env` values. Deny/ask apply immediately."},
  {"front": "Where must `defaultMode: auto` or `bypassPermissions` be set to take effect?", "back": "User or managed settings (or `--permission-mode`/`--settings`); project and local files are ignored for these values."},
  {"front": "apiKeyHelper output is sent as…", "back": "Both `X-Api-Key` and `Authorization: Bearer`; cached 5 min by default (`CLAUDE_CODE_API_KEY_HELPER_TTL_MS`), refreshed on 401/403."},
  {"front": "Per-session override order for the model", "back": "`--model` > `ANTHROPIC_MODEL` > `model` key; `ANTHROPIC_DEFAULT_MODEL` applies only if nothing sets `model`."},
  {"front": "Three commands to debug configuration", "back": "`/status` (Setting sources), `/permissions` (rule origins), `claude doctor` (rejected entries)."},
  {"front": "Which settings reach a cloud session?", "back": "The committed `.claude/settings.json` (single-repo sessions) and server-managed settings. Not user, local, or device MDM/file policy."}
]
```
