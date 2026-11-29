---
id: api-conversations
title: "Conversations, roles and statelessness"
minutes: 30
level: beginner
certs: ["CCDV-F:apps-integration", "CCDV-F:prompt-context", "CCAR-P:integration"]
summary: "Build correct multi-turn conversations on a stateless API: role rules, every content block type, system prompt placement, mid-conversation system messages and append-only state management."
---

The Messages API has no memory. Every request carries the entire conversation you want Claude to see, and the response is one new assistant turn. That single design decision explains most multi-turn bugs: the model "forgot" because you did not send it, the cache missed because you rewrote an earlier turn, a tool loop 400'd because a `tool_result` was orphaned from its `tool_use`. This lesson covers the conversation data model exactly, and the state-management patterns that keep long-running apps correct, cheap and compatible with current models' preserved thinking.

## Statelessness: you own the transcript

```mermaid
sequenceDiagram
  participant U as User
  participant App
  participant DB as "Transcript store"
  participant API as "Messages API"
  U->>App: "My name is Alice"
  App->>DB: append user turn
  App->>API: messages = [user]
  API-->>App: assistant turn (content blocks)
  App->>DB: append full assistant content
  U->>App: "What's my name?"
  App->>DB: append user turn, load full history
  App->>API: messages = [user, assistant, user]
  API-->>App: "Alice"
  Note over App,API: Nothing persists server-side between calls unless you opt into a message thread
```

Because the API is stateless:

- **History is input tokens.** A 40-turn conversation re-sends 40 turns every request. [Prompt caching](lesson:ctx-prompt-caching) is what makes this affordable: an unchanged prefix is billed at the cache-read rate and does not count toward input rate limits.
- **You can edit history, but you usually should not.** Any byte change in an earlier turn invalidates the cache from that point on and, on models with preserved thinking (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1+), invalidates every later thinking block. Treat the transcript as **append-only**.
- **Any client can resume any conversation** by replaying its transcript: horizontally scaled web servers need no session affinity.
- **The model sees only what you send.** "Memory" across conversations is your job: a database, the [memory tool](lesson:tools-advanced), or retrieval.

### Message threads (beta, concept)

The `message-threads-2026-08-12` beta lets the API hold a conversation for a short time so each later request sends only the new messages (`thread: {type: "create"}` then `thread: {type: "continue", previous_message_id}`). Threads shrink request size and stabilize time-to-first-token in long loops, at the same price. They are **best-effort**: a thread expires 5 minutes after its last request, a continue can return 404 `thread_not_found`, and you must keep your own copy and replay it. `system` and `tools` are sent only on the create request. Threads cannot be combined with compaction, most context editing, batches or token counting, and are not ZDR-eligible. The SDK helper (`client.beta.messages.thread(...)`) handles replay, and the SDK tool runners use threads by default. Deeper treatment: [long context](lesson:ctx-long-context).

## Roles and ordering rules

`messages` is an ordered array of `{role, content}`:

| Rule | Detail |
|---|---|
| First message is `user` | Starting with `assistant` is a 400. |
| Roles alternate | Consecutive messages with the same role are accepted and merged into one turn, but write alternating turns explicitly so your transcript matches what the model sees. |
| No `system` at index 0 | The system prompt is the top-level `system` parameter. A `role: "system"` message is only valid **mid-conversation** on supporting models (below). |
| Last message is not `assistant` | Ending with an assistant turn is a **prefill**, which returns 400 on Opus 5.5, Sonnet 5.5, Haiku 5.5, Opus 5/4.6+/Sonnet 5/4.6 and Fable models. Use structured outputs or instructions instead; see [advanced controls](lesson:api-advanced-controls). |
| `tool_result` follows its `tool_use` | Every `tool_use` block in an assistant turn must be answered by a `tool_result` with the matching `tool_use_id` in the **immediately following** user message. |

`content` can be a plain string (shorthand for one text block) or an array of blocks. Use arrays as soon as you mix modalities or tools.

## The content block catalog

