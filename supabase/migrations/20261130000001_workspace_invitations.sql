-- ============================================================================
-- Phase 6.2.1 (Draft): Secure Token-Based Workspace Invitations
-- NOTE: Draft migration only. Do NOT drop add_workspace_member_by_email until
-- Phase 6.2 actions, UI, and end-to-end verification are complete.
-- ============================================================================

-- 1. Workspace Invitations Table
create table if not exists public.workspace_invitations (
  id bigint generated always as identity primary key,
  workspace_id bigint not null references public.workspaces(id) on delete cascade,
  invited_email text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  token_hash text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references public.users(id) on delete set null,
  accepted_by uuid references public.users(id) on delete set null,
  revoked_by uuid references public.users(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),

  constraint workspace_invitations_email_format_check
    check (
      invited_email = lower(btrim(invited_email))
      and char_length(invited_email) between 3 and 254
      and invited_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ),
  constraint workspace_invitations_token_hash_format_check
    check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint workspace_invitations_expiry_after_created_check
    check (expires_at > created_at),
  constraint workspace_invitations_accepted_fields_check
    check (
      (status = 'accepted' and accepted_at is not null and revoked_at is null and revoked_by is null)
      or (status <> 'accepted' and accepted_at is null and accepted_by is null)
    ),
  constraint workspace_invitations_revoked_fields_check
    check (
      (status = 'revoked' and revoked_at is not null and accepted_at is null and accepted_by is null)
      or (status <> 'revoked' and revoked_at is null and revoked_by is null)
    )
);

-- 2. Indexes & Uniqueness Constraints
-- Unique token hash for O(1) verification
create unique index if not exists workspace_invitations_token_hash_uidx
  on public.workspace_invitations (token_hash);

-- At most one active pending invitation per workspace + normalized email
create unique index if not exists workspace_invitations_active_pending_uidx
  on public.workspace_invitations (workspace_id, invited_email)
  where status = 'pending';

-- Admin listing & FK lookup indexes
create index if not exists workspace_invitations_workspace_status_created_idx
  on public.workspace_invitations (workspace_id, status, created_at desc);

create index if not exists workspace_invitations_invited_by_idx
  on public.workspace_invitations (invited_by);

create index if not exists workspace_invitations_accepted_by_idx
  on public.workspace_invitations (accepted_by);

create index if not exists workspace_invitations_revoked_by_idx
  on public.workspace_invitations (revoked_by);

