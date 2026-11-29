---
id: prompt-examples
title: "Few-shot examples done right"
minutes: 25
level: intermediate
certs: ["CCAO-F:prompting", "CCDV-F:prompt-context", "CCAR-F:4.2", "CCAR-F:4.1"]
summary: "Use few-shot examples to pin down format, tone and hard judgment calls: choose diverse and edge-case examples, show the reasoning behind ambiguous decisions, format examples in XML, avoid overfitting, and recognise when zero-shot is the better choice."
---

Examples are one of the most reliable ways to steer Claude's output. Anthropic calls them out as such for format, tone and structure, and the Architect certification treats few-shot prompting as *the* technique for consistent output when instructions alone produce inconsistent results. They are also easy to misuse. One gold example gets copied too literally, examples written for an older model freeze its habits into a new one, and a set of near-identical examples teaches a pattern you never intended. This lesson covers how to pick, format and maintain examples so they teach the judgment you want.

## Why examples work

Instructions describe. Examples **demonstrate**. A model infers a great deal from a few concrete input/output pairs: length, structure, tone, level of detail, how edge cases are handled, which fields are required. The engineering blog on context engineering puts it as "for an LLM, examples are the 'pictures' worth a thousand words."

The flip side is that examples are the **strongest signal in a prompt**. Anthropic's audit guidance warns that the model matches their length, tone and structure closely. Whatever your examples have in common, intentionally or not, Claude will tend to reproduce.

| Use examples for | Instructions are usually enough for |
|---|---|
| Exact output format (field order, labels, phrasing) | Simple, well-known formats ("a Markdown table with columns X, Y") |
| Tone and voice that's hard to describe | Generic tone ("professional and friendly") |
| Ambiguous classification boundaries | Clear-cut categories with crisp definitions |
| Domain conventions (house citation style, ticket summary style) | Tasks the model already does well by default |
| Extraction from messy, varied documents | Clean, uniform inputs |
| Reducing false positives (acceptable pattern vs real issue) | Pure reasoning tasks where the method should be the model's own |

## Multishot basics: relevant, diverse, structured

Anthropic's guidance for examples has three properties, and it suggests **3–5 examples** for best results:

- **Relevant:** mirror your real use case closely: real input shapes, real lengths, real messiness.
- **Diverse:** cover edge cases and vary enough that Claude doesn't pick up unintended patterns.
- **Structured:** wrap each example in `<example>` tags, and the set in `<examples>`, so they're clearly separated from instructions and from the live input.

The Architect exam guide frames the targeted version as **2–4 examples for ambiguous scenarios that show the reasoning for why one action was chosen over plausible alternatives**. The ranges don't conflict. Use 3–5 to establish a format, and a few carefully chosen ones aimed at the hard cases.

```xml title="Ticket triage with examples"
<instructions>
Classify each support ticket into one category: billing, outage, account_access,
bug, feature_request. Output the category on the first line, then one sentence
explaining the deciding signal.
</instructions>

<examples>
<example>
<ticket>I was charged twice for March. Card ending 4411.</ticket>
<output>
billing
Duplicate charge on a specific invoice period.
</output>
</example>

<example>
<ticket>Dashboard has been blank for everyone on our team since 9am, API returns 503.</ticket>
<output>
outage
Multiple users plus 503s indicates a service-side incident, not an account issue.
</output>
</example>

<example>
<ticket>Since the update I can't log in. Password reset email never arrives.</ticket>
<output>
account_access
The user can't get in at all; "since the update" alone doesn't make it a bug
when the blocking symptom is access.
</output>
</example>

<example>
<ticket>Would be great if exports supported Parquet.</ticket>
<output>
feature_request
Asks for new capability; nothing is broken.
</output>
</example>
</examples>

<ticket>
{{TICKET}}
</ticket>
```

Note the third example. It is a **boundary case** (it mentions an update, which smells like `bug`) and it shows the deciding rule. That single example does more work than the three easy ones.

## Choosing examples: diversity and edge cases

The most common failure is examples that are all alike: same length, same structure, all the easy middle of the distribution. Claude then learns surface regularities: "outputs are always two sentences", "the answer is usually the first category", "every extraction has a phone number".

