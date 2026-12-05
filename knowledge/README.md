# Additional Portfolio Knowledge Sources

Drop any extra `.md`, `.txt`, or `.pdf` project documentation files into this folder, then run:

```bash
npm run rag:ingest
```

The ingestion pipeline automatically extracts text from `src/data/*`, `public/sumit-bhamu-resume.pdf`, and any files in `knowledge/`, chunks them with overlap, generates 768-dimensional embeddings, caches unchanged chunks by SHA-256 hash, and upserts them into your configured Vector DB (Supabase `pgvector`, Pinecone, or the local vector index).

