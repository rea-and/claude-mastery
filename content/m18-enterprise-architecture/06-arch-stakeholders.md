---
id: arch-stakeholders
title: "Stakeholders, ROI and enablement"
minutes: 40
level: advanced
certs: ["CCAR-P:stakeholders", "CCAR-P:enablement", "CCAR-P:solution-design", "CCAR-P:governance", "CCAO-F:workflows"]
summary: "Turn technical designs into organizational outcomes: explain tradeoffs to executives, build cost and ROI models with sensitivity analysis, make build-vs-buy calls, run change management and developer enablement programs, write decision records, and measure adoption without vanity metrics."
---

The most common reason enterprise AI programs stall is not model quality. It is that executives cannot see the business case, teams do not change how they work, and nobody can explain six months later why the system was built the way it was. An architect of large-scale Claude applications has to operate in both worlds: precise enough to defend token math to a finance partner, and clear enough that a COO can decide in ten minutes. This lesson is the primary home for CCAR-P's stakeholders and enablement domains.

## Communicating tradeoffs to executives

Executives decide on **outcomes, risk, cost, and time**. Translate every technical choice into those four.

| Technical choice | Executive framing |
|---|---|
| Opus 5.5 vs Sonnet 5.5 | "Option A resolves 4 points more cases correctly and costs $0.08 more per conversation — about $80K/month at our volume. Worth it only for the escalation-prone queue." |
| Human approval gate on refunds | "Adds ~40 seconds to 6% of conversations; caps worst-case loss from a manipulated agent at $500 per incident." |
| Batch API for document processing | "Halves model cost; results arrive overnight instead of in seconds. Fine for back-office, not for the customer portal." |
| Multi-platform failover | "Raises target availability, costs ~3 engineer-weeks plus duplicate evaluation each quarter." |

Principles:
- **Lead with the decision you need**, then the options, then the recommendation. Not with architecture.
- **Quantify with ranges and confidence.** "Deflection between 30% and 50%, most likely 40%, based on a 2,000-conversation pilot" beats "about half."
- **Name the demo-to-production gap.** Prototypes show the median case; production is the long tail of edge cases, integrations, guardrails, and evaluation. Budget and timeline should reflect it.
- **Make risk concrete**: worst credible failure, the control that bounds it, and the residual. Avoid both "AI is safe" and vague fear.
- **Show the quality-latency-cost triangle explicitly** and let the business choose the corner per use case.

A one-page decision memo structure works well: *Decision requested · Context (one paragraph) · Options (2–3, with outcome, cost, risk, time) · Recommendation and why · What we will measure · Reversibility.* The last line matters: many AI decisions (model choice, effort level, prompt) are cheap to reverse; platform and data-architecture choices are not. Executives will move faster when they know which is which.

## Cost modeling

Model cost at the level of the **unit of value**: cost per resolved ticket, per processed document, per merged PR, per answered question — not cost per request or per token.

### Total cost of ownership

| Component | Examples | Often forgotten? |
|---|---|---|
| Model usage | Input, cache writes/reads, output, thinking tokens (billed as output), refusals in billed categories | Thinking tokens and retries |
| Platform features | Web search ($10 per 1,000 on the Claude API), Managed Agents session runtime ($0.08 per session-hour while running), code execution, residency multipliers (1.1x for US-only inference) | Yes |
| Infrastructure | Gateway, queues, vector DB, sandboxes, storage, observability backend | Sometimes |
| Human-in-the-loop | Review queues, approvals, escalations, QA sampling | **Very often — frequently the largest line** |
| Evaluation | Labeling, eval runs on every change, judge calls, red-teaming | Yes |
| Engineering and operations | Build team, on-call, migrations every few months | Migrations |
| Governance | Security review, legal, audits, training | Yes |

Prices from Anthropic's pricing page at the time of writing; re-check before budgeting.

### Worked ROI model: support deflection

