---
id: ccao-blueprint
title: "CCAO-F blueprint and review map"
minutes: 35
level: intermediate
certs: ["CCAO-F:fundamentals", "CCAO-F:prompting", "CCAO-F:products", "CCAO-F:workflows", "CCAO-F:evaluation", "CCAO-F:responsible-use", "CCAO-F:troubleshooting"]
summary: "Know exactly what the Claude Certified Associate — Foundations exam tests, how its domains are weighted before and after the 7 December 2026 update, which lessons in this app cover each domain, and the high-yield facts and judgement patterns to review."
---

The **Claude Certified Associate — Foundations (CCAO-F)** certifies practical, everyday use of Claude by professionals who are *not* building on the API: consultants, analysts, project and product managers, operations, marketing, communications, compliance and education staff. It doesn't test code. It tests **judgement**: how you frame a task, which Claude capability you pick, whether you catch a flawed output, how you fit Claude into a team workflow, and whether you handle data responsibly. This lesson is your map: the format, the domains and weights (including the blueprint change on **7 December 2026**), what each domain really tests, where this app covers it, and a high-yield checklist for the final week.

:::warning Source quality
Anthropic publishes the official exam guide in the **Anthropic Partner Academy**, behind a Claude Partner Network login. The domain names, weights and format below come from several independent third-party prep sources that agree with each other, cross-checked against Anthropic's certification announcement (July 2026) and the Pearson VUE Anthropic page. Before booking, **read the official guide for the version you will sit** and check current docs. Cross-certification logistics (Partner Network eligibility, Pearson delivery, Credly badges, retake policy) are in [The Claude certification landscape](lesson:cert-landscape).
:::

## Exam at a glance

| Item | Guide v1.0 (until 6 Dec 2026) | Guide v1.1 (from 7 Dec 2026) |
|---|---|---|
| Items | 60 scored | **70 delivered: 60 scored + 10 unscored, unidentified pilot items** |
| Time | 120 minutes | 120 minutes (~1 min 43 s per item) |
| Item types | Multiple choice and multiple response | Scenario-based; each item states how many answers to select |
| Passing score | **720** on a 100–1000 scaled score (criterion-referenced, not "72%") | 720 (unchanged) |
| Domains | 7 | 6 (Troubleshooting folded into others) |
| Reported fee / validity | about $99, 12 months | unchanged (check current docs) |
| Delivery | Proctored via Pearson (online or test centre), closed book | same |
| Audience | Non-developer professionals using Claude | same |

**Exam-day consequence of v1.1**: with 70 items in 120 minutes, your pace drops from 2 minutes to about 1:43 per item, and 10 items don't count but you can't tell which ones. Treat every item as scored, and don't let one hard scenario eat five minutes. Technique is in [Exam technique](lesson:cert-exam-technique).

## Domains and weights

### Guide v1.0 (valid through 6 December 2026)

| # | Domain | Weight | ≈ Items of 60 | App tag |
|---|---|---|---|---|
| 1 | Prompting and Task Execution | 14% | 8 | `prompting` |
| 2 | Output Evaluation and Validation | **21%** | 13 | `evaluation` |
| 3 | Product and Model Selection | 12% | 7 | `fundamentals` + `products` |
| 4 | Workflow Integration and Solution Design | 16% | 10 | `workflows` |
| 5 | Configuration and Knowledge Management | 12% | 7 | `products` |
| 6 | Governance, Risk and Responsible Use | 15% | 9 | `responsible-use` |
| 7 | Troubleshooting and Optimization | 10% | 6 | `troubleshooting` |

### Guide v1.1 (from 7 December 2026)

| # | Domain | Weight | Absorbs |
|---|---|---|---|
| 1 | Task Definition and Prompting | 15% | old D1 + prompt diagnosis and iteration (from old D7) |
| 2 | Output Evaluation and Quality Control | **20%** | old D2 |
| 3 | Capability, Model and Context Selection | 15% | old D3, now also covering capabilities such as Skills, code-executed analysis, memory, incognito |
| 4 | Workflow Design and Integration | 18% | old D4 |
| 5 | Configuration and Knowledge Management | 15% | old D5 + configuration lifecycle and degradation (from old D7) |
| 6 | Responsible Use, Data Protection and Governance | 17% | old D6 |

