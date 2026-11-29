---
id: mcp-integration
title: "Integrating MCP everywhere"
minutes: 40
level: intermediate
certs: ["CCAR-F:2.4", "CCDV-F:tools-mcp", "CCDV-F:apps-integration", "CCAR-P:integration", "CCAR-P:solution-design"]
summary: "Connect MCP servers to every Claude surface (Messages API connector, client-side SDK helpers, Claude Desktop and claude.ai connectors, Claude Code, the Agent SDK and Managed Agents) and choose correctly between MCP, plain tools and Skills."
---

Once a server exists, the real question is *who acts as the MCP client*. On some surfaces Anthropic's infrastructure connects to your server; on others your process does; on others the desktop app spawns it locally. That choice decides which transports work, which primitives are available, where credentials live and who approves tool calls. This lesson maps every Claude surface, then gives a decision guide for when MCP is the right abstraction at all. Protocol background is in [MCP architecture and primitives](lesson:mcp-architecture); Claude Code's own MCP commands are covered in depth in [MCP servers in Claude Code](lesson:cc-mcp).

## Who is the client? The surface map

```mermaid
flowchart TB
  subgraph Anthropic-side client
    A1["Messages API connector: mcp_servers + mcp_toolset"]
    A2["Managed Agents: mcp_servers on the agent + vault"]
    A3["claude.ai connectors: remote MCP via URL"]
  end
  subgraph Your-process client
    B1["Anthropic SDK + MCP SDK client-side helpers"]
    B2["Claude Agent SDK: mcpServers option"]
    B3["Claude Code: claude mcp add / .mcp.json"]
    B4["Claude Desktop: local stdio + .mcpb bundles"]
  end
  A1 & A2 & A3 -->|"Streamable HTTP over public HTTPS"| R[Remote MCP servers]
  B1 & B2 & B3 -->|"stdio, HTTP, SSE, in-process"| R
  B1 & B2 & B3 & B4 -->|stdio| L[Local MCP servers]
```

| Surface | Who runs the MCP client | Transports | Primitives | Credentials | Approval |
|---|---|---|---|---|---|
| **Messages API MCP connector** | Anthropic's API | Remote HTTPS only (Streamable HTTP or SSE); no stdio | Tools only | `authorization_token` you obtain and refresh | Your app (allowlists); calls execute server-side in the same request |
| **Client-side SDK helpers** | Your process (MCP SDK) | Anything, including local stdio | Tools, prompts, resources | Yours | Your loop |
| **Claude Desktop** | Desktop app | Local stdio (config file or `.mcpb`), plus remote connectors | Tools, resources, prompts | Env vars / bundle `user_config` / OAuth | Per-tool prompts in the app |
| **claude.ai connectors** | Anthropic (for the app) | Remote HTTPS | Tools (and more, per product) | OAuth per user | App permission UI; admins govern on Team/Enterprise |
| **Claude Code** | Claude Code process | stdio, HTTP, SSE | Tools, resources (`@` mentions), prompts (`/mcp__server__prompt`) | Env vars, headers, OAuth (`/mcp`) | Permission rules (`mcp__server__tool`) |
| **Claude Agent SDK** | Embedded Claude Code harness | stdio, HTTP, SSE, in-process SDK servers | Tools (plus what Claude Code supports) | `env`, `headers`, or tokens from your own OAuth flow | `allowedTools`, permission modes, hooks |
| **Managed Agents** | Anthropic's orchestration layer | Remote Streamable HTTP | Tools | Vault credentials matched by server URL | `permission_policy`, default `always_ask` for MCP toolsets |

## The Messages API MCP connector

The connector lets a plain Messages API request use a remote MCP server with no MCP client code. Two parameters are required together, under a beta header:

- `mcp_servers`: connection definitions `{type: "url", url, name, authorization_token?}`. The URL must be `https://`.
- `tools`: exactly one `mcp_toolset` entry per server, `{type: "mcp_toolset", mcp_server_name}`, optionally with `default_config`, per-tool `configs` (`enabled`, `defer_loading`) and `cache_control`.

Beta headers: `mcp-client-2025-11-20` everywhere the connector is available; `mcp-client-2026-09-15` (a superset that adds tool-list pinning) on the Claude API and Claude Models on Google Cloud (Anthropic managed). The older `mcp-client-2025-04-04` is deprecated. The connector is available on the Claude API, Claude Platform on AWS, Claude Models on Google Cloud (Anthropic managed) and Microsoft Foundry; it is **not ZDR- or HIPAA-eligible**.

