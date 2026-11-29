---
id: ccarp-blueprint
title: "CCAR-P blueprint and review map"
minutes: 35
level: advanced
certs: ["CCAR-P:solution-design", "CCAR-P:models-context", "CCAR-P:integration", "CCAR-P:evaluation", "CCAR-P:governance", "CCAR-P:stakeholders", "CCAR-P:enablement"]
summary: "Understand what the Claude Certified Architect — Professional exam measures across its seven domains, how it differs from the Foundations exams, and which lessons and facts to review for each domain."
---

The Claude Certified Architect — Professional (CCAR-P) exam is the only Professional-level exam in the Claude certification program. It assumes you can already build with Claude. What it tests is whether you can **deliver Claude at enterprise scale**: turn a business problem into an architecture, integrate with systems of record without creating security gaps, prove the system works with evaluations, satisfy governance and compliance, and bring stakeholders through the lifecycle. This lesson maps each domain to the lessons that teach it and lists the decision patterns the exam rewards.

:::warning Source status (checked 2026-11-29)
The official CCAR-P guide (v1.0, effective July 2026) is distributed through the Claude Partner Network portal. The domains, weights and format below agree across third-party summaries of that guide (aguidetocloud.com, educative.io, whizlabs.com). The **63 → 70 item change on 7 Dec 2026** matches the CCDV-F v1.1 pattern, but we could not confirm it from a public source. Neither could we find v1.1 domain weights, so the July 2026 weights are used here. Check the current guide on the partner portal before booking.
:::

## The exam at a glance

| | Detail |
|---|---|
| Items | **63** under guide v1.0. **70 from 7 Dec 2026** (reported). Expect some of the 70 to be unscored pilots, as on CCDV-F, and confirm in the guide |
| Item types | Multiple-choice (one of four) and multiple-response (the stem says how many to pick). A multiple-response item is scored as a single unit, with no partial credit |
| Item style | **Standalone.** Unlike CCAR-F, items are not grouped under shared case scenarios. Each item carries its own enterprise mini-scenario in the stem |
| Time | 120 minutes (about 1 min 43 s per item at 70 items) |
| Pass mark | Scaled 720 on a 100–1,000 scale. Per-domain percentages on the score report are diagnostic only |
| Fee | $175 USD |
| Validity | 12 months |
| Eligibility | Claude Partner Network employees with a recognised employer email domain (check the current [landscape](lesson:cert-landscape)) |

### How Professional differs from Foundations

| | [CCAR-F](lesson:ccarf-blueprint) | CCAR-P |
|---|---|---|
| Altitude | Implementing an agent system: SDK options, hooks, tool schemas, CLAUDE.md | Delivering a program: architecture, risk, compliance, stakeholders, operations |
| Item framing | 4 of 6 published scenarios, many items each | Standalone items, each with its own scenario |
| Typical "right answer" | The correct mechanism (a hook, a schema, a subagent) | The **balanced decision** that meets business, risk and operational constraints together, often phased, measured and reversible |
| Non-technical content | Minimal | About 28% (Stakeholders 14% and the non-technical half of Governance 14%) |

:::exam The Professional answer shape
Items usually include one option that is technically excellent but ignores a constraint (compliance, budget, SLA, team skills), one that is over-engineered, one that is prompt-only or hand-waved, and one **proportionate** option that meets every stated constraint and can be measured or reversed. Choose the proportionate one. When two options look equally good, prefer the one that (a) is backed by evaluation data, (b) keeps a human in the loop where the cost of error is high, and (c) can be rolled out in stages.
:::

## Weights

| # | Domain | Weight | ≈ items at 70 |
|---|---|---|---|
| 3 | Integration | **19%** | 13 |
| 1 | Solution Design & Architecture | **17%** | 12 |
| 4 | Evaluation, Testing & Optimisation | **16%** | 11 |
| 5 | Governance, Safety & Risk Management | **14%** | 10 |
| 6 | Stakeholder Communication & Lifecycle Management | **14%** | 10 |
| 2 | Claude Models, Prompting & Context Engineering | **13%** | 9 |
| 7 | Developer Productivity & Operational Enablement | **7%** | 5 |

```mermaid
flowchart LR
  D["Discovery & business case (Stakeholders)"] --> A["Architecture (Solution Design)"]
  A --> M["Models, prompts, context"]
  A --> I["Integration: tools, data, identity"]
  M --> E["Evaluation & optimisation"]
  I --> E
  E --> G{"Governance gate: risk, compliance, HITL"}
  G -->|approved| R["Staged rollout & operations (Lifecycle)"]
  R --> F["Feedback loops & SLA review"]
  F --> E
  R --> P["Team enablement: Claude Code, tooling"]
```

