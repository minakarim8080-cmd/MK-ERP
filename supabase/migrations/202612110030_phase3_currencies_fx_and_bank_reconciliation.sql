-- =============================================================================
-- MK ERP — Migration 0030: Phase 3 Core Accounting Depth, Multi-Currency & FX,
-- Bank Statement CSV Import & Line Matching, and Period Close Checklist
-- =============================================================================

-- 1. Granular FX Permission & Granting to Existing Authorized Roles
insert into public.permissions (key, module, description, description_ar)
values (
  'accounting.fx.manage',
  'accounting',
  'Manage currencies, exchange rates, and FX revaluation',
  'إدارة العملات وأسعار الصرف وإعادة تقييم العملات'
)
on conflict (key) do update set
  description = excluded.description,
  description_ar = excluded.description_ar;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, 'accounting.fx.manage'
from public.roles r
where r.code in ('tenant_admin', 'chief_accountant')
on conflict (role_id, permission_key) do nothing;

-- 2. Expand journal_entries.source_module safely
do $$
declare
  v_cname text;
begin
  select c.conname into v_cname
  from pg_constraint c
  where c.conrelid = 'public.journal_entries'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%source_module%'
  limit 1;

  if v_cname is not null then
    execute format('alter table public.journal_entries drop constraint %I', v_cname);
  end if;

  alter table public.journal_entries
    add constraint chk_journal_entries_source_module
    check (source_module in (
      'manual', 'opening_balance', 'reversal', 'system',
      'treasury', 'sales', 'purchases', 'inventory',
      'pos', 'expenses', 'payroll',
      'fx_revaluation', 'bank_reconciliation'
    ));
end;
$$;

-- 3. Currencies (Per-Tenant Active Currencies)
create table if not exists public.currencies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (char_length(code) = 3),
  name_ar text not null,
  name_en text not null,
  symbol text not null,
  decimal_places integer not null default 2 check (decimal_places between 0 and 4),
  is_base boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_currencies_tenant_code unique (tenant_id, code)
);

create unique index if not exists uq_currencies_one_base_per_tenant
  on public.currencies (tenant_id)
  where is_base = true;

drop trigger if exists trg_currencies_set_updated_at on public.currencies;
create trigger trg_currencies_set_updated_at
  before update on public.currencies
  for each row execute function public.set_updated_at();

alter table public.currencies enable row level security;
alter table public.currencies force row level security;

drop policy if exists currencies_select on public.currencies;
create policy currencies_select on public.currencies
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists currencies_insert on public.currencies;
create policy currencies_insert on public.currencies
  for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists currencies_update on public.currencies;
create policy currencies_update on public.currencies
  for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists currencies_delete on public.currencies;
create policy currencies_delete on public.currencies
  for delete to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
    and is_base = false
  );

-- Backfill base + default currencies for existing tenants idempotently
insert into public.currencies (tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active)
select t.id, upper(coalesce(nullif(t.currency_code, ''), 'EGP')),
  case upper(coalesce(nullif(t.currency_code, ''), 'EGP'))
    when 'EGP' then 'جنيه مصري'
    when 'SAR' then 'ريال سعودي'
    when 'AED' then 'درهم إماراتي'
    when 'USD' then 'دولار أمريكي'
    else upper(t.currency_code)
  end,
  upper(coalesce(nullif(t.currency_code, ''), 'EGP')),
  upper(coalesce(nullif(t.currency_code, ''), 'EGP')),
  2, true, true
from public.tenants t
on conflict on constraint uq_currencies_tenant_code do nothing;

insert into public.currencies (tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active)
select t.id, c.code, c.name_ar, c.name_en, c.symbol, 2, false, true
from public.tenants t
cross join (
  values
    ('EGP', 'جنيه مصري', 'Egyptian Pound', 'EGP'),
    ('USD', 'دولار أمريكي', 'US Dollar', '$'),
    ('EUR', 'يورو', 'Euro', '€'),
    ('SAR', 'ريال سعودي', 'Saudi Riyal', 'SAR')
) as c(code, name_ar, name_en, symbol)
where upper(c.code) <> upper(coalesce(nullif(t.currency_code, ''), 'EGP'))
on conflict on constraint uq_currencies_tenant_code do nothing;

