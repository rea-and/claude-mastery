---
id: mcp-architecture
title: "MCP architecture and primitives"
minutes: 35
level: intermediate
certs: ["CCDV-F:tools-mcp", "CCAR-F:2.4", "CCAR-P:integration"]
summary: "Explain how MCP hosts, clients and servers talk over JSON-RPC, how versions and capabilities are negotiated in both protocol eras, what each primitive (tools, resources, prompts, elicitation, sampling, roots) is for, and how stdio and Streamable HTTP differ."
---

Every agent needs context and actions: a database to query, tickets to read, a deploy to trigger. Before MCP each AI application wrote a custom adapter for every system, so N applications times M systems meant N×M integrations. The **Model Context Protocol** turns that into N+M: a system exposes itself once as an MCP server, and any MCP-capable host (Claude Code, Claude Desktop, claude.ai connectors, the Messages API connector, the Agent SDK, Managed Agents, third-party IDEs) can use it. This lesson covers the protocol model you need before you [build servers](lesson:mcp-build-server), [run them remotely with OAuth](lesson:mcp-advanced) or [wire them into Claude products](lesson:mcp-integration).

:::note Spec revision check (November 2026)
The current specification revision is **2026-07-28**. It is a large, breaking revision: the `initialize` handshake is gone, MCP is stateless, protocol-level sessions are removed, and server-to-client requests now use the **Multi Round-Trip Requests (MRTR)** pattern. Most deployed clients and servers still speak **2025-11-25** or earlier, and the official TypeScript (v2) and Python (v2) SDKs serve both eras from one server. This lesson teaches the current model and points out the legacy behavior wherever you will still meet it. Always check the changelog at modelcontextprotocol.io before relying on a detail.
:::

## The three roles

MCP borrows its shape from the Language Server Protocol. There are three roles, and confusing them is the most common exam trap.

| Role | What it is | Examples |
|---|---|---|
| **Host** | The AI application the user interacts with. It owns the model, the conversation, consent UI and security policy. | Claude Code, Claude Desktop, claude.ai, your Agent SDK app |
| **Client** | A connector *inside* the host that holds one connection to one server. A host runs one client per server. | The MCP client instance Claude Code creates for your `github` server |
| **Server** | A program that exposes capabilities (tools, resources, prompts) over the protocol. | A GitHub server, a Postgres server, your internal ticketing server |

```mermaid
flowchart LR
  U[User] --> H
  subgraph H["Host: Claude Code"]
    M[Claude model]
    C1[MCP client 1]
    C2[MCP client 2]
    C3[MCP client 3]
  end
  C1 -- "stdio" --> S1["Local server: filesystem"]
  C2 -- "Streamable HTTP" --> S2["Remote server: GitHub"]
  C3 -- "Streamable HTTP" --> S3["Remote server: internal tickets"]
  S2 --> G[(GitHub API)]
  S3 --> T[(Ticket DB)]
```

Key consequences of this design:

- **The model never talks to a server directly.** The host decides what to expose to the model (tool definitions, resource contents) and the host executes calls through its client. That is where consent, permissions and logging live.
- **Servers are isolated from each other.** A server sees only the requests its own client sends; it cannot read the conversation or other servers' data unless the host passes it along. This is a security property: a compromised weather server cannot read your GitHub server's results.
- **Tools from every connected server are visible at once.** When a host connects several servers, it discovers all their tools and offers them to the model together. That is why tool naming and descriptions matter so much (see [Designing great tools](lesson:tools-design)), and why hosts namespace tool names (Claude Code exposes `mcp__github__list_issues`).

:::exam What CCAR-F 2.4 tests here
Expect a scenario where an agent has several MCP servers configured. Know that **tools from all configured servers are discovered at connection time and are available simultaneously**, and that the host (not the server) mediates every call. A typical distractor claims the model "selects which server to connect to" at runtime, or that servers can call each other.
:::

## The wire format: JSON-RPC 2.0

All MCP messages are JSON-RPC 2.0. Three message kinds exist:

```json
// Request: has an id, expects exactly one response
{"jsonrpc": "2.0", "id": 7, "method": "tools/call",
 "params": {"name": "get_order", "arguments": {"order_id": "A-1001"}}}

// Response: same id, carries result OR error, never both
{"jsonrpc": "2.0", "id": 7, "result": {"resultType": "complete",
 "content": [{"type": "text", "text": "Order A-1001: shipped"}], "isError": false}}

// Notification: no id, no response expected
{"jsonrpc": "2.0", "method": "notifications/progress",
 "params": {"progressToken": "tok-1", "progress": 40, "total": 100}}
```

Two different failure channels exist, and you must keep them apart:

- **JSON-RPC errors** (`"error": {"code": -32602, "message": "Unknown tool: foo"}`) mean the *request itself* was wrong: unknown method, malformed params, server crash. The 2026-07-28 revision reserves `-32020` to `-32099` for spec-defined codes (for example `HeaderMismatch` `-32020`, `UnsupportedProtocolVersion` `-32022`) and changed "resource not found" to `-32602` (Invalid Params).
- **Tool execution errors** come back as a *successful* JSON-RPC response whose result has `isError: true`. These are meant for the model to read and recover from. Building them well is a core topic of [Building MCP servers](lesson:mcp-build-server).

In 2026-07-28 every result carries `resultType`: `"complete"` for ordinary results, `"input_required"` for MRTR interim results (below). Clients treat a missing `resultType` from an older server as `"complete"`.

## Versions and capability negotiation

A client and server must agree on a protocol version and on which optional features each supports. The two eras do this very differently.

### Legacy era (2025-11-25 and earlier): the initialize handshake

Older revisions use a stateful lifecycle:

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  C->>S: initialize with protocolVersion, capabilities, clientInfo
  S-->>C: result with protocolVersion, capabilities, serverInfo, instructions
  C->>S: notifications/initialized
  Note over C,S: Operation phase on the same connection or session
  C->>S: tools/list
  S-->>C: tools
  C->>S: tools/call
  S-->>C: result
