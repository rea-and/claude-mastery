---
id: api-first-call
title: "Your first calls: SDKs, auth and the request shape"
minutes: 30
level: beginner
certs: ["CCDV-F:apps-integration", "CCAR-P:integration"]
summary: "Set up Console access and credentials, make authenticated Messages API calls from Python, TypeScript, curl and the ant CLI, and read every field of the request and response."
---

Every Claude integration, from a one-line classifier to a multi-agent system, is ultimately a sequence of `POST /v1/messages` calls. Tools, structured outputs, thinking, citations and server-side tools are all parameters on that one endpoint, not separate APIs. If you understand the request and response anatomy precisely, every later feature becomes "one more field". This lesson gets you from zero to a correct, production-shaped first call, and makes sure you can read what comes back without the classic first-week bugs (reading `content[0]`, ignoring `stop_reason`, hardcoding keys).

## The account model: organizations, workspaces, keys

The **Claude Console** (`platform.claude.com`) is where API access lives. Three levels matter:

| Level | What it is | Why you care |
|---|---|---|
| **Organization** | Billing entity; owns the usage tier, spend cap and org-wide rate limits | Rate limits and spend caps are enforced here first |
| **Workspace** | A partition inside the org (for example `prod`, `staging`, `team-search`) | Per-workspace spend and rate limits, resource isolation (files, batches, agents are workspace-scoped), cost attribution |
| **API key** | A credential, usually scoped to one workspace | Requests run in that key's workspace; revoke or rotate per key |

Practical rules:

- **One workspace per environment or product**, so a runaway staging job cannot eat production's rate limit, and cost reports are attributable. Workspace limits can only be *lower* than the org limit; org limits always apply.
- A key that is **not** scoped to a single workspace must send an `anthropic-workspace-id` header; a workspace-scoped key runs in its workspace when you omit it.
- Every response carries `request-id`, `anthropic-organization-id` and `anthropic-workspace-id` headers. Log `request-id`; it is what support asks for. The Python SDK exposes it as `message._request_id` (public despite the underscore).
- The Console's **Playground** is the fastest way to iterate on a prompt before you write code, and **Workbench**-style "get code" export gives you a starting snippet.

Organization administration (members, keys, workspaces programmatically) is the Admin API, covered briefly in [Models API, token counting and pricing math](lesson:api-models-tokens) and in depth in [governance](lesson:sec-governance).

## Credentials and how the SDKs resolve them

You can authenticate three ways: a static **API key**, a short-lived **OAuth token** from `ant auth login` (developer machines), or **Workload Identity Federation** (CI, servers, containers, no static secret at all). The official SDKs and the `ant` CLI resolve credentials in a fixed order, first match wins:

```mermaid
flowchart TD
  A["Client constructed with no args"] --> B{"ANTHROPIC_API_KEY set?"}
  B -- yes --> K["Use API key"]
  B -- no --> C{"ANTHROPIC_AUTH_TOKEN set?"}
  C -- yes --> T["Use bearer token"]
  C -- no --> D{"ANTHROPIC_PROFILE or active ant profile?"}
  D -- yes --> P["Use OAuth profile from ant auth login"]
  D -- no --> E{"WIF env vars complete?"}
  E -- yes --> W["Exchange identity JWT for access token"]
  E -- no --> F["Default profile on disk, else auth error"]
```

Consequences you will hit in practice:

- **An unset `ANTHROPIC_API_KEY` does not mean "no credentials".** After `ant auth login`, a bare `Anthropic()` client just works.
- **The number-one auth trap:** a stale exported `ANTHROPIC_API_KEY` silently overrides your fresh login. Even an *empty* `ANTHROPIC_API_KEY=""` wins its slot. `ant auth status` shows which source won; unset the variable to fall through.
- Workload Identity Federation activates when `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID` and `ANTHROPIC_IDENTITY_TOKEN_FILE` (or `ANTHROPIC_IDENTITY_TOKEN`) are all set; the SDK exchanges the JWT at `/v1/oauth/token` and refreshes automatically. This is the right answer for CI: no long-lived key to leak or rotate. Details live in [secrets and data](lesson:sec-secrets-data).

