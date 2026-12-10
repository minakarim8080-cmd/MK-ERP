-- ============================================================================
-- MK ERP — Phase 3: Core Accounting Engine
-- Migration 0004: Double-Entry Accounting Schema, Constraints & Immutability
-- ============================================================================
-- Accounting Invariants:
--   * Monetary amounts strictly use NUMERIC(18, 4); exchange rates NUMERIC(18, 6).
--   * Every tenant-scoped table enforces tenant_id + composite FKs (tenant_id, id).
--   * Opening balances are recorded via balanced journal entries (source_module = 'opening_balance').
--   * Posted & reversed journal entries and their lines are immutable at DB level.
--   * Direct client status updates to 'posted' or 'reversed' are blocked by trigger.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Account Types (Canonical Global Accounting Classification)
-- ----------------------------------------------------------------------------
create table if not exists public.account_types (
  code text primary key check (code in ('asset', 'liability', 'equity', 'revenue', 'expense')),
  name_en text not null,
  name_ar text not null,
  normal_balance text not null check (normal_balance in ('debit', 'credit')),
  display_order integer not null
);

insert into public.account_types (code, name_en, name_ar, normal_balance, display_order)
values
  ('asset', 'Assets', 'الأصول', 'debit', 1),
  ('liability', 'Liabilities', 'الالتزامات', 'credit', 2),
  ('equity', 'Equity', 'حقوق الملكية', 'credit', 3),
  ('revenue', 'Revenue', 'الإيرادات', 'credit', 4),
  ('expense', 'Expenses', 'المصروفات', 'debit', 5)
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Account Categories (Tenant-Scoped Groupings)
-- ----------------------------------------------------------------------------
create table if not exists public.account_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  account_type_code text not null references public.account_types(code) on delete restrict,
  code text not null,
  name_ar text not null,
  name_en text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_account_categories_tenant_code unique (tenant_id, code),
  constraint uq_account_categories_tenant_id unique (tenant_id, id)
);

create index if not exists idx_account_categories_tenant
  on public.account_categories (tenant_id, account_type_code);

create trigger trg_account_categories_updated_at
before update on public.account_categories
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Chart of Accounts (Hierarchical, Tenant-Independent)
-- ----------------------------------------------------------------------------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  account_type_code text not null references public.account_types(code) on delete restrict,
  category_id uuid,
  parent_account_id uuid,
  account_code text not null,
  account_name_ar text not null,
  account_name_en text not null,
  normal_balance text not null check (normal_balance in ('debit', 'credit')),
  is_postable boolean not null default true,
  allow_manual_entries boolean not null default true,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_accounts_tenant_code unique (tenant_id, account_code),
  constraint uq_accounts_tenant_id unique (tenant_id, id),
  constraint chk_accounts_no_self_parent check (parent_account_id is distinct from id),
  constraint fk_accounts_category
    foreign key (tenant_id, category_id)
    references public.account_categories(tenant_id, id)
    on delete set null,
  constraint fk_accounts_parent
    foreign key (tenant_id, parent_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create index if not exists idx_accounts_tenant_code on public.accounts (tenant_id, account_code);
create index if not exists idx_accounts_tenant_parent on public.accounts (tenant_id, parent_account_id);
create index if not exists idx_accounts_tenant_type on public.accounts (tenant_id, account_type_code, is_active);

create trigger trg_accounts_updated_at
before update on public.accounts
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Cost Centers (Separate Dimension from Branches)
-- ----------------------------------------------------------------------------
create table if not exists public.cost_centers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  parent_cost_center_id uuid,
  code text not null,
  name_ar text not null,
  name_en text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_cost_centers_tenant_code unique (tenant_id, code),
  constraint uq_cost_centers_tenant_id unique (tenant_id, id),
  constraint chk_cost_centers_no_self_parent check (parent_cost_center_id is distinct from id),
  constraint fk_cost_centers_parent
    foreign key (tenant_id, parent_cost_center_id)
    references public.cost_centers(tenant_id, id)
    on delete restrict
);

