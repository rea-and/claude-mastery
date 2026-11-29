---
id: apps-connectors-skills
title: "Connectors, extensions and Skills in the apps"
minutes: 30
level: intermediate
certs: ["CCAO-F:products", "CCAO-F:workflows", "CCAO-F:responsible-use", "CCDV-F:apps-integration", "CCDV-F:tools-mcp"]
summary: "Wire Claude's apps into your tools with connectors and desktop extensions, give it repeatable expertise with Skills, and control the code-execution sandbox that makes file creation possible."
---

Out of the box, Claude in the apps knows only what is in its training data, the web (if search is on), and what you paste or upload. Three mechanisms change that. **Connectors** let it reach your systems: mail, calendar, drives, trackers, CRMs. **Skills** give it reusable know-how: your report template, your brand rules, your finance model checklist. **Code execution** gives it a computer to make real files on. A power user knows which lever to pull, where each one runs, and what each one can do to their data.

This lesson covers those three as they appear in claude.ai, Claude Desktop and mobile. The protocol underneath connectors is covered in [MCP architecture](lesson:mcp-architecture), building servers in [Building MCP servers](lesson:mcp-build-server), and Skills as an engineering primitive in [Agent Skills as an architecture primitive](lesson:agents-skills).

:::note Where things live (UI reorganisation)
The settings UI was reorganised in 2026. Connectors, Skills and plugins are now under **Customize** (for example `claude.ai/customize/connectors`). Account-level switches such as code execution stay under **Settings → Capabilities**. Org-wide controls for Team and Enterprise are under **Organization settings**. Older help articles and screenshots may still show *Settings → Integrations* or *Settings → Extensions*. When a path below doesn't match your screen, check current docs.
:::

## The mental model: three ways to extend Claude

```mermaid
flowchart TB
  U[You in claude.ai / Desktop / mobile] --> C{Claude}
  C -->|"tools: read/act on systems"| K["Connectors (remote MCP, run from Anthropic's cloud)"]
  C -->|"tools: local machine"| X["Desktop extensions (.mcpb) / local MCP"]
  C -->|"instructions + scripts, loaded on demand"| S[Skills]
  C -->|"runs code, makes files"| E["Code execution sandbox"]
  S -. "scripts run in" .-> E
  K --> G["Gmail, Calendar, Drive, M365, Slack, Notion, Asana..."]
  X --> L["Local files, local apps, private network"]
```

| Mechanism | What it adds | Where it runs | Typical example |
|---|---|---|---|
| Connector | **Access and actions** (tools + data) | Anthropic's cloud calls a remote MCP server over the internet | "Find the latest contract in Drive and summarise the renewal terms" |
| Desktop extension / local MCP | Access to things only your machine can reach | A process on your computer, launched by Claude Desktop | A local database, files outside your sync folder, an intranet tool |
| Skill | **Procedure and expertise** (instructions, templates, scripts) | Loaded into Claude's context when relevant; scripts run in the sandbox | "Format every board memo using our template and tone" |
| Code execution | A Linux sandbox to compute and create files | An isolated container per user | Build an .xlsx with live formulas, chart a CSV, fill a PDF |

The rule people get wrong most often: **connectors are for access, Skills are for know-how.** A Skill can't log into Salesforce. A connector won't teach Claude your house style. Many good workflows use both, for example a "weekly pipeline report" Skill that tells Claude which CRM connector queries to run and how to lay out the deck.

:::exam
Questions often describe a team that wants Claude to "consistently follow our process" or "use our template". Those point to a **Skill** (or Project instructions, for a single workspace). If the scenario says Claude needs to *read or update data in another system*, the answer is a **connector**. The usual distractor is building a custom connector when the real need is reusable instructions, or the reverse.
:::

## Connectors (remote MCP)

A connector is a remote [MCP](lesson:mcp-architecture) server that claude.ai is allowed to call. It exposes tools such as `search_emails` and `create_event`. Some also expose data you can attach, or interactive UI.

### Where connections come from

All connector traffic goes from **Anthropic's cloud** to the server, on every client, desktop included. This has real consequences:

- The server must be reachable on the **public internet from Anthropic's IP ranges, on port 443**. A server on your laptop or behind the corporate VPN will not work as a connector. Your admin would have to allowlist Anthropic's IPs, or you use a desktop extension instead.
- Because the cloud makes the call, connectors work the same on web, desktop, mobile and in cloud Cowork tasks.
- Local MCP servers configured in Claude Desktop are a different mechanism. They are **not** available in claude.ai on the web or in cloud sessions.

### Kinds of connectors

