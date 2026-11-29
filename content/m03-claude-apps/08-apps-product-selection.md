---
id: apps-product-selection
title: "Choosing the right Claude surface"
minutes: 30
level: intermediate
certs: ["CCAO-F:products", "CCAO-F:workflows", "CCAO-F:troubleshooting", "CCAO-F:fundamentals", "CCDV-F:apps-integration"]
summary: "Pick the right Claude surface for any knowledge-work task (chat, Projects, Research, Artifacts, agentic tasks, Chrome, Office, Claude Code or the API) and diagnose the common failures: limits, context overflow and weak outputs."
---

Claude now comes in more than a dozen forms, and choosing the wrong one is the most common reason a capable user gets mediocre results. People write a report in a chat that should have been a Project, research by hand what Research would have done better, or paste spreadsheets into chat when the Excel add-in would have kept the formulas. This capstone lesson gives you one decision framework across every surface, works through realistic scenarios, and ends with a systematic troubleshooting method. Each surface is covered in depth in its own lesson. Here the job is *selection* and *diagnosis*.

## The surfaces at a glance

| Surface | Best at | Not for | Deep dive |
|---|---|---|---|
| **Chat** | Quick questions, drafting, brainstorming, one-off analysis | Repeated work with the same context; multi-step execution | [Essentials](lesson:apps-claude-ai-essentials) |
| **Project** | Ongoing work with shared instructions and reference docs; team setups | Exhaustive processing of every file (RAG retrieves top matches) | [Projects & memory](lesson:apps-projects-memory) |
| **Research** | Broad, multi-source, cited investigation (web + connected tools) | Quick facts; acting on systems | [Essentials](lesson:apps-claude-ai-essentials) |
| **Artifacts** (Docs, Slides, Design, Data, apps) | Durable deliverables; shareable mini-tools | Data that must live in Google/M365 files | [Artifacts](lesson:apps-artifacts) |
| **Connectors / Skills** | Access to systems; reusable procedures | n/a (they augment the other surfaces) | [Connectors & Skills](lesson:apps-connectors-skills) |
| **Agentic tasks (Cowork)** | Multi-step work over files and apps; scheduled and cloud tasks | Simple Q&A (wasteful); code repositories | [Cowork, Chrome, computer use](lesson:apps-cowork-chrome-computer) |
| **Claude in Chrome** | Acting in websites with your sessions | Systems with good connectors; untrusted sites with write permissions | same |
| **Computer use** | Desktop apps with no API/connector | Anything with a better interface | same |
| **Office add-ins** | Work inside Excel/PowerPoint/Word/Outlook files | Cross-system research | [Office, Slack, mobile](lesson:apps-office-slack-mobile) |
| **Claude Tag (Slack)** | Team help in channels | Private/sensitive individual work in broad channels | same |
| **Mobile / voice / quick entry** | On the go; capture; zero context switch | Long document production | same |
| **Claude Code** | Software engineering in repos and terminals | General office work | [Claude Code surfaces](lesson:cc-install-surfaces) |
| **Claude API / Platform** | Building products, automations at scale, custom integrations | Individual productivity | [Your first calls](lesson:api-first-call) |

## The decision framework

Ask five questions in order:

```mermaid
flowchart TD
  Q1{"1. Building software or a product for others?"} -->|"code in a repo"| CC[Claude Code]
  Q1 -->|"app/automation at scale"| API["Claude API / Platform"]
  Q1 -->|no| Q2{"2. Where must the output live?"}
  Q2 -->|"inside an Office file"| OF[Office add-in]
  Q2 -->|"in Slack thread for a team"| TAG[Claude Tag]
  Q2 -->|"Google/M365 file"| CON["Connector (name the app)"]
  Q2 -->|"standalone deliverable"| Q3
  Q2 -->|"just an answer"| Q3
  Q3{"3. Does Claude need to ACT across many steps / files / apps?"} -->|yes| Q3b{"Interface?"}
  Q3b -->|"files, connectors, schedule"| AG[Agentic task]
  Q3b -->|website| CH[Claude in Chrome]
  Q3b -->|"desktop app only"| CU[Computer use]
  Q3 -->|no| Q4{"4. Broad multi-source investigation?"}
  Q4 -->|yes| RS[Research]
  Q4 -->|no| Q5{"5. Will you reuse this context?"}
  Q5 -->|yes| PJ["Project (+ Skill if procedure)"]
  Q5 -->|no| CHAT["Chat (artifact if deliverable)"]
```

Three tie-breakers:

1. **Most structured interface wins**: connector > browser > screen; add-in > copy-paste.
2. **Smallest capable surface wins**: don't launch an agentic task for something a chat answers in ten seconds. Agentic work costs far more usage and adds risk.
3. **Reuse means configuration**: if you'd repeat the instructions, put them in a Project (one body of work) or a Skill (a procedure everywhere).