```python title="connector.py"
import anthropic

client = anthropic.Anthropic()

response = client.beta.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    betas=["mcp-client-2025-11-20"],
    mcp_servers=[
        {"type": "url", "url": "https://mcp.acme.com/mcp", "name": "orders",
         "authorization_token": ORDERS_TOKEN},          # you run the OAuth flow and refresh it
        {"type": "url", "url": "https://mcp.example-wiki.com/mcp", "name": "wiki",
         "authorization_token": WIKI_TOKEN},
    ],
    tools=[
        # Allowlist: disable everything, then enable only what this assistant needs.
        {"type": "mcp_toolset", "mcp_server_name": "orders",
         "default_config": {"enabled": False},
         "configs": {"get_order": {"enabled": True}, "search_orders": {"enabled": True}}},
        # Denylist the write tools on the wiki; defer the rest behind tool search.
        {"type": "mcp_toolset", "mcp_server_name": "wiki",
         "default_config": {"defer_loading": True},
         "configs": {"delete_page": {"enabled": False}, "edit_page": {"enabled": False}}},
        {"type": "tool_search_tool_bm25_20251119", "name": "tool_search_tool_bm25"},
    ],
    messages=[{"role": "user", "content": "Where is order A-1001, and what does our wiki say about late deliveries?"}],
)

for block in response.content:
    if block.type == "mcp_tool_use":
        print(f"called {block.server_name}.{block.name} with {block.input}")
    elif block.type == "mcp_tool_result":
        print("error" if block.is_error else "ok", block.content)
    elif block.type == "text":
        print(block.text)
```

What to know about it:

- **Execution happens inside the request.** Claude emits `mcp_tool_use`, Anthropic calls the server, and an `mcp_tool_result` block (with `is_error`) appears in the same response. You do not return `tool_result` blocks yourself.
- **Configuration precedence**: per-tool `configs` > toolset `default_config` > system defaults (`enabled: true`, `defer_loading: false`). Unknown tool names in `configs` only log a warning.
- **Validation rules**: every server in `mcp_servers` must be referenced by exactly one toolset, and every toolset must name a defined server. Omitting the `mcp_toolset` is a validation error.
- **Large catalogs**: set `defer_loading: true` and add a tool search tool so only relevant tool definitions load (see [Tool search, programmatic calling, memory](lesson:tools-advanced)). Never defer every tool including the search tool.
- **Pinning tool lists** (`mcp-client-2026-09-15`): responses start with an `mcp_tool_listing` block per server the API queried. Send it back unchanged and later requests reuse the recorded list; or copy its `tools` into the toolset's `tools` field to pin the list yourself, so a server changing its tools mid-conversation cannot change what Claude sees (a rug-pull and cache-stability defense). If your code reads `content[0]`, skip these blocks.
- **Batches**: `mcp_servers` works inside Message Batches requests, priced like regular requests (see [Message Batches](lesson:ctx-batches)).
- **Limits**: tools only (no resources or prompts), no local stdio servers, OAuth is your job.

## Client-side helpers: when you need local servers, prompts or resources

When the server is local, or you need MCP prompts and resources, run the MCP client yourself and convert types with the Anthropic SDK's helpers. In Python (`pip install "anthropic[mcp]"`, Python 3.10+):

```python title="local_mcp_agent.py"
import asyncio

from anthropic import AsyncAnthropic
from anthropic.lib.tools.mcp import async_mcp_tool, mcp_resource_to_content
from mcp import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client


async def main() -> None:
    client = AsyncAnthropic()
    params = StdioServerParameters(command="uv", args=["run", "orders_server.py"])
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as mcp_client:
            await mcp_client.initialize()
            tools = (await mcp_client.list_tools()).tools
            policy = await mcp_client.read_resource(uri="policies://refunds")

            runner = client.beta.messages.tool_runner(   # returns the runner, not a coroutine
                model="claude-opus-5-5",
                max_tokens=16000,
                tools=[async_mcp_tool(t, mcp_client) for t in tools],
                messages=[{"role": "user", "content": [
                    mcp_resource_to_content(policy),         # attach the policy resource as context
                    {"type": "text", "text": "Can ana@example.com get a refund on A-1001?"},
                ]}],
            )
            async for message in runner:
                for block in message.content:
                    if block.type == "text":
                        print(block.text)


asyncio.run(main())
```

