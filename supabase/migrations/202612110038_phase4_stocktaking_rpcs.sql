-- ============================================================================
-- MK ERP — Phase 4 (Step 1D): Physical Stocktaking RPCs
-- ============================================================================

create or replace function public.create_stocktake_session(
  p_tenant_id uuid,
  p_warehouse_id uuid,
  p_count_date date,
  p_variance_gl_account_id uuid,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wh record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_sess_id uuid := gen_random_uuid();
  v_sess_num text;
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'inventory.warehouses.manage')
    or public.has_tenant_permission(p_tenant_id, 'inventory.movements.post')
  ) then
    raise exception 'Unauthorized to create stocktake session.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_wh from public.warehouses where id = p_warehouse_id and tenant_id = p_tenant_id and is_active = true;
  if v_wh is null then
    raise exception 'Active warehouse not found in tenant.' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.accounts a
    where a.id = p_variance_gl_account_id and a.tenant_id = p_tenant_id and a.is_active and a.is_postable
  ) then
    raise exception 'Variance GL account must be active and postable within tenant.' using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id and p_count_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Stocktake count date (%) does not fall within an open fiscal period.', p_count_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = p_tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (p_tenant_id, v_fy.id, 'STKCNT', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_sess_num := format('CNT-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.stocktake_sessions (
    id, tenant_id, session_number, warehouse_id, branch_id, count_date,
    variance_gl_account_id, status, notes, created_by
  )
  values (
    v_sess_id, p_tenant_id, v_sess_num, p_warehouse_id, v_wh.branch_id, p_count_date,
    p_variance_gl_account_id, 'draft', p_notes, v_actor
  );

  insert into public.stocktake_lines (
    tenant_id, session_id, item_id, system_qty, counted_qty, unit_cost
  )
  select
    p_tenant_id,
    v_sess_id,
    i.id,
    coalesce(ib.qty_on_hand, 0),
    coalesce(ib.qty_on_hand, 0),
    coalesce(nullif(ib.avg_unit_cost, 0), i.default_purchase_cost, 0)
  from public.items i
  left join public.inventory_balances ib
    on ib.tenant_id = i.tenant_id and ib.warehouse_id = p_warehouse_id and ib.item_id = i.id
  where i.tenant_id = p_tenant_id and i.item_type = 'stocked' and i.is_active = true;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_wh.branch_id, v_actor, 'tenant', 'inventory.stocktake_created', 'stocktake_session', v_sess_id,
    jsonb_build_object('session_number', v_sess_num, 'warehouse_id', p_warehouse_id)
  );

  return v_sess_id;
end;
$$;

revoke all on function public.create_stocktake_session(uuid, uuid, date, uuid, text) from public, anon;
grant execute on function public.create_stocktake_session(uuid, uuid, date, uuid, text) to authenticated, service_role;

create or replace function public.update_stocktake_counts(
  p_session_id uuid,
  p_counts jsonb,
  p_submit boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sess record;
  v_elem jsonb;
  v_cqty numeric(18, 4);
begin
  select * into v_sess from public.stocktake_sessions where id = p_session_id for update;
  if v_sess is null then
    raise exception 'Stocktake session not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.has_tenant_permission(v_sess.tenant_id, 'inventory.warehouses.manage')
    or public.has_tenant_permission(v_sess.tenant_id, 'inventory.movements.post')
  ) then
    raise exception 'Unauthorized to update stocktake counts.' using errcode = '42501';
  end if;
  if v_sess.status not in ('draft', 'submitted') then
    raise exception 'Posted or cancelled stocktake sessions cannot be edited.' using errcode = '22023';
  end if;

  if p_counts is not null and jsonb_typeof(p_counts) = 'array' then
    for v_elem in select * from jsonb_array_elements(p_counts) loop
      v_cqty := round((v_elem ->> 'counted_qty')::numeric, 4);
      if v_cqty < 0 then
        raise exception 'Counted quantity cannot be negative.' using errcode = '22023';
      end if;
      update public.stocktake_lines
      set counted_qty = v_cqty,
          notes = coalesce(nullif(v_elem ->> 'notes', ''), notes)
      where session_id = v_sess.id
        and tenant_id = v_sess.tenant_id
        and item_id = (v_elem ->> 'item_id')::uuid;
    end loop;
  end if;

  if p_submit then
    update public.stocktake_sessions set status = 'submitted' where id = v_sess.id;
  end if;
end;
$$;

revoke all on function public.update_stocktake_counts(uuid, jsonb, boolean) from public, anon;
grant execute on function public.update_stocktake_counts(uuid, jsonb, boolean) to authenticated, service_role;

