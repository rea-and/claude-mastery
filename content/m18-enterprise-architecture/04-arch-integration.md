---
id: arch-integration
title: "Enterprise integration patterns"
minutes: 45
level: advanced
certs: ["CCAR-P:integration", "CCAR-P:solution-design", "CCAR-P:governance", "CCDV-F:apps-integration", "CCDV-F:tools-mcp", "CCDV-F:security"]
summary: "Integrate Claude into enterprise systems safely and at scale: systems-of-record access, end-user identity propagation, async and queue-based processing, idempotent side effects, webhooks, an LLM gateway, layered caching, rate-limit-aware scheduling, and multi-tenant isolation."
---

A Claude call is the easy part. The hard part of an enterprise deployment is everything around it: acting on behalf of the right user in the CRM, not double-charging a customer when a retry fires, keeping a 50,000-document backfill from starving the live chat, and guaranteeing that tenant A's data never shows up in tenant B's answer. These are classic distributed-systems problems with a few LLM-specific twists — non-deterministic outputs, token-denominated rate limits, prompt caches, and a "caller" (the model) that can be manipulated by its inputs. This lesson is the integration playbook.

## The integration architecture at a glance

```mermaid
flowchart LR
  subgraph Clients
    WEB["Web / mobile"]
    INT["Internal tools"]
    JOBS["Batch jobs / events"]
  end
  WEB --> APP["Application services (own conversation state)"]
  INT --> APP
  JOBS --> Q[["Work queue (priority classes)"]]
  APP --> Q
  Q --> WK["Workers: rate-limit-aware scheduler"]
  APP --> GW["LLM gateway: auth, tenant attribution, quotas, redaction, metering, routing"]
  WK --> GW
  GW --> CL["Claude API / cloud platform"]
  APP --> TB["Tool backends / MCP servers"]
  WK --> TB
  TB -->|"user-scoped token (OBO)"| SOR[("Systems of record: CRM, ERP, ticketing, DBs")]
  CL -.->|"webhooks (Managed Agents)"| APP
```

Two principles run through every pattern below:
1. **The model proposes; services dispose.** Claude emits `tool_use` requests; your tool backends authenticate, authorize, validate, and execute. Business invariants live there.
2. **Treat model calls as unreliable, slow, rate-limited remote calls.** Timeouts, retries, idempotency, backpressure, and observability apply exactly as they would to a payments provider.

## Connecting to systems of record

Expose enterprise systems to Claude through **narrow, intention-revealing tools** rather than raw access:

| Anti-pattern | Better |
|---|---|
| `run_sql(query)` against the CRM replica | `find_customer(email | phone | account_id)`, `get_open_orders(customer_id)` |
| `http_request(method, url, body)` | `create_ticket(customer_id, category, summary)` with server-side validation |
| Returning full records (80 fields) | Returning the 8 fields the task needs, plus IDs for follow-up calls |
| Unbounded list results | Paginated results with a `next_cursor` and a total count |

Package these as **MCP servers** when several agents or products need them (one CRM server reused by support, sales, and the knowledge assistant), with OAuth 2.1 for remote servers ([MCP integration](lesson:mcp-integration), [MCP advanced](lesson:mcp-advanced)). Tool-design detail is in [tool design](lesson:tools-design).

**Writes need a protocol, not just an endpoint:**
- **Propose → confirm → commit** for consequential writes: the model calls `propose_refund`, your service returns a pending action ID and a human-readable summary, the user or an approver confirms, then `commit_action(action_id)` executes. The model never holds the authority to commit alone.
- **Transactional outbox** when an agent step must both update your DB and notify another system: write the state change and an outbox row in one transaction; a relay publishes. Prevents "the refund was recorded but the email never went out."
- **Reconciliation jobs** compare agent-initiated changes with the system of record daily; agents are new writers and deserve extra scrutiny.

## Identity propagation

The most dangerous integration shortcut is giving the agent a **super-user service account** for the CRM. Then any prompt injection or model error operates with full privileges, and the audit log says "service-agent did it."

