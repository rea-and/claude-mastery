---
id: agents-loop-design
title: "Designing the agent loop"
minutes: 35
level: advanced
certs: ["CCAR-F:1.1", "CCAR-F:1.4", "CCAR-F:1.6", "CCDV-F:agents", "CCAR-P:solution-design"]
summary: "Implement a correct stop_reason-driven agent loop, choose stop conditions and safety caps, enforce prerequisites in code rather than prompts, and design structured handoffs, human checkpoints and long-horizon progress tracking."
---

An agent is a loop. The loop is easy to write and easy to get subtly wrong, and those subtle errors cause most production incidents. Examples: a loop that ends when the model says "done", a loop that runs to an arbitrary turn cap, a refund tool callable before identity is verified, an escalation that hands a human nothing but "please help". This lesson covers the control layer around the model: what continues the loop, what stops it, what code must guarantee rather than hope for, and how work passes to humans and to future sessions.

## The canonical loop: gather context, act, verify

Anthropic describes the agent loop as three repeating phases:

1. **Gather context.** Search, read files, query systems, or use subagents that return condensed results. Agentic search with tools like `grep` and `glob` usually beats preloading everything ([RAG vs agentic search](lesson:ctx-rag)).
2. **Take action.** Call tools, run code, edit files, call APIs. Tools are the agent's primary actions, so design them for the most frequent, highest-value operations ([tool design](lesson:tools-design)).
3. **Verify work.** Check the output against ground truth: run tests or a linter, validate against a schema, compare with a rule set, or ask an independent model with a rubric. Agents that can check their own work catch mistakes before they compound.

Then repeat. Verification is the phase most often left out, and it is what makes long autonomous runs viable.

```mermaid
flowchart LR
  G["Gather context"] --> A["Take action"] --> V["Verify work"]
  V -->|"not done / failed check"| G
  V -->|"verified complete"| D[Done]
```

## The loop at the API level: stop_reason drives control flow

On the Messages API the model doesn't run your tools. It returns a response with a `stop_reason`, and your loop dispatches on it:

| `stop_reason` | Meaning | Loop action |
|---|---|---|
| `tool_use` | Claude requested one or more tools | Execute **every** `tool_use` block, append results, call again |
| `end_turn` | Claude finished its turn | Exit the loop; the final answer is in the content |
| `pause_turn` | A long server-tool turn paused | Send the conversation back unchanged to let it continue |
| `max_tokens` | Output hit `max_tokens` | Not completion. Raise the limit or continue; never treat it as done |
| `refusal` | Safety refusal | Handle explicitly (fallback, escalate) |

Error handling for these is covered in [errors and limits](lesson:api-errors-limits). SDK tool runners automate this loop ([tool runner and manual loops](lesson:tools-runner-loops)). Write it once by hand anyway, because the exam tests the mechanics.

```python title="loop.py"
import anthropic, json

client = anthropic.Anthropic()

def run_agent(user_msg: str, tools: list, dispatch, system: str,
              max_iterations: int = 40) -> str:
    messages = [{"role": "user", "content": user_msg}]
    for i in range(max_iterations):                   # safety valve, NOT the stop signal
        resp = client.messages.create(
            model="claude-opus-5-5", max_tokens=16000,
            system=system, tools=tools, messages=messages,
        )
        # 1. Always append the assistant turn verbatim (tool_use blocks, thinking included)
        messages.append({"role": "assistant", "content": resp.content})

        if resp.stop_reason == "end_turn":
            return "".join(b.text for b in resp.content if b.type == "text")

        if resp.stop_reason == "pause_turn":
            continue                                  # resend so the server tool can finish

        if resp.stop_reason == "tool_use":
            results = []
            for block in resp.content:                # may be several parallel calls
                if block.type != "tool_use":
                    continue
                try:
                    out = dispatch(block.name, block.input)
                    results.append({"type": "tool_result", "tool_use_id": block.id,
                                    "content": json.dumps(out)})
                except ToolError as e:
                    results.append({"type": "tool_result", "tool_use_id": block.id,
                                    "is_error": True, "content": json.dumps(e.to_dict())})
            # 2. ALL results go back in ONE user message, matched by tool_use_id
            messages.append({"role": "user", "content": results})
            continue

        raise AgentStopped(f"unexpected stop_reason={resp.stop_reason}", messages)
    raise AgentStopped("iteration cap reached; escalate with transcript", messages)
```

