-- ============================================================================
-- MK ERP — Specialized Modules Wave 3: Manufacturing (BOM, Work Centers & MRP)
-- Migration 0059: Permissions, Module Entitlements, Work Centers,
--                 Bills of Materials (BOM), Work Orders & WIP Schema + RLS
-- ============================================================================

-- 1. Register Manufacturing permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('manufacturing.read', 'manufacturing', 'View work centers, BOMs, and production work orders', 'عرض مراكز العمل وقوائم المواد وأوامر الإنتاج'),
  ('manufacturing.manage', 'manufacturing', 'Create and manage work centers, BOMs, and work orders', 'إدارة مراكز العمل وقوائم المواد وأوامر الإنتاج'),
  ('manufacturing.post', 'manufacturing', 'Issue raw materials to WIP and complete production orders', 'صرف الخامات واستلام الإنتاج التام وترحيل قيود التصنيع')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in ('manufacturing.read', 'manufacturing.manage', 'manufacturing.post')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'branch_accountant'
  and p.key in ('manufacturing.read', 'manufacturing.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key = 'manufacturing.read'
on conflict (role_id, permission_key) do nothing;

-- Align 'manufacturing' module on business & enterprise plans
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_append(allowed_modules, 'manufacturing')) as m
)
where code in ('business', 'enterprise')
  and not ('manufacturing' = any(allowed_modules));

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, 'manufacturing', true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 2. Work Centers / Production Lines
create table if not exists public.mrp_work_centers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  hourly_labor_rate numeric(18, 4) not null default 0 check (hourly_labor_rate >= 0),
  hourly_overhead_rate numeric(18, 4) not null default 0 check (hourly_overhead_rate >= 0),
  capacity_hours_per_day numeric(6, 2) not null default 8.00 check (capacity_hours_per_day > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

-- 3. Bills of Materials (BOM) & Component Lines
create table if not exists public.mrp_boms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  finished_item_id uuid not null references public.items(id) on delete restrict,
  default_work_center_id uuid references public.mrp_work_centers(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  version_number integer not null default 1 check (version_number >= 1),
  output_qty numeric(18, 4) not null default 1 check (output_qty > 0),
  routing_hours numeric(10, 2) not null default 0 check (routing_hours >= 0),
  is_active boolean not null default true,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists idx_mrp_boms_tenant_item
  on public.mrp_boms (tenant_id, finished_item_id, is_active);

create table if not exists public.mrp_bom_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bom_id uuid not null references public.mrp_boms(id) on delete cascade,
  line_number integer not null,
  component_item_id uuid not null references public.items(id) on delete restrict,
  qty_per_batch numeric(18, 4) not null check (qty_per_batch > 0),
  scrap_percent numeric(6, 2) not null default 0 check (scrap_percent between 0 and 100),
  notes text,
  created_at timestamptz not null default now(),
  unique (bom_id, line_number)
);

-- 4. Work Orders & Material Consumption
create table if not exists public.mrp_work_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  bom_id uuid not null references public.mrp_boms(id) on delete restrict,
  finished_item_id uuid not null references public.items(id) on delete restrict,
  work_center_id uuid references public.mrp_work_centers(id) on delete set null,
  raw_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  finished_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  wip_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  overhead_applied_gl_account_id uuid references public.accounts(id) on delete restrict,
  finished_goods_gl_account_id uuid references public.accounts(id) on delete restrict,
  wo_number text not null,
  order_date date not null default current_date,
  planned_qty numeric(18, 4) not null check (planned_qty > 0),
  produced_qty numeric(18, 4) not null default 0 check (produced_qty >= 0),
  actual_material_cost numeric(18, 4) not null default 0 check (actual_material_cost >= 0),
  actual_labor_cost numeric(18, 4) not null default 0 check (actual_labor_cost >= 0),
  actual_overhead_cost numeric(18, 4) not null default 0 check (actual_overhead_cost >= 0),
  total_production_cost numeric(18, 4) not null default 0 check (total_production_cost >= 0),
  unit_production_cost numeric(18, 4) not null default 0 check (unit_production_cost >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'released', 'materials_issued', 'completed', 'cancelled')),
  issue_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  completion_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  notes text,
  released_at timestamptz,
  issued_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, wo_number)
);

create index if not exists idx_mrp_work_orders_tenant_status
  on public.mrp_work_orders (tenant_id, status, order_date desc);

create table if not exists public.mrp_work_order_materials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  work_order_id uuid not null references public.mrp_work_orders(id) on delete cascade,
  line_number integer not null,
  component_item_id uuid not null references public.items(id) on delete restrict,
  planned_qty numeric(18, 4) not null check (planned_qty > 0),
  issued_qty numeric(18, 4) not null default 0 check (issued_qty >= 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  movement_id uuid references public.inventory_movements(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (work_order_id, line_number)
);

-- 5. Strict RLS + FORCE RLS on all 5 tables
alter table public.mrp_work_centers enable row level security;
alter table public.mrp_work_centers force row level security;

alter table public.mrp_boms enable row level security;
alter table public.mrp_boms force row level security;

alter table public.mrp_bom_lines enable row level security;
alter table public.mrp_bom_lines force row level security;

alter table public.mrp_work_orders enable row level security;
alter table public.mrp_work_orders force row level security;

alter table public.mrp_work_order_materials enable row level security;
alter table public.mrp_work_order_materials force row level security;

drop policy if exists mrp_work_centers_read on public.mrp_work_centers;
create policy mrp_work_centers_read on public.mrp_work_centers
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists mrp_boms_read on public.mrp_boms;
create policy mrp_boms_read on public.mrp_boms
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
  );

drop policy if exists mrp_bom_lines_read on public.mrp_bom_lines;
create policy mrp_bom_lines_read on public.mrp_bom_lines
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
  );

drop policy if exists mrp_work_orders_read on public.mrp_work_orders;
create policy mrp_work_orders_read on public.mrp_work_orders
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
    and public.can_access_branch(tenant_id, branch_id)
  );

drop policy if exists mrp_work_order_materials_read on public.mrp_work_order_materials;
create policy mrp_work_order_materials_read on public.mrp_work_order_materials
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
  );

grant select on public.mrp_work_centers to authenticated;
grant select on public.mrp_boms to authenticated;
grant select on public.mrp_bom_lines to authenticated;
grant select on public.mrp_work_orders to authenticated;
grant select on public.mrp_work_order_materials to authenticated;
