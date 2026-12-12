-- ============================================================================
-- MK ERP — Specialized Modules Wave 3: Manufacturing & WIP Costing Engine
-- Migration 0060: Work Centers, BOMs, Work Orders, Raw Material Issue (WIP),
--                 and Finished Goods Completion + IAS 2 GL Journals
-- ============================================================================

-- Ensure inventory_movements.source_module accepts 'manufacturing' if constrained
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.inventory_movements'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%source_module%'
      and pg_get_constraintdef(c.oid) not ilike '%manufacturing%'
  loop
    execute format('alter table public.inventory_movements drop constraint %I', v_con.conname);
    alter table public.inventory_movements
      add constraint chk_inv_movements_source_module
      check (source_module in (
        'manual', 'opening_stock', 'inventory', 'sales', 'purchases',
        'pos', 'stocktake', 'transfer', 'manufacturing'
      ));
  end loop;
end $$;

-- 1. Create / Update Work Center
create or replace function public.upsert_mrp_work_center(
  p_tenant_id uuid,
  p_work_center_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_branch_id uuid default null,
  p_cost_center_id uuid default null,
  p_hourly_labor_rate numeric default 0,
  p_hourly_overhead_rate numeric default 0,
  p_capacity_hours_per_day numeric default 8,
  p_is_active boolean default true
)
returns public.mrp_work_centers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_row public.mrp_work_centers%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 then
    raise exception 'Work center code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if p_cost_center_id is not null and not exists (
    select 1 from public.cost_centers cc
    where cc.id = p_cost_center_id and cc.tenant_id = p_tenant_id and cc.is_active = true
  ) then
    raise exception 'Invalid or inactive cost center.' using errcode = '22023';
  end if;

  if p_work_center_id is null then
    insert into public.mrp_work_centers (
      tenant_id, branch_id, cost_center_id, code, name_ar, name_en,
      hourly_labor_rate, hourly_overhead_rate, capacity_hours_per_day, is_active
    )
    values (
      p_tenant_id, p_branch_id, p_cost_center_id, v_code, v_name_ar, v_name_en,
      greatest(0, coalesce(p_hourly_labor_rate, 0)),
      greatest(0, coalesce(p_hourly_overhead_rate, 0)),
      greatest(0.5, coalesce(p_capacity_hours_per_day, 8)),
      coalesce(p_is_active, true)
    )
    returning * into v_row;
  else
    update public.mrp_work_centers
    set
      branch_id = p_branch_id,
      cost_center_id = p_cost_center_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      hourly_labor_rate = greatest(0, coalesce(p_hourly_labor_rate, hourly_labor_rate)),
      hourly_overhead_rate = greatest(0, coalesce(p_hourly_overhead_rate, hourly_overhead_rate)),
      capacity_hours_per_day = greatest(0.5, coalesce(p_capacity_hours_per_day, capacity_hours_per_day)),
      is_active = coalesce(p_is_active, is_active),
      updated_at = now()
    where id = p_work_center_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Work center not found.' using errcode = 'P0002';
    end if;
  end if;

  return v_row;
end;
$$;