1. **Anthropic-built connectors.** Google Workspace (Gmail, Calendar, Drive, plus Docs/Sheets/Slides live-editing connectors), Microsoft 365 (SharePoint, OneDrive, Outlook, Teams), Slack (Team/Enterprise; needs the Claude app installed in Slack), GitHub (add repositories to Project knowledge).
2. **Directory connectors.** Partner-built servers listed in the Connectors Directory (`claude.com/connectors`, which now also lists partner Skills and plugins). Examples include Notion, Canva, Asana, Atlassian, Figma, Box, Stripe, monday.com and Hex.
3. **Custom connectors.** Any remote MCP server URL you or your company runs. Free users can add one. Paid plans can add more.

### Adding and using a connector

Individual (Pro/Max): **Customize → Connectors → + Add**. Pick a directory entry or **Add custom connector**. For a custom one, give a name and the server URL, review the auth Claude detects, and choose when to sign in. Optionally set an OAuth client ID/secret or request headers such as an API key. To change a custom connector, you currently remove it and add it again.

Team/Enterprise: members can't add arbitrary custom connectors themselves. An **Owner or Primary Owner** adds them under **Organization settings → Connectors**. On Enterprise, a custom role with the right library permission can do this too. Each member then **connects individually** with their own account, so OAuth scopes are per person. Read the warning about shared credentials: if an admin configures a connector with one fixed API key, every member gets that key's access.

In a chat, turn connectors on or off with the **+** button (or the "Search and tools" menu). Fewer active tools means less context spent on tool definitions and fewer chances for Claude to pick the wrong tool.

### Tool permissions

Each connector tool has a permission:

| Setting | Behaviour |
|---|---|
| **Always allow** | Runs without asking. Use only for tools you trust to run unsupervised, typically read-only ones. |
| **Needs approval** | Claude pauses and you approve each call. |
| **Always ask** | Newer, stricter variant that is still rolling out. Check current docs for its exact behaviour in research and Dispatch. |
| **Blocked** | The tool is never offered to Claude. |

Organisations can require per-task approval for **write-capable** connector tools, and that overrides any user's "Always allow". Also note that **Research mode calls connector tools without asking**, so turn off write tools before you start a research run that has connectors enabled.

:::pitfall "Always allow" on write tools
Approving `send_email` or `delete_file` once with "Always allow" is the app equivalent of giving a script production credentials. A malicious web page or document Claude reads later could try to trigger that tool (indirect prompt injection; see [Prompt injection](lesson:sec-prompt-injection)). Keep write tools on approval unless the workflow is fully trusted and closed.
:::

### What the Google Workspace and Microsoft 365 connectors do

- **Gmail**: search and read threads, draft, and send, reply or forward (with approval outside Auto mode). Attachments up to about 12 MB, which needs code execution on. Older docs described Gmail as draft-only, so check current docs if your org's behaviour differs.
- **Google Calendar**: create, update and delete events, find mutual free time, respond to invites.
- **Google Drive**: search, upload, move, share, trash, and save Claude-made files to Drive.
- **Google Docs/Sheets/Slides**: live editing in a side pane. You have to *say "Google Doc"*. Otherwise Claude creates its own document type (see [Artifacts](lesson:apps-artifacts)).
- **Microsoft 365**: SharePoint, OneDrive, Outlook and Teams, limited to what the user can already see. It can't be restricted to particular SharePoint sites (`Sites.Selected` isn't supported). Admins control write tools, and posting in Teams always asks for confirmation.

On Team and Enterprise, an Owner must enable these connectors for the org first. Google Workspace admins may also need to mark the Claude app as trusted under API controls. Anthropic states it doesn't train on data accessed through connectors.

### Interactive connectors (MCP Apps)

Since January 2026, connectors can render **interactive UI** inside the conversation using the *MCP Apps* extension to MCP. That means inline cards (a confirmation, a summary) or full-screen apps (an Asana board, a Figma canvas, a Hex dashboard). Launch partners included Amplitude, Asana, Box, Canva, Clay, Figma, Hex, monday.com and Slack. These UIs act with the connector's permissions, and Team/Enterprise owners can disable the specific tools that render them.

### GitHub in Projects

The GitHub integration adds repositories, or selected folders, to [Project knowledge](lesson:apps-projects-memory). It is a **snapshot**: press **Sync now** to pull new commits. For real development work, use [Claude Code](lesson:cc-install-surfaces) instead.

## Desktop extensions and local MCP (Claude Desktop)

Some things only your computer can reach: local files, a database on localhost, an app's local API, an intranet. Claude Desktop (macOS and Windows; Linux in beta) can run **local MCP servers** for these.

