-- ============================================================================
-- Phase 6.6.1 (Draft): Decision Finalization & Reopen History
-- Features & Security Guarantees:
--   1. Additive public.decision_finalizations table storing the selected option,
--      snapshot label, explanation, finalizing admin, timestamp, and reopen audit
--      fields without silently overwriting prior finalization records.
--   2. Partial unique index ensures at most one active finalization per decision.
--   3. RLS allows workspace members to read finalizations for their workspaces;
--      direct INSERT/UPDATE/DELETE are revoked from client roles.
--   4. SECURITY DEFINER RPCs public.finalize_decision(...) and
--      public.reopen_decision(...) enforce Workspace Owner/Admin authorization,
--      row locking, option-decision alignment, and atomic status updates.
--   5. Updates private.protect_decision_integrity() so finalized decisions
--      cannot be bypassed out of 'closed' via direct table updates without
--      preserving finalization history through reopen_decision().
-- ============================================================================

-- 1. Additive Finalization & Audit History Table
create table if not exists public.decision_finalizations (
  id bigint generated always as identity primary key,
  workspace_id bigint not null references public.workspaces(id) on delete cascade,
  decision_id bigint not null references public.decisions(id) on delete cascade,
  selected_option_id bigint references public.decision_options(id) on delete set null,
  selected_option_label text not null,
  explanation text not null,
  finalized_by uuid references public.users(id) on delete set null,
  finalized_at timestamptz not null default now(),
  is_active boolean not null default true,
  reopened_at timestamptz,
  reopened_by uuid references public.users(id) on delete set null,
  reopen_reason text,
  created_at timestamptz not null default now(),

  constraint decision_finalizations_decision_workspace_fkey
    foreign key (decision_id, workspace_id)
    references public.decisions(id, workspace_id)
    on delete cascade,
  constraint decision_finalizations_label_check
    check (char_length(btrim(selected_option_label)) between 1 and 120),
  constraint decision_finalizations_explanation_check
    check (char_length(btrim(explanation)) between 5 and 2000),
  constraint decision_finalizations_reopen_reason_check
    check (
      reopen_reason is null
      or char_length(btrim(reopen_reason)) between 5 and 1000
    ),
  constraint decision_finalizations_state_check
    check (
      (
        is_active = true
        and selected_option_id is not null
        and reopened_at is null
        and reopened_by is null
        and reopen_reason is null
      )
      or
      (
        is_active = false
        and reopened_at is not null
        and reopen_reason is not null
      )
    )
);

-- At most one active finalization per decision
create unique index if not exists decision_finalizations_one_active_uidx
  on public.decision_finalizations (decision_id)
  where is_active = true;

-- Indexes for finalization history lookup and FK cascade performance
create index if not exists decision_finalizations_decision_finalized_idx
  on public.decision_finalizations (decision_id, finalized_at desc);

create index if not exists decision_finalizations_workspace_id_idx
  on public.decision_finalizations (workspace_id);

create index if not exists decision_finalizations_selected_option_id_idx
  on public.decision_finalizations (selected_option_id);

create index if not exists decision_finalizations_finalized_by_idx
  on public.decision_finalizations (finalized_by);

create index if not exists decision_finalizations_reopened_by_idx
  on public.decision_finalizations (reopened_by);

-- 2. RLS & Least-Privilege Grants on public.decision_finalizations
alter table public.decision_finalizations enable row level security;

revoke all on public.decision_finalizations from public, anon, authenticated;
grant select on public.decision_finalizations to authenticated;

drop policy if exists "Workspace members can view decision finalizations" on public.decision_finalizations;
create policy "Workspace members can view decision finalizations"
  on public.decision_finalizations for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

-- 3. Trigger Integrity Safeguards on public.decision_finalizations & Cascade Cleanup
--    Safe helper to detect active finalization from RLS/triggers without exposing
--    cross-workspace existence outside trigger context.
create or replace function private.has_active_finalization(p_decision_id bigint)
returns boolean
language sql
security definer
volatile
set search_path = ''
as $$
  select exists (
    select 1
    from public.decision_finalizations df
    join public.decisions d on d.id = df.decision_id
    where df.decision_id = p_decision_id
      and df.is_active = true
      and (
        pg_trigger_depth() > 0
        or d.created_by = (select auth.uid())
        or (select private.is_workspace_member(d.workspace_id))
      )
  );
$$;

revoke all on function private.has_active_finalization(bigint) from public, anon;
grant execute on function private.has_active_finalization(bigint) to authenticated;