-- 2. Create / Update Bill of Materials (BOM) with Component Lines
create or replace function public.upsert_mrp_bom_with_lines(
  p_tenant_id uuid,
  p_bom_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_finished_item_id uuid default null,
  p_default_work_center_id uuid default null,
  p_output_qty numeric default 1,
  p_routing_hours numeric default 0,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_bom_id uuid := p_bom_id;
  v_elem jsonb;
  v_line_no integer := 0;
  v_comp_id uuid;
  v_qty numeric(18, 4);
  v_scrap numeric(6, 2);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 or coalesce(p_output_qty, 0) <= 0 then
    raise exception 'BOM code, Arabic name, and positive output quantity are required.' using errcode = '22023';
  end if;

  if p_finished_item_id is null or not exists (
    select 1 from public.items i
    where i.id = p_finished_item_id and i.tenant_id = p_tenant_id and i.is_active = true and i.item_type = 'stocked'
  ) then
    raise exception 'Finished item must be an active stocked item in the active tenant.' using errcode = '22023';
  end if;

  if p_default_work_center_id is not null and not exists (
    select 1 from public.mrp_work_centers wc
    where wc.id = p_default_work_center_id and wc.tenant_id = p_tenant_id and wc.is_active = true
  ) then
    raise exception 'Selected work center is invalid or inactive.' using errcode = '22023';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'BOM must contain at least one raw material component line.' using errcode = '22023';
  end if;

  if v_bom_id is null then
    insert into public.mrp_boms (
      tenant_id, finished_item_id, default_work_center_id,
      code, name_ar, name_en, output_qty, routing_hours, notes, created_by
    )
    values (
      p_tenant_id, p_finished_item_id, p_default_work_center_id,
      v_code, v_name_ar, v_name_en, round(p_output_qty, 4), greatest(0, coalesce(p_routing_hours, 0)),
      nullif(trim(coalesce(p_notes, '')), ''), v_actor
    )
    returning id into v_bom_id;
  else
    update public.mrp_boms
    set
      finished_item_id = p_finished_item_id,
      default_work_center_id = p_default_work_center_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      output_qty = round(p_output_qty, 4),
      routing_hours = greatest(0, coalesce(p_routing_hours, 0)),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      version_number = version_number + 1,
      updated_at = now()
    where id = v_bom_id and tenant_id = p_tenant_id;

    if not found then
      raise exception 'BOM not found.' using errcode = 'P0002';
    end if;

    delete from public.mrp_bom_lines where bom_id = v_bom_id and tenant_id = p_tenant_id;
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    v_comp_id := (v_elem ->> 'component_item_id')::uuid;
    v_qty := round(coalesce((v_elem ->> 'qty_per_batch')::numeric, 0), 4);
    v_scrap := least(100, greatest(0, round(coalesce((v_elem ->> 'scrap_percent')::numeric, 0), 2)));

    if v_qty <= 0 then
      raise exception 'Component line % quantity must be greater than zero.', v_line_no using errcode = '22023';
    end if;

    if v_comp_id = p_finished_item_id then
      raise exception 'Finished item cannot be its own BOM component (circular reference).' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.items i
      where i.id = v_comp_id and i.tenant_id = p_tenant_id and i.is_active = true and i.item_type = 'stocked'
    ) then
      raise exception 'BOM component item on line % must be an active stocked item.', v_line_no using errcode = '22023';
    end if;

    insert into public.mrp_bom_lines (
      tenant_id, bom_id, line_number, component_item_id, qty_per_batch, scrap_percent, notes
    )
    values (
      p_tenant_id, v_bom_id, v_line_no, v_comp_id, v_qty, v_scrap,
      nullif(trim(coalesce(v_elem ->> 'notes', '')), '')
    );
  end loop;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'tenant', 'manufacturing.bom_upserted', 'mrp_bom', v_bom_id,
    jsonb_build_object('code', v_code, 'finished_item_id', p_finished_item_id, 'lines_count', v_line_no)
  );

  return v_bom_id;
end;
$$;

