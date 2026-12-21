# BA Claw

An internal platform for Business Analysts. BA Claw ingests raw project
communication — meeting transcripts, email, documents — turns it into
human-confirmed decisions and action items, maintains a living charter for each
project, and produces delivery artifacts: minutes of meeting, epics, user
stories and change impact analysis.

The governing rule: **nothing enters a project's charter without an explicit
human confirmation event, and every published story traces back to a confirmed
decision.** Both halves are enforced in application code and again in the
database.

- Requirements: [`Requirements/BA-Claw-Requirements.md`](Requirements/BA-Claw-Requirements.md)
- Backlog and epic status: [`docs/BACKLOG.md`](docs/BACKLOG.md)
- Phasing and architecture decisions: [`docs/EXECUTION_PLAN.md`](docs/EXECUTION_PLAN.md)

## Stack

Next.js 16 (App Router, React Server Components) · Supabase (Postgres, Auth,
Storage, pgvector) · Tailwind CSS v4 · Vercel AI SDK · Resend · deployed on
Vercel.

Almost all mutations are server actions living beside their route in an
`actions.ts`; there are only two API routes (the cron sweep and the chat
stream).

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in the values documented there
npm run dev
```

Open http://localhost:3000.

`.env.local` must at minimum carry the Supabase URL and keys,
`CREDENTIAL_ENCRYPTION_KEY` (encrypts per-user LLM API keys at rest) and
`APP_BASE_URL`. Every variable is documented inline in
[`.env.example`](.env.example).

Each user brings their own LLM key — provider, model and API key are configured
per user under Settings, and every AI call site resolves the model from the
initiating user rather than a platform-wide vendor.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `npm run worker` | Local-only job queue poller — see below |

## Background jobs

Extraction, embeddings, SLA and ageing sweeps, acknowledgement-window promotion,
Agile Studio status read-back and retention purges all run through a
Postgres-backed `job_queue`. In
production there is no standing worker: `enqueueJob()` schedules a drain via
Vercel's `after()` on the same request, and a daily Vercel Cron hitting
`/api/cron/sweeps` owns recurrence and acts as the safety net. `npm run worker`
is a local development convenience only and is not run anywhere in production.

## Database

Migrations live in [`supabase/migrations/`](supabase/migrations) and apply in
filename order. `supabase/tests/run.sh` applies every migration to a fresh
Postgres 16 + pgvector and runs the role and exploit suite in
`security.test.sql` — project-membership RLS, role restrictions and the
status-transition triggers. CI runs the unit tests, lint, a production
`npm audit` and that database suite on every push and pull request.