-- 3. Trigger: Prepare & Validate New Invitations Before Insert
--    - Runs SECURITY DEFINER solely so automatic expiration (pending -> expired)
--      does not require weakening client UPDATE RLS (which stays strictly pending -> revoked)
--    - Cannot be invoked directly (RETURNS trigger + EXECUTE revoked from public, anon, authenticated)
--    - Enforces workspace admin authorization before reading members or expiring stale rows
--    - Normalizes invited_email and enforces server-side timestamps (now(), 7-day expiry)
--    - Prevents inviting existing members or creating duplicate active invites
create or replace function private.prepare_workspace_invitation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_now timestamptz := now();
begin
  if pg_trigger_depth() < 1
     or tg_op <> 'INSERT'
     or tg_table_schema <> 'public'
     or tg_table_name <> 'workspace_invitations' then
    raise exception 'Invalid trigger invocation context.'
      using errcode = '42501';
  end if;

  if v_caller is null then
    if session_user in ('authenticated', 'anon', 'authenticator', 'public') then
      raise exception 'Only workspace admins can create invitations.'
        using errcode = '42501';
    end if;
  elsif not (select private.is_workspace_admin(new.workspace_id)) then
    raise exception 'Only workspace admins can create invitations.'
      using errcode = '42501';
  end if;

  new.invited_email := lower(btrim(coalesce(new.invited_email, '')));
  new.token_hash := lower(btrim(coalesce(new.token_hash, '')));

  -- Serialize concurrent invitation creation for the same workspace + email
  perform pg_advisory_xact_lock(
    hashtextextended(coalesce(new.workspace_id::text, '') || ':' || new.invited_email, 0)
  );
  new.status := 'pending';
  new.created_at := v_now;
  new.expires_at := v_now + interval '7 days';
  new.accepted_by := null;
  new.accepted_at := null;
  new.revoked_by := null;
  new.revoked_at := null;

  if new.invited_by is null and v_caller is not null then
    new.invited_by := v_caller;
  end if;

  if new.invited_by is null then
    raise exception 'Inviter identity is required.'
      using errcode = '42501';
  end if;

  -- Prevent inviting an existing member or owner of this workspace
  if exists (
    select 1
    from public.workspaces w
    join public.users u on u.id = w.owner_id
    where w.id = new.workspace_id
      and lower(btrim(u.email)) = new.invited_email
  ) or exists (
    select 1
    from public.workspace_members wm
    join public.users u on u.id = wm.user_id
    where wm.workspace_id = new.workspace_id
      and lower(btrim(u.email)) = new.invited_email
  ) then
    raise exception 'This user is already a member of the workspace.'
      using errcode = '23505';
  end if;

  -- Automatically transition genuinely expired pending invitations using server now()
  perform set_config('app.invitation_expire_trigger', 'true', true);
  update public.workspace_invitations
  set status = 'expired'
  where workspace_id = new.workspace_id
    and invited_email = new.invited_email
    and status = 'pending'
    and expires_at <= v_now;
  perform set_config('app.invitation_expire_trigger', '', true);

  -- Reject if an unexpired pending invitation already exists
  if exists (
    select 1
    from public.workspace_invitations wi
    where wi.workspace_id = new.workspace_id
      and wi.invited_email = new.invited_email
      and wi.status = 'pending'
      and wi.expires_at > v_now
  ) then
    raise exception 'An active pending invitation already exists for this email address.'
      using errcode = '23505';
  end if;

  return new;
end;
$$;

revoke all on function private.prepare_workspace_invitation() from public, anon, authenticated;

drop trigger if exists trg_prepare_workspace_invitation on public.workspace_invitations;
create trigger trg_prepare_workspace_invitation
  before insert on public.workspace_invitations
  for each row execute function private.prepare_workspace_invitation();

-- 4. Trigger: Strictly Lock State Transitions & Protect Audit Fields on Update
--    - Accepted, revoked, and expired rows are immutable
--    - Only the trusted accept_workspace_invitation RPC may transition pending -> accepted
--    - Only the insert-preparation trigger helper may transition pending -> expired
--    - Direct authenticated UPDATE may only transition pending -> revoked,
--      and cannot forge accepted_by, accepted_at, revoked_by, or revoked_at
create or replace function private.protect_workspace_invitation_integrity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_is_api_role boolean := current_user in ('authenticated', 'anon', 'authenticator', 'public');
  v_is_accept_rpc boolean :=
    (not v_is_api_role)
    and (coalesce(current_setting('app.invitation_accept_rpc', true), '') = 'true');
  v_is_expire_trigger boolean :=
    (not v_is_api_role)
    and pg_trigger_depth() >= 2
    and (coalesce(current_setting('app.invitation_expire_trigger', true), '') = 'true');