:::exam
CCAO-F "product selection" items reward the **simplest surface that fully meets the requirement**. Over-engineering is a classic distractor, for example an agentic workflow or a custom connector for a one-off summary. So is under-powering, for example plain chat for a recurring team process that needs shared knowledge. Read for keywords: *recurring / team / same documents* → Project. *Many sources, cited* → Research. *Edit the spreadsheet / keep formulas* → Excel add-in. *Every Monday* → scheduled task. *Inside this website* → Chrome.
:::

## Worked scenarios

**1. HR policy assistant for managers.** HR wants managers to get consistent answers from the 2026 handbook and leave policy.
→ A **shared Project** (Team/Enterprise) with the policies as knowledge, instructions to cite sections and escalate edge cases to HR, an HR owner with Can edit, and managers with Can view. *Not* an AI-powered artifact, which would need extra build effort and doesn't add grounding. *Not* memory, which is personal.

**2. Competitive landscape briefing.** A strategy analyst needs a cited overview of ten competitors' pricing moves in the last six months.
→ **Research**, then turn the result into a **Claude Doc**, and **verify each pricing figure at the source** before it goes to leadership.

**3. Monthly expense reconciliation.** A finance associate reconciles 150 receipt PDFs against a card statement each month.
→ An **agentic task** over a connected folder, producing an Excel workbook with exceptions flagged. Later make it a **scheduled task** with a **Skill** describing the reconciliation rules. *Not* a Project, because RAG wouldn't reliably touch every receipt.

**4. Fixing a broken valuation model.** → **Claude for Excel**, asking for a change log of every modified cell.

**5. Updating 40 listings in a vendor portal with no API.** → **Claude in Chrome**, with the portal site allowed, Manual approval for the first few, and spot checks after. If the vendor later ships a connector, switch to it.

**6. Daily standup notes from a project channel.** → **Claude Tag** in that channel, with a scheduled job, scoped to the connectors that channel's members may see.

**7. Sales team's custom proposal tool.** A sales ops lead wants reps to paste discovery notes and get a draft proposal in house format.
→ Start with a **Skill** (format and rules) used inside a **Project** (product sheets). If reps want a form-like UI, build an **AI-powered artifact** that runs on each rep's own plan. If it later needs CRM integration at scale, logging and evals, move to the **API** ([Reference architectures](lesson:arch-reference)).

**8. A developer wants Claude to refactor a service.** → **Claude Code**, not Cowork. It's built for repos, tests and git ([Explore → Plan → Code](lesson:cc-explore-plan-code)).

## Troubleshooting: a systematic method

When Claude disappoints, resist the two reflexes: blaming the model and switching to a bigger one. Diagnose instead, **one change at a time**, so you learn what actually fixed it.

```mermaid
flowchart LR
  S[Symptom] --> C1{"Access problem? (limit, missing feature, can't reach file/tool)"}
  C1 -->|yes| A1["Check plan, admin settings, toggles, connectors, Desktop open"]
  C1 -->|no| C2{"Context problem? (forgot, drifted, stale, contradictory)"}
  C2 -->|yes| A2["Fresh chat + summary; clean Project knowledge; check memory"]
  C2 -->|no| C3{"Instruction problem? (wrong format, audience, scope)"}
  C3 -->|yes| A3["Rewrite prompt: goal, audience, constraints, example, success criteria"]
  C3 -->|no| C4{"Capability problem? (hard reasoning, math, missing data)"}
  C4 -->|yes| A4["Raise effort/model; turn on code execution; provide sources; split task"]
```

### Usage limits

| Symptom | Fix |
|---|---|
| Hitting the 5-hour limit | New chats per task; smaller model/effort for routine work; avoid huge re-uploads; check whether Claude Code on the same account is consuming it |
| Weekly limit gone mid-week | Reserve Opus/Fable and Research for high-value work; usage credits if justified; plan upgrade |
| Team member blocked | Their individual spend cap or the org cap was reached. Owner adjusts ([Admin & privacy](lesson:apps-admin-privacy)) |

### Context too long / degraded

Symptoms: Claude forgets early instructions, contradicts itself, re-asks for things you gave it, or warns that the conversation is long. Causes: the context is filling up, automatic context management has summarised early turns, or there's simply too much irrelevant material ([context rot](lesson:prompt-chaining-context)).
**Fix**: ask Claude for a handoff summary ("summarise decisions, open items, and constraints in under 200 words"), start a new chat with it, and move stable material into Project knowledge. For huge documents, split them and process in parts.

### Bad outputs

| Symptom | Likely cause | Fix |
|---|---|---|
| Generic, bland answer | No audience, purpose or examples | Add context and motivation, an example of good output ([Few-shot](lesson:prompt-examples)) |
| Wrong format/length | Format not specified, or prompt style mismatched | State format explicitly; show a template |
| Invented facts or citations | No grounding source; permission to guess implied | Provide sources; instruct "say 'not in the sources' if unknown"; ask for quotes first; verify ([Reasoning & output](lesson:prompt-reasoning-output)) |
| Outdated info | Knowledge cutoff; stale Project file | Turn on web search / Research; remove superseded files |
| Arithmetic errors | Mental math | Turn on code execution; ask Claude to compute with code |
| Ignores a Project rule | Rule buried, conflicting with memory or style | Make it prominent and specific; check memory and style; test in a fresh chat |
| Different answers for colleagues | Memory, styles, Projects or model differ | Compare settings; test in incognito / Memory off |
| Too agreeable with your flawed plan | Sycophancy | Ask for critique explicitly: "list the three strongest objections" ([Capabilities & limits](lesson:llm-capabilities-limits)) |

