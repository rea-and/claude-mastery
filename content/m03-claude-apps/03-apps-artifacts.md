---
id: apps-artifacts
title: "Artifacts and published pages"
minutes: 30
level: intermediate
certs: ["CCAO-F:products", "CCAO-F:workflows", "CCAO-F:responsible-use", "CCDV-F:apps-integration"]
summary: "Use artifacts to turn conversations into durable deliverables (documents, decks, dashboards, designs and AI-powered mini-apps) and share, version and govern them safely."
---

A chat answer scrolls away. An **artifact** is a deliverable that stays: a document, a deck, a dashboard, a design, a diagram or a small interactive tool. It lives next to the conversation, can be edited and versioned, and can be shared with people who never saw the chat. For knowledge workers, artifacts are where Claude stops being a writing assistant and starts producing the actual work product. For developers, AI-powered artifacts are the fastest way to prototype and ship a small internal tool without deploying anything.

:::note Naming in late 2026
Anthropic now presents several **templated artifact types** as named products: **Claude Docs**, **Claude Slides**, **Claude Design**, **Claude Data** (dashboards and data stories), plus betas such as **Sheets**, **Whiteboards** and **Motion** (animated explainers, Team/Enterprise). They all live in the **Artifacts** tab. Availability by plan has shifted between "paid beta" and "all plans" since the September 2026 launch, so check current docs for your plan.
:::

## What counts as an artifact

Claude creates an artifact when content is **substantial, self-contained and likely to be reused or edited**: as a rule of thumb, more than about 15 lines, or anything you'd want to download, iterate on or share. Short answers stay inline. Typical artifacts:

| Kind | Examples | Notes |
|---|---|---|
| **Document** (Claude Docs) | Proposal, policy, report, meeting notes | Living document; co-editing with teammates; exports to Word, PDF, Markdown, Google Docs |
| **Deck** (Claude Slides) | Pitch, QBR, training deck | Exports to PowerPoint, PDF, Google Slides |
| **Design** (Claude Design) | On-brand one-pager, prototype, microsite | Uses design systems; exports HTML bundle, PPTX, PDF, Google Slides; hand-off to Claude Code |
| **Dashboard / data story** (Claude Data) | KPI dashboard, analysis write-up with charts | Shows its sources; charts can refresh from connected tools |
| **Code / web page / interactive app** | Calculator, quiz, form, mini-tool, game | HTML/JS/React running in a sandboxed frame |
| **Diagram** | Flowchart, org chart, architecture sketch | Also rendered **inline in chat** as interactive charts and diagrams (since Mar 2026) |

You need **Create and edit files** (code execution) turned on for artifacts in the current experience ([Connectors & Skills](lesson:apps-connectors-skills)).

:::tip Ask for the artifact type explicitly
"Make this a **Claude Doc** I can share with the team", "turn this analysis into a **dashboard**", "build a 10-slide **deck**", "make an **interactive** calculator where I can change the assumptions". Naming the deliverable gets you the right template. If you want a **Google** Doc or Sheet instead, say "Google Doc". That uses the Google connector, not a Claude artifact.
:::

## The artifact workflow

```mermaid
flowchart LR
  A[Describe deliverable + audience + constraints] --> B[Claude drafts artifact]
  B --> C{Review}
  C -->|"targeted change"| D["Highlight text → Edit with Claude, or edit directly"]
  C -->|"structural change"| E[Ask in chat]
  D --> F[New version]
  E --> F
  F --> C
  C -->|good| G["Share / publish / export"]
```

### Editing and versions

- **Ask in chat** for structural changes ("merge sections 2 and 3, move risks first").
- **Edit directly**: type into a doc, edit a slide, move elements on the design canvas.
- **Edit with Claude**: highlight a passage and describe the change. Only that part is rewritten, which is far better than regenerating a whole document and hoping the rest stays put. This is also available as edit-in-place on drafts in chat.
- **Versions**: each change produces a new version you can step back through. Editing an earlier chat message creates a new branch with its own artifact versions.

