-- ============================================================================
-- MK ERP — Multi-Tenant SaaS Foundation
-- Migration 0002: Security Helper Functions, Guards & Strict RLS Policies
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security Helper Functions (SECURITY DEFINER with pinned search_path)
--    Avoids RLS recursion while guaranteeing server-enforced isolation.
-- ----------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
      and pa.is_active = true
  );
$$;

create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    join public.tenants t on t.id = m.tenant_id
    where m.tenant_id = p_tenant_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and t.is_active = true
      and t.subscription_status <> 'archived'
  );
$$;

create or replace function public.has_tenant_permission(
  p_tenant_id uuid,
  p_permission_key text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    join public.tenants t on t.id = m.tenant_id
    join public.role_permissions rp
      on rp.tenant_id = m.tenant_id
     and rp.role_id = m.role_id
    where m.tenant_id = p_tenant_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and t.is_active = true
      and t.subscription_status <> 'archived'
      and rp.permission_key = p_permission_key
  );
$$;

create or replace function public.can_access_branch(
  p_tenant_id uuid,
  p_branch_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    join public.tenants t on t.id = m.tenant_id
    where m.tenant_id = p_tenant_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and t.is_active = true
      and (
        m.branch_scope = 'all'
        or exists (
          select 1
          from public.membership_branches mb
          where mb.tenant_id = p_tenant_id
            and mb.membership_id = m.id
            and mb.branch_id = p_branch_id
        )
      )
  );
$$;

create or replace function public.shares_tenant_with(p_other_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships my_m
    join public.memberships other_m
      on other_m.tenant_id = my_m.tenant_id
    where my_m.user_id = auth.uid()
      and my_m.status = 'active'
      and other_m.user_id = p_other_user_id
  );
$$;

revoke all on function public.is_platform_admin() from public;
revoke all on function public.is_tenant_member(uuid) from public;
revoke all on function public.has_tenant_permission(uuid, text) from public;
revoke all on function public.can_access_branch(uuid, uuid) from public;
revoke all on function public.shares_tenant_with(uuid) from public;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.is_tenant_member(uuid) to authenticated;
grant execute on function public.has_tenant_permission(uuid, text) to authenticated;
grant execute on function public.can_access_branch(uuid, uuid) to authenticated;
grant execute on function public.shares_tenant_with(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Column-Level Privilege Guards (Triggers)
--    Prevents tenant admins from tampering with SaaS billing/quota columns.
-- ----------------------------------------------------------------------------
create or replace function public.guard_tenant_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Service role / SQL migrations run with auth.uid() is null; platform admins are allowed.
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.plan_id is distinct from old.plan_id
      or new.subscription_status is distinct from old.subscription_status
      or new.trial_ends_at is distinct from old.trial_ends_at
      or new.max_branches is distinct from old.max_branches
      or new.max_users is distinct from old.max_users
      or new.is_active is distinct from old.is_active
      or new.slug is distinct from old.slug
    then
      raise exception 'Only platform administrators can modify tenant subscription, slug, status, or quota limits.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_tenant_privileged_columns on public.tenants;
create trigger trg_guard_tenant_privileged_columns
before update on public.tenants
for each row execute function public.guard_tenant_privileged_columns();

-- Prevent users from disabling/enabling themselves or switching is_active on profiles
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.is_active is distinct from old.is_active then
      raise exception 'Only platform administrators can alter profile active state.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_privileged_columns on public.profiles;
create trigger trg_guard_profile_privileged_columns
before update on public.profiles
for each row execute function public.guard_profile_privileged_columns();

-- ----------------------------------------------------------------------------
-- 3. Enable & Force Row Level Security on ALL Core Tables
-- ----------------------------------------------------------------------------
alter table public.subscription_plans enable row level security;
alter table public.subscription_plans force row level security;

alter table public.tenants enable row level security;
alter table public.tenants force row level security;

alter table public.branches enable row level security;
alter table public.branches force row level security;

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

alter table public.platform_admins enable row level security;
alter table public.platform_admins force row level security;

alter table public.permissions enable row level security;
alter table public.permissions force row level security;

alter table public.roles enable row level security;
alter table public.roles force row level security;

alter table public.role_permissions enable row level security;
alter table public.role_permissions force row level security;

alter table public.memberships enable row level security;
alter table public.memberships force row level security;

alter table public.membership_branches enable row level security;
alter table public.membership_branches force row level security;

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;

-- ----------------------------------------------------------------------------
-- 4. RLS Policies per Table
-- ----------------------------------------------------------------------------

-- subscription_plans
create policy "plans_select_authenticated"
  on public.subscription_plans for select to authenticated
  using (is_active = true or public.is_platform_admin());

create policy "plans_manage_platform_admin"
  on public.subscription_plans for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- tenants
create policy "tenants_select_member_or_platform"
  on public.tenants for select to authenticated
  using (public.is_tenant_member(id) or public.is_platform_admin());

create policy "tenants_insert_platform_only"
  on public.tenants for insert to authenticated
  with check (public.is_platform_admin());

create policy "tenants_update_tenant_admin_or_platform"
  on public.tenants for update to authenticated
  using (
    public.has_tenant_permission(id, 'tenant.settings.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(id, 'tenant.settings.manage')
    or public.is_platform_admin()
  );

create policy "tenants_delete_platform_only"
  on public.tenants for delete to authenticated
  using (public.is_platform_admin());

-- branches
create policy "branches_select_scoped_member_or_platform"
  on public.branches for select to authenticated
  using (
    public.can_access_branch(tenant_id, id)
    or public.has_tenant_permission(tenant_id, 'branches.manage')
    or public.is_platform_admin()
  );

create policy "branches_insert_tenant_manager_or_platform"
  on public.branches for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'branches.manage')
    or public.is_platform_admin()
  );

