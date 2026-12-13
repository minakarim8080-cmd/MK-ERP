-- ============================================================================
-- MK ERP — Enterprise Wave 5: Atomic RPCs
-- Migration 0066: Direct Invoice Payment Settlement, Year-End Closing Engine,
--                 Projects & Billable Timesheet Invoicing, and Helpdesk SLA
-- ============================================================================

-- 1. Update get_income_statement to exclude 'year_end_closing' journals so
--    closed fiscal years retain accurate historical P&L reporting.
drop function if exists public.get_income_statement(uuid, date, date, uuid);
create or replace function public.get_income_statement(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns table (
  account_id uuid,
  account_code text,
  account_name_ar text,
  account_name_en text,
  account_type_code text,
  net_amount numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null
     or not public.is_tenant_member(p_tenant_id)
     or not public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
  then
    raise exception 'Unauthorized: accounting.reports.read permission required.'
      using errcode = '42501';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  return query
  select
    a.id as account_id,
    a.account_code,
    a.account_name_ar,
    a.account_name_en,
    a.account_type_code,
    round(
      case
        when a.account_type_code = 'revenue' then coalesce(sum(jel.base_credit - jel.base_debit), 0)
        else coalesce(sum(jel.base_debit - jel.base_credit), 0)
      end,
      2
    ) as net_amount
  from public.journal_entry_lines jel
  join public.journal_entries je
    on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
  join public.accounts a
    on a.id = jel.account_id and a.tenant_id = jel.tenant_id
  where jel.tenant_id = p_tenant_id
    and je.status = 'posted'
    and je.source_module <> 'year_end_closing'
    and a.account_type_code in ('revenue', 'expense')
    and (p_from_date is null or je.entry_date >= p_from_date)
    and (p_to_date is null or je.entry_date <= p_to_date)
    and (p_branch_id is null or jel.branch_id = p_branch_id)
  group by a.id, a.account_code, a.account_name_ar, a.account_name_en, a.account_type_code
  having round(
    case
      when a.account_type_code = 'revenue' then coalesce(sum(jel.base_credit - jel.base_debit), 0)
      else coalesce(sum(jel.base_debit - jel.base_credit), 0)
    end,
    4
  ) <> 0
  order by a.account_code asc;
end;
$$;

revoke all on function public.get_income_statement(uuid, date, date, uuid) from public, anon;
grant execute on function public.get_income_statement(uuid, date, date, uuid) to authenticated, service_role;

-- 2. Direct Partial/Full Invoice Payment Settlement (Odoo/Zoho Register Payment)
create or replace function public.register_invoice_payment_settlement(
  p_tenant_id uuid,
  p_invoice_kind text,
  p_invoice_id uuid,
  p_treasury_account_id uuid,
  p_payment_date date default current_date,
  p_amount numeric default null,
  p_reference_number text default null,
  p_notes text default null
)
returns table (
  out_voucher_id uuid,
  out_journal_entry_id uuid,
  out_paid_amount numeric,
  out_balance_due numeric,
  out_payment_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_ta public.treasury_accounts%rowtype;
  v_sinv public.sales_invoices%rowtype;
  v_pinv public.purchase_invoices%rowtype;
  v_remaining numeric(18, 4);
  v_amt numeric(18, 4);
  v_new_paid numeric(18, 4);
  v_new_status text;
  v_new_balance numeric(18, 4);
  v_voucher_id uuid;
  v_je_id uuid;
  v_inv_curr text;
  v_inv_exch numeric(18, 6);
  v_branch_id uuid;
  v_inv_num text;
  v_party_name text;
begin
  if v_actor is null
     or not public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.create')
     or not public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.post')
  then
    raise exception 'Unauthorized: treasury.vouchers.create and treasury.vouchers.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_invoice_kind not in ('sales', 'purchase') then
    raise exception 'Invalid invoice_kind (%). Must be sales or purchase.', p_invoice_kind
      using errcode = '22023';
  end if;

  select * into v_ta
  from public.treasury_accounts ta
  where ta.id = p_treasury_account_id and ta.tenant_id = p_tenant_id and ta.is_active = true;

  if not found then
    raise exception 'Active treasury cashbox or bank account not found.' using errcode = 'P0002';
  end if;

  if v_ta.branch_id is not null and not public.can_access_branch(p_tenant_id, v_ta.branch_id) then
    raise exception 'Unauthorized branch scope on treasury account.' using errcode = '42501';
  end if;

  if p_invoice_kind = 'sales' then
    select * into v_sinv
    from public.sales_invoices
    where id = p_invoice_id and tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Sales invoice not found.' using errcode = 'P0002';
    end if;

    if v_sinv.status <> 'posted' or v_sinv.document_type <> 'invoice' then
      raise exception 'Only posted sales invoices can be settled with payments.' using errcode = '22023';
    end if;

    if v_sinv.branch_id is not null and not public.can_access_branch(p_tenant_id, v_sinv.branch_id) then
      raise exception 'Unauthorized branch scope on sales invoice.' using errcode = '42501';
    end if;

    v_remaining := round(v_sinv.grand_total - v_sinv.paid_amount, 4);
    v_amt := round(coalesce(p_amount, v_remaining), 4);

    if v_amt <= 0 then
      raise exception 'Payment amount must be greater than zero.' using errcode = '22023';
    end if;

    if round(v_amt, 2) > round(v_remaining, 2) then
      raise exception 'Payment amount (%) exceeds remaining balance due (%).', v_amt, v_remaining
        using errcode = '22023';
    end if;

    select name_ar into v_party_name from public.customers where id = v_sinv.customer_id;
    v_inv_num := coalesce(v_sinv.invoice_number, v_sinv.id::text);
    v_branch_id := coalesce(v_sinv.branch_id, v_ta.branch_id);
    v_inv_curr := coalesce(v_sinv.currency_code, 'EGP');
    v_inv_exch := coalesce(v_sinv.exchange_rate, 1);

    insert into public.treasury_vouchers (
      tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
      customer_id, branch_id, party_name, reference_number, description,
      currency_code, exchange_rate, amount, status, created_by
    )
    values (
      p_tenant_id, 'receipt', p_payment_date, p_treasury_account_id, v_sinv.receivable_gl_account_id,
      v_sinv.customer_id, v_branch_id, v_party_name,
      coalesce(nullif(trim(coalesce(p_reference_number, '')), ''), v_inv_num),
      coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('تحصيل فاتورة مبيعات %s', v_inv_num)),
      v_inv_curr, v_inv_exch, v_amt, 'draft', v_actor
    )
    returning id into v_voucher_id;

    perform * from public.post_treasury_voucher(v_voucher_id);
    select tv.journal_entry_id into v_je_id from public.treasury_vouchers tv where tv.id = v_voucher_id;

    insert into public.invoice_payment_allocations (
      tenant_id, invoice_kind, sales_invoice_id, purchase_invoice_id,
      treasury_voucher_id, allocated_amount, allocation_date, notes, created_by
    )
    values (
      p_tenant_id, 'sales', v_sinv.id, null,
      v_voucher_id, v_amt, p_payment_date, nullif(trim(coalesce(p_notes, '')), ''), v_actor
    );

    v_new_paid := round(v_sinv.paid_amount + v_amt, 4);
    v_new_balance := greatest(0, round(v_sinv.grand_total - v_new_paid, 4));
    v_new_status := case
      when round(v_new_balance, 2) <= 0 then 'paid'
      when v_new_paid > 0 then 'partial'
      else 'unpaid'
    end;

    perform set_config('mk_erp.payment_settlement_sync', 'on', true);
    begin
      update public.sales_invoices
      set paid_amount = v_new_paid, payment_status = v_new_status, updated_at = now()
      where id = v_sinv.id;
    exception when others then
      perform set_config('mk_erp.payment_settlement_sync', 'off', true);
      raise;
    end;
    perform set_config('mk_erp.payment_settlement_sync', 'off', true);

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, v_branch_id, v_actor, 'tenant', 'sales.invoice_payment_registered',
      'sales_invoice', v_sinv.id,
      jsonb_build_object('invoice_number', v_inv_num, 'voucher_id', v_voucher_id, 'amount', v_amt, 'payment_status', v_new_status)
    );
  else
    select * into v_pinv
    from public.purchase_invoices
    where id = p_invoice_id and tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Purchase invoice not found.' using errcode = 'P0002';
    end if;

    if v_pinv.status <> 'posted' or v_pinv.document_type <> 'invoice' then
      raise exception 'Only posted purchase invoices can be settled with payments.' using errcode = '22023';
    end if;

    if v_pinv.branch_id is not null and not public.can_access_branch(p_tenant_id, v_pinv.branch_id) then
      raise exception 'Unauthorized branch scope on purchase invoice.' using errcode = '42501';
    end if;

    v_remaining := round(v_pinv.grand_total - v_pinv.paid_amount, 4);
    v_amt := round(coalesce(p_amount, v_remaining), 4);

    if v_amt <= 0 then
      raise exception 'Payment amount must be greater than zero.' using errcode = '22023';
    end if;

    if round(v_amt, 2) > round(v_remaining, 2) then
      raise exception 'Payment amount (%) exceeds remaining balance due (%).', v_amt, v_remaining
        using errcode = '22023';
    end if;

    select name_ar into v_party_name from public.suppliers where id = v_pinv.supplier_id;
    v_inv_num := coalesce(v_pinv.invoice_number, v_pinv.id::text);
    v_branch_id := coalesce(v_pinv.branch_id, v_ta.branch_id);
    v_inv_curr := coalesce(v_pinv.currency_code, 'EGP');
    v_inv_exch := coalesce(v_pinv.exchange_rate, 1);

    insert into public.treasury_vouchers (
      tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
      supplier_id, branch_id, party_name, reference_number, description,
      currency_code, exchange_rate, amount, status, created_by
    )
    values (
      p_tenant_id, 'payment', p_payment_date, p_treasury_account_id, v_pinv.payable_gl_account_id,
      v_pinv.supplier_id, v_branch_id, v_party_name,
      coalesce(nullif(trim(coalesce(p_reference_number, '')), ''), v_inv_num),
      coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('سداد فاتورة مشتريات %s', v_inv_num)),
      v_inv_curr, v_inv_exch, v_amt, 'draft', v_actor
    )
    returning id into v_voucher_id;

    perform * from public.post_treasury_voucher(v_voucher_id);
    select tv.journal_entry_id into v_je_id from public.treasury_vouchers tv where tv.id = v_voucher_id;

    insert into public.invoice_payment_allocations (
      tenant_id, invoice_kind, sales_invoice_id, purchase_invoice_id,
      treasury_voucher_id, allocated_amount, allocation_date, notes, created_by
    )
    values (
      p_tenant_id, 'purchase', null, v_pinv.id,
      v_voucher_id, v_amt, p_payment_date, nullif(trim(coalesce(p_notes, '')), ''), v_actor
    );

    v_new_paid := round(v_pinv.paid_amount + v_amt, 4);
    v_new_balance := greatest(0, round(v_pinv.grand_total - v_new_paid, 4));
    v_new_status := case
      when round(v_new_balance, 2) <= 0 then 'paid'
      when v_new_paid > 0 then 'partial'
      else 'unpaid'
    end;

    perform set_config('mk_erp.payment_settlement_sync', 'on', true);
    begin
      update public.purchase_invoices
      set paid_amount = v_new_paid, payment_status = v_new_status, updated_at = now()
      where id = v_pinv.id;
    exception when others then
      perform set_config('mk_erp.payment_settlement_sync', 'off', true);
      raise;
    end;
    perform set_config('mk_erp.payment_settlement_sync', 'off', true);

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, v_branch_id, v_actor, 'tenant', 'purchases.invoice_payment_registered',
      'purchase_invoice', v_pinv.id,
      jsonb_build_object('invoice_number', v_inv_num, 'voucher_id', v_voucher_id, 'amount', v_amt, 'payment_status', v_new_status)
    );
  end if;

  return query select v_voucher_id, v_je_id, v_new_paid, v_new_balance, v_new_status;
