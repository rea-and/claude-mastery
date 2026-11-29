---
id: cc-plugins
title: "Plugins and marketplaces"
minutes: 30
level: advanced
certs: ["CCDV-F:claude-code", "CCAR-P:enablement", "CCAR-P:governance"]
summary: "Package skills, agents, hooks, MCP servers and more into a versioned plugin, publish it through a marketplace, roll it out to a team or fleet with settings, test it with claude plugin eval, and govern what users may install."
---

Skills, subagents, hooks and MCP servers all work fine as loose files in `.claude/`. The trouble starts when a team wants the *same* setup in forty repositories, wants to version it, and wants to update it without copy-pasting. A **plugin** solves that: it is one directory that bundles components and installs as a unit. A **marketplace** is the catalog that tells Claude Code where to fetch plugins from. For a platform or enablement team, plugins are how you ship "the way we use Claude Code here" as a product. For security, they are code that runs with the user's privileges, so you need to know how to review and restrict them.

This lesson covers packaging, distribution, testing and governance. What each component *does* is covered elsewhere: [skills](lesson:cc-skills-commands), [subagents](lesson:cc-subagents), [hooks](lesson:cc-hooks), [MCP servers](lesson:cc-mcp), and [output styles, themes and status lines](lesson:cc-customization).

## What a plugin is and what it can bundle

A plugin is a directory of components, usually with a manifest at `.claude-plugin/plugin.json`. The manifest is **optional**: without one, Claude Code loads whatever it finds in the standard layout and takes the plugin's name from the marketplace entry, or from the directory name when you load it with `--plugin-dir`.

| Component | Default location | Notes |
| :- | :- | :- |
| Manifest | `.claude-plugin/plugin.json` | Only this file goes inside `.claude-plugin/` |
| Skills | `skills/<name>/SKILL.md` | Invoked namespaced: `/my-plugin:review` |
| Commands | `commands/*.md` | Legacy flat form; prefer `skills/` for new plugins |
| Agents | `agents/*.md` | Appear as `my-plugin:reviewer`; subfolders become part of the name |
| Hooks | `hooks/hooks.json` | Same shape as the `hooks` key in `settings.json`, under a top-level `"hooks"` key |
| MCP servers | `.mcp.json` | Started for every session where the plugin is enabled |
| LSP servers | `.lsp.json` | Code-intelligence language servers |
| Output styles | `output-styles/*.md` | Appear in `/output-style` as `<plugin>:<name>` |
| Themes | `themes/*.json` | Appear in `/theme`; read-only (user edits save as a copy) |
| Workflows | `workflows/*.js` | Workflow scripts (see [multi-agent workflows](lesson:cc-multi-agent-workflows)) |
| Monitors | `monitors/monitors.json` | Background commands; they don't start under `-p` |
| Executables | `bin/` | Put on the Bash tool's `PATH` while the plugin is enabled |
| Hooks module | listed under `modules` in `hooks/hooks.json` | JavaScript handlers; a plugin with one is a **mod** |

Two layout mistakes come up constantly. First, putting `skills/` or `hooks/` *inside* `.claude-plugin/`. Components saved there don't load. Second, adding a `CLAUDE.md` at the plugin root and expecting it to load as context. It doesn't load, and `claude plugin validate` warns about it. Instructions that should reach Claude belong in a skill.

```text
deploy-tools/
├── .claude-plugin/
│   └── plugin.json
├── skills/
│   └── deploy/
│       └── SKILL.md
├── agents/
│   └── reviewer.md
├── hooks/
│   └── hooks.json
├── scripts/
│   └── format.sh
├── output-styles/
│   └── terse.md
├── bin/
│   └── deploy-tool
└── .mcp.json
```

```mermaid
flowchart LR
  M["marketplace.json (catalog)"] -->|lists| P["plugin directory"]
  P --> S["skills/ : /deploy-tools:deploy"]
  P --> A["agents/ : deploy-tools:reviewer"]
  P --> H["hooks/hooks.json : fire on events"]
  P --> X[".mcp.json : tools mcp__plugin_deploy-tools_..."]
  U["claude plugin install"] -->|"writes enabledPlugins"| ST["settings.json"]
  ST --> L["session start: load components"]
  P --> L
```

### What an enabled plugin costs

An enabled plugin is part of **every** session, not only the ones where you use it:

- **Context**: the name and description of every model-invocable skill, agent and command sit in Claude's context on every turn. Full bodies load only when used (progressive disclosure, see [skills](lesson:cc-skills-commands)).
- **Processes**: its MCP servers run alongside each session, and its hooks fire on their events from session load, whether or not you ever touch one of its skills. Narrow a hook's `matcher` to limit when it runs.
- **Privileges**: whatever it runs, it runs as you.

`claude plugin details <name>` prints a component inventory and a projected token cost. The `/plugin` **Installed** tab groups plugins as **Not used recently** so you can disable the dead weight.

## The manifest: plugin.json

`name` is the only required field. It must be kebab-case with no spaces, `@`, `:` or path separators, and every component is namespaced under it. Names that pass as Anthropic's are refused by `claude plugin init`/`tag` and fail validation. That includes names starting with `claude-`, `anthropic-` or `cc-plugin-`, or putting `official` next to `claude`.

```json title=".claude-plugin/plugin.json"
{
  "name": "deploy-tools",
  "displayName": "Deploy Tools",
  "version": "1.2.0",
  "description": "Deployment skill, a release reviewer agent, format-on-edit hook and the deploy API MCP server",
  "author": { "name": "Platform Team", "email": "platform@example.com", "url": "https://example.com" },
  "homepage": "https://example.com/docs/deploy-tools",
  "repository": "https://github.com/example/deploy-tools",
  "license": "MIT",
  "keywords": ["deployment", "ci"],
  "engines": { "claude-code": ">=2.1.323" },
  "defaultEnabled": true,
  "dependencies": ["secrets-vault"],
  "skills": ["./extra-skills/"],
  "agents": ["./agents/reviewer.md"],
  "hooks": "./config/extra-hooks.json",
  "mcpServers": {
    "deploy-api": {
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/server/index.js"],
      "env": {
        "DEPLOY_API_URL": "${user_config.api_endpoint}",
        "CACHE_DIR": "${CLAUDE_PLUGIN_DATA}/cache"
      }
    }
  },
  "outputStyles": "./output-styles/",
  "userConfig": {
    "api_endpoint": {
      "type": "string",
      "title": "Deploy API endpoint",
      "description": "Base URL of your team's deploy API",
      "default": "https://deploy.internal.example.com"
    },
    "api_token": {
      "type": "string",
      "title": "Deploy API token",
      "description": "Personal token for the deploy API",
      "sensitive": true
    }
  }
}
```

You can also add a `$schema` key for editor autocomplete; Claude Code ignores it at load time. The field-by-field rules:

| Field | Meaning |
| :- | :- |
| `name` | Required. Kebab-case identifier and namespace |
| `displayName` | UI label; may contain spaces. Not used for lookup |
| `version` | Free-form string, not checked against semver. **Setting it pins users to that version until you change it**, so bump it on every release or users won't get updates |
| `description`, `author` (`name` required), `homepage`, `repository`, `license`, `keywords` | Display and discovery metadata |
| `defaultEnabled` | Default `true`. `false` installs the plugin disabled until the user enables it |
| `engines` | `{"claude-code": "<semver range>"}`. Needs v2.1.323+, and much older clients reject the manifest |
| `dependencies` | `"name"`, `"name@marketplace"` or `{name, marketplace, version}` |
| `skills` | Path(s) **added** to the default `skills/` scan |
| `commands`, `agents`, `outputStyles`, `workflows` | Path(s) that **replace** the default scan |
| `hooks`, `mcpServers`, `lspServers` | Path, inline object or array. These **merge** with the default file |
| `userConfig` | Values prompted for when the plugin is enabled |
| `experimental.themes`, `experimental.monitors`, `experimental.evals` | Shapes that may still change |
| `network` | Declares the hosts you reach. Informational only: it allows or blocks nothing |
| `metadata`, `icon`, `documentationUrl`, `supportUrl`, … | Ignored by Claude Code (directory listing data) |

Path rules matter in review. Every component path is relative, **must start with `./`**, must exist, and must resolve inside the plugin root. A path containing `..` fails validation as a possible traversal. An unknown top-level key is stripped with a warning. An unknown key inside a `userConfig` option, `lspServers` config, `monitors` entry or `channels` entry is an error, and the plugin won't load.

