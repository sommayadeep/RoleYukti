# RoleYukti engineering verification

20 December 2026 · Local changes against 45f1aac

## Decision

The Webpack production build passed. The verification used synthetic accounts, an in-memory Supabase HTTP substitute, and fixture repositories. No remote database migration, GitHub push, or deployment was performed. Live OAuth, database policies, distributed limits and Vercel behavior still require staging verification.

## Reproductions and changes

| Input or behavior | Baseline root cause | Current behavior |
| --- | --- | --- |
| Go to the office | Word boundaries accepted an ordinary verb | Context rejects the phrase and still recognizes “using Go” |
| React quickly | Same ambiguity | Verb excluded, React components recognized |
| Java not required | “required” was matched inside negation | Java recorded separately as optional |
| Python required and Java preferred | Nearby preference marker applied to both | Independent clause labels |
| Node.js | Aliases searched independently | Longest nonoverlapping spans consume the JS suffix |
| Eight years required | Keyword similarity substituted for duration | Qualifying duration is evaluated independently, excluding internships unless accepted |
| Completed bachelor's required | Degree alias treated as completion | Pursuing B.Tech is in progress |
| Name as location | Every line contains an empty string | Require contact evidence or a labeled location |
| GitHub-only import | Empty sibling keys replaced saved URLs | Missing keys omitted. Only checked changes enter the draft |
| Description-only technology | Project ranking and matching used different text | A shared evidence index keeps claims out of direct coverage and exported skill lists |

The baseline intern fixture with Java, two months of internship experience and ongoing B.Tech scored 100 with no eligibility flags. Replaying the same job and qualifications produced 67, with insufficient qualifying experience and in-progress education. This is the normalized relevance calculation for that fixture. The eligibility checks govern the interpretation. Independent reports of 86% for ordinary Go were not reproduced with the unknown original candidate. False extraction was reproduced directly.

## Architecture and scoring

Engine 3.0 preserves the existing Next.js routes, authenticated Supabase workspace, optimistic revision checks and historical snapshots. The taxonomy maps aliases and categories, with contextual exclusions and related technologies. Required, preferred and optional labels use line headings and local clauses. Related evidence can explain a gap without satisfying it.

| Dimension | Weight | Assessment |
| --- | ---: | --- |
| Technical | 30 | Supported non-preferred explicit skills |
| Projects | 30 | Coverage of job competencies, full credit for direct signals and one quarter for description context |
| Competencies | 15 | Independent profile and experience signals |
| Experience | 10 | Documented duration against an explicit minimum |
| Preferred | 5 | Supported preferred skills |
| Education | 5 | Requested degree and completion status |
| Domain | 5 | Shared domain groups |

Only assessed weights enter the denominator. No assessed dimensions produce a null score. Missing direct evidence does not remove explicit requirements. Named technology spans are removed before inferring job duties to reduce repeat credit. Education and duration checks score only satisfied conditions as met. Additional eligibility checks include graduation, discipline, selected certifications, authorization and degree alternatives. Low confidence identifies sparse jobs or weak candidate evidence. The score is an alignment estimate and is not calibrated against hiring outcomes.

Repository evidence includes a repository ID, revision, source kind, relative path, canonical skill and strength. Language signals, declared bullets and detected implementation patterns support direct coverage. Documentation, metadata, dependencies, test imports, planned functionality and unused imports are distinct. The ranker uses job alignment, domain signals, incremental coverage and deterministic tie breaking, with a four-project limit and manual overrides. Source inspection never executes repository code. The scanner targets public repositories, checks branch commit IDs, and samples up to six files of 48,000 bytes each per changed repository. It uses four workers, request timeouts, bounded retries for server errors, partial records and pending paths. Rescan to continue. The workspace stores findings instead of file bodies or tokens.

The existing account-keyed JSON row remains suitable for small portfolios. Large collections still incur whole-row reads and writes. Measure workspace size, conflict frequency and query time before splitting evidence and resume history into separate tables. Merged postings retain an archived source and original IDs for restoration. Both application records remain available if both copies were tracked.

## Resume examples and limitations

For a synthetic profile declaring Java, Python and Solidity, the old path copied the same master summary into each version. The new templates produced these different drafts with the indicated job requirements.

- ML intern — “Candidate for ML intern. Relevant skills include Python.”
- Blockchain intern — “Candidate for Blockchain intern with a focus on blockchain. Relevant skills include Solidity.”

Templates use the supplied title and supported skills. Existing history is retained with relevant detail selection. A source fixture with a FastAPI import, constructor and route produced “Implements HTTP endpoints using FastAPI.” No marketing percentages were carried into that bullet. Review warnings flag weak project evidence, missing contact information and certain unsupported metrics. They cannot independently establish authorship or validate every claim. Users remain responsible for manually confirmed content.