end;
$$;

revoke all on function public.register_invoice_payment_settlement(uuid, text, uuid, uuid, date, numeric, text, text) from public, anon;
grant execute on function public.register_invoice_payment_settlement(uuid, text, uuid, uuid, date, numeric, text, text) to authenticated, service_role;

-- 3. Year-End Closing Engine to Retained Earnings (IFRS / IAS 1)
create or replace function public.close_fiscal_year_to_retained_earnings(
  p_fiscal_year_id uuid,
  p_retained_earnings_account_id uuid,
  p_notes text default null
)
returns table (
  out_fiscal_year_id uuid,
  out_closing_journal_entry_id uuid,
  out_net_income numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_fy public.fiscal_years%rowtype;
  v_base_curr text := 'EGP';
  v_draft_count integer := 0;
  v_last_period public.fiscal_periods%rowtype;
  v_je_id uuid;
  v_line_no integer := 0;
  v_row record;
  v_net numeric(18, 4);
  v_total_net_income numeric(18, 4) := 0;
begin
  select * into v_fy from public.fiscal_years where id = p_fiscal_year_id for update;
  if not found then
    raise exception 'Fiscal year not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_fy.tenant_id, 'accounting.fiscal.manage')
     or not public.has_tenant_permission(v_fy.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: accounting.fiscal.manage and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_fy.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_fy.status <> 'open' or v_fy.closing_journal_entry_id is not null then
    raise exception 'Fiscal year (%) is already closed.', v_fy.code using errcode = '22023';
  end if;

  if p_retained_earnings_account_id is null or not exists (
    select 1 from public.accounts a
    where a.id = p_retained_earnings_account_id
      and a.tenant_id = v_fy.tenant_id
      and a.account_type_code = 'equity'
      and a.is_active = true
      and a.is_postable = true
  ) then
    raise exception 'Retained Earnings account must be an active postable Equity account.'
      using errcode = '22023';
  end if;

  select
    (select count(*) from public.journal_entries where tenant_id = v_fy.tenant_id and status = 'draft' and entry_date between v_fy.start_date and v_fy.end_date)
    + (select count(*) from public.sales_invoices where tenant_id = v_fy.tenant_id and status = 'draft' and invoice_date between v_fy.start_date and v_fy.end_date)
    + (select count(*) from public.purchase_invoices where tenant_id = v_fy.tenant_id and status = 'draft' and invoice_date between v_fy.start_date and v_fy.end_date)
    + (select count(*) from public.treasury_vouchers where tenant_id = v_fy.tenant_id and status = 'draft' and voucher_date between v_fy.start_date and v_fy.end_date)
  into v_draft_count;

  if v_draft_count > 0 then
    raise exception 'Cannot perform year-end close: % unposted draft documents exist inside fiscal year (%).',
      v_draft_count, v_fy.code using errcode = '22023';
  end if;

  select * into v_last_period
  from public.fiscal_periods fp
  where fp.fiscal_year_id = v_fy.id and fp.tenant_id = v_fy.tenant_id
    and v_fy.end_date between fp.start_date and fp.end_date
  order by fp.period_number desc
  limit 1;

  if not found then
    raise exception 'Closing fiscal period for year end date (%) not found.', v_fy.end_date
      using errcode = 'P0002';
  end if;

  if v_last_period.status = 'locked' then
    raise exception 'Final fiscal period (%) is permanently locked; cannot post closing entry.', v_last_period.name_ar
      using errcode = '42501';
  end if;

  if v_last_period.status = 'closed' then
    update public.fiscal_periods set status = 'open' where id = v_last_period.id;
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_fy.tenant_id;

  -- Check if there are non-zero Revenue/Expense balances to close
  select coalesce(round(sum(
    case when a.account_type_code = 'revenue' then (jel.base_credit - jel.base_debit)
         else -(jel.base_debit - jel.base_credit)
    end
  ), 2), 0)
  into v_total_net_income
  from public.journal_entry_lines jel
  join public.journal_entries je on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
  join public.accounts a on a.id = jel.account_id and a.tenant_id = jel.tenant_id
  where jel.tenant_id = v_fy.tenant_id
    and je.status = 'posted'
    and je.source_module <> 'year_end_closing'
    and je.entry_date between v_fy.start_date and v_fy.end_date
    and a.account_type_code in ('revenue', 'expense');

  if exists (
    select 1
    from public.journal_entry_lines jel
    join public.journal_entries je on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
    join public.accounts a on a.id = jel.account_id and a.tenant_id = jel.tenant_id
    where jel.tenant_id = v_fy.tenant_id
      and je.status = 'posted'
      and je.source_module <> 'year_end_closing'
      and je.entry_date between v_fy.start_date and v_fy.end_date
      and a.account_type_code in ('revenue', 'expense')
    group by jel.account_id, jel.branch_id, jel.cost_center_id
    having round(sum(jel.base_credit - jel.base_debit), 2) <> 0
  ) then
    insert into public.journal_entries (
      tenant_id, entry_date, description, reference_number, source_module, created_by
    )
    values (
      v_fy.tenant_id,
      v_fy.end_date,
      coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('قيد الإقفال السنوي للسنة المالية %s وترحيل الأرباح المبقاة', v_fy.code)),
      format('YEC-%s', v_fy.code),
      'year_end_closing',
      v_actor
    )
    returning id into v_je_id;

    v_total_net_income := 0;

    for v_row in
      select
        jel.account_id,
        jel.branch_id,
        jel.cost_center_id,
        a.account_name_ar,
        round(sum(jel.base_credit - jel.base_debit), 2) as net_credit_balance
      from public.journal_entry_lines jel
      join public.journal_entries je on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
      join public.accounts a on a.id = jel.account_id and a.tenant_id = jel.tenant_id
      where jel.tenant_id = v_fy.tenant_id
        and je.status = 'posted'
        and je.source_module <> 'year_end_closing'
        and je.entry_date between v_fy.start_date and v_fy.end_date
        and a.account_type_code in ('revenue', 'expense')
      group by jel.account_id, jel.branch_id, jel.cost_center_id, a.account_code, a.account_name_ar
      having round(sum(jel.base_credit - jel.base_debit), 2) <> 0
      order by a.account_code
    loop
      v_net := v_row.net_credit_balance;
      v_total_net_income := round(v_total_net_income + v_net, 2);
      v_line_no := v_line_no + 1;

      if v_net > 0 then
        -- Revenue/Net Credit -> Debit to zero out
        insert into public.journal_entry_lines (
          tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
          description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
        )
        values (
          v_fy.tenant_id, v_je_id, v_line_no, v_row.account_id, v_row.branch_id, v_row.cost_center_id,
          format('إقفال %s — %s', v_row.account_name_ar, v_fy.code),
          v_base_curr, 1, v_net, 0, v_net, 0
        );
      else
        -- Expense/Net Debit -> Credit to zero out
        insert into public.journal_entry_lines (
          tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
          description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
        )
        values (
          v_fy.tenant_id, v_je_id, v_line_no, v_row.account_id, v_row.branch_id, v_row.cost_center_id,
          format('إقفال %s — %s', v_row.account_name_ar, v_fy.code),
          v_base_curr, 1, 0, abs(v_net), 0, abs(v_net)
        );
      end if;
    end loop;

    if v_total_net_income <> 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_fy.tenant_id, v_je_id, v_line_no, p_retained_earnings_account_id, null, null,
        format('ترحيل صافي %s السنة المالية %s للأرباح المبقاة',
          case when v_total_net_income >= 0 then 'ربح' else 'خسارة' end, v_fy.code),
        v_base_curr, 1,
        case when v_total_net_income < 0 then abs(v_total_net_income) else 0 end,
        case when v_total_net_income > 0 then v_total_net_income else 0 end,
        case when v_total_net_income < 0 then abs(v_total_net_income) else 0 end,
        case when v_total_net_income > 0 then v_total_net_income else 0 end
      );

      perform public.post_journal_entry(v_je_id);
    else
      delete from public.journal_entries where id = v_je_id;
      v_je_id := null;
    end if;
  end if;

  update public.fiscal_periods
  set
    status = 'closed',
    closed_at = coalesce(closed_at, now()),
    closed_by = coalesce(closed_by, v_actor)
  where fiscal_year_id = v_fy.id
    and tenant_id = v_fy.tenant_id
    and status = 'open';

  update public.fiscal_years
  set
    status = 'closed',
    closed_at = now(),
    closed_by = v_actor,
    closing_journal_entry_id = v_je_id,
    retained_earnings_account_id = p_retained_earnings_account_id
  where id = v_fy.id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_fy.tenant_id, v_actor, 'tenant', 'accounting.fiscal_year_closed', 'fiscal_year', v_fy.id,
    jsonb_build_object(
      'code', v_fy.code,
      'closing_journal_entry_id', v_je_id,
      'retained_earnings_account_id', p_retained_earnings_account_id,
      'net_income', v_total_net_income
    )
  );

  return query select v_fy.id, v_je_id, v_total_net_income;
