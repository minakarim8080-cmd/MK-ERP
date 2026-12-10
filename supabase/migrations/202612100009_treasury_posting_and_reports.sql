-- ============================================================================
-- MK ERP — Phase 4: Treasury & Banking
-- Migration 0009: Atomic Treasury Posting (GL Integration), Reversal & Reports
-- ============================================================================

-- 1. Approve Draft Treasury Voucher RPC
create or replace function public.approve_treasury_voucher(p_voucher_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_voucher record;
begin
  select * into v_voucher
  from public.treasury_vouchers
  where id = p_voucher_id
  for update;

  if v_voucher is null then
    raise exception 'Treasury voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_voucher.tenant_id, 'treasury.vouchers.approve') then
    raise exception 'Unauthorized: treasury.vouchers.approve permission is required.'
      using errcode = '42501';
  end if;

  if v_voucher.status <> 'draft' then
    raise exception 'Only draft vouchers can be approved.' using errcode = '22023';
  end if;

  update public.treasury_vouchers
  set approved_by = v_actor_id,
      approved_at = now()
  where id = p_voucher_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_voucher.tenant_id,
    v_voucher.branch_id,
    v_actor_id,
    'tenant',
    'treasury.voucher_approved',
    'treasury_voucher',
    p_voucher_id,
    jsonb_build_object('voucher_type', v_voucher.voucher_type, 'base_amount', v_voucher.base_amount)
  );
end;
$$;

-- 2. Atomic Post Treasury Voucher RPC (Creates & Posts Balanced Double-Entry GL Journal)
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
  -- Lock voucher row FOR UPDATE to prevent duplicate posting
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

  -- Validate open fiscal period & fiscal year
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

  -- Validate source treasury account
  select * into v_src_acct
  from public.treasury_accounts
  where id = v_voucher.treasury_account_id
    and tenant_id = v_voucher.tenant_id;

  if v_src_acct is null or not v_src_acct.is_active then
    raise exception 'Source cashbox/bank account is inactive or missing.' using errcode = '22023';
  end if;

  -- Determine double-entry Debit & Credit GL accounts based on voucher type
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

  -- Validate both GL accounts are active, postable leaf accounts within the tenant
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

  -- Allocate voucher sequential number
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_voucher.tenant_id, v_fy.id, v_prefix, 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_vseq;

  v_voucher_number := format('%s-%s-%s', v_prefix, v_fy.code, lpad(v_vseq::text, 6, '0'));

  -- Allocate linked GL journal entry sequential number
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_voucher.tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;

  v_je_number := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  -- Atomically create & post balanced GL entry + mark voucher posted
  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.treasury_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id,
    fiscal_period_id,
    entry_number,
    entry_date,
    description,
    reference_number,
    source_module,
    status,
    total_debit,
    total_credit,
    created_by,
    approved_by,
    approved_at,
    posted_by,
    posted_at
  )
  values (
    v_voucher.tenant_id,
    v_period.id,
    v_je_number,
    v_voucher.voucher_date,
    format('[%s] %s', v_voucher_number, v_voucher.description),
    coalesce(v_voucher.reference_number, v_voucher_number),
    'treasury',
    'posted',
    v_voucher.base_amount,
    v_voucher.base_amount,
    v_voucher.created_by,
    coalesce(v_voucher.approved_by, v_actor_id),
    coalesce(v_voucher.approved_at, v_now),
    v_actor_id,
    v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id,
    journal_entry_id,
    line_number,
    account_id,
    branch_id,
    cost_center_id,
    description,
    currency_code,
    exchange_rate,
    debit,
    credit
  )
  values
    (
      v_voucher.tenant_id,
      v_je_id,
      1,
      v_debit_gl_id,
      coalesce(v_voucher.branch_id, v_src_acct.branch_id),
      v_voucher.cost_center_id,
      v_voucher.description,
      v_voucher.currency_code,
      v_voucher.exchange_rate,
      v_voucher.amount,
      0
    ),
    (
      v_voucher.tenant_id,
      v_je_id,
      2,
      v_credit_gl_id,
      coalesce(v_voucher.branch_id, v_src_acct.branch_id),
      v_voucher.cost_center_id,
      v_voucher.description,
      v_voucher.currency_code,
      v_voucher.exchange_rate,
      0,
      v_voucher.amount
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

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_voucher.tenant_id,
    coalesce(v_voucher.branch_id, v_src_acct.branch_id),
    v_actor_id,
    'tenant',
    'treasury.voucher_posted',
    'treasury_voucher',
    v_voucher.id,
    jsonb_build_object(
      'voucher_number', v_voucher_number,
      'voucher_type', v_voucher.voucher_type,
      'journal_entry_id', v_je_id,
      'journal_entry_number', v_je_number,
      'base_amount', v_voucher.base_amount
    )
  );

  return query
  select v_voucher.id, v_voucher_number, v_je_id, v_je_number;
