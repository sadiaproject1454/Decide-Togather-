-- ============================================================================
-- Phase 6.5 Stage 1 (Draft): Voting Security & Database Hardening
-- NOTE: Stage 1 draft migration. Introduces one-person-one-vote, Secret Ballot
-- RLS, historical count preservation, Option A account-deletion preservation,
-- and public.cast_decision_vote(bigint), while temporarily preserving
-- public.increment_option_vote(bigint) as a SECURITY INVOKER compatibility
-- wrapper delegating to cast_decision_vote(bigint).
-- Deploy Stage 2 (20261209000002_retire_legacy_vote_rpc.sql) only after the
-- updated application is live and verified.
--
-- Features & Security Guarantees:
--   1. One-person-one-vote per decision via public.decision_votes +
--      UNIQUE (decision_id, user_id), with switchable option while open/voting.
--   2. Secret Ballot RLS: authenticated users can SELECT only their own
--      decision_votes row in workspaces where they are members.
--   3. Preserves historical aggregate counts via decision_options.legacy_votes
--      so total votes = legacy_votes + count(active decision_votes).
--   4. Composite FKs enforce strict alignment across workspace, decision, option.
--   5. Locks decision_options.votes & legacy_votes against direct client edits
--      (privilege grants + trigger verification of role + mathematical count).
--   6. Account Deletion Policy (Option A): folds a deleted user's active
--      decision_votes into decision_options.legacy_votes for surviving
--      decisions/options (workspaces owned or decisions created by the deleted
--      user still cascade-delete via owner_id/created_by foreign keys).
--   7. Enforces Workspace Owner/Admin-only closing & reopening in PostgreSQL.
--   8. Stage 1 bridge keeps increment_option_vote(bigint) delegating securely
--      to cast_decision_vote(bigint) until Stage 2 retirement.
-- ============================================================================

-- 1. Preserve Historical Aggregate Counts Before Locking Down Vote Counters
--    Idempotent guard ensures legacy_votes is snapshotted from existing votes
--    exactly once without fabricating voter rows or losing historical totals.
do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'decision_options'
      and column_name = 'legacy_votes'
  ) then
    if exists (
      select 1
      from public.decision_options
      where votes is null or votes < 0
    ) then
      raise exception 'Cannot initialize legacy_votes: found null or negative decision_options.votes values.'
        using errcode = '22023';
    end if;

    alter table public.decision_options
      add column legacy_votes integer not null default 0
      constraint decision_options_legacy_votes_check check (legacy_votes >= 0);

    update public.decision_options
    set legacy_votes = votes;
  end if;
end $$;

-- Ensure composite uniqueness constraints required for composite FKs exist
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'decisions_id_workspace_id_unique'
      and conrelid = 'public.decisions'::regclass
  ) then
    alter table public.decisions
      add constraint decisions_id_workspace_id_unique unique (id, workspace_id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'decision_options_id_decision_id_unique'
      and conrelid = 'public.decision_options'::regclass
  ) then
    alter table public.decision_options
      add constraint decision_options_id_decision_id_unique unique (id, decision_id);
  end if;
end $$;