The editor saves a new version, compares edited text with the original, supports moving a chosen section to the top, and archives and restores versions. The live comparison covers editable text. Exact PDF preview follows saving. The preview returns PDF bytes instead of a PNG and relies on browser PDF support. Short and long documents use different typography, with natural page breaks and common TeX source. No OCR is provided.

## Verification evidence

Baseline command `node --test tests/*.mjs` passed 16 of 16. All original tests are retained. Final local command excerpts follow.

```text
$ node --test tests/*.mjs
ℹ tests 81
ℹ suites 0
ℹ pass 81
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 884.769875

$ npm run lint
> roleyukti@0.1.0 lint
> eslint

$ node node_modules/typescript/bin/tsc --noEmit
$ git diff --check
```

Lint and TypeScript exited successfully. Git reported recurring external-drive AppleDouble pack index diagnostics during repository inspection. No Git metadata was altered. Node emitted a module-type warning while stripping types in tests.

```text
$ npm run build
TurbopackInternalError: Failed to write app endpoint /page
- binding to a port
- Operation not permitted (os error 1)

$ npm run build -- --webpack
▲ Next.js 16.5.2 (webpack)
✓ Compiled successfully in 1106ms
Finished TypeScript in 616ms
✓ Generating static pages using 9 workers (14/14) in 123ms
```

The 32 synthetic roles exercise extraction, scoring, selection, tailoring and TeX output across 15 technical families and two additional disciplines. These are pipeline tests. They do not simulate 32 separate browser sessions. Further fixtures exercise partial scans, SHA invalidation, rate limiting, planned work, inactive dependencies, malformed documents, text-based PDF and DOCX extraction, one-page and multi-page selectable PDFs, field preservation, merge reversal and stale updates.

```text
Local API checks passed
Browser 390 6 tabs
Browser 768 6 tabs
Browser 1440 6 tabs
```

Chrome exercised all six authenticated tabs at each width with a synthetic account. Window and document widths agreed for all 18 views. These checks do not establish perfect visual alignment, keyboard usability or absence of clipping inside individual components. The loopback smoke script checked eight anonymous endpoints, expired-session rejection, private response headers, two synthetic account scopes, foreign job and resume rejection, stale writes, duplicate jobs and versions, manual copy preservation, linked applications, archive and restore, PDF generation and re-import, and invalid DOCX rejection. No live RLS policy, provider token exchange or distributed SQL operation was tested.

## Performance observations

Node 26.15.0, local synthetic fixtures, milliseconds per operation. Run `node scripts/benchmark.mjs`. Each column is a single benchmark run, including cold-start overhead. No statistical speedup is established.

| Operation | Baseline | Updated |
| --- | ---: | ---: |
| Mock portfolio scan, 12 repositories | 10.59 | 22.10 |
| Cached mock scan | 0.04 | 0.05 |
| Job analysis | 0.42 | 0.45 |
| Ten workspace analyses | 2.15 | 2.48 |
| Match, rank and TeX generation | 0.37 | 0.44 |
| Warm PDF compile and raster comparison | 380.21 | 375.88 |

The simulated uncached scan took longer. These fixtures use empty trees, no network latency and no real GitHub commit lookup. The last comparison retains rasterization in both benchmark runs, even though the application now returns the PDF directly. Updated local HTTP response times to headers included 7.2 ms for job creation, 9.5 ms for generation, 3.5 ms for workspace retrieval and 491.8 ms for initial PDF preview. Equivalent pre-change HTTP timings are unavailable.

## Reproduction, deployment and rollback

Use Node 26 for the native TypeScript test runner. Run the following in a local checkout with the existing dependencies and README configuration. The fixture build must never be deployed. The final command replaces it with the normal environment build.

```sh
npm ci
npm run lint
node node_modules/typescript/bin/tsc --noEmit
node --test tests/*.mjs
node scripts/benchmark.mjs
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:42180 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=synthetic-test npm run build -- --webpack
CHECK_BROWSER=1 node scripts/local-smoke.mjs
npm run build -- --webpack
```

The smoke harness requires unused loopback ports 42179 and 42180. Set CHROME_PATH to the Chrome executable if using a different location from the macOS default. Omit CHECK_BROWSER for API-only checks.

Keep the existing Supabase public URL, publishable key and Google redirects. No paid service or additional model key is required. Use the verified Webpack command for a Vercel preview. Confirm OAuth, two independent staging accounts, RLS, PDF previews, real public scans and large uploads before production promotion.

The optional migration `supabase/migrations/20261220000000_request_limits.sql` creates an account-scoped counter table and an authenticated function. Apply it in staging after review, then set server-only `ROLEYUKTI_DB_LIMITS=true` and redeploy. Test simultaneous requests and permissions. Repeat in production only with approval. Per-minute caps are 3 scans, 5 imports and 15 exports per account. With the flag unset or false, only process-local throttling applies. In distributed mode RPC errors return 503.