A selection procedure that works:

1. **Collect real inputs** from logs, tickets or documents, not invented ones.
2. **Find the hard cases**: those where humans disagree, where the model failed, and the borderline between two labels.
3. **Cover the axes of variation**: short and long inputs, clean and messy, each output class, a case with a missing field, a case that should return "none" or `null`.
4. **Vary the surface features that shouldn't matter** (length, wording, order of fields in the input) so the model learns they don't matter.
5. **Keep the label distribution balanced**, or deliberately matched to what you want. If four of five examples are `billing`, expect a `billing` bias.
6. **Write each output exactly as you want production output to look.** Every quirk in an example output becomes a quirk in production.

```mermaid
flowchart TB
  A["Pool of real inputs"] --> B["Tag: easy, boundary, failure, missing data, negative"]
  B --> C["Pick 3-5 covering each output class plus key boundaries"]
  C --> D["Vary irrelevant surface features"]
  D --> E["Write ideal outputs in the exact production format"]
  E --> F["Evaluate on held-out cases, not the examples themselves"]
  F -->|"failures cluster on a boundary"| G["Swap in an example for that boundary"]
  G --> F
```

## Examples for ambiguous classification

Ambiguity is where examples beat instructions. For a fuzzy boundary you could write paragraphs of rules, or show two contrasting cases with the reason:

```xml title="Contrasting pair for a code-review boundary"
<example>
<code>
def get_user(id):
    return db.query(f"SELECT * FROM users WHERE id = {id}")
</code>
<finding>
severity: high
issue: SQL injection - user-controlled `id` is interpolated into the query.
fix: Use a parameterized query: db.query("SELECT * FROM users WHERE id = %s", (id,))
</finding>
</example>

<example>
<code>
TABLE = "users"  # module constant, never user input
def count_users():
    return db.query(f"SELECT COUNT(*) FROM {TABLE}")
</code>
<finding>
none
reason: f-string interpolation of a module constant is not injectable; reporting it
would be a false positive.
</finding>
</example>
```

This pattern does three things the exam guide calls out:

- It **shows ambiguous-case handling** with the reasoning, so the model learns the principle (is the interpolated value user-controlled?), not a string match on f-strings.
- It **distinguishes acceptable patterns from genuine issues**, which reduces false positives.
- It fixes the **output format** (severity, issue, fix) for consistency.

Because the reason is explicit, Claude **generalises the judgment to novel cases** (a `.format()` call, a string concatenation, an ORM raw query) instead of matching only the examples.

:::exam Few-shot as the fix for inconsistency (CCAR-F 4.2)
Scenario pattern: "Despite detailed instructions, the model's output format varies and edge cases are handled inconsistently." Options often include "add more detailed instructions", "make the instructions stricter with capital letters", "raise effort" and "add 2–4 targeted few-shot examples, including ambiguous cases, showing the reasoning for the chosen action". The examples are the expected answer. A related scenario: an extraction pipeline returns empty or `null` for required fields when documents are formatted unusually. The fix is examples showing correct extraction from those varied formats (inline citations vs bibliographies, measurements written informally).
:::

## Examples for extraction from varied documents

Extraction is where examples cut hallucination and missed fields the most. Show the model the messy variants it will actually meet:

```xml
<example>
<document>
Patient reports pain ~ a couple inches below the knee, started "last Tuesday-ish".
</document>
<extraction>
{"location": "approx. 5 cm below the knee", "onset": "approx. 1 week before visit (patient estimate)", "onset_exact": null}
</extraction>
</example>
```

What this teaches:

- informal measurements get normalised and flagged as approximate
- vague dates stay vague (`null` for the exact field) instead of being invented
- the output schema, including which fields may be `null`

Pair examples with a schema that allows `null` for genuinely absent data. Without a sanctioned way to say "absent", models fill required fields with plausible inventions. Schema design is covered in [structured outputs and JSON](lesson:api-structured-outputs). Validation and retry loops are covered there too.

## Formatting examples in XML

