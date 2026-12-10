-- =============================================================================
-- MK ERP — Phase 1 Launch Gates: Legal Entities Separation, Invitations,
-- Interactive Membership/Branch Scope Management, Custom Roles & Permission
-- Matrix, Segregation of Duties (SoD), and Subscription Write Guard
-- =============================================================================

-- 1. Legal Entities Separation (Platform Tenant -> Legal Entity -> Branch -> Warehouse)
create table if not exists public.legal_entities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  legal_name_ar text not null,
  legal_name_en text not null,
  tax_registration_number text,
  commercial_register text,
  tax_activity_code text,
  country_code text not null default 'EG',
  functional_currency text not null default 'EGP',
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, code)
);

create index if not exists idx_legal_entities_tenant
  on public.legal_entities (tenant_id, is_default desc, code);

drop trigger if exists set_legal_entities_updated_at on public.legal_entities;
create trigger set_legal_entities_updated_at
  before update on public.legal_entities
  for each row execute function public.set_updated_at();

alter table public.legal_entities enable row level security;
alter table public.legal_entities force row level security;

drop policy if exists "legal_entities_select" on public.legal_entities;
create policy "legal_entities_select"
  on public.legal_entities
  for select
  to authenticated
  using (public.is_tenant_member(tenant_id) or public.is_platform_admin());

drop policy if exists "legal_entities_write" on public.legal_entities;
create policy "legal_entities_write"
  on public.legal_entities
  for all
  to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'tenant.settings.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'tenant.settings.manage')
    or public.is_platform_admin()
  );

-- Add nullable legal_entity_id on branches with composite tenant-safe FK
alter table public.branches
  add column if not exists legal_entity_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_branches_legal_entity'
      and conrelid = 'public.branches'::regclass
  ) then
    alter table public.branches
      add constraint fk_branches_legal_entity
      foreign key (tenant_id, legal_entity_id)
      references public.legal_entities(tenant_id, id)
      on delete restrict;
  end if;
end;
$$;

-- Backfill 1 default legal entity per existing tenant & link existing branches
do $$
declare
  v_t record;
  v_le_id uuid;
begin
  for v_t in select id, name, legal_name, currency_code, settings from public.tenants loop
    select id into v_le_id
    from public.legal_entities
    where tenant_id = v_t.id and is_default = true
    limit 1;

    if v_le_id is null then
      insert into public.legal_entities (
        tenant_id, code, legal_name_ar, legal_name_en,
        tax_registration_number, commercial_register, tax_activity_code,
        country_code, functional_currency, is_default, is_active
      )
      values (
        v_t.id,
        'LE-01',
        coalesce(nullif(trim(v_t.legal_name), ''), v_t.name),
        coalesce(nullif(trim(v_t.legal_name), ''), v_t.name),
        nullif(trim(coalesce(v_t.settings ->> 'tax_registration_number', '')), ''),
        nullif(trim(coalesce(v_t.settings ->> 'commercial_register', '')), ''),
        nullif(trim(coalesce(v_t.settings ->> 'tax_activity_code', '')), ''),
        'EG',
        coalesce(v_t.currency_code, 'EGP'),
        true,
        true
      )
      on conflict (tenant_id, code) do update
        set is_default = true
      returning id into v_le_id;
    end if;

    update public.branches
    set legal_entity_id = v_le_id
    where tenant_id = v_t.id
      and legal_entity_id is null;
  end loop;
end;
$$;

-- 2. Server-Enforced Tenant Invitations Table
create table if not exists public.tenant_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text not null,
  role_id uuid not null,
  branch_scope text not null default 'all' check (branch_scope in ('all', 'assigned')),
  assigned_branch_ids uuid[] not null default '{}',
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  invited_by uuid not null references auth.users(id) on delete restrict,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, role_id) references public.roles(tenant_id, id) on delete restrict
);

