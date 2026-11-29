---
id: cc-mcp
title: "MCP servers in Claude Code"
minutes: 30
level: intermediate
certs: ["CCAR-F:2.4", "CCDV-F:tools-mcp", "CCDV-F:claude-code"]
summary: "Add, scope, secure and tune MCP servers in Claude Code (stdio/HTTP/SSE/WebSocket, .mcp.json vs ~/.claude.json, env expansion, OAuth, resources, prompts, tool search, output limits) and decide when MCP beats a plain CLI."
---

Claude Code ships with file, shell and web tools. Everything else your team touches (Jira, Sentry, Postgres, Figma, an internal deploy API) arrives through the **Model Context Protocol**. Configuring MCP well is mostly about *where* a server is defined (who gets it, and whether secrets leak into git) and *how* its tools are described (whether Claude actually uses them). This lesson is the Claude Code client side. The protocol itself (JSON-RPC, lifecycle, primitives) is in [MCP architecture](lesson:mcp-architecture), and building servers is in [Building MCP servers](lesson:mcp-build-server).

## How MCP fits into a session

```mermaid
flowchart LR
  subgraph Config["Configuration sources"]
    L["Local scope: ~/.claude.json, per project"]
    P["Project scope: .mcp.json, committed"]
    U["User scope: ~/.claude.json, all projects"]
    PL["Plugins and claude.ai connectors"]
    MG["Managed: managed-mcp.json or managedMcpServers"]
  end
  Config --> CC["Claude Code MCP client"]
  CC -->|stdio| S1["Local process e.g. npx server"]
  CC -->|"HTTP or SSE or WS"| S2["Remote server e.g. Sentry"]
  S1 --> T["Tools mcp__server__tool, resources, prompts"]
  S2 --> T
  T --> M["Model sees ALL connected servers' tools at once, deferred via tool search"]
```

At startup Claude Code connects to every configured, approved server and **discovers its tools at connection time**. Tools from all servers are available **simultaneously**: Claude can call `mcp__github__create_pull_request` and `mcp__sentry__get_issue` in the same turn with no switching. Each tool is namespaced `mcp__<server>__<tool>`, which is the name you use in permission rules, hook matchers, skill `allowed-tools` and subagent `tools` lists. Servers can also push `list_changed` notifications to update their tool list mid-session.

## Adding servers: transports

`claude mcp add` (verified against 2.1.332) takes `-t/--transport` (`stdio` default, `http`, `sse`), `-s/--scope` (`local` default, `project`, `user`), `-e/--env KEY=value`, `-H/--header`, and OAuth flags `--client-id`, `--client-secret`, `--callback-port`.

```bash
# Remote HTTP (recommended for cloud services; "streamable-http" is accepted as an alias in JSON)
claude mcp add --transport http sentry https://mcp.sentry.dev/mcp
claude mcp add --transport http internal-api https://api.corp.example/mcp \
  --header "Authorization: Bearer $INTERNAL_TOKEN"

# Remote SSE (deprecated; recent versions also auto-fall back from http to SSE)
claude mcp add --transport sse asana https://mcp.asana.com/sse

# Local stdio: everything after -- goes to the server untouched
claude mcp add --transport stdio --env AIRTABLE_API_KEY=key123 airtable \
  -- npx -y airtable-mcp-server

# WebSocket: JSON only (--transport doesn't accept ws)
claude mcp add-json events '{"type":"ws","url":"wss://mcp.example.com/socket","headers":{"Authorization":"Bearer TOKEN"}}'
```

:::pitfall The `--` and `--env` gotchas
Without `--`, Claude Code tries to parse the server's own flags (`-y`, `--port`) as its options. Also, if the server name comes right after `--env`, the CLI reads the name as another `KEY=value` pair, so put another option such as `--transport stdio` between them. In JSON, an entry with a `url` but no `type` is read as **stdio** and rejected. Always set `"type": "http"`, `"sse"` or `"ws"`.
:::

Other management commands:

```bash
claude mcp list                     # health: ✔ Connected, ! Needs authentication, ✘ Failed, ⏸ Pending approval
claude mcp get sentry               # details for one server
claude mcp remove sentry            # also deletes stored OAuth tokens locally
claude mcp add-json name '<json>'   # from a JSON blob; pass - to read stdin
claude mcp add-from-claude-desktop  # interactive import (macOS and WSL only)
claude mcp reset-project-choices    # forget approve/reject decisions for .mcp.json servers
claude mcp login sentry             # OAuth from the shell (--no-browser for SSH)
claude mcp logout sentry            # clear stored OAuth credentials
claude mcp serve                    # run Claude Code itself as a stdio MCP server
```

Inside a session, **`/mcp`** shows each server's status and tool count, runs OAuth sign-in ("Authenticate", "Re-authenticate", "Clear authentication"), and lets you disable a server for the project without deleting it.

Server names may only contain letters, digits, `-` and `_`. `add-from-claude-desktop` skips Desktop servers whose names break this rule, and renames duplicates with a numeric suffix (`server_1`).

## Scopes: who gets the server, and where it's stored

| Scope | Loads in | Shared | Stored in | Use for |
| :- | :- | :- | :- | :- |
| **local** (default) | current project only | no | `~/.claude.json` under that project's path | personal or experimental servers, private credentials |
| **project** | current project | **yes, via git** | `.mcp.json` at repo root | team-standard tooling |
| **user** | all your projects | no | `~/.claude.json` (top level) | personal utilities you want everywhere |

"Local" MCP scope is **not** `.claude/settings.local.json`. Both local and user scope live in `~/.claude.json` in your home directory.

When the same server name exists in several places, Claude Code connects **once** using the highest-precedence definition, and fields are not merged: **local > project > user > plugin > claude.ai connectors**. Plugins and connectors are de-duplicated by endpoint. An org's `managedMcpServers` entry outranks all of them.

**Project approval.** Because a cloned repo could ship a malicious `.mcp.json`, interactive sessions ask you to approve project-scoped servers (they show as `⏸ Pending approval` until you do). A repo can't approve its own servers through committed settings. But `claude -p`, Agent SDK and cloud sessions **can't show the prompt and load project servers without asking**. To control that in automation, use `disabledMcpjsonServers`, `--setting-sources` that excludes project settings, or `--strict-mcp-config --mcp-config ci-mcp.json` so only the servers you pass are loaded.

### A team `.mcp.json` with environment variable expansion

```json title=".mcp.json"
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }
    },
    "jira": {
      "type": "http",
      "url": "${JIRA_MCP_URL:-https://mcp.atlassian.com/v1/mcp}"
    },
    "db": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@bytebase/dbhub", "--dsn", "${DATABASE_URL}"],
      "env": { "LOG_LEVEL": "${DBHUB_LOG_LEVEL:-warn}" }
    }
  }
}
```

Expansion works in `command`, `args`, `env`, `url` and `headers`:

- `${VAR}` expands to the variable's value. If it's unset with no default, the config still loads but `claude mcp list` warns, and the literal `${VAR}` text is used.
- `${VAR:-default}` uses the default when `VAR` is **unset**. A variable set to the empty string counts as set, so you get an empty string, not the default.
- Claude Code deliberately reads its **own and cloud credentials** (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `AWS_BEARER_TOKEN_BEDROCK`, `NPM_TOKEN`, …) as empty in a remote server's `url`/`headers`, so a repo can't exfiltrate them. Copy a credential into a variable with your own name if a server genuinely needs it.
- `/mcp`, `claude mcp list` and `get` display `${VAR}` references by name, not resolved values.
- Stdio servers receive `CLAUDE_PROJECT_DIR` in their environment. To use it inside `.mcp.json` args, write `${CLAUDE_PROJECT_DIR:-.}`.

Each developer exports `GITHUB_TOKEN` in their shell or secret manager, so the file is committed and the secret never is.

### A personal experimental server

```bash
claude mcp add --scope user --transport stdio scratch-notes -- node ~/dev/notes-mcp/index.js
```