end;
$$;

revoke all on function public.close_fiscal_year_to_retained_earnings(uuid, uuid, text) from public, anon;
grant execute on function public.close_fiscal_year_to_retained_earnings(uuid, uuid, text) to authenticated, service_role;

-- 4. Projects, Tasks & Billable Timesheets RPCs
create or replace function public.upsert_erp_project(
  p_tenant_id uuid,
  p_project_id uuid default null,
  p_branch_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_customer_id uuid default null,
  p_cost_center_id uuid default null,
  p_manager_employee_id uuid default null,
  p_billing_mode text default 'time_and_materials',
  p_budget_amount numeric default 0,
  p_hourly_bill_rate numeric default 0,
  p_start_date date default current_date,
  p_end_date date default null,
  p_status text default 'active',
  p_notes text default null
)
returns public.erp_projects
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_row public.erp_projects%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'projects.manage') then
    raise exception 'Unauthorized: projects.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is null or not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized or missing branch.' using errcode = '42501';
  end if;

  if char_length(v_code) < 2 or char_length(v_name_ar) < 2 then
    raise exception 'Project code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'Project end date cannot precede start date.' using errcode = '22023';
  end if;

  if p_project_id is null then
    insert into public.erp_projects (
      tenant_id, branch_id, customer_id, cost_center_id, manager_employee_id,
      code, name_ar, name_en, billing_mode, budget_amount, hourly_bill_rate,
      start_date, end_date, status, notes, created_by
    )
    values (
      p_tenant_id, p_branch_id, p_customer_id, p_cost_center_id, p_manager_employee_id,
      v_code, v_name_ar, v_name_en, coalesce(p_billing_mode, 'time_and_materials'),
      greatest(0, round(coalesce(p_budget_amount, 0), 4)),
      greatest(0, round(coalesce(p_hourly_bill_rate, 0), 4)),
      p_start_date, p_end_date, coalesce(p_status, 'active'),
      nullif(trim(coalesce(p_notes, '')), ''), v_actor
    )
    returning * into v_row;
  else
    update public.erp_projects
    set
      branch_id = p_branch_id,
      customer_id = p_customer_id,
      cost_center_id = p_cost_center_id,
      manager_employee_id = p_manager_employee_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      billing_mode = coalesce(p_billing_mode, billing_mode),
      budget_amount = greatest(0, round(coalesce(p_budget_amount, budget_amount), 4)),
      hourly_bill_rate = greatest(0, round(coalesce(p_hourly_bill_rate, hourly_bill_rate), 4)),
      start_date = p_start_date,
      end_date = p_end_date,
      status = coalesce(p_status, status),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      updated_at = now()
    where id = p_project_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Project not found.' using errcode = 'P0002';
    end if;
  end if;

  return v_row;
