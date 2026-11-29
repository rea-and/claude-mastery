---
id: prompt-reasoning-output
title: "Reasoning and output control"
minutes: 30
level: intermediate
certs: ["CCAO-F:prompting", "CCAO-F:troubleshooting", "CCDV-F:prompt-context", "CCAR-F:5.6", "CCAR-P:solution-design"]
summary: "Get good reasoning without old chain-of-thought hacks, control format, verbosity and length with instructions that current models honour, replace assistant prefill with supported alternatives, and cut hallucinations by allowing uncertainty, extracting quotes and requiring citations."
---

Two questions decide whether an output is usable: was the thinking behind it sound, and does it arrive in the shape, length and register you need? Both used to be solved with tricks: "think step by step", `<thinking>` tags in the output, prefilling the assistant turn with `{`. On current Claude models most of those tricks are obsolete, and some now cause errors or refusals. This lesson covers what to use instead, plus the prompting techniques that most reduce hallucination.

## Chain-of-thought vs native thinking

**Chain-of-thought (CoT) prompting** asked the model to write its reasoning in the visible output before answering. It worked because reasoning tokens give an autoregressive model more computation ([LLMs from first principles](lesson:llm-how-it-works)).

**Native thinking** does the same thing better. Current models are trained to reason in dedicated thinking blocks, and with adaptive thinking they decide when and how much to reason, controlled by effort ([thinking, effort and speed](lesson:llm-thinking-effort)). Consequences for prompting:

| Old pattern | On current models | Use instead |
|---|---|---|
| "Think step by step" | Redundant on thinking models; Anthropic's audit guidance lists it as a dated idiom | Adaptive thinking plus an appropriate effort level |
| "Write your reasoning in `<thinking>` tags, then answer in `<answer>`" | Some current models may **decline** prompts that ask them to write out their reasoning (`reasoning_extraction` refusal) | Read summarized thinking blocks (`display: "summarized"`) |
| A `reasoning` field in JSON output | Same refusal risk on Fable 5.x, Opus 5.5/5, Sonnet 5.5 | Ask for a short `justification` of the answer, not a reasoning trace |
| A hand-written 8-step reasoning procedure | Often worse than the model's own approach | General guidance: "think thoroughly about edge cases" |
| "Think harder" or "don't overthink" in prose | Weak effect from `medium` effort up on several models | Change effort |

What still works and helps:

- **General guidance about what to consider.** "Consider the failure modes for concurrent writers before proposing a design." Anthropic: a prompt such as "think thoroughly" often produces better reasoning than a hand-written step-by-step plan.
- **Guiding interleaved thinking in agents.** "After receiving tool results, carefully reflect on their quality and determine optimal next steps before proceeding."
- **Self-checks against explicit criteria.** "Before you finish, verify your answer against these test cases." Anthropic says this catches errors reliably for coding and math, with one documented exception: Opus 5 already self-verifies, and carried-over verification instructions cause over-verification there. Measure on your model.
- **Worked examples** that show problem, method and answer. These shape how the model reasons in its own thinking ([few-shot examples](lesson:prompt-examples)).

### When manual CoT is still the right tool

Manual CoT is a **fallback for when thinking is off**. Thinking can still be disabled on some models (for example Haiku 5.5 and Opus 5 at effort `high` or below, Opus 4.6–4.8, Sonnet 4.6, and older models). On those, if you need reasoning without enabling thinking, ask the model to think the problem through before answering and put the final answer in `<answer>` tags you can extract. On models that may decline written-reasoning requests, rely on thinking instead and use lower effort if cost matters.

:::exam Asking for reasoning in the output
Expect a scenario where a team migrates to a newer model and requests that previously asked for "your full reasoning in the response" now return `stop_reason: "refusal"`. The expected fix is to remove the instruction, set thinking display to summarized and read reasoning from thinking blocks, and ask for a brief explanation of the answer if users need one. Distractors include retrying on a fallback model (server-side fallback returns `reasoning_extraction` declines to you rather than retrying) and disabling thinking (not possible on Opus 5.5 or Fable).
:::

## Controlling format

Anthropic's four most effective levers for format, in order of how often you'll use them:

**1. Say what to do, not what not to do.**
"Your response should be composed of smoothly flowing prose paragraphs" beats "Do not use markdown."

**2. Use XML format indicators.**
"Write the analysis in `<analysis>` tags and the recommendation in `<recommendation>` tags." The output is easy to parse and the sections are clearly separated.

**3. Match your prompt style to the output style you want.**
The formatting of your prompt influences the formatting of the response. A prompt written as nested bullet points with bold headers tends to produce bullet points with bold headers. If you want prose, write the prompt in prose. Removing markdown from your prompt reduces markdown in the output.

