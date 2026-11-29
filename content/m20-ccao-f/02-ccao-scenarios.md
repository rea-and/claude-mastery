---
id: ccao-scenarios
title: "CCAO-F scenario drills"
minutes: 40
level: intermediate
certs: ["CCAO-F:prompting", "CCAO-F:evaluation", "CCAO-F:products", "CCAO-F:workflows", "CCAO-F:responsible-use", "CCAO-F:troubleshooting", "CCAO-F:fundamentals"]
summary: "Work through realistic knowledge-worker scenarios the way CCAO-F tests them: identify the principle being tested, eliminate distractors systematically, and choose the Anthropic-preferred answer."
---

CCAO-F questions are short business stories with a decision at the end. Knowing facts isn't enough. You have to recognise **which principle the story is testing** and resist distractors that sound proactive but treat the symptom, skip the human, or over-engineer. This lesson works through ten original scenarios across all domains, using one method each time. Read each scenario, pick your answer before reading the analysis, and note *why* each wrong option is wrong. That reasoning is what transfers to the real exam. The domain map is in [CCAO-F blueprint](lesson:ccao-blueprint), and general technique is in [Exam technique](lesson:cert-exam-technique).

## The method

```mermaid
flowchart LR
  R["1. Read the last sentence first: what decision?"] --> S["2. Underline constraints: data type, audience, recurrence, stakes, policy"]
  S --> P["3. Name the principle (e.g. verify at source, simplest surface, root cause)"]
  P --> E["4. Eliminate: symptom fixes, self-verification, over-engineering, skipping humans, policy shortcuts"]
  E --> C["5. Choose the option that fixes the cause earliest with accountability"]
```

Five distractor families recur. Learn to spot them:

| Family | Sounds like | Why it's wrong |
|---|---|---|
| **Bigger hammer** | "Switch to the most capable model" | Treats a prompt or context problem as a capability problem |
| **Self-verification** | "Ask Claude to confirm its answer" | The same model re-reading isn't evidence |
| **Cosmetic fix** | "Add a disclaimer", "make it more formal" | Leaves the error in place |
| **Over-engineering** | "Build a custom connector/agent" | Ignores the simplest adequate solution |
| **Policy shortcut** | "Use incognito / a personal account / remove names and proceed" | Convenience over governance |

---

## Scenario 1: The vague request (Prompting)

*A marketing manager asks Claude: "Write a post about our new feature." The result is generic and too long for LinkedIn, and it emphasises the wrong benefit. She has the product brief, the target persona (IT directors at mid-size firms) and an example post the team liked.*

**What should she do first?**
1. Switch to Opus and ask again.
2. Rewrite the prompt with audience, platform, length limit, the key benefit, the brief and the example post.
3. Ask Claude to "make it much better and more engaging".
4. Generate ten versions and pick the best.

**Answer: 2.** The principle is **Description**: Claude can't infer audience, platform, length or priority it was never given ([Core prompting principles](lesson:prompt-core-principles)). Option 1 is the bigger hammer. Option 3 adds no information. Option 4 is brute force: ten generic posts are still generic.

---

## Scenario 2: The confident statistic (Evaluation)

*A consultant's Claude-drafted client memo states: "The European market for industrial sensors grew 14.2% in 2025 (Source: industry report)." The memo goes to a client CFO tomorrow. Firm policy requires every client-facing figure to be verified.*

**Best action?**
1. Ask Claude whether the 14.2% figure is accurate.
2. Locate the named report or another authoritative source and confirm the figure, correcting or removing it if it can't be verified.
3. Add "figures generated with AI assistance" to the footer.
4. Regenerate the paragraph with web search on and keep whichever figure appears.

**Answer: 2.** This is **Discernment and Diligence**: verify against the primary source. Option 1 is self-verification. Option 3 is a cosmetic fix that doesn't meet the policy. Option 4 is closer, but "keep whichever figure appears" still trusts generation over verification. Even with web search you must **open the source** and confirm ([Capabilities and limitations](lesson:llm-capabilities-limits)).

:::tip Signals of possible hallucination
Over-precise numbers with vague sources ("industry report"), quotes without a locator, plausible-sounding but unfamiliar names, and citations that don't contain the claim. Any of these means: check the primary source.
:::

---

