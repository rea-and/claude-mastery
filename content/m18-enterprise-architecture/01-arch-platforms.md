---
id: arch-platforms
title: "Deployment platforms and their trade-offs"
minutes: 60
level: advanced
certs: ["CCAR-P:solution-design", "CCAR-P:integration", "CCAR-P:governance", "CCAR-P:stakeholders", "CCDV-F:apps-integration", "CCDV-F:security"]
summary: "Rigorously compare the Claude API, Claude Platform on AWS, Amazon Bedrock, Google Vertex AI, Claude Models on Google Cloud (Anthropic managed), and Microsoft Foundry across features and lag, model timing, pricing and billing, capacity, residency, security and compliance, auth, operations, and lock-in — then decide with a matrix, worked scenarios, and multi-platform patterns."
---

The same Claude models are reachable through six materially different front doors. They differ in who operates the service, which features exist and how quickly new ones arrive, which identity system authenticates you, where data is processed and who the data processor is, how you are billed and whether spend burns down an existing cloud commitment, how much capacity you can get, and how hard it is to leave. Picking the platform is an architecture decision with multi-year consequences: it constrains feature design (no Message Batches on Bedrock means a different bulk pipeline), compliance posture, procurement, and resilience options.

This lesson is about **where** Claude runs. The orthogonal question of **how** you build on it — raw Messages API, Tool Runner, Claude Agent SDK, Managed Agents, frameworks, gateways — is covered in [How to build](lesson:arch-build-options). The two choices interact (Managed Agents only exists on some platforms), and the decision matrix at the end shows how.

:::warning Availability changes fast; this lesson cites a snapshot
Feature rows below come from Anthropic's platform-availability reference and platform pages at the time of writing (late 2026). "Not supported" today can be "beta" next quarter. Before committing, check the [Features overview](https://platform.claude.com/docs/en/build-with-claude/overview) (each feature page has an Availability section) and the platform's own page. Partner pricing, quotas, and compliance programs on AWS, Google, and Azure are set by those providers; confirm them in their documentation and your contracts.
:::

## The six platforms

| Platform | Operated by | Inference data processor | Auth | Model IDs | Billing |
|---|---|---|---|---|---|
| **Claude API** (first party, "1P") | Anthropic | Anthropic | API keys (personal/service account), WIF, OAuth | `claude-opus-5-5` | Anthropic invoice (prepaid credits or invoiced) |
| **Claude Platform on AWS** ("P-AWS") | Anthropic, reached through AWS | Anthropic | AWS SigV4/IAM, or short-term P-AWS API keys | Bare 1P IDs | AWS Marketplace, Claude Consumption Units (CCU, $0.01 each), in arrears |
| **Amazon Bedrock** | AWS | AWS | AWS IAM (service role, assumed role) or Bedrock API key | `anthropic.claude-opus-5-5` | AWS native service, Bedrock pricing |
| **Google Vertex AI** (docs: "Claude Models on Google Cloud (Google managed)") | Google | Google | Google ADC / IAM | Bare IDs; older snapshots use `@date` | Google Cloud, Vertex pricing |
| **Claude Models on Google Cloud (Anthropic managed)** ("GC-A") | Anthropic, reached through a Google Cloud project | Anthropic | Google ADC; `roles/claude.user` / `admin` / `viewer`; no API keys | Bare 1P IDs | Google Cloud Marketplace, CCUs |
| **Microsoft Foundry** | Anthropic (Hosted on Azure: on Azure infrastructure; Hosted on Anthropic: on Anthropic infrastructure) | Anthropic | Foundry API key or Microsoft Entra ID | Deployment names (default = model ID) | Azure Marketplace, CCUs at 1P rates |

Two naming traps that exams and procurement teams both fall into:

- **Claude Platform on AWS ≠ Amazon Bedrock.** Both sit in your AWS account and accept IAM, but P-AWS is Anthropic's own platform (Claude Console, workspaces, Managed Agents, Batches, Skills, code execution, betas "typically same-day"), billed via AWS Marketplace; Bedrock is an AWS service with AWS as operator and processor, its own feature subset, quotas, and release schedule.
- **Anthropic-managed Google Cloud ≠ Vertex AI.** GC-A uses `claude.googleapis.com`, the `AnthropicGoogleCloud` client, Claude IAM roles, and Anthropic as processor; Vertex uses `aiplatform.googleapis.com`, `AnthropicVertex`, and Google as processor.

The pattern behind the six: **Anthropic-operated surfaces** (1P, P-AWS, GC-A, Foundry) track the first-party API closely and follow Anthropic's model lifecycle; **partner-operated surfaces** (Bedrock, Vertex) give you the cloud provider as operator and processor, with their own feature subset and schedules.

## Dimension 1: Feature availability and lag

