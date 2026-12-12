-- ============================================================================
-- MK ERP — Specialized Modules Wave 4: Recurring Automation & Print Readiness
-- Migration 0062: Automations Permissions, Module Entitlements,
--                 Recurring Templates & Execution Logs Schema + RLS
-- ============================================================================

-- 1. Register Automations permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('automations.read', 'automations', 'View recurring invoices, recurring journals, and run logs', 'عرض قوالب الفواتير والقيود المتكررة وسجل التشغيل'),
  ('automations.manage', 'automations', 'Create, pause, and execute recurring invoices and journal templates', 'إدارة وتشغيل الفواتير والقيود المتكررة التلقائية')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in ('automations.read', 'automations.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('branch_accountant', 'auditor')
  and p.key = 'automations.read'
on conflict (role_id, permission_key) do nothing;

-- Align 'automations' module on business & enterprise plans
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_append(allowed_modules, 'automations')) as m
)
where code in ('business', 'enterprise')
  and not ('automations' = any(allowed_modules));

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, 'automations', true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 2. Recurring Templates Table
create table if not exists public.recurring_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  template_kind text not null check (template_kind in ('journal_entry', 'sales_invoice')),
  code text not null,
  name_ar text not null,
  name_en text not null,
  frequency text not null default 'monthly'
    check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  interval_count integer not null default 1 check (interval_count between 1 and 24),
  start_date date not null,
  next_run_date date not null,
  end_date date,
  auto_post boolean not null default false,
  payload jsonb not null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed')),
  runs_count integer not null default 0 check (runs_count >= 0),
  last_run_at timestamptz,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  check (end_date is null or end_date >= start_date)
);

create index if not exists idx_recurring_templates_due
  on public.recurring_templates (tenant_id, status, next_run_date);

-- 3. Recurring Execution Logs (Idempotent per template + scheduled_date)
create table if not exists public.recurring_execution_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  template_id uuid not null references public.recurring_templates(id) on delete cascade,
  scheduled_date date not null,
  executed_at timestamptz not null default now(),
  generated_document_type text not null
    check (generated_document_type in ('journal_entry', 'sales_invoice')),
  generated_document_id uuid,
  status text not null check (status in ('generated_draft', 'auto_posted', 'failed')),
  error_message text,
  executed_by uuid references auth.users(id) on delete set null,
  unique (template_id, scheduled_date)
);

create index if not exists idx_recurring_exec_logs_tenant
  on public.recurring_execution_logs (tenant_id, executed_at desc);

-- 4. Strict RLS + FORCE RLS
alter table public.recurring_templates enable row level security;
alter table public.recurring_templates force row level security;

alter table public.recurring_execution_logs enable row level security;
alter table public.recurring_execution_logs force row level security;

drop policy if exists recurring_templates_read on public.recurring_templates;
create policy recurring_templates_read on public.recurring_templates
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'automations.read')
    and public.can_access_branch(tenant_id, branch_id)
  );

drop policy if exists recurring_execution_logs_read on public.recurring_execution_logs;
create policy recurring_execution_logs_read on public.recurring_execution_logs
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'automations.read')
  );

grant select on public.recurring_templates to authenticated;
grant select on public.recurring_execution_logs to authenticated;
