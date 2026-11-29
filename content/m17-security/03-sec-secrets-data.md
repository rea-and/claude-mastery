---
id: sec-secrets-data
title: "Secrets, data privacy and compliance"
minutes: 35
level: advanced
certs: ["CCDV-F:security", "CCAR-P:governance", "CCAR-P:solution-design", "CCAR-P:integration"]
summary: "Manage Claude credentials without long-lived secrets, choose the right data-handling arrangement (standard retention, ZDR, HIPAA readiness, EFS), apply CMEK and inference_geo correctly, and map compliance requirements to concrete platform settings without overclaiming."
---

Security reviews of Claude deployments almost always come down to three questions: *who can call the API with our identity*, *what happens to our data after a request*, and *can we prove it to an auditor*. This lesson answers each with the concrete mechanisms Anthropic provides — identity-backed keys, Workload Identity Federation, vaults, retention arrangements, CMEK, data residency — and the decision logic for choosing among them. Compliance facts change; every claim here is tied to a public page you should re-check before signing anything.

:::warning Verify before you commit
Retention terms, eligibility tables, and certifications are contractual and change over time. Treat this lesson as a map. The sources of truth are your agreement with Anthropic, [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), the [Trust Center](https://trust.anthropic.com), and the [Privacy Center](https://privacy.claude.com).
:::

## Credential management

### Key types: prefer identity-backed credentials

| Credential | Acts as | Stops working when | Use for |
|---|---|---|---|
| **Personal key** | A user, with their roles | User removed from org (keys archived) or loses workspace access | Tools only that person runs |
| **Service account key** | A service account (`svac_...`) | Service account archived or removed from workspace | Shared/unattended workloads where federation is impossible |
| **Workspace key** (legacy) | Nobody — belongs to the workspace | Expires, disabled/deleted, workspace archived | Existing integrations only; migrate away |
| **WIF access token** | A service account, via your IdP | Minutes after issue (refreshed automatically) | CI, servers, Kubernetes, cloud workloads — **preferred** |
| **Admin API key** (`sk-ant-admin...`) | Org admin scope | Revoked/expired | Org management only; rejected by the Messages API |
| **Cloud IAM** (SigV4, Google ADC, Entra ID) | Your cloud principal | Per cloud policy | Claude Platform on AWS, Google Cloud, Bedrock, Foundry |

Why identity-backed matters: a workspace key created by an engineer who left last year keeps working forever and shows up in audit logs as "the workspace." A service-account key or federated token is attributable, scoped, and dies with its owner.

### Hygiene for any static key

- **Store in a secrets manager** (AWS Secrets Manager, GCP Secret Manager, Azure Key Vault, HashiCorp Vault); inject at runtime as `ANTHROPIC_API_KEY`. Never commit keys, bake them into images, or ship them to browsers.
- **Set an expiration at creation** (presets 3h/1d/7d/30d, custom, or Never if an org maximum allows). Expiration cannot be changed later; Anthropic emails warnings for keys with longer lifetimes.
- **Rotate on a schedule** with overlap: create new key → deploy → verify traffic on new key (usage by `api_key_id` in the Usage and Cost Analytics API) → disable old (reversible) → delete (permanent, `status: "archived"`).
- **Restrict where a leaked key works** with IP allowlisting.
- **Never call the API from a browser** with a real key; route through your back end. Orgs with ZDR cannot make browser (CORS) calls at all.
- **Scan** repos and CI logs for `sk-ant-` patterns (GitHub secret scanning and similar tools detect Anthropic keys) and have a revocation runbook.

```python title="rotate_keys.py"
# Audit: find keys that never expire or expire within 14 days, per workspace.
# Current SDKs expose the Admin API as client.organization (older releases: client.beta.organization).
from datetime import datetime, timedelta, timezone
import anthropic

admin = anthropic.Anthropic()   # ANTHROPIC_API_KEY = sk-ant-admin... (or org:admin OAuth token)
soon = datetime.now(timezone.utc) + timedelta(days=14)

for key in admin.organization.api_keys.list(status="active", limit=100):
    if key.expires_at is None:
        print(f"NO EXPIRY  {key.id} {key.name} scope={key.scope}")
    elif key.expires_at < soon:
        print(f"EXPIRING   {key.id} {key.name} {key.expires_at:%Y-%m-%d}")
```

### Workload Identity Federation (WIF)

WIF removes static Claude secrets from workloads. Your workload presents a JWT from an IdP you already run (AWS IAM, Google Cloud, GitHub Actions OIDC, Kubernetes service accounts, SPIFFE, Entra ID, Okta, any OIDC issuer); Anthropic validates it against a **federation rule** and returns a short-lived access token bound to a **service account**.

```mermaid
sequenceDiagram
  participant W as Workload (CI job / pod)
  participant IdP as Your IdP (e.g. GitHub OIDC)
  participant A as Anthropic /v1/oauth/token
  participant API as Claude API
  W->>IdP: request OIDC token (aud, sub claims)
  IdP-->>W: signed JWT
  W->>A: exchange JWT (federation rule id, org id)
  A->>A: verify signature via issuer JWKS, match rule (subject_prefix, claims, CEL)
  A-->>W: access token (lifetime e.g. 600s) for service account
  W->>API: POST /v1/messages (Bearer token)
  Note over W,A: SDK re-exchanges before expiry automatically
```

Three resources: a **service account**, a **federation issuer** (issuer URL + JWKS discovery), a **federation rule** (match conditions such as `subject_prefix` like `repo:acme/payments:ref:refs/heads/main`, exact claims, optional CEL; target service account; `oauth_scope`, default `workspace:developer`; `token_lifetime_seconds`, wizard default 600). Create them in the Console wizard (Settings > Workload identity) or via the Admin API (those endpoints require an `org:admin` OAuth token, not an Admin API key).

Client side, the SDK auto-detects WIF when these are set, and you construct a zero-argument client:

```bash title="ci.env"
ANTHROPIC_FEDERATION_RULE_ID=fdrl_...
ANTHROPIC_ORGANIZATION_ID=<org-uuid>
ANTHROPIC_IDENTITY_TOKEN_FILE=/var/run/secrets/tokens/anthropic   # or ANTHROPIC_IDENTITY_TOKEN
# ANTHROPIC_WORKSPACE_ID=wrkspc_...   # required if the rule spans several workspaces
# Do NOT also set ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / ANTHROPIC_PROFILE: they outrank WIF.
```

:::pitfall WIF is only as strong as the IdP
A static cloud credential that can mint IdP tokens one step upstream re-creates the long-lived-secret problem. Pin rules tightly (exact repo + branch, not `repo:acme/*`), keep token lifetimes short, and pair with IdP-side MFA, audit logging, and IP controls.
:::

### Vaults and secrets used *by* agents

Distinguish two kinds of secrets: the credential your app uses to call Claude (above), and credentials your agent's **tools** use to call other systems (CRM, GitHub, databases). Rules for the second kind:

- **Never put them in the prompt or context.** Anything in context can be echoed, logged, or exfiltrated via injection.
- **Hold them in the tool backend** and scope them to the end user (OAuth on-behalf-of) where possible.
- **Managed Agents vaults**: vault `environment_variable` credentials are stored by Anthropic and substituted at egress, so the sandbox sees only a placeholder unless a service echoes the secret back. Self-hosted sandboxes fall back to host-side custom tools. See [Managed Agents](lesson:agents-managed).
- **MCP servers**: use OAuth 2.1 for remote servers rather than static tokens in config ([MCP advanced](lesson:mcp-advanced)).

## What happens to your data

### Who is the processor?

| Platform | Data processor for inference | Retention/compliance terms come from |
|---|---|---|
| Claude API (1P) | Anthropic | Anthropic |
| Claude Platform on AWS | Anthropic | Anthropic (same policy as 1P) |
| Claude Models on Google Cloud (Anthropic managed) | Anthropic | Anthropic (same policy as 1P) |
| Microsoft Foundry | Anthropic (Hosted on Azure: processed and retained on Azure infrastructure) | Anthropic terms |
| Amazon Bedrock | AWS | AWS (Anthropic personnel have no access to Bedrock inference infrastructure) |
| Vertex AI / Claude Models on Google Cloud (Google managed) | Google | Google |

This is often the deciding factor in platform choice for regulated customers; see [deployment platforms](lesson:arch-platforms).

### Standard commercial handling

Per Anthropic's published commitments on the API and data retention page: retained data is **not used for model training without your express permission**; only what a feature technically needs is retained; conversation content is not retained by default except for **Covered Models** (Claude Fable 5.x and Mythos 5.x families), which require **30-day retention**. Regardless of arrangement, content flagged by trust-and-safety systems may be retained for up to **2 years**, and data may be retained where legally required. Stateful features retain by design: Batch results (29 days), Files API (until deleted/expired), code execution containers (up to 30 days), Managed Agents sessions (until you delete them).

### The three special arrangements

| | Legacy ZDR | HIPAA readiness | Enterprise Frontier Safeguards (EFS ZDR, beta) |
|---|---|---|---|
| What it is | Prompts/responses not stored at rest after the response returns | BAA + safeguards (encryption, access control, audit) for PHI; not immediate deletion | ZDR for eligible orgs that need Covered Models; Sealed Safety Data written to *your* bucket; your team reviews Safety Cases |
| How to get it | Contract via sales; per organization | Console Data privacy page (standard BAA) or sales (custom BAA) | Account team / request form; per workspace |
| Covers | Eligible Messages + Token Counting features; Claude Code with Commercial API keys | Eligible Claude API features; Foundry with HIPAA config | Messages API requests in the EFS workspace, any model |
| Not covered | Console/playground, Managed Agents (except self-hosted), consumer and Team/Enterprise UIs, Covered Models (unless authorized), stateful features | Claude Platform on AWS, Bedrock, Vertex, Claude Code, Console usage, most beta features | Data stored by platform features (containers, Files, Batches, Managed Agents) |
| Enforcement | Not blocked — using a non-eligible feature steps outside ZDR for that data | API returns **400** for non-eligible features; enablement is **permanent** | Workspace-wide |

**Feature eligibility is the trap.** A team signs ZDR, then adopts code execution, the Files API, Batches, the MCP connector, or Managed Agents — none of which are ZDR-eligible — without realizing it. Examples from the eligibility table (check the live page): Messages, prompt caching, citations, effort, thinking, token counting, `inference_geo`, client-side tools (bash, text editor, memory) are eligible; structured outputs are "Yes (qualified)" (only the schema is cached, up to 24h); web search and web fetch are eligible for ZDR but their dynamic-filtering variants are not; message threads are not ZDR-eligible.

```python title="zdr_guard.py"
# Defense-in-depth for a ZDR org: refuse to send non-eligible features from code.
NON_ZDR_TOOL_TYPES = ("code_execution", "mcp_toolset")
def assert_zdr_safe(params: dict) -> None:
    for t in params.get("tools", []):
        if str(t.get("type", "")).startswith(NON_ZDR_TOOL_TYPES):
            raise ValueError(f"{t['type']} is not ZDR-eligible; blocked by policy")
    if params.get("mcp_servers") or params.get("container") or params.get("thread"):
        raise ValueError("Stateful feature not permitted under our ZDR arrangement")
```

Other ZDR gotchas: each new organization needs ZDR enabled separately; the Default Workspace always follows the org setting; Claude Models on Google Cloud (Anthropic managed) creates a *new* organization, so ZDR does not carry over.

### HIPAA specifics

- HIPAA readiness is **org-level and permanent**. If you need both PHI and general-purpose workloads, use **separate organizations**.
- PHI may appear in message content and attachments; **never in JSON schema definitions** (schemas are cached separately without PHI protections).
- PDFs are eligible when sent **inline** in the Messages API, not via the Files API.
- HIPAA readiness is **not** available on Claude Platform on AWS; on Bedrock and Vertex you rely on the cloud provider's BAA and eligible-services list.
- Download the HIPAA Implementation Guide from the Trust Center and map its configuration requirements into your deployment checklist.

### Covered Models and retention conflicts

Claude Fable 5.2 (and the other Covered Models) require 30-day retention; a ZDR org gets `400 invalid_request_error` ("…must have data retention enabled") on every request. Options: enable 30-day retention for **one dedicated workspace** (not the Default Workspace), adopt EFS, or stay on non-Covered models such as Claude Opus 5.5. Architect this explicitly: route only the workloads that need Fable-tier capability to the retention-enabled workspace.

## Encryption: CMEK

Customer-managed encryption keys let you hold a key in AWS KMS, Google Cloud KMS, or Azure Key Vault that **wraps** the data keys Anthropic uses for data at rest (envelope encryption). Your key never leaves your KMS; your cloud audit log records every wrap/unwrap; revoking access to the key renders protected data unreadable (crypto-shredding).

Architectural facts to plan around:

- On Claude Platform (and P-AWS, Google Cloud Anthropic-managed), **a key protects a workspace**; one key can serve several workspaces. On Claude Enterprise, one key per org.
- CMEK protects data **written after** it takes effect; existing data stays under Anthropic's key. In a busy workspace it can take up to a day — Anthropic recommends attaching to a **new workspace** before first use.
- Admin API flow on Claude Platform: register (`external_keys.create`), validate, then attach via workspace update (`external_key_id`).
- Feature interactions: structured outputs are not available for Fable/Mythos models in a CMEK organization; check "What CMEK covers" for your product.
- Each KMS round trip adds a little latency to stored-data reads/writes (not to stateless inference).

## Regional processing: `inference_geo` and workspace geo

Two independent controls (on the Claude API, P-AWS, and Google Cloud Anthropic-managed):

- **Inference geo** — where model inference runs. Per request `inference_geo: "us"` or `"global"` (default), or a workspace default. Workspace admins can restrict with `allowed_inference_geos` (a disallowed value returns 400). Check `response.usage.inference_geo` to confirm.
- **Workspace geo** — where data is stored at rest and where endpoint processing (e.g., code execution, image transcoding) happens. Set at workspace creation and immutable; currently `"us"` only.

```python
resp = client.messages.create(
    model="claude-opus-5-5", max_tokens=2048,
    inference_geo="us",                     # top-level parameter, not extra_body
    messages=[{"role": "user", "content": "Summarize this contract clause..."}],
)
assert resp.usage.inference_geo == "us"
```

**Cost and capacity:** US-only inference on Claude 4.6+ models is billed at **1.1x** on all token categories (input, output, cache writes and reads), and it draws on the same rate-limit pool as global. Managed Agents pins geo on the agent's `model` object (`{"id": "claude-opus-5-5", "inference_geo": "us"}`), and multiagent rosters must be geo-uniform.

**EU and other regions:** first-party inference geo currently offers `us` and `global`. For in-region processing elsewhere (e.g., EU), the options are partner platforms: Bedrock regional endpoints and geographic inference profiles (US, EU, JP, AU) or Vertex regional/multi-region endpoints, which carry a 10% premium over global endpoints. This is a frequent driver for choosing Bedrock or Vertex — see [deployment platforms](lesson:arch-platforms).

## Certifications and the shared-responsibility model

Anthropic publishes its security attestations and reports (for example, SOC 2 Type II and ISO certifications have been listed) in the [Trust Center](https://trust.anthropic.com); obtain current reports under NDA there and confirm scope (which products, which period) rather than relying on a summary. Two points architects often get wrong:

1. **A vendor's SOC 2 report does not make your system SOC 2 compliant.** It covers Anthropic's controls. Your auditor will test *your* controls: key management, access reviews, change management of prompts and configs, logging, incident response, vendor risk review of Anthropic.
2. **Read the complementary user entity controls (CUECs)** in the report — the controls Anthropic assumes you operate (e.g., protecting your credentials, managing your users' access). Map each to an owner.

| Requirement | Platform mechanism | Your responsibility |
|---|---|---|
| Least-privilege access | Workspaces, roles, service accounts, WIF, cloud IAM | Quarterly access reviews; remove stale keys |
| Encryption at rest with customer control | CMEK | KMS key policy, rotation, audit log retention |
| Data residency | `inference_geo`, workspace geo, partner regional endpoints | Route correctly; verify `usage.inference_geo` |
| No retention of prompts | Legacy ZDR / EFS (eligible features only) | Block non-eligible features in code |
| PHI processing | HIPAA readiness + BAA (eligible features) | Separate org; no PHI in schemas; your own HIPAA program |
| Audit trail | Compliance API Activity Feed, Usage & Cost API, OTel | Retain, correlate, review ([governance](lesson:sec-governance)) |

## Customer data handling in your application

Anthropic's controls end at the API boundary. Your own pipeline usually holds *more* sensitive data than Anthropic ever sees:

- **Logs and traces** with full prompts are a shadow data store. Apply the same retention, encryption, and access controls as your primary database, or log metadata only.
- **Prompt caches are per workspace** (on the Claude API, P-AWS, Foundry) and never shared across organizations; still, do not mix tenants' data in a shared cached prefix in your own application ([integration patterns](lesson:arch-integration)).
- **Data subject requests** (GDPR/CCPA deletion): know where conversation copies live — your DB, logs, vector store, Files API uploads, Managed Agents sessions, batch results — and have deletion jobs for each.
- **Contracts**: confirm your DPA with Anthropic (or your cloud provider) and list Anthropic as a subprocessor to your own customers where required.

:::exam What gets tested
- Prefer WIF / identity-backed keys over long-lived workspace keys; keep secrets out of prompts and browsers.
- ZDR covers only eligible features; stateful features (Batches, Files, code execution, Managed Agents) are not ZDR-eligible.
- HIPAA: BAA + HIPAA-enabled org, eligible features only, no PHI in schemas; separate orgs for mixed workloads.
- `inference_geo: "us"` = 1.1x price, same rate-limit pool; it controls inference location, not storage location.
- Distractor pattern: "Our vendor is SOC 2 certified, so our app is compliant" — wrong; shared responsibility.
:::

:::key Key takeaways
- Prefer WIF for workloads and identity-backed keys otherwise; legacy workspace keys outlive their owners.
- Keys: secrets manager, expiration, scheduled rotation with overlap, IP allowlisting, no browsers, leak runbook.
- Know the processor per platform: Anthropic for 1P/P-AWS/Google Cloud Anthropic-managed/Foundry; AWS or Google for Bedrock/Vertex.
- ZDR and HIPAA are arrangements with feature eligibility lists; enforce eligibility in code. Covered Models need 30-day retention (use a dedicated workspace or EFS).
- CMEK wraps data keys for data at rest, per workspace, effective for new data only — attach before first use.
- `inference_geo` controls inference location (us/global, 1.1x for us); workspace geo controls storage (us, immutable).
- Certifications cover the vendor's controls; your auditors test yours.
:::

```quiz
[
 {
  "q": "A CI pipeline uses a workspace API key stored as a repository secret. Security wants to eliminate long-lived Claude secrets from CI. What is the best solution?",
  "options": [
   "Rotate the workspace key weekly with an automated job that updates the secret",
   "Workload Identity Federation with a rule matching the exact repo and branch",
   "Move the key from repository secrets into the cloud provider's secret manager",
   "Replace the workspace key with an Admin API key that has a short 7-day expiration"
  ],
  "answer": 1,
  "explain": "WIF replaces static keys with short-lived tokens tied to the CI job's OIDC identity. Rotation and alternate storage still leave a long-lived secret; Admin keys cannot call the Messages API and carry far more privilege."
 },
 {
  "q": "An organization with a Legacy ZDR arrangement starts using the Message Batches API for nightly summarization. What is the data-handling consequence?",
  "options": [
   "Nothing changes, because ZDR applies to every endpoint in the organization",
   "The API rejects each batch with a 400 error naming the non-eligible feature",
   "Batch data follows the Batch API's own 29-day retention, outside the ZDR terms",
   "Batch inputs are encrypted with the organization's CMEK key automatically"
  ],
  "answer": 2,
  "explain": "Under Legacy ZDR the API does not block non-eligible features; using them means their documented retention applies. HIPAA readiness, by contrast, returns 400 for non-eligible features."
 },
 {
  "q": "A healthcare company needs to process PHI and also run a general-purpose internal assistant that uses code execution. How should they structure their Anthropic setup?",
  "options": [
   "One HIPAA-enabled organization used for both the PHI and the general workloads",
   "Two organizations: one HIPAA-enabled for PHI, one for general-purpose workloads",
   "One organization with HIPAA readiness turned on for a single dedicated workspace",
   "Claude Platform on AWS for the PHI workload and the Claude API for the rest"
  ],
  "answer": 1,
  "explain": "HIPAA readiness is org-level and permanent and blocks non-eligible features such as code execution. Anthropic advises separate organizations for mixed needs. HIPAA readiness is not available on Claude Platform on AWS."
 },
 {
  "q": "What does setting `inference_geo: \"us\"` on a Claude Opus 5.5 request do?",
  "options": [
   "Stores the conversation at rest in a US data center and turns on ZDR",
   "Runs inference on US infrastructure at 1.1x, sharing the global rate limit",
   "Changes the workspace geo to `us` for all later requests from that key",
   "Routes the request through Amazon Bedrock's us-east-1 regional endpoint"
  ],
  "answer": 1,
  "explain": "Inference geo controls where inference runs; storage location is the separate, immutable workspace geo. US-only inference carries a 1.1x multiplier and shares rate limits with global traffic."
 },
 {
  "q": "A ZDR organization wants Claude Fable 5.2 for a small research workload. Requests return 400 'must have data retention enabled'. What is an appropriate fix?",
  "options": [
   "Send the Fable beta header so the model accepts requests from the ZDR organization",
   "Enable 30-day retention on a dedicated non-default workspace, or adopt EFS",
   "Enable 30-day retention on the Default Workspace for the whole research team",
   "Enable prompt caching so the request content never needs to be retained at all"
  ],
  "answer": 1,
  "explain": "Fable 5.2 is a Covered Model requiring 30-day retention. Retention can be enabled per workspace, but the Default Workspace always follows the org setting; Enterprise Frontier Safeguards is the ZDR route for eligible orgs."
 }
]
```

```flashcards
[
  {"front": "Preferred credential for CI/servers calling the Claude API", "back": "Workload Identity Federation: IdP JWT exchanged at /v1/oauth/token for a short-lived token bound to a service account."},
  {"front": "Three WIF resources", "back": "Service account, federation issuer (issuer URL + JWKS), federation rule (match conditions, target, oauth_scope, token lifetime)."},
  {"front": "Env vars that activate WIF in the SDKs", "back": "ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID, ANTHROPIC_IDENTITY_TOKEN_FILE (or ANTHROPIC_IDENTITY_TOKEN); API key/auth token/profile env vars outrank it."},
  {"front": "Legacy ZDR vs HIPAA readiness enforcement", "back": "ZDR: non-eligible features are not blocked (you step outside ZDR). HIPAA: API returns 400 for non-eligible features; enablement is permanent."},
  {"front": "Covered Models retention requirement", "back": "Claude Fable 5.x / Mythos 5.x require 30-day retention; ZDR orgs get 400 unless a workspace enables retention or EFS applies."},
  {"front": "inference_geo vs workspace geo", "back": "inference_geo: where inference runs (us/global, per request or workspace default, 1.1x for us). Workspace geo: where data is stored at rest (set at creation, currently us)."},
  {"front": "CMEK in one sentence", "back": "Your KMS key wraps Anthropic's data keys (envelope encryption) for data at rest, per workspace, effective for data written after it takes effect."},
  {"front": "Flagged-content retention regardless of arrangement", "back": "Inputs/outputs flagged by trust & safety may be retained up to 2 years; also where legally required."},
  {"front": "Who is data processor on Bedrock and Vertex?", "back": "The cloud provider (AWS / Google), not Anthropic — use their retention and compliance documentation."}
]
```
