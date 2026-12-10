-- ============================================================================
-- MK ERP — Phase 3: Core Accounting Engine
-- Migration 0006: Atomic Posting, Reversal, Fiscal Management & Reports RPCs
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Fiscal Year & Monthly Periods Provisioning RPC
-- ----------------------------------------------------------------------------
create or replace function public.create_fiscal_year_with_periods(
  p_tenant_id uuid,
  p_code text,
  p_name_ar text,
  p_start_date date,
  p_end_date date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_fy_id uuid;
  v_cursor date;
  v_period_end date;
  v_idx integer := 1;
begin
  if v_actor_id is null or not public.has_tenant_permission(p_tenant_id, 'accounting.fiscal.manage') then
    raise exception 'Unauthorized: accounting.fiscal.manage permission is required.'
      using errcode = '42501';
  end if;

  if p_end_date < p_start_date then
    raise exception 'Fiscal year end date must be on or after start date.'
      using errcode = '22007';
  end if;

  insert into public.fiscal_years (tenant_id, code, name_ar, start_date, end_date, status)
  values (p_tenant_id, trim(p_code), trim(p_name_ar), p_start_date, p_end_date, 'open')
  returning id into v_fy_id;

  v_cursor := p_start_date;
  while v_cursor <= p_end_date and v_idx <= 12 loop
    v_period_end := least(
      (date_trunc('month', v_cursor)::date + interval '1 month - 1 day')::date,
      p_end_date
    );

    insert into public.fiscal_periods (
      tenant_id,
      fiscal_year_id,
      period_number,
      name_ar,
      start_date,
      end_date,
      status
    )
    values (
      p_tenant_id,
      v_fy_id,
      v_idx,
      format('الفترة %s — %s', lpad(v_idx::text, 2, '0'), to_char(v_cursor, 'YYYY-MM')),
      v_cursor,
      v_period_end,
      'open'
    );

    v_cursor := (v_period_end + interval '1 day')::date;
    v_idx := v_idx + 1;
  end loop;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id,
    v_actor_id,
    'tenant',
    'accounting.fiscal_year_created',
    'fiscal_year',
    v_fy_id,
    jsonb_build_object(
      'code', p_code,
      'start_date', p_start_date,
      'end_date', p_end_date,
      'periods_created', v_idx - 1
    )
  );

  return v_fy_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Controlled Fiscal Period Close / Reopen / Lock RPCs (With Audit Trail)
-- ----------------------------------------------------------------------------
create or replace function public.close_fiscal_period(p_period_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_period record;
begin
  select * into v_period
  from public.fiscal_periods
  where id = p_period_id
  for update;

  if v_period is null then
    raise exception 'Fiscal period not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_period.tenant_id, 'accounting.fiscal.manage') then
    raise exception 'Unauthorized: accounting.fiscal.manage permission is required.'
      using errcode = '42501';
  end if;

  if v_period.status = 'locked' then
    raise exception 'Fiscal period is permanently locked.' using errcode = '22023';
  end if;

  update public.fiscal_periods
  set status = 'closed',
      closed_at = now(),
      closed_by = v_actor_id
  where id = p_period_id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_period.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.fiscal_period_closed',
    'fiscal_period',
    p_period_id,
    jsonb_build_object('period_name', v_period.name_ar, 'start_date', v_period.start_date, 'end_date', v_period.end_date)
  );
end;
$$;

create or replace function public.reopen_fiscal_period(
  p_period_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_period record;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required to reopen a closed fiscal period.'
      using errcode = '22023';
  end if;

  select * into v_period
  from public.fiscal_periods
  where id = p_period_id
  for update;

  if v_period is null then
    raise exception 'Fiscal period not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_period.tenant_id, 'accounting.fiscal.reopen') then
    raise exception 'Unauthorized: accounting.fiscal.reopen permission is required.'
      using errcode = '42501';
  end if;

  if v_period.status = 'locked' then
    raise exception 'Locked fiscal periods cannot be reopened.' using errcode = '42501';
  end if;

  if v_period.status <> 'closed' then
    raise exception 'Only closed fiscal periods can be reopened.' using errcode = '22023';
  end if;

  update public.fiscal_periods
  set status = 'open',
      reopened_at = now(),
      reopened_by = v_actor_id,
      reopen_reason = trim(p_reason)
  where id = p_period_id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_period.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.fiscal_period_reopened',
    'fiscal_period',
    p_period_id,
    jsonb_build_object('period_name', v_period.name_ar, 'reason', trim(p_reason))
  );
