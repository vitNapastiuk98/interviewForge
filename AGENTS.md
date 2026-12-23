# Project knowledge base

**Generated:** 2026-11-21 (UTC)  
**Commit:** `b5ddd40` (base; guidance reflects the working tree)  
**Branch:** `main`

## Overview

CareerForge is a local career workspace: interview practice, remote job search with saved-search autopilot, application pipeline, CV builder, and cover letters. React/Vite frontend, NestJS/TypeScript backend, SQLite persistence, and local Ollama inference.

## Structure

```text
backend/src/          NestJS modules (questions, applications, cv, opportunities, practice, mock, design, progress)
backend/migrations/   Ordered SQL applied by the app at startup
frontend/src/pages/   App screens; History lives in Dashboard
frontend/src/sandbox/ Isolated JS, DOM, and React exercise execution
shared/contracts.ts   Runtime schemas and transport types shared by both builds
scripts/qa/           Browser-test app and deterministic model fixture
tests/                Backend, API integration, and browser suites
```

## Where to look

| Task | Location | Notes |
|---|---|---|
| Add or change a request shape | `shared/contracts.ts`, matching route and page | Update runtime validation and consumers together. |
| Change navigation or layout | `frontend/src/main.tsx`, `frontend/src/styles.css`, `DESIGN.md` | Ten routes; page selection uses the pathname. |
| Change job search, autopilot, or application pipeline | `backend/src/opportunities/`, `frontend/src/pages/JobsPage.tsx` | `job-sources.ts` defines public feeds; `remote-eligibility.ts` parses stated remote scope and work-from matching; `opportunities.service.ts` owns search, saved searches, autopilot loop, pipeline, and linked document preparation. Reuses Applications/CV generation and files from the latest CV/application. |
| Change cover letters | `backend/src/applications/`, `frontend/src/pages/ApplicationsPage.tsx` | Files + job link input, edit/accept flow, learning from accepted drafts and revision notes. `job-posting.ts` fetches links with public-host checks. |
| Change CV generation | `backend/src/cv/`, `frontend/src/pages/CvPage.tsx` | Same file/link input, Markdown editing, accept-and-learn revisions, Markdown/PDF download. PDF styles and Markdown layout live in `frontend/src/cv-pdf.ts` and use jsPDF only (no model call). |
| Change model activity or terminal | `backend/src/activity/`, `backend/src/ollama/ollama.service.ts`, `frontend/src/model-terminal.tsx` | `OllamaService` publishes request, token, done, and error events; `/api/activity/events` streams them to the global terminal. |
| Change background generation jobs | `backend/src/jobs/`, `frontend/src/use-generation-job.ts`, `frontend/src/job-console.tsx` | Cover-letter and CV `POST .../generate` return `202 { jobId }`; SSE `/api/jobs/:id/events`, list/get, and cancel. |
| Change History or Review | `backend/src/progress/`, `frontend/src/pages/ProgressPages.tsx` | Backend owns ordering, filtered totals, and paging. |
| Change mock timer or report | `backend/src/mock/`, `frontend/src/pages/MockPage.tsx` | End and expiry share a close path; an open item becomes Ungraded, not Skipped. |
| Change local model settings | `backend/src/ollama/`, `frontend/src/pages/SettingsPage.tsx` | Include model-unavailable recovery in checks. |
| Change exercise execution | `frontend/src/sandbox/host.ts`, `frontend/vite.config.ts` | Cover both worker behavior and browser isolation. |
| Change backend internals | `backend/AGENTS.md` | App wiring, storage compatibility, and SSE. |
| Change model instructions | `backend/prompts/AGENTS.md` | Prompt registry, slots, and overrides. |

## Code map

Symbols checked with the TypeScript compiler parser. Reference counts are unmeasured.

