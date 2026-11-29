---
id: sec-guardrails
title: "Guardrails and safe application design"
minutes: 35
level: advanced
certs: ["CCDV-F:security", "CCDV-F:apps-integration", "CCAR-P:solution-design", "CCAR-P:governance", "CCAR-F:1.4", "CCAR-F:1.5", "CCAO-F:responsible-use"]
summary: "Design a layered guardrail architecture around Claude — moderation screens, jailbreak and leak defenses, grounding checks, refusal handling with fallbacks, hooks, code-enforced policy, and PII controls — and know which layer each risk belongs in."
---

A guardrail is any control that keeps an AI application inside its intended behavior envelope: what it will say, what it will do, what data it will touch. The most important design decision is not *which* guardrails to add but *where* each one lives. Behavior the business cannot tolerate violating (refund limits, identity verification, data access rules) must be enforced by deterministic code. Behavior that benefits from judgment (tone, relevance, when to ask a clarifying question) can live in the prompt. Mixing these up is the root cause of most production incidents with LLM apps, and it is the most heavily tested principle on the architecture exams.

## The guardrail stack

```mermaid
flowchart TB
  IN["User input"] --> L1["L1 Input controls: auth, size limits, PII redaction, moderation screen"]
  L1 --> L2["L2 Prompt layer: system prompt scope, refusal guidance, grounding instructions"]
  L2 --> M{"Claude + model-level safety classifiers"}
  M -->|tool_use| L3["L3 Action controls: policy engine, prerequisites, approvals, hooks"]
  L3 --> TOOLS["Tools / systems of record"]
  TOOLS --> M
  M -->|text| L4["L4 Output controls: schema validation, grounding check, leak and PII scan, link filter"]
  L4 --> OUT["Response to user"]
  M -.->|"stop_reason: refusal"| FB["Fallback model / safe message / human handoff"]
  L1 -.-> LOG[("Audit log + metrics")]
  L3 -.-> LOG
  L4 -.-> LOG
```

| Layer | Deterministic? | Good for | Bad for |
|---|---|---|---|
| L1 input controls | Mostly | Abuse, oversized inputs, PII minimization, obvious policy violations | Nuanced intent |
| L2 prompt | No | Scope, persona, refusal style, grounding behavior | Hard business rules |
| Model safety classifiers | No (Anthropic-operated) | Catastrophic-harm categories | Your product policy |
| L3 action controls | **Yes** | Limits, authorization, ordering, approvals | Content quality |
| L4 output controls | Mostly | Format, leaks, unsafe links, grounding verification | Fixing a bad answer (only blocking it) |

Prompt injection specifically is covered in [prompt injection and untrusted content](lesson:sec-prompt-injection); this lesson covers the rest of the stack.

## Policy enforcement in code, not prompts

A system prompt saying "never issue refunds over $500" is a *request*. It will be followed most of the time; it will fail under adversarial pressure, ambiguity, long contexts, or simple model error. When a rule has a financial, legal, or safety consequence, enforce it where the model cannot negotiate:

```python title="policy.py"
from dataclasses import dataclass

@dataclass
class Principal:
    user_id: str
    role: str            # "customer" | "agent_tier1" | "agent_tier2"
    verified: bool       # identity verification completed this session

REFUND_LIMITS = {"customer": 0, "agent_tier1": 500, "agent_tier2": 5_000}

class PolicyViolation(Exception):
    def __init__(self, message: str, retryable: bool = False):
        super().__init__(message); self.retryable = retryable

def check_issue_refund(p: Principal, args: dict, session_state: dict) -> None:
    # Prerequisite gate: identity must be verified via the verify_identity tool first.
    if not session_state.get("identity_verified_for") == args["customer_id"]:
        raise PolicyViolation("Verify the customer's identity with verify_identity before refunds.",
                              retryable=True)
    if args["amount"] > REFUND_LIMITS[p.role]:
        raise PolicyViolation(f"Amount exceeds the {p.role} limit; escalate to a human.")
```

The violation is returned to Claude as a structured `is_error` tool result, so the model can recover (call `verify_identity` first, or escalate) instead of the loop crashing. This is the "programmatic prerequisite" pattern from [agent loop design](lesson:agents-loop-design): when ordering matters ("verify before refund"), a gate in code gives a guarantee that a prompt instruction cannot.