**4. Give detailed guidance when it really matters.** Anthropic's sample for minimising markdown in long-form writing:

```text title="Formatting guidance (adapted from Anthropic's sample)"
<avoid_excessive_markdown_and_bullet_points>
When writing reports, documents, technical explanations, analyses, or any long-form
content, write in clear, flowing prose using complete paragraphs and sentences. Use
standard paragraph breaks for organization and reserve markdown primarily for inline
code, code blocks, and simple headings. Avoid bold and italics.

Use lists only for truly discrete items where a list is the best format, or when the
user explicitly asks for a list or ranking. Otherwise incorporate items naturally into
sentences.
</avoid_excessive_markdown_and_bullet_points>
```

Model-specific caveat: Claude Fable 5.1 already formats less than earlier models, so a block like this can suppress structure the content needs. Anthropic's audit guidance generally flags blanket anti-formatting rules ("never use bullets") on newer models. Prefer a rule that says *when* formatting is appropriate.

Other format controls worth knowing:

- **LaTeX.** Current models default to LaTeX for math. If your renderer can't show it, say so: "Format math in plain text using `/`, `*` and `^`; do not use LaTeX or MathJax notation."
- **Preambles.** To skip "Here is the summary you requested:", say "Respond directly without preamble." If an occasional preamble slips through, strip it in post-processing.
- **Code.** Name the language, file layout and whether you want a diff, a full file, or only the changed function.

## Controlling verbosity and length

Current models have a more concise, direct style than earlier generations. Anthropic describes them as more grounded, more conversational and less verbose, and they may skip summaries after tool calls. Models differ, though. Opus 5's default replies run longer, and changing effort doesn't reliably shorten them. Fable 5.1 writes fewer progress updates during agentic work. Control length explicitly:

| Goal | Instruction that works |
|---|---|
| Shorter answers | "Answer in two or three sentences unless the question needs more." / "Keep responses to the length the question needs." |
| A summary after agentic work | "After completing a task that involves tool use, provide a quick summary of the work you've done." |
| Longer, more complete deliverables | "This is the final report for the board. Cover every workstream in full; completeness matters more than brevity." |
| Scannable output | "Supervisors skim these. Lead with the decision; put supporting detail after." |

Prefer **qualitative, audience-based length guidance** over hard numeric caps. Anthropic's audit guidance notes that numeric word caps tuned for an older model's verbosity can starve reasoning on hard problems, and that the model can't count words precisely anyway (tokenization). Keep a hard limit only where it's real (an SMS character limit), and enforce it in code.

Effort is **not** a reliable length control on several current models (Fable 5.2 and Opus 5 barely change reply length with effort). Use the prompt for length and effort for depth.

## Avoiding prefill on current models

**Prefill** meant ending `messages` with a partial assistant turn (for example `{"role": "assistant", "content": "{"}`) so the model would continue from it. **Starting with the Claude 4.6 models, prefill on the last assistant turn is no longer supported. Requests that use it return a 400.** That covers Fable 5.x, Mythos, Opus 5.5/5/4.8/4.7/4.6, Sonnet 5.5/5/4.6 and Haiku 5.5. Assistant messages earlier in the conversation are unaffected. Only a **trailing** assistant turn counts as prefill.

Anthropic's migration table:

| What prefill was used for | Replacement |
|---|---|
| Forcing JSON or YAML, classification labels | **Structured outputs** (`output_config.format` with a JSON schema), or a tool with an enum field. Current models also follow a stated schema reliably. |
| Skipping preambles ("Here is…") | "Respond directly without preamble", XML output tags, or post-processing |
| Steering around bad refusals | Not needed; clear prompting in the user turn is enough on current models |
| Continuing an interrupted response | Move it to the user turn: "Your previous response was interrupted and ended with `[previous_response]`. Continue from where you left off." Or retry. |
| Re-injecting context or role reminders | Put reminders in the user turn, use tools to hydrate context, use compaction, or use mid-conversation system messages |

Prefill-era code usually has a whole stack around it: stop sequences, regex extraction, retry-on-parse-failure loops, "output ONLY valid JSON" instructions. When you move to structured outputs, remove the stack too.

### Getting JSON

For machine-consumed output, use **structured outputs**, which constrain the response to your JSON schema, or **strict tool use**. Both, together with the SDK `parse()` helpers, schema design (nullable fields, enums with an "other" option) and validation-retry loops, are covered in [structured outputs and JSON](lesson:api-structured-outputs). Prompting still matters inside a schema: field descriptions, examples of tricky values, and permission to return `null`.

