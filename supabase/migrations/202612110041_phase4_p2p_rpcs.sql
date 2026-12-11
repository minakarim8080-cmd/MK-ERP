-- ============================================================================
-- MK ERP — Phase 4 (Step 2C): Procure-to-Pay Atomic RPCs
-- Purchase Order -> Partial/Full Goods Receipt (GRN + Lots) -> Supplier Bill
-- ============================================================================

create or replace function public.create_and_confirm_purchase_order(
  p_tenant_id uuid,
  p_supplier_id uuid,
  p_branch_id uuid,
  p_warehouse_id uuid,
  p_order_date date,
  p_expected_receipt_date date,
  p_payable_gl_account_id uuid,
  p_inventory_gl_account_id uuid,
  p_grni_gl_account_id uuid,
  p_tax_gl_account_id uuid,
  p_currency_code text,
  p_exchange_rate numeric,
  p_lines jsonb,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_po_id uuid := gen_random_uuid();
  v_fy_id uuid;
  v_fy_code text;
  v_seq bigint;
  v_po_num text;
  v_elem jsonb;
  v_line_no integer := 0;
  v_item record;
  v_qty numeric(18, 4);
  v_cost numeric(18, 4);
  v_disc numeric(18, 4);
  v_tr numeric(6, 2);
  v_net numeric(18, 4);
  v_tax numeric(18, 4);
  v_tot numeric(18, 4);
  v_sub numeric(18, 4) := 0;
  v_dtot numeric(18, 4) := 0;
  v_ttot numeric(18, 4) := 0;
  v_gtot numeric(18, 4) := 0;
  v_prepared jsonb := '[]'::jsonb;
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'purchases.orders.manage')
    or public.has_tenant_permission(p_tenant_id, 'purchases.create')
  ) then
    raise exception 'Unauthorized to create purchase order.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Purchase order must include at least one line.' using errcode = '22023';
  end if;

  select fy.id, fy.code into v_fy_id, v_fy_code
  from public.fiscal_years fy
  where fy.tenant_id = p_tenant_id and p_order_date between fy.start_date and fy.end_date
  limit 1;

  if v_fy_id is not null then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (p_tenant_id, v_fy_id, 'PO', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;
    v_po_num := format('PO-%s-%s', v_fy_code, lpad(v_seq::text, 6, '0'));
  else
    v_po_num := format('PO-%s-%s', to_char(p_order_date, 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 6)));
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    select * into v_item from public.items where id = (v_elem ->> 'item_id')::uuid and tenant_id = p_tenant_id and is_active = true;
    if v_item is null then
      raise exception 'Item on purchase order line % not found.', v_line_no using errcode = '22023';
    end if;

    v_qty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    v_cost := round(coalesce((v_elem ->> 'unit_cost')::numeric, v_item.default_purchase_cost), 4);
    v_disc := round(coalesce((v_elem ->> 'discount_amount')::numeric, 0), 4);
    v_tr := round(coalesce((v_elem ->> 'tax_rate')::numeric, v_item.default_tax_rate), 2);
    if v_qty <= 0 or v_cost < 0 or v_disc < 0 or v_disc > round(v_qty * v_cost, 4) then
      raise exception 'Invalid quantity, cost, or discount on purchase order line %.', v_line_no using errcode = '22023';
    end if;

    v_net := round(v_qty * v_cost - v_disc, 4);
    v_tax := round(v_net * (v_tr / 100.0), 4);
    v_tot := round(v_net + v_tax, 4);

    v_sub := v_sub + v_net;
    v_dtot := v_dtot + v_disc;
    v_ttot := v_ttot + v_tax;
    v_gtot := v_gtot + v_tot;

    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no, 'item_id', v_item.id, 'description', coalesce(nullif(v_elem ->> 'description', ''), v_item.name_ar),
      'qty_ordered', v_qty, 'unit_cost', v_cost, 'discount_amount', v_disc, 'tax_rate', v_tr,
      'line_subtotal', v_net, 'line_tax', v_tax, 'line_total', v_tot
    ));
  end loop;

  insert into public.purchase_orders (
    id, tenant_id, branch_id, warehouse_id, order_number, order_date, expected_receipt_date,
    supplier_id, payable_gl_account_id, inventory_gl_account_id, grni_gl_account_id, tax_gl_account_id,
    currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total,
    status, notes, created_by, confirmed_by, confirmed_at
  )
  values (
    v_po_id, p_tenant_id, p_branch_id, p_warehouse_id, v_po_num, p_order_date, p_expected_receipt_date,
    p_supplier_id, p_payable_gl_account_id, p_inventory_gl_account_id, p_grni_gl_account_id, p_tax_gl_account_id,
    upper(coalesce(nullif(p_currency_code, ''), 'EGP')), coalesce(p_exchange_rate, 1),
    v_sub, v_dtot, v_ttot, v_gtot, 'confirmed', p_notes, v_actor, v_actor, now()
  );

  insert into public.purchase_order_lines (
    tenant_id, purchase_order_id, line_number, item_id, description, qty_ordered, unit_cost,
    discount_amount, tax_rate, line_subtotal, line_tax, line_total
  )
  select
    p_tenant_id, v_po_id, (x ->> 'line_number')::integer, (x ->> 'item_id')::uuid, x ->> 'description',
    (x ->> 'qty_ordered')::numeric, (x ->> 'unit_cost')::numeric, (x ->> 'discount_amount')::numeric,
    (x ->> 'tax_rate')::numeric, (x ->> 'line_subtotal')::numeric, (x ->> 'line_tax')::numeric, (x ->> 'line_total')::numeric
  from jsonb_array_elements(v_prepared) x;

  return v_po_id;
