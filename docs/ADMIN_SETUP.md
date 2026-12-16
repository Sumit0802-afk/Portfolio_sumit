# Admin page setup

The site's editable content (profile, links, hero text, projects, experience,
education, certifications, skills, notes, resume PDF, chatbot greeting, footer)
lives in `src/content/site.json`. Edit it at **/admin** on the live site.

Saving in /admin commits the new `site.json` to this repo on GitHub. Vercel
sees the commit and redeploys, so changes are live in about 1–2 minutes, and
every edit is in the git history (revert a commit to undo).

## One-time setup (Vercel → Project → Settings → Environment Variables)

| Name | Value |
| --- | --- |
| `ADMIN_PASSWORD` | A long password only you know. |
| `GITHUB_CONTENT_TOKEN` | A GitHub fine-grained token (steps below). |
| `GITHUB_REPO` | `owner/repo` of this site, e.g. `Sumit0802-afk/portfolio`. Optional if Vercel's system env vars are exposed (default). |
| `GITHUB_BRANCH` | Optional. Branch Vercel deploys from, default `main`. |

After adding them, redeploy once (Deployments → ⋯ → Redeploy).

### Creating the GitHub token

1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
2. Repository access: **Only select repositories** → pick this portfolio repo.
3. Permissions → Repository permissions → **Contents: Read and write**. Nothing else.
4. Expiration: up to 1 year; set a reminder to renew it.
5. Copy the token into `GITHUB_CONTENT_TOKEN` in Vercel.

## Notes

- Uploaded images and PDFs go to `public/uploads/` (max 3 MB each; PNG, JPG, WEBP, GIF, PDF).
- Wrong passwords are limited to 8 tries per 15 minutes per IP. Sessions last 12 hours.
- The AI chatbot's knowledge base is not rebuilt automatically. After big content
  changes, run `npm run rag:extract` (and `npm run rag:ingest` if you use Supabase/Pinecone) and push.
- Skills only show a logo in the toolkit grid if they exist in `src/data/techIcons.ts`.

## Troubleshooting "GitHub rejected the token"

The admin header shows which env var the token is read from, and save/upload
errors include GitHub's exact reply.

- **Token from `GITHUB_TOKEN (fallback…)`**: `GITHUB_CONTENT_TOKEN` isn't reaching
  the deployment. Check the name is spelled exactly, it's enabled for the
  **Production** environment, and you redeployed after adding it.
- **403 "Resource not accessible by personal access token"**: the token can read but
  not write. Edit the token on GitHub → Repository permissions → Contents → **Read and write**,
  and make sure this repo is selected under Repository access.
- **401 "Bad credentials"**: the token is wrong or expired. Paste it again (no spaces or quotes).
- **404**: `GITHUB_REPO` doesn't match the repo, or the token doesn't include it.