-- 3. Create Work Order & Explode BOM Materials
create or replace function public.create_mrp_work_order(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_bom_id uuid,
  p_wo_number text,
  p_order_date date,
  p_planned_qty numeric,
  p_raw_warehouse_id uuid,
  p_finished_warehouse_id uuid,
  p_wip_gl_account_id uuid,
  p_overhead_applied_gl_account_id uuid default null,
  p_finished_goods_gl_account_id uuid default null,
  p_work_center_id uuid default null,
  p_cost_center_id uuid default null,
  p_release_immediately boolean default true,
  p_notes text default null
)
returns public.mrp_work_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo_num text := upper(trim(coalesce(p_wo_number, '')));
  v_bom public.mrp_boms%rowtype;
  v_wc_id uuid;
  v_raw_wh public.warehouses%rowtype;
  v_fg_wh public.warehouses%rowtype;
  v_fg_item public.items%rowtype;
  v_fg_gl uuid;
  v_wo public.mrp_work_orders%rowtype;
  v_line record;
  v_line_no integer := 0;
  v_req_qty numeric(18, 4);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is null or not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized or missing branch.' using errcode = '42501';
  end if;

  if char_length(v_wo_num) < 2 or coalesce(p_planned_qty, 0) <= 0 then
    raise exception 'Work order number and positive planned quantity are required.' using errcode = '22023';
  end if;

  select * into v_bom from public.mrp_boms where id = p_bom_id and tenant_id = p_tenant_id and is_active = true;
  if not found then
    raise exception 'Active BOM not found.' using errcode = 'P0002';
  end if;

  select * into v_fg_item from public.items where id = v_bom.finished_item_id and tenant_id = p_tenant_id;
  select * into v_raw_wh from public.warehouses where id = p_raw_warehouse_id and tenant_id = p_tenant_id and is_active = true;
  if not found then
    raise exception 'Active raw material warehouse not found.' using errcode = 'P0002';
  end if;

  select * into v_fg_wh from public.warehouses where id = p_finished_warehouse_id and tenant_id = p_tenant_id and is_active = true;
  if not found then
    raise exception 'Active finished goods warehouse not found.' using errcode = 'P0002';
  end if;

  v_fg_gl := coalesce(p_finished_goods_gl_account_id, v_fg_item.inventory_gl_account_id, v_fg_wh.inventory_gl_account_id);

  if p_wip_gl_account_id is null or v_fg_gl is null then
    raise exception 'WIP and Finished Goods GL accounts are required.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.accounts a
    where a.id = p_wip_gl_account_id and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
  ) or not exists (
    select 1 from public.accounts a
    where a.id = v_fg_gl and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
  ) then
    raise exception 'Selected WIP/Finished Goods GL accounts must be active and postable.' using errcode = '22023';
  end if;

  v_wc_id := coalesce(p_work_center_id, v_bom.default_work_center_id);

  insert into public.mrp_work_orders (
    tenant_id, branch_id, cost_center_id, bom_id, finished_item_id, work_center_id,
    raw_warehouse_id, finished_warehouse_id, wip_gl_account_id, overhead_applied_gl_account_id,
    finished_goods_gl_account_id, wo_number, order_date, planned_qty, status,
    released_at, notes, created_by
  )
  values (
    p_tenant_id, p_branch_id, p_cost_center_id, v_bom.id, v_bom.finished_item_id, v_wc_id,
    p_raw_warehouse_id, p_finished_warehouse_id, p_wip_gl_account_id, p_overhead_applied_gl_account_id,
    v_fg_gl, v_wo_num, p_order_date, round(p_planned_qty, 4),
    case when coalesce(p_release_immediately, true) then 'released' else 'draft' end,
    case when coalesce(p_release_immediately, true) then now() else null end,
    nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  returning * into v_wo;

  for v_line in
    select * from public.mrp_bom_lines
    where bom_id = v_bom.id and tenant_id = p_tenant_id
    order by line_number
  loop
    v_line_no := v_line_no + 1;
    v_req_qty := round(
      (v_line.qty_per_batch / v_bom.output_qty) * p_planned_qty * (1 + (v_line.scrap_percent / 100.0)),
      4
    );

    insert into public.mrp_work_order_materials (
      tenant_id, work_order_id, line_number, component_item_id, planned_qty
    )
    values (
      p_tenant_id, v_wo.id, v_line_no, v_line.component_item_id, greatest(0.0001, v_req_qty)
    );
  end loop;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'manufacturing.work_order_created',
    'mrp_work_order', v_wo.id,
    jsonb_build_object('wo_number', v_wo.wo_number, 'planned_qty', v_wo.planned_qty, 'materials_count', v_line_no)
  );

  return v_wo;
end;
$$;