--    Helper used strictly at trigger depth >= 2 to verify an ON DELETE SET NULL
--    referential action whose target parent row has already been deleted.
create or replace function private.is_finalization_fk_target_deleted(
  p_fk_kind text,
  p_option_id bigint,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
volatile
set search_path = ''
as $$
begin
  if pg_trigger_depth() < 2 then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  if p_fk_kind = 'selected_option_id' then
    return p_option_id is not null and not exists (
      select 1
      from public.decision_options opt
      where opt.id = p_option_id
    );
  end if;

  if p_fk_kind in ('finalized_by', 'reopened_by') then
    return p_user_id is not null and not exists (
      select 1
      from public.users u
      where u.id = p_user_id
    );
  end if;

  return false;
end;
$$;

revoke all on function private.is_finalization_fk_target_deleted(text, bigint, uuid) from public, anon;
grant execute on function private.is_finalization_fk_target_deleted(text, bigint, uuid) to authenticated;

create or replace function private.protect_decision_finalization_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_option_decision_id bigint;
  v_decision_workspace_id bigint;
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'INSERT'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'decision_finalizations' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  if new.selected_option_id is null then
    raise exception 'Finalization requires a valid selected decision option.'
      using errcode = '22023';
  end if;

  select d.workspace_id
  into v_decision_workspace_id
  from public.decisions d
  where d.id = new.decision_id;

  if v_decision_workspace_id is null or v_decision_workspace_id <> new.workspace_id then
    raise exception 'Finalization workspace does not match the target decision.'
      using errcode = '22023';
  end if;

  select opt.decision_id
  into v_option_decision_id
  from public.decision_options opt
  where opt.id = new.selected_option_id;

  if v_option_decision_id is null or v_option_decision_id <> new.decision_id then
    raise exception 'Selected option does not belong to the target decision.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_finalization_insert() from public, anon, authenticated;

drop trigger if exists trg_protect_decision_finalization_insert on public.decision_finalizations;
create trigger trg_protect_decision_finalization_insert
  before insert on public.decision_finalizations
  for each row execute function private.protect_decision_finalization_insert();

create or replace function private.protect_decision_finalization_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_common_immutable boolean;
  v_is_valid_fk_nullification boolean := false;
begin
  v_common_immutable :=
    new.id is not distinct from old.id
    and new.workspace_id is not distinct from old.workspace_id
    and new.decision_id is not distinct from old.decision_id
    and new.selected_option_label is not distinct from old.selected_option_label
    and new.explanation is not distinct from old.explanation
    and new.finalized_at is not distinct from old.finalized_at
    and new.is_active is not distinct from old.is_active
    and new.reopened_at is not distinct from old.reopened_at
    and new.reopen_reason is not distinct from old.reopen_reason
    and new.created_at is not distinct from old.created_at;

  -- Check legitimate PostgreSQL ON DELETE SET NULL referential actions first
  -- (requires trigger depth >= 2 and actual parent row deletion, without
  -- assuming how current_user behaves during RI triggers).
  if pg_trigger_depth() >= 2 and v_common_immutable then
    if new.selected_option_id is null
       and old.selected_option_id is not null
       and old.is_active = false
       and new.is_active = false
       and new.finalized_by is not distinct from old.finalized_by
       and new.reopened_by is not distinct from old.reopened_by then
      v_is_valid_fk_nullification :=
        (select private.is_finalization_fk_target_deleted('selected_option_id', old.selected_option_id, null));
    elsif new.finalized_by is null
          and old.finalized_by is not null
          and new.selected_option_id is not distinct from old.selected_option_id
          and new.reopened_by is not distinct from old.reopened_by then
      v_is_valid_fk_nullification :=
        (select private.is_finalization_fk_target_deleted('finalized_by', null, old.finalized_by));
    elsif new.reopened_by is null
          and old.reopened_by is not null
          and old.is_active = false
          and new.is_active = false
          and new.selected_option_id is not distinct from old.selected_option_id
          and new.finalized_by is not distinct from old.finalized_by then
      v_is_valid_fk_nullification :=
        (select private.is_finalization_fk_target_deleted('reopened_by', null, old.reopened_by));
    end if;

    if v_is_valid_fk_nullification then
      return new;
    end if;
  end if;

  if v_is_api_role then
    raise exception 'Direct modification of finalization records is not permitted.'
      using errcode = '42501';
  end if;

  -- Historical reopened records are permanent outside verified FK ON DELETE SET NULL above
  if old.is_active = false then
    raise exception 'Historical reopened finalization records are immutable.'
      using errcode = '42501';
  end if;

  -- Immutable identity & outcome snapshot columns on active -> reopened transition
  if new.id is distinct from old.id
     or new.workspace_id is distinct from old.workspace_id
     or new.decision_id is distinct from old.decision_id
     or new.selected_option_id is distinct from old.selected_option_id
     or new.selected_option_label is distinct from old.selected_option_label
     or new.explanation is distinct from old.explanation
     or new.finalized_by is distinct from old.finalized_by
     or new.finalized_at is distinct from old.finalized_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Finalization outcome details are immutable.'
      using errcode = '42501';
  end if;

  if new.is_active is distinct from false
     or new.reopened_at is null
     or new.reopen_reason is null
     or char_length(btrim(new.reopen_reason)) < 5 then
    raise exception 'Active finalization records can only be deactivated through reopening.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_finalization_update() from public, anon, authenticated;

drop trigger if exists trg_protect_decision_finalization_update on public.decision_finalizations;
create trigger trg_protect_decision_finalization_update
  before update on public.decision_finalizations
  for each row execute function private.protect_decision_finalization_update();

-- 4. Parent Decision Delete Cleanup & Finalized Content Protections
--    Clean up finalization records BEFORE ON DELETE CASCADE deletes options
--    (which otherwise triggers selected_option_id ON DELETE SET NULL on an
--    active finalization and aborts parent decision/workspace deletions).
create or replace function private.cleanup_decision_finalizations_on_decision_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'DELETE'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'decisions' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  delete from public.decision_finalizations df
  where df.decision_id = old.id;

  return old;
end;
$$;

revoke all on function private.cleanup_decision_finalizations_on_decision_delete() from public, anon, authenticated;

drop trigger if exists trg_cleanup_decision_finalizations_on_decision_delete on public.decisions;
create trigger trg_cleanup_decision_finalizations_on_decision_delete
  before delete on public.decisions
  for each row execute function private.cleanup_decision_finalizations_on_decision_delete();

--    Lock down public.decision_options RLS & trigger while actively finalized
--    (reopening restores normal editing according to existing rules).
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
        and not (select private.has_active_finalization(d.id))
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
        and not (select private.has_active_finalization(d.id))
    )
  );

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
        and not (select private.has_active_finalization(d.id))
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
        and not (select private.has_active_finalization(d.id))
    )
  );

