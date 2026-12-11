-- ============================================================================
-- MK ERP — Phase 4 (Step 1B): Two-Step In-Transit Warehouse Transfers
-- ============================================================================

create table if not exists public.stock_transfer_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  transfer_number text not null,
  source_warehouse_id uuid not null,
  destination_warehouse_id uuid not null,
  in_transit_gl_account_id uuid not null,
  transfer_date date not null default current_date,
  received_date date,
  status text not null default 'in_transit' check (status in ('draft', 'in_transit', 'received', 'cancelled')),
  dispatch_journal_entry_id uuid references public.journal_entries(id),
  receipt_journal_entry_id uuid references public.journal_entries(id),
  notes text,
  created_by uuid not null references auth.users(id),
  dispatched_by uuid references auth.users(id),
  dispatched_at timestamptz,
  received_by uuid references auth.users(id),
  received_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_transfer_diff_wh check (source_warehouse_id <> destination_warehouse_id),
  constraint uq_transfer_orders_tenant_num unique (tenant_id, transfer_number),
  constraint uq_transfer_orders_tenant_id unique (tenant_id, id),
  constraint fk_transfer_src_wh foreign key (tenant_id, source_warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_transfer_dst_wh foreign key (tenant_id, destination_warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_transfer_transit_gl foreign key (tenant_id, in_transit_gl_account_id) references public.accounts(tenant_id, id) on delete restrict
);

create table if not exists public.stock_transfer_order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  transfer_order_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  lot_id uuid,
  qty numeric(18, 4) not null check (qty > 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  out_movement_id uuid references public.inventory_movements(id),
  in_movement_id uuid references public.inventory_movements(id),
  constraint fk_transfer_lines_order foreign key (tenant_id, transfer_order_id) references public.stock_transfer_orders(tenant_id, id) on delete cascade,
  constraint fk_transfer_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict,
  constraint fk_transfer_lines_lot foreign key (tenant_id, lot_id) references public.inventory_lots(tenant_id, id) on delete restrict
);

drop trigger if exists trg_stock_transfer_orders_updated_at on public.stock_transfer_orders;
create trigger trg_stock_transfer_orders_updated_at
  before update on public.stock_transfer_orders
  for each row execute function public.set_updated_at();

alter table public.stock_transfer_orders enable row level security;
alter table public.stock_transfer_orders force row level security;
alter table public.stock_transfer_order_lines enable row level security;
alter table public.stock_transfer_order_lines force row level security;

drop policy if exists stock_transfer_orders_select on public.stock_transfer_orders;
create policy stock_transfer_orders_select on public.stock_transfer_orders
  for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

drop policy if exists stock_transfer_order_lines_select on public.stock_transfer_order_lines;
create policy stock_transfer_order_lines_select on public.stock_transfer_order_lines
  for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

revoke all on table public.stock_transfer_orders from public, anon;
grant select on table public.stock_transfer_orders to authenticated, service_role;
revoke all on table public.stock_transfer_order_lines from public, anon;
grant select on table public.stock_transfer_order_lines to authenticated, service_role;

create or replace function public.create_and_dispatch_transfer_order(
  p_tenant_id uuid,
  p_source_warehouse_id uuid,
  p_destination_warehouse_id uuid,
  p_in_transit_gl_account_id uuid,
  p_transfer_date date,
  p_lines jsonb,
  p_notes text default null
)
returns table (
  transfer_order_id uuid,
  transfer_number text,
  dispatch_journal_entry_id uuid,
  total_cost numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_src_wh record;
  v_dst_wh record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_jseq bigint;
  v_trf_id uuid := gen_random_uuid();
  v_trf_num text;
  v_je_id uuid;
  v_je_num text;
  v_elem jsonb;
  v_line_no integer := 0;
  v_item record;
  v_lot record;
  v_mov record;
  v_qty numeric(18, 4);
  v_total_cost numeric(18, 4) := 0;
  v_src_gl uuid;
  v_now timestamptz := now();
  v_prepared jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_source_warehouse_id = p_destination_warehouse_id then
    raise exception 'Source and destination warehouses must be different.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Transfer order must have at least one line.' using errcode = '22023';
  end if;

  select * into v_src_wh from public.warehouses where id = p_source_warehouse_id and tenant_id = p_tenant_id;
  select * into v_dst_wh from public.warehouses where id = p_destination_warehouse_id and tenant_id = p_tenant_id;
  if v_src_wh is null or v_dst_wh is null then
    raise exception 'Warehouse not found in tenant.' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.accounts a
    where a.id = p_in_transit_gl_account_id and a.tenant_id = p_tenant_id and a.is_active and a.is_postable
  ) then
    raise exception 'In-transit GL account must be active and postable within tenant.' using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id and p_transfer_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Transfer date (%) does not fall within an open fiscal period.', p_transfer_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = p_tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (p_tenant_id, v_fy.id, 'TRF', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_trf_num := format('TRF-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    v_qty := round(coalesce((v_elem ->> 'qty')::numeric, 0), 4);
    if v_qty <= 0 then
      raise exception 'Transfer line % quantity must be greater than zero.', v_line_no using errcode = '22023';
    end if;

    select * into v_item from public.items where id = (v_elem ->> 'item_id')::uuid and tenant_id = p_tenant_id;
    if v_item is null or v_item.item_type <> 'stocked' then
      raise exception 'Transfer line % item is missing or not stocked.', v_line_no using errcode = '22023';
    end if;

    if nullif(v_elem ->> 'lot_id', '') is not null then
      select * into v_lot from public.inventory_lots
      where id = (v_elem ->> 'lot_id')::uuid and tenant_id = p_tenant_id and warehouse_id = p_source_warehouse_id and item_id = v_item.id
      for update;
      if v_lot is null or v_lot.qty_on_hand < v_qty then
        raise exception 'Selected lot does not have sufficient quantity for %.', v_item.sku using errcode = '22023';
      end if;
      update public.inventory_lots set qty_on_hand = qty_on_hand - v_qty where id = v_lot.id;
    elsif v_item.tracking_mode in ('lot', 'serial') then
      raise exception 'Lot/Serial selection is required to dispatch tracked item %.', v_item.sku using errcode = '22023';
    end if;

    select * into v_mov from public._apply_stock_movement(
      p_tenant_id, p_source_warehouse_id, v_item.id, p_transfer_date,
      'transfer_out', v_qty, null, 'inventory', v_trf_id, null, v_trf_num,
      coalesce(p_notes, format('شحن تحويل %s إلى %s', v_trf_num, v_dst_wh.name_ar)), v_actor
    );

    v_total_cost := v_total_cost + v_mov.effective_total_cost;
    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no,
      'item_id', v_item.id,
      'lot_id', nullif(v_elem ->> 'lot_id', ''),
      'qty', v_qty,
      'unit_cost', v_mov.effective_unit_cost,
      'total_cost', v_mov.effective_total_cost,
      'out_movement_id', v_mov.movement_id,
      'src_gl_id', coalesce(v_src_wh.inventory_gl_account_id, v_item.inventory_gl_account_id)
    ));
  end loop;

  if v_total_cost > 0 then
    select coalesce((v_prepared -> 0 ->> 'src_gl_id')::uuid, v_src_wh.inventory_gl_account_id) into v_src_gl;
    if v_src_gl is not null then
      insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
      values (p_tenant_id, v_fy.id, 'JE', 1)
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
        p_tenant_id, v_period.id, v_je_num, p_transfer_date,
        format('شحن تحويل مخزني بالطريق %s (%s -> %s)', v_trf_num, v_src_wh.name_ar, v_dst_wh.name_ar),
        v_trf_num, 'inventory', 'posted', v_total_cost, v_total_cost,
        v_actor, v_actor, v_now, v_actor, v_now
      )
      returning id into v_je_id;

      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
      )
      values
        (p_tenant_id, v_je_id, 1, p_in_transit_gl_account_id, v_src_wh.branch_id, format('بضاعة بالطريق %s', v_trf_num), v_total_cost, 0),
        (p_tenant_id, v_je_id, 2, v_src_gl, v_src_wh.branch_id, format('صرف مخزون تحويل %s', v_trf_num), 0, v_total_cost);
      perform set_config('mk_erp.posting_internal', 'off', true);
    end if;
  end if;

  insert into public.stock_transfer_orders (
    id, tenant_id, transfer_number, source_warehouse_id, destination_warehouse_id,
    in_transit_gl_account_id, transfer_date, status, dispatch_journal_entry_id,
    notes, created_by, dispatched_by, dispatched_at
  )
  values (
    v_trf_id, p_tenant_id, v_trf_num, p_source_warehouse_id, p_destination_warehouse_id,
    p_in_transit_gl_account_id, p_transfer_date, 'in_transit', v_je_id,
    p_notes, v_actor, v_actor, v_now
  );

  insert into public.stock_transfer_order_lines (
    tenant_id, transfer_order_id, line_number, item_id, lot_id, qty, unit_cost, total_cost, out_movement_id
  )
  select
    p_tenant_id, v_trf_id, (x ->> 'line_number')::integer, (x ->> 'item_id')::uuid,
    nullif(x ->> 'lot_id', '')::uuid, (x ->> 'qty')::numeric, (x ->> 'unit_cost')::numeric,
    (x ->> 'total_cost')::numeric, (x ->> 'out_movement_id')::uuid
  from jsonb_array_elements(v_prepared) x;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_src_wh.branch_id, v_actor, 'tenant', 'inventory.transfer_dispatched', 'stock_transfer_order', v_trf_id,
    jsonb_build_object('transfer_number', v_trf_num, 'total_cost', v_total_cost, 'journal_entry_id', v_je_id)
  );

  return query select v_trf_id, v_trf_num, v_je_id, v_total_cost;