The flow shows how the domains depend on each other. Many items sit on one of the arrows: an evaluation result that should gate a governance decision, or a stakeholder SLA that should drive a model choice.

## Domain-by-domain review map

### 1. Solution Design & Architecture — 17%

**What it tests:** turning business problems into architectures. Choosing between a single augmented-LLM call, a workflow and an agent. Multi-agent orchestration. Tying the design to measurable business value.

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Pattern selection | Is the task open-ended enough to need an agent? Apply the four tests: complexity, value, viability, cost of error. Otherwise use a workflow (chaining, routing, parallelization, evaluator-optimizer) | [Workflows vs agents](lesson:agents-patterns) |
| Multi-agent design | Coordinator–subagent with explicit context passing. Parallelism for breadth. Token-cost multipliers. When one agent is enough | [Multi-agent](lesson:agents-multi-agent) |
| Build surface | Messages API with your own loop, Tool Runner, Agent SDK, or Managed Agents (hosted harness and sandbox, versioned agents, scheduled deployments, outcomes) | [Agent SDK](lesson:agents-agent-sdk), [Managed Agents](lesson:agents-managed), [SDK bridge](lesson:cc-agent-sdk-bridge) |
| Platform | Claude API, Claude Platform on AWS, Bedrock, Vertex AI, Anthropic-managed Google Cloud, Microsoft Foundry. Features differ by platform | [Platforms](lesson:arch-platforms) |
| Reference designs | Support agent, research system, extraction pipeline, coding platform, knowledge assistant | [Reference architectures](lesson:arch-reference) |

### 2. Claude Models, Prompting & Context Engineering — 13%

**What it tests:** trade-offs in model selection, system prompts and guardrails, prompting technique, context-window and token optimisation, caching, and Skills.

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Model choice | Capability against price against latency. Try the most capable model at lower effort before building a multi-model cascade | [Model family](lesson:llm-claude-models), [Thinking concepts](lesson:llm-thinking-effort), [API effort](lesson:api-thinking-effort) |
| System prompts | Role, context and the reason behind each rule. Data kept separate from instructions. Guardrails written as policy and enforced in code | [Structure](lesson:prompt-structure), [Core principles](lesson:prompt-core-principles) |
| Context engineering | Just-in-time retrieval, context rot, compaction versus context editing versus external memory | [Chaining & context](lesson:prompt-chaining-context), [Long context](lesson:ctx-long-context) |
| Caching and tokens | Stable prefix design, TTL choice, cost per completed task | [Prompt caching](lesson:ctx-prompt-caching), [Cost & latency](lesson:ctx-cost-latency) |
| Skills | Packaging organisational know-how with progressive disclosure. Skills versus MCP versus system prompt | [Agent Skills](lesson:agents-skills) |

### 3. Integration — 19% (largest)

**What it tests:** avoiding tool and capability bloat, least privilege, gaps in authentication and authorisation, RAG pipeline design, choosing a protocol (MCP, plain API/CLI tools, agent-to-agent), accuracy-versus-latency trade-offs, and observability at scale.

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Tool surface | Fewer, well-described, well-scoped tools. Tool search for large catalogues. Splitting tools across agents by role | [Tool design](lesson:tools-design), [Advanced tools](lesson:tools-advanced) |
| Identity and authorisation | Propagate the *end user's* identity to systems of record rather than using a shared super-user. Avoid the confused deputy. Use OAuth 2.1 for remote MCP and vault credentials in Managed Agents | [Enterprise integration](lesson:arch-integration), [MCP advanced](lesson:mcp-advanced), [Secrets](lesson:sec-secrets-data) |
| Protocol choice | MCP for reusable, shared integrations. Direct tools or CLI for one-off, app-local needs. Skills for procedures | [Integrating MCP](lesson:mcp-integration), [MCP architecture](lesson:mcp-architecture) |
| RAG | Chunking, contextual retrieval, hybrid search, reranking, agentic search, citations | [RAG](lesson:ctx-rag) |
| Integration mechanics | Async queues, idempotency keys, webhooks, rate-limit-aware scheduling, gateway layer, multi-tenant isolation | [Enterprise integration](lesson:arch-integration), [Errors & limits](lesson:api-errors-limits) |
| Observability | Logging `usage`, OpenTelemetry traces, session viewers, alerting on failure clusters | [Observability](lesson:evals-observability) |

