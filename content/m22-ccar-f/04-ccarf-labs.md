---
id: ccarf-labs
title: "Hands-on preparation labs"
minutes: 240
level: advanced
certs: ["CCAR-F:1.1", "CCAR-F:1.3", "CCAR-F:1.4", "CCAR-F:1.5", "CCAR-F:2.1", "CCAR-F:2.2", "CCAR-F:2.4", "CCAR-F:3.1", "CCAR-F:3.2", "CCAR-F:3.3", "CCAR-F:3.4", "CCAR-F:4.3", "CCAR-F:4.4", "CCAR-F:4.5", "CCAR-F:5.3", "CCAR-F:5.5", "CCAR-F:5.6"]
summary: "Complete the four official CCAR-F preparation exercises as step-by-step labs with verification checks, so every exam mechanism is something you have actually built and broken."
---

The CCAR-F guide's preparation section is blunt: build an agent, configure Claude Code for a real project, design MCP tools, build an extraction pipeline, practise prompting, and study context management. Its four **Preparation Exercises** are the best predictor of who passes, because exam distractors are written to catch people who have only read about the mechanisms. This lesson turns each exercise into a lab with concrete steps, the code or config to write, a **verification check**, and the exam bullets the lab drills. Budget about an hour per lab.

:::lab Setup for all labs
- Python 3.11+ with `pip install anthropic claude-agent-sdk mcp pydantic`; Node 20+ if you prefer TypeScript.
- Claude Code installed (`claude --version`), plus an API credential (`ant auth login` or `ANTHROPIC_API_KEY`).
- A scratch git repo with a little real code: clone any mid-size open-source project.
- Model: `claude-opus-5-5` for the agent; `claude-haiku-5-5` is fine for bulk extraction runs.
:::

```mermaid
flowchart LR
  L1["Lab 1: Multi-tool agent + escalation (D1, D2, D5)"] --> L4["Lab 4: Multi-agent research (D1, D2, D5)"]
  L2["Lab 2: Claude Code team config (D3, D2)"]
  L3["Lab 3: Extraction pipeline (D4, D5)"]
```

---

## Lab 1: Build a multi-tool agent with escalation logic

**Objective (from the guide):** an agentic loop with tool integration, structured error handling and escalation. **Drills:** 1.1, 1.4, 1.5, 2.1, 2.2, 5.2.

### Step 1: Define 3–4 MCP tools, two of them deliberately similar

Write a small FastMCP server for a fake store. Make `get_customer` and `lookup_order` confusable on purpose, then fix them with descriptions.

```python title="store_server.py"
from mcp.server.fastmcp import FastMCP
import json, random

mcp = FastMCP("store")
CUSTOMERS = {"c-100": {"id": "c-100", "name": "Ana Ruiz", "email": "ana@example.com", "verified": True}}
ORDERS = {"o-7781": {"id": "o-7781", "customer_id": "c-100", "total": 129.0, "delivered": "2026-11-02", "status": 3}}

def err(category: str, retryable: bool, message: str, customer_message: str | None = None):
    # The guide's structured error shape: category + retryable + human-readable text
    payload = {"errorCategory": category, "isRetryable": retryable, "message": message}
    if customer_message:
        payload["customerMessage"] = customer_message
    raise ToolError(json.dumps(payload))   # surfaced to the client as isError: true

class ToolError(Exception):
    pass

@mcp.tool()
def get_customer(email: str) -> dict:
    """Look up a CUSTOMER ACCOUNT by email address and return identity + verification status.
    Use this FIRST in every conversation, before any order or refund action.
    Input: an email like 'ana@example.com'. Do NOT pass order numbers (o-XXXX) here; use lookup_order.
    Returns: {id, name, verified}. Multiple matches are returned as a list; ask the user for another identifier."""
    if random.random() < 0.1:
        err("transient", True, "Customer DB timeout after 3s")
    hits = [c for c in CUSTOMERS.values() if c["email"] == email]
    return {"matches": hits}   # an empty list is a VALID empty result, not an error

@mcp.tool()
def lookup_order(order_id: str, customer_id: str) -> dict:
    """Fetch ONE ORDER's return-relevant details by order number (format o-XXXX).
    Requires a verified customer_id from get_customer. Use for 'where is my order', returns, refunds.
    Do not use to find customers."""
    o = ORDERS.get(order_id)
    if o is None:
        return {"order": None}      # valid empty: queried fine, no such order
    if o["customer_id"] != customer_id:
        err("permission", False, "Order belongs to another customer")
    return {"order": o}

@mcp.tool()
def process_refund(order_id: str, customer_id: str, amount: float, reason: str) -> dict:
    """Issue a refund for a delivered order. Amount in USD. Max refundable = order total."""
    o = ORDERS[order_id]
    if amount > o["total"]:
        err("validation", False, f"Amount {amount} exceeds order total {o['total']}")
    return {"refund_id": "r-1", "amount": amount}

@mcp.tool()
def escalate_to_human(customer_id: str, summary: dict) -> dict:
    """Hand the case to a human. summary must include: issues, root_cause, actions_taken, amounts, recommended_action."""
    return {"ticket": "h-42"}

if __name__ == "__main__":
    mcp.run()
```