### Desktop extensions (.mcpb)

A desktop extension is a one-click package of a local MCP server. The format is `.mcpb` (MCP Bundle), formerly `.dxt`. It contains a `manifest.json` and the server code (Node.js, Python or a binary; Node ships inside Claude Desktop).

- **Install from the directory**: Settings → Desktop app (older builds: Settings → Extensions) → **Browse extensions** → Install, then fill in any config such as an API key or allowed folder.
- **Install a file**: in the same area, Advanced settings → **Install Extension…** → choose the `.mcpb` file.
- **Secrets**: manifest fields marked `"sensitive": true` are stored in the OS keychain (macOS Keychain, Windows Credential Manager), not in plain text.
- **Updates**: directory extensions update automatically. Privately shared `.mcpb` files have to be reinstalled by hand.
- **Governance**: Team/Enterprise owners can enable or disable the public directory and upload an allowlist of custom extensions. Machine-level enterprise policies (`isDesktopExtensionEnabled`, `isDesktopExtensionDirectoryEnabled`) override in-app settings.

Building one: write the manifest, then run `mcpb pack` to produce the bundle. Details are in [Building MCP servers](lesson:mcp-build-server).

### Raw local MCP config

The older developer path still works. In Settings → Developer → **Edit Config**, add the server to `claude_desktop_config.json`, then fully quit and restart Claude:

```json title="~/Library/Application Support/Claude/claude_desktop_config.json"
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Reports"]
    }
  }
}
```

On Windows the file is at `%APPDATA%\Claude\claude_desktop_config.json`. Logs are in `~/Library/Logs/Claude` (macOS) or `%APPDATA%\Claude\logs` (Windows). That is the first place to look when a server shows as failed.

:::warning Local servers run with your permissions
A local MCP server or extension is ordinary code running as you. It can read whatever you can read. Install only from sources you trust. On a managed fleet, leave this to IT's allowlist.
:::

## Agent Skills in the apps

A **Skill** is a folder containing a `SKILL.md` file with YAML frontmatter (`name`, `description`) plus optional reference files and scripts. Claude initially sees only each Skill's name and description. When a task matches, it loads the full instructions, and it reads bundled files only when it needs them. This is **progressive disclosure**: you can install dozens of Skills without filling the context window. The format is an open standard published in December 2025. See [Skills and custom slash commands](lesson:cc-skills-commands) for authoring depth.

### Built-in Anthropic Skills

Claude uses Anthropic's document Skills automatically when you ask for a document:

| Skill | Produces / edits |
|---|---|
| `docx` | Word documents: tracked changes, comments, templates |
| `xlsx` | Excel workbooks: formulas, formatting, charts |
| `pptx` | PowerPoint decks: layouts, speaker notes |
| `pdf` | PDF read/extract, fill forms, merge/split, create |

They depend on **code execution** (next section). If code execution is off, Skills are unavailable.

### Custom Skills

Ways to get one:

1. **Ask Claude to make it.** Describe the procedure ("whenever I ask for a client recap, do X, Y, Z"). Claude drafts the Skill and you save it. Use **Edit with Claude** to refine it.
2. **Upload a ZIP**: Customize → Skills → **+** → Create skill → **Upload a skill**. The skill folder must be at the top level of the ZIP (`my-skill.zip/my-skill/SKILL.md`), and the folder name must match `name`.
3. **Record a skill** (Cowork on Mac, selected paid plans): Claude watches you do the task once, with optional narration, and writes the Skill. Video and audio are not retained.
4. **Install partner Skills** from the directory, or receive **org Skills** from your admin.

```markdown title="client-recap/SKILL.md"
---
name: client-recap
description: Writes a one-page client meeting recap in our house format. Use when the user asks for a recap, follow-up, or summary of a client call.
---

# Client recap

1. Pull the attendee list and date from the notes or the calendar connector.
2. Sections, in order: Decisions, Open questions, Action items (owner + due date), Risks.
3. Max 350 words. No adjectives about the client. British spelling.
4. If an action item has no owner, list it under Open questions instead of inventing one.
5. Use `templates/recap.docx` when the user wants a Word file.
```

Constraints worth remembering: in claude.ai, `name` is at most 64 characters and `description` at most **200 characters**. That is shorter than the open spec's limit, so write a tight description that states *what* the Skill does and *when* to use it, since that text alone decides when the Skill triggers. claude.ai can install PyPI/npm dependencies a Skill declares. The API container cannot.

