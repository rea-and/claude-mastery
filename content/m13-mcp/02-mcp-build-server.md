---
id: mcp-build-server
title: "Building MCP servers"
minutes: 45
level: intermediate
certs: ["CCAR-F:2.2", "CCDV-F:tools-mcp", "CCAR-P:integration"]
summary: "Build, test and package complete MCP servers in Python (MCPServer, formerly FastMCP) and TypeScript (McpServer v2) with tools, resources, prompts, structured output and structured error responses that let an agent recover intelligently."
---

The protocol model from [MCP architecture and primitives](lesson:mcp-architecture) becomes useful only when you can ship a server that an agent uses *well*. That depends less on wiring than on two design decisions: what your tools return when they succeed (structured, compact, schema-described data) and what they return when they fail (a categorized, actionable error rather than "Operation failed"). This lesson builds the same order-support server twice, in Python and TypeScript, then tests and packages it. Remote deployment, OAuth and scaling are in [Advanced MCP](lesson:mcp-advanced); general tool-interface design (naming, descriptions, how many tools) is in [Designing great tools](lesson:tools-design).

:::note SDK versions used here
Both official Tier 1 SDKs shipped v2 releases that implement the 2026-07-28 spec while still answering 2025-era clients:
- **Python**: package `mcp` 2.x. `FastMCP` was renamed **`MCPServer`** (`from mcp.server import MCPServer`; `mcp.server.fastmcp` no longer exists). Requires Python 3.10+.
- **TypeScript**: v2 ships as separate packages, `@modelcontextprotocol/server` and `@modelcontextprotocol/client`, plus framework adapters (`@modelcontextprotocol/node`, `/express`, `/hono`, `/fastify`). v1.x (`@modelcontextprotocol/sdk`) implements 2025-11-25.
If you maintain v1 code you will still see `from mcp.server.fastmcp import FastMCP` and `new McpServer(...)` + `server.connect(new StdioServerTransport())`. Check each SDK's migration guide before upgrading.
:::

## The server we are building

An order-support server for a customer-service agent:

| Primitive | Name | Why it is this primitive |
|---|---|---|
| Tool | `get_order` | Model decides when to look up an order; returns structured data |
| Tool | `search_orders` | Model-driven query; must distinguish "no matches" from "lookup failed" |
| Tool | `issue_refund` | State-changing action with business rules; destructive annotation |
| Resource | `policies://refunds` | Static catalog the host can attach so the model doesn't guess the policy |
| Resource template | `orders://{order_id}/timeline` | Addressable read-only context for a specific order |
| Prompt | `triage_ticket` | User-invoked workflow template |

## Structured error responses: the design that matters most

Before writing code, decide the error contract. An agent can only recover well if the tool tells it *what kind* of failure happened.

MCP gives you two channels (see the architecture lesson):

- **Protocol errors** (JSON-RPC `error`): unknown tool, malformed request, server crash. The model rarely can fix these.
- **Tool execution errors**: a normal result with `isError: true` and content the model reads. The spec puts **input validation errors, API failures and business-logic errors** here precisely so the model can self-correct.

Within the `isError` channel, a generic `"Operation failed"` is the anti-pattern: the agent cannot tell whether to retry, fix its input, ask the user, or give up, so it guesses, often by retrying a non-retryable failure or by abandoning a transient one. Return structured metadata instead:

| Category | Example | Retryable? | What the agent should do |
|---|---|---|---|
| `transient` | Upstream timeout, 503, rate limit | Yes (with backoff) | Retry, possibly after `retry_after_seconds`; escalate after N attempts |
| `validation` | Bad order ID format, date in the past | No (not as-is) | Fix the input and call again |
| `business` | Refund exceeds policy window, account on hold | No | Explain to the customer using the provided message; escalate if appropriate |
| `permission` | Caller lacks scope for refunds over $500 | No | Escalate to a human or a privileged path; do not retry |
| `not_found` | Order does not exist | No | Ask the user to confirm the ID |

A good error payload, serialized as the text content of an `isError: true` result:

```json
{
  "errorCategory": "business",
  "isRetryable": false,
  "code": "REFUND_WINDOW_EXPIRED",
  "message": "Order A-1001 was delivered 47 days ago; refunds are allowed within 30 days.",
  "customerMessage": "This order is outside our 30-day refund window, but I can offer store credit.",
  "suggestedAction": "offer_store_credit"
}
```

