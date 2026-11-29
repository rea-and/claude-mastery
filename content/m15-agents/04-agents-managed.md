---
id: agents-managed
title: "Claude Managed Agents"
minutes: 45
level: advanced
certs: ["CCDV-F:agents", "CCDV-F:security", "CCAR-P:solution-design", "CCAR-P:integration", "CCAR-P:governance"]
summary: "Design, configure and operate agents on Claude Managed Agents: versioned agents, environments, sessions and event streams, vault credentials, permission policies, rubric-graded outcomes, multiagent rosters and dynamic workflows, scheduled deployments, memory stores, ant apply, and when to choose it over a self-hosted harness."
---

Claude Managed Agents is Anthropic's hosted agent harness. The agent loop runs on Anthropic's orchestration layer. Tools execute in a per-session container (Anthropic's cloud, or a self-hosted sandbox you run). You configure the agent through the API and drive it with events. You don't write a loop, manage containers, implement compaction, or store OAuth tokens. In exchange you adopt a specific object model, and getting it wrong (for example, creating an agent on every request) is the most common mistake. Managed Agents is in beta under the `managed-agents-2026-04-01` header, which the SDKs set automatically on `client.beta.*` calls.

## The object model

```mermaid
flowchart LR
  A["Agent (versioned config): model, system, tools, mcp_servers, skills, multiagent"] --> S["Session"]
  E["Environment (container template): cloud or self_hosted, networking, packages"] --> S
  V["Vault: credentials"] -->|"vault_ids at create"| S
  R["Resources: files, GitHub repos, memory stores"] -->|"attached at startup"| S
  S <-->|"events in / event stream out"| C["Your client"]
  S --> K["Container: where tools execute"]
```

| Object | Endpoint | Lifecycle |
|---|---|---|
| **Agent** | `/v1/agents` | Create **once**, update in place. Every change creates a new immutable **version** |
| **Environment** | `/v1/environments` | Reusable container template: `config.type` `cloud` or `self_hosted`, networking, packages |
| **Session** | `/v1/sessions` | One run: references agent (and version) and environment; emits an event stream |
| **Vault** | `/v1/vaults` | Credential store, attached to sessions via `vault_ids` (create-only) |
| **Container** | (none) | Where `bash`, file ops and code run. **The loop does not run here** |

### The mandatory flow: agent once, session every run

```python title="setup_once.py"
import anthropic
client = anthropic.Anthropic()

env = client.beta.environments.create(
    name="support-env",
    config={"type": "cloud",
            "networking": {"type": "limited", "allow_mcp_servers": True,
                           "allowed_hosts": ["api.internal.example.com"]}},
)

agent = client.beta.agents.create(
    name="Support Resolver",
    model={"id": "claude-opus-5-5", "effort": "high"},
    system="You resolve customer issues. Verify identity before any account action...",
    tools=[
        {"type": "agent_toolset_20260401",
         "default_config": {"permission_policy": {"type": "auto"}},
         "configs": [{"name": "web_fetch", "enabled": False},
                     {"name": "web_search", "enabled": False}]},
        {"type": "mcp_toolset", "mcp_server_name": "zendesk"},          # defaults to always_ask
        {"type": "custom", "name": "process_refund",
         "description": "Refund an order for the verified customer (USD).",
         "input_schema": {"type": "object",
                          "properties": {"order_id": {"type": "string"}, "amount": {"type": "number"}},
                          "required": ["order_id", "amount"]}},
    ],
    mcp_servers=[{"type": "url", "name": "zendesk", "url": "https://mcp.zendesk.example.com/mcp"}],
)
save_config(agent_id=agent.id, agent_version=agent.version, environment_id=env.id)
```

```python title="per_request.py"
session = client.beta.sessions.create(
    agent={"type": "agent", "id": AGENT_ID, "version": AGENT_VERSION},   # pinned
    environment_id=ENV_ID,
    vault_ids=[tenant_vault_id],
    title=f"ticket-{ticket.id}",
    budget={"type": "limit", "max_list_cost": {"amount": "300", "currency": "USD"}},  # $3.00
    initial_events=[{"type": "user.message",
                     "content": [{"type": "text", "text": ticket.body}]}],
)
print(f"https://platform.claude.com/workspaces/default/sessions/{session.id}")
```

:::pitfall The number-one Managed Agents bug
Calling `agents.create()` on every request or cron tick piles up orphaned agents, adds create latency, and defeats versioning. `model`, `system`, `tools`, `mcp_servers` and `skills` belong on the **agent**, never as top-level `sessions.create()` fields. To change behaviour, call `agents.update()` (`POST /v1/agents/{id}`), which creates a new version, or use a session-local `agent_with_overrides` for one experimental session.
:::

### Versioning

- Every update that changes the agent bumps an integer `version`. History is append-only.
- A session referenced by string ID gets the **latest** version at creation. `{type: "agent", id, version}` **pins** it.
- Running sessions keep their pinned version, so you can update safely, **A/B test** versions side by side, and **roll back** by pinning new sessions to the previous version.
- Passing `version` on update gives optimistic concurrency: a mismatch returns 409.
- `agent_with_overrides` replaces `model`, `system`, `tools`, `mcp_servers` or `skills` for one session without creating a version. Overrides replace fields **wholesale**. A `model` override drops the agent's `effort` unless you restate it.
- Archive is **permanent** (no unarchive) and blocks new sessions. Never archive production resources as routine cleanup.

## Config as code with `ant apply`

The recommended split is **CLI for the control plane, SDK for the data plane**. Agents, environments, skills, memory stores, vaults (as containers only) and deployments live as files in your repo. `ant apply` prints a plan, creates or updates what differs, and records IDs in `claude-lock.json`, which you commit.

```markdown title="agents/support-resolver.md"
---
name: Support Resolver
model: {id: claude-opus-5-5, effort: high}
tools:
  - type: agent_toolset_20260401
    default_config: {permission_policy: {type: auto}}
    configs:
      - {name: web_fetch, enabled: false}
      - {name: web_search, enabled: false}
skills: [../skills/refund-policy]
---

You resolve customer issues. Verify identity before any account action...
```

```bash
ant apply --dry-run agents environments          # on pull requests: show the plan
ant apply --yes agents environments              # on merge to main: the merge is the approval
SID=$(ant beta:sessions create --agent "$(jq -r '.resources["./agents/support-resolver.md"].id' claude-lock.json)" \
      --environment-id "$ENV_ID" --title smoke --transform id -r)
```

Editing the file and re-applying creates a new agent version. Credentials, uploaded files and sessions are not managed by `ant apply`. A resource created another way can't be adopted: describing it in a file creates a duplicate.

## Environments and networking

| `networking.type` | Behaviour |
|---|---|
| `unrestricted` | Full egress (minus a safety blocklist) |
| `limited` | Deny by default. Opt in with `allowed_hosts`, `allow_package_managers`, `allow_mcp_servers` |

Under `limited`, `allowed_hosts` also bounds the server-run `web_search`/`web_fetch` tools, and MCP server hosts must be allowed or session creation fails with a 400. Self-hosted environments (`config.type: "self_hosted"`) keep the loop at Anthropic but run tools in your infrastructure through an outbound-polling worker. Use them for data that can't leave your VPC. Some features (repo mounts, `environment_variable` vault credentials) are cloud-only.

## Sessions and event streams

The session lifecycle is `rescheduling -> running <-> idle -> terminated`. **`terminated` doesn't mean failure.** Fetch the session to distinguish completion from an unrecoverable error. Errors arrive as `session.error` events.

| You send | Purpose |
|---|---|
| `user.message` | A turn of conversation or work |
| `user.define_outcome` | Start rubric-graded work (see Outcomes) |
| `user.tool_confirmation` | Allow or deny a paused tool call (`tool_use_id` = the **event** ID `sevt_...`) |
| `user.custom_tool_result` | Return your custom tool's output |
| `user.interrupt` | Stop the current work |
| `system.message` | Append operator-level context between turns |

| You receive (selected) | Meaning |
|---|---|
| `agent.message`, `agent.thinking` | Text output; thinking progress (no content) |
| `agent.tool_use` / `agent.mcp_tool_use` | A tool call, with `evaluated_permission` `allow`/`ask`/`deny` |
| `agent.custom_tool_use` | Your tool was called; the session goes idle until you answer |
| `session.status_idle` | Stopped. Check `stop_reason`: `end_turn`, `requires_action` (waiting on you), `budget_reached` |
| `span.outcome_evaluation_*` | Grader progress |
| `session.thread_*`, `agent.thread_message_*` | Multiagent activity |
| `workflow_run.*` | Dynamic workflow run lifecycle |

```python title="drain.py"
def run(session_id: str):
    with client.beta.sessions.events.stream(session_id=session_id) as stream:   # open BEFORE sending
        for ev in stream:
            if ev.type == "agent.message":
                emit_text(ev)
            elif ev.type == "agent.custom_tool_use" and ev.name == "process_refund":
                result = refunds.execute(ev.input)          # your code holds the credential
                client.beta.sessions.events.send(session_id=session_id, events=[{
                    "type": "user.custom_tool_result", "custom_tool_use_id": ev.id,
                    "content": [{"type": "text", "text": json.dumps(result)}]}])
            elif ev.type in ("agent.tool_use", "agent.mcp_tool_use") and ev.evaluated_permission == "ask":
                client.beta.sessions.events.send(session_id=session_id, events=[{
                    "type": "user.tool_confirmation", "tool_use_id": ev.id,
                    "result": "allow" if approver.approve(ev) else "deny"}])
            elif ev.type == "session.status_idle" and ev.stop_reason.type != "requires_action":
                break
            elif ev.type == "session.status_terminated":
                break
```

Operational rules:

- **Stream first.** The stream delivers only events after it opens. Open it, then send.
- **No replay on SSE.** On every reconnect, open the stream, list past events (`sessions.events.list`), dedupe by event ID, then resolve any pending tool confirmation or custom tool result. Otherwise a disconnect during a pending call deadlocks the session.
- **Messages queue.** You can send while `running` or `idle`. Exceptions: at `requires_action` or `budget_reached` only *settle* events (confirmations, results, interrupt) are accepted.
- **Webhooks** notify you of state changes without polling. For inspection, every session has a live trace in the Console session viewer ([observability](lesson:evals-observability)).
- **Built in:** automatic compaction, prompt caching, and thinking on by default.
- **Large tool outputs** over 100,000 characters are offloaded to a sandbox file automatically, with a truncated preview returned.

### Budgets

`budget: {type: "limit", max_list_cost: {amount: "2500", currency: "USD"}}` is a hard, platform-enforced cap. The amount is in **cents as an integer string**, so `"2500"` is $25.00. It is priced at public list rates: tokens, web searches at $10 per 1,000, and $0.08 per session-hour. At the cap the session **pauses** (`idle`, `stop_reason: budget_reached`). It is not terminated, and raising or removing the budget resumes it. The budget is set at creation only: it can later be changed or removed, but never added. This is separate from the Messages API's advisory `task_budget`.

## Tools and permission policies

Three tool kinds: the prebuilt **agent toolset** `agent_toolset_20260401` (`bash`, `read`, `write`, `edit`, `glob`, `grep`, `web_fetch`, `web_search`), **MCP toolsets** (`mcp_toolset` referencing a declared server), and **custom tools** your application executes.

| `permission_policy` | Behaviour | Default for |
|---|---|---|
| `always_allow` | Runs automatically | Agent toolset |
| `always_ask` | Session pauses (`requires_action`) until a `user.tool_confirmation` | MCP toolsets |
| `auto` | The server evaluates each call (tool, input, session content) and **runs it, denies it as high-risk, or pauses for approval** | Neither; set it explicitly (recommended for the agent toolset) |

```json
{"type": "agent_toolset_20260401",
 "default_config": {"permission_policy": {"type": "auto"}},
 "configs": [
   {"name": "bash", "permission_policy": {"type": "always_ask"}},
   {"name": "web_search", "enabled": false},
   {"name": "web_fetch", "enabled": false}]}
```

Design guidance:

- **Start with the web tools off.** A bare toolset enables all eight. Turn on `web_search`/`web_fetch` only when needed, with `allowed_domains`.
- **`auto` is not a human checkpoint.** A call judged safe runs before anyone sees it. If a person must review calls before they run, use `always_ask` on that tool.
- **What `auto` trusts.** Text in `user.message` counts as *your intent* and can lead the evaluator to allow a call. The same words in a tool result, a fetched page or another thread carry no such weight. If you relay untrusted end-user text as `user.message`, put `always_ask` on the tools that end user shouldn't run unreviewed ([prompt injection](lesson:sec-prompt-injection)).
- Leave MCP toolsets at `always_ask` unless the owner explicitly wants fewer approvals. Allowlist individual MCP tools with `default_config: {enabled: false}` plus per-tool `configs`.
- **Custom tools have no permission policy**, because you execute them. They are the right place for actions whose credentials or policy checks must stay in your code (refund limits, ownership checks).

## Vault credentials

The agent declares MCP servers by `{type: "url", name, url}`, **without auth**. Credentials live in **vaults** and attach to sessions with `vault_ids`.

| Credential type | Keyed by | Behaviour |
|---|---|---|
| `mcp_oauth` | `mcp_server_url` | Injected by an Anthropic-side proxy, auto-refreshed via the `refresh` block |
| `static_bearer` | `mcp_server_url` | Static token for an MCP server |
| `environment_variable` | `secret_name` | The sandbox sees an **opaque placeholder**; the real value is substituted **at egress** into headers and/or body, only for `allowed_hosts` |

Why it matters: **credentials never enter the sandbox**, so code the agent writes, even under prompt injection, can't read them (unless a trusted host echoes them back). Limits: 20 active credentials per vault, secrets are write-only, and keys (`mcp_server_url`, `secret_name`) are immutable. One vault per tenant is the usual multi-tenant pattern. Never put keys in system prompts or messages, because they persist in event history ([secrets](lesson:sec-secrets-data)).

## Outcomes: rubric-graded work

An **outcome** turns a session from conversation into work. You state what "done" means as a rubric, and the harness runs **iterate, grade, revise**. A **separate grader with its own context window** scores each iteration per criterion and feeds gaps back. This is the evaluator-optimizer pattern ([workflow patterns](lesson:agents-patterns)) as a platform feature.

```python title="outcome.py"
RUBRIC = """# DCF model rubric
- Output is a single costco_dcf.xlsx in /mnt/session/outputs/
- Revenue projections use at least 5 years of historical data, cited
- WACC inputs (risk-free rate, beta, ERP) are listed with sources
- Sensitivity table varies WACC and terminal growth
- No #REF!/#DIV/0! errors; all formulas live (not pasted values)
"""
client.beta.sessions.events.send(session_id=session.id, events=[{
    "type": "user.define_outcome",
    "description": "Build a DCF model for Costco in .xlsx",
    "rubric": {"type": "text", "content": RUBRIC},     # or {"type": "file", "file_id": ...}
    "max_iterations": 5,                               # default 3, max 20
}])
```

- `span.outcome_evaluation_end.result` is one of `satisfied`, `needs_revision`, `max_iterations_reached`, `failed` (rubric and task contradict) or `interrupted`.
- Write **explicit, independently gradeable criteria**. "CSV has a numeric price column" works; "looks good" does not. Vague criteria make noisy loops. Rubric craft is covered in [grading](lesson:evals-grading).
- Use outcomes for **one deliverable** (a report, a PR, a dataset). Use plain `user.message` for Q&A, support conversations, or work that changes records in external systems.
- Deliverables land in `/mnt/session/outputs/`. Fetch them with the Files API scoped to the session.
- One outcome at a time. Don't send "keep going" messages. Keep your idle-break logic on `session.status_idle` (not `requires_action`), not on the evaluation event.

## Multiagent sessions and dynamic workflows

A coordinator can delegate within one session. All agents **share the container filesystem**, but each runs in its own **thread**: an isolated context with its own model, prompt and tools. Threads persist, so the coordinator can follow up with a subagent and it remembers its prior turns.

```python title="research_lead.py"
worker = client.beta.agents.create(
    name="Web researcher",
    description="Fast, low-cost, read-only researcher. Give it ONE well-scoped question; "
                "it reports findings with a source URL for every claim.",
    model="claude-haiku-5-5",
    system="Answer exactly the question given. Report concise findings with source URL and date per claim.",
    tools=[{"type": "agent_toolset_20260401",
            "default_config": {"enabled": False, "permission_policy": {"type": "auto"}},
            "configs": [{"name": n, "enabled": True} for n in ("read", "grep", "web_search", "web_fetch")]}],
)
lead = client.beta.agents.create(
    name="Research lead",
    model="claude-opus-5-5",
    system=("Plan the work. Delegate each independent, reading-heavy question to Web researcher, "
            "several in parallel, one self-contained task each with the output format. When there are "
            "more questions than a few spawns can cover, start a workflow run. Keep verification and "
            "final synthesis yourself."),
    tools=[{"type": "agent_toolset_20260401",
            "default_config": {"permission_policy": {"type": "auto"}},
            "configs": [{"name": n, "enabled": True} for n in ("web_search", "web_fetch")]}],
    multiagent={"type": "multiagent_20261001",
                "subagents": {"type": "enabled", "predefined_agents": [worker.id, {"type": "self"}],
                              "inline_agents": {"type": "disabled"}},
                "workflows": {"type": "enabled", "predefined_agents": [worker.id],
                              "inline_agents": {"type": "disabled"}}},
)
```

| Mechanism | What it is | Use for |
|---|---|---|
| **Roster** (`subagents.predefined_agents`) | Up to 20 agents (one `self`), each spawnable many times. The coordinator gets `list_agents` and `send_to_agent` tools | Parallel research; specialists with narrow prompts and tools; cheap workers (`claude-haiku-5-5`/`claude-sonnet-5-5`) under an Opus lead |
| **Dynamic workflows** (`workflows`) | The agent writes a program that runs many agents in phases, executed in the background as a **workflow run** (`workflow_run.*` events) | Hundreds of documents, many sources, the same step across many items; more pieces than 25 child threads |
| **Advisor** (`advisor: {type: "enabled", model}`) | The primary thread consults a stronger model mid-turn | Planning, getting unstuck, pre-finish review without delegation |

Rules worth remembering: **one level of delegation** (a roster member can't have its own `multiagent`); at most **25 child threads** per session; **one shared budget** across threads; subagents see **none of the coordinator's conversation**, so every task carries its own paths, constraints and output format; web domain allowlists **intersect** down the chain. Write each roster agent's `name` and `description` *for the coordinator to read*, because that is how it chooses whom to spawn. With workflows on, always set a session budget and add a system-prompt line saying when to start a run.

Don't add checker or voter agents to a one-question-at-a-time agent (Q&A, support). Every extra pass multiplies the cost of every answer. For accuracy, give it the right tools and documents and raise its effort instead. Coordinator design in general is covered in [multi-agent architecture](lesson:agents-multi-agent).

## Scheduled deployments

A **deployment** fires a session on a cron schedule. It bundles agent, environment, resources, vaults, optional budget and the `initial_events` for each run.

```python title="deploy.py"
deployment = client.beta.deployments.create(
    name="Nightly dependency audit",
    agent=AGENT_ID, environment_id=ENV_ID,
    initial_events=[{"type": "user.define_outcome",
                     "description": "Audit dependencies for new CVEs; write findings.md",
                     "rubric": {"type": "text", "content": AUDIT_RUBRIC}}],
    schedule={"type": "cron", "expression": "30 4 * * *", "timezone": "Europe/Rome"},
    budget={"type": "limit", "max_list_cost": {"amount": "500", "currency": "USD"}},
)
print(deployment.schedule.upcoming_runs_at)      # verify the cron parses as intended
client.beta.deployments.run(deployment.id)        # manual run to test before relying on the schedule
```

- Every trigger writes a **deployment run** (`drun_`) record, success or failure. Audit with `deployment_runs.list(deployment_id=..., has_error=True)`.
- Cron uses wall-clock matching in the IANA timezone. On DST change days, times that don't exist are **skipped** and times that occur twice **fire twice**. Avoid 1-3 AM local, or use UTC.
- `pause` stops future triggers (missed runs are not backfilled on unpause). `archive` is terminal. Unrecoverable creation errors (archived environment, missing vault) record a failed run and **auto-pause**. Rate-limited triggers are not retried.
- **No client is attached** when a run fires. Any tool that pauses for approval (`always_ask`, or `auto` without a determination) waits forever unless a webhook handler answers it. Design scheduled agents so they don't need approvals, or wire a `session.status_idled` webhook.
- A deployment's budget can be cleared and re-added (unlike a session's), and changes apply from the next fired session.

## Memory stores

By default each session starts with no memory of earlier ones. A **memory store** (`memstore_...`, beta header `agent-memory-2026-07-22`, set by the SDK) is a workspace-scoped collection of small text files that persists across sessions.

```python title="memory.py"
store = client.beta.memory_stores.create(
    name="Customer Preferences",
    description="Per-customer communication preferences and prior resolutions. Check before replying.",
)
session = client.beta.sessions.create(
    agent=AGENT_ID, environment_id=ENV_ID,
    resources=[{"type": "memory_store", "memory_store_id": store.id,
                "access": "read_write",
                "instructions": "Record durable preferences only; never record payment data."}],
)
```

- Mounted at `/mnt/memory/<store-name>/`. The agent uses its normal file tools, and a note about the mount is injected into the system prompt.
- Attach at session **create** only, maximum 8 stores per session. A common layout is one read-only shared reference store plus one read-write store per user.
- Every mutation creates an immutable **memory version** (`memver_...`) with an actor, for auditing, rollback and **redaction** (scrub content but keep the audit trail, for leaked secrets, PII or deletion requests).
- Host-side updates support optimistic concurrency with a `content_sha256` precondition (409 on conflict).
- **Never store credentials in memory.** They replay into every future session. Use vaults.

## When to choose Managed Agents vs a self-hosted harness

| Factor | Managed Agents | Agent SDK / own loop |
|---|---|---|
| Loop and sandbox operations | Anthropic runs them | You run containers, scaling, session storage |
| Credentials | Vaults with egress injection; never in the sandbox | You build the secret-handling boundary |
| Built-ins | Versioned agents, outcomes and grader, multiagent threads, workflows, schedules, memory stores, budgets, Console traces | Claude Code's tools, hooks, skills, local filesystem semantics |
| Custom enforcement | Permission policies, custom tools in your code | Hooks with arbitrary in-process logic at every lifecycle event |
| Data residency and VPC | `inference_geo` pin; self-hosted sandboxes for tool execution | Full control |
| Runtime | API from any language, `ant` CLI | Python/TypeScript process (or `claude -p`) |
| Choose when | Long-running or scheduled autonomous work, multi-tenant products that don't want sandbox ops, teams that want config-as-code | You need deep in-process interception (hooks on every event), local repos and dev machines, or existing Claude Code configuration |

:::exam What gets tested
CCDV-F and CCAR-P scenarios test the object model and its operational consequences: create the agent once and pin versions for rollback and A/B tests; MCP auth goes in vaults, not agent config; `always_ask` vs `auto` for human review; outcomes need gradeable rubrics; scheduled runs can't answer approvals without a webhook; memory stores are not for secrets; budgets pause rather than terminate. A typical distractor passes `model`/`system` to `sessions.create()`, or archives agents for cleanup.
:::

:::key Key takeaways
- Agent (versioned config, created once), environment (container template) and session (one run with an event stream). The loop runs at Anthropic and tools run in the container.
- Pin `{type: "agent", id, version}` for reproducibility, rollback and A/B tests. Update in place, and manage config as code with `ant apply` and a committed `claude-lock.json`.
- Permission policies: `always_allow` (toolset default), `always_ask` (MCP default, the true human gate), `auto` (server-evaluated: run, deny, or pause).
- Vaults keep credentials out of the sandbox: `mcp_oauth` with auto-refresh, and `environment_variable` substituted at egress for allowed hosts.
- Outcomes run iterate-grade-revise with an independent grader against explicit criteria, for single deliverables.
- Multiagent: shared filesystem, isolated threads, one delegation level, 25 child threads, one shared budget. Dynamic workflows handle many-piece work in background runs.
- Deployments run on cron with auditable runs and auto-pause on unrecoverable errors. Memory stores persist versioned, redactable knowledge across sessions.
:::

```quiz
[
 {
  "q": "A developer's code calls client.beta.agents.create() at the start of every API request, then creates a session. What is the main problem?",
  "options": [
   "Sessions can't use an agent created that second",
   "It piles up orphaned agents and defeats versioning",
   "Each agent expires after one session anyway",
   "It bypasses the vault, so MCP auth is lost"
  ],
  "answer": 1,
  "explain": "Agents are persisted, versioned configs. Creation belongs in setup or ant apply, not in the hot path."
 },
 {
  "q": "Compliance requires that a human approve every outbound email the agent sends through an MCP server. Which policy should the email tool use?",
  "options": [
   "auto, so the server decides which emails are safe",
   "always_allow plus a prompt rule",
   "always_ask permission policy on the email tool",
   "No policy; rely on a reviewer reading the Console"
  ],
  "answer": 2,
  "explain": "Only always_ask guarantees a pause for human confirmation. auto may run calls it judges safe without anyone seeing them."
 },
 {
  "q": "Where should the OAuth token for a hosted Linear MCP server be configured?",
  "options": [
   "As authorization_token in the agent's mcp_servers entry",
   "In the system prompt for the agent to pass",
   "An mcp_oauth credential in a vault, via vault_ids",
   "In a memory store file mounted read-only for the agent"
  ],
  "answer": 2,
  "explain": "Agent mcp_servers entries carry no auth. Vaults hold credentials, auto-refresh OAuth tokens and inject them through a proxy so the sandbox never sees them."
 },
 {
  "q": "A scheduled deployment runs nightly, but sessions sit idle forever. The agent uses an MCP toolset with default settings. Most likely cause?",
  "options": [
   "The cron expression is invalid, so runs start but never progress",
   "MCP tools default to always_ask and no client answers",
   "The deployment budget is too high and pauses each session",
   "Two runs deadlock on the same memory store"
  ],
  "answer": 1,
  "explain": "Scheduled runs have no attached client. Approval pauses need a webhook handler, or tools that don't require approval."
 },
 {
  "q": "Which statement about outcomes is correct?",
  "options": [
   "The agent grades its own work in the same context, then revises",
   "An independent grader scores each iteration on your rubric",
   "Outcomes are configured as a field on sessions.create()",
   "Outcomes are the recommended kickoff for every support turn"
  ],
  "answer": 1,
  "explain": "Outcomes are sent as a user.define_outcome event and use an independent grader. They suit single deliverables, not conversational Q&A."
 },
 {
  "q": "A session hits its budget cap. What happens?",
  "options": [
   "It terminates, and its history and sandbox are deleted",
   "It pauses until the budget is raised or removed",
   "It switches to a cheaper model to stay under the cap",
   "It keeps running and the overage is billed at list price"
  ],
  "answer": 1,
  "explain": "Budgets are pre-request gates that pause rather than terminate. A budget can be changed or removed later, but not added after creation."
 }
]
```

```flashcards
[
  {"front": "Managed Agents core objects", "back": "Agent (versioned config), Environment (container template), Session (a run with an event stream), Container (where tools execute), Vault (credentials)."},
  {"front": "Pin an agent version on a session", "back": "agent: {type: 'agent', id, version}. The string shorthand uses the latest version."},
  {"front": "Default permission policies", "back": "Agent toolset: always_allow. MCP toolset: always_ask. auto must be set explicitly."},
  {"front": "What auto does", "back": "The server evaluates each call (tool, input, session content) and runs it, denies it as high-risk, or pauses for approval. It is not a human checkpoint."},
  {"front": "environment_variable vault credential", "back": "The sandbox sees an opaque placeholder. The secret is substituted at egress into headers/body only for allowed_hosts. Cloud only."},
  {"front": "Outcome results", "back": "satisfied, needs_revision, max_iterations_reached, failed, interrupted (in span.outcome_evaluation_end)."},
  {"front": "Multiagent limits", "back": "Roster of up to 20 (one self), one delegation level, 25 child threads per session, one shared budget, shared filesystem with isolated contexts."},
  {"front": "Budget amount format", "back": "Integer string in cents, USD only: '2500' = $25.00. Priced at list rates (tokens, $10 per 1K searches, $0.08 per session-hour)."},
  {"front": "ant apply", "back": "Syncs agents, environments, skills, memory stores, vaults and deployments from repo files, records IDs in claude-lock.json (commit it). Use --dry-run on PRs and --yes on merge."},
  {"front": "Memory store essentials", "back": "Mounted at /mnt/memory/<name>/, attached at session create (max 8), every write versioned (memver_), redactable, never for secrets."}
]
```