:::pitfall Forced tool choice for JSON on the newest models
A common older pattern forced a specific tool (`tool_choice: {type: "tool"}`) just to get JSON. On Opus 5.5, Sonnet 5.5 and Fable 5.2/5.1, forced `tool_choice` (`any` or `tool`) returns a 400. Use structured outputs for extraction, or `auto` plus a prompt instruction naming the tool and `strict: true` on its schema. See [how tool use works](lesson:tools-fundamentals).
:::

## Reducing hallucinations

Hallucinations come from the training objective rewarding plausible text ([LLMs from first principles](lesson:llm-how-it-works)). Prompting can't change the objective, but it can change the incentives within a request. Anthropic's techniques, from basic to advanced:

### 1. Allow "I don't know"

Explicitly permitting uncertainty "can drastically reduce false information" in Anthropic's words. Give the model a sanctioned exit:

```text
As our M&A advisor, analyze this report on the potential acquisition of AcmeCo by
ExampleCorp.

<report>
{{REPORT}}
</report>

Focus on financial projections, integration risks, and regulatory hurdles. If you're
unsure about any aspect, or the report lacks the information needed, say "I don't have
enough information to confidently assess this" for that aspect.
```

### 2. Extract direct quotes first

For long documents (over about 20K tokens), have Claude extract word-for-word quotes, then base its analysis only on them ([structure](lesson:prompt-structure) covers placement):

```text
<policy>
{{POLICY}}
</policy>

1. Extract exact quotes from the policy most relevant to GDPR and CCPA compliance,
   numbered. If you can't find relevant quotes, state "No relevant quotes found."
2. Analyze compliance using only those quotes, referencing them by number.
```

### 3. Require citations and retract unsupported claims

Make every claim auditable, and have Claude check itself:

```text
Draft a press release for AcmeSecurity Pro using only information from these documents.
<documents>
{{DOCUMENTS}}
</documents>

After drafting, review each claim. For each, find a direct quote from the documents that
supports it. If you can't find a supporting quote, remove the claim and mark where it
was removed with empty [] brackets.
```

For citations your code can verify, the API's citations feature returns exact character, page or block locations for each cited span ([vision, PDFs and citations](lesson:api-vision-documents)).

### 4. Restrict to provided knowledge

"Answer only from the documents provided. Do not use general knowledge. If the documents don't answer the question, say so." Essential for policy bots, support over internal docs, and anything where outdated general knowledge is worse than no answer.

### 5. Investigate before answering (agents and code)

Anthropic's sample for agentic coding:

```text
<investigate_before_answering>
Never speculate about code you have not opened. If the user references a specific file,
read the file before answering. Investigate and read relevant files before answering
questions about the codebase. Give grounded answers based on what you have read.
</investigate_before_answering>
```

### 6. Advanced: inspect, sample, iterate

- **Inspect reasoning:** with thinking display set to summarized, review the reasoning when an answer looks wrong. It often reveals the faulty assumption.
- **Best-of-N consistency:** run the same prompt several times and compare. Inconsistencies flag likely hallucinations.
- **Iterative refinement:** feed outputs back with a request to verify or expand specific statements.

These reduce hallucinations; they don't eliminate them. Validate critical information, especially for high-stakes decisions ([capabilities and limitations](lesson:llm-capabilities-limits)).

```mermaid
flowchart LR
  A["Sources in context, documents first"] --> B["Permission to say 'not enough information'"]
  B --> C["Extract quotes or cite per claim"]
  C --> D["Answer only from cited material"]
  D --> E["Code verifies quotes exist verbatim"]
  E -->|"unsupported claim"| F["Retract or flag"]
  E -->|"all supported"| G["Deliver with citations"]
```

:::exam Provenance through synthesis
Architect scenarios (task 5.6) describe multi-source research where the final report states figures without attribution, or merges conflicting sources silently. The tested principle: preserve claim-to-source mappings (quote, source, date) through every summarisation step, and present conflicting figures with attribution rather than picking one arbitrarily. Prompt-level citation requirements are part of the answer. Structured outputs that carry the source metadata between agents are the rest ([reliability and provenance](lesson:agents-reliability)).
:::

:::key Key takeaways
- Native adaptive thinking replaces "think step by step". Control depth with effort. Asking current models to write out their reasoning can trigger `reasoning_extraction` refusals, so read summarized thinking instead and ask for a short justification if users need one.
- Manual CoT with `<answer>` tags is a fallback for models running with thinking off.
- Format: say what to do, use XML output tags, match your prompt's style to the desired output, and give detailed guidance only where needed. Prefer conditional formatting rules to blanket bans.
- Length: use qualitative, audience-based instructions. Effort isn't a reliable length control, and hard numeric caps belong in code.
- Prefill on the last assistant turn returns a 400 from Claude 4.6 on. Use structured outputs, direct instructions, user-turn continuations or mid-conversation system messages.
- Hallucination toolkit: allow "I don't know", extract quotes first, cite and retract unsupported claims, restrict to provided sources, investigate before answering, and check consistency across samples.
:::