Note the two messages: `message` is for the agent's reasoning; `customerMessage` is safe, friendly wording it can relay. For business-rule violations, `isRetryable: false` plus a customer-facing explanation stops the agent from looping and lets it communicate appropriately.

### Empty results are successes

The single most consequential distinction: **"I searched and found nothing" is a successful result; "I could not search" is an error.**

```json
// Success: the query ran, nothing matched -> isError false
{"orders": [], "total": 0, "query": {"email": "ana@example.com", "status": "open"}}

// Failure: the query never ran -> isError true
{"errorCategory": "transient", "isRetryable": true, "code": "ORDERS_DB_TIMEOUT",
 "message": "Order database did not respond within 5s.", "retry_after_seconds": 2}
```

If a timeout is reported as `[]`, the agent confidently tells the customer they have no orders. If an empty result is reported as an error, the agent retries pointlessly or escalates. Both are silent-failure bugs.

:::exam CCAR-F 2.2 in one box
Know: the **`isError` flag** pattern; the four categories **transient / validation / business / permission**; why uniform "Operation failed" errors block recovery; **retryable vs non-retryable** and that metadata like `isRetryable` prevents wasted retries; `retriable: false` plus a **customer-friendly explanation** for business violations; **access failure vs valid empty result**. Also: subagents should **recover locally from transient errors** and propagate to the coordinator only what they could not resolve, together with partial results and what was attempted (see [Reliability: errors, escalation and provenance](lesson:agents-reliability)). Typical distractors: "throw an exception so the request fails" (turns a recoverable error into a protocol error), "return an empty list on timeout", "always retry three times".
:::

## Python: complete server with MCPServer

Install with `uv init orders && cd orders && uv add "mcp[cli]"`. The SDK builds tool schemas from type hints, `Annotated[..., Field(...)]` metadata and docstrings, and builds an `outputSchema` from the return type.

