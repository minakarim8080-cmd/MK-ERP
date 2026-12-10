-- ============================================================================
-- MK ERP — Phase 7: Inventory & Warehouses
-- Migration 0015: IAS 2 Weighted Average Engine, Transfers, Stocktaking & Valuation
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Core Internal Helper: Apply Perpetual Stock Movement & Compute IAS 2 WAC
--    Always locks (warehouse_id, item_id) FOR UPDATE to guarantee concurrency safety.
-- ----------------------------------------------------------------------------
create or replace function public._apply_stock_movement(
  p_tenant_id uuid,
  p_warehouse_id uuid,
  p_item_id uuid,
  p_movement_date date,
  p_movement_type text,
  p_qty numeric(18, 4),
  p_unit_cost numeric(18, 4),
  p_source_module text,
  p_source_document_id uuid,
  p_journal_entry_id uuid,
  p_reference_number text,
  p_notes text,
  p_actor_id uuid
)
returns table (
  movement_id uuid,
  effective_unit_cost numeric(18, 4),
  effective_total_cost numeric(18, 4),
  balance_qty_after numeric(18, 4),
  avg_cost_after numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wh record;
  v_item record;
  v_bal record;
  v_is_inbound boolean;
  v_old_qty numeric(18, 4) := 0;
  v_old_avg numeric(18, 4) := 0;
  v_old_val numeric(18, 4) := 0;
  v_eff_unit_cost numeric(18, 4);
  v_eff_total_cost numeric(18, 4);
  v_new_qty numeric(18, 4);
  v_new_val numeric(18, 4);
  v_new_avg numeric(18, 4);
  v_mov_id uuid;
  v_mov_num text;
begin
  if p_qty is null or p_qty <= 0 then
    raise exception 'Movement quantity must be greater than zero.' using errcode = '22023';
  end if;

  select * into v_wh
  from public.warehouses
  where id = p_warehouse_id and tenant_id = p_tenant_id;

  if v_wh is null or not v_wh.is_active then
    raise exception 'Warehouse not found or inactive.' using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id and tenant_id = p_tenant_id;

  if v_item is null or not v_item.is_active then
    raise exception 'Item not found or inactive.' using errcode = '22023';
  end if;

  if v_item.item_type <> 'stocked' then
    raise exception 'Stock movements apply only to stocked inventory items (%).', v_item.sku
      using errcode = '22023';
  end if;

  -- Ensure balance row exists and lock it FOR UPDATE
  insert into public.inventory_balances (tenant_id, warehouse_id, item_id, qty_on_hand, avg_unit_cost, total_value)
  values (p_tenant_id, p_warehouse_id, p_item_id, 0, 0, 0)
  on conflict (warehouse_id, item_id) do nothing;

  select * into v_bal
  from public.inventory_balances
  where warehouse_id = p_warehouse_id and item_id = p_item_id
  for update;

  v_old_qty := v_bal.qty_on_hand;
  v_old_avg := v_bal.avg_unit_cost;
  v_old_val := v_bal.total_value;

  v_is_inbound := p_movement_type in (
    'opening_stock', 'purchase_receipt', 'sales_return', 'transfer_in', 'adjustment_in'
  );

  if v_is_inbound then
    v_eff_unit_cost := coalesce(p_unit_cost, v_old_avg, v_item.default_purchase_cost, 0);
    if v_eff_unit_cost < 0 then
      raise exception 'Inbound unit cost cannot be negative.' using errcode = '22023';
    end if;

    v_eff_total_cost := round(p_qty * v_eff_unit_cost, 4);
    v_new_qty := v_old_qty + p_qty;
    v_new_val := round(v_old_val + v_eff_total_cost, 4);

    -- IAS 2 Perpetual Weighted Average Cost recalculation
    if v_new_qty > 0 then
      v_new_avg := round(v_new_val / v_new_qty, 4);
    else
      v_new_avg := v_eff_unit_cost;
    end if;
  else
    -- Outbound: check stock availability unless warehouse explicitly allows negative stock
    if not v_wh.allow_negative_stock and v_old_qty < p_qty then
      raise exception 'Insufficient stock for item (%) in warehouse (%). Available: %, Requested: %.',
        v_item.sku, v_wh.code, v_old_qty, p_qty
        using errcode = '22023';
    end if;

    -- Outbound valued strictly at current Weighted Average Cost (IAS 2)
    v_eff_unit_cost := case
      when p_movement_type = 'purchase_return' and p_unit_cost is not null and p_unit_cost > 0 then p_unit_cost
      else v_old_avg
    end;
    v_eff_total_cost := round(p_qty * v_eff_unit_cost, 4);
    v_new_qty := v_old_qty - p_qty;

    if v_new_qty = 0 then
      v_new_val := 0;
      v_new_avg := v_old_avg;
    else
      v_new_val := round(greatest(v_old_val - v_eff_total_cost, 0), 4);
      v_new_avg := case when v_new_qty > 0 then round(v_new_val / v_new_qty, 4) else v_old_avg end;
    end if;
  end if;

  update public.inventory_balances
  set qty_on_hand = v_new_qty,
      avg_unit_cost = v_new_avg,
      total_value = v_new_val,
      updated_at = now()
  where warehouse_id = p_warehouse_id and item_id = p_item_id;

  v_mov_num := format('STK-%s-%s', to_char(p_movement_date, 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 6)));

  insert into public.inventory_movements (
    tenant_id, movement_number, movement_date, movement_type,
    warehouse_id, branch_id, item_id,
    qty_in, qty_out, unit_cost, total_cost,
    balance_qty_after, avg_cost_after,
    source_module, source_document_id, journal_entry_id,
    reference_number, notes, created_by
  )
  values (
    p_tenant_id, v_mov_num, p_movement_date, p_movement_type,
    p_warehouse_id, v_wh.branch_id, p_item_id,
    case when v_is_inbound then p_qty else 0 end,
    case when v_is_inbound then 0 else p_qty end,
    v_eff_unit_cost, v_eff_total_cost,
    v_new_qty, v_new_avg,
    p_source_module, p_source_document_id, p_journal_entry_id,
    p_reference_number, p_notes, p_actor_id
  )
  returning id into v_mov_id;

  return query
  select v_mov_id, v_eff_unit_cost, v_eff_total_cost, v_new_qty, v_new_avg;