### 4. Evaluation, Testing & Optimisation — 16%

**What it tests:** evaluation metrics and test frameworks, A/B testing, telling apart *prompt failure*, *hallucination* and *model mismatch*, optimising cost, latency and tokens, and monitoring.

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Success criteria | Specific and measurable, agreed with the business. A dataset drawn from real traffic plus edge cases | [Success criteria](lesson:evals-success-criteria) |
| Graders | Code graders first. An LLM judge with a rubric, calibrated against humans. Human review sampled by risk | [Grading](lesson:evals-grading) |
| Experimentation | Offline eval, then shadow, then A/B or canary. Regression suite in CI. Migration evals | [Iteration](lesson:evals-iteration), [Lifecycle](lesson:arch-lifecycle) |
| Failure diagnosis | **Prompt failure:** the instruction is ambiguous or missing, so a better prompt fixes it. **Hallucination:** content is not grounded in the provided sources, so add grounding, citations, permission to say "I don't know", and retrieval fixes. **Model mismatch:** the task is beyond the model or effort tier, so the same prompt passes on a stronger model or at higher effort | [Capabilities & limits](lesson:llm-capabilities-limits), [Reasoning & output](lesson:prompt-reasoning-output) |
| Optimisation | Lever order: caching, input and output hygiene, batch, effort, then model and routing. Judge by cost per completed task | [Cost & latency](lesson:ctx-cost-latency), [Batches](lesson:ctx-batches) |

### 5. Governance, Safety & Risk Management — 14%

**What it tests:** guardrails and safety controls, LLM failure modes, human-in-the-loop, compliance (GDPR, HIPAA, FedRAMP), and ethical AI (bias, fairness, transparency).

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Guardrails | Policy enforced in code. Input and output screening. `refusal` handling with fallbacks. PII handling | [Guardrails](lesson:sec-guardrails) |
| Threats | Direct and indirect prompt injection, tool poisoning, data exfiltration through tools | [Prompt injection](lesson:sec-prompt-injection) |
| Human-in-the-loop | Gate by *cost of error and reversibility*, not as a blanket rule. Escalate on explicit criteria | [Reliability](lesson:agents-reliability), [Agent loop](lesson:agents-loop-design) |
| Compliance and data | Retention, ZDR eligibility (and which features are excluded), BAAs, regional processing (`inference_geo`), CMEK, choosing the platform for data residency | [Secrets & data](lesson:sec-secrets-data), [Platforms](lesson:arch-platforms) |
| Organisational controls | Workspaces, RBAC, spend limits, audit trails, risk registers, model risk management | [Governance](lesson:sec-governance) |
| Fairness and transparency | Bias evaluation by stratifying evals on demographic or segment slices. Disclosing AI use. Explainable decision records | [Grading](lesson:evals-grading), [Stakeholders](lesson:arch-stakeholders) |

:::pitfall Compliance answers depend on the feature, not only the vendor
"Anthropic supports X" is rarely the whole answer. For example, Managed Agents and message threads are **not** ZDR-eligible, and Fable 5.2 requires 30-day retention unless Anthropic has authorised otherwise. A ZDR or HIPAA-bound design must avoid those features or route that workload differently. Read the scenario for the regulatory constraint and check every component against it.
:::

### 6. Stakeholder Communication & Lifecycle Management — 14%

**What it tests:** structured discovery, communicating trade-offs, feedback loops and SLA alignment, documentation and handoff, and lifecycle phases.

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Discovery | Start from the business outcome and the current baseline, not from a technology. Identify the users, the data, the risk owner and the success metric | [Stakeholders & ROI](lesson:arch-stakeholders), [Success criteria](lesson:evals-success-criteria) |
| Communicating trade-offs | Present options with cost, latency, quality and risk quantified from eval data. Say what is uncertain | [Stakeholders & ROI](lesson:arch-stakeholders) |
| SLAs and feedback | Translate SLAs into p95 latency and quality thresholds. Build user feedback into eval sets | [Observability](lesson:evals-observability), [Lifecycle](lesson:arch-lifecycle) |
| Lifecycle | Pilot, staged rollout, canary, incident response, deprecations and migrations with eval gates | [Lifecycle](lesson:arch-lifecycle) |
| Documentation and handoff | Decision records, runbooks, versioned prompts and configs, ownership | [Lifecycle](lesson:arch-lifecycle), [Stakeholders & ROI](lesson:arch-stakeholders) |