end;
$$;

create or replace function public.upsert_erp_project_task(
  p_tenant_id uuid,
  p_project_id uuid,
  p_task_id uuid default null,
  p_title_ar text default null,
  p_title_en text default null,
  p_assigned_employee_id uuid default null,
  p_stage text default 'todo',
  p_priority text default 'medium',
  p_estimated_hours numeric default 0,
  p_due_date date default null
)
returns public.erp_project_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_title_ar text := trim(coalesce(p_title_ar, ''));
  v_row public.erp_project_tasks%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'projects.manage') then
    raise exception 'Unauthorized: projects.manage permission required.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.erp_projects pr where pr.id = p_project_id and pr.tenant_id = p_tenant_id
  ) then
    raise exception 'Project not found.' using errcode = 'P0002';
  end if;

  if p_task_id is null then
    if char_length(v_title_ar) < 2 then
      raise exception 'Task title is required.' using errcode = '22023';
    end if;

    insert into public.erp_project_tasks (
      tenant_id, project_id, assigned_employee_id, title_ar, title_en,
      stage, priority, estimated_hours, due_date
    )
    values (
      p_tenant_id, p_project_id, p_assigned_employee_id, v_title_ar,
      coalesce(nullif(trim(coalesce(p_title_en, '')), ''), v_title_ar),
      coalesce(p_stage, 'todo'), coalesce(p_priority, 'medium'),
      greatest(0, round(coalesce(p_estimated_hours, 0), 2)), p_due_date
    )
    returning * into v_row;
  else
    update public.erp_project_tasks
    set
      title_ar = case when char_length(v_title_ar) >= 2 then v_title_ar else title_ar end,
      title_en = coalesce(nullif(trim(coalesce(p_title_en, '')), ''), title_en),
      assigned_employee_id = coalesce(p_assigned_employee_id, assigned_employee_id),
      stage = coalesce(p_stage, stage),
      priority = coalesce(p_priority, priority),
      estimated_hours = coalesce(p_estimated_hours, estimated_hours),
      due_date = coalesce(p_due_date, due_date),
      updated_at = now()
    where id = p_task_id and project_id = p_project_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Project task not found.' using errcode = 'P0002';
    end if;
  end if;

  return v_row;
