---
id: api-structured-outputs
title: "Structured outputs and JSON"
minutes: 40
level: intermediate
certs: ["CCAR-F:4.3", "CCAR-F:4.4", "CCDV-F:apps-integration", "CCDV-F:prompt-context"]
summary: "Guarantee schema-valid JSON with output_config.format, messages.parse and strict tool use; design extraction schemas that prevent fabrication; and build validation-retry loops that catch the semantic errors schemas cannot."
---

Extraction, classification and every pipeline that feeds a downstream system needs machine-readable output that parses every time. There are three generations of technique: asking nicely for JSON in the prompt (fragile), defining a tool whose input schema is the shape you want (robust), and constrained decoding with JSON schemas (guaranteed syntax). Even guaranteed syntax is only half the job: a perfectly valid JSON object can still contain a total that does not match its line items, or a fabricated value for a field the document never mentioned. This lesson covers the mechanics and the schema and validation design that make extraction trustworthy.

## The options, ranked

| Technique | Guarantees | Use when |
|---|---|---|
| Prompt-only ("return JSON") | Nothing; may wrap in prose or markdown fences | Prototypes only |
| Assistant prefill (`{"role": "assistant", "content": "{"}`) | Nothing; **400 on current models** | Never on Opus 5.5, Sonnet 5.5, Haiku 5.5, 4.6+ family |
| Tool with an input schema (tool use as an extraction channel) | Arguments shaped by the schema; without `strict`, usually but not always valid | Exam's canonical "reliable structured output" pattern; agent loops |
| `strict: true` on a tool | `tool_use.input` validates exactly against the schema | Tool arguments in production |
| `output_config.format` JSON schema | The response text is valid JSON matching the schema | The answer itself is the data |
| `client.messages.parse()` | The above plus SDK validation into a typed object | Default for Python (Pydantic) and TypeScript (Zod) |

Structured outputs (`output_config.format` and `strict`) are GA with no beta header, on Opus 5.5, Opus 5, Opus 4.8, Sonnet 5.5, Sonnet 5, Haiku 5.5, Haiku 4.5 and the Fable/Mythos models (not available for Fable/Mythos in CMEK organizations). The old top-level `output_format` request parameter is **deprecated**; the canonical field is `output_config: {format: {...}}`. (SDK `.parse()` helpers still accept an `output_format` convenience argument.)

## JSON outputs with `output_config.format`

```python title="extract_raw_schema.py"
import json, anthropic

client = anthropic.Anthropic()

schema = {
    "type": "object",
    "properties": {
        "vendor":       {"type": "string"},
        "invoice_date": {"type": "string", "format": "date"},
        "currency":     {"type": "string", "enum": ["USD", "EUR", "GBP", "other"]},
        "total":        {"type": "number"},
        "po_number":    {"type": ["string", "null"]},
    },
    "required": ["vendor", "invoice_date", "currency", "total", "po_number"],
    "additionalProperties": False,
}

response = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    output_config={"format": {"type": "json_schema", "schema": schema}},
    messages=[{"role": "user", "content": f"Extract the invoice fields.\n<invoice>{text}</invoice>"}],
)

if response.stop_reason in ("refusal", "max_tokens"):
    raise ExtractionFailed(response.stop_reason)       # output may not match the schema
data = json.loads(next(b.text for b in response.content if b.type == "text"))
```

What the API does: it compiles your schema into a grammar and constrains generation so the text block is valid JSON conforming to it. Practical facts:

- **First-request latency**: a new schema incurs a one-time compilation; the compiled grammar is cached for 24 hours. Keep schemas stable (do not regenerate them with varying key order per request).
- **Escape hatches remain**: if `stop_reason` is `refusal` or `max_tokens`, the output may be incomplete or off-schema. Check before parsing.
- **Compatible with** streaming, batches, token counting and thinking (thinking blocks still precede the JSON text; read by block type). **Incompatible with** citations (400) and prefill.
- **Supported schema features**: object, array, string, integer, number, boolean, null; `enum`, `const`, `anyOf`, `allOf`, `$ref`/`$defs`; string formats such as `date`, `date-time`, `email`, `uri`, `uuid`; `additionalProperties: false` (required on every object). **Not supported**: recursive schemas, numeric constraints (`minimum`, `maximum`, `multipleOf`), string length constraints, complex array constraints. The Python and TypeScript SDKs strip unsupported constraints from what they send and enforce them client-side during `.parse()`.

