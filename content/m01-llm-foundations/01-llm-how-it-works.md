---
id: llm-how-it-works
title: "LLMs from first principles"
minutes: 30
level: beginner
certs: ["CCAO-F:fundamentals", "CCDV-F:model-selection", "CCDV-F:prompt-context", "CCAR-P:models-context"]
summary: "Explain how a large language model turns tokens into text, why it hallucinates and varies between runs, and what 'reasoning' and 'knowledge cutoff' actually mean, so you can predict Claude's behavior instead of being surprised by it."
---

Every odd behavior you will see from Claude has a mechanical cause. It invents a function that does not exist, it gives two different answers to the same question, it can't count the letters in a word, it doesn't know about last month's release. All of these follow from what a language model is: a function that predicts the next token. If you hold that model in your head, the rest of this course (prompting, context engineering, caching, agents, evals) stops looking like a bag of tricks. It becomes a set of ways to work with the mechanism instead of against it.

## The core loop: next-token prediction

A large language model (LLM) is a neural network, in Claude's case a transformer, trained to answer one question over and over: *given this sequence of tokens, what is the probability distribution over the next token?*

Generation is a loop around that one function:

```mermaid
flowchart LR
  A["Input tokens (system + messages)"] --> B["Transformer forward pass"]
  B --> C["Probability distribution over vocabulary"]
  C --> D["Select one token"]
  D --> E{"Stop? (end token, max_tokens, stop sequence)"}
  E -- no --> F["Append token to sequence"]
  F --> B
  E -- yes --> G["Return completed response"]
```

This is **autoregressive generation**. Each new token is conditioned on everything before it, *including the tokens the model itself just produced*. That has three consequences you will meet constantly:

1. **Early tokens steer later ones.** Once the model writes "Yes, the function `parse_config()` handles that", every later token is conditioned on that claim. A wrong early commitment tends to get defended, not corrected. This is why prompts that ask for evidence *before* conclusions work better (see [reasoning and output control](lesson:prompt-reasoning-output)).
2. **There is no separate "plan" unless one is written down as tokens.** The model has no scratchpad outside the token stream. Thinking blocks (covered in [thinking and effort](lesson:llm-thinking-effort)) are tokens the model writes before its answer. That is exactly why they help.
3. **Output costs more than input.** Input tokens can be processed in parallel in one forward pass. Output tokens have to be generated one at a time, each needing its own pass. That asymmetry is why output tokens cost about five times as much as input tokens on every current Claude model (for example $4 vs $20 per million on Claude Opus 5.5) and why output length dominates latency.

:::note What "predicting the next token" does not mean
"Just autocomplete" undersells it. To predict the next token of a proof, a code review or a legal argument well, a model has to build internal representations of syntax, facts, intentions and logical structure. Interpretability research at Anthropic has found internal features for concepts and evidence of multi-step planning, such as choosing a rhyme word before writing the line that leads to it. The objective is simple. What the model learns in order to meet it is not.
:::

## Tokens and tokenizers

Models don't see characters or words. They see **tokens**: integer IDs from a fixed vocabulary, produced by a **tokenizer** that splits text into frequently occurring chunks (a byte-pair-encoding style algorithm). Common English words are often one token. Rare words, identifiers, non-English scripts, numbers and whitespace-heavy code break into several.

```text
"Tokenization is fun"        -> ["Token", "ization", " is", " fun"]          (illustrative)
"getUserByIdOrThrow"         -> ["get", "User", "By", "Id", "Or", "Throw"]    (illustrative)
"2026-11-29"                 -> ["202", "6", "-", "11", "-", "29"]            (illustrative)
```

These splits are illustrative only. Real boundaries depend on the specific tokenizer, which is not published as a standalone library.

Why it matters in practice:

- **Billing, limits and context are all in tokens.** Prices are per million tokens (MTok). The context window, `max_tokens` and rate limits (ITPM/OTPM) are all token counts.
- **Character-level tasks are hard.** "How many r's are in strawberry?" asks about characters the model never directly sees. It sees maybe two or three tokens. Reversing strings, counting letters and exact character offsets are unreliable for the same reason. Use code for those (see [capabilities and limitations](lesson:llm-capabilities-limits)).
- **Arithmetic on long numbers is fragile** because numbers fragment into tokens that don't line up with place value.