Prompting tips that matter more for artifacts than for chat:

1. **State the audience and purpose up front** ("board of a 200-person nonprofit, decision needed on budget"). Layout and tone follow from it.
2. **Give the skeleton** when you have one: section headings, slide titles, required table columns.
3. **Supply real content** (files in a [Project](lesson:apps-projects-memory), connectors) rather than letting Claude fill gaps with plausible inventions. Ask it to mark placeholders as `[TBD]`.
4. **Iterate surgically.** Once 80% is right, use Edit with Claude on the parts that are wrong.
5. **Verify every number** in charts and dashboards against the source before sharing ([Discernment](lesson:ai-fluency)).

## AI-powered artifacts

An artifact can **call Claude itself**, which turns it into a small AI application: a contract-clause explainer, a customer-email triage tool, a practice-interview bot, a "rewrite this in our brand voice" box.

Key properties:

- **No API keys, no hosting.** Viewers sign in with their own Claude account.
- **The viewer pays.** Usage counts against **the viewer's plan limits**, not the creator's. You can share a tool with 500 colleagues without a bill landing on you.
- **Permission prompt.** New artifacts ask viewers' permission the first time they use Claude. Older artifacts follow the "AI-powered artifacts" setting.
- **Storage.** Artifacts can persist data, either *personal* (each viewer's own data, such as their saved drafts) or *shared* (everyone sees the same data, such as a team tracker or leaderboard). Limits are on the order of 100 MB or 25,000 records, with file uploads up to 20 MB each. Check current docs for exact limits. **Unpublishing deletes stored data.**
- **Connectors.** On Pro and above, artifacts can use connected apps (for example Asana, Google Calendar, Slack) and custom connectors. **Each viewer runs the artifact on their own connections** and approves the tools it uses, so the artifact never borrows the creator's access.

Here is a typical prompt to build one:

```text title="Prompt: build an AI-powered artifact"
Build an interactive artifact for our support team called "Reply Polisher".
- Left: a textarea to paste a draft customer reply, and a dropdown for tone (Warm / Neutral / Firm).
- Button "Polish" calls Claude to rewrite the draft following these rules: keep all facts and numbers unchanged,
  max 120 words, no promises about refunds or dates, end with one clear next step.
- Right: the rewritten reply with a "Copy" button, and a bullet list of any facts Claude could NOT verify
  from the draft (so the agent checks them).
- Save each viewer's last 10 polished replies in personal storage.
Keep the UI simple and accessible; works on a laptop screen.
```

The design choices that make this good: **constraints are encoded in the tool**, so every user gets them without knowing prompting. **Facts are preserved and unverifiable items flagged**, which builds discernment into the workflow. **Personal storage** keeps one agent's drafts away from everyone else.

:::warning AI-powered artifacts are still AI output
Embedding Claude in a tool doesn't make its output authoritative. If the artifact produces anything consequential (customer commitments, financial figures, legal text), design in a **human review step** and say so in the UI. Don't let a polished interface imply verification that didn't happen ([Responsible use](lesson:llm-capabilities-limits)).
:::

## Sharing and publishing

Artifacts **start private**. Sharing options depend on plan:

| Plan | Share options |
|---|---|
| Free | Publish legacy chat artifacts only |
| Pro / Max / Ultra | Anyone with the link; invite specific people by email (beta, limited number of outside invitees) |
| Team | Also: whole organisation, or specific people in it |
| Enterprise | Also: groups |

**Access levels**: *Can view*, *Commenter*, *Can edit*. On Team and Enterprise, links stay **inside the organisation** unless an Owner enables **External sharing**. Some types (Docs, Sheets) require viewers to **sign in**, and anonymous link viewers get read-only access. The legacy publishing flow produces a fully **public** link that opens without an account and can be embedded on allowed domains. Unpublishing a legacy artifact is permanent.

Signed-in viewers of a published artifact can usually **copy it into their own account** to adapt it (often called remixing). Their copy is independent of yours. Check current docs for the exact control name.

### Governance checklist before you share

1. **Who needs it?** Prefer specific people or groups over "anyone with the link".
2. **What's inside?** Artifacts can contain data from your files and connectors. A dashboard built from a CRM export shares that data with every viewer.
3. **Which access level?** Use *Can view* by default, *Commenter* for review cycles, and *Can edit* only for co-authors.
4. **Is it AI-powered or connected?** Viewers will spend their own usage and use their own connections. Tell them what it does.
5. **Retention.** On Enterprise, artifacts have their own retention period, but **artifacts with public links are not deleted by retention policies**. Unpublish what no longer needs to be public ([Admin & privacy](lesson:apps-admin-privacy)).

:::exam
Typical CCAO-F angles: (1) **who pays** for an AI-powered artifact's Claude calls (the viewer, on their own plan); (2) **least-privilege sharing** (specific people or org-only, Can view, versus a public link containing internal data); (3) **whose connector access** a connected artifact uses (each viewer's own). A distractor says the creator's API key or the creator's connections are used.
:::

