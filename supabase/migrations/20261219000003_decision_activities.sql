-- ============================================================================
-- Phase 6.6.4 (Draft): Decision Activity Timeline & History Audit Log
-- Features & Security Guarantees:
--   1. Append-only public.decision_activities table storing chronological audit
--      milestones per decision with composite FK (decision_id, workspace_id).
--   2. Strict RLS & least-privilege grants:
--      - Authenticated workspace members can SELECT activities in workspaces they
--        belong to (private.is_workspace_member(workspace_id)).
--      - Direct INSERT/UPDATE/DELETE are completely revoked from public, anon,
--        and authenticated so clients cannot forge, alter, or delete history.
--   3. Server-verified PostgreSQL AFTER triggers record verified auth.uid(),
--      decision, workspace, timestamp, and non-sensitive structured metadata.
--   4. Preserves Secret Ballot privacy: vote increments/switches on
--      decision_options NEVER emit actor-attributed activity rows.
--   5. Safe against parent decision/workspace ON DELETE CASCADE and user
--      account deletion ON DELETE SET NULL.
--   6. Idempotently backfills baseline milestones for pre-existing decisions.
-- ============================================================================

-- 1. Ensure composite uniqueness on decisions(id, workspace_id) exists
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
end $$;

-- 2. Decision Activities Table
create table if not exists public.decision_activities (
  id bigint generated always as identity primary key,
  workspace_id bigint not null references public.workspaces(id) on delete cascade,
  decision_id bigint not null references public.decisions(id) on delete cascade,
  actor_id uuid references public.users(id) on delete set null,
  activity_type text not null check (
    activity_type in (
      'decision_created',
      'decision_updated',
      'status_changed',
      'option_added',
      'option_updated',
      'option_removed',
      'evidence_added',
      'evidence_updated',
      'evidence_removed',
      'option_point_added',
      'option_point_updated',
      'option_point_removed',
      'decision_finalized',
      'decision_reopened',
      'action_item_created',
      'action_item_updated',
      'action_item_completed',
      'action_item_removed'
    )
  ),
  summary text not null check (char_length(btrim(summary)) between 3 and 500),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),

  constraint decision_activities_decision_workspace_fkey
    foreign key (decision_id, workspace_id)
    references public.decisions(id, workspace_id)
    on delete cascade
);

-- Indexes for chronological decision timeline, workspace filtering, actor & type filters
create index if not exists decision_activities_decision_created_idx
  on public.decision_activities (decision_id, created_at desc, id desc);

create index if not exists decision_activities_workspace_created_idx
  on public.decision_activities (workspace_id, created_at desc);

create index if not exists decision_activities_actor_idx
  on public.decision_activities (actor_id);

create index if not exists decision_activities_type_created_idx
  on public.decision_activities (decision_id, activity_type, created_at desc);

-- 3. RLS & Least-Privilege Grants (Read-Only for Authorized Workspace Members)
alter table public.decision_activities enable row level security;

revoke all on public.decision_activities from public, anon, authenticated;
grant select on public.decision_activities to authenticated;

drop policy if exists "Workspace members can view decision activities" on public.decision_activities;
create policy "Workspace members can view decision activities"
  on public.decision_activities for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

