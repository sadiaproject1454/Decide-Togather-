-- ============================================================================
-- Phase 6.5 Stage 2 (Draft): Retire Legacy increment_option_vote(bigint) RPC
-- NOTE: Apply ONLY after:
--   1. Stage 1 (20261209000001_voting_security_hardening.sql) has been applied.
--   2. The updated application calling public.cast_decision_vote(p_option_id)
--      is deployed and verified across all running instances.
-- ============================================================================

-- 1. Verify no database views, triggers, rules, or constraints depend on
--    public.increment_option_vote(bigint) before retiring it.
do $$
declare
  v_func_oid oid := to_regprocedure('public.increment_option_vote(bigint)');
  v_dep_count integer := 0;
begin
  if v_func_oid is not null then
    select count(*)::integer
    into v_dep_count
    from pg_catalog.pg_depend d
    where d.refclassid = 'pg_catalog.pg_proc'::regclass
      and d.refobjid = v_func_oid
      and not (d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = v_func_oid)
      and d.deptype in ('n', 'a', 'i');

    if v_dep_count > 0 then
      raise exception 'Cannot retire public.increment_option_vote(bigint): % database dependencies still exist.', v_dep_count
        using errcode = '2BP01';
    end if;
  end if;
end $$;

-- 2. Revoke execution from all client/public roles and replace body with an
--    explicit unsupported-operation error.
revoke all on function public.increment_option_vote(bigint) from public, anon, authenticated;

create or replace function public.increment_option_vote(p_option_id bigint)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'public.increment_option_vote has been retired. Use public.cast_decision_vote(p_option_id).'
    using errcode = '0A000';
end;
$$;

revoke all on function public.increment_option_vote(bigint) from public, anon, authenticated;

-- ============================================================================
-- Documented Stage 2 Rollback SQL (Restores Stage 1 Compatibility Wrapper)
-- Run ONLY if you need to revert Stage 2 while keeping Stage 1 active so an
-- older application version calling increment_option_vote(bigint) works again.
-- ============================================================================
-- begin;
-- create or replace function public.increment_option_vote(p_option_id bigint)
-- returns integer
-- language plpgsql
-- security invoker
-- set search_path = ''
-- as $$
-- declare
--   v_option_votes integer;
-- begin
--   select cv.option_votes
--   into v_option_votes
--   from public.cast_decision_vote(p_option_id) cv;
--
--   return v_option_votes;
-- end;
-- $$;
--
-- revoke all on function public.increment_option_vote(bigint) from public, anon;
-- grant execute on function public.increment_option_vote(bigint) to authenticated;
-- commit;
