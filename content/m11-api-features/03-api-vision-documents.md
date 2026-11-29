---
id: api-vision-documents
title: "Vision, PDFs, Files API and citations"
minutes: 40
level: intermediate
certs: ["CCDV-F:apps-integration", "CCDV-F:prompt-context", "CCAR-F:5.6", "CCAR-P:integration"]
summary: "Send images and PDFs efficiently, upload once with the Files API, estimate visual-token cost, and ground answers with API citations and search_result blocks that preserve provenance."
---

Much real-world input is not plain text: screenshots, scanned invoices, slide decks, contracts, dashboards. Claude reads images and PDFs natively through content blocks, and it can return **machine-verifiable citations** that point to exact passages in the sources you supplied. Getting this right is mostly about three things: choosing the right source type (base64, URL or Files API), understanding what images and pages cost in tokens, and enabling citations so that every claim can be traced back to evidence.

## Images

### Three ways to supply an image

```python title="images.py"
import base64, anthropic
client = anthropic.Anthropic()

b64 = base64.standard_b64encode(open("chart.png", "rb").read()).decode()
uploaded = client.files.upload(file=("receipt.jpg", open("receipt.jpg", "rb"), "image/jpeg"))

resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    messages=[{
        "role": "user",
        "content": [
            {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": b64}},
            {"type": "image", "source": {"type": "url", "url": "https://example.com/dashboard.png"}},
            {"type": "image", "source": {"type": "file", "file_id": uploaded.id}},
            {"type": "text", "text": "Compare the chart with the dashboard and total the receipt."},
        ],
    }],
)
```

```typescript title="images.ts"
import fs from "fs";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
const client = new Anthropic();

const uploaded = await client.files.upload({
  file: await toFile(fs.createReadStream("receipt.jpg"), undefined, { type: "image/jpeg" }),
});

const resp = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  messages: [{
    role: "user",
    content: [
      { type: "image", source: { type: "base64", media_type: "image/png", data: fs.readFileSync("chart.png").toString("base64") } },
      { type: "image", source: { type: "file", file_id: uploaded.id } },
      { type: "text", text: "Compare the chart with the receipt total." },
    ],
  }],
});
```

| Source | Pros | Cons |
|---|---|---|
| `base64` | Works everywhere (the only option on Bedrock and Vertex AI) | Inflates request size by about a third; re-sent every turn |
| `url` | Small requests | The API fetches it; the URL must be reachable and must serve the **same bytes** on later turns (preserved thinking binds bytes, not the URL string) |
| `file` (Files API) | Upload once, reference by ID across many requests; stable bytes | Not available on Bedrock or Vertex AI |

### Formats, limits and cost

- **Formats**: JPEG, PNG, GIF, WebP (animations: first frame only).
- **Per request**: up to 600 images (100 for models with a 200K context window). Above 20 images in one request, a stricter per-image dimension limit applies to every image (including images inside resent `tool_result`s); keep each image at 3,000 px or less on both sides, or stay at 20 or fewer image/document blocks.
- **Per image**: at most 8000 x 8000 px; at most 10 MB base64-encoded on the Claude API (5 MB on Bedrock). The whole request is capped at 128 MB on the first-party API, so many large images hit the request limit before the count; use `file_id` references.
- **Token cost**: images are processed in 28 x 28 px patches, so an image costs `ceil(width/28) x ceil(height/28)` visual tokens after any downscaling.

| Resolution tier | Models | Max long edge | Max visual tokens |
|---|---|---|---|
| High resolution (automatic, no opt-in) | Claude 4.7 and later (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable) | 2,576 px | 4,784 |
| Standard | Older models | 1,568 px | 1,568 |

A 1000 x 1000 image costs 1,296 tokens on either tier; a 1920 x 1080 screenshot costs 2,691 tokens on the high-resolution tier versus 1,560 after downscaling on standard; a 4K image caps at 4,784 on high resolution. At Opus 5.5's $4/MTok that is about $5 per thousand 1-megapixel images. High resolution can cost up to roughly 3x more tokens: if you do not need fine detail (dense documents, UI screenshots, computer use), **downsample before sending**, which also reduces latency.

Images larger than a tier's limits are downscaled preserving aspect ratio, which can make small text illegible and shifts coordinates. For coordinate workflows (bounding boxes, clicking), pre-resize yourself or mark the block to reject oversized images instead of resizing (the image block's `transformations` / `oversized_image: "error"` setting). Screenshots returned to the computer-use toolset are rejected, not downscaled, if they exceed limits.