```

The client proposes the newest version it supports; the server answers with that version or the newest one it supports; if the client cannot accept the answer it disconnects. Capabilities are declared once, for the lifetime of the connection. Over HTTP the server could mint an `Mcp-Session-Id` that the client echoed on every request. You will still meet this flow in most existing servers and in 2025-era documentation.

### Current era (2026-07-28): stateless, per-request metadata

The current revision removes `initialize`/`notifications/initialized`, `ping` and protocol-level sessions. Instead, **every request carries its own version and capabilities** in `_meta`:

```json
{
  "jsonrpc": "2.0", "id": 1, "method": "tools/call",
  "params": {
    "name": "get_weather",
    "arguments": {"location": "Seattle, WA"},
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": {"name": "ExampleClient", "version": "1.0.0"},
      "io.modelcontextprotocol/clientCapabilities": {"elicitation": {"form": {}}}
    }
  }
}
```

- Servers **MUST** implement `server/discover`, which advertises supported versions, capabilities and identity. A client may call it first for up-front version selection, or use it as a compatibility probe.
- A version the server does not support returns `UnsupportedProtocolVersionError` listing the supported versions.
- Servers identify themselves in each result's `_meta` (`io.modelcontextprotocol/serverInfo`).
- List results (`tools/list`, `resources/list`, `prompts/list`, and `server/discover`) carry `ttlMs` and `cacheScope` so clients can cache them; servers **SHOULD** return tools in a deterministic order, which also improves LLM prompt-cache hit rates (see [Prompt caching in depth](lesson:ctx-prompt-caching)).
- Because there is no connection state, the tool list **must not vary per connection** (it may vary by the authorization presented on the request). Servers that need state across calls return explicit handles (for example `basket_id`) and accept them as tool arguments.

**Why the change?** Stateless requests can be load-balanced across any server instance without sticky sessions or a shared session store, which is what remote servers at scale need. The operational consequences are covered in [Advanced MCP](lesson:mcp-advanced).

**Backward compatibility.** A dual-era client tries a modern request first. If an HTTP server returns `400` without a recognizable modern JSON-RPC error body, the client falls back to `initialize`. The TypeScript v2 SDK's `serveStdio` and HTTP handler, and the Python v2 SDK, answer both eras from the same server code.

:::warning Don't memorize only one era
Exam items written against the 2025 material will mention the `initialize` handshake and capability negotiation at connection time; current code you write uses per-request `_meta`. Know both: *legacy* = negotiate once per connection via `initialize`; *current* = every request is self-describing, `server/discover` advertises capabilities.
:::

## The primitives

MCP's value is a shared vocabulary for what servers offer and what clients offer. The defining question for each primitive is **who controls it**.

| Primitive | Offered by | Controlled by | Purpose | Key methods |
|---|---|---|---|---|
| **Tools** | Server | Model | Actions and computations the model decides to invoke | `tools/list`, `tools/call` |
| **Resources** | Server | Application (host/user) | Read-only context identified by URI | `resources/list`, `resources/templates/list`, `resources/read` |
| **Prompts** | Server | User | Reusable templated messages and workflows | `prompts/list`, `prompts/get` |
| **Elicitation** | Client | Server asks, user answers | Server requests structured input or an out-of-band interaction from the user | `elicitation/create` (via MRTR) |
| **Sampling** | Client | Server asks, host's model answers | Server requests an LLM completion through the host | `sampling/createMessage` (deprecated) |
| **Roots** | Client | Host | Host tells server which directories/URIs it may operate on | `roots/list` (deprecated) |

### Tools: model-controlled actions

A tool has a `name`, optional `title` and `description`, a JSON Schema `inputSchema`, an optional `outputSchema`, and optional `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`). The model chooses when to call it; the host should keep a human able to deny invocations, and **must treat annotations as untrusted** unless the server is trusted. Results can include text, image, audio, `resource_link` and embedded `resource` content, plus `structuredContent` that conforms to the `outputSchema`. Tools are the primitive most hosts support; the Messages API MCP connector supports *only* tools.

### Resources: application-controlled context

Resources are data identified by a URI (`file:///repo/README.md`, `postgres://prod/schema/orders`, `tickets://open/summary`). Static resources appear in `resources/list`; parameterized ones are **resource templates** using RFC 6570 URI templates (`users://{userId}/profile`). The host decides how to surface them: Claude Code lets the user `@`-mention them, other hosts may attach them automatically or let the user pick. Clients can opt in to update notifications through `subscriptions/listen` (2026-07-28) or `resources/subscribe` (legacy).

The architectural reason resources exist: **they expose catalogs without making the model explore**. Instead of a model calling `list_tables`, then `describe_table` twelve times, the server publishes `schema://orders-db` as one resource the host can attach. That saves turns, tokens and errors.

:::exam Resources as content catalogs (CCAR-F 2.4)
"Agents waste many calls exploring what data exists" → expose a **content catalog as an MCP resource** (issue summaries, documentation hierarchy, database schema) so the agent sees what is available without exploratory tool calls. Distractors: "add a `list_everything` tool", "increase max turns", or "put the whole schema in the system prompt for every request."
:::

### Prompts: user-controlled templates

Prompts are named templates with typed arguments that return a list of messages. They are designed for the *user* to invoke explicitly, for example as a slash command. Claude Code exposes MCP prompts as `/mcp__<server>__<prompt>` commands. Use prompts to package a team's best workflow ("triage this incident using our runbook") next to the tools it needs.

### Elicitation: asking the user, through the client

Elicitation lets a server ask the user for input mid-operation. Two modes exist:

- **Form mode**: the server sends a message and a *restricted* JSON Schema (a flat object of strings, numbers, booleans and enums; multi-select enums are the only arrays). The client renders a form and returns `{"action": "accept" | "decline" | "cancel", "content": {...}}`. Servers **MUST NOT** request secrets (passwords, API keys, tokens, payment credentials) in form mode.
- **URL mode** (introduced 2025-11-25): the server sends a URL for an out-of-band interaction (third-party OAuth, payment, entering an API key) that must not pass through the client. `accept` means only that the user consented to open the URL.

