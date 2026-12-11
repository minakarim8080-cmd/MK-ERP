-- ============================================================================
-- MK ERP — Phase 4 (Step 3A): POS Authorized Refunds & Shift Cash Reconciliation
-- ============================================================================

do $$
declare
  v_cname text;
begin
  select c.conname into v_cname
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'pos_orders'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%status%'
    and pg_get_constraintdef(c.oid) ilike '%voided%'
  limit 1;

  if v_cname is not null then
    execute format('alter table public.pos_orders drop constraint %I', v_cname);
  end if;
end $$;

alter table public.pos_orders
  add constraint pos_orders_status_check
  check (status in ('completed', 'voided', 'refunded'));

alter table public.pos_orders
  add column if not exists order_type text not null default 'sale'
    check (order_type in ('sale', 'refund')),
  add column if not exists original_order_id uuid references public.pos_orders(id),
  add column if not exists refund_reason text,
  add column if not exists refunded_by uuid references auth.users(id),
  add column if not exists refunded_at timestamptz;

create or replace function public.refund_pos_order(
  p_order_id uuid,
  p_active_shift_id uuid,
  p_refund_date date,
  p_reason text
)
returns table (
  out_refund_order_id uuid,
  out_refund_number text,
  out_journal_entry_id uuid,
  out_refunded_total numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_orig record;
  v_shift record;
  v_term record;
  v_cash_ta record;
  v_bank_ta record;
  v_cust record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_jseq bigint;
  v_ref_id uuid := gen_random_uuid();
  v_ref_num text;
  v_je_id uuid;
  v_je_num text;
  v_line record;
  v_je_line_no integer := 1;
  v_total_je_debit numeric(18, 4);
  v_now timestamptz := now();
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required to refund a POS order.' using errcode = '22023';
  end if;

  select * into v_orig from public.pos_orders where id = p_order_id for update;
  if v_orig is null then
    raise exception 'POS order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_orig.tenant_id, 'pos.void') then
    raise exception 'Unauthorized: pos.void permission is required for POS refunds.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_orig.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_orig.order_type <> 'sale' or v_orig.status <> 'completed' then
    raise exception 'Only completed POS sale orders can be refunded (current: %, type: %).',
      v_orig.status, v_orig.order_type using errcode = '22023';
  end if;

  select * into v_shift from public.pos_shifts
  where id = p_active_shift_id and tenant_id = v_orig.tenant_id and status = 'open'
  for update;
  if v_shift is null then
    raise exception 'An open active POS shift is required to process a refund.' using errcode = '22023';
  end if;

  select * into v_term from public.pos_terminals where id = v_shift.terminal_id and tenant_id = v_orig.tenant_id;
  select * into v_cash_ta from public.treasury_accounts where id = v_term.cash_treasury_account_id and tenant_id = v_orig.tenant_id;
  if v_orig.card_paid > 0 then
    select * into v_bank_ta from public.treasury_accounts where id = v_term.bank_treasury_account_id and tenant_id = v_orig.tenant_id;
  end if;
  if v_orig.credit_amount > 0 and v_orig.customer_id is not null then
    select * into v_cust from public.customers where id = v_orig.customer_id and tenant_id = v_orig.tenant_id;
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_orig.tenant_id and p_refund_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Refund date (%) is not within an open fiscal period.', p_refund_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_orig.tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_orig.tenant_id, v_fy.id, 'POSR', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_ref_num := format('POSR-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_orig.tenant_id, v_fy.id, 'JE', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  for v_line in
    select l.*, i.item_type
    from public.pos_order_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.pos_order_id = v_orig.id and l.tenant_id = v_orig.tenant_id
    order by l.line_number
  loop
    if v_line.item_type = 'stocked' then
      perform * from public._apply_stock_movement(
        v_orig.tenant_id, v_orig.warehouse_id, v_line.item_id, p_refund_date,
        'sales_return', v_line.qty, v_line.cogs_unit_cost, 'pos', v_ref_id, null, v_ref_num,
        trim(p_reason), v_actor
      );
    end if;
  end loop;

  v_total_je_debit := round(v_orig.grand_total + v_orig.total_cogs, 4);

  perform set_config('mk_erp.posting_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_orig.tenant_id, v_period.id, v_je_num, p_refund_date,
    format('مرتجع نقطة بيع %s (أصل %s)', v_ref_num, v_orig.order_number), v_ref_num,
    'pos', 'posted', v_total_je_debit, v_total_je_debit,
    v_actor, v_actor, v_now, v_actor, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
  )
  values (
    v_orig.tenant_id, v_je_id, v_je_line_no, v_term.sales_gl_account_id, v_term.branch_id,
    format('مرتجع إيراد %s', v_ref_num), v_orig.subtotal, 0
  );
  v_je_line_no := v_je_line_no + 1;

  if v_orig.tax_total > 0 and v_term.tax_gl_account_id is not null then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values (
      v_orig.tenant_id, v_je_id, v_je_line_no, v_term.tax_gl_account_id, v_term.branch_id,
      format('عكس ضريبة %s', v_ref_num), v_orig.tax_total, 0
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  if v_orig.cash_paid > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values (
      v_orig.tenant_id, v_je_id, v_je_line_no, v_cash_ta.gl_account_id, v_term.branch_id,
      format('رد نقدي %s', v_ref_num), 0, v_orig.cash_paid
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  if v_orig.card_paid > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values (
      v_orig.tenant_id, v_je_id, v_je_line_no, v_bank_ta.gl_account_id, v_term.branch_id,
      format('رد شبكة/بطاقة %s', v_ref_num), 0, v_orig.card_paid
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  if v_orig.credit_amount > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values (
      v_orig.tenant_id, v_je_id, v_je_line_no, v_cust.receivable_gl_account_id, v_term.branch_id,
      format('رد ذمم عميل %s', v_ref_num), 0, v_orig.credit_amount
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  if v_orig.total_cogs > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_orig.tenant_id, v_je_id, v_je_line_no, v_term.inventory_gl_account_id, v_term.branch_id, format('استرداد مخزون %s', v_ref_num), v_orig.total_cogs, 0),
      (v_orig.tenant_id, v_je_id, v_je_line_no + 1, v_term.cogs_gl_account_id, v_term.branch_id, format('عكس تكلفة %s', v_ref_num), 0, v_orig.total_cogs);
  end if;

  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.pos_orders (
    id, tenant_id, shift_id, terminal_id, branch_id, warehouse_id, customer_id,
    order_number, order_date, payment_method, cash_paid, card_paid, credit_amount,
    subtotal, discount_total, tax_total, grand_total, total_cogs, status,
    order_type, original_order_id, refund_reason, refunded_by, refunded_at,
    journal_entry_id, notes, created_by
  )
  values (
    v_ref_id, v_orig.tenant_id, p_active_shift_id, v_term.id, v_term.branch_id, v_orig.warehouse_id, v_orig.customer_id,
    v_ref_num, p_refund_date, v_orig.payment_method, v_orig.cash_paid, v_orig.card_paid, v_orig.credit_amount,
    v_orig.subtotal, v_orig.discount_total, v_orig.tax_total, v_orig.grand_total, v_orig.total_cogs, 'completed',
    'refund', v_orig.id, trim(p_reason), v_actor, v_now,
    v_je_id, trim(p_reason), v_actor
  );

  insert into public.pos_order_lines (
    tenant_id, pos_order_id, line_number, item_id, qty, unit_price, discount_amount,
    tax_rate, line_subtotal, line_tax, line_total, cogs_unit_cost, cogs_total
  )
  select
    tenant_id, v_ref_id, line_number, item_id, qty, unit_price, discount_amount,
    tax_rate, line_subtotal, line_tax, line_total, cogs_unit_cost, cogs_total
  from public.pos_order_lines
  where pos_order_id = v_orig.id and tenant_id = v_orig.tenant_id;

  update public.pos_orders
  set status = 'refunded',
      refund_reason = trim(p_reason),
      refunded_by = v_actor,
      refunded_at = v_now
  where id = v_orig.id;

  if v_orig.credit_amount > 0 and v_orig.customer_id is not null then
    insert into public.party_ledger_entries (
      tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_orig.tenant_id, 'customer', v_orig.customer_id, v_term.branch_id,
      p_refund_date, p_refund_date, 'sales_return', v_ref_id, v_je_id, v_ref_num,
      format('مرتجع نقطة بيع %s (أصل %s)', v_ref_num, v_orig.order_number), 0, v_orig.credit_amount
    );
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_orig.tenant_id, v_term.branch_id, v_actor, 'tenant', 'pos.order_refunded', 'pos_order', v_ref_id,
    jsonb_build_object(
      'original_order_id', v_orig.id, 'original_order_number', v_orig.order_number,
      'refund_number', v_ref_num, 'refunded_total', v_orig.grand_total, 'reason', trim(p_reason)
    )
  );

  return query select v_ref_id, v_ref_num, v_je_id, v_orig.grand_total;
end;
$$;

revoke all on function public.refund_pos_order(uuid, uuid, date, text) from public, anon;
grant execute on function public.refund_pos_order(uuid, uuid, date, text) to authenticated, service_role;

create or replace function public.close_pos_shift(
  p_shift_id uuid,
  p_counted_cash numeric,
  p_notes text default null
)
returns table (
  shift_id uuid,
  expected_cash numeric,
  counted_cash numeric,
  cash_variance numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_shift record;
  v_sales_cash numeric(18, 4) := 0;
  v_expected numeric(18, 4);
  v_variance numeric(18, 4);
begin
  select * into v_shift from public.pos_shifts where id = p_shift_id for update;
  if v_shift is null then
    raise exception 'POS shift not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not (
    public.has_tenant_permission(v_shift.tenant_id, 'pos.shifts.manage')
    or (v_shift.cashier_user_id = v_actor_id and public.has_tenant_permission(v_shift.tenant_id, 'pos.checkout'))
  ) then
    raise exception 'Unauthorized to close this POS shift.' using errcode = '42501';
  end if;

  if v_shift.status <> 'open' then
    raise exception 'POS shift is already closed.' using errcode = '22023';
  end if;

  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'Counted cash cannot be negative.' using errcode = '22023';
  end if;

  select coalesce(sum(
    case
      when o.order_type = 'sale' and o.status in ('completed', 'refunded') then o.cash_paid
      when o.order_type = 'refund' and o.status = 'completed' then -o.cash_paid
      else 0
    end
  ), 0)::numeric(18, 4)
  into v_sales_cash
  from public.pos_orders o
  where o.shift_id = v_shift.id and o.tenant_id = v_shift.tenant_id;

  v_expected := round(v_shift.opening_cash + v_sales_cash, 4);
  v_variance := round(p_counted_cash - v_expected, 4);

  update public.pos_shifts
  set status = 'closed',
      expected_cash = v_expected,
      counted_cash = round(p_counted_cash, 4),
      cash_variance = v_variance,
      closed_at = now(),
      closing_notes = p_notes
  where id = v_shift.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_shift.tenant_id, v_shift.branch_id, v_actor_id, 'tenant', 'pos.shift_closed', 'pos_shift', v_shift.id,
    jsonb_build_object('shift_number', v_shift.shift_number, 'expected_cash', v_expected, 'counted_cash', p_counted_cash, 'cash_variance', v_variance)
  );

  return query select v_shift.id, v_expected, round(p_counted_cash, 4), v_variance;
end;
$$;

revoke all on function public.close_pos_shift(uuid, numeric, text) from public, anon;
grant execute on function public.close_pos_shift(uuid, numeric, text) to authenticated, service_role;
