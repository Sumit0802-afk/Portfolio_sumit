# AI Portfolio RAG Chatbot — Setup & Deployment Guide

This guide explains how the Retrieval-Augmented Generation (RAG) chatbot works and how to configure and deploy it on Vercel.

---

## Architecture Overview

1. **Knowledge Extraction & Chunking (`scripts/extract-knowledge.mjs`, `api/_lib/chunker.ts`)**
   - Extracts verified data directly from `src/data/profile.ts`, `src/data/projects.ts`, `src/data/skills.ts`, `public/sumit-bhamu-resume.pdf`, and any extra `.md` / `.txt` / `.pdf` files placed in `knowledge/`.
   - Splits content into overlapping semantic chunks (680-char max, 120-char overlap) with metadata (`docId`, `title`, `section`, `source`, `url`) and a SHA-256 `contentHash`.
   - Outputs `data/portfolio-knowledge.json`.

2. **Embeddings & Vector Storage (`scripts/ingest-rag.mjs`, `api/_lib/vectorStore.ts`)**
   - Converts each chunk into a **768-dimensional** embedding vector (`gemini-embedding-001` via Gemini API or `text-embedding-3-small` via OpenAI API).
   - Skips regenerating embeddings for unchanged chunks by checking `contentHash`.
   - Stores embeddings in your configured Vector Database:
     - **Supabase Vector (`pgvector`)** (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`), or
     - **Pinecone** (`PINECONE_API_KEY` + `PINECONE_INDEX_HOST`), or
     - **Cached Vector Index** (`api/_data/vector-index.json` / runtime warm-cache cosine search) if no external Vector DB credentials are set.

3. **Server-Side RAG API (`api/chat.ts`)**
   - Validates input, enforces IP rate limiting (`20 req/min`, `120 req/hr`), and screens for prompt-injection attempts.
   - Contextualizes short follow-up questions with recent chat turns and embeds the query (with in-memory LRU/TTL embedding cache).
   - Performs semantic similarity search (`topK = 6`) and applies a similarity threshold (`RAG_SIMILARITY_THRESHOLD`, default `0.35`).
   - Streams strictly grounded responses back to the browser over Server-Sent Events (`text/event-stream`), along with clickable source references.

4. **Frontend UI (`src/components/PortfolioChatbot.tsx`)**
   - Floating bottom-right launcher button integrated globally in `src/App.tsx`.
   - Supports streaming tokens, typing indicators, suggested starter questions, source pills, clear-chat, retry/error states, and mobile-responsive sizing.

---

## Step 1: Configure Environment Variables

Copy `.env.local.example` to `.env.local`:

```bash
cp .env.local.example .env.local
```

Set at minimum **one** LLM/Embedding API key (never prefix secret keys with `VITE_`):

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

*(Optional alternative: set `OPENAI_API_KEY` instead if you prefer OpenAI `text-embedding-3-small` + `gpt-4o-mini`.)*

---

## Step 2: Set Up a Vector Database (Recommended: Supabase Vector)

### Option A — Supabase Vector (`pgvector`)
1. Create a project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard and run [`supabase/schema.sql`](../supabase/schema.sql).
3. Copy your **Project URL** and **Service Role Key** (Project Settings → API) into `.env.local`:
   ```env
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   ```

### Option B — Pinecone
1. Create a serverless index with **768 dimensions** and **cosine** metric.
2. Add your credentials to `.env.local`:
   ```env
   PINECONE_API_KEY=your_pinecone_api_key
   PINECONE_INDEX_HOST=your-index-host.svc.region.pinecone.io
   PINECONE_NAMESPACE=portfolio
   ```

---

## Step 3: Run Knowledge Extraction & Vector Ingestion

```bash
# Extract & chunk verified portfolio + resume PDF knowledge
npm run rag:extract

# Generate embeddings and upsert into Supabase / Pinecone (plus local vector index)
npm run rag:ingest
```

Re-run `npm run rag:ingest` whenever you update `src/data/*`, `public/sumit-bhamu-resume.pdf`, or add docs under `knowledge/`.

---

## Step 4: Test Locally

```bash
npm run dev
```

Vite's local middleware automatically routes `POST /api/chat` to `api/chat.ts` using your server-side variables from `.env.local`.

Test the API directly if desired:

```bash
curl -X POST http://localhost:5173/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"Tell me about NEXORA","stream":false}'
```

---

## Step 5: Deploy to Vercel

1. Push your commits to GitHub (`.env.local` is gitignored).
2. In your Vercel project → **Settings → Environment Variables**, add:
   - `GEMINI_API_KEY` (or `OPENAI_API_KEY`)
   - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (or `PINECONE_API_KEY` & `PINECONE_INDEX_HOST`)
3. Redeploy on Vercel. `vercel.json` preserves `/api/*` routes for serverless functions while routing SPA pages to `/index.html`.