Two mechanics the exam checks:

- **Tool results are appended to the conversation history.** The API is stateless, so the next request must carry the assistant's `tool_use` turn *and* a user turn containing the matching `tool_result` blocks. That accumulated history is how the model reasons about its next action.
- **Several tool calls in one response are parallel requests.** Execute all of them and return every result in a single user message. Dropping one, or splitting them across messages, breaks the pairing.

### Termination anti-patterns

:::pitfall Three ways to stop a loop wrong
1. **Parsing natural language for completion.** For example, `if "task complete" in text.lower(): break`. The model may say "complete" while asking a question, or finish without saying it. `stop_reason` is the structured signal.
2. **An arbitrary iteration cap as the primary stop.** `for _ in range(5)` silently truncates legitimate long tasks and lets hopeless ones burn five turns. Caps are circuit breakers. Hitting one is an abnormal exit that should be logged and escalated, never reported as success.
3. **Treating "the response contains text" as done.** Claude often writes text *and* tool calls in the same response ("Let me check the order..."). If you break on text, you skip the requested tools.
:::

:::exam Loop mechanics on CCAR-F 1.1
Correct: continue while `stop_reason == "tool_use"`, terminate on `"end_turn"`, append tool results to history between iterations. Distractors: checking for an assistant text block, regex on "done", and "set max_iterations to 10 and stop there". If an answer makes the iteration cap the *primary* stopping mechanism, it is wrong.
:::

## Stop conditions: a layered design

A production loop has one normal exit and several abnormal ones:

| Layer | Mechanism | Outcome |
|---|---|---|
| **Normal** | Model ends its turn (`end_turn`) after verification passes | Success path |
| **Verification-gated** | Your code checks an objective condition (tests green, schema valid, outcome grader satisfied) before accepting `end_turn` | If it fails, inject the failure as feedback and continue |
| **Budget caps** | Max turns, max dollars, max wall-clock, max tokens | Abnormal exit: return partial results and escalate |
| **No-progress detector** | Same tool and same arguments N times, or no new information in K turns | Abnormal exit: escalate with what was tried |
| **Human interrupt** | Operator cancels | Persist state for resume |

```python title="verification_gate.py"
if resp.stop_reason == "end_turn":
    check = run_tests()                                # ground truth, not the model's claim
    if check.passed:
        return final_text(resp)
    messages.append({"role": "user", "content":
        f"Tests still failing:\n{check.summary}\nFix before finishing."})
    continue
```

In the [Agent SDK](lesson:agents-agent-sdk) these caps are `max_turns` and `max_budget_usd`, and hitting them yields a `ResultMessage` with subtype `error_max_turns` or `error_max_budget_usd`. In [Managed Agents](lesson:agents-managed) it is a session `budget`, and the session pauses with `stop_reason: budget_reached`. Either way, design the caller to treat these as "partial, needs attention".

## Model-driven vs code-driven control

The core design decision in every loop is **who decides the next step**.

| | Model-driven | Code-driven (pre-configured) |
|---|---|---|
| Next action chosen by | Claude, reasoning over context and tool results | Your decision tree or fixed tool sequence |
| Strength | Adapts to discoveries, handles the long tail | Deterministic, auditable, testable |
| Weakness | Probabilistic: non-zero rate of skipping or misordering steps | Brittle on cases the tree didn't anticipate |
| Use for | Investigation, open-ended tasks, choosing among tools | Compliance-critical ordering, regulated steps, money movement |

The mature answer is **hybrid**. Let the model drive exploration and tool choice, and put **deterministic gates** around the few transitions where an error is unacceptable.

