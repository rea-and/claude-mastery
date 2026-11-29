---
id: apps-office-slack-mobile
title: "Claude in Office, Slack and on mobile"
minutes: 25
level: beginner
certs: ["CCAO-F:products", "CCAO-F:workflows", "CCAO-F:responsible-use"]
summary: "Use Claude where work already happens (Excel, PowerPoint, Word, Outlook, Slack, your phone and the macOS desktop) and know each integration's strengths, limits and data boundaries."
---

The best AI assistant is one you don't have to switch windows for. Anthropic ships Claude into the tools knowledge workers live in all day: Microsoft Office, Slack, the phone in your pocket, and a keyboard shortcut on your Mac. Each integration has a different scope, a different data boundary and a different idea of who pays, and those are exactly the details that matter when you choose one or explain it to a team.

## Claude for Microsoft 365: Excel, PowerPoint, Word and Outlook

### Timeline and availability

| Date (2026) | Milestone |
|---|---|
| Earlier | Claude for Excel and PowerPoint betas |
| 11 Mar | Cross-app context between open files (beta); **Skills inside the add-ins**; Financial Analysis plugin with starter Skills (DCF, LBO, comps, 3-statement model, model audit, deck review); access via Bedrock, Vertex AI, Foundry or an LLM gateway |
| 10 Apr | Claude for **Word** beta (Team/Enterprise) |
| 7 May | **Excel, PowerPoint and Word generally available on all paid plans** (Mac and Windows); **Outlook** public beta |

Installation: individuals get the **"Claude for Microsoft 365"** add-in from Microsoft Marketplace / AppSource (one listing covers Excel, PowerPoint and Word; Outlook is separate) and sign in with their Claude account. Admins deploy centrally through **Microsoft 365 Admin Center → Settings → Integrated apps**. Excel works on web and desktop. Older perpetual-licence versions (2016/2019), iPad and Android aren't supported. Plan details have varied between pages, so check current docs.

These add-ins are distinct from the **Microsoft 365 connector** ([Connectors](lesson:apps-connectors-skills)). The connector lets claude.ai *search and act on* SharePoint, OneDrive, Outlook and Teams data. The add-ins put Claude *inside* an open Office file, working on that file.

### What each add-in is good at

**Claude for Excel**
- Reads the workbook structure (sheets, named ranges, formulas, dependencies) and explains it: "walk me through how cell F42 is calculated".
- Builds and edits models with **live formulas** rather than pasted values, and traces errors (`#REF!`, circular references, hard-coded overrides).
- Runs scenario changes ("what if churn is 4% instead of 3%?") and shows which cells it changed.
- With the Financial Analysis plugin's Skills, follows standard modelling procedures and audits models.

**Claude for PowerPoint**
- Works **inside your corporate template**: masters, layouts, fonts. That makes it the right choice when a deck must match brand files exactly, compared with a [Claude Slides](lesson:apps-artifacts) artifact.
- Drafts slides from notes, restructures storylines, rewrites for an audience, and builds charts.

**Claude for Word**
- Drafts and revises in place, and can work with **tracked changes and comments**. That fits legal and policy review, where redlines matter.

**Claude for Outlook** (beta)
- Triages the inbox, drafts replies and checks availability. **Nothing is sent until you click Send.**

### Cross-app context

With several Office files open, Claude can carry context across them. For example, a change to an assumption in the Excel model can update a chart in the PowerPoint deck and the summary paragraph in the Word memo. **Conversations persist with each file**, so reopening the workbook brings back its thread. Your **org and personal Skills carry into the add-ins automatically** ([Skills](lesson:apps-connectors-skills)), so a "board-deck standards" Skill applies in PowerPoint too.

:::tip A strong Excel prompt
"In the `Model` sheet, add a sensitivity table showing NPV for discount rates 6–12% (1% steps) against terminal growth 1–3% (0.5% steps). Use formulas referencing the existing NPV logic, no hard-coded values. Put it in a new sheet `Sensitivity`, format as a heat map, and list every cell you created or changed." Note the **explicit location**, the **formulas-not-values constraint**, and the **change log request**. The last one is what makes verification possible.
:::

:::warning Verify spreadsheet changes
A fluent explanation of a formula isn't proof that the formula is right. Ask Claude to **list every changed cell**, spot-check them, and test with known inputs before the model informs a decision. Spreadsheet errors propagate silently ([Discernment](lesson:ai-fluency)).
:::

## Claude in Slack: Claude Tag

### What changed in 2026

The original **Claude app for Slack**, where each person connected their own Claude account and chatted with Claude in DMs and threads, was **retired**. From **3 August 2026** it was replaced by **Claude Tag**, a team-oriented Claude that lives in channels.