### 7. Developer Productivity & Operational Enablement — 7%

**What it tests:** configuring Claude tooling for teams (especially Claude Code), AI-assisted developer workflows, and operational debugging.

| Skill | Decision the exam probes | Review in |
|---|---|---|
| Team configuration | Managed settings for org policy, a committed project `.claude/settings.json` and CLAUDE.md, plugins and marketplaces for distribution | [Settings](lesson:cc-settings), [CLAUDE.md](lesson:cc-claude-md), [Plugins](lesson:cc-plugins) |
| Guardrails for developers | Permission rules, sandboxing, hooks, Claude Approvals for PR governance, LLM gateways, OpenTelemetry usage monitoring | [Permissions](lesson:cc-permissions-sandbox), [Enterprise security](lesson:cc-security-enterprise), [Hooks](lesson:cc-hooks) |
| AI-assisted workflows | Explore → plan → code, TDD, CI review, multi-agent workflows and their cost | [Explore-plan-code](lesson:cc-explore-plan-code), [CI/CD](lesson:cc-ci-cd), [Multi-agent workflows](lesson:cc-multi-agent-workflows) |
| Operational debugging | Diagnosing failures from traces and logs, cost anomalies, rate-limit planning | [Observability](lesson:evals-observability), [Debugging](lesson:cc-debugging-refactoring) |

## High-yield checklist

### Decision heuristics (most items turn on one of these)
- [ ] **Start simple and earn complexity.** Single call, then workflow, then agent, then multi-agent. Each step needs a stated reason: open-endedness, breadth, or context isolation.
- [ ] **Enforce policy in code** (gates, schemas, hooks, permissions, allowlists). Prompts guide behaviour but don't guarantee it.
- [ ] **Gate human review by risk:** irreversible, high-value or regulated actions go to a human. Low-risk, reversible actions are automated and sampled.
- [ ] **Measure before you change anything.** Baseline, eval set, then the change, then a comparison per category. Use shadow or canary before full rollout.
- [ ] **Diagnose before you fix.** Prompt failure, hallucination and model mismatch each have a different remedy.
- [ ] **Least privilege end to end.** Scope tools per agent role, propagate user identity, use short-lived credentials (workload identity federation, vaults), and send no secrets into the model's context.
- [ ] **Choose features that fit the constraints.** Check data residency, retention, ZDR, HIPAA and platform availability for every component.
- [ ] **Quantify trade-offs for stakeholders** using cost per completed task, p95 latency, and quality on the eval set.

### Platform facts that often decide an item
- [ ] Opus 5.5 ($4/$20 per MTok, effort default `medium`) is the default workhorse. Sonnet 5.5 ($2/$10) covers fast everyday work, Haiku 5.5 ($0.10/$0.50) high-volume, simple tasks, and Fable 5.2 ($8/$40) the hardest long-horizon work.
- [ ] Caches are scoped to one model, so a cascade across models gives up cache reuse. Cache reads cost about 0.1× of input (0.05× on Opus 5.5 and Sonnet 5.5).
- [ ] Batches are 50% off, finish within 24 hours, and are for work where nobody is waiting.
- [ ] **Managed Agents** gives you an Anthropic-hosted loop and sandbox, versioned agents, vault credentials substituted at egress, permission policies (`always_allow`, `always_ask`, `auto`; MCP defaults to `always_ask`), outcomes graded against rubrics, and scheduled deployments. It is beta, not ZDR or HIPAA eligible, and not available on Bedrock, Vertex AI or Foundry.
- [ ] **Claude Platform on AWS** is operated by Anthropic with typically same-day API parity (check per-feature exceptions). **Bedrock, Vertex AI and Foundry** are partner platforms, and feature availability varies.
- [ ] **Admin API**: workspaces, members, API keys, RBAC, spend limits, rate-limit reports. The **Usage and Cost Analytics API** reports usage and cost. **OpenTelemetry** provides tracing.
- [ ] **Server-side refusal fallbacks** keep a refused request alive on a fallback model. Handle `stop_reason: "refusal"` everywhere.

:::key Key takeaways
- Seven domains: Integration 19, Solution Design 17, Evaluation 16, Governance 14, Stakeholders 14, Models & Context 13, Enablement 7.
- 63 items under v1.0, reportedly 70 from 7 Dec 2026. 120 min, scaled 720, $175, standalone scenario items.
- About 28% of the exam is non-technical, covering stakeholders, compliance and ethics. Study it deliberately.
- The best answer is the proportionate, measured, reversible decision that meets every constraint in the stem.
- Check every component against compliance and platform constraints. Feature eligibility matters as much as vendor eligibility.
:::