create policy "branches_update_tenant_manager_or_platform"
  on public.branches for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'branches.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'branches.manage')
    or public.is_platform_admin()
  );

create policy "branches_delete_tenant_manager_or_platform"
  on public.branches for delete to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'branches.manage')
    or public.is_platform_admin()
  );

-- profiles
create policy "profiles_select_self_colleagues_or_platform"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.shares_tenant_with(id)
    or public.is_platform_admin()
  );

create policy "profiles_update_self_or_platform"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or public.is_platform_admin())
  with check (id = (select auth.uid()) or public.is_platform_admin());

-- platform_admins (READ-ONLY for authenticated clients; NEVER writable via client JWT!)
create policy "platform_admins_select_self_or_platform"
  on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()) or public.is_platform_admin());

-- permissions (canonical catalog, read-only for authenticated)
create policy "permissions_select_authenticated"
  on public.permissions for select to authenticated
  using (true);

-- roles
create policy "roles_select_member_or_platform"
  on public.roles for select to authenticated
  using (public.is_tenant_member(tenant_id) or public.is_platform_admin());

create policy "roles_insert_manager_or_platform"
  on public.roles for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'roles.manage')
    or public.is_platform_admin()
  );

create policy "roles_update_manager_or_platform"
  on public.roles for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'roles.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'roles.manage')
    or public.is_platform_admin()
  );

create policy "roles_delete_non_system_manager_or_platform"
  on public.roles for delete to authenticated
  using (
    (not is_system and public.has_tenant_permission(tenant_id, 'roles.manage'))
    or public.is_platform_admin()
  );

-- role_permissions
create policy "role_permissions_select_member_or_platform"
  on public.role_permissions for select to authenticated
  using (public.is_tenant_member(tenant_id) or public.is_platform_admin());

create policy "role_permissions_manage_or_platform"
  on public.role_permissions for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'roles.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'roles.manage')
    or public.is_platform_admin()
  );

-- memberships
create policy "memberships_select_self_manager_or_platform"
  on public.memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_tenant_permission(tenant_id, 'members.read')
    or public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  );

create policy "memberships_insert_manager_or_platform"
  on public.memberships for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  );

create policy "memberships_update_manager_or_platform"
  on public.memberships for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  );

create policy "memberships_delete_manager_or_platform"
  on public.memberships for delete to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  );

-- membership_branches
create policy "membership_branches_select_self_manager_or_platform"
  on public.membership_branches for select to authenticated
  using (
    exists (
      select 1
      from public.memberships m
      where m.id = membership_id
        and m.tenant_id = membership_branches.tenant_id
        and m.user_id = (select auth.uid())
    )
    or public.has_tenant_permission(tenant_id, 'members.read')
    or public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  );

create policy "membership_branches_manage_or_platform"
  on public.membership_branches for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'members.manage')
    or public.is_platform_admin()
  );

-- audit_logs (APPEND-ONLY: SELECT + INSERT only; NEVER UPDATE or DELETE)
create policy "audit_logs_select_authorized_or_platform"
  on public.audit_logs for select to authenticated
  using (
    (
      actor_scope = 'tenant'
      and tenant_id is not null
      and public.has_tenant_permission(tenant_id, 'audit_logs.read')
    )
    or public.is_platform_admin()
  );

create policy "audit_logs_insert_verified_actor"
  on public.audit_logs for insert to authenticated
  with check (
    actor_user_id = (select auth.uid())
    and (
      (
        actor_scope = 'tenant'
        and tenant_id is not null
        and public.is_tenant_member(tenant_id)
      )
      or (
        actor_scope = 'platform'
        and public.is_platform_admin()
      )
    )
  );