Clients declare support per mode in their capabilities: `{"elicitation": {"form": {}, "url": {}}}`; an empty object means form only.

### Sampling and roots: still in the spec, now deprecated

- **Sampling** let a server ask the host's model for a completion (`sampling/createMessage`) so servers could use LLM reasoning without their own API key, with the host keeping control over model choice and user approval.
- **Roots** let the host tell a server which filesystem roots or URIs it may touch.

The 2026-07-28 revision **deprecates Roots, Sampling and Logging** (minimum twelve-month deprecation window; they still work). Suggested migrations: pass directories via tool parameters, resource URIs or server configuration instead of roots; call an LLM provider API directly instead of sampling; log to `stderr` or use OpenTelemetry instead of protocol logging. Learn them anyway: existing servers use them, and the exam blueprint still lists them as client primitives.

## Multi Round-Trip Requests: how servers ask clients for things now

In the legacy era a server could send its *own* JSON-RPC request (`elicitation/create`, `sampling/createMessage`, `roots/list`) back to the client mid-operation. That required a persistent bidirectional channel and server-side state. In 2026-07-28 that pattern is gone; servers **MUST** use MRTR:

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client
  participant S as Server
  C->>S: tools/call id 1
  S-->>C: result resultType input_required with inputRequests and requestState
  Note over C,S: Original request is finished
  C->>U: Render elicitation form
  U-->>C: Answers
  C->>S: tools/call id 2 with same arguments plus inputResponses and requestState
  S-->>C: result resultType complete
```

```json
{
  "jsonrpc": "2.0", "id": 1,
  "result": {
    "resultType": "input_required",
    "inputRequests": {
      "confirm_refund": {
        "method": "elicitation/create",
        "params": {
          "mode": "form",
          "message": "Refund $129.00 to the card ending 4242?",
          "requestedSchema": {
            "type": "object",
            "properties": {"approve": {"type": "boolean"}},
            "required": ["approve"]
          }
        }
      }
    },
    "requestState": "AEAD-protected-blob"
  }
}
```

Rules worth knowing:

- Only `tools/call`, `resources/read` and `prompts/get` may return `InputRequiredResult`.
- The retry is a **new request with a new JSON-RPC id**; it repeats the original params plus `inputResponses` keyed like `inputRequests`, and echoes `requestState` byte for byte.
- `requestState` is opaque to the client but **attacker-controlled input to the server**: servers must integrity-protect it (HMAC/AEAD) when it influences authorization or business logic, and should bind it to the principal, a short TTL and the originating request.
- A server must not send an input request type the client did not declare in its capabilities.

## Transports

The protocol is transport-agnostic, but two standard transports exist.

### stdio

The host launches the server as a **child process** and exchanges newline-delimited JSON-RPC over stdin/stdout. Characteristics:

- Local only; one client per process; the process lives as long as the host keeps it.
- Credentials come from the **environment** (the spec says stdio implementations should not use the OAuth flow).
- **Never write anything except protocol messages to stdout.** A stray `print()` or `console.log()` corrupts the stream. Log to stderr.
- Cancellation uses the `notifications/cancelled` message (the only client-sent core notification in 2026-07-28).

### Streamable HTTP

The server is an independent process exposing **one MCP endpoint** (for example `https://mcp.example.com/mcp`). In 2026-07-28:

- Every client message is its own HTTP `POST` with `Accept: application/json, text/event-stream`.
- The server answers each request with either a single JSON object or an SSE stream *scoped to that request* (progress notifications, then the final response). Closing that stream cancels the request.
- Required headers mirror body fields so gateways can route without parsing JSON: `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` (for `tools/call`, `resources/read`, `prompts/get`). Servers reject header/body mismatches with `400` and `HeaderMismatch` (`-32020`).
- Long-lived change notifications (list changed, resource updated) flow on a `subscriptions/listen` response stream.
- No `GET` stream, no `Mcp-Session-Id`, no `Last-Event-ID` resumption: a broken stream loses the in-flight request and the client re-issues it.
- Servers **MUST** validate `Origin` (DNS-rebinding defense), **SHOULD** bind to `127.0.0.1` when local, and **SHOULD** authenticate every request.