:::exam Prompt vs. programmatic enforcement
Expect scenarios like: "In 3% of conversations the agent processes refunds before verifying identity. What should you do?" The correct answer is a programmatic gate (block `issue_refund` until `verify_identity` succeeded for that customer). Distractors: rewriting the system prompt with stronger emphasis, adding few-shot examples, or switching models. Prompt changes reduce frequency; only code eliminates it. The same logic applies to spending limits, data-access scope, and required approvals.
:::

## Hooks as guardrails

Hooks are deterministic interception points in an agent harness. They run your code before or after tool execution regardless of what the model "wants":

- **Claude Code**: `PreToolUse` hooks can block a tool call (exit code 2 feeds stderr back to Claude), protect paths, or deny dangerous shell commands; `PostToolUse` can run formatters or scanners. Full reference in [hooks](lesson:cc-hooks); org-wide enforcement via managed settings in [Claude Code security](lesson:cc-security-enterprise).
- **Claude Agent SDK**: programmatic hooks for interception and data normalization ([Agent SDK](lesson:agents-agent-sdk)).
- **Messages API tool runner / manual loop**: your dispatch function *is* the hook — the gate shown above.
- **Managed Agents**: permission policies (`always_allow`, `always_ask`, `auto`) per tool ([Managed Agents](lesson:agents-managed)).

A representative Claude Code hook that blocks writes to secrets and production config, regardless of prompt:

```bash title=".claude/hooks/protect-paths.sh"
#!/usr/bin/env bash
# PreToolUse hook for Edit|Write: reads the tool call JSON on stdin.
path=$(jq -r '.tool_input.file_path // empty')
case "$path" in
  *.env|*.pem|*/secrets/*|*/config/production/*)
    echo "Blocked by policy: $path is protected. Ask a human to change it." >&2
    exit 2 ;;   # exit 2 = block; stderr is shown to Claude
esac
exit 0
```

## Input and output moderation with Claude

Claude itself is a strong, cheap moderator when you constrain the output. Use Claude Haiku 5.5 with structured outputs and an explicit taxonomy that matches *your* policy (Anthropic's model-level classifiers enforce Anthropic's Usage Policy; your product policy is your job).

```python title="moderation.py"
import json, anthropic

client = anthropic.Anthropic()

MOD_SCHEMA = {
    "type": "object",
    "properties": {
        "category": {"type": "string",
                     "enum": ["ok", "harassment", "self_harm", "sexual", "illegal_activity",
                              "off_topic", "competitor_solicitation", "other_policy"]},
        "action": {"type": "string", "enum": ["allow", "allow_with_care", "block", "escalate"]},
    },
    "required": ["category", "action"],
    "additionalProperties": False,
}

POLICY = """You moderate messages for a bank's customer assistant.
- self_harm: always action=escalate (route to a trained human, show crisis resources).
- off_topic: allow_with_care (answer briefly, steer back).
- illegal_activity (fraud, money laundering how-to): block.
Classify only; do not answer the message."""

def moderate(text: str) -> dict:
    r = client.messages.create(
        model="claude-haiku-5-5", max_tokens=200,
        system=POLICY,
        output_config={"effort": "low",
                       "format": {"type": "json_schema", "schema": MOD_SCHEMA}},
        messages=[{"role": "user", "content": f"<message>{text}</message>"}],
    )
    if r.stop_reason == "refusal":           # classifier declined the screen itself
        return {"category": "other_policy", "action": "block"}
    return json.loads(next(b.text for b in r.content if b.type == "text"))
```

Design notes:

- **Enum with an escape hatch** (`other_policy`) avoids forcing wrong labels; see [structured outputs](lesson:api-structured-outputs).
- **Action, not just category.** Downstream code branches on `action`; category feeds analytics.
- **Run input moderation in parallel** with retrieval or other pre-work to hide latency; abort the main call if the verdict is `block`.
- **Output moderation** uses the same pattern on Claude's draft before display — worth it for public-facing generation (marketing copy, community features), usually unnecessary for internal tools.
- **Calibrate** the moderator like any classifier: labeled set, precision/recall per category, threshold review with policy owners ([grading](lesson:evals-grading)).

### Jailbreak mitigation

Claude is trained to resist jailbreaks, but application-level layers reduce risk further:

1. **Harmlessness screen** on input (above).
2. **Input validation**: length caps, rejecting known jailbreak templates, normalizing encodings (base64 blobs in a support chat are suspicious).
3. **System prompt that defines scope and how to refuse** — a concrete refusal line beats vague prohibitions. Keep it calm; ALL-CAPS threats tend to over-trigger on modern models ([core principles](lesson:prompt-core-principles)).
4. **Respond to repeat offenders**: if a user repeatedly trips screens or refusals, warn, throttle, then suspend. Track per-user counters keyed on your authenticated user ID.
5. **Continuous monitoring** of blocked/refused traffic to discover new patterns and add them to your eval set.

## Reducing hallucinations at the system level

Prompt techniques (permission to say "I don't know", extract quotes first for long documents, cite sources) are covered in [reasoning and output control](lesson:prompt-reasoning-output). Architecturally, add controls that *check* rather than *ask*:

- **Ground on supplied sources and verify citations in code.** With the [citations feature](lesson:api-vision-documents), each claim carries `cited_text` and a location. Verify that `cited_text` actually occurs in the source and that every factual sentence has at least one citation; route uncited claims to removal or review.
- **Restrict knowledge scope** for regulated answers: "answer only from the provided documents; otherwise say you don't have that information," plus an output check that flags answers with no citations.
- **Abstention as a first-class outcome.** Give the model an explicit way out (a `cannot_answer` field in the schema or an `escalate_to_human` tool) and measure abstention rate as a metric. A system that never abstains is hallucinating somewhere.
- **Best-of-N consistency** for high-stakes extractions: run 2–3 samples (or two prompts) and send disagreements to review. Expensive; reserve for fields where an error is costly.
- **Deterministic tools for deterministic work**: arithmetic, dates, lookups, and unit conversion go to code or the [code execution tool](lesson:tools-server-tools), not to model recall.

## Prompt leak

Treat your system prompt as **eventually public**. Anthropic's guidance is to prefer monitoring over leak-proofing, because elaborate anti-leak instructions add complexity that degrades task performance ([Reduce prompt leak](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-prompt-leak)):

- **Keep secrets out of prompts entirely.** No API keys, internal URLs with tokens, or confidential formulas the model does not need. Extra proprietary detail also reduces adherence to any "don't reveal" instruction.
- **Post-process outputs**: regex/keyword filters for distinctive strings from your prompt (canary phrases work well), or a cheap LLM check for paraphrased leaks.
- **Audit periodically**: sample outputs and run leak probes in your eval suite.
- Note that older advice to "reinforce via assistant prefill" does not apply: prefill returns a 400 on current models.

## Refusals: product design, not just error handling

On current models, Anthropic's safety classifiers can decline a request with an HTTP **200** and `stop_reason: "refusal"`, plus a `stop_details` object. API mechanics are in [errors, limits and stop reasons](lesson:api-errors-limits); here is what an architect must design for.

| `stop_details.category` | Meaning | Billed if before any output |
|---|---|---|
| `cyber` | Could enable cyber harm (benign security work can trigger it) | No |
| `bio` | Could enable biological harm | Yes |
| `frontier_llm` | Could help build competing frontier models (commercial terms) | Yes |
| `reasoning_extraction` | Prompt asks the model to reproduce its internal reasoning in output | Yes |
| `general_harms` | Other usage-policy areas | No |
| `null` | No named category (a normal value) | No |