| | Claude Tag (current) |
|---|---|
| Plans | **Team and Enterprise only** (public beta), on Anthropic's first-party service |
| Setup | An Owner configures it in admin settings, pairs the Slack workspace (`@Claude connect` in Slack gives a pairing code), sets a **monthly spend limit**, and adds Claude to channels |
| Use | Anyone in an enabled channel can **@Claude**. It posts a working checklist in the thread and replies there |
| Access | Admins grant **connectors, plugins and Skills** per org, workspace or channel, and grant repositories via the Claude GitHub App. Members can allow their **personal connectors** for their own requests |
| Features | **Channel memory**, scheduled jobs, channel watching |
| Execution | Ephemeral sandbox, deleted when the conversation goes idle |
| Billing | **Channel work**: no per-seat fee, billed by usage from an org balance under the spend limit. **1:1 DMs**: billed to the sender's own seat |
| History | Slack conversations **don't appear in claude.ai history**. Disconnecting deletes them within 30 days |

Don't confuse Claude Tag with the **Slack connector**, which lets you search Slack channels, DMs and files *from claude.ai* (Team/Enterprise; needs the Claude app installed in the workspace). Tag brings Claude *into* Slack. The connector brings Slack *into* Claude. Setup details for developers are in the Claude Code docs (`/install-slack-app`), outside this lesson's scope.