end;
$$;

revoke all on function public._apply_stock_movement(uuid, uuid, uuid, date, text, numeric, numeric, text, uuid, uuid, text, text, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Stock Adjustment / Opening Stock RPC (Atomic Stock + Balanced GL Entry)
-- ----------------------------------------------------------------------------
create or replace function public.post_stock_adjustment(
  p_tenant_id uuid,
  p_warehouse_id uuid,
  p_item_id uuid,
  p_movement_date date,
  p_direction text, -- 'opening_stock' | 'adjustment_in' | 'adjustment_out'
  p_qty numeric(18, 4),
  p_unit_cost numeric(18, 4),
  p_offset_gl_account_id uuid,
  p_notes text default null
)
returns table (
  movement_id uuid,
  journal_entry_id uuid,
  entry_number text,
  total_cost numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_wh record;
  v_item record;
  v_inv_gl_id uuid;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_je_num text;
  v_je_id uuid;
  v_mov record;
  v_now timestamptz := now();
  v_is_in boolean;
begin
  if v_actor_id is null or not public.has_tenant_permission(p_tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.'
      using errcode = '42501';
  end if;

  if p_direction not in ('opening_stock', 'adjustment_in', 'adjustment_out') then
    raise exception 'Invalid adjustment direction: %', p_direction using errcode = '22023';
  end if;

  select * into v_wh from public.warehouses where id = p_warehouse_id and tenant_id = p_tenant_id;
  select * into v_item from public.items where id = p_item_id and tenant_id = p_tenant_id;

  if v_wh is null or v_item is null then
    raise exception 'Warehouse or item not found in tenant.' using errcode = 'P0002';
  end if;

  v_inv_gl_id := coalesce(v_item.inventory_gl_account_id, v_wh.inventory_gl_account_id);
  if v_inv_gl_id is null or p_offset_gl_account_id is null then
    raise exception 'Inventory GL account and Offset GL account are required for perpetual accounting.'
      using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_movement_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Adjustment date (%) does not fall within an open fiscal period.', p_movement_date
      using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = p_tenant_id;

  -- Apply stock movement first to lock & calculate exact IAS 2 cost
  select * into v_mov
  from public._apply_stock_movement(
    p_tenant_id, p_warehouse_id, p_item_id, p_movement_date, p_direction,
    p_qty, p_unit_cost, 'inventory', null, null, null, p_notes, v_actor_id
  );

  if v_mov.effective_total_cost > 0 then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (p_tenant_id, v_fy.id, 'JE', 1)
    on conflict (tenant_id, fiscal_year_id, prefix)
    do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
    returning last_number into v_seq;

    v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));
    v_is_in := p_direction in ('opening_stock', 'adjustment_in');

    perform set_config('mk_erp.posting_internal', 'on', true);

    insert into public.journal_entries (
      tenant_id, fiscal_period_id, entry_number, entry_date, description,
      source_module, status, total_debit, total_credit,
      created_by, approved_by, approved_at, posted_by, posted_at
    )
    values (
      p_tenant_id, v_period.id, v_je_num, p_movement_date,
      format('تسوية مخزنية (%s) — %s (%s)', p_direction, v_item.name_ar, v_wh.name_ar),
      case when p_direction = 'opening_stock' then 'opening_balance' else 'inventory' end,
      'posted', v_mov.effective_total_cost, v_mov.effective_total_cost,
      v_actor_id, v_actor_id, v_now, v_actor_id, v_now
    )
    returning id into v_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (
        p_tenant_id, v_je_id, 1,
        case when v_is_in then v_inv_gl_id else p_offset_gl_account_id end,
        v_wh.branch_id, coalesce(p_notes, v_item.name_ar), v_mov.effective_total_cost, 0
      ),
      (
        p_tenant_id, v_je_id, 2,
        case when v_is_in then p_offset_gl_account_id else v_inv_gl_id end,
        v_wh.branch_id, coalesce(p_notes, v_item.name_ar), 0, v_mov.effective_total_cost
      );

    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_wh.branch_id, v_actor_id, 'tenant',
    'inventory.stock_adjustment_posted', 'inventory_movement', v_mov.movement_id,
    jsonb_build_object(
      'direction', p_direction, 'sku', v_item.sku, 'qty', p_qty,
      'total_cost', v_mov.effective_total_cost, 'journal_entry_id', v_je_id
    )
  );

  return query select v_mov.movement_id, v_je_id, v_je_num, v_mov.effective_total_cost;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Atomic Inter-Warehouse / Inter-Branch Transfer RPC (IAS 2 + Branch GL Sync)