```python title="orders_server.py"
"""Order-support MCP server (Python SDK v2, MCPServer)."""

import json
import logging
import sys
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.mcpserver.prompts.base import Message, UserMessage
from mcp.types import ToolAnnotations

# stdio servers must never write to stdout: route all logs to stderr.
logging.basicConfig(stream=sys.stderr, level=logging.INFO)
log = logging.getLogger("orders")

mcp = MCPServer(
    "orders",
    instructions="Order lookup and refunds for Acme support. Read policies://refunds before refunding.",
)

# ---- Fake data layer ------------------------------------------------------
ORDERS = {
    "A-1001": {"email": "ana@example.com", "status": "delivered", "total": 129.00,
               "delivered_on": "2026-10-12", "items": ["Trail shoes"]},
    "A-1002": {"email": "ana@example.com", "status": "shipped", "total": 42.50,
               "delivered_on": None, "items": ["Socks x3"]},
}
REFUND_WINDOW_DAYS = 30
AGENT_REFUND_LIMIT = 500.00


class UpstreamTimeout(Exception):
    pass


def db_get(order_id: str) -> dict | None:
    # Real code would call a database; raise UpstreamTimeout on timeouts.
    return ORDERS.get(order_id)


def tool_error(category: str, code: str, message: str, *, retryable: bool,
               customer_message: str | None = None, **extra) -> ToolError:
    """Build a model-visible tool error (isError: true) with structured metadata."""
    payload = {"errorCategory": category, "isRetryable": retryable,
               "code": code, "message": message}
    if customer_message:
        payload["customerMessage"] = customer_message
    payload.update(extra)
    return ToolError(json.dumps(payload))


# ---- Output models (become outputSchema + structuredContent) --------------
class OrderSummary(BaseModel):
    order_id: str
    status: Literal["processing", "shipped", "delivered", "refunded"]
    total: float = Field(description="Order total in USD.")
    delivered_on: str | None = Field(description="ISO date, null if not delivered.")
    items: list[str]


class OrderSearchResult(BaseModel):
    orders: list[OrderSummary]
    total: int = Field(description="Number of matching orders. 0 is a valid, successful result.")


class RefundResult(BaseModel):
    order_id: str
    refunded_amount: float
    refund_id: str


# ---- Tools ----------------------------------------------------------------
@mcp.tool(title="Get order", annotations=ToolAnnotations(read_only_hint=True, open_world_hint=False))
def get_order(
    order_id: Annotated[str, Field(pattern=r"^A-\d{4}$", description="Order ID like A-1001.")],
) -> OrderSummary:
    """Look up one order by its exact ID. Returns status, total, delivery date and items.
    Use search_orders when you only know the customer's email."""
    try:
        row = db_get(order_id)
    except UpstreamTimeout:
        raise tool_error("transient", "ORDERS_DB_TIMEOUT",
                         "Order database timed out.", retryable=True, retry_after_seconds=2)
    if row is None:
        raise tool_error("not_found", "ORDER_NOT_FOUND",
                         f"No order {order_id}.", retryable=False,
                         customer_message="I couldn't find that order number. Could you double-check it?")
    return OrderSummary(order_id=order_id, status=row["status"], total=row["total"],
                        delivered_on=row["delivered_on"], items=row["items"])


@mcp.tool(title="Search orders", annotations=ToolAnnotations(read_only_hint=True, open_world_hint=False))
def search_orders(
    email: Annotated[str, Field(description="Customer email, exact match.")],
    status: Literal["processing", "shipped", "delivered", "refunded"] | None = None,
    limit: Annotated[int, Field(ge=1, le=20)] = 10,
) -> OrderSearchResult:
    """Find a customer's orders by email, optionally filtered by status.
    An empty list means the search succeeded and nothing matched."""
    matches = [
        OrderSummary(order_id=oid, status=r["status"], total=r["total"],
                     delivered_on=r["delivered_on"], items=r["items"])
        for oid, r in ORDERS.items()
        if r["email"] == email and (status is None or r["status"] == status)
    ][:limit]
    return OrderSearchResult(orders=matches, total=len(matches))


@mcp.tool(title="Issue refund",
          annotations=ToolAnnotations(read_only_hint=False, destructive_hint=True,
                                      idempotent_hint=False, open_world_hint=False))
def issue_refund(
    order_id: Annotated[str, Field(pattern=r"^A-\d{4}$")],
    amount: Annotated[float, Field(gt=0, description="Amount in USD, at most the order total.")],
    reason: Annotated[str, Field(min_length=5, max_length=200)],
) -> RefundResult:
    """Refund all or part of a delivered order. Enforces the refund policy in
    policies://refunds; refunds above $500 require a human supervisor."""
    row = db_get(order_id)
    if row is None:
        raise tool_error("not_found", "ORDER_NOT_FOUND", f"No order {order_id}.", retryable=False)
    if amount > row["total"]:
        raise tool_error("validation", "AMOUNT_EXCEEDS_TOTAL",
                         f"Requested {amount:.2f} but order total is {row['total']:.2f}.",
                         retryable=False)
    if row["delivered_on"] is None:
        raise tool_error("business", "NOT_DELIVERED", "Order has not been delivered yet.",
                         retryable=False,
                         customer_message="This order hasn't arrived yet, so it can't be refunded. I can help track it instead.")
    age = (date.today() - date.fromisoformat(row["delivered_on"])).days
    if age > REFUND_WINDOW_DAYS:
        raise tool_error("business", "REFUND_WINDOW_EXPIRED",
                         f"Delivered {age} days ago; window is {REFUND_WINDOW_DAYS} days.",
                         retryable=False,
                         customer_message="This order is outside our 30-day refund window, but I can offer store credit.",
                         suggestedAction="offer_store_credit")
    if amount > AGENT_REFUND_LIMIT:
        raise tool_error("permission", "SUPERVISOR_REQUIRED",
                         f"Refunds over ${AGENT_REFUND_LIMIT:.0f} need a supervisor.",
                         retryable=False, suggestedAction="escalate_to_human")
    log.info("refund issued order=%s amount=%.2f", order_id, amount)
    row["status"] = "refunded"
    return RefundResult(order_id=order_id, refunded_amount=amount, refund_id=f"RF-{order_id}")


# ---- Resources ------------------------------------------------------------
@mcp.resource("policies://refunds")
def refund_policy() -> str:
    """Current refund policy (authoritative)."""
    return ("Refunds: delivered orders only, within 30 days of delivery. "
            "Agents may refund up to $500; above that, escalate to a supervisor. "
            "Outside the window, offer store credit.")


@mcp.resource("orders://{order_id}/timeline")
def order_timeline(order_id: str) -> str:
    """Event timeline for one order."""
    row = ORDERS.get(order_id)
    if row is None:
        return f"No timeline: order {order_id} not found."
    return f"{order_id}: placed -> {row['status']} (delivered_on={row['delivered_on']})"


# ---- Prompts --------------------------------------------------------------
@mcp.prompt(title="Triage a support ticket")
def triage_ticket(
    ticket_text: Annotated[str, Field(description="The customer's message.")],
) -> list[Message]:
    """Triage a ticket using Acme's refund policy."""
    return [UserMessage(
        "Triage this ticket. First read policies://refunds, then look up the order. "
        "Classify as refund / tracking / other, and propose the next action.\n\n"
        f"<ticket>{ticket_text}</ticket>"
    )]


if __name__ == "__main__":
    mcp.run(transport="stdio")
```

