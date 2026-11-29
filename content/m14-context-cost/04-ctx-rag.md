---
id: ctx-rag
title: "Retrieval and knowledge systems"
minutes: 40
level: advanced
certs: ["CCDV-F:prompt-context", "CCDV-F:apps-integration", "CCAR-P:models-context", "CCAR-P:solution-design"]
summary: "Choose between long-context stuffing, classic RAG and agentic search, and build a retrieval pipeline with sound chunking, Voyage embeddings, Anthropic's contextual retrieval (contextual embeddings + contextual BM25 + reranking), hybrid fusion and cited answers."
---

Claude knows a lot, but not your contracts, runbooks, tickets or codebase. Getting that knowledge into the context window is a design choice with three broad answers: put all of it in the prompt, retrieve the relevant pieces with a search pipeline (RAG), or give Claude search tools and let it look things up itself (agentic search). Each fails differently. This lesson shows how to choose, then how to build retrieval that actually finds the right chunk, using the technique Anthropic published as **contextual retrieval**. Citation mechanics are covered in [Vision, PDFs, Files API and citations](lesson:api-vision-documents); Projects' built-in RAG mode in [Projects, knowledge and memory](lesson:apps-projects-memory).

## First decision: stuff, retrieve, or search?

| Approach | How it works | Strengths | Weaknesses | Choose when |
|---|---|---|---|---|
| **Long-context stuffing** | Put the whole knowledge base in the prompt, cached | No retrieval misses; simplest; model sees relationships across documents | Cost and latency scale with corpus size on every request (mitigated by caching); recall of details degrades in very long contexts; corpus must fit | Corpus is small (Anthropic's guidance: under ~200K tokens, about 500 pages) and mostly static |
| **RAG (retrieve then generate)** | Index chunks offline; at query time retrieve top-k and put them in the prompt | Scales to millions of documents; cheap per query; predictable latency | Retrieval misses are invisible to the model; chunking loses context; pipeline to maintain | Large corpora, high query volume, latency-sensitive Q&A |
| **Agentic search** | Give Claude tools (`grep`, `glob`, `search_docs`, SQL, web search) and let it iterate | Adapts queries, follows references, verifies; no index to keep fresh | More turns, tokens and latency; quality depends on tools and model judgment | Code, structured data, exploratory or multi-hop questions, fast-changing sources |

Two observations shape modern designs:

- **Context windows grew, but the economics didn't vanish.** With a 1M window you *can* stuff far more than 200K tokens, yet you pay to process (or read from cache) every token on every request, and long-context recall is not perfect (see [Managing long context](lesson:ctx-long-context)). For a small, stable corpus with prompt caching, stuffing is often the best engineering choice; past a few hundred thousand tokens, retrieval usually wins on cost and accuracy.
- **Agentic search is how Claude Code works.** It doesn't build a vector index of your repository; it greps, globs and reads files just in time, which avoids stale indexes and handles exact identifiers well. Many production systems combine both: a RAG search tool the agent can call, alongside exact-match tools.

```mermaid
flowchart TD
  Q[New knowledge-grounded feature] --> S{"Corpus under ~200K tokens and fairly static?"}
  S -->|Yes| ST[Stuff it in the prompt with prompt caching]
  S -->|No| T{"Questions need exact identifiers, multi-hop reasoning or live data?"}
  T -->|Yes| AG[Agentic search tools, optionally including a retrieval tool]
  T -->|No| V{"High volume and latency-sensitive?"}
  V -->|Yes| RAG[RAG pipeline with contextual retrieval]
  V -->|No| HY[RAG as a tool inside an agent loop]
```

## Anatomy of a RAG pipeline

```mermaid
flowchart LR
  subgraph Offline ingestion
    D[Documents] --> P[Parse and clean]
    P --> C[Chunk]
    C --> X["Contextualize each chunk with Claude"]
    X --> E[Embed: dense vectors]
    X --> B[BM25 index: sparse]
  end
  subgraph Query time
    Q[User query] --> QE[Embed query]
    Q --> QB[BM25 query]
    QE --> F["Fuse rankings e.g. RRF"]
    QB --> F
    E -.-> QE
    B -.-> QB
    F --> R["Rerank top ~150"]
    R --> K[Top ~20 chunks]
    K --> G["Claude answers with citations"]
  end
```

### Parsing and chunking

Retrieval can only return what chunking preserved. Guidelines:

- **Parse structure, not just text**: keep headings, table rows and list items together; drop navigation boilerplate; extract tables to text or Markdown; OCR scanned PDFs (or let Claude read PDFs directly when the volume is small).
- **Chunk along structure**: sections and paragraphs before fixed token windows. A few hundred tokens per chunk (Anthropic's contextual retrieval experiments assumed ~800-token chunks) with modest overlap is a common starting point; tune on your eval.
- **Keep metadata with every chunk**: document ID, title, section path, page, date, access-control labels. You'll need them for filtering, citations and permissions.
- **Respect permissions at retrieval time**: filter by the user's entitlements before ranking, never after generation.

### Embeddings: Voyage AI

Anthropic does not offer its own embedding model; its documentation features **Voyage AI** (now part of MongoDB), while recommending you evaluate vendors for your domain. Current Voyage models (check the Embeddings page for updates):

| Need | Model |
|---|---|
| General-purpose retrieval, best quality / balanced / cheapest | `voyage-4-large` / `voyage-4` / `voyage-4-lite` (32K context, 1024 default dims; 256 to 2048 via Matryoshka) |
| Code retrieval and agentic coding | `voyage-code-4` |
| Legal, finance | `voyage-law-2`, `voyage-finance-2` |
| Chunk embeddings that capture full-document context | `voyage-context-4` (via `contextualized_embed()`) |
| Interleaved text, images, video | `voyage-multimodal-3.5` (via `multimodal_embed()`) |
| Reranking | `rerank-3` (accuracy), `rerank-3-lite` (latency/cost) |

```python title="embed.py"
import voyageai

vo = voyageai.Client()   # reads VOYAGE_API_KEY (an Atlas model API key)

doc_vecs = vo.embed(chunk_texts, model="voyage-4", input_type="document").embeddings
query_vec = vo.embed([query], model="voyage-4", input_type="query").embeddings[0]
```

Always set `input_type` (`"document"` when indexing, `"query"` at search time): Voyage prepends different instructions for each, which improves retrieval. Voyage vectors are normalized, so dot product equals cosine similarity. `output_dimension` and quantized `output_dtype` (`int8`, `binary`) cut storage when your vector store supports them.

## Contextual retrieval

The core weakness of chunking: a chunk loses the context that made it meaningful. *"The company's revenue grew by 3% over the previous quarter."* Which company? Which quarter? Embedded on its own, it matches many queries weakly and the right query poorly. BM25 can't match it on "ACME Q2 2023 revenue" either, because those words aren't in it.

**Contextual retrieval** fixes this by having Claude write a short (usually 50 to 100 tokens) chunk-specific context, situating it within its document, and **prepending that context to the chunk before both embedding and BM25 indexing**. The example becomes: *"This chunk is from ACME Corp's SEC filing for Q2 2023; the previous quarter's revenue was $314 million. The company's revenue grew by 3% over the previous quarter."*

Anthropic's published results (top-20 retrieval failure rate, i.e. 1 − recall@20, averaged across knowledge domains):

| Technique | Failure rate | Reduction |
|---|---|---|
| Standard embeddings baseline | 5.7% | |
| **Contextual Embeddings** | 3.7% | **35%** |
| **Contextual Embeddings + Contextual BM25** | 2.9% | **49%** |
| **+ Reranking** (top 150 reranked to top 20) | 1.9% | **67%** |

They also found passing the **top 20** chunks to the model beat top 5 or top 10, and that contextualization helped every embedding model tested.

### The contextualizer, made cheap with prompt caching

Generating context for every chunk means one model call per chunk, each containing the *whole document*. Prompt caching makes this affordable: cache the document once, then each chunk's call reads it from cache. Anthropic estimated about **$1.02 per million document tokens** as a one-time cost (with 800-token chunks, 8K-token documents and their pricing at the time). Contextualization is offline, so it is also a natural [Message Batches](lesson:ctx-batches) workload for another 50% off.

```python title="contextualize.py"
import anthropic

client = anthropic.Anthropic()

CONTEXT_PROMPT = """Here is the chunk we want to situate within the whole document
<chunk>
{chunk}
</chunk>
Please give a short succinct context to situate this chunk within the overall document for the purposes of improving search retrieval of the chunk. Answer only with the succinct context and nothing else."""


def contextualize_document(doc_text: str, chunks: list[str]) -> list[str]:
    contextualized = []
    for chunk in chunks:
        response = client.messages.create(
            model="claude-haiku-5-5",                 # a small, cheap model is enough for this step
            max_tokens=1024,
            output_config={"effort": "low"},
            messages=[{
                "role": "user",
                "content": [
                    {"type": "text", "text": f"<document>\n{doc_text}\n</document>",
                     "cache_control": {"type": "ephemeral"}},     # whole document cached once
                    {"type": "text", "text": CONTEXT_PROMPT.format(chunk=chunk)},
                ],
            }],
        )
        context = next(b.text for b in response.content if b.type == "text").strip()
        contextualized.append(f"{context}\n\n{chunk}")
    return contextualized
```

Process one document's chunks sequentially (or send the first, wait for it to start streaming, then fan out) so later calls read the cache the first one wrote. Store both the original chunk (for display and citations) and the contextualized text (for indexing). Tailor the prompt to your domain: a glossary of internal terms, or instructions to name the entity, period and section, can help.

:::note Contextualized embeddings as an alternative
Voyage's `voyage-context-4` produces chunk vectors that encode document-level context natively when you pass a document's chunks together through `contextualized_embed()`. It removes the per-chunk LLM call for the dense side; you still need contextual text if you want contextual BM25. Evaluate both on your data.
:::

## Hybrid search: dense + BM25, fused

Embeddings capture meaning ("refund window" ≈ "return period") but are weak on exact tokens: error codes, SKUs, function names, ticket IDs. BM25 is the opposite. Use both and fuse the rankings; **reciprocal rank fusion (RRF)** is simple and robust because it needs no score normalization.

```python title="hybrid_search.py"
import numpy as np
import voyageai
from rank_bm25 import BM25Okapi

vo = voyageai.Client()


class HybridIndex:
    def __init__(self, chunks: list[dict]):
        # each chunk: {"id", "doc_id", "title", "text" (original), "ctx_text" (context + text)}
        self.chunks = chunks
        texts = [c["ctx_text"] for c in chunks]
        self.vecs = np.array(vo.embed(texts, model="voyage-4", input_type="document").embeddings)
        self.bm25 = BM25Okapi([t.lower().split() for t in texts])

    def search(self, query: str, k_each: int = 150, k_final: int = 20, rrf_k: int = 60) -> list[dict]:
        qv = np.array(vo.embed([query], model="voyage-4", input_type="query").embeddings[0])
        dense_rank = np.argsort(-(self.vecs @ qv))[:k_each]
        sparse_rank = np.argsort(-self.bm25.get_scores(query.lower().split()))[:k_each]

        fused: dict[int, float] = {}
        for ranking in (dense_rank, sparse_rank):
            for pos, idx in enumerate(ranking):
                fused[int(idx)] = fused.get(int(idx), 0.0) + 1.0 / (rrf_k + pos + 1)
        candidates = sorted(fused, key=fused.get, reverse=True)[:k_each]

        # Rerank the fused candidates with a cross-encoder, keep the top k_final.
        rr = vo.rerank(query, [self.chunks[i]["ctx_text"] for i in candidates],
                       model="rerank-3", top_k=k_final)
        return [self.chunks[candidates[r.index]] | {"score": r.relevance_score} for r in rr.results]
```

In production you'd use a vector database and a search engine (or one store that does both) instead of in-memory arrays, apply metadata and permission filters inside the query, and cache embeddings for repeated queries. The reranker is a cross-encoder: slower per pair but far more precise than vector similarity, which is why you run it only on a shortlist (Anthropic reranked the top 150 down to 20). It adds latency, so measure.

## Generating the answer, with citations

Give Claude the retrieved chunks in a structured form, tell it to answer only from them, and require citations. The cleanest way on the Claude API is **search result content blocks** with citations enabled, which return answers whose text blocks carry pointers to the exact source passages (see [Vision, PDFs, Files API and citations](lesson:api-vision-documents) for the full mechanics):

```python title="answer.py"
import anthropic

client = anthropic.Anthropic()


def answer(question: str, hits: list[dict]) -> anthropic.types.Message:
    sources = [{
        "type": "search_result",
        "source": f"kb://{h['doc_id']}#{h['id']}",
        "title": h["title"],
        "content": [{"type": "text", "text": h["text"]}],    # the original chunk, not the context prefix
        "citations": {"enabled": True},
    } for h in hits]
    return client.messages.create(
        model="claude-opus-5-5",
        max_tokens=4000,
        system="Answer only from the provided search results. If they don't contain the answer, say so.",
        messages=[{"role": "user", "content": [*sources, {"type": "text", "text": question}]}],
    )
```

Prompting principles that matter for grounded answers: put the sources **before** the question; allow "I don't know"; ask Claude to quote or cite supporting passages; when sources conflict, ask it to surface the conflict with both citations rather than pick silently (see [Reasoning and output control](lesson:prompt-reasoning-output) and [Reliability: errors, escalation and provenance](lesson:agents-reliability)). Citations can't be combined with `output_config.format` structured outputs.

## RAG as a tool inside an agent

Instead of always retrieving before the first call, expose retrieval as a tool and let Claude decide when and how often to search, reformulate queries, and combine with exact-match tools:

```python
SEARCH_TOOL = {
    "name": "search_knowledge_base",
    "description": ("Hybrid semantic + keyword search over Acme's policies, runbooks and product docs "
                    "(updated nightly). Returns up to 20 passages with doc title, section and URL. "
                    "Use for 'how do we...' and policy questions; use get_ticket for ticket IDs."),
    "input_schema": {"type": "object", "properties": {
        "query": {"type": "string", "description": "Natural-language query; include product names and error codes verbatim."},
        "product": {"type": "string", "enum": ["billing", "shipping", "accounts", "any"]},
    }, "required": ["query"], "additionalProperties": False},
}
```

This "agentic RAG" handles multi-hop questions ("what changed in the refund policy since the ticket was opened?") that single-shot retrieval misses, at the cost of extra turns. Return compact passages with metadata so results don't bloat the loop's context. If the knowledge base is an MCP server, the same applies through MCP tools and resources (see [Integrating MCP everywhere](lesson:mcp-integration)).

## Evaluating retrieval separately from generation

When a RAG answer is wrong, find out *which stage* failed:

- **Retrieval metrics** on a labeled set of (query, relevant chunk IDs): recall@k (did the right chunk make the top k?), the failure rate Anthropic reported (1 − recall@20), MRR or nDCG for ranking quality.
- **Generation metrics** given perfect retrieval: faithfulness (claims supported by cited passages), answer correctness, correct refusal when the answer is absent.
- **End to end** on real questions, graded by rubric or an LLM judge (see [Grading: code, models and humans](lesson:evals-grading)).

Change one stage at a time: chunk size, contextualization prompt, embedding model, hybrid weights, reranker, k. Anthropic's own advice from the contextual retrieval work: chunk boundaries, embedding model, custom contextualizer prompts and the number of chunks all matter, and you should run evals on your own use case.

:::exam What the exams ask about retrieval
- **Small corpus** (under ~200K tokens) → put it in the prompt with **prompt caching**, no RAG needed. Distractor: building a vector pipeline for a 40-page handbook.
- **Contextual retrieval** = prepend Claude-generated chunk context before **embedding and BM25**; adding **reranking** gives the largest reduction (35% → 49% → 67% fewer retrieval failures).
- **Hybrid search** beats dense-only on exact identifiers (error codes, SKUs).
- **Prompt caching** makes per-chunk contextualization cheap (document cached once).
- Retrieval misses are invisible to the model: evaluate retrieval recall separately from answer quality.
- Exact identifiers and code → **agentic search** with grep-style tools often beats embeddings.
:::

:::key Key takeaways
- Decide first: stuff a small static corpus with caching; use RAG for large, high-volume corpora; use agentic search for code, exact identifiers, multi-hop and live data; combine via RAG-as-a-tool.
- Chunk along document structure, keep metadata and permissions with every chunk, and use `input_type` correctly with Voyage embeddings.
- Contextual retrieval prepends a 50 to 100 token Claude-written context to each chunk before embedding and BM25 indexing; with reranking it cut top-20 retrieval failures by 67% in Anthropic's tests.
- Make contextualization cheap with prompt caching (and batches); use a small model.
- Fuse dense and BM25 results (RRF), rerank a shortlist (~150 → 20), and answer from cited sources placed before the question.
- Evaluate retrieval and generation separately; tune one stage at a time.
:::

```quiz
[
  {"q": "A team must answer questions over a 60-page employee handbook (about 45K tokens) that changes twice a year. What is the most appropriate design?",
   "options": ["A vector database with contextual retrieval", "Put the handbook in the prompt, cached", "An agent with grep tools over the handbook file", "Fine-tune a model on the handbook contents"],
   "answer": 1,
   "explain": "Under roughly 200K tokens and mostly static, including the whole corpus with prompt caching is simpler and avoids retrieval misses. A RAG pipeline adds machinery without benefit at this size."},
  {"q": "In Anthropic's contextual retrieval experiments, which combination produced the largest reduction in top-20 retrieval failures?",
   "options": ["Contextual embeddings alone, with top-20", "Contextual embeddings plus contextual BM25", "Both contextual methods plus reranking", "Standard embeddings with a larger top-k of 50"],
   "answer": 2,
   "explain": "Contextual embeddings cut failures 35%, adding contextual BM25 49%, and adding reranking 67%."},
  {"q": "Users search a support knowledge base for exact error codes like E-4072, and a dense-embedding-only retriever often misses the right article. What change helps most?",
   "options": ["Switch to a larger embedding dimension", "Add BM25 and fuse the two rankings", "Increase chunk size to whole documents", "Lower the reranker's top_k to 5"],
   "answer": 1,
   "explain": "Embeddings capture meaning but are weak on exact tokens; BM25 matches them precisely. Hybrid search with rank fusion covers both."},
  {"q": "Why does the contextualization step in contextual retrieval stay affordable even though every chunk's request includes the whole source document?",
   "options": ["Claude ignores the document after the first chunk", "The document is cached and later chunk calls read it", "Only the first 512 tokens of the document are sent", "Contextualization runs once per corpus, not per chunk"],
   "answer": 1,
   "explain": "With a cache breakpoint after the document, the first chunk's call writes it and the rest read it at a small fraction of the input price. Anthropic estimated about $1.02 per million document tokens."},
  {"q": "A RAG assistant gives a wrong answer. Logs show the correct passage was not among the retrieved chunks. Which metric would have flagged this before launch?",
   "options": ["Answer faithfulness to cited sources", "Retrieval recall@k on labeled data", "Average output token count per answer", "LLM-judge rating of answer tone"],
   "answer": 1,
   "explain": "The failure is in retrieval, which is invisible to the generator. Measuring recall@k on labeled query-to-chunk pairs isolates it; faithfulness only checks claims against what was retrieved."}
]
```

```flashcards
[
  {"front": "Anthropic's corpus-size rule of thumb for skipping RAG", "back": "Under ~200K tokens (about 500 pages): include it in the prompt with prompt caching"},
  {"front": "Contextual retrieval", "back": "Claude writes a 50-100 token context per chunk, prepended before embedding and BM25 indexing"},
  {"front": "Contextual retrieval results (top-20 failure rate)", "back": "Embeddings -35%, + contextual BM25 -49%, + reranking -67% (5.7% → 1.9%)"},
  {"front": "Contextual retrieval reranking setup", "back": "Retrieve top 150, rerank to top 20; top 20 beat 5 and 10"},
  {"front": "Voyage input_type", "back": "document when indexing, query when searching; never omit it"},
  {"front": "Current general Voyage embedding models", "back": "voyage-4-large (quality), voyage-4 (balanced), voyage-4-lite (cost); voyage-code-4 for code; rerank-3 for reranking"},
  {"front": "Reciprocal rank fusion", "back": "score = sum over rankings of 1 / (k + rank); merges dense and BM25 results without score normalization"},
  {"front": "Agentic search vs RAG", "back": "Agentic: model iterates with search tools (no index, handles exact IDs and multi-hop, more turns). RAG: pre-built index, one-shot retrieval, cheap and fast"},
  {"front": "Evaluate RAG in two stages", "back": "Retrieval (recall@k, MRR) separately from generation (faithfulness, correctness)"}
]
```