In 2025-03-26 through 2025-11-25, Streamable HTTP additionally supported sessions (`Mcp-Session-Id`, terminated by `DELETE`), a standalone `GET` SSE stream for server-initiated messages, and resumable streams.

### HTTP+SSE (legacy, deprecated)

The original 2024-11-05 remote transport used two endpoints: a `GET` SSE stream for server-to-client messages and a separate `POST` endpoint. It has been deprecated since 2025-03-26 and is formally in the Deprecated state. Hosts still accept it (Claude Code: `--transport sse`), but build new servers on Streamable HTTP.

| | stdio | Streamable HTTP | HTTP+SSE (legacy) |
|---|---|---|---|
| Where it runs | Child process on the user's machine | Anywhere reachable over HTTPS | Anywhere |
| Clients per server | One | Many | Many |
| Auth | Environment variables | OAuth 2.1 bearer tokens | Varies |
| Scaling | N/A | Stateless, horizontally scalable (2026-07-28) | Sticky connections |
| Use when | Local tools, filesystem, dev utilities, desktop bundles | Shared team/org services, SaaS integrations, connectors | Only for old servers |

## Utilities you will see in traffic

- **Progress**: a request may carry a `progressToken`; the server sends `notifications/progress` on that request's response stream.
- **Cancellation**: close the response stream (HTTP) or send `notifications/cancelled` (stdio).
- **Pagination**: list methods take a `cursor` and return `nextCursor`.
- **Completion**: argument autocompletion for prompts and resource templates.
- **Logging**: `notifications/message`; in 2026-07-28 the log level is set per request via `io.modelcontextprotocol/logLevel` in `_meta`, and the feature is deprecated.
- **Trace context**: `_meta` keys `traceparent`, `tracestate` and `baggage` carry OpenTelemetry context across hops.
- **Extensions**: optional, negotiated add-ons, for example Tasks (`io.modelcontextprotocol/tasks`, long-running operations with polling), Skills over MCP, and MCP Apps (interactive UI rendered inline).

## Security principles baked into the spec

The spec cannot enforce safety, but it states principles every host and server should follow: explicit user consent for data access and tool invocation, hosts must not send resource data elsewhere without consent, tools are arbitrary code execution, and tool descriptions and annotations from untrusted servers are untrusted input. The attack catalog (tool poisoning, prompt injection through tool results, confused deputy, token passthrough) is covered in [Advanced MCP](lesson:mcp-advanced) and [Prompt injection and untrusted content](lesson:sec-prompt-injection).

:::key Key takeaways
- MCP has three roles: the **host** owns the model and policy, a **client** per server holds the connection, **servers** expose capabilities. The model never calls a server directly.
- Everything is JSON-RPC 2.0. Protocol errors use the JSON-RPC `error` channel; tool failures use a normal result with `isError: true`.
- The current spec (2026-07-28) is **stateless**: no `initialize`, no sessions, per-request `_meta` with version and capabilities, `server/discover`, and MRTR (`input_required` + retry) for server-to-client requests. The legacy era negotiates once via `initialize`.
- Server primitives: tools (model-controlled), resources (application-controlled, URI-addressed, ideal for catalogs), prompts (user-controlled templates). Client primitives: elicitation (form or URL mode), plus deprecated sampling and roots.
- Transports: stdio for local child processes (never write to stdout), Streamable HTTP for remote servers, HTTP+SSE only for legacy.
- Tools from all connected servers are available to the model simultaneously, so naming and descriptions decide which one gets picked.
:::