-- 2. Dedicated Per-User Vote Table (One Vote Per User Per Decision)
create table if not exists public.decision_votes (
  id bigint generated always as identity primary key,
  workspace_id bigint not null references public.workspaces(id) on delete cascade,
  decision_id bigint not null references public.decisions(id) on delete cascade,
  option_id bigint not null references public.decision_options(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint decision_votes_unique_user_per_decision
    unique (decision_id, user_id),
  constraint decision_votes_decision_workspace_fkey
    foreign key (decision_id, workspace_id)
    references public.decisions(id, workspace_id)
    on delete cascade,
  constraint decision_votes_option_decision_fkey
    foreign key (option_id, decision_id)
    references public.decision_options(id, decision_id)
    on delete cascade
);

-- Indexes for vote aggregation, user ballot lookup, and FK cascade performance
create index if not exists decision_votes_decision_option_idx
  on public.decision_votes (decision_id, option_id);

create index if not exists decision_votes_option_id_idx
  on public.decision_votes (option_id);

create index if not exists decision_votes_user_decision_idx
  on public.decision_votes (user_id, decision_id);

create index if not exists decision_votes_workspace_id_idx
  on public.decision_votes (workspace_id);

-- 3. Secret Ballot RLS & Least-Privilege Grants on public.decision_votes
--    Direct INSERT/UPDATE/DELETE are revoked from authenticated callers;
--    all vote mutations must execute through public.cast_decision_vote().
alter table public.decision_votes enable row level security;

revoke all on public.decision_votes from public, anon, authenticated;
grant select on public.decision_votes to authenticated;

drop policy if exists "Users can view only their own votes in their workspaces" on public.decision_votes;
create policy "Users can view only their own votes in their workspaces"
  on public.decision_votes for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
  );

-- 4. Lock Down public.decision_options Direct Vote Writes
--    Drop legacy member-wide UPDATE policy and restrict updates strictly to
--    label edits by the decision creator or workspace admin while unclosed.
drop policy if exists "Workspace members can update decision options (vote)" on public.decision_options;
drop policy if exists "Decision creator or workspace admin can update option labels" on public.decision_options;
create policy "Decision creator or workspace admin can update option labels"
  on public.decision_options for update
  to authenticated
  using (
    exists (
      select 1
      from public.decisions d
      where d.id = decision_id
        and (
          d.created_by = (select auth.uid())
          or (select private.is_workspace_admin(d.workspace_id))
        )
        and (
          d.status <> 'closed'
          or (select private.is_workspace_admin(d.workspace_id))
        )
    )
  )
  with check (
    exists (
      select 1
      from public.decisions d
      where d.id = decision_id
        and (
          d.created_by = (select auth.uid())
          or (select private.is_workspace_admin(d.workspace_id))
        )
        and (
          d.status <> 'closed'
          or (select private.is_workspace_admin(d.workspace_id))
        )
    )
  );

-- Column-level least privilege: authenticated clients may only insert (decision_id, label)
-- and update only (label), blocking forged votes/legacy_votes on both INSERT and UPDATE.
revoke all on public.decision_options from public, anon, authenticated;
grant select, delete on public.decision_options to authenticated;
grant insert (decision_id, label) on public.decision_options to authenticated;
grant update (label) on public.decision_options to authenticated;
grant usage, select on sequence public.decision_options_id_seq to authenticated;

-- Prevent regular members from adding or deleting options on closed decisions
drop policy if exists "Workspace members can add decision options" on public.decision_options;
create policy "Workspace members can add decision options"
  on public.decision_options for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.decisions d
      where d.id = decision_id
        and (select private.is_workspace_member(d.workspace_id))
        and (
          d.status <> 'closed'
          or (select private.is_workspace_admin(d.workspace_id))
        )
    )
  );

drop policy if exists "Decision creator or admin can delete options" on public.decision_options;
create policy "Decision creator or admin can delete options"
  on public.decision_options for delete
  to authenticated
  using (
    exists (
      select 1
      from public.decisions d
      where d.id = decision_id
        and (
          d.created_by = (select auth.uid())
          or (select private.is_workspace_admin(d.workspace_id))
        )
        and (
          d.status <> 'closed'
          or (select private.is_workspace_admin(d.workspace_id))
        )
    )
  );

-- 5. Database-Level Decision Close / Reopen Enforcement & Finalized Protection
--    Preserves Phase 6.1 workspace_id / created_by immutability and adds strict
--    Owner/Admin enforcement on transitions into or out of 'closed'.
create or replace function private.protect_decision_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_is_admin boolean := false;
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'Cannot move an existing decision to a different workspace.'
      using errcode = '42501';
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'Cannot reassign the creator of an existing decision.'
      using errcode = '42501';
  end if;

  if v_is_api_role then
    v_is_admin :=
      v_caller is not null
      and (select private.is_workspace_admin(old.workspace_id));

    if (new.status is distinct from old.status)
       and (new.status = 'closed' or old.status = 'closed')
       and not v_is_admin then
      raise exception 'Only workspace owners or admins can close or reopen decisions.'
        using errcode = '42501';
    end if;

    if old.status = 'closed' and not v_is_admin then
      raise exception 'Closed decisions cannot be modified by non-admin members.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_integrity() from public, anon, authenticated;

