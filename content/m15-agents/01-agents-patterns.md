---
id: agents-patterns
title: "Workflows vs agents: the building blocks"
minutes: 30
level: intermediate
certs: ["CCAR-F:1.6", "CCAR-F:1.2", "CCDV-F:agents", "CCAR-P:solution-design"]
summary: "Choose between a single augmented LLM call, one of the five workflow patterns, or an autonomous agent, and defend the choice in terms of task complexity, value, viability and cost of error."
---

Most failed "agent" projects are not model failures. They are architecture failures: someone built an autonomous loop for a problem a three-step pipeline would have solved more cheaply and more reliably. Or they hard-coded a pipeline for open-ended work that needed the model to decide its own next step. This lesson gives you the vocabulary Anthropic uses (from the engineering post *Building effective agents*), the five composable workflow patterns, and a decision procedure for when an autonomous agent is worth its cost. Every later lesson in this module builds on these blocks.

## Two families of agentic systems

Anthropic uses **agentic systems** as the umbrella term and splits it in two:

- **Workflows**: LLMs and tools orchestrated through **predefined code paths**. Your code decides the sequence. The model fills in each step.
- **Agents**: the LLM **dynamically directs its own process and tool usage** and keeps control over how it does the task. The model decides the sequence. Your code provides tools, guardrails and a loop.

This is a spectrum of who holds control flow, not a binary of good and bad.

```mermaid
flowchart LR
  A["Single augmented LLM call"] --> B["Workflow: fixed code paths"]
  B --> C["Agent: model-directed loop"]
  A -.- N1["Cheapest, most predictable"]
  C -.- N2["Most flexible, costliest, hardest to test"]
```

Moving right buys flexibility on open-ended problems. You pay for it in latency, tokens, variance and debugging difficulty. **Start at the left and move right only when evals show the simpler design falls short.** This is the most important rule in the module, and the exams reward it constantly.

## The building block: the augmented LLM

Every pattern below composes one unit: an LLM given **retrieval**, **tools** and **memory**. The model generates its own search queries, chooses tools and decides what to keep. Two things matter when you build this unit:

1. **Tailor the augmentations to the use case.** A support model needs `lookup_order`, not a generic `http_get`.
2. **Give the model an easy, well-documented interface.** Anthropic calls this the agent-computer interface (ACI) and says it deserves as much care as a human UI. Tool naming, descriptions and error shapes are covered in [tool design](lesson:tools-design). MCP is one standard way to supply the augmentations ([MCP architecture](lesson:mcp-architecture)).

Often a single augmented call, with good retrieval and a few in-context examples, is the whole solution. Try that first.

## Pattern 1: Prompt chaining

Break the task into a **fixed sequence** of steps. Each LLM call processes the previous call's output. Between steps you can insert **programmatic gates**: deterministic checks that stop or redirect the chain.

```mermaid
flowchart LR
  In[Input] --> L1["LLM 1: outline"] --> G{"Gate: outline meets criteria?"}
  G -- pass --> L2["LLM 2: draft"] --> L3["LLM 3: translate"] --> Out[Output]
  G -- fail --> X[Stop or retry]
```

**Use it when** the task decomposes cleanly into fixed subtasks. You trade latency for accuracy, because each call has an easier, narrower job.

**Examples:** generate marketing copy, then translate it. Write an outline, check it against criteria, then write the document. In code review, analyse each file on its own, then run a cross-file integration pass. That last example is a CCAR-F favourite, covered in depth in [multi-agent architecture](lesson:agents-multi-agent).

```python title="chain.py"
import anthropic

client = anthropic.Anthropic()

def call(prompt: str, model: str = "claude-sonnet-5-5") -> str:
    r = client.messages.create(
        model=model, max_tokens=4096,
        messages=[{"role": "user", "content": prompt}],
    )
    return r.content[0].text

def outline_gate(outline: str) -> bool:
    # Deterministic gate: cheap code, not another LLM opinion
    sections = [l for l in outline.splitlines() if l.startswith("## ")]
    return 3 <= len(sections) <= 8 and "## Risks" in outline

outline = call(f"Write a markdown outline (## headings) for a design doc: {spec}")
if not outline_gate(outline):
    raise ValueError("Outline failed structural gate; not drafting")
draft = call(f"Write the full design doc following this outline exactly:\n{outline}")
```

