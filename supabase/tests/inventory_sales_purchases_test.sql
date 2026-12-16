-- ============================================================================
-- MK ERP — Phases 6 & 7: IAS 2 Costing, IFRS 15 Sales & Purchases Test Suite
-- ============================================================================
-- Verifies Perpetual Weighted Average Cost (WAC), COGS matching, Input/Output
-- VAT, Negative Stock prevention, Credit Limit enforcement, Inter-Branch
-- Transfers, Invoice Reversal, Trial Balance equality, and 2-Tenant isolation.
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br1 uuid := gen_random_uuid();
  v_br2 uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_inv uuid := gen_random_uuid();
  v_gl_ar uuid := gen_random_uuid();
  v_gl_ap uuid := gen_random_uuid();
  v_gl_vat_in uuid := gen_random_uuid();
  v_gl_vat_out uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_gl_cogs uuid := gen_random_uuid();

  v_wh1 uuid := gen_random_uuid();
  v_wh2 uuid := gen_random_uuid();
  v_item uuid := gen_random_uuid();
  v_cust uuid := gen_random_uuid();
  v_supp uuid := gen_random_uuid();

  v_pinv1 uuid;
  v_pinv2 uuid;
  v_sinv1 uuid;
  v_sinv_over uuid;
  v_sinv_credit uuid;

  v_qty numeric(18, 4);
  v_wac numeric(18, 4);
  v_cogs numeric(18, 4);
  v_tb_d numeric(18, 4);
  v_tb_c numeric(18, 4);
  v_count integer;
  v_blocked boolean;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: Run migrations 0001-0018 first.';
  end if;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'isp-test-a-' || substr(v_tenant_a::text, 1, 6), 'Commercial Tenant A', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'isp-test-b-' || substr(v_tenant_b::text, 1, 6), 'Commercial Tenant B', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  -- Grant phase 6 & 7 perms explicitly for freshly created test tenants
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, p.key
  from public.roles r
  cross join public.permissions p
  where r.tenant_id in (v_tenant_a, v_tenant_b)
    and r.code in ('tenant_admin', 'chief_accountant')
  on conflict (role_id, permission_key) do nothing;

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values
    (v_br1, v_tenant_a, 'BR1', 'Maadi', 'فرع المعادي', true),
    (v_br2, v_tenant_a, 'BR2', 'Obour', 'فرع العبور', false);

  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a, 'isp-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Commercial A"}'),
    (v_user_b, 'isp-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Commercial B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  -- Chart of Accounts for Tenant A
  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_gl_inv, v_tenant_a, 'asset', '1301', 'المخزون السلعي', 'Merchandise Inventory', 'debit', true, true),
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'ذمم العملاء', 'Accounts Receivable', 'debit', true, true),
    (v_gl_vat_in, v_tenant_a, 'asset', '1401', 'ضريبة قيمة مضافة مدخلات', 'Input VAT', 'debit', true, true),
    (v_gl_ap, v_tenant_a, 'liability', '2101', 'ذمم الموردين', 'Accounts Payable', 'credit', true, true),
    (v_gl_vat_out, v_tenant_a, 'liability', '2201', 'ضريبة قيمة مضافة مخرجات', 'Output VAT', 'credit', true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'إيرادات المبيعات', 'Sales Revenue', 'credit', true, true),
    (v_gl_cogs, v_tenant_a, 'expense', '5101', 'تكلفة البضاعة المباعة', 'Cost of Goods Sold', 'debit', true, true);

  insert into public.warehouses (id, tenant_id, branch_id, code, name_ar, name_en, inventory_gl_account_id, allow_negative_stock)
  values
    (v_wh1, v_tenant_a, v_br1, 'WH-ROXY', 'مخزن روكسي', 'Roxy Warehouse', v_gl_inv, false),
    (v_wh2, v_tenant_a, v_br2, 'WH-OBOUR', 'مخزن العبور', 'Obour Warehouse', v_gl_inv, false);

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, default_sale_price, default_purchase_cost, default_tax_rate, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id)
  values (v_item, v_tenant_a, 'DRESS-001', 'فستان سهرة كلاسيك', 'Classic Evening Dress', 'stocked', 200, 100, 14, v_gl_inv, v_gl_cogs, v_gl_sales);

  insert into public.customers (id, tenant_id, branch_id, receivable_gl_account_id, code, name_ar, name_en, credit_limit, payment_terms_days)
  values (v_cust, v_tenant_a, v_br1, v_gl_ar, 'C-01', 'عميل جملة أ', 'Wholesale Customer A', 2000, 30);

  insert into public.suppliers (id, tenant_id, payable_gl_account_id, code, name_ar, name_en, payment_terms_days)
  values (v_supp, v_tenant_a, v_gl_ap, 'S-01', 'مصنع أزياء أ', 'Apparel Factory A', 30);

  -- Impersonate Tenant A
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  perform public.create_fiscal_year_with_periods(v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31');

  -- TEST 1: Purchase #1 (10 units @ 100 + 14% VAT) + Purchase #2 (10 units @ 140 + 14% VAT)
  -- Expected IAS 2 WAC = (1000 + 1400) / 20 = 120.0000
  insert into public.purchase_invoices (tenant_id, invoice_date, due_date, supplier_id, branch_id, warehouse_id, payable_gl_account_id, inventory_gl_account_id, tax_gl_account_id, created_by)
  values (v_tenant_a, date '2026-02-01', date '2026-03-03', v_supp, v_br1, v_wh1, v_gl_ap, v_gl_inv, v_gl_vat_in, v_user_a)
  returning id into v_pinv1;

  insert into public.purchase_invoice_lines (tenant_id, purchase_invoice_id, line_number, item_id, qty, unit_cost, tax_rate)
  values (v_tenant_a, v_pinv1, 1, v_item, 10, 100, 14);
  perform * from public.post_purchase_invoice(v_pinv1);

  insert into public.purchase_invoices (tenant_id, invoice_date, due_date, supplier_id, branch_id, warehouse_id, payable_gl_account_id, inventory_gl_account_id, tax_gl_account_id, created_by)
  values (v_tenant_a, date '2026-02-02', date '2026-03-04', v_supp, v_br1, v_wh1, v_gl_ap, v_gl_inv, v_gl_vat_in, v_user_a)
  returning id into v_pinv2;

  insert into public.purchase_invoice_lines (tenant_id, purchase_invoice_id, line_number, item_id, qty, unit_cost, tax_rate)
  values (v_tenant_a, v_pinv2, 1, v_item, 10, 140, 14);
  perform * from public.post_purchase_invoice(v_pinv2);

  select qty_on_hand, avg_unit_cost into v_qty, v_wac
  from public.inventory_balances where warehouse_id = v_wh1 and item_id = v_item;

  if v_qty <> 20.0000 or v_wac <> 120.0000 then
    raise exception 'FAIL [IAS 2 WAC]: Expected qty=20, WAC=120.0000, got qty=%, WAC=%', v_qty, v_wac;
  end if;

  -- TEST 2: Sales Invoice (5 units @ 200 + 14% VAT) -> COGS must equal 5 * 120 = 600.0000
  insert into public.sales_invoices (tenant_id, invoice_date, due_date, customer_id, branch_id, warehouse_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, created_by)
  values (v_tenant_a, date '2026-02-05', date '2026-03-07', v_cust, v_br1, v_wh1, v_gl_ar, v_gl_sales, v_gl_vat_out, v_gl_cogs, v_gl_inv, v_user_a)
  returning id into v_sinv1;

  insert into public.sales_invoice_lines (tenant_id, sales_invoice_id, line_number, item_id, qty, unit_price, tax_rate)
  values (v_tenant_a, v_sinv1, 1, v_item, 5, 200, 14);

  select total_cogs into v_cogs from public.post_sales_invoice(v_sinv1);
  if v_cogs <> 600.0000 then
    raise exception 'FAIL [IFRS 15 / IAS 2 COGS]: Expected COGS=600.0000, got %', v_cogs;
  end if;

  -- TEST 3: Negative stock rejection (try selling 50 when only 15 left)
  insert into public.sales_invoices (tenant_id, payment_mode, invoice_date, due_date, customer_id, branch_id, warehouse_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, created_by)
  values (v_tenant_a, 'cash', date '2026-02-06', date '2026-02-06', v_cust, v_br1, v_wh1, v_gl_ar, v_gl_sales, v_gl_vat_out, v_gl_cogs, v_gl_inv, v_user_a)
  returning id into v_sinv_over;

  insert into public.sales_invoice_lines (tenant_id, sales_invoice_id, line_number, item_id, qty, unit_price, tax_rate)
  values (v_tenant_a, v_sinv_over, 1, v_item, 50, 200, 0);

  v_blocked := false;
  begin
    perform * from public.post_sales_invoice(v_sinv_over);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Negative Stock]: Overselling beyond available stock was not blocked!';
  end if;

  -- TEST 4: Credit Limit enforcement (Customer limit=2000, current AR=1140, trying another 1000 credit sale)
  insert into public.sales_invoices (tenant_id, payment_mode, invoice_date, due_date, customer_id, branch_id, warehouse_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, created_by)
  values (v_tenant_a, 'credit', date '2026-02-06', date '2026-03-08', v_cust, v_br1, v_wh1, v_gl_ar, v_gl_sales, v_gl_vat_out, v_gl_cogs, v_gl_inv, v_user_a)
  returning id into v_sinv_credit;

  insert into public.sales_invoice_lines (tenant_id, sales_invoice_id, line_number, item_id, qty, unit_price, tax_rate)
  values (v_tenant_a, v_sinv_credit, 1, v_item, 5, 200, 0);

  v_blocked := false;
  begin
    perform * from public.post_sales_invoice(v_sinv_credit);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Credit Limit]: Credit limit exceedance was not blocked!';
  end if;

  -- TEST 5: Inter-Branch Stock Transfer (5 units WH1 -> WH2)
  perform * from public.post_stock_transfer(v_tenant_a, v_wh1, v_wh2, v_item, date '2026-02-07', 5, 'تحويل بين الفروع');

  select qty_on_hand, avg_unit_cost into v_qty, v_wac
  from public.inventory_balances where warehouse_id = v_wh2 and item_id = v_item;
  if v_qty <> 5.0000 or v_wac <> 120.0000 then
    raise exception 'FAIL [Transfer]: Expected WH2 qty=5 WAC=120, got qty=% WAC=%', v_qty, v_wac;
  end if;

  -- TEST 6: Sales Invoice Reversal restores WH1 qty from 10 -> 15
  perform * from public.reverse_sales_invoice(v_sinv1, date '2026-02-08', 'مرتجع بيع كامل');

  select qty_on_hand into v_qty
  from public.inventory_balances where warehouse_id = v_wh1 and item_id = v_item;
  if v_qty <> 15.0000 then
    raise exception 'FAIL [Sales Reversal]: Expected WH1 qty=15 after reversal, got %', v_qty;
  end if;

  -- TEST 7: Trial Balance strictly balanced across all posted entries
  select coalesce(sum(ending_debit), 0), coalesce(sum(ending_credit), 0)
  into v_tb_d, v_tb_c
  from public.get_trial_balance(v_tenant_a, null, null, null, null);
  if v_tb_d <> v_tb_c or v_tb_d <= 0 then
    raise exception 'FAIL [Trial Balance]: Unbalanced ledger debit=% credit=%', v_tb_d, v_tb_c;
  end if;

  -- TEST 8: Tenant B Isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.sales_invoices where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Isolation]: Tenant B saw % sales invoices from Tenant A!', v_count;
  end if;
  select count(*) into v_count from public.inventory_balances where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Isolation]: Tenant B saw % inventory balances from Tenant A!', v_count;
  end if;

  raise notice 'ALL MK ERP PHASES 6 & 7 (IAS 2 WAC, IFRS 15 SALES, PURCHASES & ISOLATION) TESTS PASSED!';
end;
$$;

rollback;
