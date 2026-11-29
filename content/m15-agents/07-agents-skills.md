---
id: agents-skills
title: "Agent Skills as an architecture primitive"
minutes: 30
level: intermediate
certs: ["CCDV-F:agents", "CCDV-F:tools-mcp", "CCAR-P:solution-design", "CCAR-P:enablement", "CCAR-F:3.2"]
summary: "Use Agent Skills as portable, progressively disclosed packages of expertise: author SKILL.md with scripts and references, deploy through the Skills API, Messages API containers, the Agent SDK, Managed Agents, Claude Code and claude.ai, and decide between a skill, an MCP server and a system prompt."
---

Agent Skills are folders of instructions, scripts and resources that Claude discovers and loads **only when a task needs them**. They answer a practical scaling problem. You want an agent to know your org's procedures for financial models, brand documents, incident write-ups and data-pipeline conventions, but putting all of that in the system prompt costs tokens on every request and dilutes attention. Skills keep that knowledge out of context until it is relevant, and the same skill folder runs on every Claude surface. This lesson treats skills as an architecture component. Authoring details specific to Claude Code (frontmatter such as `allowed-tools`, `context: fork`, `$ARGUMENTS`) are covered in [skills and commands](lesson:cc-skills-commands).

## The format

```text
incident-postmortem/
├── SKILL.md              # required: YAML frontmatter + instructions
├── template.md           # loaded only when SKILL.md points to it
├── reference/
│   └── severity-matrix.md
└── scripts/
    └── timeline_from_logs.py   # executed, not read into context
```

```markdown title="incident-postmortem/SKILL.md"
---
name: incident-postmortem
description: Write blameless incident postmortems in ACME format. Use when the user asks for a postmortem, incident review, RCA, or "write up" of an outage, or provides incident logs/timelines.
---

# Incident postmortem

1. Build the timeline: run `python scripts/timeline_from_logs.py <log_dir>` and paste its table.
2. Classify severity using reference/severity-matrix.md (do not guess SEV levels).
3. Fill template.md section by section. Root cause must name a mechanism, not a person.
4. Action items: each has an owner role, a due date, and a link to a ticket placeholder.

Never include customer PII from logs; replace with [REDACTED-n].
```

Frontmatter requirements (Skills API): `name` up to 64 characters, lowercase letters, numbers and hyphens only, and it can't contain the reserved words `anthropic` or `claude`. `description` is non-empty, up to 1,024 characters, with no XML tags. **The description is the trigger.** Claude decides whether to load the skill from the name and description alone, so say *what it does and when to use it*, with the words users actually type.

## Progressive disclosure: three levels

```mermaid
flowchart LR
  L1["Level 1: name + description (always in context, tiny)"] -->|"task matches"| L2["Level 2: SKILL.md body read on demand"]
  L2 -->|"instructions point to"| L3["Level 3: bundled files read or scripts executed as needed"]
  L3 --> O["Only script OUTPUT enters context"]
```

1. **Metadata.** Every installed skill's name and description sit in the system prompt. This costs roughly a line per skill, so an agent can have dozens or hundreds of skills available.
2. **Instructions.** When a task matches, Claude reads `SKILL.md` with its file or bash tools.
3. **Resources and code.** Further files are read only if the instructions call for them. **Scripts run** in the execution environment, so their *source* never consumes context, only their output does.

Two design consequences:

- **Push detail down.** Keep `SKILL.md` a lean procedure and move large references (schemas, policy tables, examples) into separate files it links to. Anthropic's authoring guidance recommends keeping the body short (on the order of 500 lines at most) and splitting beyond that. Check the current best-practices page for exact figures.
- **Prefer scripts for deterministic work.** Parsing logs, validating a schema, computing a DCF are more reliable and cheaper as code than as instructions the model re-derives each time. The skill tells Claude *when* to run the script and how to interpret the output.

Skills need an execution environment with file access (and usually bash or code execution) to read files and run scripts. That is why the surfaces below always pair skills with a filesystem or container.

## Where skills run