```quiz
[
  {"q":"How are CCAR-P items structured compared with CCAR-F?","options":["Both draw 4 of 6 published case scenarios","Standalone items, each carrying its own enterprise mini-scenario","CCAR-P is free-text case analysis that human examiners grade against a rubric","CCAR-P items are recall questions on platform facts with no scenario framing"],"answer":1,"explain":"CCAR-F draws 4 of 6 published scenarios and asks several items about each. CCAR-P uses standalone items, so each stem sets up its own context and constraints that you have to read fresh."},
  {"q":"Which CCAR-P domain carries the highest weight?","options":["Solution Design & Architecture (17%)","Evaluation, Testing & Optimisation (16%)","Integration (19%)","Governance, Safety & Risk (14%)"],"answer":2,"explain":"Integration is 19%, covering tool surface, least privilege, authn/authz, RAG, protocol choice and observability. Solution Design is second at 17%."},
  {"q":"A regulated client requires zero data retention for all model traffic. The proposed design uses Managed Agents for a long-running document-processing agent. What is the best architectural response?","options":["Proceed, because Managed Agents inherits the organisation's ZDR configuration","Keep the agent, but run its loop on the Messages API with ZDR-eligible features","Drop the agent and route the documents to a manual processing team instead","Keep Managed Agents and delete each session immediately after the run ends"],"answer":1,"explain":"Managed Agents is not currently ZDR-eligible, and deleting sessions afterwards doesn't change eligibility. The proportionate answer keeps the agent design and moves it to a self-hosted loop on ZDR-eligible features, which satisfies the constraint without abandoning the solution."},
  {"q":"An eval shows a summarisation feature invents figures that do not appear in the source documents, while the same prompt on a stronger model also invents figures. What is the most likely category of failure, and the first remedy?","options":["Model mismatch: move the feature to Fable 5.2, the most capable model available","Prompt failure: rewrite the instructions to be firmer","Hallucination: require citations, allow 'not stated', and check retrieval","Eval failure: remove the cases with invented figures from the eval set entirely"],"answer":2,"explain":"Content not grounded in the sources is hallucination, and it persists across models, so model mismatch is unlikely. The remedies are grounding: cite or extract quotes first, give explicit permission to say a figure is absent, and fix retrieval. Removing failing cases from the eval set hides the problem."},
  {"q":"Roughly what share of CCAR-P content is substantially non-technical (stakeholder communication, lifecycle, compliance and ethics)?","options":["Under 5%","About 28%","Roughly half","About 75%"],"answer":1,"explain":"Stakeholder Communication & Lifecycle is 14%, and much of Governance, Safety & Risk (14%) covers compliance and ethics. Engineers who skip these lose a large block of items."}
]
```

```flashcards
[
  {"front": "CCAR-P format", "back": "63 items (v1.0), reportedly 70 from 7 Dec 2026; standalone scenario items; MC + multiple-response; 120 min; scaled 720; $175; 12-month validity"},
  {"front": "CCAR-P domain weights", "back": "Integration 19, Solution Design 17, Evaluation 16, Governance 14, Stakeholders 14, Models & Context 13, Enablement 7"},
  {"front": "Prompt failure vs hallucination vs model mismatch", "back": "Prompt failure: ambiguous or missing instruction, fixed by prompting. Hallucination: ungrounded content, fixed by grounding, citations and retrieval. Mismatch: beyond the model or effort tier, passes on a stronger model or higher effort"},
  {"front": "Professional-level 'right answer' shape", "back": "Proportionate, measured, reversible, and meets every stated constraint (compliance, budget, SLA, skills)"},
  {"front": "Integration domain topics", "back": "Tool bloat, least privilege, authn/authz gaps, RAG design, MCP vs API/CLI vs agent-to-agent, accuracy vs latency, observability at scale"},
  {"front": "Features to check under a ZDR constraint", "back": "Managed Agents and message threads are not ZDR-eligible; Fable 5.2 needs 30-day retention unless authorised"},
  {"front": "Enablement domain (7%) topics", "back": "Claude Code team config (managed settings, CLAUDE.md, plugins), dev guardrails (permissions, hooks, Approvals), AI-assisted workflows, operational debugging"}
]
```
