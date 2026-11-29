---
id: apps-projects-memory
title: "Projects, knowledge and memory"
minutes: 30
level: intermediate
certs: ["CCAO-F:products", "CCAO-F:workflows", "CCAO-F:troubleshooting", "CCAO-F:responsible-use"]
summary: "Design Projects with strong instructions and curated knowledge, understand when RAG kicks in, control what Claude remembers about you, and pick between a Project, a plain chat and an agentic task."
---

The biggest jump in output quality in the Claude apps doesn't come from a better model. It comes from **better standing context**. A Project with sharp instructions and a curated knowledge base turns every new chat into a briefed colleague rather than a stranger. Memory carries who you are and what you're working on across chats. Both can also quietly work against you: stale documents, an outdated memory, or one Project's context leaking into another's. This lesson covers both systems, how they interact, and how to keep them clean.

## Projects: a workspace with standing context

A **Project** is a self-contained workspace with:

- its **own chat history**, so chats started inside it are grouped there;
- **instructions** that apply to every chat in the Project, like a system prompt you write ([System prompts and structure](lesson:prompt-structure));
- **knowledge**: files, text snippets, GitHub repositories and Google Drive documents that Claude can draw on in every chat;
- its **own memory** (see below).

Projects are on every plan, but **Free is capped at 5**. On Team and Enterprise they can be **shared** with colleagues.

```mermaid
flowchart TB
  subgraph Project["Project: Acme renewal 2027"]
    I["Instructions: role, audience, rules, output format"]
    K["Knowledge: contract PDF, pricing sheet, call notes, style guide"]
    M["Project memory: decisions & context learned in its chats"]
    C1[Chat: draft proposal]
    C2[Chat: objection handling]
    C3[Chat: exec summary]
  end
  I --> C1 & C2 & C3
  K --> C1 & C2 & C3
  M --> C1 & C2 & C3
  AM["Account memory (non-project)"] -. "used unless project isolates itself" .-> C1
```

### Writing Project instructions

Project instructions follow the same principles as any prompt ([Core prompting principles](lesson:prompt-core-principles)), but they are *standing* rules, so write them for every chat, not one:

```text title="Project instructions: Acme renewal 2027"
You are supporting the account team renewing Acme Corp's analytics contract (renewal date 31 Mar 2027).

Context
- Our goal: renew at ≥ current ARR with a 3-year term; acceptable concession is up to 8% discount for 3 years.
- Acme's stakeholders: CFO (cost-focused), VP Data (feature-focused). Their main complaint in 2026: slow support.

How to work
- Ground every factual claim about the contract or pricing in the files in Project knowledge; cite the file name.
- If the knowledge doesn't answer a question, say so and list what we'd need. Never invent contract terms or figures.
- Mark anything that would commit us legally or commercially as "NEEDS APPROVAL (Deal Desk)".

Output defaults
- British English, plain language, no hype. Lead with the answer; bullets over prose for internal notes.
- Customer-facing drafts: ≤ 250 words unless asked.
```

Notice what makes it good: **purpose and success criteria**, a **grounding rule** (cite knowledge, admit gaps), an **escalation marker** for consequential content, and **output defaults**. Avoid pasting long reference material into instructions. That belongs in knowledge.

### Curating knowledge

Add knowledge with **+** in the Project's knowledge panel. Upload files (up to 30 MB each), paste text, add from Google Drive, or add a GitHub repository (a snapshot that you refresh with **Sync now**; see [Connectors](lesson:apps-connectors-skills)).

The rules that separate expert users from everyone else:

1. **Curate, don't dump.** Every irrelevant file competes for attention and makes retrieval noisier. Ten precise documents beat a hundred loosely related ones.
2. **One source of truth per fact.** If `pricing_v3.xlsx` supersedes `pricing_v2.xlsx`, **remove v2**. Contradictory versions are the most common cause of "Claude quoted the old price".
3. **Name files descriptively** (`2026-11_Acme_MSA_signed.pdf`, not `scan001.pdf`). Claude sees names, and citations become meaningful.
4. **Prefer text-friendly formats.** Clean PDFs or DOCX extract better than scanned images. Put spreadsheets where code execution can analyse them.
5. **Assign an owner and review cadence** on shared Projects. Someone has to retire outdated material.

