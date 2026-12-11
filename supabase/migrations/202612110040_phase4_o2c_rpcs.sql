-- ============================================================================
-- MK ERP — Phase 4 (Step 2B): Order-to-Cash Atomic RPCs
-- Quotation -> Sales Order -> Partial/Full Delivery Note -> Invoice -> Credit Return
-- ============================================================================

create or replace function public.create_sales_quotation(
  p_tenant_id uuid,
  p_customer_id uuid,
  p_branch_id uuid,
  p_quotation_date date,
  p_valid_until date,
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
  v_sq_id uuid := gen_random_uuid();
  v_fy_id uuid;
  v_fy_code text;
  v_seq bigint;
  v_sq_num text;
  v_elem jsonb;
  v_line_no integer := 0;
  v_item record;
  v_qty numeric(18, 4);
  v_price numeric(18, 4);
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
    public.has_tenant_permission(p_tenant_id, 'sales.orders.manage')
    or public.has_tenant_permission(p_tenant_id, 'sales.create')
  ) then
    raise exception 'Unauthorized to create sales quotation.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Quotation must include at least one line.' using errcode = '22023';
  end if;

  select fy.id, fy.code into v_fy_id, v_fy_code
  from public.fiscal_years fy
  where fy.tenant_id = p_tenant_id and p_quotation_date between fy.start_date and fy.end_date
  limit 1;

  if v_fy_id is not null then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (p_tenant_id, v_fy_id, 'SQ', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;
    v_sq_num := format('SQ-%s-%s', v_fy_code, lpad(v_seq::text, 6, '0'));
  else
    v_sq_num := format('SQ-%s-%s', to_char(p_quotation_date, 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 6)));
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    select * into v_item from public.items where id = (v_elem ->> 'item_id')::uuid and tenant_id = p_tenant_id and is_active = true;
    if v_item is null then
      raise exception 'Item on quotation line % not found.', v_line_no using errcode = '22023';
    end if;

    v_qty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    v_price := round(coalesce((v_elem ->> 'unit_price')::numeric, v_item.default_sale_price), 4);
    v_disc := round(coalesce((v_elem ->> 'discount_amount')::numeric, 0), 4);
    v_tr := round(coalesce((v_elem ->> 'tax_rate')::numeric, v_item.default_tax_rate), 2);
    if v_qty <= 0 or v_price < 0 or v_disc < 0 or v_disc > round(v_qty * v_price, 4) then
      raise exception 'Invalid quantity, price, or discount on quotation line %.', v_line_no using errcode = '22023';
    end if;

    v_net := round(v_qty * v_price - v_disc, 4);
    v_tax := round(v_net * (v_tr / 100.0), 4);
    v_tot := round(v_net + v_tax, 4);

    v_sub := v_sub + v_net;
    v_dtot := v_dtot + v_disc;
    v_ttot := v_ttot + v_tax;
    v_gtot := v_gtot + v_tot;

    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no, 'item_id', v_item.id, 'description', coalesce(nullif(v_elem ->> 'description', ''), v_item.name_ar),
      'qty', v_qty, 'unit_price', v_price, 'discount_amount', v_disc, 'tax_rate', v_tr,
      'line_subtotal', v_net, 'line_tax', v_tax, 'line_total', v_tot
    ));
  end loop;

  insert into public.sales_quotations (
    id, tenant_id, branch_id, quotation_number, quotation_date, valid_until, customer_id,
    currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, status, notes, created_by
  )
  values (
    v_sq_id, p_tenant_id, p_branch_id, v_sq_num, p_quotation_date, p_valid_until, p_customer_id,
    upper(coalesce(nullif(p_currency_code, ''), 'EGP')), coalesce(p_exchange_rate, 1),
    v_sub, v_dtot, v_ttot, v_gtot, 'sent', p_notes, v_actor
  );

  insert into public.sales_quotation_lines (
    tenant_id, quotation_id, line_number, item_id, description, qty, unit_price,
    discount_amount, tax_rate, line_subtotal, line_tax, line_total
  )
  select
    p_tenant_id, v_sq_id, (x ->> 'line_number')::integer, (x ->> 'item_id')::uuid, x ->> 'description',
    (x ->> 'qty')::numeric, (x ->> 'unit_price')::numeric, (x ->> 'discount_amount')::numeric,
    (x ->> 'tax_rate')::numeric, (x ->> 'line_subtotal')::numeric, (x ->> 'line_tax')::numeric, (x ->> 'line_total')::numeric
  from jsonb_array_elements(v_prepared) x;

  return v_sq_id;
end;
$$;

revoke all on function public.create_sales_quotation(uuid, uuid, uuid, date, date, text, numeric, jsonb, text) from public, anon;
grant execute on function public.create_sales_quotation(uuid, uuid, uuid, date, date, text, numeric, jsonb, text) to authenticated, service_role;

