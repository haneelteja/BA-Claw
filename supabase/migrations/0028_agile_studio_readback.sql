-- EPIC 14: read status back from Agile Studio (§6 Outbound), with §8 rule 7's
-- ownership boundary enforced by where the data lands, not by convention.
--
-- Rule 6 gives Agile Studio ownership of status, sprint and story points.
-- Rule 7 gives the platform ownership of description, acceptance criteria and
-- business context. The obvious implementation -- extra columns on user_story
-- and epic -- satisfies rule 6 but leaves rule 7 resting on every future
-- author remembering which columns a sync may touch. One careless
-- `update(...)` in a sync path and a BA's authored description is gone, with
-- no error and no way to tell it happened.
--
-- So remote state lives in its own table. A sync writes here and nowhere else,
-- which makes overwriting a platform-owned column not a discipline problem but
-- a different table it has no reason to open. `supabase/tests/security.test.sql`
-- asserts this table holds no platform-owned column, so the guarantee survives
-- someone later "just adding description for convenience".
--
-- Note which status is which: user_story.status is OUR workflow state (Draft,
-- InReview, Approved, Published...), governed by our own check constraint and
-- transition triggers. remote_status below is Agile Studio's, free-form
-- because it is their vocabulary, not ours. Conflating the two would have let
-- a remote value fail our check constraint, or worse, pass it and silently
-- move a story through our workflow from outside.

create table agile_studio_snapshot (
    snapshot_id      uuid         not null default gen_random_uuid(),
    project_id       uuid         not null,
    object_type      varchar(20)  not null check (object_type in ('Epic', 'UserStory')),
    object_id        uuid         not null,
    -- The ref this snapshot was fetched with. Kept alongside the status so a
    -- re-published object (new ref) cannot show its predecessor's sprint.
    agile_studio_ref varchar(100) not null,
    remote_status    varchar(100),
    remote_sprint    varchar(200),
    remote_points    numeric(8,2),
    -- Null remote_* with a recent fetched_at is meaningful: the case resolved
    -- but the fields were empty. A missing row means never synced. The UI
    -- tells those apart, so "no sprint yet" never reads as "sync is broken".
    fetched_at       timestamptz  not null default now(),
    primary key (snapshot_id),
    unique (object_type, object_id),
    foreign key (project_id) references project(project_id) on delete cascade
);

create index idx_agile_studio_snapshot_project on agile_studio_snapshot(project_id);

alter table agile_studio_snapshot enable row level security;

-- Read-only to members, and to everyone else nothing. There is deliberately
-- no insert/update/delete policy: remote status may only be written by the
-- service-role sync path, which bypasses RLS. A BA cannot type a sprint
-- number into a field Agile Studio owns, so anything displayed as remote
-- state genuinely came from the remote.
create policy agile_studio_snapshot_select_member on agile_studio_snapshot
  for select using (is_project_member(project_id));