| Block | Who sends it | Purpose |
|---|---|---|
| `text` | user, assistant | Plain text. Assistant text blocks may carry `citations`. |
| `image` | user (and inside `tool_result`) | `source` is `base64`, `url` or `file` (Files API). See [vision and documents](lesson:api-vision-documents). |
| `document` | user (and inside `tool_result`) | PDFs, plain text or custom content, optionally with `citations: {enabled: true}`. On API version `2026-10-21` a document directly in an **assistant** message is a 400. |
| `search_result` | user, or inside `tool_result` | Your own RAG results with source and title, citable like web results. |
| `tool_use` | assistant | Claude asking your code to run a tool: `id`, `name`, `input`. |
| `tool_result` | user | Your answer: `tool_use_id`, `content` (string or blocks), optional `is_error`. |
| `thinking` | assistant | Claude's reasoning, with a `signature`. Text may be empty (display omitted) or summarized. Must be passed back unchanged. |
| `redacted_thinking` | assistant | Encrypted reasoning; pass back unchanged. |
| `server_tool_use` and `*_tool_result` | assistant | Server-side tools (web search, code execution, tool search). Pass back unchanged; never answer a `srvtoolu_` ID yourself. |
| `container_upload` | user | Make a Files API file available inside the code-execution container. |
| `fallback`, `compaction` | assistant | Markers for refusal fallback switch points and server-side compaction; keep them where they appeared. |

Two rules cover almost every block you did not create yourself: **pass assistant content back exactly as received** (append `response.content`, not just the text), and **never synthesize or edit model-produced blocks** (thinking signatures, encrypted search content and compaction blocks are verified server-side).

A 2026-10-21 gotcha: a `text` block with a non-empty `citations` array inside a **user** message is a 400. This bites multi-agent code that pipes one agent's cited answer into another agent's user turn. Strip `citations` and keep the text.

## Where the system prompt goes, and what goes in it

The top-level `system` parameter is rendered before all messages and carries operator authority: it sets role, rules, output conventions and context that should hold for the whole conversation. Because the cache prefix order is `tools` then `system` then `messages`, the system prompt should be **frozen** for the life of a conversation: no timestamps, request IDs or per-user volatile data interpolated into it. Put volatile context into the user turn instead, or after the last cache breakpoint. Prompt content strategy (roles, XML structure, document placement) is covered in [prompt structure](lesson:prompt-structure).

```python
STABLE_SYSTEM = [
    {"type": "text",
     "text": open("support_policy.md").read(),        # large, stable
     "cache_control": {"type": "ephemeral"}},
]
# Volatile facts go in the user turn, not the system prompt:
user_turn = f"<account tier='pro' locale='de-DE'/>\n{question}"
```

## Mid-conversation system messages

On Claude Opus 5.5, Opus 5, Opus 4.8, Sonnet 5.5, Haiku 5.5 and the Fable/Mythos 5.x models (not Sonnet 5), you can append `{"role": "system", "content": "..."}` **inside** `messages`. No beta header is needed. It is the right tool when operator instructions change during a conversation: a mode switch, newly injected state, a policy update.

Why not just edit the top-level `system`? Editing it changes the prefix, so every cached token after it is re-billed and, on preserved-thinking models, every earlier thinking block becomes invalid. An appended system message changes nothing that was already sent. It also carries **system-prompt authority**, which makes it a safer operator channel than text smuggled into a user turn that a prompt-injection could imitate.

Placement rules (violations are 400s):

- It must follow a `user` message (or an `assistant` message ending in server-tool use).
- It must be the last entry in `messages`, or be followed by an `assistant` turn.
- It cannot be `messages[0]`.
- Unsupported models return `role 'system' is not supported on this model`.

```python title="Mode switch without breaking the cache"
response = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    system=STABLE_SYSTEM,
    messages=history + [
        {"role": "user", "content": "Switch to terse mode from now on."},
        {"role": "system", "content": "Terse mode: answer in at most 40 words."},
    ],
)
```

```typescript title="Same pattern in TypeScript"
const response = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  system: STABLE_SYSTEM,
  messages: [
    ...history,
    { role: "user", content: "Switch to terse mode from now on." },
    { role: "system", content: "Terse mode: answer in at most 40 words." },
  ],
});
```

