---
id: ai-fluency
title: "AI Fluency: the 4D framework"
minutes: 25
level: beginner
certs: ["CCAO-F:fundamentals", "CCAO-F:workflows", "CCAO-F:responsible-use", "CCAO-F:evaluation", "CCAR-P:enablement", "CCAR-P:stakeholders"]
summary: "Use Anthropic's AI Fluency framework (Delegation, Description, Discernment, Diligence and the automation, augmentation and agency modes) to decide what to hand to Claude, how to brief it, how to judge the result, and how to stay accountable."
---

Prompting techniques tell you how to talk to a model. They don't tell you whether a task should go to the model at all, how to judge what comes back, or who answers for the result. Anthropic's **AI Fluency framework** covers that wider skill. It underpins Anthropic Academy's free *AI Fluency: Framework & Foundations* course and the knowledge-worker side of the certifications. For developers it is also the vocabulary you need when you design AI features for other people and when you lead enablement in your organization.

The framework was developed by Rick Dakan and Joseph Feller with Anthropic and is released under CC BY-NC-SA 4.0. It defines **AI Fluency** as *the ability to work with AI systems in ways that are effective, efficient, ethical, and safe*, which includes practical skills, knowledge, insights and values that let you adapt as the technology changes.

## Three modes of human–AI interaction

Before the competencies, the framework distinguishes three ways people work with AI:

| Mode | Definition (framework wording, condensed) | Developer example |
|---|---|---|
| **Automation** | AI performs specific tasks based on specific human instructions. The human defines what to do and the AI executes. | "Convert these 40 test fixtures from YAML to JSON." `claude -p` in a script. |
| **Augmentation** | Humans and AI collaborate as thinking partners, with iterative back-and-forth where both contribute. | Pairing with Claude Code on a design; debating trade-offs of two schemas. |
| **Agency** | Humans configure AI to work independently on their behalf, including interacting with other people or AIs. The human sets the AI's knowledge and behavior patterns rather than specifying exact actions. | A support agent answering customers; a CI agent that triages issues; a scheduled agent that writes the weekly report. |

```mermaid
flowchart LR
  A["Automation: you specify the action"] --> B["Augmentation: you think together"]
  B --> C["Agency: you specify knowledge, behavior and boundaries"]
  A -.->|"human control per action decreases"| C
```

The mode shifts where the human's effort goes. In automation, effort goes into a precise task specification and checking the output. In augmentation it goes into the conversation itself. In agency it goes up front into configuration (system prompts, tools, permissions, escalation rules) and afterwards into monitoring. The 4Ds apply in all three modes, but the emphasis changes.

## The 4Ds

```mermaid
flowchart TB
  DL["Delegation: decide whether, when and how to engage AI"] --> DS["Description: communicate goals, process and behavior"]
  DS --> DC["Discernment: assess outputs, process and behavior"]
  DC -->|"refine"| DS
  DC --> DG["Diligence: take responsibility for what you do with AI"]
  DG -.->|"informs future"| DL
```

### 1. Delegation

> Setting goals and deciding whether, when and how to engage with AI.

Delegation covers what work humans should do, what AI should do, and how to split tasks between them. It has three sub-competencies:

- **Problem Awareness:** understanding your goals and the nature of the work *before* involving AI. What does "done" look like? What is actually hard about the task? A vague goal produces vague delegation.
- **Platform Awareness:** understanding the capabilities and limitations of different AI systems. Which Claude surface fits (chat, Projects, Research, Claude Code, an API pipeline)? Which model? What are the known failure modes (see [capabilities and limitations](lesson:llm-capabilities-limits))?
- **Task Delegation:** distributing work between humans and AI to use the strengths of each.

A delegation checklist that works in practice:

| Question | Delegate more readily when… | Keep human-led when… |
|---|---|---|
| Can the output be verified? | Tests, schemas or a quick read can check it | Errors are subtle and costly to detect |
| What does an error cost? | It's cheap and reversible | It's irreversible, regulated, or affects people's rights or money |
| Is the context available? | It can be put in the prompt or reached with tools | It lives in people's heads or in relationships |
| Is it judgment or execution? | Execution against clear criteria | Value judgments, accountability-bearing decisions |
| Does doing it build a skill you need? | No | Yes; learning may be the point |

Developers will recognise the same logic as Anthropic's criteria for building agents (complexity, value, viability, cost of error) in [workflows vs agents](lesson:agents-patterns).

### 2. Description

> Effectively describing goals to prompt useful AI behaviors and outputs.

Description covers clearly defining outputs, guiding the AI's process, and specifying its behavior. Its three sub-competencies map closely onto good prompt engineering:

- **Product Description:** *what* you want: output, format, audience, style. "A one-page brief for the VP of Engineering, prose, decision first, with costs in a table."
- **Process Description:** *how* the AI should approach the request: steps, sources to use, constraints. "Read the three incident reports first, extract the timeline from each, then compare."
- **Performance Description:** *how the AI should behave during the collaboration*: concise or detailed, challenging or supportive. "Push back hard on weak assumptions; I want a critic, not a cheerleader."

