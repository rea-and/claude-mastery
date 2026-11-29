---
id: llm-thinking-effort
title: "Thinking, effort and speed — the concepts"
minutes: 25
level: intermediate
certs: ["CCAO-F:fundamentals", "CCDV-F:model-selection", "CCAR-P:models-context"]
summary: "Explain what adaptive thinking is, what the effort dial trades, how thinking display and fast mode differ from effort, and decide when more thinking helps a task and when it only adds cost and latency."
---

Current Claude models have three separate dials that people constantly mix up. **Thinking** is whether the model reasons in tokens before it answers. **Effort** is how much work it puts into the whole response, thinking included. **Speed** (fast mode) is how quickly the same tokens are generated. Each trades different things: quality, cost, latency. Getting them right is often worth more than switching models. This lesson covers the concepts. The request parameters, per-model validation rules and code are in [adaptive thinking, effort and task budgets (API)](lesson:api-thinking-effort).

## Three dials, three different things

```mermaid
flowchart LR
  subgraph Q["What the model does"]
    T["Thinking: reason in tokens before and between actions"]
    E["Effort: how much work goes into the whole response"]
  end
  subgraph V["What you see and pay"]
    D["Display: summarized, omitted, or progress updates"]
    S["Speed: standard or fast mode"]
  end
  E --> T
  T --> D
  S -.->|"same tokens, faster, premium price"| T
```

| Dial | Controls | Trades | Does not change |
|---|---|---|---|
| Thinking mode | Whether the model can think (adaptive, or off on some models) | Quality on hard problems vs latency and tokens | Knowledge |
| Effort (`low` → `max`) | How much work goes into the response: thinking depth and frequency, number of tool calls, verbosity of explanations | Thoroughness vs tokens, cost and latency | The model's capability ceiling |
| Thinking display | Whether you receive a summary of the reasoning | Visibility | What the model thinks or what it costs |
| Speed (fast mode) | Output tokens per second | Latency vs price | Quality or token count |

## What thinking is

**Thinking** is text the model generates *before* (and, in agent loops, *between*) its visible actions. It comes back as `thinking` content blocks separate from the final `text`. Mechanically it is the "explicit reasoning in tokens" idea from [LLMs from first principles](lesson:llm-how-it-works): writing intermediate steps gives the model more computation and lets it explore, check and backtrack before committing to an answer. The difference from old-style "think step by step" prompting is that Claude is **trained with reinforcement learning** to use this space well.

The concept has evolved in three stages:

1. **Extended thinking (manual):** you switched thinking on and set a fixed `budget_tokens`. It still exists on older models such as Haiku 4.5, is deprecated on Opus 4.6 and Sonnet 4.6, and **returns a 400 on Claude 4.7 and later**.
2. **Adaptive thinking (Claude 4.6 and later):** the model decides *whether* and *how much* to think on each request, based on query complexity and the effort setting. On easy queries it may answer directly. Adaptive mode also enables **interleaved thinking**: reasoning between tool calls, so the model can reflect on a tool result before choosing the next action. Anthropic reports that adaptive thinking reliably outperforms the older fixed-budget mode in internal evaluations.
3. **Always-on thinking:** on Claude Fable 5.2 (and 5.1, 5), the Mythos counterparts, and **Claude Opus 5.5**, thinking can't be turned off. Adaptive is the only mode, and effort is the only control.

How the current models behave when you don't say anything about thinking:

| Model | Thinking when unspecified | Can it be turned off? |
|---|---|---|
| Fable 5.2 / Mythos 5.2 | Always on (thinks before almost every reply at `high` and above) | No |
| Opus 5.5 | Always on | No (lower the effort instead) |
| Sonnet 5.5 | On (adaptive) | Not with "disabled"; a `between_tools` mode turns off up-front thinking at effort `high` or below |
| Haiku 5.5, Opus 5 | On (adaptive) | Yes, only at effort `high` or below |
| Opus 4.6–4.8, Sonnet 4.6 | **Off** unless you request adaptive | Yes |

The exact rules about which combinations return a 400 are in [the API lesson](lesson:api-thinking-effort). Conceptually: **on the newest models, thinking is part of how the model works, and effort is how you control it.**

:::note Thinking counts as output
Thinking tokens are billed as output tokens and count toward `max_tokens`, even when you don't see their content. A `max_tokens` value sized for a no-thinking model can cut off a thinking model's answer. On Opus 5.5 and Sonnet 5.5, Anthropic's testing found that 128,000 (the model maximum, with streaming) works well for long agentic coding turns.
:::

## Thinking display modes

What you *receive* is separate from what the model *does*:

- **`omitted`**: the default on current models (Fable, Mythos, Opus 5.5/5/4.8/4.7, Sonnet 5.5/5, Haiku 5.5). Thinking blocks arrive with empty text. In a streaming UI this looks like a pause before output starts.
- **`summarized`**: you receive a readable summary of the reasoning. Useful for debugging, for showing users that work is happening, and for reviewing faulty logic. This was the default on Opus 4.6 and Sonnet 4.6, so code written for them changes behavior silently on newer models.
- **`updates`** (beta, on Fable 5.x, Opus 5.5 and Sonnet 5.5): reasoning stays hidden, but the model's short **progress notes between tool calls** come back as summaries. On Opus 5.5 those notes arrive as thinking blocks, not text, so a client that renders only `text` blocks looks silent during a long agent turn.

Two rules apply on every model:

1. **The raw chain of thought is never exposed.** You get a summary or nothing.
2. **Display doesn't change cost.** Thinking happens and is billed the same under every display setting.

:::exam Display is not a cost control
Expect a distractor that suggests setting thinking display to "omitted" to save tokens. It saves nothing. Thinking is generated and billed regardless. To reduce thinking cost you lower **effort**. Display only controls visibility.
:::

## The effort dial

**Effort** tells Claude how much work to put into a response. The levels:

| Level | Anthropic's description | Typical use |
|---|---|---|
| `low` | Most efficient; significant token savings with some capability reduction | Simple tasks, chat, sub-agents, high-volume routes |
| `medium` | Balanced, with moderate token savings | Agentic tasks balancing speed, cost and performance. **Default on Opus 5.5 and Haiku 5.5** |
| `high` | Spends as many tokens as the task needs for excellent results | Complex reasoning, difficult coding, agentic tasks. **Default on Fable 5.2, Sonnet 5.5 and most other models** |
| `xhigh` | Extended capability for long-horizon work | Long-running agentic and coding work (over 30 minutes) with budgets in the millions of tokens |
| `max` | Absolute maximum capability with no constraint on token spend | The deepest reasoning; measuring a model's ceiling |

What effort actually changes:

- **It affects all output tokens**, not only thinking: response text, tool calls and their arguments, and thinking. So it works with or without thinking.
- **Low effort** tends to combine operations into fewer tool calls, act without a preamble, and confirm tersely. It may skip thinking entirely on simple problems.
- **High effort** makes more tool calls, explains its plan, writes detailed summaries, and thinks more often and at greater length.
- **It is a behavioral signal, not a hard budget.** At low effort Claude still thinks on hard problems, just less than it would at high. For a hard ceiling you use `max_tokens`. For an advisory budget across an agent loop there are task budgets (see [the API lesson](lesson:api-thinking-effort)).
- **Effort names aren't comparable across models.** Anthropic's testing found Opus 5.5 at `medium` matches or exceeds Opus 5 at `high` on coding and knowledge-work evals, and Sonnet 5.5's levels were recalibrated against Sonnet 5. Never carry an effort setting over in a migration. Run a fresh sweep.
- **Effort barely changes visible reply length on some models** (Fable 5.2, Opus 5). Control length in the prompt (see [reasoning and output control](lesson:prompt-reasoning-output)).

### Per-model starting points (Anthropic's recommendations)

- **Fable 5.2:** start at `high`. Most of the gain is already there, and above it gains are uneven. Use `xhigh` only where a gain is measured, and `max` for ceiling measurement or rare tasks where time and tokens don't matter.
- **Opus 5.5:** start at `medium` (the default), set it explicitly, and sweep against your evals. Reserve `xhigh`/`max` for measured gains.
- **Sonnet 5.5:** `high` by default. For agentic coding and multistep tool use, start at `medium` for well-specified tasks. For chat, start at `medium` or `low`.
- **Haiku 5.5:** start at `medium`. Use `low` for chat and simple high-volume work. Note that in long agent prompts, `low` makes the model more likely to skip a search, stop early or skip a check.

```mermaid
flowchart TB
  A["New workload"] --> B["Set effort explicitly at the model's recommended start"]
  B --> C["Run eval set at two or three effort levels"]
  C --> D{"Quality plateau reached?"}
  D -- "Plateau below the start level" --> E["Step down: lower cost and latency"]
  D -- "Still improving above it" --> F["Step up where the gain is measured"]
  E --> G["Tune per route, not globally"]
  F --> G
```

:::tip Effort beats prose for steering thinking
Old prompts often contain lines like "think hard", "don't overthink" or "answer without deliberating". On current models effort is the reliable control. Anthropic found that on Fable 5.2 at `medium` and above, an instruction to answer without deliberating didn't stop the model from thinking, and on Sonnet 5.5 a request to think less has almost no effect from `medium` up. To get less thinking, **lower effort first**. Prompt-level steering is a secondary tool, measured case by case.
:::