## Claude Docs in depth

**Claude Docs** are living documents written *with* Claude and teammates at the same time:

- Claude can draft sections, ask clarifying questions, and leave or answer **comments**.
- Docs can embed **interactive charts** that refresh from connected tools.
- **Export**: Word, PDF, Markdown, Google Docs. A Doc is the default answer to "I need a document I can send", and you export when a file format is required.
- Sharing with view or edit access requires recipients to have a Claude account.
- There are keyboard shortcuts (open the list with **Cmd+/**, or Ctrl+/ on Windows).

When to choose which document surface:

| Need | Choose |
|---|---|
| Collaborate with Claude and teammates, comment, export later | **Claude Doc** |
| The document must live in Google Drive and be edited there | **Google Docs connector** ("edit the Google Doc …") |
| Tracked changes in a client's Word file | **Claude for Word** ([Office add-ins](lesson:apps-office-slack-mobile)) or the `docx` Skill |
| A quick paste-able answer | Inline chat response |

## Design, Slides and Data briefly

- **Claude Design** (launched April 2026 by Anthropic Labs, now inside conversations; the standalone design site is being retired in December 2026) produces on-brand visuals using a **design system** your organisation can define. Exports include HTML, PPTX, PDF and Google Slides. It can hand a prototype to Claude Code for implementation ([Claude Code surfaces](lesson:cc-install-surfaces)).
- **Claude Slides** builds decks from your content and exports to PowerPoint, PDF or Google Slides. For decks that must follow a corporate PowerPoint template file exactly, [Claude for PowerPoint](lesson:apps-office-slack-mobile) works inside that template.
- **Claude Data** builds dashboards and data stories that **show their sources**. That is a discernment aid: click through to check where each number came from.

## Developer notes

- Artifacts run in a **sandboxed iframe**. Code can't reach arbitrary internal systems, and network access and libraries are restricted. Connected data comes through the viewer's approved connectors, not raw network calls.
- An artifact is a **prototype surface**, not a production deployment: there are no SLAs, no custom auth, and storage limits apply. When an artifact tool proves valuable, rebuild it on the API ([Your first calls](lesson:api-first-call)) with proper evals and governance.
- Claude Code can also publish artifacts from a terminal session ([From Claude Code to the Agent SDK](lesson:cc-agent-sdk-bridge)).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Claude answers inline instead of making an artifact | Content short or the deliverable wasn't named | Ask for "a Claude Doc / deck / dashboard / interactive artifact" |
| No artifacts at all | Create and edit files disabled | Enable in Settings → Capabilities (or ask admin) |
| Colleague outside the company can't open link | Team/Enterprise external sharing off | Owner enables External sharing, or export a file |
| Edits keep changing parts you liked | Regenerating the whole artifact | Use Edit with Claude on the specific passage |
| AI-powered tool "doesn't work" for a colleague | They haven't granted permission, or hit their own limits | Approve the Claude permission prompt; check their usage |
| Dashboard shows a wrong number | Chart built from wrong column or stale export | Check the source shown by Claude Data; re-run with the correct file |

:::key
- Artifacts are durable, editable, shareable deliverables. Docs, Slides, Design and Data are the templated types, plus code, diagrams and interactive apps.
- Iterate surgically with **Edit with Claude** on highlighted parts. Versions let you roll back.
- **AI-powered artifacts** use the **viewer's** account and limits. **Connected** artifacts use the **viewer's own connections**.
- Artifacts start **private**. Share least-privilege (specific people, Can view). On Team/Enterprise links stay internal unless an Owner enables external sharing.
- Publicly linked artifacts are **not removed by retention policies**. Unpublishing deletes artifact storage.
- Claude Doc for collaborative docs, the Google connector for Drive-native files, Word add-in or `docx` Skill for tracked changes.
:::

```quiz
[
  { "q": "A manager shares an AI-powered 'policy Q&A' artifact with 300 employees. Whose usage is consumed when employees ask it questions?", "options": [ "The manager's plan, as the artifact's creator", "An org API key embedded in the artifact", "Each employee's own plan", "No one's; artifact calls are free" ], "answer": 2, "explain": "AI-powered artifacts run under each viewer's own account, so calls count against the viewer's plan, not the creator's. No API key is involved." },
  { "q": "A connected artifact shows Asana tasks. When a colleague opens it, whose Asana access does it use?", "options": [ "The creator's Asana connection", "The colleague's own, once they approve it", "A shared org service account", "None, as artifacts can't use connectors" ], "answer": 1, "explain": "Each viewer runs a connected artifact on their own connections and approves the tools it uses, so the creator's access never leaks to viewers." },
  { "q": "A user likes 90% of a long Claude Doc but wants paragraph 4 to be more concise. What is the most efficient approach?", "options": [ "Ask Claude to regenerate the whole document more concisely", "Highlight paragraph 4 and use Edit with Claude", "Copy the doc into a new chat and ask for edits", "Switch to a larger model for a rewrite" ], "answer": 1, "explain": "Targeted editing rewrites only the selected part and preserves everything else. Regenerating the whole document risks changing the parts that were already right." },
  { "q": "An Enterprise org sets a 90-day retention period for artifacts. Which artifacts may persist beyond 90 days?", "options": [ "Artifacts saved inside shared Projects", "Artifacts with public links", "Artifacts made on mobile", "AI-powered artifacts using shared storage" ], "answer": 1, "explain": "Retention policies don't delete artifacts that have public links. They must be unpublished explicitly." },
  { "q": "A team needs a proposal that will be edited in their Google Drive by people without Claude accounts. Which approach fits?", "options": [ "A Claude Doc shared via an edit link", "A Google Doc via the Google Docs connector", "An AI-powered artifact with shared team storage", "A Claude Slides deck exported to PDF" ], "answer": 1, "explain": "When a document has to live and be edited in Google Drive, say 'Google Doc' so Claude uses the Google connector. Edit access to a Claude Doc requires a Claude account." }
]
```

```flashcards
[
  {"front": "When does Claude create an artifact?", "back": "For substantial, self-contained, reusable content (roughly >15 lines) or when you name a deliverable (doc, deck, dashboard, app)."},
  {"front": "Templated artifact types (late 2026)", "back": "Claude Docs, Slides, Design, Data; betas: Sheets, Whiteboards, Motion."},
  {"front": "Who pays for an AI-powered artifact's Claude calls?", "back": "The viewer: usage counts against the viewer's plan; no API key needed."},
  {"front": "Personal vs shared artifact storage", "back": "Personal = each viewer's own data; shared = all viewers see the same data. Unpublishing deletes it."},
  {"front": "Artifact access levels", "back": "Can view, Commenter, Can edit."},
  {"front": "Team/Enterprise external sharing", "back": "Links stay inside the org unless an Owner enables External sharing."},
  {"front": "Claude Doc export formats", "back": "Word, PDF, Markdown, Google Docs."},
  {"front": "Retention exception for artifacts", "back": "Artifacts with public links are not deleted by retention policies."}
]
```