create or replace function public.approve_and_post_stocktake_session(
  p_session_id uuid
)
returns table (
  out_session_id uuid,
  out_journal_entry_id uuid,
  adjusted_lines_count integer,
  net_variance_value numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sess record;
  v_wh record;
  v_period record;
  v_fy record;
  v_line record;
  v_mov record;
  v_sod_enforced boolean := false;
  v_adj_cnt integer := 0;
  v_total_dr numeric(18, 4) := 0;
  v_net_var numeric(18, 4) := 0;
  v_inv_gl uuid;
  v_jseq bigint;
  v_je_num text;
  v_je_id uuid;
  v_je_line_no integer := 1;
  v_now timestamptz := now();
  v_je_lines jsonb := '[]'::jsonb;
  v_je_elem jsonb;
begin
  select * into v_sess from public.stocktake_sessions where id = p_session_id for update;
  if v_sess is null then
    raise exception 'Stocktake session not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.has_tenant_permission(v_sess.tenant_id, 'inventory.stocktake.approve')
    or (public.has_tenant_permission(v_sess.tenant_id, 'inventory.warehouses.manage')
        and public.has_tenant_permission(v_sess.tenant_id, 'inventory.movements.post'))
  ) then
    raise exception 'Unauthorized: stocktake approval permission is required.' using errcode = '42501';
  end if;
  if not public.has_tenant_permission(v_sess.tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_sess.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if v_sess.status not in ('draft', 'submitted') then
    raise exception 'Stocktake session is already %.', v_sess.status using errcode = '22023';
  end if;

  select coalesce((t.settings ->> 'enforce_segregation_of_duties')::boolean, false)
    into v_sod_enforced
  from public.tenants t where t.id = v_sess.tenant_id;
  if v_sod_enforced and v_sess.created_by = v_actor then
    raise exception 'Segregation of duties violation: creator cannot approve their own stocktake session.' using errcode = '42501';
  end if;

  select * into v_wh from public.warehouses where id = v_sess.warehouse_id and tenant_id = v_sess.tenant_id;
  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_sess.tenant_id and v_sess.count_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Stocktake date (%) is not within an open fiscal period.', v_sess.count_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_sess.tenant_id;

  for v_line in
    select l.*, i.sku, i.name_ar, i.inventory_gl_account_id as item_inv_gl
    from public.stocktake_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.session_id = v_sess.id and l.tenant_id = v_sess.tenant_id and l.variance_qty <> 0
    order by i.sku
  loop
    v_adj_cnt := v_adj_cnt + 1;
    v_inv_gl := coalesce(v_line.item_inv_gl, v_wh.inventory_gl_account_id);
    if v_inv_gl is null then
      raise exception 'Inventory GL account is required for item %.', v_line.sku using errcode = '22023';
    end if;

    if v_line.variance_qty > 0 then
      select * into v_mov from public._apply_stock_movement(
        v_sess.tenant_id, v_sess.warehouse_id, v_line.item_id, v_sess.count_date,
        'adjustment_in', v_line.variance_qty, v_line.unit_cost,
        'inventory', v_sess.id, null, v_sess.session_number,
        format('فائض جرد %s', v_sess.session_number), v_actor
      );
      v_net_var := v_net_var + v_mov.effective_total_cost;
      if v_mov.effective_total_cost > 0 then
        v_total_dr := v_total_dr + v_mov.effective_total_cost;
        v_je_lines := v_je_lines || jsonb_build_array(
          jsonb_build_object('account_id', v_inv_gl, 'desc', format('فائض جرد %s (%s)', v_line.name_ar, v_sess.session_number), 'dr', v_mov.effective_total_cost, 'cr', 0),
          jsonb_build_object('account_id', v_sess.variance_gl_account_id, 'desc', format('تسوية فائض %s', v_line.sku), 'dr', 0, 'cr', v_mov.effective_total_cost)
        );
      end if;
    else
      select * into v_mov from public._apply_stock_movement(
        v_sess.tenant_id, v_sess.warehouse_id, v_line.item_id, v_sess.count_date,
        'adjustment_out', abs(v_line.variance_qty), null,
        'inventory', v_sess.id, null, v_sess.session_number,
        format('عجز جرد %s', v_sess.session_number), v_actor
      );
      v_net_var := v_net_var - v_mov.effective_total_cost;
      if v_mov.effective_total_cost > 0 then
        v_total_dr := v_total_dr + v_mov.effective_total_cost;
        v_je_lines := v_je_lines || jsonb_build_array(
          jsonb_build_object('account_id', v_sess.variance_gl_account_id, 'desc', format('عجز جرد %s (%s)', v_line.name_ar, v_sess.session_number), 'dr', v_mov.effective_total_cost, 'cr', 0),
          jsonb_build_object('account_id', v_inv_gl, 'desc', format('صرف عجز %s', v_line.sku), 'dr', 0, 'cr', v_mov.effective_total_cost)
        );
      end if;
    end if;

    update public.stocktake_lines set movement_id = v_mov.movement_id where id = v_line.id;
  end loop;

  if v_total_dr > 0 then
    insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
    values (v_sess.tenant_id, v_fy.id, 'JE', 1)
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
      v_sess.tenant_id, v_period.id, v_je_num, v_sess.count_date,
      format('تسوية فروق جرد %s (%s)', v_sess.session_number, v_wh.name_ar),
      v_sess.session_number, 'inventory', 'posted', v_total_dr, v_total_dr,
      v_sess.created_by, v_actor, v_now, v_actor, v_now
    )
    returning id into v_je_id;

    for v_je_elem in select * from jsonb_array_elements(v_je_lines) loop
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit
      )
      values (
        v_sess.tenant_id, v_je_id, v_je_line_no, (v_je_elem ->> 'account_id')::uuid, v_wh.branch_id,
        v_je_elem ->> 'desc', (v_je_elem ->> 'dr')::numeric, (v_je_elem ->> 'cr')::numeric
      );
      v_je_line_no := v_je_line_no + 1;
    end loop;
    perform set_config('mk_erp.posting_internal', 'off', true);
  end if;

  update public.stocktake_sessions
  set status = 'approved_posted',
      journal_entry_id = v_je_id,
      approved_by = v_actor,
      approved_at = v_now
  where id = v_sess.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_sess.tenant_id, v_wh.branch_id, v_actor, 'tenant', 'inventory.stocktake_posted', 'stocktake_session', v_sess.id,
    jsonb_build_object(
      'session_number', v_sess.session_number,
      'adjusted_lines', v_adj_cnt,
      'net_variance_value', v_net_var,
      'journal_entry_id', v_je_id
    )
  );

  return query select v_sess.id, v_je_id, v_adj_cnt, v_net_var;
end;
$$;

revoke all on function public.approve_and_post_stocktake_session(uuid) from public, anon;
grant execute on function public.approve_and_post_stocktake_session(uuid) to authenticated, service_role;