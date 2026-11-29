---
id: sec-governance
title: "Organizational governance"
minutes: 40
level: advanced
certs: ["CCAR-P:governance", "CCAR-P:solution-design", "CCAR-P:stakeholders", "CCDV-F:security", "CCAO-F:responsible-use"]
summary: "Stand up governance for Claude at company scale: workspace topology and RBAC, Admin API automation, spend and rate-limit controls, usage-policy compliance, an AI governance program with a risk register and model risk management, and audit trails that satisfy reviewers."
---

Once more than one team builds on Claude, the hard problems stop being prompts and become organizational: who may create keys, which team's runaway batch job is allowed to starve the customer-facing agent, who approved putting an LLM in the loan-decision flow, and whether you can reconstruct what the model did for a specific customer eight months ago. Governance is the set of structures that answer those questions *before* they are asked by an auditor or an incident. This lesson is the primary home for CCAR-P's governance domain.

## Org topology: organizations, workspaces, identities

The Claude Platform hierarchy is **organization → workspaces → API keys / service accounts / resources**. Workspaces are the unit of isolation for keys, rate and spend limits, prompt caches, files, data-retention overrides, CMEK keys, and Managed Agents resources.

```mermaid
flowchart TB
  ORG["Organization (billing, org roles, SSO, org spend limit)"]
  ORG --> WD["Default Workspace (no workloads; follows org settings)"]
  ORG --> WP["prod-support-agent"]
  ORG --> WS["staging-support-agent"]
  ORG --> WR["research-batch (30-day retention for Fable)"]
  ORG --> WT["tenant-acme (CMEK, inference_geo us)"]
  ORG --> WC["Claude Code workspace"]
  WP --> SA1["svc account: support-api (WIF from k8s)"]
  WS --> SA2["svc account: support-staging"]
  WR --> SA3["svc account: nightly-batch (WIF from CI)"]
```

Topology patterns (often combined):

| Pattern | When | Watch out for |
|---|---|---|
| Per environment (prod / staging / dev) | Always | Never share keys across environments; staging gets low limits |
| Per product or team | Chargeback, blast-radius isolation | Cache is per workspace: splitting one product's traffic across workspaces lowers cache hit rate |
| Per tenant | Regulated B2B, per-tenant CMEK or geo | Default cap 1,000 workspaces per org; above that, shared workspaces with app-level isolation ([integration patterns](lesson:arch-integration)) |
| Per data-handling regime | ZDR vs 30-day retention vs EFS | HIPAA is org-level: needs a separate **organization**, not a workspace |

Leave the Default Workspace empty of production workloads: it cannot be archived, its spend limit may not capture all usage (Console, Managed Agents, some Claude Code sign-ins), and it always follows org-level data settings.

### RBAC

| Level | Roles | Notes |
|---|---|---|
| Organization (Console orgs) | `user`, `claude_code_user`, `developer`, `billing`, `admin` | Org admins get Workspace Admin everywhere; billing members get Workspace Billing everywhere |
| Workspace | Workspace User, Limited Developer, Developer, Admin, Billing (inherited only) | Users and developers must be added explicitly per workspace |
| Claude Enterprise | Owners/primary owner, RBAC groups and custom roles | Managed via the Enterprise Admin API with scoped keys |
| Claude Platform on AWS / Google Cloud (Anthropic managed) | Cloud IAM decides who can call which workspace | On Google Cloud, IAM roles apply to all workspaces in the project; isolate with separate projects |

Principles: humans get `developer` only where they build; production traffic runs as **service accounts** (ideally via WIF, see [secrets and data](lesson:sec-secrets-data)); `admin` is a small break-glass group with MFA through SSO; quarterly access reviews export members and keys via the Admin API.

## Automating governance with the Admin API