create index if not exists idx_tenant_invitations_tenant_status
  on public.tenant_invitations (tenant_id, status, expires_at desc);

create index if not exists idx_tenant_invitations_email
  on public.tenant_invitations (lower(email), status);

drop trigger if exists set_tenant_invitations_updated_at on public.tenant_invitations;
create trigger set_tenant_invitations_updated_at
  before update on public.tenant_invitations
  for each row execute function public.set_updated_at();

alter table public.tenant_invitations enable row level security;
alter table public.tenant_invitations force row level security;

drop policy if exists "tenant_invitations_select" on public.tenant_invitations;
create policy "tenant_invitations_select"
  on public.tenant_invitations
  for select
  to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'members.read')
    or public.has_tenant_permission(tenant_id, 'members.manage')
  );

drop policy if exists "tenant_invitations_write" on public.tenant_invitations;
create policy "tenant_invitations_write"
  on public.tenant_invitations
  for all
  to authenticated
  using (public.has_tenant_permission(tenant_id, 'members.manage'))
  with check (public.has_tenant_permission(tenant_id, 'members.manage'));

-- 3. Subscription Write-Safety Helper
create or replace function public.is_tenant_writable(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and t.is_active = true
      and t.subscription_status in ('active', 'trial')
      and (
        t.subscription_status <> 'trial'
        or t.trial_ends_at is null
        or t.trial_ends_at > now()
      )
  );
$$;

-- 4. RPC: Create Tenant Invitation (Server-Verified Quota, Role, Branch Scope)
create or replace function public.create_tenant_invitation(
  p_tenant_id uuid,
  p_email text,
  p_role_id uuid,
  p_branch_scope text default 'all',
  p_branch_ids uuid[] default '{}',
  p_expires_in_days integer default 7
)
returns table (
  invitation_id uuid,
  raw_token text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_scope text := coalesce(nullif(trim(p_branch_scope), ''), 'all');
  v_branch_ids uuid[] := coalesce(p_branch_ids, '{}');
  v_days integer := greatest(1, least(coalesce(p_expires_in_days, 7), 30));
  v_max_users integer;
  v_active_users integer;
  v_pending_invites integer;
  v_valid_branch_count integer;
  v_raw_token text;
  v_token_hash text;
  v_expires_at timestamptz;
  v_inv_id uuid;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'members.manage') then
    raise exception 'Permission denied: members.manage required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is suspended or expired.' using errcode = '42501';
  end if;

  if v_email = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Valid email address is required.' using errcode = 'P0001';
  end if;

  if v_scope not in ('all', 'assigned') then
    raise exception 'Invalid branch scope: %', v_scope using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.roles r
    where r.id = p_role_id and r.tenant_id = p_tenant_id
  ) then
    raise exception 'Selected role does not belong to this tenant.' using errcode = 'P0001';
  end if;

  if v_scope = 'assigned' then
    if array_length(v_branch_ids, 1) is null or array_length(v_branch_ids, 1) = 0 then
      raise exception 'At least one branch must be selected when branch_scope is assigned.' using errcode = 'P0001';
    end if;

    select count(*)::integer into v_valid_branch_count
    from public.branches b
    where b.tenant_id = p_tenant_id
      and b.id = any(v_branch_ids);

    if v_valid_branch_count <> array_length(v_branch_ids, 1) then
      raise exception 'One or more assigned branches do not belong to this tenant.' using errcode = 'P0001';
    end if;
  else
    v_branch_ids := '{}';
  end if;

  -- Lock tenant row to prevent race on max_users quota
  select t.max_users into v_max_users
  from public.tenants t
  where t.id = p_tenant_id
  for update;

  select count(*)::integer into v_active_users
  from public.memberships m
  where m.tenant_id = p_tenant_id and m.status in ('active', 'invited');

  select count(*)::integer into v_pending_invites
  from public.tenant_invitations ti
  where ti.tenant_id = p_tenant_id
    and ti.status = 'pending'
    and ti.expires_at > now();

  if (v_active_users + v_pending_invites) >= v_max_users then
    raise exception 'Tenant user quota reached (% / %). Revoke pending invitations or upgrade plan.',
      (v_active_users + v_pending_invites), v_max_users
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.tenant_id = p_tenant_id
      and lower(p.email) = v_email
      and m.status = 'active'
  ) then
    raise exception 'A user with this email is already an active member of this tenant.'
      using errcode = '23505';
  end if;

  v_raw_token := encode(extensions.gen_random_bytes(24), 'hex');
  v_token_hash := encode(extensions.digest(v_raw_token, 'sha256'), 'hex');
  v_expires_at := now() + make_interval(days => v_days);

  insert into public.tenant_invitations (
    tenant_id, email, role_id, branch_scope, assigned_branch_ids,
    token_hash, status, expires_at, invited_by
  )
  values (
    p_tenant_id, v_email, p_role_id, v_scope, v_branch_ids,
    v_token_hash, 'pending', v_expires_at, v_actor
  )
  returning id into v_inv_id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'tenant', 'members.invitation_created', 'tenant_invitation', v_inv_id,
    jsonb_build_object('email', v_email, 'role_id', p_role_id, 'branch_scope', v_scope, 'expires_at', v_expires_at)
  );

  return query select v_inv_id, v_raw_token, v_expires_at;