- **Wrap each example**: `<example>` inside `<examples>`, with inner tags mirroring the live input (`<ticket>`, `<document>`) and the output (`<output>`, `<finding>`).
- **Use the same tags for the live input** as in the examples, so the mapping is obvious.
- **Put examples after the instructions and before the live input.** For long-context prompts, the documents still go first and the question last ([structure](lesson:prompt-structure)).
- **Label examples as illustrative** when you want the pattern but not the content copied: "These examples show format and judgment; the content of real tickets will differ."
- **Keep examples out of the assistant turn.** Don't end the `messages` array with an assistant turn holding an example output. A trailing assistant turn is a **prefill**, and prefill returns a 400 on current models. Few-shot pairs as earlier user/assistant turns are allowed (only the final assistant turn counts as prefill), but examples inside the user or system content, in tags, are simpler and clearer.

### Examples and thinking

Anthropic notes that **multishot examples work with thinking**: worked examples shape how Claude approaches similar problems in its own thinking. Present each example as the problem, the method to apply, and the expected answer. Don't ask Claude to reproduce reasoning in its *output*; on current models that can trigger a `reasoning_extraction` refusal ([reasoning and output control](lesson:prompt-reasoning-output)). Put the reasoning *in your examples*, as a short justification, and let the model's own thinking happen in thinking blocks.

## Avoiding overfitting to examples

Symptoms that your examples are over-steering:

| Symptom | Cause | Fix |
|---|---|---|
| Outputs copy phrases or entities from examples | Too few examples, or content-heavy ones | More varied examples; label them illustrative; change the surface content |
| Every output has the same length | All example outputs are the same length | Vary output length where appropriate |
| One label dominates | Unbalanced label distribution | Rebalance |
| Novel cases forced into an example's shape | Examples cover only the middle of the distribution | Add boundary cases with reasons; add an "other or none" example |
| Behavior regressed after a model migration | Examples encode an older model's habits | Re-check each example; delete those that teach judgment the new model already has |

Anthropic's audit guidance flags the **single gold output** in particular: one embedded perfect example becomes a template that every output imitates. Use several deliberately varied examples, and keep single examples only where the output shape is genuinely format-sensitive (an exact line protocol, a fixed report header).

Evaluate on **held-out inputs**, never on the examples. A prompt that reproduces its own examples perfectly tells you nothing.

## When zero-shot is better

Examples aren't free. They cost tokens on every request (prompt caching makes that cheap but not zero), they constrain the model, and they need maintenance. Prefer zero-shot when:

- **The task is open-ended or creative**, and examples would narrow the space of good answers.
- **The model already does it well by default**, as current models do for most summarisation, writing and coding tasks. Adding examples can only drag it toward your examples' limits.
- **It's a reasoning task where the method should be the model's own.** Anthropic notes that general instructions ("think thoroughly") often beat a hand-written method, because Claude's reasoning frequently exceeds what a human would prescribe.
- **The format is guaranteed another way.** If structured outputs enforce the schema, you may not need format examples, though examples can still teach *content* judgment.
- **You can't get representative examples.** Unrepresentative examples are worse than none.

A practical sequence: start zero-shot with clear instructions and success criteria, measure, then **add examples aimed at the failure clusters** your eval reveals.

:::pitfall Examples that contradict the instructions
If the instructions say "one sentence" and two of the examples have three sentences, the examples win. Audit examples against every instruction after each edit. They drift as prompts evolve.
:::

:::tip Let Claude help, then curate
Anthropic suggests asking Claude to evaluate your examples for relevance and diversity, or to generate more based on your initial set. Generated examples are a starting pool. Curate them against real data and check that they don't share a hidden regularity.
:::

:::key Key takeaways
- Examples are the strongest steering signal in a prompt for format, tone and judgment. The model reproduces whatever they have in common.
- Make them relevant, diverse and structured (`<example>` in `<examples>`). Use 3–5 to set a format, plus 2–4 targeted examples for ambiguous boundaries.
- For ambiguous cases, show contrasting pairs with the reason for the decision. That lets Claude generalise the principle and reduces false positives.
- For extraction, demonstrate messy real formats and sanctioned `null`s to prevent invented values and empty required fields.
- Avoid overfitting: vary surface features, balance labels, avoid single gold outputs, re-check examples after model migrations, evaluate on held-out data.
- Start zero-shot when the model already does the task well, the task is creative or reasoning-heavy, or format is enforced by schema. Add examples for measured failure clusters.
:::