end;
$$;

revoke all on function public.create_and_confirm_purchase_order(uuid, uuid, uuid, uuid, date, date, uuid, uuid, uuid, uuid, text, numeric, jsonb, text) from public, anon;
grant execute on function public.create_and_confirm_purchase_order(uuid, uuid, uuid, uuid, date, date, uuid, uuid, uuid, uuid, text, numeric, jsonb, text) to authenticated, service_role;

create or replace function public.post_purchase_goods_receipt(
  p_purchase_order_id uuid,
  p_warehouse_id uuid,
  p_receipt_date date,
  p_lines jsonb,
  p_notes text default null
)
returns table (
  out_grn_id uuid,
  out_grn_number text,
  out_journal_entry_id uuid,
  out_total_cost numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_po record;
  v_wh record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_jseq bigint;
  v_grn_id uuid := gen_random_uuid();
  v_grn_num text;
  v_je_id uuid;
  v_je_num text;
  v_elem jsonb;
  v_pol record;
  v_item record;
  v_mov record;
  v_qty numeric(18, 4);
  v_net_unit_cost numeric(18, 4);
  v_line_no integer := 0;
  v_total_cost numeric(18, 4) := 0;
  v_inv_gl uuid;
  v_lot_num text;
  v_serial_num text;
  v_expiry date;
  v_lot_id uuid;
  v_now timestamptz := now();
  v_prepared jsonb := '[]'::jsonb;
  v_any_open boolean;
begin
  select * into v_po from public.purchase_orders where id = p_purchase_order_id for update;
  if v_po is null then
    raise exception 'Purchase order not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.has_tenant_permission(v_po.tenant_id, 'purchases.orders.manage')
    or public.has_tenant_permission(v_po.tenant_id, 'purchases.post')
  ) then
    raise exception 'Unauthorized to post goods receipt.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_po.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if v_po.status in ('draft', 'cancelled') then
    raise exception 'Purchase order must be confirmed before goods receipt.' using errcode = '22023';
  end if;

  select * into v_wh from public.warehouses where id = p_warehouse_id and tenant_id = v_po.tenant_id and is_active = true;
  if v_wh is null then
    raise exception 'Active warehouse not found.' using errcode = 'P0002';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_po.tenant_id and p_receipt_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Receipt date (%) does not fall within an open fiscal period.', p_receipt_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_po.tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_po.tenant_id, v_fy.id, 'GRN', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_grn_num := format('GRN-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    v_qty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    if v_qty <= 0 then
      continue;
    end if;

    select * into v_pol from public.purchase_order_lines
    where id = (v_elem ->> 'purchase_order_line_id')::uuid and purchase_order_id = v_po.id and tenant_id = v_po.tenant_id
    for update;
    if v_pol is null then
      raise exception 'Purchase order line not found.' using errcode = 'P0002';
    end if;
    if v_qty > (v_pol.qty_ordered - v_pol.qty_received) then
      raise exception 'Receipt qty (%) exceeds remaining order qty (%) on line %.',
        v_qty, (v_pol.qty_ordered - v_pol.qty_received), v_pol.line_number using errcode = '22023';
    end if;

    select * into v_item from public.items where id = v_pol.item_id and tenant_id = v_po.tenant_id;
    v_net_unit_cost := round(((v_pol.line_subtotal * (v_qty / v_pol.qty_ordered)) * v_po.exchange_rate) / v_qty, 4);
    v_lot_num := nullif(trim(coalesce(v_elem ->> 'lot_number', '')), '');
    v_serial_num := nullif(trim(coalesce(v_elem ->> 'serial_number', '')), '');
    v_expiry := nullif(trim(coalesce(v_elem ->> 'expiry_date', '')), '')::date;
    v_lot_id := null;

    if v_item.item_type = 'stocked' then
      if v_item.tracking_mode in ('lot', 'serial') and v_lot_num is null then
        raise exception 'Lot/Serial number is required to receive tracked item %.', v_item.sku using errcode = '22023';
      end if;
      if v_item.has_expiry and v_expiry is null then
        raise exception 'Expiry date is required for item %.', v_item.sku using errcode = '22023';
      end if;

      select * into v_mov from public._apply_stock_movement(
        v_po.tenant_id, p_warehouse_id, v_item.id, p_receipt_date,
        'purchase_receipt', v_qty, v_net_unit_cost, 'purchases', v_grn_id, null, v_grn_num,
        coalesce(p_notes, format('استلام أمر شراء %s', v_po.order_number)), v_actor
      );
      v_total_cost := v_total_cost + v_mov.effective_total_cost;
      v_inv_gl := coalesce(v_inv_gl, v_po.inventory_gl_account_id, v_wh.inventory_gl_account_id, v_item.inventory_gl_account_id);

      if v_lot_num is not null then
        insert into public.inventory_lots (
          tenant_id, warehouse_id, item_id, lot_number, serial_number, expiry_date, qty_on_hand, unit_cost
        )
        values (
          v_po.tenant_id, p_warehouse_id, v_item.id, v_lot_num, v_serial_num, v_expiry, v_qty, v_net_unit_cost
        )
        on conflict on constraint uq_inv_lots_tenant_wh_item_lot
        do update set
          qty_on_hand = public.inventory_lots.qty_on_hand + excluded.qty_on_hand,
          unit_cost = excluded.unit_cost,
          expiry_date = coalesce(excluded.expiry_date, public.inventory_lots.expiry_date),
          updated_at = now()
        returning id into v_lot_id;
      end if;
    else
      v_total_cost := v_total_cost + round(v_qty * v_net_unit_cost, 4);
    end if;

    update public.purchase_order_lines
    set qty_received = qty_received + v_qty
    where id = v_pol.id;

    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no,
      'purchase_order_line_id', v_pol.id,
      'item_id', v_item.id,
      'lot_id', v_lot_id,
      'lot_number', v_lot_num,
      'serial_number', v_serial_num,
      'expiry_date', v_expiry,
      'qty', v_qty,
      'unit_cost', v_net_unit_cost,
      'total_cost', round(v_qty * v_net_unit_cost, 4)
    ));
  end loop;

  if jsonb_array_length(v_prepared) = 0 then
    raise exception 'Goods receipt must receive at least one positive line.' using errcode = '22023';
  end if;

  v_inv_gl := coalesce(v_inv_gl, v_po.inventory_gl_account_id);

  if v_total_cost > 0 then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_po.tenant_id, v_fy.id, 'JE', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_jseq;
    v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

    perform set_config('mk_erp.posting_internal', 'on', true);
    insert into public.journal_entries (
      tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
      source_module, status, total_debit, total_credit,
      created_by, approved_by, approved_at, posted_by, posted_at
    )
    values (
      v_po.tenant_id, v_period.id, v_je_num, p_receipt_date,
      format('استلام بضاعة مخزنية %s (%s)', v_grn_num, v_po.order_number), v_grn_num,
      'purchases', 'posted', v_total_cost, v_total_cost,
      v_actor, v_actor, v_now, v_actor, v_now
    )
    returning id into v_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_po.tenant_id, v_je_id, 1, v_inv_gl, coalesce(v_po.branch_id, v_wh.branch_id), format('استلام مخزون %s', v_grn_num), v_total_cost, 0),
      (v_po.tenant_id, v_je_id, 2, v_po.grni_gl_account_id, coalesce(v_po.branch_id, v_wh.branch_id), format('وسيط استلام غير مفوتر GRNI %s', v_grn_num), 0, v_total_cost);
    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  insert into public.goods_receipts (
    id, tenant_id, branch_id, warehouse_id, grn_number, receipt_date, purchase_order_id,
    supplier_id, inventory_gl_account_id, grni_gl_account_id, total_cost, status, journal_entry_id, notes, created_by
  )
  values (
    v_grn_id, v_po.tenant_id, coalesce(v_po.branch_id, v_wh.branch_id), p_warehouse_id, v_grn_num, p_receipt_date,
    v_po.id, v_po.supplier_id, v_inv_gl, v_po.grni_gl_account_id, v_total_cost, 'posted', v_je_id, p_notes, v_actor
  );

  insert into public.goods_receipt_lines (
    tenant_id, goods_receipt_id, line_number, purchase_order_line_id, item_id,
    lot_id, lot_number, serial_number, expiry_date, qty, unit_cost, total_cost
  )
  select
    v_po.tenant_id, v_grn_id, (x ->> 'line_number')::integer, (x ->> 'purchase_order_line_id')::uuid,
    (x ->> 'item_id')::uuid, nullif(x ->> 'lot_id', '')::uuid, x ->> 'lot_number',
    x ->> 'serial_number', nullif(x ->> 'expiry_date', '')::date, (x ->> 'qty')::numeric,
    (x ->> 'unit_cost')::numeric, (x ->> 'total_cost')::numeric
  from jsonb_array_elements(v_prepared) x;

  select exists (
    select 1 from public.purchase_order_lines pol
    where pol.purchase_order_id = v_po.id and pol.qty_received < pol.qty_ordered
  ) into v_any_open;

  update public.purchase_orders
  set status = case when v_any_open then 'partially_received' else 'received' end
  where id = v_po.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_po.tenant_id, coalesce(v_po.branch_id, v_wh.branch_id), v_actor, 'tenant',
    'purchases.grn_posted', 'goods_receipt', v_grn_id,
    jsonb_build_object('grn_number', v_grn_num, 'purchase_order_id', v_po.id, 'total_cost', v_total_cost)
  );

  return query select v_grn_id, v_grn_num, v_je_id, v_total_cost;