Mechanics of chaining, self-correction chains and context hand-off between steps are in [prompt chaining and context](lesson:prompt-chaining-context). Here the point is architectural: **the sequence is known in advance and lives in your code.**

## Pattern 2: Routing

Classify the input, then send it to a specialised downstream prompt, tool set or model. Separating concerns lets each branch be optimised on its own. Without routing, tuning the prompt for refunds can degrade technical-support answers.

```mermaid
flowchart LR
  In[Request] --> R["Router: claude-haiku-5-5"]
  R -- billing --> B["Billing prompt + billing tools"]
  R -- technical --> T["Tech prompt + docs retrieval"]
  R -- general --> G["claude-haiku-5-5 FAQ prompt"]
```

**Use it when** there are distinct categories that are better handled separately, and you can classify them accurately with an LLM or a classical classifier.

Routing is also the main **cost lever** among the patterns. Send easy or common queries to `claude-haiku-5-5` and hard ones to `claude-opus-5-5` (see [cost and latency](lesson:ctx-cost-latency)).

```python title="router.py"
import json

ROUTES = {"billing", "technical", "account", "other"}

def route(ticket: str) -> str:
    r = client.messages.create(
        model="claude-haiku-5-5", max_tokens=200,
        system="Classify the support ticket. 'other' is for anything not clearly in a category.",
        messages=[{"role": "user", "content": ticket}],
        output_config={"format": {"type": "json_schema", "schema": {
            "type": "object",
            "properties": {"category": {"type": "string", "enum": sorted(ROUTES)}},
            "required": ["category"], "additionalProperties": False}}},
    )
    return json.loads(r.content[0].text)["category"]
```

The schema enum with an `other` escape hatch keeps the router from inventing categories ([structured outputs](lesson:api-structured-outputs)).

:::pitfall Routing that hides tools instead of fixing ordering
Routing chooses *which* specialist handles a request. It is not a tool for enforcing *order* inside one workflow. If the problem is "the agent skips identity verification before refunds", a router that hides tools by request type solves the wrong problem. You need a programmatic prerequisite gate ([agent loop design](lesson:agents-loop-design)).
:::

## Pattern 3: Parallelization (sectioning and voting)

Run several LLM calls at the same time and aggregate the results in code. There are two variants:

| Variant | What runs in parallel | Aggregation | Example |
|---|---|---|---|
| **Sectioning** | *Different* independent subtasks | Concatenate or merge | One call answers the user while a second screens the input for policy violations. Separate calls evaluate separate rubric dimensions. |
| **Voting** | The *same* task, several times or with varied prompts | Majority, threshold or any-flag | Several independent vulnerability reviews of one diff, where any flag triggers human review. Content moderation with a vote threshold. |

**Use it when** subtasks are independent (for speed), or when several perspectives raise confidence. LLMs do better when each consideration gets its own call with focused attention, rather than one call juggling five concerns.

```python title="parallel_review.py"
import asyncio, anthropic

aclient = anthropic.AsyncAnthropic()
ASPECTS = ["security", "performance", "error handling", "API compatibility"]

async def review(diff: str, aspect: str) -> dict:
    r = await aclient.messages.create(
        model="claude-sonnet-5-5", max_tokens=2048,
        system=f"You review diffs ONLY for {aspect}. Report findings as file:line plus reason. "
               "Say NONE if there are none.",
        messages=[{"role": "user", "content": diff}],
    )
    return {"aspect": aspect, "findings": r.content[0].text}

async def sectioned_review(diff: str) -> list[dict]:
    return await asyncio.gather(*(review(diff, a) for a in ASPECTS))
```

:::tip Guardrails as a parallel section
Running a cheap screening call *in parallel* with the main response usually works better than asking one call to both answer and police itself. Each call has a single objective, and the screen adds almost no latency. Guardrail design is covered in [guardrails](lesson:sec-guardrails).
:::

## Pattern 4: Orchestrator-workers

A central LLM **dynamically** breaks the task into subtasks, delegates them to workers and synthesises the results. This looks like parallelization, but the key difference is that **the subtasks are not known in advance.** The orchestrator decides them from the specific input.

```mermaid
flowchart TB
  In[Task] --> O["Orchestrator: claude-opus-5-5"]
  O -->|"subtask chosen at runtime"| W1["Worker"]
  O -->|"subtask chosen at runtime"| W2["Worker"]
  O -->|"subtask chosen at runtime"| W3["Worker"]
  W1 --> S["Orchestrator synthesizes"]
  W2 --> S
  W3 --> S
  S --> Out[Result]
```