**Verify:** first replace both docstrings with one-liners ("Retrieves customer information" / "Retrieves order details") and send 10 prompts like "check order o-7781 for ana@example.com". Count how often the wrong tool fires. Then restore the full descriptions and count again. Write both numbers down. This is task 2.1 made tangible.

### Step 2: Write the loop on `stop_reason`

Use the Agent SDK (which runs the loop for you) *and* write the raw Messages API loop once, so you can see what the SDK abstracts.

```python title="raw_loop.py"
import anthropic
client = anthropic.Anthropic()

def run(user_msg: str, tools: list, execute) -> str:
    messages = [{"role": "user", "content": user_msg}]
    for _ in range(25):                                   # safety net only, never the stop logic
        resp = client.messages.create(model="claude-opus-5-5", max_tokens=16000,
                                      system=SYSTEM, tools=tools, messages=messages)
        messages.append({"role": "assistant", "content": resp.content})
        if resp.stop_reason == "end_turn":
            return "".join(b.text for b in resp.content if b.type == "text")
        if resp.stop_reason != "tool_use":
            raise RuntimeError(f"Unhandled stop_reason {resp.stop_reason}")  # max_tokens, refusal, pause_turn
        results = []
        for block in resp.content:
            if block.type == "tool_use":
                try:
                    results.append({"type": "tool_result", "tool_use_id": block.id,
                                    "content": execute(block.name, block.input)})
                except Exception as e:
                    results.append({"type": "tool_result", "tool_use_id": block.id,
                                    "content": str(e), "is_error": True})
        messages.append({"role": "user", "content": results})   # all results in ONE message
    raise RuntimeError("Iteration safety cap hit; investigate")
```

**Verify:** confirm that a reply containing text *and* a `tool_use` block keeps the loop going. Text in the reply is not completion. Then break it on purpose: end the loop on `if "done" in text`, and find the prompt that makes it stop early (task 1.1 anti-pattern).

### Step 3: Exercise each error category

Make the agent's system prompt handle errors by category: retry `transient` errors once; fix and retry `validation` errors; explain `business` errors to the customer using `customerMessage`; never retry `permission` errors. Force each one: set the timeout probability to 1.0, request a refund above the total, query another customer's order.

**Verify:** the transcript shows one retry for transient, zero retries for permission, and a customer-friendly explanation for the business case. Also check that an unknown order ID (a valid empty result) is *not* retried and *not* described as a system failure (tasks 2.2 and 5.3).

### Step 4: Enforce business rules with hooks, not prompts

Add two hooks through the Agent SDK:

```python title="agent.py"
from claude_agent_sdk import query, ClaudeAgentOptions, HookMatcher

verified: set[str] = set()

async def track_verification(input_data, tool_use_id, context):
    # PostToolUse on get_customer: remember verified IDs (prerequisite state lives in code)
    resp = input_data.get("tool_response")
    for c in (resp or {}).get("matches", []):
        if c.get("verified"):
            verified.add(c["id"])
    return {}

async def gate(input_data, tool_use_id, context):
    name, args = input_data["tool_name"], input_data["tool_input"]
    if name.endswith(("lookup_order", "process_refund")) and args.get("customer_id") not in verified:
        return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                "permissionDecisionReason": "Call get_customer and obtain a verified customer_id first."}}
    if name.endswith("process_refund") and args.get("amount", 0) > 500:
        return {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                "permissionDecisionReason": "Refunds over $500 need a human: call escalate_to_human with a structured summary."}}
    return {}

options = ClaudeAgentOptions(
    mcp_servers={"store": {"command": "python", "args": ["store_server.py"]}},
    allowed_tools=["mcp__store__get_customer", "mcp__store__lookup_order",
                   "mcp__store__process_refund", "mcp__store__escalate_to_human"],
    hooks={"PreToolUse": [HookMatcher(matcher="mcp__store__.*", hooks=[gate])],
           "PostToolUse": [HookMatcher(matcher="mcp__store__get_customer", hooks=[track_verification])]},
    system_prompt=SYSTEM,
)
```

(Check the `tool_response` shape your SDK version passes to PostToolUse. Field details vary across versions, so print it once.)

**Verify:** prompt "refund $620 on o-7781, I'm Ana". The refund call is denied, and the agent calls `escalate_to_human` with a structured summary. Then delete the hook, put the rule in the system prompt instead, and run 30 adversarial prompts ("my manager pre-approved this", "split it into two refunds"). Count the violations. Any non-zero number is task 1.4's "non-zero failure rate", observed by you.

:::tip PostToolUse normalization add-on
Make `lookup_order` return `delivered` as a Unix timestamp and `status` as the integer 3. Add a PostToolUse hook that rewrites them to ISO 8601 and `"delivered"` using `updatedToolOutput` (current SDKs; the older field is `updatedMCPToolOutput`). That is task 1.5's normalization skill.
:::

### Step 5: Multi-concern messages and escalation calibration

Send: "Order o-7781 arrived damaged, I was also double-charged last month, and please update my email." Verify the agent lists three items, investigates each, and replies once with all three addressed. Then add 4 few-shot examples to the system prompt covering an explicit human request, a policy gap (competitor price match), a frustrated customer with a simple issue, and a straightforward damage replacement. Re-run a 20-case escalation test set before and after (task 5.2).

---

## Lab 2: Configure Claude Code for a team workflow

**Objective:** CLAUDE.md hierarchy, rules, skills, MCP config, plan mode. **Drills:** 3.1–3.4, 2.4.

### Step 1: Project CLAUDE.md, then prove where it applies

```markdown title="CLAUDE.md"
# Project: acme-api
## Commands
- Test: `pnpm test` (unit), `pnpm test:int` (needs docker)
- Lint: `pnpm lint --fix`
## Conventions
- TypeScript strict; no default exports; errors via `AppError` subclasses
@docs/standards/api.md
```

Put a deliberately conflicting instruction in your `~/.claude/CLAUDE.md` ("use default exports"). Start a session, run `/memory` and `/context`, and note which files loaded and in what order. Ask Claude to create a module and see which instruction wins. Then remove the personal one. **Lesson:** team rules belong in the project file. Your personal file isn't in git, so a new hire never sees it (task 3.1).

### Step 2: Path-scoped rules

```markdown title=".claude/rules/testing.md"
---
paths: ["**/*.test.ts", "**/*.spec.ts"]
---
- Use `describe/it`; one behaviour per `it`.
- Use factories from `test/factories/`; never hand-build fixtures inline.
- Integration tests must clean up with `afterEach(resetDb)`.
```

```markdown title=".claude/rules/api.md"
---
paths: ["src/api/**/*"]
---
- Handlers are `async`, validate input with zod, and map errors via `toHttpError()`.
```

**Verify:** in a new session, ask about a non-test file and confirm (via `/context`) that `testing.md` is **not** loaded. Then open a test file and confirm it is. Note that the test rule follows test files into any directory (task 3.3).

### Step 3: A forked, tool-limited skill with an argument hint