What the SDK does for you:

- **Input validation**: `pattern`, `ge`/`le`, `Literal` and `min_length` become JSON Schema constraints. Out-of-range input returns a tool error (`isError: true`) before your function runs, so the model can retry with a corrected value.
- **Structured output**: returning a Pydantic model generates `outputSchema` and fills both `structuredContent` and a serialized-JSON text block (the spec asks servers to include the text block for backward compatibility). Primitive returns are wrapped as `{"result": ...}`; `@mcp.tool(structured_output=False)` makes a tool text-only.
- **Errors**: `ToolError` produces `isError: true` with your message in `content`. Any *other* exception is treated as a crash: the client sees only a generic "Error executing tool ..." and the traceback goes to the server log. Raising `MCPError` turns the whole call into a JSON-RPC protocol error, which is rarely what you want inside a tool. You can also return `CallToolResult(is_error=True, ...)` from `mcp.types` directly.
- **Context**: add a `ctx: Context` parameter (`from mcp.server.mcpserver import Context`) to read `ctx.request_id`, `ctx.headers` (HTTP only; client-supplied, never use for identity), call `await ctx.report_progress(progress, total, message)` or `await ctx.read_resource(uri)`. It is hidden from the input schema.

Run over HTTP instead of stdio with `mcp.run(transport="streamable-http", host="127.0.0.1", port=8000)` (endpoint `/mcp`), or mount `mcp.streamable_http_app()` in a Starlette/FastAPI app. Production options (`stateless_http`, `json_response`, `transport_security`) are covered in [Advanced MCP](lesson:mcp-advanced).

## TypeScript: the same server with McpServer v2

```bash
npm init -y
npm install @modelcontextprotocol/server zod
npm install -D typescript @types/node
# package.json: "type": "module", "bin": {"orders": "./build/index.js"}, "scripts": {"build": "tsc"}
```