:::exam
CCAO-F's configuration and knowledge items commonly describe Claude giving an **outdated or contradictory answer inside a Project**. The intended fix is knowledge hygiene: remove or replace the superseded file, and add an instruction to cite sources. The distractors are "switch to a bigger model", "add more files", or "tell Claude in the chat to ignore the old file". The last one fixes one chat, not the Project.
:::

### When knowledge outgrows the context window: RAG mode

On **paid plans**, when Project knowledge **approaches or exceeds the context window**, the Project switches automatically to **retrieval-augmented generation (RAG)**. Instead of loading every document into context, Claude uses a **project knowledge search** tool to pull only the passages relevant to each question. That expands usable knowledge capacity by **up to about 10x**. A visual indicator shows when RAG is active, and the Project switches back to full in-context loading if you trim the knowledge. There is **no manual switch**.

| | In-context (small knowledge) | RAG (large knowledge) |
|---|---|---|
| How knowledge is used | All of it loaded into every chat | Relevant chunks retrieved per question |
| Strength | Whole-document reasoning, cross-referencing everything | Much larger capacity |
| Weakness | Limited by context window, costs usage each turn | Can miss passages that don't match the query; less good at "summarise everything" or "compare all 40 contracts" |
| How to prompt | Anything | Be specific: name documents, terms, sections; ask Claude to search for X |

What this means in practice: in a RAG Project, "summarise all our files" or "find every contract with an auto-renewal clause" may be incomplete, because retrieval surfaces the top matches, not everything. For exhaustive sweeps, split the work by document, use a smaller dedicated Project, or use an agentic task that iterates over files ([Cowork](lesson:apps-cowork-chrome-computer)). How retrieval works under the hood is in [Retrieval and knowledge systems](lesson:ctx-rag).

### Sharing Projects (Team and Enterprise)

- **Visibility**: *Public*, meaning visible to the whole organisation under the Organization tab, or *Private*, meaning only invited people.
- **Roles**: **Can view** lets someone see the Project and chat in it using its instructions and knowledge. **Can edit** lets them change instructions and knowledge and manage members. Enterprise can also share with **groups**.
- **Chats inside a shared Project stay private to their author** even when the Project is public. Sharing a Project shares its setup, not your conversations. To show a colleague a conversation, share that chat ([claude.ai essentials](lesson:apps-claude-ai-essentials)).
- Admins can disable Project sharing, per role on Enterprise.

Good team pattern: one **Can edit** owner curates instructions and knowledge, and everyone else gets **Can view**. This prevents "someone dropped a draft into knowledge and now everyone gets wrong answers".

## Memory: what Claude knows about you across chats

Memory lets Claude carry context between conversations: your role, current projects, preferences, people you work with. As of late 2026:

- **Memory is individual topic entries**, updated during chats, either automatically or when you say "remember that…". This replaced the older approach of a once-a-day summary. Typical categories are role and professional context, people and places, communication style, technical preferences, and ongoing projects.
- It is **on by default on Free, Pro, Max and Ultra**. On Team/Enterprise, an Owner enables the capability. Orgs created after 31 Oct 2026 have it on per member by default, older orgs start with it off, and HIPAA, government and education-for-teachers orgs start with it off.
- Since August 2026, memory is **shared between chat and agentic (Cowork) work**.
- **Sensitive topics** (health, politics, religion and similar) are excluded unless you turn on *Include sensitive topics in memory*. Some data is **never** stored even on request: government ID numbers, financial account numbers, criminal history, immigration status.

### Two different mechanisms

People confuse these. Don't.

| | **Memory** | **Search and reference chats** |
|---|---|---|
| What it is | Curated, persistent facts about you | Claude searches your past conversations on demand |
| When it's used | Automatically informs responses | When you ask about past work, or Claude decides history is relevant; shows up as a tool call with links to source chats |
| Plans | All | Paid plans |
| Scope | Account memory plus per-Project memory | All non-project chats, or only the current Project's chats |
| Best for | "Write in my usual style", "remember I lead the EMEA team" | "What did we conclude about vendor X last month?" |

