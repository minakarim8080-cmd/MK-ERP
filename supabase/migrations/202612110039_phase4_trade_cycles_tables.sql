-- ============================================================================
-- MK ERP — Phase 4 (Step 2A): Order-to-Cash & Procure-to-Pay Tables & RLS
-- ============================================================================

-- 1. Sales Quotations
create table if not exists public.sales_quotations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  quotation_number text not null,
  quotation_date date not null default current_date,
  valid_until date,
  customer_id uuid not null,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  exchange_rate numeric(18, 6) not null default 1 check (exchange_rate > 0),
  subtotal numeric(18, 4) not null default 0 check (subtotal >= 0),
  discount_total numeric(18, 4) not null default 0 check (discount_total >= 0),
  tax_total numeric(18, 4) not null default 0 check (tax_total >= 0),
  grand_total numeric(18, 4) not null default 0 check (grand_total >= 0),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'converted', 'expired')),
  converted_sales_order_id uuid,
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_sales_quotations_tenant_num unique (tenant_id, quotation_number),
  constraint uq_sales_quotations_tenant_id unique (tenant_id, id),
  constraint fk_sq_cust foreign key (tenant_id, customer_id) references public.customers(tenant_id, id) on delete restrict
);

create table if not exists public.sales_quotation_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quotation_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  description text,
  qty numeric(18, 4) not null check (qty > 0),
  unit_price numeric(18, 4) not null default 0 check (unit_price >= 0),
  discount_amount numeric(18, 4) not null default 0 check (discount_amount >= 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  line_subtotal numeric(18, 4) not null default 0,
  line_tax numeric(18, 4) not null default 0,
  line_total numeric(18, 4) not null default 0,
  constraint fk_sq_lines_hdr foreign key (tenant_id, quotation_id) references public.sales_quotations(tenant_id, id) on delete cascade,
  constraint fk_sq_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict
);

-- 2. Sales Orders
create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  warehouse_id uuid,
  order_number text not null,
  order_date date not null default current_date,
  expected_delivery_date date,
  customer_id uuid not null,
  quotation_id uuid,
  receivable_gl_account_id uuid not null,
  sales_gl_account_id uuid not null,
  tax_gl_account_id uuid,
  cogs_gl_account_id uuid,
  inventory_gl_account_id uuid,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  exchange_rate numeric(18, 6) not null default 1 check (exchange_rate > 0),
  subtotal numeric(18, 4) not null default 0 check (subtotal >= 0),
  discount_total numeric(18, 4) not null default 0 check (discount_total >= 0),
  tax_total numeric(18, 4) not null default 0 check (tax_total >= 0),
  grand_total numeric(18, 4) not null default 0 check (grand_total >= 0),
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'partially_delivered', 'delivered', 'invoiced', 'cancelled')),
  notes text,
  created_by uuid not null references auth.users(id),
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_sales_orders_tenant_num unique (tenant_id, order_number),
  constraint uq_sales_orders_tenant_id unique (tenant_id, id),
  constraint fk_so_cust foreign key (tenant_id, customer_id) references public.customers(tenant_id, id) on delete restrict,
  constraint fk_so_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict
);

create table if not exists public.sales_order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  sales_order_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  description text,
  qty_ordered numeric(18, 4) not null check (qty_ordered > 0),
  qty_delivered numeric(18, 4) not null default 0 check (qty_delivered >= 0 and qty_delivered <= qty_ordered),
  qty_invoiced numeric(18, 4) not null default 0 check (qty_invoiced >= 0 and qty_invoiced <= qty_ordered),
  unit_price numeric(18, 4) not null default 0 check (unit_price >= 0),
  discount_amount numeric(18, 4) not null default 0 check (discount_amount >= 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  line_subtotal numeric(18, 4) not null default 0,
  line_tax numeric(18, 4) not null default 0,
  line_total numeric(18, 4) not null default 0,
  constraint uq_so_lines_tenant_id unique (tenant_id, id),
  constraint fk_so_lines_hdr foreign key (tenant_id, sales_order_id) references public.sales_orders(tenant_id, id) on delete cascade,
  constraint fk_so_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict
);

-- 3. Delivery Notes
create table if not exists public.delivery_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  warehouse_id uuid not null,
  delivery_number text not null,
  delivery_date date not null default current_date,
  sales_order_id uuid not null,
  customer_id uuid not null,
  cogs_gl_account_id uuid,
  inventory_gl_account_id uuid,
  total_cogs numeric(18, 4) not null default 0 check (total_cogs >= 0),
  status text not null default 'posted' check (status in ('posted', 'partially_returned', 'returned')),
  journal_entry_id uuid references public.journal_entries(id),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_delivery_notes_tenant_num unique (tenant_id, delivery_number),
  constraint uq_delivery_notes_tenant_id unique (tenant_id, id),
  constraint fk_dn_so foreign key (tenant_id, sales_order_id) references public.sales_orders(tenant_id, id) on delete restrict,
  constraint fk_dn_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_dn_cust foreign key (tenant_id, customer_id) references public.customers(tenant_id, id) on delete restrict
);