## Enforcing prerequisites: programmatic gates beat prompt instructions

Suppose your system prompt says "Always verify the customer with `get_customer` before any refund." Production logs show the agent skips it 2% of the time when the customer volunteers an order number. You can rewrite the prompt, add bold text, or add few-shot examples, and the rate drops, but it never reaches zero. **Prompt instructions are probabilistic.** When the requirement is deterministic (identity before financial operations, approval before deletion), **enforce it in code**.

```mermaid
sequenceDiagram
  participant C as Claude
  participant G as Gate (your code)
  participant T as Tools
  C->>G: tool_use process_refund(order 812, $120)
  G->>G: state.verified_customer_id set?
  alt not verified
    G-->>C: tool_result is_error: "PREREQUISITE_MISSING: call get_customer and verify identity first"
  else verified and order belongs to customer
    G->>T: execute refund
    T-->>C: tool_result success
  end
```

```python title="gated_dispatch.py"
class CaseState:
    def __init__(self):
        self.verified_customer_id: str | None = None
        self.order_owner: dict[str, str] = {}

def dispatch(name: str, args: dict, state: CaseState):
    if name == "get_customer":
        cust = crm.lookup(args["email"], args.get("zip"))
        if len(cust) > 1:                       # ambiguity: ask, don't guess
            return {"status": "multiple_matches", "count": len(cust),
                    "next_step": "Ask the customer for an additional identifier (order number or phone)."}
        if cust and cust[0].identity_verified:
            state.verified_customer_id = cust[0].id
        return cust[0].to_dict() if cust else {"status": "not_found"}

    if name in ("lookup_order", "process_refund") and not state.verified_customer_id:
        raise ToolError("PREREQUISITE_MISSING", retryable=False,
                        message="Verify the customer with get_customer before order operations.")

    if name == "process_refund":
        if state.order_owner.get(args["order_id"]) != state.verified_customer_id:
            raise ToolError("OWNERSHIP_MISMATCH", retryable=False,
                            message="Order does not belong to the verified customer.")
        if args["amount"] > 500:
            return escalate(state, reason="refund_over_limit", amount=args["amount"])
        return payments.refund(args["order_id"], args["amount"])
    ...
```

Three properties make this a good gate:

- **It blocks downstream calls until the prerequisite has actually returned** a verified ID, rather than checking whether the model "mentioned" verification.
- **The error is informative.** It tells the model which step is missing so it can recover in the same loop ([structured error responses](lesson:tools-design)).
- **Policy limits redirect rather than just fail.** An over-limit refund becomes an escalation workflow.

In the Agent SDK the same gate is a `PreToolUse` hook returning `permissionDecision: "deny"`. In Claude Code it is a hook in settings ([Agent SDK hooks](lesson:agents-agent-sdk), [Claude Code hooks](lesson:cc-hooks)).

:::exam The most-tested principle on CCAR-F
"When a specific tool sequence is required for critical business logic, programmatic enforcement provides deterministic guarantees that prompt-based approaches cannot." When the consequences are financial, legal or safety-related:
- **Wrong:** strengthen the system prompt, add few-shot examples, or add "IMPORTANT" in capitals. These improve the odds but stay probabilistic.
- **Wrong:** a routing classifier that enables tool subsets. That controls availability, not ordering.
- **Right:** a prerequisite gate or hook that blocks `process_refund` until `get_customer` has returned a verified ID.
Few-shot examples *are* the right first move when the problem is judgment (for example, when to escalate), not a hard ordering rule.
:::

## Decomposing multi-concern requests

A customer writes: "My order 4411 arrived damaged, I was also double-charged in March, and please update my shipping address." That is three concerns. A loop that handles them as one blob drops one about a third of the time. Better structure:

1. **Decompose** into distinct items: damage claim, billing dispute, address change. Record them in a case-facts block that sits outside summarized history ([long context](lesson:ctx-long-context)).
2. **Investigate each in parallel** using the shared verified context. Claude can emit several `tool_use` blocks in one response (`lookup_order(4411)`, `get_charges(month="03")`), and your loop runs them concurrently.
3. **Synthesize one resolution** that addresses every item explicitly, with each item's status.