Extensions built on this mechanism (per-message effort, turn-scoped `clear_at` reminders, `tool_addition`/`tool_removal`) are covered in [thinking and effort](lesson:api-thinking-effort), [advanced controls](lesson:api-advanced-controls) and [advanced tools](lesson:tools-advanced).

## State management patterns for real apps

### 1. Store the canonical transcript, append full content

```python title="conversation_store.py"
import anthropic

client = anthropic.Anthropic()

class Conversation:
    def __init__(self, system: list[dict], model: str = "claude-opus-5-5"):
        self.system = system          # frozen at creation
        self.model = model
        self.messages: list[dict] = []

    def send(self, user_content) -> anthropic.types.Message:
        self.messages.append({"role": "user", "content": user_content})
        response = client.messages.create(
            model=self.model, max_tokens=16000,
            system=self.system, messages=self.messages,
        )
        # Append ALL blocks (thinking, tool_use, citations...), not just text.
        self.messages.append({"role": "assistant", "content": response.content})
        return response
```

The classic bug is `self.messages.append({"role": "assistant", "content": text_only})`. It drops thinking blocks (losing reasoning continuity and, with tools, breaking the turn), drops `tool_use` blocks (orphaning the next `tool_result`), and drops compaction blocks (silently losing compaction state). Persist the serialized blocks (`message.to_dict()` in Python, the plain object in TypeScript) in your database.

### 2. Append-only, even for corrections

| Instead of | Do |
|---|---|
| Rewriting the system prompt mid-session | Append a mid-conversation `role: "system"` message |
| Deleting old tool results to save tokens | Server-side context editing or compaction ([long context](lesson:ctx-long-context)) |
| Injecting a per-turn reminder and deleting it next time | Append it after the tool results and leave earlier copies, or use turn-scoped `clear_at` system messages |
| Adding/removing tools mid-session | Declare the full set up front (`defer_loading` for hidden ones) and use tool-change blocks |
| Referencing an image by a URL whose bytes change | Upload once to the Files API and send the `file_id` |

On accounts created on or after 2026-08-31 (and every account on Fable 5.2), replaying a thinking block after such an edit is a hard 400 ("bound to a different conversation"). Append-only also maximizes cache hits, so it pays even where enforcement is off.

### 3. Branching and regeneration

"Regenerate" and "edit my earlier message" are legitimate product features. Model them as a **fork**: a new transcript that shares the prefix up to the fork point and then diverges. Do not mutate the original in place. Thinking blocks produced before the fork point remain valid in the fork because their prefix is unchanged.

### 4. Bounding growth

Conversations eventually approach the context window (1M tokens on current models, but cost and attention degrade far earlier). Options, in order of preference: server-side compaction, context editing, summarizing into a fresh conversation, retrieval instead of carrying everything. All are in [long context](lesson:ctx-long-context); the key rule here is to never silently truncate the front of history in a way that breaks a `tool_use`/`tool_result` pair.

### 5. Multi-tenant hygiene

Key transcripts by tenant and conversation ID, never share a transcript object across users, and pass an opaque per-user identifier in `metadata.user_id` so abuse signals can be attributed without sending PII ([advanced controls](lesson:api-advanced-controls)).

:::pitfall Text after tool results
Putting a `text` block after `tool_result` blocks in the same user message on every turn teaches the model a pattern of "user text after each result", and can produce empty `end_turn` responses. Send tool results as the only content of that user message unless you are deliberately appending a reminder.
:::

:::exam What the exams probe here
Expect items on statelessness ("why did the model forget earlier context?" means the app did not resend history), on appending the **full** assistant content (including `tool_use` and thinking blocks) rather than extracted text, on the top-level `system` parameter, and on why editing earlier turns hurts caching. Distractors: "the API keeps conversation state per API key", "send only the latest user message plus a summary to save tokens" offered as the default, or "put the system prompt as the first message".
:::

:::key Key takeaways
- The API is stateless: send the full history every time (or use the best-effort message threads beta and keep your own copy).
- First message is `user`; system prompt is top-level; ending on an `assistant` turn is a prefill and 400s on current models.
- Append `response.content` in full; never rebuild or edit earlier turns. Append-only keeps caches warm and thinking blocks valid.
- Mid-conversation `role: "system"` messages change operator instructions without touching the prefix; follow the placement rules.
- Every `tool_use` must be answered by a matching `tool_result` in the next user message.
- Model regenerate/edit as forks, not in-place mutation.
:::