Reported shifts in emphasis for v1.1 (from one detailed third-party analysis, so treat as indicative): objectives are phrased as **decisions** (analyse, select, justify) rather than recall. Anthropic's **AI Fluency 4D framework** underpins every domain. There is **no recall of prices, context-window sizes or rate limits**. Either way, the content you need to know is the same. Only the bucketing changes.

```mermaid
flowchart LR
  subgraph v10["v1.0 (7 domains)"]
    A1[D1 Prompting 14%]
    A2[D2 Evaluation 21%]
    A3[D3 Product & Model 12%]
    A4[D4 Workflow 16%]
    A5[D5 Config & Knowledge 12%]
    A6[D6 Governance 15%]
    A7[D7 Troubleshooting 10%]
  end
  subgraph v11["v1.1 (6 domains)"]
    B1[D1 Task Definition & Prompting 15%]
    B2[D2 Evaluation & QC 20%]
    B3["D3 Capability, Model & Context 15%"]
    B4[D4 Workflow Design 18%]
    B5[D5 Config & Knowledge 15%]
    B6[D6 Responsible Use 17%]
  end
  A1 --> B1
  A7 -->|"prompt diagnosis"| B1
  A2 --> B2
  A3 --> B3
  A4 --> B4
  A5 --> B5
  A7 -->|"config degradation"| B5
  A6 --> B6
```

### The 4D lens across the exam

[AI Fluency](lesson:ai-fluency) defines four competencies, and they map almost one-to-one onto the domains:

| 4D competency | Meaning | Where it's tested |
|---|---|---|
| **Delegation** | Deciding whether, what and how to hand work to AI (automation / augmentation / agency) | Workflow design; product selection |
| **Description** | Communicating the product, process and performance you want | Prompting / task definition; configuration |
| **Discernment** | Critically evaluating outputs, reasoning and behaviour | Output evaluation, the biggest domain |
| **Diligence** | Responsibility: choosing tools deliberately, transparency, verifying before deployment | Responsible use; evaluation |

## Domain by domain: what is tested and where to study

### Prompting / Task definition (`prompting`): 14% → 15%

**Tests**: writing effective business prompts; specifying **audience, purpose, sources, format, constraints and approval points**; decomposing a complex request; adapting to the task type (analysis, research, drafting, brainstorming); iterating. In v1.1 this also covers **diagnosing a weak prompt**.

**Typical correct answer**: add the missing context or constraint (audience, success criteria, source, example) before anything else.
**Typical distractors**: switch model, make the prompt longer without adding the missing element, use ALL-CAPS emphasis, "ask Claude to try harder".

Study: [Core prompting principles](lesson:prompt-core-principles) · [Structure: system prompts, roles and XML](lesson:prompt-structure) · [Few-shot examples](lesson:prompt-examples) · [Reasoning and output control](lesson:prompt-reasoning-output) · [Prompt chaining](lesson:prompt-chaining-context) · [AI Fluency](lesson:ai-fluency)

### Output evaluation (`evaluation`): 21% → 20%, the largest

**Tests**: checking accuracy and completeness; spotting **hallucinations**, unsupported claims, internal inconsistencies, bias, and over-confident language (a target date turned into a commitment); **fact-checking against primary sources**; deciding when human review is mandatory; adapting output for audience and format; escalating to the accountable human.

**Typical correct answer**: verify the specific claim against the authoritative source, and route to the responsible human for consequential content.
**Typical distractors**: ask Claude to confirm its own answer, add a disclaimer, regenerate until it looks right, trust a citation without opening it.