create index if not exists idx_cost_centers_tenant_active
  on public.cost_centers (tenant_id, is_active);

create trigger trg_cost_centers_updated_at
before update on public.cost_centers
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Fiscal Years & Monthly Fiscal Periods
-- ----------------------------------------------------------------------------
create table if not exists public.fiscal_years (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open', 'closed', 'locked')),
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_fiscal_years_tenant_code unique (tenant_id, code),
  constraint uq_fiscal_years_tenant_id unique (tenant_id, id),
  constraint chk_fiscal_years_dates check (end_date >= start_date)
);

create index if not exists idx_fiscal_years_tenant_dates
  on public.fiscal_years (tenant_id, start_date, end_date);

create trigger trg_fiscal_years_updated_at
before update on public.fiscal_years
for each row execute function public.set_updated_at();

-- Prevent overlapping fiscal years within the same tenant
create or replace function public.guard_fiscal_year_overlap()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from public.fiscal_years fy
    where fy.tenant_id = new.tenant_id
      and fy.id is distinct from new.id
      and daterange(fy.start_date, fy.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
  ) then
    raise exception 'Fiscal year dates overlap an existing fiscal year for this tenant.'
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

create trigger trg_guard_fiscal_year_overlap
before insert or update on public.fiscal_years
for each row execute function public.guard_fiscal_year_overlap();

create table if not exists public.fiscal_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fiscal_year_id uuid not null,
  period_number integer not null check (period_number between 1 and 13),
  name_ar text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open', 'closed', 'locked')),
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  reopened_at timestamptz,
  reopened_by uuid references auth.users(id) on delete set null,
  reopen_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_fiscal_periods_year_num unique (tenant_id, fiscal_year_id, period_number),
  constraint uq_fiscal_periods_tenant_id unique (tenant_id, id),
  constraint chk_fiscal_periods_dates check (end_date >= start_date),
  constraint fk_fiscal_periods_year
    foreign key (tenant_id, fiscal_year_id)
    references public.fiscal_years(tenant_id, id)
    on delete cascade
);

create index if not exists idx_fiscal_periods_tenant_dates
  on public.fiscal_periods (tenant_id, start_date, end_date, status);

create trigger trg_fiscal_periods_updated_at
before update on public.fiscal_periods
for each row execute function public.set_updated_at();

-- Prevent overlapping periods and enforce parent fiscal year bounds
create or replace function public.guard_fiscal_period_bounds()
returns trigger
language plpgsql
as $$
declare
  v_fy record;
begin
  select start_date, end_date into v_fy
  from public.fiscal_years
  where id = new.fiscal_year_id and tenant_id = new.tenant_id;

  if v_fy is null then
    raise exception 'Parent fiscal year not found for tenant.' using errcode = '23503';
  end if;

  if new.start_date < v_fy.start_date or new.end_date > v_fy.end_date then
    raise exception 'Fiscal period dates must fall within the parent fiscal year bounds.'
      using errcode = '22007';
  end if;

  if exists (
    select 1
    from public.fiscal_periods fp
    where fp.tenant_id = new.tenant_id
      and fp.id is distinct from new.id
      and daterange(fp.start_date, fp.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
  ) then
    raise exception 'Fiscal period dates overlap an existing fiscal period for this tenant.'
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

create trigger trg_guard_fiscal_period_bounds
before insert or update on public.fiscal_periods
for each row execute function public.guard_fiscal_period_bounds();

-- ----------------------------------------------------------------------------
-- 6. Journal Entry Sequences (Concurrency-Safe Sequential Numbering)
-- ----------------------------------------------------------------------------
create table if not exists public.journal_entry_sequences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fiscal_year_id uuid not null,
  prefix text not null default 'JE',
  last_number bigint not null default 0 check (last_number >= 0),
  updated_at timestamptz not null default now(),
  constraint uq_journal_sequences_tenant_year_prefix unique (tenant_id, fiscal_year_id, prefix),
  constraint fk_journal_sequences_year
    foreign key (tenant_id, fiscal_year_id)
    references public.fiscal_years(tenant_id, id)
    on delete cascade
);