## Fast mode (speed)

**Fast mode** runs the **same model** at up to **2.5x higher output tokens per second**, at premium pricing. Quality and token counts don't change. You pay more per token to get the tokens sooner.

- **Available on:** Claude Opus 5.5 ($8/$40 per MTok, 2x standard), Claude Fable 5.2 and Mythos 5.2 ($16/$80). It is a research preview on Opus 5 ($10/$50, access required) and deprecated on Opus 4.8, where it is removed on 30 November 2026. Platform availability varies by model (Claude API first; some models also on Google Cloud and Foundry). Check the fast mode docs.
- **Not available** with the Batch API or Priority Tier. Fast mode has its own rate limit.
- **Switching speed invalidates the prompt cache**, so pick a speed per workload or session rather than toggling per request.
- In Claude Code, fast mode is a toggle (see [models, effort, fast mode and permission modes](lesson:cc-models-modes)).

When it is worth it: interactive work where a human is waiting on long outputs (pair programming, live agent sessions, demos), and latency-critical paths where the 2x price is cheaper than the human's time. When it isn't: background jobs, batch work, anything where nobody is waiting.

:::pitfall Confusing fast mode with low effort
Low effort makes the model **do less**: fewer thinking tokens, fewer tool calls, terser output. It costs less and can lose quality. Fast mode makes the model **generate faster**: same work, same quality, higher price. If a task is slow because the model over-thinks a simple problem, lower the effort. If it's slow because it is legitimately long and a person is waiting, consider fast mode. You can combine them.
:::

## When more thinking helps, and when it hurts

**Thinking helps when the problem needs computation the model can't do in one pass:**

- Multi-step logic, math, proofs, constraint satisfaction
- Coding beyond the trivial: debugging, design, refactors, test failures
- Planning and agentic work, including reflecting on tool results before the next action (interleaved thinking)
- Analysis that weighs evidence across many documents
- Self-verification: checking an answer against criteria before giving it

**Thinking hurts, or just costs, when:**

- **The task is retrieval or recall.** "What's the capital of France?" or "Extract the invoice number" gain nothing from deliberation.
- **The task is high-volume classification or routing**, where latency and cost per call dominate and accuracy plateaus at low effort.
- **Latency is the product.** In chat, long up-front thinking delays the first visible token. Anthropic found that removing "think carefully before answering" lines from a chat system prompt on Opus 5.5 made replies start sooner with no clear quality loss.
- **The model re-litigates settled answers.** In multi-turn chat, Opus 5.5 sometimes re-examines earlier answers when thinking about a short follow-up. A system prompt line saying earlier answers are settled can reduce that, at the cost of fewer self-corrections.
- **Overthinking structured or simple tasks at `max`.** Anthropic notes that `max` can cause overthinking on structured-output or less intelligence-sensitive tasks and adds significant cost for small gains on most workloads.
- **The real problem is missing knowledge.** Thinking can't produce facts that aren't in the model or the context.

:::exam Choosing the right lever
Scenario: "Responses from our internal Q&A bot are slow and expensive; answers are short factual lookups from provided docs." The right move is lower effort (and perhaps a smaller model), not fast mode (which costs more) and not "omit thinking display" (which saves nothing). Contrast: "Our agent produces shallow fixes for complex multi-file bugs" points to higher effort, a strong model and verification, not shorter prompts.
:::

## Reasoning visibility and its limits

Two conceptual points round this out:

- **Don't ask the model to reproduce its reasoning in the answer.** On current models (Fable 5.x, Opus 5.5/5, Sonnet 5.5) prompts that push the model to write out its internal reasoning in the response may be declined with a `reasoning_extraction` refusal. If you need to see the reasoning, read summarized thinking blocks. If users need justification, ask for a short explanation of the answer. The prompting side is in [reasoning and output control](lesson:prompt-reasoning-output).
- **Thinking summaries are a debugging aid, not proof.** They help you see *why* a wrong answer happened (a misread requirement, a bad assumption). Verification still comes from tests, citations and evals.