### "It can't do X" problems

| Symptom | Check |
|---|---|
| Can't create files / no artifacts / Skills missing | Code execution (user and org) |
| No web results | Owner enabled web search? Legacy toggle on? |
| Connector absent | Owner enabled it? You clicked Connect? Toggled on in this chat? |
| Agentic task stalls on local files | Desktop open and awake? Folder connected? |
| Model missing from picker | Plan tier or Enterprise model entitlements |
| Can't share outside company | External sharing disabled by Owner |

:::tip Change one variable at a time
When you iterate, change one thing (the prompt wording, *or* the source file, *or* the model) and compare. If you change three things and it improves, you don't know which one to keep. For important recurring prompts, keep a few test inputs and re-run them after each change. That is a lightweight version of the evaluation discipline in [Success criteria and eval design](lesson:evals-success-criteria).
:::

:::key
- Choose by asking, in order: building software? → where must output live? → must Claude act? → broad research? → reused context?
- **Most structured interface** and **smallest capable surface** win. Reuse means configuration (Project or Skill).
- Projects for shared, recurring context. Research for cited breadth. Agentic tasks for multi-step execution and exhaustive file processing. Add-ins for in-file work. Claude Code for repos. The API for products.
- Diagnose failures as **access → context → instructions → capability**, and change one variable at a time.
- Fix the prompt and sources before switching to a bigger model.
:::

```quiz
[
  { "q": "A legal ops team answers the same policy questions every day from a fixed set of 12 documents, and answers vary by person. What should they set up?", "options": [ "An agentic task scheduled every morning", "A shared Project with citation rules", "Research mode with connectors enabled", "A custom remote MCP connector" ], "answer": 1, "explain": "Recurring team work over a fixed document set calls for a shared Project with standing instructions and curated knowledge. The other options over-engineer the problem or target different needs." },
  { "q": "An analyst's long chat now ignores constraints given early on. What is the best fix?", "options": [ "Switch to the largest model at Max effort", "Handoff summary, then a new chat", "Re-upload all the files into the same chat", "Turn on incognito for the existing chat" ], "answer": 1, "explain": "Degradation in long chats is a context problem. A concise summary in a fresh chat restores the key constraints. A bigger model doesn't fix context dilution." },
  { "q": "A user must update records in a vendor web portal that has no API or connector. Which surface fits?", "options": [ "Computer use controlling the desktop", "Claude in Chrome with the site allowed", "A Project holding portal screenshots", "Research with web search turned on" ], "answer": 1, "explain": "For web-based work without a connector, the browser agent is the most structured option. Computer use is a last resort for desktop apps that aren't on the web." },
  { "q": "Claude's draft includes a statistic whose citation doesn't support it. What is the most appropriate response?", "options": [ "Accept it, because a citation is attached", "Check the source; fix or drop the figure", "Regenerate until a new citation appears", "Switch models and ask the same question" ], "answer": 1, "explain": "Discernment means checking claims against primary sources. Regenerating or switching models doesn't establish whether the claim is true." },
  { "q": "A team member asks Claude to reconcile all 150 receipts stored in a Project's knowledge, and several are missed. Why, and what should they use instead?", "options": [ "The model was too small; switch to Opus", "RAG isn't exhaustive; use an agentic task", "Memory was off; turn it on and retry", "Receipts were too long; use incognito mode" ], "answer": 1, "explain": "Large Project knowledge relies on retrieval, which isn't exhaustive. An agentic task that iterates over every file in a connected folder is built for complete processing." }
]
```

```flashcards
[
  {"front": "Five selection questions (in order)", "back": "Building software? Where must output live? Must Claude act? Broad research? Reused context?"},
  {"front": "Two tie-breakers for surface choice", "back": "Most structured interface wins (connector > browser > screen); smallest capable surface wins."},
  {"front": "Troubleshooting order", "back": "Access → context → instructions → capability; change one variable at a time."},
  {"front": "Fix for long-chat drift", "back": "Handoff summary → new chat; move stable material into Project knowledge."},
  {"front": "Fix for arithmetic errors", "back": "Turn on code execution and have Claude compute with code."},
  {"front": "Why colleagues get different answers to the same prompt", "back": "Different memory, styles, Project context, model or effort; test in incognito / Memory off."},
  {"front": "Exhaustive processing of every file", "back": "Agentic task over a connected folder, not a RAG-backed Project."},
  {"front": "When to move from apps to the API", "back": "When a workflow needs scale, integration with systems of record, logging, evals and governance for other users."}
]
```
