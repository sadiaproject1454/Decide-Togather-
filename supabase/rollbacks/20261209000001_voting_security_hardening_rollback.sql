-- ============================================================================
-- Phase 6.5 Stage 1 Manual Rollback Script
-- Target forward migration: 20261209000001_voting_security_hardening.sql
--
-- IMPORTANT:
--   1. Stored outside supabase/migrations/ so Supabase CLI does NOT auto-run it.
--   2. If Stage 2 (20261209000002_retire_legacy_vote_rpc.sql) was applied,
--      revert Stage 2 first (or revert the application BEFORE running this) so
--      the app does not call a missing cast_decision_vote RPC.
--   3. Preserves shared composite constraints decisions_id_workspace_id_unique
--      and decision_options_id_decision_id_unique required by public.evidence
--      and public.decision_option_points.
--   4. Exact previous definitions recovered from:
--        - 20261125000001_initial_schema.sql
--        - 20261125000002_workspace_trigger_and_vote_rpc.sql
--        - 20261129000002_decision_integrity_safeguards.sql
-- ============================================================================

begin;

-- 1. Drop Phase 6.5 voting RPC
drop function if exists public.cast_decision_vote(bigint);

-- 2. Drop Phase 6.5 option INSERT protection and account-deletion triggers/functions
drop trigger if exists trg_protect_decision_option_insert on public.decision_options;
drop function if exists private.protect_decision_option_insert();

drop trigger if exists trg_prepare_user_account_deletion_votes on public.users;
drop function if exists private.prepare_user_account_deletion_votes();

drop trigger if exists trg_sync_option_votes_on_vote_delete on public.decision_votes;
drop function if exists private.sync_option_votes_on_vote_delete();

-- 3. Restore exact Phase 6.1 private.protect_decision_option_integrity()
--    (from 20261129000002_decision_integrity_safeguards.sql) BEFORE updating votes
create or replace function private.protect_decision_option_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.decision_id is distinct from old.decision_id then
    raise exception 'Cannot move an existing option to a different decision.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_option_integrity() from public, anon;
grant execute on function private.protect_decision_option_integrity() to authenticated;

drop trigger if exists trg_protect_decision_option_integrity on public.decision_options;
create trigger trg_protect_decision_option_integrity
  before update on public.decision_options
  for each row execute function private.protect_decision_option_integrity();

-- 4. Synchronize combined aggregate counts (pre-6.5 legacy snapshot + surviving
--    Option A folded votes from deleted accounts + active decision_votes) into
--    decision_options.votes before dropping decision_votes and legacy_votes
do $$
begin
  if to_regclass('public.decision_votes') is not null
     and exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'decision_options'
         and column_name = 'legacy_votes'
     ) then
    update public.decision_options opt
    set votes = opt.legacy_votes + (
      select count(*)::integer
      from public.decision_votes dv
      where dv.option_id = opt.id
    )
    where opt.votes is distinct from (
      opt.legacy_votes + (
        select count(*)::integer
        from public.decision_votes dv
        where dv.option_id = opt.id
      )
    );
  end if;
end $$;

-- 5. Restore exact Phase 6.1 private.protect_decision_integrity()
--    (from 20261129000002_decision_integrity_safeguards.sql)
create or replace function private.protect_decision_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'Cannot move an existing decision to a different workspace.'
      using errcode = '42501';
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'Cannot reassign the creator of an existing decision.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_decision_integrity() from public, anon;
grant execute on function private.protect_decision_integrity() to authenticated;

drop trigger if exists trg_protect_decision_integrity on public.decisions;
create trigger trg_protect_decision_integrity
  before update on public.decisions
  for each row execute function private.protect_decision_integrity();

-- 6. Restore exact original public.decision_options RLS policies & grants
--    (from 20261125000001_initial_schema.sql)
drop policy if exists "Decision creator or workspace admin can update option labels" on public.decision_options;
drop policy if exists "Workspace members can update decision options (vote)" on public.decision_options;
create policy "Workspace members can update decision options (vote)"
  on public.decision_options for update
  to authenticated
  using (
    exists (
      select 1 from public.decisions d
      where d.id = decision_id
        and (select private.is_workspace_member(d.workspace_id))
    )
  )
  with check (
    exists (
      select 1 from public.decisions d
      where d.id = decision_id
        and (select private.is_workspace_member(d.workspace_id))
    )
  );

drop policy if exists "Workspace members can add decision options" on public.decision_options;
create policy "Workspace members can add decision options"
  on public.decision_options for insert
  to authenticated
  with check (
    exists (
      select 1 from public.decisions d
      where d.id = decision_id
        and (select private.is_workspace_member(d.workspace_id))
    )
  );

drop policy if exists "Decision creator or admin can delete options" on public.decision_options;
create policy "Decision creator or admin can delete options"
  on public.decision_options for delete
  to authenticated
  using (
    exists (
      select 1 from public.decisions d
      where d.id = decision_id
        and (
          d.created_by = (select auth.uid())
          or (select private.is_workspace_admin(d.workspace_id))
        )
    )
  );

revoke all on public.decision_options from public, anon, authenticated;
grant select, insert, update, delete on public.decision_options to authenticated;
grant usage, select on sequence public.decision_options_id_seq to authenticated;

-- 7. Restore exact original public.increment_option_vote(bigint) RPC
--    (from 20261125000002_workspace_trigger_and_vote_rpc.sql)
create or replace function public.increment_option_vote(p_option_id bigint)
returns integer
language sql
security invoker
set search_path = ''
as $$
  update public.decision_options
  set votes = votes + 1
  where id = p_option_id
  returning votes;
$$;

revoke all on function public.increment_option_vote(bigint) from public, anon;
grant execute on function public.increment_option_vote(bigint) to authenticated;

-- 8. Drop Phase 6.5 per-user vote table and legacy_votes column
drop table if exists public.decision_votes;
alter table public.decision_options drop column if exists legacy_votes;

commit;
