# Admin panel

Everything editable on the site lives in `src/content/site.json`, and is managed
at **/admin**. Publishing commits that file to GitHub; Vercel rebuilds and the
site updates in about 1–2 minutes. Every publish is a commit, so you can undo by
reverting it on GitHub.

## What the admin can do

| Section | What it manages |
| --- | --- |
| Dashboard | Counts, unread messages, latest deploy status, recent commits and admin activity |
| Messages | Contact form inbox: search, filter (new / read / archived), pagination, reply by email, archive, delete |
| Profile & links | Name, role, university, location, email, WhatsApp, GitHub, LinkedIn, Instagram |
| Home page | Hero text, buttons and tags, section headings, "What I do" and "Currently exploring" cards, contact box |
| About | Bio, interests, portrait photo, signature, skill tags |
| Projects | Add / edit / delete / reorder, cover image upload, status, links, features, stack |
| Experience & education, Certifications, Tech toolkit, Notes | Full add / edit / delete / reorder |
| Resume, chatbot, footer | Resume PDF upload, chatbot greeting and suggested questions, footer tagline |
| Page headers, Contact page | Titles and text for Work, Tech stack, GitHub, Notes, Resume and Contact pages |
| Settings & SEO | Site title, meta / share description, share image, logo letter, greeting, Home section order and visibility, top menu |
| Media library | All images and PDFs, upload, "in use" check, delete unused uploads |
| Activity log | Every login, publish, draft, upload and delete |

Other features: drafts (saved in the database, not live until published), live
preview of unpublished changes (desktop and mobile width), drag-and-drop
ordering, search in long lists, confirmation before every delete, validation
before publishing (checked again on the server).

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Required | Value |
| --- | --- | --- |
| `ADMIN_PASSWORD` | yes | A long password only you know. |
| `GITHUB_CONTENT_TOKEN` | yes | GitHub token that can write to this repo (see below). |
| `GITHUB_REPO` | recommended | `Sumit0802-afk/Portfolio_sumit` |
| `GITHUB_BRANCH` | optional | Branch Vercel deploys from, default `main`. |
| `SUPABASE_URL` | for inbox, drafts, activity | Supabase → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | for inbox, drafts, activity | Supabase → Project Settings → API → `service_role` key. Server-only; never put it in a `VITE_` variable. |
| `ADMIN_SESSION_SECRET` | optional | Random string that signs login sessions. Changing it logs everyone out. |

Redeploy after changing any of them.

### GitHub token

Fine-grained token: Repository access → only this repo; Repository permissions →
**Contents: Read and write**. (Add **Deployments: Read** to see deploy status on
the dashboard.) A classic token with the `repo` scope also works.

### Supabase tables

Open Supabase → SQL Editor, paste `supabase/admin.sql`, and run it once. It
creates `contact_messages`, `content_drafts`, `admin_activity` and
`admin_login_attempts` with row-level security on, so only the server can read
or write them.

Without Supabase the admin still works for content, media and SEO; the inbox,
drafts and activity log show a "needs the database" message.

## Security

- Every admin API call checks a signed session token on the server (12-hour expiry).
- Wrong passwords are limited to 8 per 15 minutes per network (stored in Supabase when connected).
- All content is validated on the server (types, lengths, safe links, unique slugs) before it is committed.
- Uploads: PNG, JPG, WEBP, GIF or PDF only, max 3 MB, file contents must match the extension.
  Only files in `public/uploads` can be deleted, and not while the site uses them.
- Contact form: server-side validation, a hidden spam trap, and max 5 messages per hour per network.

## Chatbot knowledge

`npm run build` regenerates the chatbot's knowledge from `site.json` first, so
each publish refreshes it automatically. If you use a Supabase/Pinecone vector
index for the chatbot (`portfolio_chunks`), run `npm run rag:ingest` after big
changes to update that index too.

## Troubleshooting

- **"token from: GITHUB_TOKEN (fallback…)"** in errors: `GITHUB_CONTENT_TOKEN` isn't set for Production, or you didn't redeploy.
- **403 "Resource not accessible by personal access token"**: the token can't write. Give it Contents read & write.
- **"Table … is missing"**: run `supabase/admin.sql`.
