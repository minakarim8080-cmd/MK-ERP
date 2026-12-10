-- ============================================================================
-- MK ERP — Phase 6: Sales, Purchases & Configurable Tax Engine
-- Migration 0016: Tax Rates, Sales Invoices, Purchase Invoices & Immutability
-- ============================================================================
-- Standards:
--   * Configurable tax rates per tenant (NEVER hardcoded VAT percentages).
--   * Egyptian e-invoicing readiness metadata (without claiming live ETA submission).
--   * Strict immutability on posted/reversed invoices and lines.
-- ============================================================================

-- 1. Configurable Tax Rates per Tenant (e.g. VAT 14%, Exempt 0%, WHT)
create table if not exists public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  rate_percent numeric(6, 2) not null check (rate_percent >= 0 and rate_percent <= 100),
  output_tax_gl_account_id uuid,
  input_tax_gl_account_id uuid,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint uq_tax_rates_tenant_code unique (tenant_id, code),
  constraint uq_tax_rates_tenant_id unique (tenant_id, id),
  constraint fk_tax_rates_output_gl
    foreign key (tenant_id, output_tax_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict,
  constraint fk_tax_rates_input_gl
    foreign key (tenant_id, input_tax_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

-- 2. Sales Invoices & Lines
create table if not exists public.sales_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_number text,
  document_type text not null default 'invoice' check (document_type in ('invoice', 'return')),
  payment_mode text not null default 'credit' check (payment_mode in ('credit', 'cash')),
  invoice_date date not null,
  due_date date not null,
  customer_id uuid not null,
  branch_id uuid,
  warehouse_id uuid,
  salesperson_user_id uuid references auth.users(id) on delete set null,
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
  total_cogs numeric(18, 4) not null default 0 check (total_cogs >= 0),
  status text not null default 'draft' check (status in ('draft', 'posted', 'reversed')),
  e_invoice_status text not null default 'not_submitted'
    check (e_invoice_status in ('not_submitted', 'ready', 'submitted', 'accepted', 'rejected')),
  e_invoice_uuid text,
  reference_number text,
  notes text,
  journal_entry_id uuid,
  reversal_journal_entry_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  reversed_by uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  reversal_reason text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_sales_invoices_tenant_id unique (tenant_id, id),
  constraint fk_sales_inv_customer foreign key (tenant_id, customer_id) references public.customers(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_warehouse foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_ar_gl foreign key (tenant_id, receivable_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_sales_gl foreign key (tenant_id, sales_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_tax_gl foreign key (tenant_id, tax_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_cogs_gl foreign key (tenant_id, cogs_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_inv_gl foreign key (tenant_id, inventory_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_journal foreign key (tenant_id, journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict,
  constraint fk_sales_inv_rev_journal foreign key (tenant_id, reversal_journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict
);

create unique index if not exists uq_sales_invoices_number
  on public.sales_invoices (tenant_id, invoice_number) where invoice_number is not null;
create unique index if not exists uq_sales_invoices_idempotency
  on public.sales_invoices (tenant_id, idempotency_key) where idempotency_key is not null;
create index if not exists idx_sales_invoices_tenant_date
  on public.sales_invoices (tenant_id, invoice_date desc, created_at desc);

create trigger trg_sales_invoices_updated_at
before update on public.sales_invoices
for each row execute function public.set_updated_at();

create table if not exists public.sales_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  sales_invoice_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  description text,
  qty numeric(18, 4) not null check (qty > 0),
  unit_price numeric(18, 4) not null check (unit_price >= 0),
  discount_amount numeric(18, 4) not null default 0 check (discount_amount >= 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  line_subtotal numeric(18, 4) not null default 0,
  line_tax numeric(18, 4) not null default 0,
  line_total numeric(18, 4) not null default 0,
  cogs_unit_cost numeric(18, 4) not null default 0,
  cogs_total numeric(18, 4) not null default 0,
  cost_center_id uuid,
  created_at timestamptz not null default now(),
  constraint uq_sales_inv_lines_num unique (sales_invoice_id, line_number),
  constraint fk_sales_lines_invoice foreign key (tenant_id, sales_invoice_id) references public.sales_invoices(tenant_id, id) on delete cascade,
  constraint fk_sales_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict,
  constraint fk_sales_lines_cc foreign key (tenant_id, cost_center_id) references public.cost_centers(tenant_id, id) on delete restrict
);

-- 3. Purchase Invoices & Lines
create table if not exists public.purchase_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_number text,
  supplier_invoice_number text,
  document_type text not null default 'invoice' check (document_type in ('invoice', 'return')),
  payment_mode text not null default 'credit' check (payment_mode in ('credit', 'cash')),
  invoice_date date not null,
  due_date date not null,
  supplier_id uuid not null,
  branch_id uuid,
  warehouse_id uuid,
  payable_gl_account_id uuid not null,
  inventory_gl_account_id uuid not null,
  tax_gl_account_id uuid,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  exchange_rate numeric(18, 6) not null default 1 check (exchange_rate > 0),
  subtotal numeric(18, 4) not null default 0 check (subtotal >= 0),
  discount_total numeric(18, 4) not null default 0 check (discount_total >= 0),
  tax_total numeric(18, 4) not null default 0 check (tax_total >= 0),
  grand_total numeric(18, 4) not null default 0 check (grand_total >= 0),
  status text not null default 'draft' check (status in ('draft', 'posted', 'reversed')),
  notes text,
  journal_entry_id uuid,
  reversal_journal_entry_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  reversed_by uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  reversal_reason text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_purchase_invoices_tenant_id unique (tenant_id, id),
  constraint fk_purch_inv_supplier foreign key (tenant_id, supplier_id) references public.suppliers(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_warehouse foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_ap_gl foreign key (tenant_id, payable_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_inv_gl foreign key (tenant_id, inventory_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_tax_gl foreign key (tenant_id, tax_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_journal foreign key (tenant_id, journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict,
  constraint fk_purch_inv_rev_journal foreign key (tenant_id, reversal_journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict
);

create unique index if not exists uq_purchase_invoices_number
  on public.purchase_invoices (tenant_id, invoice_number) where invoice_number is not null;
create unique index if not exists uq_purchase_invoices_idempotency
  on public.purchase_invoices (tenant_id, idempotency_key) where idempotency_key is not null;
create index if not exists idx_purchase_invoices_tenant_date
  on public.purchase_invoices (tenant_id, invoice_date desc, created_at desc);

create trigger trg_purchase_invoices_updated_at
before update on public.purchase_invoices
for each row execute function public.set_updated_at();

create table if not exists public.purchase_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  purchase_invoice_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  description text,
  qty numeric(18, 4) not null check (qty > 0),
  unit_cost numeric(18, 4) not null check (unit_cost >= 0),
  discount_amount numeric(18, 4) not null default 0 check (discount_amount >= 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  line_subtotal numeric(18, 4) not null default 0,
  line_tax numeric(18, 4) not null default 0,
  line_total numeric(18, 4) not null default 0,
  cost_center_id uuid,
  created_at timestamptz not null default now(),
  constraint uq_purch_inv_lines_num unique (purchase_invoice_id, line_number),
  constraint fk_purch_lines_invoice foreign key (tenant_id, purchase_invoice_id) references public.purchase_invoices(tenant_id, id) on delete cascade,
  constraint fk_purch_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict,
  constraint fk_purch_lines_cc foreign key (tenant_id, cost_center_id) references public.cost_centers(tenant_id, id) on delete restrict
);

-- 4. Line Computation & Strict Immutability Triggers
create or replace function public.compute_invoice_line_totals()
returns trigger
language plpgsql
as $$
declare
  v_gross numeric(18, 4);
  v_net numeric(18, 4);
begin
  if tg_table_name = 'sales_invoice_lines' then
    v_gross := round(new.qty * new.unit_price, 4);
  else
    v_gross := round(new.qty * new.unit_cost, 4);
  end if;

  if new.discount_amount > v_gross then
    raise exception 'Line discount cannot exceed line gross amount.' using errcode = '22023';
  end if;

  v_net := round(v_gross - new.discount_amount, 4);
  new.line_subtotal := v_net;
  new.line_tax := round(v_net * (new.tax_rate / 100.0), 4);
  new.line_total := round(v_net + new.line_tax, 4);
  return new;
end;
$$;

create trigger trg_compute_sales_line_totals
before insert or update on public.sales_invoice_lines
for each row execute function public.compute_invoice_line_totals();

create trigger trg_compute_purchase_line_totals
before insert or update on public.purchase_invoice_lines
for each row execute function public.compute_invoice_line_totals();

create or replace function public.guard_commercial_invoice_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.invoice_internal', true) = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_internal and (new.status <> 'draft' or new.invoice_number is not null or new.journal_entry_id is not null) then
      raise exception 'Invoices must be created as draft and posted via the server posting RPC.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_internal then
      if old.status in ('posted', 'reversed') then
        raise exception 'Posted or reversed invoices are immutable. Use the reversal workflow instead.'
          using errcode = '42501';
      end if;
      if new.status <> 'draft' then
        raise exception 'Direct status mutation to posted/reversed is prohibited.'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then
      raise exception 'Posted or reversed invoices cannot be deleted.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create trigger trg_guard_sales_invoice_lifecycle
before insert or update or delete on public.sales_invoices
for each row execute function public.guard_commercial_invoice_lifecycle();

create trigger trg_guard_purchase_invoice_lifecycle
before insert or update or delete on public.purchase_invoices
for each row execute function public.guard_commercial_invoice_lifecycle();
