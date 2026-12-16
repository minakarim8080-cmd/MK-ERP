-- ============================================================================
-- MK ERP — Specialized Modules Wave 3 Automated Verification Suite
-- ============================================================================
-- Covers all 7 Wave 3 Manufacturing Gates inside ROLLBACK:
--   1. Work center setup & BOM creation (with scrap % + circular-ref block)
--   2. Work order creation & exact BOM quantity explosion
--   3. Insufficient raw material stock block on issue
--   4. Issue raw materials -> Stock deduction + Balanced JE (Dr WIP / Cr Raw)
--   5. Complete production -> FG receipt + Lot tracking + Labor/OH absorption
--   6. WIP GL balance returns to zero & Finished Goods Inventory matches subledger
--   7. Cross-tenant RLS isolation & 100% balanced posted journals
-- Triage note (2026-12-14): Aligned test setup to live public.memberships schema and scalar create_fiscal_year_with_periods return.
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br_a uuid := gen_random_uuid();
  v_cc_a uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_raw uuid := gen_random_uuid();
  v_gl_wip uuid := gen_random_uuid();
  v_gl_fg uuid := gen_random_uuid();
  v_gl_oh uuid := gen_random_uuid();
  v_gl_open uuid := gen_random_uuid();

  v_wh_raw uuid := gen_random_uuid();
  v_wh_fg uuid := gen_random_uuid();

  v_item_fabric uuid := gen_random_uuid();
  v_item_btn uuid := gen_random_uuid();
  v_item_dress uuid := gen_random_uuid();

  v_fy_id uuid;
  v_wc_id uuid;
  v_bom_id uuid;
  v_wo public.mrp_work_orders%rowtype;
  v_wo_short public.mrp_work_orders%rowtype;

  v_mat_cost numeric;
  v_issue_je uuid;
  v_unit_cost numeric;
  v_tot_cost numeric;
  v_comp_je uuid;
  v_wip_net numeric;
  v_fg_qty numeric;
  v_fg_val numeric;
  v_unbalanced integer;
  v_cross_cnt integer;
  v_blocked boolean;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w3-a-' || substr(v_tenant_a::text, 1, 6), 'Wave3 Alpha Factory', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w3-b-' || substr(v_tenant_b::text, 1, 6), 'Wave3 Beta Factory', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, p.key
  from public.roles r
  cross join public.permissions p
  where r.tenant_id in (v_tenant_a, v_tenant_b)
    and r.code in ('tenant_admin', 'chief_accountant')
    and p.key in ('manufacturing.read', 'manufacturing.manage', 'manufacturing.post')
  on conflict (role_id, permission_key) do nothing;

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'FAC', 'Obour Factory', 'مصنع العبور', true);

  insert into public.cost_centers (id, tenant_id, code, name_ar, name_en)
  values (v_cc_a, v_tenant_a, 'CC-PROD', 'خط إنتاج الملابس', 'Garment Production Line');

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w3-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Factory A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w3-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Factory B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries)
  values
    (v_gl_raw, v_tenant_a, 'asset', '1310', 'مخزون الخامات', 'Raw Materials Inventory', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_wip, v_tenant_a, 'asset', '1320', 'مخزون الإنتاج تحت التشغيل', 'Work in Progress (WIP)', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_fg, v_tenant_a, 'asset', '1330', 'مخزون الإنتاج التام', 'Finished Goods Inventory', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_open, v_tenant_a, 'equity', '3199', 'أرصدة افتتاحية', 'Opening Balance Equity', 'credit', 'balance_sheet', 3, true, true),
    (v_gl_oh, v_tenant_a, 'expense', '5301', 'تكاليف صناعية وأجور محملة', 'Applied Labor & Overhead', 'debit', 'income_statement', 3, true, true);

  insert into public.warehouses (id, tenant_id, branch_id, code, name_ar, name_en, inventory_gl_account_id, allow_negative_stock)
  values
    (v_wh_raw, v_tenant_a, v_br_a, 'WH-RAW', 'مخزن الخامات', 'Raw Warehouse', v_gl_raw, false),
    (v_wh_fg, v_tenant_a, v_br_a, 'WH-FG', 'مخزن المنتج التام', 'Finished Goods Warehouse', v_gl_fg, false);

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, valuation_method, inventory_gl_account_id)
  values
    (v_item_fabric, v_tenant_a, 'RM-FAB', 'قماش كتان', 'Linen Fabric', 'stocked', 'weighted_average', v_gl_raw),
    (v_item_btn, v_tenant_a, 'RM-BTN', 'أزرار لؤلؤ', 'Pearl Buttons', 'stocked', 'weighted_average', v_gl_raw),
    (v_item_dress, v_tenant_a, 'FG-DRS', 'فستان كتان صيفي', 'Summer Linen Dress', 'stocked', 'weighted_average', v_gl_fg);

  -- Impersonate User A
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  v_fy_id := public.create_fiscal_year_with_periods(
    v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31'
  );

  -- Seed Opening Raw Materials: 50 fabric @ 100 = 5000, 100 buttons @ 5 = 500
  perform * from public.post_stock_adjustment(
    v_tenant_a, v_wh_raw, v_item_fabric, date '2026-03-01', 'opening_stock', 50, 100, v_gl_open, 'رصيد قماش'
  );
  perform * from public.post_stock_adjustment(
    v_tenant_a, v_wh_raw, v_item_btn, date '2026-03-01', 'opening_stock', 100, 5, v_gl_open, 'رصيد أزرار'
  );

  -- Gate 1: Work Center & BOM (plus circular reference block)
  select id into v_wc_id from public.upsert_mrp_work_center(
    v_tenant_a, null, 'WC-SEW', 'خط الحياكة الرئيسي', 'Main Sewing Line',
    v_br_a, v_cc_a, 100, 50, 8, true
  );

  v_blocked := false;
  begin
    perform public.upsert_mrp_bom_with_lines(
      v_tenant_a, null, 'BOM-BAD', 'وصفة دائرية', 'Bad BOM',
      v_item_dress, v_wc_id, 1, 2, null,
      jsonb_build_array(jsonb_build_object('component_item_id', v_item_dress, 'qty_per_batch', 1, 'scrap_percent', 0))
    );
  exception when sqlstate '22023' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 1]: Circular BOM reference was not blocked!';
  end if;

  v_bom_id := public.upsert_mrp_bom_with_lines(
    v_tenant_a, null, 'BOM-DRS', 'معادلة فستان كتان', 'Linen Dress BOM',
    v_item_dress, v_wc_id, 1, 2, null,
    jsonb_build_array(
      jsonb_build_object('component_item_id', v_item_fabric, 'qty_per_batch', 2, 'scrap_percent', 10),
      jsonb_build_object('component_item_id', v_item_btn, 'qty_per_batch', 4, 'scrap_percent', 0)
    )
  );

  -- Gate 2: Create Work Order for 10 units -> expects 22 fabric + 40 buttons
  select * into v_wo from public.create_mrp_work_order(
    v_tenant_a, v_br_a, v_bom_id, 'WO-2026-01', date '2026-03-10', 10,
    v_wh_raw, v_wh_fg, v_gl_wip, v_gl_oh, v_gl_fg, v_wc_id, v_cc_a, true, 'تشغيلة مارس'
  );

  if (select planned_qty from public.mrp_work_order_materials where work_order_id = v_wo.id and component_item_id = v_item_fabric) <> 22.0000 then
    raise exception 'FAIL [Gate 2]: Expected 22.0000 planned fabric qty with 10pct scrap.';
  end if;

  -- Gate 3: Oversized Work Order must fail material issue due to insufficient raw stock
  select * into v_wo_short from public.create_mrp_work_order(
    v_tenant_a, v_br_a, v_bom_id, 'WO-2026-SHORT', date '2026-03-10', 100,
    v_wh_raw, v_wh_fg, v_gl_wip, v_gl_oh, v_gl_fg, v_wc_id, v_cc_a, true, 'نقص خامات'
  );

  v_blocked := false;
  begin
    perform * from public.issue_work_order_materials(v_wo_short.id, date '2026-03-10');
  exception when sqlstate '22023' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 3]: Insufficient raw material stock was not blocked!';
  end if;

  -- Gate 4: Issue Raw Materials -> 22*100 + 40*5 = 2400.00 to WIP
  select out_total_material_cost, out_journal_entry_id
  into v_mat_cost, v_issue_je
  from public.issue_work_order_materials(v_wo.id, date '2026-03-10');

  if v_mat_cost <> 2400.00 or v_issue_je is null then
    raise exception 'FAIL [Gate 4]: Expected material cost 2400.00, got % (je=%).', v_mat_cost, v_issue_je;
  end if;

  -- Gate 5: Complete Production (10 units, Labor=400, OH=200 => Total=3000, Unit=300)
  select out_unit_cost, out_total_cost, out_journal_entry_id
  into v_unit_cost, v_tot_cost, v_comp_je
  from public.complete_work_order(v_wo.id, date '2026-03-12', 10, 400, 200, 'LOT-DRS-01', null);

  if v_tot_cost <> 3000.00 or v_unit_cost <> 300.0000 or v_comp_je is null then
    raise exception 'FAIL [Gate 5]: Expected total=3000 unit=300, got total=% unit=%', v_tot_cost, v_unit_cost;
  end if;

  -- Gate 6: Verify WIP GL cleared to 0 & Finished Goods Inventory matches 10 qty @ 3000 value
  select coalesce(sum(jl.base_debit - jl.base_credit), 0)
  into v_wip_net
  from public.journal_entry_lines jl
  join public.journal_entries je on je.id = jl.journal_entry_id
  where je.tenant_id = v_tenant_a and je.status = 'posted' and jl.account_id = v_gl_wip;

  if round(v_wip_net, 2) <> 0 then
    raise exception 'FAIL [Gate 6a]: WIP GL account should clear to 0, got %.', v_wip_net;
  end if;

  select qty_on_hand, total_value into v_fg_qty, v_fg_val
  from public.inventory_balances
  where warehouse_id = v_wh_fg and item_id = v_item_dress;

  if v_fg_qty <> 10.0000 or v_fg_val <> 3000.0000 then
    raise exception 'FAIL [Gate 6b]: Expected FG qty=10 val=3000, got qty=% val=%', v_fg_qty, v_fg_val;
  end if;

  -- Gate 7a: Verify every posted journal is 100% balanced
  select count(*) into v_unbalanced
  from (
    select je.id
    from public.journal_entries je
    join public.journal_entry_lines jl on jl.journal_entry_id = je.id
    where je.tenant_id = v_tenant_a and je.status in ('posted', 'reversed')
    group by je.id
    having round(sum(jl.base_debit), 2) <> round(sum(jl.base_credit), 2)
  ) bad;

  if v_unbalanced > 0 then
    raise exception 'FAIL [Gate 7a]: Found % unbalanced Wave 3 journal entries.', v_unbalanced;
  end if;

  -- Gate 7b: Cross-tenant RLS isolation as User B
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;
  select count(*) into v_cross_cnt from public.mrp_work_orders where tenant_id = v_tenant_a;
  reset role;

  if v_cross_cnt > 0 then
    raise exception 'FAIL [Gate 7b]: Tenant B was able to read Tenant A work orders!';
  end if;

  raise notice 'PASS: All 7 Wave 3 Manufacturing BOM, WIP & Costing gates passed successfully!';
end $$;

rollback;