end;
$$;

-- 5. RPC: Revoke Tenant Invitation
create or replace function public.revoke_tenant_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inv public.tenant_invitations%rowtype;
begin
  select * into v_inv
  from public.tenant_invitations
  where id = p_invitation_id
  for update;

  if not found then
    raise exception 'Invitation not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_inv.tenant_id, 'members.manage') then
    raise exception 'Permission denied: members.manage required.' using errcode = '42501';
  end if;

  if v_inv.status <> 'pending' then
    raise exception 'Only pending invitations can be revoked (current status: %).', v_inv.status
      using errcode = '22023';
  end if;

  update public.tenant_invitations
  set status = 'revoked',
      revoked_by = v_actor,
      revoked_at = now()
  where id = v_inv.id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_actor, 'tenant', 'members.invitation_revoked', 'tenant_invitation', v_inv.id,
    jsonb_build_object('email', v_inv.email)
  );
end;
$$;

-- 6. RPC: Accept Tenant Invitation (Strict Email Match, Single-Use, Quota & Expiry Safe)
create or replace function public.accept_tenant_invitation(p_raw_token text)
returns table (
  tenant_id uuid,
  membership_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_token text := trim(coalesce(p_raw_token, ''));
  v_token_hash text;
  v_inv public.tenant_invitations%rowtype;
  v_membership_id uuid;
  v_default_branch uuid;
  v_b_id uuid;
  v_full_name text;
begin
  if v_actor is null then
    raise exception 'Authentication required to accept invitation.' using errcode = '42501';
  end if;

  if char_length(v_token) < 16 then
    raise exception 'Invalid invitation token.' using errcode = '22023';
  end if;

  select lower(u.email),
         coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1), 'MK ERP User')
    into v_actor_email, v_full_name
  from auth.users u
  where u.id = v_actor;

  if v_actor_email is null then
    raise exception 'Authenticated user email not found.' using errcode = '42501';
  end if;

  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  select * into v_inv
  from public.tenant_invitations ti
  where ti.token_hash = v_token_hash
  for update;

  if not found then
    raise exception 'Invitation not found or invalid.' using errcode = 'P0002';
  end if;

  if v_inv.status <> 'pending' then
    raise exception 'Invitation is no longer pending (status: %).', v_inv.status using errcode = '22023';
  end if;

  if v_inv.expires_at <= now() then
    update public.tenant_invitations set status = 'expired' where id = v_inv.id;
    raise exception 'Invitation has expired.' using errcode = '22023';
  end if;

  if lower(v_inv.email) <> v_actor_email then
    raise exception 'Invitation belongs to another email address (%).', v_inv.email
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_inv.tenant_id) then
    raise exception 'Target tenant subscription is not active.' using errcode = '42501';
  end if;

  -- Ensure caller profile exists
  insert into public.profiles (id, email, full_name, locale, is_active)
  values (v_actor, v_actor_email, v_full_name, 'ar', true)
  on conflict (id) do nothing;

  v_default_branch := case
    when v_inv.branch_scope = 'assigned' and array_length(v_inv.assigned_branch_ids, 1) > 0
      then v_inv.assigned_branch_ids[1]
    else null
  end;

  insert into public.memberships (
    tenant_id, user_id, role_id, branch_scope, default_branch_id, status, invited_by
  )
  values (
    v_inv.tenant_id, v_actor, v_inv.role_id, v_inv.branch_scope, v_default_branch, 'active', v_inv.invited_by
  )
  on conflict (tenant_id, user_id)
  do update set
    role_id = excluded.role_id,
    branch_scope = excluded.branch_scope,
    default_branch_id = excluded.default_branch_id,
    status = 'active',
    updated_at = now()
  returning id into v_membership_id;

  delete from public.membership_branches
  where public.membership_branches.membership_id = v_membership_id;

  if v_inv.branch_scope = 'assigned' then
    foreach v_b_id in array v_inv.assigned_branch_ids loop
      insert into public.membership_branches (tenant_id, membership_id, branch_id)
      values (v_inv.tenant_id, v_membership_id, v_b_id)
      on conflict (membership_id, branch_id) do nothing;
    end loop;
  end if;

  update public.profiles
  set default_tenant_id = coalesce(default_tenant_id, v_inv.tenant_id)
  where id = v_actor;

  update public.tenant_invitations
  set status = 'accepted',
      accepted_by = v_actor,
      accepted_at = now()
  where id = v_inv.id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_actor, 'tenant', 'members.invitation_accepted', 'membership', v_membership_id,
    jsonb_build_object('invitation_id', v_inv.id, 'email', v_inv.email, 'role_id', v_inv.role_id, 'branch_scope', v_inv.branch_scope)
  );

  return query select v_inv.tenant_id, v_membership_id;