-- 4. Issue Raw Materials to WIP (Deducts Stock + Posts Balanced JE: Dr WIP / Cr Raw Inventory)
create or replace function public.issue_work_order_materials(
  p_work_order_id uuid,
  p_issue_date date default current_date
)
returns table (
  out_work_order_id uuid,
  out_total_material_cost numeric,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo public.mrp_work_orders%rowtype;
  v_raw_wh public.warehouses%rowtype;
  v_base_curr text := 'EGP';
  v_je_id uuid;
  v_line_no integer := 0;
  v_mat record;
  v_mov record;
  v_inv_gl uuid;
  v_line_cost numeric(18, 4);
  v_total_mat numeric(18, 4) := 0;
  v_mov_ids uuid[] := array[]::uuid[];
  v_cr_rows jsonb := '[]'::jsonb;
  v_cr_elem jsonb;
begin
  select * into v_wo from public.mrp_work_orders where id = p_work_order_id for update;
  if not found then
    raise exception 'Work order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_wo.tenant_id, 'manufacturing.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'inventory.movements.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: manufacturing.post, inventory.movements.post, and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_wo.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if not public.can_access_branch(v_wo.tenant_id, v_wo.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if v_wo.status not in ('draft', 'released') or v_wo.issue_journal_entry_id is not null then
    raise exception 'Work order (%) materials cannot be issued in status: %.', v_wo.wo_number, v_wo.status
      using errcode = '22023';
  end if;

  select * into v_raw_wh from public.warehouses where id = v_wo.raw_warehouse_id and tenant_id = v_wo.tenant_id;
  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_wo.tenant_id;

  for v_mat in
    select
      m.*,
      i.sku,
      i.name_ar as item_name_ar,
      i.inventory_gl_account_id as item_inv_gl
    from public.mrp_work_order_materials m
    join public.items i on i.id = m.component_item_id and i.tenant_id = m.tenant_id
    where m.work_order_id = v_wo.id
    order by m.line_number
    for update of m
  loop
    select * into v_mov from public._apply_stock_movement(
      v_wo.tenant_id,
      v_wo.raw_warehouse_id,
      v_mat.component_item_id,
      p_issue_date,
      'adjustment_out',
      v_mat.planned_qty,
      null,
      'manufacturing',
      v_wo.id,
      null,
      v_wo.wo_number,
      format('صرف خامات لأمر الإنتاج %s', v_wo.wo_number),
      v_actor
    );

    v_line_cost := round(v_mov.effective_total_cost, 2);
    v_inv_gl := coalesce(v_mat.item_inv_gl, v_raw_wh.inventory_gl_account_id);
    if v_line_cost > 0 and v_inv_gl is null then
      raise exception 'Inventory GL account is missing for raw material (%) and warehouse (%).', v_mat.sku, v_raw_wh.code
        using errcode = '22023';
    end if;

    update public.mrp_work_order_materials
    set
      issued_qty = v_mat.planned_qty,
      unit_cost = v_mov.effective_unit_cost,
      total_cost = v_line_cost,
      movement_id = v_mov.movement_id
    where id = v_mat.id;

    v_mov_ids := array_append(v_mov_ids, v_mov.movement_id);
    v_total_mat := round(v_total_mat + v_line_cost, 2);

    if v_line_cost > 0 then
      v_cr_rows := v_cr_rows || jsonb_build_array(jsonb_build_object(
        'account_id', v_inv_gl,
        'amount', v_line_cost,
        'label', format('صرف %s (%s)', v_mat.item_name_ar, v_mat.sku)
      ));
    end if;
  end loop;

  if v_total_mat > 0 then
    insert into public.journal_entries (
      tenant_id, entry_date, description, reference_number, source_module, created_by
    )
    values (
      v_wo.tenant_id,
      p_issue_date,
      format('صرف خامات للإنتاج تحت التشغيل — أمر %s', v_wo.wo_number),
      v_wo.wo_number,
      'manufacturing',
      v_actor
    )
    returning id into v_je_id;

    v_line_no := 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_wo.tenant_id, v_je_id, v_line_no, v_wo.wip_gl_account_id, v_wo.branch_id, v_wo.cost_center_id,
      format('تحميل خامات على الإنتاج تحت التشغيل — %s', v_wo.wo_number),
      v_base_curr, 1, v_total_mat, 0, v_total_mat, 0
    );

    for v_cr_elem in select * from jsonb_array_elements(v_cr_rows) loop
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, (v_cr_elem ->> 'account_id')::uuid,
        v_wo.branch_id, v_wo.cost_center_id, v_cr_elem ->> 'label',
        v_base_curr, 1, 0, (v_cr_elem ->> 'amount')::numeric, 0, (v_cr_elem ->> 'amount')::numeric
      );
    end loop;

    perform public.post_journal_entry(v_je_id);

    update public.inventory_movements
    set journal_entry_id = v_je_id
    where id = any(v_mov_ids);
  end if;

  update public.mrp_work_orders
  set
    status = 'materials_issued',
    actual_material_cost = v_total_mat,
    total_production_cost = v_total_mat,
    issue_journal_entry_id = v_je_id,
    issued_at = now(),
    updated_at = now()
  where id = v_wo.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_wo.tenant_id, v_wo.branch_id, v_actor, 'tenant', 'manufacturing.materials_issued',
    'mrp_work_order', v_wo.id,
    jsonb_build_object('wo_number', v_wo.wo_number, 'actual_material_cost', v_total_mat, 'journal_entry_id', v_je_id)
  );

  return query select v_wo.id, v_total_mat, v_je_id;
end;
$$;