### Getting good results from images

- **Image before text.** As with long documents, put images first and the question after.
- **Label multiple images** ("Image 1:", "Image 2:" text blocks before each) when you will refer to them.
- **Crop to the region that matters** rather than sending a full desktop at high resolution.
- **Avoid heavy lossy compression** on text-bearing images; JPEG artifacts hurt OCR-like reading.
- **Know the limits**: small (under about 200 px), rotated or low-quality images degrade accuracy; counting many small objects is approximate; spatial reasoning is imperfect. Verify high-stakes reads.

## PDFs

A PDF is a `document` block with a `base64`, `url` or `file` source. Place it before your question.

```python title="pdf_question.py"
doc = client.files.upload(file=("10k.pdf", open("10k.pdf", "rb"), "application/pdf"))

resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=16000,
    messages=[{
        "role": "user",
        "content": [
            {"type": "document", "source": {"type": "file", "file_id": doc.id},
             "title": "FY2026 10-K", "cache_control": {"type": "ephemeral"}},
            {"type": "text", "text": "What were the three largest risk factors added this year?"},
        ],
    }],
)
```

How it is processed: the API extracts each page's **text** and also renders each page as an **image**, so Claude can read charts, tables, diagrams and scanned pages, not just the text layer. Cost: typically 1,500 to 3,000 text tokens per page depending on density, plus up to 1,568 visual tokens per page image (page images are fitted to the standard tier on every model). No PDF surcharge beyond tokens. Use `count_tokens` for exact numbers.