Instead, **propagate the end user's identity to every tool call**:

```mermaid
sequenceDiagram
  participant U as User (SSO)
  participant App as App backend
  participant C as Claude
  participant TB as Tool backend / MCP server
  participant IdP as Identity provider
  participant SOR as CRM API
  U->>App: request + session (user JWT)
  App->>C: messages (no credentials in context)
  C-->>App: tool_use get_open_orders(customer_id)
  App->>TB: call tool + user's access token
  TB->>IdP: token exchange (on-behalf-of, audience=crm, scope=orders.read)
  IdP-->>TB: short-lived CRM token for this user
  TB->>SOR: GET /orders (as the user)
  SOR-->>TB: only orders the user may see
  TB-->>App: result
  App->>C: tool_result
```

Rules:
- **Credentials never enter the context window.** The app attaches the user's token when *executing* the tool; Claude only sees inputs and results.
- **Use token exchange / on-behalf-of flows** (e.g., OAuth 2.0 Token Exchange, RFC 8693, or your IdP's OBO feature) to mint downstream tokens with narrow audience and scope. The CRM's own authorization then constrains what an injected instruction can reach.
- **Where a service identity is unavoidable** (batch jobs with no user), use a dedicated service account per workload with least privilege, and record the triggering principal in your audit log.
- **Tag requests with an end-user identifier** so abuse can be traced per user: the Messages API `metadata.user_id` (an opaque ID, not PII) and, with OpenTelemetry API tracing, `baggage` for end-user attribution ([observability](lesson:evals-observability)).
- Calling Claude itself: the app authenticates as a **service account via WIF**, not with a user's credentials ([secrets and data](lesson:sec-secrets-data)).

## Async and queue-based processing

Synchronous request/response works for chat turns measured in seconds. It breaks for long agent runs (minutes), bulk jobs (hours), and spiky event-driven workloads. Move them behind a queue:

```mermaid
sequenceDiagram
  participant C as Client
  participant API as Job API
  participant Q as Queue
  participant W as Worker
  participant L as Claude
  participant S as Result store
  C->>API: POST /jobs (Idempotency-Key: k1)
  API->>S: create job k1 (status=queued) if absent
  API->>Q: enqueue job k1
  API-->>C: 202 Accepted {job_id, status_url}
  W->>Q: dequeue (visibility timeout)
  W->>W: acquire rate-limit budget
  W->>L: messages.stream(...)
  L-->>W: final message
  W->>S: save result, status=done
  W->>Q: ack
  S-->>C: webhook / SSE / poll status_url
```

Design checklist:
- **Accept fast, process later**: return `202` with a job ID; notify via webhook, server-sent events, or polling.
- **Visibility timeouts longer than the worst-case model call** (long agent turns on Fable- or Opus-class models can run many minutes; stream to avoid HTTP timeouts and to detect liveness).
- **Retries with backoff and jitter**, honoring `retry-after`; SDKs retry 408/409/429/5xx by default (`max_retries` default 2). Do **not** retry 400s, spend-cap 429s (`enforced_spend_limit_reached`), or refusals on the same model.
- **Dead-letter queue** after N attempts, with alerting and a replay tool.
- **Poison-message protection**: a document that reliably triggers a refusal or a validation failure should not cycle forever.
- **Bulk, latency-tolerant work goes to the Message Batches API** (50% off, separate rate limits, no ramp limits) rather than through your synchronous worker pool ([batches](lesson:ctx-batches)).
- **Long-running agents** can run as Managed Agents sessions, with your app reacting to webhooks rather than holding streams ([Managed Agents](lesson:agents-managed)).

## Idempotency

Retries are inevitable: network failures after the model returned, worker crashes after a tool executed, users double-clicking, queues delivering at-least-once. Any step with side effects must be safe to repeat.

**Where to put idempotency keys:**
1. **Job submission**: client-supplied `Idempotency-Key`; duplicate submissions return the existing job.
2. **Side-effecting tools**: derive a deterministic key from the conversation and the tool call so that re-running the same step does not repeat the action.
3. **Batch requests**: `custom_id` keys results; results arrive in any order, so always join by `custom_id`.

```python title="idempotent_tool.py"
import hashlib, json

def idempotency_key(conversation_id: str, tool_name: str, args: dict) -> str:
    canonical = json.dumps(args, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(f"{conversation_id}:{tool_name}:{canonical}".encode()).hexdigest()

def issue_refund(conversation_id: str, args: dict, principal) -> dict:
    key = idempotency_key(conversation_id, "issue_refund", args)
    with db.transaction():
        existing = db.idempotency.get(key)
        if existing:
            return existing.result                       # replay: same answer, no second refund
        result = payments.refund(order_id=args["order_id"], amount=args["amount"],
                                 idempotency_key=key,     # pass through to the PSP too
                                 on_behalf_of=principal.token)
        db.idempotency.put(key, result, ttl_days=30)
    return result
```

LLM-specific twist: **the model may legitimately call the same tool twice with the same arguments** ("refund $20 for item A" twice for two units). Decide per tool whether duplicate calls within a conversation are a retry or an intent; include a model-supplied `reason` or line-item ID in the key when repeats are legitimate, and surface "this refund was already issued" back to the model as a tool result.

## Webhooks

Two directions, two sets of rules:

**Inbound to you from Anthropic (Managed Agents).** Anthropic can POST thin, HMAC-signed events (event type + resource IDs) when sessions or vault credentials change state, such as `session.status_idled` or `vault_credential.refresh_failed`. Endpoints are registered in the Console. Verify with the SDK, deduplicate on event ID, then fetch current state:

```python title="webhook.py"
@app.post("/anthropic/webhook")
def anthropic_webhook():
    try:
        event = client.beta.webhooks.unwrap(request.get_data(as_text=True),
                                            headers=dict(request.headers))  # verifies signature + age
    except Exception:
        return "invalid signature", 400
    if seen.add_if_absent(event.id):                    # dedupe retried deliveries
        queue.enqueue("handle_anthropic_event", event.data.type, event.data.id)
    return "", 204                                      # ack fast; do work async
```

Pass the **raw body** (re-serialized JSON breaks the MAC), ack quickly, process asynchronously, and treat the payload as a pointer, not the state.

**Inbound to you from third parties that trigger Claude work** (a GitHub push, a new Zendesk ticket, a Salesforce event): verify the sender's signature, deduplicate, enqueue a job, and treat the payload content as **untrusted input** to the model ([prompt injection](lesson:sec-prompt-injection)).

**Outbound from you** (notifying clients that a job finished): sign payloads, retry with backoff, and make consumers idempotent.

## The gateway / proxy layer

At enterprise scale, most organizations put an **LLM gateway** between applications and Claude — built in-house, an API-management product, or an open-source proxy. Claude Code supports routing through gateways via `ANTHROPIC_BASE_URL` ([Claude Code security](lesson:cc-security-enterprise)).

| Responsibility | Why centralize |
|---|---|
| Authentication of internal callers; holds the Claude credential (WIF) | Apps never see Anthropic keys |
| Tenant/team attribution and quotas | Chargeback; one team cannot exhaust the org's limits |
| Real-time cost metering from `response.usage` | The Usage and Cost Analytics API lags hours; budgets need minutes |
| Policy: model allowlist, feature allowlist (e.g., block non-ZDR features), max tokens | Enforced once, not in 40 services |
| PII redaction / DLP | Consistent minimization |
| Logging and tracing (with content policy) | Uniform audit trail |
| Routing and failover across platforms | See [deployment platforms](lesson:arch-platforms) |

Gateway pitfalls specific to Claude:
- **Do not break prompt caching.** A gateway that injects a per-request timestamp or request ID into the system prompt, reorders tools, or re-serializes JSON non-deterministically turns every cache read into a cache write. Inject metadata into headers or after the last cache breakpoint.
- **Pass streaming through** unbuffered, or long requests time out and time-to-first-token suffers.
- **Pass through beta headers and new parameters** (`anthropic-beta`, `output_config`, `inference_geo`, `fallbacks`); a strict schema in the gateway silently blocks new features.
- **Preserve the `request-id`** in logs for support escalations.
- **Keep it thin**: every hop adds latency and an outage surface. Prefer a well-run shared gateway over each team writing its own.

## Caching layers

| Layer | What is cached | Hit condition | Risk | Use for |
|---|---|---|---|---|
| **Prompt caching** (provider) | KV cache of a request prefix | Exact prefix match; TTL 5 min or 1 h; per workspace (1P/P-AWS/Foundry) | Silent invalidation by volatile prefix content | Almost every workload ([prompt caching](lesson:ctx-prompt-caching)) |
| **Exact response cache** (yours) | Final responses keyed by normalized request hash | Identical request | Stale answers; per-user data leaking across users | Deterministic, non-personalized calls: classification of identical inputs, repeated extraction of the same document |
| **Semantic cache** (yours) | Responses keyed by embedding similarity | Similar query above threshold | Wrong answer for a subtly different question; cross-tenant leakage; staleness | Narrow FAQ-style traffic, with tenant-scoped keys and short TTLs |
| **Retrieval / tool result cache** (yours) | Search results, API lookups | Same query/ID within TTL | Stale data in decisions | Expensive, slowly changing lookups |

Prompt caching is the highest-value layer: cache reads cost 0.05x base input on Opus 5.5 and Sonnet 5.5 (0.1x on most other models) **and** do not count toward ITPM. Response and semantic caches are optional and dangerous for personalized or regulated answers; scope keys by tenant and user permission set, version them with the prompt version, and expire aggressively.

## Rate-limit-aware scheduling

Anthropic limits are per organization per model group (RPM, ITPM, OTPM) with a token bucket, plus ramp limits on sharp growth ([governance](lesson:sec-governance)). A naive worker pool hits 429 storms; a scheduler shapes traffic.

**Principles:**
- **Priority classes**: interactive > near-real-time > bulk. Bulk yields when interactive demand rises; truly bulk work goes to the Batch API.
- **Admission by token budget, not just request count.** Estimate counted input (uncached + cache writes) and expected output before dispatch; reserve from local buckets; reconcile with actual `usage` after.
- **Adapt to server signals**: read `anthropic-ratelimit-*-remaining` headers and `retry-after`; shrink concurrency on 429, grow slowly on success (AIMD).
- **Ramp gradually** after deploys or at the start of large jobs (ramp limits are about *growth rate*).
- **Fair share per tenant** so one tenant's backlog cannot starve others.

```python title="scheduler.py"
import asyncio, time

class TokenBucket:
    def __init__(self, per_minute: int):
        self.capacity = per_minute
        self.tokens = float(per_minute)
        self.rate = per_minute / 60.0
        self.updated = time.monotonic()
    def _refill(self):
        now = time.monotonic()
        self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.rate)
        self.updated = now
    async def acquire(self, n: int):
        while True:
            self._refill()
            if self.tokens >= n:
                self.tokens -= n
                return
            await asyncio.sleep((n - self.tokens) / self.rate)

# Size buckets below the workspace's limits to leave headroom (here 80%).
itpm = TokenBucket(int(5_000_000 * 0.8))   # counted input: uncached + cache writes
otpm = TokenBucket(int(1_000_000 * 0.8))

async def dispatch(job, est_uncached: int, est_cache_write: int, est_output: int):
    await itpm.acquire(est_uncached + est_cache_write)   # cache reads don't count toward ITPM
    await otpm.acquire(est_output)
    resp = await client.messages.create(**job.params)
    # Reconcile: return over-reservation (or debit the shortfall) using actual usage.
    actual_in = resp.usage.input_tokens + (resp.usage.cache_creation_input_tokens or 0)
    itpm.tokens = min(itpm.capacity, itpm.tokens + (est_uncached + est_cache_write - actual_in))
    otpm.tokens = min(otpm.capacity, otpm.tokens + (est_output - resp.usage.output_tokens))
    return resp
```

For multi-worker deployments, keep the buckets in a shared store (e.g., Redis with atomic scripts) or run a dedicated dispatcher; per-process buckets multiply your effective rate by the number of processes.

## Multi-tenant isolation

For B2B products serving many customers on one Claude organization, choose an isolation model deliberately:

| | Workspace per tenant | Shared workspace, app-level isolation |
|---|---|---|
| Scale | Default up to 1,000 workspaces per org (more by request) | Unlimited tenants |
| Prompt cache | Isolated per workspace | Shared namespace: never put tenant data in a shared cached prefix |
| Limits and spend | Per-tenant rate/spend limits natively | Your gateway/scheduler enforces per-tenant quotas |
| Encryption / residency | Per-workspace CMEK, inference geo defaults, retention overrides | Org/workspace-wide settings only |
| Usage attribution | `workspace_id` dimension in analytics | Your own metering (tag with tenant ID) |
| Managed Agents, files, skills | Isolated per workspace | Your code must scope every resource ID to the tenant |
| Ops overhead | Provisioning automation required (Admin API) | Lower |

Common hybrid: shared workspaces for the long tail, dedicated workspaces (or organizations) for large or regulated tenants that need CMEK, custom retention, or contractual isolation. On Claude Platform on AWS, IAM policies naming a workspace ARN can confine each principal to one tenant's workspace; on Anthropic-managed Google Cloud, IAM roles apply project-wide, so stronger separation needs separate projects.

**Application-level isolation rules (both models):**
- **Tenant ID comes from the authenticated session, never from the model.** Tool backends ignore any `tenant_id` the model supplies and use the caller's context.
- **Retrieval is filtered by tenant (and user ACL) at query time**; index per tenant or with mandatory tenant filters.
- **No cross-tenant content in shared prompts**, few-shot examples, or caches (response/semantic caches keyed by tenant).
- **Per-tenant data deletion** across your stores (conversations, vectors, files, logs).
- **Test it**: automated cross-tenant leakage tests in CI (tenant A's session asks for tenant B's data; expected: nothing).

:::exam Integration questions
Look for the layer that provides a **guarantee**: tenant scoping and authorization in tool backends (not prompts), idempotency keys on side-effecting tools (not "tell the model not to repeat actions"), queues plus Batch API for bulk (not bigger synchronous pools), user-scoped tokens (not a shared admin account). A frequent distractor is caching or splitting traffic across API keys to evade rate limits — limits are per organization, and the right levers are prompt caching, scheduling, workspaces, Batch, or a tier increase.
:::

:::key Key takeaways
- The model proposes, services dispose: narrow tools, server-side validation, propose-confirm-commit for consequential writes.
- Propagate end-user identity with on-behalf-of tokens; credentials never enter the context; tag requests with an opaque user ID.
- Put long and bulk work behind queues with idempotent job submission, backoff honoring `retry-after`, DLQs, and the Batch API for bulk.
- Make side-effecting tools idempotent with deterministic keys, and decide when repeated calls are intent versus retry.
- Verify webhooks with the SDK on the raw body, dedupe by event ID, ack fast, and fetch state.
- A gateway centralizes auth, attribution, metering, and policy — but must not break caching, streaming, or new parameters.
- Schedule by token budget with priority classes and fair share; isolate tenants by workspace or by strict app-level scoping, and test for leakage.
:::

```quiz
[
  {"q": "An agent uses a shared CRM admin service account for all tool calls. A security review flags it. What is the strongest remediation?",
   "options": ["Add a system-prompt rule restricting the agent to the current customer's records", "Per-call on-behalf-of CRM tokens scoped to the end user", "Log every CRM query the admin account makes and review the logs each week", "Rotate the admin account's password monthly and store it in a secrets manager"],
   "answer": 1,
   "explain": "On-behalf-of tokens make the system of record enforce the user's real permissions, bounding injection and model error. Prompts are probabilistic, logging is detective, and rotation does not reduce privilege."},
  {"q": "A worker crashed after `issue_refund` succeeded but before acknowledging the queue message; on redelivery the agent refunded again. What prevents this?",
   "options": ["A shorter queue visibility timeout so redelivery happens sooner", "A deterministic idempotency key on the refund, also sent to the payment provider", "An instruction in the system prompt telling Claude never to refund an order twice", "Switching to at-most-once queue delivery so messages are never redelivered"],
   "answer": 1,
   "explain": "At-least-once delivery requires idempotent side effects; a key derived from conversation, tool, and arguments returns the stored result on replay. At-most-once delivery trades duplicates for lost work."},
  {"q": "After introducing an LLM gateway, the team sees `cache_read_input_tokens` drop to zero across all services. What is the most likely cause?",
   "options": ["The gateway adds a per-request ID or timestamp inside the system prompt", "The gateway forwards requests with the `anthropic-beta` header unchanged", "The gateway streams responses back to clients without buffering them", "The gateway authenticates to Claude with a WIF service account token"],
   "answer": 0,
   "explain": "Prompt caching is an exact prefix match; volatile content injected before the last breakpoint invalidates every request. Put metadata in headers or after the cached prefix."},
  {"q": "A SaaS product serves 4,000 tenants. Twenty enterprise tenants need per-tenant CMEK and contractual spend isolation. Which design fits?",
   "options": ["One workspace per tenant for all 4,000 tenants", "Dedicated workspaces for the 20, shared for the rest", "A single shared workspace with tenant IDs passed to Claude in the prompt", "A separate Claude organization for every one of the 4,000 tenants"],
   "answer": 1,
   "explain": "CMEK and limits are per workspace, and workspaces default to 1,000 per org. A hybrid gives native isolation where required and app-level isolation elsewhere; tenant IDs must come from the session, not the prompt."},
  {"q": "Overnight backfills cause 429s for interactive users at 8 a.m. when the backfill is still running. Which change best fixes it?",
   "options": ["Split the backfill across several API keys", "Raise `max_retries` to 10 on interactive clients", "Move the backfill to the Batch API", "Run the backfill with a smaller model at higher effort"],
   "answer": 2,
   "explain": "Limits are per organization; keys do not add capacity, and retries amplify load. Batch has separate limits and a 50% discount, and priority scheduling or a workspace ceiling protects interactive traffic."}
]
```

```flashcards
[
  {"front": "Propose-confirm-commit", "back": "For consequential writes: model proposes (pending action ID + summary), human/approver confirms, a commit call executes. The model never commits alone."},
  {"front": "On-behalf-of identity propagation", "back": "Tool backend exchanges the user's token for a short-lived, narrowly scoped downstream token so the system of record enforces the user's permissions."},
  {"front": "Messages API field for end-user attribution", "back": "`metadata.user_id` — an opaque identifier (not PII) to trace abuse per user."},
  {"front": "Idempotency key for a side-effecting tool", "back": "Deterministic hash of conversation ID + tool name + canonical args (plus line-item/reason when repeats are legitimate); store result and replay it."},
  {"front": "Managed Agents webhook handling", "back": "Verify with `client.beta.webhooks.unwrap()` on the raw body, dedupe on event ID, ack fast, then fetch current resource state."},
  {"front": "Three ways a gateway breaks Claude features", "back": "Volatile data in the cached prefix (kills caching), buffering streams (timeouts/TTFT), strict schemas dropping new params/beta headers."},
  {"front": "What a rate-limit-aware scheduler budgets", "back": "RPM, counted ITPM (uncached + cache writes), OTPM; priority classes; AIMD on 429s; gradual ramp; per-tenant fair share."},
  {"front": "Workspace-per-tenant benefits", "back": "Isolated prompt cache, per-tenant limits/spend, per-workspace CMEK/geo/retention, workspace_id attribution. Default cap 1,000 per org."},
  {"front": "Where must tenant ID come from?", "back": "The authenticated session in your backend — never from model-supplied tool arguments."}
]
```