begin
  -- Allow Postgres internal ON DELETE SET NULL cascades when a referenced user row is removed
  if not v_is_api_role
     and not v_is_accept_rpc
     and not v_is_expire_trigger
     and new.id = old.id
     and new.workspace_id = old.workspace_id
     and new.invited_email = old.invited_email
     and new.role = old.role
     and new.token_hash = old.token_hash
     and new.status = old.status
     and new.expires_at = old.expires_at
     and new.accepted_at is not distinct from old.accepted_at
     and new.revoked_at is not distinct from old.revoked_at
     and new.created_at = old.created_at
     and (
       new.invited_by is not distinct from old.invited_by
       or (new.invited_by is null and old.invited_by is not null and not exists (select 1 from public.users u where u.id = old.invited_by))
     )
     and (
       new.accepted_by is not distinct from old.accepted_by
       or (new.accepted_by is null and old.accepted_by is not null and not exists (select 1 from public.users u where u.id = old.accepted_by))
     )
     and (
       new.revoked_by is not distinct from old.revoked_by
       or (new.revoked_by is null and old.revoked_by is not null and not exists (select 1 from public.users u where u.id = old.revoked_by))
     )
     and (
       new.invited_by is distinct from old.invited_by
       or new.accepted_by is distinct from old.accepted_by
       or new.revoked_by is distinct from old.revoked_by
     ) then
    return new;
  end if;

  if old.status in ('accepted', 'revoked', 'expired') then
    raise exception 'Accepted, revoked, or expired invitations cannot be modified.'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.workspace_id is distinct from old.workspace_id
     or new.invited_email is distinct from old.invited_email
     or new.role is distinct from old.role
     or new.token_hash is distinct from old.token_hash
     or new.invited_by is distinct from old.invited_by
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Invitation core attributes are immutable.'
      using errcode = '42501';
  end if;

  if new.status = 'accepted' then
    if not v_is_accept_rpc then
      raise exception 'Invitations can only be accepted through the acceptance RPC.'
        using errcode = '42501';
    end if;

    if old.expires_at <= now() then
      raise exception 'Expired invitations cannot be accepted.'
        using errcode = '22023';
    end if;

    if v_caller is null
       or new.accepted_by is distinct from v_caller
       or new.revoked_by is not null
       or new.revoked_at is not null then
      raise exception 'Invalid accepted invitation audit state.'
        using errcode = '42501';
    end if;

    new.accepted_at := now();
    return new;
  end if;

  if new.status = 'expired' then
    if not v_is_expire_trigger then
      raise exception 'Invitations can only be marked expired automatically.'
        using errcode = '42501';
    end if;

    if old.expires_at > now() then
      raise exception 'Unexpired invitations cannot be marked expired.'
        using errcode = '22023';
    end if;

    if new.accepted_by is not null
       or new.accepted_at is not null
       or new.revoked_by is not null
       or new.revoked_at is not null then
      raise exception 'Invalid expired invitation audit state.'
        using errcode = '22023';
    end if;

    return new;
  end if;

  if new.status = 'revoked' then
    if new.accepted_by is distinct from old.accepted_by
       or new.accepted_at is distinct from old.accepted_at
       or new.revoked_by is distinct from old.revoked_by
       or new.revoked_at is distinct from old.revoked_at then
      raise exception 'Cannot directly modify accepted or revoked audit columns.'
        using errcode = '42501';
    end if;

    if v_caller is null then
      raise exception 'Authentication required to revoke an invitation.'
        using errcode = '42501';
    end if;

    new.revoked_by := v_caller;
    new.revoked_at := now();
    return new;
  end if;

  raise exception 'Only pending-to-revoked updates are allowed directly.'
    using errcode = '42501';
end;
$$;

revoke all on function private.protect_workspace_invitation_integrity() from public, anon, authenticated;

drop trigger if exists trg_protect_workspace_invitation_integrity on public.workspace_invitations;
create trigger trg_protect_workspace_invitation_integrity
  before update on public.workspace_invitations
  for each row execute function private.protect_workspace_invitation_integrity();

-- 5. Row Level Security & Column-Level Least-Privilege Grants
--    NOTE: token_hash is deliberately omitted from SELECT and UPDATE grants
--    so application queries can never read or expose token_hash.
alter table public.workspace_invitations enable row level security;

revoke all on public.workspace_invitations from public, anon, authenticated;

grant select (
  id,
  workspace_id,
  invited_email,
  role,
  status,
  invited_by,
  accepted_by,
  revoked_by,
  expires_at,
  accepted_at,
  revoked_at,
  created_at
) on public.workspace_invitations to authenticated;

