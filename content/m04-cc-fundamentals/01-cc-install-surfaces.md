---
id: cc-install-surfaces
title: "Install, authenticate and pick a surface"
minutes: 20
level: beginner
certs: ["CCDV-F:claude-code", "CCAO-F:products", "CCAR-P:enablement"]
summary: "Install Claude Code the right way for your platform, understand which credential it is actually using, keep it updated, and choose between the CLI, Desktop, IDE and cloud surfaces."
---

Claude Code is one agentic engine (the "harness") exposed through several front ends: a terminal CLI, the Code tab of the Claude Desktop app, VS Code and JetBrains integrations, and cloud sessions at claude.ai/code. Getting the foundation right matters more than it looks: the wrong install method silently stops auto-updating, a stray `ANTHROPIC_API_KEY` in your shell can bill an API organization instead of your subscription, and picking the wrong surface hides features you need. This lesson gets you to a healthy first session and teaches you how to diagnose the setup when something is off.

## System requirements

Per the official setup page, Claude Code needs:

- **OS**: macOS 13.0+, Windows 10 1809+ / Windows Server 2019+, Ubuntu 20.04+, Debian 10+, Alpine Linux 3.19+
- **Hardware**: 4 GB+ RAM, x64 or ARM64
- **Shell**: Bash, Zsh, PowerShell or CMD
- **Network**: an internet connection (inference runs on Anthropic or your cloud provider, never locally)
- **ripgrep** is usually bundled; Git is optional but you will want it for almost every workflow in this course

## Installation methods

| Method | Command | Auto-updates? | Notes |
|---|---|---|---|
| Native installer (recommended), macOS/Linux/WSL | `curl -fsSL https://claude.ai/install.sh \| bash` | Yes, in the background | Launcher at `~/.local/bin/claude`, versions under `~/.local/share/claude/versions/` |
| Native, Windows PowerShell | `irm https://claude.ai/install.ps1 \| iex` | Yes | No admin rights needed |
| Native, Windows CMD | `curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd` | Yes | |
| Homebrew | `brew install --cask claude-code` (stable) or `claude-code@latest` | No (opt in with `CLAUDE_CODE_PACKAGE_MANAGER_AUTO_UPDATE=1`) | Upgrade with `brew upgrade claude-code` |
| WinGet | `winget install Anthropic.ClaudeCode` | No (same opt-in) | `winget upgrade Anthropic.ClaudeCode` |
| apt / dnf / apk | per-distro repository | No | Needs elevated privileges to upgrade |
| npm | `npm install -g @anthropic-ai/claude-code@latest` | Yes, if the global dir is writable | Requires Node.js 22+; never `sudo npm install -g` |

A few details trip people up:

- **The npm package no longer runs on your Node.js.** It downloads a native binary; Node is only the delivery mechanism. Upgrade with `npm install -g @anthropic-ai/claude-code@latest`, not `npm update -g`, which respects the original semver range.
- **Homebrew picks the channel by cask name.** `claude-code` tracks *stable* (roughly a week behind, skipping releases with major regressions); `claude-code@latest` tracks *latest*.
- **Native Windows** uses Git Bash for the Bash tool when Git for Windows is installed, and falls back to a PowerShell tool otherwise. WSL 2 is the only Windows option that supports [sandboxing](lesson:cc-permissions-sandbox).

After installing, open a *new* terminal so your `PATH` picks up the launcher, then verify:

```bash
$ claude --version
2.1.332 (Claude Code)
```

`command not found` almost always means `~/.local/bin` is not on your `PATH` yet.

### Updates, channels and pinning

Native installs check for updates at startup and periodically, install in the background, and apply the new version on next launch. Useful controls:

```bash
claude update            # apply an update now ("Claude Code is up to date (x.y.z)" if current)
claude install stable    # install a channel or a specific version number
claude doctor            # read-only health report, including the last update attempt
```

```json title="~/.claude/settings.json"
{
  "autoUpdatesChannel": "stable",
  "minimumVersion": "2.1.323"
}
```

`autoUpdatesChannel` is `"latest"` by default. Switching to `"stable"` can *downgrade* you unless you also set `minimumVersion`. To stop background checks set `DISABLE_AUTOUPDATER=1` in the `env` block; to block *every* update path (including `claude update`), set `DISABLE_UPDATES`, which is what organizations that ship their own pinned builds use. Organization-wide version floors and ceilings live in [managed settings](lesson:cc-security-enterprise).

:::tip Restart into an update
When the footer says an update installed, `/restart` (alias `/update`) restarts Claude Code and resumes the current session on the new version (native install on macOS/Linux, Pro/Max/Ultra).
:::