:::exam
Watch for scenarios about **who can see what in a channel**. Claude Tag answers in a shared thread, so anything it retrieves through granted connectors becomes visible to everyone in that channel. The safe design is **channel-scoped grants** (only the connectors that channel's audience may see) plus the org spend limit. A typical distractor grants an org-wide HR or finance connector to a broad channel "for convenience".
:::

## Claude on mobile (iOS and Android)

The mobile apps carry most of the claude.ai experience: chats, Projects, memory, file and photo uploads (snap a whiteboard, receipt or document), file creation, connectors, and agentic tasks on paid plans. Things worth knowing:

- **Voice mode** (all plans, beta): tap the sound-wave icon for a spoken conversation. It runs **hands-free by default**, with push-to-talk optional, and there are several preset voices. Non-English languages are in beta (set the spoken language under Settings → Capabilities → Voice). Voice can use some tools (Gmail, Calendar, Docs, Slack); Free gets one. **Audio isn't stored by default, but transcripts are saved** like any chat. Some top-tier models may not be available in voice. Enterprise disables voice through Support.
- **Research on mobile** searches the web only, not connectors ([claude.ai essentials](lesson:apps-claude-ai-essentials)).
- **Start a cloud task on the phone**, close the app, and get the result later. It keeps running on Anthropic's servers ([Cowork](lesson:apps-cowork-chrome-computer)).
- **CarPlay**: a late-2026 update brought voice-only Claude to CarPlay (it doesn't control the car or phone), along with multitasking and account switching on iPhone. This comes from release coverage, so check current docs for availability in your region.
- **Data export** isn't available from the mobile apps. Use web or desktop.

Use cases where mobile is the best surface: capturing ideas by voice on a walk, photographing documents for extraction, quick approvals or reviews of a running agentic task, and rehearsing a presentation out loud.

## Desktop app: quick entry and more

Claude Desktop (macOS, Windows; Linux beta) is more than a wrapper around the website. It hosts **local MCP and desktop extensions** ([Connectors](lesson:apps-connectors-skills)), **local agentic work and computer use** ([Cowork](lesson:apps-cowork-chrome-computer)), and Claude Code.

**Quick entry (Mac only)** summons Claude over any app:

| Feature | How |
|---|---|
| Open | **Double-tap Option** (default), or Option+Space, or a custom shortcut, set in Settings → Desktop app |
| Screenshot | Open quick entry → drag to capture a region |
| Share a window | Click an app window to attach its contents |
| Dictation | **Caps Lock** toggles dictation (off by default; macOS 14+) |
| Permissions | Accessibility (quick entry), Screen Recording (screenshots/windows), Speech Recognition (dictation) |

Requirements: macOS 12+, app running. It is available on all plans and isn't on Windows. The workflow advantage is **zero context switching**. You're looking at an error dialog, a chart or an email, and two keystrokes later Claude is looking at it too.

## Choosing the integration

```mermaid
flowchart TD
  W[Where is the work?] --> X{"In an Office file?"}
  X -->|yes| O["Claude for Excel / PowerPoint / Word / Outlook add-in"]
  X -->|no| S{"A team conversation in Slack?"}
  S -->|yes| T["Claude Tag in the channel (Team/Enterprise)"]
  S -->|no| M{"Away from desk / speaking?"}
  M -->|yes| V["Mobile app + voice mode"]
  M -->|no| D{"On a Mac, looking at something on screen?"}
  D -->|yes| Q["Quick entry with screenshot / window"]
  D -->|no| C["claude.ai / Desktop chat, Projects, agentic tasks"]
```

| Situation | Best choice | Avoid |
|---|---|---|
| Fix a broken financial model | Claude for Excel | Pasting cells into chat (loses formulas and structure) |
| Deck must use the corporate .potx template | Claude for PowerPoint | Free-form Slides artifact |
| Contract redline with tracked changes | Claude for Word | Copying text into chat and back |
| Team wants Claude to help in a project channel | Claude Tag with channel-scoped connectors | Everyone pasting Slack threads into personal chats |
| Find what was decided in Slack last month, from claude.ai | Slack connector | Claude Tag (different direction) |
| Capture meeting thoughts while walking | Mobile voice mode | Typing on the phone |
| Ask about an error dialog on your Mac | Quick entry + window share | Manually describing the dialog |

:::key
- The **Office add-ins** work *inside* the open file (formulas, templates, tracked changes). The **M365 connector** searches and acts on M365 data from claude.ai.
- Excel/PowerPoint/Word went **GA on paid plans in May 2026**. Outlook is in beta and never sends without your click. Skills carry into the add-ins.
- **Claude Tag** replaced the old Slack app in Aug 2026: Team/Enterprise only, channel-based, admin-granted connectors per channel, usage billed to an org balance with a spend limit.
- Anything Claude Tag retrieves in a channel is **visible to that channel**, so scope grants accordingly.
- **Voice mode**: hands-free by default, transcripts saved, audio not stored by default.
- **Quick entry** (Mac): double-tap Option, screenshot or window attach, Caps Lock dictation.
:::

```quiz
[
  { "q": "A finance team's board deck must use the company's exact PowerPoint master template. Which option fits best?", "options": [ "A Claude Slides artifact exported to PowerPoint", "Claude for PowerPoint inside the template", "Slide text from chat, pasted in by hand", "A Claude Design prototype exported as HTML" ], "answer": 1, "explain": "The PowerPoint add-in works within the file's masters and layouts. Slides artifacts and Design exports produce their own layouts, and pasting text by hand throws away formatting work." },
  { "q": "A Team-plan company enables Claude Tag in a 200-person #general channel and grants it the HR system connector. What is the main problem?", "options": [ "Claude Tag can't use any connectors", "HR data it retrieves is visible to all", "Each member's seat is billed per reply", "Claude Tag works only on Enterprise plans" ], "answer": 1, "explain": "Claude Tag replies in shared threads, so connector grants should be scoped to channels whose members may see that data. Channel work is billed to the org balance, not to member seats." },
  { "q": "What is the difference between the Microsoft 365 connector and the Claude for Excel add-in?", "options": [ "The add-in searches SharePoint; the connector edits formulas", "The connector reaches M365 data from claude.ai; the add-in works in a file", "They're one product under two names, with the same scope", "The connector is free; the add-in requires Enterprise" ], "answer": 1, "explain": "The connector brings SharePoint, OneDrive, Outlook and Teams data into claude.ai. The add-in puts Claude inside Excel, working on the workbook's structure and formulas." },
  { "q": "Which statement about voice mode is accurate?", "options": [ "Audio recordings are stored by default and used for training", "It requires a Max plan and works only in push-to-talk mode", "Hands-free by default; transcripts saved", "It can't use any tools, such as Gmail or Calendar" ], "answer": 2, "explain": "Voice mode is available on all plans (beta) and is hands-free by default, with push-to-talk optional. Transcripts are saved but audio isn't by default, and some tools are supported." },
  { "q": "A Mac user wants to ask Claude about an error dialog without switching apps. What is quickest?", "options": [ "Open claude.ai in a browser and describe the dialog", "Double-tap Option and attach the window", "Open Claude in Chrome in a new tab", "Describe it by voice on the phone app" ], "answer": 1, "explain": "Quick entry opens over any app and can attach a screenshot or window directly, with no retyping and no context switch." }
]
```

```flashcards
[
  {"front": "Office add-ins GA date and scope", "back": "7 May 2026: Excel, PowerPoint, Word GA on all paid plans (Mac/Windows); Outlook public beta."},
  {"front": "Add-in vs M365 connector", "back": "Add-in = Claude inside an open Office file. Connector = claude.ai searching/acting on SharePoint, OneDrive, Outlook, Teams."},
  {"front": "Claude Tag", "back": "Team/Enterprise Claude in Slack channels (replaced old Slack app, Aug 2026): @Claude in channels, admin-granted connectors per channel, org spend limit."},
  {"front": "Claude Tag billing", "back": "Channel work billed by usage to the org balance (no per-seat fee); 1:1 DMs billed to the sender's seat."},
  {"front": "Do Claude Tag conversations show in claude.ai history?", "back": "No. Disconnecting deletes them within 30 days."},
  {"front": "Quick entry shortcut (Mac)", "back": "Double-tap Option (default); Option+Space or custom. Caps Lock toggles dictation."},
  {"front": "Voice mode data handling", "back": "Audio not stored by default; transcripts saved like chats."},
  {"front": "Does Claude for Outlook send emails automatically?", "back": "No. Nothing is sent until you click Send."}
]
```