drop trigger if exists trg_protect_decision_integrity on public.decisions;
create trigger trg_protect_decision_integrity
  before update on public.decisions
  for each row execute function private.protect_decision_integrity();

-- 6. Decision Options Integrity Triggers (Protects votes & legacy_votes)
--    Defense-in-depth on INSERT: rejects fabricated non-zero votes or
--    legacy_votes from API roles even if broader INSERT privileges are granted.
create or replace function private.protect_decision_option_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
begin
  if v_is_api_role then
    if new.votes is distinct from 0 or new.legacy_votes is distinct from 0 then
      raise exception 'New decision options must start with zero votes and zero legacy_votes.'
        using errcode = '42501';
    end if;
  end if;

  if new.legacy_votes is null then
    new.legacy_votes := 0;
  end if;

  if new.votes is null then
    new.votes := new.legacy_votes;
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_option_insert() from public, anon, authenticated;

drop trigger if exists trg_protect_decision_option_insert on public.decision_options;
create trigger trg_protect_decision_option_insert
  before insert on public.decision_options
  for each row execute function private.protect_decision_option_insert();

--    Does NOT trust a custom GUC alone: requires non-API execution context,
--    strict legacy_votes immutability (except +1 nested trigger fold during
--    verified user account deletion where aggregate votes remain unchanged),
--    AND mathematical equality with legacy_votes + active decision_votes rows.
create or replace function private.protect_decision_option_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_expected_votes integer;
begin
  if new.decision_id is distinct from old.decision_id then
    raise exception 'Cannot move an existing option to a different decision.'
      using errcode = '42501';
  end if;

  if new.legacy_votes is distinct from old.legacy_votes then
    if v_is_api_role
       or pg_trigger_depth() < 2
       or new.legacy_votes is distinct from (old.legacy_votes + 1)
       or new.votes is distinct from old.votes then
      raise exception 'Historical legacy vote counts are immutable.'
        using errcode = '42501';
    end if;
  end if;

  if new.votes is distinct from old.votes
     or new.legacy_votes is distinct from old.legacy_votes then
    if v_is_api_role then
      raise exception 'Direct modification of option vote counts is not permitted.'
        using errcode = '42501';
    end if;

    select new.legacy_votes + count(*)::integer
    into v_expected_votes
    from public.decision_votes dv
    where dv.option_id = new.id;

    if new.votes is distinct from v_expected_votes then
      raise exception 'Option vote count must match legacy_votes plus active decision_votes.'
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_option_integrity() from public, anon, authenticated;

drop trigger if exists trg_protect_decision_option_integrity on public.decision_options;
create trigger trg_protect_decision_option_integrity
  before update on public.decision_options
  for each row execute function private.protect_decision_option_integrity();

-- Account Deletion Policy (Option A):
-- 1) Before deleting a public.users account, lock their decision_votes and
--    affected decision_options in deterministic ascending ID order so concurrent
--    voting cannot race or deadlock against ON DELETE CASCADE.
create or replace function private.prepare_user_account_deletion_votes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'DELETE'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'users' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  perform 1
  from public.decision_votes dv
  where dv.user_id = old.id
  order by dv.decision_id asc, dv.id asc
  for update;

  perform 1
  from public.decision_options opt
  where opt.id in (
    select dv.option_id
    from public.decision_votes dv
    where dv.user_id = old.id
  )
  order by opt.id asc
  for update of opt;

  return old;
end;
$$;

revoke all on function private.prepare_user_account_deletion_votes() from public, anon, authenticated;