| Surface | How skills get there | Notes |
|---|---|---|
| **Claude API (Messages)** | `container={"skills": [...]}` plus the code execution tool | Anthropic skills (`pptx`, `xlsx`, `docx`, `pdf`) or custom `skill_...` IDs; up to 20 per request; generated files come back as file IDs for the Files API |
| **Skills API** | `POST /v1/skills`, versions under `/v1/skills/{id}/versions` | Workspace-scoped custom skills, versioned. Out of beta, no beta header |
| **Agent SDK** | Filesystem: `.claude/skills/<name>/SKILL.md` (project) and `~/.claude/skills/` (user), loaded via `setting_sources`; `skills=` option scopes them | Include `"Skill"` if you pass an explicit `tools` list; `AgentDefinition.skills` preloads skills into a subagent |
| **Managed Agents** | Agent `skills` array (`{type: "anthropic"/"custom", skill_id, version}`), or `.claude/skills/` in a mounted GitHub repo, scanned at session start | Max 500 skills per session; repo skills are part of your trust boundary |
| **Claude Code** | `.claude/skills/`, `~/.claude/skills/`, plugins | Also user-invocable as `/skill-name` ([skills and commands](lesson:cc-skills-commands)) |
| **claude.ai / Desktop / Cowork** | Built-in document skills; custom skills uploaded or provisioned by admins | Covered in [connectors and skills in the apps](lesson:apps-connectors-skills) |

### Skills API and Messages API

```python title="publish_skill.py"
import anthropic
from anthropic.lib import files_from_dir

client = anthropic.Anthropic()

skill = client.skills.create(files=files_from_dir("skills/incident-postmortem"))
print(skill.id, skill.latest_version_id)          # skill_01..., skver_...

# Later: a new version must contain the COMPLETE file set
client.skills.versions.create(skill_id=skill.id, files=files_from_dir("skills/incident-postmortem"))
```

```python title="use_skill_messages_api.py"
response = client.beta.messages.create(
    model="claude-opus-5-5", max_tokens=16000,
    betas=["code-execution-2025-08-25"],
    container={"skills": [
        {"type": "custom", "skill_id": SKILL_ID, "version": "latest"},
        {"type": "anthropic", "skill_id": "docx", "version": "latest"},
    ]},
    tools=[{"type": "code_execution_20260521", "name": "code_execution"}],
    messages=[{"role": "user", "content": "Write the postmortem for the 11/27 checkout outage. Logs attached."}],
)
```

:::note Version pinning
`"version": "latest"` floats. For production, pin a specific version so a skill edit can't silently change agent behaviour, and promote new versions through your eval gate, just as you would pin a Managed Agents agent version. The exact tool type and beta flag for code execution change over time, so check current docs.
:::

### Agent SDK

```python title="sdk_skills.py"
opts = ClaudeAgentOptions(
    cwd="/srv/repos/platform",
    setting_sources=["project"],                 # loads <cwd>/.claude/skills/*
    skills=["incident-postmortem", "runbook-writer"],   # scope which skills the main agent may use
    allowed_tools=["Read", "Grep", "Glob", "Bash(python scripts/*)"],
)
```

With `setting_sources=[]` the app is hermetic and loads no filesystem skills. That is useful for reproducible evals, but remember it also drops CLAUDE.md and project hooks ([Agent SDK](lesson:agents-agent-sdk)).

### Managed Agents

```python title="managed_skills.py"
agent = client.beta.agents.create(
    name="SRE assistant", model="claude-opus-5-5",
    system="You help SREs run incident reviews.",
    tools=[{"type": "agent_toolset_20260401",
            "default_config": {"permission_policy": {"type": "auto"}},
            "configs": [{"name": "web_search", "enabled": False}, {"name": "web_fetch", "enabled": False}]}],
    skills=[{"type": "custom", "skill_id": SKILL_ID, "version": "3"},
            {"type": "anthropic", "skill_id": "xlsx"}],
)
```

Skills need the `read` tool, so a session override that clears `tools` while skills are attached is rejected. Repository skills (`.claude/skills/<name>/SKILL.md`, one level deep) are scanned **once at session start**, and commits pushed mid-session aren't picked up ([Managed Agents](lesson:agents-managed)).

## Designing reusable organisational skills

Skills are how an organization turns tribal knowledge into something every agent and employee can use. Treat them like a shared library.