Limits: the whole request up to 128 MB on the first-party API (32 MB on Claude Platform on AWS, Google Cloud Anthropic-managed and Foundry; lower on Bedrock and Vertex), and at most 600 pages per request (100 when the request's context window is under 1M tokens). Standard, unencrypted PDFs only. Dense PDFs can fill the context window before the page limit: split by section, and cache a document you will query repeatedly ([prompt caching](lesson:ctx-prompt-caching)); for many documents, use [batches](lesson:ctx-batches).

Plain text (`.txt`, `.md`, `.csv`) can go in document blocks too, inline (`source: {type: "text", media_type: "text/plain", data: ...}`) or uploaded with MIME `text/plain`. Binary office formats (`.docx`, `.xlsx`) are not supported in document blocks: convert to PDF or text first, or let [code execution](lesson:tools-server-tools) process them.

## The Files API

The Files API (GA, no beta header; `client.files.*` in current SDKs) stores files for reuse across requests.

| Fact | Value |
|---|---|
| Max file size | 500 MB |
| Org storage | 100 GB |
| Lifetime | Until you delete it |
| Cost | Upload, list, delete are free; content is billed as input tokens when used in a message |
| Scope | Workspace |
| Download | Only files **created** by code execution or skills; your uploads cannot be downloaded back |
| Availability | Claude API, Claude Platform on AWS, Foundry (hosted on Anthropic); not Bedrock or Vertex AI |

```python title="files_lifecycle.py"
f = client.files.upload(file=("contract.pdf", open("contract.pdf", "rb"), "application/pdf"))
for q in ["Termination clause?", "Payment schedule?", "Governing law?"]:
    r = client.messages.create(
        model="claude-opus-5-5", max_tokens=4000,
        messages=[{"role": "user", "content": [
            {"type": "document", "source": {"type": "file", "file_id": f.id}},
            {"type": "text", "text": q},
        ]}],
    )
for item in client.files.list():           # auto-paginates
    print(item.id, item.filename, item.size_bytes)
client.files.delete(f.id)
```

The content block type must match the file: PDFs and text go in `document` blocks, images in `image` blocks, and data files for the sandbox in `container_upload` blocks. Older code using `client.beta.files` with the `files-api-2025-04-14` header should migrate to the stable namespace. Do not store secrets in uploaded files, and delete what you no longer need (files persist indefinitely).

## Citations

Asking for quotes in the prompt works, but the citations feature is better: citations are **parsed by the API into structured pointers guaranteed to reference your documents**, the `cited_text` does not count toward output tokens (nor input tokens when passed back), and Anthropic's evaluations show more relevant quotes than prompt-based approaches.

### Enabling and reading citations

Set `citations: {enabled: true}` on each document block (enable all documents or none in a request).

```python title="citations.py"
resp = client.messages.create(
    model="claude-opus-5-5",
    max_tokens=4000,
    messages=[{"role": "user", "content": [
        {"type": "document",
         "source": {"type": "text", "media_type": "text/plain", "data": policy_text},
         "title": "Refund Policy v7",
         "context": "Effective 2026-09-01; supersedes v6",
         "citations": {"enabled": True}},
        {"type": "text", "text": "Can a customer get a refund after 45 days?"},
    ]}],
)
for block in resp.content:
    if block.type == "text":
        print(block.text, end="")
        for c in (block.citations or []):
            print(f'  [{c.document_title}: "{c.cited_text}"]', end="")
```

The response is split into multiple `text` blocks; cited ones carry a `citations` array. Each citation has `cited_text`, `document_index` (0-based across all documents in the request), `document_title`, and a location whose shape depends on the document type:

| Document type | Chunking (citation granularity) | Location type and fields |
|---|---|---|
| Plain text | Automatic sentence chunking | `char_location`: `start_char_index`, `end_char_index` (0-based, end exclusive) |
| PDF | Text extracted and sentence-chunked; images in PDFs cannot be cited | `page_location`: `start_page_number`, `end_page_number` (1-based, end exclusive) |
| Custom content (`source: {type: "content", content: [text blocks]}`) | None: each text block you provide is one citable chunk | `content_block_location`: `start_block_index`, `end_block_index` (0-based, end exclusive) |

Use custom content when you need control over granularity: bullet lists, transcripts by speaker turn, RAG chunks you do not want split further. `title` and `context` are passed to the model but are not citable; `context` is a good place for metadata as text or stringified JSON.

When streaming, citations arrive as `citations_delta` events (one citation per delta) for the current text block.

### Citations and structured data

Citations are **incompatible with structured outputs**: `citations` enabled together with `output_config.format` is a 400, because citations interleave with text. To get a citation per extracted field, ask for one line per field ("field: value", cite each line), then parse lines in code and check that every field has a value and at least one citation; avoid "return only JSON" prompts, which suppress citations. Also note the API version `2026-10-21` rule: never copy a cited text block (with its `citations`) into a **user** message, for example when handing one agent's answer to another; send the text without citations.

### Search result blocks: citations for your own RAG

When your retrieval layer returns chunks, wrap them as `search_result` blocks so Claude cites them like web search results, with your source identifiers attached:

```python title="rag_search_results.py"
def kb_search_tool_result(tool_use_id: str, hits: list[dict]) -> dict:
    return {
        "type": "tool_result",
        "tool_use_id": tool_use_id,
        "content": [
            {"type": "search_result",
             "source": h["url"],                       # any stable string, e.g. kb://article-1234
             "title": h["title"],
             "content": [{"type": "text", "text": h["chunk"]}],
             "citations": {"enabled": True}}
            for h in hits
        ],
    }
```

Fields: `type`, `source`, `title` and `content` (text blocks only) are required; `citations` and `cache_control` are optional. All search results in a request must use the same citation setting. They can be returned from a tool (dynamic RAG) or placed directly in a user message (pre-fetched context). Citations come back as `search_result_location` with `source`, `title`, `search_result_index`, `start_block_index`, `end_block_index` and `cited_text`. This is the cleanest way to preserve **provenance** through an agent pipeline: the source identifier survives into the answer and can be rendered as a link or audited. Retrieval design itself is in [RAG](lesson:ctx-rag); provenance across multi-agent synthesis is in [reliability](lesson:agents-reliability).

```mermaid
sequenceDiagram
  participant App
  participant Claude
  participant KB as "Your search index"
  App->>Claude: question + kb_search tool
  Claude-->>App: tool_use kb_search(query)
  App->>KB: query
  KB-->>App: top chunks with URLs
  App->>Claude: tool_result with search_result blocks (citations enabled)
  Claude-->>App: answer text blocks with search_result_location citations
  App->>App: render claims with source links, log provenance
```

:::exam What the exams probe here
Expect questions on choosing Files API references over repeated base64 for multi-turn or multi-request document work, on image-then-question ordering, on enabling citations per document and reading `cited_text` with location fields, and on preserving source attribution (search_result blocks, citations) through synthesis. Distractors: "ask the model to include quotes in the answer" as the most reliable provenance method, "combine citations with JSON structured outputs", "upload .docx directly as a document block", and "the URL source is re-fetched safely even if its content changes".
:::

:::key Key takeaways
- Images: base64, URL or `file_id`; JPEG/PNG/GIF/WebP; cost is `ceil(w/28) x ceil(h/28)` tokens; high resolution (up to 2,576 px, 4,784 tokens) is automatic on 4.7+ models, so downsample when detail is not needed.
- PDFs: each page contributes text plus a page image; up to 600 pages and 128 MB per request on the first-party API; split dense documents and cache repeated ones.
- Files API (GA, `client.files`): upload once, reference by `file_id`, 500 MB per file, persists until deleted, not on Bedrock/Vertex.
- Citations: enable on every document; locations are char (text), page (PDF) or content block (custom); `cited_text` is free; incompatible with structured outputs.
- `search_result` blocks give your RAG chunks first-class citations with your own source IDs.
:::

```quiz
[
  {"q": "A support bot asks five follow-up questions about the same 300-page PDF in one conversation. Which approach minimizes payload size and keeps the document bytes stable across turns?", "options": ["Re-send the PDF as base64 in every user turn", "Upload once via the Files API; reference the file_id", "Paste the extracted text into the system prompt", "Link a signed URL that is regenerated each turn"], "answer": 1, "explain": "A file_id keeps requests small and guarantees identical bytes on every turn. Repeated base64 bloats requests; extracted text loses page images; a URL is fine only if it serves identical bytes."},
  {"q": "On claude-opus-5-5, roughly how many visual tokens does a 1000 x 1000 px image cost?", "options": ["About 1,296", "About 4,784", "About 250", "About 10,000"], "answer": 0, "explain": "ceil(1000/28) x ceil(1000/28) = 36 x 36 = 1,296. 4,784 is the high-resolution cap for much larger images."},
  {"q": "A team enables citations on contract documents and also sets output_config.format to get JSON. What happens?", "options": ["Citations get embedded inside the JSON fields", "A 400: the two features are incompatible", "Citations are silently dropped by the API", "JSON arrives in a separate citations block"], "answer": 1, "explain": "Citations require interleaving text and citation blocks, which conflicts with schema-constrained output. Use one-line-per-field prompts with citations and parse in code."},
  {"q": "You need citations at the granularity of individual speaker turns in a meeting transcript, without the API splitting turns into sentences. Which document type?", "options": ["A plain text document", "A PDF of the transcript", "A custom content document", "A search_result per sentence"], "answer": 2, "explain": "Custom content documents are not chunked further; each text block you supply is one citable unit, located by content_block_location."},
  {"q": "A RAG tool returns knowledge-base chunks. How do you make Claude's answer cite kb://article IDs natively?", "options": ["Prefix each chunk with its ID and ask Claude to quote it", "Return search_result blocks with source and title", "Attach every chunk ID to the tool's description text", "Merge all retrieved chunks into one PDF document block"], "answer": 1, "explain": "search_result blocks carry a source and title and produce search_result_location citations, preserving provenance automatically."}
]
```

```flashcards
[
  {"front": "Three image source types", "back": "`base64`, `url`, `file` (Files API file_id)"},
  {"front": "Visual token cost formula", "back": "ceil(width/28) x ceil(height/28), after any downscaling"},
  {"front": "High-resolution image tier", "back": "Claude 4.7+ models: up to 2,576 px long edge and 4,784 visual tokens, automatic"},
  {"front": "Max images per request", "back": "600 (100 for 200K-context models); above 20, a stricter per-image size limit applies (stay at or under 3,000 px)"},
  {"front": "PDF limits on the first-party API", "back": "128 MB request, 600 pages (100 when the context window is under 1M)"},
  {"front": "How PDFs are processed", "back": "Text extracted per page plus each page rendered as an image (charts and scans are readable)"},
  {"front": "Files API key facts", "back": "GA (`client.files`), 500 MB/file, 100 GB/org, persists until deleted, only generated files downloadable, not on Bedrock/Vertex"},
  {"front": "Citation location types", "back": "char_location (plain text), page_location (PDF, 1-based), content_block_location (custom content), search_result_location (search results)"},
  {"front": "Is cited_text billed?", "back": "No: not counted as output tokens, nor as input when passed back"},
  {"front": "search_result required fields", "back": "type, source, title, content (text blocks); optional citations and cache_control"}
]
```