end;
$$;

-- 7. RPC: Update Membership (Role, Branch Scope, Immediate Suspension/Reactivation)
create or replace function public.update_tenant_membership(
  p_membership_id uuid,
  p_role_id uuid,
  p_branch_scope text,
  p_branch_ids uuid[] default '{}',
  p_status text default 'active'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_m public.memberships%rowtype;
  v_old_role_code text;
  v_new_role_code text;
  v_other_admins integer;
  v_branch_ids uuid[] := coalesce(p_branch_ids, '{}');
  v_valid_branch_count integer;
  v_b_id uuid;
  v_default_branch uuid;
begin
  select * into v_m
  from public.memberships
  where id = p_membership_id
  for update;

  if not found then
    raise exception 'Membership not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_m.tenant_id, 'members.manage') then
    raise exception 'Permission denied: members.manage required.' using errcode = '42501';
  end if;

  if p_status not in ('active', 'suspended') then
    raise exception 'Invalid membership status: %', p_status using errcode = 'P0001';
  end if;

  if p_branch_scope not in ('all', 'assigned') then
    raise exception 'Invalid branch scope: %', p_branch_scope using errcode = 'P0001';
  end if;

  if v_m.user_id = v_actor and p_status <> 'active' then
    raise exception 'You cannot suspend your own active membership.' using errcode = 'P0001';
  end if;

  select r.code into v_old_role_code from public.roles r where r.id = v_m.role_id;
  select r.code into v_new_role_code from public.roles r where r.id = p_role_id and r.tenant_id = v_m.tenant_id;

  if v_new_role_code is null then
    raise exception 'Target role does not belong to this tenant.' using errcode = 'P0001';
  end if;

  -- Prevent removing or suspending the last active tenant_admin
  if v_old_role_code = 'tenant_admin' and (v_new_role_code <> 'tenant_admin' or p_status <> 'active') then
    select count(*)::integer into v_other_admins
    from public.memberships m2
    join public.roles r2 on r2.id = m2.role_id
    where m2.tenant_id = v_m.tenant_id
      and m2.id <> v_m.id
      and m2.status = 'active'
      and r2.code = 'tenant_admin';

    if v_other_admins < 1 then
      raise exception 'Cannot demote or suspend the last active Tenant Administrator.'
        using errcode = 'P0001';
    end if;
  end if;

  if p_branch_scope = 'assigned' then
    if array_length(v_branch_ids, 1) is null or array_length(v_branch_ids, 1) = 0 then
      raise exception 'Select at least one branch for assigned scope.' using errcode = 'P0001';
    end if;

    select count(*)::integer into v_valid_branch_count
    from public.branches b
    where b.tenant_id = v_m.tenant_id and b.id = any(v_branch_ids);

    if v_valid_branch_count <> array_length(v_branch_ids, 1) then
      raise exception 'One or more branches do not belong to this tenant.' using errcode = 'P0001';
    end if;
    v_default_branch := v_branch_ids[1];
  else
    v_branch_ids := '{}';
    v_default_branch := null;
  end if;

  update public.memberships
  set role_id = p_role_id,
      branch_scope = p_branch_scope,
      default_branch_id = v_default_branch,
      status = p_status,
      updated_at = now()
  where id = v_m.id;

  delete from public.membership_branches
  where membership_id = v_m.id;

  if p_branch_scope = 'assigned' then
    foreach v_b_id in array v_branch_ids loop
      insert into public.membership_branches (tenant_id, membership_id, branch_id)
      values (v_m.tenant_id, v_m.id, v_b_id)
      on conflict (membership_id, branch_id) do nothing;
    end loop;
  end if;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_m.tenant_id, v_actor, 'tenant', 'members.membership_updated', 'membership', v_m.id,
    jsonb_build_object(
      'target_user_id', v_m.user_id,
      'previous', jsonb_build_object('role_code', v_old_role_code, 'branch_scope', v_m.branch_scope, 'status', v_m.status),
      'next', jsonb_build_object('role_code', v_new_role_code, 'branch_scope', p_branch_scope, 'status', p_status, 'branch_ids', v_branch_ids)
    )
  );