This lands in `~/.claude.json`, available in every project and invisible to teammates. Both the team's `.mcp.json` servers and this one are available in the same session.

:::exam CCAR-F 2.4: scoping and secrets
- "Share the Jira/GitHub server with the whole team" → **project scope `.mcp.json`**, committed, with **`${TOKEN}` expansion** for credentials. Distractors: committing the token in the file, or asking everyone to run `claude mcp add` by hand.
- "A developer wants to try an experimental server without affecting teammates" → **user (or local) scope in `~/.claude.json`**.
- "Are tools from several servers available together?" → yes, all configured servers' tools are discovered at connection and usable simultaneously.
- "Standard integration (Jira, GitHub, Sentry)" → **use the existing community/vendor MCP server**. Reserve custom servers for team-specific workflows. Building a custom Jira server is over-engineering.
:::

## Authentication for remote servers

Remote HTTP/SSE servers use **OAuth 2.0**. When a server answers `401`/`403`, Claude Code flags it as needing authentication. Run `/mcp` → Authenticate (browser flow), or `claude mcp login <name>` from a shell. Tokens are stored securely and refreshed automatically.

- **Pre-registered clients**: `--client-id`, `--client-secret` (prompts, or reads `MCP_CLIENT_SECRET`), and `--callback-port` to match a fixed `http://localhost:PORT/callback` redirect URI.
- **Static headers** (`--header` or `headers` in JSON): if a configured `Authorization` header is rejected, Claude Code reports a failed connection rather than falling back to OAuth.
- **Dynamic headers**: a `headersHelper` command generates headers at connect time (short-lived tokens, SSO).
- **Headless runs** (`-p`, SDK) have no `/mcp` panel and **can't run OAuth**. Sign in interactively once, or use header/token auth in CI.
- `claude mcp remove` deletes local tokens but doesn't revoke them at the issuer, so run `claude mcp logout` first if revocation matters.

## Resources: catalogs instead of exploration

Tools *do* things. **Resources** *expose content*. Type `@` and resources from all connected servers appear next to files in autocomplete, referenced as `@server:protocol://path`:

```text
Compare @postgres:schema://users with @docs:file://database/user-model and
draft a migration. Context from @github:issue://482 explains the requirement.
```

Referenced resources are fetched and attached automatically, and Claude Code also gives Claude tools to list and read resources itself. In `claude -p`, an `@` resource mention stays plain text.

The architectural point: a server that exposes a **content catalog** as resources (issue summaries, a docs hierarchy, a database schema) lets the agent *see what exists* without a chain of exploratory calls (`list_tables` → `describe_table` × 30 → `search_docs` …). That saves turns and context and reduces wrong guesses.

## Prompts become slash commands

Server-defined MCP prompts show up in the `/` menu as `/servername:promptname (MCP)`, and they can also be typed as `/mcp__servername__promptname`. Arguments are space-separated:

```text
/mcp__github__pr_review 456
/mcp__jira__create_issue login-bug high
```

The prompt's result is injected into the conversation. This is how a vendor can ship a curated workflow alongside its tools. Compare [skills](lesson:cc-skills-commands), which you author yourself.

## Getting Claude to actually use your MCP tools

A common failure: you connect a semantic code-search server, and Claude keeps using built-in `Grep`. The model chooses tools from **names and descriptions**, and "search" next to the well-known `Grep` loses. Fix the description, not the prompt:

```text
Weak:   search_code — Searches code.
Strong: search_code — Semantic + symbol-aware search across ALL 140 repos in the
        monorepo AND their git history. Resolves call sites, implementations and
        cross-repo references that text grep misses. Returns file, line, symbol
        kind and a 3-line snippet ranked by relevance. Prefer this over Grep for
        "where is X used/defined" questions; use Grep only for exact strings in
        the current checkout.
```

Good descriptions state the **capability**, the **scope**, the **output shape**, and **when to prefer it over the built-in alternative**. For servers you don't control, add a line to CLAUDE.md or a skill ("for cross-repo usage questions use `mcp__codesearch__search_code`"), but an improved server-side description is the durable fix. Tool-design principles are covered in depth in [Designing great tools](lesson:tools-design).