```typescript title="src/index.ts"
#!/usr/bin/env node
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

type Order = { email: string; status: "processing" | "shipped" | "delivered" | "refunded";
               total: number; deliveredOn: string | null; items: string[] };

const ORDERS: Record<string, Order> = {
  "A-1001": { email: "ana@example.com", status: "delivered", total: 129, deliveredOn: "2026-10-12", items: ["Trail shoes"] },
  "A-1002": { email: "ana@example.com", status: "shipped", total: 42.5, deliveredOn: null, items: ["Socks x3"] },
};
const REFUND_WINDOW_DAYS = 30;
const AGENT_REFUND_LIMIT = 500;

type Category = "transient" | "validation" | "business" | "permission" | "not_found";

// Model-visible tool error: a normal result with isError: true and structured metadata.
function toolError(category: Category, code: string, message: string,
                   opts: { retryable: boolean; customerMessage?: string; [k: string]: unknown }) {
  const { retryable, ...extra } = opts;
  const payload = { errorCategory: category, isRetryable: retryable, code, message, ...extra };
  return { content: [{ type: "text" as const, text: JSON.stringify(payload) }], isError: true };
}

const OrderSummary = z.object({
  order_id: z.string(),
  status: z.enum(["processing", "shipped", "delivered", "refunded"]),
  total: z.number().describe("Order total in USD"),
  delivered_on: z.string().nullable().describe("ISO date, null if not delivered"),
  items: z.array(z.string()),
});

const summarize = (id: string, o: Order) => ({
  order_id: id, status: o.status, total: o.total, delivered_on: o.deliveredOn, items: o.items,
});

// serveStdio calls this factory whenever it needs an instance, so return a fresh server each time.
function createServer(): McpServer {
  const server = new McpServer({ name: "orders", version: "1.0.0" });

  server.registerTool(
    "get_order",
    {
      title: "Get order",
      description: "Look up one order by exact ID (e.g. A-1001). Use search_orders if you only know the email.",
      inputSchema: z.object({ order_id: z.string().regex(/^A-\d{4}$/).describe("Order ID like A-1001") }),
      outputSchema: OrderSummary,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ order_id }) => {
      const order = ORDERS[order_id];
      if (!order) {
        return toolError("not_found", "ORDER_NOT_FOUND", `No order ${order_id}.`, {
          retryable: false,
          customerMessage: "I couldn't find that order number. Could you double-check it?",
        });
      }
      const out = summarize(order_id, order);
      return { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out };
    },
  );

  server.registerTool(
    "search_orders",
    {
      title: "Search orders",
      description: "Find a customer's orders by email. An empty list means the search succeeded and nothing matched.",
      inputSchema: z.object({
        email: z.string().describe("Customer email, exact match"),
        status: z.enum(["processing", "shipped", "delivered", "refunded"]).optional(),
        limit: z.number().int().min(1).max(20).default(10),
      }),
      outputSchema: z.object({ orders: z.array(OrderSummary), total: z.number().int() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ email, status, limit }) => {
      const orders = Object.entries(ORDERS)
        .filter(([, o]) => o.email === email && (!status || o.status === status))
        .slice(0, limit)
        .map(([id, o]) => summarize(id, o));
      const out = { orders, total: orders.length };
      return { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out };
    },
  );

  server.registerTool(
    "issue_refund",
    {
      title: "Issue refund",
      description: "Refund a delivered order within policy (policies://refunds). Refunds over $500 need a supervisor.",
      inputSchema: z.object({
        order_id: z.string().regex(/^A-\d{4}$/),
        amount: z.number().positive().describe("USD, at most the order total"),
        reason: z.string().min(5).max(200),
      }),
      outputSchema: z.object({ order_id: z.string(), refunded_amount: z.number(), refund_id: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ order_id, amount }) => {
      const order = ORDERS[order_id];
      if (!order) return toolError("not_found", "ORDER_NOT_FOUND", `No order ${order_id}.`, { retryable: false });
      if (amount > order.total) {
        return toolError("validation", "AMOUNT_EXCEEDS_TOTAL",
          `Requested ${amount} but total is ${order.total}.`, { retryable: false });
      }
      if (!order.deliveredOn) {
        return toolError("business", "NOT_DELIVERED", "Order not delivered yet.", {
          retryable: false,
          customerMessage: "This order hasn't arrived yet, so it can't be refunded. I can help track it instead.",
        });
      }
      const ageDays = Math.floor((Date.now() - Date.parse(order.deliveredOn)) / 86_400_000);
      if (ageDays > REFUND_WINDOW_DAYS) {
        return toolError("business", "REFUND_WINDOW_EXPIRED",
          `Delivered ${ageDays} days ago; window is ${REFUND_WINDOW_DAYS} days.`, {
            retryable: false,
            customerMessage: "This order is outside our 30-day refund window, but I can offer store credit.",
            suggestedAction: "offer_store_credit",
          });
      }
      if (amount > AGENT_REFUND_LIMIT) {
        return toolError("permission", "SUPERVISOR_REQUIRED",
          `Refunds over $${AGENT_REFUND_LIMIT} need a supervisor.`,
          { retryable: false, suggestedAction: "escalate_to_human" });
      }
      order.status = "refunded";
      console.error(`refund issued order=${order_id} amount=${amount}`); // stderr only
      const out = { order_id, refunded_amount: amount, refund_id: `RF-${order_id}` };
      return { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out };
    },
  );

  server.registerResource(
    "refund-policy",
    "policies://refunds",
    { title: "Refund policy", description: "Authoritative refund rules", mimeType: "text/plain" },
    async (uri) => ({
      contents: [{
        uri: uri.href,
        text: "Delivered orders only, within 30 days. Agents may refund up to $500; above that escalate. Outside the window offer store credit.",
      }],
    }),
  );

  server.registerResource(
    "order-timeline",
    new ResourceTemplate("orders://{order_id}/timeline", { list: undefined }),
    { title: "Order timeline", mimeType: "text/plain" },
    async (uri, { order_id }) => {
      const o = ORDERS[String(order_id)];
      return { contents: [{ uri: uri.href, text: o ? `${order_id}: ${o.status} (delivered ${o.deliveredOn})` : "not found" }] };
    },
  );

  server.registerPrompt(
    "triage_ticket",
    {
      title: "Triage a support ticket",
      description: "Triage using Acme's refund policy",
      argsSchema: z.object({ ticket_text: z.string().describe("The customer's message") }),
    },
    ({ ticket_text }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Read policies://refunds, look up the order, classify as refund/tracking/other and propose the next action.\n\n<ticket>${ticket_text}</ticket>`,
        },
      }],
    }),
  );

  return server;
}

