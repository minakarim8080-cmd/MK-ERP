-- ============================================================================
-- MK ERP — Phase 6: Sales & Purchases Atomic Posting & Reversal Engine
-- Migration 0018: Full Integration with IAS 2 Inventory (WAC/COGS), AR/AP & GL
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Atomic Post Purchase Invoice RPC
--    Receives stock (recalculating IAS 2 WAC) + Posts Balanced GL + Updates AP
-- ----------------------------------------------------------------------------
create or replace function public.post_purchase_invoice(p_invoice_id uuid)
returns table (
  invoice_id uuid,
  invoice_number text,
  journal_entry_id uuid,
  journal_entry_number text,
  grand_total numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_inv record;
  v_period record;
  v_fy record;
  v_line record;
  v_line_count integer := 0;
  v_subtotal numeric(18, 4) := 0;
  v_discount_total numeric(18, 4) := 0;
  v_tax_total numeric(18, 4) := 0;
  v_grand_total numeric(18, 4) := 0;
  v_seq bigint;
  v_jseq bigint;
  v_inv_num text;
  v_je_num text;
  v_je_id uuid;
  v_je_line_no integer := 1;
  v_now timestamptz := now();
  v_net_unit_cost numeric(18, 4);
begin
  select * into v_inv
  from public.purchase_invoices
  where id = p_invoice_id
  for update;

  if v_inv is null then
    raise exception 'Purchase invoice not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_inv.tenant_id, 'purchases.post') then
    raise exception 'Unauthorized: purchases.post permission is required.' using errcode = '42501';
  end if;

  if v_inv.status <> 'draft' then
    raise exception 'Duplicate posting prevented: purchase invoice is already %.', v_inv.status
      using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_inv.tenant_id
    and v_inv.invoice_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Purchase invoice date (%) is not in an open fiscal period.', v_inv.invoice_date
      using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_inv.tenant_id;

  -- Sum lines and validate stocked items have a target warehouse
  for v_line in
    select l.*, i.item_type, i.sku
    from public.purchase_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.purchase_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    v_line_count := v_line_count + 1;
    if v_line.item_type = 'stocked' and v_inv.warehouse_id is null then
      raise exception 'A target warehouse is required to receive stocked item (%).', v_line.sku
        using errcode = '22023';
    end if;
    v_subtotal := v_subtotal + v_line.line_subtotal;
    v_discount_total := v_discount_total + v_line.discount_amount;
    v_tax_total := v_tax_total + v_line.line_tax;
    v_grand_total := v_grand_total + v_line.line_total;
  end loop;

  if v_line_count = 0 or v_grand_total <= 0 then
    raise exception 'Purchase invoice must contain at least one positive line.' using errcode = '22023';
  end if;

  if v_tax_total > 0 and v_inv.tax_gl_account_id is null then
    raise exception 'Input VAT GL account is required when tax_total > 0.' using errcode = '22023';
  end if;

  -- Allocate numbers
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'PINV', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_inv_num := format('PINV-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  -- Post Balanced Double-Entry GL Journal:
  -- DR Inventory/Purchases (net subtotal) + DR Input VAT (tax_total) = CR Accounts Payable (grand_total)
  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.invoice_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_inv.tenant_id, v_period.id, v_je_num, v_inv.invoice_date,
    format('فاتورة مشتريات %s', v_inv_num), coalesce(v_inv.supplier_invoice_number, v_inv_num),
    'purchases', 'posted', round(v_grand_total * v_inv.exchange_rate, 4), round(v_grand_total * v_inv.exchange_rate, 4),
    v_inv.created_by, v_actor_id, v_now, v_actor_id, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
    currency_code, exchange_rate, debit, credit
  )
  values (
    v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.inventory_gl_account_id, v_inv.branch_id,
    format('مشتريات مخزنية %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, v_subtotal, 0
  );
  v_je_line_no := v_je_line_no + 1;

  if v_tax_total > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
      currency_code, exchange_rate, debit, credit
    )
    values (
      v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.tax_gl_account_id, v_inv.branch_id,
      format('ضريبة قيمة مضافة مدخلات %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, v_tax_total, 0
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
    currency_code, exchange_rate, debit, credit
  )
  values (
    v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.payable_gl_account_id, v_inv.branch_id,
    format('استحقاق مورد %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, 0, v_grand_total
  );

  -- Receive stocked items into warehouse (IAS 2 WAC recalculation)
  for v_line in
    select l.*, i.item_type
    from public.purchase_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.purchase_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    if v_line.item_type = 'stocked' then
      v_net_unit_cost := round((v_line.line_subtotal * v_inv.exchange_rate) / v_line.qty, 4);
      perform * from public._apply_stock_movement(
        v_inv.tenant_id, v_inv.warehouse_id, v_line.item_id, v_inv.invoice_date,
        'purchase_receipt', v_line.qty, v_net_unit_cost,
        'purchases', v_inv.id, v_je_id, v_inv_num, v_line.description, v_actor_id
      );
    end if;
  end loop;

  -- Record Supplier AP Subledger Entry (for credit purchases)
  if v_inv.payment_mode = 'credit' then
    insert into public.party_ledger_entries (
      tenant_id, party_type, supplier_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_inv.tenant_id, 'supplier', v_inv.supplier_id, v_inv.branch_id,
      v_inv.invoice_date, v_inv.due_date, 'purchase_invoice', v_inv.id,
      v_je_id, v_inv_num, format('فاتورة مشتريات %s', v_inv_num),
      0, round(v_grand_total * v_inv.exchange_rate, 4)
    );
  end if;

  update public.purchase_invoices
  set status = 'posted',
      invoice_number = v_inv_num,
      subtotal = v_subtotal,
      discount_total = v_discount_total,
      tax_total = v_tax_total,
      grand_total = v_grand_total,
      journal_entry_id = v_je_id,
      posted_by = v_actor_id,
      posted_at = v_now
  where id = v_inv.id;

  perform set_config('mk_erp.invoice_internal', 'off', true);
  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_inv.branch_id, v_actor_id, 'tenant',
    'purchases.invoice_posted', 'purchase_invoice', v_inv.id,
    jsonb_build_object('invoice_number', v_inv_num, 'journal_entry_id', v_je_id, 'grand_total', v_grand_total)
  );

  return query select v_inv.id, v_inv_num, v_je_id, v_je_num, v_grand_total;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Atomic Post Sales Invoice RPC (IFRS 15 Revenue + VAT + IAS 2 COGS + AR)
-- ----------------------------------------------------------------------------
create or replace function public.post_sales_invoice(p_invoice_id uuid)
returns table (
  invoice_id uuid,
  invoice_number text,
  journal_entry_id uuid,
  journal_entry_number text,
  grand_total numeric(18, 4),
  total_cogs numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_inv record;
  v_cust record;
  v_period record;
  v_fy record;
  v_line record;
  v_mov record;
  v_line_count integer := 0;
  v_subtotal numeric(18, 4) := 0;
  v_discount_total numeric(18, 4) := 0;
  v_tax_total numeric(18, 4) := 0;
  v_grand_total numeric(18, 4) := 0;
  v_total_cogs numeric(18, 4) := 0;
  v_current_ar numeric(18, 4) := 0;
  v_seq bigint;
  v_jseq bigint;
  v_inv_num text;
  v_je_num text;
  v_je_id uuid;
  v_je_line_no integer := 1;
  v_now timestamptz := now();
  v_base_grand numeric(18, 4);
  v_total_je_debit numeric(18, 4);
begin
  select * into v_inv
  from public.sales_invoices
  where id = p_invoice_id
  for update;

  if v_inv is null then
    raise exception 'Sales invoice not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_inv.tenant_id, 'sales.post') then
    raise exception 'Unauthorized: sales.post permission is required.' using errcode = '42501';
  end if;

  if v_inv.status <> 'draft' then
    raise exception 'Duplicate posting prevented: sales invoice is already %.', v_inv.status
      using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_inv.tenant_id
    and v_inv.invoice_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Sales invoice date (%) is not in an open fiscal period.', v_inv.invoice_date
      using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_inv.tenant_id;
  select * into v_cust from public.customers where id = v_inv.customer_id and tenant_id = v_inv.tenant_id;

  -- Sum totals first and check prerequisites
  for v_line in
    select l.*, i.item_type, i.sku
    from public.sales_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.sales_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    v_line_count := v_line_count + 1;
    if v_line.item_type = 'stocked' and v_inv.warehouse_id is null then
      raise exception 'Warehouse is required to issue stocked item (%).', v_line.sku
        using errcode = '22023';
    end if;
    v_subtotal := v_subtotal + v_line.line_subtotal;
    v_discount_total := v_discount_total + v_line.discount_amount;
    v_tax_total := v_tax_total + v_line.line_tax;
    v_grand_total := v_grand_total + v_line.line_total;
  end loop;

  if v_line_count = 0 or v_grand_total <= 0 then
    raise exception 'Sales invoice must contain at least one positive line.' using errcode = '22023';
  end if;

  if v_tax_total > 0 and v_inv.tax_gl_account_id is null then
    raise exception 'Output VAT GL account is required when tax_total > 0.' using errcode = '22023';
  end if;

  v_base_grand := round(v_grand_total * v_inv.exchange_rate, 4);

  -- Enforce customer credit limit on credit sales
  if v_inv.payment_mode = 'credit' and v_cust.credit_limit > 0 then
    select coalesce(sum(ple.debit - ple.credit), 0) into v_current_ar
    from public.party_ledger_entries ple
    where ple.tenant_id = v_inv.tenant_id
      and ple.party_type = 'customer'
      and ple.customer_id = v_cust.id;

    if (v_current_ar + v_base_grand) > v_cust.credit_limit then
      raise exception 'Customer credit limit exceeded! Limit: %, Current: %, Invoice: %.',
        v_cust.credit_limit, v_current_ar, v_base_grand
        using errcode = '22023';
    end if;
  end if;

  -- Allocate numbers
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'SINV', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_inv_num := format('SINV-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  -- Deduct stock & capture exact IAS 2 Weighted Average Cost per line
  for v_line in
    select l.*, i.item_type
    from public.sales_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.sales_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    if v_line.item_type = 'stocked' then
      select * into v_mov
      from public._apply_stock_movement(
        v_inv.tenant_id, v_inv.warehouse_id, v_line.item_id, v_inv.invoice_date,
        'sales_issue', v_line.qty, null,
        'sales', v_inv.id, null, v_inv_num, v_line.description, v_actor_id
      );

      update public.sales_invoice_lines
      set cogs_unit_cost = v_mov.effective_unit_cost,
          cogs_total = v_mov.effective_total_cost
      where id = v_line.id;

      v_total_cogs := v_total_cogs + v_mov.effective_total_cost;
    end if;
  end loop;

  if v_total_cogs > 0 and (v_inv.cogs_gl_account_id is null or v_inv.inventory_gl_account_id is null) then
    raise exception 'COGS and Inventory GL accounts are required to post stocked sales invoices (IAS 2).'
      using errcode = '22023';
  end if;

  v_total_je_debit := round(v_base_grand + v_total_cogs, 4);

  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.invoice_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_inv.tenant_id, v_period.id, v_je_num, v_inv.invoice_date,
    format('فاتورة مبيعات %s — %s', v_inv_num, v_cust.name_ar), coalesce(v_inv.reference_number, v_inv_num),
    'sales', 'posted', v_total_je_debit, v_total_je_debit,
    v_inv.created_by, v_actor_id, v_now, v_actor_id, v_now
  )
  returning id into v_je_id;

  -- DR AR / Cash
  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
    currency_code, exchange_rate, debit, credit
  )
  values (
    v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.receivable_gl_account_id, v_inv.branch_id,
    format('ذمم مبيعات %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, v_grand_total, 0
  );
  v_je_line_no := v_je_line_no + 1;

  -- CR Sales Revenue (IFRS 15)
  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
    currency_code, exchange_rate, debit, credit
  )
  values (
    v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.sales_gl_account_id, v_inv.branch_id,
    format('إيرادات مبيعات %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, 0, v_subtotal
  );
  v_je_line_no := v_je_line_no + 1;

  -- CR Output VAT Payable (if applicable)
  if v_tax_total > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
      currency_code, exchange_rate, debit, credit
    )
    values (
      v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.tax_gl_account_id, v_inv.branch_id,
      format('ضريبة قيمة مضافة مخرجات %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, 0, v_tax_total
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  -- IAS 2 Perpetual COGS Matching: DR COGS / CR Inventory Asset
  if v_total_cogs > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.cogs_gl_account_id, v_inv.branch_id, format('تكلفة البضاعة المباعة %s', v_inv_num), v_total_cogs, 0),
      (v_inv.tenant_id, v_je_id, v_je_line_no + 1, v_inv.inventory_gl_account_id, v_inv.branch_id, format('صرف مخزون مبيعات %s', v_inv_num), 0, v_total_cogs);
  end if;

  -- Customer AR Subledger Entry (for credit sales)
  if v_inv.payment_mode = 'credit' then
    insert into public.party_ledger_entries (
      tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_inv.tenant_id, 'customer', v_inv.customer_id, v_inv.branch_id,
      v_inv.invoice_date, v_inv.due_date, 'sales_invoice', v_inv.id,
      v_je_id, v_inv_num, format('فاتورة مبيعات %s', v_inv_num),
      v_base_grand, 0
    );
  end if;

  update public.sales_invoices
  set status = 'posted',
      invoice_number = v_inv_num,
      subtotal = v_subtotal,
      discount_total = v_discount_total,
      tax_total = v_tax_total,
      grand_total = v_grand_total,
      total_cogs = v_total_cogs,
      journal_entry_id = v_je_id,
      posted_by = v_actor_id,
      posted_at = v_now
  where id = v_inv.id;

  perform set_config('mk_erp.invoice_internal', 'off', true);
  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_inv.branch_id, v_actor_id, 'tenant',
    'sales.invoice_posted', 'sales_invoice', v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv_num, 'journal_entry_id', v_je_id,
      'grand_total', v_grand_total, 'total_cogs', v_total_cogs
    )
  );

  return query select v_inv.id, v_inv_num, v_je_id, v_je_num, v_grand_total, v_total_cogs;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Atomic Reverse Sales Invoice (Credit Note + Stock Return + AR + GL Reversal)
-- ----------------------------------------------------------------------------
create or replace function public.reverse_sales_invoice(
  p_invoice_id uuid,
  p_reversal_date date,
  p_reason text
)
returns table (
  invoice_id uuid,
  reversal_journal_entry_id uuid,
  reversal_journal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_inv record;
  v_line record;
  v_rev_je_id uuid;
  v_rev_je_num text;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required to reverse a sales invoice.' using errcode = '22023';
  end if;

  select * into v_inv from public.sales_invoices where id = p_invoice_id for update;
  if v_inv is null then
    raise exception 'Sales invoice not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_inv.tenant_id, 'sales.reverse') then
    raise exception 'Unauthorized: sales.reverse permission is required.' using errcode = '42501';
  end if;

  if v_inv.status <> 'posted' or v_inv.journal_entry_id is null then
    raise exception 'Only posted sales invoices can be reversed.' using errcode = '22023';
  end if;

  select r.reversal_entry_id, r.reversal_entry_number
  into v_rev_je_id, v_rev_je_num
  from public.reverse_journal_entry(v_inv.journal_entry_id, p_reversal_date, p_reason) r;

  -- Restore stocked items back into warehouse at their original issued COGS unit cost
  for v_line in
    select l.*, i.item_type
    from public.sales_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.sales_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
  loop
    if v_line.item_type = 'stocked' and v_inv.warehouse_id is not null then
      perform * from public._apply_stock_movement(
        v_inv.tenant_id, v_inv.warehouse_id, v_line.item_id, p_reversal_date,
        'sales_return', v_line.qty, v_line.cogs_unit_cost,
        'sales', v_inv.id, v_rev_je_id, v_rev_je_num, trim(p_reason), v_actor_id
      );
    end if;
  end loop;

  if v_inv.payment_mode = 'credit' then
    insert into public.party_ledger_entries (
      tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_inv.tenant_id, 'customer', v_inv.customer_id, v_inv.branch_id,
      p_reversal_date, p_reversal_date, 'reversal', v_inv.id, v_rev_je_id, v_rev_je_num,
      format('عكس فاتورة مبيعات %s — %s', v_inv.invoice_number, trim(p_reason)),
      0, round(v_inv.grand_total * v_inv.exchange_rate, 4)
    );
  end if;

  perform set_config('mk_erp.invoice_internal', 'on', true);
  update public.sales_invoices
  set status = 'reversed',
      reversal_journal_entry_id = v_rev_je_id,
      reversed_by = v_actor_id,
      reversed_at = now(),
      reversal_reason = trim(p_reason)
  where id = v_inv.id;
  perform set_config('mk_erp.invoice_internal', 'off', true);

  return query select v_inv.id, v_rev_je_id, v_rev_je_num;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Atomic Reverse Purchase Invoice (Debit Note + Stock Out + AP + GL Reversal)
-- ----------------------------------------------------------------------------
create or replace function public.reverse_purchase_invoice(
  p_invoice_id uuid,
  p_reversal_date date,
  p_reason text
)
returns table (
  invoice_id uuid,
  reversal_journal_entry_id uuid,
  reversal_journal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_inv record;
  v_line record;
  v_rev_je_id uuid;
  v_rev_je_num text;
  v_net_unit_cost numeric(18, 4);
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required to reverse a purchase invoice.' using errcode = '22023';
  end if;

  select * into v_inv from public.purchase_invoices where id = p_invoice_id for update;
  if v_inv is null then
    raise exception 'Purchase invoice not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_inv.tenant_id, 'purchases.reverse') then
    raise exception 'Unauthorized: purchases.reverse permission is required.' using errcode = '42501';
  end if;

  if v_inv.status <> 'posted' or v_inv.journal_entry_id is null then
    raise exception 'Only posted purchase invoices can be reversed.' using errcode = '22023';
  end if;

  select r.reversal_entry_id, r.reversal_entry_number
  into v_rev_je_id, v_rev_je_num
  from public.reverse_journal_entry(v_inv.journal_entry_id, p_reversal_date, p_reason) r;

  for v_line in
    select l.*, i.item_type
    from public.purchase_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.purchase_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
  loop
    if v_line.item_type = 'stocked' and v_inv.warehouse_id is not null then
      v_net_unit_cost := round((v_line.line_subtotal * v_inv.exchange_rate) / v_line.qty, 4);
      perform * from public._apply_stock_movement(
        v_inv.tenant_id, v_inv.warehouse_id, v_line.item_id, p_reversal_date,
        'purchase_return', v_line.qty, v_net_unit_cost,
        'purchases', v_inv.id, v_rev_je_id, v_rev_je_num, trim(p_reason), v_actor_id
      );
    end if;
  end loop;

  if v_inv.payment_mode = 'credit' then
    insert into public.party_ledger_entries (
      tenant_id, party_type, supplier_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      v_inv.tenant_id, 'supplier', v_inv.supplier_id, v_inv.branch_id,
      p_reversal_date, p_reversal_date, 'reversal', v_inv.id, v_rev_je_id, v_rev_je_num,
      format('عكس فاتورة مشتريات %s — %s', v_inv.invoice_number, trim(p_reason)),
      round(v_inv.grand_total * v_inv.exchange_rate, 4), 0
    );
  end if;

  perform set_config('mk_erp.invoice_internal', 'on', true);
  update public.purchase_invoices
  set status = 'reversed',
      reversal_journal_entry_id = v_rev_je_id,
      reversed_by = v_actor_id,
      reversed_at = now(),
      reversal_reason = trim(p_reason)
  where id = v_inv.id;
  perform set_config('mk_erp.invoice_internal', 'off', true);

  return query select v_inv.id, v_rev_je_id, v_rev_je_num;
end;
$$;

revoke all on function public.post_purchase_invoice(uuid) from public, anon;
revoke all on function public.post_sales_invoice(uuid) from public, anon;
revoke all on function public.reverse_sales_invoice(uuid, date, text) from public, anon;
revoke all on function public.reverse_purchase_invoice(uuid, date, text) from public, anon;

grant execute on function public.post_purchase_invoice(uuid) to authenticated;
grant execute on function public.post_sales_invoice(uuid) to authenticated;
grant execute on function public.reverse_sales_invoice(uuid, date, text) to authenticated;
grant execute on function public.reverse_purchase_invoice(uuid, date, text) to authenticated;