create or replace function private.protect_finalized_decision_options()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_decision_id bigint;
  v_is_vote_count_sync boolean := false;
begin
  if pg_trigger_depth() < 1
     or tg_table_schema <> 'public'
     or tg_table_name <> 'decision_options' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    v_decision_id := new.decision_id;
  else
    v_decision_id := old.decision_id;
  end if;

  if not (select private.has_active_finalization(v_decision_id)) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and not v_is_api_role then
    -- Preserve internal trusted vote-count synchronization (for example
    -- Option A deleted-user vote folding via SECURITY DEFINER
    -- sync_option_votes_on_vote_delete), while blocking label or decision edits.
    v_is_vote_count_sync :=
      new.id is not distinct from old.id
      and new.decision_id is not distinct from old.decision_id
      and new.label is not distinct from old.label
      and new.created_at is not distinct from old.created_at
      and (
        new.votes is distinct from old.votes
        or new.legacy_votes is distinct from old.legacy_votes
      );

    if v_is_vote_count_sync then
      return new;
    end if;
  end if;

  raise exception 'Cannot modify decision options while this decision is finalized. Reopen the decision first.'
    using errcode = '42501';
end;
$$;

revoke all on function private.protect_finalized_decision_options() from public, anon, authenticated;

drop trigger if exists trg_protect_finalized_decision_options on public.decision_options;
create trigger trg_protect_finalized_decision_options
  before insert or update or delete on public.decision_options
  for each row execute function private.protect_finalized_decision_options();

--    Strengthen public.decisions Integrity Trigger:
--    Prevent editing title, description, deadline, or status of an actively
--    finalized decision via API roles until reopened via reopen_decision().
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

    if (select private.has_active_finalization(old.id)) then
      raise exception 'This decision is finalized. Reopen it before editing its details or status.'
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