end;
$$;

revoke all on function public.post_purchase_goods_receipt(uuid, uuid, date, jsonb, text) from public, anon;
grant execute on function public.post_purchase_goods_receipt(uuid, uuid, date, jsonb, text) to authenticated, service_role;

-- Update post_purchase_invoice(uuid) to support stock_received_via_grn (clears GRNI without double-receiving stock)
create or replace function public.post_purchase_invoice(p_invoice_id uuid)
returns table (
  invoice_id uuid,
  invoice_number text,
  journal_entry_id uuid,
  journal_entry_number text,
  grand_total numeric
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
  v_po_open boolean;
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

  for v_line in
    select l.*, i.item_type, i.sku
    from public.purchase_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.purchase_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    v_line_count := v_line_count + 1;
    if not coalesce(v_inv.stock_received_via_grn, false)
       and v_line.item_type = 'stocked'
       and v_inv.warehouse_id is null then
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

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'PINV', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_inv_num := format('PINV-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'JE', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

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
    case when coalesce(v_inv.stock_received_via_grn, false)
      then format('إقفال وسيط استلام GRNI %s', v_inv_num)
      else format('مشتريات مخزنية %s', v_inv_num)
    end,
    v_inv.currency_code, v_inv.exchange_rate, v_subtotal, 0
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

  for v_line in
    select l.*, i.item_type
    from public.purchase_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.purchase_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    if not coalesce(v_inv.stock_received_via_grn, false) and v_line.item_type = 'stocked' then
      v_net_unit_cost := round((v_line.line_subtotal * v_inv.exchange_rate) / v_line.qty, 4);
      perform * from public._apply_stock_movement(
        v_inv.tenant_id, v_inv.warehouse_id, v_line.item_id, v_inv.invoice_date,
        'purchase_receipt', v_line.qty, v_net_unit_cost,
        'purchases', v_inv.id, v_je_id, v_inv_num, v_line.description, v_actor_id
      );
    end if;

    if v_line.purchase_order_line_id is not null then
      update public.purchase_order_lines
      set qty_billed = qty_billed + v_line.qty
      where id = v_line.purchase_order_line_id and tenant_id = v_inv.tenant_id;
    end if;
  end loop;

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

  if v_inv.purchase_order_id is not null then
    select exists (
      select 1 from public.purchase_order_lines pol
      where pol.purchase_order_id = v_inv.purchase_order_id
        and (pol.qty_billed < pol.qty_ordered or pol.qty_received < pol.qty_ordered)
    ) into v_po_open;
    if not v_po_open then
      update public.purchase_orders set status = 'billed' where id = v_inv.purchase_order_id;
    end if;
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_inv.branch_id, v_actor_id, 'tenant',
    'purchases.invoice_posted', 'purchase_invoice', v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv_num, 'journal_entry_id', v_je_id,
      'grand_total', v_grand_total, 'stock_received_via_grn', coalesce(v_inv.stock_received_via_grn, false)
    )
  );

  return query select v_inv.id, v_inv_num, v_je_id, v_je_num, v_grand_total;