end;
$$;

-- 8. RPCs: Custom Role & Permission Matrix CRUD
create or replace function public.upsert_custom_role_with_permissions(
  p_tenant_id uuid,
  p_role_id uuid,
  p_code text,
  p_name text,
  p_name_ar text,
  p_description_ar text,
  p_permission_keys text[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_clean_code text := lower(trim(coalesce(p_code, '')));
  v_clean_name text := trim(coalesce(p_name, ''));
  v_clean_name_ar text := trim(coalesce(p_name_ar, ''));
  v_role_id uuid := p_role_id;
  v_is_system boolean := false;
  v_valid_keys text[];
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'roles.manage') then
    raise exception 'Permission denied: roles.manage required.' using errcode = '42501';
  end if;

  if char_length(v_clean_name_ar) < 2 then
    raise exception 'Arabic role name is required.' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(p.key), '{}')
    into v_valid_keys
  from public.permissions p
  where p.key = any(coalesce(p_permission_keys, '{}'));

  if v_role_id is not null then
    select r.is_system into v_is_system
    from public.roles r
    where r.id = v_role_id and r.tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Role not found in tenant.' using errcode = 'P0002';
    end if;

    if v_is_system then
      raise exception 'System roles cannot be edited or deleted directly; create a custom role instead.'
        using errcode = 'P0001';
    end if;

    update public.roles
    set name = coalesce(nullif(v_clean_name, ''), v_clean_name_ar),
        name_ar = v_clean_name_ar,
        description_ar = nullif(trim(coalesce(p_description_ar, '')), ''),
        updated_at = now()
    where id = v_role_id and tenant_id = p_tenant_id;
  else
    v_clean_code := regexp_replace(coalesce(nullif(v_clean_code, ''), 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), '[^a-z0-9_]+', '_', 'g');
    if v_clean_code in ('tenant_admin', 'chief_accountant', 'branch_accountant', 'sales_member', 'auditor') then
      raise exception 'Cannot reuse reserved system role code: %', v_clean_code using errcode = 'P0001';
    end if;

    insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
    values (
      p_tenant_id,
      v_clean_code,
      coalesce(nullif(v_clean_name, ''), v_clean_name_ar),
      v_clean_name_ar,
      nullif(trim(coalesce(p_description_ar, '')), ''),
      false
    )
    returning id into v_role_id;
  end if;

  delete from public.role_permissions
  where tenant_id = p_tenant_id and role_id = v_role_id;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_role_id, k
  from unnest(v_valid_keys) as k
  on conflict (role_id, permission_key) do nothing;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'tenant', 'roles.role_upserted', 'role', v_role_id,
    jsonb_build_object('name_ar', v_clean_name_ar, 'permissions_count', array_length(v_valid_keys, 1))
  );

  return v_role_id;
