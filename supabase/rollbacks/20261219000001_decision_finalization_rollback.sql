-- ============================================================================
-- Phase 6.6.1 Manual Rollback Script
-- Target forward migration: 20261219000001_decision_finalization.sql
--
-- IMPORTANT:
--   1. Stored outside supabase/migrations/ so Supabase CLI does NOT auto-run it.
--   2. Deploy reverted application code before executing this script so the app
--      does not call finalize_decision() / reopen_decision() after removal.
--   3. Restores exact Phase 6.5 Stage 1 definitions from
--      20261209000001_voting_security_hardening.sql for:
--        - public.decision_options RLS policies
--        - private.protect_decision_integrity()
--      while preserving decision_votes, legacy_votes, and existing decisions.
-- ============================================================================

begin;

-- 1. Drop Phase 6.6.1 RPCs
drop function if exists public.finalize_decision(bigint, bigint, text);
drop function if exists public.reopen_decision(bigint, text, text);

-- 2. Drop Phase 6.6.1 triggers & functions
drop trigger if exists trg_protect_finalized_decision_options on public.decision_options;
drop function if exists private.protect_finalized_decision_options();

drop trigger if exists trg_cleanup_decision_finalizations_on_decision_delete on public.decisions;
drop function if exists private.cleanup_decision_finalizations_on_decision_delete();

drop trigger if exists trg_protect_decision_finalization_update on public.decision_finalizations;
drop function if exists private.protect_decision_finalization_update();

drop trigger if exists trg_protect_decision_finalization_insert on public.decision_finalizations;
drop function if exists private.protect_decision_finalization_insert();

drop function if exists private.is_finalization_fk_target_deleted(text, bigint, uuid);

-- 3. Restore exact Phase 6.5 Stage 1 private.protect_decision_integrity()
--    (from 20261209000001_voting_security_hardening.sql)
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

-- 4. Restore exact Phase 6.5 Stage 1 public.decision_options RLS policies
--    (from 20261209000001_voting_security_hardening.sql)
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

-- 5. Drop remaining Phase 6.6.1 helper and finalization table
drop function if exists private.has_active_finalization(bigint);
drop table if exists public.decision_finalizations;

commit;