create or replace function public.create_and_confirm_sales_order(
  p_tenant_id uuid,
  p_customer_id uuid,
  p_branch_id uuid,
  p_warehouse_id uuid,
  p_order_date date,
  p_expected_delivery_date date,
  p_receivable_gl_account_id uuid,
  p_sales_gl_account_id uuid,
  p_tax_gl_account_id uuid,
  p_cogs_gl_account_id uuid,
  p_inventory_gl_account_id uuid,
  p_currency_code text,
  p_exchange_rate numeric,
  p_lines jsonb,
  p_quotation_id uuid default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_so_id uuid := gen_random_uuid();
  v_fy_id uuid;
  v_fy_code text;
  v_seq bigint;
  v_so_num text;
  v_elem jsonb;
  v_line_no integer := 0;
  v_item record;
  v_qty numeric(18, 4);
  v_price numeric(18, 4);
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
    public.has_tenant_permission(p_tenant_id, 'sales.orders.manage')
    or public.has_tenant_permission(p_tenant_id, 'sales.create')
  ) then
    raise exception 'Unauthorized to create sales order.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Sales order must include at least one line.' using errcode = '22023';
  end if;

  select fy.id, fy.code into v_fy_id, v_fy_code
  from public.fiscal_years fy
  where fy.tenant_id = p_tenant_id and p_order_date between fy.start_date and fy.end_date
  limit 1;

  if v_fy_id is not null then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (p_tenant_id, v_fy_id, 'SO', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;
    v_so_num := format('SO-%s-%s', v_fy_code, lpad(v_seq::text, 6, '0'));
  else
    v_so_num := format('SO-%s-%s', to_char(p_order_date, 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 6)));
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    select * into v_item from public.items where id = (v_elem ->> 'item_id')::uuid and tenant_id = p_tenant_id and is_active = true;
    if v_item is null then
      raise exception 'Item on sales order line % not found.', v_line_no using errcode = '22023';
    end if;

    v_qty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    v_price := round(coalesce((v_elem ->> 'unit_price')::numeric, v_item.default_sale_price), 4);
    v_disc := round(coalesce((v_elem ->> 'discount_amount')::numeric, 0), 4);
    v_tr := round(coalesce((v_elem ->> 'tax_rate')::numeric, v_item.default_tax_rate), 2);
    if v_qty <= 0 or v_price < 0 or v_disc < 0 or v_disc > round(v_qty * v_price, 4) then
      raise exception 'Invalid quantity, price, or discount on sales order line %.', v_line_no using errcode = '22023';
    end if;

    v_net := round(v_qty * v_price - v_disc, 4);
    v_tax := round(v_net * (v_tr / 100.0), 4);
    v_tot := round(v_net + v_tax, 4);

    v_sub := v_sub + v_net;
    v_dtot := v_dtot + v_disc;
    v_ttot := v_ttot + v_tax;
    v_gtot := v_gtot + v_tot;

    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no, 'item_id', v_item.id, 'description', coalesce(nullif(v_elem ->> 'description', ''), v_item.name_ar),
      'qty_ordered', v_qty, 'unit_price', v_price, 'discount_amount', v_disc, 'tax_rate', v_tr,
      'line_subtotal', v_net, 'line_tax', v_tax, 'line_total', v_tot
    ));
  end loop;

  insert into public.sales_orders (
    id, tenant_id, branch_id, warehouse_id, order_number, order_date, expected_delivery_date,
    customer_id, quotation_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id,
    cogs_gl_account_id, inventory_gl_account_id, currency_code, exchange_rate,
    subtotal, discount_total, tax_total, grand_total, status, notes, created_by, confirmed_by, confirmed_at
  )
  values (
    v_so_id, p_tenant_id, p_branch_id, p_warehouse_id, v_so_num, p_order_date, p_expected_delivery_date,
    p_customer_id, p_quotation_id, p_receivable_gl_account_id, p_sales_gl_account_id, p_tax_gl_account_id,
    p_cogs_gl_account_id, p_inventory_gl_account_id, upper(coalesce(nullif(p_currency_code, ''), 'EGP')), coalesce(p_exchange_rate, 1),
    v_sub, v_dtot, v_ttot, v_gtot, 'confirmed', p_notes, v_actor, v_actor, now()
  );

  insert into public.sales_order_lines (
    tenant_id, sales_order_id, line_number, item_id, description, qty_ordered, unit_price,
    discount_amount, tax_rate, line_subtotal, line_tax, line_total
  )
  select
    p_tenant_id, v_so_id, (x ->> 'line_number')::integer, (x ->> 'item_id')::uuid, x ->> 'description',
    (x ->> 'qty_ordered')::numeric, (x ->> 'unit_price')::numeric, (x ->> 'discount_amount')::numeric,
    (x ->> 'tax_rate')::numeric, (x ->> 'line_subtotal')::numeric, (x ->> 'line_tax')::numeric, (x ->> 'line_total')::numeric
  from jsonb_array_elements(v_prepared) x;

  if p_quotation_id is not null then
    update public.sales_quotations
    set status = 'converted', converted_sales_order_id = v_so_id
    where id = p_quotation_id and tenant_id = p_tenant_id;
  end if;

  return v_so_id;
end;
$$;

revoke all on function public.create_and_confirm_sales_order(uuid, uuid, uuid, uuid, date, date, uuid, uuid, uuid, uuid, uuid, text, numeric, jsonb, uuid, text) from public, anon;
grant execute on function public.create_and_confirm_sales_order(uuid, uuid, uuid, uuid, date, date, uuid, uuid, uuid, uuid, uuid, text, numeric, jsonb, uuid, text) to authenticated, service_role;