Feature rows that change architectures (source: Anthropic's platform-availability table; GC-A follows the 1P column except where noted below the table):

| Feature | 1P | P-AWS | Bedrock | Vertex | Foundry |
|---|---|---|---|---|---|
| Messages, streaming, tool use, PDFs, citations, search-result blocks | Yes | Yes | Yes | Yes | Yes |
| Structured outputs / strict tools | Yes | Yes | Yes | Yes | Yes |
| Adaptive thinking, effort, 1M context, prompt caching (5m/1h), token counting | Yes | Yes | Yes | Yes | Yes |
| Compaction, context editing | beta | beta | beta | beta | beta |
| Message threads | beta | beta | No | No | beta |
| Task budgets | beta | beta | No | beta | beta |
| Mid-conversation system messages | Yes | Yes | Yes | Yes | No |
| `inference_geo` data residency | Yes | Yes | No | No | No (US Data Zone deployments instead) |
| Web search | Yes | Yes | No | Basic `web_search_20250305` only | Yes (basic only when Hosted on Azure) |
| Web fetch | Yes | Yes | No | No | Yes (basic only when Hosted on Azure) |
| Code execution, Agent Skills, programmatic tool calling, Files API | Yes | Yes | No | No | Hosted on Anthropic only (400 on Azure-hosted) |
| Tool search | Yes | Yes | Yes (InvokeModel, not Converse) | Yes | Yes |
| Advisor tool | beta | beta | No | No | No |
| MCP connector | beta | beta | No | No | beta |
| **Managed Agents** (and self-hosted sandboxes) | beta | beta | No | No | No |
| **Message Batches API** (50% off) | Yes | Yes | No | No | No |
| Models API | Yes | Yes | No | No | No |
| Admin API, Compliance API, Usage and Cost API | Yes | Subset | No | No | No |
| Server-side refusal `fallbacks` | beta | beta | No (SDK middleware) | No (SDK middleware) | No (SDK middleware) |
| Cache diagnostics | beta | No | No | No | No |
| OpenTelemetry API-side spans (SDK spans work everywhere) | beta | beta | No | No | No |
| Fast mode on Claude Opus 5.5 ($8/$40) | Yes | No | No | No (not on Opus models) | Separate `claude-opus-5-5-fast` deployment, Hosted on Azure |

GC-A exceptions to "same as 1P": no OpenTelemetry API spans and no MCP tunnels; fast mode yes on Opus 5.5; several items (cache diagnostics, task budgets, block-binding controls, Managed Agents webhooks) unconfirmed — test before relying on them.

**What "lag" means in practice:**
- **P-AWS**: Anthropic describes feature availability as "typically same-day as Claude API," with betas passed through via `anthropic-beta` headers, minus a short exception list.
- **Bedrock and Vertex** "follow their own release schedules." Historically, major *models* often launched on partner clouds close to the first-party launch, but *features* — especially stateful or server-side ones (Batches, Files, code execution, Managed Agents, server-side fallbacks) — may arrive later or not at all. Some betas are passed through (on Bedrock via the `anthropic-beta` header on Mantle, or the `anthropic_beta` body field on InvokeModel); availability is per beta.
- **API versions**: newer SDKs send API version `2026-10-21`, which Bedrock accepts only for Claude 4.7 and later; older Bedrock models need pinned older SDKs. Small, real migration friction.
- **Foundry Hosted on Azure** has the narrowest server-side feature set among Anthropic-operated options; Hosted on Anthropic is close to 1P minus Batches, Managed Agents, Admin/Compliance/Models APIs, and server-side fallbacks.

Architecture consequences:
- **Bulk/offline work**: only 1P and P-AWS have the Batch API. Elsewhere, build a throttled queue ([integration patterns](lesson:arch-integration)) or use the cloud's own batch inference product, priced and featured separately (verify it supports your model).
- **Hosted agents**: Managed Agents exists only on 1P, P-AWS, and GC-A. Elsewhere you host the loop yourself ([How to build](lesson:arch-build-options)).
- **Server tools and Skills** push you to 1P/P-AWS/GC-A or Foundry Hosted on Anthropic.
- **Refusal handling** differs: server-side `fallbacks` on 1P/P-AWS/GC-A; client-side `BetaRefusalFallbackMiddleware` elsewhere ([guardrails](lesson:sec-guardrails)).

## Dimension 2: Model availability and lifecycle timing

| Aspect | Anthropic-operated (1P, P-AWS, GC-A, Foundry) | Bedrock | Vertex |
|---|---|---|---|
| New model launch | Follows Anthropic's launch | AWS decides; access criteria set per model | Google decides |
| Restricted models | Mythos models for verified orgs on 1P and GC-A; not listed for P-AWS; Foundry Fable/Mythos only Hosted on Anthropic | Per Bedrock model-access page | Per Vertex listing |
| Retirement schedule | Anthropic's (≥60 days' notice for public models) | AWS's own schedule | Google's own schedule |
| Older models | Retired on Anthropic dates | May remain longer | May remain longer |