create table if not exists public.delivery_note_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  delivery_note_id uuid not null,
  line_number integer not null check (line_number > 0),
  sales_order_line_id uuid not null,
  item_id uuid not null,
  lot_id uuid,
  qty numeric(18, 4) not null check (qty > 0),
  qty_returned numeric(18, 4) not null default 0 check (qty_returned >= 0 and qty_returned <= qty),
  cogs_unit_cost numeric(18, 4) not null default 0 check (cogs_unit_cost >= 0),
  cogs_total numeric(18, 4) not null default 0 check (cogs_total >= 0),
  constraint uq_dn_lines_tenant_id unique (tenant_id, id),
  constraint fk_dn_lines_hdr foreign key (tenant_id, delivery_note_id) references public.delivery_notes(tenant_id, id) on delete cascade,
  constraint fk_dn_lines_sol foreign key (tenant_id, sales_order_line_id) references public.sales_order_lines(tenant_id, id) on delete restrict,
  constraint fk_dn_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict,
  constraint fk_dn_lines_lot foreign key (tenant_id, lot_id) references public.inventory_lots(tenant_id, id) on delete restrict
);

-- 4. Purchase Orders & Goods Receipts (GRN)
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  warehouse_id uuid,
  order_number text not null,
  order_date date not null default current_date,
  expected_receipt_date date,
  supplier_id uuid not null,
  payable_gl_account_id uuid not null,
  inventory_gl_account_id uuid not null,
  grni_gl_account_id uuid not null,
  tax_gl_account_id uuid,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  exchange_rate numeric(18, 6) not null default 1 check (exchange_rate > 0),
  subtotal numeric(18, 4) not null default 0 check (subtotal >= 0),
  discount_total numeric(18, 4) not null default 0 check (discount_total >= 0),
  tax_total numeric(18, 4) not null default 0 check (tax_total >= 0),
  grand_total numeric(18, 4) not null default 0 check (grand_total >= 0),
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'partially_received', 'received', 'billed', 'cancelled')),
  notes text,
  created_by uuid not null references auth.users(id),
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_purchase_orders_tenant_num unique (tenant_id, order_number),
  constraint uq_purchase_orders_tenant_id unique (tenant_id, id),
  constraint fk_po_sup foreign key (tenant_id, supplier_id) references public.suppliers(tenant_id, id) on delete restrict,
  constraint fk_po_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict
);

create table if not exists public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  purchase_order_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  description text,
  qty_ordered numeric(18, 4) not null check (qty_ordered > 0),
  qty_received numeric(18, 4) not null default 0 check (qty_received >= 0 and qty_received <= qty_ordered),
  qty_billed numeric(18, 4) not null default 0 check (qty_billed >= 0 and qty_billed <= qty_ordered),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  discount_amount numeric(18, 4) not null default 0 check (discount_amount >= 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  line_subtotal numeric(18, 4) not null default 0,
  line_tax numeric(18, 4) not null default 0,
  line_total numeric(18, 4) not null default 0,
  constraint uq_po_lines_tenant_id unique (tenant_id, id),
  constraint fk_po_lines_hdr foreign key (tenant_id, purchase_order_id) references public.purchase_orders(tenant_id, id) on delete cascade,
  constraint fk_po_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict
);

create table if not exists public.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  warehouse_id uuid not null,
  grn_number text not null,
  receipt_date date not null default current_date,
  purchase_order_id uuid not null,
  supplier_id uuid not null,
  inventory_gl_account_id uuid not null,
  grni_gl_account_id uuid not null,
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  status text not null default 'posted' check (status in ('posted', 'returned')),
  journal_entry_id uuid references public.journal_entries(id),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_goods_receipts_tenant_num unique (tenant_id, grn_number),
  constraint uq_goods_receipts_tenant_id unique (tenant_id, id),
  constraint fk_grn_po foreign key (tenant_id, purchase_order_id) references public.purchase_orders(tenant_id, id) on delete restrict,
  constraint fk_grn_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_grn_sup foreign key (tenant_id, supplier_id) references public.suppliers(tenant_id, id) on delete restrict
);

create table if not exists public.goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  goods_receipt_id uuid not null,
  line_number integer not null check (line_number > 0),
  purchase_order_line_id uuid not null,
  item_id uuid not null,
  lot_id uuid,
  lot_number text,
  serial_number text,
  expiry_date date,
  qty numeric(18, 4) not null check (qty > 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  constraint uq_grn_lines_tenant_id unique (tenant_id, id),
  constraint fk_grn_lines_hdr foreign key (tenant_id, goods_receipt_id) references public.goods_receipts(tenant_id, id) on delete cascade,
  constraint fk_grn_lines_pol foreign key (tenant_id, purchase_order_line_id) references public.purchase_order_lines(tenant_id, id) on delete restrict,
  constraint fk_grn_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict,
  constraint fk_grn_lines_lot foreign key (tenant_id, lot_id) references public.inventory_lots(tenant_id, id) on delete restrict
);