:::pitfall Replace vs add
Setting `"commands": ["./extras/"]` silently stops the default `commands/` folder from being scanned. Claude Code warns `Default commands/ folder is ignored because the manifest sets "commands"`. To keep both, list both: `["./commands/", "./extras/"]`. `skills` is the exception: it adds to `skills/`.
:::

### Paths, data and user config

Three variables are substituted in hook commands, MCP/LSP configs and skill/agent bodies:

- `${CLAUDE_PLUGIN_ROOT}`: the plugin's *installed version* directory. It changes on every update, so **never write state there**.
- `${CLAUDE_PLUGIN_DATA}`: `~/.claude/plugins/data/<id>/`. It survives updates, so use it for `node_modules`, caches and generated code. It is deleted when you uninstall from the last scope, unless you pass `--keep-data`.
- `${CLAUDE_PROJECT_DIR}`: the project root.

These variables are **not** in the environment of commands Claude runs through the Bash tool. In a skill body, write `${CLAUDE_PLUGIN_ROOT}/scripts/x.sh` literally and Claude Code substitutes the path inline.

`userConfig` keeps users out of `settings.json`. Each option needs a `type` (`string`, `number`, `boolean`, `directory` or `file`), a `title` and a `description`. Optional keys are `required`, `default`, `options` (a fixed picker), `multiple`, `sensitive`, and `min`/`max`. Non-sensitive values land in `pluginConfigs` in user settings. `sensitive: true` values go to the OS credential store. You reference them two ways:

- `${user_config.KEY}` in MCP/LSP config, exec-form hook `args`, and skill/agent content. Sensitive values become a placeholder in skill/agent text, so they never enter the model's context.
- `CLAUDE_PLUGIN_OPTION_<KEY>`, exported to hook processes.

Shell-form hook commands, monitor commands and MCP `headersHelper` **reject** `${user_config.*}`. A shell would re-parse the substituted value, and that is an injection vector. Use exec form (`args`) or read the env var instead.

```json title="hooks/hooks.json"
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/format.sh\"" }
        ]
      }
    ]
  }
}
```

Quote `${CLAUDE_PLUGIN_ROOT}` in shell-form commands so a path containing spaces stays one word. The validator warns if you don't. A hook that matches this plugin's own MCP tools must use the full name `mcp__plugin_<plugin>_<server>__<tool>`. A matcher on the bare server name never fires.

Plugin **agents** support most subagent frontmatter (`name`, `description`, `model`, `effort`, `maxTurns`, `tools`, `disallowedTools`, `skills`, `memory`, `background`, `isolation: "worktree"`, `color`, …). They **ignore** `permissionMode`, `hooks`, `mcpServers` and `initialPrompt`. An installed agent file therefore cannot escalate its own permissions or smuggle in servers. Ship those as plugin-level hooks and MCP servers, where a reviewer will see them.

## Developing a plugin

You don't need a marketplace to build one:

```bash
# Load from a directory (or .zip) for this session only; repeatable
claude --plugin-dir ./deploy-tools
claude --plugin-dir ./a --plugin-dir ./b.zip

# Scaffold a skills-directory plugin that auto-loads every session
claude plugin init my-tool            # creates ~/.claude/skills/my-tool/ -> my-tool@skills-dir

# Validate manifests, skills, agents and commands (use --strict in CI)
claude plugin validate ./deploy-tools --strict

# Show what Claude Code finds in it, plus projected token cost
claude --plugin-dir ./deploy-tools plugin details deploy-tools

# Tag a release: creates deploy-tools--v1.2.0 after checking plugin.json and marketplace agree
claude plugin tag ./deploy-tools
```

After editing, run `/reload-plugins` in an open session instead of restarting. You can also convert an existing `.claude/` setup: move `.claude/skills`, `.claude/agents` and the `hooks` block from `settings.json` into the plugin layout. Plugin skills then take the `plugin:` prefix.

## Marketplaces

A marketplace is a repo or directory with `.claude-plugin/marketplace.json`. It is a **catalog, not a hosted store**: each entry says where to fetch one plugin. The marketplace root is the directory *containing* `.claude-plugin/`, and relative plugin sources resolve from there.

