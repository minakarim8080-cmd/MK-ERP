-- ============================================================================
-- MK ERP — Phase 7: Inventory & Warehouses (IAS 2 Perpetual Weighted Average)
-- Migration 0013: Categories, Units, Items, Warehouses, Stock Balances & Ledger
-- ============================================================================
-- International Standard Compliance (IAS 2):
--   * Perpetual inventory valuation using Weighted Average Cost (NUMERIC(18,4)).
--   * Negative stock is blocked by default to protect COGS integrity.
--   * Every stock movement is append-only and links directly to journal_entry_id.
--   * Supports SKU, barcode, UOM, reorder alerts, multi-warehouse & branch transfers.
-- ============================================================================

-- 1. Item Categories (Tenant-Scoped)
create table if not exists public.item_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_item_categories_tenant_code unique (tenant_id, code),
  constraint uq_item_categories_tenant_id unique (tenant_id, id)
);

create trigger trg_item_categories_updated_at
before update on public.item_categories
for each row execute function public.set_updated_at();

-- 2. Units of Measure (Tenant-Scoped, e.g. Piece, Dozen, Box, Meter, Kg)
create table if not exists public.units_of_measure (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  conversion_factor numeric(18, 6) not null default 1 check (conversion_factor > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint uq_uom_tenant_code unique (tenant_id, code),
  constraint uq_uom_tenant_id unique (tenant_id, id)
);

-- 3. Items / Products (Applicable across Wholesale, Retail, Services & Manufacturing)
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid,
  base_uom_id uuid,
  sku text not null,
  barcode text,
  name_ar text not null,
  name_en text not null,
  item_type text not null default 'stocked' check (item_type in ('stocked', 'service', 'non_stock')),
  valuation_method text not null default 'weighted_average'
    check (valuation_method in ('weighted_average', 'fifo', 'standard')),
  default_sale_price numeric(18, 4) not null default 0 check (default_sale_price >= 0),
  default_purchase_cost numeric(18, 4) not null default 0 check (default_purchase_cost >= 0),
  default_tax_rate numeric(6, 2) not null default 0 check (default_tax_rate >= 0 and default_tax_rate <= 100),
  min_stock_level numeric(18, 4) not null default 0 check (min_stock_level >= 0),
  inventory_gl_account_id uuid,
  cogs_gl_account_id uuid,
  sales_gl_account_id uuid,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_items_tenant_sku unique (tenant_id, sku),
  constraint uq_items_tenant_id unique (tenant_id, id),
  constraint fk_items_category
    foreign key (tenant_id, category_id)
    references public.item_categories(tenant_id, id)
    on delete set null,
  constraint fk_items_uom
    foreign key (tenant_id, base_uom_id)
    references public.units_of_measure(tenant_id, id)
    on delete set null,
  constraint fk_items_inv_gl
    foreign key (tenant_id, inventory_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict,
  constraint fk_items_cogs_gl
    foreign key (tenant_id, cogs_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict,
  constraint fk_items_sales_gl
    foreign key (tenant_id, sales_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create unique index if not exists uq_items_tenant_barcode
  on public.items (tenant_id, barcode)
  where barcode is not null and barcode <> '';

create index if not exists idx_items_tenant_active on public.items (tenant_id, is_active, item_type);

create trigger trg_items_updated_at
before update on public.items
for each row execute function public.set_updated_at();

-- 4. Warehouses (Multi-Warehouse per Tenant, Optionally Linked to a Branch)
create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  code text not null,
  name_ar text not null,
  name_en text not null,
  location text,
  inventory_gl_account_id uuid,
  allow_negative_stock boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_warehouses_tenant_code unique (tenant_id, code),
  constraint uq_warehouses_tenant_id unique (tenant_id, id),
  constraint fk_warehouses_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete restrict,
  constraint fk_warehouses_inv_gl
    foreign key (tenant_id, inventory_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_warehouses_tenant_branch
  on public.warehouses (tenant_id, branch_id, is_active);

create trigger trg_warehouses_updated_at
before update on public.warehouses
for each row execute function public.set_updated_at();

-- 5. Real-Time Perpetual Inventory Balances (Locked FOR UPDATE inside Stock RPCs)
--    System-maintained ONLY via atomic stock movement functions (never edited by browser).
create table if not exists public.inventory_balances (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null,
  item_id uuid not null,
  qty_on_hand numeric(18, 4) not null default 0,
  avg_unit_cost numeric(18, 4) not null default 0 check (avg_unit_cost >= 0),
  total_value numeric(18, 4) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (warehouse_id, item_id),
  constraint fk_inv_balances_warehouse
    foreign key (tenant_id, warehouse_id)
    references public.warehouses(tenant_id, id)
    on delete restrict,
  constraint fk_inv_balances_item
    foreign key (tenant_id, item_id)
    references public.items(tenant_id, id)
    on delete restrict
);

create index if not exists idx_inv_balances_tenant_item
  on public.inventory_balances (tenant_id, item_id);

-- 6. Immutable Inventory Movement Ledger (Append-Only Stock Card)
create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  movement_number text not null,
  movement_date date not null,
  movement_type text not null check (
    movement_type in (
      'opening_stock',
      'purchase_receipt',
      'sales_issue',
      'sales_return',
      'purchase_return',
      'transfer_out',
      'transfer_in',
      'adjustment_in',
      'adjustment_out'
    )
  ),
  warehouse_id uuid not null,
  branch_id uuid,
  item_id uuid not null,
  qty_in numeric(18, 4) not null default 0 check (qty_in >= 0),
  qty_out numeric(18, 4) not null default 0 check (qty_out >= 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  balance_qty_after numeric(18, 4) not null,
  avg_cost_after numeric(18, 4) not null check (avg_cost_after >= 0),
  source_module text not null,
  source_document_id uuid,
  journal_entry_id uuid,
  reference_number text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint chk_inv_movements_exclusive_io check (not (qty_in > 0 and qty_out > 0)),
  constraint chk_inv_movements_non_zero check (qty_in > 0 or qty_out > 0),
  constraint fk_inv_movements_warehouse
    foreign key (tenant_id, warehouse_id)
    references public.warehouses(tenant_id, id)
    on delete restrict,
  constraint fk_inv_movements_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete restrict,
  constraint fk_inv_movements_item
    foreign key (tenant_id, item_id)
    references public.items(tenant_id, id)
    on delete restrict,
  constraint fk_inv_movements_journal
    foreign key (tenant_id, journal_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete restrict
);

create index if not exists idx_inv_movements_tenant_item_date
  on public.inventory_movements (tenant_id, item_id, movement_date desc, created_at desc);

create index if not exists idx_inv_movements_tenant_warehouse
  on public.inventory_movements (tenant_id, warehouse_id, movement_date desc);

-- Enforce append-only immutability on inventory_movements
create or replace function public.guard_inventory_movements_immutability()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception 'Inventory movements ledger is append-only and immutable.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_guard_inventory_movements_immutability
before update or delete on public.inventory_movements
for each row execute function public.guard_inventory_movements_immutability();