## `messages.parse()`: typed results

```python title="extract_pydantic.py"
from typing import Literal, Optional
from pydantic import BaseModel, Field
import anthropic

class LineItem(BaseModel):
    description: str
    quantity: float
    unit_price: float
    amount: float

class Invoice(BaseModel):
    vendor: str
    invoice_date: str = Field(description="ISO 8601 date, YYYY-MM-DD")
    currency: Literal["USD", "EUR", "GBP", "other"]
    currency_other: Optional[str] = Field(description="ISO code if currency is 'other', else null")
    line_items: list[LineItem]
    stated_total: float = Field(description="Total exactly as printed on the invoice")
    calculated_total: float = Field(description="Sum of line item amounts you computed")
    po_number: Optional[str] = Field(description="Purchase order number; null if not present")

client = anthropic.Anthropic()
resp = client.messages.parse(
    model="claude-opus-5-5",
    max_tokens=16000,
    output_format=Invoice,                     # SDK convenience; sent as output_config.format
    messages=[{"role": "user", "content": f"<invoice>{text}</invoice>"}],
)
invoice: Invoice = resp.parsed_output          # validated instance
```

```typescript title="extract_zod.ts"
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

const Invoice = z.object({
  vendor: z.string(),
  invoice_date: z.string().describe("ISO 8601 date, YYYY-MM-DD"),
  currency: z.enum(["USD", "EUR", "GBP", "other"]),
  currency_other: z.string().nullable().describe("ISO code if currency is 'other', else null"),
  stated_total: z.number(),
  calculated_total: z.number(),
  po_number: z.string().nullable(),
});

const client = new Anthropic();
const resp = await client.messages.parse({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  output_config: { format: zodOutputFormat(Invoice) },
  messages: [{ role: "user", content: `<invoice>${text}</invoice>` }],
});
const invoice = resp.parsed_output;   // null if parsing failed: guard it
if (!invoice) throw new Error(`no parse: ${resp.stop_reason}`);
```

## Structured output through tool use

Before constrained decoding, the standard technique was to define an "extraction tool" whose `input_schema` is the record shape, make Claude call it, and read `tool_use.input`. It remains important: the CCAR-F guide frames tool use with JSON schemas as the most reliable way to get schema-compliant output, and it is natural inside agent loops where the model also calls other tools.

```python title="Extraction tool with strict tool use"
extract_tool = {
    "name": "record_invoice",
    "description": "Record the fields extracted from one invoice. Call exactly once per invoice.",
    "strict": True,                                    # top-level on the tool, not on tool_choice
    "input_schema": schema,                            # must set additionalProperties: false + required
}

resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    tools=[extract_tool],
    tool_choice={"type": "auto"},
    messages=[{"role": "user", "content": f"Use record_invoice to record this invoice.\n<invoice>{text}</invoice>"}],
)
call = next((b for b in resp.content if b.type == "tool_use" and b.name == "record_invoice"), None)
if call is None:
    ...  # auto does not guarantee a call: re-prompt once, then fail loudly
record = call.input            # schema-valid dict thanks to strict: true
```

**`strict: true`** guarantees `tool_use.input` validates exactly against the schema (same grammar machinery as JSON outputs). Requirements: `additionalProperties: false` and a `required` list. Parse inputs with `json.loads` / `JSON.parse` semantics, never by string-matching the serialized input, since escaping can vary between models.

### `tool_choice` for guaranteed calls: exam framing versus current models

The exam guide teaches three `tool_choice` settings for extraction:

- `{"type": "auto"}`: the model may answer in text instead of calling a tool.
- `{"type": "any"}`: the model must call **a** tool but chooses which; use when several extraction schemas exist and the document type is unknown.
- `{"type": "tool", "name": "extract_metadata"}`: the model must call **that** tool; use to force one extraction step (for example metadata) before enrichment steps in follow-up turns.

