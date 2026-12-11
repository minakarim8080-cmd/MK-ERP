-- ============================================================================
-- MK ERP — Phase 4 (Step 1C): Physical Stocktaking Tables & RLS
-- ============================================================================

create table if not exists public.stocktake_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  session_number text not null,
  warehouse_id uuid not null,
  branch_id uuid,
  count_date date not null default current_date,
  variance_gl_account_id uuid not null,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved_posted', 'cancelled')),
  journal_entry_id uuid references public.journal_entries(id),
  notes text,
  created_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_stocktake_tenant_num unique (tenant_id, session_number),
  constraint uq_stocktake_tenant_id unique (tenant_id, id),
  constraint fk_stocktake_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_stocktake_var_gl foreign key (tenant_id, variance_gl_account_id) references public.accounts(tenant_id, id) on delete restrict
);

create table if not exists public.stocktake_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  session_id uuid not null,
  item_id uuid not null,
  system_qty numeric(18, 4) not null default 0,
  counted_qty numeric(18, 4) not null default 0 check (counted_qty >= 0),
  variance_qty numeric(18, 4) generated always as (counted_qty - system_qty) stored,
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  movement_id uuid references public.inventory_movements(id),
  notes text,
  constraint uq_stocktake_line_session_item unique (session_id, item_id),
  constraint fk_stocktake_lines_session foreign key (tenant_id, session_id) references public.stocktake_sessions(tenant_id, id) on delete cascade,
  constraint fk_stocktake_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict
);

drop trigger if exists trg_stocktake_sessions_updated_at on public.stocktake_sessions;
create trigger trg_stocktake_sessions_updated_at
  before update on public.stocktake_sessions
  for each row execute function public.set_updated_at();

alter table public.stocktake_sessions enable row level security;
alter table public.stocktake_sessions force row level security;
alter table public.stocktake_lines enable row level security;
alter table public.stocktake_lines force row level security;

drop policy if exists stocktake_sessions_select on public.stocktake_sessions;
create policy stocktake_sessions_select on public.stocktake_sessions
  for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

drop policy if exists stocktake_lines_select on public.stocktake_lines;
create policy stocktake_lines_select on public.stocktake_lines
  for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

revoke all on table public.stocktake_sessions from public, anon;
grant select on table public.stocktake_sessions to authenticated, service_role;
revoke all on table public.stocktake_lines from public, anon;
grant select on table public.stocktake_lines to authenticated, service_role;