# BA Claw — Product Backlog

Source of truth: `Requirements/BA-Claw-Requirements.md`, `ba-workbench-schema.sql`,
`ba-workbench-integrations.yaml`, `meeting-ingestion-process.bpmn`.

Target architecture: standalone Next.js (App Router) + Supabase (Postgres, Auth,
Storage, pgvector). No Pega platform involvement — every Pega "case type" below is
reimplemented as application state machines, server actions, and background jobs.
Agile Studio is treated as an external system reached over REST (not "same
platform" as the requirements assume for a Pega-native build).

Each epic lists: purpose, requirement traceability, key stories, and dependencies.
Sizing is qualitative (S/M/L/XL) — no team velocity exists yet to size in points.

---

## EPIC 0 — Platform Foundations — ✅ implemented (Phase 0)
**Why:** Nothing else can be built without a data model, migrations pipeline, and
a deployable shell.
**Traces to:** Non-functional requirements (§7), integrations (§6).

- Set up Supabase project, Postgres schema migration pipeline (translate
  `ba-workbench-schema.sql`: `VARCHAR(36)` IDs → `uuid`, add `updated_at` /
  `created_at` consistently, enable `pgvector`, `pgcrypto`) — **L**
- App shell: Next.js App Router project, design system baseline, dashboard
  layout/nav, loading/error boundaries — **M**
- Background job infrastructure: Postgres job table + self-hosted Node worker
  (resolved, see `EXECUTION_PLAN.md` §3.A) for anything that can't complete
  inside a single HTTP request (extraction, embeddings, retention sweeps) — **L**
- Central audit log writer (`audit_event` insert helper, called from every
  mutating server action, not bolted on later) — **S**
- Environment/config and secrets management (`.env.local` pattern already
  started; extend for LLM, email, storage keys) — **S**

---

## EPIC 1 — Identity, Projects & Membership — ✅ implemented (Phase 0, completed Dec 2026)

> **Status (Dec 2026):** the gaps the November security review recorded here
> are closed. Membership is manageable from the UI, and Project Setup runs
> the full Initiate → Seed → Configure → Activate lifecycle. Role rules are
> enforced in the database (migrations 0026 and 0027), not only in server
> actions. Seed's backlog import landed with EPIC 14 (Dec 2026); it is offered
> once an Agile Studio instance is connected, and explains itself when one is
> not.
**Why:** Every object in the system is project-scoped; nothing is visible without
membership and role.
**Traces to:** §2 Personas, §3.1 Project Setup, `project` / `app_user` /
`project_member` tables.

- Supabase Auth integration; `app_user` row created/synced on first sign-in — **M**
- Roles: Business Analyst, Lead Business Analyst, Delivery Team Member, Project
  Administrator — enforced via RLS policies keyed on `project_member.role_name`,
  not just UI hiding — **L**
- Row-Level Security: every project-scoped table readable/writable only by
  members of that project — **L** (cross-cutting, lands incrementally per table
  as each epic's tables are created, but the *policy pattern* is defined here)
- **Project Setup case** (§3.1), reimplemented as a guided multi-step flow:
  - Initiate: name, client, description, start date, Lead BA, Agile Studio
    project reference — **S**
  - Seed: optional document upload, optional backlog import from Agile Studio,
    optional glossary import — **M** (import parsers depend on EPIC 14)
  - Configure: members + roles, enable integrations, retention period — **M**
  - Activate: Lead BA confirmation gate; project appears in workspace switcher
    only after activation — **S**
- Workspace switcher (cross-project shell, not the full cross-project workspace
  in EPIC 13 — just the project picker) — **S**
- Per-user LLM provider settings (BYOK): provider + model + encrypted API key,
  used by every AI call site platform-wide (resolved decision, see
  `EXECUTION_PLAN.md` §3.C) — **M**

**What was built (Dec 2026), and the constraints that shaped it:**

- **Membership management** (`projects/[id]/members`): add by email, change
  role, remove, plus a pending-invitation list with revoke. Lead/Administrator
  only; everyone else still sees the read-only roster.
- **Adding someone goes through an RPC, not a direct insert.** The blocker
  was never the `project_member` policies — 0004 already let a Lead write
  them. It was `app_user` visibility: 0026 narrowed SELECT to
  yourself-or-a-coworker, so a Lead cannot look up the person they are
  trying to add, because that person is not a coworker yet.
  `invite_project_member()` (migration 0027) does that lookup with its own
  privileges after checking the caller is a Lead, and returns `added` or
  `invited`.
- **Invitations are claimed on email confirmation, not on sign-up.** An
  `auth.users` row appears the moment someone submits the sign-up form,
  before anyone has proved they own that address — redeeming there would
  hand a stranger the access meant for the real person. The trigger watches
  `email_confirmed_at` instead (INSERT for instances where confirmation is
  not required, UPDATE for the normal flow). Expired and revoked
  invitations are never claimed. All four cases have regression tests.
- **Project Setup** (`projects/[id]/setup`): Seed (document upload, glossary
  import), Configure (members link, retention, acknowledgement window,
  confidence threshold, Agile Studio reference) and Activate. `create_project`
  now returns a project in `Setup`; projects that already existed keep their
  status. Backlog import was added with EPIC 14 (Dec 2026) and reads an Agile
  Studio project's existing epics and stories; with no instance connected the
  step explains why rather than offering a control that does nothing.
- **Workspace switcher** in the app header. Activated projects are its
  content; projects still in Setup are listed under their own heading, so
  §3.1's "available in the switcher only after activation" holds without
  stranding whoever created one and still has to finish it.
- Glossary import parsing is a unit-tested pure function
  (`src/lib/projects/glossaryImport.ts`) — quoted fields, tab or comma
  separation, header detection, case-insensitive de-duplication, column
  truncation.

---

## EPIC 2 — Knowledge Model & Charter — ✅ implemented (Phase 1)
**Why:** The charter is the thing every other case type reads from or writes
into. Must exist before Meeting Ingestion can "commit to charter."
**Traces to:** §3.8 Charter Update, §5 Data objects (`Charter Entry`/
`knowledge_node`), §8 business rules 1–4.

- `knowledge_node` CRUD scoped to the four layers (System overview, Functional
  areas, Capabilities and rules, Implementation notes), parent/child nesting — **M**
- Versioning: every write creates a new `version_no`, author + timestamp +
  source reference retained, not overwritten in place — **M**
- Conflict detection: a new confirmed decision/entry that contradicts an
  existing node raises a `knowledge_conflict` row rather than silently
  overwriting (§8 rule 2) — **L**
- Conflict resolution UI, Lead BA only (§3.8 rule: "only the Lead Business
  Analyst may resolve a conflict") — **M**
- Coverage indicator per functional area (`coverage_score`) — initial version
  can be a simple heuristic (confirmed nodes / expected nodes); revisit once
  EPIC 10 (retrieval) exists to make it content-aware — **M**
- Enforce: **only confirmed content may be written to the model** (§8 rule 1) —
  this is a guard on every writer, not a standalone feature — **S**

---

## EPIC 3 — Interaction Capture — ✅ implemented (Phase 1)
**Why:** The entry point for all content. Manual upload is the whole of v1
Capture (resolved decision, see `EXECUTION_PLAN.md` §3.B) — no live connector
is scheduled in this plan.
**Traces to:** §3.2 stage 1 (Capture), §6 Inbound integrations, `interaction` /
`utterance` tables.

- Manual upload: transcript / email / document file → `interaction` row,
  `processing_status = Received` — **M**
- Normalisation: parse into `Utterance` records with sequence, speaker label,
  offset — format-specific parsers (plain transcript, VTT/SRT, email thread) — **L**
- Speaker-to-project-member / stakeholder mapping (manual match UI for
  unmatched speakers) — **M**
- Content indexing hook (fires into EPIC 10 retrieval indexing once that
  exists; stub until then) — **S**
- Retention: `purge_after` computed from project `retention_days` at ingest
  time — **S**
- *(Post-v1, not scheduled)* Meeting platform connector, note-taking
  connector, mailbox connector — deferred entirely; revisit as a new phase
  only if a future need arises — **XL total, per connector**

---

## EPIC 4 — Extraction Service (AI) — ✅ implemented (Phase 2)

**Why:** Converts raw utterances into candidate decisions/actions/questions —
the core "intelligence" of the product. Explicitly in scope per your
confirmation (external services get built, not assumed).
**Traces to:** §3.2 stage 2, §6 Processing services, `ba-workbench-integrations.yaml`
`/extraction/candidates`, `/extraction/minutes`.

- Provider-agnostic prompt-engineering harness for candidate extraction
  (decisions, action items, clarifications, risks, change signals), each with
  a confidence score and `source_utterance_id` — resolves the LLM provider
  from the initiating user's BYOK settings (EPIC 1), not a hardcoded vendor
  (resolved decision, `EXECUTION_PLAN.md` §3.C) — `src/lib/ai/extraction.ts`
- Contradiction check against existing `Confirmed` decisions at extraction
  time — done in the same LLM call, with existing confirmed statements
  passed as context (no retrieval/embedding service yet — EPIC 10, Phase 4)
  — `src/jobs/handlers/extractCandidates.ts`
- Async job: runs on the EPIC 0 job queue, not inline in a request —
  `extract_candidates` job type
- Minutes draft generation — done synchronously in a server action instead
  of the job queue (single LLM call over already-accepted candidates, not
  the long-running per-utterance pass extraction needs) —
  `src/lib/ai/minutes.ts`, `generateMinutes` action
- Confidence threshold: 0.80 default read from `project.confidence_threshold`
- **New schema**: `extraction_candidate` table (migration `0010`) — holds
  all five candidate kinds pre-commit. Not in the original
  `ba-workbench-schema.sql`; justified because `action_item.status` has no
  Candidate-equivalent value and the BPMN flow makes clear decision/
  action_item/clarification rows aren't created until Commit, after minutes
  distribution — see migration comment for the full reasoning.
- **Live-tested** against OpenRouter (`openai/gpt-4.1-mini`) and Resend:
  `extractCandidates` correctly produced all five candidate kinds including
  a true contradiction detection, `generateMinutesDraft` produced valid
  HTML, and a real email sent via Resend. Found and fixed a real bug in the
  process: OpenAI's strict structured-output mode requires every schema
  property in `required` — zod's `.optional()` (vs. `.nullable()`) drops a
  key from `required` when converted to JSON Schema, which OpenAI then
  rejects outright. Every maybe-absent field in the extraction schema is
  `.nullable()` only now. Also added `maxOutputTokens` caps to both calls
  (sane regardless of the account-credit limit that surfaced it).
- **OpenRouter** added as a third BYOK provider (migration `0011`) — one
  key, any model id (e.g. `openai/gpt-4.1-mini`, `anthropic/claude-sonnet-4.5`)
  via the OpenAI-compatible SDK pointed at OpenRouter's base URL. Now the
  default option in Settings.

---

## EPIC 5 — Meeting Ingestion Case — ✅ implemented (Phase 2)

**Why:** "The most frequently executed case type" per the requirements — the
primary day-to-day workflow.
**Traces to:** §3.2 (all 5 stages), §8 rules 2–4, BPMN diagram.

- **Confirm stage**: reviewer UI for the candidate list — accept / reject /
  revert per candidate (`confirm-actions.ts`); high-confidence items
  pre-accepted with a revert action; case cannot advance while any candidate
  is still Pending, which covers unresolved contradictions since those stay
  Pending until resolved (maps to the BPMN gateway `Gateway_Contradiction`).
  **Merge/split** (migration `0019`): check two or more same-type Pending
  candidates and merge them into one new Pending candidate (confidence
  averaged, source_utterance_id/owner/due date carried from whichever
  merged one has them first), or split one Pending candidate into several
  by entering one statement per line. Both go through the normal
  accept/reject flow afterward like any other candidate. Originals are
  marked `Merged`/`Split` (terminal, not deleted) and linked to the
  result(s) both ways (`merged_from_candidate_ids`/`merged_into_candidate_id`,
  `split_from_candidate_id`/`split_into_candidate_ids`) so the lineage stays
  queryable — the resulting row(s) still carry only one
  `source_utterance_id` each, same structural limit every committed
  decision/action_item/clarification row already has.
- **Resolve contradiction** sub-flow (Lead BA only, role-checked) —
  `resolveContradiction` action, re-enters Confirm per BPMN `Flow_06`.
- **Publish minutes stage**: LLM-drafted minutes (`generateMinutes`), BA
  edits (`updateMinutes`), Lead-BA approve step combined with distribute
  into one action (`approveAndDistribute`) — the requirements describe them
  sequentially but don't require a human step between approval and sending.
- **Commit to charter stage** (`commitToCharter`, runs inside
  `approveAndDistribute`):
  - Decisions written as `Provisional` (§8 rule 3) with supersession links
    when a candidate resolved a contradiction
  - Action items/clarifications need a resolved owner (§8 rule 8). **Real
    owner-assignment UI added** (migration `0024`,
    `extraction_candidate.resolved_owner_user_id`): the Confirm-stage accept
    form now has a real project-member `<select>` (pre-selected when
    extraction's free-text `suggestedOwner` exact-matches a member, so the
    BA sees and can correct the guess instead of it happening invisibly),
    defaulting to "Unassigned — resolve at commit". `commitToCharter` prefers
    that resolved id; only candidates left Unassigned (or accepted before
    this shipped) fall back to the old exact-name-match-or-committing-Lead-BA
    behavior.
  - Acknowledgement window scheduled via the job queue
    (`promote_provisional_decisions`, `run_after` = now + `mom_ack_window_hours`)
  - Dispute handling (`disputeMinutes`): reverts affected decisions to
    `Candidate`, resets their `extraction_candidate` rows to `Pending`,
    reopens the interaction at `Extracted` (§8 rule 4). Also reachable via
    the public tokenized link below — both share
    `src/lib/minutes/dispute.ts` so they land on identical state.
  - Risk / ChangeSignal candidates have no persistent home in the schema —
    they stay as Accepted `extraction_candidate` rows for traceability only.
- Case-level SLA timer/alert (migration `0021`): Requirements §3.2 —
  "minutes of meeting drafted within fifteen minutes of source upload."
  `sweep_meeting_ingestion_sla` (`src/jobs/handlers/sweepMeetingIngestionSla.ts`)
  flags any interaction with no `minutes_document` fifteen minutes after
  `ingested_at`, setting `interaction.sla_breached_at` (idempotent, same
  pattern as `action_item.escalated_at`) and logging an `Escalated` audit
  event. Surfaced as a red "SLA breached" badge on the interactions list
  and detail page, same visual pattern as the Overdue badge on action
  items — there's still no notification/inbox system, so "alert" means
  visible-in-app, not pushed. **Caveat inherited from the existing sweep
  architecture, not specific to this one**: recurrence is the daily Vercel
  Cron (`vercel.json`) plus whichever app request's `after()` happens to
  drain the queue next — same as every other sweep in this codebase, no
  standing worker — so in practice this flags breaches after the fact,
  not within the 15-minute window itself. A true real-time alert would
  need a much tighter cron schedule or a standing worker; revisit if real
  usage needs the alert sooner than "next time someone opens the app."

**Depends on:** EPIC 2 (charter writes), EPIC 3 (source interaction), EPIC 4
(extraction + minutes generation), EPIC 15 (email distribution).

---

## EPIC 6 — Action Item Case — ✅ implemented (Phase 3)

**Traces to:** §3.3.

- Stages: Open → InProgress → Completed → Verified, plus Cancelled, as
  explicit status field + transition guards (owner/raiser/Lead-BA gated) —
  `action-items/actions.ts`
- Worklist page grouped by status, with an Overdue badge computed from
  `due_date` — `action-items/page.tsx` (per-project). The cross-project "my
  action items" view lives in EPIC 13's workspace instead
  (`workspace/page.tsx`), now built.
- Overdue escalation: self-rescheduling sweep job (`sweep_action_item_overdue`,
  hourly, idempotent via `escalated_at`) writes an `Escalated` audit event —
  no notification/inbox system exists yet, so "escalates to the Lead BA"
  means it's visible in the project's audit trail and the Overdue badge,
  not a push notification.
- "Must resolve to a named person" (§8 rule 8) — enforced structurally since
  Phase 2's commit (owner_user_id is NOT NULL with a resolution fallback).

**Depends on:** EPIC 1 (owners are project members), EPIC 5 (primary spawn
source), EPIC 0 (background sweep for escalation).

---

## EPIC 7 — Clarification Item Case — ✅ implemented (Phase 3)

**Traces to:** §3.4.

- Raise: created at Meeting Ingestion commit time (Phase 2); audience
  classification defaults to InternalBusiness since extraction doesn't
  infer audience — editing that after creation isn't built yet.
- Prepare / Ask: status transitions with channel + date captured —
  `clarifications/actions.ts`. Surfaced in EPIC 13's call-prep view
  (`workspace/call-prep/page.tsx`), now built.
- Answer: creates a real `decision` row at `Candidate` status (not routed
  through the Meeting Ingestion extraction/contradiction pipeline — this is
  a direct BA-recorded answer, not LLM output).
- Confirm: promotes that decision straight to `Confirmed` — not subject to
  the Provisional/acknowledgement-window path, since §8 rule 3 scopes that
  specifically to decisions derived from distributed minutes. "Notifies
  dependent stories/change requests" is a no-op: EPIC 11/12 don't exist yet
  for there to be anything to notify.
- Ageing: same self-rescheduling sweep pattern as EPIC 6
  (`sweep_clarification_ageing`), threshold per-project
  (`project.clarification_ageing_days`, default 14).
- "Must resolve to a named person" (§8 rule 8) — enforced structurally since
  Phase 2's commit (chasing_user_id is NOT NULL with a resolution fallback).

**Depends on:** EPIC 1, EPIC 2 (answer → decision write), EPIC 0 (sweep infra).

---

## EPIC 8 — Epic Definition Case — ✅ implemented (Phase 5)

**Traces to:** §3.5.

- Draft: title, business objective, in/out of scope — `epics/actions.ts`.
  **Not built**: linking to "functional areas" as a distinct concept —
  charter entries (`knowledge_node`) serve that role via Link instead.
- Link: attach source decisions + charter nodes as `trace_link` rows
  (`link_type = 'DerivedFrom'`); submitting for review is gated on at least
  one link existing.
- Review: Lead-BA-only approve/return-for-rework, recorded in `review`.
- Publish: calls the EPIC 14 stub client (`src/lib/agileStudio/client.ts`,
  built now rather than waiting for Phase 6, so this isn't blocked) and
  stores the returned reference on `agile_studio_ref`.

**Depends on:** EPIC 2 (confirmed decisions to link), EPIC 14 (publish —
stubbed, see above).

---

## EPIC 9 — Guardrail Engine — ✅ implemented (Phase 4)

**Why:** Shared by User Story Authoring's Check stage and reusable by Change
Request Analysis.
**Traces to:** §3.6 stage 3, `guardrail_rule` / `glossary_term` tables,
`/analysis/guardrail-check`.

- Glossary management (preferred/banned forms) and guardrail rule CRUD
  (Vocabulary/SentencePattern/StructureCheck/Completeness, Info/Warning/
  Blocking severity, active/inactive toggle) — `guardrails/actions.ts`
- Evaluation: Vocabulary is deterministic exact-match scanning (more
  reliable than an LLM for banned-term detection), everything else —
  SentencePattern, StructureCheck, and the explicit completeness sub-checks
  (negative paths, error handling, permissions, data migration) — is one
  LLM call — `src/lib/ai/guardrails.ts`
- The guardrails page's own checker (`StoryChecker`) is a standalone
  tester with no persistence — paste a story-shaped payload, get findings
  back — since it predates EPIC 11's `user_story` row to attach them to.
  EPIC 11's own Check stage, now built, calls the same engine
  (`evaluateGuardrails`) directly and does persist: `guardrail_pass` on the
  story row gates "Submit for review" without re-running the check every
  time (see EPIC 11). The accept/dismiss-per-finding UI from the original
  story spec is still not built — only pass/fail as a whole persists.

**Depends on:** EPIC 2 (glossary/rules are project-scoped charter-adjacent
config), EPIC 4's provider-agnostic LLM harness (reused for rule evaluation,
not a new provider integration).

---

## EPIC 10 — Retrieval Service — ✅ implemented (Phase 4)

**Why:** Powers semantic search, duplicate detection, and change-impact
traversal. Build once, reuse three times.
**Traces to:** §6 Processing services, `/retrieval/search`.

- Embedding pipeline: `embed_object` job (real handler now, was a Phase 0
  stub) embeds utterance/decision/knowledge_node/user_story content on
  write, enqueued from every existing write point (interaction capture,
  charter create/update, Meeting Ingestion commit, clarification answer) —
  `src/jobs/handlers/embedObject.ts`. Skips enqueueing entirely for a
  project with no embedding model configured, so it's a progressive
  enhancement, not a hard requirement.
- Backfill (EPIC 19 follow-up, `src/lib/ai/embeddingBackfill.ts`): content
  created before a project had a model configured was silently never
  embedded, with no job ever enqueued for it and no later trigger to catch
  up — found via a production project with an uploaded document stuck at
  "no embedding, no job." `setEmbeddingConfig` now walks every embeddable
  table for rows still missing an embedding and enqueues them, every time
  it's saved (idempotent — only ever enqueues what's actually missing).
- Embedding generation is per-user BYOK but the *model* is fixed at project
  level (resolved decision, `EXECUTION_PLAN.md` §3.C) — a Lead BA sets
  `embedding_provider`/`embedding_model` on the project page;
  `resolveProjectEmbeddingModel` then borrows the acting user's matching
  credential. Constrained to openai/openrouter (Anthropic has no embeddings
  endpoint) via a CHECK constraint.
- `/retrieval/search` equivalent: `search_project_embeddings` — a single
  `SECURITY DEFINER` Postgres function unioning ranked results across all
  embeddable tables, with an explicit membership check inside (it
  bypasses RLS to read across tables efficiently, but not the "must be a
  project member" floor every other table enforces) — `search/page.tsx`.
  Widened from the original 4 types (Utterance/Decision/KnowledgeNode/
  UserStory) to 10 (migration `0023`, EPIC 19) — Epic/ActionItem/
  Clarification/ChangeRequest/Guardrail/Document now embed and search too.
- Re-embedding on edit: not a separate code path — every write point just
  enqueues `embed_object` again, which always overwrites the embedding
  column rather than appending to it.

**Verified against the live Supabase project**: ranking was tested with
fabricated vectors (confirmed correct cosine-similarity ordering, ~0.997 for
a near-identical vector vs. -0.997 for a near-opposite one) since no LLM/
embeddings API key was available in this environment to generate real ones;
the membership guard was confirmed to reject a non-member's search attempt.
The embeddings API call itself (`resolveProjectEmbeddingModel` /
`embedText`) is implemented but unexercised pending a credential — same gap
as Phase 2 before OpenRouter was wired in.

**Depends on:** EPIC 0 (pgvector, background jobs), EPIC 3/2/5 (content to
index as it's created).

---

## EPIC 11 — User Story Authoring Case — ✅ implemented (Phase 5)

**Traces to:** §3.6 (all 5 stages), §8 rule 5.

- **Frame**: parent epic, actor, goal, business value, starting/end point —
  set at creation; not re-editable afterward (Detail is, Frame isn't — a
  deliberate simplification, not an oversight).
- **Detail**: prerequisites, description, Given/When/Then acceptance
  criteria editor, dependencies on other stories (`story_dependency`), NFR
  fields, assumptions/exclusions — `stories/actions.ts`. Every save
  re-enqueues embedding (EPIC 10) so duplicate detection stays current.
- **Check** (`runStoryCheck`, client-invoked so results render without a
  page reload — `StoryCheckPanel.tsx`):
  - Guardrail evaluation reuses EPIC 9's `evaluateGuardrails` directly
  - Duplicate detection reuses EPIC 10's retrieval function
    (`checkDuplicateStories`) scoped to `UserStory`, threshold 0.85
    similarity — returns no matches gracefully if the story hasn't
    finished embedding yet (embedding is async) or if no embedding model
    is configured
  - `guardrail_pass` persists on the story row so "Submit for review" can
    gate on it without re-running the check every time
- **Review**: any project member (not Lead-gated — §3.6 stage 4 says "peer
  or Lead," unlike Epic review which is Lead-only); approve or
  return-for-rework, which correctly re-enters Check per the spec (status
  goes back to an editable state, not all the way to Draft).
- **Publish** (corrected in migration 0026 / Nov 2026 security pass: the
  original gate counted a link to *any* decision, including Provisional ones,
  and any member could publish; it now requires a Lead and a link to a
  **Confirmed** decision, in both the action and a database trigger):
  §8 rule 5 hard gate enforced — blocked without at least one
  `Implements` trace link to a confirmed decision, verified against the
  live database (both the blocked and unblocked paths). Calls the same
  EPIC 14 stub client as Epic publish.

**Depends on:** EPIC 8 (parent epics), EPIC 9, EPIC 10, EPIC 14 (publish —
stubbed).

---

## EPIC 12 — Change Request Analysis Case — ✅ implemented (Phase 7)
**Traces to:** §3.7 (all 5 stages).

- **Intake**: description, requester, source reference, urgency — **S**
- **Analyse**:
  - Charter/trace-link traversal to find affected functional areas, rules,
    epics, published stories (`/analysis/change-impact`) — **L**
  - Gap identification: missing acceptance criteria, unspecified error paths,
    absent NFRs, undefined permissions, absent data migration handling — **M**
  - Contradiction detection citing both sides — **M**
  - Coverage-by-area confidence reporting — **S** (reuses EPIC 2 coverage
    scoring)
- **Brainstorm**: prioritised, audience-grouped question list; BA edits the
  list; selected questions become `Clarification Item` cases (EPIC 7) — **M**
- **Decide**: accept / defer to release / reject, with rationale — **S**
- **Propagate**:
  - Generate proposed edits to affected stories/epics, BA approves each
    individually — **L**
  - Push updates to Agile Studio (EPIC 14) — **M**
  - Email notification to affected delivery team members (EPIC 15) — **S**
- Closure guard: cannot close while blocking clarifications are unanswered
  (§8 rule 9) — **S**

**Depends on:** EPIC 2, EPIC 7, EPIC 9 (guardrail reuse on proposed edits),
EPIC 10, EPIC 11 (edits target published stories), EPIC 14, EPIC 15.

---

## EPIC 13 — Cross-Project Workspace — ✅ implemented (Phase 8)
**Traces to:** §4.

- My action items — aggregated open actions across all member projects, with
  source links — **M**
- My clarifications — aggregated open questions the user is chasing, with
  ageing — **M**
- Awaiting my confirmation — extracted candidates pending the user's review — **M**
- Awaiting my review — stories submitted for peer/lead review — **M**
- Call preparation — select a stakeholder/client, assemble every open
  clarification directed at them, grouped by topic, as a meeting agenda — **L**
- Cross-project visibility rule: titles visible everywhere, full context only
  within the owning project subject to membership (RLS-enforced, not just
  UI-filtered) — **M**

**Depends on:** EPIC 6, EPIC 7, EPIC 11 (review queue), EPIC 1 (membership
scoping). Functionally this is a set of cross-project *views* over data that
must already exist — build last among the case types, but its query patterns
should be sketched early so EPIC 6/7/11 tables are shaped to support it
cheaply (e.g. consistent owner/status columns).

---

## EPIC 14 — Agile Studio Integration — 🟡 built, unverified against a live instance (Phase 5, extended Dec 2026)

**Why:** The requirements assume this is a same-platform object reference; in
the standalone build it's a real external integration.
**Traces to:** §6 Outbound, §8 rule 6–7.

- ✅ Stub client: same interface the real REST client implements, mocked
  responses (`src/lib/agileStudio/client.ts`) — built during Phase 5 rather
  than waiting for Phase 6, so EPIC 8/11 Publish steps weren't blocked
  (resolved decision, `EXECUTION_PLAN.md` §3.E). EPIC 8 and EPIC 11 publish
  actions both call it and store the returned reference on
  `agile_studio_ref`, verified against the live database. Still the
  default — `getAgileStudioClient()` only switches to the real client once
  `AGILE_STUDIO_BASE_URL` is set, which it isn't anywhere yet.
- 🟡 Real REST client, scaffolded but **genuinely unverified** — no Pega
  Infinity + Agile Studio instance exists to test it against, and none of
  the git history in this repo has the pre-pivot `src/lib/pega/*` OAuth2
  code this note used to say could be "resurrected" from (searched; it's
  not there). Built from scratch instead, in two parts with very different
  confidence levels:
  - `src/lib/agileStudio/oauth.ts`: RFC 6749 §4.4 client-credentials grant
    with HTTP Basic client auth (§2.3.1) — the standard pattern any
    correctly configured Pega OAuth2 Client Registration speaks, regardless
    of org. Token caching with expiry, unit-tested with a mocked `fetch`
    (`oauth.test.ts`) — this part is solid.
  - `src/lib/agileStudio/restClient.ts`: create/update epic, create/update
    story against `POST`/`PATCH /api/v1/cases` — matches Pega Platform's
    documented case-management REST API shape, a reasonable starting point,
    not a blind guess. The case type names and field names inside each
    request body (`AgileStudio-Work-Epic`, `Title`, `SourceEpicId`, …) are
    genuinely org-specific guesses with no way to verify them without a
    real instance — left env-configurable (`AGILE_STUDIO_EPIC_CASE_TYPE`
    etc.) specifically so correcting them is a config change, not a code
    change. Unit-tested for request shape only (`restClient.test.ts`) —
    that confirms the client sends what it's supposed to, not that a real
    instance accepts it.
  - Ownership boundary (§8 rule 6) already enforced in the request bodies
    themselves: `updateEpic`/`updateStory`'s payloads have no
    sprint/status/points fields to accidentally include.
- ✅ Read status back (sprint, story points, status) for display —
  `fetchWorkItem()` on the client, `GET /api/v1/cases/<id>`, surfaced on the
  epic and story pages with a per-item refresh and a project-wide one that
  queues `sync_agile_studio`. A ref the remote no longer has returns null
  rather than throwing: a case deleted in Agile Studio is ordinary remote
  state, not a reason to fail a page load.
- ✅ Ownership boundary for read-back (§8 rule 7) — enforced by schema, not
  by convention. See below; this is the part worth reading.
- ✅ Backlog import (used by EPIC 1 Seed stage) — reads a Pega **data page**
  (`GET /api/v1/data/<id>` → `pxResults`), because Pega exposes list
  retrieval through data pages, not a general case-query endpoint. Dedupes
  on ref, so it is safe to re-run.
- 🟡 **Verification against a live instance — still open, and still the only
  real gap.** Every item above is unit-tested against mocked responses,
  which proves the client sends and parses what it intends to, not that an
  instance accepts it. A Pega instance *does* exist and is configured for
  this workspace's Pega MCP plugin (`novitates01.pegalabs.io`), but reaching
  it needs an interactive OAuth flow, so none of the org-specific names have
  been confirmed yet.

**What the ownership boundary actually does (§8 rules 6–7).** The obvious
implementation of read-back is extra columns on `user_story` and `epic`. That
satisfies rule 6 but leaves rule 7 — the platform owns description,
acceptance criteria and business context — resting on every future author
remembering which columns a sync may touch. One careless `update()` in a sync
path and a BA's authored text is gone, with no error and no way to notice.

So remote state lives in its own table, `agile_studio_snapshot` (migration
0028). A sync writes there and nowhere else, which makes overwriting a
platform-owned column not a discipline problem but a different table the sync
has no reason to open. Three things hold it in place:

- The table has **no insert/update/delete policy at all** — only the
  service-role sync path can write it. Not even a Lead can type a sprint
  number into a field Agile Studio owns, so anything shown as remote state
  genuinely came from the remote.
- `supabase/tests/security.test.sql` asserts the table holds **no**
  platform-owned column, so someone later "just adding description for
  convenience" fails the build.
- `toSnapshotRow()` is pure and its test asserts the exact set of keys it
  emits, so widening the row shape fails too.

Also note **which status is which**: `user_story.status` is our workflow state
(Draft → Approved → Published), governed by our check constraint and
transition triggers. `remote_status` is Agile Studio's, free-form because it
is their vocabulary. Conflating them would have let a remote value either fail
our constraint or, worse, pass it and move a story through our workflow from
outside.

**A latent bug this surfaced.** Import creates rows that already exist in
Agile Studio, and `publishEpic`/`publishStory` did not check for an existing
`agile_studio_ref` — so publishing an imported story would have created a
second remote case for the same work, with our row pointing at only one of
them. Both now refuse when a ref is already set. Updating an existing case is
EPIC 12's Propagate stage, which is a separate, approval-gated action.
Imported rows land in `Draft`, never `Published`: Published is our claim that
a story passed our guardrail and trace-link gate (§8 rule 5), which an
imported row has not.

**Depends on:** EPIC 0. Pointing `getAgileStudioClient()` at a real instance
is a one-line env var (`AGILE_STUDIO_BASE_URL`). What remains after that is
confirming the org-specific names — epic/story case types, the backlog data
page and its project parameter, and the status/sprint/points/title field
names — all of which are env-configurable precisely so this is a
configuration exercise rather than a code change.

---

## EPIC 15 — Email Distribution Service — ✅ implemented (Phase 1)
**Traces to:** §6 Outbound (Email distribution).

- Transactional email provider integration — **Resend** (resolved decision,
  `EXECUTION_PLAN.md` §3.F) — **S**
- Templates: minutes of meeting, clarification request, change notification — **M**
- Recipient tracking for minutes: `minutes_recipient` rows are written at
  distribution time (who was sent what), each with its own unguessable
  `ack_token` (migration `0018`). Each recipient's email carries a link to
  `/minutes/[token]` — a public, unauthenticated page (no Supabase session;
  reads/writes go through the service-role client, scoped by the token
  alone) where they can acknowledge (sets `acknowledged_at`) or dispute
  (reuses the EPIC 5 dispute logic) without an app account. Auto-promotion
  to `Confirmed` still runs purely on the `mom_ack_window_hours` timer —
  acknowledgement is tracked and visible, not a gate on promotion; a real
  dispute still is, via the shared revert logic, same as the authenticated
  path.

**Depends on:** EPIC 0.

---

## EPIC 16 — Audit, Traceability, Concurrency & Accessibility — ✅ implemented (Phase 9, see note)
**Why:** These are not a late-stage pass — the requirements state every
confirmation/approval/publication/model change is audited, every generated
statement keeps its source reference, and concurrent edits are surfaced, not
discarded. Treated as an acceptance gate applied to every other epic, tracked
here so it isn't silently dropped under schedule pressure.
**Traces to:** §7 (all five NFRs).

- Audit event coverage checklist per case type (confirm every mutating action
  writes `audit_event`) — **M**, ongoing verification
- Traceability checklist: every generated candidate/minutes/story/suggestion
  retains `source_utterance_id` end to end — **M**, ongoing verification
- Optimistic concurrency: use existing `version_no` columns on `decision`,
  `knowledge_node`, `user_story`; surface a conflict UI instead of
  last-write-wins — **L**
- Accessibility: WCAG 2.1 AA pass on authoring/review screens specifically
  (not the whole app) — **M**, needs a dedicated audit pass near the end of
  each epic that ships a new screen, not one at the very end
- Workspace view load-time budget (3s, §7 Performance) — covered by sane
  indexing + pagination, validated per-epic

**Depends on:** nothing new — this is a lens applied across every epic above,
with its own line items so it's plannable and demonstrable rather than vague.

**Phase 9 verification pass — what was actually found and done:**

- Audit checklist ran against every `actions.ts` across every case type.
  Found and fixed three real gaps: `acceptCandidate`/`rejectCandidate`/
  `revertCandidate` (confirm-actions.ts) had zero audit coverage despite
  `acceptCandidate` being the literal confirmation event §7 requires;
  `reviewEpic` and `reviewStory` recorded the Approve/ReturnForRework
  decision in the `review` table but never wrote an `audit_event` for it.
  All five now log. Routine non-confirming status flips (start/complete an
  action item, mark a clarification asked, etc.) are deliberately left
  unaudited, matching the existing pattern elsewhere.
- Traceability checklist: verified `source_utterance_id` propagates
  end-to-end through `commitToCharter` (Decision/ActionItem/Clarification
  all carry it) and through `extractCandidates`'s candidate inserts. No
  gap found.
- Optimistic concurrency: implemented and verified against the real
  database (not just typechecked) on `updateKnowledgeNode` and
  `updateStoryDetail` — the two actions where a BA edits free-text content
  that another BA could be editing concurrently. `decision` has no
  equivalent direct-edit action yet (decisions are append-only via
  supersession, not edited in place), so there's nothing to retrofit there.
- Accessibility: added `role="alert"` / `role="status" aria-live="polite"`
  to every dynamic result/error panel (StoryChecker, StoryCheckPanel,
  AnalysisPanel, BrainstormPanel) so screen readers announce outcomes
  without a page reload.
  **Automated WCAG 2.1 A/AA scan, done later** (`tests/e2e/accessibility.spec.ts`):
  this environment has no screen reader to drive a manual AT walkthrough,
  but it does have a real Chromium via Playwright, which is enough to run
  axe-core (the same engine behind Lighthouse/Deque's own tooling)
  against every major authenticated page (seeded with one of nearly every
  entity type, so empty-state markup doesn't hide real structural issues)
  plus the public sign-in/forgot-password/reset-password/minutes-ack
  pages. Found and fixed 7 real violations on the first run: an empty-state
  `<div>` as a direct, non-`<li>` child of a `<ul>` (delivery partners); four
  unlabeled form controls — a date input, a title input, and three
  `<select>`s across clarifications/epics (and the same pattern proactively
  fixed on the story detail page's status-gated link forms, which the seed
  data's Draft-status story didn't happen to trigger); and one color-contrast
  miss (4.46:1 vs 4.5:1 required) on a red text button sitting directly on
  `--background` instead of inside a `<Card>` (`--surface`) like every other
  red text button in the app — darkened to `red-700` for that one case.
  Zero violations on re-scan. **What this genuinely doesn't cover**: real
  screen reader behavior (NVDA/JAWS/VoiceOver announcement quality — ARIA
  correctness is necessary but not sufficient for that), true keyboard-only
  walkthroughs by a human, and cognitive/plain-language review — axe-core
  catches what's mechanically detectable, not the full WCAG 2.1 AA
  standard. That gap is real and is for a human with actual AT to close,
  not something to claim done here.
- Workspace load-time budget: existing indexes (`idx_action_item_owner_status`,
  `idx_clarification_chasing_status`, etc.) already cover the per-user
  filters the workspace queries use; RLS narrows every query to the
  caller's own member projects before those filters even apply, so no new
  index was needed at this scale.

---

## EPIC 17 — Retention & Purge — ✅ implemented (Phase 9)
**Traces to:** §7 Security.

- Scheduled purge job: `interaction`/`utterance` rows past `purge_after` are
  anonymised — content columns redacted, structural rows retained (resolved
  decision, `EXECUTION_PLAN.md` §3.G) — **M**
- Manual purge-on-request flow, same anonymise semantics — **S**
- Anonymise rather than delete specifically so trace links and audit history
  referencing a purged interaction never dangle — **M**

**Depends on:** EPIC 3, EPIC 0 (scheduler).

`src/jobs/handlers/retentionPurge.ts` implements both halves against the
`purge_after`/`is_purged` columns already on `interaction` from Phase 0:
`handleRetentionPurge` (the scheduled sweep, wired into the daily cron
alongside the other sweeps) and `purgeInteraction` (the shared redaction
logic, also called directly by the manual "Purge now" action, Lead-BA-gated,
on the interaction detail page). Verified against the real database that
the due-query correctly includes/excludes rows by `purge_after`/`is_purged`
and that redaction leaves the structural row and FK-referencing rows intact.

---

## EPIC 18 — Delivery Partners — ✅ implemented

**Why:** Requested standalone of the original requirements/BA domain — tracks
real-world delivery/logistics vendors per project, not project-delivery
("Delivery Team Member" the role, or "delivery" of stories/epics) which
already exist elsewhere in the app under different names.

- `delivery_partner`: per-project vendor master data with a `priority_order`
  the app renumbers on reorder (migration `0016`) — configured, reordered
  (up/down), and deactivated/deleted from the new "Delivery partners" tab
  (`projects/[id]/delivery`).
- `delivery`: one delivery per recipient; on creation it's auto-assigned to
  the first active partner in priority order. Lifecycle: Pending → Assigned
  → InTransit → Delivered, with Failed as the terminal state when every
  active partner has been tried.
- `delivery_attempt`: full per-partner history for one delivery, since
  fallback can cycle through several partners — this is what per-partner
  analytics aggregate over (a partner's record must reflect every attempt
  it actually handled, not just deliveries that ended with it).
- Fallback routing: "Partner declined / failed" on the delivery's current
  attempt advances to the next active partner by `priority_order`, or marks
  the delivery Failed if none remain. Shared between that manual action and
  the automatic path below via `src/lib/delivery/assignNextPartner.ts`, so
  both land on identical state.
- Automatic SLA-timeout fallback (migration `0017`): `delivery_partner.sla_hours`
  is per-partner (one vendor might promise 2-hour pickup, another next-day),
  null means manual-only. `sweep_delivery_timeout`
  (`src/jobs/handlers/sweepDeliveryTimeout.ts`), wired into the same daily
  cron as the other sweeps, declines any attempt whose partner has an
  `sla_hours` set and `assigned_at + sla_hours` has passed, then falls back
  through `assignNextPartner` — same outcome as a human clicking decline,
  logged as an `Escalated` audit event. No extra idempotency flag needed:
  falling back changes `assigned_at` to the new attempt's timestamp, so the
  same delivery won't match the sweep's own query again until that new
  attempt's own SLA elapses.
- Per-partner analytics on the same page: volume handled (attempt count),
  success rate (Delivered ÷ (Delivered + Declined) among resolved
  attempts), average turnaround (resolved_at − assigned_at on Delivered
  attempts), and delivered spend (sum of `delivery.cost` for deliveries
  this partner completed) — computed in-page from `delivery_attempt`/
  `delivery` rows, same small-scale-aggregation-in-JS style as `coverage_score`
  elsewhere rather than a materialized view.
- RLS: same project-membership floor as every other table (`delivery_partner`,
  `delivery` directly; `delivery_attempt` one join away via `delivery_id`,
  same pattern as `utterance`/`acceptance_criterion`).

---

## EPIC 19 — Project Chat (RAG) & Sidebar Navigation — ✅ implemented

**Why:** Requested directly — a ChatGPT-style conversational interface as the
project's main screen, answerable from everything in the project (not just
the 4 types EPIC 10 originally embedded), with every tab reachable from a
persistent left sidebar instead of the old hub-page card grid.

- **Sidebar restructure**: new `projects/[id]/layout.tsx` renders a
  persistent left `<nav>` (`ProjectSidebarNav.tsx`, active-tab highlighting
  via `usePathname()`) across every project tab. The old hub page
  (`projects/[id]/page.tsx`) is now the Chat page itself; its Members
  section and Embedding-model config became their own routes,
  `projects/[id]/members` and `projects/[id]/settings`.
- **Retrieval widened** (migration `0023`, see EPIC 10 above): Epic,
  ActionItem, Clarification, ChangeRequest, Guardrail, and the new Document
  type all gained an `embedding` column and a `search_project_embeddings`
  union arm. `enqueueEmbedding` calls added at every create/update write
  point for the 5 newly-embeddable domain types (`epics/actions.ts`,
  `changes/actions.ts`, `guardrails/actions.ts`, `clarifications/actions.ts`,
  and the Meeting Ingestion commit path in `minutes-actions.ts` — the latter
  two previously had no embedding call at all for ActionItem/Clarification).
- **Document upload** (migration `0022`): a private Supabase Storage bucket
  (`project-documents`, path convention `{project_id}/{document_id}/
  {file_name}`, RLS checking the first path segment against
  `project_member`) plus a `project_document` table. `.txt`/`.md` read
  directly; `.pdf` via `pdf-parse` (v2's `PDFParse` class API, not the old
  v1 function-style API); `.docx` via `mammoth` — `src/lib/documents/
  extractText.ts`. Extraction runs synchronously in the upload action
  (`documents-actions.ts`) so a bad file fails loudly immediately rather
  than silently in the background job queue; embedding itself still goes
  through the async `embed_object` job like everything else.
- **Chat**: one shared conversation per project (not private per user) —
  `project_chat_message` (migration `0022`), insert/select-only like
  `audit_event`. `src/app/api/projects/[id]/chat/route.ts` (a Route
  Handler, not a Server Action — Next.js only supports returning an
  arbitrary streaming `Response` from the former) retrieves via the same
  `searchProject` every tab uses, builds a RAG system prompt
  (`src/lib/ai/projectChat.ts`), resolves the asking user's own BYOK model
  (`resolveUserLanguageModel`, EPIC 4's helper — no new provider plumbing),
  and streams the answer back via the `ai` SDK's `streamText` +
  `toUIMessageStream`/`createUIMessageStreamResponse` (the client posts the
  full running conversation each turn — see `ChatPanel.tsx` — so the route
  never re-reads history from the database itself, only the initial
  page load does, via `dbRowsToUIMessages`). Client side: `@ai-sdk/react`'s
  `useChat` (a separate package from `ai` in this installed version — not
  previously a dependency).
- Real LLM-generation round trips aren't covered by automated tests, same
  as every other BYOK AI feature (extraction, guardrails, change analysis)
  — verify manually. `tests/e2e/project-chat.spec.ts` covers sidebar
  navigation, document upload (success and unsupported-type paths), and
  the chat route's auth/membership guards (401/403), all of which don't
  require a real model call.

**Depends on:** EPIC 4 (BYOK model resolution), EPIC 10 (retrieval).

**Session follow-up (same day)** — three real chat bugs found and fixed via live
testing against a production project, plus one new feature:

- `cn()` (`src/lib/cn.ts`) was a plain string-joiner with no Tailwind conflict
  resolution — overriding `Card`'s default `bg-surface` (e.g. the chat user
  bubble's `bg-indigo-600 text-white`) left both classes in the DOM, and
  whichever one Tailwind happened to generate later in the stylesheet silently
  won. Produced literally invisible (white-on-white) message text, including a
  giant blank card with only a color emoji visible (emoji glyphs ignore CSS
  `color`). Fixed by routing `cn()` through `tailwind-merge`, which also fixed
  two previously-unnoticed instances of the same bug shape elsewhere
  (`bg-amber-50`/`bg-indigo-50` overrides on other pages).
- The chat route's `streamText()` call was the only one in the codebase with
  no `maxOutputTokens` cap (every other AI call caps 2048–4096) — defaulted to
  the model's own max (65536 via OpenRouter), exceeding what a low-credit BYOK
  key could afford and failing the whole turn with a provider credit error.
  Capped at 4096.
- `src/app/api/projects/[id]/chat/route.ts` previously let `onError` default
  to the AI SDK's generic `"An error occurred."` and had no try/catch around
  pre-stream calls (retrieval, BYOK model resolution) — real, specific,
  user-actionable errors from both (including the credit-limit error above)
  were being silently discarded. Now caught and surfaced verbatim.
- Chat UX: auto-scroll now only follows new content while the user is already
  at the bottom (no longer yanks the view during a long reply if they've
  scrolled up to read), with a floating "New answer ↓" pill when a reply
  finishes while scrolled away (`ChatPanel.tsx`).
- **New: Chat → Interaction bridge.** Any user chat message over ~300
  characters gets a "save as a meeting interaction" action. It runs a new
  LLM-based cleaner (`src/lib/ai/transcriptCleaner.ts`) to strip UI chrome out
  of a raw paste (nav labels, "Has context menu", reaction-count summaries,
  quoted-reply duplication — the kind of noise a raw Teams chat export
  carries, which `parseUtterances` was never built to handle), creates a real
  `interaction` row from the cleaned result, and auto-triggers extraction
  (`src/app/(dashboard)/projects/[id]/interaction-from-chat-actions.ts`) —
  landing the user on the same human-reviewed confirm/generate-minutes flow
  every other interaction goes through, so nothing reaches official records
  (including Minutes of meetings) unreviewed.

---

## EPIC 20 — Flow Diagrams — ✅ implemented

**Why:** Requested directly — a freeform diagramming canvas per project (a
"magnet board": shapes on a snap-to-grid dotted canvas, connected by styled
lines), usable both as a blank whiteboard and as a starting point generated
from existing project data.

- New `flow_diagram` table (migration `0025`): `project_id`, `title`, a
  single `content jsonb` blob holding React Flow's own `{nodes, edges}`
  shape rather than normalized node/edge tables (nothing needs to query an
  individual shape/connector outside of loading the whole diagram at once),
  `created_by`, timestamps. RLS: same project-membership floor as every
  other project-scoped table.
- New sidebar tab, `projects/[id]/flow` — list of saved diagrams, "+ New
  diagram" with two entry points: a blank canvas, or "Seed from project
  data" (`createSeededDiagram`, `flow/actions.ts`) — one rectangle node per
  Epic, plus one circle (Decision) or square (Knowledge node) per object
  it's `trace_link`-connected to, laid out as a simple two-column grid with
  an edge per trace_link labeled by its `link_type`. Not a generic
  graph-layout engine — just enough structure to give the user a real
  starting point they then rearrange and extend freely.
- Editor (`flow/[diagramId]/`, built on `@xyflow/react`/React Flow):
  - `ShapeNode.tsx` — one custom node type covering all four requested
    shapes (circle/square/rectangle/triangle via CSS, triangle via
    `clip-path`), each with an inline editable `<textarea>` label
    (`useReactFlow().updateNodeData`) and a `Handle` on every side, all
    typed `source` with the canvas's `connectionMode="loose"` so any side
    can both start and receive a connection.
  - Edges stay the library's default (bezier) type — no custom edge
    renderer — with `data.lineStyle`/`startArrow`/`endArrow` driving
    `style.strokeDasharray` and `markerStart`/`markerEnd` (`MarkerType.
    ArrowClosed`) computed fresh on every change via a small pure
    `edgeVisualProps` helper, so the saved `data` always stays the single
    source of truth. Selecting an edge surfaces a floating toolbar
    (solid/dashed/dotted, start/end arrow toggles, delete) covering every
    line style requested (dotted, hyphen/dashed, arrow, double arrow).
  - "Magnet board" look: `<Background variant={BackgroundVariant.Dots}>`
    plus `snapToGrid`/`snapGrid={[16, 16]}`.
  - Explicit Save (not autosave, matching this app's existing pattern of
    explicit save actions elsewhere) persists `{title, content}` back to
    `flow_diagram` via `saveDiagram`.
- No design-system reference was available to match pixel-for-pixel (none
  was provided) — built to this app's own existing visual language instead
  (`Card`/surface/indigo-accent tokens, light/dark theme).
- `tests/e2e/flow-diagrams.spec.ts` covers create → add a shape → edit its
  label → save → reload → confirm persistence → delete, against a real
  browser and a real database. Deliberately doesn't drive a pointer-drag
  connection between two shapes — that interaction is React Flow's own
  well-tested code, not this app's, and reliably driving a drag onto a
  specific SVG handle under Playwright is disproportionately fragile for
  what it would verify.

**Depends on:** EPIC 1 (membership/RLS), EPIC 8 (epics + trace_link seeding
source).

---

## Security hardening — ✅ implemented (Nov 2026)

From the full-codebase security review. Every item has a regression test.

- **Stored XSS in minutes**: `body_html` is sanitised with an allowlist on
  write and on every render (app page, public `/minutes/[token]`, email) —
  `src/lib/html/sanitizeMinutes.ts`.
- **Open redirect / `javascript:` on `/auth/confirm`**: `?next=` accepts only
  same-origin paths — `src/lib/safeRedirect.ts`.
- **Database-enforced roles** (`supabase/migrations/0026_security_hardening.sql`):
  - job-queue RPCs are callable only by `service_role` (anyone with the anon
    key could read and cancel jobs);
  - DeliveryMember is read-only, except updating action items they own;
  - glossary and guardrail rules, conflict resolution and project settings
    are Lead/Administrator only;
  - triggers enforce story, epic, minutes and decision transitions (no
    self-review unless Lead, no review outside InReview, Lead-only publish
    with a Confirmed decision, no direct Provisional → Confirmed, Lead-only
    supersede, minutes editable only in Draft/InReview, disputes only inside
    the acknowledgement window);
  - a project always keeps at least one Lead/Administrator;
  - `app_user` is visible only to yourself and people you share a project with.
- **Minutes acknowledgement links**: tokens are stored as SHA-256 hashes, expire
  after 30 days, and disputes are refused after the window
  (`minutes_document.ack_window_ends_at`); a dispute only reopens candidates
  whose decision was actually reverted.
- **Emailed links** use `APP_BASE_URL`, never request headers; minutes can only
  be sent to project members and stakeholders (max 50), and only once.
- **Server actions** check role through `requireProjectAccess`
  (`src/lib/projects/access.ts`), and the story, minutes, speaker-mapping and
  diagram writes are scoped to the URL's project.
- **Uploads**: auth before parsing, 10 MB cap, extension + magic-byte check,
  safe storage names, 30 s parse timeout, extracted-text cap.
- **Chat**: request schema (text and inline images only, no remote URLs, size
  caps, no client-supplied system messages), history read from the database,
  10 turns/minute per user, retrieved context fenced as untrusted data.
- **Other**: saved diagrams validated against a schema; constant-time cron
  secret check; retention purge also clears utterance embeddings and
  unreviewed candidate text; security headers (CSP, frame-ancestors, HSTS,
  no-referrer and no-store on `/minutes/*`); `next` 16.4.5, `zod` 4.6.7,
  `undici` 7.30.1 (production `npm audit` clean); CI runs the audit and the
  database tests.
- **Database tests**: `supabase/tests/run.sh` applies every migration to a
  plain Postgres 16 + pgvector and runs 73 role/exploit checks
  (`security.test.sql`); 23 of the original checks fail without 0026. The
  last 18 cover EPIC 1's membership and invitation rules added in 0027,
  including that an unconfirmed sign-up cannot claim an invitation.

**Still open** (not in this pass): login CSRF through attacker-supplied auth
tokens on `/auth/confirm` (needs a "continue as …" confirmation step);
disabling open sign-up (a Supabase Auth setting, not app code); per-finding
guardrail dismissal; and the remaining items in the hardening prompt
(job-lock recovery, transactional distribution, more frequent cron).