serveStdio(createServer, { onerror: (err) => console.error("orders server error:", err) });
console.error("orders MCP server running on stdio");
```

TypeScript SDK behaviors to know:

- If a tool handler **throws**, v2 converts it to `isError: true` with the exception message as the text (unmasked). Prefer returning a structured error explicitly, as above, so the model gets categories rather than a bare message.
- The SDK **skips `outputSchema` validation on `isError` results**, so error payloads need not match the success schema.
- Argument validation failures (zod) come back as `isError: true` ("Input validation error: ..."), not as protocol errors, so the model can retry.
- Resource and prompt callbacks have no `isError` channel: throw `ProtocolError(ProtocolErrorCode.InvalidParams, ...)` or a typed subclass such as `ResourceNotFoundError`.
- `serveStdio` negotiates the era per client. Wiring by hand with `server.connect(new StdioServerTransport())` still compiles but serves only 2025-era clients.
- For HTTP, wrap the same factory with `createMcpHandler(...)` and serve it via `toNodeHandler` or a framework adapter (see [Advanced MCP](lesson:mcp-advanced)).

## Designing results the model can use

Structured output is not only for machines. Even though Claude reads the text content, a schema-shaped result is easier for it to reason over and for your host code to validate.

- **Return what the next decision needs, not the whole row.** An order lookup that returns 40 fields when the agent needs 5 burns context on every call and compounds across a long session (see [Managing long context](lesson:ctx-long-context)). Offer a `fields` or `detail: "summary" | "full"` parameter if callers genuinely differ.
- **Use stable identifiers and units** (`total` in USD, ISO dates) and describe them in the schema.
- **Paginate and cap**: `limit` with a sane maximum, plus `next_cursor` when there is more.
- **Return links instead of blobs**: a `resource_link` to `orders://A-1001/timeline` lets the host fetch it only if needed.
- **State lifetimes for handles**: if a tool creates server-side state (a cart, a transaction), return an opaque handle and say in the description how long it lives; an expired handle returns a `not_found`-style tool error the model can recover from.

`structuredContent` (server output data) is unrelated to Claude's [structured outputs](lesson:api-structured-outputs) feature (schema-constrained generation); do not confuse them.

## Testing with the MCP Inspector

The **MCP Inspector** is the official interactive test client. Use it before any host touches your server.

```bash
# Python: launch the Inspector UI wired to your server
uv run mcp dev orders_server.py

# Any server: UI mode
npx @modelcontextprotocol/inspector node build/index.js

# CLI mode, scriptable for CI. The Inspector defaults to the legacy (2025) era;
# test both eras explicitly.
npx @modelcontextprotocol/inspector --cli node build/index.js --protocol-era modern --method tools/list
npx @modelcontextprotocol/inspector --cli node build/index.js --protocol-era legacy --method tools/list
```

A useful test checklist:

1. `tools/list`: names, descriptions and schemas look right; constraints (patterns, enums, bounds) are present; output schemas exist where expected.
2. Happy path per tool, then each error category: verify `isError: true` and that the payload carries category, retryability and messages.
3. Empty-result path returns `isError: false` with an empty list.
4. Invalid input (bad ID pattern, negative amount) is rejected as a tool error, not a crash.
5. Resources and templates resolve; unknown URIs return a proper error.
6. For stdio: nothing but protocol traffic on stdout (a single stray line breaks hosts).
7. Then test with a real host (Claude Code `claude mcp add`, see [MCP servers in Claude Code](lesson:cc-mcp)) and watch whether Claude picks the right tool; if it prefers a built-in tool, improve the description (see [Integrating MCP everywhere](lesson:mcp-integration)).