That is correct on models that support forced tool use: Claude Opus 5, Sonnet 5, Haiku 5.5, Opus 4.x and older. **On Claude Opus 5.5, Sonnet 5.5, and Fable/Mythos 5.1 and 5.2, `any` and `tool` return a 400** (`tool_choice: type "tool" and "any" are not supported for this model.`), including on `count_tokens` and Batches. The replacements, by intent:

| Intent | On Opus 5.5 / Sonnet 5.5 |
|---|---|
| "I only forced a tool to get JSON back" | Use `output_config.format`: guaranteed, no tool needed |
| "One of several schemas, type unknown" (`any`) | One `output_config.format` schema with an `anyOf` of record types and a `document_type` discriminator, or `auto` + all tools + strict + an instruction to call exactly one, then verify a call happened |
| "This specific step must run first" (`tool`) | Run it as its own request with `output_config.format` (programmatic sequencing in code), or `auto` + prompt naming the tool + strict + verify-and-retry |
| "Never call tools this turn" | `{"type": "none"}` still works |

Code-enforced sequencing (one request per step, checked by your program) is generally the most robust design anyway; see [enforcement patterns](lesson:agents-loop-design).

## Schema design that prevents fabrication

A schema is a set of demands. If every field is required and non-nullable, the model is pushed to produce *something* for each, and for a field the source simply does not contain, "something" is a fabrication.

**Make absent-able fields nullable.** `"po_number": {"type": ["string", "null"]}` (Pydantic `Optional[str]`, Zod `.nullable()`), keep it in `required`, and instruct: "Use null when the document does not state the value. Do not infer." Required-but-nullable gives a consistent shape for consumers and an honest "not present" signal.

**Enums with escape values.** Closed enums force a wrong bucket when reality does not fit. Add:

- `"other"` plus a free-text detail field (`category: "other"`, `category_detail: "warranty claim"`) for extensible categories;
- `"unclear"` for genuinely ambiguous input, which you can route to human review instead of guessing.

**Normalization rules belong in the prompt, alongside the schema.** A schema says a date is a string with format `date`; the prompt says "Dates appear as 03/04/26 in US format; output YYYY-MM-DD. Amounts may use comma decimal separators; output plain numbers." Strict schemas plus explicit normalization rules handle inconsistent source formatting.

**Self-checking fields.** Ask for both `stated_total` (as printed) and `calculated_total` (summed by the model), or a `conflict_detected` boolean when sources disagree. These turn silent inconsistencies into data your validator can check.

**Descriptions are instructions.** Field descriptions are read by the model; use them for units, formats and edge cases.

```json title="Escape values and self-checks"
{
  "type": "object",
  "properties": {
    "claim_type":        {"type": "string", "enum": ["collision", "theft", "weather", "other", "unclear"]},
    "claim_type_detail": {"type": ["string", "null"], "description": "Required when claim_type is other; else null"},
    "incident_date":     {"type": ["string", "null"], "format": "date"},
    "stated_total":      {"type": "number"},
    "calculated_total":  {"type": "number"},
    "conflict_detected": {"type": "boolean", "description": "True if the document contradicts itself"}
  },
  "required": ["claim_type", "claim_type_detail", "incident_date", "stated_total", "calculated_total", "conflict_detected"],
  "additionalProperties": false
}
```

## Syntax errors versus semantic errors

Strict schemas **eliminate syntax errors**: missing braces, wrong types, extra keys, invalid enum values. They do **not** prevent **semantic errors**: line items that do not sum to the total, a shipping address in the billing field, a date that is valid ISO but wrong, an amount in the wrong currency. Those need validation in code, plus a feedback loop.

## Validation and retry-with-feedback loops

```mermaid
sequenceDiagram
  participant App
  participant Claude
  participant V as "Validator (code)"
  App->>Claude: document + schema
  Claude-->>App: structured record
  App->>V: business rules (sums, cross-field, ranges)
  alt valid
    V-->>App: accept
  else fixable error
    V-->>App: specific errors
    App->>Claude: original document + failed record + exact errors
    Claude-->>App: corrected record
    App->>V: validate again (bounded attempts)
  else information absent
    V-->>App: do not retry, mark null or route to human
  end
```