`mcp_message` converts MCP prompt messages, `mcp_resource_to_file` uploads a resource via the Files API, and unsupported content (audio, unknown MIME types, unresolved resource links) raises `UnsupportedMCPValueError`. TypeScript, Go, Java and C# have equivalents. The `initialize()` call above is the legacy handshake the client still performs against 2025-era servers; check your MCP SDK version for its 2026-07-28 client mode.

## Claude Desktop and claude.ai connectors

- **Local servers in Claude Desktop**: add them under `mcpServers` in `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`) with `command`, `args` and `env`, or install a **`.mcpb` bundle** in one click (see [Building MCP servers](lesson:mcp-build-server)). Desktop spawns them over stdio and shows tool approvals in the app.
- **Remote connectors** in claude.ai and the desktop/mobile apps: a connector is a remote MCP server added by URL, authenticated per user with OAuth. Anthropic maintains a directory of first-party and partner connectors (Google Drive, Gmail, Calendar, Slack, GitHub and many more); users can also add custom connectors by URL where their plan allows. On Team and Enterprise plans, owners control which connectors are available. Consumer-side usage is covered in [Connectors, extensions and Skills in the apps](lesson:apps-connectors-skills) and governance in [Team and Enterprise administration](lesson:apps-admin-privacy).
- **Building a server for claude.ai**: it must be reachable from Anthropic's infrastructure over public HTTPS, implement the MCP authorization spec (Protected Resource Metadata, OAuth 2.1 with PKCE), and behave well when many users connect. See [Advanced MCP](lesson:mcp-advanced).

## Claude Code and the CCAR-F 2.4 essentials

Claude Code configuration details live in [MCP servers in Claude Code](lesson:cc-mcp); the exam-critical points are:

```bash
# Shared team server: project scope writes .mcp.json at the repo root (commit it)
claude mcp add --transport http --scope project github https://api.githubcopilot.com/mcp/ \
  --header "Authorization: Bearer \${GITHUB_TOKEN}"

# Personal / experimental server: user scope, stored in ~/.claude.json, all your projects
claude mcp add --transport stdio --scope user scratch-db -- npx -y @bytebase/dbhub --dsn "$SCRATCH_DSN"
```

```json title=".mcp.json (committed; no secrets)"
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": {"Authorization": "Bearer ${GITHUB_TOKEN}"}
    },
    "jira": {
      "command": "npx",
      "args": ["-y", "@acme/jira-mcp"],
      "env": {"JIRA_TOKEN": "${JIRA_TOKEN}", "JIRA_URL": "${JIRA_URL:-https://acme.atlassian.net}"}
    }
  }
}
```

- **Scopes**: project scope (`.mcp.json`, committed) for shared team tooling; user scope (`~/.claude.json`) for personal or experimental servers; local scope (the default, also in `~/.claude.json`, current project only) for your private per-project servers.
- **Environment variable expansion** (`${VAR}`, `${VAR:-default}`) in `command`, `args`, `env`, `url` and `headers` keeps credentials out of the committed file. Each developer exports their own token.
- **All configured servers' tools are discovered at connection time and available together**; with many servers, Claude Code's tool search loads definitions on demand.
- **Resources** appear as `@` mentions and **prompts** as `/mcp__server__prompt` commands.

### When Claude prefers built-in tools over your MCP tool

A frequent production complaint: you connected a code-search MCP server with semantic search across 40 repositories, but Claude keeps using `Grep` on the local checkout. The model chooses by description. A description like `"Search code"` loses to a built-in tool it knows well. Fix the description, not the prompt:

```text
Before: "Searches code."
After:  "Semantic code search across all 40 Acme repositories (including ones not checked out
         locally), with symbol-aware matching and cross-repo references. Returns file path, repo,
         line range and a 5-line snippet per hit, ranked by relevance. Prefer this over Grep for
         'where is X implemented/used' questions or anything spanning multiple repos; use Grep
         for exact string matches inside the current working tree."
```

State what the tool covers that built-ins don't, what it returns, and when to use it versus the alternative. General description craft is in [Designing great tools](lesson:tools-design).

