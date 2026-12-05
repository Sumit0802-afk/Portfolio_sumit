-- Enable pgvector extension for semantic similarity search
create extension if not exists vector;

-- Table storing chunked portfolio documents and 768-dim vector embeddings
create table if not exists public.portfolio_chunks (
  id text primary key,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  content_hash text not null,
  embedding vector(768) not null,
  updated_at timestamptz not null default now()
);

-- HNSW cosine similarity index for low-latency top-K retrieval
create index if not exists portfolio_chunks_embedding_hnsw_idx
  on public.portfolio_chunks
  using hnsw (embedding vector_cosine_ops);

-- Lock down direct table access; server-side API uses SUPABASE_SERVICE_ROLE_KEY
alter table public.portfolio_chunks enable row level security;

-- Semantic search RPC called by api/chat.ts
create or replace function public.match_portfolio_chunks(
  query_embedding vector(768),
  match_threshold float default 0.30,
  match_count int default 6
)
returns table (
  id text,
  content text,
  metadata jsonb,
  similarity float
)
language sql
stable
as $$
  select
    pc.id,
    pc.content,
    pc.metadata,
    1 - (pc.embedding <=> query_embedding) as similarity
  from public.portfolio_chunks pc
  where 1 - (pc.embedding <=> query_embedding) >= match_threshold
  order by pc.embedding <=> query_embedding
  limit match_count;
$$;

