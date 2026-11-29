---
id: apps-claude-ai-essentials
title: "claude.ai essentials"
minutes: 30
level: beginner
certs: ["CCAO-F:products", "CCAO-F:fundamentals", "CCAO-F:troubleshooting", "CCAO-F:responsible-use"]
summary: "Choose the right plan, model and effort level in claude.ai, and use uploads, styles, web search, Research, incognito, sharing and usage limits deliberately instead of by accident."
---

Most people use claude.ai like a search box. Power users treat it as a configurable workstation. The quality, cost and privacy of what you get depend on settings most users never touch: which model and effort level you pick, whether a file goes in as text or as images, whether a chat is incognito, and whether the share link you just sent shows more than you meant it to. This lesson is the operating manual for the core chat experience. Later lessons in this module cover [Projects and memory](lesson:apps-projects-memory), [Artifacts](lesson:apps-artifacts), [connectors and Skills](lesson:apps-connectors-skills) and [agentic work](lesson:apps-cowork-chrome-computer).

:::note The app changed shape in autumn 2026
On **16 September 2026** Anthropic merged Chat and Cowork into a single "Claude" experience. There is no longer a separate Chat mode and Cowork mode. Claude decides which tools a task needs, can run long tasks in the cloud, and keeps working after you close the laptop. It rolled out to Pro/Max/Ultra first, then to Enterprise (GA 23 Oct) and Team (GA 12 Nov). On Team and Enterprise it applies where an admin has enabled "Chat and Cowork unified". Once an account moves to the unified experience it can't switch back. Some details in this lesson, such as the missing web-search toggle, differ between the unified and legacy experiences, and those differences are noted inline.
:::

## Plans: what you actually get

| Plan | Price (USD) | Usage | Notable inclusions / exclusions |
|---|---|---|---|
| **Free** | $0 | Limited, 5-hour session window plus weekly limit, varies with demand | Sonnet and Haiku only (no Opus). Web search, file creation, code execution, memory, connectors (one custom), Artifacts. Up to **5 Projects**. No Research, no Claude Code |
| **Pro** | $20/mo, or $17/mo billed annually | Baseline ("1x") | Opus, Research, Claude Code, unlimited Projects, Claude in Chrome, Microsoft 365 add-ins. Fable only via usage credits |
| **Max** | $100/mo | 5x Pro per session and per week | Fable included (capped at half of weekly limit), early feature access, priority at peak, monthly API credits |
| **Ultra** (formerly Max 20x) | $200/mo | 10x Pro weekly. **No 5-hour session limit** for verified accounts | Separate weekly Fable limit, larger API credit |
| **Team** | Standard $25/seat/mo ($20 annual). Premium $125 ($100 annual). 2–150 seats | Standard > Pro. Premium = 5x Standard | Claude Code and Cowork in both seat types, SSO, central billing, connector admin, Claude in Slack, **no training on your data by default** |
| **Enterprise** | $20/seat/mo annual + usage at API rates, 20-seat minimum (seat-based legacy plans also exist) | Usage-based, admin spend limits | SCIM, audit logs, Compliance API, custom retention, IP allowlisting, HIPAA-ready option, RBAC |

