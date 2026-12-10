-- ============================================================================
-- MK ERP — Multi-Tenant SaaS Foundation
-- Migration 0001: Core Multi-Tenancy Schema, Constraints, Triggers & Indexes
-- ============================================================================
-- Architecture convention:
--   * Shared PostgreSQL database, shared schema, strict tenant_id isolation.
--   * UUID primary keys on all core business & governance tables.
--   * Composite UNIQUE (tenant_id, id) + composite FKs prevent cross-tenant links.
--   * Every future ERP business table MUST include tenant_id (and branch_id
--     with composite FK (tenant_id, branch_id) -> branches(tenant_id, id)).
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- Shared updated_at trigger helper
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Subscription Plans (SaaS Readiness — No Payment Gateway Integration Yet)
-- ----------------------------------------------------------------------------
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  name_ar text not null,
  description_ar text,
  max_branches integer not null default 3 check (max_branches > 0),
  max_users integer not null default 15 check (max_users > 0),
  trial_days integer not null default 14 check (trial_days >= 0),
  monthly_price_egp numeric(12, 2) not null default 0 check (monthly_price_egp >= 0),
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_subscription_plans_updated_at
before update on public.subscription_plans
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Tenants (Companies using MK ERP)
-- ----------------------------------------------------------------------------
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null,
  legal_name text,
  plan_id uuid references public.subscription_plans(id) on delete restrict,
  subscription_status text not null default 'trial'
    check (subscription_status in ('trial', 'active', 'past_due', 'suspended', 'archived')),
  trial_ends_at timestamptz,
  max_branches integer not null default 3 check (max_branches > 0),
  max_users integer not null default 15 check (max_users > 0),
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  timezone text not null default 'Africa/Cairo',
  settings jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tenants_status on public.tenants (subscription_status);
create index if not exists idx_tenants_plan_id on public.tenants (plan_id);

create trigger trg_tenants_updated_at
before update on public.tenants
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Branches (Dynamic per Tenant)
-- ----------------------------------------------------------------------------
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_ar text,
  location text,
  phone text,
  is_headquarters boolean not null default false,
  is_active boolean not null default true,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_branches_tenant_code unique (tenant_id, code),
  constraint uq_branches_tenant_id unique (tenant_id, id)
);

create index if not exists idx_branches_tenant_id on public.branches (tenant_id);
create index if not exists idx_branches_tenant_active on public.branches (tenant_id, is_active);

create trigger trg_branches_updated_at
before update on public.branches
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Profiles (Linked 1:1 to Supabase auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  phone text,
  avatar_url text,
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  default_tenant_id uuid references public.tenants(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_profiles_email_lower on public.profiles (lower(email));
create index if not exists idx_profiles_default_tenant on public.profiles (default_tenant_id);

create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- Automatically provision a profile when a new Supabase Auth user is created
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, 'user'), '@', 1)
    )
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 5. Platform Administrators (Strictly Separate from Tenant Memberships)
-- ----------------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'super_admin'
    check (role in ('super_admin', 'support_admin', 'billing_admin')),
  is_active boolean not null default true,
  granted_by uuid references auth.users(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_platform_admins_updated_at
before update on public.platform_admins
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. Permissions Catalog & Tenant-Level Roles (RBAC)
-- ----------------------------------------------------------------------------
create table if not exists public.permissions (
  key text primary key,
  module text not null,
  description text not null,
  description_ar text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  name_ar text not null,
  description_ar text,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_roles_tenant_code unique (tenant_id, code),
  constraint uq_roles_tenant_id unique (tenant_id, id)
);

create index if not exists idx_roles_tenant_id on public.roles (tenant_id);

create trigger trg_roles_updated_at
before update on public.roles
for each row execute function public.set_updated_at();

create table if not exists public.role_permissions (
  tenant_id uuid not null,
  role_id uuid not null,
  permission_key text not null references public.permissions(key) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (role_id, permission_key),
  constraint fk_role_permissions_role
    foreign key (tenant_id, role_id)
    references public.roles(tenant_id, id)
    on delete cascade
);

create index if not exists idx_role_permissions_tenant on public.role_permissions (tenant_id);

-- ----------------------------------------------------------------------------
-- 7. Memberships & Branch-Level Access Scoping
-- ----------------------------------------------------------------------------
create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null,
  branch_scope text not null default 'all' check (branch_scope in ('all', 'assigned')),
  default_branch_id uuid,
  status text not null default 'active' check (status in ('invited', 'active', 'suspended')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_memberships_tenant_user unique (tenant_id, user_id),
  constraint uq_memberships_tenant_id unique (tenant_id, id),
  constraint fk_memberships_role
    foreign key (tenant_id, role_id)
    references public.roles(tenant_id, id)
    on delete restrict,
  constraint fk_memberships_default_branch
    foreign key (tenant_id, default_branch_id)
    references public.branches(tenant_id, id)
    on delete set null
);

create index if not exists idx_memberships_user_status on public.memberships (user_id, status);
create index if not exists idx_memberships_tenant_status on public.memberships (tenant_id, status);
create index if not exists idx_memberships_role_id on public.memberships (role_id);

create trigger trg_memberships_updated_at
before update on public.memberships
for each row execute function public.set_updated_at();

create table if not exists public.membership_branches (
  tenant_id uuid not null,
  membership_id uuid not null,
  branch_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (membership_id, branch_id),
  constraint fk_membership_branches_membership
    foreign key (tenant_id, membership_id)
    references public.memberships(tenant_id, id)
    on delete cascade,
  constraint fk_membership_branches_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete cascade
);

create index if not exists idx_membership_branches_tenant on public.membership_branches (tenant_id);
create index if not exists idx_membership_branches_branch on public.membership_branches (branch_id);

-- ----------------------------------------------------------------------------
-- 8. Audit Logs (Append-Only Security & Administrative Trail)
-- ----------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete set null,
  branch_id uuid,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_scope text not null default 'tenant' check (actor_scope in ('tenant', 'platform', 'system')),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now(),
  constraint chk_audit_tenant_scope
    check (
      (actor_scope = 'tenant' and tenant_id is not null)
      or actor_scope in ('platform', 'system')
    ),
  constraint fk_audit_logs_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete set null
);

