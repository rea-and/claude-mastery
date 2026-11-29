# Claude Mastery — Authoring Spec

You are writing lessons for a macOS learning app that teaches a professional software developer
everything needed to master Claude Code, the Claude apps, Claude platform architecture, and pass
all four Claude certifications. Today is 2026-11-29.

## Ground rules
1. **Exhaustive but zero repetition.** `content/syllabus.json` assigns every topic to exactly one
   lesson (`covers`). Cover YOUR topics in depth. When you need a topic owned by another lesson,
   give at most one sentence and link it: `[prompt caching](lesson:ctx-prompt-caching)`.
2. **Accuracy over memory.** Your training data may be stale. Verify against live docs before
   stating flags, parameters, field names, file paths, prices, or limits:
   - Claude Code docs: https://code.claude.com/docs/en/overview (and sibling pages; also `claude --help`, `claude <subcommand> --help` locally)
   - Platform/API docs: https://platform.claude.com/docs/en/home
   - Local API reference (current & authoritative, read relevant files): `/private/tmp/claude-501/bundled-skills/2.1.332/9009e280d86d397c6d2224ea22c6506c/claude-api/` (SKILL.md, `shared/*.md`, `python/`, `typescript/`)
   - MCP: https://modelcontextprotocol.io
   - Anthropic engineering blog (agents, context engineering, tool writing, multi-agent research, contextual retrieval).
   If you cannot verify something, say so in the text ("check current docs") rather than invent it.
3. **Teach, don't list.** Explain *why*, show *how*, give realistic code and config, show
   anti-patterns and their fix. Target reader: senior developer. Dense, no fluff, no marketing.
4. **Exam awareness.** Where a topic is examinable, add an `:::exam` callout naming what the exam
   tends to test and the typical distractor.

## File layout
Write each lesson to `content/<module-id>/<NN>-<lesson-id>.md` where NN is its 2-digit order in the
syllabus (01, 02, …). Use exactly the module ids and lesson ids from the syllabus.

## Lesson file format
```
---
id: cc-hooks
title: "Hooks: deterministic control"
minutes: 25
level: intermediate          # beginner | intermediate | advanced
certs: ["CCAR-F:1.5", "CCDV-F:security", "CCAR-P:governance"]
summary: "One sentence describing what the learner will be able to do."
---

Markdown body…
```
Cert tag format: `CERT:domain` where CERT ∈ CCAO-F, CCDV-F, CCAR-F, CCAR-P. For CCAR-F use the
task statement number (e.g. `CCAR-F:3.2`). For the others use these domain keys:
- CCAO-F: `fundamentals`, `prompting`, `products`, `workflows`, `evaluation`, `responsible-use`, `troubleshooting`
- CCDV-F: `apps-integration`, `model-selection`, `agents`, `prompt-context`, `tools-mcp`, `security`, `claude-code`, `evals`
- CCAR-P: `solution-design`, `models-context`, `integration`, `evaluation`, `governance`, `stakeholders`, `enablement`
Only tag what the lesson genuinely prepares for.

## Body structure (guideline)
- Opening paragraph: why this matters (2–4 sentences).
- `##` sections with deep content. Use `###` sparingly.
- At least one diagram (mermaid) where a flow/architecture exists.
- Code: realistic, runnable-looking, current API shapes. Python and/or TypeScript; shell for CLI.
- `:::key` Key takeaways near the end (4–7 bullets).
- One ```quiz block (3–6 questions) at the end.
- One ```flashcards block (4–10 cards) at the end.
- Length: 1,500–3,500 words per lesson depending on topic weight. Long reference lessons are fine.

## Custom blocks (exact syntax — the build parses these)
Callouts (type ∈ note, tip, warning, exam, lab, key, pitfall). Optional title after the type:
```
:::tip Use plan mode for multi-file changes
Body markdown here. Lists, code, links all allowed.
:::
```
Code block with filename label:
````
```python title="agent.py"
...
```
````
Diagrams:
````
```mermaid
flowchart LR
  A[User] --> B{Claude}
```
````
Keep mermaid syntax simple and valid (flowchart / sequenceDiagram / stateDiagram-v2). Quote labels
that contain parentheses, slashes, or colons: `A["POST /v1/messages"]`.

Quiz — a JSON array; `answer` is the 0-based index of the correct option; exactly 4 options:
````
```quiz
[
  {"q": "Question text?", "options": ["A", "B", "C", "D"], "answer": 2,
   "explain": "Why C is right and why the tempting distractor is wrong."}
]
```
````
Flashcards — a JSON array:
````
```flashcards
[
  {"front": "Exit code that blocks a PreToolUse hook", "back": "2 — stderr is fed back to Claude"}
]
```
````
**The JSON must be strictly valid** (double quotes, no trailing commas, escape inner quotes as \",
no raw newlines inside strings). Inline markdown like `code` is allowed inside strings.

Cross-lesson links: `[text](lesson:<lesson-id>)`. External links: normal markdown.

## Practice exam banks (cert-prep authors only)
`content/exams/<CERT>.json`:
```
{
  "cert": "CCAR-F",
  "title": "Claude Certified Architect — Foundations",
  "minutes": 120,
  "scenarios": [{"id": "s1", "title": "...", "description": "..."}],
  "questions": [
    {"id": "ccarf-001", "domain": "1.1", "scenario": "s1", "q": "...",
     "options": ["...", "...", "...", "..."], "answer": 1, "explain": "..."}
  ]
}
```
`scenario` optional. Questions must be original (do not copy published questions), scenario-based,
one correct answer, plausible distractors, explanation teaching the principle.

## Before you finish
Validate your JSON blocks: run `node core/tools/validate.mjs <your files...>` from the project root.
Fix every error it reports.