create or replace function public.convert_quotation_to_sales_order(
  p_quotation_id uuid,
  p_warehouse_id uuid,
  p_receivable_gl_account_id uuid,
  p_sales_gl_account_id uuid,
  p_tax_gl_account_id uuid,
  p_cogs_gl_account_id uuid,
  p_inventory_gl_account_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sq record;
  v_lines jsonb;
begin
  select * into v_sq from public.sales_quotations where id = p_quotation_id for update;
  if v_sq is null then
    raise exception 'Sales quotation not found.' using errcode = 'P0002';
  end if;
  if v_sq.status = 'converted' and v_sq.converted_sales_order_id is not null then
    return v_sq.converted_sales_order_id;
  end if;

  select jsonb_agg(jsonb_build_object(
    'item_id', l.item_id, 'description', l.description,
    'qty', l.qty, 'unit_price', l.unit_price,
    'discount_amount', l.discount_amount, 'tax_rate', l.tax_rate
  ) order by l.line_number)
  into v_lines
  from public.sales_quotation_lines l
  where l.quotation_id = v_sq.id and l.tenant_id = v_sq.tenant_id;

  return public.create_and_confirm_sales_order(
    v_sq.tenant_id, v_sq.customer_id, v_sq.branch_id, p_warehouse_id,
    current_date, v_sq.valid_until,
    p_receivable_gl_account_id, p_sales_gl_account_id, p_tax_gl_account_id,
    p_cogs_gl_account_id, p_inventory_gl_account_id,
    v_sq.currency_code, v_sq.exchange_rate, v_lines, v_sq.id, v_sq.notes
  );
end;
$$;

revoke all on function public.convert_quotation_to_sales_order(uuid, uuid, uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.convert_quotation_to_sales_order(uuid, uuid, uuid, uuid, uuid, uuid, uuid) to authenticated, service_role;

-- Post Partial / Full Sales Delivery Note (Deducts Stock, Consumes Lot, Posts COGS GL)
create or replace function public.post_sales_delivery_note(
  p_sales_order_id uuid,
  p_warehouse_id uuid,
  p_delivery_date date,
  p_lines jsonb,
  p_notes text default null
)
returns table (
  out_delivery_note_id uuid,
  out_delivery_number text,
  out_journal_entry_id uuid,
  out_total_cogs numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_so record;
  v_wh record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_jseq bigint;
  v_dn_id uuid := gen_random_uuid();
  v_dn_num text;
  v_je_id uuid;
  v_je_num text;
  v_elem jsonb;
  v_sol record;
  v_item record;
  v_lot record;
  v_mov record;
  v_qty numeric(18, 4);
  v_line_no integer := 0;
  v_total_cogs numeric(18, 4) := 0;
  v_cogs_gl uuid;
  v_inv_gl uuid;
  v_lot_id uuid;
  v_now timestamptz := now();
  v_prepared jsonb := '[]'::jsonb;
  v_any_open boolean;
begin
  select * into v_so from public.sales_orders where id = p_sales_order_id for update;
  if v_so is null then
    raise exception 'Sales order not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.has_tenant_permission(v_so.tenant_id, 'sales.orders.manage')
    or public.has_tenant_permission(v_so.tenant_id, 'sales.post')
  ) then
    raise exception 'Unauthorized to post delivery note.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_so.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if v_so.status in ('draft', 'cancelled') then
    raise exception 'Sales order must be confirmed before delivery.' using errcode = '22023';
  end if;

  select * into v_wh from public.warehouses where id = p_warehouse_id and tenant_id = v_so.tenant_id and is_active = true;
  if v_wh is null then
    raise exception 'Active warehouse not found.' using errcode = 'P0002';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_so.tenant_id and p_delivery_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Delivery date (%) does not fall within an open fiscal period.', p_delivery_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_so.tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_so.tenant_id, v_fy.id, 'DN', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_dn_num := format('DN-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    v_qty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    if v_qty <= 0 then
      continue;
    end if;

    select * into v_sol from public.sales_order_lines
    where id = (v_elem ->> 'sales_order_line_id')::uuid and sales_order_id = v_so.id and tenant_id = v_so.tenant_id
    for update;
    if v_sol is null then
      raise exception 'Sales order line not found.' using errcode = 'P0002';
    end if;
    if v_qty > (v_sol.qty_ordered - v_sol.qty_delivered) then
      raise exception 'Delivery quantity (%) exceeds remaining order quantity (%) for line %.',
        v_qty, (v_sol.qty_ordered - v_sol.qty_delivered), v_sol.line_number using errcode = '22023';
    end if;

    select * into v_item from public.items where id = v_sol.item_id and tenant_id = v_so.tenant_id;
    v_lot_id := nullif(v_elem ->> 'lot_id', '')::uuid;

    if v_item.item_type = 'stocked' then
      if v_item.tracking_mode in ('lot', 'serial') and v_lot_id is null then
        raise exception 'Lot/Serial selection is required to deliver tracked item %.', v_item.sku using errcode = '22023';
      end if;
      if v_lot_id is not null then
        select * into v_lot from public.inventory_lots
        where id = v_lot_id and tenant_id = v_so.tenant_id and warehouse_id = p_warehouse_id and item_id = v_item.id
        for update;
        if v_lot is null or v_lot.qty_on_hand < v_qty then
          raise exception 'Insufficient quantity in selected lot for item %.', v_item.sku using errcode = '22023';
        end if;
        if v_item.has_expiry and v_lot.expiry_date is not null and v_lot.expiry_date < p_delivery_date then
          raise exception 'Lot (%) for item (%) expired on %.', v_lot.lot_number, v_item.sku, v_lot.expiry_date using errcode = '22023';
        end if;
        update public.inventory_lots set qty_on_hand = qty_on_hand - v_qty where id = v_lot.id;
      end if;

      select * into v_mov from public._apply_stock_movement(
        v_so.tenant_id, p_warehouse_id, v_item.id, p_delivery_date,
        'sales_issue', v_qty, null, 'sales', v_dn_id, null, v_dn_num,
        coalesce(p_notes, format('تسليم أمر بيع %s', v_so.order_number)), v_actor
      );
      v_total_cogs := v_total_cogs + v_mov.effective_total_cost;
      v_cogs_gl := coalesce(v_cogs_gl, v_so.cogs_gl_account_id, v_item.cogs_gl_account_id);
      v_inv_gl := coalesce(v_inv_gl, v_so.inventory_gl_account_id, v_wh.inventory_gl_account_id, v_item.inventory_gl_account_id);
    else
      v_mov := null;
    end if;

    update public.sales_order_lines
    set qty_delivered = qty_delivered + v_qty
    where id = v_sol.id;

    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no,
      'sales_order_line_id', v_sol.id,
      'item_id', v_item.id,
      'lot_id', v_lot_id,
      'qty', v_qty,
      'cogs_unit_cost', coalesce(v_mov.effective_unit_cost, 0),
      'cogs_total', coalesce(v_mov.effective_total_cost, 0)
    ));
  end loop;

  if jsonb_array_length(v_prepared) = 0 then
    raise exception 'Delivery note must deliver at least one positive line.' using errcode = '22023';
  end if;

  if v_total_cogs > 0 then
    if v_cogs_gl is null or v_inv_gl is null then
      raise exception 'COGS and Inventory GL accounts are required to deliver stocked items.' using errcode = '22023';
    end if;
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_so.tenant_id, v_fy.id, 'JE', 1)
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
      v_so.tenant_id, v_period.id, v_je_num, p_delivery_date,
      format('تكلفة تسليم بضاعة %s (%s)', v_dn_num, v_so.order_number), v_dn_num,
      'sales', 'posted', v_total_cogs, v_total_cogs,
      v_actor, v_actor, v_now, v_actor, v_now
    )
    returning id into v_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_so.tenant_id, v_je_id, 1, v_cogs_gl, coalesce(v_so.branch_id, v_wh.branch_id), format('تكلفة مبيعات إذن تسليم %s', v_dn_num), v_total_cogs, 0),
      (v_so.tenant_id, v_je_id, 2, v_inv_gl, coalesce(v_so.branch_id, v_wh.branch_id), format('صرف مخزون إذن تسليم %s', v_dn_num), 0, v_total_cogs);
    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  insert into public.delivery_notes (
    id, tenant_id, branch_id, warehouse_id, delivery_number, delivery_date, sales_order_id,
    customer_id, cogs_gl_account_id, inventory_gl_account_id, total_cogs, status, journal_entry_id, notes, created_by
  )
  values (
    v_dn_id, v_so.tenant_id, coalesce(v_so.branch_id, v_wh.branch_id), p_warehouse_id, v_dn_num, p_delivery_date,
    v_so.id, v_so.customer_id, v_cogs_gl, v_inv_gl, v_total_cogs, 'posted', v_je_id, p_notes, v_actor
  );

  insert into public.delivery_note_lines (
    tenant_id, delivery_note_id, line_number, sales_order_line_id, item_id, lot_id, qty, cogs_unit_cost, cogs_total
  )
  select
    v_so.tenant_id, v_dn_id, (x ->> 'line_number')::integer, (x ->> 'sales_order_line_id')::uuid,
    (x ->> 'item_id')::uuid, nullif(x ->> 'lot_id', '')::uuid, (x ->> 'qty')::numeric,
    (x ->> 'cogs_unit_cost')::numeric, (x ->> 'cogs_total')::numeric
  from jsonb_array_elements(v_prepared) x;

  select exists (
    select 1 from public.sales_order_lines sol
    where sol.sales_order_id = v_so.id and sol.qty_delivered < sol.qty_ordered
  ) into v_any_open;

  update public.sales_orders
  set status = case when v_any_open then 'partially_delivered' else 'delivered' end
  where id = v_so.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_so.tenant_id, coalesce(v_so.branch_id, v_wh.branch_id), v_actor, 'tenant',
    'sales.delivery_posted', 'delivery_note', v_dn_id,
    jsonb_build_object('delivery_number', v_dn_num, 'sales_order_id', v_so.id, 'total_cogs', v_total_cogs)
  );

  return query select v_dn_id, v_dn_num, v_je_id, v_total_cogs;
