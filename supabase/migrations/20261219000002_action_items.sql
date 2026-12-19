-- ============================================================================
-- Phase 6.6.2 (Draft): Action Items & Task Assignment
-- Features & Security Guarantees:
--   1. Additive public.action_items table linked to workspaces & decisions via
--      composite foreign key (decision_id, workspace_id) -> decisions(id, workspace_id).
--   2. Strict constraints for priority ('low', 'medium', 'high'), status
--      ('todo', 'in_progress', 'completed'), title, and description lengths.
--   3. RLS & BEFORE INSERT/UPDATE triggers enforce:
--      - Any workspace member can view workspace action items.
--      - Only Workspace Owners/Admins can create, edit details, assign/reassign
--        (strictly to members of the same workspace), or delete action items.
--      - Assigned workspace members can update task status ('todo', 'in_progress',
--        'completed') on tasks assigned to them, while remaining blocked from
--        changing title, description, priority, due_date, or assignment.
--      - Cross-workspace reads, writes, and task assignments are blocked.
--      - Safe ON DELETE SET NULL handling when a referenced user is deleted.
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

-- 2. Action Items Table
create table if not exists public.action_items (
  id bigint generated always as identity primary key,
  workspace_id bigint not null references public.workspaces(id) on delete cascade,
  decision_id bigint not null references public.decisions(id) on delete cascade,
  title text not null,
  description text not null default '',
  assigned_to uuid references public.users(id) on delete set null,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'completed')),
  due_date timestamptz,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint action_items_decision_workspace_fkey
    foreign key (decision_id, workspace_id)
    references public.decisions(id, workspace_id)
    on delete cascade,
  constraint action_items_title_check
    check (char_length(btrim(title)) between 2 and 200),
  constraint action_items_description_check
    check (char_length(description) <= 2000)
);

-- Indexes for task dashboard filtering, decision details, assignee lookup, and FK cascades
create index if not exists action_items_workspace_status_due_idx
  on public.action_items (workspace_id, status, due_date);

create index if not exists action_items_decision_created_idx
  on public.action_items (decision_id, created_at desc);

create index if not exists action_items_assigned_status_idx
  on public.action_items (assigned_to, status);

create index if not exists action_items_created_by_idx
  on public.action_items (created_by);

-- 3. Private Security Helper Functions
--    Verifies whether target_user_id belongs to ws_id (owner or workspace_members).
--    Prevents cross-workspace user probing outside triggers by requiring caller membership.
create or replace function private.is_user_in_workspace(ws_id bigint, target_user_id uuid)
returns boolean
language sql
security definer
volatile
set search_path = ''
as $$
  select
    ws_id is not null
    and target_user_id is not null
    and (
      pg_trigger_depth() > 0
      or (select private.is_workspace_member(ws_id))
    )
    and (
      exists (
        select 1
        from public.workspaces w
        where w.id = ws_id
          and w.owner_id = target_user_id
      )
      or exists (
        select 1
        from public.workspace_members wm
        where wm.workspace_id = ws_id
          and wm.user_id = target_user_id
      )
    );
$$;

revoke all on function private.is_user_in_workspace(bigint, uuid) from public, anon;
grant execute on function private.is_user_in_workspace(bigint, uuid) to authenticated;

--    Strictly depth-guarded helper to verify PostgreSQL ON DELETE SET NULL
--    referential actions after a referenced public.users row is deleted.
create or replace function private.is_action_item_user_deleted(p_user_id uuid)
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

  return p_user_id is not null and not exists (
    select 1
    from public.users u
    where u.id = p_user_id
  );
end;
$$;

revoke all on function private.is_action_item_user_deleted(uuid) from public, anon;
grant execute on function private.is_action_item_user_deleted(uuid) to authenticated;

-- 4. BEFORE INSERT & BEFORE UPDATE Integrity Triggers
create or replace function private.prepare_action_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_now timestamptz := now();
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'INSERT'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'action_items' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.description := coalesce(new.description, '');
  new.created_at := v_now;
  new.updated_at := v_now;

  if v_is_api_role then
    if v_caller is null or not (select private.is_workspace_admin(new.workspace_id)) then
      raise exception 'Only workspace owners or admins can create action items.'
        using errcode = '42501';
    end if;

    new.created_by := v_caller;
  end if;

  if not exists (
    select 1
    from public.decisions d
    where d.id = new.decision_id
      and d.workspace_id = new.workspace_id
  ) then
    raise exception 'Action item decision does not belong to the target workspace.'
      using errcode = '22023';
  end if;

  if new.assigned_to is not null
     and not (select private.is_user_in_workspace(new.workspace_id, new.assigned_to)) then
    raise exception 'Assigned user must be a member of the same workspace.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_action_item() from public, anon, authenticated;