grant insert (
  workspace_id,
  invited_email,
  role,
  token_hash,
  invited_by
) on public.workspace_invitations to authenticated;

grant update (
  status
) on public.workspace_invitations to authenticated;

grant usage, select on sequence public.workspace_invitations_id_seq to authenticated;

drop policy if exists "Workspace admins can view invitations" on public.workspace_invitations;
create policy "Workspace admins can view invitations"
  on public.workspace_invitations for select
  to authenticated
  using ((select private.is_workspace_admin(workspace_id)));

drop policy if exists "Workspace admins can create invitations" on public.workspace_invitations;
create policy "Workspace admins can create invitations"
  on public.workspace_invitations for insert
  to authenticated
  with check (
    (select private.is_workspace_admin(workspace_id))
    and invited_by = (select auth.uid())
    and status = 'pending'
    and accepted_by is null
    and accepted_at is null
    and revoked_by is null
    and revoked_at is null
  );

drop policy if exists "Workspace admins can revoke pending invitations" on public.workspace_invitations;
create policy "Workspace admins can revoke pending invitations"
  on public.workspace_invitations for update
  to authenticated
  using (
    (select private.is_workspace_admin(workspace_id))
    and status = 'pending'
  )
  with check (
    (select private.is_workspace_admin(workspace_id))
    and status = 'revoked'
    and revoked_by = (select auth.uid())
    and revoked_at is not null
    and accepted_by is null
    and accepted_at is null
  );

-- 6. Authenticated Invitation Preview RPC (Accepts ONLY token_hash)
--    Never discloses target email or workspace name if caller's verified email
--    does not match invited_email.
create or replace function public.get_workspace_invitation_summary(
  p_token_hash text
)
returns table (
  invitation_state text,
  workspace_name text,
  role text,
  expires_at timestamptz,
  already_member boolean
)
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_token_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_auth_email text;
  v_confirmed_at timestamptz;
  v_inv record;
  v_state text;
  v_is_member boolean;
begin
  if v_caller is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if v_token_hash !~ '^[0-9a-f]{64}$' then
    return query select 'unavailable'::text, null::text, null::text, null::timestamptz, false;
    return;
  end if;

  select u.email, u.email_confirmed_at
  into v_auth_email, v_confirmed_at
  from auth.users u
  where u.id = v_caller;

  if v_auth_email is null or v_confirmed_at is null then
    return query select 'unverified_email'::text, null::text, null::text, null::timestamptz, false;
    return;
  end if;

  select
    wi.id,
    wi.workspace_id,
    wi.invited_email,
    wi.role,
    wi.status,
    wi.expires_at,
    w.name as ws_name
  into v_inv
  from public.workspace_invitations wi
  join public.workspaces w on w.id = wi.workspace_id
  where wi.token_hash = v_token_hash;

  if not found or lower(btrim(v_auth_email)) <> v_inv.invited_email then
    return query select 'unavailable'::text, null::text, null::text, null::timestamptz, false;
    return;
  end if;

  if v_inv.status = 'accepted' then
    v_state := 'accepted';
  elsif v_inv.status = 'revoked' then
    v_state := 'revoked';
  elsif v_inv.status = 'expired' or v_inv.expires_at <= now() then
    v_state := 'expired';
  else
    v_state := 'pending';
  end if;

  select exists (
    select 1
    from public.workspaces w
    where w.id = v_inv.workspace_id and w.owner_id = v_caller
  ) or exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = v_inv.workspace_id and wm.user_id = v_caller
  )
  into v_is_member;

  return query
  select v_state, v_inv.ws_name, v_inv.role, v_inv.expires_at, coalesce(v_is_member, false);
end;
$$;

revoke all on function public.get_workspace_invitation_summary(text) from public, anon;
grant execute on function public.get_workspace_invitation_summary(text) to authenticated;