Common upload failures: the folder name doesn't match `name`, `SKILL.md` is missing, the ZIP is too large, or there are invalid characters.

### Organisation Skills

On Team and Enterprise (since December 2025), **Owners provision Skills org-wide**. They are on by default for members, who can switch them off individually. Owners also decide whether members may **publish their own Skills to the org**, optionally with a review step. Enterprise can limit a Skill to certain groups by bundling it into a **plugin** (plugins are covered in [Cowork](lesson:apps-cowork-chrome-computer)). Org Skills also apply inside the [Office add-ins](lesson:apps-office-slack-mobile).

:::tip Skill or Project instructions?
Use **Project instructions** when the guidance applies to one body of work, such as "this client's matter". Use a **Skill** when the procedure should follow you everywhere (any chat, Cowork, Excel, Claude Code) or be shared across a team. If you keep pasting the same instructions into new chats, it should be a Skill. See [Projects](lesson:apps-projects-memory).
:::

## File creation and code execution

The toggle is **Settings → Capabilities → Code execution and file creation**, labelled "Create and edit files" in some builds. For an org, it is under Organization settings → Capabilities. It gives Claude an isolated Linux container that isn't shared with other users. It is available on every plan, including Free, on web, desktop and mobile.

What it unlocks:

- Creating and editing **.xlsx, .docx, .pptx, PDF**, Python scripts, and PNG charts, which you download or save to Drive.
- Real data analysis on CSV/TSV/Excel uploads: Claude writes and runs pandas code instead of estimating numbers in its head. That removes a whole class of arithmetic errors (see [Capabilities and limitations](lesson:llm-capabilities-limits)).
- Processing large files inside the sandbox without loading them all into context. The upload/download limit is **30 MB per file**.

It uses more of your [usage allowance](lesson:apps-claude-ai-essentials) than plain chat, and the container has time and resource limits.

### Network egress settings

Who can turn it on, and how far the sandbox can reach out, is a security decision:

| Egress level | Meaning |
|---|---|
| Off | Only preinstalled packages; no outbound network |
| Package managers only | npm, PyPI, crates.io, Ubuntu repos, GitHub, etc. |
| Package managers + specific domains | Admin-defined allowlist on top |
| All domains | Anything except a legal blocklist (riskiest) |

Defaults differ by plan. Individual plans ship with it on and network enabled. New Enterprise orgs ship with egress **off**. Team documentation has been inconsistent, so check current docs. Two subtleties are favourite exam traps: **egress settings don't restrict connectors** (an MCP connector can still send data out), and they don't govern web search, web fetch or Claude in Chrome. Data-loss prevention needs connector governance as well (see [Admin & privacy](lesson:apps-admin-privacy)).

:::exam
A compliance team sets sandbox egress to "Off" and assumes no data can leave. The tested point is that **connectors and web tools are separate channels**, so they also have to restrict or disable write-capable connectors. The distractor is "egress off blocks all external communication".
:::

## Putting it together: a worked example

*Goal: every Monday, a sales lead wants a one-slide pipeline summary built from the CRM and last week's emails, in the company template.*

1. **Connectors**: the CRM's directory connector (read-only tools set to Always allow) and Gmail (search only; send left on approval).
2. **Skill**: `pipeline-slide` with the layout rules and the `.pptx` template bundled. It tells Claude which CRM fields to pull and how to rank deals.
3. **Code execution**: on, so the `pptx` Skill can build the file.
4. **Automation**: run it as a scheduled task in [Cowork](lesson:apps-cowork-chrome-computer) rather than remembering to ask every Monday.

Each piece does one job: access, know-how, compute, schedule.

## Troubleshooting quick reference

| Symptom | Likely cause | Fix |
|---|---|---|
| Custom connector fails to connect | Server not public, wrong port, or behind VPN | Expose it on 443 publicly with Anthropic IPs allowlisted, or use a desktop extension |
| Connector missing for Team member | Owner hasn't enabled it, or member hasn't clicked Connect | Ask Owner to enable in Organization settings; then connect in Customize |
| Claude ignores a connector | Connector toggled off in this chat, or too many similar tools | Enable it via **+**; disable irrelevant connectors; name the tool/source in the prompt |
| Skill never triggers | Vague `description` | Rewrite the description: what it does, when to use it, trigger phrases |
| "Can't create files" / Skills greyed out | Code execution off (user or org) | Turn on Capabilities → code execution, or ask the admin |
| Local MCP server not showing | Config JSON invalid or app not restarted | Validate JSON, fully quit and reopen, read the logs |
| Google Doc not edited, local doc created instead | Prompt didn't name Google | Say "edit the Google Doc …" |