## Authentication: which credential is actually in use?

Claude Code requires a **Pro, Max, Ultra, Team, Enterprise or Console** account; the free claude.ai plan does not include it. On first run `claude` opens a browser login (press `c` to copy the URL if the browser does not open). You can also authenticate before your first session:

```bash
claude auth login              # Claude subscription (default)
claude auth login --console    # Anthropic Console, API usage billing
claude auth login --sso        # force SSO
claude auth status             # show what you are signed in with
claude auth logout
```

Inside a session, `/login`, `/logout` and `/status` do the same jobs.

### The precedence order

When several credentials exist, Claude Code picks the first match in this order (from the authentication docs):

```mermaid
flowchart TD
  A["CLAUDE_CODE_USE_BEDROCK / _VERTEX / _FOUNDRY set?"] -->|yes| P[Cloud provider credentials]
  A -->|no| B["ANTHROPIC_AUTH_TOKEN (Bearer, for LLM gateways)"]
  B -->|unset| C["ANTHROPIC_API_KEY (X-Api-Key)"]
  C -->|unset| D[apiKeyHelper script output]
  D -->|unset| E["CLAUDE_CODE_OAUTH_TOKEN (from claude setup-token)"]
  E -->|unset| F[Anthropic profile / federation credentials]
  F -->|unset| G["Subscription OAuth from /login (default)"]
```

Two consequences you must internalize:

1. **An exported API key beats your subscription.** In interactive mode you are asked once whether to use `ANTHROPIC_API_KEY` and the answer is remembered (toggle later via "Use custom API key" in `/config`). In `-p` mode the key is *always* used if present. If your subscription "stopped working" or you see auth errors from a disabled org, run `unset ANTHROPIC_API_KEY` and check `/status`, which marks the credential that is not in use.
2. **CI uses a token, not a browser.** `claude setup-token` runs the browser flow once and prints a one-year OAuth token (it does not save it); export it as `CLAUDE_CODE_OAUTH_TOKEN` in the pipeline. API-key auth via a secret is the other common CI path, covered in [Claude Code in CI/CD](lesson:cc-ci-cd).

Credentials are stored in the macOS Keychain (falling back to `~/.claude/.credentials.json`, mode `0600`, when the Keychain is locked, e.g. over SSH), and in `~/.claude/.credentials.json` on Linux.

### Subscription vs Console vs cloud providers

| Option | Billing | Typical user | Notes |
|---|---|---|---|
| Pro / Max / Ultra | Flat subscription with usage limits | Individual developers | Limits shared with claude.ai; `/usage` shows plan bars |
| Team / Enterprise | Per seat, central admin | Organizations | SSO, server-managed settings; Enterprise adds compliance API |
| Claude Console | Pay per token | API-centric orgs | Roles: **Claude Code** (can only create Claude Code keys) or **Developer**; keyless "Sign in with your Console account" is the recommended route |
| Amazon Bedrock, Google Cloud's Agent Platform (Vertex AI), Microsoft Foundry | Your cloud bill | Enterprises with cloud commitments | Set `CLAUDE_CODE_USE_BEDROCK=1` / `CLAUDE_CODE_USE_VERTEX=1` / `CLAUDE_CODE_USE_FOUNDRY=1`; `/setup-bedrock` and `/setup-vertex` wizards |

Provider setup, gateways and `forceLoginMethod` / `forceLoginOrgUUID` policies are enterprise topics covered in [Security model and enterprise deployment](lesson:cc-security-enterprise).

:::tip Two accounts on one machine
Each `CLAUDE_CONFIG_DIR` has its own settings, history and login. `alias claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'` keeps a work account separate from your personal one.
:::

## Diagnosing a broken setup

There are two "doctor" tools and they are not the same:

| Tool | Where | What it does |
|---|---|---|
| `claude doctor` | Your shell | Read-only diagnostics without starting a session: install health, launcher, auto-update status, settings-file validation errors, warnings with suggested fixes |
| `/doctor` (alias `/checkup`) | Inside a session | A bundled skill that diagnoses installation, settings, extensions and `CLAUDE.md` problems and *proposes fixes Claude applies after you confirm*; `/doctor prompt-audit` audits your instruction files |

A realistic check:

```text
$ claude doctor
Claude Code diagnostics
  Version:            2.1.332 (native)
  Launcher:           ~/.local/bin/claude -> ~/.local/share/claude/versions/2.1.332
  Auto-updates:       enabled (channel: latest)
  Last update attempt: succeeded
  Settings files:     ~/.claude/settings.json ok, .claude/settings.json ok
  Warnings:           none
```