Two practical implications. First, if you must have new models on day one with every feature, Anthropic-operated surfaces are the safer bet. Second, partner platforms sometimes keep older models available after Anthropic retires them (Anthropic's pricing page notes models "retired, except on" Bedrock or Vertex) — useful as a migration buffer, but not a strategy: you still need the [migration playbook](lesson:arch-lifecycle). Note also that Vertex **regional** endpoints serve Claude Sonnet 4.6 and earlier only; newer models require global or multi-region endpoints.

## Dimension 3: Pricing and billing

| Aspect | 1P | P-AWS | GC-A | Foundry | Bedrock | Vertex |
|---|---|---|---|---|---|---|
| Token rates | Anthropic rate card | Anthropic rate card, in CCUs | CCUs (whether 1P rates apply: check the GC-A billing page) | Anthropic rate card, in CCUs | AWS Bedrock pricing | Google Vertex pricing |
| Invoice | Anthropic | AWS bill (Marketplace line) | Google Cloud bill | Azure bill | AWS bill (native service) | Google Cloud bill |
| Payment | Prepaid credits or invoiced | Arrears, hourly metering, no prepaid credits | Arrears | Arrears, no CCU balance or commitment | AWS terms | Google terms |
| Counts toward cloud commitment | n/a | "AWS commitment retirement" stays the same as with Bedrock, per Anthropic's P-AWS page | Yes, like other Marketplace purchases | Azure Marketplace purchase; confirm eligibility for your Azure commitment | Native AWS service | Native Google service |
| Negotiated discounts | Anthropic contract | Anthropic private offer in AWS Marketplace | Via account team | Via account team | AWS private pricing | Google private pricing |
| Residency premium | `inference_geo: "us"` = 1.1x | 1.1x | 1.1x (US-only) | US Data Zone = 1.1x | Regional endpoint +10% over global | Multi-region / regional +10% |
| Batch discount | 50% | 50% | per 1P availability | n/a | Cloud's own batch offering | Cloud's own batch offering |
| Managed Agents runtime ($0.08/session-hour) | Yes | Yes | Yes | n/a | n/a | n/a |

Key nuances:
- **Marketplace burn-down** is frequently the deciding procurement factor: an enterprise with a large AWS, Google, or Azure commitment can buy Claude through its cloud bill without onboarding a new vendor, and (subject to its contract) retire commitment. Have finance confirm eligibility for your specific agreement; do not promise it from a slide.
- **Private offers and discounts do not transfer** between Bedrock and P-AWS automatically; switching surfaces is a commercial event, not only a code change.
- **List-price parity is not cost parity.** Your effective cost depends on caching hit rates (caches are per platform), Batch availability (50% off only on 1P/P-AWS), residency premiums, and negotiated discounts. Model it on your workload shape ([stakeholders and ROI](lesson:arch-stakeholders)).
- **Spend controls**: 1P and P-AWS have tier caps and org/workspace spend limits (on P-AWS, spend can take about 2 hours to reflect, and overshoot is billed); Bedrock and Vertex use cloud budgets and quotas.

Illustrative comparison for a nightly job of 1M documents × (20K input + 1.5K output) on Sonnet 5.5: on 1P or P-AWS with Batch, ≈ 20B × $1/M + 1.5B × $5/M = **$27.5K**; synchronously at list price ≈ 20B × $2/M + 1.5B × $10/M = **$55K**. A platform without Batch must win back that 2x through partner pricing or discounts to break even.

## Dimension 4: Quotas and capacity

| Aspect | 1P | P-AWS | GC-A | Bedrock | Vertex | Foundry |
|---|---|---|---|---|---|---|
| Who sets limits | Anthropic usage tiers (Start/Build/Scale/Custom) | Anthropic; separate capacity pool from 1P and Bedrock | Anthropic; Console shows "Custom tier" | AWS quotas | Google quotas | Per deployment / resource |
| Defaults (snapshot) | e.g., Opus 5.5 Scale: 13K RPM, 10M ITPM, 2M OTPM | Tiers progress with paid AWS invoices | Request higher limits in Console | Default 2M input TPM; up to 5M ITPM / 500K OTPM without extra Anthropic approval; RPM set by AWS | Per Google's quota page | Per Foundry docs |
| Cache-aware ITPM | Yes (cache reads don't count) | Same model | Same model | Per AWS rules | Per Google rules | Per Foundry rules |
| Reserved capacity | Contact sales (Priority Tier is legacy, no longer sold) | Contact account team | Contact account team | Cloud's provisioned-throughput offerings (verify for your model) | Provisioned throughput needs a regional endpoint | Check Foundry |

Capacity pools are **independent per platform**: Anthropic states P-AWS uses a separate pool from both 1P and Bedrock and that you can run on several platforms and fail over between them. That makes "combine platforms" a legitimate capacity strategy (see below). Ramp limits, separate pools per model, and planning math are in [governance](lesson:sec-governance) and [lifecycle](lesson:arch-lifecycle).

## Dimension 5: Data residency and regional processing

| Platform | Control | Options (snapshot) |
|---|---|---|
| 1P | `inference_geo` per request or workspace default; `allowed_inference_geos` | `global` (default) or `us`; workspace geo (storage) `us` only |
| P-AWS | Same `inference_geo`; workspace geo not configurable | Workspaces created after Sept 18, 2026 run on AWS infrastructure; older ones might process outside AWS — pin with `inference_geo` |
| GC-A | `inference_geo` (`global` default, `us` at 1.1x); location stays `global` | No regional/multi-region match for Vertex's endpoints — check data-location needs before moving from Vertex |
| Bedrock | Global endpoint, regional endpoints, geographic inference profiles | US, EU, JP, AU inference profiles; in-region-only routing in selected regions; GovCloud partition |
| Vertex | Global, multi-region (`us`, `eu`), regional | Regional endpoints serve Sonnet 4.6 and earlier only |
| Foundry | Deployment type | Global Standard, or US Data Zone Standard (Hosted on Azure) |

The decisive fact: first-party inference geo currently offers **US or global**. A hard requirement for **EU-only processing** of current models points to Bedrock EU inference profiles or Vertex's `eu` multi-region endpoint (verify the specific model is offered there). Residency is about *inference location*; storage location, logs, trust-and-safety processing, and your own pipeline are separate questions ([secrets and data](lesson:sec-secrets-data)).

## Dimension 6: Compliance and security posture

| Control | 1P | P-AWS | GC-A | Foundry | Bedrock | Vertex |
|---|---|---|---|---|---|---|
| Inference processor | Anthropic | Anthropic | Anthropic | Anthropic | AWS (Anthropic personnel have no access to the inference infrastructure) | Google |
| ZDR | Anthropic arrangement on request | On request (opt-in; does not carry over from other orgs) | On request (new org; does not carry over) | Per Anthropic terms | Anthropic ZDR program does not apply; AWS data-protection terms | Google's zero-data-retention terms |
| HIPAA / BAA | HIPAA readiness with Anthropic BAA (eligible features) | **Not available** | Check | Eligible with Anthropic BAA + Azure HIPAA configuration | AWS BAA and eligible services | Google BAA and eligible services |
| FedRAMP High / gov | Check Trust Center | — | — | — | Anthropic's P-AWS page directs FedRAMP High needs to Bedrock; AWS GovCloud regions exist | Check Google |
| Network isolation | IP allowlisting (beta) | **AWS PrivateLink** interface endpoint | Google Cloud controls (verify) | Azure private network (Private Link) | AWS VPC endpoints (verify per endpoint) | Google VPC controls (verify) |
| Customer-managed keys | CMEK per workspace (AWS KMS, Cloud KMS, Key Vault) | CMEK via AWS KMS | CMEK via Cloud KMS | Check | AWS KMS options per Bedrock docs | Google CMEK per Vertex docs |
| Access control | Workspaces, roles, service accounts, WIF | IAM policies scoped to workspace ARNs | Google IAM roles (project-wide) | Azure RBAC / Entra | IAM | IAM |
| Audit | Compliance API Activity Feed, Usage & Cost API, OTel | Subset + CloudTrail for AWS-side calls | Usage & Cost API | Azure logs | CloudTrail + CloudWatch | Cloud Audit Logs; request-response logging |

Reading the table as an architect:
- **"Who is the processor"** is often a legal requirement, not a preference, and it splits the field cleanly: Bedrock/Vertex vs the rest.
- **HIPAA**: Anthropic's own HIPAA readiness covers the Claude API and Foundry (with configuration), not P-AWS. On partner clouds you rely on the cloud's BAA and eligible-services list.
- **Regulated public sector**: Anthropic itself points FedRAMP High requirements to Bedrock. Confirm the authorization scope for the specific model and region in AWS's documentation.
- **Network**: if the security standard is "no public egress from the VPC," P-AWS (PrivateLink), Bedrock (VPC endpoints), and Foundry (private network) are natural fits; 1P offers IP allowlisting (beta) rather than private connectivity.
- Do not infer a certification from a platform name: verify each claim in the provider's compliance documentation and your contract.

## Dimension 7: Authentication models

| Platform | Workload auth | Human/console access | Notes |
|---|---|---|---|
| 1P | WIF (preferred), service-account keys, personal keys, legacy workspace keys | Claude Console with SSO | Credential precedence: API key → auth token → profile → WIF env vars |
| P-AWS | SigV4 via AWS credential chain; short-term API keys (≤12h) for non-SigV4 clients | Claude Console via AWS Console | Region and workspace ID required; enable outbound web identity federation once per AWS account |
| GC-A | Google ADC (attached service account, WIF, impersonation) | Only `roles/claude.admin` opens the Console | No API keys at all; SDK ignores `ANTHROPIC_API_KEY` |
| Bedrock | IAM roles (service role recommended), bearer tokens (can be blocked) | AWS Console | `anthropic.` model IDs; region required |
| Vertex | Google ADC | Google Cloud console | `project_id` + `region` |
| Foundry | API key or Entra ID token (Entra required for Mythos models) | Azure portal | Deployment names in `model` |

If your security team mandates "no static secrets," every platform can comply (1P via WIF), but cloud-native IAM is the path of least resistance when workloads already run in that cloud.

## Dimension 8: Operational integration

| Concern | Anthropic-operated | Partner-operated |
|---|---|---|
| Console and analytics | Claude Console, Usage & Cost Analytics API, rate-limit charts | Bedrock / Vertex consoles, cloud metrics |
| Observability | SDK OTel spans everywhere; API-side OTel spans on 1P and P-AWS | SDK spans; CloudWatch/CloudTrail (Bedrock), Cloud Logging (Vertex) |
| Support | Anthropic support (P-AWS includes direct Anthropic support) | Cloud provider support first |
| Org topology | Workspaces, Admin API; note P-AWS and GC-A sign-up create **new Anthropic organizations** (workspaces, files, skills, agents, ZDR don't carry over) | Cloud projects/accounts |
| Procurement | New vendor (1P) or Marketplace (P-AWS, GC-A, Foundry) | Existing cloud contract |
| Claude Code | Works with 1P and cloud providers; Foundry Azure-hosted detected automatically | Bedrock/Vertex via env settings ([Claude Code security](lesson:cc-security-enterprise)) |

Operational fit often favors "the cloud we already run": IAM, logging, networking, budgets, and on-call tooling already exist there.

## Dimension 9: Lock-in and portability

**Code-level lock-in is low.** Every platform exposes the Messages API shape through Anthropic SDK clients with the same `messages.create` / `.stream` surface; switching is mostly client construction, model IDs, and auth.

```python title="clients.py"
import anthropic
from anthropic import (AnthropicAWS, AnthropicBedrockMantle, AnthropicVertex,
                       AnthropicGoogleCloud, AnthropicFoundry)

CLIENTS = {
    "first_party":      (anthropic.Anthropic(), "claude-opus-5-5"),
    "platform_aws":     (AnthropicAWS(), "claude-opus-5-5"),          # AWS_REGION + ANTHROPIC_AWS_WORKSPACE_ID
    "bedrock":          (AnthropicBedrockMantle(aws_region="eu-central-1"), "anthropic.claude-opus-5-5"),
    "vertex":           (AnthropicVertex(project_id="acme-ml", region="global"), "claude-opus-5-5"),
    "gcloud_anthropic": (AnthropicGoogleCloud(), "claude-opus-5-5"),  # project + workspace from env
    "foundry":          (AnthropicFoundry(api_key=FOUNDRY_KEY, resource="acme-foundry"), "claude-opus-5-5"),
}
```

Use each platform's dedicated client (not the 1P client with a `base_url` override); for Bedrock prefer the Mantle client over legacy `AnthropicBedrock` (`bedrock-runtime` InvokeModel/Converse).

**Real lock-in lives elsewhere:**

| Source | Example | Mitigation |
|---|---|---|
| Platform-only features | Managed Agents, Files API, Skills, Batches, server-side fallbacks, `inference_geo` | Use deliberately; isolate behind your own interfaces; document in an ADR |
| Stored state | Files, batches, Managed Agents sessions, memory stores in one org | Keep source of truth in your systems; export paths |
| Identity and network | IAM policies, PrivateLink, VPC-SC, Entra RBAC | Infrastructure as code; abstract auth in a client factory |
| Commercial | Commit drawdown, private offers (non-transferable between Bedrock and P-AWS) | Align contract terms with architecture roadmap |
| Behavioral | Tool versions differ (e.g., Vertex basic web search), refusal handling differs | Run the eval suite on every platform you might serve from |
| Org separation | P-AWS and GC-A create new Anthropic orgs | Plan workspace and data migration explicitly |

## The decision matrix

First apply **hard constraints** (any "must" a platform fails eliminates it): required features, processor, residency, compliance program, network isolation. Then score the survivors on weighted criteria. A template, filled in for a hypothetical AWS-centric enterprise that needs Batches and agents:

| Criterion (weight) | 1P | P-AWS | Bedrock |
|---|---|---|---|
| Feature fit: Batches, Managed Agents, betas (30%) | 5 | 5 | 2 |
| Procurement / commit burn-down (20%) | 2 | 5 | 5 |
| Security integration: IAM, PrivateLink (20%) | 3 | 5 | 5 |
| Capacity and quotas (10%) | 4 | 4 | 4 |
| Operational fit with existing tooling (10%) | 3 | 4 | 5 |
| Portability (10%) | 4 | 4 | 3 |
| **Weighted score** | **3.6** | **4.7** | **3.8** |

(Scores 1–5; computed as Σ weight × score.) Change the weights and the answer changes — which is the point: make the weights explicit, agree on them with stakeholders, and record the outcome in an ADR ([stakeholders](lesson:arch-stakeholders)).

A quick "best for" view:

| If you most need... | Lean toward |
|---|---|
| Newest features and betas, Managed Agents, Batches, simplest setup | Claude API |
| The above, billed and authenticated through AWS, with PrivateLink | Claude Platform on AWS |
| AWS as sole processor, FedRAMP High, EU/JP/AU in-region inference, AWS-native everything | Amazon Bedrock |
| Near-1P features billed through Google Cloud, Google IAM | Claude Models on Google Cloud (Anthropic managed) |
| Google as processor, EU multi-region, Google-native data stack | Vertex AI |
| Azure billing, Entra ID, Azure networking | Microsoft Foundry (Hosted on Anthropic for full features) |

```mermaid
flowchart TD
  S["New Claude workload"] --> H{"Hard constraint: cloud provider must be the processor, FedRAMP High, or non-US in-region inference?"}
  H -->|"AWS"| B["Amazon Bedrock"]
  H -->|"Google"| V["Vertex AI"]
  H -->|"No"| F{"Need Managed Agents, Batches, Files, code execution or day-one betas?"}
  F -->|Yes| C1{"Billing and IAM through which cloud?"}
  C1 -->|"None"| P1["Claude API"]
  C1 -->|"AWS"| P2["Claude Platform on AWS"]
  C1 -->|"Google"| P3["Claude Models on Google Cloud (Anthropic managed)"]
  C1 -->|"Azure"| P4["Foundry Hosted on Anthropic (no Batches or Managed Agents)"]
  F -->|No| C2{"Large cloud commitment or standardized cloud?"}
  C2 -->|"AWS"| P2
  C2 -->|"Google"| P3
  C2 -->|"Azure"| P5["Microsoft Foundry"]
  C2 -->|"No"| P1
```

## Worked scenarios

**1. AWS-committed bank.** A bank with a large AWS commitment wants a customer-service agent, overnight document extraction, and strict network controls (no public egress). Its legal team accepts Anthropic as processor under its contract.
*Analysis*: needs Batches (extraction) and would like Managed Agents; requires PrivateLink and IAM; wants AWS billing. **Claude Platform on AWS** fits all constraints. Bedrock would satisfy network and billing but not Batches or Managed Agents, forcing a self-built bulk pipeline. Watch-outs: P-AWS creates a new Anthropic org; ZDR (if needed) must be requested; HIPAA readiness is not available on P-AWS (irrelevant here); private offers don't transfer from any existing Bedrock deal. If the bank's policy instead demands AWS as processor, the answer flips to **Bedrock**, and the extraction pipeline is built on a throttled queue.

**2. AI-native startup.** A 20-person startup building an agentic product wants the newest betas (advisor tool, message threads, cache diagnostics), Managed Agents, and the lowest operational overhead; no cloud commitment.
*Analysis*: **Claude API**. Cache diagnostics is first-party only; advisor tool is 1P/P-AWS only. WIF for production, workspaces per environment. Revisit when an enterprise customer demands its own cloud's billing or residency — P-AWS or GC-A keep near-1P features if that happens.

**3. EU insurer with EU-only processing.** Claims summarization for EU customers; regulator-facing policy requires inference within the EU; Google Cloud is the strategic cloud.
*Analysis*: first-party `inference_geo` offers `us`/`global`, and GC-A has no EU location, so the hard constraint eliminates Anthropic-operated options for this workload. **Vertex AI `eu` multi-region** (or Bedrock EU inference profiles if on AWS), accepting a 10% premium, no Batches, no server-side fallbacks (use the SDK middleware), and basic web search only. Verify the chosen model is served on the EU endpoint and that the insurer's HIPAA-equivalent/GDPR obligations are covered by Google's terms. Non-EU, non-sensitive workloads (internal knowledge tools) could still run on GC-A for features.

**4. Azure-standardized manufacturer.** Entra ID everywhere, Azure Private Link mandated, Azure commitment, wants coding assistance and an internal document Q&A app.
*Analysis*: **Microsoft Foundry**. Choose **Hosted on Anthropic** deployments if the app needs code execution, Files API, Skills, or newer web tools; Hosted on Azure if keeping processing on Azure infrastructure or using US Data Zone matters more. Not available on Foundry: Batches, Managed Agents, Admin/Compliance APIs, server-side fallbacks — the Q&A app hosts its own loop and uses the SDK refusal middleware. Claude Code can target Foundry and detects Azure-hosted deployments. Confirm with finance whether Azure Marketplace CCU spend counts toward the commitment.

**5. Consumer app needing very high availability.** A consumer assistant with millions of daily users targets 99.95% availability for chat and wants capacity headroom for launch spikes.
*Analysis*: primary on **Claude API** (features, server-side fallbacks), secondary on **P-AWS** (near-identical features, separate capacity pool, minimal behavior drift) or **Bedrock** (different operator, more independent failure domain but bigger feature gap). Feature-gate the failover path, warm caches on the secondary with a trickle of traffic, and evaluate both paths continuously (see resilience design below).

**6. U.S. federal contractor.** A contractor building for an agency requires FedRAMP High authorization and an AWS-only processing boundary.
*Analysis*: Anthropic's own guidance points FedRAMP High to **Amazon Bedrock** (AWS GovCloud regions where applicable). Confirm which Claude models are authorized in the target region and impact level in AWS's documentation; design around Bedrock's feature set (host your own agent loop, client-side refusal fallback, no Batches).

## When to combine platforms

```mermaid
flowchart LR
  subgraph App["Your application"]
    R["Router / client factory with capability matrix"]
  end
  R -->|"EU customer chat (residency)"| BE["Bedrock EU inference profile"]
  R -->|"Nightly batch extraction (cost)"| PA["Claude Platform on AWS - Batch API"]
  R -->|"Agents and betas"| FP["Claude API"]
  R -.->|"failover / overflow"| PA
```

Legitimate reasons to run on more than one platform:

| Pattern | Example | Cost of the pattern |
|---|---|---|
| **Constraint split** | EU-resident traffic on Bedrock/Vertex EU; everything else on 1P/P-AWS for features | Two eval tracks, two client configs |
| **Workload split** | Interactive on Bedrock (processor requirement), bulk on P-AWS Batches (50% off) where policy allows | Data-handling review per workload |
| **Capacity overflow** | Launch-day peak spills from 1P to P-AWS (separate pool) | Cold caches on overflow; quotas on both |
| **Failover** | Primary/secondary for availability | Feature gating, continuous evals, cache warming |
| **Procurement transition** | Moving from Bedrock to P-AWS to gain features while honoring an AWS commitment | Commercial terms don't transfer automatically |

Anti-patterns: developing on 1P and deploying to Bedrock without re-running evals (tool versions and features differ); active-active across platforms "just because" (doubles evaluation and halves cache efficiency); combining platforms to dodge a rate limit that prompt caching would have solved.

## Multi-provider resilience

Design principles:
1. **Primary + secondary, not active-active by default.** The secondary serves a degraded but safe version of the workload.
2. **Feature-gate, don't lowest-common-denominator.** Keep a capability matrix in code; requests needing `web_fetch` never route to a platform without it.
3. **Normalize model IDs, auth, and refusal handling** per platform (server-side fallbacks vs SDK middleware).
4. **Evaluate every serving path** on a schedule ([evals iteration](lesson:evals-iteration)).
5. **Budget the cold cache.** Caches are per platform (per workspace on 1P/P-AWS/Foundry). For a 27K-token cached prefix on Opus 5.5, the first request after failover writes at $5/MTok (≈ $0.135) instead of reading at $0.20/MTok (≈ $0.0054).
6. **Test mid-conversation failover**: thinking blocks are bound to model and conversation, and fallbacks may not read them.

```python title="router.py"
import time, anthropic

class Breaker:
    def __init__(self, threshold=5, cooldown=60):
        self.failures, self.open_until = 0, 0.0
        self.threshold, self.cooldown = threshold, cooldown
    def available(self): return time.monotonic() >= self.open_until
    def record(self, ok: bool):
        if ok: self.failures = 0; return
        self.failures += 1
        if self.failures >= self.threshold:
            self.open_until = time.monotonic() + self.cooldown; self.failures = 0

PROVIDERS = [  # ordered by preference; caps = platform-specific features this path supports
    {"name": "first_party", "client": anthropic.Anthropic(max_retries=1), "model": "claude-opus-5-5",
     "caps": {"core", "server_fallbacks", "web_fetch", "code_execution"}},
    {"name": "platform_aws", "client": anthropic.AnthropicAWS(max_retries=1), "model": "claude-opus-5-5",
     "caps": {"core", "server_fallbacks", "web_fetch", "code_execution"}},
    {"name": "bedrock", "client": anthropic.AnthropicBedrockMantle(aws_region="us-east-1", max_retries=1),
     "model": "anthropic.claude-opus-5-5", "caps": {"core"}},
]
BREAKERS = {p["name"]: Breaker() for p in PROVIDERS}
FAILOVER_ON = (anthropic.InternalServerError, anthropic.APIConnectionError)

def create(params: dict, needs: set[str]):
    for p in PROVIDERS:
        if not BREAKERS[p["name"]].available() or not needs <= p["caps"]:
            continue
        try:
            resp = p["client"].messages.create(**{**params, "model": p["model"]})
            BREAKERS[p["name"]].record(True)
            return resp, p["name"]
        except anthropic.RateLimitError as e:
            body = getattr(e, "body", None) or {}
            if (body.get("error", {}).get("details") or {}).get("error_code") == "enforced_spend_limit_reached":
                raise                                    # billing state, not an outage
            BREAKERS[p["name"]].record(False)
        except FAILOVER_ON:                              # 5xx incl. 529 overloaded, network
            BREAKERS[p["name"]].record(False)
        # 400-class errors are request bugs: they propagate
    raise RuntimeError("No provider available for required capabilities")
```

Notes: lower `max_retries` when a secondary exists so failover is fast; log `served_by` so failover never hides a capacity problem; never fail over on 400s; trickle a small share of traffic to the secondary to keep it warm and evaluated.

:::exam Platform questions test constraints, not preferences
Typical stems: "nightly processing of 2M documents at the lowest cost, billed through AWS" → **Claude Platform on AWS** (Batches), not Bedrock. "Data must be processed by AWS with no Anthropic operator access" or "FedRAMP High" → **Bedrock**. "Needs Managed Agents but standardized on Google Cloud" → **Anthropic-managed Google Cloud**, not Vertex. "EU-only inference" → partner regional/multi-region endpoints, not first-party `inference_geo` (US or global). Distractors exploit the naming confusion between Platform on AWS and Bedrock, and between Anthropic-managed Google Cloud and Vertex, or assume list-price parity means cost parity.
:::

:::key Key takeaways
- Six front doors; Anthropic operates 1P, P-AWS, GC-A, and Foundry (near-1P features, Anthropic lifecycle); AWS and Google operate Bedrock and Vertex (provider as processor, own feature subset and schedules).
- Feature gaps that change architectures: Batches (1P, P-AWS only), Managed Agents (1P, P-AWS, GC-A), server tools/Skills/Files (not on Bedrock/Vertex; Foundry only Hosted on Anthropic), server-side fallbacks (Anthropic-operated, not Foundry), `inference_geo` (1P, P-AWS, GC-A).
- Pricing: CCU marketplace billing at standard rates on P-AWS/Foundry (and GC-A); partner pricing on Bedrock/Vertex; residency premiums 1.1x vs +10%; Batch's 50% only where Batches exist; commitments and private offers drive procurement and don't transfer automatically.
- Capacity pools are independent per platform; combining platforms adds headroom at the cost of cold caches and duplicate evals.
- Residency: first-party offers US or global; EU-only inference points to Bedrock/Vertex regional or multi-region endpoints.
- Compliance: processor identity, ZDR/BAA scope (HIPAA readiness not on P-AWS), FedRAMP High toward Bedrock, PrivateLink on P-AWS; verify every claim in provider docs.
- Lock-in is in features, state, identity, and contracts — not the API shape. Decide with hard constraints first, then an explicit weighted matrix recorded in an ADR.
:::

```quiz
[
  {"q": "A team must process 3 million documents nightly at minimum cost, wants usage on its AWS invoice, and needs the Message Batches API. Which platform fits?",
   "options": ["Amazon Bedrock via the Mantle client", "Claude Platform on AWS", "Google Vertex AI with regional endpoints", "Microsoft Foundry, Hosted on Azure"],
   "answer": 1,
   "explain": "Claude Platform on AWS is Anthropic-operated with near-1P parity, including Batches, and bills through AWS Marketplace. Bedrock, Vertex, and Foundry do not offer the Message Batches API."},
  {"q": "A U.S. agency contractor needs FedRAMP High and an AWS-only processing boundary. Which platform does Anthropic's own guidance point to?",
   "options": ["Claude Platform on AWS with PrivateLink", "Amazon Bedrock", "The Claude API with `inference_geo: \"us\"`", "Claude Models on Google Cloud (Anthropic managed)"],
   "answer": 1,
   "explain": "Anthropic's Claude Platform on AWS page directs organizations needing FedRAMP High or AWS as sole data processor to Bedrock. Platform on AWS is operated by Anthropic; `inference_geo` controls location, not processor."},
  {"q": "An EU insurer must keep inference for current Claude models inside the EU and is standardized on Google Cloud. Which option satisfies the hard constraint?",
   "options": ["Claude API with `inference_geo` set to `eu`", "Anthropic-managed Google Cloud with location `europe-west1`", "Vertex AI using the `eu` multi-region endpoint", "Vertex AI using a regional `europe-west1` endpoint"],
   "answer": 2,
   "explain": "First-party inference geo offers only `us` or `global`, and Anthropic-managed Google Cloud keeps location `global`. Vertex regional endpoints serve Sonnet 4.6 and earlier only, so current models need the `eu` multi-region endpoint (at a 10% premium)."},
  {"q": "An Azure-standardized company wants Claude with code execution and the Files API through its Azure bill. What should it deploy?",
   "options": ["Foundry deployments Hosted on Azure", "Foundry deployments Hosted on Anthropic", "Bedrock through an Azure-AWS interconnect", "Claude API with an Azure Marketplace key"],
   "answer": 1,
   "explain": "Code execution, Files API, Skills, and programmatic tool calling work only on Foundry deployments Hosted on Anthropic; Azure-hosted deployments return 400 for them. Both options bill through Azure Marketplace."},
  {"q": "A company moves a workload from Bedrock to Claude Platform on AWS to gain Batches. Finance expects its negotiated Bedrock discount to apply automatically. What is true?",
   "options": ["Discounts carry over because both bill through AWS", "Private offers and discounts don't transfer automatically", "Discounts apply only after a 30-day migration period", "The discount converts into prepaid CCU credits"],
   "answer": 1,
   "explain": "Anthropic's P-AWS page states negotiated discounts and AWS Marketplace private offers don't transfer automatically between Bedrock and Platform on AWS; set up terms with the account team. P-AWS bills in arrears with no prepaid credits."},
  {"q": "After failing over from the Claude API to Bedrock during an incident, cost per request jumps for several minutes even though list prices are similar. What is the most likely cause?",
   "options": ["Bedrock adds a surcharge to traffic arriving during failover", "Caches are per platform, so requests write instead of read", "Bedrock counts the same text with a different tokenizer", "The SDK retried every failed request three times on Bedrock"],
   "answer": 1,
   "explain": "Prompt caches do not transfer between platforms; a failover starts cold and pays cache writes until the cache warms. Budget for it and keep the secondary warm with trickle traffic."}
]
```

```flashcards
[
  {"front": "Claude Platform on AWS vs Amazon Bedrock", "back": "P-AWS: Anthropic-operated and processor, near-1P features (Batches, Managed Agents, Skills, betas typically same-day), bare IDs, AWS Marketplace CCUs, PrivateLink. Bedrock: AWS-operated and processor, feature subset, `anthropic.` IDs, AWS pricing, FedRAMP High path."},
  {"front": "Anthropic-managed Google Cloud vs Vertex AI", "back": "GC-A: `AnthropicGoogleCloud`, claude.googleapis.com, Anthropic processor, near-1P features incl. Managed Agents, new Anthropic org, location global. Vertex: `AnthropicVertex`, Google processor, subset, us/eu multi-region and regional endpoints."},
  {"front": "Platforms with the Message Batches API", "back": "Claude API and Claude Platform on AWS only."},
  {"front": "Platforms with Managed Agents", "back": "Claude API, Claude Platform on AWS, Claude Models on Google Cloud (Anthropic managed)."},
  {"front": "Foundry Hosted on Azure vs Hosted on Anthropic", "back": "Azure-hosted: Anthropic service on Azure infra, US Data Zone option, no code execution/Files/Skills/PTC, basic web tools. Anthropic-hosted: all Foundry models incl. Fable, fuller features."},
  {"front": "Residency premiums by platform", "back": "1P/P-AWS/GC-A `inference_geo: us` = 1.1x; Foundry US Data Zone = 1.1x; Bedrock regional and Vertex multi-region/regional = +10% over global."},
  {"front": "First-party inference_geo options", "back": "`global` (default) or `us`. EU-only inference requires partner regional/multi-region endpoints."},
  {"front": "HIPAA readiness availability (Anthropic BAA)", "back": "Claude API (eligible features) and Foundry with Azure HIPAA config; not Claude Platform on AWS. Bedrock/Vertex rely on the cloud provider's BAA."},
  {"front": "Do capacity pools overlap across platforms?", "back": "No — P-AWS has a separate pool from 1P and Bedrock; pools add up, which enables overflow and failover."},
  {"front": "Where does lock-in actually come from?", "back": "Platform-only features, stored state (files, sessions, batches), identity/network setup, commercial commitments and private offers, org separation — not the Messages API shape."}
]
```