-- ----------------------------------------------------------------------------
create or replace function public.post_stock_transfer(
  p_tenant_id uuid,
  p_source_warehouse_id uuid,
  p_destination_warehouse_id uuid,
  p_item_id uuid,
  p_transfer_date date,
  p_qty numeric(18, 4),
  p_notes text default null
)
returns table (
  out_movement_id uuid,
  in_movement_id uuid,
  journal_entry_id uuid,
  unit_cost numeric(18, 4),
  total_cost numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_src_wh record;
  v_dst_wh record;
  v_item record;
  v_out record;
  v_in record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_je_num text;
  v_je_id uuid;
  v_src_gl uuid;
  v_dst_gl uuid;
  v_now timestamptz := now();
begin
  if v_actor_id is null or not public.has_tenant_permission(p_tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.'
      using errcode = '42501';
  end if;

  if p_source_warehouse_id = p_destination_warehouse_id then
    raise exception 'Source and destination warehouses must be different.' using errcode = '22023';
  end if;

  select * into v_src_wh from public.warehouses where id = p_source_warehouse_id and tenant_id = p_tenant_id;
  select * into v_dst_wh from public.warehouses where id = p_destination_warehouse_id and tenant_id = p_tenant_id;
  select * into v_item from public.items where id = p_item_id and tenant_id = p_tenant_id;

  if v_src_wh is null or v_dst_wh is null or v_item is null then
    raise exception 'Warehouse or item not found within tenant.' using errcode = 'P0002';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_transfer_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Transfer date (%) does not fall within an open fiscal period.', p_transfer_date
      using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = p_tenant_id;

  -- Issue from source warehouse at its current IAS 2 Weighted Average Cost
  select * into v_out
  from public._apply_stock_movement(
    p_tenant_id, p_source_warehouse_id, p_item_id, p_transfer_date, 'transfer_out',
    p_qty, null, 'inventory', null, null, null,
    coalesce(p_notes, format('تحويل إلى %s', v_dst_wh.name_ar)), v_actor_id
  );

  -- Receive into destination warehouse at exact issued unit cost (recalculates dest WAC)
  select * into v_in
  from public._apply_stock_movement(
    p_tenant_id, p_destination_warehouse_id, p_item_id, p_transfer_date, 'transfer_in',
    p_qty, v_out.effective_unit_cost, 'inventory', v_out.movement_id, null, null,
    coalesce(p_notes, format('تحويل من %s', v_src_wh.name_ar)), v_actor_id
  );

  -- Post inter-branch GL reclassification journal when branches or inventory GL accounts differ
  v_src_gl := coalesce(v_src_wh.inventory_gl_account_id, v_item.inventory_gl_account_id);
  v_dst_gl := coalesce(v_dst_wh.inventory_gl_account_id, v_item.inventory_gl_account_id);

  if v_out.effective_total_cost > 0
     and v_src_gl is not null
     and v_dst_gl is not null
     and (v_src_wh.branch_id is distinct from v_dst_wh.branch_id or v_src_gl is distinct from v_dst_gl)
  then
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
      p_tenant_id, v_period.id, v_je_num, p_transfer_date,
      format('تحويل مخزني (%s) من %s إلى %s', v_item.name_ar, v_src_wh.name_ar, v_dst_wh.name_ar),
      'inventory', 'posted', v_out.effective_total_cost, v_out.effective_total_cost,
      v_actor_id, v_actor_id, v_now, v_actor_id, v_now
    )
    returning id into v_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (p_tenant_id, v_je_id, 1, v_dst_gl, v_dst_wh.branch_id, v_dst_wh.name_ar, v_out.effective_total_cost, 0),
      (p_tenant_id, v_je_id, 2, v_src_gl, v_src_wh.branch_id, v_src_wh.name_ar, 0, v_out.effective_total_cost);

    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_src_wh.branch_id, v_actor_id, 'tenant',
    'inventory.transfer_posted', 'inventory_movement', v_out.movement_id,
    jsonb_build_object(
      'sku', v_item.sku, 'qty', p_qty, 'unit_cost', v_out.effective_unit_cost,
      'from_warehouse', v_src_wh.code, 'to_warehouse', v_dst_wh.code,
      'journal_entry_id', v_je_id
    )
  );

  return query
  select v_out.movement_id, v_in.movement_id, v_je_id, v_out.effective_unit_cost, v_out.effective_total_cost;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Inventory Valuation & Low-Stock Alert Report RPC