### Project memory and isolation

Each Project has **its own memory**. Inside a Project, Claude uses that Project's memory **plus your general (non-project) memory**, but **never other Projects' memory**. For hard separation, such as a consultant working for competing clients, turn off **Use account memory** in that Project so only its own memory applies. Deleting a Project deletes its memory.

### Viewing, editing and controlling memory

- **View and edit**: Settings → *Your Claude* → **Manage** next to "Your memory" (older layout: Settings → Memory). You'll see topics you can open, edit or delete. You can also say "forget that I'm working on the merger" or "update: I've moved to the Paris office" in any chat.
- **Per-chat opt-out**: before the first message, **+ → Memory off**. The chat stays in history but won't feed memory.
- **Turn off**: toggle off *Generate memory from chats*. Then choose **Pause** (keep existing memory but stop using and adding to it) or **Reset** (permanently delete all memory, including Project memory).
- **Not remembered**: incognito chats, chats with memory off, and chats that used Personal Finance account data.
- **Deleting a chat does not delete memories already derived from it.** Remove those in the memory view.
- **Importing from another assistant**: Settings → Your Claude → **Start import**. You paste the output of Anthropic's export prompt run in the other AI, then *Add to memory*. It is experimental and focuses on work context. Treat the imported text as data and review what lands.

:::pitfall Memory as a hidden variable
Memory improves personalisation but makes outputs less reproducible. If a colleague gets a different answer from the "same prompt", memory (or Project context) is a likely cause. When testing a prompt you will hand to others, or doing a sensitive one-off, use **incognito** or **Memory off** so you see what the prompt alone produces.
:::

:::warning Privacy hygiene
Memory is powerful because it accumulates. Review it periodically: delete client-confidential details that don't belong in a cross-project memory, and keep the sensitive-topics setting off unless you need it. On a work account, memory lives under your organisation's data and retention policies ([Admin & privacy](lesson:apps-admin-privacy)).
:::

## How the layers of context stack

When you send a message, Claude may be working from several layers at once. Knowing them is the key to debugging "why did it say that?":

```mermaid
flowchart TB
  A["Org-level settings & provisioned Skills (Team/Enterprise)"] --> B["Profile preferences & account memory"]
  B --> C["Project instructions + Project memory"]
  C --> D["Project knowledge (in-context or RAG)"]
  D --> E["Style / Skills loaded for the task"]
  E --> F["This chat's history + attachments"]
  F --> G[Your latest message]
```

When output is off, walk down the stack. Is a stale file in knowledge? Is an old memory ("prefers long answers") overriding today's need? Is a Project instruction conflicting with your request? Is the chat so long that early details were summarised away?

## Project vs plain chat vs agentic task

| Use a **plain chat** when… | Use a **Project** when… | Use an **agentic task (Cowork)** when… |
|---|---|---|
| One-off question or quick draft | You'll return to the same body of work many times | Claude must *do* multi-step work: read/write many files, use apps, run on a schedule |
| No reusable context needed | Several chats need the same instructions and reference docs | The output is files in folders, a finished deck or spreadsheet, actions in tools |
| You want a clean slate (consider incognito) | A team needs a shared, curated setup | The task runs long and you want to walk away |
| | Knowledge is large → RAG | You need to process *every* file, not the top-matching passages |

Since the September 2026 merge, the distinction between "chat" and "Cowork" is mostly about **what the task needs**. The unified Claude picks tools itself, and Projects are the shared workspace concept for both, holding their own files, instructions and memory. The full surface-selection framework is in [Choosing the right Claude surface](lesson:apps-product-selection).

:::exam
Expect scenarios like: "A team re-uploads the same three policy PDFs and re-types the same rules in every chat, and answers are inconsistent." The answer is a **shared Project** with instructions plus curated knowledge, one Can-edit owner, Can-view for others. Distractors: rely on memory (personal, not shared), or create a Skill (good for procedures, but it doesn't hold a team's reference documents).
:::