Also write ordinary unit tests for the business logic behind each tool; the Inspector tests the protocol surface, not your refund rules.

## Logging and observability

- **stdio**: never write to stdout. Use Python's `logging` (stderr by default) or `console.error` in Node. Hosts typically capture stderr into their own logs (Claude Desktop writes per-server log files).
- **HTTP**: stdout logging is fine; emit structured logs with request IDs, tool names, latency and error category.
- **Protocol logging** (`notifications/message`, `ctx.info(...)`) is **deprecated** in 2026-07-28 and only sent when a request opts in via `_meta` log level. Prefer stderr or OpenTelemetry; MCP propagates `traceparent`/`tracestate` in `_meta`, and the Python v2 SDK depends on `opentelemetry-api`.
- **Never log secrets or full tool payloads containing PII** without redaction.

## Packaging and distribution

How users will run the server determines the packaging.

| Distribution | How users run it | Good for |
|---|---|---|
| **npm package** with a `bin` | `npx -y @acme/orders-mcp` in a host config | Node stdio servers for developers |
| **PyPI package** with an entry point | `uvx acme-orders-mcp` | Python stdio servers |
| **Container image** | `docker run -i --rm acme/orders-mcp` (stdio) or deploy as a service | Pinned dependencies, isolation |
| **MCP Bundle (`.mcpb`)** | One-click install in Claude Desktop | Non-developer users on desktop |
| **Remote Streamable HTTP service** | Add a URL as a connector | Teams and organizations; see [Advanced MCP](lesson:mcp-advanced) |

**MCP Bundles** (`.mcpb`, formerly DXT/`.dxt`) are zip archives containing a local server, its dependencies and a `manifest.json` describing how to run it and which user configuration to collect. Claude Desktop for macOS and Windows installs them in one click.

```bash
npm install -g @anthropic-ai/mcpb
cd orders-server
mcpb init      # interactive: writes manifest.json
mcpb pack      # produces orders-server.mcpb
```

```json title="manifest.json (illustrative; check MANIFEST.md for the current manifest_version and fields)"
{
  "manifest_version": "0.3",
  "name": "acme-orders",
  "version": "1.0.0",
  "description": "Acme order lookup and refunds",
  "author": {"name": "Acme Support Engineering"},
  "server": {
    "type": "node",
    "entry_point": "build/index.js",
    "mcp_config": {
      "command": "node",
      "args": ["${__dirname}/build/index.js"],
      "env": {"ACME_API_KEY": "${user_config.api_key}"}
    }
  },
  "user_config": {
    "api_key": {"type": "string", "title": "Acme API key", "sensitive": true, "required": true}
  }
}
```

Sensitive `user_config` values are collected by the host at install time and injected via environment variables, so the key is never committed or typed into a chat. Server types include `node`, `python`, `uv` and `binary`; bundle native dependencies or choose `binary` when the target machine may lack a runtime.

:::pitfall Common server-building mistakes
- Raising generic exceptions for expected failures: the client sees "Error executing tool" and the model learns nothing. Use `ToolError` / explicit `isError` results with categories.
- Returning `[]` or `null` on upstream failure: silent false negatives.
- Vague tool descriptions: in a host with many servers, Claude falls back to built-in tools or picks the wrong server's tool.
- Huge, unpaginated results: context bloat on every call.
- Printing to stdout in a stdio server.
- Relying on implicit per-connection state: in the stateless spec, use explicit handles.
:::

:::key Key takeaways
- Python v2: `MCPServer` with `@mcp.tool`, `@mcp.resource("uri")`, `@mcp.prompt`; type hints and Pydantic models become input and output schemas. TypeScript v2: `McpServer` with `registerTool`, `registerResource` (with `ResourceTemplate`), `registerPrompt`, served via `serveStdio(factory)` or `createMcpHandler`.
- Structured output = `outputSchema` + `structuredContent`, plus a serialized text block for compatibility.
- Expected failures are **tool execution errors** (`isError: true`) carrying `errorCategory` (transient / validation / business / permission), `isRetryable`, an agent-facing message and, for business rules, a customer-facing message.
- A successful empty result is not an error; a failed lookup is never an empty result.
- Test every tool and every error path with the MCP Inspector in both protocol eras before wiring a host.
- Log to stderr on stdio; distribute via npm/PyPI/containers for developers, `.mcpb` for desktop users, or a remote HTTP service for teams.
:::