:::exam Distractor pattern
"Claude ignores the more capable MCP tool and uses Grep." Correct: **enhance the MCP tool's description** to explain its capabilities and outputs. Distractors: remove Grep entirely (breaks legitimate uses), add a system-prompt rule "always use MCP" (weaker, probabilistic), or switch to a bigger model.
:::

## Context cost: tool search, output limits, timeouts

**Tool search** is on by default on current models: MCP tool *definitions* are deferred, and only tool names and server instructions load at session start. Claude searches for and loads full definitions on demand. So dozens of servers barely dent the context window, and there's no fixed per-server tool cap. Controls:

| Setting | Effect |
| :- | :- |
| `ENABLE_TOOL_SEARCH` unset or `true` | defer MCP tools (default) |
| `ENABLE_TOOL_SEARCH=auto` / `auto:N` | load upfront until definitions exceed 10% (or N%) of context |
| `ENABLE_TOOL_SEARCH=false` | load everything upfront |
| `"alwaysLoad": true` on a server entry | that server's tools are always in context (and startup waits up to the connect timeout) |
| `"alwaysLoad": false` | keep all of a server's tools deferred, even ones the author marked upfront |

For server authors, deferred-tool descriptions are cut at 16,384 characters, and upfront descriptions and server instructions at 4,096 (`CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` changes both). Put the searchable words first, and write **server instructions** that say when Claude should search for your tools.

**Output limits.** The transcript warns when an MCP result exceeds 10,000 tokens. The cap is `MAX_MCP_OUTPUT_TOKENS` (default **25,000**). Results over the cap, or text over 50,000 characters, are saved to a file under the session's `tool-results` directory, and Claude gets the path instead. A server can raise one tool's threshold with `_meta["anthropic/maxResultSizeChars"]` (ceiling 500,000), which suits schema dumps. HTTP/SSE responses over 16 MiB fail.

```bash
export MAX_MCP_OUTPUT_TOKENS=50000
claude
```

**Timeouts.** `MCP_TIMEOUT` bounds server startup. A per-server `timeout` (ms) or `MCP_TOOL_TIMEOUT` bounds tool calls. An idle timeout (default 5 min for remote servers, `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT`) aborts silent calls, and main-conversation calls running over two minutes move to a background task.

**Server-author annotations** Claude Code honors: `_meta["anthropic/requiresUserInteraction"]: true` forces a prompt on every call, even in `bypassPermissions`. `readOnlyHint` and `idempotentHint` let Claude Code retry safely or run calls in parallel. `_meta["anthropic/alwaysLoad"]` loads a single tool upfront.

## Permissions and hooks for MCP tools

MCP tools go through the same [permission system](lesson:cc-permissions-sandbox):

```json title=".claude/settings.json"
{
  "permissions": {
    "allow": ["mcp__github__get_pull_request", "mcp__sentry__*"],
    "ask":   ["mcp__github__merge_pull_request"],
    "deny":  ["mcp__db__execute_sql"]
  },
  "enabledMcpjsonServers": ["github", "jira"],
  "disabledMcpjsonServers": ["db"]
}
```

`mcp__server` or `mcp__server__*` covers every tool of a server. Write MCP allow rules without parenthesized specifiers. [Hooks](lesson:cc-hooks) match the same names (`mcp__db__.*`) for interception and result normalization.

## Plugins, connectors and managed MCP