Module 2 is a deep dive into Description for Claude: [core principles](lesson:prompt-core-principles), [structure](lesson:prompt-structure), [examples](lesson:prompt-examples), [reasoning and output](lesson:prompt-reasoning-output), [chaining and context](lesson:prompt-chaining-context).

:::tip Process description on current models
On current Claude models, heavy *process* description (step-by-step scripts for judgment tasks) often makes results worse. Anthropic's guidance is to describe goals, constraints and how success will be checked, and to keep numbered steps for cases where order truly matters. Product and performance description remain high-value. This is the framework applied with an understanding of the platform.
:::

### 3. Discernment

> Accurately assessing the usefulness of AI outputs and behaviors.

Discernment means critically evaluating what the AI produces, how it got there, and how it behaves. The three sub-competencies mirror Description:

- **Product Discernment:** evaluating the quality of the output: accuracy, appropriateness, coherence, relevance. Does the code run? Are the figures right? Does it answer the question that was asked?
- **Process Discernment:** evaluating how the AI reached its output, looking for logical errors, lapses in attention or inappropriate reasoning steps. With Claude you can inspect summarized thinking, tool calls and cited sources.
- **Performance Discernment:** evaluating how the AI behaves during the interaction. Is its communication style working for you? Is it being sycophantic? Is it over-hedging?

### The Description–Discernment loop

Description and Discernment form a loop: describe, assess, refine the description, assess again. Most skill growth happens here. When an output is wrong, a fluent user asks *which kind* of description failed:

| What Discernment found | Refine which Description |
|---|---|
| Wrong format, length, audience | Product description |
| Skipped a source, wrong order, missed a constraint | Process description |
| Too agreeable, too verbose, too timid | Performance description |
| Confidently wrong facts | Neither: a Delegation and Platform Awareness issue. Add sources or tools, or keep the task human-led |

### 4. Diligence

> Taking responsibility for what we do with AI and how we do it.

Diligence means using AI responsibly and ethically: making thoughtful choices about systems and interactions, staying transparent, and owning AI-assisted work. Its sub-competencies:

- **Creation Diligence:** being thoughtful about *which AI systems you use and how you interact with them*. Is this data allowed in this tool? Does the org's policy permit it? Would a zero-retention or enterprise configuration be required?
- **Transparency Diligence:** being honest about AI's role in your work with everyone who needs to know: reviewers, clients, users, collaborators.
- **Deployment Diligence:** taking responsibility for verifying and vouching for the outputs you use or share. "Claude wrote it" is never a defence. If you ship it, you own it.