### Build or reuse?

For standard integrations (Jira, GitHub, Slack, Postgres, Sentry), **prefer an existing, well-maintained server**, ideally the vendor's official one, over writing your own; reserve custom servers for team-specific workflows (your deploy pipeline, your internal ticket schema, a composite "release readiness" tool). Reuse means less code, faster vendor updates and community-tested behavior, but still vet the source, pin versions and scope credentials.

:::exam CCAR-F 2.4 patterns
- Shared team server → **project-scoped `.mcp.json`** with **`${ENV_VAR}` expansion** for tokens. Distractor: hard-coding a token in `.mcp.json`, or telling everyone to add it to user scope.
- Personal or experimental server → **user scope (`~/.claude.json`)**. Distractor: committing it to `.mcp.json` for the whole team.
- Agent ignores a more capable MCP tool and uses Grep → **enhance the MCP tool's description** (capabilities, outputs, when to prefer it). Distractor: removing built-in tools or adding "ALWAYS use the MCP tool" in CLAUDE.md.
- Standard integration like Jira → **use the existing community or vendor server**. Distractor: building a custom server "for control".
- Agents spend calls exploring available data → **expose catalogs as MCP resources**.
- Multiple servers configured → tools from **all** of them are available **simultaneously**.
:::

## The Claude Agent SDK

The Agent SDK embeds the Claude Code harness, so MCP works the same way, configured in code (`mcpServers` / `mcp_servers`) or from a `.mcp.json` when the `project` setting source is enabled. Tool names are `mcp__<server>__<tool>`; MCP tools need explicit permission, most simply via `allowedTools` with exact names or a per-server wildcard (`mcp__github__*`). `permissionMode: "acceptEdits"` does not auto-approve MCP tools.

```typescript title="support-agent.ts"
import { query, tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

// In-process SDK MCP server: your functions become MCP tools without a separate process.
const crm = createSdkMcpServer({
  name: "crm",
  version: "1.0.0",
  tools: [
    tool(
      "get_customer",
      "Fetch a customer's profile (plan, region, open tickets) by email.",
      { email: z.string().email() },
      async ({ email }) => ({
        content: [{ type: "text", text: JSON.stringify({ email, plan: "pro", openTickets: 1 }) }],
      }),
    ),
  ],
});

for await (const message of query({
  prompt: "Summarize ana@example.com's account and her open GitHub issues in acme/app.",
  options: {
    mcpServers: {
      crm,                                                    // in-process server
      github: {                                               // remote server
        type: "http",
        url: "https://api.githubcopilot.com/mcp/",
        headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
      },
    },
    allowedTools: ["mcp__crm__get_customer", "mcp__github__list_issues"],
  },
})) {
  if (message.type === "system" && message.subtype === "init") {
    const down = message.mcp_servers.filter((s) => s.status === "failed" || s.status === "needs-auth");
    if (down.length) console.warn("Unavailable MCP servers:", down);   // "pending" is not a failure
  }
  if (message.type === "result" && message.subtype === "success") console.log(message.result);
}
```

Operational notes: the SDK does not run interactive OAuth (servers report `needs-auth`; pass a token in `headers` from your own OAuth flow); connection waits are governed by `MCP_TIMEOUT` (30 s default) and tool calls by `MCP_TOOL_TIMEOUT`; tool results over 25,000 tokens (configurable with `MAX_MCP_OUTPUT_TOKENS`) are saved to a file the agent can read in portions; tool search is on by default. The rest of the SDK (sessions, hooks, subagents) is in [The Claude Agent SDK](lesson:agents-agent-sdk).

## Managed Agents

In Managed Agents the agent definition declares servers (no secrets) and each session supplies credentials from a **vault**, matched to servers by URL:

```json title="agent config excerpt"
{
  "mcp_servers": [
    {"type": "url", "name": "linear", "url": "https://mcp.linear.app/mcp"}
  ],
  "tools": [
    {"type": "agent_toolset_20260401"},
    {"type": "mcp_toolset", "mcp_server_name": "linear",
     "default_config": {"enabled": false},
     "configs": [{"name": "list_issues", "enabled": true},
                 {"name": "create_issue", "enabled": true}]}
  ]
}
```

