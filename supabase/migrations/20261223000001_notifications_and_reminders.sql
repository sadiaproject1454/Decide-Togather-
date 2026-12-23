-- ============================================================================
-- Phase 6.6.8 (Draft): In-App Notifications, Reminders & Preferences
-- Features & Security Guarantees:
--   1. Additive public.notification_preferences and public.notifications tables
--      with strict CHECK constraints, composite FK integrity, and partial indexes.
--   2. Strict RLS & column-level least-privilege grants:
--      - Direct INSERT on public.notifications is revoked from all client roles.
--      - Authenticated users may SELECT/DELETE only their own visible rows
--        and UPDATE strictly the read_at column on their own rows.
--      - Removed workspace members immediately lose visibility of workspace
--        notifications via RLS and an AFTER DELETE cleanup trigger.
--   3. Event-driven AFTER triggers (SECURITY DEFINER, empty search_path) enqueue
--      notifications atomically for workspace invitations (verified existing
--      users only, NEVER storing tokens or token_hash), new decisions, action
--      item assignments, and decision finalizations while honoring user prefs.
--   4. Idempotent public.sync_my_deadline_reminders() RPC creates per-caller
--      voting-deadline, due-today, and overdue task reminders with unique
--      dedupe keys (ON CONFLICT DO NOTHING) while preserving Secret Ballot
--      privacy (checks only auth.uid()'s own decision_votes row).
--   5. Includes pre-application and post-application verification queries at end
--      (commented out so applying this file does not run diagnostic queries).
-- ============================================================================

-- 1. Notification Preferences Table (One Row Per User)
create table if not exists public.notification_preferences (
  user_id uuid primary key references public.users(id) on delete cascade,
  in_app_invitations boolean not null default true,
  in_app_new_decisions boolean not null default true,
  in_app_voting_reminders boolean not null default true,
  in_app_task_assignments boolean not null default true,
  in_app_task_reminders boolean not null default true,
  in_app_decision_finalizations boolean not null default true,
  reminder_lead_hours integer not null default 24 check (reminder_lead_hours in (12, 24, 48)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Backfill default notification preferences safely for existing users
insert into public.notification_preferences (user_id)
select u.id
from public.users u
on conflict (user_id) do nothing;

-- Auto-initialize preferences whenever a new public.users row is created
create or replace function private.init_user_notification_preferences()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'INSERT'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'users' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

revoke all on function private.init_user_notification_preferences() from public, anon, authenticated;

drop trigger if exists trg_init_user_notification_preferences on public.users;
create trigger trg_init_user_notification_preferences
  after insert on public.users
  for each row execute function private.init_user_notification_preferences();

-- Maintain updated_at and enforce immutable user_id/created_at on preference updates
create or replace function private.protect_notification_preferences()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Notification preference ownership and creation time are immutable.'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.protect_notification_preferences() from public, anon, authenticated;

drop trigger if exists trg_protect_notification_preferences on public.notification_preferences;
create trigger trg_protect_notification_preferences
  before update on public.notification_preferences
  for each row execute function private.protect_notification_preferences();

alter table public.notification_preferences enable row level security;

revoke all on public.notification_preferences from public, anon, authenticated;
grant select on public.notification_preferences to authenticated;
grant insert (
  user_id,
  in_app_invitations,
  in_app_new_decisions,
  in_app_voting_reminders,
  in_app_task_assignments,
  in_app_task_reminders,
  in_app_decision_finalizations,
  reminder_lead_hours
) on public.notification_preferences to authenticated;
grant update (
  in_app_invitations,
  in_app_new_decisions,
  in_app_voting_reminders,
  in_app_task_assignments,
  in_app_task_reminders,
  in_app_decision_finalizations,
  reminder_lead_hours
) on public.notification_preferences to authenticated;

drop policy if exists "Users can view their own notification preferences" on public.notification_preferences;
create policy "Users can view their own notification preferences"
  on public.notification_preferences for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can insert their own notification preferences" on public.notification_preferences;
create policy "Users can insert their own notification preferences"
  on public.notification_preferences for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can update their own notification preferences" on public.notification_preferences;
create policy "Users can update their own notification preferences"
  on public.notification_preferences for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 2. Notifications Table
--    Ensure decisions(id, workspace_id) unique constraint exists for composite FK.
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

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references public.users(id) on delete cascade,
  workspace_id bigint references public.workspaces(id) on delete cascade,
  decision_id bigint references public.decisions(id) on delete cascade,
  action_item_id bigint references public.action_items(id) on delete cascade,
  invitation_id bigint references public.workspace_invitations(id) on delete cascade,
  actor_id uuid references public.users(id) on delete set null,
  notification_type text not null check (
    notification_type in (
      'workspace_invitation',
      'decision_created',
      'voting_deadline_reminder',
      'action_item_assigned',
      'task_due_reminder',
      'task_overdue',
      'decision_finalized'
    )
  ),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  body text not null default '' check (char_length(body) <= 500),
  target_path text not null default '/notifications' check (
    target_path ~ '^/[a-zA-Z0-9/_?=&-]*$'
    and position('//' in target_path) = 0
  ),
  metadata jsonb not null default '{}'::jsonb check (
    jsonb_typeof(metadata) = 'object'
    and not (metadata ? 'token')
    and not (metadata ? 'token_hash')
  ),
  dedupe_key text check (
    dedupe_key is null or char_length(btrim(dedupe_key)) between 3 and 160
  ),
  read_at timestamptz,
  created_at timestamptz not null default now(),

  constraint notifications_decision_workspace_fkey
    foreign key (decision_id, workspace_id)
    references public.decisions(id, workspace_id)
    on delete cascade
);

-- Indexes for fast unread counting, Notification Center pagination, FK cascades, and deduplication
create index if not exists notifications_recipient_unread_idx
  on public.notifications (recipient_id, created_at desc, id desc)
  where read_at is null;

create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc, id desc);

create index if not exists notifications_workspace_id_idx
  on public.notifications (workspace_id);

create index if not exists notifications_decision_id_idx
  on public.notifications (decision_id);

create index if not exists notifications_action_item_id_idx
  on public.notifications (action_item_id);

create index if not exists notifications_invitation_id_idx
  on public.notifications (invitation_id);

create index if not exists notifications_actor_id_idx
  on public.notifications (actor_id);

create unique index if not exists notifications_recipient_dedupe_uidx
  on public.notifications (recipient_id, dedupe_key)
  where dedupe_key is not null;

-- 3. Visibility Helper, Update Integrity Trigger & Least-Privilege RLS
create or replace function private.can_view_notification(
  p_recipient_id uuid,
  p_workspace_id bigint,
  p_notification_type text,
  p_invitation_id bigint
)
returns boolean
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_auth_email text;
  v_confirmed_at timestamptz;
begin
  if v_caller is null or p_recipient_id is distinct from v_caller then
    return false;
  end if;

  if p_workspace_id is null then
    return true;
  end if;

  if (select private.is_workspace_member(p_workspace_id)) then
    return true;
  end if;

  -- Pending verified-email invitees may view their own workspace_invitation alert
  -- prior to accepting, without leaking anything once revoked, expired, or accepted.
  if p_notification_type = 'workspace_invitation' and p_invitation_id is not null then
    select u.email, u.email_confirmed_at
    into v_auth_email, v_confirmed_at
    from auth.users u
    where u.id = v_caller;

    if v_auth_email is null or v_confirmed_at is null then
      return false;
    end if;

    return exists (
      select 1
      from public.workspace_invitations wi
      where wi.id = p_invitation_id
        and wi.workspace_id = p_workspace_id
        and wi.status = 'pending'
        and wi.expires_at > now()
        and wi.invited_email = lower(btrim(v_auth_email))
    );
  end if;

  return false;
end;
$$;

revoke all on function private.can_view_notification(uuid, bigint, text, bigint) from public, anon;
grant execute on function private.can_view_notification(uuid, bigint, text, bigint) to authenticated;

-- Depth-guarded helper strictly for verifying ON DELETE SET NULL referential
-- actions when an actor's public.users row is deleted.
create or replace function private.is_notification_actor_deleted(p_actor_id uuid)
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

  return p_actor_id is not null and not exists (
    select 1
    from public.users u
    where u.id = p_actor_id
  );
end;
$$;

revoke all on function private.is_notification_actor_deleted(uuid) from public, anon;
grant execute on function private.is_notification_actor_deleted(uuid) to authenticated;

-- Protect notification content immutability while permitting:
--   a) PostgreSQL ON DELETE SET NULL referential updates on actor_id
--   b) Trusted trigger read_at auto-resolution
--   c) Direct authenticated updates strictly to read_at
create or replace function private.protect_notification_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
begin
  -- Allow PostgreSQL ON DELETE SET NULL when actor public.users row is deleted
  if not v_is_api_role
     and pg_trigger_depth() >= 2
     and new.actor_id is null
     and old.actor_id is not null
     and new.id = old.id
     and new.recipient_id = old.recipient_id
     and new.workspace_id is not distinct from old.workspace_id
     and new.decision_id is not distinct from old.decision_id
     and new.action_item_id is not distinct from old.action_item_id
     and new.invitation_id is not distinct from old.invitation_id
     and new.notification_type = old.notification_type
     and new.title = old.title
     and new.body = old.body
     and new.target_path = old.target_path
     and new.metadata is not distinct from old.metadata
     and new.dedupe_key is not distinct from old.dedupe_key
     and new.read_at is not distinct from old.read_at
     and new.created_at = old.created_at
     and (select private.is_notification_actor_deleted(old.actor_id)) then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.recipient_id is distinct from old.recipient_id
     or new.workspace_id is distinct from old.workspace_id
     or new.decision_id is distinct from old.decision_id
     or new.action_item_id is distinct from old.action_item_id
     or new.invitation_id is distinct from old.invitation_id
     or new.actor_id is distinct from old.actor_id
     or new.notification_type is distinct from old.notification_type
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.target_path is distinct from old.target_path
     or new.metadata is distinct from old.metadata
     or new.dedupe_key is distinct from old.dedupe_key
     or new.created_at is distinct from old.created_at then
    raise exception 'Notification content and metadata are immutable.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function private.protect_notification_integrity() from public, anon, authenticated;