For rollback, disable the flag and redeploy before reverting the application. Leave the isolated counters in place unless their removal is approved. The optional database rollback is to drop the function `public.take_roleyukti_request(text)` and then its counter table `public.roleyukti_request_limits`. This discards rate counters only. No workspace reset is needed. Restore merged jobs through the current UI before reverting to a version that lacks merge controls.

## Remaining risks

- Context classification is heuristic. Mixed alternatives, uncommon aliases, implicit qualifications and overlapping date ranges require review. Duration uses the longest documented qualifying period. Present dates are displayed but not extrapolated.
- Source analysis samples selected files and uses pattern recognition. It cannot verify actual execution, production deployments, test coverage or ownership. Large, truncated, inaccessible or rate-limited repositories can remain partial. Private scanning is outside this implementation.
- Field-level review uses extraction labels, not calibrated confidence or durable per-field audit history. OCR, arbitrary multilingual formatting and adversarial archive expansion are not fully covered.
- Exact pre-save PDF rendering, unrestricted drag-and-drop reordering, arbitrary historical pair comparison and complete semantic claim verification remain incomplete. Test on target mobile PDF viewers.
- Security checks used local fixtures. Live RLS, SQL migration behavior, production load, accessibility and deployed infrastructure are unverified. No production-readiness certification is implied.

## Exact files changed
- `.env.example` (modified)
- `README.md` (modified)
- `VERIFICATION.md` (modified)
- `src/app/api/applications/route.ts` (modified)
- `src/app/api/github/route.ts` (modified)
- `src/app/api/jobs/route.ts` (modified)
- `src/app/api/profile/upload/route.ts` (modified)
- `src/app/api/resume/export/route.ts` (modified)
- `src/app/api/resume/route.ts` (modified)
- `src/app/auth/callback/route.ts` (modified)
- `src/app/page.tsx` (modified)
- `src/app/workspace.css` (modified)
- `src/lib/api-validation.ts` (modified)
- `src/lib/github-scan.ts` (modified)
- `src/lib/match.ts` (modified)
- `src/lib/posting.ts` (modified)
- `src/lib/project-selection.ts` (modified)
- `src/lib/resume-latex.ts` (modified)
- `src/lib/resume-parser.ts` (modified)
- `src/lib/skill-matcher.ts` (modified)
- `src/lib/store.ts` (modified)
- `scripts/benchmark.mjs` (new)
- `scripts/browser-smoke.mjs` (new)
- `scripts/local-smoke.mjs` (new)
- `src/app/version-editor.tsx` (new)
- `src/lib/docx.ts` (new)
- `src/lib/eligibility.ts` (new)
- `src/lib/evidence.ts` (new)
- `src/lib/request-limit.ts` (new)
- `src/lib/revisions.ts` (new)
- `src/lib/source-evidence.ts` (new)
- `src/lib/tailor.ts` (new)
- `supabase/migrations/20261220000000_request_limits.sql` (new)
- `tests/engineering.test.mjs` (new)
- `tests/roles.test.mjs` (new)

## Private GitHub project verification

The original scanner always listed `/users/{username}/repos`. A mocked authenticated scan returned only the 32 public rows. The form cleared the credential after a scan and the server had no persistent connection. A 100-request authenticated budget, 18-second scheduling limit and swallowed indexing errors could produce many incomplete records. The previous workspace did not capture the individual causes of the 19 reported failures.

The new regression suite in `tests/private-projects.test.mjs` uses mocked GitHub endpoints, isolated workspace fixtures and actual GlyphTeX PDF compilation. Run `node --test tests/*.mjs`. The 32-public plus one-private case is a fixture. It does not verify production account access.

### Implementation map

- `src/lib/github-scan.ts`, `source-evidence.ts` and `github-access.ts` handle discovery, metadata, bounded indexing, retries and authorization checks.
- `src/lib/store.ts`, `token-crypto.ts`, `api-validation.ts` and `project-privacy.ts` define persistence, encrypted connection data, preview receipts and sharing rules. Existing user-scoped JSONB rows require no new migration.
- `src/app/api/github/route.ts`, `github/token/route.ts` and `workspace/route.ts` handle scanning, preferences, connection management and workspace refresh.
- `src/lib/match.ts`, `project-selection.ts`, `ai/orchestrator.ts`, `resume-latex.ts` and `revisions.ts` handle selection, public provider inputs and resume data.
- `src/app/api/resume/route.ts`, `resume/generate/route.ts` and `resume/export/route.ts` enforce sharing during generation, editing, preview and download.
- `src/app/page.tsx`, `repository-controls.tsx`, `ai-comparison.tsx` and `version-editor.tsx` expose settings, selection and preview. The AI test suite also drops an unused import.

Follow the README deployment and manual checks with an authorized account. A valid token can only discover repositories GitHub makes visible to that token. Verify organization approval separately. Authorization changes are detected on sync or selected private project checks. There is no background polling. Previously downloaded files are outside the application's control.