(Exact output varies by version; the fields above are the ones the docs describe.) Other escape hatches: `claude --debug` (optionally `--debug=hooks,mcp`) writes a debug log, `--safe-mode` starts with every customization disabled to bisect a broken config, and `/status` shows version, model, account and connectivity.

## Choosing a surface

All surfaces run the same agentic loop, tools and configuration; local surfaces share your settings, `CLAUDE.md` and MCP servers. What changes is where code executes and how you review it.

| Surface | Best for | Notable traits |
|---|---|---|
| **CLI** (`claude`) | Terminal-native work, scripting, remote servers | Most complete feature set; the only home of `-p` scripting and the base of the Agent SDK; third-party providers |
| **Desktop app**, Code tab | Visual diff review, many parallel sessions, app preview | Git-isolated parallel sessions, drag-and-drop panes, computer use on Pro/Max/Ultra; `/desktop` moves a CLI session there |
| **VS Code extension** (also Cursor, Open VSX forks) | Staying in the editor | Native panel with inline diffs, plan review, `@`-mentions with line ranges; bundles its own CLI, so install the standalone CLI too if you want `claude` in the integrated terminal |
| **JetBrains plugin** | IntelliJ, PyCharm, WebStorm, GoLand... | Runs the real `claude` in the IDE terminal (does *not* bundle it), opens diffs in the IDE viewer, shares selection; `Cmd+Esc` / `Ctrl+Esc` quick launch |
| **Cloud sessions** (claude.ai/code, mobile Code tab, `claude --cloud`) | Long tasks that should survive your laptop closing | Anthropic-managed VM (or self-hosted environment); GitHub connection required to clone/push; `/teleport` pulls a cloud session into your terminal |
| **Remote Control** (`/remote-control`, `claude --remote-control`) | Steering a *local* session from phone or browser | Execution and files stay on your machine |

```mermaid
flowchart LR
  subgraph Local["Runs on your machine"]
    CLI[CLI] --- IDE[VS Code / JetBrains]
    IDE --- DESK[Desktop Code tab]
  end
  subgraph Cloud["Runs on a cloud VM"]
    WEB["claude.ai/code"] --- MOB[Mobile Code tab]
  end
  CLI -- "claude --cloud" --> WEB
  WEB -- "/teleport" --> CLI
  CLI -- "/remote-control" --> MOB
  CLI -- "/desktop" --> DESK
```

A sensible default for a senior developer: CLI in a terminal multiplexer or IDE terminal for day-to-day work, the VS Code/JetBrains integration for diff review, Desktop when you run many sessions in parallel, and cloud sessions for "go do this while I'm away" tasks.

## Your first session

```bash
cd ~/code/payments-service
claude                                   # interactive
claude "why does make test fail on CI?"  # interactive with an initial prompt
claude -p "summarize the README"         # one-shot, prints and exits (see Headless lesson)
claude -c                                # continue the latest conversation in this directory
claude -r                                # pick a past conversation to resume
```

On first launch in a directory you get the **workspace trust** dialog; until you accept it, project-level hooks and `allow` rules from a checked-in `.claude/settings.json` do not run. Note that `-p` skips the trust dialog entirely, so only run headless mode in directories you trust.

With Claude Code v2.1.283+, new interactive terminal and VS Code sessions start in **auto mode** (a classifier approves routine actions) on Opus 5.5 at medium effort on most plans. You will learn to change both in [Models, effort, fast mode and permission modes](lesson:cc-models-modes). A good first prompt in a new repo is exploratory, not a change: "give me an overview of this codebase and how to run its tests". Then run `/init` to bootstrap a `CLAUDE.md` ([CLAUDE.md hierarchy and design](lesson:cc-claude-md)).

:::pitfall The silent billing switch
A developer exports `ANTHROPIC_API_KEY` for a side project in `~/.zshrc`, then wonders why their Max plan usage is flat while a Console org racks up charges. Precedence put the API key ahead of the subscription. Fix: scope API keys to the project (direnv) or unset them, and confirm with `/status`.
:::

:::exam
Certification items rarely test install commands, but they do test **credential precedence** and **CI authentication**: an API key environment variable outranks subscription OAuth; headless CI needs `-p` plus a non-interactive credential (`CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`, or `ANTHROPIC_API_KEY`). A common distractor is "log in with the browser on the CI runner". Also know that `claude doctor` (shell, read-only) differs from `/doctor` (in-session, proposes fixes).
:::