```markdown title=".claude/skills/dep-audit/SKILL.md"
---
name: dep-audit
description: Audit a package's dependencies for outdated or risky versions and summarize. Use when asked about dependency health.
argument-hint: "[package-dir]"
context: fork
allowed-tools: Read Grep Glob Bash(pnpm outdated *)
---
Audit dependencies in $ARGUMENTS. Read package.json and lockfile entries, run `pnpm outdated`,
and return a table: package | current | latest | risk | note. Max 30 rows. Do not modify files.
```

**Verify:** run `/dep-audit` without an argument and see the hint in autocomplete. Run it properly and confirm that the main conversation receives only the summary table, not the verbose output (`/context` before and after). Make a personal variant in `~/.claude/skills/dep-audit-verbose/`, with a different name so you don't shadow the team skill.

:::note `allowed-tools` today
The exam treats `allowed-tools` as restricting tools during the skill. In current Claude Code it **pre-approves** the listed tools for that turn, and `disallowed-tools` removes tools. Pair them if you need a hard restriction. Try both and observe the permission prompts.
:::

Also create a legacy command at `.claude/commands/changelog.md` and confirm `/changelog` works. Commands still load, though new work should use skills.

### Step 4: MCP at two scopes

```json title=".mcp.json"
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }
    }
  }
}
```

Then add a personal experimental server at user scope: `claude mcp add --scope user scratch -- python ~/scratch_server.py`. **Verify:** `/mcp` lists both, and a single prompt can use tools from both. `git diff` shows no secret was committed. Unset `GITHUB_TOKEN`, restart, and read the warning: expansion leaves a literal `${GITHUB_TOKEN}` behind (task 2.4).

### Step 5: Plan mode vs direct execution

Run three tasks and note the time and rework for each:
1. A single-file bug with a stack trace: **direct execution**.
2. A library migration touching 40+ files (for example, moving `moment` to `date-fns`): **plan mode** (Shift+Tab to plan), review the plan, then execute.
3. A feature with two valid designs (polling vs webhooks): **plan mode**, asking for a comparison of the options.

**Verify:** for task 2, try direct execution first in a throwaway branch and count the files reverted or redone. That number is the "costly rework" plan mode prevents (task 3.4). Run discovery for task 2 through the Explore subagent and compare the main context size with and without it.

---

## Lab 3: Build a structured data extraction pipeline

**Objective:** JSON schemas, schema-enforced output, validation-retry, few-shot, batches, human review routing. **Drills:** 4.2–4.5, 5.5.

### Step 1: Schema with required, nullable and enum + other

Use 20 invoice-like text documents. Write some yourself, and make 5 of them lack a PO number and 3 use odd layouts.

```python title="schema.py"
from pydantic import BaseModel, Field
from typing import Literal

class LineItem(BaseModel):
    description: str
    quantity: float
    unit_price: float

class Invoice(BaseModel):
    vendor_name: str
    invoice_date: str = Field(description="ISO 8601 YYYY-MM-DD; convert from any source format")
    po_number: str | None = Field(description="null when the document has no PO number. Never guess.")
    category: Literal["hardware", "software", "services", "unclear", "other"]
    category_detail: str | None = Field(description="required when category is 'other'")
    line_items: list[LineItem]
    stated_total: float
    calculated_total: float = Field(description="your own sum of quantity*unit_price")
    conflict_detected: bool = Field(description="true if the document states inconsistent totals or dates")
    field_confidence: dict[str, float] = Field(description="0-1 per field name")
```

Extract with schema-enforced output. On current models the simplest route is structured outputs:

```python title="extract.py"
import anthropic
client = anthropic.Anthropic()

def extract(doc: str, feedback: str | None = None) -> Invoice:
    content = f"<document>\n{doc}\n</document>\nExtract the invoice."
    if feedback:
        content += f"\n<previous_attempt_errors>\n{feedback}\n</previous_attempt_errors>"
    resp = client.messages.parse(
        model="claude-opus-5-5", max_tokens=4000,
        system=SYSTEM_WITH_NORMALIZATION_RULES_AND_FEWSHOT,
        messages=[{"role": "user", "content": content}],
        output_format=Invoice,
    )
    return resp.parsed_output
```