| Symbol | Location | Role |
|---|---|---|
| `AppModule` | `backend/src/app.module.ts` | Root NestJS module that imports all feature modules. |
| `api`, `stream` | `frontend/src/api.ts` | Same-origin JSON and SSE clients. |
| `ProgressModule` | `backend/src/progress/` | Dashboard, paginated History, and Review queries. |
| `MockModule` | `backend/src/mock/` | Mock lifecycle and report reconstruction. |
| `ApplicationsModule` | `backend/src/applications/` | Cover letter generation, accepted-revision learning, and job link extraction. |
| `CvModule` | `backend/src/cv/` | Tailored Markdown CV generation and revision learning. |
| `ActivityModule` | `backend/src/activity/` | In-memory model activity ring buffer and live SSE stream. |
| `JobsModule` | `backend/src/jobs/` | Background generation jobs, event replay, and cancellation. |
| `OpportunitiesModule` | `backend/src/opportunities/` | Gathered job listings, feed refresh, remote-eligibility search, saved searches/autopilot, application pipeline, and linked cover-letter/CV prep. |
| `runExercise` | `frontend/src/sandbox/host.ts` | Drives an isolated worker through an iframe and message channel. |

## Conventions

- Run commands from the repository root; the app resolves migrations and built frontend assets from there.
- Dev Vite proxies `/api` to loopback NestJS. NestJS serves `frontend/dist` after the production build.
- Use `frontend/src/api.ts` for API calls. Pass abort signals through long-running requests.
- Use API integration tests for persistence and filter behavior. Use Playwright for keyboard, timer, and reload behavior.

## Anti-patterns

- Do not evaluate exercise code in the page context, add `allow-same-origin` to the sandbox frame, or grant worker network access.
- Do not add CDN assets, remote inference, or a separate top-level History route.
- Do not re-sort, re-filter, or infer the full result count from a single History page in the client.
- Do not fetch job links through loopback or private hosts, and do not let fixture settings leak into the default data directory.
- Do not restore a fixed total Ollama request timeout; reset the idle timer on output and let background jobs outlive page reloads.
- Do not scrape LinkedIn, auto-submit applications, send candidate files to job boards, or collapse `/api/opportunities` into `backend/src/jobs` generation jobs.
- Do not re-filter or infer total/paging counts for job search in the client; the backend owns query, eligibility, totals, and pages.

## Unique styles

- Preserve the mobile mode disclosure, skip link, visible focus, and live statuses described in `DESIGN.md`.
- Use existing plain-CSS tokens and local system fonts. Keep Markdown sanitized before rendering.

## Commands

```bash
pnpm dev               # NestJS watcher and Vite dev server.
pnpm typecheck
pnpm lint
pnpm test              # Vitest backend and API integration suites.
pnpm test:integration  # API integration tests only.
pnpm test:e2e          # Production build then Playwright.
pnpm build
pnpm start             # Serve the built assets through NestJS.
```

## Notes

- Node `>=20.19.0`; package manager pinned to `pnpm@10.19.0`.
- The full Vitest run includes real Ollama smoke coverage. Use `SKIP_OLLAMA_SMOKE=1` only when local Ollama is unavailable; report the skip.
- Playwright uses a fake model, seeded job fixtures, and temporary SQLite data. Set `PLAYWRIGHT_CHROME=1` to use installed Chrome.
- Local data and logs live in `data/` at the repository root. `CAREERFORGE_DATA_DIR` (or `DATA_DIR`) overrides it; `INTERVIEWFORGE_DATA_DIR` remains a legacy fallback. The database is `careerforge.sqlite`, with automatic rename from legacy `interviewforge.sqlite`. `OLLAMA_FIRST_BYTE_TIMEOUT_MS` (default 600000) and `OLLAMA_IDLE_TIMEOUT_MS` (default 180000) tune model timeouts. `CAREERFORGE_AUTOPILOT_INTERVAL_MS` (default 60000; set `0` to disable) controls the saved-search autopilot tick.