:::key
- Prefer the native installer: it auto-updates; Homebrew, WinGet and Linux package managers do not by default.
- `autoUpdatesChannel` (`latest`/`stable`) plus `minimumVersion` controls update cadence; `DISABLE_UPDATES` blocks all update paths.
- Credential precedence: cloud provider flags > `ANTHROPIC_AUTH_TOKEN` > `ANTHROPIC_API_KEY` > `apiKeyHelper` > `CLAUDE_CODE_OAUTH_TOKEN` > profiles > `/login` subscription.
- `claude doctor` is a read-only shell report; `/doctor` is an in-session checkup that can fix things.
- Every surface runs the same engine; the CLI is the most complete and the only one for scripting.
- JetBrains runs your installed CLI; the VS Code extension bundles its own.
:::

```quiz
[
  {"q":"A developer on a Max plan sees API charges on a Console organization after running Claude Code locally. What is the most likely cause?","options":["Max plans bill all overage usage to a linked Console organization","ANTHROPIC_API_KEY is exported and outranks the subscription","The native installer configures Console billing by default","Auto mode sends its classifier calls to the Console org"],"answer":1,"explain":"Per the documented precedence, ANTHROPIC_API_KEY ranks above subscription OAuth from /login. Once approved interactively (and always in -p mode) it is used. Unset it and check /status."},
  {"q":"Which installation method keeps Claude Code updated in the background without extra configuration?","options":["Homebrew cask claude-code@latest","The native install.sh installer","WinGet package Anthropic.ClaudeCode","The apt package from Anthropic's repo"],"answer":1,"explain":"Native installs auto-update. Homebrew and WinGet need CLAUDE_CODE_PACKAGE_MANAGER_AUTO_UPDATE=1 to opt in; apt/dnf/apk always require manual upgrades."},
  {"q":"You need Claude Code to authenticate in a CI job where no browser exists, using a Pro subscription. What do you do?","options":["Run claude auth login --sso on the CI runner itself","Store a claude setup-token token as CLAUDE_CODE_OAUTH_TOKEN","Copy ~/.claude/settings.json into the runner image","Set forceLoginMethod to claudeai in project settings"],"answer":1,"explain":"claude setup-token prints a one-year OAuth token without saving it; exporting it as CLAUDE_CODE_OAUTH_TOKEN authenticates non-interactive runs."},
  {"q":"What is the difference between `claude doctor` and `/doctor`?","options":["They are two aliases that print the same diagnostic report","The shell one is read-only; the slash one can apply fixes","/doctor only checks MCP servers and plugin health","claude doctor needs a running session to attach to"],"answer":1,"explain":"The CLI subcommand prints diagnostics without starting a session; the slash command is a bundled skill that proposes fixes Claude applies after you confirm, and can run a prompt-audit."},
  {"q":"Your team uses IntelliJ. Which statement about the JetBrains integration is true?","options":["It bundles its own private copy of the CLI","It runs your installed claude in the IDE terminal","It only connects to remote cloud sessions hosted at claude.ai","It disables plan mode and permission prompts"],"answer":1,"explain":"The JetBrains plugin does not bundle the CLI; it launches your installed claude in the integrated terminal and opens diffs in the IDE viewer. The VS Code extension, by contrast, bundles its own CLI."}
]
```

```flashcards
[
  {"front": "Recommended install command (macOS/Linux/WSL)", "back": "`curl -fsSL https://claude.ai/install.sh | bash` (native, auto-updating)"},
  {"front": "Homebrew casks and channels", "back": "`claude-code` = stable channel; `claude-code@latest` = latest channel. Neither auto-updates by default."},
  {"front": "Setting that switches update channel", "back": "`autoUpdatesChannel`: `\"latest\"` (default) or `\"stable\"`; pair with `minimumVersion` to avoid a downgrade"},
  {"front": "DISABLE_AUTOUPDATER vs DISABLE_UPDATES", "back": "DISABLE_AUTOUPDATER stops background checks only; DISABLE_UPDATES blocks every update path including `claude update`"},
  {"front": "Top of the credential precedence list", "back": "Cloud provider flags (CLAUDE_CODE_USE_BEDROCK/VERTEX/FOUNDRY), then ANTHROPIC_AUTH_TOKEN, then ANTHROPIC_API_KEY"},
  {"front": "How to get a CI token from a subscription", "back": "`claude setup-token` prints a one-year OAuth token; set it as `CLAUDE_CODE_OAUTH_TOKEN`"},
  {"front": "Command to log in with Console billing from the shell", "back": "`claude auth login --console`"},
  {"front": "Plans that include Claude Code", "back": "Pro, Max, Ultra, Team, Enterprise, or a Console account (not Free)"},
  {"front": "Keep two accounts signed in at once", "back": "Use separate `CLAUDE_CONFIG_DIR` directories, e.g. an alias `CLAUDE_CONFIG_DIR=~/.claude-work claude`"}
]
```