end;
$$;

revoke all on function public.create_and_dispatch_transfer_order(uuid, uuid, uuid, uuid, date, jsonb, text) from public, anon;
grant execute on function public.create_and_dispatch_transfer_order(uuid, uuid, uuid, uuid, date, jsonb, text) to authenticated, service_role;

create or replace function public.receive_transfer_order(
  p_transfer_order_id uuid,
  p_receive_date date,
  p_notes text default null
)
returns table (
  transfer_order_id uuid,
  receipt_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_trf record;
  v_dst_wh record;
  v_period record;
  v_fy record;
  v_line record;
  v_lot record;
  v_mov record;
  v_total_cost numeric(18, 4) := 0;
  v_dst_gl uuid;
  v_jseq bigint;
  v_je_num text;
  v_je_id uuid;
  v_now timestamptz := now();
begin
  select * into v_trf from public.stock_transfer_orders where id = p_transfer_order_id for update;
  if v_trf is null then
    raise exception 'Transfer order not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_trf.tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_trf.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if v_trf.status <> 'in_transit' then
    raise exception 'Only in_transit transfer orders can be received (current: %).', v_trf.status using errcode = '22023';
  end if;

  select * into v_dst_wh from public.warehouses where id = v_trf.destination_warehouse_id and tenant_id = v_trf.tenant_id;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_trf.tenant_id and p_receive_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Receipt date (%) does not fall within an open fiscal period.', p_receive_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_trf.tenant_id;

  for v_line in
    select l.*, i.inventory_gl_account_id as item_inv_gl
    from public.stock_transfer_order_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.transfer_order_id = v_trf.id and l.tenant_id = v_trf.tenant_id
    order by l.line_number
  loop
    select * into v_mov from public._apply_stock_movement(
      v_trf.tenant_id, v_trf.destination_warehouse_id, v_line.item_id, p_receive_date,
      'transfer_in', v_line.qty, v_line.unit_cost, 'inventory', v_trf.id, null, v_trf.transfer_number,
      coalesce(p_notes, format('استلام تحويل مخزني %s', v_trf.transfer_number)), v_actor
    );

    if v_line.lot_id is not null then
      select * into v_lot from public.inventory_lots where id = v_line.lot_id and tenant_id = v_trf.tenant_id;
      if v_lot is not null then
        insert into public.inventory_lots (
          tenant_id, warehouse_id, item_id, lot_number, serial_number, expiry_date, qty_on_hand, unit_cost
        )
        values (
          v_trf.tenant_id, v_trf.destination_warehouse_id, v_line.item_id,
          v_lot.lot_number, v_lot.serial_number, v_lot.expiry_date, v_line.qty, v_line.unit_cost
        )
        on conflict on constraint uq_inv_lots_tenant_wh_item_lot
        do update set qty_on_hand = public.inventory_lots.qty_on_hand + excluded.qty_on_hand, updated_at = now();
      end if;
    end if;

    update public.stock_transfer_order_lines set in_movement_id = v_mov.movement_id where id = v_line.id;
    v_total_cost := v_total_cost + v_line.total_cost;
    v_dst_gl := coalesce(v_dst_gl, v_dst_wh.inventory_gl_account_id, v_line.item_inv_gl);
  end loop;

  if v_total_cost > 0 and v_dst_gl is not null then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_trf.tenant_id, v_fy.id, 'JE', 1)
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
      v_trf.tenant_id, v_period.id, v_je_num, p_receive_date,
      format('استلام تحويل مخزني %s في %s', v_trf.transfer_number, v_dst_wh.name_ar),
      v_trf.transfer_number, 'inventory', 'posted', v_total_cost, v_total_cost,
      v_actor, v_actor, v_now, v_actor, v_now
    )
    returning id into v_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
    )
    values
      (v_trf.tenant_id, v_je_id, 1, v_dst_gl, v_dst_wh.branch_id, format('استلام %s', v_dst_wh.name_ar), v_total_cost, 0),
      (v_trf.tenant_id, v_je_id, 2, v_trf.in_transit_gl_account_id, v_dst_wh.branch_id, format('إقفال بضاعة بالطريق %s', v_trf.transfer_number), 0, v_total_cost);
    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  update public.stock_transfer_orders
  set status = 'received',
      received_date = p_receive_date,
      receipt_journal_entry_id = v_je_id,
      received_by = v_actor,
      received_at = v_now
  where id = v_trf.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_trf.tenant_id, v_dst_wh.branch_id, v_actor, 'tenant', 'inventory.transfer_received', 'stock_transfer_order', v_trf.id,
    jsonb_build_object('transfer_number', v_trf.transfer_number, 'journal_entry_id', v_je_id)
  );

  return query select v_trf.id, v_je_id;
end;
$$;

revoke all on function public.receive_transfer_order(uuid, date, text) from public, anon;
grant execute on function public.receive_transfer_order(uuid, date, text) to authenticated, service_role;