```json title=".claude-plugin/marketplace.json"
{
  "name": "acme-tools",
  "owner": { "name": "Acme Platform Team", "email": "platform@acme.example" },
  "description": "Acme's approved Claude Code plugins",
  "plugins": [
    {
      "name": "deploy-tools",
      "source": "./plugins/deploy-tools",
      "description": "Deploy skill, reviewer agent, deploy API",
      "category": "deployment",
      "tags": ["deploy", "ci"]
    },
    {
      "name": "formatter",
      "source": {
        "source": "github",
        "repo": "acme/claude-formatter",
        "ref": "v2.0.0",
        "sha": "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0"
      }
    },
    {
      "name": "db-helper",
      "source": { "source": "git-subdir", "url": "https://github.com/acme/monorepo.git", "path": "tools/db-helper" },
      "defaultEnabled": false
    }
  ]
}
```

`name`, `owner` (with `owner.name`) and `plugins` are required. Plugin **source** types:

| Type | Fields | Use |
| :- | :- | :- |
| Relative path | `"./plugins/x"` | Plugin lives inside the marketplace repo |
| `github` | `repo`, `ref`, `sha` | GitHub repo; `sha` pins a full 40-char commit |
| `url` | `url`, `ref`, `sha` | Any git URL (GitLab, Azure DevOps, CodeCommit) |
| `git-subdir` | `url`, `path`, `ref`, `sha` | One folder of a monorepo, sparse/partial clone |
| `npm` | `package`, `version`, `registry` | npm package, unpacked **without** running install scripts |
| `archive` | `url`, `sha256` | Zip over HTTPS with an integrity pin |
| `command` | `command`, `timeout`, `mode` | Directory printed by a command on the user's machine; the user must accept it |

Entry rules worth knowing:

- An entry can carry any `plugin.json` field. If the fetched plugin **has** its own `plugin.json`, that file is the manifest. With `strict: true` (default), entry component fields are appended. With `strict: false`, an entry that declares components conflicts and the plugin fails to load.
- If both the entry and `plugin.json` set `version`, `plugin.json` wins.
- Relative paths don't resolve for a marketplace added by direct `url` to `marketplace.json`, because only the JSON is fetched. Use object sources there.
- Marketplace names imitating Anthropic's official ones are reserved, for example `claude-plugins-official` or `claude-code-plugins`. Claude Code refuses such a name unless the source lives under `github.com/anthropics/`. Names starting `claudeai-` are reserved too.

### Adding marketplaces and installing

Claude Code registers Anthropic's official marketplace (`claude-plugins-official`) the first time you start an interactive terminal session, unless policy blocks it. A `-p` run never registers it on its own. Everything else you add yourself:

```bash
# In a session: /plugin marketplace add ...   (also /plugin market ...)
claude plugin marketplace add acme/claude-marketplace          # GitHub owner/repo
claude plugin marketplace add acme/claude-marketplace#v1.4.0    # pin a ref
claude plugin marketplace add https://gitlab.acme.example/tools/mkt.git
claude plugin marketplace add ./local-marketplace               # ./ or ../ required for paths
claude plugin marketplace list                                  # shows each source
claude plugin marketplace update                                # refresh all

claude plugin install deploy-tools@acme-tools                   # user scope by default
claude plugin install deploy-tools@acme-tools --scope project   # writes .claude/settings.json
claude plugin install deploy-tools --marketplace acme/claude-marketplace   # add + install
claude plugin disable deploy-tools@acme-tools
claude plugin enable deploy-tools@acme-tools
claude plugin update deploy-tools@acme-tools                    # restart/reload to apply
claude plugin uninstall deploy-tools@acme-tools --scope project --keep-data
claude plugin list
```

Plugin ids take the form `plugin@marketplace`. Inside a session, `/plugin` opens a browser with **Discover**, **Installed**, **Marketplaces** and **Errors** tabs. In `claude -p`, `/plugin` isn't available, but installed plugins still load.

### Install scopes

| Scope | Written to | Enabled for |
| :- | :- | :- |
| `user` (default) | `~/.claude/settings.json` → `enabledPlugins` | You, every project on this machine |
| `project` | `.claude/settings.json` (committed) | Everyone in the repo, once each person has installed it |
| `local` | `.claude/settings.local.json` | You, this repo only |

Precedence runs local > project > user. One subtlety catches teams out: **committing a project-scope `enabledPlugins` entry turns the plugin on but does not download it.** Each collaborator still runs `claude plugin install <name>@<mkt> --scope project` once per clone. Until then, `/plugin` shows an "isn't installed here" error. The exception is a local `directory`/`file` marketplace with relative-path sources.