## Scenario 3: Turning a date into a promise (Evaluation)

*A project lead asks Claude to turn meeting notes into a stakeholder update. The notes say "Engineering is targeting end of Q1, pending vendor confirmation." Claude's update says "The feature will launch at the end of Q1."*

**What is the problem, and the fix?**
1. No problem. The update is more concise.
2. The tone is too informal, so ask for a formal register.
3. The update turns a conditional target into a commitment. Correct it to keep the condition, and review other claims for the same drift.
4. Claude lacked context, so upload more meeting notes.

**Answer: 3.** Evaluation includes **fidelity to the source**: a hedge silently became a promise, which creates real business risk. Option 2 is cosmetic and option 4 misdiagnoses the cause. Good practice is to instruct Claude to "preserve all conditions, uncertainties and owners exactly as stated", then still check.

---

## Scenario 4: Same documents, different answers (Configuration)

*Five account managers each upload the same three pricing and policy PDFs into their own chats and get inconsistent answers. Last month one of them quoted a discontinued discount, which was in an old PDF still on his laptop.*

**Best solution?**
1. Each manager turns on memory and tells Claude the current rules.
2. Create a shared Project with the current documents only, instructions to cite the source file, one owner with edit rights, and view access for the others.
3. Switch everyone to a higher plan.
4. Build a custom connector to the pricing database.

**Answer: 2.** The principles are **shared standing context and one source of truth** ([Projects, knowledge and memory](lesson:apps-projects-memory)). Memory (option 1) is personal and unreliable for detailed rules. Option 3 doesn't address consistency. Option 4 is over-engineering for three static PDFs, though it may make sense later if prices change daily.

---

## Scenario 5: Choosing the surface (Products / Capability)

*An operations analyst needs to (a) compare 30 supplier contracts and extract renewal dates, notice periods and price-escalation clauses into a spreadsheet, every one of them, and (b) repeat this every quarter as new contracts arrive.*

**Best approach?**
1. Upload all 30 into a Project and ask "list every contract's renewal date".
2. Use Research mode.
3. An agentic task over a connected folder that processes each contract into a spreadsheet, captured as a reusable Skill and run quarterly as a scheduled task, with spot checks.
4. Paste contracts into chat one at a time and copy the answers into Excel manually.

**Answer: 3.** **Exhaustive, repeatable, multi-file processing** is agentic work ([Cowork](lesson:apps-cowork-chrome-computer)). Option 1 may silently miss contracts if knowledge triggers RAG, which retrieves top matches rather than everything. Option 2 is for web and connector research, not internal file extraction. Option 4 works but wastes effort and invites copy errors. Note that "with spot checks" stays in the correct answer: automation doesn't remove verification.

---

## Scenario 6: Model choice (Capability)

*A support team lead wants to auto-draft short replies to thousands of routine "where is my order" emails each week, with agents approving before sending. Another colleague needs help analysing a complex, ambiguous regulatory change across 200 pages.*

**Sensible model choices?**
1. Opus for both, for maximum quality.
2. Haiku (or Sonnet) for the high-volume routine drafts. Opus for the complex regulatory analysis.
3. Haiku for both, to save usage.
4. The regulatory analysis doesn't need a model choice. Use incognito.

**Answer: 2.** **Match model to task**: speed and cost for simple, high-volume work, deeper reasoning for complex, ambiguous analysis ([Model family](lesson:llm-claude-models)). Option 1 wastes capacity on easy work. Option 3 under-powers the hard task. Option 4 confuses privacy features with capability.

---

## Scenario 7: The HR spreadsheet (Responsible use)

*A team lead wants Claude to analyse an export of employee performance ratings, salaries and sick-leave days to suggest who should be put on improvement plans. The company has Claude Enterprise. Its AI policy says decisions affecting employment require HR review and that health data needs prior approval from the privacy office.*

**Best course of action?**
1. Remove names and proceed, since the company uses Enterprise.
2. Use incognito so the data isn't stored.
3. Stop and consult HR and the privacy office before using the data. If approved, minimise it (drop the sick-leave/health fields unless approved) and keep decisions with HR.
4. Use a personal Pro account to keep it off the company system.