Baseline: 1.2M support contacts per year handled by humans at a fully loaded **$7.00 per contact** → **$8.40M/year**.

Proposal: the support agent from [reference architectures](lesson:arch-reference) handles every contact first; resolves a share autonomously; escalated contacts arrive with a structured summary that cuts human handle time by 15% ($5.95 per escalated contact). AI run cost: $0.08 model + $0.04 infrastructure and observability = **$0.12 per contact**. Year-1 investment: build team $1.0M, evaluation and QA program $0.2M.

| | Pessimistic (30% resolved) | Expected (45%) | Optimistic (55%) |
|---|---|---|---|
| AI run cost (1.2M × $0.12) | $0.144M | $0.144M | $0.144M |
| Human cost for escalations | 840K × $5.95 = $5.00M | 660K × $5.95 = $3.93M | 540K × $5.95 = $3.21M |
| Year-1 fixed (build + eval) | $1.20M | $1.20M | $1.20M |
| **Total year-1 cost** | **$6.34M** | **$5.27M** | **$4.56M** |
| **Net savings vs $8.40M** | **$2.06M** | **$3.13M** | **$3.84M** |
| ROI on year-1 investment ($1.344M) | 153% | 233% | 286% |

What makes this model credible:
- **Sensitivity on the variable that matters.** Resolution rate swings savings by ~$1.8M; model price barely matters (doubling model cost changes savings by ~$0.1M). Spend effort improving resolution quality, not shaving tokens.
- **Quality guardrails in the model.** Resolution must be *correct* resolution: include a CSAT or re-contact-rate constraint, otherwise the system "saves" money by closing tickets wrongly.
- **Ramp, not step.** Year 1 rarely starts at steady state; model a 3–6 month ramp.
- **Pilot data, not vendor claims.** Every assumption traces to a measured pilot.

### Productivity ROI for internal tools

