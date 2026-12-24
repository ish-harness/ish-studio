# ISH Studio

ISH Studio is the React web interface for the `ish-server` Control Plane. It combines observability and evaluation workflows (traces, analytics, dashboards, insights, alerts, datasets, evaluators, experiments, prompts, playground, annotation queues, automations, model configs) with runtime control and governance views (sessions, workflows, approvals, side effects, checkpoints, blackboard, skills, API keys, audit logs, quotas and masking).

Studio is a static single-page app (React 19, Vite 6, TypeScript, Tailwind CSS, TanStack Router/Query/Table/Virtual, Recharts, Radix UI, CodeMirror 6). It talks to `ish-server` over HTTP and keeps Studio-owned resources in the browser.

## Quick start

```sh
npm ci

# 1. Optional local mock of the ish-server 0.2.0 HTTP API (when no Rust toolchain is available)
npm run mock            # http://127.0.0.1:8080, accepts any non-empty X-Ish-Key

# 2. Development server (proxies /api to ISH_SERVER_URL, default http://127.0.0.1:8080)
ISH_SERVER_URL=http://127.0.0.1:8080 npm run dev

# 3. Production build and preview
npm run build
npm run preview         # http://127.0.0.1:4173
```

Open Studio and sign in with an `ish-server` API key. The key is kept in `sessionStorage` only and sent as the `X-Ish-Key` header. After the first sign-in, run **Load starter content** from the command palette (`Ctrl/Cmd+K`) to add sample datasets, prompts, evaluators, experiments, annotation queues, dashboards, alerts, automations, insights and model configs.

Studio uses hash routing (`/#/traces`, `/#/playground`, …). Every route lives under `/`, so deep links and page reloads work when `ish-server` `0.2.0` serves `dist/` directly from `ISH_STUDIO_UI_DIR` without a fallback for unknown paths.

```sh
npm run build
ISH_STUDIO_UI_DIR=./dist ISH_ADMIN_API_KEY=<32+ character key> ish-server serve --host 127.0.0.1 --port 8787 --db ./ish.db
# open http://127.0.0.1:8787/ and sign in with the same key
```

The Vite development and preview servers proxy `/api` to `ISH_SERVER_URL` (default `http://127.0.0.1:8080`). For a static deployment on another origin, set `VITE_ISH_SERVER_URL` to the reachable `ish-server` origin before building and configure the server's CORS policy to allow the deployed Studio origin.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with the `/api` proxy. |
| `npm run build` | Typecheck (`tsc --noEmit`) and write the deployable site to `dist/`. |
| `npm run preview` | Serve `dist/` on port 4173 with the `/api` proxy. |
| `npm run typecheck` | `tsc --noEmit` only. |
| `npm test` | Vitest unit tests (query-chip parser, template renderer, diffing, CSV/JSONL, API client, IndexedDB adapters, evaluators, experiments). |
| `npm run test:e2e` | Playwright end-to-end tests at desktop (1440×900), tablet (834×1194) and mobile (390×844). Starts the mock API and a preview build automatically. |
| `npm run mock` | Local mock of the ish-server 0.2.0 HTTP API (`tools/mock-server.mjs`, development and test tooling only; not shipped). |
| `npm run screenshots` | Capture the review screenshots in `screenshots/v2/` (requires the mock API and a preview server on port 3000, or set `BASE_URL`). |
| `npm run smoke:live` | Smoke test a running `ish-server` `0.2.0` that serves `dist/` (set `ISH_ADMIN_API_KEY` and optional `LIVE_URL`, default `http://127.0.0.1:8787`): sign-in, `/#/traces` and `/#/playground` reloads, live `/api/status`, `/api/traces`, `/api/analytics` and `/api/chat/stream`, with no 404s or console errors. |

For end-to-end tests, install the browser once with `npx playwright install chromium`. `E2E_BASE_URL` overrides the default `http://127.0.0.1:4173` target.

## What lives where

**From `ish-server`** (read or mutate through `/api/*`):

- Traces, spans, threads and runs; trace detail, scores and feedback
- Analytics, sessions (including fork), chat streaming (`/api/chat/stream`), decisions (`/api/decide`)
- Evaluations, workflow runs and step claims, checkpoints, side-effect intents, approvals
- Blackboard entries, skills, audit logs, API keys, tenant quotas and masking tests

**Studio-owned, stored locally in the browser** (IndexedDB with a localStorage fallback, plus JSON export/import):

- Datasets and examples, prompts and prompt commits, evaluators
- Experiments and their results, annotation queues and items
- Dashboards, alert rules, automation rules, insight reports
- Model configs, saved trace views, workspace settings

Local resources are shared across tabs through `ish:repo` events. Use the command palette (`Ctrl/Cmd+K`) → **Export Studio data (JSON)** to download a backup, and **Import Studio data (JSON)** to merge a Studio export (rows are merged by `id`) into the current browser.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Command palette (pages, traces, prompts, datasets, actions) |
| `j` / `k` | Move between traces; the inspector opens on the selected trace, `Esc` closes it |
| `1`–`5` | Score in the annotation queue reviewer |
| `Enter` | Submit the current review |
| `S` | Skip the current review item |
| `Esc` | Close dialogs, drawers and menus |

## Project structure

```
src/
  api/            HTTP client, SSE parser, response normalizers, Studio types
    studio/       IndexedDB stores, repositories, hooks, seed data, evaluators,
                  queue helpers, automation engine
  app/            App shell, hash router with lazy page chunks, providers,
                  workspace store, command palette
  components/ui/  Shared design system (buttons, dialogs, drawer, table, tabs,
                  code editor, JSON view, markdown, toasts, …)
  features/       One folder per product area (traces, analytics, dashboards,
                  insights, alerts, datasets, experiments, evaluators, queues,
                  prompts, playground, models, runtime, governance, automations)
  lib/            Query-chip parser, template renderer, diffing, CSV/JSONL,
                  formatting, clipboard, URL query state
  styles.css      Design tokens and global styles (light and dark themes)
e2e/              Playwright specs (functional flows and responsive checks)
tools/            Local mock API server and screenshot script
screenshots/v2/   Review screenshots for the current build
```

## Design and accessibility

- Light and dark themes are driven by tokens in `src/styles.css`; the preference is stored in `localStorage` and applied before first paint.
- Layouts are responsive: the sidebar collapses into a drawer, the trace list switches from a table to cards on small screens, and wide content scrolls inside its own container.
- Interactive controls have visible focus rings, dialogs and drawers trap focus and close on `Esc`, and icon-only buttons carry labels.
- The trace list uses virtualization for large result sets; charts use Recharts with theme-aware colors.