```python title="validate_and_retry.py"
def validate(inv: Invoice) -> list[str]:
    errors = []
    if abs(sum(li.amount for li in inv.line_items) - inv.stated_total) > 0.01:
        errors.append(f"line_items sum to {sum(li.amount for li in inv.line_items):.2f} "
                      f"but stated_total is {inv.stated_total:.2f}; re-read the totals section")
    for i, li in enumerate(inv.line_items):
        if abs(li.quantity * li.unit_price - li.amount) > 0.01:
            errors.append(f"line_items[{i}]: quantity x unit_price != amount")
    if inv.currency == "other" and not inv.currency_other:
        errors.append("currency is 'other' but currency_other is null")
    return errors

def extract(text: str, attempts: int = 3) -> Invoice:
    messages = [{"role": "user", "content": f"<invoice>{text}</invoice>"}]
    for _ in range(attempts):
        resp = client.messages.parse(model="claude-opus-5-5", max_tokens=16000,
                                     output_format=Invoice, messages=messages)
        inv = resp.parsed_output
        errors = validate(inv)
        if not errors:
            return inv
        # Feed back the original document (already in history), the failed output, and SPECIFIC errors.
        messages += [
            {"role": "assistant", "content": resp.content},
            {"role": "user", "content": "Validation failed:\n- " + "\n- ".join(errors)
                                        + "\nRe-examine the document and return a corrected record."},
        ]
    raise NeedsHumanReview(text, errors)
```

Principles the exams test:

- **Retry with specific error feedback**, not "try again": include the original document, the failed extraction and the exact validation errors.
- **Know when retries are futile.** Retries fix format mismatches, misread numbers and structural mistakes. They do **not** help when the information is simply absent from the source (for example it lives in an external document you did not provide); the model will either fail again or start inventing. Detect absence (nullable fields, an explicit "not found") and route it, rather than looping.
- **Bound attempts** and escalate to human review with the errors attached.
- **Track patterns for feedback loops.** In review-style pipelines, add a `detected_pattern` field (which construct or rule triggered a finding) so that when humans dismiss findings you can analyze which patterns produce false positives and fix prompts or rules systematically.
- For high-volume extraction, run the first pass through the [Batches API](lesson:ctx-batches) and only retry failures interactively.

:::exam What the exams probe here
CCAR-F 4.3/4.4 scenarios: choosing tool use with JSON schemas (or structured outputs) over prompt-only JSON; `tool_choice` semantics (`auto` may return text, `any` forces some tool, a named tool forces that tool); nullable fields to stop fabrication; `"other"` + detail and `"unclear"` enum values; distinguishing syntax errors (eliminated by schemas) from semantic errors (need validation); retry-with-feedback and recognizing when information is absent so retries cannot help. Distractor patterns: "make every field required so nothing is missed", "add 'be accurate' to the prompt", "retry until the total matches". On the real API, remember that Opus 5.5 and Sonnet 5.5 reject forced `tool_choice`: answer with `output_config.format` or auto + strict + verification there.
:::

:::key Key takeaways
- Use `output_config.format` (or `messages.parse`) when the answer is the data; use `strict: true` tools when the model must call tools with exact arguments. `output_format` as a request parameter is deprecated; prefill is a 400.
- Structured outputs guarantee syntax, not truth. Check `stop_reason` for `refusal`/`max_tokens` before parsing.
- Forced `tool_choice` (`any`/named tool) is valid on Opus 5, Sonnet 5, Haiku 5.5 and older, and a 400 on Opus 5.5, Sonnet 5.5 and Fable 5.1+.
- Design schemas with required-but-nullable fields, `other`+detail and `unclear` enums, explicit normalization rules, and self-check fields like `calculated_total`.
- Validate semantics in code; retry with the document, the failed output and specific errors; stop when the information is absent.
:::