-- ----------------------------------------------------------------------------
-- 7. Journal Entries (Headers)
-- ----------------------------------------------------------------------------
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fiscal_period_id uuid,
  entry_number text,
  entry_date date not null,
  description text not null,
  reference_number text,
  source_module text not null default 'manual'
    check (source_module in ('manual', 'opening_balance', 'reversal', 'system')),
  status text not null default 'draft' check (status in ('draft', 'posted', 'reversed')),
  total_debit numeric(18, 4) not null default 0 check (total_debit >= 0),
  total_credit numeric(18, 4) not null default 0 check (total_credit >= 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  reversal_of_entry_id uuid,
  reversed_by_entry_id uuid,
  reversal_reason text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_journal_entries_tenant_id unique (tenant_id, id),
  constraint fk_journal_entries_period
    foreign key (tenant_id, fiscal_period_id)
    references public.fiscal_periods(tenant_id, id)
    on delete restrict,
  constraint fk_journal_entries_reversal_of
    foreign key (tenant_id, reversal_of_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete restrict,
  constraint fk_journal_entries_reversed_by
    foreign key (tenant_id, reversed_by_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete restrict
);

create unique index if not exists uq_journal_entries_tenant_number
  on public.journal_entries (tenant_id, entry_number)
  where entry_number is not null;

create unique index if not exists uq_journal_entries_single_reversal
  on public.journal_entries (tenant_id, reversal_of_entry_id)
  where reversal_of_entry_id is not null;

create unique index if not exists uq_journal_entries_idempotency
  on public.journal_entries (tenant_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_journal_entries_tenant_date
  on public.journal_entries (tenant_id, entry_date desc, created_at desc);

create index if not exists idx_journal_entries_tenant_status
  on public.journal_entries (tenant_id, status, entry_date desc);

create trigger trg_journal_entries_updated_at
before update on public.journal_entries
for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Journal Entry Lines
-- ----------------------------------------------------------------------------
create table if not exists public.journal_entry_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  journal_entry_id uuid not null,
  line_number integer not null check (line_number > 0),
  account_id uuid not null,
  branch_id uuid,
  cost_center_id uuid,
  description text,
  currency_code text not null default 'EGP' check (char_length(currency_code) = 3),
  exchange_rate numeric(18, 6) not null default 1 check (exchange_rate > 0),
  debit numeric(18, 4) not null default 0 check (debit >= 0),
  credit numeric(18, 4) not null default 0 check (credit >= 0),
  base_debit numeric(18, 4) not null default 0 check (base_debit >= 0),
  base_credit numeric(18, 4) not null default 0 check (base_credit >= 0),
  created_at timestamptz not null default now(),
  constraint uq_journal_lines_entry_num unique (journal_entry_id, line_number),
  constraint chk_journal_lines_exclusive_dc check (not (debit > 0 and credit > 0)),
  constraint chk_journal_lines_non_zero check (debit > 0 or credit > 0),
  constraint chk_journal_lines_exclusive_base_dc check (not (base_debit > 0 and base_credit > 0)),
  constraint chk_journal_lines_non_zero_base check (base_debit > 0 or base_credit > 0),
  constraint fk_journal_lines_entry
    foreign key (tenant_id, journal_entry_id)
    references public.journal_entries(tenant_id, id)
    on delete cascade,
  constraint fk_journal_lines_account
    foreign key (tenant_id, account_id)
    references public.accounts(tenant_id, id)
    on delete restrict,
  constraint fk_journal_lines_branch
    foreign key (tenant_id, branch_id)
    references public.branches(tenant_id, id)
    on delete restrict,
  constraint fk_journal_lines_cost_center
    foreign key (tenant_id, cost_center_id)
    references public.cost_centers(tenant_id, id)
    on delete restrict
);

create index if not exists idx_journal_lines_tenant_entry
  on public.journal_entry_lines (tenant_id, journal_entry_id, line_number);

create index if not exists idx_journal_lines_tenant_account
  on public.journal_entry_lines (tenant_id, account_id);

create index if not exists idx_journal_lines_tenant_branch
  on public.journal_entry_lines (tenant_id, branch_id)
  where branch_id is not null;

create index if not exists idx_journal_lines_tenant_cost_center
  on public.journal_entry_lines (tenant_id, cost_center_id)
  where cost_center_id is not null;

-- ----------------------------------------------------------------------------
-- 9. Strict Immutability & Posting Integrity Triggers
-- ----------------------------------------------------------------------------

-- Always compute base currency debit/credit deterministically using NUMERIC rounding
create or replace function public.compute_journal_line_base_amounts()
returns trigger
language plpgsql
as $$
begin
  new.base_debit := round(new.debit * new.exchange_rate, 4);
  new.base_credit := round(new.credit * new.exchange_rate, 4);
  return new;
end;
$$;

create trigger trg_compute_journal_line_base_amounts
before insert or update on public.journal_entry_lines
for each row execute function public.compute_journal_line_base_amounts();

-- Prevent direct posting/reversing and enforce immutability on journal_entries
create or replace function public.guard_journal_entry_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.posting_internal', true) = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_internal and new.status <> 'draft' then
      raise exception 'Journal entries must be created in draft status and posted through post_journal_entry().'
        using errcode = '42501';
    end if;
    if not v_internal and (
      new.entry_number is not null
      or new.posted_at is not null
      or new.posted_by is not null
      or new.reversal_of_entry_id is not null
      or new.reversed_by_entry_id is not null
    ) then
      raise exception 'Posting metadata cannot be set directly on draft creation.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.tenant_id is distinct from new.tenant_id then
      raise exception 'Cannot change tenant_id of a journal entry.'
        using errcode = '42501';
    end if;

    if not v_internal then
      if old.status in ('posted', 'reversed') then
        raise exception 'Posted or reversed journal entries are immutable and cannot be edited.'
          using errcode = '42501';
      end if;

      if new.status <> 'draft' then
        raise exception 'Direct status change to posted/reversed is prohibited. Use post_journal_entry() or reverse_journal_entry().'
          using errcode = '42501';
      end if;

      if new.entry_number is distinct from old.entry_number
        or new.posted_at is distinct from old.posted_at
        or new.posted_by is distinct from old.posted_by
        or new.reversal_of_entry_id is distinct from old.reversal_of_entry_id
        or new.reversed_by_entry_id is distinct from old.reversed_by_entry_id
      then
        raise exception 'Posting and reversal metadata are system-managed.'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then
      raise exception 'Posted or reversed journal entries cannot be deleted. Create a reversal entry instead.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create trigger trg_guard_journal_entry_lifecycle
before insert or update or delete on public.journal_entries
for each row execute function public.guard_journal_entry_lifecycle();

-- Prevent editing, inserting, or deleting lines of posted/reversed journal entries
create or replace function public.guard_journal_entry_lines_immutability()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.posting_internal', true) = 'on';
  v_entry_id uuid;
  v_status text;
begin
  if v_internal then
    return coalesce(new, old);
  end if;

  v_entry_id := coalesce(new.journal_entry_id, old.journal_entry_id);

  if tg_op = 'UPDATE' and (
    old.tenant_id is distinct from new.tenant_id
    or old.journal_entry_id is distinct from new.journal_entry_id
  ) then
    raise exception 'Cannot reassign tenant_id or journal_entry_id of a journal line.'
      using errcode = '42501';
  end if;

  select status into v_status
  from public.journal_entries
  where id = v_entry_id;

  if v_status is distinct from 'draft' then
    raise exception 'Cannot modify lines of a posted or reversed journal entry.'
      using errcode = '42501';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_guard_journal_entry_lines_immutability
before insert or update or delete on public.journal_entry_lines
for each row execute function public.guard_journal_entry_lines_immutability();