For coding assistants and knowledge tools, ROI is harder: time savings are self-reported and easily overstated, and saved time does not automatically become output. Prefer measured outcomes — cycle time, throughput of merged changes, lead time for changes and change-failure rate (DORA metrics), review latency — alongside developer-experience surveys (e.g., the SPACE framework's satisfaction and efficiency dimensions). Compare cohorts (adopters vs. not-yet-adopters, or before/after with controls), and report quality metrics (revert rate, incident rate) next to speed so nobody optimizes one at the other's expense.

## Build vs buy

There is a spectrum, not a binary:

```mermaid
flowchart LR
  A["Buy the app: Claude Team or Enterprise, Claude Code seats"] --> B["Configure: Projects, connectors, skills, plugins, managed settings"]
  B --> C["Compose: Managed Agents (Anthropic-hosted harness and sandbox)"]
  C --> D["Build: Messages API / Agent SDK in your stack"]
  A2["Buy a vertical vendor built on Claude"] -.-> A
```

| Factor | Favors buy / configure | Favors build |
|---|---|---|
| Differentiation | Commodity capability (drafting, research, coding help) | Core to your product or competitive advantage |
| Integration depth | Standard connectors suffice | Deep, custom systems of record; custom ACLs |
| Control and compliance | Vendor controls meet requirements | Need custom data flows, residency, isolation, audit |
| Time to value | Weeks | Months acceptable |
| Usage shape | Many knowledge workers, varied tasks | High-volume, narrow, repeatable task |
| Economics | Seat pricing cheaper at your usage | Per-token at scale cheaper; your own product margin |
| Talent | No AI platform team | Platform team in place |

Common good answers: **buy** Claude Enterprise for general knowledge work and Claude Code for engineers; **compose** with Managed Agents when you need a custom agent but do not want to host the loop and sandboxes; **build** on the Messages API when the AI is your product, the workflow is high-volume and narrow (extraction, routing), or you need deep integration and control. Product-level selection detail is in [product selection](lesson:apps-product-selection); agent-surface choice in [Managed Agents](lesson:agents-managed) and [Agent SDK](lesson:agents-agent-sdk).

:::exam Build vs buy distractors
Scenario: "A 300-person firm wants staff to summarize documents and draft emails using internal files." The Anthropic-preferred answer is usually the configured product (Claude Team/Enterprise with Projects and connectors), not a custom RAG platform. Conversely, "embed document extraction into our claims system processing 50,000 forms a day" points to building on the API (structured outputs, Batch). The distractor is over-engineering for commodity needs, or under-engineering a core, high-volume workflow with a chat UI.
:::

## Change management

Technology adoption is a people problem. Use a recognized framework so the program has structure — for example **ADKAR** (Awareness, Desire, Knowledge, Ability, Reinforcement) or **Kotter's 8 steps** — and map AI-specific actions to it:

| ADKAR stage | AI program actions |
|---|---|
| Awareness | Leadership explains *why* (business goals), what changes, what does not; clear acceptable-use policy |
| Desire | Address job-security concerns honestly; show peers' wins; involve teams in choosing use cases |
| Knowledge | Role-based training; Anthropic's AI Fluency framework (Delegation, Description, Discernment, Diligence) for knowledge workers ([AI fluency](lesson:ai-fluency)) |
| Ability | Hands-on labs on real work, office hours, champions embedded in teams, templates and skills that make the first win easy |
| Reinforcement | Celebrate measured outcomes, update job workflows and performance expectations, retire the old process |

Lessons that recur across deployments:
- **Redesign the workflow, not just the tool.** A claims team that keeps its old 7-step process and adds Claude at step 4 gets marginal gains; one that redesigns around AI-first triage plus human judgment gets step changes.
- **Champions network**: one trained champion per 20–50 users, with a channel to the platform team. Champions surface friction and spread patterns faster than central training.
- **Start with willing, high-signal teams** whose wins are visible and measurable, then expand.
- **Make policy enabling, not just restrictive**: publish what *is* allowed (approved tools, data classes) alongside what is not, so people do not route around policy with unapproved tools.

## Developer enablement programs

For engineering organizations building on Claude, a central **AI platform team** turns every team's first project from months into days by providing golden paths:

| Asset | What it contains |
|---|---|
| Starter templates | Service skeletons with the SDK, streaming, retries, caching, refusal fallbacks, OpenTelemetry wired in |
| Shared gateway | Credentials (WIF), attribution, quotas, metering, policy ([integration](lesson:arch-integration)) |
| Eval harness | Dataset format, graders, CI gate integration, dashboards ([evals](lesson:evals-iteration)) |
| Guardrail components | Moderation screen, injection screen, PII redaction, policy-engine hooks ([guardrails](lesson:sec-guardrails)) |
| MCP server catalog | Approved, OAuth-secured servers for core systems (CRM, ticketing, docs) |
| Claude Code distribution | Org plugin marketplace with skills, subagents, hooks, and MCP configs; managed settings; CLAUDE.md conventions ([plugins](lesson:cc-plugins)) |
| Reference architectures and ADR templates | The patterns in this module, adapted to your stack |
| Learning paths | Internal courses mapped to certifications (CCDV-F for developers, CCAR-F/CCAR-P for architects, CCAO-F for broader staff) |

Program mechanics: office hours, a design-review service for new AI projects (with the governance intake from [governance](lesson:sec-governance)), internal showcases, hackathons with real backlog problems, and a feedback loop where recurring questions become docs or template features. Measure the platform by **time-to-first-production-deployment** and **percentage of AI projects on the golden path**.

## Documentation and decision records

AI systems accumulate decisions whose rationale evaporates: why Sonnet and not Opus, why effort `medium`, why the refund cap is $500, why Bedrock. Capture them in **Architecture Decision Records (ADRs)** — short, immutable documents in the repository (Michael Nygard's format: Title, Status, Context, Decision, Consequences), extended with LLM-specific fields:

```markdown title="docs/adr/0014-support-agent-model-and-effort.md"
# ADR-0014: Support agent runs on Claude Sonnet 5.5 at effort "medium"

Status: Accepted (2026-11-20). Supersedes ADR-0009.
Owners: Support Platform team. Review trigger: new model release, or eval regression > 2 pts.

## Context
Opus 5 → Opus 5.5 / Sonnet 5.5 migration (ADR-0009 chose Opus 5 at high).
Eval suite support-regression@22 (1,840 cases, stratified by intent and language).

## Options considered
| Option | Resolution correct | Policy violations | Cost / conversation | p95 latency |
|---|---|---|---|---|
| Opus 5.5, medium | 91.8% | 0 | $0.16 | 9.1 s |
| Sonnet 5.5, medium | 90.9% | 0 | $0.08 | 6.4 s |
| Sonnet 5.5, low | 87.2% | 0 | $0.06 | 4.9 s |

## Decision
Sonnet 5.5 at medium for all intents; route the "billing dispute" intent (3% of traffic,
-4.1 pts on Sonnet) to Opus 5.5 at medium.

## Consequences
+ Halves model cost (~$80K/month at current volume); lower latency.
- Two models: two cache namespaces and two rate-limit pools to plan.
Revisit when: billing-dispute volume > 10%, or a new Sonnet release.
```

Other living documents per AI application: a **system card** (purpose, users, model and bundle version, data flows, known limitations, eval results, guardrails, owners — the application-level analogue of a model card), **runbooks** for the incident classes in [lifecycle and operations](lesson:arch-lifecycle), and a **prompt changelog** tied to bundle versions. Keep them in the repo next to the code so changes travel through review.

## Measuring adoption

Measure a funnel, then tie it to outcomes:

```mermaid
flowchart LR
  A["Access: licensed / provisioned"] --> B["Activation: first meaningful use"]
  B --> C["Habit: weekly active, retained after 8 weeks"]
  C --> D["Depth: advanced features, workflows, agents"]
  D --> E["Outcome: business metric moved"]
```

| Stage | Metrics | Sources |
|---|---|---|
| Access | Seats provisioned, teams onboarded | Admin consoles, SSO/SCIM |
| Activation | % of provisioned users active in first 2 weeks | Product analytics; Claude Enterprise Analytics API; Claude Code analytics |
| Habit | WAU/MAU, cohort retention at 4/8/12 weeks | Same |
| Depth | Share using Projects, connectors, skills, agents; % PRs with AI assistance; automated workflows in production | Analytics APIs, repo metadata, Usage and Cost Analytics API by `product`/`actor` |
| Outcome | Cycle time, deflection, documents per FTE, CSAT, error rates | Business systems |

Pitfalls:
- **Vanity metrics**: tokens consumed, prompts sent, or "hours saved" from surveys alone. Tokens are a cost, not an outcome.
- **Averages hide distribution**: a few power users can carry the mean; report medians and the share of users above a meaningful-use threshold.
- **No baseline**: capture pre-rollout metrics or a comparison cohort before launch.
- **Measuring too early**: novelty spikes in week one; retention at week 8 is the real signal.

:::key Key takeaways
- Frame every technical choice in outcomes, risk, cost, and time; lead with the decision; quantify with ranges; state reversibility.
- Model cost per unit of value with full TCO — human review and evaluation are often the biggest lines — and run sensitivity on the drivers that matter.
- Build vs buy is a spectrum: buy/configure commodity capability, compose with Managed Agents, build when AI is the product or the workflow is high-volume and deeply integrated.
- Change management needs structure (ADKAR/Kotter), workflow redesign, champions, and enabling policy.
- A platform team's golden paths (templates, gateway, eval harness, guardrails, MCP catalog, Claude Code plugins) are the highest-leverage enablement investment.
- Record decisions in ADRs with eval evidence and revisit triggers; maintain a system card per application.
- Measure adoption as a funnel ending in business outcomes; avoid tokens and self-reported hours as success metrics.
:::

```quiz
[
  {"q": "In the support-deflection ROI model, which assumption should the team spend the most effort validating?",
   "options": ["The per-token price of the main model", "The autonomous resolution rate", "The infrastructure cost per conversation", "The number of tools the agent can call"],
   "answer": 1,
   "explain": "Sensitivity analysis shows resolution rate swings savings by millions while doubling model cost moves them by about $0.1M. Resolution must also be correct, measured by CSAT or re-contact rate."},
  {"q": "A 300-person consulting firm wants staff to summarize client documents and draft deliverables using shared files. What is the most appropriate recommendation?",
   "options": ["Build a custom RAG platform on the Messages API with a vector DB", "Claude Team or Enterprise, using Projects and connectors over the shared files", "Deploy a multi-agent research system on Managed Agents for every user", "Fine-tune a model on client documents and host it in a private cloud"],
   "answer": 1,
   "explain": "General knowledge work with standard sources is a commodity capability; the configured product delivers value in weeks. Custom platforms are over-engineering here."},
  {"q": "Six months after launch, nobody remembers why the support agent uses two models with a routing rule. What practice would have prevented this?",
   "options": ["Detailed code comments in the routing function", "An ADR with options, evidence, and revisit triggers", "A wiki page listing the models currently in production", "Monthly status emails summarizing the platform's metrics"],
   "answer": 1,
   "explain": "ADRs capture context, options with evidence, consequences, and when to revisit, versioned alongside the code. Inventories and comments record what, not why."},
  {"q": "Leadership asks for a single metric to prove the Claude rollout to engineering is succeeding. Which is the best choice?",
   "options": ["Total tokens consumed per month across all engineering teams", "Lead time and change-failure rate against a pre-rollout baseline", "Average self-reported hours saved per developer in a quarterly survey", "Number of prompts sent per developer per day in Claude Code"],
   "answer": 1,
   "explain": "Outcome metrics with a comparison and a quality counterweight show real impact. Tokens and prompts measure activity and cost; self-reported savings are easily overstated."},
  {"q": "An exec asks whether to approve multi-platform failover. Which framing best supports the decision?",
   "options": ["A diagram of the router, circuit breakers, and capability matrix", "A statement that failover is industry best practice for AI apps", "Availability gain, cost, risk removed, and reversibility", "A list of the HTTP status codes that trigger failover between providers"],
   "answer": 2,
   "explain": "Executives decide on outcomes, cost, risk, and time. Architecture detail and best-practice appeals do not let them weigh the tradeoff."}
]
```

```flashcards
[
  {"front": "Four dimensions for executive framing", "back": "Outcomes, risk, cost, time — plus reversibility of the decision."},
  {"front": "Unit for AI cost modeling", "back": "Cost per unit of value (resolved ticket, processed document, merged PR), not per request or per token."},
  {"front": "Most often forgotten TCO lines", "back": "Human-in-the-loop review, evaluation/labeling, migrations, platform features (web search, session runtime), governance."},
  {"front": "Build-vs-buy spectrum", "back": "Buy the app → configure (Projects, connectors, skills, plugins) → compose (Managed Agents) → build (Messages API / Agent SDK)."},
  {"front": "ADKAR", "back": "Awareness, Desire, Knowledge, Ability, Reinforcement — a change-management framework to structure AI adoption."},
  {"front": "Anthropic AI Fluency 4Ds", "back": "Delegation, Description, Discernment, Diligence."},
  {"front": "ADR core sections (Nygard)", "back": "Title, Status, Context, Decision, Consequences — extended for AI with options + eval evidence, owners, and revisit triggers."},
  {"front": "Adoption funnel", "back": "Access → activation → habit (retention) → depth → business outcome."},
  {"front": "Platform team success metrics", "back": "Time to first production deployment; share of AI projects on the golden path."}
]
```