-- ----------------------------------------------------------------------------
create or replace function public.get_inventory_valuation(
  p_tenant_id uuid,
  p_warehouse_id uuid default null,
  p_branch_id uuid default null
)
returns table (
  item_id uuid,
  sku text,
  barcode text,
  item_name_ar text,
  item_name_en text,
  warehouse_id uuid,
  warehouse_code text,
  warehouse_name_ar text,
  branch_name text,
  qty_on_hand numeric(18, 4),
  min_stock_level numeric(18, 4),
  is_low_stock boolean,
  avg_unit_cost numeric(18, 4),
  total_value numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'inventory.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: inventory.read permission is required.'
      using errcode = '42501';
  end if;

  return query
  select
    i.id,
    i.sku,
    i.barcode,
    i.name_ar,
    i.name_en,
    w.id,
    w.code,
    w.name_ar,
    coalesce(b.name_ar, b.name),
    ib.qty_on_hand,
    i.min_stock_level,
    (ib.qty_on_hand <= i.min_stock_level) as is_low_stock,
    ib.avg_unit_cost,
    ib.total_value
  from public.inventory_balances ib
  join public.items i on i.id = ib.item_id and i.tenant_id = ib.tenant_id
  join public.warehouses w on w.id = ib.warehouse_id and w.tenant_id = ib.tenant_id
  left join public.branches b on b.id = w.branch_id and b.tenant_id = w.tenant_id
  where ib.tenant_id = p_tenant_id
    and (p_warehouse_id is null or ib.warehouse_id = p_warehouse_id)
    and (p_branch_id is null or w.branch_id = p_branch_id)
  order by i.sku asc, w.code asc;
end;
$$;

revoke all on function public.post_stock_adjustment(uuid, uuid, uuid, date, text, numeric, numeric, uuid, text) from public, anon;
revoke all on function public.post_stock_transfer(uuid, uuid, uuid, uuid, date, numeric, text) from public, anon;
revoke all on function public.get_inventory_valuation(uuid, uuid, uuid) from public, anon;

grant execute on function public.post_stock_adjustment(uuid, uuid, uuid, date, text, numeric, numeric, uuid, text) to authenticated;
grant execute on function public.post_stock_transfer(uuid, uuid, uuid, uuid, date, numeric, text) to authenticated;
grant execute on function public.get_inventory_valuation(uuid, uuid, uuid) to authenticated;