```quiz
[
  {"q": "A chatbot answers the first question well but on the second turn says it has no idea what was discussed. The code sends `messages=[{\"role\": \"user\", \"content\": latest_question}]` each turn. What is wrong?", "options": ["The model's context window is too small for chat", "The app is not resending prior turns to a stateless API", "The system prompt must be repeated in each user turn", "Prompt caching was not enabled on the system prompt"], "answer": 1, "explain": "The Messages API keeps no state between calls. The app must send the full transcript (or use a message thread). Caching reduces cost but does not supply missing turns."},
  {"q": "An app stores only `response.content[i].text` for assistant turns. After adding tools, the second request returns a 400 about a tool_result. Why?", "options": ["tool_result blocks must be sent inside an assistant message", "The saved assistant turn lost its tool_use block", "Tools only work when the message threads beta is enabled", "tool_use_id values expire after one request and cannot be reused"], "answer": 1, "explain": "Each tool_result must reference a tool_use block in the immediately preceding assistant turn. Saving only text drops the tool_use block. Always append the full `response.content`."},
  {"q": "Midway through a long, cached conversation on claude-opus-5-5, the operator needs Claude to switch to a stricter compliance mode. What is the best approach?", "options": ["Edit the top-level system prompt and resend the history", "Append a user message labeled 'SYSTEM: compliance mode on'", "Append a role: system message after the latest user turn", "Start a fresh conversation with a stricter system prompt"], "answer": 2, "explain": "A mid-conversation system message carries operator authority and leaves the cached prefix (and earlier thinking blocks) intact. Editing the top-level system invalidates the cache and thinking; a fake SYSTEM label in a user turn lacks authority and resembles injection."},
  {"q": "Which request ends in a 400 on claude-opus-5-5?", "options": ["messages ending with a user turn containing only tool_result blocks", "messages ending with an assistant turn containing '{' to force JSON", "a role: system message placed after a user message as the last entry", "consecutive user messages"], "answer": 1, "explain": "Ending with an assistant turn is a prefill, which current models reject. Use structured outputs for JSON. Consecutive same-role messages are merged; a trailing system message after a user message is valid."},
  {"q": "Why is an append-only transcript recommended even on accounts where the history-editing check is not enforced?", "options": ["Edited transcripts are billed at a premium input rate", "It keeps the cache prefix stable, maximizing cache reads", "The API rejects histories over 100 turns that were edited", "Streaming responses require an unmodified transcript"], "answer": 1, "explain": "Caching is a byte-exact prefix match. Any edit invalidates everything after it. Append-only histories maximize cache reads and also keep thinking blocks valid where enforcement applies."}
]
```

```flashcards
[
  {"front": "Does the Messages API remember previous calls?", "back": "No. It is stateless: send the full history each request (message threads beta is best-effort; keep your own copy)."},
  {"front": "Where does the system prompt go?", "back": "Top-level `system` parameter (string or text blocks), not a message at index 0."},
  {"front": "What must follow an assistant turn containing tool_use blocks?", "back": "A user message with a tool_result for every tool_use, matched by tool_use_id."},
  {"front": "Placement rules for a mid-conversation system message", "back": "Must follow a user message (or assistant ending in server-tool use); must be last or followed by an assistant turn; never messages[0]."},
  {"front": "Models supporting mid-conversation system messages", "back": "Opus 5.5, Opus 5, Opus 4.8, Sonnet 5.5, Haiku 5.5, Fable/Mythos 5.x; not Sonnet 5. No beta header."},
  {"front": "What to append after each response", "back": "The full `response.content` (all blocks), never just the extracted text."},
  {"front": "2026-10-21 rule about citations in user messages", "back": "A text block with non-empty citations inside a user message is a 400; strip citations, keep text."},
  {"front": "Message threads expiry", "back": "5 minutes after the last request; continue can 404 with thread_not_found, so replay from your own copy."}
]
```