-- 4. Trusted Trigger Recorder Helper (Cannot Be Invoked Directly by Clients)
create or replace function private.record_decision_activity(
  p_workspace_id bigint,
  p_decision_id bigint,
  p_actor_id uuid,
  p_activity_type text,
  p_summary text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_safe_actor uuid;
  v_clean_summary text := left(btrim(coalesce(p_summary, '')), 500);
begin
  if pg_trigger_depth() < 1 then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  if p_workspace_id is null or p_decision_id is null then
    return;
  end if;

  -- Skip recording if parent decision was already removed during ON DELETE CASCADE
  if not exists (
    select 1
    from public.decisions d
    where d.id = p_decision_id
      and d.workspace_id = p_workspace_id
  ) then
    return;
  end if;

  if p_actor_id is not null and exists (
    select 1
    from public.users u
    where u.id = p_actor_id
  ) then
    v_safe_actor := p_actor_id;
  else
    v_safe_actor := null;
  end if;

  if char_length(v_clean_summary) < 3 then
    v_clean_summary := 'Updated decision activity';
  end if;

  insert into public.decision_activities (
    workspace_id,
    decision_id,
    actor_id,
    activity_type,
    summary,
    metadata
  )
  values (
    p_workspace_id,
    p_decision_id,
    v_safe_actor,
    p_activity_type,
    v_clean_summary,
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

revoke all on function private.record_decision_activity(bigint, bigint, uuid, text, text, jsonb) from public, anon, authenticated;

-- 5. AFTER Triggers for Automated Server-Verified Activity Tracking
-- 5a. public.decisions
create or replace function private.log_decision_changes()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := coalesce((select auth.uid()), new.created_by);
  v_changed_fields text[] := '{}'::text[];
  v_status_summary text;
begin
  if tg_op = 'INSERT' then
    perform private.record_decision_activity(
      new.workspace_id,
      new.id,
      v_actor,
      'decision_created',
      'Created decision "' || left(btrim(new.title), 120) || '"',
      jsonb_build_object(
        'title', left(btrim(new.title), 120),
        'status', new.status
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.title is distinct from old.title then
      v_changed_fields := array_append(v_changed_fields, 'title');
    end if;
    if new.description is distinct from old.description then
      v_changed_fields := array_append(v_changed_fields, 'description');
    end if;
    if new.deadline is distinct from old.deadline then
      v_changed_fields := array_append(v_changed_fields, 'deadline');
    end if;

    if array_length(v_changed_fields, 1) is not null then
      perform private.record_decision_activity(
        new.workspace_id,
        new.id,
        v_actor,
        'decision_updated',
        'Updated decision ' || array_to_string(v_changed_fields, ', '),
        jsonb_build_object(
          'changed_fields', to_jsonb(v_changed_fields),
          'title', left(btrim(new.title), 120)
        )
      );
    end if;

    if new.status is distinct from old.status then
      if new.status = 'voting' then
        v_status_summary := 'Opened voting on "' || left(btrim(new.title), 120) || '"';
      elsif new.status = 'closed' then
        v_status_summary := 'Closed voting on "' || left(btrim(new.title), 120) || '"';
      else
        v_status_summary := 'Changed status from ' || old.status || ' to ' || new.status;
      end if;

      perform private.record_decision_activity(
        new.workspace_id,
        new.id,
        v_actor,
        'status_changed',
        v_status_summary,
        jsonb_build_object(
          'old_status', old.status,
          'new_status', new.status
        )
      );
    end if;

    return new;
  end if;

  return new;
end;
$$;

revoke all on function private.log_decision_changes() from public, anon, authenticated;

drop trigger if exists trg_log_decision_changes on public.decisions;
create trigger trg_log_decision_changes
  after insert or update on public.decisions
  for each row execute function private.log_decision_changes();

-- 5b. public.decision_options (NEVER logs vote-count changes so Secret Ballot stays private)
create or replace function private.log_decision_option_changes()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_decision_id bigint;
  v_workspace_id bigint;
begin
  v_decision_id := case when tg_op = 'DELETE' then old.decision_id else new.decision_id end;

  select d.workspace_id
  into v_workspace_id
  from public.decisions d
  where d.id = v_decision_id;

  if v_workspace_id is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    perform private.record_decision_activity(
      v_workspace_id,
      new.decision_id,
      v_actor,
      'option_added',
      'Added option "' || left(btrim(new.label), 120) || '"',
      jsonb_build_object(
        'option_id', new.id,
        'option_label', left(btrim(new.label), 120)
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.label is distinct from old.label then
      perform private.record_decision_activity(
        v_workspace_id,
        new.decision_id,
        v_actor,
        'option_updated',
        'Renamed option from "' || left(btrim(old.label), 80) || '" to "' || left(btrim(new.label), 80) || '"',
        jsonb_build_object(
          'option_id', new.id,
          'old_label', left(btrim(old.label), 120),
          'new_label', left(btrim(new.label), 120)
        )
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    perform private.record_decision_activity(
      v_workspace_id,
      old.decision_id,
      v_actor,
      'option_removed',
      'Removed option "' || left(btrim(old.label), 120) || '"',
      jsonb_build_object(
        'option_id', old.id,
        'option_label', left(btrim(old.label), 120)
      )
    );
    return old;
  end if;

  return null;
end;
$$;

revoke all on function private.log_decision_option_changes() from public, anon, authenticated;

drop trigger if exists trg_log_decision_option_changes on public.decision_options;
create trigger trg_log_decision_option_changes
  after insert or update or delete on public.decision_options
  for each row execute function private.log_decision_option_changes();

-- 5c. public.evidence
create or replace function private.log_evidence_changes()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    perform private.record_decision_activity(
      new.workspace_id,
      new.decision_id,
      coalesce(v_actor, new.created_by),
      'evidence_added',
      'Added evidence "' || left(btrim(new.title), 120) || '"',
      jsonb_build_object(
        'evidence_id', new.id,
        'title', left(btrim(new.title), 120)
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.title is distinct from old.title
       or new.description is distinct from old.description
       or new.source_urls is distinct from old.source_urls then
      perform private.record_decision_activity(
        new.workspace_id,
        new.decision_id,
        coalesce(v_actor, new.created_by),
        'evidence_updated',
        'Updated evidence "' || left(btrim(new.title), 120) || '"',
        jsonb_build_object(
          'evidence_id', new.id,
          'title', left(btrim(new.title), 120)
        )
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    perform private.record_decision_activity(
      old.workspace_id,
      old.decision_id,
      coalesce(v_actor, old.created_by),
      'evidence_removed',
      'Removed evidence "' || left(btrim(old.title), 120) || '"',
      jsonb_build_object(
        'evidence_id', old.id,
        'title', left(btrim(old.title), 120)
      )
    );
    return old;
  end if;

  return null;
end;
$$;

revoke all on function private.log_evidence_changes() from public, anon, authenticated;

drop trigger if exists trg_log_evidence_changes on public.evidence;
create trigger trg_log_evidence_changes
  after insert or update or delete on public.evidence
  for each row execute function private.log_evidence_changes();

-- 5d. public.decision_option_points (Pros & Cons)
create or replace function private.log_option_point_changes()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_option_id bigint;
  v_option_label text;
  v_type_label text;
begin
  v_option_id := case when tg_op = 'DELETE' then old.decision_option_id else new.decision_option_id end;

  select opt.label
  into v_option_label
  from public.decision_options opt
  where opt.id = v_option_id;

  if tg_op = 'INSERT' then
    v_type_label := case when new.type = 'pro' then 'Pro' else 'Con' end;
    perform private.record_decision_activity(
      new.workspace_id,
      new.decision_id,
      coalesce(v_actor, new.created_by),
      'option_point_added',
      'Added ' || v_type_label || coalesce(' for "' || left(btrim(v_option_label), 80) || '"', ''),
      jsonb_build_object(
        'point_id', new.id,
        'option_id', new.decision_option_id,
        'point_type', new.type,
        'option_label', left(btrim(coalesce(v_option_label, '')), 120)
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.content is distinct from old.content or new.type is distinct from old.type then
      v_type_label := case when new.type = 'pro' then 'Pro' else 'Con' end;
      perform private.record_decision_activity(
        new.workspace_id,
        new.decision_id,
        coalesce(v_actor, new.created_by),
        'option_point_updated',
        'Updated ' || v_type_label || coalesce(' for "' || left(btrim(v_option_label), 80) || '"', ''),
        jsonb_build_object(
          'point_id', new.id,
          'option_id', new.decision_option_id,
          'point_type', new.type,
          'option_label', left(btrim(coalesce(v_option_label, '')), 120)
        )
      );
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_type_label := case when old.type = 'pro' then 'Pro' else 'Con' end;
    perform private.record_decision_activity(
      old.workspace_id,
      old.decision_id,
      coalesce(v_actor, old.created_by),
      'option_point_removed',
      'Removed ' || v_type_label || coalesce(' from "' || left(btrim(v_option_label), 80) || '"', ''),
      jsonb_build_object(
        'point_id', old.id,
        'option_id', old.decision_option_id,
        'point_type', old.type,
        'option_label', left(btrim(coalesce(v_option_label, '')), 120)
      )
    );
    return old;
  end if;

  return null;
end;
$$;

revoke all on function private.log_option_point_changes() from public, anon, authenticated;

drop trigger if exists trg_log_option_point_changes on public.decision_option_points;
create trigger trg_log_option_point_changes
  after insert or update or delete on public.decision_option_points
  for each row execute function private.log_option_point_changes();

-- 5e. public.decision_finalizations
create or replace function private.log_decision_finalization_changes()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    perform private.record_decision_activity(
      new.workspace_id,
      new.decision_id,
      coalesce(v_actor, new.finalized_by),
      'decision_finalized',
      'Finalized decision with "' || left(btrim(new.selected_option_label), 120) || '"',
      jsonb_build_object(
        'finalization_id', new.id,
        'selected_option_id', new.selected_option_id,
        'selected_option_label', left(btrim(new.selected_option_label), 120)
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.is_active = true and new.is_active = false then
      perform private.record_decision_activity(
        new.workspace_id,
        new.decision_id,
        coalesce(v_actor, new.reopened_by),
        'decision_reopened',
        'Reopened finalized decision (previous outcome: "' || left(btrim(old.selected_option_label), 100) || '")',
        jsonb_build_object(
          'finalization_id', new.id,
          'previous_option_label', left(btrim(old.selected_option_label), 120)
        )
      );
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke all on function private.log_decision_finalization_changes() from public, anon, authenticated;

drop trigger if exists trg_log_decision_finalization_changes on public.decision_finalizations;
create trigger trg_log_decision_finalization_changes
  after insert or update on public.decision_finalizations
  for each row execute function private.log_decision_finalization_changes();

-- 5f. public.action_items
create or replace function private.log_action_item_changes()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_summary text;
begin
  if tg_op = 'INSERT' then
    perform private.record_decision_activity(
      new.workspace_id,
      new.decision_id,
      coalesce(v_actor, new.created_by),
      'action_item_created',
      case
        when new.assigned_to is not null then
          'Created & assigned action item "' || left(btrim(new.title), 120) || '"'
        else
          'Created action item "' || left(btrim(new.title), 120) || '"'
      end,
      jsonb_build_object(
        'action_item_id', new.id,
        'title', left(btrim(new.title), 120),
        'assigned_to', new.assigned_to,
        'priority', new.priority,
        'status', new.status
      )
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Ignore internal ON DELETE SET NULL referential cascades when a user is deleted
    if pg_trigger_depth() >= 2
       and new.title is not distinct from old.title
       and new.description is not distinct from old.description
       and new.priority is not distinct from old.priority
       and new.status is not distinct from old.status
       and new.due_date is not distinct from old.due_date
       and new.updated_at is not distinct from old.updated_at then
      return new;
    end if;

    if new.status = 'completed' and old.status is distinct from 'completed' then
      perform private.record_decision_activity(
        new.workspace_id,
        new.decision_id,
        v_actor,
        'action_item_completed',
        'Completed action item "' || left(btrim(new.title), 120) || '"',
        jsonb_build_object(
          'action_item_id', new.id,
          'title', left(btrim(new.title), 120),
          'assigned_to', new.assigned_to,
          'status', new.status
        )
      );
      return new;
    end if;

    if new.title is distinct from old.title
       or new.description is distinct from old.description
       or new.assigned_to is distinct from old.assigned_to
       or new.priority is distinct from old.priority
       or new.status is distinct from old.status
       or new.due_date is distinct from old.due_date then
      if new.assigned_to is distinct from old.assigned_to then
        v_summary := case
          when new.assigned_to is null then
            'Unassigned action item "' || left(btrim(new.title), 120) || '"'
          else
            'Assigned action item "' || left(btrim(new.title), 120) || '"'
        end;
      elsif new.status is distinct from old.status then
        v_summary := 'Updated status of "' || left(btrim(new.title), 120) || '" to ' || replace(new.status, '_', ' ');
      else
        v_summary := 'Updated action item "' || left(btrim(new.title), 120) || '"';
      end if;

      perform private.record_decision_activity(
        new.workspace_id,
        new.decision_id,
        v_actor,
        'action_item_updated',
        v_summary,
        jsonb_build_object(
          'action_item_id', new.id,
          'title', left(btrim(new.title), 120),
          'assigned_to', new.assigned_to,
          'priority', new.priority,
          'status', new.status
        )
      );
    end if;

    return new;
  end if;

  if tg_op = 'DELETE' then
    perform private.record_decision_activity(
      old.workspace_id,
      old.decision_id,
      v_actor,
      'action_item_removed',
      'Removed action item "' || left(btrim(old.title), 120) || '"',
      jsonb_build_object(
        'action_item_id', old.id,
        'title', left(btrim(old.title), 120)
      )
    );
    return old;
  end if;

  return null;
end;
$$;

revoke all on function private.log_action_item_changes() from public, anon, authenticated;

drop trigger if exists trg_log_action_item_changes on public.action_items;
create trigger trg_log_action_item_changes
  after insert or update or delete on public.action_items
  for each row execute function private.log_action_item_changes();

-- 6. Idempotent Backfill for Existing Decisions & Milestones
insert into public.decision_activities (
  workspace_id,
  decision_id,
  actor_id,
  activity_type,
  summary,
  metadata,
  created_at
)
select
  d.workspace_id,
  d.id,
  d.created_by,
  'decision_created',
  'Created decision "' || left(btrim(d.title), 120) || '"',
  jsonb_build_object(
    'title', left(btrim(d.title), 120),
    'status', d.status,
    'backfilled', true
  ),
  d.created_at
from public.decisions d
where not exists (
  select 1
  from public.decision_activities a
  where a.decision_id = d.id
    and a.activity_type = 'decision_created'
);

insert into public.decision_activities (
  workspace_id,
  decision_id,
  actor_id,
  activity_type,
  summary,
  metadata,
  created_at
)
select
  e.workspace_id,
  e.decision_id,
  e.created_by,
  'evidence_added',
  'Added evidence "' || left(btrim(e.title), 120) || '"',
  jsonb_build_object(
    'evidence_id', e.id,
    'title', left(btrim(e.title), 120),
    'backfilled', true
  ),
  e.created_at
from public.evidence e
where not exists (
  select 1
  from public.decision_activities a
  where a.decision_id = e.decision_id
    and a.activity_type = 'evidence_added'
    and a.metadata ->> 'evidence_id' = e.id::text
);

insert into public.decision_activities (
  workspace_id,
  decision_id,
  actor_id,
  activity_type,
  summary,
  metadata,
  created_at
)
select
  p.workspace_id,
  p.decision_id,
  p.created_by,
  'option_point_added',
  'Added ' || case when p.type = 'pro' then 'Pro' else 'Con' end || coalesce(' for "' || left(btrim(opt.label), 80) || '"', ''),
  jsonb_build_object(
    'point_id', p.id,
    'option_id', p.decision_option_id,
    'point_type', p.type,
    'option_label', left(btrim(coalesce(opt.label, '')), 120),
    'backfilled', true
  ),
  p.created_at
from public.decision_option_points p
left join public.decision_options opt on opt.id = p.decision_option_id
where not exists (
  select 1
  from public.decision_activities a
  where a.decision_id = p.decision_id
    and a.activity_type = 'option_point_added'
    and a.metadata ->> 'point_id' = p.id::text
);

insert into public.decision_activities (
  workspace_id,
  decision_id,
  actor_id,
  activity_type,
  summary,
  metadata,
  created_at
)
select
  df.workspace_id,
  df.decision_id,
  df.finalized_by,
  'decision_finalized',
  'Finalized decision with "' || left(btrim(df.selected_option_label), 120) || '"',
  jsonb_build_object(
    'finalization_id', df.id,
    'selected_option_id', df.selected_option_id,
    'selected_option_label', left(btrim(df.selected_option_label), 120),
    'backfilled', true
  ),
  df.finalized_at
from public.decision_finalizations df
where not exists (
  select 1
  from public.decision_activities a
  where a.decision_id = df.decision_id
    and a.activity_type = 'decision_finalized'
    and a.metadata ->> 'finalization_id' = df.id::text
);

insert into public.decision_activities (
  workspace_id,
  decision_id,
  actor_id,
  activity_type,
  summary,
  metadata,
  created_at
)
select
  df.workspace_id,
  df.decision_id,
  df.reopened_by,
  'decision_reopened',
  'Reopened finalized decision (previous outcome: "' || left(btrim(df.selected_option_label), 100) || '")',
  jsonb_build_object(
    'finalization_id', df.id,
    'previous_option_label', left(btrim(df.selected_option_label), 120),
    'backfilled', true
  ),
  df.reopened_at
from public.decision_finalizations df
where df.is_active = false
  and df.reopened_at is not null
  and not exists (
    select 1
    from public.decision_activities a
    where a.decision_id = df.decision_id
      and a.activity_type = 'decision_reopened'
      and a.metadata ->> 'finalization_id' = df.id::text
  );

insert into public.decision_activities (
  workspace_id,
  decision_id,
  actor_id,
  activity_type,
  summary,
  metadata,
  created_at
)
select
  ai.workspace_id,
  ai.decision_id,
  ai.created_by,
  'action_item_created',
  case
    when ai.assigned_to is not null then
      'Created & assigned action item "' || left(btrim(ai.title), 120) || '"'
    else
      'Created action item "' || left(btrim(ai.title), 120) || '"'
  end,
  jsonb_build_object(
    'action_item_id', ai.id,
    'title', left(btrim(ai.title), 120),
    'assigned_to', ai.assigned_to,
    'priority', ai.priority,
    'status', ai.status,
    'backfilled', true
  ),
  ai.created_at
from public.action_items ai
where not exists (
  select 1
  from public.decision_activities a
  where a.decision_id = ai.decision_id
    and a.activity_type = 'action_item_created'
    and a.metadata ->> 'action_item_id' = ai.id::text
);