-- 4. Dated Exchange Rates
create table if not exists public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  from_currency text not null check (char_length(from_currency) = 3),
  to_currency text not null check (char_length(to_currency) = 3),
  rate numeric(18, 6) not null check (rate > 0),
  effective_date date not null,
  source text not null default 'manual' check (source in ('manual', 'cbe', 'ecb', 'api')),
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (from_currency <> to_currency),
  constraint uq_exchange_rates_tenant_pair_date unique (tenant_id, from_currency, to_currency, effective_date)
);

create index if not exists idx_exchange_rates_lookup
  on public.exchange_rates (tenant_id, from_currency, to_currency, effective_date desc);

alter table public.exchange_rates enable row level security;
alter table public.exchange_rates force row level security;

drop policy if exists exchange_rates_select on public.exchange_rates;
create policy exchange_rates_select on public.exchange_rates
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists exchange_rates_insert on public.exchange_rates;
create policy exchange_rates_insert on public.exchange_rates
  for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists exchange_rates_update on public.exchange_rates;
create policy exchange_rates_update on public.exchange_rates
  for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists exchange_rates_delete on public.exchange_rates;
create policy exchange_rates_delete on public.exchange_rates
  for delete to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fx.manage')
    and public.is_tenant_writable(tenant_id)
  );

-- 5. Unrealized FX Revaluation Runs
create table if not exists public.fx_revaluation_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  as_of_date date not null,
  currency_code text not null check (char_length(currency_code) = 3),
  closing_rate numeric(18, 6) not null check (closing_rate > 0),
  monetary_gl_account_id uuid not null,
  fx_gain_gl_account_id uuid not null,
  fx_loss_gl_account_id uuid not null,
  foreign_balance numeric(18, 4) not null,
  book_base_balance numeric(18, 4) not null,
  revalued_base_balance numeric(18, 4) not null,
  net_fx_difference numeric(18, 4) not null,
  journal_entry_id uuid references public.journal_entries(id) on delete restrict,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint fk_fx_rev_monetary_gl foreign key (tenant_id, monetary_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_fx_rev_gain_gl foreign key (tenant_id, fx_gain_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_fx_rev_loss_gl foreign key (tenant_id, fx_loss_gl_account_id) references public.accounts(tenant_id, id) on delete restrict
);

create index if not exists idx_fx_revaluation_runs_tenant_date
  on public.fx_revaluation_runs (tenant_id, as_of_date desc);

alter table public.fx_revaluation_runs enable row level security;
alter table public.fx_revaluation_runs force row level security;

drop policy if exists fx_revaluation_runs_select on public.fx_revaluation_runs;
create policy fx_revaluation_runs_select on public.fx_revaluation_runs
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists fx_revaluation_runs_no_insert on public.fx_revaluation_runs;
create policy fx_revaluation_runs_no_insert on public.fx_revaluation_runs
  for insert to authenticated
  with check (false);

-- 6. Bank Statement CSV Imports & Bank Statement Lines
create table if not exists public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  treasury_account_id uuid not null,
  filename text not null,
  file_hash text not null,
  statement_from_date date,
  statement_to_date date,
  opening_balance numeric(18, 4),
  closing_balance numeric(18, 4),
  total_lines integer not null default 0,
  matched_lines integer not null default 0,
  mapping_config jsonb not null default '{}'::jsonb,
  status text not null default 'imported' check (status in ('imported', 'in_progress', 'reconciled')),
  imported_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint uq_bank_imports_tenant_acct_hash unique (tenant_id, treasury_account_id, file_hash),
  constraint fk_bank_imports_treasury_account foreign key (tenant_id, treasury_account_id)
    references public.treasury_accounts(tenant_id, id) on delete restrict
);

create index if not exists idx_bank_imports_tenant_created
  on public.bank_statement_imports (tenant_id, treasury_account_id, created_at desc);

alter table public.bank_statement_imports enable row level security;
alter table public.bank_statement_imports force row level security;

