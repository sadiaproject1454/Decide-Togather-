-- ============================================================================
-- Phase 6.1 Security Remediation: Decision & Option Ownership Safeguards
-- Prevents unauthorized reassignment of decisions.workspace_id,
-- decisions.created_by, and decision_options.decision_id on UPDATE while
-- preserving normal decision editing and voting functionality.
-- ============================================================================

-- 1. Trigger function to protect immutable ownership & workspace links on public.decisions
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

-- 2. Trigger function to prevent moving an option to a different decision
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

-- 3. Tighten UPDATE RLS policy on public.decisions so WITH CHECK matches USING
drop policy if exists "Decision creator or workspace admin can update decisions" on public.decisions;
create policy "Decision creator or workspace admin can update decisions"
  on public.decisions for update
  to authenticated
  using (
    created_by = (select auth.uid())
    or (select private.is_workspace_admin(workspace_id))
  )
  with check (
    (
      created_by = (select auth.uid())
      or (select private.is_workspace_admin(workspace_id))
    )
    and (select private.is_workspace_member(workspace_id))
  );