```quiz
[
  {"q": "An extraction pipeline returns null for 'measurement' whenever lab notes say things like 'about two finger-widths'. Instructions already say to extract all measurements. What is the most effective fix?", "options": ["Add 'IMPORTANT: always extract every measurement, never return null'", "Make the measurement field required in the schema so null is impossible", "Add examples showing informal measurements extracted and marked approximate", "Raise effort so the model searches the notes for measurements more carefully"], "answer": 2, "explain": "Examples demonstrating the varied real formats fix missed extractions. Forbidding null or making the field required pushes the model to invent values for genuinely absent data."},
  {"q": "A team's few-shot classifier labels most new tickets 'billing'. Four of its five examples are billing tickets. What is the most likely cause?", "options": ["Billing language is more salient in the pretraining data", "The unbalanced label distribution in the examples", "The examples should sit in the assistant turn instead", "Effort is too low to tell the categories apart"], "answer": 1, "explain": "Examples are a strong signal and the model picks up their label distribution. Rebalance them, or match them deliberately to the distribution you want. A trailing assistant turn would be a prefill and is rejected on current models."},
  {"q": "Which example set best teaches a code reviewer when string interpolation in SQL is a real problem?", "options": ["Five examples of f-string SQL queries, each flagged high severity", "One gold example of a perfect finding, used as the template for all", "A contrasting pair, user input vs module constant, with reasons", "A list of twenty banned string-formatting patterns with no examples"], "answer": 2, "explain": "Contrasting examples with explicit reasoning teach the principle (is the value user-controlled?), which generalises to new cases and reduces false positives."},
  {"q": "When is zero-shot prompting usually the better starting point on current Claude models?", "options": ["Whenever the output must follow a precise house format", "When the model already handles the task well and it's open-ended", "When categories have fuzzy boundaries that humans disagree on", "When extracting fields from documents with inconsistent layouts"], "answer": 1, "explain": "Examples constrain the model. For tasks it already does well, and for creative or reasoning-heavy work, they can drag output toward the examples' limits. Precise formats, fuzzy boundaries and messy extraction are where examples earn their place."},
  {"q": "How should few-shot examples be included in a request to Claude Opus 5.5?", "options": ["In <example> tags inside the system or user content", "As the final assistant message so the model continues the pattern", "In the tool descriptions, where examples receive the most weight", "As a separate request sent just before the real one"], "answer": 0, "explain": "Tagged examples in the prompt content are the recommended form. A trailing assistant message is a prefill and returns a 400 on current models, and the API is stateless, so a previous request has no effect."}
]
```

```flashcards
[
  {"front": "Three properties of good examples (Anthropic)", "back": "Relevant (mirror the real use case), diverse (cover edge cases, avoid unintended patterns), structured (in <example>/<examples> tags)."},
  {"front": "Recommended number of examples", "back": "3–5 for best results (Anthropic docs); 2–4 targeted examples for ambiguous scenarios (Architect exam guide)."},
  {"front": "Why include reasoning in an ambiguous-case example?", "back": "It teaches the principle behind the decision, so Claude generalises to novel cases instead of matching surface patterns."},
  {"front": "Single gold example risk", "back": "Every output imitates it. Use several deliberately varied examples."},
  {"front": "Fix for null or empty required fields in extraction from messy documents", "back": "Few-shot examples showing correct extraction from those varied formats, plus a schema that allows null only for truly absent data."},
  {"front": "Examples in the final assistant turn on current models", "back": "That is a prefill and returns a 400 on 4.6-and-later models. Put examples in tags in the user or system content."},
  {"front": "Examples vs instructions: which wins on conflict?", "back": "Examples usually win. Audit them against every instruction after edits."},
  {"front": "When to prefer zero-shot", "back": "The model already does the task well, the task is creative or reasoning-heavy, the format is enforced by schema, or representative examples aren't available."},
  {"front": "How to evaluate a few-shot prompt", "back": "On held-out inputs, never on the examples themselves."}
]
```