:::exam The 4D definitions and sub-competencies
Knowledge-worker exams test matching scenarios to the right D and sub-competency. Typical items: choosing between chat and an agent for a task (Delegation, Platform Awareness); adding audience and format to a prompt (Description, Product); noticing the model skipped a document (Discernment, Process); disclosing AI use to a client (Diligence, Transparency); checking figures before sending a report (Diligence, Deployment). The common distractor is confusing **Discernment** (evaluating the AI's output) with **Deployment Diligence** (taking responsibility for what you then do with it).
:::

## Human–AI collaboration habits

The framework turns into a handful of habits that distinguish fluent users:

1. **Start with the problem, not the tool.** Write down what "done" looks like before opening a chat (Problem Awareness).
2. **Brief like you would a brilliant new colleague.** Give context, purpose, audience and constraints (Description; see [core principles](lesson:prompt-core-principles)).
3. **Make the AI's work checkable.** Ask for sources, quotes, tests, assumptions (Discernment by design).
4. **Iterate deliberately.** Change one thing at a time and notice which kind of description fixed it.
5. **Use the AI to critique, not only to produce.** Ask it to find weaknesses in your plan, or in its own output with a fresh instance.
6. **Keep humans on the decisions that need accountability.** Use AI for options and analysis; let people make the calls that affect people.
7. **Be transparent by default.** Disclose AI assistance where it matters to the audience.
8. **Revisit delegation as platforms change.** Tasks that weren't viable last year (multi-hour refactors, dense chart reading) may be now, and the reverse holds for tasks whose risks you understand better.

## Deciding what to delegate: a worked example

A product manager asks you, as the team's Claude expert, to "use AI to handle customer feedback".

```mermaid
flowchart TB
  A["'Handle customer feedback'"] --> B["Problem Awareness: what outcome? Weekly themes for roadmap plus fast routing of urgent issues"]
  B --> C["Split the work"]
  C --> D["Automation: tag and route each ticket - Haiku 5.5, schema output, sampled audit"]
  C --> E["Augmentation: PM and Claude explore themes weekly in a Project with the tagged data"]
  C --> F["Agency: auto-reply to customers? High cost of error - draft only, human sends"]
  D --> G["Discernment: eval set of 200 labelled tickets; track precision per tag"]
  E --> G
  F --> H["Diligence: disclose AI drafting; human owns every sent reply"]
  G --> H
```

The fluent answer isn't "build an agent". It decomposes the goal, matches each part to a mode, puts verification where errors would matter, and keeps accountability with people for anything customer-facing.

## Why this matters for developers and architects

- **You design delegation for others.** Every AI feature encodes decisions about what users delegate and how they discern. Good products make outputs checkable (citations, diffs, previews) and keep humans in control of consequential actions.
- **Agency mode is what you build** when you ship agents. Its Description happens in system prompts and tool design, and its Discernment happens in evals and monitoring ([evaluation](lesson:evals-success-criteria)).
- **Enablement programs** (rolling Claude out across an organization) work better when they teach the 4Ds and not only prompt tips. See [stakeholders, ROI and enablement](lesson:arch-stakeholders).

:::key Key takeaways
- AI Fluency is working with AI effectively, efficiently, ethically and safely. The framework (Dakan, Feller and Anthropic, CC BY-NC-SA 4.0) defines four interconnected competencies.
- Three modes: Automation (AI executes specified tasks), Augmentation (thinking partners), Agency (AI configured to act independently on your behalf).
- Delegation (Problem, Platform, Task awareness): decide whether, when and how to use AI.
- Description (Product, Process, Performance): communicate what you want, how to approach it, and how to behave.
- Discernment (Product, Process, Performance): assess outputs, reasoning and behavior. It forms a refinement loop with Description.
- Diligence (Creation, Transparency, Deployment): choose tools responsibly, be honest about AI's role, and verify and own what you ship.
:::

```quiz
[
  {"q": "A consultant reviews a Claude-drafted market analysis, confirms each figure against the source data, and only then sends it to a client under her name. Which competency does the verification step before sending best exemplify?",
   "options": ["Delegation: Task Delegation", "Description: Product Description", "Diligence: Deployment Diligence", "Discernment: Performance Discernment"],
   "answer": 2,
   "explain": "Deployment Diligence is taking responsibility for verifying and vouching for outputs you use or share. Product Discernment is involved too, but the defining act here is owning what gets shipped."},
  {"q": "Which interaction is an example of the Agency mode?",
   "options": ["Brainstorming product names with Claude over several turns", "A configured agent answering customer emails for the team", "Asking Claude to reformat a 200-row table into Markdown", "Asking Claude to summarise a PDF and list its action items"],
   "answer": 1,
   "explain": "Agency means configuring AI to act independently on your behalf: you set knowledge and behavior patterns rather than each action. Reformatting and summarising are automation; brainstorming is augmentation."},
  {"q": "A user notices Claude's code review praises everything and flags nothing, even in obviously weak code. In 4D terms, what has she exercised, and what should she refine?",
   "options": ["Product Discernment; refine Product Description to request a table", "Performance Discernment; refine Performance Description", "Creation Diligence; switch to a different AI tool for reviews", "Problem Awareness; take the review task back from the AI"],
   "answer": 1,
   "explain": "Judging the AI's behavior during the interaction (an overly agreeable style) is Performance Discernment. The fix is Performance Description, for example asking for a critical reviewer who lists the most serious issues first."},
  {"q": "Before opening Claude, an engineer writes down that the goal is a migration plan the on-call team can execute in under two hours, with rollback steps. Which sub-competency is this?",
   "options": ["Platform Awareness", "Problem Awareness", "Process Description", "Transparency Diligence"],
   "answer": 1,
   "explain": "Problem Awareness is understanding your goals and the nature of the work before involving AI."},
  {"q": "Which statement about the Description–Discernment loop is most accurate?",
   "options": ["Description happens once up front and Discernment once at the very end", "Assessing output shows which kind of description to refine, then repeat", "On capable models, strong Discernment removes the need for Description", "The loop applies only in Automation, where tasks are fully specified"],
   "answer": 1,
   "explain": "The two competencies form an iterative loop in every mode: assess, diagnose whether product, process or performance description failed, refine, assess again."}
]
```

```flashcards
[
  {"front": "AI Fluency (definition)", "back": "The ability to work with AI systems in ways that are effective, efficient, ethical and safe."},
  {"front": "The 4Ds", "back": "Delegation, Description, Discernment, Diligence."},
  {"front": "Three modes of human–AI interaction", "back": "Automation (AI executes specified tasks), Augmentation (thinking partners), Agency (AI configured to act independently on your behalf)."},
  {"front": "Delegation sub-competencies", "back": "Problem Awareness, Platform Awareness, Task Delegation."},
  {"front": "Description sub-competencies", "back": "Product (what: output, format, audience, style), Process (how to approach it), Performance (how to behave during the collaboration)."},
  {"front": "Discernment sub-competencies", "back": "Product (output quality), Process (how it got there), Performance (behavior during the interaction)."},
  {"front": "Diligence sub-competencies", "back": "Creation (which AI and how you use it), Transparency (honesty about AI's role), Deployment (verify and vouch for outputs you share)."},
  {"front": "Discernment vs Deployment Diligence", "back": "Discernment evaluates the AI's output. Deployment Diligence is taking responsibility for what you then use or share."},
  {"front": "Who created the AI Fluency framework?", "back": "Rick Dakan and Joseph Feller with Anthropic, released under CC BY-NC-SA 4.0."}
]
```
