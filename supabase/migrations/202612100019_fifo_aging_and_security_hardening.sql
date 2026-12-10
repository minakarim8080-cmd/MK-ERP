-- ============================================================================
-- MK ERP — Phase 5 & Security Hardening Update
-- Migration 0019: International-Standard FIFO AR/AP Aging + search_path Hardening
-- ============================================================================

-- 1. Harden remaining trigger functions with explicit search_path = public
alter function public.set_updated_at() set search_path = public;
alter function public.compute_journal_line_base_amounts() set search_path = public;
alter function public.guard_fiscal_year_overlap() set search_path = public;
alter function public.guard_fiscal_period_bounds() set search_path = public;
alter function public.compute_treasury_voucher_base_amount() set search_path = public;
alter function public.compute_invoice_line_totals() set search_path = public;

-- 2. Upgrade get_party_aging() to International-Standard FIFO Settlement Allocation
--    Receipts / Payments / Credit Notes / Reversal settlements reduce the OLDEST
--    open receivables/payables first (FIFO), preventing negative bucket distortion
--    when settlements occur after an invoice's due date.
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
declare
  v_as_of date := coalesce(p_as_of_date, current_date);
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
    with charges as (
      select
        ple.customer_id as pid,
        ple.debit::numeric(18, 4) as amt,
        (v_as_of - ple.due_date) as days_overdue,
        sum(ple.debit::numeric(18, 4)) over (
          partition by ple.customer_id
          order by ple.due_date asc, ple.entry_date asc, ple.created_at asc, ple.id asc
        ) as cum_end
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id
        and ple.party_type = 'customer'
        and ple.entry_date <= v_as_of
        and ple.debit > 0
        and (p_branch_id is null or ple.branch_id = p_branch_id)
    ),
    charge_bounds as (
      select
        ch.pid,
        ch.days_overdue,
        (ch.cum_end - ch.amt)::numeric(18, 4) as cum_start,
        ch.cum_end
      from charges ch
    ),
    settlements as (
      select
        ple.customer_id as pid,
        coalesce(sum(ple.credit), 0)::numeric(18, 4) as total_settled
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id
        and ple.party_type = 'customer'
        and ple.entry_date <= v_as_of
        and ple.credit > 0
        and (p_branch_id is null or ple.branch_id = p_branch_id)
      group by ple.customer_id
    ),
    charge_totals as (
      select
        cb.pid,
        coalesce(max(cb.cum_end), 0)::numeric(18, 4) as total_charges
      from charge_bounds cb
      group by cb.pid
    ),
    open_charges as (
      select
        cb.pid,
        cb.days_overdue,
        greatest(
          0::numeric(18, 4),
          cb.cum_end - greatest(cb.cum_start, coalesce(s.total_settled, 0))
        )::numeric(18, 4) as rem
      from charge_bounds cb
      left join settlements s on s.pid = cb.pid
    ),
    bucketed as (
      select
        c.id,
        c.code,
        c.name_ar,
        c.name_en,
        c.credit_limit,
        (
          coalesce(sum(case when oc.days_overdue <= 0 then oc.rem else 0 end), 0)
          - greatest(0::numeric(18, 4), coalesce(max(s.total_settled), 0) - coalesce(max(ct.total_charges), 0))
        )::numeric(18, 4) as b_current,
        coalesce(sum(case when oc.days_overdue between 1 and 30 then oc.rem else 0 end), 0)::numeric(18, 4) as b_1_30,
        coalesce(sum(case when oc.days_overdue between 31 and 60 then oc.rem else 0 end), 0)::numeric(18, 4) as b_31_60,
        coalesce(sum(case when oc.days_overdue between 61 and 90 then oc.rem else 0 end), 0)::numeric(18, 4) as b_61_90,
        coalesce(sum(case when oc.days_overdue > 90 then oc.rem else 0 end), 0)::numeric(18, 4) as b_over_90
      from public.customers c
      left join open_charges oc on oc.pid = c.id
      left join settlements s on s.pid = c.id
      left join charge_totals ct on ct.pid = c.id
      where c.tenant_id = p_tenant_id
      group by c.id, c.code, c.name_ar, c.name_en, c.credit_limit
    )
    select
      b.id,
      b.code,
      b.name_ar,
      b.name_en,
      b.credit_limit,
      b.b_current,
      b.b_1_30,
      b.b_31_60,
      b.b_61_90,
      b.b_over_90,
      (b.b_current + b.b_1_30 + b.b_31_60 + b.b_61_90 + b.b_over_90)::numeric(18, 4)
    from bucketed b
    order by b.code asc;
  else
    return query
    with charges as (
      select
        ple.supplier_id as pid,
        ple.credit::numeric(18, 4) as amt,
        (v_as_of - ple.due_date) as days_overdue,
        sum(ple.credit::numeric(18, 4)) over (
          partition by ple.supplier_id
          order by ple.due_date asc, ple.entry_date asc, ple.created_at asc, ple.id asc
        ) as cum_end
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id
        and ple.party_type = 'supplier'
        and ple.entry_date <= v_as_of
        and ple.credit > 0
        and (p_branch_id is null or ple.branch_id = p_branch_id)
    ),
    charge_bounds as (
      select
        ch.pid,
        ch.days_overdue,
        (ch.cum_end - ch.amt)::numeric(18, 4) as cum_start,
        ch.cum_end
      from charges ch
    ),
    settlements as (
      select
        ple.supplier_id as pid,
        coalesce(sum(ple.debit), 0)::numeric(18, 4) as total_settled
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id
        and ple.party_type = 'supplier'
        and ple.entry_date <= v_as_of
        and ple.debit > 0
        and (p_branch_id is null or ple.branch_id = p_branch_id)
      group by ple.supplier_id
    ),
    charge_totals as (
      select
        cb.pid,
        coalesce(max(cb.cum_end), 0)::numeric(18, 4) as total_charges
      from charge_bounds cb
      group by cb.pid
    ),
    open_charges as (
      select
        cb.pid,
        cb.days_overdue,
        greatest(
          0::numeric(18, 4),
          cb.cum_end - greatest(cb.cum_start, coalesce(s.total_settled, 0))
        )::numeric(18, 4) as rem
      from charge_bounds cb
      left join settlements s on s.pid = cb.pid
    ),
    bucketed as (
      select
        sp.id,
        sp.code,
        sp.name_ar,
        sp.name_en,
        0::numeric(18, 4) as credit_limit,
        (
          coalesce(sum(case when oc.days_overdue <= 0 then oc.rem else 0 end), 0)
          - greatest(0::numeric(18, 4), coalesce(max(s.total_settled), 0) - coalesce(max(ct.total_charges), 0))
        )::numeric(18, 4) as b_current,
        coalesce(sum(case when oc.days_overdue between 1 and 30 then oc.rem else 0 end), 0)::numeric(18, 4) as b_1_30,
        coalesce(sum(case when oc.days_overdue between 31 and 60 then oc.rem else 0 end), 0)::numeric(18, 4) as b_31_60,
        coalesce(sum(case when oc.days_overdue between 61 and 90 then oc.rem else 0 end), 0)::numeric(18, 4) as b_61_90,
        coalesce(sum(case when oc.days_overdue > 90 then oc.rem else 0 end), 0)::numeric(18, 4) as b_over_90
      from public.suppliers sp
      left join open_charges oc on oc.pid = sp.id
      left join settlements s on s.pid = sp.id
      left join charge_totals ct on ct.pid = sp.id
      where sp.tenant_id = p_tenant_id
      group by sp.id, sp.code, sp.name_ar, sp.name_en
    )
    select
      b.id,
      b.code,
      b.name_ar,
      b.name_en,
      b.credit_limit,
      b.b_current,
      b.b_1_30,
      b.b_31_60,
      b.b_61_90,
      b.b_over_90,
      (b.b_current + b.b_1_30 + b.b_31_60 + b.b_61_90 + b.b_over_90)::numeric(18, 4)
    from bucketed b
    order by b.code asc;
  end if;
end;
$$;

revoke all on function public.get_party_aging(uuid, text, date, uuid) from public, anon;
grant execute on function public.get_party_aging(uuid, text, date, uuid) to authenticated;