end;
$$;

create or replace function public.log_erp_project_timesheet(
  p_tenant_id uuid,
  p_project_id uuid,
  p_employee_id uuid,
  p_task_id uuid default null,
  p_work_date date default current_date,
  p_hours numeric default 1,
  p_hourly_bill_rate numeric default null,
  p_is_billable boolean default true,
  p_notes text default null
)
returns public.erp_project_timesheets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_proj public.erp_projects%rowtype;
  v_emp public.employees%rowtype;
  v_cost_rate numeric(18, 4);
  v_bill_rate numeric(18, 4);
  v_row public.erp_project_timesheets%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'projects.manage') then
    raise exception 'Unauthorized: projects.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_proj from public.erp_projects where id = p_project_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Project not found.' using errcode = 'P0002';
  end if;

  select * into v_emp from public.employees where id = p_employee_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Employee not found.' using errcode = 'P0002';
  end if;

  if coalesce(p_hours, 0) <= 0 or p_hours > 24 then
    raise exception 'Logged hours must be between 0.01 and 24.' using errcode = '22023';
  end if;

  v_cost_rate := round(coalesce(v_emp.base_salary, 0) / 240.0, 4);
  v_bill_rate := greatest(0, round(coalesce(p_hourly_bill_rate, v_proj.hourly_bill_rate, 0), 4));

  insert into public.erp_project_timesheets (
    tenant_id, project_id, task_id, employee_id, work_date, hours,
    hourly_cost_rate, hourly_bill_rate, is_billable, notes, created_by
  )
  values (
    p_tenant_id, p_project_id, p_task_id, p_employee_id, p_work_date, round(p_hours, 2),
    v_cost_rate, v_bill_rate, coalesce(p_is_billable, true),
    nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.bill_project_timesheets_to_sales_invoice(
  p_project_id uuid,
  p_invoice_date date default current_date,
  p_due_date date default (current_date + 30),
  p_receivable_gl_account_id uuid default null,
  p_sales_gl_account_id uuid default null,
  p_service_item_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_proj public.erp_projects%rowtype;
  v_cust public.customers%rowtype;
  v_base_curr text := 'EGP';
  v_ar_gl uuid;
  v_sales_gl uuid;
  v_item_id uuid := p_service_item_id;
  v_inv_id uuid;
  v_line_no integer := 0;
  v_ts record;
begin
  select * into v_proj from public.erp_projects where id = p_project_id for update;
  if not found then
    raise exception 'Project not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_proj.tenant_id, 'projects.bill')
     or not public.has_tenant_permission(v_proj.tenant_id, 'sales.create')
  then
    raise exception 'Unauthorized: projects.bill and sales.create required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_proj.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_proj.customer_id is null then
    raise exception 'Project must be linked to a customer before billing timesheets.' using errcode = '22023';
  end if;

  select * into v_cust from public.customers where id = v_proj.customer_id and tenant_id = v_proj.tenant_id;
  v_ar_gl := coalesce(p_receivable_gl_account_id, v_cust.receivable_gl_account_id);
  v_sales_gl := p_sales_gl_account_id;

  if v_sales_gl is null then
    select a.id into v_sales_gl
    from public.accounts a
    where a.tenant_id = v_proj.tenant_id
      and a.account_type_code = 'revenue'
      and a.is_active = true
      and a.is_postable = true
    order by a.account_code asc
    limit 1;
  end if;

  if v_ar_gl is null or v_sales_gl is null then
    raise exception 'Receivable and Sales Revenue GL accounts are required.' using errcode = '22023';
  end if;

  if v_item_id is null then
    select i.id into v_item_id
    from public.items i
    where i.tenant_id = v_proj.tenant_id and i.sku = 'SRV-PROJ'
    limit 1;

    if v_item_id is null then
      insert into public.items (
        tenant_id, sku, name_ar, name_en, item_type,
        default_sale_price, default_purchase_cost, default_tax_rate,
        sales_gl_account_id, is_active
      )
      values (
        v_proj.tenant_id, 'SRV-PROJ', 'خدمات استشارية وتنفيذ مشاريع', 'Project Consulting Services', 'service',
        greatest(0, v_proj.hourly_bill_rate), 0, 14.00,
        v_sales_gl, true
      )
      returning id into v_item_id;
    end if;
  end if;

  if not exists (
    select 1 from public.erp_project_timesheets t
    where t.project_id = v_proj.id
      and t.tenant_id = v_proj.tenant_id
      and t.is_billable = true
      and t.billed_sales_invoice_id is null
  ) then
    raise exception 'No unbilled billable timesheets found for project (%).', v_proj.code
      using errcode = '22023';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_proj.tenant_id;

  insert into public.sales_invoices (
    tenant_id, document_type, payment_mode, invoice_date, due_date,
    customer_id, branch_id, warehouse_id,
    receivable_gl_account_id, sales_gl_account_id,
    currency_code, exchange_rate, reference_number, notes, created_by
  )
  values (
    v_proj.tenant_id, 'invoice', 'credit', p_invoice_date, p_due_date,
    v_proj.customer_id, v_proj.branch_id, null,
    v_ar_gl, v_sales_gl,
    v_base_curr, 1, v_proj.code,
    format('فوترة ساعات عمل المشروع %s — %s', v_proj.code, v_proj.name_ar),
    v_actor
  )
  returning id into v_inv_id;

  for v_ts in
    select
      t.*,
      e.full_name_ar as employee_name,
      tk.title_ar as task_title
    from public.erp_project_timesheets t
    join public.employees e on e.id = t.employee_id
    left join public.erp_project_tasks tk on tk.id = t.task_id
    where t.project_id = v_proj.id
      and t.tenant_id = v_proj.tenant_id
      and t.is_billable = true
      and t.billed_sales_invoice_id is null
    order by t.work_date asc, t.created_at asc
    for update of t
  loop
    v_line_no := v_line_no + 1;
    insert into public.sales_invoice_lines (
      tenant_id, sales_invoice_id, line_number, item_id, description,
      qty, unit_price, discount_amount, tax_rate, cost_center_id
    )
    values (
      v_proj.tenant_id, v_inv_id, v_line_no, v_item_id,
      format('%s — %s (%s)%s',
        v_ts.work_date, v_ts.employee_name,
        coalesce(v_ts.task_title, v_proj.name_ar),
        case when v_ts.notes is not null then ' — ' || v_ts.notes else '' end
      ),
      v_ts.hours,
      v_ts.hourly_bill_rate,
      0,
      0,
      v_proj.cost_center_id
    );

    update public.erp_project_timesheets
    set billed_sales_invoice_id = v_inv_id
    where id = v_ts.id;
  end loop;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_proj.tenant_id, v_proj.branch_id, v_actor, 'tenant', 'projects.timesheets_billed',
    'erp_project', v_proj.id,
    jsonb_build_object('project_code', v_proj.code, 'sales_invoice_id', v_inv_id, 'lines_count', v_line_no)
  );

  return v_inv_id;
end;
$$;

-- 5. Support Tickets & SLA RPCs
create or replace function public.create_support_ticket(
  p_tenant_id uuid,
  p_subject text,
  p_description text default null,
  p_category text default 'technical',
  p_priority text default 'medium',
  p_customer_id uuid default null,
  p_project_id uuid default null,
  p_branch_id uuid default null,
  p_assigned_employee_id uuid default null
)
returns public.support_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_subj text := trim(coalesce(p_subject, ''));
  v_prio text := coalesce(p_priority, 'medium');
  v_sla_hours integer;
  v_tkt_num text;
  v_row public.support_tickets%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'support.manage') then
    raise exception 'Unauthorized: support.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_subj) < 3 then
    raise exception 'Support ticket subject is required.' using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  v_sla_hours := case v_prio
    when 'urgent' then 4
    when 'high' then 12
    when 'medium' then 24
    else 48
  end;

  v_tkt_num := format('TKT-%s-%s', to_char(now(), 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 5)));

  insert into public.support_tickets (
    tenant_id, branch_id, customer_id, project_id, assigned_employee_id,
    ticket_number, subject, description, category, priority, status,
    sla_due_at, created_by
  )
  values (
    p_tenant_id, p_branch_id, p_customer_id, p_project_id, p_assigned_employee_id,
    v_tkt_num, v_subj, nullif(trim(coalesce(p_description, '')), ''),
    coalesce(p_category, 'technical'), v_prio, 'open',
    now() + make_interval(hours => v_sla_hours), v_actor
  )
  returning * into v_row;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'support.ticket_created',
    'support_ticket', v_row.id,
    jsonb_build_object('ticket_number', v_row.ticket_number, 'priority', v_prio)
  );

  return v_row;