```quiz
[
 {"q": "In an MCP deployment, which component decides whether a tool call proposed by the model is actually executed and enforces user consent?",
  "options": ["The MCP server that implements the tool", "The host, through its MCP client", "The model, by reading tool annotations", "The OAuth authorization server"],
  "answer": 1,
  "explain": "The host owns the model, the conversation and the security policy, and executes calls through its client. Servers only answer requests, annotations are untrusted hints, and the authorization server only issues tokens."},
 {"q": "Under the 2026-07-28 spec revision, how does a server learn which protocol version and capabilities a client supports?",
  "options": ["From one initialize request at connection start", "From the Mcp-Session-Id header it minted", "From _meta fields carried on every request", "From a roots/list call it sends to the client"],
  "answer": 2,
  "explain": "2026-07-28 removed the initialize handshake and sessions. Each request carries io.modelcontextprotocol/protocolVersion and clientCapabilities in _meta. The initialize flow is the legacy behavior."},
 {"q": "An agent repeatedly calls list_tables and describe_table to discover what a database holds before answering. Which MCP design change most directly fixes this?",
  "options": ["Publish the schema as an MCP resource catalog", "Raise the agent's maximum number of turns", "Merge every database tool into one run_sql tool", "Move the server from Streamable HTTP to stdio"],
  "answer": 0,
  "explain": "Resources exist to expose content catalogs (schemas, issue summaries, doc trees) so the agent sees what exists without exploratory calls. More turns or a generic tool keep the exploration; the transport is irrelevant."},
 {"q": "A server needs the user to confirm a refund amount during a tools/call on a 2026-07-28 connection. What happens on the wire?",
  "options": ["The server sends its own elicitation/create request on a GET stream", "Server returns input_required; client retries with new id and inputResponses", "The server returns isError true and asks the model to collect the amount", "The server holds the HTTP response open until the user approves in a browser"],
  "answer": 1,
  "explain": "MRTR replaces server-initiated requests: the interim result carries the elicitation request and requestState, and the client retries the original request with a new JSON-RPC id plus inputResponses."},
 {"q": "Your local stdio server works in the Inspector but fails in Claude Desktop with JSON parse errors after a few calls. What is the most likely cause?",
  "options": ["It has no OAuth configuration", "It prints debug text to stdout", "Its tool list order is not deterministic", "Claude Desktop only accepts Streamable HTTP"],
  "answer": 1,
  "explain": "On stdio, stdout carries the JSON-RPC stream, so any print or console.log output corrupts it. Log to stderr. Local stdio servers don't use OAuth, and Desktop runs stdio servers fine."}
]
```

```flashcards
[
  {"front": "MCP host vs client vs server", "back": "Host = AI app owning model and policy; client = one connector per server inside the host; server = exposes tools/resources/prompts"},
  {"front": "Current MCP spec revision (Nov 2026)", "back": "2026-07-28: stateless, no initialize, no sessions, per-request _meta, server/discover, MRTR"},
  {"front": "Who controls each server primitive?", "back": "Tools: model. Resources: application/host. Prompts: user."},
  {"front": "Two elicitation modes", "back": "Form (restricted flat JSON Schema, never secrets) and URL (out-of-band page for OAuth, payments, API keys)"},
  {"front": "Which MCP features did 2026-07-28 deprecate?", "back": "Roots, Sampling and Logging (plus HTTP+SSE transport and Dynamic Client Registration)"},
  {"front": "MRTR interim result", "back": "resultType: input_required with inputRequests and opaque requestState; client retries with a new id plus inputResponses"},
  {"front": "Protocol error vs tool execution error", "back": "Protocol: JSON-RPC error object (unknown tool, malformed). Tool execution: normal result with isError: true, for the model to self-correct"},
  {"front": "Streamable HTTP required request headers (2026-07-28)", "back": "MCP-Protocol-Version, Mcp-Method, and Mcp-Name for tools/call, resources/read, prompts/get"},
  {"front": "stdio golden rule", "back": "Only JSON-RPC on stdout; logs go to stderr"}
]
```