### Why token counts differ across model generations

The tokenizer is part of the model. When Anthropic changes it, the *same text* produces a *different number of tokens*. Claude Opus 4.7 introduced a newer tokenizer, now used by Claude 4.7 and later models (Opus 4.8, the Opus 5 line, Sonnet 5 and 5.5, Haiku 5.5, Fable and Mythos). Anthropic's pricing documentation says it produces **about 30% more tokens for the same text** than the tokenizer used by Sonnet 4.6 and earlier, and the exact increase depends on the content. The models overview puts it this way: 1M tokens is roughly 555k words on the current tokenizer, compared with about 750k words on earlier models.

Consequences for an engineer:

- **A per-token price comparison across generations is misleading.** A model with a lower per-token price can cost the same or more per request if it uses more tokens for your text.
- **Prompts that fit before may not fit after a migration.** A 180k-token prompt measured on an old model can exceed 200k on a new one. (Current models have 1M-token windows, so this mainly bites on `max_tokens` budgets, cache minimums and cost forecasts.)
- **Always measure with the target model.** Use the token counting endpoint with the exact model ID rather than estimating from characters or using a third-party tokenizer. The mechanics are in [Models API, token counting and pricing math](lesson:api-models-tokens).

```python title="count_tokens.py"
import anthropic

client = anthropic.Anthropic()
text = open("system_prompt.md").read()

for model in ["claude-sonnet-4-6", "claude-opus-5-5"]:
    n = client.messages.count_tokens(
        model=model,
        system=text,
        messages=[{"role": "user", "content": "hi"}],
    ).input_tokens
    print(f"{model}: {n} input tokens")
# Expect the Opus 5.5 count to be noticeably higher: newer tokenizer, same text.
```

:::exam Token counts are model-specific
Exams like to test that token counts (and so cost and context usage) change when you change models, and that you should re-baseline with `count_tokens` on the new model. The usual distractor is "use a generic tokenizer library to estimate" or "token counts are identical because the text is identical".
:::

## The context window

The **context window** is the maximum number of tokens the model can attend to in one request: system prompt, tool definitions, the whole message history, documents, images *and* the output it generates. Every current Claude model (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5) has a **1M-token** window and up to **128K output tokens** per synchronous request. Older models such as Haiku 4.5 have 200K. Current values per model are in [the Claude model family](lesson:llm-claude-models).

Three facts that people get wrong:

1. **The model has no memory between requests.** The Messages API is stateless. "Memory" in a chat app is the application resending prior turns, or writing notes somewhere and reading them back. If a fact isn't in the window for this request, the model doesn't know it. See [conversations and statelessness](lesson:api-conversations).
2. **Bigger is not free.** You pay for every input token on every request (caching discounts repeated prefixes, see [prompt caching](lesson:ctx-prompt-caching)). Latency grows with input size.
3. **Fitting is not the same as using well.** Recall and reasoning quality degrade as context grows, and information buried in the middle of a long input is more likely to be missed. Anthropic calls this **context rot**. Treat context as an attention budget, not a bucket. This is the founding idea of [context engineering](lesson:prompt-chaining-context).

## How Claude is made: pretraining and post-training

```mermaid
flowchart TB
  A["Pretraining: next-token prediction on a large text and code corpus"] --> B["Base model: a capable but undirected document continuer"]
  B --> C["Supervised fine-tuning on demonstrations"]
  C --> D["Reinforcement learning: human feedback (RLHF) and AI feedback guided by a constitution"]
  D --> E["Character training: traits such as curiosity, honesty, warmth"]
  E --> F["Claude: an assistant model with values and a consistent persona"]
```

### Pretraining

The model learns to predict the next token over a very large corpus of public web text, licensed data, code and other sources. This is where almost all **knowledge and raw capability** come from: language, facts, programming languages, reasoning patterns. A base model is a document continuer. Ask it a question and it might continue with five more questions, because that is a plausible document.

### Post-training

Post-training turns the base model into an assistant:

- **Supervised fine-tuning (SFT):** training on example conversations that show the desired assistant behavior.
- **Reinforcement Learning from Human Feedback (RLHF):** people compare responses, a reward model learns their preferences, and the policy is optimized against it. This makes the model more helpful and better at following instructions. It also brings a known side effect, **sycophancy**: a tendency to tell raters what they want to hear (see [failure modes](lesson:llm-capabilities-limits)).
- **Constitutional AI (CAI):** Anthropic's technique, introduced in 2022, where the model critiques and revises its own outputs against a written set of principles (a *constitution*), and AI-generated preference labels guided by those principles supplement human labels (RL from AI Feedback, RLAIF). It scales oversight and makes the values explicit and inspectable. In January 2026 Anthropic published a new constitution for Claude. It explains its reasoning instead of only listing rules, and it orders Claude's priorities as broadly safe, broadly ethical, compliant with Anthropic's guidelines, then genuinely helpful. Anthropic describes it as a living document used in training.
- **Character training:** a post-training stage aimed at stable traits such as intellectual curiosity, honesty about uncertainty, willingness to disagree, and warmth without flattery. It is why Claude has a recognizable voice, and why it will push back on a flawed premise.

:::tip Mental model for a developer
Pretraining decides **what the model can know and do**. Post-training decides **how it behaves by default**. Your prompt can only work with what pretraining provided, and it is interpreted through the defaults post-training instilled. You cannot prompt in knowledge the model lacks; you have to put it in the context. You can steer defaults, but you can't remove trained values.
:::

## Why models hallucinate

A **hallucination** is fluent, confident output that is false or unsupported: a made-up citation, an API parameter that doesn't exist, a wrong date. It follows directly from the mechanism:

1. **The objective rewards plausibility, not truth.** Pretraining optimizes "what token would plausibly come next in a document like this". A fabricated but well-formed citation is very plausible text.
2. **Knowledge is compressed, not stored as records.** Facts seen rarely during training are encoded weakly. The model may remember that a library has a function "something like `load_from_dict`" and fill in the details.
3. **Autoregressive commitment.** After the model starts an answer ("The default timeout is"), it is under pressure to finish it. Admitting uncertainty midway is less likely than finishing confidently.
4. **Training signals can reward guessing.** If raters prefer a confident answer to "I don't know", the model learns to guess. Post-training works against this, and current Claude models are much better calibrated and more willing to say they don't know, but the pressure never fully goes away.
5. **Missing context.** When a question depends on information that isn't in the window (your codebase, last week's incident), the model can only fill the gap from priors.

Hallucination risk is highest for: precise identifiers (versions, flags, URLs, citations), rare entities, events near or after the knowledge cutoff, numbers, and questions that presuppose something false ("Why does Python's `list.sortBy()` return None?").

The fix is mostly **grounding**: put the source material in context, let the model say "I don't know", ask for quotes or citations, and verify with tools or tests. The prompting techniques are in [reasoning and output control](lesson:prompt-reasoning-output). Verification strategies are in [capabilities and limitations](lesson:llm-capabilities-limits).

## Knowledge cutoff

Pretraining data stops at a date. Anthropic publishes two dates per model:

- **Reliable knowledge cutoff:** the date through which the model's knowledge is most extensive and reliable.
- **Training data cutoff:** the broader range of data used in training.

For the current lineup (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5) both are **June 2026** according to the models overview. Coverage of the last few months before a cutoff is always thin, because the internet hasn't finished writing about recent events yet.

Practical implications:

- The model doesn't know today's date unless you tell it. Put the current date in the system prompt when it matters.
- Questions about recent releases, prices, CVEs or library versions need retrieval (web search, docs in context, tools), not recall.
- A model can be confidently out of date, which is its own kind of hallucination: correct as of training, wrong now.

## Non-determinism

Send the same prompt twice and you can get different answers. Why:

- **Sampling.** The model outputs a probability distribution. The serving stack *samples* from it rather than always taking the single most likely token. Historically, parameters such as `temperature`, `top_p` and `top_k` reshaped that distribution. On current models Anthropic has removed them. API version `2026-10-21` rejects all three with a 400 on every model, and earlier versions reject non-default values on Claude 4.7 and later. The recommended replacement is prompting. Details are in [advanced request controls](lesson:api-advanced-controls).
- **Even "greedy" decoding wasn't perfectly reproducible**, because of floating-point non-associativity in batched GPU inference.
- **Adaptive thinking adds variance.** The model decides how much to think per request, and different reasoning paths can reach different answers.

Engineering responses:

| Need | Approach |
|---|---|
| Consistent format | Structured outputs / JSON schema ([structured outputs](lesson:api-structured-outputs)), few-shot examples |
| Consistent decisions | Explicit criteria in the prompt, enumerated labels, evals that measure consistency |
| Reproducible pipelines | Cache or store outputs; never assume a re-run gives the same text |
| Detecting hallucination | Sample N times and compare; disagreement between samples is a warning sign |
| Testing | Evaluate distributions (pass rate over many samples), not single runs. See [success criteria and eval design](lesson:evals-success-criteria). |

:::pitfall Treating one good output as proof
A prompt that worked once in the playground hasn't been tested. Non-determinism means you need a set of cases and a pass rate. "It worked when I tried it" is the most common root cause of prompts that break in production.
:::

## What "reasoning" means in an LLM

When people say a model "reasons", they mean one or more of:

1. **Implicit computation in the forward pass.** Each token is produced by a deep network that can combine facts and do a limited amount of multi-step inference internally, with no visible text. That depth is bounded per token.
2. **Explicit reasoning in tokens.** Because generation is autoregressive, writing intermediate steps gives the model more computation and lets later tokens condition on earlier conclusions. This is why chain-of-thought prompting helped older models.
3. **Trained reasoning (thinking).** Current Claude models are trained with reinforcement learning to produce *thinking* before answering: exploring approaches, checking work, backtracking. On Claude 4.6 and later this is **adaptive**: the model decides when and how much to think, steered by an effort setting. On Fable 5.2 and Opus 5.5 thinking is always on. See [thinking, effort and speed](lesson:llm-thinking-effort).

Keep two caveats in mind:

- **Visible reasoning is not guaranteed to be a faithful trace of the computation.** It is useful, it usually reflects the approach, and it measurably improves results. Don't treat it as an audit log.
- **Reasoning doesn't add knowledge.** Thinking longer helps with problems that need multi-step deduction, planning or self-checking. It doesn't help with a fact the model never learned. That needs context.

:::exam Reasoning versus knowledge
A recurring scenario: a model gives wrong answers about an internal system. Options include "increase effort/thinking", "use a bigger model", or "provide the relevant documentation in context / via retrieval". The answer is the last one. More thinking can't produce facts the model doesn't have. Raising effort is the right answer when the failure is in multi-step logic and the facts are already present.
:::

## Putting it together: a debugging checklist

When Claude does something wrong, ask which mechanism caused it:

| Symptom | Likely mechanism | First fix |
|---|---|---|
| Invented API, citation or flag | Hallucination from weak or absent knowledge | Put the docs in context; allow "I don't know"; require quotes |
| Out-of-date answer | Knowledge cutoff | Retrieval or web search; state the current date |
| Wrong letter count or string reversal | Tokenization | Use code execution |
| Ignored a detail in a 300-page input | Context rot, lost in the middle | Put the query last; extract quotes first; trim context |
| Different answer each run | Sampling, adaptive thinking | Explicit criteria; structured output; evals over N samples |
| Agrees with your wrong premise | RLHF sycophancy | Ask for critique explicitly; neutral framing |
| Shallow logic on a hard problem | Not enough reasoning | Raise effort; make sure thinking isn't constrained |
| Bill higher than expected after a migration | New tokenizer | Re-measure with `count_tokens`; re-tune effort |

:::key Key takeaways
- An LLM is a next-token predictor run in an autoregressive loop. Every token conditions on all previous ones, including its own output, so early commitments matter.
- Tokens are the unit of cost, limits and context. Tokenizers change between generations: Claude 4.7 and later produce about 30% more tokens for the same text, so measure with `count_tokens` on the target model.
- The context window (1M tokens on current models) is the model's entire working memory for a request. The API is stateless, and more context degrades attention (context rot).
- Pretraining gives knowledge and capability. Post-training (SFT, RLHF, Constitutional AI, character training) gives default behavior, values and persona.
- Hallucinations come from optimizing for plausibility. Grounding in provided sources, permission to say "I don't know", and verification are the main defenses.
- Outputs are non-deterministic. Sampling parameters are removed on current API versions, so control behavior through prompts, schemas and evals, and test with pass rates.
- Thinking adds computation, not knowledge. Raise effort for hard logic; add context for missing facts.
:::

