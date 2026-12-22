# AI Portfolio RAG Chatbot — Setup & Deployment Guide

This guide explains how the Retrieval-Augmented Generation (RAG) chatbot works and how to configure and deploy it on Vercel.

---

## How it answers

The chatbot gets the **whole portfolio with every question**, so nothing depends on a search finding the right piece. Vector search (Step 2 and `rag:ingest`) is only used if the content ever grows past about 200,000 characters; today it is about 18,000, so those steps are optional.

1. **Knowledge (`scripts/extract-knowledge.mjs`)**
   - Runs on every `npm run build`. Reads `src/content/site.json`, the current resume PDF (text and links) and any `.md` / `.txt` / `.pdf` file in `knowledge/`.
   - Writes `api/_lib/knowledgeFallback.ts` and `data/portfolio-knowledge.json`.
   - `npm run rag:check` fails if any visitor-facing text in `site.json` is missing from it.

2. **Live GitHub data (`api/_lib/githubLive.ts`)**
   - Repository, star, follower and contribution numbers plus the repository list, cached for 5 minutes. Set `GITHUB_TOKEN` to avoid GitHub's low limit for requests without a token.

3. **API (`api/chat.ts`)**
   - Validates input, limits each IP (20 per minute, 120 per hour) and screens for prompt injection.
   - Sends the portfolio, the GitHub data and today's date to the model, streams the answer, then sends links to the pages it drew on.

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