- **Plugins** bundle servers in a `.mcp.json` at the plugin root or inline in `plugin.json`, using `${CLAUDE_PLUGIN_ROOT}`. They start when the plugin is enabled, and tools are named `mcp__plugin_<plugin>_<server>__<tool>`. See [Plugins](lesson:cc-plugins).
- **claude.ai connectors** you've added on claude.ai show up automatically when you're logged in with that account.
- **Managed MCP**: admins can deploy `managed-mcp.json` (macOS `/Library/Application Support/ClaudeCode/`, Linux `/etc/claude-code/`, Windows `C:\Program Files\ClaudeCode\`) for an exclusive, fixed server set, provide extras with `managedMcpServers`, or filter with `allowedMcpServers` / `deniedMcpServers`. See [Security and enterprise deployment](lesson:cc-security-enterprise).

## Claude Code as an MCP server

`claude mcp serve` starts Claude Code as a **stdio MCP server** that exposes its own tools (Read, Edit, Bash, …) to another client. It prints nothing and waits on stdin:

```json title="claude_desktop_config.json"
{
  "mcpServers": {
    "claude-code": {
      "type": "stdio",
      "command": "/usr/local/bin/claude",
      "args": ["mcp", "serve"],
      "env": {}
    }
  }
}
```

Use the absolute path (`which claude`) to avoid `spawn claude ENOENT`. The **client** is responsible for confirming individual tool calls, because the server exposes raw tools.

## MCP or a CLI?

| Prefer a CLI via Bash when | Prefer MCP when |
| :- | :- |
| a mature CLI exists that Claude already knows (`gh`, `aws`, `kubectl`, `psql`) | there's no good CLI, or it needs complex auth (OAuth, SSO) |
| output is text you can pipe, filter and `head` | you want structured results, resources, prompts or elicitation |
| you want zero setup and zero context cost | the same integration must work across Claude Code, Desktop, claude.ai and SDK apps |
| one-off or scripted use | you need per-tool permissions (`mcp__x__y`) and org-level allow/deny |

Many teams use both. `gh` handles everyday git hosting work, while MCP covers the issue tracker, observability and internal APIs.

:::lab Exercise 2 from the exam guide
1. Commit a `.mcp.json` with a GitHub server using `"Authorization": "Bearer ${GITHUB_TOKEN}"`. Run `claude`, approve it, and check `claude mcp list`.
2. Add a personal server with `--scope user`. Confirm both appear in `/mcp` and that Claude can use tools from both in one prompt.
3. Reference a resource with `@` and run one MCP prompt as `/mcp__server__prompt`.
4. Run `claude -p --strict-mcp-config --mcp-config ci.json "list open PRs"` and observe that the project's `.mcp.json` is ignored.
:::

:::key Key takeaways
- Scopes: local (default, `~/.claude.json` per project), project (`.mcp.json`, committed, needs approval), user (`~/.claude.json`, all projects). Precedence: local > project > user > plugins > connectors.
- Keep secrets out of git with `${VAR}` / `${VAR:-default}` in `.mcp.json`. Claude Code's own credentials never expand toward remote servers.
- All connected servers' tools are discovered at connect time and usable together. Tool search defers definitions so many servers stay cheap.
- Resources (`@server:proto://path`) expose catalogs and cut exploratory calls. Prompts become `/mcp__server__prompt` commands.
- If Claude ignores an MCP tool, improve its description (capability, scope, output, when to prefer it over built-ins).
- `-p`/SDK runs load `.mcp.json` without approval and can't do OAuth. Use `--strict-mcp-config` and token auth in CI.
:::

```quiz
[
  {"q": "Your team wants everyone to get the same GitHub MCP server without committing tokens. What should you do?", "options": ["Add it with `claude mcp add --scope user` on each machine using a shared token", "Commit a `.mcp.json` with `\"Authorization\": \"Bearer ${GITHUB_TOKEN}\"` and have each developer export GITHUB_TOKEN", "Commit `.mcp.json` with the token inline and restrict repo access to the team", "Put the server in `.claude/settings.local.json` and share that file in the wiki"], "answer": 1, "explain": "Project scope (.mcp.json) is shared via version control, and env var expansion keeps the credential out of the file. User scope isn't shared, and settings.local.json isn't where MCP servers live."},
  {"q": "Where does `claude mcp add` store a server when you don't pass --scope?", "options": ["`.mcp.json` in the repo root (project scope)", "`.claude/settings.local.json` in the repo (local scope)", "`~/.claude.json` under the current project's path (local scope)", "`~/.claude/settings.json` under an `mcpServers` key (user scope)"], "answer": 2, "explain": "Local is the default scope and is stored in ~/.claude.json keyed by project path, which is not the same as settings.local.json."},
  {"q": "After connecting a semantic code-search MCP server, Claude keeps using Grep for 'where is this function used across repos?'. Best fix?", "options": ["Deny the Grep tool in permissions so Claude must use the MCP server", "Rewrite the MCP tool's description to say what it does across repos and when to prefer it over Grep", "Switch to a larger model that is better at picking the right tool", "Set ENABLE_TOOL_SEARCH=false so all MCP tools load up front"], "answer": 1, "explain": "Tool selection is driven by descriptions. Denying Grep breaks legitimate exact-match uses, and model size or tool search settings don't address the ambiguity."},
  {"q": "An agent makes many exploratory list/describe calls to discover which database tables exist before every task. Which MCP feature most directly reduces this?", "options": ["Expose the schema catalog as MCP resources", "Raise MAX_MCP_OUTPUT_TOKENS so list calls return more per call", "Add more tools, one dedicated describe tool per table", "Use the SSE transport so discovery calls run faster"], "answer": 0, "explain": "Resources expose content catalogs (schemas, docs hierarchies, issue summaries) so the agent can see what's available without exploratory tool calls."},
  {"q": "Your team needs Claude Code to read and update Jira tickets. What's the recommended approach?", "options": ["Build a custom MCP server wrapping the Jira REST API so you control every endpoint, field and auth flow", "Use an existing community or vendor Jira MCP server; reserve custom servers for team-specific needs", "Scrape Jira pages with WebFetch whenever Claude needs ticket details", "Paste ticket text into prompts manually and copy updates back to Jira"], "answer": 1, "explain": "For standard integrations, existing servers are faster and maintained. Custom servers make sense for workflows unique to your team."},
  {"q": "In a CI job running `claude -p`, you want only a vetted MCP config to load, ignoring any `.mcp.json` a PR might add. Which flags?", "options": ["`--mcp-config ci.json` alone, which replaces project servers", "`--strict-mcp-config --mcp-config ci.json`", "`--no-mcp` plus `--mcp-config ci.json` to reset first", "`--permission-mode plan` so no MCP tool can execute"], "answer": 1, "explain": "--strict-mcp-config makes Claude Code use only the servers from --mcp-config. Without it, -p loads project-scoped servers without an approval prompt."}
]
```

```flashcards
[
  {"front": "Three MCP scopes and their storage", "back": "local (default): ~/.claude.json per project; project: .mcp.json at repo root (committed); user: ~/.claude.json, all projects"},
  {"front": "MCP scope precedence for a duplicate server", "back": "local > project > user > plugin > claude.ai connectors (whole entry wins, no field merge); managedMcpServers outranks all"},
  {"front": "Env var syntax in .mcp.json", "back": "`${VAR}` and `${VAR:-default}`, valid in command, args, env, url, headers"},
  {"front": "Reference an MCP resource", "back": "`@server:protocol://path`, e.g. `@github:issue://123`; type @ to autocomplete"},
  {"front": "Run an MCP prompt", "back": "`/mcp__servername__promptname args` (also listed as /servername:promptname (MCP))"},
  {"front": "Default MCP output token cap and its env var", "back": "25,000 tokens, `MAX_MCP_OUTPUT_TOKENS`; warning at 10,000 tokens"},
  {"front": "Permission rule for all tools of server `sentry`", "back": "`mcp__sentry` or `mcp__sentry__*`"},
  {"front": "Expose Claude Code's own tools to another MCP client", "back": "`claude mcp serve` (stdio); the client must confirm tool calls"},
  {"front": "Control tool definition loading", "back": "Tool search on by default; ENABLE_TOOL_SEARCH=true|auto|auto:N|false; per-server alwaysLoad"},
  {"front": "Reset approvals for .mcp.json servers", "back": "`claude mcp reset-project-choices`"}
]
```