:::key Key takeaways
- Thinking, effort, display and speed are separate dials: whether the model reasons, how much work it does, what you see, and how fast tokens arrive.
- Adaptive thinking (Claude 4.6+) lets the model decide when and how much to think. On Fable 5.2 and Opus 5.5 it is always on, and effort is the only control. Manual `budget_tokens` returns a 400 on Claude 4.7 and later.
- Effort (`low`, `medium`, `high`, `xhigh`, `max`) affects all output tokens, including tool calls. It is a behavioral signal, not a hard budget. Defaults are `medium` on Opus 5.5 and Haiku 5.5 and `high` elsewhere. Sweep it per model and per route.
- Display (`omitted` by default, `summarized`, `updates`) changes visibility only. Thinking is billed the same and the raw chain of thought is never returned.
- Fast mode gives the same model and quality at up to 2.5x output speed for a premium price ($8/$40 on Opus 5.5). It is not available in batch, and switching speed invalidates the cache.
- More thinking helps multi-step logic, coding and agentic reflection. It wastes money on lookups, classification and latency-sensitive chat, and it never supplies missing knowledge.
:::

```quiz
[
  {"q": "A developer sets thinking display to 'omitted' on Claude Opus 5.5 to cut costs. What is the effect on the bill?",
   "options": ["Thinking tokens stop being billed because none are returned", "Thinking tokens are billed at the input rate instead of output", "No change; it only affects what you receive", "The request fails because Opus 5.5 requires 'summarized'"],
   "answer": 2,
   "explain": "Display controls what you receive, not what the model does. 'omitted' is already the default on Opus 5.5. To reduce thinking spend, lower effort."},
  {"q": "An internal FAQ assistant on Claude Opus 5.5 answers short factual questions from documents in context, but replies start slowly. Which change is most appropriate first?",
   "options": ["Enable fast mode so the same work is generated at a higher speed", "Lower effort to low, then check quality on the eval set", "Set thinking to disabled so the model answers without deliberating", "Raise max_tokens so it is never cut off"],
   "answer": 1,
   "explain": "The model is doing more work than the task needs, and effort is the reliable lever. Thinking can't be disabled on Opus 5.5. Fast mode would double the price without removing unnecessary work."},
  {"q": "Which statement about effort is correct?",
   "options": ["It only changes thinking, never text or tool calls", "It is a strict ceiling on the number of tokens in a response", "It affects all output, including the number of tool calls", "A given level yields the same thinking on every model generation"],
   "answer": 2,
   "explain": "Effort is a behavioral signal across every output token: lower effort tends toward fewer, consolidated tool calls and terser text. It isn't a hard budget (max_tokens is), and level names don't map to the same thinking across models."},
  {"q": "What does fast mode change?",
   "options": ["It swaps in a smaller distilled model to answer faster", "It cuts thinking depth so the first token arrives sooner", "It generates the same model's output faster, at a premium", "It queues the request for cheaper batch processing"],
   "answer": 2,
   "explain": "Fast mode is the same model and quality at up to 2.5x the output speed, for a higher price. It isn't available with the Batch API."},
  {"q": "A team migrating from Opus 5 to Opus 5.5 keeps effort at 'high' because that was their tuned setting. What is the main risk?",
   "options": ["Opus 5.5 rejects effort 'high' with a 400 when thinking is adaptive", "Turns may run longer and cost more than the task needs", "Effort 'high' silently turns adaptive thinking off on Opus 5.5", "None; effort levels mean the same on every model"],
   "answer": 1,
   "explain": "Anthropic says Opus 5.5 at medium matches or exceeds Opus 5 at high, and that a carried-over effort value leads to longer turns and more output tokens. Run a fresh effort sweep."}
]
```

```flashcards
[
  {"front": "Adaptive thinking", "back": "Claude 4.6+ mode where the model decides whether and how much to think per request, steered by effort and query complexity. It also enables interleaved thinking between tool calls."},
  {"front": "Models where thinking can't be turned off", "back": "Fable 5.2/5.1/5, the Mythos counterparts, and Claude Opus 5.5. Effort is the only control."},
  {"front": "Effort levels", "back": "low, medium, high, xhigh, max. Default medium on Opus 5.5 and Haiku 5.5; high on most other models."},
  {"front": "What does effort affect?", "back": "All output tokens: thinking, response text, and tool calls (count and verbosity). It is a behavioral signal, not a hard budget."},
  {"front": "Thinking display modes", "back": "omitted (default on current models, empty thinking text), summarized (readable summary), updates (beta: progress notes between tool calls)."},
  {"front": "Is the raw chain of thought ever returned?", "back": "No. You get a summary or nothing. Billing is the same under every display mode."},
  {"front": "Fast mode on Claude Opus 5.5", "back": "Same model, up to 2.5x output tokens per second, $8/$40 per MTok (2x standard). Not available with Batch. Switching speed invalidates the cache."},
  {"front": "Best way to reduce thinking on Fable 5.2 or Sonnet 5.5", "back": "Lower effort. Prose like 'don't overthink' has little effect from medium effort up."},
  {"front": "Do thinking tokens count toward max_tokens?", "back": "Yes, even when their content isn't returned. Leave room for them."}
]
```