**Use it when** you can't predict the subtasks. Examples: a coding change whose set of files to edit depends on the request, or research where the sources to consult depend on what the first searches turn up.

This pattern is the seed of multi-agent architecture. When workers become full agents with their own loops and context windows, you have the coordinator-subagent (hub-and-spoke) design analysed in [multi-agent architecture](lesson:agents-multi-agent).

## Pattern 5: Evaluator-optimizer

One call generates. Another evaluates against criteria and returns feedback. The loop repeats until the evaluator is satisfied or an iteration limit is hit.

```mermaid
flowchart LR
  G["Generator"] -->|"candidate"| E["Evaluator with rubric"]
  E -->|"feedback: criteria failed"| G
  E -->|"accepted"| Out[Output]
```

**Use it when** two conditions both hold. First, there are clear evaluation criteria. Second, iteration measurably helps: a human's feedback would improve the output, *and* an LLM can give that kind of feedback. Literary translation and multi-round search with gap analysis are canonical examples.

```python title="eval_opt.py"
import json

def generate(task, feedback=None):
    prompt = task if not feedback else f"{task}\n\nRevise to fix these issues:\n{feedback}"
    return call(prompt, model="claude-sonnet-5-5")

def evaluate(task, candidate) -> dict:
    r = client.messages.create(
        model="claude-opus-5-5", max_tokens=1024,
        system="Grade the candidate against each criterion independently. "
               "Return pass=true only if every criterion passes.",
        messages=[{"role": "user", "content":
                   f"<task>{task}</task>\n<criteria>{CRITERIA}</criteria>\n<candidate>{candidate}</candidate>"}],
        output_config={"format": {"type": "json_schema", "schema": {
            "type": "object",
            "properties": {"pass": {"type": "boolean"},
                           "failed_criteria": {"type": "array", "items": {"type": "string"}}},
            "required": ["pass", "failed_criteria"], "additionalProperties": False}}},
    )
    return json.loads(r.content[0].text)

candidate, verdict = generate(TASK), None
for _ in range(4):                     # circuit breaker, not the success signal
    verdict = evaluate(TASK, candidate)
    if verdict["pass"]:
        break
    candidate = generate(TASK, "\n".join(verdict["failed_criteria"]))
```

Two design notes:

- **The evaluator must be an independent context.** A model that reviews its own work in the same conversation keeps its generation reasoning and tends to confirm its own decisions. A separate call that sees only the artifact and the rubric catches more. The multi-pass review section of [multi-agent architecture](lesson:agents-multi-agent) covers this in depth.
- Claude Managed Agents ships this pattern as a platform feature: **outcomes**. A separate grader scores each iteration against your rubric ([Managed Agents](lesson:agents-managed)).

## Autonomous agents

An agent is an LLM using tools in a loop, driven by **environmental feedback**. It begins with a command or an interactive discussion, plans, acts, observes **ground truth** from the environment at each step (tool results, test output, file contents), and continues until the task is complete or it hits a stopping condition. It may pause at checkpoints for human input.

The implementation is usually simple: a loop around a model call that executes tool calls and feeds results back. The difficulty is in the **tool set, the environment, the stopping conditions and the guardrails** ([agent loop design](lesson:agents-loop-design)).

```mermaid
flowchart LR
  H[Human] -->|"goal"| L["LLM"]
  L -->|"tool call"| Env["Environment: tools, files, APIs"]
  Env -->|"feedback / ground truth"| L
  L -->|"checkpoint or done"| H
```

**Use agents for open-ended problems** where you can't predict how many steps are required and can't hard-code a path. The task also has to be one where you can trust the model's decisions in that domain. Autonomy means higher cost and the possibility of compounding errors. Anthropic's recommendation is to test extensively in sandboxed environments and add appropriate guardrails.

## When to build an agent: the four-question checklist