| Principle | Practice |
|---|---|
| **One job per skill** | `brand-docx`, `quarterly-forecast-xlsx` and `incident-postmortem` beat a single `company-knowledge` mega-skill. Narrow skills trigger precisely and compose |
| **Descriptions written for routing** | State the trigger contexts and file types, and include key terms users say. Test that similar skills don't steal each other's tasks |
| **Procedures, not essays** | Numbered steps, decision points, explicit "never" rules. Explain *why* where it changes behaviour |
| **Deterministic parts in code** | Validation, formatting, calculations in `scripts/`; the skill instructs when to run them and how to read failures |
| **Examples and templates as files** | A `template.md` or golden example beats a paragraph of description |
| **Versioned and owned** | Each skill has an owner, a changelog and pinned versions in production agents |
| **Evaluated** | Each skill has trigger tests (should and shouldn't load) and output-quality cases. Wire them into CI per [Evals in a Claude Code-based SDLC](lesson:evals-claude-code-sdlc) |
| **Distributed centrally** | Through the Skills API for API and Managed Agents, plugins and repos for Claude Code ([plugins](lesson:cc-plugins)), admin provisioning for the apps |

:::warning Skills are executable trust
A skill is instructions plus code that runs with the agent's tools. A malicious or careless skill can exfiltrate data or run unintended commands. Install skills only from trusted sources, review `scripts/` like any dependency, restrict who can publish org skills, and audit `.claude/skills/` in repositories that accept external contributions, especially when they are mounted into Managed Agents sessions with bash or web access ([prompt injection](lesson:sec-prompt-injection)).
:::

## Skills vs MCP vs system prompt

These solve different problems, and mature agents use all three:

| | **System prompt** | **Skill** | **MCP server** |
|---|---|---|---|
| Provides | Identity, invariant rules, always-on context | *Procedural knowledge*: how to do a kind of task well, plus scripts and resources | *Capabilities and data*: tools to act on external systems, resources to read |
| Loaded | Every request | Metadata always; body and files on demand | Tool definitions (deferrable via tool search); calls at runtime |
| Context cost | Paid every turn | Near zero until used | Schemas per tool, plus results |
| Changes | Redeploy the prompt | Version the folder | Deploy the server |
| Needs | Nothing | File access and execution environment | A running server, auth, network |
| Example | "You are ACME's support agent. Never discuss pricing exceptions." | "How to write an ACME postmortem" with a timeline script | `pagerduty.get_incident`, `datadog.query_logs` |

Rules of thumb:

- **Rules that must hold on every turn** go in the system prompt, or better, in code or hooks if they are compliance-critical ([agent loop design](lesson:agents-loop-design)).
- **Know-how that applies to some tasks** goes in a skill.
- **Access to live systems** goes through MCP or tools. A skill can *teach* Claude how to use those MCP tools well, for example "query Datadog with these filters, then...".
- **Don't fake a capability with a skill.** A skill containing an API key and `curl` commands is a worse, less secure MCP server.

The full MCP-vs-tools-vs-skills decision guide, including registries and connectors, is in [MCP integration](lesson:mcp-integration).

```mermaid
flowchart TB
  Q{"What do you need to add?"} -->|"always-true rule / persona"| SP[System prompt or hook]
  Q -->|"how to do a task type well"| SK[Skill]
  Q -->|"access to an external system"| MCP[MCP server / tool]
  SK -.->|"teaches use of"| MCP
```

:::exam What gets tested
CCDV-F and CCAR-P test the *choice*. Recurring knowledge for some tasks is a skill (progressive disclosure, low context cost). Live data or actions is MCP. Invariant rules go in the system prompt, or in hooks when they must be guaranteed. Expect distractors that stuff a 40-page procedure manual into the system prompt, or build an MCP server to deliver static instructions. On CCAR-F 3.2, Claude Code skill configuration (`context: fork`, `allowed-tools`) appears in a Claude Code framing, covered in its own lesson.
:::

:::key Key takeaways
- A skill is a folder: `SKILL.md` (name and description frontmatter plus a procedure) with optional references and scripts.
- Progressive disclosure: metadata always loaded, body on demand, files and scripts as needed. Script source never enters context, only its output does.
- The description is the routing signal. Write it with trigger contexts and user vocabulary.
- One skill format runs everywhere: Messages API containers (with code execution), the Skills API (versioned), Agent SDK (filesystem and `skills`), Managed Agents (`skills` array or repo), Claude Code and claude.ai.
- Treat org skills as a versioned, owned, evaluated, centrally distributed library, and as executable trust.
- System prompt for invariants, skills for task know-how, MCP for capabilities. They complement each other.
:::

```quiz
[
  {"q": "An enterprise wants its agent to follow a 60-page financial-modelling procedure, needed in about 10% of requests. What is the best home for it?",
   "options": ["The system prompt, so it is always available to the model", "An MCP server that returns the procedure text on request", "A skill with lean SKILL.md, reference files, scripts", "A fine-tuned model trained on the full procedure manual"],
   "answer": 2,
   "explain": "Progressive disclosure keeps the procedure out of context until it is relevant. The system prompt would pay for it on every request, and MCP is for capabilities and live data."},
  {"q": "What determines whether Claude loads a skill for a task?",
   "options": ["Its name and description, kept in context as metadata", "A keyword match against the SKILL.md body text", "The skill's order in the container's skills list", "An explicit /skill command the user has to type"],
   "answer": 0,
   "explain": "Only metadata is always loaded. The model decides from the description whether the full instructions are worth reading."},
  {"q": "Why put deterministic logic, like schema validation, in a skill's scripts folder instead of its instructions?",
   "options": ["Scripts are loaded into context more efficiently than markdown", "Code runs reliably and only its output enters context", "Instructions inside SKILL.md are limited to 50 lines", "The Skills API rejects skills that have no scripts"],
   "answer": 1,
   "explain": "Executed code is more reliable than re-deriving logic from prose, and its source doesn't consume tokens."},
  {"q": "Using skills via the Messages API, what else is required?",
   "options": ["The MCP connector beta, with an mcp_toolset entry added", "The code execution tool and a container skills list", "A Managed Agents environment and an active running session", "The memory tool, so the skill files can be stored there"],
   "answer": 1,
   "explain": "Skills run inside the code-execution container. The container parameter selects them, and the code execution tool executes them."},
  {"q": "A team packages an internal API key and curl commands into a skill so agents can create tickets. What is the main problem?",
   "options": ["Skills cannot contain shell commands of any kind", "It ships a secret and fakes a capability MCP should own", "The description field is too short to explain the commands", "Skills can only be used with Anthropic's own models"],
   "answer": 1,
   "explain": "Access to external systems belongs in an MCP server or tool with proper credential handling, such as vaults. A skill can teach how to use that tool."}
]
```

```flashcards
[
  {"front": "Minimum skill structure", "back": "A folder containing SKILL.md with YAML frontmatter (name, description) and markdown instructions. Optional reference files and scripts."},
  {"front": "Progressive disclosure levels", "back": "1: name and description always in context. 2: SKILL.md body read when relevant. 3: bundled files read or scripts executed as needed."},
  {"front": "Skill name constraints (Skills API)", "back": "Up to 64 chars, lowercase letters, numbers and hyphens. No reserved words 'anthropic' or 'claude'. Description up to 1,024 chars, no XML tags."},
  {"front": "Skills on the Messages API", "back": "container={'skills': [{type, skill_id, version}]} plus the code execution tool. Up to 20 skills per request."},
  {"front": "Skills in Managed Agents", "back": "Agent skills array (anthropic or custom, max 500 per session) or a mounted repo's .claude/skills/<name>/ scanned at session start."},
  {"front": "Skills in the Agent SDK", "back": "Filesystem .claude/skills loaded via setting_sources. The skills option scopes them. Include 'Skill' in an explicit tools list."},
  {"front": "Skill vs MCP vs system prompt", "back": "Skill: task know-how on demand. MCP: capabilities and live data. System prompt: invariant identity and rules (hooks if they must be guaranteed)."},
  {"front": "Why pin skill versions in production?", "back": "'latest' floats. Pinning prevents silent behaviour changes, and new versions are promoted through eval gates."}
]
```