:::key
- Projects = **instructions + knowledge + own chat history + own memory**. Free gets 5. Team/Enterprise can share them (Can view / Can edit), and chats stay private.
- Write instructions as standing rules: purpose, grounding/citation rule, escalation marker, output defaults.
- **Knowledge hygiene** (remove superseded files, descriptive names, an owner) fixes most "wrong or outdated answer" problems.
- On paid plans, large knowledge switches automatically to **RAG** (up to ~10x capacity). Retrieval favours specific questions and can miss items in exhaustive sweeps.
- Memory = curated topic entries. *Search and reference chats* = on-demand search of past chats (paid). Project memory is isolated from other Projects. "Use account memory" off gives full isolation.
- Deleting a chat doesn't delete derived memories. Incognito and Memory-off chats aren't remembered.
:::

```quiz
[
  { "q": "In a shared Project, Claude keeps quoting last year's rate card even though this year's has been uploaded. What is the best fix?", "options": [ "Switch the Project's chats to Opus at high effort", "Remove the old rate card and require source citations", "Tell Claude in each new chat to ignore the old file", "Add a third file explaining which card is current" ], "answer": 1, "explain": "Contradictory versions in knowledge cause stale answers. Removing the superseded file fixes every chat, and citations make the source visible. Telling Claude in a chat fixes only that chat, and adding another file adds noise." },
  { "q": "A consultant serves two competing clients and wants no context to bleed between their Projects, including from general memory. What should they do?", "options": [ "Nothing, since Projects never draw on any memory", "Turn off 'Use account memory' in each client Project", "Keep both clients in one Project with clear folders", "Delete their full chat history at the end of each week" ], "answer": 1, "explain": "Project memory is already isolated from other Projects, but Projects also use non-project account memory unless that is turned off. Turning it off gives full isolation." },
  { "q": "A Project's knowledge has grown well past the context window and the RAG indicator is showing. Which request is most likely to come back incomplete?", "options": [ "What notice period does the Acme MSA require?", "Which of our 60 contracts auto-renew?", "Summarise section 4 of the security policy", "What does our style guide say about headings?" ], "answer": 1, "explain": "RAG retrieves the passages most relevant to each query, so an exhaustive sweep across many documents can miss items. Use per-document passes or an agentic task that works through every file." },
  { "q": "A user deletes a chat in which they mentioned a confidential acquisition. What else should they do so Claude doesn't recall it later?", "options": [ "Nothing, because deleting a chat removes its memories", "Delete any related entries in the memory view", "Share the chat, then unshare it to purge it", "Switch to a different model for future chats" ], "answer": 1, "explain": "Deleting a chat does not remove memories already created from it. Remove them in Settings → Your Claude → memory, or ask Claude to forget them." },
  { "q": "On a Team plan, a colleague has 'Can view' access to a public Project. What can they do?", "options": [ "Edit the Project's instructions", "Read the owner's chats in it", "Chat using its knowledge", "Remove or replace knowledge files" ], "answer": 2, "explain": "Can view lets them use the Project, chatting with its instructions and knowledge. Editing instructions or knowledge needs Can edit, and other members' chats stay private even in a public Project." }
]
```

```flashcards
[
  {"front": "Four components of a Project", "back": "Instructions, knowledge, its own chat history, its own memory."},
  {"front": "When does Project RAG activate?", "back": "Automatically on paid plans when knowledge approaches/exceeds the context window; up to ~10x capacity; no manual toggle."},
  {"front": "Project sharing roles", "back": "Can view (use the Project) and Can edit (change instructions/knowledge, manage members). Chats remain private."},
  {"front": "Memory vs Search and reference chats", "back": "Memory = curated persistent facts (all plans). Search and reference chats = on-demand search of past conversations (paid), shown as a tool call with links."},
  {"front": "Which memory does a Project chat use?", "back": "That Project's memory + account (non-project) memory, never other Projects'. Turn off 'Use account memory' for full isolation."},
  {"front": "Pause vs Reset memory", "back": "Pause keeps existing memory but stops using/adding. Reset permanently deletes all memory incl. Project memory."},
  {"front": "Does deleting a chat delete memories from it?", "back": "No; delete them in the memory view or ask Claude to forget."},
  {"front": "Most common cause of stale answers in a Project", "back": "Superseded documents left in knowledge alongside current ones."}
]
```