end;
$$;

create or replace function public.lock_fiscal_period(p_period_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_period record;
begin
  select * into v_period
  from public.fiscal_periods
  where id = p_period_id
  for update;

  if v_period is null then
    raise exception 'Fiscal period not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_period.tenant_id, 'accounting.fiscal.manage') then
    raise exception 'Unauthorized: accounting.fiscal.manage permission is required.'
      using errcode = '42501';
  end if;

  update public.fiscal_periods
  set status = 'locked',
      closed_at = coalesce(closed_at, now()),
      closed_by = coalesce(closed_by, v_actor_id)
  where id = p_period_id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_period.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.fiscal_period_locked',
    'fiscal_period',
    p_period_id,
    jsonb_build_object('period_name', v_period.name_ar)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Draft Approval RPC
-- ----------------------------------------------------------------------------
create or replace function public.approve_journal_entry(p_journal_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_entry record;
begin
  select * into v_entry
  from public.journal_entries
  where id = p_journal_entry_id
  for update;

  if v_entry is null then
    raise exception 'Journal entry not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_entry.tenant_id, 'accounting.journals.approve') then
    raise exception 'Unauthorized: accounting.journals.approve permission is required.'
      using errcode = '42501';
  end if;

  if v_entry.status <> 'draft' then
    raise exception 'Only draft journal entries can be approved.' using errcode = '22023';
  end if;

  update public.journal_entries
  set approved_by = v_actor_id,
      approved_at = now()
  where id = p_journal_entry_id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_entry.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.journal_approved',
    'journal_entry',
    p_journal_entry_id,
    jsonb_build_object('entry_date', v_entry.entry_date, 'description', v_entry.description)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Atomic Double-Entry Posting Engine RPC
-- ----------------------------------------------------------------------------
create or replace function public.post_journal_entry(p_journal_entry_id uuid)
returns table (
  journal_entry_id uuid,
  entry_number text,
  total_debit numeric(18, 4),
  total_credit numeric(18, 4),
  posted_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_entry record;
  v_period record;
  v_fy record;
  v_line record;
  v_line_count integer := 0;
  v_total_debit numeric(18, 4) := 0;
  v_total_credit numeric(18, 4) := 0;
  v_seq_num bigint;
  v_entry_number text;
  v_posted_at timestamptz := now();
begin
  -- 1. Lock header row FOR UPDATE to prevent duplicate/concurrent posting
  select * into v_entry
  from public.journal_entries
  where id = p_journal_entry_id
  for update;

  if v_entry is null then
    raise exception 'Journal entry not found.' using errcode = 'P0002';
  end if;

  -- 2. Verify authorization inside tenant scope
  if v_actor_id is null or not public.has_tenant_permission(v_entry.tenant_id, 'accounting.journals.post') then
    raise exception 'Unauthorized: accounting.journals.post permission is required.'
      using errcode = '42501';
  end if;

  -- 3. Prevent duplicate posting
  if v_entry.status <> 'draft' then
    raise exception 'Duplicate posting prevented: journal entry status is already %.', v_entry.status
      using errcode = '22023';
  end if;

  -- 4. Validate fiscal period (row-level FOR SHARE lock prevents concurrent closing)
  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_entry.tenant_id
    and v_entry.entry_date between fp.start_date and fp.end_date
  for share;

  if v_period is null then
    raise exception 'No fiscal period exists for entry date %.', v_entry.entry_date
      using errcode = '22023';
  end if;

  if v_period.status <> 'open' then
    raise exception 'Cannot post into fiscal period (%) with status: %.', v_period.name_ar, v_period.status
      using errcode = '42501';
  end if;

  select fy.* into v_fy
  from public.fiscal_years fy
  where fy.id = v_period.fiscal_year_id
    and fy.tenant_id = v_entry.tenant_id;

  if v_fy.status <> 'open' then
    raise exception 'Cannot post into a closed or locked fiscal year (%).', v_fy.code
      using errcode = '42501';
  end if;

  -- 5. Validate all lines (accounts, branches, cost centers, tenant ownership, totals)
  for v_line in
    select
      l.*,
      a.tenant_id as acc_tenant_id,
      a.account_code,
      a.is_active as acc_is_active,
      a.is_postable as acc_is_postable,
      a.allow_manual_entries as acc_allow_manual,
      exists (
        select 1
        from public.accounts child
        where child.tenant_id = a.tenant_id
          and child.parent_account_id = a.id
      ) as acc_has_children,
      b.is_active as branch_is_active,
      cc.is_active as cc_is_active
    from public.journal_entry_lines l
    join public.accounts a
      on a.id = l.account_id and a.tenant_id = l.tenant_id
    left join public.branches b
      on b.id = l.branch_id and b.tenant_id = l.tenant_id
    left join public.cost_centers cc
      on cc.id = l.cost_center_id and cc.tenant_id = l.tenant_id
    where l.journal_entry_id = v_entry.id
      and l.tenant_id = v_entry.tenant_id
    order by l.line_number
  loop
    v_line_count := v_line_count + 1;

    if not v_line.acc_is_active then
      raise exception 'Cannot post to inactive account (%).', v_line.account_code
        using errcode = '22023';
    end if;

    if not v_line.acc_is_postable or v_line.acc_has_children then
      raise exception 'Cannot post to non-postable or parent account (%).', v_line.account_code
        using errcode = '22023';
    end if;

    if v_entry.source_module = 'manual' and not v_line.acc_allow_manual then
      raise exception 'Manual journal entries are not allowed on account (%).', v_line.account_code
        using errcode = '22023';
    end if;

    if v_line.branch_id is not null then
      if v_line.branch_is_active is distinct from true then
        raise exception 'Cannot post to an inactive branch.' using errcode = '22023';
      end if;
      if not public.can_access_branch(v_entry.tenant_id, v_line.branch_id) then
        raise exception 'Unauthorized branch reference on line %.', v_line.line_number
          using errcode = '42501';
      end if;
    end if;

    if v_line.cost_center_id is not null and v_line.cc_is_active is distinct from true then
      raise exception 'Cannot post to an inactive cost center.' using errcode = '22023';
    end if;

    v_total_debit := v_total_debit + v_line.base_debit;
    v_total_credit := v_total_credit + v_line.base_credit;
  end loop;

  if v_line_count < 2 then
    raise exception 'A posted journal entry must contain at least 2 lines.'
      using errcode = '22023';
  end if;

  if v_total_debit <= 0 or v_total_credit <= 0 then
    raise exception 'Journal entry total amounts must be greater than zero.'
      using errcode = '22023';
  end if;

  if v_total_debit <> v_total_credit then
    raise exception 'Unbalanced journal entry: Total Base Debits (%) <> Total Base Credits (%).',
      v_total_debit, v_total_credit
      using errcode = '22023';
  end if;

  -- 6. Allocate gap-safe sequential entry number atomically
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_entry.tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set
    last_number = public.journal_entry_sequences.last_number + 1,
    updated_at = now()
  returning last_number into v_seq_num;

  v_entry_number := format('JE-%s-%s', v_fy.code, lpad(v_seq_num::text, 6, '0'));

  -- 7. Transition entry to posted under internal transaction-local guard
  perform set_config('mk_erp.posting_internal', 'on', true);

  update public.journal_entries
  set status = 'posted',
      entry_number = v_entry_number,
      fiscal_period_id = v_period.id,
      total_debit = v_total_debit,
      total_credit = v_total_credit,
      posted_by = v_actor_id,
      posted_at = v_posted_at
  where id = v_entry.id;

  perform set_config('mk_erp.posting_internal', 'off', true);

  -- 8. Record immutable audit trail
  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_entry.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.journal_posted',
    'journal_entry',
    v_entry.id,
    jsonb_build_object(
      'entry_number', v_entry_number,
      'entry_date', v_entry.entry_date,
      'fiscal_period_id', v_period.id,
      'total_debit', v_total_debit,
      'total_credit', v_total_credit,
      'line_count', v_line_count
    )
  );

  return query
  select v_entry.id, v_entry_number, v_total_debit, v_total_credit, v_posted_at;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Atomic Reversal Engine RPC
-- ----------------------------------------------------------------------------
create or replace function public.reverse_journal_entry(
  p_journal_entry_id uuid,
  p_reversal_date date,
  p_reason text
)
returns table (
  reversal_entry_id uuid,
  reversal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_orig record;
  v_period record;
  v_fy record;
  v_seq_num bigint;
  v_rev_number text;
  v_rev_id uuid;
  v_now timestamptz := now();
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear reason is required to reverse a posted journal entry.'
      using errcode = '22023';
  end if;

  select * into v_orig
  from public.journal_entries
  where id = p_journal_entry_id
  for update;

  if v_orig is null then
    raise exception 'Original journal entry not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_orig.tenant_id, 'accounting.journals.reverse') then
    raise exception 'Unauthorized: accounting.journals.reverse permission is required.'
      using errcode = '42501';
  end if;

  if v_orig.status <> 'posted' or v_orig.reversed_by_entry_id is not null then
    raise exception 'Only posted, unreversed journal entries can be reversed.'
      using errcode = '22023';
  end if;

  if p_reversal_date < v_orig.entry_date then
    raise exception 'Reversal date (%) cannot precede the original entry date (%).',
      p_reversal_date, v_orig.entry_date
      using errcode = '22007';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_orig.tenant_id
    and p_reversal_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Reversal date (%) does not fall within an open fiscal period.', p_reversal_date
      using errcode = '42501';
  end if;

  select fy.* into v_fy
  from public.fiscal_years fy
  where fy.id = v_period.fiscal_year_id
    and fy.tenant_id = v_orig.tenant_id;

  if v_fy.status <> 'open' then
    raise exception 'Cannot post reversal into a closed or locked fiscal year.'
      using errcode = '42501';
  end if;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_orig.tenant_id, v_fy.id, 'REV', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set
    last_number = public.journal_entry_sequences.last_number + 1,
    updated_at = now()
  returning last_number into v_seq_num;

  v_rev_number := format('REV-%s-%s', v_fy.code, lpad(v_seq_num::text, 6, '0'));

  perform set_config('mk_erp.posting_internal', 'on', true);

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
    posted_at,
    reversal_of_entry_id,
    reversal_reason
  )
  values (
    v_orig.tenant_id,
    v_period.id,
    v_rev_number,
    p_reversal_date,
    format('قيد عكسي للقيد %s — %s', v_orig.entry_number, trim(p_reason)),
    v_orig.entry_number,
    'reversal',
    'posted',
    v_orig.total_credit,
    v_orig.total_debit,
    v_actor_id,
    v_actor_id,
    v_now,
    v_actor_id,
    v_now,
    v_orig.id,
    trim(p_reason)
  )
  returning id into v_rev_id;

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
    credit,
    base_debit,
    base_credit
  )
  select
    l.tenant_id,
    v_rev_id,
    l.line_number,
    l.account_id,
    l.branch_id,
    l.cost_center_id,
    coalesce(l.description, format('عكس سطر %s', l.line_number)),
    l.currency_code,
    l.exchange_rate,
    l.credit,
    l.debit,
    l.base_credit,
    l.base_debit
  from public.journal_entry_lines l
  where l.journal_entry_id = v_orig.id
    and l.tenant_id = v_orig.tenant_id
  order by l.line_number;

  update public.journal_entries
  set status = 'reversed',
      reversed_by_entry_id = v_rev_id,
      reversal_reason = trim(p_reason)
  where id = v_orig.id;

  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_orig.tenant_id,
    v_actor_id,
    'tenant',
    'accounting.journal_reversed',
    'journal_entry',
    v_orig.id,
    jsonb_build_object(
      'original_entry_number', v_orig.entry_number,
      'reversal_entry_id', v_rev_id,
      'reversal_entry_number', v_rev_number,
      'reversal_date', p_reversal_date,
      'reason', trim(p_reason)
    )
  );

  return query
  select v_rev_id, v_rev_number;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Real-Time Ledger & Reporting RPCs (Calculated Strictly from Posted Lines)