end;
$$;

create or replace function public.delete_custom_role(p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_r public.roles%rowtype;
begin
  select * into v_r
  from public.roles
  where id = p_role_id
  for update;

  if not found then
    raise exception 'Role not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_r.tenant_id, 'roles.manage') then
    raise exception 'Permission denied: roles.manage required.' using errcode = '42501';
  end if;

  if v_r.is_system then
    raise exception 'System roles cannot be deleted.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.memberships m where m.role_id = v_r.id) then
    raise exception 'Cannot delete a role currently assigned to members.' using errcode = 'P0001';
  end if;

  delete from public.roles where id = v_r.id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_r.tenant_id, v_actor, 'tenant', 'roles.role_deleted', 'role', v_r.id,
    jsonb_build_object('code', v_r.code, 'name_ar', v_r.name_ar)
  );
end;
$$;

-- 9. Segregation of Duties (SoD) Enhancement on Financial Approval RPCs
create or replace function public.approve_journal_entry(p_journal_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_entry record;
  v_sod_enforced boolean := false;
begin
  select * into v_entry
  from public.journal_entries
  where id = p_journal_entry_id
  for update;

  if v_entry is null then
    raise exception 'Journal entry not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_entry.tenant_id, 'accounting.journals.approve') then
    raise exception 'Unauthorized: accounting.journals.approve permission is required.'
      using errcode = '42501';
  end if;

  select coalesce((t.settings ->> 'enforce_segregation_of_duties')::boolean, false)
    into v_sod_enforced
  from public.tenants t where t.id = v_entry.tenant_id;

  if v_sod_enforced and v_entry.created_by = v_actor_id then
    raise exception 'Segregation of duties violation: creator cannot approve their own journal entry.'
      using errcode = '42501';
  end if;

  if v_entry.status <> 'draft' then
    raise exception 'Only draft journal entries can be approved.' using errcode = '22023';
  end if;

  update public.journal_entries
  set approved_by = v_actor_id,
      approved_at = now()
  where id = p_journal_entry_id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_entry.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.journal_approved',
    'journal_entry',
    p_journal_entry_id,
    jsonb_build_object('entry_date', v_entry.entry_date, 'description', v_entry.description)
  );
end;
$$;