**Answer: 3.** This is **Diligence**: sensitive data (health), consequential decisions (employment) and an explicit policy that requires approval first. Option 1 is the classic false anonymisation, since salary plus team plus rating can re-identify people, and it ignores the approval requirement. Option 2 is a policy shortcut, because incognito chats are still retained and visible to compliance. Option 4 makes it worse by moving company data to consumer terms ([Admin & privacy](lesson:apps-admin-privacy)).

---

## Scenario 8: The helpful browser agent (Responsible use)

*An executive assistant uses Claude in Chrome to compile travel options from several booking sites. Midway, Claude proposes opening the assistant's webmail and sending the executive's passport scan to an address mentioned on one of the booking pages "to complete pre-registration".*

**What should the assistant do?**
1. Approve. Pre-registration speeds up booking.
2. Decline, stop the task, and treat it as possible prompt injection from page content. Review site permissions and report it if the organisation has a process.
3. Switch to Skip mode so Claude can finish without interruptions.
4. Ask Claude whether the request is legitimate.

**Answer: 2.** **Indirect prompt injection**: instructions embedded in web content are trying to hijack the agent into exfiltrating sensitive data ([Cowork, Chrome and computer use](lesson:apps-cowork-chrome-computer)). Option 1 is the attacker's goal. Option 3 removes the safeguard that caught it. Option 4 asks the possibly compromised agent to judge itself.

---

## Scenario 9: Designing the workflow (Workflows)

*A legal team wants Claude to help produce first drafts of standard NDAs from intake forms. They ask how to integrate it.*

**Which workflow is most appropriate?**
1. Intake form → Claude drafts the NDA from an approved template Skill → lawyer reviews and edits → approved NDA is stored in the contract management system → signature.
2. Intake form → Claude drafts and emails the NDA directly to the counterparty to save time.
3. Lawyers keep drafting manually, because AI can't be trusted with legal documents.
4. Claude drafts the NDA, and the chat history serves as the official record.

**Answer: 1.** It has the full pattern: **input → AI draft from a controlled template → accountable human review → system of record → action**. Option 2 removes the human from a consequential, external step. Option 3 throws away legitimate value (augmentation fits well here). Option 4 treats chat history as the record, which fails retention, search and governance needs ([AI Fluency](lesson:ai-fluency)).

---

## Scenario 10: The degraded Project (Troubleshooting / Configuration)

*A Project that produced excellent weekly reports for months now gives longer, vaguer reports that miss the "risks" section. Since then, two colleagues have added 25 loosely related files, and someone edited the instructions to "be comprehensive".*

**Best diagnostic approach?**
1. Switch to a more capable model.
2. Review recent configuration changes. Revert the instruction edit or make it specific, remove the irrelevant files, then compare output on the same input, one change at a time.
3. Start a new Project from scratch and re-upload everything.
4. Ask Claude why the reports got worse and apply its suggestions to every setting at once.

**Answer: 2.** **Configuration degradation plus one-variable-at-a-time diagnosis** ([Choosing the right surface](lesson:apps-product-selection)). The clues point to a vague instruction ("be comprehensive" encourages length) and knowledge noise (irrelevant files dilute retrieval). Option 1 is the bigger hammer. Option 3 re-imports the same noise. Option 4 changes everything at once, so you never learn what fixed it.

---

## Pattern summary

| Scenario | Principle tested | Distractor families present |
|---|---|---|
| 1 Vague request | Description: supply audience, format, examples | Bigger hammer, brute force |
| 2 Confident statistic | Verify at primary source | Self-verification, cosmetic |
| 3 Date → promise | Fidelity to source; preserve conditions | Cosmetic, misdiagnosis |
| 4 Inconsistent answers | Shared Project, one source of truth | Memory misuse, over-engineering |
| 5 30 contracts quarterly | Exhaustive multi-file → agentic task + Skill + schedule | RAG blind spot, manual toil |
| 6 Model choice | Match model to task complexity and volume | Bigger hammer, under-power |
| 7 HR data | Policy first, minimise, human decisions | Policy shortcuts, false anonymisation |
| 8 Browser agent | Prompt injection; decline unrequested actions | Self-verification, removing safeguards |
| 9 NDA workflow | Human review gate + system of record | Full automation, refusal, chat-as-record |
| 10 Degraded Project | Config lifecycle; one change at a time | Bigger hammer, change-everything |