drop trigger if exists trg_prepare_action_item on public.action_items;
create trigger trg_prepare_action_item
  before insert on public.action_items
  for each row execute function private.prepare_action_item();

create or replace function private.protect_action_item_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_is_admin boolean := false;
  v_common_immutable boolean;
begin
  v_common_immutable :=
    new.id is not distinct from old.id
    and new.workspace_id is not distinct from old.workspace_id
    and new.decision_id is not distinct from old.decision_id
    and new.title is not distinct from old.title
    and new.description is not distinct from old.description
    and new.priority is not distinct from old.priority
    and new.status is not distinct from old.status
    and new.due_date is not distinct from old.due_date
    and new.created_at is not distinct from old.created_at
    and new.updated_at is not distinct from old.updated_at;

  -- Allow PostgreSQL ON DELETE SET NULL referential actions when a referenced
  -- user account is deleted (checked at depth >= 2 with deleted parent verification).
  if pg_trigger_depth() >= 2 and v_common_immutable then
    if new.assigned_to is null
       and old.assigned_to is not null
       and new.created_by is not distinct from old.created_by
       and (select private.is_action_item_user_deleted(old.assigned_to)) then
      return new;
    end if;

    if new.created_by is null
       and old.created_by is not null
       and new.assigned_to is not distinct from old.assigned_to
       and (select private.is_action_item_user_deleted(old.created_by)) then
      return new;
    end if;
  end if;

  if new.id is distinct from old.id
     or new.workspace_id is distinct from old.workspace_id
     or new.decision_id is distinct from old.decision_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Action item ownership and identity fields are immutable.'
      using errcode = '42501';
  end if;

  new.title := btrim(coalesce(new.title, ''));
  new.description := coalesce(new.description, '');

  if v_is_api_role then
    if v_caller is null or not (select private.is_workspace_member(old.workspace_id)) then
      raise exception 'Only workspace members can modify workspace action items.'
        using errcode = '42501';
    end if;

    v_is_admin := (select private.is_workspace_admin(old.workspace_id));

    if not v_is_admin then
      if old.assigned_to is distinct from v_caller then
        raise exception 'Only workspace admins or the assigned member can update this task.'
          using errcode = '42501';
      end if;

      if new.title is distinct from old.title
         or new.description is distinct from old.description
         or new.priority is distinct from old.priority
         or new.due_date is distinct from old.due_date
         or new.assigned_to is distinct from old.assigned_to then
        raise exception 'Only workspace owners or admins can modify task details, priority, due date, or assignment.'
          using errcode = '42501';
      end if;
    end if;
  end if;

  if new.assigned_to is not null
     and new.assigned_to is distinct from old.assigned_to
     and not (select private.is_user_in_workspace(old.workspace_id, new.assigned_to)) then
    raise exception 'Assigned user must be a member of the same workspace.'
      using errcode = '22023';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.protect_action_item_integrity() from public, anon, authenticated;

drop trigger if exists trg_protect_action_item_integrity on public.action_items;
create trigger trg_protect_action_item_integrity
  before update on public.action_items
  for each row execute function private.protect_action_item_integrity();

-- 5. RLS & Least-Privilege Grants on public.action_items
alter table public.action_items enable row level security;

revoke all on public.action_items from public, anon, authenticated;
grant select, insert, update, delete on public.action_items to authenticated;
grant usage, select on sequence public.action_items_id_seq to authenticated;

drop policy if exists "Workspace members can view action items" on public.action_items;
create policy "Workspace members can view action items"
  on public.action_items for select
  to authenticated
  using ((select private.is_workspace_member(workspace_id)));

drop policy if exists "Workspace admins can create action items" on public.action_items;
create policy "Workspace admins can create action items"
  on public.action_items for insert
  to authenticated
  with check (
    created_by = (select auth.uid())
    and (select private.is_workspace_admin(workspace_id))
    and (
      assigned_to is null
      or (select private.is_user_in_workspace(workspace_id, assigned_to))
    )
    and exists (
      select 1
      from public.decisions d
      where d.id = decision_id
        and d.workspace_id = action_items.workspace_id
    )
  );

drop policy if exists "Workspace admins or assigned members can update action items" on public.action_items;
create policy "Workspace admins or assigned members can update action items"
  on public.action_items for update
  to authenticated
  using (
    (select private.is_workspace_member(workspace_id))
    and (
      (select private.is_workspace_admin(workspace_id))
      or assigned_to = (select auth.uid())
    )
  )
  with check (
    (select private.is_workspace_member(workspace_id))
    and (
      (select private.is_workspace_admin(workspace_id))
      or assigned_to = (select auth.uid())
    )
  );

drop policy if exists "Workspace admins can delete action items" on public.action_items;
create policy "Workspace admins can delete action items"
  on public.action_items for delete
  to authenticated
  using ((select private.is_workspace_admin(workspace_id)));