-- 7. Atomic Invitation Acceptance RPC (Accepts ONLY token_hash)
--    Uses row-level locking (FOR UPDATE) to prevent reuse or race conditions.
create or replace function public.accept_workspace_invitation(
  p_token_hash text
)
returns table (
  workspace_id bigint,
  workspace_name text,
  role text,
  joined_now boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_token_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_auth_email text;
  v_confirmed_at timestamptz;
  v_full_name text;
  v_inv public.workspace_invitations%rowtype;
  v_ws_name text;
  v_ws_owner uuid;
  v_existing_role text;
  v_joined_now boolean := false;
  v_final_role text;
begin
  if v_caller is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if v_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invitation link.' using errcode = '22023';
  end if;

  select
    u.email,
    u.email_confirmed_at,
    coalesce(u.raw_user_meta_data ->> 'full_name', '')
  into v_auth_email, v_confirmed_at, v_full_name
  from auth.users u
  where u.id = v_caller;

  if v_auth_email is null or v_confirmed_at is null then
    raise exception 'Please verify your email address before accepting an invitation.'
      using errcode = '42501';
  end if;

  -- Lock the invitation row to prevent concurrent double acceptance
  select *
  into v_inv
  from public.workspace_invitations wi
  where wi.token_hash = v_token_hash
  for update;

  if not found then
    raise exception 'This invitation link is invalid or unavailable.'
      using errcode = 'P0002';
  end if;

  if lower(btrim(v_auth_email)) <> v_inv.invited_email then
    raise exception 'This invitation is restricted to the invited email address.'
      using errcode = '42501';
  end if;

  if v_inv.status = 'accepted' then
    raise exception 'This invitation has already been accepted.'
      using errcode = '22023';
  end if;

  if v_inv.status = 'revoked' then
    raise exception 'This invitation has been revoked.'
      using errcode = '22023';
  end if;

  if v_inv.status = 'expired' or v_inv.expires_at <= now() then
    raise exception 'This invitation has expired.'
      using errcode = '22023';
  end if;

  select w.name, w.owner_id
  into v_ws_name, v_ws_owner
  from public.workspaces w
  where w.id = v_inv.workspace_id;

  if v_ws_name is null then
    raise exception 'The workspace for this invitation no longer exists.'
      using errcode = 'P0002';
  end if;

  -- Ensure caller profile exists in public.users before inserting membership
  insert into public.users (id, email, full_name)
  values (v_caller, v_auth_email, v_full_name)
  on conflict (id) do nothing;

  select wm.role
  into v_existing_role
  from public.workspace_members wm
  where wm.workspace_id = v_inv.workspace_id
    and wm.user_id = v_caller
  for update;

  if v_caller = v_ws_owner then
    v_final_role := 'admin';
  elsif v_existing_role is not null then
    v_final_role := v_existing_role;
  else
    insert into public.workspace_members (workspace_id, user_id, role)
    values (v_inv.workspace_id, v_caller, v_inv.role)
    on conflict (workspace_id, user_id) do nothing;

    if found then
      v_joined_now := true;
      v_final_role := v_inv.role;
    else
      select wm.role
      into v_final_role
      from public.workspace_members wm
      where wm.workspace_id = v_inv.workspace_id
        and wm.user_id = v_caller;
    end if;
  end if;

  -- Transition pending -> accepted strictly inside this trusted RPC context
  perform set_config('app.invitation_accept_rpc', 'true', true);
  update public.workspace_invitations
  set
    status = 'accepted',
    accepted_by = v_caller,
    accepted_at = now()
  where id = v_inv.id;
  perform set_config('app.invitation_accept_rpc', '', true);

  return query
  select v_inv.workspace_id, v_ws_name, v_final_role, v_joined_now;
end;
$$;

revoke all on function public.accept_workspace_invitation(text) from public, anon;
grant execute on function public.accept_workspace_invitation(text) to authenticated;
