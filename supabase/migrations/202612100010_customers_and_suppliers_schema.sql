-- ============================================================================
-- MK ERP — Phase 5: Customers & Suppliers (AR / AP Subledger Foundation)
-- Migration 0010: Price Lists, Customers, Suppliers, Party Ledger & Treasury Links
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Customer Price Lists (Tenant-Scoped Wholesale / Retail Pricing Tiers)
-- ----------------------------------------------------------------------------
create table if not exists public.price_lists (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  default_discount_percent numeric(6, 2) not null default 0
    check (default_discount_percent >= 0 and default_discount_percent <= 100),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_price_lists_tenant_code unique (tenant_id, code),
  constraint uq_price_lists_tenant_id unique (tenant_id, id)
);

create index if not exists idx_price_lists_tenant on public.price_lists (tenant_id, is_active);

create trigger trg_price_lists_updated_at
before update on public.price_lists
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Customers (Tenant-Scoped with Credit Limits, Payment Terms & Tax Info)
-- ----------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  price_list_id uuid,
  receivable_gl_account_id uuid,
  code text not null,
  name_ar text not null,
  name_en text not null,
  contact_name text,
  phone text,
  email text,
  address text,
  city text,
  tax_registration_number text,
  commercial_register text,
  credit_limit numeric(18, 4) not null default 0 check (credit_limit >= 0),
  payment_terms_days integer not null default 0 check (payment_terms_days >= 0),
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_customers_tenant_code unique (tenant_id, code),
  constraint uq_customers_tenant_id unique (tenant_id, id),
  constraint fk_customers_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete set null,
  constraint fk_customers_price_list
    foreign key (tenant_id, price_list_id)
    references public.price_lists(tenant_id, id)
    on delete set null,
  constraint fk_customers_receivable_gl
    foreign key (tenant_id, receivable_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_customers_tenant_active on public.customers (tenant_id, is_active);
create index if not exists idx_customers_tenant_branch on public.customers (tenant_id, branch_id) where branch_id is not null;

create trigger trg_customers_updated_at
before update on public.customers
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Suppliers (Tenant-Scoped with Payment Terms & Tax Info)
-- ----------------------------------------------------------------------------
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payable_gl_account_id uuid,
  code text not null,
  name_ar text not null,
  name_en text not null,
  contact_name text,
  phone text,
  email text,
  address text,
  city text,
  tax_registration_number text,
  commercial_register text,
  payment_terms_days integer not null default 0 check (payment_terms_days >= 0),
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_suppliers_tenant_code unique (tenant_id, code),
  constraint uq_suppliers_tenant_id unique (tenant_id, id),
  constraint fk_suppliers_payable_gl
    foreign key (tenant_id, payable_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_suppliers_tenant_active on public.suppliers (tenant_id, is_active);

create trigger trg_suppliers_updated_at
before update on public.suppliers
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Party Subledger Entries (Append-Only AR / AP Ledger Linked to GL Journals)
--    Balances and Aging Reports are derived strictly from posted entries here.
-- ----------------------------------------------------------------------------
create table if not exists public.party_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  party_type text not null check (party_type in ('customer', 'supplier')),
  customer_id uuid,
  supplier_id uuid,
  branch_id uuid,
  entry_date date not null,
  due_date date not null,
  source_type text not null check (
    source_type in (
      'opening_balance',
      'sales_invoice',
      'sales_return',
      'purchase_invoice',
      'purchase_return',
      'receipt',
      'payment',
      'credit_note',
      'debit_note',
      'reversal'
    )
  ),
  source_id uuid,
  journal_entry_id uuid not null,
  reference_number text,
  description text not null,
  debit numeric(18, 4) not null default 0 check (debit >= 0),
  credit numeric(18, 4) not null default 0 check (credit >= 0),
  created_at timestamptz not null default now(),
  constraint chk_party_ledger_target check (
    (party_type = 'customer' and customer_id is not null and supplier_id is null)
    or (party_type = 'supplier' and supplier_id is not null and customer_id is null)
  ),
  constraint chk_party_ledger_exclusive_dc check (not (debit > 0 and credit > 0)),
  constraint chk_party_ledger_non_zero check (debit > 0 or credit > 0),
  constraint fk_party_ledger_customer
    foreign key (tenant_id, customer_id)
    references public.customers(tenant_id, id)
    on delete restrict,
  constraint fk_party_ledger_supplier
    foreign key (tenant_id, supplier_id)
    references public.suppliers(tenant_id, id)
    on delete restrict,
  constraint fk_party_ledger_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete restrict,
  constraint fk_party_ledger_journal
    foreign key (tenant_id, journal_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete restrict
);

create index if not exists idx_party_ledger_customer_date
  on public.party_ledger_entries (tenant_id, customer_id, entry_date desc)
  where customer_id is not null;

create index if not exists idx_party_ledger_supplier_date
  on public.party_ledger_entries (tenant_id, supplier_id, entry_date desc)
  where supplier_id is not null;

create index if not exists idx_party_ledger_due_date
  on public.party_ledger_entries (tenant_id, party_type, due_date);

-- Prevent direct tampering with append-only AR/AP subledger
create or replace function public.guard_party_ledger_immutability()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception 'Party subledger entries are append-only and immutable. Use a reversal entry instead.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_guard_party_ledger_immutability
before update or delete on public.party_ledger_entries
for each row execute function public.guard_party_ledger_immutability();

-- ----------------------------------------------------------------------------
-- 5. Non-Destructive Link from Treasury Vouchers to Customers / Suppliers
-- ----------------------------------------------------------------------------
alter table public.treasury_vouchers
  add column if not exists customer_id uuid,
  add column if not exists supplier_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_treasury_vouchers_customer'
  ) then
    alter table public.treasury_vouchers
      add constraint fk_treasury_vouchers_customer
      foreign key (tenant_id, customer_id)
      references public.customers(tenant_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'fk_treasury_vouchers_supplier'
  ) then
    alter table public.treasury_vouchers
      add constraint fk_treasury_vouchers_supplier
      foreign key (tenant_id, supplier_id)
      references public.suppliers(tenant_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_treasury_vouchers_single_party'
  ) then
    alter table public.treasury_vouchers
      add constraint chk_treasury_vouchers_single_party
      check (not (customer_id is not null and supplier_id is not null));
  end if;
end;
$$;