end;
$$;

revoke all on function public.post_sales_delivery_note(uuid, uuid, date, jsonb, text) from public, anon;
grant execute on function public.post_sales_delivery_note(uuid, uuid, date, jsonb, text) to authenticated, service_role;

-- Update post_sales_invoice(uuid) to support stock_fulfilled_via_delivery without double-deducting stock or double-posting COGS
create or replace function public.post_sales_invoice(p_invoice_id uuid)
returns table (
  invoice_id uuid,
  invoice_number text,
  journal_entry_id uuid,
  journal_entry_number text,
  grand_total numeric,
  total_cogs numeric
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
  v_gl_cogs numeric(18, 4) := 0;
  v_so_open boolean;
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

  for v_line in
    select l.*, i.item_type, i.sku
    from public.sales_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.sales_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    v_line_count := v_line_count + 1;
    if not coalesce(v_inv.stock_fulfilled_via_delivery, false)
       and v_line.item_type = 'stocked'
       and v_inv.warehouse_id is null then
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

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'SINV', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_inv_num := format('SINV-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_inv.tenant_id, v_fy.id, 'JE', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  for v_line in
    select l.*, i.item_type
    from public.sales_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.sales_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    if coalesce(v_inv.stock_fulfilled_via_delivery, false) then
      v_total_cogs := v_total_cogs + coalesce(v_line.cogs_total, 0);
    elsif v_line.item_type = 'stocked' then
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
      v_gl_cogs := v_gl_cogs + v_mov.effective_total_cost;
    end if;

    if v_line.sales_order_line_id is not null then
      update public.sales_order_lines
      set qty_invoiced = qty_invoiced + v_line.qty
      where id = v_line.sales_order_line_id and tenant_id = v_inv.tenant_id;
    end if;
  end loop;

  if v_gl_cogs > 0 and (v_inv.cogs_gl_account_id is null or v_inv.inventory_gl_account_id is null) then
    raise exception 'COGS and Inventory GL accounts are required to post stocked sales invoices (IAS 2).'
      using errcode = '22023';
  end if;

  v_total_je_debit := round(v_base_grand + v_gl_cogs, 4);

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

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
    currency_code, exchange_rate, debit, credit
  )
  values (
    v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.receivable_gl_account_id, v_inv.branch_id,
    format('ذمم مبيعات %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, v_grand_total, 0
  );
  v_je_line_no := v_je_line_no + 1;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
    currency_code, exchange_rate, debit, credit
  )
  values (
    v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.sales_gl_account_id, v_inv.branch_id,
    format('إيرادات مبيعات %s', v_inv_num), v_inv.currency_code, v_inv.exchange_rate, 0, v_subtotal
  );
  v_je_line_no := v_je_line_no + 1;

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

  if v_gl_cogs > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_inv.tenant_id, v_je_id, v_je_line_no, v_inv.cogs_gl_account_id, v_inv.branch_id, format('تكلفة البضاعة المباعة %s', v_inv_num), v_gl_cogs, 0),
      (v_inv.tenant_id, v_je_id, v_je_line_no + 1, v_inv.inventory_gl_account_id, v_inv.branch_id, format('صرف مخزون مبيعات %s', v_inv_num), 0, v_gl_cogs);
  end if;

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

  if v_inv.sales_order_id is not null then
    select exists (
      select 1 from public.sales_order_lines sol
      where sol.sales_order_id = v_inv.sales_order_id
        and (sol.qty_invoiced < sol.qty_ordered or sol.qty_delivered < sol.qty_ordered)
    ) into v_so_open;
    if not v_so_open then
      update public.sales_orders set status = 'invoiced' where id = v_inv.sales_order_id;
    end if;
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_inv.branch_id, v_actor_id, 'tenant',
    'sales.invoice_posted', 'sales_invoice', v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv_num, 'journal_entry_id', v_je_id,
      'grand_total', v_grand_total, 'total_cogs', v_total_cogs,
      'stock_fulfilled_via_delivery', coalesce(v_inv.stock_fulfilled_via_delivery, false)
    )
  );

  return query select v_inv.id, v_inv_num, v_je_id, v_je_num, v_grand_total, v_total_cogs;