Study: [Capabilities, limitations and failure modes](lesson:llm-capabilities-limits) · [LLMs from first principles](lesson:llm-how-it-works) (why hallucinations happen) · [Reasoning and output control](lesson:prompt-reasoning-output) (quotes-first, "I don't know") · [Success criteria](lesson:evals-success-criteria) (concept of rubrics) · [Agents reliability](lesson:agents-reliability) (provenance, conflicting sources) · [Artifacts](lesson:apps-artifacts) (Claude Data shows sources)

### Capability, model and context selection (`fundamentals` + part of `products`): 12% → 15%

**Tests**: picking **chat vs Project vs Research vs artifact vs agentic task**; Haiku vs Sonnet vs Opus on speed, cost and quality; understanding context limits, memory and when to **start fresh**; capabilities such as code execution for analysis, Skills, incognito and web search.

**Typical correct answer**: the simplest surface that fully meets the need. Code execution for numbers. A fresh chat with a summary when context has degraded.
**Typical distractors**: the biggest model by reflex, agentic workflows for one-off tasks, memory as a team knowledge base.

Study: [The Claude model family](lesson:llm-claude-models) · [Thinking, effort and speed](lesson:llm-thinking-effort) · [claude.ai essentials](lesson:apps-claude-ai-essentials) · [Choosing the right Claude surface](lesson:apps-product-selection) · [Cowork, Chrome and computer use](lesson:apps-cowork-chrome-computer) · [Office, Slack and mobile](lesson:apps-office-slack-mobile)

### Configuration and knowledge management (`products`): 12% → 15%

**Tests**: Project instructions and knowledge; uploads; connectors (Google Drive, Gmail, M365…); standing instructions; **ownership and revision** of shared knowledge; **removing superseded material**. In v1.1 also configuration lifecycle: why a once-good setup degrades (stale files, drifting instructions, memory conflicts).

**Typical correct answer**: fix the configuration at the source (remove the old file, update the Project instructions, assign an owner) rather than patching in each chat.
**Typical distractors**: add more files, tell Claude in one chat to ignore something, rely on personal memory for team knowledge.

Study: [Projects, knowledge and memory](lesson:apps-projects-memory) · [Connectors, extensions and Skills](lesson:apps-connectors-skills) · [Artifacts](lesson:apps-artifacts)

### Workflow integration and solution design (`workflows`): 16% → 18%

**Tests**: requirements and use-case analysis; mapping **inputs → drafts → reviews → handoffs → final record**; acceptance criteria; where the system of record lives; human-in-the-loop checkpoints; explaining value and limits to stakeholders; delegation choices (automation vs augmentation vs agency).

**Typical correct answer**: a workflow with explicit review gates, clear ownership, defined acceptance criteria, and outputs stored in the official system, not in a chat.
**Typical distractors**: full automation of consequential steps, skipping review "because Claude is accurate", treating chat history as the record.

Study: [AI Fluency](lesson:ai-fluency) · [Choosing the right Claude surface](lesson:apps-product-selection) · [Cowork](lesson:apps-cowork-chrome-computer) · [Workflows vs agents](lesson:agents-patterns) (concepts only) · [Stakeholders, ROI and enablement](lesson:arch-stakeholders) (communicating value) · [Scenario drills](lesson:ccao-scenarios)

### Responsible use, data protection and governance (`responsible-use`): 15% → 17%

**Tests**: appropriate vs inappropriate use; **data sensitivity** (PII, PHI, confidential), privacy and regulation; following the **organisational AI policy** and knowing who approves exceptions; transparency about AI use; consumer vs commercial data terms; **prompt injection** awareness when Claude reads external content or acts in a browser.

**Typical correct answer**: classify the data, use the approved account and configuration, minimise and redact, escalate unclear cases **before** acting, and disclose AI involvement where required.
**Typical distractors**: incognito as a compliance solution, a personal account for work data, "anonymising" by deleting names only, proceeding first and asking later.

Study: [Team & Enterprise administration and privacy](lesson:apps-admin-privacy) · [Capabilities and limitations](lesson:llm-capabilities-limits) (Usage Policy, RSP at concept level) · [Cowork, Chrome and computer use](lesson:apps-cowork-chrome-computer) (injection) · [Prompt injection](lesson:sec-prompt-injection) (concepts) · [AI Fluency](lesson:ai-fluency) (Diligence)