```quiz
[
 {"q": "A lookup_customer MCP tool times out against the CRM. Which response best supports the agent's recovery?",
  "options": ["Return an empty customer list so the agent keeps going", "Raise an exception so tools/call fails as a JSON-RPC error", "Return isError with category transient and isRetryable true", "Return isError with the text 'Operation failed, try later'"],
  "answer": 2,
  "explain": "A categorized, retryable tool execution error tells the agent to retry with backoff. An empty list is a silent false negative, a protocol error hides the details from the model, and a generic message gives it nothing to decide on."},
 {"q": "issue_refund rejects a refund because the order is outside the 30-day window. What should the error payload carry so the agent responds appropriately?",
  "options": ["Category permission, isRetryable true, an escalation hint", "Category business, isRetryable false, a customer message", "Category transient, isRetryable true, a retry_after value", "Category validation, isRetryable false, the corrected date"],
  "answer": 1,
  "explain": "Policy violations are business errors: not retryable, and a customer-facing explanation lets the agent explain and offer alternatives instead of looping. Nothing about the input is wrong, so it is not a validation error."},
 {"q": "In the Python SDK v2, what does the client see when a decorated tool raises an unanticipated ValueError?",
  "options": ["The ValueError message, returned verbatim with isError true", "A generic 'Error executing tool' message with isError true", "A JSON-RPC -32602 error and no result at all", "Nothing, because the server process exits"],
  "answer": 1,
  "explain": "Unexpected exceptions are treated as crashes: the caller gets a generic message and the traceback goes to the server log. Use ToolError or a CallToolResult with is_error for failures the model should read; MCPError produces a protocol error."},
 {"q": "search_orders runs successfully for a valid email but finds no orders. What should it return?",
  "options": ["isError true with category not_found", "A success result with an empty list", "A JSON-RPC -32602 invalid params error", "isError true with category validation"],
  "answer": 1,
  "explain": "The query ran and matched nothing, which is valid data. Reporting it as an error causes pointless retries or escalation; only a failed lookup should be an error."},
 {"q": "Non-technical colleagues on Claude Desktop need to install your local server in one click and enter an API key once, without editing JSON. What should you ship?",
  "options": ["An npm package plus config-file editing instructions", "An .mcpb bundle with a sensitive user_config field", "A public Streamable HTTP endpoint with no auth", "A Docker image they run with an env var flag"],
  "answer": 1,
  "explain": ".mcpb bundles package the server, its dependencies and a manifest; Claude Desktop installs them in one click and collects sensitive user_config values, injecting them as environment variables."}
]
```

```flashcards
[
  {"front": "Python SDK v2 server class and import", "back": "MCPServer, from mcp.server import MCPServer (FastMCP was renamed; mcp.server.fastmcp is gone)"},
  {"front": "Python: model-visible tool failure", "back": "raise ToolError(...) from mcp.server.mcpserver.exceptions (or return CallToolResult(is_error=True, ...))"},
  {"front": "TypeScript v2 stdio entry point", "back": "serveStdio(createServer) from @modelcontextprotocol/server/stdio; factory returns a fresh McpServer each call"},
  {"front": "Four error categories for MCP tools (CCAR-F 2.2)", "back": "transient (retry), validation (fix input), business (explain, don't retry), permission (escalate)"},
  {"front": "Valid empty result vs access failure", "back": "Empty result = success with [] (isError false). Access failure = isError true, usually transient/permission"},
  {"front": "How structured output appears on the wire", "back": "outputSchema on the tool; structuredContent in the result plus a serialized JSON text block for compatibility"},
  {"front": "Inspector command for both eras", "back": "npx @modelcontextprotocol/inspector --cli <cmd> --protocol-era modern|legacy --method tools/list"},
  {"front": ".mcpb", "back": "MCP Bundle (formerly .dxt): zip of a local server + manifest.json; one-click install in Claude Desktop; build with mcpb init / mcpb pack"},
  {"front": "Where stdio servers log", "back": "stderr (Python logging, console.error); protocol logging is deprecated in 2026-07-28"}
]
```