```quiz
[
  {"q": "After migrating to Claude Opus 5.5, requests whose prompt says 'Show your complete reasoning in the response before the answer' sometimes return stop_reason 'refusal'. What is the best fix?", "options": ["Enable server-side fallback so those declines are retried elsewhere", "Remove the instruction and read summarized thinking blocks instead", "Disable thinking so the reasoning has to appear in the text instead", "Rephrase it as 'think step by step inside <thinking> tags'"], "answer": 1, "explain": "Pushing current models to reproduce their reasoning in the output can trigger reasoning_extraction declines, which fallback returns rather than retries. Thinking can't be disabled on Opus 5.5, and the tag variant is the same request. Use display summarized, and ask for a brief justification if needed."},
  {"q": "A team's code sends a final assistant message containing '{' to force JSON. On Claude Sonnet 5.5 the requests fail. What should replace it?", "options": ["Move the '{' into a stop sequence and parse whatever comes back", "Structured outputs with a JSON schema, dropping the prefill stack", "Force tool_choice to a dummy tool whose input schema matches the JSON", "Add 'Output ONLY valid JSON' in capitals to the end of the system prompt"], "answer": 1, "explain": "Trailing-assistant prefill returns a 400 on 4.6-and-later models. Structured outputs guarantee the shape. Forced tool_choice also returns a 400 on Sonnet 5.5, and stop-sequence parsing is part of the stack to delete."},
  {"q": "Your chat product's answers are full of bullet points and bold text, though you want prose. Your system prompt is written as nested bullets with bold headings. What should you try first?", "options": ["Add 'NEVER use bullet points or bold text' at the top in capitals", "Rewrite the prompt in prose and ask for flowing paragraphs", "Lower effort so the model spends fewer tokens on formatting", "Post-process every response to convert lists into sentences"], "answer": 1, "explain": "Prompt style influences output style, and positive instructions beat prohibitions. Effort doesn't control formatting, and post-processing treats the symptom."},
  {"q": "Which technique does Anthropic describe as able to drastically reduce false information?", "options": ["Setting temperature to 0 so the most likely token is always chosen", "Telling Claude it may say it lacks the information to answer", "Asking Claude to answer as quickly and briefly as possible", "Adding 'do not hallucinate' to the end of the system prompt"], "answer": 1, "explain": "Permission to admit uncertainty removes the pressure to guess. temperature is rejected on current API versions, and 'do not hallucinate' gives the model nothing concrete to act on."},
  {"q": "A press-release generator must contain only claims supported by the product briefs. Which prompt pattern best enforces this?", "options": ["Draft, then a pass that finds a quote per claim and removes unsupported claims", "Tell the model to stay accurate and conservative and to avoid any exaggeration", "Ask the model to rate its confidence in each claim from 1 to 10 and keep the 8s", "Raise effort to max so the model fact-checks its own claims while drafting"], "answer": 0, "explain": "Citation-plus-retraction makes every claim auditable against the source. Vague accuracy instructions and uncalibrated confidence scores don't enforce grounding."}
]
```

```flashcards
[
  {"front": "Prefill on current models", "back": "A trailing assistant turn returns a 400 from Claude 4.6 on. Earlier assistant turns in history are fine."},
  {"front": "Replacement for prefill used to force JSON", "back": "Structured outputs (output_config.format with a JSON schema) or a tool with an enum; remove the stop-sequence and retry stack."},
  {"front": "Replacement for prefill used to continue an interrupted reply", "back": "In the user turn: 'Your previous response was interrupted and ended with [text]. Continue from where you left off.' Or retry."},
  {"front": "reasoning_extraction risk", "back": "Prompts that push current models to write out their reasoning in the output may be declined. Read summarized thinking; ask for a short justification instead."},
  {"front": "When is manual chain-of-thought still useful?", "back": "As a fallback when thinking is off, with the final answer in <answer> tags for extraction."},
  {"front": "Four format levers (Anthropic)", "back": "Say what to do not what not to do; XML format indicators; match prompt style to output style; detailed guidance when needed."},
  {"front": "Is effort a reliable length control?", "back": "No. On several models (e.g. Fable 5.2, Opus 5) reply length barely changes. Use prompt instructions for length."},
  {"front": "Hallucination-reduction basics", "back": "Allow 'I don't know'; extract direct quotes first (long docs); cite each claim and retract unsupported ones; restrict to provided sources."},
  {"front": "Advanced hallucination checks", "back": "Inspect summarized thinking; best-of-N consistency comparison; iterative verification passes."}
]
```
