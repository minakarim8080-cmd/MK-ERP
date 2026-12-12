-- ============================================================================
-- MK ERP — Specialized Modules Wave 1: Fixed Assets (IAS 16) & Financial Budgets
-- Migration 0051: Journal Source Module, Permissions, Module Entitlements,
--                 Fixed Assets & Financial Budgets Schema + RLS
-- ============================================================================

-- 1. Widen journal_entries.source_module to include fixed_assets & manufacturing
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.journal_entries'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%source_module%'
  loop
    execute format('alter table public.journal_entries drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.journal_entries
  add constraint chk_journal_entries_source_module
  check (source_module in (
    'manual', 'opening_balance', 'reversal', 'system', 'treasury',
    'sales', 'purchases', 'inventory', 'pos', 'expenses', 'payroll',
    'fx_revaluation', 'bank_reconciliation', 'fixed_assets', 'manufacturing'
  ));

-- 2. Register granular permissions for Fixed Assets & Budgets
insert into public.permissions (key, module, description, description_ar)
values
  ('accounting.assets.read', 'accounting', 'View fixed assets and depreciation schedules', 'عرض سجل الأصول الثابتة وجداول الإهلاك'),
  ('accounting.assets.manage', 'accounting', 'Create and manage fixed assets and categories', 'تعريف وإدارة الأصول الثابتة وفئاتها'),
  ('accounting.assets.depreciate', 'accounting', 'Run asset depreciation and post asset disposals', 'تشغيل وترحيل إهلاك الأصول واستبعادها'),
  ('accounting.budgets.read', 'accounting', 'View financial budgets and variance analysis', 'عرض الموازنات التقديرية وتحليل الانحرافات'),
  ('accounting.budgets.manage', 'accounting', 'Create and approve financial budgets', 'إعداد واعتماد الموازنات التقديرية')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in (
    'accounting.assets.read',
    'accounting.assets.manage',
    'accounting.assets.depreciate',
    'accounting.budgets.read',
    'accounting.budgets.manage'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('branch_accountant', 'auditor')
  and p.key in ('accounting.assets.read', 'accounting.budgets.read')
on conflict (role_id, permission_key) do nothing;

-- Align subscription plans & tenant module entitlements ('assets')
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_append(allowed_modules, 'assets')) as m
)
where code in ('business', 'enterprise')
  and not ('assets' = any(allowed_modules));

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, 'assets', true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 3. Fixed Asset Categories
create table if not exists public.fixed_asset_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  depreciation_method text not null default 'straight_line'
    check (depreciation_method in ('straight_line', 'declining_balance')),
  useful_life_months integer not null check (useful_life_months between 1 and 1200),
  declining_rate_pct numeric(6, 2) not null default 25.00
    check (declining_rate_pct > 0 and declining_rate_pct <= 100),
  asset_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  accum_depr_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  depr_expense_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  disposal_gain_loss_gl_account_id uuid references public.accounts(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

-- 4. Fixed Assets Register (IAS 16)
create table if not exists public.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid not null references public.fixed_asset_categories(id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  asset_code text not null,
  name_ar text not null,
  name_en text not null,
  serial_number text,
  location_details text,
  acquisition_date date not null,
  in_service_date date not null,
  purchase_cost numeric(18, 4) not null check (purchase_cost > 0),
  salvage_value numeric(18, 4) not null default 0 check (salvage_value >= 0),
  opening_accum_depreciation numeric(18, 4) not null default 0 check (opening_accum_depreciation >= 0),
  depreciation_method text not null
    check (depreciation_method in ('straight_line', 'declining_balance')),
  useful_life_months integer not null check (useful_life_months between 1 and 1200),
  declining_rate_pct numeric(6, 2) not null default 25.00
    check (declining_rate_pct > 0 and declining_rate_pct <= 100),
  posted_depreciation_total numeric(18, 4) not null default 0 check (posted_depreciation_total >= 0),
  net_book_value numeric(18, 4) not null check (net_book_value >= 0),
  asset_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  accum_depr_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  depr_expense_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  disposal_gain_loss_gl_account_id uuid references public.accounts(id) on delete restrict,
  acquisition_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  disposal_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  disposed_at date,
  disposal_proceeds numeric(18, 4),
  disposal_gain_loss numeric(18, 4),
  status text not null default 'active'
    check (status in ('draft', 'active', 'fully_depreciated', 'disposed')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, asset_code),
  check (in_service_date >= acquisition_date),
  check (salvage_value + opening_accum_depreciation <= purchase_cost)
);

create index if not exists idx_fixed_assets_tenant_status
  on public.fixed_assets (tenant_id, status, in_service_date);

-- 5. Posted Depreciation Ledger Entries
create table if not exists public.fixed_asset_depreciation_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null references public.fixed_assets(id) on delete cascade,
  fiscal_period_id uuid not null references public.fiscal_periods(id) on delete restrict,
  period_end_date date not null,
  depreciation_amount numeric(18, 4) not null check (depreciation_amount > 0),
  accumulated_after numeric(18, 4) not null check (accumulated_after >= 0),
  nbv_after numeric(18, 4) not null check (nbv_after >= 0),
  journal_entry_id uuid not null references public.journal_entries(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (asset_id, fiscal_period_id)
);

create index if not exists idx_fixed_asset_depr_tenant_period
  on public.fixed_asset_depreciation_entries (tenant_id, fiscal_period_id);

-- 6. Financial Budgets & Budget Lines
create table if not exists public.financial_budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fiscal_year_id uuid not null references public.fiscal_years(id) on delete restrict,
  branch_id uuid references public.branches(id) on delete set null,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  status text not null default 'active' check (status in ('draft', 'active', 'archived')),
  alert_threshold_pct numeric(6, 2) not null default 90.00
    check (alert_threshold_pct between 1 and 200),
  notes text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create table if not exists public.financial_budget_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  budget_id uuid not null references public.financial_budgets(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete restrict,
  fiscal_period_id uuid references public.fiscal_periods(id) on delete restrict,
  target_amount numeric(18, 4) not null check (target_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_financial_budget_lines_budget
  on public.financial_budget_lines (budget_id, account_id, fiscal_period_id);

-- 7. Strict RLS + FORCE RLS on all 5 tables
alter table public.fixed_asset_categories enable row level security;
alter table public.fixed_asset_categories force row level security;

alter table public.fixed_assets enable row level security;
alter table public.fixed_assets force row level security;

alter table public.fixed_asset_depreciation_entries enable row level security;
alter table public.fixed_asset_depreciation_entries force row level security;

alter table public.financial_budgets enable row level security;
alter table public.financial_budgets force row level security;

alter table public.financial_budget_lines enable row level security;
alter table public.financial_budget_lines force row level security;

drop policy if exists fixed_asset_categories_read on public.fixed_asset_categories;
create policy fixed_asset_categories_read
  on public.fixed_asset_categories
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'accounting.assets.read')
  );

drop policy if exists fixed_assets_read on public.fixed_assets;
create policy fixed_assets_read
  on public.fixed_assets
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'accounting.assets.read')
    and public.can_access_branch(tenant_id, branch_id)
  );

drop policy if exists fixed_asset_depreciation_entries_read on public.fixed_asset_depreciation_entries;
create policy fixed_asset_depreciation_entries_read
  on public.fixed_asset_depreciation_entries
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'accounting.assets.read')
  );

drop policy if exists financial_budgets_read on public.financial_budgets;
create policy financial_budgets_read
  on public.financial_budgets
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'accounting.budgets.read')
      or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    )
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists financial_budget_lines_read on public.financial_budget_lines;
create policy financial_budget_lines_read
  on public.financial_budget_lines
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'accounting.budgets.read')
      or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    )
  );

grant select on public.fixed_asset_categories to authenticated;
grant select on public.fixed_assets to authenticated;
grant select on public.fixed_asset_depreciation_entries to authenticated;
grant select on public.financial_budgets to authenticated;
grant select on public.financial_budget_lines to authenticated;