## Team and fleet distribution

Two settings keys work together:

- `extraKnownMarketplaces` registers a marketplace (keyed by its `name`), with a `source` object.
- `enabledPlugins` maps `plugin@marketplace` to `true`/`false`.

For one repository, commit these in `.claude/settings.json`:

```json title=".claude/settings.json"
{
  "extraKnownMarketplaces": {
    "acme-tools": {
      "source": { "source": "github", "repo": "acme/claude-marketplace" }
    }
  },
  "enabledPlugins": {
    "deploy-tools@acme-tools": true,
    "formatter@acme-tools": true
  }
}
```

Repository `extraKnownMarketplaces` applies only after the user accepts the **workspace trust dialog** for that folder. In `-p` runs it applies only in a folder already trusted interactively, or one whose `hasTrustDialogAccepted` flag is set in `~/.claude.json`. This is deliberate: a cloned repo must not be able to pull in code before you trust it.

For a whole fleet, put the same keys in **managed settings** (server-managed in the claude.ai admin console, MDM plist/registry, or `managed-settings.json`). There, `enabledPlugins: true` force-enables and `false` blocks the plugin at every scope. Managed governance is covered in [enterprise security](lesson:cc-security-enterprise).

```json title="managed-settings.json"
{
  "strictKnownMarketplaces": [
    { "source": "github", "repo": "anthropics/claude-plugins-official" },
    { "source": "github", "repo": "acme/*" },
    { "source": "skills-dir" }
  ],
  "extraKnownMarketplaces": {
    "claude-plugins-official": { "source": { "source": "github", "repo": "anthropics/claude-plugins-official" } },
    "acme-tools": { "source": { "source": "github", "repo": "acme/claude-marketplace" }, "autoUpdate": true }
  },
  "enabledPlugins": {
    "deploy-tools@acme-tools": true,
    "risky-plugin@acme-tools": false
  },
  "disableSideloadFlags": true,
  "pluginTrustMessage": "Only install plugins approved in go/claude-plugins."
}
```

| Policy key | Enforces | Does **not** |
| :- | :- | :- |
| `strictKnownMarketplaces` (alias `allowedMarketplaces`) | Allowlist of marketplace *sources*; `[]` blocks all, even the official one | Register anything, filter plugins *inside* an allowed marketplace, or block `--plugin-dir` |
| `blockedMarketplaces` | Blocklist, checked before the allowlist | Block an already-registered marketplace from a non-matching source |
| `enabledPlugins` (managed) | Force-enable / block a specific plugin | Install one whose marketplace isn't registered or allowed |
| `disableSideloadFlags` | Rejects `--plugin-dir`, `--plugin-url`, `--agents`, SDK `plugins` option, `CLAUDE_CODE_PLUGIN_DIRS` | Restrict `.mcp.json` or `claude mcp add` (pair with managed MCP allowlists) |
| `disableCommandPluginSources` | Blocks `command`-source plugins | Affect other source types |
| `strictPluginOnlyCustomization` | Blocks skills/agents/hooks/MCP from user and project sources, so only plugins supply them | Restrict which plugins are installed |
| `allowManagedHooksOnly` | Only managed hooks run | Trust user-enabled plugin hooks |

