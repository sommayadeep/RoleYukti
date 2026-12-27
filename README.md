# RoleYukti

**Official website** · [roleyukti.vercel.app](https://roleyukti.vercel.app/)

**Made by [Sommayadeep Saha](https://github.com/sommayadeep)** · [Source code](https://github.com/sommayadeep/RoleYukti)

## What is RoleYukti?

[RoleYukti](https://roleyukti.vercel.app/) is a standalone resume builder and job application tracker created by Sommayadeep Saha. It compares a job description with your career profile and GitHub projects, highlights matching and missing skills, and creates a tailored resume you can export as PDF or LaTeX. Each account has its own private workspace.

> **Transparent by design:** the current app uses deterministic matching rules, not a generative AI model. Its match percentage is a heuristic—not a probability of getting an interview or offer.

## What it does

- **Build a career profile** with skills, experience, education, and links; import profile text from PDF or DOCX resumes.
- **Review GitHub evidence** by scanning public and authorized private repository metadata, languages and selected files.
- **Compare a role to your profile** using recognized skills from the job description, with matched, missing, and mandatory requirements shown.
- **Prioritize relevant projects** using job-skill overlap and role-specific signals, then include up to four projects in a tailored resume.
- **Review before exporting** with a generated resume preview; download a PDF or its LaTeX source.
- **Track applications** and update their status and notes.

## How matching works

Engine 3.0 treats direct requirements and inferred competencies separately. It combines assessed category percentages using the following weights and divides by the sum of available weights.

| Category | Weight |
| --- | ---: |
| Non-preferred technical requirements | 30 |
| Project coverage | 30 |
| Engineering competencies | 15 |
| Experience relevance | 10 |
| Preferred skills | 5 |
| Education | 5 |
| Domain | 5 |

Experience duration is assessed when the posting states a minimum. Missing mandatory skills remain visible. Sparse descriptions have low confidence. Project ranking rewards direct matches and additional coverage, with up to four projects per version. Review inferred signals and repository descriptions before exporting.

See [implementation and verification notes](VERIFICATION.md) for evidence limits, rollout and test results.

## Technology

- Next.js App Router, React, and TypeScript
- Supabase Auth and Postgres with row-level security
- GitHub REST API for repository metadata
- PDF and DOCX text extraction
- LaTeX resume generation and PDF preview

## Run locally

### Prerequisites

- Node.js 20.9 or later
- npm
- A Supabase project

### Configure Supabase

1. Create a Supabase project.
2. In the Supabase SQL editor, run [`supabase/migrations/20261217000000_private_workspaces.sql`](./supabase/migrations/20261217000000_private_workspaces.sql).
3. Copy `.env.example` to `.env.local` and set the project URL and publishable key from **Project Settings → API**.
4. In Google Cloud, create a **Web application** OAuth client. Add `http://localhost:3000` and your deployed HTTPS origin to authorized JavaScript origins. Add `https://<project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI.
5. In Supabase **Authentication → Sign In / Providers → Google**, enable Google and enter the OAuth client ID and secret. Keep the secret in Supabase; never add it to `.env.local`, Vercel variables, or browser code.
6. In Supabase **Authentication → URL Configuration**, set the local site URL to `http://localhost:3000` and the production site URL to your deployed domain. Add `http://localhost:3000/**` and `https://your-domain/**` to the redirect allow list.
7. Keep **Allow new users to sign up** enabled and **Allow anonymous sign-ins** disabled. After Google sign-in works, disable the Email provider if you want to enforce Google-only sign-in. Google handles account verification, so normal sign-up does not need SMTP.

The app uses the signed-in user's Supabase session for all API requests. The server verifies the session, and the database enforces ownership through row-level security. Supabase automatically links identities with the same email address, so existing users should use the same Google account email to retain their workspace. Do not add a Supabase service-role key to the app.

## Deploy for multiple users

The app is designed to run as a Node.js Next.js service with Supabase providing authentication and the database.

1. Apply the migration above to the production Supabase project.
2. Import this repository into Vercel and keep the project root set to `.`.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the Vercel project environment for Production.
4. Configure Google OAuth in Supabase and Google Cloud as described above; use `https://roleyukti.vercel.app` as the production origin and `https://<project-ref>.supabase.co/auth/v1/callback` as the Google redirect URI.
5. Set the Supabase production Site URL to `https://roleyukti.vercel.app` and allow `https://roleyukti.vercel.app/**` plus `http://localhost:3000/**` for local development.
6. Deploy, create two Google test accounts, and verify each sees only its own profile, jobs, repositories, applications, and resumes before inviting users.

Resume upload and export need the PDF.js worker and native canvas package at runtime; export also needs the GlyphTeX WebAssembly engine and TeX bundle. [`next.config.ts`](./next.config.ts) explicitly includes these assets in the Vercel function traces.

Use the public publishable key only. Never put a Supabase service-role key in `NEXT_PUBLIC_*` variables, client code, or this repository. Configure Supabase backups and account recovery before launch.

### Install and start

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Production build

```bash
npm run build
```

### Private GitHub repositories

1. Generate a 32-byte key with `openssl rand -base64 32`. Save the result as `GITHUB_TOKEN_KEY` in your untracked `.env.local` and in Vercel Project Settings → Environment Variables for the target server environment. Use a different key for each isolated database. Keep it stable across deployments and never use a `NEXT_PUBLIC_` prefix. Redeploy after configuration changes. Losing or changing this key requires users to reconnect.
2. Use the existing Supabase workspace migration and row-level policies. Apply [the workspace patch migration](./supabase/migrations/20261224000000_workspace_patch.sql) after the workspace migration. It updates only changed workspace fields with a revision check under the caller’s row-level policies. During rollout, a missing function falls back to the previous revision-checked write. Each workspace stores repository preferences keyed by GitHub ID, a sync timestamp, and an AES-256-GCM encrypted token with a fresh nonce bound to the signed-in user ID. The workspace API returns connection status only. Public scans work without the key.
3. In GitHub Intelligence, enter the GitHub username and an expiring fine-grained personal access token with read access to Metadata and Contents on the desired repositories. Click **Save token**. The server validates the account at `GET /user`, encrypts the credential, writes the user’s Supabase row, and verifies the ciphertext by reading it back before confirming success. A fixed row of dots indicates a saved connection. The browser never receives the stored token. **Sync repositories** uses the saved token and combines paginated `GET /user/repos` results with `GET /users/{username}/repos`. To replace a token, open **Manage GitHub connection** and select **Replace token**, enter the new credential, and click **Save token**. **Test connection** validates the stored credential. A rejected credential requires attention and stays encrypted until replaced or explicitly removed. Removing a token clears private records and removes those projects from saved versions.
4. Verify counts against the authorized repositories after refreshing and signing in again. Check the incomplete filter and retry failed scans. Indexing samples up to six eligible files per repo with four workers and an 18-second scheduling window. A missing README is allowed. A successful scan means discovery completed, even if some indexing remains incomplete.
5. Confirm a new private project is excluded. Enable manual inclusion, save an approved title and description, and select it in Resume Studio. Enable automatic selection to test a matching job. Private project text is assembled locally after external AI calls. Provider evaluations reflect the public input. Review any custom text for accuracy and confidentiality yourself.
6. Preview PDF and LaTeX exports with links off and on. After changing permissions, regenerate the version. Revoke repository access and rescan to confirm removal. Access is checked again for selected private projects at generation, preview and download. Job matches use the last synchronized workspace between scans.

Run `node --test tests/*.mjs`, `npx tsc --noEmit`, `npm run lint` and `npm run build` before release. Tests use simulated GitHub and workspace responses.

## Data and privacy

Each account's profile, repositories, jobs, matches, applications, and resume versions are stored in that user's row in Supabase Postgres. Row-level security policies restrict reads and writes to `auth.uid()`. API routes independently require a verified signed-in user and never accept a user ID from the browser.

User data is isolated, but this is not end-to-end encrypted storage: the hosted database operator can access stored data. Protect your Google and Supabase project accounts, keep provider credentials private, and configure backups and account deletion procedures before inviting users.

Existing data from the previous local-only version is not uploaded automatically. It remains in the local, Git-ignored `data/` directory; import your resume and reconnect repositories after signing into the hosted app.

## Repository layout

```text
src/app/                 # User interface and protected API routes
src/lib/                 # Matching, parsing, storage, and Supabase helpers
supabase/migrations/     # Database schema and row-level security policies
public/                  # Static assets
```

## Dual-Model AI Resume Generation

RoleYukti supports concurrent resume generation using **Groq (`openai/gpt-oss-120b`)** and **Google Gemini (`gemini-3.1-flash-lite`)**, evaluated independently across 6 weighted dimensions (JD alignment, project relevance, factual accuracy, skill coverage, writing quality, and ATS readability).

## Encrypted GitHub Token Persistence

GitHub personal access tokens are encrypted server-side at rest using **AES-256-GCM** (`ROLEYUKTI_TOKEN_ENCRYPTION_KEY`) with a unique 12-byte nonce per operation and are never returned to the client.