-- 5. Atomic Owner/Admin Finalize Decision RPC
create or replace function public.finalize_decision(
  p_decision_id bigint,
  p_option_id bigint,
  p_explanation text
)
returns table (
  finalization_id bigint,
  decision_id bigint,
  workspace_id bigint,
  selected_option_id bigint,
  selected_option_label text,
  explanation text,
  finalized_by uuid,
  finalized_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_workspace_id bigint;
  v_option_label text;
  v_clean_explanation text := btrim(coalesce(p_explanation, ''));
  v_inserted public.decision_finalizations%rowtype;
begin
  if v_caller is null then
    raise exception 'Authentication required.'
      using errcode = '42501';
  end if;

  if p_decision_id is null or p_decision_id <= 0 then
    raise exception 'Invalid decision ID.'
      using errcode = '22023';
  end if;

  if p_option_id is null or p_option_id <= 0 then
    raise exception 'Invalid option ID.'
      using errcode = '22023';
  end if;

  if char_length(v_clean_explanation) < 5 or char_length(v_clean_explanation) > 2000 then
    raise exception 'Final decision explanation must be between 5 and 2000 characters.'
      using errcode = '22023';
  end if;

  perform 1
  from public.users u
  where u.id = v_caller
  for key share;

  if not found then
    raise exception 'User account not found.'
      using errcode = '42501';
  end if;

  -- Lock parent decision FOR UPDATE so concurrent votes/edits/reopens serialize cleanly
  select d.workspace_id
  into v_workspace_id
  from public.decisions d
  where d.id = p_decision_id
  for update;

  if v_workspace_id is null then
    raise exception 'Decision not found.'
      using errcode = 'P0002';
  end if;

  if not (select private.is_workspace_admin(v_workspace_id)) then
    raise exception 'Only workspace owners or admins can finalize decisions.'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.decision_finalizations df
    where df.decision_id = p_decision_id
      and df.is_active = true
  ) then
    raise exception 'This decision is already finalized. Reopen it before finalizing again.'
      using errcode = '22023';
  end if;

  select opt.label
  into v_option_label
  from public.decision_options opt
  where opt.id = p_option_id
    and opt.decision_id = p_decision_id
  for share;

  if v_option_label is null then
    raise exception 'Selected option does not belong to this decision.'
      using errcode = 'P0002';
  end if;

  update public.decisions
  set status = 'closed'
  where id = p_decision_id
    and status <> 'closed';

  insert into public.decision_finalizations (
    workspace_id,
    decision_id,
    selected_option_id,
    selected_option_label,
    explanation,
    finalized_by,
    is_active
  )
  values (
    v_workspace_id,
    p_decision_id,
    p_option_id,
    v_option_label,
    v_clean_explanation,
    v_caller,
    true
  )
  returning *
  into v_inserted;

  return query
  select
    v_inserted.id,
    v_inserted.decision_id,
    v_inserted.workspace_id,
    v_inserted.selected_option_id,
    v_inserted.selected_option_label,
    v_inserted.explanation,
    v_inserted.finalized_by,
    v_inserted.finalized_at;
end;
$$;

revoke all on function public.finalize_decision(bigint, bigint, text) from public, anon;
grant execute on function public.finalize_decision(bigint, bigint, text) to authenticated;

-- 6. Atomic Owner/Admin Reopen Decision RPC (Preserves Finalization History)
create or replace function public.reopen_decision(
  p_decision_id bigint,
  p_reason text,
  p_next_status text default 'voting'
)
returns table (
  finalization_id bigint,
  decision_id bigint,
  workspace_id bigint,
  next_status text,
  reopened_by uuid,
  reopened_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_workspace_id bigint;
  v_decision_status text;
  v_active_id bigint;
  v_clean_reason text := btrim(coalesce(p_reason, ''));
  v_clean_status text := lower(btrim(coalesce(p_next_status, 'voting')));
  v_now timestamptz := now();
begin
  if v_caller is null then
    raise exception 'Authentication required.'
      using errcode = '42501';
  end if;

  if p_decision_id is null or p_decision_id <= 0 then
    raise exception 'Invalid decision ID.'
      using errcode = '22023';
  end if;

  if v_clean_status not in ('open', 'voting') then
    raise exception 'Reopened status must be either open or voting.'
      using errcode = '22023';
  end if;

  perform 1
  from public.users u
  where u.id = v_caller
  for key share;

  if not found then
    raise exception 'User account not found.'
      using errcode = '42501';
  end if;

  select d.workspace_id, d.status
  into v_workspace_id, v_decision_status
  from public.decisions d
  where d.id = p_decision_id
  for update;

  if v_workspace_id is null then
    raise exception 'Decision not found.'
      using errcode = 'P0002';
  end if;

  if not (select private.is_workspace_admin(v_workspace_id)) then
    raise exception 'Only workspace owners or admins can reopen decisions.'
      using errcode = '42501';
  end if;

  select df.id
  into v_active_id
  from public.decision_finalizations df
  where df.decision_id = p_decision_id
    and df.is_active = true
  for update;

  if v_active_id is null and v_decision_status <> 'closed' then
    raise exception 'This decision is already open.'
      using errcode = '22023';
  end if;

  if char_length(v_clean_reason) < 5 or char_length(v_clean_reason) > 1000 then
    raise exception 'Please provide a reopen reason between 5 and 1000 characters.'
      using errcode = '22023';
  end if;

  if v_active_id is not null then
    update public.decision_finalizations
    set
      is_active = false,
      reopened_at = v_now,
      reopened_by = v_caller,
      reopen_reason = v_clean_reason
    where id = v_active_id;
  end if;

  update public.decisions
  set status = v_clean_status
  where id = p_decision_id;

  return query
  select
    v_active_id,
    p_decision_id,
    v_workspace_id,
    v_clean_status,
    v_caller,
    v_now;
end;
$$;

revoke all on function public.reopen_decision(bigint, text, text) from public, anon;
grant execute on function public.reopen_decision(bigint, text, text) to authenticated;