:::key
- Connectors add **access/actions**, Skills add **procedure/know-how**, code execution adds **compute and real files**.
- Connector calls originate from Anthropic's cloud, so servers must be publicly reachable on 443. Local-only resources need a desktop extension (`.mcpb`) or local MCP in Claude Desktop.
- On Team/Enterprise, **Owners enable connectors and org Skills**, and members authenticate individually.
- Keep **write tools on approval**. Research mode calls connector tools without asking.
- Skills use progressive disclosure, and their short `description` (≤200 chars in claude.ai) decides when they trigger. Built-in docx/xlsx/pptx/pdf Skills need code execution.
- Sandbox egress settings don't cover connectors or web tools, so governance has to address each channel.
:::

```quiz
[
  { "q": "A consultant wants Claude to structure client deliverables the same way every time (the firm's section order, tone rules and Word template), in any chat and in Excel. What is the best mechanism?", "options": [ "A custom remote MCP connector serving the template", "A Skill with the rules and bundled template", "Memory, with the rules stated once in a chat", "A Project holding the rules for every client" ], "answer": 1, "explain": "A reusable procedure plus template that follows you across surfaces is what a Skill is for. A connector provides access to systems, not know-how. Memory isn't reliable for detailed procedures, and a Project is limited to one workspace." },
  { "q": "Your company's MCP server runs on an internal host reachable only over VPN. A colleague adds it as a custom connector in claude.ai and it fails. Why?", "options": [ "Custom connectors are available only on Enterprise", "Calls come from Anthropic's cloud, not the device", "The server must first be packaged as a Skill", "Claude Desktop must be open for connectors to run" ], "answer": 1, "explain": "All connector traffic comes from Anthropic's infrastructure, even when you use the desktop app. An internal-only server needs public exposure on port 443 with Anthropic's IPs allowlisted, or a local desktop extension instead." },
  { "q": "An admin set code-execution egress to Off to prevent data exfiltration. Which risk remains unaddressed?", "options": [ "Claude creating new .xlsx files", "Write-capable connectors sending data", "Claude reading uploaded PDF files", "Using preinstalled Python packages" ], "answer": 1, "explain": "Egress settings govern only the sandbox. Connectors and web tools are separate channels, so write-capable connector tools need to be restricted separately." },
  { "q": "A custom Skill uploaded to claude.ai is rarely used, even when it's relevant. What is the most likely fix?", "options": [ "Add more reference files to the Skill's folder so it has more context", "Rewrite its description: what it does, when to use", "Convert the Skill into a custom connector", "Move the instructions into account memory" ], "answer": 1, "explain": "Claude decides whether to load a Skill from its name and description alone (progressive disclosure). A vague description means the Skill won't trigger. More files don't change that." },
  { "q": "On a Team plan, a member can't find the Gmail connector. What should be checked first?", "options": [ "Whether they're on the mobile app", "Whether an Owner enabled it for the org", "Whether code-execution egress is set to All domains", "Whether they hold a premium seat" ], "answer": 1, "explain": "On Team and Enterprise, Owners must enable a connector org-wide before members can connect it individually." }
]
```

```flashcards
[
  {"front": "Connector vs Skill in one line", "back": "Connector = access/actions on external systems (remote MCP). Skill = reusable instructions, templates and scripts (know-how)."},
  {"front": "Where do connector requests originate?", "back": "Anthropic's cloud, on every client. The server must be public on port 443 (allowlist Anthropic IPs)."},
  {"front": "Desktop extension file format", "back": "`.mcpb` (MCP Bundle, formerly `.dxt`): manifest.json + local MCP server; secrets marked sensitive go to the OS keychain."},
  {"front": "Claude Desktop local MCP config file (macOS)", "back": "`~/Library/Application Support/Claude/claude_desktop_config.json`; restart Claude after editing."},
  {"front": "Built-in Anthropic Skills", "back": "docx, xlsx, pptx, pdf. They require code execution / file creation to be on."},
  {"front": "claude.ai Skill description limit", "back": "200 characters (name ≤64). It alone decides when the Skill triggers."},
  {"front": "Connector tool permission levels", "back": "Always allow, Needs approval, Always ask (rolling out), Blocked. Orgs can force approval for write tools."},
  {"front": "Does sandbox egress = Off stop connectors sending data?", "back": "No. Connectors, web search/fetch and Chrome are separate channels."},
  {"front": "Who adds custom connectors on Team?", "back": "Owners / Primary Owners (Enterprise: also custom roles with permission). Members then connect individually."}
]
```
