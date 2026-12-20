------------------------------------------------------------------------
-- EPIC 1 — membership management and the Project Setup lifecycle
--
-- Two gaps closed here, both recorded in docs/BACKLOG.md EPIC 1:
--
-- 1. Membership was read-only. The blocker was never the project_member
--    policies -- 0004's project_member_write_lead already lets a Lead BA
--    write them. It was app_user visibility: 0026 narrowed SELECT on
--    app_user to yourself-or-a-coworker, so a Lead cannot look up the
--    person they are trying to add, because that person is not a coworker
--    yet. Adding therefore goes through invite_project_member(), which
--    does the lookup with its own privileges after checking the caller.
--
-- 2. Projects jumped straight to Active. Requirements §3.1 runs a project
--    through Initiate -> Seed -> Configure -> Activate and only lists it in
--    the workspace once a Lead has activated it. create_project() now
--    returns a project in 'Setup' (already legal under 0002's check
--    constraint). Projects that already exist keep the status they have.
------------------------------------------------------------------------

------------------------------------------------------------------------
-- 1. Invitations
------------------------------------------------------------------------

-- An invitation is a membership promised to an email address that has no
-- account yet. It is claimed when that address is CONFIRMED, not when the
-- account row appears -- see the trigger below for why that distinction
-- is a security boundary rather than a detail.
create table project_invitation (
    invitation_id    uuid         not null default gen_random_uuid(),
    project_id       uuid         not null,
    email            varchar(200) not null,
    role_name        varchar(40)  not null check (role_name in ('BusinessAnalyst', 'LeadBA', 'DeliveryMember', 'Administrator')),
    invited_by       uuid,
    status           varchar(20)  not null default 'Pending' check (status in ('Pending', 'Accepted', 'Revoked')),
    created_at       timestamptz  not null default now(),
    expires_at       timestamptz  not null default now() + interval '30 days',
    accepted_at      timestamptz,
    accepted_user_id uuid,
    primary key (invitation_id),
    foreign key (project_id)       references project(project_id) on delete cascade,
    foreign key (invited_by)       references app_user(user_id),
    foreign key (accepted_user_id) references app_user(user_id)
);

-- One live invitation per address per project; revoked and accepted rows
-- stay as history and do not block re-inviting.
create unique index project_invitation_one_pending
  on project_invitation (project_id, lower(email))
  where status = 'Pending';

-- The redemption path looks invitations up by address alone.
create index project_invitation_email_pending
  on project_invitation (lower(email))
  where status = 'Pending';

alter table project_invitation enable row level security;

-- Membership is a privileged action (§2 Personas), so invitations are
-- Lead/Administrator-only to read as well as write: the list doubles as a
-- record of who tried to grant access to whom.
create policy project_invitation_lead on project_invitation
  for all using (is_project_lead(project_id))
  with check (is_project_lead(project_id));

------------------------------------------------------------------------
-- 2. Adding a member
------------------------------------------------------------------------

-- Returns 'added' when the address already had an account and is now a
-- member, or 'invited' when an invitation was recorded for them to claim.
-- SECURITY DEFINER for one specific reason: the app_user lookup below
-- cannot be done by the caller under 0026's self-or-coworker policy. Every
-- other check is made explicitly before that privilege is used.
create function invite_project_member(
  p_project_id uuid,
  p_email      text,
  p_role       text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email    text := lower(trim(p_email));
  v_user_id  uuid;
begin
  if not is_project_lead(p_project_id) then
    raise exception 'Only a Lead Business Analyst or Administrator can manage membership.'
      using errcode = '42501';
  end if;

  if p_role not in ('BusinessAnalyst', 'LeadBA', 'DeliveryMember', 'Administrator') then
    raise exception 'Unknown project role: %', p_role using errcode = '22023';
  end if;

  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;

  select user_id into v_user_id from app_user where lower(email) = v_email;

  if v_user_id is not null then
    if exists (select 1 from project_member where project_id = p_project_id and user_id = v_user_id) then
      raise exception 'That person is already a member of this project.' using errcode = '23505';
    end if;

    insert into project_member (project_id, user_id, role_name)
    values (p_project_id, v_user_id, p_role);

    -- Someone can be invited and then join by another route before the
    -- invitation is claimed; close it out rather than leave it pending.
    update project_invitation
       set status = 'Accepted', accepted_at = now(), accepted_user_id = v_user_id
     where project_id = p_project_id and lower(email) = v_email and status = 'Pending';

    return 'added';
  end if;

  if exists (
    select 1 from project_invitation
     where project_id = p_project_id and lower(email) = v_email
       and status = 'Pending' and expires_at > now()
  ) then
    raise exception 'That address has already been invited to this project.' using errcode = '23505';
  end if;

  -- Replace an expired invitation rather than tripping the unique index.
  update project_invitation
     set status = 'Revoked'
   where project_id = p_project_id and lower(email) = v_email and status = 'Pending';

  insert into project_invitation (project_id, email, role_name, invited_by)
  values (p_project_id, v_email, p_role, auth.uid());

  return 'invited';
end;
$$;

revoke execute on function invite_project_member(uuid, text, text) from public, anon;
grant execute on function invite_project_member(uuid, text, text) to authenticated, service_role;

------------------------------------------------------------------------
-- 3. Claiming an invitation
------------------------------------------------------------------------

-- Deliberately NOT hung off on_auth_user_created. That trigger fires when
-- the auth.users row is inserted, which is before the address has been
-- proven to belong to whoever signed up: anyone could register as
-- someone@theirclient.com and collect that person's project access. An
-- address is only trustworthy once email_confirmed_at is set, so that is
-- what this watches -- on INSERT for instances where confirmation is not
-- required (Supabase stamps it immediately), and on UPDATE for the normal
-- confirm-by-email flow.
--
-- The name matters: triggers on one table fire in name order, and this one
-- must run after on_auth_user_created, which creates the app_user row that
-- project_member references.
create function redeem_project_invitations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;
  if new.email is null then
    return new;
  end if;

  insert into project_member (project_id, user_id, role_name)
  select i.project_id, new.id, i.role_name
    from project_invitation i
   where lower(i.email) = lower(new.email)
     and i.status = 'Pending'
     and i.expires_at > now()
  on conflict (project_id, user_id) do nothing;

  update project_invitation
     set status = 'Accepted', accepted_at = now(), accepted_user_id = new.id
   where lower(email) = lower(new.email)
     and status = 'Pending'
     and expires_at > now();

  return new;
end;
$$;

create trigger on_auth_user_redeem_invitations
  after insert or update of email_confirmed_at on auth.users
  for each row execute function redeem_project_invitations();

------------------------------------------------------------------------
-- 4. New projects start in Setup
------------------------------------------------------------------------

create or replace function create_project(
  p_project_name varchar(200),
  p_client_name  varchar(200),
  p_description  varchar(2000),
  p_start_date   date
)
returns project
language plpgsql
security definer
set search_path = public
as $$
declare
  new_project project;
begin
  insert into project (project_name, client_name, description, start_date, status, lead_ba_id)
  values (p_project_name, p_client_name, p_description, p_start_date, 'Setup', auth.uid())
  returning * into new_project;

  insert into project_member (project_id, user_id, role_name)
  values (new_project.project_id, auth.uid(), 'LeadBA');

  return new_project;
end;
$$;