The Admin API (`/v1/organizations/*`) manages members, invites, workspaces, workspace members, API keys, rate limits, service accounts, federation, and CMEK keys. It requires an Admin API key (`sk-ant-admin...`), an `org:admin` OAuth token, or a non-workspace-scoped personal/service-account key; admin credentials are rejected by the Messages API. Current SDKs expose it as `client.organization` (`ant organization ...` in the CLI); older SDK releases put it under `client.beta.organization`. Service-account and federation endpoints require the OAuth token. On Claude Platform on AWS and Google Cloud (Anthropic managed), only a subset is available (workspaces, CMEK keys, analytics, and a few more) through the cloud's own auth.

Treat org configuration as code: a reconciler that reads a YAML spec and converges the org.

```python title="provision_workspace.py"
import anthropic

admin = anthropic.Anthropic()  # Admin API key or org:admin token in env

def provision(team: str, env: str, members: list[tuple[str, str]], rpm: int | None = None):
    ws = admin.organization.workspaces.create(name=f"{team}-{env}")
    for user_id, role in members:                     # e.g. ("user_...", "workspace_developer")
        admin.organization.workspaces.members.add(ws.id, user_id=user_id, workspace_role=role)
    if rpm:
        # Workspace overrides are set per rate-limit group (look up group ids via rate_limits.list)
        for entry in admin.organization.rate_limits.list(model="claude-opus-5-5"):
            admin.organization.workspaces.rate_limits.update(
                entry.id, workspace_id=ws.id,
                limits=[{"type": "requests_per_minute", "value": rpm}],
            )
    return ws.id

def offboard(user_id: str):
    # Removing the user archives their personal keys automatically.
    admin.organization.users.remove(user_id)
```

Common automations: SCIM-driven onboarding/offboarding (pair with SSO), nightly key audits (no-expiry keys, legacy workspace keys whose `principal` is `null`, unused keys), workspace archival for decommissioned projects (archiving a workspace archives its keys and cannot be undone), and drift detection against the spec.

## Spend controls

Spend controls exist at several levels; know which error each produces so on-call can tell them apart from rate limiting.

| Control | Scope | Behavior at limit | Error signature |
|---|---|---|---|
| Tier monthly spend cap (Start $500, Build $1,000, Scale $200,000; Custom tier: none) | Organization | Usage pauses until 00:00 UTC on the 1st | HTTP 429 `rate_limit_error`, `error.details.error_code: "enforced_spend_limit_reached"`, **no `retry-after`** (retries are futile) |
| Your org spend limit (below the cap) | Organization | Requests rejected | HTTP 400 `invalid_request_error`, "You have reached your specified API usage limits" |
| Workspace spend limit | Workspace | Requests from that workspace rejected | HTTP 400, "...specified workspace API usage limits" |
| Per-member spend limits | Claude Enterprise members | Via Spend Limits API (Enterprise only) | n/a |
| Managed Agents session budgets | One session | Hard, dollar-denominated cap enforced by the platform | Session-level |