drop trigger if exists trg_prepare_user_account_deletion_votes on public.users;
create trigger trg_prepare_user_account_deletion_votes
  before delete on public.users
  for each row execute function private.prepare_user_account_deletion_votes();

-- 2) When ON DELETE CASCADE deletes a deleted user's decision_votes rows, fold
--    each active vote (+1) into decision_options.legacy_votes for surviving
--    decisions/options so aggregate decision_options.votes stays unchanged while
--    voter identity is erased. (Workspaces owned or decisions created by the
--    deleted user are still removed by owner_id/created_by FK cascades, so
--    those deleted decisions/options are not preserved.)
--    If decision_votes is deleted while the voter account still exists,
--    legacy_votes stays unchanged and votes resynchronizes downward.
create or replace function private.sync_option_votes_on_vote_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_deleted boolean;
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'DELETE'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'decision_votes' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  select not exists (
    select 1
    from public.users u
    where u.id = old.user_id
  )
  into v_user_deleted;

  if v_user_deleted then
    update public.decision_options opt
    set
      legacy_votes = opt.legacy_votes + 1,
      votes = (opt.legacy_votes + 1) + (
        select count(*)::integer
        from public.decision_votes dv
        where dv.option_id = opt.id
      )
    where opt.id = old.option_id;
  else
    update public.decision_options opt
    set votes = opt.legacy_votes + (
      select count(*)::integer
      from public.decision_votes dv
      where dv.option_id = opt.id
    )
    where opt.id = old.option_id
      and opt.votes is distinct from (
        opt.legacy_votes + (
          select count(*)::integer
          from public.decision_votes dv
          where dv.option_id = opt.id
        )
      );
  end if;

  return old;
end;
$$;

revoke all on function private.sync_option_votes_on_vote_delete() from public, anon, authenticated;

drop trigger if exists trg_sync_option_votes_on_vote_delete on public.decision_votes;
create trigger trg_sync_option_votes_on_vote_delete
  after delete on public.decision_votes
  for each row execute function private.sync_option_votes_on_vote_delete();