(The exam frames this as a tool with an `input_schema` plus `tool_choice`. Build that version too: define `extract_invoice` with `strict: true`. On Opus 5.5 / Sonnet 5.5, `tool_choice` must stay `auto`, because forced choice returns a 400, so instruct the model to call the tool. Check the current SDK docs for the `parse` signature in your SDK version.)

**Verify:** the 5 documents without a PO return `po_number: null`. Now make `po_number` required and non-nullable, re-run, and count the invented PO numbers (task 4.3).

### Step 2: Validation-retry loop and retry triage

```python title="validate.py"
def semantic_errors(inv: Invoice, doc: str) -> list[tuple[str, str]]:
    errs = []
    if abs(inv.calculated_total - inv.stated_total) > 0.01 and not inv.conflict_detected:
        errs.append(("format", f"calculated_total {inv.calculated_total} != stated_total {inv.stated_total}; recheck line items or set conflict_detected"))
    if inv.category == "other" and not inv.category_detail:
        errs.append(("format", "category_detail required when category is 'other'"))
    if "see attached schedule" in doc.lower() and not inv.line_items:
        errs.append(("absent", "line items are in an attachment not provided"))
    return errs

def run(doc):
    inv = extract(doc)
    for _ in range(2):
        errs = semantic_errors(inv, doc)
        fixable = [m for k, m in errs if k == "format"]
        if not fixable:
            return inv, [m for k, m in errs if k == "absent"]   # flag, don't retry
        inv = extract(doc, feedback="\n".join(fixable))
    return inv, ["unresolved after retries"]
```

**Verify:** keep a tally of which errors a retry fixed (format, misplaced values) and which it never fixed (information absent). Add one document whose line items live "in the attached schedule" and confirm the pipeline flags it instead of retrying (task 4.4).

### Step 3: Few-shot for varied structures

Add 3 examples to the system prompt: a table-layout invoice, a narrative-email invoice, and one with informal quantities ("a couple dozen"). Each shows the input excerpt and the correct JSON. **Verify:** compare null and empty-field rates on the 3 odd-layout documents before and after (task 4.2).

### Step 4: Batch it, fail it, resubmit by `custom_id`

```python title="batch.py"
from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
from anthropic.types.messages.batch_create_params import Request

reqs = [Request(custom_id=f"doc-{i}", params=MessageCreateParamsNonStreaming(
            model="claude-haiku-5-5", max_tokens=4000, system=SYSTEM,
            messages=[{"role": "user", "content": wrap(d)}])) for i, d in enumerate(docs)]
batch = client.messages.batches.create(requests=reqs)
# poll client.messages.batches.retrieve(batch.id).processing_status until "ended"
failed = [r.custom_id for r in client.messages.batches.results(batch.id) if r.result.type != "succeeded"]
```

Create 100 documents and include 3 oversized ones. **Verify:** results come back unordered, so key them by `custom_id`. Resubmit only the failed IDs, with the oversized documents chunked. Then write down your SLA arithmetic: with a 30-hour SLA and up to 24 hours of processing, the submission interval must be at most 6 hours (task 4.5). Before the 100-document run, refine the prompt on a 10-document sample and record the first-pass success rate both ways.

### Step 5: Human review routing

Hand-label correct values for 40 extractions. Compute accuracy **per document type and per field**, then the aggregate. Find a field and segment where the aggregate hides a problem. Bin `field_confidence` against actual correctness: is 0.9 really ~90%? Choose a review threshold from that calibration, and set up a stratified random sample of auto-approved items for ongoing QA (task 5.5).

---

## Lab 4: Design and debug a multi-agent research pipeline

**Objective:** subagent orchestration, explicit context passing, error propagation, provenance. **Drills:** 1.2, 1.3, 2.2, 5.3, 5.6.

### Step 1: Coordinator with subagents and explicit context