```quiz
[
  {"q": "A team migrates a pipeline from Claude Sonnet 4.6 to Claude Opus 5.5 and notices input token counts rose by roughly a third for identical prompts. What is the most likely cause?",
   "options": ["Opus models prepend a hidden safety preamble that is billed as input tokens", "A newer tokenizer that splits the same text into more tokens", "Opus 5.5 counts cached prefix tokens twice when caching is enabled", "The 1M-token window pads short requests up to a minimum billable size"],
   "answer": 1,
   "explain": "The tokenizer introduced with Opus 4.7 produces about 30% more tokens for the same text. Re-baseline with count_tokens on the target model. The other mechanisms don't exist."},
  {"q": "Claude confidently describes a configuration flag that doesn't exist in your internal deployment tool. Which change most directly addresses the root cause?",
   "options": ["Raise effort to max so the model reasons longer before naming flags", "Move to a model with a larger context window and a later cutoff", "Put the tool's documentation in context and allow 'not documented'", "Add 'think step by step and double-check every flag' to the prompt"],
   "answer": 2,
   "explain": "This is a knowledge gap filled by plausible guessing. More reasoning or a bigger window doesn't supply missing facts. Grounding in the real documentation, plus permission to admit uncertainty, does."},
  {"q": "Why are output tokens priced higher than input tokens on Claude models?",
   "options": ["Each output token needs its own sequential generation step", "Output tokens are drawn from a larger vocabulary than input tokens", "Output tokens are retained and reused for future model training", "Output always includes thinking, which is billed at a premium tier"],
   "answer": 0,
   "explain": "Input is processed in parallel in one pass; output is generated one token at a time, which costs more compute and time. Thinking tokens are billed as ordinary output, not at a premium."},
  {"q": "Which statement about the knowledge cutoff is correct?",
   "options": ["The model reads the current date from the request headers automatically", "The last months before the cutoff are usually covered more thinly", "A larger context window moves the effective cutoff forward", "The reliable knowledge cutoff is always later than the training cutoff"],
   "answer": 1,
   "explain": "Recent events are under-represented at training time. The model doesn't know today's date unless told, context size doesn't change what was learned, and the reliable cutoff is never later than the broader training data range."},
  {"q": "A developer wants consistent outputs across repeated runs of a classification prompt on Claude Opus 5.5 using API version 2026-10-21. What is the best approach?",
   "options": ["Set temperature to 0 and top_p to 1 so sampling becomes greedy", "Disable thinking so the model can't take different reasoning paths", "Use explicit labelled criteria or a schema, and measure consistency", "Set top_k to 1 and resend the request until two outputs agree"],
   "answer": 2,
   "explain": "temperature, top_p and top_k are rejected with a 400 on API version 2026-10-21, and thinking can't be disabled on Opus 5.5. Consistency comes from precise prompts, schemas and measurement."}
]
```

```flashcards
[
  {"front": "Autoregressive generation", "back": "Producing output one token at a time, each conditioned on all previous tokens, including the model's own earlier output."},
  {"front": "Why can't Claude reliably count letters in a word?", "back": "It sees tokens (multi-character chunks), not characters. Use code for character-level tasks."},
  {"front": "Tokenizer change in Claude 4.7 and later", "back": "About 30% more tokens for the same text than Sonnet 4.6 and earlier. Re-measure with count_tokens on the target model."},
  {"front": "Context window on current Claude models", "back": "1M tokens (about 555k words on the current tokenizer), with up to 128K output tokens per synchronous request."},
  {"front": "Constitutional AI", "back": "Anthropic's post-training method: the model critiques and revises outputs against written principles, and AI feedback guided by those principles supplements human feedback (RLAIF)."},
  {"front": "Main cause of hallucination", "back": "The training objective rewards plausible continuations, not truth. Weakly learned facts get filled in fluently."},
  {"front": "Reliable knowledge cutoff of the current lineup", "back": "June 2026 (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5)."},
  {"front": "Does more thinking fix missing knowledge?", "back": "No. Thinking adds computation for multi-step logic. Missing facts need context or retrieval."},
  {"front": "Sampling parameters on API version 2026-10-21", "back": "temperature, top_p and top_k return a 400 on every model. Steer behavior through prompting."}
]
```