drop policy if exists bank_imports_select on public.bank_statement_imports;
create policy bank_imports_select on public.bank_statement_imports
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists bank_imports_insert on public.bank_statement_imports;
create policy bank_imports_insert on public.bank_statement_imports
  for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'treasury.reconcile')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists bank_imports_update on public.bank_statement_imports;
create policy bank_imports_update on public.bank_statement_imports
  for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'treasury.reconcile')
    and public.is_tenant_writable(tenant_id)
  )
  with check (
    public.has_tenant_permission(tenant_id, 'treasury.reconcile')
    and public.is_tenant_writable(tenant_id)
  );

create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  import_id uuid not null references public.bank_statement_imports(id) on delete cascade,
  treasury_account_id uuid not null,
  line_number integer not null,
  transaction_date date not null,
  value_date date,
  description text not null,
  reference text,
  debit numeric(18, 4) not null default 0 check (debit >= 0),
  credit numeric(18, 4) not null default 0 check (credit >= 0),
  running_balance numeric(18, 4),
  line_fingerprint text not null,
  match_status text not null default 'unmatched' check (match_status in ('unmatched', 'matched', 'excluded')),
  matched_journal_line_id uuid references public.journal_entry_lines(id) on delete set null,
  matched_treasury_voucher_id uuid references public.treasury_vouchers(id) on delete set null,
  matched_by uuid references auth.users(id) on delete set null,
  matched_at timestamptz,
  exclusion_reason text,
  created_at timestamptz not null default now(),
  check (not (debit > 0 and credit > 0)),
  constraint uq_bank_lines_tenant_acct_fp unique (tenant_id, treasury_account_id, line_fingerprint),
  constraint fk_bank_lines_treasury_account foreign key (tenant_id, treasury_account_id)
    references public.treasury_accounts(tenant_id, id) on delete restrict
);

create index if not exists idx_bank_lines_import_status
  on public.bank_statement_lines (tenant_id, treasury_account_id, match_status, transaction_date desc);

alter table public.bank_statement_lines enable row level security;
alter table public.bank_statement_lines force row level security;

drop policy if exists bank_lines_select on public.bank_statement_lines;
create policy bank_lines_select on public.bank_statement_lines
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists bank_lines_insert on public.bank_statement_lines;
create policy bank_lines_insert on public.bank_statement_lines
  for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'treasury.reconcile')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists bank_lines_update on public.bank_statement_lines;
create policy bank_lines_update on public.bank_statement_lines
  for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'treasury.reconcile')
    and public.is_tenant_writable(tenant_id)
  )
  with check (
    public.has_tenant_permission(tenant_id, 'treasury.reconcile')
    and public.is_tenant_writable(tenant_id)
  );