create or replace function public.approve_treasury_voucher(p_voucher_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_voucher record;
  v_sod_enforced boolean := false;
begin
  select * into v_voucher
  from public.treasury_vouchers
  where id = p_voucher_id
  for update;

  if v_voucher is null then
    raise exception 'Treasury voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_voucher.tenant_id, 'treasury.vouchers.approve') then
    raise exception 'Unauthorized: treasury.vouchers.approve permission is required.'
      using errcode = '42501';
  end if;

  select coalesce((t.settings ->> 'enforce_segregation_of_duties')::boolean, false)
    into v_sod_enforced
  from public.tenants t where t.id = v_voucher.tenant_id;

  if v_sod_enforced and v_voucher.created_by = v_actor_id then
    raise exception 'Segregation of duties violation: creator cannot approve their own treasury voucher.'
      using errcode = '42501';
  end if;

  if v_voucher.status <> 'draft' then
    raise exception 'Only draft vouchers can be approved.' using errcode = '22023';
  end if;

  update public.treasury_vouchers
  set approved_by = v_actor_id,
      approved_at = now()
  where id = p_voucher_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_voucher.tenant_id,
    v_voucher.branch_id,
    v_actor_id,
    'tenant',
    'treasury.voucher_approved',
    'treasury_voucher',
    p_voucher_id,
    jsonb_build_object('voucher_type', v_voucher.voucher_type, 'base_amount', v_voucher.base_amount)
  );
end;
$$;

create or replace function public.approve_expense_voucher(p_voucher_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_v record;
  v_sod_enforced boolean := false;
begin
  select * into v_v from public.expense_vouchers where id = p_voucher_id for update;
  if v_v is null then
    raise exception 'Expense voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_v.tenant_id, 'expenses.approve') then
    raise exception 'Unauthorized: expenses.approve permission is required.' using errcode = '42501';
  end if;

  select coalesce((t.settings ->> 'enforce_segregation_of_duties')::boolean, false)
    into v_sod_enforced
  from public.tenants t where t.id = v_v.tenant_id;

  if v_sod_enforced and v_v.created_by = v_actor_id then
    raise exception 'Segregation of duties violation: creator cannot approve their own expense voucher.'
      using errcode = '42501';
  end if;

  if v_v.status <> 'draft' then
    raise exception 'Only draft expense vouchers can be approved.' using errcode = '22023';
  end if;

  perform set_config('mk_erp.expense_internal', 'on', true);
  update public.expense_vouchers
  set status = 'approved',
      approved_by = v_actor_id,
      approved_at = now()
  where id = v_v.id;
  perform set_config('mk_erp.expense_internal', 'off', true);

  insert into public.audit_logs (tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata)
  values (v_v.tenant_id, v_v.branch_id, v_actor_id, 'tenant', 'expenses.voucher_approved', 'expense_voucher', v_v.id, jsonb_build_object('amount', v_v.amount));
end;
$$;

-- 10. Security Hardening on New Functions
revoke all on function public.is_tenant_writable(uuid) from public, anon;
grant execute on function public.is_tenant_writable(uuid) to authenticated;

revoke all on function public.create_tenant_invitation(uuid, text, uuid, text, uuid[], integer) from public, anon;
grant execute on function public.create_tenant_invitation(uuid, text, uuid, text, uuid[], integer) to authenticated;

revoke all on function public.revoke_tenant_invitation(uuid) from public, anon;
grant execute on function public.revoke_tenant_invitation(uuid) to authenticated;

revoke all on function public.accept_tenant_invitation(text) from public, anon;
grant execute on function public.accept_tenant_invitation(text) to authenticated;

revoke all on function public.update_tenant_membership(uuid, uuid, text, uuid[], text) from public, anon;
grant execute on function public.update_tenant_membership(uuid, uuid, text, uuid[], text) to authenticated;

revoke all on function public.upsert_custom_role_with_permissions(uuid, uuid, text, text, text, text, text[]) from public, anon;
grant execute on function public.upsert_custom_role_with_permissions(uuid, uuid, text, text, text, text, text[]) to authenticated;

revoke all on function public.delete_custom_role(uuid) from public, anon;
grant execute on function public.delete_custom_role(uuid) to authenticated;