-- 5. Link Sales Invoices & Purchase Invoices to Orders/Deliveries/GRNs
alter table public.sales_invoices
  add column if not exists sales_order_id uuid references public.sales_orders(id),
  add column if not exists delivery_note_id uuid references public.delivery_notes(id),
  add column if not exists stock_fulfilled_via_delivery boolean not null default false,
  add column if not exists original_invoice_id uuid references public.sales_invoices(id);

alter table public.sales_invoice_lines
  add column if not exists sales_order_line_id uuid references public.sales_order_lines(id),
  add column if not exists delivery_note_line_id uuid references public.delivery_note_lines(id),
  add column if not exists lot_id uuid references public.inventory_lots(id);

alter table public.purchase_invoices
  add column if not exists purchase_order_id uuid references public.purchase_orders(id),
  add column if not exists goods_receipt_id uuid references public.goods_receipts(id),
  add column if not exists stock_received_via_grn boolean not null default false,
  add column if not exists original_invoice_id uuid references public.purchase_invoices(id);

alter table public.purchase_invoice_lines
  add column if not exists purchase_order_line_id uuid references public.purchase_order_lines(id),
  add column if not exists goods_receipt_line_id uuid references public.goods_receipt_lines(id),
  add column if not exists lot_id uuid references public.inventory_lots(id);

-- Triggers for updated_at
drop trigger if exists trg_sales_quotations_updated_at on public.sales_quotations;
create trigger trg_sales_quotations_updated_at before update on public.sales_quotations for each row execute function public.set_updated_at();
drop trigger if exists trg_sales_orders_updated_at on public.sales_orders;
create trigger trg_sales_orders_updated_at before update on public.sales_orders for each row execute function public.set_updated_at();
drop trigger if exists trg_delivery_notes_updated_at on public.delivery_notes;
create trigger trg_delivery_notes_updated_at before update on public.delivery_notes for each row execute function public.set_updated_at();
drop trigger if exists trg_purchase_orders_updated_at on public.purchase_orders;
create trigger trg_purchase_orders_updated_at before update on public.purchase_orders for each row execute function public.set_updated_at();
drop trigger if exists trg_goods_receipts_updated_at on public.goods_receipts;
create trigger trg_goods_receipts_updated_at before update on public.goods_receipts for each row execute function public.set_updated_at();

-- Enable & Force RLS across all 10 tables
alter table public.sales_quotations enable row level security;
alter table public.sales_quotations force row level security;
alter table public.sales_quotation_lines enable row level security;
alter table public.sales_quotation_lines force row level security;
alter table public.sales_orders enable row level security;
alter table public.sales_orders force row level security;
alter table public.sales_order_lines enable row level security;
alter table public.sales_order_lines force row level security;
alter table public.delivery_notes enable row level security;
alter table public.delivery_notes force row level security;
alter table public.delivery_note_lines enable row level security;
alter table public.delivery_note_lines force row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_orders force row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.purchase_order_lines force row level security;
alter table public.goods_receipts enable row level security;
alter table public.goods_receipts force row level security;
alter table public.goods_receipt_lines enable row level security;
alter table public.goods_receipt_lines force row level security;

create policy sq_select on public.sales_quotations for select to authenticated using (public.has_tenant_permission(tenant_id, 'sales.read') or public.is_platform_admin());
create policy sql_select on public.sales_quotation_lines for select to authenticated using (public.has_tenant_permission(tenant_id, 'sales.read') or public.is_platform_admin());
create policy so_select on public.sales_orders for select to authenticated using (public.has_tenant_permission(tenant_id, 'sales.read') or public.is_platform_admin());
create policy sol_select on public.sales_order_lines for select to authenticated using (public.has_tenant_permission(tenant_id, 'sales.read') or public.is_platform_admin());
create policy dn_select on public.delivery_notes for select to authenticated using (public.has_tenant_permission(tenant_id, 'sales.read') or public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());
create policy dnl_select on public.delivery_note_lines for select to authenticated using (public.has_tenant_permission(tenant_id, 'sales.read') or public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

create policy po_select on public.purchase_orders for select to authenticated using (public.has_tenant_permission(tenant_id, 'purchases.read') or public.is_platform_admin());
create policy pol_select on public.purchase_order_lines for select to authenticated using (public.has_tenant_permission(tenant_id, 'purchases.read') or public.is_platform_admin());
create policy grn_select on public.goods_receipts for select to authenticated using (public.has_tenant_permission(tenant_id, 'purchases.read') or public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());
create policy grnl_select on public.goods_receipt_lines for select to authenticated using (public.has_tenant_permission(tenant_id, 'purchases.read') or public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

revoke all on table public.sales_quotations, public.sales_quotation_lines, public.sales_orders, public.sales_order_lines, public.delivery_notes, public.delivery_note_lines, public.purchase_orders, public.purchase_order_lines, public.goods_receipts, public.goods_receipt_lines from public, anon;
grant select on table public.sales_quotations, public.sales_quotation_lines, public.sales_orders, public.sales_order_lines, public.delivery_notes, public.delivery_note_lines, public.purchase_orders, public.purchase_order_lines, public.goods_receipts, public.goods_receipt_lines to authenticated, service_role;