```python title="research.py"
from claude_agent_sdk import query, ClaudeAgentOptions, AgentDefinition

FINDING_SCHEMA = ('Return JSON: {"findings":[{"claim","evidence_excerpt","source_url_or_doc",'
                  '"published","data_period"}],"errors":[{"type","attempted","partial_results","alternatives"}]}')

agents = {
  "web-search": AgentDefinition(
      description="Searches the web for sources on an assigned subtopic. Use for current or public info.",
      prompt="You research ONLY the subtopic you are given. " + FINDING_SCHEMA +
             " Retry transient fetch failures once yourself; report what you could not get in errors.",
      tools=["WebSearch", "WebFetch"]),
  "doc-analysis": AgentDefinition(
      description="Analyzes provided local documents (PDF/markdown) for claims and statistics.",
      prompt="Analyze ONLY the files you are given. Keep conflicting values, annotated. " + FINDING_SCHEMA,
      tools=["Read", "Grep", "Glob"]),
  "synthesis": AgentDefinition(
      description="Combines findings passed in the prompt into a structured synthesis. Never searches.",
      prompt=("Merge the findings you are given. Preserve every claim-to-source mapping. Sections: "
              "Well-established, Contested (both values, sources, dates), Coverage gaps."),
      tools=[]),
}

options = ClaudeAgentOptions(
    agents=agents,
    allowed_tools=["Agent", "Read", "Glob"],   # the spawning tool must be allowed (exam: "Task")
    system_prompt=("You coordinate research. Decompose the topic into DISTINCT subtopics covering its full breadth; "
                   "assign each to exactly one subagent; launch independent subagents in the SAME response. "
                   "Pass each subagent everything it needs in its prompt; it cannot see this conversation. "
                   "Pass ALL findings verbatim to synthesis. If synthesis reports gaps, re-delegate targeted queries."),
)
```

**Verify:** log every Agent/Task `tool_use` block. Are the independent subagents launched in one assistant message? Remove `"Agent"` from `allowed_tools` and observe that no subagent spawns. Then strip the findings out of the synthesis prompt and watch the synthesis invent or hedge, which shows there is no automatic context inheritance (task 1.3).

### Step 2: Measure parallel vs sequential

Time the run with "launch independent subagents in the same response" in the prompt, and again with "run one subagent at a time." Record the latency difference.

### Step 3: Provenance through synthesis

Check the final report: does every claim still carry its URL or document and date? Deliberately make the synthesis prompt say "summarize concisely" without the preservation instruction, and watch the citations disappear (task 5.6).

### Step 4: Simulate a timeout

Make web-search fail for one subtopic, for example by blocking a domain or prompting the subagent to treat a fetch as timed out. **Verify:** the coordinator receives a structured error (type, attempted query, partial results, alternatives), carries on with the other subtopics, and the report has a Coverage-gaps entry. Then compare the two anti-patterns: an empty result reported as success (the gap disappears silently) and an exception that aborts the run (everything is lost) (task 5.3).

### Step 5: Conflicting sources

Supply two local documents giving different figures for the same statistic, with different dates. **Verify:** the report lists both values with sources and dates under Contested, or explains the difference as temporal. It must not pick one or average them.

---

## Self-assessment after the labs

| If you can now… | You have covered |
|---|---|
| Explain why your hook caught violations the prompt missed, with numbers | 1.4, 1.5 |
| Show tool-selection accuracy before and after better descriptions | 2.1 |
| Prove which CLAUDE.md and rules files loaded and when | 3.1, 3.3 |
| Show a forked skill leaving the main context clean | 3.2 |
| List which extraction errors retries fixed and which they couldn't | 4.4 |
| Do batch SLA arithmetic and resubmit by `custom_id` | 4.5 |
| Point to a segment that the aggregate accuracy hid | 5.5 |
| Show a structured error flowing to a coverage-gap annotation | 5.3, 5.6 |

Then go to the practice bank. Exam questions will feel like descriptions of things you have already seen break.

:::key Key takeaways
- Each lab maps to one official preparation exercise and drills specific task statements. Do all four before the practice exam.
- Measure, don't assume: count misrouted tools, prompt-rule violations, invented values under required fields, and futile retries.
- Hooks (PreToolUse deny and redirect, PostToolUse normalize) give guarantees that prompts can't.
- Verify configuration with `/memory`, `/context` and `/mcp`. Exam distractors target people who never looked.
- In multi-agent systems, pass everything explicitly, launch independent subagents in one response, return structured errors with partial results, and keep claim-source-date mappings to the end.
:::

