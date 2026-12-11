-- ============================================================================
-- Phase 6.5 Hotfix: Fix SQLSTATE 42702 Ambiguity in public.cast_decision_vote
-- Cause:
--   public.cast_decision_vote(p_option_id bigint) declares RETURNS TABLE output
--   columns including decision_id and option_id, which creates a PL/pgSQL
--   variable ambiguity (SQLSTATE 42702) at ON CONFLICT (decision_id, user_id).
--
-- Fix:
--   Replace ON CONFLICT (decision_id, user_id) with the explicit unique
--   constraint name:
--     ON CONFLICT ON CONSTRAINT decision_votes_unique_user_per_decision
--   Preserves exact signature, SECURITY DEFINER, empty search_path, grants,
--   and all voting, Secret Ballot, concurrency, and membership rules.
-- ============================================================================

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

  -- Insert first vote or switch existing vote atomically using explicit constraint name
  -- to avoid PL/pgSQL RETURNS TABLE output variable (decision_id) ambiguity (42702).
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
  on conflict on constraint decision_votes_unique_user_per_decision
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