(Tier caps and messages from Anthropic's [rate limits](https://platform.claude.com/docs/en/api/rate-limits) page; verify current values.)

Design guidance: set a workspace spend limit on every non-production workspace and on experimental production workloads; alert at 50/80/95% using the Usage and Cost Analytics API (data lands within ~4h, up to 24h — so pair it with **real-time metering from `response.usage`** in your own gateway for fast feedback). Retry logic must **not** retry `enforced_spend_limit_reached` or spend-limit 400s.

```python title="chargeback.py"
# Monthly cost by workspace and model for chargeback (Usage and Cost Analytics API, beta).
rows = admin.beta.organization.analytics.cost.list(
    starting_at="2026-11-01T00:00:00Z",
    ending_at="2026-12-01T00:00:00Z",   # max 31 days per request
    group_by=["workspace_id", "model"],
    limit=1000,
)
for r in rows:
    # amount is a decimal string in cents, after discounts, before credits
    print(r.group.workspace_id, r.group.model, float(r.amount) / 100)
```

## Rate-limit planning

Limits are per organization, per model group, measured in RPM, ITPM (input tokens per minute), and OTPM, enforced with a token bucket (bursts can trip limits even under the per-minute average). Three facts change the math:

1. **Cache reads do not count toward ITPM** (on the default limits). Only `input_tokens` (uncached, after the last breakpoint) plus `cache_creation_input_tokens` count. Caching is a capacity lever, not just a cost lever.
2. **Model groups are separate pools.** Claude Opus 5.5, Opus 5, and the Opus 4.x group each have their own limits; a migration moves traffic to a pool sized independently.
3. **Ramp limits** cap how fast usage on a model can grow; a sudden launch-day spike can 429 (`error_code: "ramp_limit_exceeded"`) while under your nominal ITPM. Ramp gradually and spread bulk jobs. Batches have their own limits and no ramp limits.

**Worked capacity plan.** A support agent on Claude Opus 5.5 expects a peak of 600 model calls per minute. Each call has ~30,000 input tokens: ~27,000 read from cache (system prompt, tools, prior turns), ~1,500 written to cache (the new turn), ~1,500 uncached; ~800 output tokens.

| Metric | With caching | Without caching |
|---|---|---|
| RPM | 600 | 600 |
| ITPM counted | 600 × (1,500 + 1,500) = **1.8M** | 600 × 30,000 = **18M** |
| OTPM | 600 × 800 = **480K** | 480K |
| Fits Build tier (10K RPM / 5M ITPM / 1M OTPM)? | Yes, ~36% ITPM, 48% OTPM | No — exceeds even Scale (10M ITPM) |

(Opus 5.5 tier limits from the rate-limits page as of this writing: Start 4K RPM / 2M ITPM / 400K OTPM; Build 10K / 5M / 1M; Scale 13K / 10M / 2M.)

Then **allocate**: workspace limits so that `research-batch` can never consume more than, say, 1M ITPM of the org's 5M, protecting `prod-support-agent`. Workspace limits are ceilings, not reservations; the org-wide limit always applies, and a changed workspace limit can take about an hour to take effect, so set it before the launch, not during the incident. Use headers (`anthropic-ratelimit-*`, `retry-after`) for client-side backoff, and the Console rate-limit charts or Rate Limits API to see configured limits. For queueing and scheduling patterns, see [enterprise integration patterns](lesson:arch-integration); for growth planning, [lifecycle and operations](lesson:arch-lifecycle).

:::exam Rate limits in scenario questions
If a scenario shows 429s on an input-heavy workload with a large static prefix, the best first fix is usually **prompt caching** (cached reads do not count toward ITPM), not "request a tier increase." If non-urgent bulk work is starving interactive traffic, the answer is **separate workspaces with limits** and/or moving bulk work to the **Batch API** (separate limits, 50% cheaper). Distractors: retrying immediately in a tight loop, or splitting traffic across many API keys (limits are per org, not per key).
:::

## Usage policy compliance

Every deployment operates under Anthropic's [Usage Policy](https://www.anthropic.com/legal/aup) and your commercial terms. Anthropic's model-level safeguards (refusal classifiers) enforce part of it; **you** are responsible for how your product is used. Governance implications:

- **Read the policy's high-risk use-case requirements.** The Usage Policy identifies consumer-facing uses in areas such as legal, healthcare, insurance, financial, employment, and similar consequential decisions as higher risk and sets additional requirements, such as human review by a qualified professional and disclosure to users that AI is involved. Confirm the current list and wording on the policy page before designing the flow.
- **Publish your own end-user acceptable-use terms** consistent with Anthropic's, and enforce them (moderation, repeat-offender throttling; see [guardrails](lesson:sec-guardrails)).
- **Disclose AI interaction** where required by policy or law, and label AI-generated content where appropriate.
- **Monitor refusal and moderation metrics by user**; a rising rate from one account is a policy-abuse signal.
- **Restricted capabilities**: some models are limited to verified organizations (for example, Claude Mythos models via verification programs); some refusal categories (like `frontier_llm`) reflect commercial-terms restrictions.

## An AI governance program

Policies without process are shelfware. A workable program for a mid-to-large enterprise:

```mermaid
flowchart LR
  I["Use-case intake form"] --> T{"Risk tiering"}
  T -->|Low: internal, human uses output| L["Lightweight review: security checklist, data class"]
  T -->|Medium: customer-facing or automated actions| M["Standard review: evals, guardrails, DPIA, owner sign-off"]
  T -->|High: consequential decisions, regulated data| H["Full review: governance board, independent validation, legal, HITL design"]
  L --> R["Register in AI inventory + risk register"]
  M --> R
  H --> R
  R --> P["Production with monitoring"]
  P --> RV["Periodic review + change management"]
  RV --> T
```

Anchor it in recognized frameworks so auditors and regulators recognize the structure:

- **NIST AI Risk Management Framework (AI RMF 1.0)**: four functions — Govern, Map, Measure, Manage — plus the Generative AI Profile. Good for structuring controls.
- **ISO/IEC 42001**: certifiable AI management system standard; useful if your organization already runs ISO 27001.
- **EU AI Act**: risk-based obligations (prohibited, high-risk, transparency obligations, general-purpose AI). Whether a use case is "high-risk" depends on its purpose (e.g., employment, credit), not on the model. Get legal input; obligations phase in over time.

Roles: an **AI governance board** (legal, security, privacy, risk, engineering, business) that owns policy and high-risk approvals; a named **use-case owner** accountable for each deployment; a **platform team** that owns the shared gateway, workspaces, and guardrail components; **independent validators** for high-risk systems.

### Risk register

Every production use case gets entries in a living risk register, reviewed quarterly and on material change:

| ID | Risk | Use case | Likelihood | Impact | Controls | Residual | Owner | Review |
|---|---|---|---|---|---|---|---|---|
| R-01 | Indirect prompt injection exfiltrates customer PII | Support agent | Medium | High | Tool-output screens, no egress tools in reader agent, scoped OBO tokens, approval gate on `send_email` | Low | Support eng lead | Quarterly |
| R-02 | Hallucinated policy terms in customer answers | Support agent | Medium | Medium | Grounding with citations, citation check in code, abstention path, weekly sampled review | Low | CX quality | Monthly |
| R-03 | Model deprecation breaks extraction pipeline | Invoice extraction | Low | High | Eval gate, migration playbook, 60-day deprecation notice monitoring | Low | Platform | On notice |
| R-04 | Runaway agent loop spend | Coding agent platform | Medium | Medium | Iteration caps, task budgets, workspace spend limits, alerts | Low | Platform | Monthly |
| R-05 | PHI sent to non-eligible feature | Clinical notes summarizer | Low | High | Separate HIPAA org, feature allowlist in gateway, 400 enforcement | Very low | Privacy officer | Quarterly |

## Model risk management for LLMs

Banks and insurers already run model risk management (MRM) programs, commonly modeled on the U.S. Federal Reserve/OCC supervisory guidance **SR 11-7**: model inventory, conceptual soundness, independent validation, ongoing monitoring, and change control. Mapping those pillars to Claude applications:

| MRM pillar | LLM-application equivalent |
|---|---|
| Model inventory | Register each *application* (model ID + prompt version + tools + retrieval corpus), not just "Claude" |
| Conceptual soundness | Documented design: why an LLM, why this pattern (workflow vs agent), known limitations |
| Independent validation | Eval suite built/reviewed by someone other than the builders; stratified accuracy by segment; red-team results |
| Ongoing monitoring | Production quality sampling, drift in input mix, refusal/abstention rates, cost per task ([observability](lesson:evals-observability)) |
| Change management | Any change to model ID, effort, prompt, tools, or corpus is a versioned change that re-runs the eval gate ([lifecycle](lesson:arch-lifecycle)) |
| Vendor model risk | Track deprecation schedules, release notes, and data-handling terms; you cannot inspect weights, so validation is behavioral |

The key mental shift: the "model" you govern is the **whole system configuration**. Swapping `claude-opus-5` for `claude-opus-5-5`, or changing effort from `high` to `medium`, is a model change even if no code changed.

## Audit trails

An auditor or incident responder must be able to answer: who invoked what, with which configuration, what the model did, what actions were taken, and who approved them.

**Sources Anthropic provides**
- **Compliance API Activity Feed**: organization activity events (admin actions, key changes, settings changes such as CMEK configuration), retained 6 years per Anthropic's retention page; for Claude Enterprise it also covers chats, files, projects, and sessions.
- **Usage and Cost Analytics API**: tokens and cost by model, workspace, API key, service tier, actor.
- **OpenTelemetry API tracing** (beta, Claude API and P-AWS): server-side spans to your OTLP backend, including each model request inside a Managed Agents session ([observability](lesson:evals-observability)).
- **Request IDs** on every response (`request-id` header / `request_id`) to correlate with Anthropic support.

**What your application must log** (Anthropic cannot know these):

```json title="audit_event.json"
{
  "ts": "2026-11-29T14:03:11Z",
  "request_id": "req_018EeWyXxfu5pfWkrYcMdjWG",
  "app": "support-agent", "app_version": "2026.11.3",
  "prompt_version": "support-sys@41", "model": "claude-opus-5-5", "effort": "medium",
  "workspace_id": "wrkspc_...", "end_user": "cust_8812 (pseudonymous)",
  "tool_call": {"name": "issue_refund", "args_hash": "sha256:9c1...", "amount": 120},
  "policy_decision": "allowed", "approval": {"by": "agent_tier1:u_441", "at": "2026-11-29T14:03:09Z"},
  "stop_reason": "end_turn", "served_by_fallback": false,
  "usage": {"input": 1500, "cache_read": 27000, "cache_write": 1500, "output": 800}
}
```

Store audit events append-only (WORM storage or a ledger table), with retention matched to your regulatory requirement, access restricted to audit roles, and content minimized (hash or pseudonymize payloads; keep full transcripts only where required and protected).

:::key Key takeaways
- Workspaces are the isolation unit for keys, limits, caches, retention, CMEK; design topology per environment, team, tenant, and data regime (HIPAA needs a separate org).
- Production runs as service accounts; humans get least privilege; automate org config, access reviews, and key audits via the Admin API.
- Know the spend-control errors: tier cap = 429 `enforced_spend_limit_reached` without `retry-after`; your own limits = 400.
- Plan capacity with cache-aware ITPM, per-model pools, ramp limits, and workspace ceilings; caching often turns an impossible plan into an easy one.
- Usage Policy compliance is shared: high-risk use cases carry extra requirements (human review, disclosure) — verify on the policy page.
- Run governance as a process: intake, risk tiering, risk register, MRM-style validation and change control on the whole system configuration.
- Audit trails combine Anthropic sources (Activity Feed, analytics, OTel, request IDs) with your own decision and approval logs.
:::

```quiz
[
 {
  "q": "A nightly batch job in the same workspace as the customer-facing agent intermittently causes 429s for customers. What is the best governance fix?",
  "options": [
   "Give the batch job its own API key inside the same workspace",
   "Move the job to its own capped workspace or the Batch API",
   "Raise `max_retries` on the agent's SDK client to absorb the 429s",
   "Ask the account team to move the organization to the Custom tier"
  ],
  "answer": 1,
  "explain": "Rate limits are per organization and model group, not per key. Workspace ceilings allocate capacity; the Batch API has separate limits and a 50% discount. A tier increase may help but does not isolate the workloads."
 },
 {
  "q": "Production traffic suddenly fails with HTTP 429, `error_code: \"enforced_spend_limit_reached\"`, and no `retry-after` header. What should the on-call engineer conclude?",
  "options": [
   "A transient rate limit that SDK retries will clear within a minute",
   "A ramp limit; hold traffic and increase by one step per minute",
   "The tier's monthly spend cap was hit; retries fail until it is raised",
   "A workspace spend limit was reached; raise it in workspace settings"
  ],
  "answer": 2,
  "explain": "The tier spend cap returns 429 with that error code and no retry-after. Your own org or workspace spend limits return 400 invalid_request_error; ramp limits use `ramp_limit_exceeded`."
 },
 {
  "q": "A bank's model risk team asks which changes to its Claude-based credit-memo drafting system require re-validation. Which answer reflects good model risk management?",
  "options": [
   "Only changes Anthropic makes to model weights, since those alter the model",
   "Only code changes merged into the application repository's main branch",
   "Changes to model ID, effort, system prompt, tools, or retrieval corpus",
   "None, because Anthropic validates its models before each release"
  ],
  "answer": 2,
  "explain": "The governed 'model' is the whole application configuration. Effort or prompt changes alter behavior as much as a model swap. Vendor testing does not replace your own behavioral validation."
 },
 {
  "q": "An input-heavy workload with a 40K-token static system prompt hits ITPM limits at 300 RPM. What is the most effective first step?",
  "options": [
   "Request a Custom tier with higher ITPM",
   "Cache the static prefix; reads skip ITPM",
   "Split traffic across five separate API keys",
   "Lower `max_tokens` on every request by half"
  ],
  "answer": 1,
  "explain": "Cache-aware ITPM counts only uncached input plus cache writes. Caching a large static prefix can cut counted ITPM by an order of magnitude and also reduces cost. Limits are per org, not per key, and `max_tokens` affects output, not input."
 },
 {
  "q": "Which element must your application log because Anthropic's platform cannot provide it?",
  "options": [
   "Token usage and cost broken down by workspace and model",
   "Admin actions such as API key creation and settings changes",
   "Which human approved a refund and the prompt version used",
   "Server-side spans for each model request in a session"
  ],
  "answer": 2,
  "explain": "Usage, admin activity, and API spans are available from the Usage and Cost Analytics API, the Compliance Activity Feed, and OpenTelemetry. Business decisions, approvals, and your prompt versions exist only in your application."
 }
]
```

```flashcards
[
  {"front": "Claude Platform isolation hierarchy", "back": "Organization → workspaces → API keys / service accounts / resources. Workspaces isolate keys, limits, caches, retention overrides, CMEK, Managed Agents resources."},
  {"front": "Default workspace limit per organization", "back": "1,000 workspaces (archived and Default Workspace don't count); contact account team for more."},
  {"front": "Console organization roles", "back": "user, claude_code_user, developer, billing, admin."},
  {"front": "Workspace roles", "back": "Workspace User, Limited Developer, Developer, Admin, Billing (Billing is inherited from org billing role only)."},
  {"front": "Tier monthly spend caps", "back": "Start $500, Build $1,000, Scale $200,000; Custom tier has none (verify current values)."},
  {"front": "Spend cap error vs your own spend limit error", "back": "Tier cap: 429 rate_limit_error, error_code enforced_spend_limit_reached, no retry-after. Your org/workspace limit: 400 invalid_request_error."},
  {"front": "What counts toward ITPM on default limits?", "back": "input_tokens (uncached) + cache_creation_input_tokens. cache_read_input_tokens do not count."},
  {"front": "Ramp limit error code", "back": "`ramp_limit_exceeded` (429): usage grew too fast; hold, then increase at most one step per minute."},
  {"front": "SR 11-7 pillars mapped to LLM apps", "back": "Inventory of app configurations, conceptual soundness, independent eval-based validation, ongoing monitoring, change control on model/prompt/tools/corpus."},
  {"front": "Compliance API Activity Feed retention", "back": "6 years (per Anthropic's API and data retention page)."}
]
```