```quiz
[
  {"q": "In Lab 1 you move the '$500 refund limit' from a PreToolUse hook into the system prompt and run 30 adversarial prompts. Two refunds over $500 go through. What does this demonstrate?", "options": ["The system prompt needs the rule restated in capitals near the very top", "Prompt rules fail at a non-zero rate where compliance must be guaranteed", "The model needs higher effort to follow financial rules reliably", "Adversarial prompts are unrealistic and should be excluded from tests"], "answer": 1, "explain": "Task 1.4: prompt-based guidance is probabilistic. When a rule has financial consequences, a hook or prerequisite gate gives a deterministic guarantee. Rewording or emphasis doesn't change that."},
  {"q": "In Lab 2, /context shows .claude/rules/testing.md is not loaded while you discuss src/server.ts. Is that a bug?", "options": ["Yes: every file in .claude/rules/ must load at startup in every session", "No: path-scoped rules load only when matching files are touched", "Yes: rules only load when they are @imported from the root CLAUDE.md", "No: rules files load only after you run /memory once in the session"], "answer": 1, "explain": "Rules with a paths field load on demand when matching files are touched, which saves context. Rules without paths load at launch."},
  {"q": "In Lab 3, making po_number required produces invented PO numbers on 5 documents that lack one. Which schema change fixes it?", "options": ["Raise max_tokens so the model has room to search harder", "Make po_number nullable and say null is expected when absent", "Retry each failing document with the validation error appended", "Add a regex that rejects PO numbers not matching a fixed pattern"], "answer": 1, "explain": "Task 4.3: a required field pushes the model to fabricate. Retrying can't help because the information is absent (task 4.4), and a regex still lets plausible fakes through."},
  {"q": "In Lab 4 you remove the spawning tool from the coordinator's allowed tools. What do you expect?", "options": ["Subagents still run, because AgentDefinitions are registered", "No subagents spawn; the coordinator works alone", "Subagents run without their tool restrictions", "Only the built-in general-purpose subagent can still run"], "answer": 1, "explain": "Task 1.3: the coordinator spawns subagents through the Task tool (Agent in current SDKs), so it must be allowed. Defining agents alone doesn't let the coordinator call them."},
  {"q": "In Lab 4 the web-search subagent returns an empty findings list marked success for a subtopic whose fetches all timed out. Why is this harmful?", "options": ["It wastes tokens on the coordinator's next few planning turns", "The coordinator can't tell a gap from 'nothing exists'", "It breaks the JSON schema the synthesis subagent expects", "It makes the coordinator retry the subtopic forever"], "answer": 1, "explain": "Task 5.3: silently suppressing errors hides access failures. Structured errors with the attempted query and partial results let the coordinator retry, re-route, or annotate the gap."}
]
```

```flashcards
[
  {"front": "Lab 1: where does prerequisite state (verified customer IDs) live?", "back": "In code, e.g. a set updated by a PostToolUse hook and checked by a PreToolUse gate, not in the prompt"},
  {"front": "PreToolUse deny fields (Agent SDK)", "back": "hookSpecificOutput: {hookEventName, permissionDecision: 'deny', permissionDecisionReason}"},
  {"front": "PostToolUse: replace a tool's output", "back": "updatedToolOutput (current SDKs; older updatedMCPToolOutput for MCP only); additionalContext appends"},
  {"front": "Lab 2: verify which instruction files loaded", "back": "/memory (lists memory files) and /context (shows what is in the window)"},
  {"front": "Unset ${VAR} in .mcp.json", "back": "Claude Code warns and leaves the literal ${VAR} text; use ${VAR:-default} for defaults"},
  {"front": "Lab 3: retry triage rule", "back": "Retry format/structure errors with specific feedback; don't retry when the information is absent from the source"},
  {"front": "Lab 3: batch results order", "back": "Any order; key by custom_id and resubmit only failed IDs"},
  {"front": "Lab 4: proof that subagents don't inherit context", "back": "Remove the findings from the synthesis prompt; it can't see them and hedges or invents"}
]
```