-- 7. RPC: Effective Exchange Rate Lookup (with inverse fallback)
create or replace function public.get_effective_exchange_rate(
  p_tenant_id uuid,
  p_from_currency text,
  p_to_currency text,
  p_as_of_date date default current_date
)
returns table (
  effective_rate numeric,
  effective_date date,
  rate_source text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from text := upper(trim(coalesce(p_from_currency, '')));
  v_to text := upper(trim(coalesce(p_to_currency, '')));
  v_date date := coalesce(p_as_of_date, current_date);
  v_row record;
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Permission denied.' using errcode = '42501';
  end if;

  if v_from = '' or v_to = '' then
    raise exception 'Currency codes are required.' using errcode = '22023';
  end if;

  if v_from = v_to then
    return query select 1::numeric(18, 6), v_date, 'identity'::text;
    return;
  end if;

  select er.rate, er.effective_date, er.source
    into v_row
  from public.exchange_rates er
  where er.tenant_id = p_tenant_id
    and er.from_currency = v_from
    and er.to_currency = v_to
    and er.effective_date <= v_date
  order by er.effective_date desc
  limit 1;

  if found then
    return query select v_row.rate, v_row.effective_date, v_row.source;
    return;
  end if;

  select er.rate, er.effective_date, er.source
    into v_row
  from public.exchange_rates er
  where er.tenant_id = p_tenant_id
    and er.from_currency = v_to
    and er.to_currency = v_from
    and er.effective_date <= v_date
  order by er.effective_date desc
  limit 1;

  if found and v_row.rate > 0 then
    return query select round((1 / v_row.rate)::numeric, 6), v_row.effective_date, v_row.source || '_inverse';
    return;
  end if;

  raise exception 'No exchange rate configured for % -> % on or before %.', v_from, v_to, v_date
    using errcode = 'P0002';
end;
$$;

revoke all on function public.get_effective_exchange_rate(uuid, text, text, date) from public, anon;
grant execute on function public.get_effective_exchange_rate(uuid, text, text, date) to authenticated;

-- 8. RPC: Unrealized FX Revaluation Engine (Atomic Balanced Journal via Shared Posting Engine)
create or replace function public.post_fx_revaluation_entry(
  p_tenant_id uuid,
  p_as_of_date date,
  p_currency_code text,
  p_closing_rate numeric,
  p_monetary_gl_account_id uuid,
  p_fx_gain_gl_account_id uuid,
  p_fx_loss_gl_account_id uuid,
  p_branch_id uuid default null,
  p_notes text default null
)
returns table (
  run_id uuid,
  out_journal_entry_id uuid,
  net_fx_difference numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_curr text := upper(trim(coalesce(p_currency_code, '')));
  v_base_curr text;
  v_period record;
  v_foreign_bal numeric(18, 4) := 0;
  v_book_base numeric(18, 4) := 0;
  v_revalued_base numeric(18, 4) := 0;
  v_diff numeric(18, 4) := 0;
  v_abs_diff numeric(18, 4) := 0;
  v_je_id uuid;
  v_run_id uuid;
  v_acc_check integer;
begin
  if v_actor is null
     or not public.has_tenant_permission(p_tenant_id, 'accounting.fx.manage')
     or not public.has_tenant_permission(p_tenant_id, 'accounting.journals.post') then
    raise exception 'Unauthorized: accounting.fx.manage and accounting.journals.post are required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_closing_rate is null or p_closing_rate <= 0 then
    raise exception 'Closing exchange rate must be positive.' using errcode = '22023';
  end if;

  select upper(currency_code) into v_base_curr
  from public.tenants where id = p_tenant_id;

  if v_base_curr is null or v_curr = '' or v_curr = v_base_curr then
    raise exception 'FX revaluation requires a foreign currency different from base currency (%).', v_base_curr
      using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  select * into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_as_of_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Revaluation date (%) is not inside an open fiscal period.', p_as_of_date
      using errcode = '42501';
  end if;

  select count(*) into v_acc_check
  from public.accounts a
  where a.tenant_id = p_tenant_id
    and a.id in (p_monetary_gl_account_id, p_fx_gain_gl_account_id, p_fx_loss_gl_account_id)
    and a.is_active = true
    and a.is_postable = true;

  if v_acc_check <> (
    select count(distinct x) from unnest(array[p_monetary_gl_account_id, p_fx_gain_gl_account_id, p_fx_loss_gl_account_id]) x
  ) then
    raise exception 'All FX revaluation GL accounts must exist, belong to the tenant, and be active postable accounts.'
      using errcode = '22023';
  end if;

  select
    coalesce(sum(jel.debit - jel.credit), 0),
    coalesce(sum(jel.base_debit - jel.base_credit), 0)
  into v_foreign_bal, v_book_base
  from public.journal_entry_lines jel
  join public.journal_entries je
    on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
  where jel.tenant_id = p_tenant_id
    and jel.account_id = p_monetary_gl_account_id
    and upper(jel.currency_code) = v_curr
    and je.status = 'posted'
    and je.entry_date <= p_as_of_date
    and (p_branch_id is null or jel.branch_id = p_branch_id);

  v_revalued_base := round((v_foreign_bal * p_closing_rate)::numeric, 2);
  v_diff := round((v_revalued_base - v_book_base)::numeric, 2);

  if v_diff = 0 then
    raise exception 'No unrealized FX difference to post for currency % as of % (Book = Revalued = %).',
      v_curr, p_as_of_date, v_book_base
      using errcode = '22023';
  end if;

  v_abs_diff := abs(v_diff);

  insert into public.journal_entries (
    tenant_id, entry_date, description, reference_number, source_module, created_by
  )
  values (
    p_tenant_id,
    p_as_of_date,
    format('إعادة تقييم عملة أجنبية (%s @ %s)', v_curr, p_closing_rate),
    format('FX-REVAL-%s-%s', v_curr, to_char(p_as_of_date, 'YYYYMMDD')),
    'fx_revaluation',
    v_actor
  )
  returning id into v_je_id;

  if v_diff > 0 then
    -- FX Gain: Debit Monetary Account, Credit FX Gain
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values
      (p_tenant_id, v_je_id, 1, p_monetary_gl_account_id, p_branch_id,
       format('ربح تقييم عملة %s', v_curr), v_base_curr, 1, v_abs_diff, 0, v_abs_diff, 0),
      (p_tenant_id, v_je_id, 2, p_fx_gain_gl_account_id, p_branch_id,
       format('ربح فروق إعادة تقييم %s', v_curr), v_base_curr, 1, 0, v_abs_diff, 0, v_abs_diff);
  else
    -- FX Loss: Debit FX Loss, Credit Monetary Account
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values
      (p_tenant_id, v_je_id, 1, p_fx_loss_gl_account_id, p_branch_id,
       format('خسارة فروق إعادة تقييم %s', v_curr), v_base_curr, 1, v_abs_diff, 0, v_abs_diff, 0),
      (p_tenant_id, v_je_id, 2, p_monetary_gl_account_id, p_branch_id,
       format('خسارة تقييم عملة %s', v_curr), v_base_curr, 1, 0, v_abs_diff, 0, v_abs_diff);
  end if;

  perform public.post_journal_entry(v_je_id);

  insert into public.fx_revaluation_runs (
    tenant_id, branch_id, as_of_date, currency_code, closing_rate,
    monetary_gl_account_id, fx_gain_gl_account_id, fx_loss_gl_account_id,
    foreign_balance, book_base_balance, revalued_base_balance, net_fx_difference,
    journal_entry_id, notes, created_by
  )
  values (
    p_tenant_id, p_branch_id, p_as_of_date, v_curr, p_closing_rate,
    p_monetary_gl_account_id, p_fx_gain_gl_account_id, p_fx_loss_gl_account_id,
    v_foreign_bal, v_book_base, v_revalued_base, v_diff,
    v_je_id, nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  returning id into v_run_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'accounting.fx_revalued', 'fx_revaluation_run', v_run_id,
    jsonb_build_object(
      'currency_code', v_curr, 'as_of_date', p_as_of_date,
      'closing_rate', p_closing_rate, 'net_fx_difference', v_diff,
      'journal_entry_id', v_je_id
    )
  );

  return query select v_run_id, v_je_id, v_diff;
end;
$$;

revoke all on function public.post_fx_revaluation_entry(uuid, date, text, numeric, uuid, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.post_fx_revaluation_entry(uuid, date, text, numeric, uuid, uuid, uuid, uuid, text) to authenticated;

-- 9. RPC: Bank Statement CSV Import (Duplicate File & Duplicate Line Protection)
create or replace function public.import_bank_statement_lines(
  p_tenant_id uuid,
  p_treasury_account_id uuid,
  p_filename text,
  p_file_hash text,
  p_mapping_config jsonb default '{}'::jsonb,
  p_lines jsonb default '[]'::jsonb
)
returns table (
  out_import_id uuid,
  inserted_count integer,
  skipped_duplicates integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_bank record;
  v_import_id uuid;
  v_item jsonb;
  v_line_no integer := 0;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_tx_date date;
  v_val_date date;
  v_desc text;
  v_ref text;
  v_debit numeric(18, 4);
  v_credit numeric(18, 4);
  v_run_bal numeric(18, 4);
  v_fp text;
  v_row_id uuid;
  v_min_date date;
  v_max_date date;
  v_last_bal numeric(18, 4);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'treasury.reconcile') then
    raise exception 'Unauthorized: treasury.reconcile permission is required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_bank
  from public.treasury_accounts ta
  where ta.id = p_treasury_account_id
    and ta.tenant_id = p_tenant_id;

  if v_bank is null or v_bank.account_kind <> 'bank' then
    raise exception 'Invalid bank treasury account for tenant.' using errcode = '22023';
  end if;

  if trim(coalesce(p_file_hash, '')) = '' then
    raise exception 'File hash is required for duplicate statement protection.' using errcode = '22023';
  end if;

  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Statement lines array must not be empty.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.bank_statement_imports bsi
    where bsi.tenant_id = p_tenant_id
      and bsi.treasury_account_id = p_treasury_account_id
      and bsi.file_hash = trim(p_file_hash)
  ) then
    raise exception 'Duplicate bank statement file: this exact file has already been imported for this bank account.'
      using errcode = '23505';
  end if;

  insert into public.bank_statement_imports (
    tenant_id, treasury_account_id, filename, file_hash, mapping_config, imported_by
  )
  values (
    p_tenant_id, p_treasury_account_id, coalesce(nullif(trim(p_filename), ''), 'statement.csv'),
    trim(p_file_hash), coalesce(p_mapping_config, '{}'::jsonb), v_actor
  )
  returning id into v_import_id;

  for v_item in select * from jsonb_array_elements(p_lines)
  loop
    v_line_no := v_line_no + 1;
    v_tx_date := (v_item ->> 'transaction_date')::date;
    v_val_date := nullif(trim(coalesce(v_item ->> 'value_date', '')), '')::date;
    v_desc := coalesce(nullif(trim(v_item ->> 'description'), ''), 'حركة بنكية');
    v_ref := nullif(trim(coalesce(v_item ->> 'reference', '')), '');
    v_debit := round(coalesce((v_item ->> 'debit')::numeric, 0), 4);
    v_credit := round(coalesce((v_item ->> 'credit')::numeric, 0), 4);
    v_run_bal := nullif(trim(coalesce(v_item ->> 'running_balance', '')), '')::numeric;

    if v_debit < 0 or v_credit < 0 or (v_debit > 0 and v_credit > 0) then
      raise exception 'Invalid debit/credit values at CSV row %.', v_line_no using errcode = '22023';
    end if;

    v_fp := encode(
      extensions.digest(
        format('%s|%s|%s|%s|%s|%s',
          v_tx_date::text, v_debit::text, v_credit::text,
          coalesce(v_ref, ''), left(v_desc, 120), coalesce(v_run_bal::text, '')
        ),
        'sha256'
      ),
      'hex'
    );

    v_row_id := null;
    insert into public.bank_statement_lines (
      tenant_id, import_id, treasury_account_id, line_number,
      transaction_date, value_date, description, reference,
      debit, credit, running_balance, line_fingerprint
    )
    values (
      p_tenant_id, v_import_id, p_treasury_account_id, v_line_no,
      v_tx_date, v_val_date, v_desc, v_ref,
      v_debit, v_credit, v_run_bal, v_fp
    )
    on conflict on constraint uq_bank_lines_tenant_acct_fp do nothing
    returning id into v_row_id;

    if v_row_id is not null then
      v_inserted := v_inserted + 1;
      v_min_date := coalesce(least(v_min_date, v_tx_date), v_tx_date);
      v_max_date := coalesce(greatest(v_max_date, v_tx_date), v_tx_date);
      if v_run_bal is not null then
        v_last_bal := v_run_bal;
      end if;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  update public.bank_statement_imports
  set total_lines = v_inserted,
      statement_from_date = v_min_date,
      statement_to_date = v_max_date,
      closing_balance = v_last_bal
  where id = v_import_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_bank.branch_id, v_actor, 'tenant', 'treasury.bank_csv_imported', 'bank_statement_import', v_import_id,
    jsonb_build_object(
      'treasury_account_id', p_treasury_account_id,
      'filename', p_filename,
      'inserted_count', v_inserted,
      'skipped_duplicates', v_skipped
    )
  );

  return query select v_import_id, v_inserted, v_skipped;
end;
$$;

revoke all on function public.import_bank_statement_lines(uuid, uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.import_bank_statement_lines(uuid, uuid, text, text, jsonb, jsonb) to authenticated;

-- 10. RPC: Match / Unmatch / Exclude Bank Statement Line
create or replace function public.match_bank_statement_line(
  p_line_id uuid,
  p_action text,
  p_journal_line_id uuid default null,
  p_voucher_id uuid default null,
  p_exclusion_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_line record;
  v_bank record;
  v_jel record;
  v_voucher record;
  v_total integer;
  v_matched integer;
  v_resolved integer;
begin
  select * into v_line
  from public.bank_statement_lines bsl
  where bsl.id = p_line_id
  for update;

  if v_line is null then
    raise exception 'Bank statement line not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_line.tenant_id, 'treasury.reconcile') then
    raise exception 'Unauthorized: treasury.reconcile permission is required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_line.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_bank
  from public.treasury_accounts ta
  where ta.id = v_line.treasury_account_id and ta.tenant_id = v_line.tenant_id;

  if p_action = 'match' then
    if p_journal_line_id is null and p_voucher_id is null then
      raise exception 'A posted journal line or treasury voucher is required to match.' using errcode = '22023';
    end if;

    if p_journal_line_id is not null then
      select jel.*, je.status as je_status
        into v_jel
      from public.journal_entry_lines jel
      join public.journal_entries je on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
      where jel.id = p_journal_line_id
        and jel.tenant_id = v_line.tenant_id;

      if v_jel is null or v_jel.je_status <> 'posted' then
        raise exception 'Referenced journal line does not exist in tenant or is not posted.' using errcode = '22023';
      end if;
      if v_jel.account_id <> v_bank.gl_account_id then
        raise exception 'Journal line GL account does not match bank GL account.' using errcode = '22023';
      end if;
    end if;

    if p_voucher_id is not null then
      select * into v_voucher
      from public.treasury_vouchers tv
      where tv.id = p_voucher_id and tv.tenant_id = v_line.tenant_id;

      if v_voucher is null or v_voucher.status <> 'posted' then
        raise exception 'Referenced treasury voucher does not exist in tenant or is not posted.' using errcode = '22023';
      end if;
      if v_voucher.treasury_account_id <> v_line.treasury_account_id
         and coalesce(v_voucher.destination_treasury_account_id, '00000000-0000-0000-0000-000000000000'::uuid) <> v_line.treasury_account_id then
        raise exception 'Treasury voucher does not reference this bank account.' using errcode = '22023';
      end if;
    end if;

    update public.bank_statement_lines
    set match_status = 'matched',
        matched_journal_line_id = p_journal_line_id,
        matched_treasury_voucher_id = p_voucher_id,
        matched_by = v_actor,
        matched_at = now(),
        exclusion_reason = null
    where id = p_line_id;

  elsif p_action = 'exclude' then
    if trim(coalesce(p_exclusion_reason, '')) = '' then
      raise exception 'Exclusion reason is required.' using errcode = '22023';
    end if;
    update public.bank_statement_lines
    set match_status = 'excluded',
        matched_journal_line_id = null,
        matched_treasury_voucher_id = null,
        matched_by = v_actor,
        matched_at = now(),
        exclusion_reason = trim(p_exclusion_reason)
    where id = p_line_id;

  elsif p_action = 'unmatch' then
    update public.bank_statement_lines
    set match_status = 'unmatched',
        matched_journal_line_id = null,
        matched_treasury_voucher_id = null,
        matched_by = null,
        matched_at = null,
        exclusion_reason = null
    where id = p_line_id;
  else
    raise exception 'Invalid match action (%). Expected match, unmatch, or exclude.', p_action
      using errcode = '22023';
  end if;

  select
    count(*),
    count(*) filter (where match_status = 'matched'),
    count(*) filter (where match_status in ('matched', 'excluded'))
  into v_total, v_matched, v_resolved
  from public.bank_statement_lines bsl
  where bsl.import_id = v_line.import_id;

  update public.bank_statement_imports
  set matched_lines = v_matched,
      status = case
        when v_total > 0 and v_resolved = v_total then 'reconciled'
        when v_resolved > 0 then 'in_progress'
        else 'imported'
      end
  where id = v_line.import_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_line.tenant_id, v_bank.branch_id, v_actor, 'tenant',
    'treasury.bank_line_' || p_action, 'bank_statement_line', p_line_id,
    jsonb_build_object(
      'journal_line_id', p_journal_line_id,
      'voucher_id', p_voucher_id,
      'exclusion_reason', p_exclusion_reason
    )
  );
end;
$$;

revoke all on function public.match_bank_statement_line(uuid, text, uuid, uuid, text) from public, anon;
grant execute on function public.match_bank_statement_line(uuid, text, uuid, uuid, text) to authenticated;

-- 11. RPC: Period Close Readiness Checklist
create or replace function public.get_period_close_checklist(p_period_id uuid)
returns table (
  out_period_id uuid,
  period_name_ar text,
  period_status text,
  draft_journals_count integer,
  draft_sales_count integer,
  draft_purchases_count integer,
  draft_vouchers_count integer,
  unreconciled_bank_lines_count integer,
  trial_balance_debit numeric,
  trial_balance_credit numeric,
  is_balanced boolean,
  is_ready_to_close boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_fp record;
  v_dj integer := 0;
  v_ds integer := 0;
  v_dp integer := 0;
  v_dv integer := 0;
  v_ubl integer := 0;
  v_tbd numeric(18, 4) := 0;
  v_tbc numeric(18, 4) := 0;
  v_bal boolean := true;
begin
  select * into v_fp from public.fiscal_periods fp where fp.id = p_period_id;
  if v_fp is null then
    raise exception 'Fiscal period not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not (
    public.has_tenant_permission(v_fp.tenant_id, 'accounting.fiscal.read')
    or public.has_tenant_permission(v_fp.tenant_id, 'accounting.fiscal.manage')
  ) then
    raise exception 'Permission denied.' using errcode = '42501';
  end if;

  select count(*)::integer into v_dj
  from public.journal_entries je
  where je.tenant_id = v_fp.tenant_id
    and je.status = 'draft'
    and je.entry_date between v_fp.start_date and v_fp.end_date;

  select count(*)::integer into v_ds
  from public.sales_invoices si
  where si.tenant_id = v_fp.tenant_id
    and si.status = 'draft'
    and si.invoice_date between v_fp.start_date and v_fp.end_date;

  select count(*)::integer into v_dp
  from public.purchase_invoices pi
  where pi.tenant_id = v_fp.tenant_id
    and pi.status = 'draft'
    and pi.invoice_date between v_fp.start_date and v_fp.end_date;

  select count(*)::integer into v_dv
  from public.treasury_vouchers tv
  where tv.tenant_id = v_fp.tenant_id
    and tv.status = 'draft'
    and tv.voucher_date between v_fp.start_date and v_fp.end_date;

  select count(*)::integer into v_ubl
  from public.bank_statement_lines bsl
  where bsl.tenant_id = v_fp.tenant_id
    and bsl.match_status = 'unmatched'
    and bsl.transaction_date between v_fp.start_date and v_fp.end_date;

  select
    coalesce(sum(jel.base_debit), 0),
    coalesce(sum(jel.base_credit), 0)
  into v_tbd, v_tbc
  from public.journal_entry_lines jel
  join public.journal_entries je on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
  where jel.tenant_id = v_fp.tenant_id
    and je.status = 'posted'
    and je.entry_date <= v_fp.end_date;

  v_bal := (v_tbd = v_tbc);

  return query select
    v_fp.id,
    v_fp.name_ar,
    v_fp.status,
    v_dj,
    v_ds,
    v_dp,
    v_dv,
    v_ubl,
    v_tbd,
    v_tbc,
    v_bal,
    (v_dj = 0 and v_ds = 0 and v_dp = 0 and v_dv = 0 and v_bal);
end;
$$;

revoke all on function public.get_period_close_checklist(uuid) from public, anon;
grant execute on function public.get_period_close_checklist(uuid) to authenticated;