-- 5. Complete Production Work Order (Receives Finished Goods + Absorbs Labor/OH + Clears WIP)
create or replace function public.complete_work_order(
  p_work_order_id uuid,
  p_completion_date date default current_date,
  p_actual_qty numeric default null,
  p_actual_labor_cost numeric default 0,
  p_actual_overhead_cost numeric default 0,
  p_lot_number text default null,
  p_expiry_date date default null
)
returns table (
  out_work_order_id uuid,
  out_unit_cost numeric,
  out_total_cost numeric,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo public.mrp_work_orders%rowtype;
  v_fg_item public.items%rowtype;
  v_base_curr text := 'EGP';
  v_qty numeric(18, 4);
  v_mat numeric(18, 4);
  v_labor numeric(18, 4) := greatest(0, round(coalesce(p_actual_labor_cost, 0), 2));
  v_oh numeric(18, 4) := greatest(0, round(coalesce(p_actual_overhead_cost, 0), 2));
  v_tot_cost numeric(18, 4);
  v_unit_cost numeric(18, 4);
  v_mov record;
  v_fg_val numeric(18, 4);
  v_applied_gl uuid;
  v_applied_amt numeric(18, 4);
  v_je_id uuid;
  v_line_no integer := 0;
  v_lot_num text := nullif(trim(coalesce(p_lot_number, '')), '');
begin
  select * into v_wo from public.mrp_work_orders where id = p_work_order_id for update;
  if not found then
    raise exception 'Work order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_wo.tenant_id, 'manufacturing.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'inventory.movements.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: manufacturing.post, inventory.movements.post, and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_wo.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_wo.status <> 'materials_issued' or v_wo.completion_journal_entry_id is not null then
    raise exception 'Work order (%) must have materials_issued status before completion.', v_wo.wo_number
      using errcode = '22023';
  end if;

  v_qty := round(coalesce(p_actual_qty, v_wo.planned_qty), 4);
  if v_qty <= 0 then
    raise exception 'Produced quantity must be greater than zero.' using errcode = '22023';
  end if;

  select * into v_fg_item from public.items where id = v_wo.finished_item_id and tenant_id = v_wo.tenant_id;

  v_mat := round(v_wo.actual_material_cost, 2);
  v_tot_cost := round(v_mat + v_labor + v_oh, 2);
  v_unit_cost := round(v_tot_cost / v_qty, 4);

  if (v_labor + v_oh) > 0 and v_wo.overhead_applied_gl_account_id is null then
    raise exception 'Overhead/Labor applied GL account is required when labor or overhead cost > 0.'
      using errcode = '22023';
  end if;

  select * into v_mov from public._apply_stock_movement(
    v_wo.tenant_id,
    v_wo.finished_warehouse_id,
    v_wo.finished_item_id,
    p_completion_date,
    'adjustment_in',
    v_qty,
    v_unit_cost,
    'manufacturing',
    v_wo.id,
    null,
    v_wo.wo_number,
    format('استلام منتج تام (%s) من أمر الإنتاج %s', v_fg_item.sku, v_wo.wo_number),
    v_actor
  );

  if v_lot_num is not null then
    insert into public.inventory_lots (
      tenant_id, warehouse_id, item_id, lot_number, expiry_date, qty_on_hand, unit_cost, notes
    )
    values (
      v_wo.tenant_id, v_wo.finished_warehouse_id, v_wo.finished_item_id,
      v_lot_num, p_expiry_date, v_qty, v_unit_cost,
      format('دفعة إنتاج أمر %s', v_wo.wo_number)
    )
    on conflict on constraint uq_inv_lots_tenant_wh_item_lot
    do update set
      qty_on_hand = public.inventory_lots.qty_on_hand + excluded.qty_on_hand,
      unit_cost = excluded.unit_cost,
      updated_at = now();
  end if;

  v_fg_val := round(v_mov.effective_total_cost, 2);
  v_applied_gl := coalesce(v_wo.overhead_applied_gl_account_id, v_wo.wip_gl_account_id);
  v_applied_amt := round(v_fg_val - v_mat, 2);

  if v_fg_val > 0 then
    select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
    from public.tenants where id = v_wo.tenant_id;

    insert into public.journal_entries (
      tenant_id, entry_date, description, reference_number, source_module, created_by
    )
    values (
      v_wo.tenant_id,
      p_completion_date,
      format('استلام إنتاج تام وإقفال WIP — أمر %s (%s)', v_wo.wo_number, v_fg_item.name_ar),
      v_wo.wo_number,
      'manufacturing',
      v_actor
    )
    returning id into v_je_id;

    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_wo.tenant_id, v_je_id, v_line_no, v_wo.finished_goods_gl_account_id,
      v_wo.branch_id, v_wo.cost_center_id,
      format('إضافة مخزون منتج تام (%s × %s)', v_qty, v_fg_item.name_ar),
      v_base_curr, 1, v_fg_val, 0, v_fg_val, 0
    );

    if v_applied_amt < 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, v_applied_gl,
        v_wo.branch_id, v_wo.cost_center_id,
        format('فرق تقريب تكلفة تصنيع — %s', v_wo.wo_number),
        v_base_curr, 1, abs(v_applied_amt), 0, abs(v_applied_amt), 0
      );
    end if;

    if v_mat > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, v_wo.wip_gl_account_id,
        v_wo.branch_id, v_wo.cost_center_id,
        format('إقفال حساب الإنتاج تحت التشغيل (WIP) — %s', v_wo.wo_number),
        v_base_curr, 1, 0, v_mat, 0, v_mat
      );
    end if;

    if v_applied_amt > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, v_applied_gl,
        v_wo.branch_id, v_wo.cost_center_id,
        format('تكاليف عمالة وتكاليف صناعية محمّلة — %s', v_wo.wo_number),
        v_base_curr, 1, 0, v_applied_amt, 0, v_applied_amt
      );
    end if;

    perform public.post_journal_entry(v_je_id);

    update public.inventory_movements
    set journal_entry_id = v_je_id
    where id = v_mov.movement_id;
  end if;

  update public.mrp_work_orders
  set
    status = 'completed',
    produced_qty = v_qty,
    actual_labor_cost = v_labor,
    actual_overhead_cost = v_oh,
    total_production_cost = v_fg_val,
    unit_production_cost = v_unit_cost,
    completion_journal_entry_id = v_je_id,
    completed_at = now(),
    updated_at = now()
  where id = v_wo.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_wo.tenant_id, v_wo.branch_id, v_actor, 'tenant', 'manufacturing.work_order_completed',
    'mrp_work_order', v_wo.id,
    jsonb_build_object(
      'wo_number', v_wo.wo_number,
      'produced_qty', v_qty,
      'unit_production_cost', v_unit_cost,
      'total_production_cost', v_fg_val,
      'journal_entry_id', v_je_id
    )
  );

  return query select v_wo.id, v_unit_cost, v_fg_val, v_je_id;