```quiz
[
  {"q": "An extraction schema marks every field required and non-nullable. For contracts that lack a renewal date, the output contains plausible but invented dates. What is the best fix?", "options": ["Add 'never hallucinate values' to the prompt", "Make the field nullable; instruct null when absent", "Raise effort to max so it reads more carefully", "Fetch renewal_date in an optional follow-up call"], "answer": 1, "explain": "Required non-nullable fields pressure the model to produce a value. A nullable field plus an explicit null instruction gives an honest 'not present'. Prompt pleas and effort do not remove the structural pressure."},
  {"q": "Strict structured outputs return valid JSON, but 4% of invoices have line items that do not sum to the total. What does this tell you?", "options": ["The schema compiler has a bug to report", "Schemas stop syntax errors, not semantic ones", "Prompt-only JSON would catch these arithmetic slips", "The model needs forced tool_choice to compute sums"], "answer": 1, "explain": "Constrained decoding guarantees shape, not arithmetic or field placement. Add code validation (and fields like calculated_total) with retry-with-feedback."},
  {"q": "A validation loop retries extraction of a customer's tax ID up to five times, but the value is only in an attachment that is never sent. What should change?", "options": ["Raise the retry limit to ten attempts", "Return null and route it to human review", "Raise effort so it reasons harder about the ID", "Add few-shot examples of valid tax ID formats"], "answer": 1, "explain": "Retries help with format and misreading errors, not missing information. When the source lacks the data, retrying wastes money and invites fabrication."},
  {"q": "On claude-opus-5-5 a pipeline sends tool_choice {type: 'tool', name: 'extract_metadata'} and receives a 400. The forced call only existed to get JSON back. What is the cleanest replacement?", "options": ["Switch tool_choice to 'any'", "Use output_config.format instead", "Prefill the assistant with '{'", "Drop the tool; ask for JSON"], "answer": 1, "explain": "Opus 5.5 rejects both any and named-tool forcing. When the forced call was only a JSON channel, output_config.format guarantees schema-valid JSON directly. Prefill is also a 400; prompt-only JSON is unguaranteed."},
  {"q": "On claude-sonnet-5 (which accepts forced tool use), a router has three extraction tools and the document type is unknown. Which tool_choice guarantees a structured result without fixing the schema in advance?", "options": ["{type: 'auto'}", "{type: 'any'}", "{type: 'none'}", "{type: 'tool', name: 'extract_invoice'}"], "answer": 1, "explain": "any requires a tool call but lets the model choose which. auto may return text; a named tool presumes the type; none forbids tools."},
  {"q": "What should a retry message contain to maximize self-correction?", "options": ["'That was wrong, try again carefully.'", "Document, failed output, exact errors", "Only the errors, without the earlier output", "Higher max_tokens and effort, same prompt"], "answer": 1, "explain": "Retry-with-error-feedback works best when the model can see what it produced and exactly which rules failed, against the original source."}
]
```

```flashcards
[
  {"front": "Canonical request field for JSON outputs", "back": "`output_config: {format: {type: \"json_schema\", schema: {...}}}` (top-level output_format is deprecated)"},
  {"front": "Where does strict: true go?", "back": "Top-level on the tool definition (with additionalProperties: false and required), not on tool_choice"},
  {"front": "SDK helpers for typed structured output", "back": "Python `client.messages.parse(output_format=PydanticModel)` -> `parsed_output`; TS `messages.parse({output_config: {format: zodOutputFormat(Schema)}})`"},
  {"front": "Features incompatible with structured outputs", "back": "Citations (400) and assistant prefill"},
  {"front": "Unsupported JSON Schema features in structured outputs", "back": "Recursive schemas, numeric min/max/multipleOf, string length limits, complex array constraints, additionalProperties other than false"},
  {"front": "tool_choice semantics", "back": "auto: may answer in text; any: must call some tool; tool+name: must call that tool; none: no tools"},
  {"front": "Models rejecting forced tool_choice (any/tool)", "back": "Opus 5.5, Sonnet 5.5, Fable 5.1/5.2, Mythos 5.1/5.2 (also on count_tokens and Batches)"},
  {"front": "Pattern to prevent fabricated values", "back": "Required-but-nullable fields plus an instruction to use null when the source does not state the value"},
  {"front": "Extensible enum pattern", "back": "Add \"other\" plus a detail string field, and \"unclear\" for ambiguous cases"},
  {"front": "When are extraction retries futile?", "back": "When the information is absent from the provided source; route to null/human review instead"}
]
```