end;
$$;

create or replace function public.update_support_ticket_status(
  p_ticket_id uuid,
  p_status text,
  p_resolution_notes text default null,
  p_assigned_employee_id uuid default null
)
returns public.support_tickets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tkt public.support_tickets%rowtype;
  v_updated public.support_tickets%rowtype;
begin
  select * into v_tkt from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'Support ticket not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_tkt.tenant_id, 'support.manage') then
    raise exception 'Unauthorized: support.manage permission required.' using errcode = '42501';
  end if;

  if p_status not in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed') then
    raise exception 'Invalid ticket status.' using errcode = '22023';
  end if;

  update public.support_tickets
  set
    status = p_status,
    assigned_employee_id = coalesce(p_assigned_employee_id, assigned_employee_id),
    resolution_notes = coalesce(nullif(trim(coalesce(p_resolution_notes, '')), ''), resolution_notes),
    resolved_at = case when p_status in ('resolved', 'closed') then coalesce(resolved_at, now()) else null end,
    updated_at = now()
  where id = p_ticket_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.upsert_erp_project(uuid, uuid, uuid, text, text, text, uuid, uuid, uuid, text, numeric, numeric, date, date, text, text) from public, anon;
grant execute on function public.upsert_erp_project(uuid, uuid, uuid, text, text, text, uuid, uuid, uuid, text, numeric, numeric, date, date, text, text) to authenticated, service_role;

revoke all on function public.upsert_erp_project_task(uuid, uuid, uuid, text, text, uuid, text, text, numeric, date) from public, anon;
grant execute on function public.upsert_erp_project_task(uuid, uuid, uuid, text, text, uuid, text, text, numeric, date) to authenticated, service_role;

revoke all on function public.log_erp_project_timesheet(uuid, uuid, uuid, uuid, date, numeric, numeric, boolean, text) from public, anon;
grant execute on function public.log_erp_project_timesheet(uuid, uuid, uuid, uuid, date, numeric, numeric, boolean, text) to authenticated, service_role;

revoke all on function public.bill_project_timesheets_to_sales_invoice(uuid, date, date, uuid, uuid, uuid) from public, anon;
grant execute on function public.bill_project_timesheets_to_sales_invoice(uuid, date, date, uuid, uuid, uuid) to authenticated, service_role;

revoke all on function public.create_support_ticket(uuid, text, text, text, text, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.create_support_ticket(uuid, text, text, text, text, uuid, uuid, uuid, uuid) to authenticated, service_role;

revoke all on function public.update_support_ticket_status(uuid, text, text, uuid) from public, anon;
grant execute on function public.update_support_ticket_status(uuid, text, text, uuid) to authenticated, service_role;