create index if not exists idx_audit_logs_tenant_created on public.audit_logs (tenant_id, created_at desc);
create index if not exists idx_audit_logs_scope_created on public.audit_logs (actor_scope, created_at desc);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 9. Dynamic Provisioning Function: Default Tenant Roles & Permissions
--    Called automatically for any newly provisioned SaaS tenant.
-- ----------------------------------------------------------------------------
create or replace function public.provision_tenant_defaults(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_role_id uuid;
  v_chief_acc_role_id uuid;
  v_branch_acc_role_id uuid;
  v_sales_role_id uuid;
  v_auditor_role_id uuid;
begin
  -- Tenant Administrator
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values (
    p_tenant_id,
    'tenant_admin',
    'Tenant Administrator',
    'مدير الشركة',
    'صلاحية كاملة لإدارة إعدادات الشركة والفروع والمستخدمين والأدوار داخل نطاق الشركة فقط.',
    true
  )
  on conflict (tenant_id, code) do nothing;

  select id into v_admin_role_id
  from public.roles
  where tenant_id = p_tenant_id and code = 'tenant_admin';

  -- Chief Accountant
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values (
    p_tenant_id,
    'chief_accountant',
    'Chief Accountant',
    'رئيس الحسابات',
    'إشراف مالي ومحاسبي على جميع فروع الشركة ومراجعة القيود وسجل التدقيق.',
    true
  )
  on conflict (tenant_id, code) do nothing;

  select id into v_chief_acc_role_id
  from public.roles
  where tenant_id = p_tenant_id and code = 'chief_accountant';

  -- Branch Accountant
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values (
    p_tenant_id,
    'branch_accountant',
    'Branch Accountant',
    'محاسب فرع',
    'إدارة العمليات المالية والخزينة ضمن الفروع المخصصة له فقط.',
    true
  )
  on conflict (tenant_id, code) do nothing;

  select id into v_branch_acc_role_id
  from public.roles
  where tenant_id = p_tenant_id and code = 'branch_accountant';

  -- Sales Team Member
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values (
    p_tenant_id,
    'sales_member',
    'Sales Representative',
    'مسؤول مبيعات',
    'تنفيذ عمليات المبيعات ومتابعة العملاء ضمن الفروع المخصصة له.',
    true
  )
  on conflict (tenant_id, code) do nothing;

  select id into v_sales_role_id
  from public.roles
  where tenant_id = p_tenant_id and code = 'sales_member';

  -- Internal Auditor
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values (
    p_tenant_id,
    'auditor',
    'Internal Auditor',
    'مراجع داخلي',
    'صلاحية قراءة ومراجعة السجلات وتقارير الرقابة الداخلية وسجل التدقيق.',
    true
  )
  on conflict (tenant_id, code) do nothing;

  select id into v_auditor_role_id
  from public.roles
  where tenant_id = p_tenant_id and code = 'auditor';

  -- Grant ALL canonical permissions to tenant_admin
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_admin_role_id, p.key
  from public.permissions p
  on conflict (role_id, permission_key) do nothing;

  -- Grant core read/finance/audit permissions to chief_accountant
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_chief_acc_role_id, p.key
  from public.permissions p
  where p.key in (
    'tenant.read',
    'branches.read',
    'members.read',
    'roles.read',
    'audit_logs.read',
    'accounting.access',
    'treasury.access',
    'reports.access'
  )
  on conflict (role_id, permission_key) do nothing;

  -- Grant scoped branch permissions to branch_accountant
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key
  from public.permissions p
  where p.key in (
    'tenant.read',
    'branches.read',
    'accounting.access',
    'treasury.access'
  )
  on conflict (role_id, permission_key) do nothing;

  -- Grant scoped sales permissions to sales_member
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key
  from public.permissions p
  where p.key in (
    'tenant.read',
    'branches.read',
    'sales.access',
    'inventory.access'
  )
  on conflict (role_id, permission_key) do nothing;

  -- Grant read & audit permissions to auditor
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key
  from public.permissions p
  where p.key in (
    'tenant.read',
    'branches.read',
    'members.read',
    'roles.read',
    'audit_logs.read',
    'reports.access'
  )
  on conflict (role_id, permission_key) do nothing;
end;
$$;

-- Restrict SECURITY DEFINER provisioning function to service_role / postgres only
revoke all on function public.provision_tenant_defaults(uuid) from public;
revoke all on function public.provision_tenant_defaults(uuid) from anon;
revoke all on function public.provision_tenant_defaults(uuid) from authenticated;
grant execute on function public.provision_tenant_defaults(uuid) to service_role;