-- 7. Atomic One-Person-One-Vote RPC (Switchable While Decision Is Open/Voting)
--    SECURITY DEFINER is required because direct INSERT/UPDATE on decision_votes
--    and UPDATE(votes) on decision_options are revoked from authenticated roles.
create or replace function public.cast_decision_vote(p_option_id bigint)
returns table (
  decision_id bigint,
  option_id bigint,
  option_votes integer,
  total_votes integer,
  previous_option_id bigint,
  vote_changed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_decision_id bigint;
  v_workspace_id bigint;
  v_decision_status text;
  v_previous_option_id bigint;
  v_option_exists boolean;
  v_option_votes integer;
  v_total_votes integer;
begin
  if v_caller is null then
    raise exception 'Authentication required.'
      using errcode = '42501';
  end if;

  if p_option_id is null or p_option_id <= 0 then
    raise exception 'Invalid option ID.'
      using errcode = '22023';
  end if;

  -- Lock caller row FOR KEY SHARE first to enforce strict lock ordering
  -- (users -> decisions -> decision_votes -> decision_options), preventing
  -- deadlocks with concurrent account deletion cascades.
  perform 1
  from public.users u
  where u.id = v_caller
  for key share;

  if not found then
    raise exception 'User account not found.'
      using errcode = '42501';
  end if;

  -- Resolve target decision for the selected option
  select opt.decision_id
  into v_decision_id
  from public.decision_options opt
  where opt.id = p_option_id;

  if v_decision_id is null then
    raise exception 'Decision option not found.'
      using errcode = 'P0002';
  end if;

  -- Lock parent decision FOR SHARE so concurrent close or delete cannot race mid-vote
  select d.workspace_id, d.status
  into v_workspace_id, v_decision_status
  from public.decisions d
  where d.id = v_decision_id
  for share;

  if v_workspace_id is null then
    raise exception 'Decision not found.'
      using errcode = 'P0002';
  end if;

  -- Enforce workspace membership before exposing any decision state
  if not (select private.is_workspace_member(v_workspace_id)) then
    raise exception 'You must be a member of this workspace to vote.'
      using errcode = '42501';
  end if;

  if v_decision_status = 'closed' then
    raise exception 'Voting is closed for this decision.'
      using errcode = '22023';
  end if;

  -- Serialize concurrent requests from the same user on the same decision
  perform pg_advisory_xact_lock(
    hashtextextended('decision_vote:' || v_decision_id::text || ':' || v_caller::text, 0)
  );

  select dv.option_id
  into v_previous_option_id
  from public.decision_votes dv
  where dv.decision_id = v_decision_id
    and dv.user_id = v_caller
  for update;

  -- Lock involved option rows in deterministic ascending ID order (deadlock-free)
  perform 1
  from public.decision_options opt
  where opt.decision_id = v_decision_id
    and (opt.id = p_option_id or opt.id = v_previous_option_id)
  order by opt.id asc
  for update of opt;

  select exists (
    select 1
    from public.decision_options opt
    where opt.id = p_option_id
      and opt.decision_id = v_decision_id
  )
  into v_option_exists;

  if not v_option_exists then
    raise exception 'Decision option not found.'
      using errcode = 'P0002';
  end if;

  -- If the user already voted for this exact option, return current counts idempotently
  if v_previous_option_id = p_option_id then
    select opt.votes
    into v_option_votes
    from public.decision_options opt
    where opt.id = p_option_id;

    select coalesce(sum(opt.votes), 0)::integer
    into v_total_votes
    from public.decision_options opt
    where opt.decision_id = v_decision_id;

    return query
    select v_decision_id, p_option_id, v_option_votes, v_total_votes, v_previous_option_id, false;
    return;
  end if;

  -- Insert first vote or switch existing vote atomically under UNIQUE(decision_id, user_id)
  insert into public.decision_votes (
    workspace_id,
    decision_id,
    option_id,
    user_id
  )
  values (
    v_workspace_id,
    v_decision_id,
    p_option_id,
    v_caller
  )
  on conflict (decision_id, user_id)
  do update set
    option_id = excluded.option_id,
    updated_at = now();

  -- Synchronize aggregate counts for both previous (if switching) and new options
  update public.decision_options opt
  set votes = opt.legacy_votes + (
    select count(*)::integer
    from public.decision_votes dv
    where dv.option_id = opt.id
  )
  where opt.decision_id = v_decision_id
    and (opt.id = p_option_id or opt.id = v_previous_option_id);

  select opt.votes
  into v_option_votes
  from public.decision_options opt
  where opt.id = p_option_id;

  select coalesce(sum(opt.votes), 0)::integer
  into v_total_votes
  from public.decision_options opt
  where opt.decision_id = v_decision_id;

  return query
  select v_decision_id, p_option_id, v_option_votes, v_total_votes, v_previous_option_id, true;
end;
$$;

revoke all on function public.cast_decision_vote(bigint) from public, anon;
grant execute on function public.cast_decision_vote(bigint) to authenticated;

-- 8. Stage 1 Backward-Compatible Wrapper for increment_option_vote(bigint)
--    Preserves the legacy signature and integer return type during rollout
--    while delegating strictly to public.cast_decision_vote(bigint) so older
--    application instances obey one-person-one-vote, vote switching, membership
--    validation, and closed-decision restrictions.
--    Retire in Stage 2 (20261209000002_retire_legacy_vote_rpc.sql) once all
--    deployed application instances call cast_decision_vote directly.
create or replace function public.increment_option_vote(p_option_id bigint)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_option_votes integer;
begin
  select cv.option_votes
  into v_option_votes
  from public.cast_decision_vote(p_option_id) cv;

  return v_option_votes;
end;
$$;

revoke all on function public.increment_option_vote(bigint) from public, anon;
grant execute on function public.increment_option_vote(bigint) to authenticated;
