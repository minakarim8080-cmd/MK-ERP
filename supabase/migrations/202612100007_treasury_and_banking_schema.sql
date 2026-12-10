-- ============================================================================
-- MK ERP — Phase 4: Treasury & Banking (Integrated with Core Accounting)
-- Migration 0007: Treasury Accounts, Vouchers, Cash Counts, Bank Reconciliation
-- ============================================================================

-- 1. Non-destructively widen journal_entries.source_module to support integrated modules
do $$
declare
  v_constraint_name text;
begin
  select c.conname into v_constraint_name
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'journal_entries'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%source_module%';

  if v_constraint_name is not null then
    execute format('alter table public.journal_entries drop constraint %I', v_constraint_name);
  end if;

  alter table public.journal_entries
    add constraint chk_journal_entries_source_module
    check (source_module in (
      'manual',
      'opening_balance',
      'reversal',
      'system',
      'treasury',
      'sales',
      'purchases',
      'inventory',
      'pos',
      'expenses',
      'payroll'
    ));
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Treasury Accounts (Multiple Cashboxes & Multiple Bank Accounts per Tenant)
--    Each cashbox/bank account links directly to a postable GL account.
-- ----------------------------------------------------------------------------
create table if not exists public.treasury_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  gl_account_id uuid not null,
  account_kind text not null check (account_kind in ('cashbox', 'bank')),
  code text not null,
  name_ar text not null,
  name_en text not null,
  bank_name text,
  account_number text,
  iban text,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_treasury_accounts_tenant_code unique (tenant_id, code),
  constraint uq_treasury_accounts_tenant_id unique (tenant_id, id),
  constraint fk_treasury_accounts_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_accounts_gl
    foreign key (tenant_id, gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_treasury_accounts_tenant_kind
  on public.treasury_accounts (tenant_id, account_kind, is_active);

create trigger trg_treasury_accounts_updated_at
before update on public.treasury_accounts
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Treasury Vouchers (Receipts, Payments, Internal Transfers, Deposits, Withdrawals)
-- ----------------------------------------------------------------------------
create table if not exists public.treasury_vouchers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  voucher_number text,
  voucher_type text not null check (
    voucher_type in (
      'receipt',
      'payment',
      'internal_transfer',
      'cash_deposit',
      'bank_withdrawal'
    )
  ),
  voucher_date date not null,
  treasury_account_id uuid not null,
  destination_treasury_account_id uuid,
  counterparty_gl_account_id uuid,
  branch_id uuid,
  cost_center_id uuid,
  party_name text,
  reference_number text,
  description text not null,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  exchange_rate numeric(18, 6) not null default 1 check (exchange_rate > 0),
  amount numeric(18, 4) not null check (amount > 0),
  base_amount numeric(18, 4) not null default 0 check (base_amount > 0),
  status text not null default 'draft' check (status in ('draft', 'posted', 'reversed')),
  journal_entry_id uuid,
  reversal_journal_entry_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  reversed_by uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  reversal_reason text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_treasury_vouchers_tenant_id unique (tenant_id, id),
  constraint chk_treasury_voucher_targets check (
    (
      voucher_type in ('receipt', 'payment')
      and counterparty_gl_account_id is not null
      and destination_treasury_account_id is null
    )
    or (
      voucher_type in ('internal_transfer', 'cash_deposit', 'bank_withdrawal')
      and destination_treasury_account_id is not null
      and destination_treasury_account_id is distinct from treasury_account_id
    )
  ),
  constraint fk_treasury_vouchers_source
    foreign key (tenant_id, treasury_account_id)
    references public.treasury_accounts(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_vouchers_destination
    foreign key (tenant_id, destination_treasury_account_id)
    references public.treasury_accounts(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_vouchers_counterparty_gl
    foreign key (tenant_id, counterparty_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_vouchers_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_vouchers_cost_center
    foreign key (tenant_id, cost_center_id)
    references public.cost_centers(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_vouchers_journal
    foreign key (tenant_id, journal_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete restrict,
  constraint fk_treasury_vouchers_rev_journal
    foreign key (tenant_id, reversal_journal_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete restrict
);

create unique index if not exists uq_treasury_vouchers_number
  on public.treasury_vouchers (tenant_id, voucher_number)
  where voucher_number is not null;

create unique index if not exists uq_treasury_vouchers_idempotency
  on public.treasury_vouchers (tenant_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_treasury_vouchers_tenant_date
  on public.treasury_vouchers (tenant_id, voucher_date desc, created_at desc);

create index if not exists idx_treasury_vouchers_account
  on public.treasury_vouchers (tenant_id, treasury_account_id, status);

create trigger trg_treasury_vouchers_updated_at
before update on public.treasury_vouchers
for each row execute function public.set_updated_at();

-- Deterministic NUMERIC base_amount calculation
create or replace function public.compute_treasury_voucher_base_amount()
returns trigger
language plpgsql
as $$
begin
  new.base_amount := round(new.amount * new.exchange_rate, 4);
  return new;
end;
$$;

create trigger trg_compute_treasury_voucher_base_amount
before insert or update on public.treasury_vouchers
for each row execute function public.compute_treasury_voucher_base_amount();

-- Strict immutability & no direct browser posting on treasury_vouchers
create or replace function public.guard_treasury_voucher_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.treasury_internal', true) = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_internal and (
      new.status <> 'draft'
      or new.voucher_number is not null
      or new.journal_entry_id is not null
      or new.posted_at is not null
    ) then
      raise exception 'Treasury vouchers must start as draft and be posted via post_treasury_voucher().'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_internal then
      if old.status in ('posted', 'reversed') then
        raise exception 'Posted or reversed treasury vouchers are immutable. Use reverse_treasury_voucher() instead.'
          using errcode = '42501';
      end if;
      if new.status <> 'draft' or new.journal_entry_id is distinct from old.journal_entry_id then
        raise exception 'Direct posting of treasury vouchers is prohibited. Use post_treasury_voucher().'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then
      raise exception 'Posted or reversed treasury vouchers cannot be deleted.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create trigger trg_guard_treasury_voucher_lifecycle
before insert or update or delete on public.treasury_vouchers
for each row execute function public.guard_treasury_voucher_lifecycle();

-- ----------------------------------------------------------------------------
-- 4. Cash Counts & Bank Reconciliations
-- ----------------------------------------------------------------------------
create table if not exists public.treasury_cash_counts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  treasury_account_id uuid not null,
  count_date date not null,
  expected_balance numeric(18, 4) not null,
  counted_balance numeric(18, 4) not null check (counted_balance >= 0),
  variance numeric(18, 4) generated always as (counted_balance - expected_balance) stored,
  notes text,
  counted_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint fk_cash_counts_account
    foreign key (tenant_id, treasury_account_id)
    references public.treasury_accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_cash_counts_tenant_date
  on public.treasury_cash_counts (tenant_id, count_date desc);

create table if not exists public.bank_reconciliations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  treasury_account_id uuid not null,
  statement_date date not null,
  statement_balance numeric(18, 4) not null,
  book_balance numeric(18, 4) not null,
  difference numeric(18, 4) generated always as (statement_balance - book_balance) stored,
  status text not null default 'open' check (status in ('open', 'reconciled')),
  notes text,
  reconciled_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint fk_bank_reconciliations_account
    foreign key (tenant_id, treasury_account_id)
    references public.treasury_accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_bank_reconciliations_tenant_date
  on public.bank_reconciliations (tenant_id, statement_date desc);