Before committing to an autonomous agent, check four things (Anthropic's talk-track on building effective agents):

| Question | Agent-friendly answer | Workflow-friendly answer |
|---|---|---|
| **Complexity**: is the task ambiguous, with a decision tree you cannot map in advance? | Yes. Steps depend on discoveries. | No. You could draw the flowchart. |
| **Value**: does the outcome justify exploration cost (tokens, latency)? | High-value work: a bug fixed, a report written. | High-volume, low-margin work, such as $0.10-budget ticket classification. |
| **Viability**: can the model reliably do the critical sub-skills? | Prototype shows it can use the tools and read the environment. | Key capability is shaky. Fix tools or de-risk it first. |
| **Cost of error and error discovery**: are mistakes cheap and easy to detect? | Errors are reversible and visible (tests fail, a reviewer sees a PR). | Errors are expensive or silent (money moved, data deleted). Constrain autonomy: read-only, approvals, human in the loop. |

Coding agents score well on all four, which is why they took off first. Code is verifiable by tests, the output is reviewable, and the work is valuable and open-ended. A high-volume support classifier fails "value" for an agent: a routing workflow is cheaper and more predictable.

:::exam What the exam tests here
CCAR-F 1.6 and CCAR-P solution-design scenarios ask you to pick the **least complex architecture that meets the requirement**. The distractors are usually:
- An autonomous agent or multi-agent system for a predictable multi-step job. Prompt chaining is correct for "predictable multi-aspect reviews".
- A fixed pipeline for open-ended investigation. Dynamic decomposition (orchestrator-workers or an agent) is correct for tasks like "investigate why checkout latency regressed".
- "Train a custom classifier" or "add a framework" before trying a well-specified prompt.

Watch for the phrase *subtasks not known in advance*. It points to orchestrator-workers, not parallelization.
:::

## Choosing between the patterns

```mermaid
flowchart TB
  Q0{"Single call + retrieval + examples good enough?"} -- yes --> P0[Augmented LLM]
  Q0 -- no --> Q1{"Steps known in advance?"}
  Q1 -- "yes, sequential" --> P1[Prompt chaining]
  Q1 -- "yes, independent" --> P3[Parallelization]
  Q1 -- "input-dependent category" --> P2[Routing]
  Q1 -- no --> Q2{"Clear criteria and iteration helps?"}
  Q2 -- yes --> P5[Evaluator-optimizer]
  Q2 -- no --> Q3{"Subtasks decided per input, bounded scope?"}
  Q3 -- yes --> P4[Orchestrator-workers]
  Q3 -- "open-ended, many steps" --> P6[Autonomous agent]
```

The patterns **compose**. A realistic support system might look like this: route (pattern 2), then run an agent loop for the refund branch, then evaluate the drafted reply against tone and policy criteria (pattern 5), with a parallel guardrail section (pattern 3). Use composition only where each piece earns its place on your evals.

## Frameworks: use them, but understand the layer underneath

Frameworks (including the [Claude Agent SDK](lesson:agents-agent-sdk) and [Managed Agents](lesson:agents-managed)) remove boilerplate: the loop, tool execution, context management, sessions. Anthropic's caution is that abstraction layers can hide the prompts and responses, which makes debugging harder, and that frameworks make it tempting to add complexity you don't need. Practical guidance:

- Start with the API directly. Many patterns are 20-50 lines, as shown above.
- If you adopt a framework, make sure you can see the exact prompts, tool calls and results it produces ([observability](lesson:evals-observability)).
- Choose the framework by **who runs the loop**: your process (Agent SDK), Anthropic's orchestration layer (Managed Agents), or your own code over the Messages API ([tool runner and manual loops](lesson:tools-runner-loops)).

## Three principles that survive every architecture

1. **Simplicity.** Add steps or autonomy only when an eval shows they help.
2. **Transparency.** Make the agent's planning steps visible: plans, progress files, traces.
3. **Careful ACI.** Spend as much effort on tool definitions and documentation as on prompts. Make tools hard to misuse ("poka-yoke"). Anthropic reported spending more time optimising tools than the overall prompt on its SWE-bench agent. For example, requiring absolute file paths eliminated a whole class of errors.

:::key Key takeaways
- Workflows put control flow in your code. Agents put it in the model. Pick the leftmost point on the spectrum that meets the requirement.
- The five workflow patterns are prompt chaining (fixed sequence, gates), routing (classify then specialise), parallelization (sectioning or voting), orchestrator-workers (subtasks decided at runtime) and evaluator-optimizer (generate, grade, revise).
- Orchestrator-workers differs from parallelization because the subtasks are dynamic, not predefined.
- Build an agent only when the task is complex, valuable and viable, and errors are cheap or catchable. Otherwise constrain autonomy.
- Patterns compose. Justify each piece with an eval, not intuition.
- The augmented LLM (retrieval, tools, memory with a clean interface) is the unit everything else is built from.
:::

```quiz
[
 {
  "q": "A team must review each pull request for style, security and test coverage, then produce one summary. The aspects are always the same and independent. Which design is most appropriate?",
  "options": [
   "An autonomous agent that decides per PR which aspects deserve checking",
   "Sectioning: one focused call per aspect, merged in code",
   "Orchestrator-workers, with a planner choosing subtasks for each PR",
   "One call with a detailed checklist covering all three aspects"
  ],
  "answer": 1,
  "explain": "The subtasks are known in advance and independent, so sectioning fits. Orchestrator-workers is for subtasks decided at runtime. An agent adds cost and variance for no benefit. One call juggling every aspect dilutes attention."
 },
 {
  "q": "What distinguishes orchestrator-workers from parallelization?",
  "options": [
   "Its orchestrator must run on a larger model",
   "Its subtasks are chosen at runtime from the input",
   "Parallelization cannot aggregate the results",
   "Its workers execute sequentially, not concurrently"
  ],
  "answer": 1,
  "explain": "Both fan out work. The key difference is that the orchestrator decides what the subtasks are at runtime, for example which files need editing for this specific change."
 },
 {
  "q": "A bank wants an LLM system to move money between customer accounts on request. Mistakes are expensive and may not be noticed for days. According to the agent checklist, what is the right posture?",
  "options": [
   "A fully autonomous agent with a generous iteration cap",
   "Deterministic gates plus human approval of each transfer",
   "An evaluator-optimizer loop until a grader accepts it",
   "Majority voting across three independent agents"
  ],
  "answer": 1,
  "explain": "High cost of error and poor error discovery argue against unconstrained autonomy. Programmatic gates and human checkpoints on irreversible actions are the answer. Voting still leaves a probabilistic decision on a financial action."
 },
 {
  "q": "When is evaluator-optimizer a good fit?",
  "options": [
   "Whenever output accuracy matters to the business",
   "When criteria are gradeable and revision measurably helps",
   "When the subtasks cannot be predicted in advance",
   "When the lowest possible latency is the main goal"
  ],
  "answer": 1,
  "explain": "It needs gradeable criteria and evidence that revision helps. It adds latency and cost, so 'accuracy matters' alone is not enough to justify it."
 },
 {
  "q": "Your support agent occasionally skips identity verification before issuing refunds. A colleague proposes a router that enables only the tools relevant to each request type. Why is this the wrong fix?",
  "options": [
   "Routers must run on Haiku, too weak to classify refunds",
   "It governs tool availability, not call order",
   "Routing adds a model call per turn, costing too much",
   "Routers can't combine with an agent loop"
  ],
  "answer": 1,
  "explain": "The failure is about ordering on a path where errors cost money. A programmatic prerequisite that blocks refunds until verification has succeeded is the deterministic fix."
 }
]
```

```flashcards
[
  {"front": "Workflow vs agent (Anthropic definitions)", "back": "Workflow: LLMs and tools orchestrated through predefined code paths. Agent: the LLM dynamically directs its own process and tool use."},
  {"front": "The augmented LLM", "back": "An LLM plus retrieval, tools and memory with a well-documented interface. It is the building block of every pattern."},
  {"front": "Prompt chaining: when?", "back": "The task decomposes into a fixed sequence of subtasks. You trade latency for accuracy and can add programmatic gates between steps."},
  {"front": "Parallelization variants", "back": "Sectioning: different independent subtasks at once. Voting: the same task run several times for confidence or diverse views."},
  {"front": "Orchestrator-workers vs parallelization", "back": "Orchestrator-workers decides the subtasks at runtime from the input. Parallelization's subtasks are predefined."},
  {"front": "Evaluator-optimizer prerequisites", "back": "Clear evaluation criteria, and iteration that measurably improves output. Use an independent evaluator context."},
  {"front": "Four-question agent checklist", "back": "Complexity (ambiguous decision tree?), value (worth the exploration cost?), viability (can the model do the critical sub-skills?), cost of error and error discovery."},
  {"front": "ACI", "back": "Agent-computer interface: tool names, descriptions, parameters and error shapes. Design them with the care of a human UI, and make them poka-yoke (hard to misuse)."}
]
```