Prices and multipliers change often, so check [claude.com/pricing](https://claude.com/pricing) before quoting them. The *structure* matters more than the numbers. Consumer plans (Free/Pro/Max/Ultra) are individual accounts governed by consumer terms. Team and Enterprise are commercial accounts with admin control and different data terms. That distinction drives the privacy questions covered in [Admin & privacy](lesson:apps-admin-privacy).

:::exam
CCAO-F does not test price recall. It tests whether you can **match a plan to a requirement**. "Five consultants need shared Projects, SSO and assurance that data isn't used for training" → Team. "Regulated firm needs SCIM, audit logs and custom retention" → Enterprise. "One analyst needs Research and Claude Code" → Pro or above. A typical distractor is a consumer plan for a scenario that needs central admin or commercial data terms.
:::

## How usage limits work

Paid consumer plans have two limits:

1. **Session limit**: a 5-hour window that starts with your first message and resets fully 5 hours later. Ultra-verified accounts don't have one.
2. **Weekly limits**: across all models, with a fixed weekly reset time. Some plans also have a separate weekly cap for the most expensive model tier (Fable).

The limits are **shared across claude.ai, Claude Desktop and Claude Code**. A heavy Claude Code afternoon eats into your chat allowance. **Settings → Usage** shows the current-session bar and the next reset times.

What burns usage fastest:

- **Long conversations.** Each new turn reprocesses the conversation so far. A 200-message thread costs far more per reply than a fresh chat with a short summary.
- **Bigger models and higher effort.** Opus at Max effort costs much more than Haiku at Low.
- **Agentic features**: Research, file creation, long cloud tasks, many tool calls.
- **Large attachments**, especially PDFs analysed with visuals.

When you hit a limit you can wait for the reset, upgrade (new limits apply immediately), or turn on **usage credits** (formerly "extra usage"). With usage credits, work continues at standard API pay-as-you-go rates once the plan allowance runs out. Turn them on in Settings → Usage, set a monthly spend cap, and buy credits. Usage credits are separate from the monthly *API* credits bundled with Max/Ultra/Team, which can't be spent inside the apps. Credits bought from **7 Dec 2026** expire after 12 months. On Team/Enterprise, Owners control extra usage and spend caps ([Admin & privacy](lesson:apps-admin-privacy)).

:::tip Stretch your allowance
Start a **new chat per task**, and paste a 5-line summary instead of continuing a sprawling thread. Use Sonnet or Haiku for routine drafting and save Opus/Fable for hard reasoning. Lower effort for simple edits. Put recurring reference material in a [Project](lesson:apps-projects-memory) instead of re-uploading it. Unused tools and connectors also cost context, so switch them off.
:::

### Context window and automatic context management

Paid plans run the newest models with very large context windows (up to 1M tokens; some models 500K or 200K). When a chat nears the limit, **automatic context management** (requires code execution) summarises earlier turns so you can keep going. The full history stays visible to you, but Claude now works from a summary, so details from early in the chat can blur. For anything important, restate key facts or start fresh with a handoff summary. Why long contexts degrade is covered in [Capabilities and limitations](lesson:llm-capabilities-limits).

## Model picker, effort and thinking

The model menu sits next to the send button. In late 2026 it lists the current generation (**Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5**) plus some earlier models kept for continuity. Free sees Sonnet and Haiku. The tiers and their trade-offs are in [The Claude model family](lesson:llm-claude-models). The practical rules:

| Task | Sensible default |
|---|---|
| Quick rewrites, classification, short Q&A, high volume | Haiku |
| Everyday drafting, analysis, summarising, most work | Sonnet |
| Hard reasoning, long complex documents, tricky judgement, agentic tasks | Opus |
| Frontier-difficulty work where cost is secondary | Fable (plan-limited) |

**Effort** is a second dial: Low, Medium, High, Extra high (newer Opus models), Max. Each model marks a recommended default. On current models **thinking is always on** and the old "Extended thinking" toggle is hidden. You control how much Claude deliberates through effort, not an on/off switch. Older models still show a Thinking/Extended toggle. Raise effort for multi-step analysis, maths-heavy or ambiguous problems. Lower it for simple transformations, where extra thinking only adds latency and cost. The concepts are explained in [Thinking, effort and speed](lesson:llm-thinking-effort).

Enterprise admins can restrict which models and effort levels each role can use ("model entitlements"), so a missing model on a work account is often policy, not a bug.

:::pitfall Switching models to fix a bad prompt
When output is poor, users often jump to a bigger model. Usually the problem is a missing audience, format, source or constraint. Fix the prompt first ([Core prompting principles](lesson:prompt-core-principles)) and change the model only if the task is genuinely beyond the current one. CCAO-F scenarios commonly offer "switch to Opus" as the tempting wrong answer.
:::

## Files and vision

You can drag files into a chat, paste them, or use **+ → Add files**.

| Item | Limit (chat) |
|---|---|
| File size | 500 MB per file |
| Files per chat | 20 |
| Image resolution | up to 8000×8000 px |
| PDF pages | up to 1000 |
| Project knowledge files | 30 MB each, unlimited count (must fit context, or [RAG](lesson:apps-projects-memory) takes over) |

Supported types: **documents** PDF, DOCX, CSV, TXT, HTML, ODT, RTF, EPUB, JSON, XLSX (XLSX needs code execution on); **images** JPEG, PNG, GIF, WebP. Limits have changed several times (older pages say 30 MB / 5 files), so check current docs if a number matters.

How files are actually read matters:

- **PDFs of 100 pages or fewer** are read as text *and* page images, so Claude can interpret charts, tables, scanned pages and layout.
- **PDFs of 101–1000 pages** are read as **text only**. Charts and scanned images are invisible. Split big reports into chapters if the visuals matter.
- **Non-PDF documents** (DOCX, etc.) are text only, so embedded images are ignored. Export to PDF if a diagram matters.
- **Spreadsheets and CSVs** are best analysed with code execution on, so Claude computes with pandas instead of eyeballing numbers.
- **Images**: screenshots, photos of whiteboards, receipts, diagrams, handwriting. Vision is strong but not infallible on tiny text, dense tables or precise counts. Crop to the relevant region and ask Claude to transcribe before it interprets.

On macOS, the desktop app's quick entry can attach a screenshot or an app window directly ([Office, Slack & mobile](lesson:apps-office-slack-mobile)).

## Styles

Styles change *how* Claude writes without you restating preferences every time. The presets are **Normal, Concise, Formal, Explanatory**. You can create a **custom style** by describing it or by uploading writing samples for Claude to imitate. Anthropic has been moving custom styles into **Skills** (a custom style becomes a slash-command Skill), so on newer accounts you may find your styles under Skills. Check current docs for the state on your plan.

Choosing between overlapping features:

- **Style** = voice and format for *this* response or session.
- **Project instructions** = context and rules for one body of work.
- **Memory / profile preferences** = durable facts about you.
- **Skill** = a reusable procedure.

## Web search and Research

**Web search** lets Claude query the web, fetch specific URLs, and cite sources inline. In the legacy experience you switch it on in the tools menu. In the **unified experience there is no toggle**: Claude searches when it helps, and you can tell it not to. On Team/Enterprise an Owner must enable web search under Organization settings → Capabilities. Searches count toward usage. Always open the cited source for any claim you will rely on ([Discernment in AI Fluency](lesson:ai-fluency)).

**Research** is a different tool. It is an agentic process that runs **many searches that build on each other**, reads widely, and produces a structured, cited report. It also **searches your connected tools** (Gmail, Calendar, Drive, etc.) automatically, **without asking approval per tool call**. Start it with **+ → Research** or `/deep-research`. It is available on Pro and above, requires web search, and uses limits much faster than chat. It typically runs for several minutes or longer, depending on scope. On mobile it searches the web only, and it can't use local MCP servers.

```mermaid
flowchart LR
  Q[Your question] --> P{"Need a quick fact or one source?"}
  P -->|yes| WS["Chat + web search: seconds, a few citations"]
  P -->|no| R{"Broad, multi-source, needs synthesis?"}
  R -->|yes| RS["Research: minutes, many sources + connectors, cited report"]
  R -->|"needs action on files/apps"| AG["Agentic task: see Cowork lesson"]
```

:::warning Research + connectors = automatic tool calls
Because Research calls connector tools without per-call approval, disable **write** tools (send email, delete file) before you run it with connectors enabled. Set them to Needs approval or Blocked ([Connectors](lesson:apps-connectors-skills)).
:::

## Finding, organising and sharing chats

- **Sidebar and search.** Recent chats are in the sidebar, and you can search your chat history by keyword. Search behaviour isn't fully documented in the help centre, so check current docs. Separately, paid plans have a **"Search and reference chats"** capability that lets *Claude* look up your past chats when you ask ("what did we decide about the Q3 budget?"). That belongs to [memory](lesson:apps-projects-memory).
- **Starring, renaming and moving into a Project** keep long-running work findable.
- **Editing a previous message** creates a new branch of the conversation, with its own artifacts. Use it to retry from a better prompt instead of piling corrections on top (in the unified experience, branching was listed as a temporary limitation; check current docs).

### Incognito chats

Click the **ghost icon** in a new chat (not inside a Project). An incognito chat:

- is **not saved to your history**, **not added to memory**, and **not used for model training**;
- can't be found by Claude's past-chat search, can't be turned into a normal chat, and isn't available inside Projects;
- in the unified experience it opens in the classic interface, so **no file creation or code execution**.

Incognito does **not** mean "no record exists". Chats are still retained for a period, 30 days by default for safety and legal purposes, or longer under an Enterprise custom retention policy. On Team/Enterprise, incognito chats are **included in the Compliance API and data exports**. It hides a chat from your own history and personalisation. It doesn't hide it from your employer or bypass policy. Use it for one-off sensitive personal questions, or to test a prompt without memory influencing the answer.

### Sharing chats

**Share** creates a link to a **snapshot** of the conversation up to that point, including artifacts but **not your attached files** or raw connector data. Messages you send later stay private. To update what people see, unshare and share again. Manage links in **Settings → Privacy → Shared chats**. Unsharing kills the link but **can't recall copies** someone already made. On Team/Enterprise, links work only inside the organisation. There is also an option to share with specific people, who can read but not continue the chat or download files.

Before sharing, scroll the whole chat. Snapshots include everything up to that point, including the confidential figures you pasted in turn 3.

### Exporting your data

**Settings → Privacy → Export data** (web or desktop, not mobile) emails a download link that expires in 24 hours. It excludes your original uploaded files. On Team/Enterprise, members can export only if an Owner allows it. Primary Owners export organisation-wide data.

## A power-user setup checklist

1. Set your **profile preferences** (name, role, how you like answers) and check memory is on or off as you intend ([Projects & memory](lesson:apps-projects-memory)).
2. Turn on **code execution / file creation** so analysis is computed and files are real ([Connectors & Skills](lesson:apps-connectors-skills)).
3. Pick a **default model** for everyday work, usually Sonnet, and raise model or effort only per task. (This is chat-app advice for staying within usage limits; for API applications the recommended starting point differs, see [the Claude model family](lesson:llm-claude-models).)
4. Connect the 2–3 tools you actually use. Set their write tools to approval.
5. Make a **Project** per ongoing client or initiative.
6. Learn when to reach for **Research** versus a quick search.
7. Check **Settings → Usage** to see what your habits cost.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| "Usage limit reached" mid-afternoon | Long threads, Opus/Max effort, Claude Code on same account | New chats with summaries, smaller model/effort, check reset time, usage credits |
| Claude misses a chart in a 300-page PDF | Over 100 pages → text-only processing | Split the PDF; upload the relevant pages |
| Answers drift or forget early details in a long chat | Context limit / automatic context management summarised early turns | Restate key facts or start a fresh chat with a summary |
| Web search not happening on Team | Owner hasn't enabled it, or legacy toggle off | Ask Owner; turn on in tools menu (legacy) |
| Research option missing | Free plan, or web search disabled | Upgrade / enable web search |
| Shared link shows too much | Snapshot included earlier turns | Unshare; create a clean chat to share |
| XLSX upload rejected | Code execution off | Turn on Capabilities → code execution |

:::key
- Plans differ in **governance and data terms**, not just usage. Team/Enterprise are commercial (no training by default, admin controls). Consumer plans follow consumer terms.
- Limits are a **5-hour session plus weekly**, shared across claude.ai, Desktop and Claude Code. Long chats, big models, high effort and agentic features burn them fastest.
- On current models, thinking is always on. Tune **effort**, and fix the prompt before switching models.
- PDFs over 100 pages are read **text-only**. DOCX images are ignored. Use code execution for spreadsheets.
- Research is agentic, multi-source and slower. It **calls connectors without approval**, so disable write tools first.
- Incognito keeps a chat out of history, memory and training, but it is **still retained** for a period and visible to Team/Enterprise compliance tooling.
- A share link is a **snapshot** without attachments. Unsharing doesn't recall copies.
:::

```quiz
[
  { "q": "A user's 180-page market report contains key charts, but Claude's summary ignores them. What is the most effective fix?", "options": [ "Switch to Opus and set effort to Max before re-asking", "Split the PDF so chart sections sit in files of ≤100 pages", "Convert the PDF to DOCX so images are kept", "Re-upload the PDF into a Project's knowledge so charts get indexed" ], "answer": 1, "explain": "PDFs over 100 pages are processed as text only, so the charts are invisible to Claude. Smaller PDFs get visual analysis. A bigger model can't see what was never sent to it, and DOCX images are ignored entirely." },
  { "q": "Which statement about incognito chats on a Team plan is accurate?", "options": [ "They are never stored anywhere once you close the tab", "They stay out of history and memory but appear in compliance exports", "They can be converted into normal chats if needed later", "They can be started inside a shared Project for privacy" ], "answer": 1, "explain": "Incognito keeps a chat out of your history, memory and training, but it is still retained (30 days by default or per org retention) and shows up in Compliance API and data exports on Team and Enterprise." },
  { "q": "An analyst wants a comprehensive, cited briefing that draws on dozens of sources plus relevant internal emails. Which feature fits best?", "options": [ "Research", "A chat using the Formal style and web search", "An incognito chat with web search turned on", "A Project holding saved copies of web pages" ], "answer": 0, "explain": "Research runs many chained searches across the web and connected tools, then produces a cited report. Plain web search is for quick lookups, and a Project of saved pages goes stale and isn't a search tool." },
  { "q": "A Pro user hits usage limits every day, mainly because of one 300-message thread used for everything. What is the best first change?", "options": [ "Raise effort to Max so answers need fewer turns", "Start task-specific chats with a short handoff summary", "Share the chat, which resets its token count and usage meter", "Switch the thread to Haiku and keep using it" ], "answer": 1, "explain": "Every turn reprocesses the whole conversation, so one giant thread is expensive. Fresh chats seeded with a summary cut usage the most. A smaller model in the same huge thread still reprocesses all of it." },
  { "q": "You shared a chat link yesterday, then kept chatting and added confidential figures. What can link recipients see?", "options": [ "Everything, including the new messages and figures", "The snapshot at share time, without attachments", "Only the files attached to the conversation", "Nothing, because share links expire in 24 hours" ], "answer": 1, "explain": "Shares are snapshots. Messages added later stay private until you unshare and share again, and attachments are never included." }
]
```

```flashcards
[
  {"front": "Two kinds of usage limit on paid consumer plans", "back": "A 5-hour session window (from first message) and weekly limits; shared across claude.ai, Desktop and Claude Code."},
  {"front": "Ultra plan", "back": "Formerly Max 20x; 10x Pro weekly usage; no 5-hour session limit for verified accounts."},
  {"front": "PDF processing threshold", "back": "≤100 pages: text + visuals. 101–1000 pages: text only."},
  {"front": "Thinking toggle on current models", "back": "Hidden: thinking is always on; control depth with effort (Low…Max)."},
  {"front": "Research vs web search", "back": "Web search = quick lookups with citations. Research = agentic multi-search synthesis across web + connectors (no per-call approval), minutes long, Pro+."},
  {"front": "What incognito does NOT do", "back": "It doesn't prevent retention (30 days default) or exclusion from Team/Enterprise Compliance API/exports."},
  {"front": "What a share link contains", "back": "A snapshot of messages and artifacts up to sharing time; no attachments; later messages stay private."},
  {"front": "Usage credits", "back": "Pay-as-you-go at API rates once plan limits run out; set a monthly cap in Settings → Usage; separate from bundled API credits."},
  {"front": "Unified Claude (Sep 16, 2026)", "back": "Chat and Cowork merged into one experience: no mode switch, cloud tasks, no web-search toggle."}
]
```