```bash title="Developer setup with the ant CLI"
brew install anthropics/tap/ant          # macOS
ant auth login                           # browser flow, stores a profile in ~/.config/anthropic/
ant auth status                          # which credential and workspace won?
ant auth login --profile staging --workspace-id wrkspc_01...   # one profile per workspace
ant models list                          # smoke test
```

An interactive-login token is bound to one org and workspace. If a file or batch you created "disappears", you are almost always looking from a profile bound to a different workspace.

:::warning Never hardcode keys
Keys in source code end up in git history, logs and screenshots. Use environment variables or a secret manager for API keys, `ant auth login` locally, and WIF in automation. Pass `api_key=` explicitly only when you must inject a specific credential (multi-tenant routing, tests).
:::

## The official SDKs

Anthropic ships first-party SDKs for **Python** (`anthropic`), **TypeScript/JavaScript** (`@anthropic-ai/sdk`), **Java** (`com.anthropic:anthropic-java`, also used from Kotlin and Scala), **Go** (`github.com/anthropics/anthropic-sdk-go/v2`), **Ruby** (`anthropic` gem), **C#** (`Anthropic` NuGet package) and **PHP** (`anthropic-ai/sdk`). They all provide the same core value:

- automatic auth, `anthropic-version` and `content-type` headers;
- typed request and response models (use them; do not redefine `MessageParam` yourself);
- built-in retries with exponential backoff (default 2 retries on connection errors, 408, 409, 429 and 5xx) and a 10-minute default timeout;
- streaming helpers that accumulate the final message;
- typed exception classes per HTTP status;
- beta helpers such as the tool runner and structured-output parsing.

Use the SDK for the project's language. Reach for raw HTTP only for shell scripts or languages without an official SDK, and never mix the two in one codebase. There are also dedicated client classes for cloud platforms (`AnthropicBedrockMantle`, `AnthropicVertex`, `AnthropicFoundry`); see [platforms](lesson:arch-platforms).

## Anatomy of a request

`POST https://api.anthropic.com/v1/messages` takes a JSON body. Four fields carry most of the weight:

| Field | Required | Notes |
|---|---|---|
| `model` | yes | Exact model ID, e.g. `claude-opus-5-5`. A typo or a model your org cannot use returns 404 `not_found_error`. |
| `max_tokens` | yes | Hard ceiling on output tokens for this response, **including thinking**. The model is not told this number; hitting it truncates mid-thought with `stop_reason: "max_tokens"`. |
| `messages` | yes | The conversation so far: an array of `{role, content}`. First message must be `user`. |
| `system` | no | Top-level system prompt (string or array of text blocks). There is no `"system"` role at index 0. |

Everything else (`tools`, `tool_choice`, `thinking`, `output_config`, `stop_sequences`, `metadata`, `cache_control`, `stream`, `service_tier`, `inference_geo`, `speed`, `container`, `mcp_servers`...) is optional and covered in later lessons.

### Sizing `max_tokens`

Do not lowball it. On current models thinking counts toward `max_tokens` even when its text is not returned, so a value sized for "the visible answer" truncates replies. Reasonable defaults: about 16,000 for non-streaming requests (keeps you under HTTP timeouts), about 64,000 when streaming, and small values (around 256) only for genuinely tiny outputs like classification. Current models support up to 128K output tokens, but the SDKs refuse non-streaming requests they estimate would run past about 10 minutes; large values require [streaming](lesson:api-streaming). There is no rate-limit penalty for a high `max_tokens`: output-token rate limits count tokens actually generated.

### Headers

| Header | Value |
|---|---|
| `anthropic-version` | API version, required. `2023-06-01` (the long-standing version) or `2026-10-21` (current). |
| `x-api-key` or `Authorization: Bearer ...` | API key (either header) or OAuth/WIF token (`Authorization` only). OAuth tokens also need `anthropic-beta: oauth-2025-04-20`. |
| `content-type` | `application/json` |
| `anthropic-beta` | Comma-separated beta feature names, when you opt into one. An unknown or non-enabled value is a 400. |