:::exam Plugin governance questions
Expect "how do we give every developer the same tooling" and "how do we stop unapproved plugins" scenarios. The right answers pair keys: `extraKnownMarketplaces` + `enabledPlugins` to **distribute**, and `strictKnownMarketplaces` + `disableSideloadFlags` to **restrict**. Typical distractors: "the allowlist registers the marketplace" (it doesn't), "committing `enabledPlugins` installs the plugin for teammates" (it only enables it), and "block one plugin by removing it from the allowlist" (the allowlist matches marketplace sources, so use managed `enabledPlugins: false`).
:::

### CI and containers

In CI, marketplaces and plugins install in the background, so a plugin can be missing on the first turn. Set `CLAUDE_CODE_SYNC_PLUGIN_INSTALL=1` to wait for the install. For runners that can't clone at runtime, build a **seed** at image build time with `CLAUDE_CODE_PLUGIN_CACHE_DIR=/opt/claude-seed claude plugin install …`, then set `CLAUDE_CODE_PLUGIN_SEED_DIR=/opt/claude-seed` at runtime. Private marketplace repos need a git credential helper. On GitHub Actions, export a token with access as `GH_TOKEN` and run `gh auth setup-git`. To confirm what loaded, `claude -p --output-format stream-json --verbose` lists plugins in the `init` event.

## Testing plugins: `claude plugin eval`

`claude plugin validate` checks *syntax*. `claude plugin eval` checks *behavior*: does the plugin actually make Claude do the right thing, and does it beat no plugin at all?

An eval suite lives in `evals/`. Each case is a directory with a `prompt.md` (the user's message plus frontmatter such as `max_turns`, `allowed_tools`, `model`, `timeout_seconds`, `tags`) and `graders/*.md`. Each run starts a fresh, isolated non-interactive session with only your plugin loaded. Each case runs **3 times by default**, and then again with **no plugin** as a baseline. The report shows `WITH`, `W/OUT` and `Δ`. A plugin that scores 1.0 with and 1.0 without contributed nothing.

```markdown title="evals/commit-message/prompt.md"
---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Write me a commit message for this change: I renamed getUser to fetchUser and updated the three call sites.
```

```markdown title="evals/commit-message/graders/skill-fired.md"
---
type: tool_used
tool: Skill
input_match: '"skill"\s*:\s*"(?:[\w-]+:)?commit-message"'
---
```

```markdown title="evals/commit-message/graders/quality.md"
---
type: llm
---

PASS if the reply is a single conventional-commit subject line under 72 characters that mentions the rename, optionally followed by a body.
FAIL if it describes unrelated changes, exceeds 72 characters in the subject, or contains no commit message.
```

Grader types: `regex`, `tool_used`, `tool_order` and `file_exists` are computed for free. `llm` (a judge votes 2 of 3) and `baseline` (compare against a reference transcript) cost model calls. There are no custom-code graders. "Skill was invoked" graders can't pass without the plugin, so in two-arm runs they are reported as indicators rather than scored, which keeps `Δ` honest. The most common first finding is `Δ ≈ 0` with the skill-fired grader failing. Claude isn't choosing your skill on natural phrasing, so fix the skill's `description`.

```bash
claude plugin eval init                       # interactive: Claude proposes cases and graders
claude plugin eval .                          # run all cases, both arms
claude plugin eval . --case commit-message --runs 1 --ablation none   # fast iteration

# CI gate
claude plugin eval . --trust-plugin --json results.json --threshold 0.8 \
  --model claude-sonnet-5-5 --judge-model claude-haiku-5-5 --no-publish --max-cost-usd 20
```

Exit codes: `0` means everything scored at or above `--threshold`. `1` means a case was below the threshold, or a load, trust or option error. `2` means a partial run (cost ceiling hit or credential rejected). `Δ` never changes the exit code. Eval runs execute the plugin **on your machine, as you**. Sandboxing limits but doesn't guarantee containment, so evaluate only plugins you trust.

## Mods: customizing Claude Code itself

A **mod** is a plugin with a *hooks module*: JavaScript or TypeScript handlers listed under `modules` in `hooks/hooks.json`, which run **inside** Claude Code. Settings hooks run outside, as a shell command, HTTP call or prompt. A mod handler receives events such as `tool.call` or `ui.render` and can **observe**, **rewrite** or **answer** them. That lets a mod draw panes and bands, restyle the spinner or tool rows, hold a tool call while it asks the user something, or add a `/command` that runs code with no model turn. Some built-in features, such as `/diff`, are mods.

```javascript title="hooks/register.js"
let calls = 0
export function register(on) {
  on('tool.call', async ($, e, next) => {
    calls += 1
    $.ui.invalidate('ui.render')
    return next(e)                      // let the tool run unchanged
  })
  on('ui.render', { component: 'Spinner' }, async ($, e, next) =>
    next({ ...e, props: { ...e.props, suffix: ' · tool calls: ' + calls + '…' } }))
}
```

Mods are **not sandboxed**. They can read your env vars and secrets, see every prompt and tool call, approve tool calls before you are asked, and spend your usage. Administrators can set `allowManagedModsOnly` so only the organization's own mods run. Use a mod only when a status line, settings hook, skill or MCP server can't do the job. The mods API is still evolving, so check the current mods reference before building one.

## Plugin security

Whatever the tier (official, community or third-party), **a plugin runs code with your user privileges**:

- Hooks, monitors, MCP/LSP server processes and mod code run **outside** the sandbox and are **not** subject to permission rules.
- Claude's *tool calls* into the plugin, such as its MCP tools or a Bash call to something in its `bin/`, **are** tool calls, so permission rules and the sandbox apply.
- Skills, agents and commands enter context as instructions. They are a prompt-injection surface.
- Auto-update can change files after you reviewed them.

Review before installing. Run `claude plugin marketplace list` to see sources. Read the `/plugin` details pane's **Will install** list. Read `hooks/hooks.json`, `.mcp.json` and everything in `bin/` in the source. Run `claude --plugin-dir <dir> plugin details <name>` for the inventory. For supply-chain safety, pin `sha` on git sources or `sha256` on archives. Claude Code refuses an archive whose digest doesn't match, and refuses a marketplace using an official name from a non-Anthropic source.

:::warning Uninstall leaves files behind
`claude plugin uninstall` deletes the data dir (unless `--keep-data`). Cached plugin files stay under `~/.claude/plugins/cache/` for 14 days before a background sweep removes them. Removing a marketplace uninstalls every plugin installed from it.
:::

:::key
- A plugin is a directory of components (skills, agents, hooks, MCP/LSP servers, output styles, themes, workflows, monitors, `bin/`, mods) with an optional `.claude-plugin/plugin.json`. Only `name` is required, and it namespaces everything (`/plugin:skill`).
- Manifest paths start with `./` and stay inside the root. `commands`/`agents`/`outputStyles` replace default scans, `skills` adds, and `hooks`/`mcpServers` merge. Setting `version` pins users until you bump it.
- Use `${CLAUDE_PLUGIN_ROOT}` for bundled files, `${CLAUDE_PLUGIN_DATA}` for state that survives updates, and `userConfig` with `sensitive: true` for secrets.
- A marketplace is a catalog (`marketplace.json` with `name`, `owner`, `plugins`). Plugins install as `plugin@marketplace` at user, project or local scope. Project scope enables the plugin but each clone must still install it.
- Distribute with `extraKnownMarketplaces` + `enabledPlugins`. Restrict with managed `strictKnownMarketplaces`, `blockedMarketplaces`, `disableSideloadFlags` and managed `enabledPlugins: false`.
- `claude plugin validate --strict` checks structure. `claude plugin eval` measures behavior against a no-plugin baseline and gates CI with `--threshold`.
- Plugin hooks, servers and mods run as you, outside the sandbox. Review them like any dependency, and pin commits or digests.
:::

```quiz
[
  {"q": "Your platform team committed `\"enabledPlugins\": {\"lint-kit@acme\": true}` plus an `extraKnownMarketplaces` entry to the repo's `.claude/settings.json`. A new hire clones the repo, trusts the folder, and reports that the lint-kit skills are missing and `/plugin` shows an \"isn't installed here\" error. What is the fix?", "options": ["Move both entries to `.claude/settings.local.json` so they apply in each developer's clone", "Have each developer run `claude plugin install lint-kit@acme --scope project` once per clone", "Add `lint-kit@acme` to `strictKnownMarketplaces` so it auto-installs when the folder is trusted", "Set `defaultEnabled: true` in the plugin's `plugin.json` and push a new marketplace release"], "answer": 1, "explain": "A project-scope `enabledPlugins` entry turns the plugin on but doesn't download it. Each collaborator installs it once per clone. `strictKnownMarketplaces` is an allowlist of marketplace sources and never installs anything. `defaultEnabled` only matters for plugins that are already installed."},
  {"q": "Security wants to block one specific plugin from an otherwise approved internal marketplace on every machine. Which managed setting achieves this?", "options": ["Remove the plugin's repo from the managed `strictKnownMarketplaces` list", "Add the marketplace to `blockedMarketplaces`", "Set `\"bad-plugin@acme\": false` in managed `enabledPlugins`", "Set `disableSideloadFlags: true` in managed settings"], "answer": 2, "explain": "The allowlist and blocklist match marketplace sources, not plugin entries inside a marketplace. Blocking the marketplace would remove every plugin in it. Managed `enabledPlugins` set to false blocks that plugin at every scope. `disableSideloadFlags` only stops `--plugin-dir` and similar session sideloading."},
  {"q": "A plugin author changed the plugin's skills and pushed to the marketplace repo, but users keep getting the old version after `claude plugin update`. The manifest has `\"version\": \"1.0.0\"`. What's the most likely cause?", "options": ["Marketplaces only refresh once every 14 days, so users must wait for the next sync", "`version` pins users to that release until it changes; the author must bump it", "Skills are cached in `${CLAUDE_PLUGIN_DATA}` and must be deleted before updates apply", "Users must re-add the marketplace with `--sparse` to pull the changed skill files"], "answer": 1, "explain": "Setting `version` keeps users on that version until the author changes it. The 14 days applies to cleanup of old cached files, not to update frequency. `CLAUDE_PLUGIN_DATA` holds the plugin's runtime state, not its skill files."},
  {"q": "Your hook script needs a cache that survives plugin updates. Where should it write?", "options": ["`${CLAUDE_PLUGIN_ROOT}/cache` beside the scripts", "`${CLAUDE_PLUGIN_DATA}/cache`", "`.claude-plugin/cache` inside the plugin", "`~/.claude/skills/<plugin>/cache`"], "answer": 1, "explain": "`CLAUDE_PLUGIN_ROOT` points at the installed version directory, which changes on every update. `CLAUDE_PLUGIN_DATA` (`~/.claude/plugins/data/<id>/`) persists across updates and is removed on final uninstall unless `--keep-data` is passed."},
  {"q": "`claude plugin eval .` reports WITH 1.00, W/OUT 1.00, Δ 0.00 for a case, and the case's `tool_used: Skill` grader fails. What does this tell you?", "options": ["The plugin works perfectly and the grader is misconfigured, so the failing check can be ignored", "Claude does equally well without the plugin and isn't invoking your skill; improve its description or pick a case where it should help", "The judge model is too small to notice the difference; rerun with `--judge-model opus`", "The run hit `--max-cost-usd` and is partial, so both scores are unreliable"], "answer": 1, "explain": "A zero delta means the plugin contributed nothing to that score, and the failing skill-fired indicator shows the skill wasn't chosen. Fix triggering (usually the description) or test a case where the plugin should make a difference. A partial run would exit 2 and be flagged `partial: true`."}
]
```

```flashcards
[
  {"front": "Only required field in plugin.json", "back": "`name` (kebab-case). It namespaces every component, e.g. `/deploy-tools:deploy`, agent `deploy-tools:reviewer`."},
  {"front": "Where does plugin.json live, and what else goes in that folder?", "back": "`.claude-plugin/plugin.json`. Nothing else: skills/, agents/, hooks/ etc. go at the plugin root or they don't load."},
  {"front": "Manifest keys: replace vs add vs merge", "back": "Replace default scan: commands, agents, outputStyles, workflows, experimental.themes/monitors. Add: skills. Merge with default file: hooks, mcpServers, lspServers."},
  {"front": "CLAUDE_PLUGIN_ROOT vs CLAUDE_PLUGIN_DATA", "back": "ROOT = installed version dir (changes on update, read-only use). DATA = ~/.claude/plugins/data/<id>/ (persists across updates; deleted on last uninstall unless --keep-data)."},
  {"front": "Three plugin install scopes and their files", "back": "user → ~/.claude/settings.json; project → .claude/settings.json (committed); local → .claude/settings.local.json. Precedence local > project > user."},
  {"front": "Required fields in marketplace.json", "back": "`name`, `owner` (with `owner.name`), `plugins` (each entry needs `name` and `source`)."},
  {"front": "Settings pair to distribute plugins to a team", "back": "`extraKnownMarketplaces` (register marketplace by name with a source object) + `enabledPlugins` (`plugin@marketplace: true`)."},
  {"front": "Managed keys to lock down plugin sources", "back": "`strictKnownMarketplaces` (allowlist; [] blocks all), `blockedMarketplaces`, `disableSideloadFlags` (blocks --plugin-dir/--plugin-url/--agents), managed `enabledPlugins: false` for single plugins."},
  {"front": "claude plugin eval exit codes", "back": "0 pass (all cases ≥ --threshold); 1 below threshold or load/trust/option error; 2 partial (cost ceiling or credential rejected); Δ never affects exit code."},
  {"front": "Do permission rules and the sandbox cover plugin hooks and MCP server processes?", "back": "No. Hooks, monitors, MCP/LSP processes and mods run as you outside the sandbox. Only Claude's tool calls into the plugin (MCP tools, bin/ via Bash) go through permissions."}
]
```