end;
$$;

revoke all on function public.post_sales_invoice(uuid) from public, anon;
grant execute on function public.post_sales_invoice(uuid) to authenticated, service_role;

create or replace function public.create_and_post_invoice_from_delivery(
  p_delivery_note_id uuid,
  p_invoice_date date,
  p_due_date date,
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
  v_dn record;
  v_so record;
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
  select * into v_dn from public.delivery_notes where id = p_delivery_note_id for update;
  if v_dn is null then
    raise exception 'Delivery note not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_dn.tenant_id, 'sales.post') then
    raise exception 'Unauthorized: sales.post permission is required.' using errcode = '42501';
  end if;
  if exists (select 1 from public.sales_invoices where delivery_note_id = v_dn.id and status = 'posted' and document_type = 'invoice') then
    raise exception 'An active posted invoice already exists for delivery note %.', v_dn.delivery_number using errcode = '23505';
  end if;

  select * into v_so from public.sales_orders where id = v_dn.sales_order_id;

  perform set_config('mk_erp.invoice_internal', 'on', true);
  insert into public.sales_invoices (
    id, tenant_id, document_type, payment_mode, invoice_date, due_date,
    customer_id, branch_id, warehouse_id, sales_order_id, delivery_note_id,
    stock_fulfilled_via_delivery, receivable_gl_account_id, sales_gl_account_id,
    tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id,
    currency_code, exchange_rate, reference_number, status, created_by
  )
  values (
    v_inv_id, v_dn.tenant_id, 'invoice', coalesce(nullif(p_payment_mode, ''), 'credit'), p_invoice_date, coalesce(p_due_date, p_invoice_date),
    v_dn.customer_id, v_dn.branch_id, v_dn.warehouse_id, v_dn.sales_order_id, v_dn.id,
    true, v_so.receivable_gl_account_id, v_so.sales_gl_account_id,
    v_so.tax_gl_account_id, v_so.cogs_gl_account_id, v_so.inventory_gl_account_id,
    v_so.currency_code, v_so.exchange_rate, v_dn.delivery_number, 'draft', v_actor
  );
  perform set_config('mk_erp.invoice_internal', 'off', true);

  for v_line in
    select dnl.*, sol.description, sol.unit_price, sol.discount_amount as sol_disc, sol.qty_ordered as sol_qty, sol.tax_rate
    from public.delivery_note_lines dnl
    join public.sales_order_lines sol on sol.id = dnl.sales_order_line_id
    where dnl.delivery_note_id = v_dn.id and dnl.tenant_id = v_dn.tenant_id
    order by dnl.line_number
  loop
    v_disc := round(coalesce(v_line.sol_disc, 0) * (v_line.qty / nullif(v_line.sol_qty, 0)), 4);
    v_net := round(v_line.qty * v_line.unit_price - coalesce(v_disc, 0), 4);
    v_tax := round(v_net * (v_line.tax_rate / 100.0), 4);
    v_tot := round(v_net + v_tax, 4);

    v_sub := v_sub + v_net;
    v_dtot := v_dtot + coalesce(v_disc, 0);
    v_ttot := v_ttot + v_tax;
    v_gtot := v_gtot + v_tot;

    insert into public.sales_invoice_lines (
      tenant_id, sales_invoice_id, line_number, item_id, description,
      qty, unit_price, discount_amount, tax_rate, line_subtotal, line_tax, line_total,
      cogs_unit_cost, cogs_total, sales_order_line_id, delivery_note_line_id, lot_id
    )
    values (
      v_dn.tenant_id, v_inv_id, v_line.line_number, v_line.item_id, v_line.description,
      v_line.qty, v_line.unit_price, coalesce(v_disc, 0), v_line.tax_rate, v_net, v_tax, v_tot,
      v_line.cogs_unit_cost, v_line.cogs_total, v_line.sales_order_line_id, v_line.id, v_line.lot_id
    );
  end loop;

  perform set_config('mk_erp.invoice_internal', 'on', true);
  update public.sales_invoices
  set subtotal = v_sub, discount_total = v_dtot, tax_total = v_ttot, grand_total = v_gtot
  where id = v_inv_id;
  perform set_config('mk_erp.invoice_internal', 'off', true);

  select * into v_res from public.post_sales_invoice(v_inv_id);
  return query select v_res.invoice_id, v_res.invoice_number, v_res.journal_entry_id, v_res.grand_total;
end;
$$;

revoke all on function public.create_and_post_invoice_from_delivery(uuid, date, date, text) from public, anon;
grant execute on function public.create_and_post_invoice_from_delivery(uuid, date, date, text) to authenticated, service_role;

-- Partial Sales Return / Linked Credit Note
create or replace function public.post_partial_sales_return(
  p_delivery_note_id uuid,
  p_sales_invoice_id uuid,
  p_return_date date,
  p_lines jsonb,
  p_reason text
)
returns table (
  out_credit_note_id uuid,
  out_inventory_je_id uuid,
  out_revenue_je_id uuid,
  out_returned_total numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_dn record;
  v_orig_inv record;
  v_period record;
  v_fy record;
  v_elem jsonb;
  v_dnl record;
  v_sil record;
  v_item record;
  v_mov record;
  v_rqty numeric(18, 4);
  v_ret_cogs numeric(18, 4) := 0;
  v_inv_je_id uuid;
  v_rev_je_id uuid;
  v_cn_id uuid;
  v_inv_je_num text;
  v_rev_je_num text;
  v_cn_num text;
  v_seq bigint;
  v_ret_sub numeric(18, 4) := 0;
  v_ret_tax numeric(18, 4) := 0;
  v_ret_grand numeric(18, 4) := 0;
  v_base_ret_grand numeric(18, 4) := 0;
  v_line_sub numeric(18, 4);
  v_line_tax numeric(18, 4);
  v_line_tot numeric(18, 4);
  v_je_line_no integer := 1;
  v_line_no integer := 0;
  v_now timestamptz := now();
  v_cn_lines jsonb := '[]'::jsonb;
  v_any_open_ret boolean;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required for sales return.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'At least one return line is required.' using errcode = '22023';
  end if;

  select * into v_dn from public.delivery_notes where id = p_delivery_note_id for update;
  if v_dn is null then
    raise exception 'Delivery note not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_dn.tenant_id, 'sales.reverse') then
    raise exception 'Unauthorized: sales.reverse permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_dn.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_dn.tenant_id and p_return_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Return date (%) is not within an open fiscal period.', p_return_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_dn.tenant_id;

  if p_sales_invoice_id is not null then
    select * into v_orig_inv from public.sales_invoices
    where id = p_sales_invoice_id and tenant_id = v_dn.tenant_id and status = 'posted'
    for update;
    if v_orig_inv is null then
      raise exception 'Original posted sales invoice not found.' using errcode = 'P0002';
    end if;
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    v_rqty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    if v_rqty <= 0 then
      continue;
    end if;

    select * into v_dnl from public.delivery_note_lines
    where id = (v_elem ->> 'delivery_note_line_id')::uuid and delivery_note_id = v_dn.id and tenant_id = v_dn.tenant_id
    for update;
    if v_dnl is null then
      raise exception 'Delivery note line not found.' using errcode = 'P0002';
    end if;
    if v_rqty > (v_dnl.qty - v_dnl.qty_returned) then
      raise exception 'Return qty (%) exceeds remaining returnable qty (%).', v_rqty, (v_dnl.qty - v_dnl.qty_returned) using errcode = '22023';
    end if;

    select * into v_item from public.items where id = v_dnl.item_id;
    if v_item.item_type = 'stocked' then
      select * into v_mov from public._apply_stock_movement(
        v_dn.tenant_id, v_dn.warehouse_id, v_dnl.item_id, p_return_date,
        'sales_return', v_rqty, v_dnl.cogs_unit_cost, 'sales', v_dn.id, null, v_dn.delivery_number,
        trim(p_reason), v_actor
      );
      v_ret_cogs := v_ret_cogs + v_mov.effective_total_cost;
      if v_dnl.lot_id is not null then
        update public.inventory_lots set qty_on_hand = qty_on_hand + v_rqty where id = v_dnl.lot_id;
      end if;
    end if;

    update public.delivery_note_lines
    set qty_returned = qty_returned + v_rqty
    where id = v_dnl.id;

    if v_orig_inv is not null then
      select * into v_sil from public.sales_invoice_lines sil
      where sil.sales_invoice_id = v_orig_inv.id
        and (sil.delivery_note_line_id = v_dnl.id or sil.item_id = v_dnl.item_id)
      limit 1;
      if v_sil is not null then
        v_line_sub := round(v_sil.line_subtotal * (v_rqty / nullif(v_sil.qty, 0)), 4);
        v_line_tax := round(v_sil.line_tax * (v_rqty / nullif(v_sil.qty, 0)), 4);
        v_line_tot := round(v_line_sub + v_line_tax, 4);
        v_ret_sub := v_ret_sub + v_line_sub;
        v_ret_tax := v_ret_tax + v_line_tax;
        v_ret_grand := v_ret_grand + v_line_tot;

        v_cn_lines := v_cn_lines || jsonb_build_array(jsonb_build_object(
          'line_number', v_line_no, 'item_id', v_dnl.item_id, 'description', v_sil.description,
          'qty', v_rqty, 'unit_price', v_sil.unit_price, 'tax_rate', v_sil.tax_rate,
          'line_subtotal', v_line_sub, 'line_tax', v_line_tax, 'line_total', v_line_tot,
          'cogs_unit_cost', v_dnl.cogs_unit_cost, 'cogs_total', round(v_rqty * v_dnl.cogs_unit_cost, 4),
          'delivery_note_line_id', v_dnl.id
        ));
      end if;
    end if;
  end loop;

  if v_ret_cogs > 0 then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_dn.tenant_id, v_fy.id, 'JE', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;
    v_inv_je_num := format('JE-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

    perform set_config('mk_erp.posting_internal', 'on', true);
    insert into public.journal_entries (
      tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
      source_module, status, total_debit, total_credit,
      created_by, approved_by, approved_at, posted_by, posted_at
    )
    values (
      v_dn.tenant_id, v_period.id, v_inv_je_num, p_return_date,
      format('رد مخزون مرتجع تسليم %s — %s', v_dn.delivery_number, trim(p_reason)),
      v_dn.delivery_number, 'sales', 'posted', v_ret_cogs, v_ret_cogs,
      v_actor, v_actor, v_now, v_actor, v_now
    )
    returning id into v_inv_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_dn.tenant_id, v_inv_je_id, 1, v_dn.inventory_gl_account_id, v_dn.branch_id, format('استرداد مخزون %s', v_dn.delivery_number), v_ret_cogs, 0),
      (v_dn.tenant_id, v_inv_je_id, 2, v_dn.cogs_gl_account_id, v_dn.branch_id, format('عكس تكلفة مبيعات %s', v_dn.delivery_number), 0, v_ret_cogs);
    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  if v_orig_inv is not null and v_ret_grand > 0 then
    v_cn_id := gen_random_uuid();
    v_base_ret_grand := round(v_ret_grand * v_orig_inv.exchange_rate, 4);

    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_dn.tenant_id, v_fy.id, 'SRET', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;
    v_cn_num := format('SRET-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_dn.tenant_id, v_fy.id, 'JE', 1)
    on conflict on constraint uq_journal_sequences_tenant_year_prefix
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;
    v_rev_je_num := format('JE-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

    perform set_config('mk_erp.posting_internal', 'on', true);
    perform set_config('mk_erp.invoice_internal', 'on', true);

    insert into public.journal_entries (
      tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
      source_module, status, total_debit, total_credit,
      created_by, approved_by, approved_at, posted_by, posted_at
    )
    values (
      v_dn.tenant_id, v_period.id, v_rev_je_num, p_return_date,
      format('إشعار دائن مبيعات %s لأصل %s', v_cn_num, v_orig_inv.invoice_number),
      v_cn_num, 'sales', 'posted', v_base_ret_grand, v_base_ret_grand,
      v_actor, v_actor, v_now, v_actor, v_now
    )
    returning id into v_rev_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
      currency_code, exchange_rate, debit, credit
    )
    values (
      v_dn.tenant_id, v_rev_je_id, v_je_line_no, v_orig_inv.sales_gl_account_id, v_orig_inv.branch_id,
      format('مردودات مبيعات %s', v_cn_num), v_orig_inv.currency_code, v_orig_inv.exchange_rate, v_ret_sub, 0
    );
    v_je_line_no := v_je_line_no + 1;

    if v_ret_tax > 0 and v_orig_inv.tax_gl_account_id is not null then
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
        currency_code, exchange_rate, debit, credit
      )
      values (
        v_dn.tenant_id, v_rev_je_id, v_je_line_no, v_orig_inv.tax_gl_account_id, v_orig_inv.branch_id,
        format('عكس ضريبة مبيعات %s', v_cn_num), v_orig_inv.currency_code, v_orig_inv.exchange_rate, v_ret_tax, 0
      );
      v_je_line_no := v_je_line_no + 1;
    end if;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description,
      currency_code, exchange_rate, debit, credit
    )
    values (
      v_dn.tenant_id, v_rev_je_id, v_je_line_no, v_orig_inv.receivable_gl_account_id, v_orig_inv.branch_id,
      format('تخفيض ذمم عميل %s', v_cn_num), v_orig_inv.currency_code, v_orig_inv.exchange_rate, 0, v_ret_grand
    );

    insert into public.sales_invoices (
      id, tenant_id, invoice_number, document_type, payment_mode, invoice_date, due_date,
      customer_id, branch_id, warehouse_id, sales_order_id, delivery_note_id, original_invoice_id,
      stock_fulfilled_via_delivery, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id,
      cogs_gl_account_id, inventory_gl_account_id, currency_code, exchange_rate,
      subtotal, discount_total, tax_total, grand_total, total_cogs, status, journal_entry_id,
      notes, created_by, posted_by, posted_at
    )
    values (
      v_cn_id, v_dn.tenant_id, v_cn_num, 'return', v_orig_inv.payment_mode, p_return_date, p_return_date,
      v_orig_inv.customer_id, v_orig_inv.branch_id, v_dn.warehouse_id, v_dn.sales_order_id, v_dn.id, v_orig_inv.id,
      true, v_orig_inv.receivable_gl_account_id, v_orig_inv.sales_gl_account_id, v_orig_inv.tax_gl_account_id,
      v_orig_inv.cogs_gl_account_id, v_orig_inv.inventory_gl_account_id, v_orig_inv.currency_code, v_orig_inv.exchange_rate,
      v_ret_sub, 0, v_ret_tax, v_ret_grand, v_ret_cogs, 'posted', v_rev_je_id,
      trim(p_reason), v_actor, v_actor, v_now
    );

    insert into public.sales_invoice_lines (
      tenant_id, sales_invoice_id, line_number, item_id, description, qty, unit_price,
      discount_amount, tax_rate, line_subtotal, line_tax, line_total,
      cogs_unit_cost, cogs_total, delivery_note_line_id
    )
    select
      v_dn.tenant_id, v_cn_id, (x ->> 'line_number')::integer, (x ->> 'item_id')::uuid, x ->> 'description',
      (x ->> 'qty')::numeric, (x ->> 'unit_price')::numeric, 0, (x ->> 'tax_rate')::numeric,
      (x ->> 'line_subtotal')::numeric, (x ->> 'line_tax')::numeric, (x ->> 'line_total')::numeric,
      (x ->> 'cogs_unit_cost')::numeric, (x ->> 'cogs_total')::numeric, (x ->> 'delivery_note_line_id')::uuid
    from jsonb_array_elements(v_cn_lines) x;

    if v_orig_inv.payment_mode = 'credit' then
      insert into public.party_ledger_entries (
        tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
        source_type, source_id, journal_entry_id, reference_number, description, debit, credit
      )
      values (
        v_dn.tenant_id, 'customer', v_orig_inv.customer_id, v_orig_inv.branch_id,
        p_return_date, p_return_date, 'credit_note', v_cn_id, v_rev_je_id, v_cn_num,
        format('إشعار دائن %s (مرجع %s)', v_cn_num, v_orig_inv.invoice_number), 0, v_base_ret_grand
      );
    end if;

    perform set_config('mk_erp.invoice_internal', 'off', true);
    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  select exists (
    select 1 from public.delivery_note_lines dnl
    where dnl.delivery_note_id = v_dn.id and dnl.qty_returned < dnl.qty
  ) into v_any_open_ret;

  update public.delivery_notes
  set status = case when v_any_open_ret then 'partially_returned' else 'returned' end
  where id = v_dn.id;

  return query select v_cn_id, v_inv_je_id, v_rev_je_id, v_ret_grand;
end;
$$;

revoke all on function public.post_partial_sales_return(uuid, uuid, date, jsonb, text) from public, anon;
grant execute on function public.post_partial_sales_return(uuid, uuid, date, jsonb, text) to authenticated, service_role;