drop trigger if exists trg_protect_notification_integrity on public.notifications;
create trigger trg_protect_notification_integrity
  before update on public.notifications
  for each row execute function private.protect_notification_integrity();

alter table public.notifications enable row level security;

revoke all on public.notifications from public, anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

drop policy if exists "Users can view their own accessible notifications" on public.notifications;
create policy "Users can view their own accessible notifications"
  on public.notifications for select
  to authenticated
  using (
    (select private.can_view_notification(recipient_id, workspace_id, notification_type, invitation_id))
  );

drop policy if exists "Users can update read state on their own notifications" on public.notifications;
create policy "Users can update read state on their own notifications"
  on public.notifications for update
  to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

drop policy if exists "Users can delete their own notifications" on public.notifications;
create policy "Users can delete their own notifications"
  on public.notifications for delete
  to authenticated
  using (recipient_id = (select auth.uid()));

-- 4. Private Enqueue Helper (Trigger-Only, Preference-Aware & Race-Safe)
create or replace function private.enqueue_notification(
  p_recipient_id uuid,
  p_workspace_id bigint,
  p_decision_id bigint,
  p_action_item_id bigint,
  p_invitation_id bigint,
  p_actor_id uuid,
  p_notification_type text,
  p_title text,
  p_body text,
  p_target_path text,
  p_metadata jsonb default '{}'::jsonb,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_safe_actor uuid;
  v_pref public.notification_preferences%rowtype;
  v_enabled boolean := true;
  v_clean_title text := left(btrim(coalesce(p_title, '')), 160);
  v_clean_body text := left(coalesce(p_body, ''), 500);
  v_safe_path text := coalesce(p_target_path, '/notifications');
begin
  if pg_trigger_depth() < 1 then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  if p_recipient_id is null then
    return;
  end if;

  if not exists (
    select 1
    from public.users u
    where u.id = p_recipient_id
  ) then
    return;
  end if;

  select *
  into v_pref
  from public.notification_preferences np
  where np.user_id = p_recipient_id;

  if found then
    case p_notification_type
      when 'workspace_invitation' then v_enabled := v_pref.in_app_invitations;
      when 'decision_created' then v_enabled := v_pref.in_app_new_decisions;
      when 'voting_deadline_reminder' then v_enabled := v_pref.in_app_voting_reminders;
      when 'action_item_assigned' then v_enabled := v_pref.in_app_task_assignments;
      when 'task_due_reminder' then v_enabled := v_pref.in_app_task_reminders;
      when 'task_overdue' then v_enabled := v_pref.in_app_task_reminders;
      when 'decision_finalized' then v_enabled := v_pref.in_app_decision_finalizations;
      else v_enabled := false;
    end case;
  end if;

  if not v_enabled then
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

  if char_length(v_clean_title) < 2 then
    v_clean_title := 'Workspace update';
  end if;

  if v_safe_path !~ '^/[a-zA-Z0-9/_?=&-]*$' or position('//' in v_safe_path) > 0 then
    v_safe_path := '/notifications';
  end if;

  insert into public.notifications (
    recipient_id,
    workspace_id,
    decision_id,
    action_item_id,
    invitation_id,
    actor_id,
    notification_type,
    title,
    body,
    target_path,
    metadata,
    dedupe_key
  )
  values (
    p_recipient_id,
    p_workspace_id,
    p_decision_id,
    p_action_item_id,
    p_invitation_id,
    v_safe_actor,
    p_notification_type,
    v_clean_title,
    v_clean_body,
    v_safe_path,
    coalesce(p_metadata, '{}'::jsonb) - 'token' - 'token_hash',
    case
      when p_dedupe_key is null or char_length(btrim(p_dedupe_key)) < 3 then null
      else left(btrim(p_dedupe_key), 160)
    end
  )
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null
  do nothing;
end;
$$;

revoke all on function private.enqueue_notification(uuid, bigint, bigint, bigint, bigint, uuid, text, text, text, text, jsonb, text) from public, anon, authenticated;

-- 5. Event-Driven Notification Triggers
-- 5a. Workspace Invitations (Verified Existing Recipients Only; Never Stores Tokens)
create or replace function private.notify_workspace_invitation_events()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_recipient_id uuid;
  v_workspace_name text;
  v_role_label text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    select au.id
    into v_recipient_id
    from auth.users au
    join public.users pu on pu.id = au.id
    where lower(btrim(au.email)) = new.invited_email
      and au.email_confirmed_at is not null
    limit 1;

    if v_recipient_id is null then
      return new;
    end if;

    select w.name
    into v_workspace_name
    from public.workspaces w
    where w.id = new.workspace_id;

    v_role_label := case when new.role = 'admin' then 'Admin' else 'Member' end;

    perform private.enqueue_notification(
      v_recipient_id,
      new.workspace_id,
      null,
      null,
      new.id,
      coalesce((select auth.uid()), new.invited_by),
      'workspace_invitation',
      'Invitation to "' || left(btrim(coalesce(v_workspace_name, 'Workspace')), 90) || '"',
      'You have a pending ' || v_role_label || ' invitation. Open the invitation link shared with you to join.',
      '/workspaces',
      jsonb_build_object(
        'workspace_id', new.workspace_id,
        'workspace_name', left(btrim(coalesce(v_workspace_name, 'Workspace')), 120),
        'role', new.role
      ),
      'inv:' || new.id::text
    );
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'pending' and new.status <> 'pending' then
    if new.status = 'accepted' then
      update public.notifications
      set read_at = coalesce(read_at, now())
      where invitation_id = new.id
        and notification_type = 'workspace_invitation'
        and read_at is null;
    else
      delete from public.notifications
      where invitation_id = new.id
        and notification_type = 'workspace_invitation';
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke all on function private.notify_workspace_invitation_events() from public, anon, authenticated;

drop trigger if exists trg_notify_workspace_invitation_events on public.workspace_invitations;
create trigger trg_notify_workspace_invitation_events
  after insert or update on public.workspace_invitations
  for each row execute function private.notify_workspace_invitation_events();

-- 5b. New Decision Notifications (Set-Based Fan-Out to Workspace Members Except Creator)
create or replace function private.notify_new_decision()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := coalesce((select auth.uid()), new.created_by);
  v_workspace_name text;
begin
  select w.name
  into v_workspace_name
  from public.workspaces w
  where w.id = new.workspace_id;

  insert into public.notifications (
    recipient_id,
    workspace_id,
    decision_id,
    actor_id,
    notification_type,
    title,
    body,
    target_path,
    metadata,
    dedupe_key
  )
  select
    recipients.user_id,
    new.workspace_id,
    new.id,
    case
      when v_actor is not null and exists (select 1 from public.users u where u.id = v_actor)
      then v_actor
      else null
    end,
    'decision_created',
    'New decision in ' || left(btrim(coalesce(v_workspace_name, 'Workspace')), 80),
    '"' || left(btrim(new.title), 140) || '" was created for team input.',
    '/decisions/' || new.id::text,
    jsonb_build_object(
      'workspace_id', new.workspace_id,
      'decision_id', new.id,
      'decision_title', left(btrim(new.title), 120),
      'status', new.status
    ),
    'dec_new:' || new.id::text
  from (
    select w.owner_id as user_id
    from public.workspaces w
    where w.id = new.workspace_id
    union
    select wm.user_id
    from public.workspace_members wm
    where wm.workspace_id = new.workspace_id
  ) recipients
  join public.users u on u.id = recipients.user_id
  left join public.notification_preferences np on np.user_id = recipients.user_id
  where recipients.user_id is distinct from v_actor
    and coalesce(np.in_app_new_decisions, true) = true
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null
  do nothing;

  return new;
end;
$$;

revoke all on function private.notify_new_decision() from public, anon, authenticated;

drop trigger if exists trg_notify_new_decision on public.decisions;
create trigger trg_notify_new_decision
  after insert on public.decisions
  for each row execute function private.notify_new_decision();

-- 5c. Action Item Assignment & Completion Auto-Read Cleanup
create or replace function private.notify_action_item_events()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_workspace_name text;
  v_due_text text := '';
begin
  if tg_op = 'INSERT' then
    v_actor := coalesce(v_actor, new.created_by);
    if new.assigned_to is not null and new.assigned_to is distinct from v_actor then
      select w.name
      into v_workspace_name
      from public.workspaces w
      where w.id = new.workspace_id;

      if new.due_date is not null then
        v_due_text := ' (Due ' || to_char(new.due_date at time zone 'UTC', 'Mon DD, YYYY') || ')';
      end if;

      perform private.enqueue_notification(
        new.assigned_to,
        new.workspace_id,
        new.decision_id,
        new.id,
        null,
        v_actor,
        'action_item_assigned',
        'Task assigned: "' || left(btrim(new.title), 110) || '"',
        'Assigned in ' || left(btrim(coalesce(v_workspace_name, 'Workspace')), 80) || v_due_text || '.',
        '/tasks?workspace=' || new.workspace_id::text,
        jsonb_build_object(
          'workspace_id', new.workspace_id,
          'decision_id', new.decision_id,
          'action_item_id', new.id,
          'priority', new.priority,
          'due_date', new.due_date
        ),
        'task_assign:' || new.id::text || ':' || new.assigned_to::text || ':1'
      );
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Mark open deadline/overdue alerts read when completed
    if new.status = 'completed' and old.status is distinct from 'completed' then
      update public.notifications
      set read_at = coalesce(read_at, now())
      where action_item_id = new.id
        and notification_type in ('task_due_reminder', 'task_overdue')
        and read_at is null;
    end if;

    -- Notify newly assigned member (ignore ON DELETE SET NULL or same assignee)
    if new.assigned_to is not null
       and new.assigned_to is distinct from old.assigned_to
       and new.assigned_to is distinct from v_actor then
      select w.name
      into v_workspace_name
      from public.workspaces w
      where w.id = new.workspace_id;

      if new.due_date is not null then
        v_due_text := ' (Due ' || to_char(new.due_date at time zone 'UTC', 'Mon DD, YYYY') || ')';
      end if;

      perform private.enqueue_notification(
        new.assigned_to,
        new.workspace_id,
        new.decision_id,
        new.id,
        null,
        v_actor,
        'action_item_assigned',
        'Task assigned: "' || left(btrim(new.title), 110) || '"',
        'Assigned to you in ' || left(btrim(coalesce(v_workspace_name, 'Workspace')), 80) || v_due_text || '.',
        '/tasks?workspace=' || new.workspace_id::text,
        jsonb_build_object(
          'workspace_id', new.workspace_id,
          'decision_id', new.decision_id,
          'action_item_id', new.id,
          'priority', new.priority,
          'due_date', new.due_date
        ),
        'task_assign:' || new.id::text || ':' || new.assigned_to::text || ':' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDDHH24MISSUS')
      );
    end if;

    return new;
  end if;

  return new;
end;
$$;

revoke all on function private.notify_action_item_events() from public, anon, authenticated;

drop trigger if exists trg_notify_action_item_events on public.action_items;
create trigger trg_notify_action_item_events
  after insert or update on public.action_items
  for each row execute function private.notify_action_item_events();

-- 5d. Decision Finalization Notifications (Set-Based Fan-Out Except Finalizing Admin)
create or replace function private.notify_decision_finalized()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_actor uuid := coalesce((select auth.uid()), new.finalized_by);
  v_decision_title text;
begin
  if new.is_active is not true then
    return new;
  end if;

  select d.title
  into v_decision_title
  from public.decisions d
  where d.id = new.decision_id;

  -- Mark voting deadline reminders read for this decision
  update public.notifications
  set read_at = coalesce(read_at, now())
  where decision_id = new.decision_id
    and notification_type = 'voting_deadline_reminder'
    and read_at is null;

  insert into public.notifications (
    recipient_id,
    workspace_id,
    decision_id,
    actor_id,
    notification_type,
    title,
    body,
    target_path,
    metadata,
    dedupe_key
  )
  select
    recipients.user_id,
    new.workspace_id,
    new.decision_id,
    case
      when v_actor is not null and exists (select 1 from public.users u where u.id = v_actor)
      then v_actor
      else null
    end,
    'decision_finalized',
    'Decision finalized: "' || left(btrim(coalesce(v_decision_title, 'Decision')), 110) || '"',
    'Final outcome selected: "' || left(btrim(new.selected_option_label), 120) || '".',
    '/decisions/' || new.decision_id::text,
    jsonb_build_object(
      'workspace_id', new.workspace_id,
      'decision_id', new.decision_id,
      'finalization_id', new.id,
      'selected_option_label', left(btrim(new.selected_option_label), 120)
    ),
    'dec_fin:' || new.id::text
  from (
    select w.owner_id as user_id
    from public.workspaces w
    where w.id = new.workspace_id
    union
    select wm.user_id
    from public.workspace_members wm
    where wm.workspace_id = new.workspace_id
  ) recipients
  join public.users u on u.id = recipients.user_id
  left join public.notification_preferences np on np.user_id = recipients.user_id
  where recipients.user_id is distinct from v_actor
    and coalesce(np.in_app_decision_finalizations, true) = true
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null
  do nothing;

  return new;
end;
$$;

revoke all on function private.notify_decision_finalized() from public, anon, authenticated;

drop trigger if exists trg_notify_decision_finalized on public.decision_finalizations;
create trigger trg_notify_decision_finalized
  after insert on public.decision_finalizations
  for each row execute function private.notify_decision_finalized();

-- 5e. Purge Removed Member Notifications (Defense in Depth Alongside RLS)
create or replace function private.cleanup_removed_member_notifications()
returns trigger
language plpgsql
security definer
volatile
set search_path = ''
as $$
begin
  delete from public.notifications
  where recipient_id = old.user_id
    and workspace_id = old.workspace_id
    and notification_type <> 'workspace_invitation';

  return old;
end;
$$;

revoke all on function private.cleanup_removed_member_notifications() from public, anon, authenticated;

drop trigger if exists trg_cleanup_removed_member_notifications on public.workspace_members;
create trigger trg_cleanup_removed_member_notifications
  after delete on public.workspace_members
  for each row execute function private.cleanup_removed_member_notifications();

-- 6. Idempotent Per-User Deadline & Overdue Reminder Synchronization RPC
--    - Evaluates UTC calendar dates matching app/lib/action-items.ts.
--    - Preserves Secret Ballot privacy: checks ONLY the caller's own ballot in
--      public.decision_votes (user_id = auth.uid()), never other users' votes.
--    - Uses UNIQUE (recipient_id, dedupe_key) ON CONFLICT DO NOTHING so concurrent
--      requests never create duplicate reminders.
create or replace function public.sync_my_deadline_reminders()
returns integer
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_pref public.notification_preferences%rowtype;
  v_voting_enabled boolean := true;
  v_task_enabled boolean := true;
  v_lead_hours integer := 24;
  v_now timestamptz := now();
  v_utc_today date := (v_now at time zone 'UTC')::date;
  v_inserted_count integer := 0;
  v_step_count integer := 0;
begin
  if v_caller is null then
    raise exception 'Authentication required.'
      using errcode = '42501';
  end if;

  select *
  into v_pref
  from public.notification_preferences np
  where np.user_id = v_caller;

  if found then
    v_voting_enabled := v_pref.in_app_voting_reminders;
    v_task_enabled := v_pref.in_app_task_reminders;
    v_lead_hours := coalesce(v_pref.reminder_lead_hours, 24);
  end if;

  -- A. Voting deadline reminders (upcoming within lead window or due today UTC,
  --    skipped only if the caller themselves has already voted)
  if v_voting_enabled then
    insert into public.notifications (
      recipient_id,
      workspace_id,
      decision_id,
      notification_type,
      title,
      body,
      target_path,
      metadata,
      dedupe_key
    )
    select
      v_caller,
      d.workspace_id,
      d.id,
      'voting_deadline_reminder',
      'Voting deadline approaching: "' || left(btrim(d.title), 100) || '"',
      case
        when (d.deadline at time zone 'UTC')::date = v_utc_today then
          'Decision deadline is today (' || to_char(d.deadline at time zone 'UTC', 'Mon DD, YYYY') || ' UTC).'
        else
          'Decision deadline is ' || to_char(d.deadline at time zone 'UTC', 'Mon DD, YYYY') || ' UTC.'
      end,
      '/decisions/' || d.id::text,
      jsonb_build_object(
        'workspace_id', d.workspace_id,
        'decision_id', d.id,
        'deadline', d.deadline
      ),
      'dec_due:' || d.id::text || ':' || to_char((d.deadline at time zone 'UTC')::date, 'YYYY-MM-DD')
    from public.decisions d
    where d.deadline is not null
      and d.status in ('open', 'voting')
      and (d.deadline at time zone 'UTC')::date >= v_utc_today
      and d.deadline <= v_now + make_interval(hours => v_lead_hours)
      and (select private.is_workspace_member(d.workspace_id))
      and not exists (
        select 1
        from public.decision_finalizations df
        where df.decision_id = d.id
          and df.is_active = true
      )
      and not exists (
        select 1
        from public.decision_votes dv
        where dv.decision_id = d.id
          and dv.user_id = v_caller
      )
    on conflict (recipient_id, dedupe_key) where dedupe_key is not null
    do nothing;

    get diagnostics v_step_count = row_count;
    v_inserted_count := v_inserted_count + v_step_count;
  end if;

  -- B. Action item due-today & overdue reminders for tasks assigned to caller
  if v_task_enabled then
    insert into public.notifications (
      recipient_id,
      workspace_id,
      decision_id,
      action_item_id,
      notification_type,
      title,
      body,
      target_path,
      metadata,
      dedupe_key
    )
    select
      v_caller,
      ai.workspace_id,
      ai.decision_id,
      ai.id,
      case
        when (ai.due_date at time zone 'UTC')::date < v_utc_today then 'task_overdue'
        else 'task_due_reminder'
      end,
      case
        when (ai.due_date at time zone 'UTC')::date < v_utc_today then
          'Overdue task: "' || left(btrim(ai.title), 110) || '"'
        else
          'Task due today: "' || left(btrim(ai.title), 110) || '"'
      end,
      case
        when (ai.due_date at time zone 'UTC')::date < v_utc_today then
          'Was due on ' || to_char(ai.due_date at time zone 'UTC', 'Mon DD, YYYY') || ' in ' || left(btrim(w.name), 70) || '.'
        else
          'Due today (' || to_char(ai.due_date at time zone 'UTC', 'Mon DD, YYYY') || ') in ' || left(btrim(w.name), 70) || '.'
      end,
      '/tasks?workspace=' || ai.workspace_id::text ||
        case
          when (ai.due_date at time zone 'UTC')::date < v_utc_today then '&deadline=overdue'
          else '&deadline=due_today'
        end,
      jsonb_build_object(
        'workspace_id', ai.workspace_id,
        'decision_id', ai.decision_id,
        'action_item_id', ai.id,
        'due_date', ai.due_date,
        'priority', ai.priority
      ),
      case
        when (ai.due_date at time zone 'UTC')::date < v_utc_today then
          'task_overdue:' || ai.id::text || ':' || to_char((ai.due_date at time zone 'UTC')::date, 'YYYY-MM-DD')
        else
          'task_due:' || ai.id::text || ':' || to_char((ai.due_date at time zone 'UTC')::date, 'YYYY-MM-DD')
      end
    from public.action_items ai
    join public.workspaces w on w.id = ai.workspace_id
    where ai.assigned_to = v_caller
      and ai.status <> 'completed'
      and ai.due_date is not null
      and (ai.due_date at time zone 'UTC')::date <= v_utc_today
      and (select private.is_workspace_member(ai.workspace_id))
    on conflict (recipient_id, dedupe_key) where dedupe_key is not null
    do nothing;

    get diagnostics v_step_count = row_count;
    v_inserted_count := v_inserted_count + v_step_count;
  end if;

  return v_inserted_count;
end;
$$;

revoke all on function public.sync_my_deadline_reminders() from public, anon;
grant execute on function public.sync_my_deadline_reminders() to authenticated;

-- 7. Convenience Bulk Mark-All-Read RPC (SECURITY INVOKER — Enforced by RLS)
create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security invoker
volatile
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_updated integer := 0;
begin
  if v_caller is null then
    raise exception 'Authentication required.'
      using errcode = '42501';
  end if;

  update public.notifications
  set read_at = now()
  where recipient_id = v_caller
    and read_at is null;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- ============================================================================
-- VERIFICATION QUERIES (Read-Only — Do NOT leave uncommented in migration run)
-- ============================================================================
-- Pre-application checks:
--   select table_name from information_schema.tables
--   where table_schema = 'public'
--     and table_name in ('users','workspaces','workspace_members','workspace_invitations','decisions','decision_votes','decision_finalizations','action_items','notifications','notification_preferences');
--
--   select conname from pg_constraint
--   where conrelid = 'public.decisions'::regclass and conname = 'decisions_id_workspace_id_unique';
--
-- Post-application checks:
--   select relname, relrowsecurity from pg_class
--   where relnamespace = 'public'::regnamespace
--     and relname in ('notifications','notification_preferences');
--
--   select grantee, privilege_type, column_name
--   from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'notifications'
--   order by grantee, privilege_type, column_name;
--
--   select tgname, tgenabled, relname
--   from pg_trigger t
--   join pg_class c on c.oid = t.tgrelid
--   where c.relnamespace = 'public'::regnamespace
--     and (
--       tgname like 'trg_%notification%'
--       or tgname like 'trg_notify_%'
--       or tgname like 'trg_cleanup_removed_member%'
--       or tgname like 'trg_init_user_notification%'
--     );
--
--   select proname, prosecdef, proconfig
--   from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname in ('public','private')
--     and (
--       proname like '%notification%'
--       or proname like 'notify_%'
--       or proname in ('sync_my_deadline_reminders','mark_all_notifications_read','can_view_notification','cleanup_removed_member_notifications')
--     );