**API versions.** The version header pins request and response semantics so Anthropic can evolve the API without breaking you. `2026-10-21` removes `temperature`, `top_p` and `top_k` on every model, rejects a `document` block directly in an `assistant` message, rejects `text` blocks with `citations` in `user` messages, and drops some deprecated Admin API response fields. SDK majors released alongside it (Python 2.0.0, TypeScript 1.0.0, Go v2, Java 3.0.0, C# 13.0.0, PHP 1.0.0, Ruby 2.0.0, `ant` 2.0.0) send it by default and send API keys as `Authorization: Bearer`. Details: [advanced request controls](lesson:api-advanced-controls).

## Your first call in four forms

```python title="first_call.py"
import anthropic

client = anthropic.Anthropic()  # resolves credentials as described above

response = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    system="You are a concise senior SRE. Answer in at most five sentences.",
    messages=[{"role": "user", "content": "Why do retries need jitter?"}],
)

if response.stop_reason == "refusal":
    print("Declined:", response.stop_details)
else:
    for block in response.content:          # read by type, never content[0]
        if block.type == "text":
            print(block.text)

print(response.usage.input_tokens, response.usage.output_tokens, response._request_id)
```

```typescript title="first_call.ts"
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();

const response = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  system: "You are a concise senior SRE. Answer in at most five sentences.",
  messages: [{ role: "user", content: "Why do retries need jitter?" }],
});

if (response.stop_reason === "refusal") {
  console.log("Declined:", response.stop_details);
} else {
  for (const block of response.content) {
    // content is a discriminated union: narrow on .type before touching .text
    if (block.type === "text") console.log(block.text);
  }
}
console.log(response.usage.input_tokens, response.usage.output_tokens);
```

```bash title="curl (raw HTTP)"
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-opus-5-5",
    "max_tokens": 1024,
    "messages": [{"role": "user", "content": "Why do retries need jitter?"}]
  }'
```

```bash title="ant CLI"
ant messages create --model claude-opus-5-5 --max-tokens 1024 \
  --message '{role: user, content: "Why do retries need jitter?"}' \
  --transform 'content.#(type=="text").text' -r
```

With an OAuth profile and raw curl, the token goes in `Authorization: Bearer $(ant auth print-credentials --access-token)` plus `anthropic-beta: oauth-2025-04-20`. Converting from an API key is a header change, not a key swap. (`print-credentials` with no flag prints JSON, not a token, which is a classic foot-gun.)

## Anatomy of a response

```json title="A typical response from claude-opus-5-5"
{
  "id": "msg_01XFDUDYJgAACzvnptvVoYEL",
  "type": "message",
  "role": "assistant",
  "model": "claude-opus-5-5",
  "content": [
    { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM..." },
    { "type": "text", "text": "Without jitter, clients that failed together retry together..." }
  ],
  "stop_reason": "end_turn",
  "stop_sequence": null,
  "stop_details": null,
  "usage": {
    "input_tokens": 31,
    "output_tokens": 412,
    "cache_creation_input_tokens": 0,
    "cache_read_input_tokens": 0,
    "service_tier": "standard"
  }
}
```

Field by field:

- **`id`**: unique message ID. Log it with the request ID.
- **`model`**: the model that actually produced the message. With server-side refusal fallbacks enabled this can differ from what you requested.
- **`content`**: an **array of typed blocks**, not a string. On Claude Opus 5.5 thinking is always on, so a response can *begin* with a `thinking` block whose text is empty under the default display mode. Code that does `response.content[0].text` breaks on day one. Other block types you will meet: `tool_use`, `server_tool_use`, `web_search_tool_result`, `redacted_thinking`, `fallback`, and text blocks carrying `citations`.
- **`stop_reason`**: *why* generation stopped: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`, or `model_context_window_exceeded`. Your control flow branches on this field. Full treatment in [errors, retries and stop reasons](lesson:api-errors-limits).
- **`stop_sequence`**: which custom stop sequence fired, if any.
- **`stop_details`**: populated only when `stop_reason` is `"refusal"` (category and explanation); `null` otherwise.
- **`usage`**: token accounting. `input_tokens` counts only tokens **after the last cache breakpoint**; total input is `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Depending on features you will also see `server_tool_use` counters, `service_tier`, `inference_geo`, `speed`, `output_tokens_details.thinking_tokens`, and `iterations` (per-attempt breakdown for fallbacks and compaction). Pricing math: [Models API, token counting and pricing math](lesson:api-models-tokens).

```mermaid
sequenceDiagram
  participant App
  participant SDK
  participant API as "Messages API"
  App->>SDK: messages.create(model, max_tokens, system, messages)
  SDK->>API: "POST /v1/messages + auth + anthropic-version"
  API-->>SDK: 200 Message (content blocks, stop_reason, usage)
  SDK-->>App: typed Message object
  App->>App: branch on stop_reason, read blocks by type, log usage and request id
  Note over SDK,API: 408/409/429/5xx and network errors retried automatically (default 2)
```

## Production hygiene from the first call

1. **Branch on `stop_reason` before reading content.** A `refusal` arrives as HTTP 200 with empty or partial content. A `max_tokens` stop means the output is truncated.
2. **Read blocks by `type`.** Never index positionally.
3. **Log `usage`, `id`, `request-id`, `model`.** Cost analysis, cache debugging and support tickets all depend on it; adding usage logging is itself a free optimization.
4. **Use typed exceptions**, not string matching on error messages (next lessons).
5. **Default to streaming** for anything with long input or output (prevents HTTP timeouts) and use `.get_final_message()` / `.finalMessage()` when you do not need incremental events.
6. **Pin the exact model ID** from the models table; never append date suffixes you half-remember. Discover capabilities live with the Models API instead of hardcoding context windows.
7. **Opt into refusal fallbacks** on models that can refuse (Opus 5.5 included): `fallbacks: "default"` with beta `server-side-fallback-2026-07-01` keeps a false-positive safety decline from becoming an outage. See [errors and stop reasons](lesson:api-errors-limits).

:::exam What the exams probe here
CCDV-F apps-integration items test whether you know the **required** fields (`model`, `max_tokens`, `messages`), that `system` is a top-level parameter, that `content` is an array of typed blocks, that `stop_reason` drives control flow, and how credentials are supplied safely (environment variables, WIF for CI). Typical distractors: "put the system prompt as the first message with role system", "read `response.content[0].text`", "store the API key in the source for convenience", or "max_tokens is optional and defaults to the model maximum".
:::

:::lab Make it real
1. Run `ant auth login`, then `ant auth status`. Export a bogus `ANTHROPIC_API_KEY=x` and run `ant auth status` again to watch it shadow your profile; unset it.
2. Make the Python call above. Print `response.content` raw and confirm the leading `thinking` block. Re-run with `thinking={"type": "adaptive", "display": "summarized"}` and compare.
3. Set `max_tokens=50` on a question that needs a long answer and observe `stop_reason: "max_tokens"`.
4. Send `model="claude-opus-5.5"` (dot instead of dash) and observe the 404 `not_found_error`.
:::

:::key Key takeaways
- Everything goes through `POST /v1/messages`; tools, structured output and thinking are parameters on it.
- Required: `model`, `max_tokens`, `messages`. `system` is top-level. Headers: `anthropic-version`, auth, `content-type`.
- Credential order: `ANTHROPIC_API_KEY` > `ANTHROPIC_AUTH_TOKEN` > ant profile > WIF > default profile. A stale env var shadows your login.
- Responses are arrays of typed blocks; on Opus 5.5 a `thinking` block can come first. Read by type, branch on `stop_reason`.
- `usage.input_tokens` excludes cached tokens; total input is the sum of the three input fields.
- Use workspaces to isolate environments, WIF for automation, and log `request-id` plus usage on every call.
:::

```quiz
[
  {"q": "A new teammate's code does `print(response.content[0].text)` against claude-opus-5-5 and intermittently raises an AttributeError. What is the most likely cause?", "options": ["The API sometimes returns content as a plain string", "The first block is a thinking block with no text field", "max_tokens was too low, leaving content empty", "An outdated SDK cannot deserialize text blocks"], "answer": 1, "explain": "Opus 5.5 always thinks, so the response can begin with a `thinking` block (empty under the default display). Iterate blocks and check `type`. Truncation would show `stop_reason: max_tokens`, not a missing attribute on the first block."},
  {"q": "Which three request fields are required on every Messages API call?", "options": ["model, messages, system", "model, max_tokens, messages", "model, messages, temperature", "messages, max_tokens, anthropic-version"], "answer": 1, "explain": "`model`, `max_tokens` and `messages` are required body fields. `system` is optional; `anthropic-version` is a header, not a body field; `temperature` is removed on API version 2026-10-21."},
  {"q": "After running `ant auth login`, a developer's script still fails with 401. `ant auth status` shows the credential source as an environment API key. What should they do?", "options": ["Run ant auth login again with a fresh browser session", "Unset ANTHROPIC_API_KEY so the profile is used", "Set ANTHROPIC_API_KEY to an empty string to disable it", "Send the OAuth token in the x-api-key header instead"], "answer": 1, "explain": "ANTHROPIC_API_KEY outranks the OAuth profile, and even an empty value wins its slot. Unset it. OAuth tokens belong in `Authorization: Bearer`, never `x-api-key`."},
  {"q": "A CI pipeline needs to call the API without storing a long-lived secret. What is the recommended mechanism?", "options": ["An API key committed to the repository's .env file", "Running ant auth login interactively inside the job", "Workload Identity Federation with a zero-arg client", "An Admin API key stored as a CI secret variable"], "answer": 2, "explain": "WIF exchanges the CI platform's identity JWT for a short-lived token automatically. Interactive login is for developer machines; admin keys do not work on the Messages API and are over-privileged."},
  {"q": "A response shows usage.input_tokens = 50, cache_read_input_tokens = 200000, cache_creation_input_tokens = 0. How many input tokens did the request contain?", "options": ["50", "200,000", "200,050", "It cannot be determined from usage"], "answer": 2, "explain": "`input_tokens` counts only tokens after the last cache breakpoint. Total input is the sum of `input_tokens`, `cache_creation_input_tokens` and `cache_read_input_tokens`."}
]
```

```flashcards
[
  {"front": "The single endpoint behind every Claude call", "back": "`POST /v1/messages` (tools, structured outputs, thinking are parameters on it)"},
  {"front": "Required Messages API body fields", "back": "`model`, `max_tokens`, `messages`"},
  {"front": "SDK credential resolution order", "back": "ANTHROPIC_API_KEY, then ANTHROPIC_AUTH_TOKEN, then ANTHROPIC_PROFILE / active ant profile, then Workload Identity Federation env vars, then default profile on disk"},
  {"front": "Current API versions for anthropic-version", "back": "`2023-06-01` and `2026-10-21` (the latter removes temperature/top_p/top_k on every model)"},
  {"front": "Header OAuth tokens require besides Authorization: Bearer", "back": "`anthropic-beta: oauth-2025-04-20`"},
  {"front": "Where stop_details is populated", "back": "Only when `stop_reason` is `refusal`; null otherwise"},
  {"front": "Default SDK retries and timeout", "back": "2 retries (connection errors, 408, 409, 429, 5xx) with exponential backoff; 10-minute timeout"},
  {"front": "Response header to log for support tickets", "back": "`request-id` (Python: `message._request_id`)"},
  {"front": "Official SDK languages", "back": "Python, TypeScript/JavaScript, Java (Kotlin/Scala), Go, Ruby, C#, PHP"}
]
```
