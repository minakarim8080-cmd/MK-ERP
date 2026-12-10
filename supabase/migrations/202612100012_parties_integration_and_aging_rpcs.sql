-- ============================================================================
-- MK ERP — Phase 5: Customers & Suppliers
-- Migration 0012: Opening Balance RPC, Treasury AR/AP Sync, Statements & Aging
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Post Customer / Supplier Opening Balance Atomically (GL + Party Subledger)
-- ----------------------------------------------------------------------------
create or replace function public.post_party_opening_balance(
  p_tenant_id uuid,
  p_party_type text,
  p_party_id uuid,
  p_entry_date date,
  p_amount numeric(18, 4),
  p_party_gl_account_id uuid,
  p_offset_gl_account_id uuid,
  p_branch_id uuid default null,
  p_description text default 'رصيد افتتاحي'
)
returns table (
  journal_entry_id uuid,
  entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_period record;
  v_fy record;
  v_seq bigint;
  v_je_num text;
  v_je_id uuid;
  v_due_date date;
  v_terms integer := 0;
  v_party_name text;
  v_now timestamptz := now();
  v_debit_acc uuid;
  v_credit_acc uuid;
begin
  if v_actor_id is null or not public.has_tenant_permission(p_tenant_id, 'parties.opening_balance') then
    raise exception 'Unauthorized: parties.opening_balance permission is required.'
      using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Opening balance amount must be greater than zero.' using errcode = '22023';
  end if;

  if p_party_gl_account_id = p_offset_gl_account_id then
    raise exception 'Party GL account and offset GL account must be distinct.' using errcode = '22023';
  end if;

  if p_party_type = 'customer' then
    select name_ar, payment_terms_days into v_party_name, v_terms
    from public.customers
    where id = p_party_id and tenant_id = p_tenant_id;
    if v_party_name is null then
      raise exception 'Customer not found in tenant.' using errcode = 'P0002';
    end if;
    v_debit_acc := p_party_gl_account_id;
    v_credit_acc := p_offset_gl_account_id;
  elsif p_party_type = 'supplier' then
    select name_ar, payment_terms_days into v_party_name, v_terms
    from public.suppliers
    where id = p_party_id and tenant_id = p_tenant_id;
    if v_party_name is null then
      raise exception 'Supplier not found in tenant.' using errcode = 'P0002';
    end if;
    v_debit_acc := p_offset_gl_account_id;
    v_credit_acc := p_party_gl_account_id;
  else
    raise exception 'Invalid party_type: %', p_party_type using errcode = '22023';
  end if;

  v_due_date := (p_entry_date + make_interval(days => coalesce(v_terms, 0)))::date;

  -- Validate open fiscal period
  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_entry_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Opening balance date (%) does not fall within an open fiscal period.', p_entry_date
      using errcode = '42501';
  end if;

  select * into v_fy
  from public.fiscal_years
  where id = v_period.fiscal_year_id and tenant_id = p_tenant_id;

  -- Allocate sequential GL number
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (p_tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;

  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  perform set_config('mk_erp.posting_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    p_tenant_id, v_period.id, v_je_num, p_entry_date,
    format('رصيد افتتاحي (%s) — %s', v_party_name, coalesce(nullif(trim(p_description), ''), 'رصيد أول المدة')),
    'opening_balance', 'posted', p_amount, p_amount,
    v_actor_id, v_actor_id, v_now, v_actor_id, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
  )
  values
    (p_tenant_id, v_je_id, 1, v_debit_acc, p_branch_id, v_party_name, p_amount, 0),
    (p_tenant_id, v_je_id, 2, v_credit_acc, p_branch_id, v_party_name, 0, p_amount);

  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.party_ledger_entries (
    tenant_id, party_type, customer_id, supplier_id, branch_id,
    entry_date, due_date, source_type, journal_entry_id, reference_number,
    description, debit, credit
  )
  values (
    p_tenant_id,
    p_party_type,
    case when p_party_type = 'customer' then p_party_id else null end,
    case when p_party_type = 'supplier' then p_party_id else null end,
    p_branch_id,
    p_entry_date,
    v_due_date,
    'opening_balance',
    v_je_id,
    v_je_num,
    coalesce(nullif(trim(p_description), ''), 'رصيد افتتاحي'),
    case when p_party_type = 'customer' then p_amount else 0 end,
    case when p_party_type = 'supplier' then p_amount else 0 end
  );

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor_id, 'tenant',
    'parties.opening_balance_posted', p_party_type, p_party_id,
    jsonb_build_object('journal_entry_id', v_je_id, 'entry_number', v_je_num, 'amount', p_amount)
  );

  return query select v_je_id, v_je_num;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Upgrade Treasury Posting & Reversal RPCs to Sync Customer/Supplier Subledger
-- ----------------------------------------------------------------------------
create or replace function public.post_treasury_voucher(p_voucher_id uuid)
returns table (
  voucher_id uuid,
  voucher_number text,
  journal_entry_id uuid,
  journal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_voucher record;
  v_src_acct record;
  v_dst_acct record;
  v_debit_gl_id uuid;
  v_credit_gl_id uuid;
  v_period record;
  v_fy record;
  v_prefix text;
  v_vseq bigint;
  v_jseq bigint;
  v_voucher_number text;
  v_je_number text;
  v_je_id uuid;
  v_now timestamptz := now();
  v_acc_check record;
begin
  select * into v_voucher
  from public.treasury_vouchers
  where id = p_voucher_id
  for update;

  if v_voucher is null then
    raise exception 'Treasury voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_voucher.tenant_id, 'treasury.vouchers.post') then
    raise exception 'Unauthorized: treasury.vouchers.post permission is required.'
      using errcode = '42501';
  end if;

  if v_voucher.status <> 'draft' then
    raise exception 'Duplicate posting prevented: voucher status is already %.', v_voucher.status
      using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_voucher.tenant_id
    and v_voucher.voucher_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Voucher date (%) does not fall within an open fiscal period.', v_voucher.voucher_date
      using errcode = '42501';
  end if;

  select fy.* into v_fy
  from public.fiscal_years fy
  where fy.id = v_period.fiscal_year_id
    and fy.tenant_id = v_voucher.tenant_id;

  if v_fy.status <> 'open' then
    raise exception 'Cannot post treasury voucher into a closed fiscal year.' using errcode = '42501';
  end if;

  select * into v_src_acct
  from public.treasury_accounts
  where id = v_voucher.treasury_account_id
    and tenant_id = v_voucher.tenant_id;

  if v_src_acct is null or not v_src_acct.is_active then
    raise exception 'Source cashbox/bank account is inactive or missing.' using errcode = '22023';
  end if;

  if v_voucher.voucher_type = 'receipt' then
    v_debit_gl_id := v_src_acct.gl_account_id;
    v_credit_gl_id := v_voucher.counterparty_gl_account_id;
    v_prefix := 'RCV';
  elsif v_voucher.voucher_type = 'payment' then
    v_debit_gl_id := v_voucher.counterparty_gl_account_id;
    v_credit_gl_id := v_src_acct.gl_account_id;
    v_prefix := 'PAY';
  else
    select * into v_dst_acct
    from public.treasury_accounts
    where id = v_voucher.destination_treasury_account_id
      and tenant_id = v_voucher.tenant_id;

    if v_dst_acct is null or not v_dst_acct.is_active then
      raise exception 'Destination cashbox/bank account is inactive or missing.' using errcode = '22023';
    end if;

    v_debit_gl_id := v_dst_acct.gl_account_id;
    v_credit_gl_id := v_src_acct.gl_account_id;
    v_prefix := 'TRF';
  end if;

  if v_debit_gl_id = v_credit_gl_id then
    raise exception 'Debit and credit GL accounts must be distinct.' using errcode = '22023';
  end if;

  for v_acc_check in
    select
      a.id,
      a.account_code,
      a.is_active,
      a.is_postable,
      exists (
        select 1 from public.accounts c
        where c.tenant_id = a.tenant_id and c.parent_account_id = a.id
      ) as has_children
    from public.accounts a
    where a.tenant_id = v_voucher.tenant_id
      and a.id in (v_debit_gl_id, v_credit_gl_id)
  loop
    if not v_acc_check.is_active or not v_acc_check.is_postable or v_acc_check.has_children then
      raise exception 'GL account (%) is inactive or non-postable.', v_acc_check.account_code
        using errcode = '22023';
    end if;
  end loop;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_voucher.tenant_id, v_fy.id, v_prefix, 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_vseq;

  v_voucher_number := format('%s-%s-%s', v_prefix, v_fy.code, lpad(v_vseq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_voucher.tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;

  v_je_number := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.treasury_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description,
    reference_number, source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_voucher.tenant_id, v_period.id, v_je_number, v_voucher.voucher_date,
    format('[%s] %s', v_voucher_number, v_voucher.description),
    coalesce(v_voucher.reference_number, v_voucher_number),
    'treasury', 'posted', v_voucher.base_amount, v_voucher.base_amount,
    v_voucher.created_by, coalesce(v_voucher.approved_by, v_actor_id),
    coalesce(v_voucher.approved_at, v_now), v_actor_id, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
    description, currency_code, exchange_rate, debit, credit
  )
  values
    (
      v_voucher.tenant_id, v_je_id, 1, v_debit_gl_id,
      coalesce(v_voucher.branch_id, v_src_acct.branch_id), v_voucher.cost_center_id,
      v_voucher.description, v_voucher.currency_code, v_voucher.exchange_rate,
      v_voucher.amount, 0
    ),
    (
      v_voucher.tenant_id, v_je_id, 2, v_credit_gl_id,
      coalesce(v_voucher.branch_id, v_src_acct.branch_id), v_voucher.cost_center_id,
      v_voucher.description, v_voucher.currency_code, v_voucher.exchange_rate,
      0, v_voucher.amount
    );

  update public.treasury_vouchers
  set status = 'posted',
      voucher_number = v_voucher_number,
      journal_entry_id = v_je_id,
      posted_by = v_actor_id,
      posted_at = v_now
  where id = v_voucher.id;

  perform set_config('mk_erp.treasury_internal', 'off', true);
  perform set_config('mk_erp.posting_internal', 'off', true);

  -- Automatic AR/AP Subledger Integration:
  -- Receipt linked to Customer reduces customer receivable (Credit)
  if v_voucher.voucher_type = 'receipt' and v_voucher.customer_id is not null then
    insert into public.party_ledger_entries (
      tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_voucher.tenant_id, 'customer', v_voucher.customer_id,
      coalesce(v_voucher.branch_id, v_src_acct.branch_id),
      v_voucher.voucher_date, v_voucher.voucher_date,
      'receipt', v_voucher.id, v_je_id, v_voucher_number,
      v_voucher.description, 0, v_voucher.base_amount
    );
  end if;

  -- Payment linked to Supplier reduces supplier payable (Debit)
  if v_voucher.voucher_type = 'payment' and v_voucher.supplier_id is not null then
    insert into public.party_ledger_entries (
      tenant_id, party_type, supplier_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_voucher.tenant_id, 'supplier', v_voucher.supplier_id,
      coalesce(v_voucher.branch_id, v_src_acct.branch_id),
      v_voucher.voucher_date, v_voucher.voucher_date,
      'payment', v_voucher.id, v_je_id, v_voucher_number,
      v_voucher.description, v_voucher.base_amount, 0
    );
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_voucher.tenant_id, coalesce(v_voucher.branch_id, v_src_acct.branch_id),
    v_actor_id, 'tenant', 'treasury.voucher_posted', 'treasury_voucher', v_voucher.id,
    jsonb_build_object(
      'voucher_number', v_voucher_number,
      'voucher_type', v_voucher.voucher_type,
      'journal_entry_id', v_je_id,
      'journal_entry_number', v_je_number,
      'customer_id', v_voucher.customer_id,
      'supplier_id', v_voucher.supplier_id,
      'base_amount', v_voucher.base_amount
    )
  );

  return query
  select v_voucher.id, v_voucher_number, v_je_id, v_je_number;
end;
$$;

create or replace function public.reverse_treasury_voucher(
  p_voucher_id uuid,
  p_reversal_date date,
  p_reason text
)
returns table (
  voucher_id uuid,
  reversal_journal_entry_id uuid,
  reversal_journal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_voucher record;
  v_rev_je_id uuid;
  v_rev_je_num text;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required to reverse a treasury voucher.'
      using errcode = '22023';
  end if;

  select * into v_voucher
  from public.treasury_vouchers
  where id = p_voucher_id
  for update;

  if v_voucher is null then
    raise exception 'Treasury voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_voucher.tenant_id, 'treasury.vouchers.reverse') then
    raise exception 'Unauthorized: treasury.vouchers.reverse permission is required.'
      using errcode = '42501';
  end if;

  if v_voucher.status <> 'posted' or v_voucher.journal_entry_id is null then
    raise exception 'Only posted treasury vouchers can be reversed.' using errcode = '22023';
  end if;

  select r.reversal_entry_id, r.reversal_entry_number
  into v_rev_je_id, v_rev_je_num
  from public.reverse_journal_entry(v_voucher.journal_entry_id, p_reversal_date, p_reason) r;

  perform set_config('mk_erp.treasury_internal', 'on', true);

  update public.treasury_vouchers
  set status = 'reversed',
      reversal_journal_entry_id = v_rev_je_id,
      reversed_by = v_actor_id,
      reversed_at = now(),
      reversal_reason = trim(p_reason)
  where id = v_voucher.id;

  perform set_config('mk_erp.treasury_internal', 'off', true);

  -- Mirror reversal in AR/AP Subledger when linked to Customer or Supplier
  if v_voucher.voucher_type = 'receipt' and v_voucher.customer_id is not null then
    insert into public.party_ledger_entries (
      tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_voucher.tenant_id, 'customer', v_voucher.customer_id, v_voucher.branch_id,
      p_reversal_date, p_reversal_date,
      'reversal', v_voucher.id, v_rev_je_id, v_rev_je_num,
      format('عكس سند قبض %s — %s', v_voucher.voucher_number, trim(p_reason)),
      v_voucher.base_amount, 0
    );
  end if;

  if v_voucher.voucher_type = 'payment' and v_voucher.supplier_id is not null then
    insert into public.party_ledger_entries (
      tenant_id, party_type, supplier_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_voucher.tenant_id, 'supplier', v_voucher.supplier_id, v_voucher.branch_id,
      p_reversal_date, p_reversal_date,
      'reversal', v_voucher.id, v_rev_je_id, v_rev_je_num,
      format('عكس سند صرف %s — %s', v_voucher.voucher_number, trim(p_reason)),
      0, v_voucher.base_amount
    );
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_voucher.tenant_id, v_voucher.branch_id, v_actor_id, 'tenant',
    'treasury.voucher_reversed', 'treasury_voucher', v_voucher.id,
    jsonb_build_object(
      'voucher_number', v_voucher.voucher_number,
      'reversal_journal_entry_id', v_rev_je_id,
      'reversal_journal_entry_number', v_rev_je_num,
      'reason', trim(p_reason)
    )
  );

  return query select v_voucher.id, v_rev_je_id, v_rev_je_num;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Customer & Supplier Statements and Aging Reports (NUMERIC Precision)
-- ----------------------------------------------------------------------------
create or replace function public.get_party_statement(
  p_tenant_id uuid,
  p_party_type text,
  p_party_id uuid,
  p_from_date date default null,
  p_to_date date default null
)
returns table (
  entry_id uuid,
  entry_date date,
  due_date date,
  source_type text,
  reference_number text,
  description text,
  journal_entry_id uuid,
  debit numeric(18, 4),
  credit numeric(18, 4),
  running_balance numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    (p_party_type = 'customer' and public.has_tenant_permission(p_tenant_id, 'customers.read'))
    or (p_party_type = 'supplier' and public.has_tenant_permission(p_tenant_id, 'suppliers.read'))
    or public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized to read party statement.' using errcode = '42501';
  end if;

  return query
  select
    ple.id as entry_id,
    ple.entry_date,
    ple.due_date,
    ple.source_type,
    ple.reference_number,
    ple.description,
    ple.journal_entry_id,
    ple.debit,
    ple.credit,
    sum(
      case
        when p_party_type = 'customer' then (ple.debit - ple.credit)
        else (ple.credit - ple.debit)
      end
    ) over (order by ple.entry_date asc, ple.created_at asc)::numeric(18, 4) as running_balance
  from public.party_ledger_entries ple
  where ple.tenant_id = p_tenant_id
    and ple.party_type = p_party_type
    and (
      (p_party_type = 'customer' and ple.customer_id = p_party_id)
      or (p_party_type = 'supplier' and ple.supplier_id = p_party_id)
    )
    and (p_from_date is null or ple.entry_date >= p_from_date)
    and (p_to_date is null or ple.entry_date <= p_to_date)
  order by ple.entry_date asc, ple.created_at asc;
end;
$$;

create or replace function public.get_party_aging(
  p_tenant_id uuid,
  p_party_type text,
  p_as_of_date date default current_date,
  p_branch_id uuid default null
)
returns table (
  party_id uuid,
  party_code text,
  party_name_ar text,
  party_name_en text,
  credit_limit numeric(18, 4),
  current_bucket numeric(18, 4),
  days_1_30 numeric(18, 4),
  days_31_60 numeric(18, 4),
  days_61_90 numeric(18, 4),
  days_over_90 numeric(18, 4),
  total_balance numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    (p_party_type = 'customer' and public.has_tenant_permission(p_tenant_id, 'customers.read'))
    or (p_party_type = 'supplier' and public.has_tenant_permission(p_tenant_id, 'suppliers.read'))
    or public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized to read aging report.' using errcode = '42501';
  end if;

  if p_party_type = 'customer' then
    return query
    with signed_entries as (
      select
        ple.customer_id as pid,
        (ple.debit - ple.credit)::numeric(18, 4) as signed_amt,
        (coalesce(p_as_of_date, current_date) - ple.due_date) as days_overdue
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id
        and ple.party_type = 'customer'
        and ple.entry_date <= coalesce(p_as_of_date, current_date)
        and (p_branch_id is null or ple.branch_id = p_branch_id)
    )
    select
      c.id,
      c.code,
      c.name_ar,
      c.name_en,
      c.credit_limit,
      coalesce(sum(case when se.days_overdue <= 0 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue between 1 and 30 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue between 31 and 60 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue between 61 and 90 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue > 90 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(se.signed_amt), 0)::numeric(18, 4)
    from public.customers c
    left join signed_entries se on se.pid = c.id
    where c.tenant_id = p_tenant_id
    group by c.id, c.code, c.name_ar, c.name_en, c.credit_limit
    order by c.code asc;
  else
    return query
    with signed_entries as (
      select
        ple.supplier_id as pid,
        (ple.credit - ple.debit)::numeric(18, 4) as signed_amt,
        (coalesce(p_as_of_date, current_date) - ple.due_date) as days_overdue
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id
        and ple.party_type = 'supplier'
        and ple.entry_date <= coalesce(p_as_of_date, current_date)
        and (p_branch_id is null or ple.branch_id = p_branch_id)
    )
    select
      s.id,
      s.code,
      s.name_ar,
      s.name_en,
      0::numeric(18, 4),
      coalesce(sum(case when se.days_overdue <= 0 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue between 1 and 30 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue between 31 and 60 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue between 61 and 90 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(case when se.days_overdue > 90 then se.signed_amt else 0 end), 0)::numeric(18, 4),
      coalesce(sum(se.signed_amt), 0)::numeric(18, 4)
    from public.suppliers s
    left join signed_entries se on se.pid = s.id
    where s.tenant_id = p_tenant_id
    group by s.id, s.code, s.name_ar, s.name_en
    order by s.code asc;
  end if;
end;
$$;

revoke all on function public.post_party_opening_balance(uuid, text, uuid, date, numeric, uuid, uuid, uuid, text) from public, anon;
revoke all on function public.get_party_statement(uuid, text, uuid, date, date) from public, anon;
revoke all on function public.get_party_aging(uuid, text, date, uuid) from public, anon;

grant execute on function public.post_party_opening_balance(uuid, text, uuid, date, numeric, uuid, uuid, uuid, text) to authenticated;
grant execute on function public.get_party_statement(uuid, text, uuid, date, date) to authenticated;
grant execute on function public.get_party_aging(uuid, text, date, uuid) to authenticated;