-- ----------------------------------------------------------------------------

-- Trial Balance (supports date range, branch filter, and cost center filter)
create or replace function public.get_trial_balance(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null,
  p_cost_center_id uuid default null
)
returns table (
  account_id uuid,
  account_code text,
  account_name_ar text,
  account_name_en text,
  account_type_code text,
  normal_balance text,
  total_debit numeric(18, 4),
  total_credit numeric(18, 4),
  ending_debit numeric(18, 4),
  ending_credit numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: accounting.reports.read permission is required.'
      using errcode = '42501';
  end if;

  if p_branch_id is not null and not (
    public.can_access_branch(p_tenant_id, p_branch_id)
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized branch filter.' using errcode = '42501';
  end if;

  return query
  with agg as (
    select
      a.id as acc_id,
      a.account_code,
      a.account_name_ar,
      a.account_name_en,
      a.account_type_code,
      a.normal_balance,
      coalesce(sum(l.base_debit), 0)::numeric(18, 4) as sum_debit,
      coalesce(sum(l.base_credit), 0)::numeric(18, 4) as sum_credit
    from public.accounts a
    join public.journal_entry_lines l
      on l.account_id = a.id
     and l.tenant_id = a.tenant_id
    join public.journal_entries je
      on je.id = l.journal_entry_id
     and je.tenant_id = l.tenant_id
    where a.tenant_id = p_tenant_id
      and je.status in ('posted', 'reversed')
      and (p_from_date is null or je.entry_date >= p_from_date)
      and (p_to_date is null or je.entry_date <= p_to_date)
      and (p_branch_id is null or l.branch_id = p_branch_id)
      and (p_cost_center_id is null or l.cost_center_id = p_cost_center_id)
    group by a.id, a.account_code, a.account_name_ar, a.account_name_en, a.account_type_code, a.normal_balance
  )
  select
    agg.acc_id,
    agg.account_code,
    agg.account_name_ar,
    agg.account_name_en,
    agg.account_type_code,
    agg.normal_balance,
    agg.sum_debit,
    agg.sum_credit,
    case when agg.sum_debit > agg.sum_credit then (agg.sum_debit - agg.sum_credit)::numeric(18, 4) else 0::numeric(18, 4) end,
    case when agg.sum_credit > agg.sum_debit then (agg.sum_credit - agg.sum_debit)::numeric(18, 4) else 0::numeric(18, 4) end
  from agg
  order by agg.account_code asc;
end;
$$;

-- General Ledger & Account Activity (with running balance)
create or replace function public.get_general_ledger(
  p_tenant_id uuid,
  p_account_id uuid default null,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null,
  p_cost_center_id uuid default null
)
returns table (
  line_id uuid,
  journal_entry_id uuid,
  entry_number text,
  entry_date date,
  entry_status text,
  reference_number text,
  account_id uuid,
  account_code text,
  account_name_ar text,
  branch_name text,
  cost_center_name text,
  line_description text,
  base_debit numeric(18, 4),
  base_credit numeric(18, 4),
  running_balance numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: accounting.reports.read permission is required.'
      using errcode = '42501';
  end if;

  if p_branch_id is not null and not (
    public.can_access_branch(p_tenant_id, p_branch_id)
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized branch filter.' using errcode = '42501';
  end if;

  return query
  select
    l.id as line_id,
    je.id as journal_entry_id,
    je.entry_number,
    je.entry_date,
    je.status as entry_status,
    je.reference_number,
    a.id as account_id,
    a.account_code,
    a.account_name_ar,
    coalesce(b.name_ar, b.name) as branch_name,
    cc.name_ar as cost_center_name,
    coalesce(l.description, je.description) as line_description,
    l.base_debit,
    l.base_credit,
    sum(
      case
        when a.normal_balance = 'debit' then (l.base_debit - l.base_credit)
        else (l.base_credit - l.base_debit)
      end
    ) over (
      partition by a.id
      order by je.entry_date asc, je.posted_at asc, je.entry_number asc, l.line_number asc
    )::numeric(18, 4) as running_balance
  from public.journal_entry_lines l
  join public.journal_entries je
    on je.id = l.journal_entry_id
   and je.tenant_id = l.tenant_id
  join public.accounts a
    on a.id = l.account_id
   and a.tenant_id = l.tenant_id
  left join public.branches b
    on b.id = l.branch_id
   and b.tenant_id = l.tenant_id
  left join public.cost_centers cc
    on cc.id = l.cost_center_id
   and cc.tenant_id = l.tenant_id
  where l.tenant_id = p_tenant_id
    and je.status in ('posted', 'reversed')
    and (p_account_id is null or l.account_id = p_account_id)
    and (p_from_date is null or je.entry_date >= p_from_date)
    and (p_to_date is null or je.entry_date <= p_to_date)
    and (p_branch_id is null or l.branch_id = p_branch_id)
    and (p_cost_center_id is null or l.cost_center_id = p_cost_center_id)
  order by je.entry_date asc, je.posted_at asc, je.entry_number asc, l.line_number asc;
end;
$$;

-- Cost Center Analysis Report
create or replace function public.get_cost_center_analysis(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns table (
  cost_center_id uuid,
  code text,
  name_ar text,
  name_en text,
  lines_count bigint,
  total_debit numeric(18, 4),
  total_credit numeric(18, 4),
  net_movement numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: accounting.reports.read permission is required.'
      using errcode = '42501';
  end if;

  return query
  with posted_lines as (
    select
      l.id,
      l.cost_center_id,
      l.base_debit,
      l.base_credit
    from public.journal_entry_lines l
    join public.journal_entries je
      on je.id = l.journal_entry_id
     and je.tenant_id = l.tenant_id
    where l.tenant_id = p_tenant_id
      and l.cost_center_id is not null
      and je.status in ('posted', 'reversed')
      and (p_from_date is null or je.entry_date >= p_from_date)
      and (p_to_date is null or je.entry_date <= p_to_date)
      and (p_branch_id is null or l.branch_id = p_branch_id)
  )
  select
    cc.id as cost_center_id,
    cc.code,
    cc.name_ar,
    cc.name_en,
    count(pl.id) as lines_count,
    coalesce(sum(pl.base_debit), 0)::numeric(18, 4) as total_debit,
    coalesce(sum(pl.base_credit), 0)::numeric(18, 4) as total_credit,
    coalesce(sum(pl.base_debit - pl.base_credit), 0)::numeric(18, 4) as net_movement
  from public.cost_centers cc
  left join posted_lines pl on pl.cost_center_id = cc.id
  where cc.tenant_id = p_tenant_id
  group by cc.id, cc.code, cc.name_ar, cc.name_en
  order by cc.code asc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Strict Execution Grants on All Accounting RPCs
-- ----------------------------------------------------------------------------
revoke all on function public.create_fiscal_year_with_periods(uuid, text, text, date, date) from public, anon;
revoke all on function public.close_fiscal_period(uuid) from public, anon;
revoke all on function public.reopen_fiscal_period(uuid, text) from public, anon;
revoke all on function public.lock_fiscal_period(uuid) from public, anon;
revoke all on function public.approve_journal_entry(uuid) from public, anon;
revoke all on function public.post_journal_entry(uuid) from public, anon;
revoke all on function public.reverse_journal_entry(uuid, date, text) from public, anon;
revoke all on function public.get_trial_balance(uuid, date, date, uuid, uuid) from public, anon;
revoke all on function public.get_general_ledger(uuid, uuid, date, date, uuid, uuid) from public, anon;
revoke all on function public.get_cost_center_analysis(uuid, date, date, uuid) from public, anon;

grant execute on function public.create_fiscal_year_with_periods(uuid, text, text, date, date) to authenticated;
grant execute on function public.close_fiscal_period(uuid) to authenticated;
grant execute on function public.reopen_fiscal_period(uuid, text) to authenticated;
grant execute on function public.lock_fiscal_period(uuid) to authenticated;
grant execute on function public.approve_journal_entry(uuid) to authenticated;
grant execute on function public.post_journal_entry(uuid) to authenticated;
grant execute on function public.reverse_journal_entry(uuid, date, text) to authenticated;
grant execute on function public.get_trial_balance(uuid, date, date, uuid, uuid) to authenticated;
grant execute on function public.get_general_ledger(uuid, uuid, date, date, uuid, uuid) to authenticated;
grant execute on function public.get_cost_center_analysis(uuid, date, date, uuid) to authenticated;