:::exam
When stuck between two plausible answers, ask: **which one would I defend to the person accountable if it went wrong?** That's usually the option that verifies, keeps the human in the loop for consequential steps, and follows policy, even if it's slower.
:::

:::lab Build your own drill
Take a real task from your week. Write it as a four-option CCAO-F item: one correct answer and three distractors from different families in the table above. Explain each option in one sentence. Writing distractors is the fastest way to internalise what the exam punishes.
:::

:::key
- Read the decision first, underline constraints, **name the principle**, then eliminate.
- Five distractor families: **bigger hammer, self-verification, cosmetic fix, over-engineering, policy shortcut**.
- Verification means the **primary source**, never Claude grading itself.
- Exhaustive multi-file and recurring work points to **agentic tasks + Skills + schedules**. Shared recurring context points to **Projects**.
- Sensitive data and consequential decisions: **policy and approvers first**, minimise data, humans decide.
- Unrequested agent actions after reading external content are **prompt injection**. Decline and stop.
:::

```quiz
[
  {"q": "A Claude-generated sales summary says a client 'agreed to expand the contract', but the call notes say the client 'will consider expansion next year'. What is the best response?", "options": ["Ask Claude to rewrite it in a more cautious tone", "Correct it to match the notes; check other claims", "Add a footnote saying the summary is AI-generated", "Regenerate the summary with a more capable model"], "answer": 1, "explain": "The output misstates the source, turning a possibility into a commitment. Fix it to match the source and check for similar drift. Tone changes and footnotes are cosmetic."},
  {"q": "Which option belongs to the 'policy shortcut' distractor family?", "options": ["Verify each figure against the source", "Ask the privacy office before using the data", "Use incognito so sensitive data isn't kept", "Keep final decisions with the HR team"], "answer": 2, "explain": "Incognito doesn't satisfy data-protection policy. Chats are still retained and visible to compliance. It trades governance for convenience."},
  {"q": "A team must extract the same fields from every one of 80 invoices each month. Which approach best fits?", "options": ["A Project with all invoices and one summary question", "An agentic task over the folder, saved as a Skill and scheduled", "Research mode pointed at the shared invoice folder", "A plain chat on the largest model at Max effort"], "answer": 1, "explain": "Exhaustive, recurring multi-file extraction is agentic work. A Skill captures the rules and a schedule makes it repeatable. Project RAG may miss files."},
  {"q": "During a Claude in Chrome task, Claude proposes an action you never requested after reading a supplier page. What principle applies?", "options": ["Approve it, since agents optimise for your goals", "Treat it as possible prompt injection and decline", "Switch to Skip mode to avoid further interruptions", "Ask Claude to explain why, then approve the action"], "answer": 1, "explain": "Unrequested actions after reading external content are a red flag for indirect prompt injection. Decline and stop. Asking the agent to justify itself isn't a safeguard."},
  {"q": "A Project's outputs degraded after several changes by different colleagues. What is the most effective diagnostic approach?", "options": ["Revert or fix one change at a time and compare", "Upgrade every user to the highest available plan", "Rebuild the Project and re-upload every file", "Apply all of Claude's suggested fixes together"], "answer": 0, "explain": "Isolating variables shows which change caused the degradation. Rebuilding re-imports the same problems, and changing everything at once hides the cause."}
]
```

```flashcards
[
  {"front": "Five CCAO-F distractor families", "back": "Bigger hammer, self-verification, cosmetic fix, over-engineering, policy shortcut."},
  {"front": "Scenario method (5 steps)", "back": "Read the decision → underline constraints → name the principle → eliminate distractor families → pick the earliest root-cause fix with accountability."},
  {"front": "Why 'remove names and proceed' is usually wrong", "back": "Other fields can re-identify people, and it skips required policy approval."},
  {"front": "Correct NDA-style workflow pattern", "back": "Input → AI draft from approved template → accountable human review → system of record → action."},
  {"front": "Signals of a possible hallucination", "back": "Over-precise numbers with vague sources, unlocatable quotes, unfamiliar names, citations that don't contain the claim."},
  {"front": "Tie-breaker question", "back": "Which option would I defend to the accountable person if it went wrong?"},
  {"front": "Why a Project may miss items in an exhaustive task", "back": "Large knowledge uses RAG, which retrieves top matches rather than every file."}
]
```