### Troubleshooting and optimisation (`troubleshooting`): 10% in v1.0, folded into D1/D5 in v1.1

**Tests**: diagnosing weak outputs by cause (task clarity, source fit, instruction-following, context length); **changing one variable at a time**; simple A/B comparison of prompt variants; speeding up workflows (templates, Projects, Skills).

**Typical correct answer**: isolate the cause and change one thing. Re-test on the same inputs.
**Typical distractors**: change model, prompt and sources at once; blame the model; add more detail when a constraint is missing.

Study: [Choosing the right Claude surface](lesson:apps-product-selection) (troubleshooting method) · [claude.ai essentials](lesson:apps-claude-ai-essentials) (limits) · [Prompt chaining and context engineering](lesson:prompt-chaining-context) · [Hill-climbing and regression testing](lesson:evals-iteration) (the idea of comparing variants)

## In scope and out of scope

| Likely in scope | Out of scope (don't over-study) |
|---|---|
| claude.ai on web, desktop and mobile; Projects; memory; incognito; Artifacts; Research; web search | API, SDKs, request parameters, code |
| Connectors, Skills, code execution / file creation at a user level | Building MCP servers, RAG pipelines, vector databases |
| Agentic work (Cowork), Claude in Chrome, Office add-ins at a user level | Fine-tuning, NLP metrics (BLEU/ROUGE), frameworks |
| Model tiers (Haiku/Sonnet/Opus) and trade-offs; effort as a concept | Exact prices, token limits, rate limits (v1.1 explicitly avoids recall) |
| XML tags and examples in prompts, at a practitioner level | Prompt caching, batch API, tool-use internals |
| Hallucination, citations, verification, escalation | Model training internals beyond the conceptual |
| PII/PHI handling, org policy, consumer vs commercial terms, prompt injection awareness | Admin API, SCIM configuration steps |

## High-yield checklist

Tick these off in the final week. Each is a fact or judgement pattern that recurs in CCAO-F-style scenarios.

**Prompting and task definition**
- [ ] A good business prompt states **goal, audience, context/sources, format, constraints, success criteria**, and any **approval point**.
- [ ] Explain *why* (motivation). Claude generalises better from reasons than from bare rules.
- [ ] Use examples for format and tone. Vary them so Claude doesn't copy one too closely.
- [ ] Separate instructions from pasted material (XML-style tags or clear headings). Put long documents first and the question last.
- [ ] Decompose big tasks into steps or chained prompts. Iterate on the specific gap.
- [ ] Give Claude permission to say "I don't know" or "not in the sources".

**Evaluation**
- [ ] Hallucinations are fluent and confident. Fluency isn't evidence.
- [ ] Verify **every figure, name, date, quote and citation** that matters against the **primary source**, and open the citation.
- [ ] Asking Claude "are you sure?" is **not** verification.
- [ ] Watch for scope creep in wording: estimates turned into commitments, "may" turned into "will", invented specifics.
- [ ] Consequential outputs (legal, financial, medical, HR, customer commitments, public statements) need **accountable human review**.
- [ ] Check for bias, missing perspectives and internal contradictions, not just factual errors.
- [ ] Sycophancy: ask explicitly for critique and counter-arguments.

**Capability, model and context**
- [ ] Haiku = fast and cheap for simple, high-volume work. Sonnet = everyday default. Opus = complex reasoning and agentic work. Fable = frontier, plan-limited.
- [ ] Fix the prompt before upgrading the model.
- [ ] Numbers and data analysis → **code execution** (computed, not estimated).
- [ ] Recurring context → **Project**. Reusable procedure → **Skill**. Durable deliverable → **artifact**. Cited breadth → **Research**. Multi-step action → **agentic task**.
- [ ] Long chat drifting → **handoff summary and fresh chat**.
- [ ] Knowledge cutoff → web search or provided sources for anything recent.
- [ ] Incognito: not in history, memory or training, but **still retained** and visible to org compliance tooling.

**Configuration and knowledge**
- [ ] One source of truth: **remove superseded files**. Name files descriptively. Assign a knowledge **owner** and review cadence.
- [ ] Project instructions = standing rules (purpose, grounding/citation, escalation markers, defaults).
- [ ] Large knowledge → automatic **RAG**: great for specific questions, not exhaustive sweeps.
- [ ] Memory is personal. Project memory is isolated per Project. Deleting a chat doesn't delete derived memories.
- [ ] Connectors = **access**. Skills = **know-how**. On Team/Enterprise, Owners enable connectors and members connect individually.
- [ ] Keep connector **write** tools on approval. Research calls connector tools without per-call approval.

**Workflow design**
- [ ] Map **input → AI draft → human review → approval → system of record**.
- [ ] Define **acceptance criteria** before scaling a workflow.
- [ ] Automation for low-risk, well-specified, verifiable tasks. Augmentation for judgement work. Agency only with guardrails.
- [ ] Chat history isn't the record. Store final outputs where the organisation keeps records.
- [ ] Pilot with a small group, measure, then expand. Communicate limits honestly to stakeholders.

**Responsible use**
- [ ] Classify data first. Regulated data (PHI, PCI, special-category PII) needs an **approved configuration** and policy permission.
- [ ] Use the **company** account for company data. Consumer plans follow consumer terms ("Help improve Claude" choice). Team/Enterprise aren't trained on by default, and **feedback ratings are an exception**.
- [ ] Minimise and redact. Removing names alone may not anonymise.
- [ ] Unclear use case → ask the **designated approver before** starting.
- [ ] **Disclose** AI involvement where policy or context requires it. Humans remain accountable.
- [ ] Text inside web pages, emails or documents can be a **prompt injection**. Don't let Claude act on instructions found in content, and decline unrequested actions.

**Troubleshooting**
- [ ] Diagnose **access → context → instructions → capability**.
- [ ] **One change at a time**, same test inputs, compare.
- [ ] Usage limits: fresh chats, smaller model or effort for routine work, Projects instead of re-uploads.

:::exam
Across all domains, the "Anthropic-preferred" answer usually (1) addresses the **root cause** rather than a symptom, (2) keeps a **human accountable** for consequential decisions, (3) uses the **simplest adequate** tool, (4) **verifies against sources** instead of trusting fluency, and (5) follows **organisational policy** before convenience. When two options both seem right, prefer the one that does these things *earlier* in the workflow.
:::

## Suggested study plan (two weeks)

| Days | Focus | Material |
|---|---|---|
| 1–2 | Foundations and AI Fluency | [LLMs from first principles](lesson:llm-how-it-works), [Model family](lesson:llm-claude-models), [Capabilities & limits](lesson:llm-capabilities-limits), [AI Fluency](lesson:ai-fluency) |
| 3–4 | Prompting | Module 2 lessons, starting with [Core principles](lesson:prompt-core-principles) |
| 5–8 | Apps fluency (configuration, products, privacy) | All of Module 3, starting with [claude.ai essentials](lesson:apps-claude-ai-essentials) |
| 9–10 | Evaluation and responsible use deep review | Re-read the evaluation and responsible-use study lists above; [Admin & privacy](lesson:apps-admin-privacy) |
| 11–12 | Scenarios | [CCAO-F scenario drills](lesson:ccao-scenarios), [Exam technique](lesson:cert-exam-technique) |
| 13–14 | Practice exam, review misses, checklist | The CCAO-F practice bank in this app; Anthropic Academy *Claude 101* and *AI Fluency: Framework & Foundations* (free) |

Free official courses worth doing: **Claude 101** (product tour: chat, Projects, artifacts, Skills, connectors, Research), **AI Fluency: Framework & Foundations** (the 4Ds), and **Introduction to Claude Cowork** (agentic work, plugins, Chrome, Microsoft 365). Check the Partner Academy for the official CCAO-F learning path and the sample questions in the exam guide.

:::key
- CCAO-F tests **judgement in everyday Claude use**, not code. Pass mark 720/1000 scaled. 120 minutes.
- **From 7 Dec 2026 (v1.1)**: 70 items (60 scored + 10 unscored), 6 domains, Troubleshooting folded into Prompting and Configuration. Weights ≈ 15/20/15/18/15/17.
- **Output evaluation is the largest domain**: verify against primary sources, human review for consequential content.
- The 4Ds map onto the domains: Delegation → workflow and selection, Description → prompting, Discernment → evaluation, Diligence → responsible use.
- Preferred answers fix root causes, keep humans accountable, use the simplest adequate tool, verify, and follow policy.
:::

```quiz
[
  {"q": "Under the CCAO-F guide effective 7 December 2026, how should a candidate approach the 10 unscored items?", "options": ["Skip items that look experimental to save time", "Treat every item as scored, since they can't be identified", "Answer the first 60 carefully and guess the last 10", "Flag them for review; they are marked as pilot items"], "answer": 1, "explain": "The unscored pilot items are mixed in and unidentified, so every item deserves an honest attempt within the pacing budget."},
  {"q": "Which domain carries the largest weight in both versions of the CCAO-F blueprint?", "options": ["Prompting and task definition", "Output evaluation", "Workflow design and integration", "Responsible use and governance"], "answer": 1, "explain": "Output evaluation and validation (21% in v1.0, 20% in v1.1) is the largest. It is the Discernment competency of the 4D framework."},
  {"q": "In v1.1, what happened to the Troubleshooting and Optimization domain?", "options": ["It was expanded to 20% of the exam", "Its skills moved into prompting and configuration", "It was removed from scope entirely", "It became a separate hands-on lab section of the exam"], "answer": 1, "explain": "Troubleshooting was folded in: prompt diagnosis into Task Definition and Prompting, and configuration degradation into Configuration and Knowledge Management. The skills are still tested."},
  {"q": "A practice question asks for the best response to a Claude-drafted report containing an unverified market-size figure. Which answer pattern is most likely correct?", "options": ["Ask Claude to confirm the figure", "Verify against the primary source before use", "Add a disclaimer that AI helped write the report", "Regenerate the section with a more capable model"], "answer": 1, "explain": "The preferred pattern is verification against an authoritative source. Self-confirmation, disclaimers and regeneration don't establish accuracy."},
  {"q": "Which topic is out of scope for CCAO-F and safe to de-prioritise?", "options": ["Choosing between a Project and Research", "Configuring prompt caching breakpoints in API calls", "Recognising prompt injection when browsing", "Removing superseded files from a Project's knowledge base"], "answer": 1, "explain": "CCAO-F targets non-developer use of Claude's apps. API features like prompt caching belong to developer and architect exams."}
]
```

```flashcards
[
  {"front": "CCAO-F passing score", "back": "720 on a 100–1000 scaled score (criterion-referenced, not a fixed %)."},
  {"front": "CCAO-F format from 7 Dec 2026", "back": "70 items (60 scored + 10 unscored, unidentified), 120 minutes, 6 domains."},
  {"front": "v1.0 domain weights", "back": "Prompting 14, Evaluation 21, Product & Model 12, Workflow 16, Config & Knowledge 12, Governance 15, Troubleshooting 10."},
  {"front": "v1.1 domain weights", "back": "Task Definition & Prompting 15, Evaluation & QC 20, Capability/Model/Context 15, Workflow 18, Config & Knowledge 15, Responsible Use 17."},
  {"front": "4D → domain mapping", "back": "Delegation → workflow/selection; Description → prompting; Discernment → evaluation; Diligence → responsible use."},
  {"front": "Five traits of the preferred answer", "back": "Root cause, human accountable, simplest adequate tool, verify against sources, follow policy."},
  {"front": "Is 'ask Claude if it's sure' verification?", "back": "No. Verification means checking the primary/authoritative source."},
  {"front": "CCAO-F out-of-scope examples", "back": "API/SDKs, code, building MCP servers, RAG pipelines, fine-tuning, exact prices/limits recall."}
]
```