```text title="system prompt excerpt"
When a message contains several issues, first list them as numbered items.
Investigate items in parallel where they don't depend on each other.
Your final reply must address every item by number with its resolution or next step.
```

## Handoffs: structured, self-contained, actionable

A handoff transfers responsibility to a human or another agent. The receiver usually **does not have the transcript**: a human agent in a ticket queue, a back-office specialist, a downstream system. So the handoff payload must stand on its own.

Make escalation a **tool with a schema** rather than free text. The schema forces completeness, and your code can route on its fields.

```python title="escalate_tool.py"
ESCALATE_TOOL = {
  "name": "escalate_to_human",
  "description": ("Hand the case to a human agent who CANNOT see this conversation. "
                  "Use when: the customer explicitly asks for a human; policy is silent or ambiguous "
                  "for this request; a refund exceeds your limit; or you cannot make progress. "
                  "Include everything the human needs to act without re-asking the customer."),
  "input_schema": {
    "type": "object",
    "properties": {
      "customer_id":   {"type": "string"},
      "reason":        {"type": "string", "enum": ["customer_requested", "policy_gap",
                         "over_limit", "no_progress", "suspected_fraud", "other"]},
      "issue_summary": {"type": "string", "description": "2-4 sentences, facts only"},
      "root_cause":    {"type": "string", "description": "What you determined, or 'unknown'"},
      "facts":         {"type": "object", "description": "order IDs, amounts, dates, statuses verbatim"},
      "actions_taken": {"type": "array", "items": {"type": "string"}},
      "recommended_action": {"type": "string"},
      "customer_expectation": {"type": "string", "description": "What the customer asked for, in their words"}
    },
    "required": ["customer_id", "reason", "issue_summary", "facts", "recommended_action"]
  }
}
```

Good handoffs carry **customer and case identifiers, root-cause analysis, exact transactional facts (amounts, dates, order IDs), what was already tried, and a recommended action**. The criteria for *when* to escalate (explicit requests, policy gaps, no progress, not sentiment) are covered in [reliability](lesson:agents-reliability).

Agent-to-agent handoffs follow the same rule. A subagent doesn't inherit the coordinator's context, so the task message must include the paths, constraints, prior findings and output format it needs ([multi-agent architecture](lesson:agents-multi-agent)).

## Human-in-the-loop checkpoints

Put humans where their judgment is worth the latency:

| Checkpoint | When | Implementation |
|---|---|---|
| **Plan approval** | Before a long or expensive run, or multi-file changes | Agent writes a plan, then pauses for approval (plan mode in [Claude Code](lesson:cc-explore-plan-code)) |
| **Action approval** | Irreversible or external actions: send, pay, delete, deploy | Tool-level confirmation. SDK `can_use_tool` or `ask` decisions; Managed Agents `always_ask` |
| **Exception review** | Policy gaps, low-confidence extractions | Escalation queue with structured handoff |
| **Output review** | Before publishing | Reviewer gate on the artifact |

Design principles:

- **Gate by reversibility, not by tool count.** Reads run freely; writes to external systems need approval.
- **Make approvals cheap to grant.** Show the exact action, typed arguments and a diff. A dedicated tool such as `send_email(to, subject, body)` is easy to render and gate. `bash -c "curl ..."` is not.
- **Asynchronous approvals need persisted state.** If a human answers hours later, the loop must resume from saved state, not from a process still in memory.
- An automated permission classifier (Managed Agents `auto`, Claude Code auto mode) is **not** a human checkpoint. If a person must see a call before it runs, require explicit approval.

## Long-horizon tasks: progress files and fresh contexts

Work that spans many context windows (build an app, migrate a codebase) fails in predictable ways. The agent tries to do everything at once and runs out of context mid-feature. Or a later session sees partial progress and declares victory early. Anthropic's harness for long-running agents addresses both with **externalized state**:

- **An initializer session** sets up the environment: an `init.sh` to start the dev server, a **feature list** file (JSON, every feature initially marked failing), a **progress file** such as `claude-progress.txt`, and an initial git commit.
- **Each later session** reads the progress file and git log, runs a basic end-to-end check that the app still works, picks **one** incomplete feature, implements it, verifies it end to end, updates the progress file and feature list, and commits with a descriptive message.
- **Git is the checkpoint mechanism.** A broken session can be reverted, and the log is a high-signal history.
- **Status changes only after verification.** A feature flips to passing only after it is tested the way a user would use it.

```json title="features.json (excerpt)"
[
  {"id": "auth-01", "description": "User can sign up with email and password", "passes": true},
  {"id": "cart-03", "description": "Removing last item shows empty-cart state", "passes": false,
   "notes": "Blocked: cart API returns 500 on empty cart; see progress file 2026-11-27"}
]
```

This is the same idea as the exam's scratchpad and manifest patterns. **Persist key findings and state to a known location so they survive context resets and crashes, and inject them into the next session's initial context** rather than relying on a long, degraded transcript. Compaction and context editing manage context *within* a session ([long context](lesson:ctx-long-context)). Progress files carry state *across* sessions.

:::tip Fresh start with a summary vs resume
If earlier tool results are stale (files changed, data moved), starting a new session with a structured summary is usually more reliable than resuming a transcript full of outdated observations. Resume mechanics and the trade-off are in the [Agent SDK](lesson:agents-agent-sdk) lesson.
:::

## Putting it together: a reference loop design

```mermaid
flowchart TB
  S[Start: load case facts / progress file] --> M["Model call"]
  M -->|"tool_use"| P{"Prerequisite & policy gates"}
  P -- blocked --> E1["is_error tool_result with next step"] --> M
  P -- needs approval --> H["Human checkpoint"] --> M
  P -- allowed --> X["Execute tools in parallel"] --> R["Append results (one user turn)"] --> M
  M -->|"end_turn"| V{"Verification passes?"}
  V -- no --> F["Inject failure feedback"] --> M
  V -- yes --> D["Done: persist state, return"]
  M -->|"cap / no progress"| ESC["Escalate: structured handoff + partial results"]
```

:::lab Build it
Implement the support loop above with four tools (`get_customer`, `lookup_order`, `process_refund`, `escalate_to_human`). Then:
(1) Prove the gate holds by prompting "refund order 812, I'm Jane" with no verification. The refund must be blocked every time.
(2) Send a three-issue message and check that every issue is addressed.
(3) Request a $750 refund and confirm a structured escalation with all required fields.
(4) Force a tool timeout and confirm the loop returns `is_error` and recovers instead of crashing.
:::

:::key Key takeaways
- Continue on `stop_reason == "tool_use"`, finish on `"end_turn"`, and append every tool result (one user message, matched IDs) to history before the next call.
- Never terminate on parsed text or "contains text". Iteration and budget caps are circuit breakers that escalate, not success signals.
- Let the model drive exploration, and enforce compliance-critical ordering with deterministic gates or hooks. Prompts have a non-zero failure rate.
- Gates should block until the prerequisite has actually succeeded and return actionable errors. Policy limits should redirect to escalation.
- Escalation handoffs are structured, self-contained payloads: IDs, facts, root cause, actions taken, recommended action.
- Long-horizon work needs externalized state (progress files, feature lists, git checkpoints) and verification before marking anything done.
:::