end;
$$;

-- 3. Atomic Reverse Treasury Voucher RPC (Reverses BOTH Voucher & Linked GL Journal)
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

  -- Reverse the linked GL journal entry using the single Core Accounting Reversal Engine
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

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_voucher.tenant_id,
    v_voucher.branch_id,
    v_actor_id,
    'tenant',
    'treasury.voucher_reversed',
    'treasury_voucher',
    v_voucher.id,
    jsonb_build_object(
      'voucher_number', v_voucher.voucher_number,
      'reversal_journal_entry_id', v_rev_je_id,
      'reversal_journal_entry_number', v_rev_je_num,
      'reason', trim(p_reason)
    )
  );

  return query
  select v_voucher.id, v_rev_je_id, v_rev_je_num;
end;
$$;

-- 4. Daily Cash Position Report (Derived Strictly from Posted GL Journal Lines!)
create or replace function public.get_daily_cash_position(
  p_tenant_id uuid,
  p_as_of_date date default current_date,
  p_branch_id uuid default null
)
returns table (
  treasury_account_id uuid,
  code text,
  name_ar text,
  name_en text,
  account_kind text,
  bank_name text,
  branch_name text,
  gl_account_code text,
  currency_code text,
  total_inflow numeric(18, 4),
  total_outflow numeric(18, 4),
  current_balance numeric(18, 4),
  is_active boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'treasury.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: treasury.read permission is required.'
      using errcode = '42501';
  end if;

  return query
  with gl_totals as (
    select
      l.account_id,
      coalesce(sum(l.base_debit), 0)::numeric(18, 4) as sum_debit,
      coalesce(sum(l.base_credit), 0)::numeric(18, 4) as sum_credit
    from public.journal_entry_lines l
    join public.journal_entries je
      on je.id = l.journal_entry_id
     and je.tenant_id = l.tenant_id
    where l.tenant_id = p_tenant_id
      and je.status in ('posted', 'reversed')
      and (p_as_of_date is null or je.entry_date <= p_as_of_date)
    group by l.account_id
  )
  select
    ta.id as treasury_account_id,
    ta.code,
    ta.name_ar,
    ta.name_en,
    ta.account_kind,
    ta.bank_name,
    coalesce(b.name_ar, b.name) as branch_name,
    a.account_code as gl_account_code,
    ta.currency_code,
    coalesce(gt.sum_debit, 0)::numeric(18, 4) as total_inflow,
    coalesce(gt.sum_credit, 0)::numeric(18, 4) as total_outflow,
    (coalesce(gt.sum_debit, 0) - coalesce(gt.sum_credit, 0))::numeric(18, 4) as current_balance,
    ta.is_active
  from public.treasury_accounts ta
  join public.accounts a
    on a.id = ta.gl_account_id and a.tenant_id = ta.tenant_id
  left join public.branches b
    on b.id = ta.branch_id and b.tenant_id = ta.tenant_id
  left join gl_totals gt
    on gt.account_id = ta.gl_account_id
  where ta.tenant_id = p_tenant_id
    and (p_branch_id is null or ta.branch_id = p_branch_id)
    and (
      ta.branch_id is null
      or public.can_access_branch(p_tenant_id, ta.branch_id)
      or public.is_platform_admin()
    )
  order by ta.account_kind asc, ta.code asc;
end;
$$;

-- Strict Execution Grants
revoke all on function public.approve_treasury_voucher(uuid) from public, anon;
revoke all on function public.post_treasury_voucher(uuid) from public, anon;
revoke all on function public.reverse_treasury_voucher(uuid, date, text) from public, anon;
revoke all on function public.get_daily_cash_position(uuid, date, uuid) from public, anon;

grant execute on function public.approve_treasury_voucher(uuid) to authenticated;
grant execute on function public.post_treasury_voucher(uuid) to authenticated;
grant execute on function public.reverse_treasury_voucher(uuid, date, text) to authenticated;
grant execute on function public.get_daily_cash_position(uuid, date, uuid) to authenticated;