- MCP toolsets default to the **`always_ask`** permission policy: the session pauses with `requires_action` until you send a `user.tool_confirmation`. Switching to `auto` lets a server-side evaluator approve calls to a third-party service with nobody reviewing them; keep `always_ask` unless the user wants fewer approvals.
- Hosted MCP servers usually need **OAuth bearer tokens**, not the service's REST API keys; a Notion integration token will not authenticate to Notion's MCP server.
- An invalid vault credential doesn't block session creation; it surfaces as a `session.error` event.
- Tool outputs over 100,000 characters are offloaded to a sandbox file with a preview.

Details: [Claude Managed Agents](lesson:agents-managed).

## MCP vs plain tools vs Skills

These three are complementary, not competing. Ask what you are packaging.

| You need to... | Use | Why |
|---|---|---|
| Give Claude an action in **your own app's** loop, used only there | **Plain tool** (`tools` with `input_schema`) | Simplest; no server, no protocol; full control in your code |
| Expose a system (CRM, DB, SaaS API) to **many hosts and teams** | **MCP server** | Write once, use from Claude Code, Desktop, claude.ai, API, Agent SDK, Managed Agents and third-party hosts |
| Package **procedural knowledge**: how to do a task, conventions, scripts, templates | **Skill** (`SKILL.md` + files) | Progressive disclosure: only the description sits in context until needed; can bundle scripts |
| Let users connect **their own accounts** to a hosted assistant | **Remote MCP + OAuth** | Per-user auth handled by the protocol |
| Ship a tool to **non-technical desktop users** | **`.mcpb` bundle** | One-click install, host-collected secrets |
| Teach Claude **how to use** an MCP server well (which tools in which order, team rules) | **Skill that references the MCP tools** | MCP supplies capabilities; the skill supplies the workflow |

Rules of thumb:

- **MCP is about access, Skills are about expertise.** "Connect to Jira" is MCP; "how our team triages incidents in Jira" is a Skill (see [Agent Skills as an architecture primitive](lesson:agents-skills)).
- **Don't wrap a single in-app function in an MCP server** just because MCP exists; a plain tool is less to deploy, secure and version.
- **Don't build an MCP server for something the model already does through a CLI it knows** (git, `gh`, `kubectl`) unless you need gating, auditing or richer outputs; in Claude Code a well-allowed CLI can be enough.
- **Watch context cost**: every connected server's tool definitions consume tokens unless deferred. Prefer fewer, well-described tools; use tool search for large catalogs.

## MCP registries and discovery

- **Official MCP Registry** (`registry.modelcontextprotocol.io`): a community-run metadata registry where publishers list servers under namespaced names (for example `io.github.acme/orders`) with a `server.json` describing packages (npm, PyPI, Docker) and remote endpoints, with namespace ownership verified (GitHub, DNS). It stores metadata, not code, and is designed to feed downstream "sub-registries" and client marketplaces. Check its current status and API before depending on it.
- **Anthropic's connector directory** in claude.ai lists reviewed remote connectors for the apps.
- **Reference and community lists**: the `modelcontextprotocol/servers` GitHub repository, vendor-published servers, and container catalogs.
- **Internal registries**: enterprises typically maintain an allowlist of approved servers (with pinned versions and owners) and enforce it via Claude Code managed settings or connector governance.

Treat a registry listing as discovery, not endorsement: vet the publisher, read tool descriptions, pin versions and scope credentials, as covered in [Advanced MCP](lesson:mcp-advanced).

:::key Key takeaways
- Decide who the MCP client is: Anthropic (Messages API connector, Managed Agents, claude.ai connectors: remote HTTPS only, tools only) or your process (SDK helpers, Agent SDK, Claude Code, Desktop: local stdio, prompts and resources too).
- The Messages API connector needs both `mcp_servers` and one `mcp_toolset` per server under `mcp-client-2025-11-20` (or `mcp-client-2026-09-15` for tool-list pinning); allowlist with `default_config.enabled: false`, defer large catalogs behind tool search.
- Claude Code: project `.mcp.json` with `${VAR}` expansion for shared servers, user scope `~/.claude.json` for personal ones; improve descriptions when Claude prefers Grep; reuse community servers for standard integrations.
- Agent SDK: `mcpServers` plus `allowedTools: ["mcp__server__*"]`; in-process servers via `createSdkMcpServer`. Managed Agents: servers on the agent, credentials in vaults, `always_ask` by default.
- MCP = access to systems across hosts; plain tools = app-local actions; Skills = procedural knowledge. Combine them.
:::