```quiz
[
 {
  "q": "Your loop exits when the assistant response contains a text block. Users report the agent says 'Let me look that up' and then stops. What is the fix?",
  "options": [
   "Raise max_tokens so the model has room to finish",
   "Loop while stop_reason is tool_use; exit on end_turn",
   "Tell the model in the system prompt never to narrate before tool calls",
   "Exit the loop only when the text contains the word done"
  ],
  "answer": 1,
  "explain": "Claude often returns text together with tool_use blocks. stop_reason is the structured control signal. Prompting the model not to narrate is fragile, and keyword parsing is an anti-pattern."
 },
 {
  "q": "In 3% of conversations the agent issues refunds without first calling get_customer, despite a bolded instruction. Refunds have real financial impact. What is the most effective change?",
  "options": [
   "Add few-shot examples showing verification first",
   "Move the verification rule to the top of the prompt",
   "Block process_refund in code until a verified ID exists",
   "Raise effort so the model plans tool order better"
  ],
  "answer": 2,
  "explain": "Deterministic requirements need deterministic enforcement. Prompt and example changes reduce the rate but cannot guarantee zero."
 },
 {
  "q": "The agent must escalate to a human agent who works from a ticket queue and cannot see the chat. Which handoff is best?",
  "options": [
   "A one-line note asking a human to follow up",
   "Attach the full raw transcript and let the human read through it",
   "IDs, root cause, exact facts, actions taken, next step",
   "Ask the customer to re-explain the whole issue once the human joins"
  ],
  "answer": 2,
  "explain": "Structured, self-contained handoffs let the human act immediately. Raw transcripts are slow to digest, and re-asking the customer is a poor experience."
 },
 {
  "q": "What is the correct role of a max-iterations cap in an agent loop?",
  "options": [
   "It is the primary completion signal for the loop",
   "A circuit breaker; hitting it means abnormal exit",
   "It makes the agent faster by forcing quicker decisions",
   "It is unnecessary once the model is capable enough"
  ],
  "answer": 1,
  "explain": "Completion comes from end_turn, ideally gated by verification. Caps protect against runaway loops, and hitting one means partial work that needs attention."
 },
 {
  "q": "Claude returns one response with three tool_use blocks. How should the results be returned?",
  "options": [
   "Three user messages, one tool_result each",
   "Return only the first result; Claude will re-request the remaining ones",
   "One user turn with three tool_result blocks by ID",
   "Merge all three outputs into a single text block in the next user turn"
  ],
  "answer": 2,
  "explain": "Parallel tool calls are answered together in one user turn, paired by tool_use_id."
 },
 {
  "q": "A long-running coding agent keeps declaring the project finished after a few sessions while features are missing. What harness change addresses this most directly?",
  "options": [
   "Move to a model with a larger context window so everything fits",
   "A feature list, all failing, flipped only after verification",
   "Add a stronger instruction telling the agent to keep going until done",
   "Run every session in parallel so features finish at the same time"
  ],
  "answer": 1,
  "explain": "Externalized, verified progress state stops premature victory and lets each fresh session see exactly what remains."
 }
]
```

```flashcards
[
  {"front": "stop_reason that continues the loop", "back": "tool_use: execute every tool_use block, append results in one user turn, call again."},
  {"front": "stop_reason that ends the loop normally", "back": "end_turn, ideally confirmed by a verification check such as tests or a schema."},
  {"front": "Three termination anti-patterns", "back": "Parsing natural language ('done'), an arbitrary iteration cap as the primary stop, and treating the presence of text as completion."},
  {"front": "Gather, act, verify", "back": "The canonical agent loop: gather context, take action, verify the work, then repeat."},
  {"front": "Why programmatic gates over prompts for refunds?", "back": "Prompt compliance is probabilistic with a non-zero failure rate. Gates and hooks give deterministic guarantees."},
  {"front": "Required content of a human handoff", "back": "Customer or case ID, issue summary, root cause, exact facts (amounts, dates, IDs), actions taken, recommended action. Written for a receiver who has no transcript."},
  {"front": "Model-driven vs code-driven control", "back": "Model-driven: Claude picks the next tool from context (adaptive). Code-driven: a predefined decision tree or sequence (deterministic). Production uses a hybrid."},
  {"front": "Long-horizon harness artifacts", "back": "init script, feature list (all failing at first), progress file, and git commits per feature, with status changed only after end-to-end verification."}
]
```