end;
$$;

revoke all on function public.post_purchase_invoice(uuid) from public, anon;
grant execute on function public.post_purchase_invoice(uuid) to authenticated, service_role;

create or replace function public.create_and_post_bill_from_grn(
  p_goods_receipt_id uuid,
  p_invoice_date date,
  p_due_date date,
  p_supplier_invoice_number text default null,
  p_payment_mode text default 'credit'
)
returns table (
  out_invoice_id uuid,
  out_invoice_number text,
  out_journal_entry_id uuid,
  out_grand_total numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_grn record;
  v_po record;
  v_inv_id uuid := gen_random_uuid();
  v_line record;
  v_net numeric(18, 4);
  v_disc numeric(18, 4);
  v_tax numeric(18, 4);
  v_tot numeric(18, 4);
  v_sub numeric(18, 4) := 0;
  v_dtot numeric(18, 4) := 0;
  v_ttot numeric(18, 4) := 0;
  v_gtot numeric(18, 4) := 0;
  v_res record;
begin
  select * into v_grn from public.goods_receipts where id = p_goods_receipt_id for update;
  if v_grn is null then
    raise exception 'Goods receipt not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_grn.tenant_id, 'purchases.post') then
    raise exception 'Unauthorized: purchases.post permission is required.' using errcode = '42501';
  end if;
  if exists (select 1 from public.purchase_invoices where goods_receipt_id = v_grn.id and status = 'posted' and document_type = 'invoice') then
    raise exception 'An active posted bill already exists for GRN %.', v_grn.grn_number using errcode = '23505';
  end if;

  select * into v_po from public.purchase_orders where id = v_grn.purchase_order_id;

  perform set_config('mk_erp.invoice_internal', 'on', true);
  insert into public.purchase_invoices (
    id, tenant_id, supplier_invoice_number, document_type, payment_mode, invoice_date, due_date,
    supplier_id, branch_id, warehouse_id, purchase_order_id, goods_receipt_id,
    stock_received_via_grn, payable_gl_account_id, inventory_gl_account_id, tax_gl_account_id,
    currency_code, exchange_rate, status, created_by
  )
  values (
    v_inv_id, v_grn.tenant_id, coalesce(nullif(trim(coalesce(p_supplier_invoice_number, '')), ''), v_grn.grn_number),
    'invoice', coalesce(nullif(p_payment_mode, ''), 'credit'), p_invoice_date, coalesce(p_due_date, p_invoice_date),
    v_grn.supplier_id, v_grn.branch_id, v_grn.warehouse_id, v_grn.purchase_order_id, v_grn.id,
    true, v_po.payable_gl_account_id, v_grn.grni_gl_account_id, v_po.tax_gl_account_id,
    v_po.currency_code, v_po.exchange_rate, 'draft', v_actor
  );
  perform set_config('mk_erp.invoice_internal', 'off', true);

  for v_line in
    select grnl.*, pol.description, pol.unit_cost as pol_unit_cost, pol.discount_amount as pol_disc, pol.qty_ordered as pol_qty, pol.tax_rate
    from public.goods_receipt_lines grnl
    join public.purchase_order_lines pol on pol.id = grnl.purchase_order_line_id
    where grnl.goods_receipt_id = v_grn.id and grnl.tenant_id = v_grn.tenant_id
    order by grnl.line_number
  loop
    v_disc := round(coalesce(v_line.pol_disc, 0) * (v_line.qty / nullif(v_line.pol_qty, 0)), 4);
    v_net := round(v_line.qty * v_line.pol_unit_cost - coalesce(v_disc, 0), 4);
    v_tax := round(v_net * (v_line.tax_rate / 100.0), 4);
    v_tot := round(v_net + v_tax, 4);

    v_sub := v_sub + v_net;
    v_dtot := v_dtot + coalesce(v_disc, 0);
    v_ttot := v_ttot + v_tax;
    v_gtot := v_gtot + v_tot;

    insert into public.purchase_invoice_lines (
      tenant_id, purchase_invoice_id, line_number, item_id, description,
      qty, unit_cost, discount_amount, tax_rate, line_subtotal, line_tax, line_total,
      purchase_order_line_id, goods_receipt_line_id, lot_id
    )
    values (
      v_grn.tenant_id, v_inv_id, v_line.line_number, v_line.item_id, v_line.description,
      v_line.qty, v_line.pol_unit_cost, coalesce(v_disc, 0), v_line.tax_rate, v_net, v_tax, v_tot,
      v_line.purchase_order_line_id, v_line.id, v_line.lot_id
    );
  end loop;

  perform set_config('mk_erp.invoice_internal', 'on', true);
  update public.purchase_invoices
  set subtotal = v_sub, discount_total = v_dtot, tax_total = v_ttot, grand_total = v_gtot
  where id = v_inv_id;
  perform set_config('mk_erp.invoice_internal', 'off', true);

  select * into v_res from public.post_purchase_invoice(v_inv_id);
  return query select v_res.invoice_id, v_res.invoice_number, v_res.journal_entry_id, v_res.grand_total;
end;
$$;

revoke all on function public.create_and_post_bill_from_grn(uuid, date, date, text, text) from public, anon;
grant execute on function public.create_and_post_bill_from_grn(uuid, date, date, text, text) to authenticated, service_role;