end;
$$;

-- 6. Cancel Unissued Work Order
create or replace function public.cancel_mrp_work_order(p_work_order_id uuid)
returns public.mrp_work_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo public.mrp_work_orders%rowtype;
  v_updated public.mrp_work_orders%rowtype;
begin
  select * into v_wo from public.mrp_work_orders where id = p_work_order_id for update;
  if not found then
    raise exception 'Work order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_wo.tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if v_wo.status not in ('draft', 'released') then
    raise exception 'Only draft or released work orders can be cancelled.' using errcode = '22023';
  end if;

  update public.mrp_work_orders
  set status = 'cancelled', updated_at = now()
  where id = p_work_order_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.upsert_mrp_work_center(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.upsert_mrp_work_center(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, numeric, boolean) to authenticated, service_role;

revoke all on function public.upsert_mrp_bom_with_lines(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, text, jsonb) from public, anon;
grant execute on function public.upsert_mrp_bom_with_lines(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, text, jsonb) to authenticated, service_role;

revoke all on function public.create_mrp_work_order(uuid, uuid, uuid, text, date, numeric, uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean, text) from public, anon;
grant execute on function public.create_mrp_work_order(uuid, uuid, uuid, text, date, numeric, uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean, text) to authenticated, service_role;

revoke all on function public.issue_work_order_materials(uuid, date) from public, anon;
grant execute on function public.issue_work_order_materials(uuid, date) to authenticated, service_role;

revoke all on function public.complete_work_order(uuid, date, numeric, numeric, numeric, text, date) from public, anon;
grant execute on function public.complete_work_order(uuid, date, numeric, numeric, numeric, text, date) to authenticated, service_role;

revoke all on function public.cancel_mrp_work_order(uuid) from public, anon;
grant execute on function public.cancel_mrp_work_order(uuid) to authenticated, service_role;