```quiz
[
  {"q": "You want a Messages API request to use a local stdio MCP server and attach one of its resources as context. What should you use?",
   "options": ["The mcp_servers parameter with a file:// URL", "Your own MCP client plus SDK helpers", "An mcp_toolset entry with defer_loading enabled", "The mcp-client-2026-09-15 beta"],
   "answer": 1,
   "explain": "The connector supports only remote HTTPS servers and only tools. For local servers, prompts or resources, run the MCP client yourself and convert types with helpers such as async_mcp_tool and mcp_resource_to_content."},
 {"q": "A request sets mcp_servers with a server named docs but its tools array contains no mcp_toolset. What happens?",
   "options": ["All tools from docs are enabled by default", "The request is rejected as a validation error", "Only read-only tools from docs are enabled", "The server is queried but tools are deferred"],
   "answer": 1,
   "explain": "Every server in mcp_servers must be referenced by exactly one mcp_toolset; omitting it is a validation error."},
 {"q": "Your team wants everyone to get the same GitHub MCP server in Claude Code without committing secrets. What configuration fits?",
   "options": ["Each developer adds it at user scope in ~/.claude.json", "Project .mcp.json using ${GITHUB_TOKEN}", "Project .mcp.json with the team's shared token inline", "A CLAUDE.md note telling Claude to connect to GitHub"],
   "answer": 1,
   "explain": "Project scope (.mcp.json, committed) is for shared team tooling, and ${VAR} expansion keeps credentials in each developer's environment. User scope is for personal or experimental servers."},
 {"q": "Claude Code keeps using Grep instead of your semantic code-search MCP tool that covers repositories not checked out locally. What is the best first fix?",
   "options": ["Deny the built-in Grep tool in permissions", "Improve the MCP tool's description", "Add 'ALWAYS use MCP' to CLAUDE.md", "Move the server to project scope"],
   "answer": 1,
   "explain": "Tool selection follows descriptions. Explaining capabilities, outputs and when to prefer the MCP tool over Grep fixes the root cause; removing built-ins or shouting in CLAUDE.md are blunt workarounds."},
 {"q": "Your company wants Claude to follow its eight-step incident-triage procedure, using the PagerDuty and Jira MCP servers it already has. What should you build?",
   "options": ["A new MCP server that merges PagerDuty and Jira", "A Skill that orchestrates the MCP tools", "A plain tool per step defined in your app's loop", "A longer system prompt per incident"],
   "answer": 1,
   "explain": "MCP provides access; Skills package procedural knowledge with progressive disclosure. A Skill that orchestrates the existing MCP tools captures the workflow without duplicating integrations."}
]
```

```flashcards
[
  {"front": "Messages API MCP connector: two required parts", "back": "mcp_servers (type url, url, name, optional authorization_token) + exactly one mcp_toolset per server in tools"},
  {"front": "MCP connector beta headers", "back": "mcp-client-2025-11-20; mcp-client-2026-09-15 adds tool-list pinning (Claude API, Anthropic-managed Google Cloud). 2025-04-04 deprecated"},
  {"front": "MCP connector limits", "back": "Remote HTTPS only (no stdio), tools only, you handle OAuth, not ZDR/HIPAA eligible"},
  {"front": "Allowlist pattern in an mcp_toolset", "back": "default_config: {enabled: false} plus configs: {tool_name: {enabled: true}}"},
  {"front": "Response blocks from the connector", "back": "mcp_tool_use (id, name, server_name, input) and mcp_tool_result (tool_use_id, is_error, content)"},
  {"front": "Claude Code MCP scopes", "back": "project = .mcp.json (shared, committed); user = ~/.claude.json (all your projects); local = ~/.claude.json (this project only, default)"},
  {"front": "Agent SDK MCP tool permission", "back": "allowedTools with mcp__<server>__<tool> or mcp__<server>__*; acceptEdits does not approve MCP tools"},
  {"front": "Managed Agents MCP credentials and default policy", "back": "Credentials in vaults matched by server URL; mcp_toolset defaults to always_ask"},
  {"front": "MCP vs Skills in one line", "back": "MCP gives access to systems across hosts; Skills package how to do a task"}
]
```