(Billing per Anthropic's refusals page as of September 2026; categories and billing may change — check [Refusals and fallback](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback).)

Design rules:

1. **Refusals are not errors.** Error-rate dashboards never see them. Emit a refusal metric, by category and route.
2. **Discard partial output.** A refusal can arrive mid-stream; your UI must retract the partial text.
3. **Retry on a different model, not the same one.** Re-sending to the same model usually refuses again. Use **server-side fallbacks** (beta, Claude API and Claude Models on Google Cloud (Anthropic managed)) or the SDK's refusal-fallback middleware elsewhere. Claude Haiku 5.5 has no server-side fallback; handle its retries client-side.
4. **`reasoning_extraction` means fix the prompt.** Prompts that demand a `<thinking>` section or a `reasoning` JSON field trigger it on current models. Use adaptive thinking with `display: "summarized"` and read `thinking` blocks instead; ask for a short explanation, not the raw chain of thought.
5. **Make fallback a property of every request path** — retries, background workers, subagent calls made inside tools — not ambient state.

```python title="refusal_aware_call.py"
resp = client.beta.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    betas=["server-side-fallback-2026-07-01"],
    fallbacks="default",                 # API picks the recommended model per category
    messages=messages,
)
served_by_fallback = any(i.type == "fallback_message" for i in (resp.usage.iterations or []))
if served_by_fallback:
    metrics.incr("claude.fallback_served", tags={"route": route, "model": resp.model})

if resp.stop_reason == "refusal":       # the whole chain declined
    cat = resp.stop_details.category if resp.stop_details else None
    metrics.incr("claude.refusal", tags={"route": route, "category": str(cat)})
    return safe_response(cat)           # friendly message, offer human handoff, log request id
```

Model-generated refusals ("I can't help with that") arrive as normal text with `stop_reason: "end_turn"`; detect them with an output classifier if you need to measure over-refusal on legitimate traffic.

### Graceful degradation beyond refusals

A guardrail architecture also defines what happens when the model is unavailable or slow: retry with backoff on 429/529, fail over to a secondary model or platform ([deployment platforms](lesson:arch-platforms)), serve a cached or canned answer, or hand off to a human queue. Decide these per route in advance; an outage is the wrong time to invent policy.

## PII handling

Minimize what personal data reaches the model, the logs, and the outputs.

**Before the call**
- **Data minimization**: send only fields the task needs (the model rarely needs the full SSN to answer a billing question).
- **Redact or pseudonymize**: detect PII (regex for structured identifiers like emails, card numbers, and national IDs; an NER library or Haiku classifier for names and addresses) and replace with stable tokens (`<PERSON_1>`, `<ACCOUNT_7>`). Keep the mapping in your own vault and re-identify in the response only for authorized viewers.
- **Never place PII in JSON schemas** (property names, `enum`, `const`, `pattern`). Structured-output schemas are compiled and cached separately from message content; Anthropic's HIPAA guidance explicitly says schemas do not receive the same protections as prompts.

**During and after**
- **Logs and traces**: redact before persistence. OpenTelemetry export has content modes; choose metadata-only where content is regulated ([observability](lesson:evals-observability)).
- **Output scan**: check responses for PII that should not be shown to this viewer (e.g., another customer's data surfaced by retrieval) — this is also an authorization bug signal.
- **Retention and residency**: what Anthropic retains and where inference runs are covered in [secrets, data privacy and compliance](lesson:sec-secrets-data).

```python title="pseudonymize.py"
import re, uuid

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
CARD = re.compile(r"\b(?:\d[ -]?){13,19}\b")

def pseudonymize(text: str, vault: dict) -> str:
    def sub(kind):
        def _r(m):
            token = f"<{kind}_{uuid.uuid4().hex[:6]}>"
            vault[token] = m.group(0)          # store server-side, scoped to the session
            return token
        return _r
    text = EMAIL.sub(sub("EMAIL"), text)
    text = CARD.sub(sub("CARD"), text)
    return text
```

:::tip Tokens must be meaningful to the model
Use typed placeholders (`<EMAIL_3fa1c2>`) rather than `[REDACTED]`, so Claude can still reason ("send the receipt to the customer's email") and your re-identification step can restore the value where appropriate.
:::

:::key Key takeaways
- Put each control in the right layer: hard rules in code (L3), judgment in the prompt (L2), checks on outputs (L4).
- Programmatic gates and hooks give guarantees; prompt instructions give tendencies. Exams reward the former for consequential rules.
- Haiku 5.5 + structured outputs makes a cheap, calibratable moderator; treat a screen refusal as a block.
- Verify grounding in code (citations present and real), make abstention a first-class outcome, and route deterministic work to tools.
- Assume the system prompt leaks; keep secrets out and monitor rather than over-engineer leak-proofing.
- Refusals are HTTP 200s: instrument them, discard partial output, fall back to a different model on every request path, and fix prompts that trigger `reasoning_extraction`.
- Minimize and pseudonymize PII before the call; never put PII in JSON schemas; redact logs and traces.
:::

```quiz
[
 {
  "q": "A banking assistant occasionally changes account email addresses before completing identity verification, despite a system-prompt rule. What is the most effective fix?",
  "options": [
   "Move the rule to the top of the system prompt and restate it at the end of every user turn",
   "Add five few-shot examples showing verification always happening before any account change",
   "Gate `update_email` in code: return a structured error unless verification succeeded this session",
   "Raise effort to `high` so the model plans the conversation more carefully before acting"
  ],
  "answer": 2,
  "explain": "Ordering constraints with security consequences need programmatic prerequisites. Prompt, example, and effort changes only reduce how often violations happen."
 },
 {
  "q": "Your product streams answers. Occasionally the stream ends with `stop_reason: \"refusal\"` after partial text was shown. What should the client do?",
  "options": [
   "Keep the partial text on screen and append a short apology to it",
   "Retract the partial text, then fall back to another model or a safe message",
   "Retry the identical request on the same model up to three more times",
   "Treat it as an HTTP error, page on-call, and show a generic error page"
  ],
  "answer": 1,
  "explain": "Partial output before a refusal is incomplete and must be discarded. Retrying on the same model usually refuses again; fallback to a different model is the documented pattern. Refusals are HTTP 200 responses, not errors."
 },
 {
  "q": "Requests to Claude Opus 5.5 are declined with `stop_details.category: \"reasoning_extraction\"`. The prompt asks the model to write a `<thinking>` section before its answer. What is the right change?",
  "options": [
   "Enable server-side fallbacks so a different model answers those requests",
   "Drop the instruction; use summarized adaptive thinking and read thinking blocks",
   "Rename the `<thinking>` tag to `<scratchpad>` and keep the rest of the prompt",
   "Prefill the assistant turn with an opening `<thinking>` tag to start the section"
  ],
  "answer": 1,
  "explain": "This category has no recommended fallback; the prompt must change. Reasoning belongs in thinking blocks (`display: \"summarized\"`). Renaming the tag still asks for reasoning in output, and prefill returns a 400 on current models."
 },
 {
  "q": "Which placement of PII is explicitly unsafe even for a HIPAA-enabled organization using structured outputs?",
  "options": [
   "Patient details in the user message content",
   "Patient names listed as `enum` values in the schema",
   "Lab-report PDFs sent inline in the Messages API",
   "Patient history inside a prompt-cached system prompt"
  ],
  "answer": 1,
  "explain": "JSON schemas are compiled into grammars cached separately from message content and do not receive the same PHI protections. Patient-specific information belongs only in message content."
 },
 {
  "q": "A team wants to prevent its proprietary pricing formula, included in the system prompt, from leaking. Which approach does Anthropic recommend first?",
  "options": [
   "Layer several firm 'never reveal this formula' instructions throughout the prompt",
   "Drop the formula if not needed, and monitor and post-process outputs for leaks",
   "Prefill each assistant turn with a reminder not to mention the formula",
   "Base64-encode the formula in the prompt so users cannot recognize it"
  ],
  "answer": 1,
  "explain": "Leak-proofing instructions add complexity and degrade performance. Keep unnecessary proprietary detail out and use output monitoring; prefill is not supported on current models, and encoding is not protection."
 }
]
```

```flashcards
[
  {"front": "Where should a $500 refund limit be enforced?", "back": "In code at the tool boundary (policy check returning a structured is_error result), not in the system prompt."},
  {"front": "Programmatic prerequisite pattern", "back": "Block a tool (e.g., issue_refund) until a prior step (verify_identity) has succeeded in session state; return a recoverable error otherwise."},
  {"front": "Claude Code hook exit code that blocks a tool call", "back": "Exit code 2 from a PreToolUse hook; stderr is fed back to Claude."},
  {"front": "Is a refusal an HTTP error?", "back": "No — HTTP 200 with `stop_reason: \"refusal\"` and a `stop_details` object (category, explanation). Instrument it separately."},
  {"front": "Refusal categories on current models", "back": "cyber, bio, frontier_llm, reasoning_extraction, general_harms (or null)."},
  {"front": "Server-side fallback request shape", "back": "`betas: [\"server-side-fallback-2026-07-01\"]` + `fallbacks: \"default\"` (or an array of up to three models). Beta on Claude API and Claude Models on Google Cloud (Anthropic managed); SDK middleware elsewhere."},
  {"front": "Which model has no server-side fallback or fallback credit?", "back": "Claude Haiku 5.5 — handle its refusal retries client-side."},
  {"front": "Anthropic's first recommendation against prompt leak", "back": "Monitoring and output post-processing; keep unnecessary secrets out of the prompt. Leak-proofing instructions can degrade performance."},
  {"front": "PII rule for structured outputs", "back": "Never put PII/PHI in JSON schema definitions (property names, enum, const, pattern); only in message content."}
]
```
