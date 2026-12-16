-- ============================================================================
-- MK ERP — Phases 8, 9 & 10 Automated Integration & Isolation Test Suite
-- ============================================================================
-- Verifies POS shifts/checkout/cash variance, Discount Limit guard,
-- Expense lifecycle & immutability, HR foundation, IAS 1 Income Statement &
-- Balance Sheet reconciliation, IAS 7 Cash Flow parity, and 2-Tenant isolation.
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br1 uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_sales uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_sales uuid;
  v_role_b uuid;

  v_gl_cash uuid := gen_random_uuid();
  v_gl_bank uuid := gen_random_uuid();
  v_gl_inv uuid := gen_random_uuid();
  v_gl_vat_out uuid := gen_random_uuid();
  v_gl_cap uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_gl_cogs uuid := gen_random_uuid();
  v_gl_exp uuid := gen_random_uuid();

  v_ta_cash uuid := gen_random_uuid();
  v_ta_bank uuid := gen_random_uuid();
  v_wh1 uuid := gen_random_uuid();
  v_cc1 uuid := gen_random_uuid();
  v_item uuid := gen_random_uuid();
  v_term_id uuid := gen_random_uuid();

  v_shift_id uuid;
  v_order_total numeric(18, 4);
  v_order_cogs numeric(18, 4);
  v_exp_cash numeric(18, 4);
  v_variance numeric(18, 4);
  v_exp_cat_id uuid := gen_random_uuid();
  v_exp_v1 uuid;
  v_exp_v2 uuid;
  v_v_cap uuid;
  v_dept_id uuid := gen_random_uuid();
  v_emp_id uuid := gen_random_uuid();

  v_is_rev numeric(18, 4);
  v_is_exp numeric(18, 4);
  v_is_net numeric(18, 4);
  v_bs_asset numeric(18, 4);
  v_bs_liab numeric(18, 4);
  v_bs_eq numeric(18, 4);
  v_bs_net_row numeric(18, 4);
  v_cf_net numeric(18, 4);
  v_pos_cash_sum numeric(18, 4);
  v_kpi_rev numeric(18, 4);
  v_kpi_net numeric(18, 4);
  v_kpi_inv numeric(18, 4);
  v_count integer;
  v_blocked boolean;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: Run migrations 0001-0022 first.';
  end if;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'per-test-a-' || substr(v_tenant_a::text, 1, 6), 'POS Tenant A', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'per-test-b-' || substr(v_tenant_b::text, 1, 6), 'POS Tenant B', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br1, v_tenant_a, 'BR1', 'Maadi', 'فرع المعادي', true);

  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a, 'per-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Chief A"}'),
    (v_user_sales, 'per-sales@test.local', 'authenticated', 'authenticated', '{"full_name":"Cashier A"}'),
    (v_user_b, 'per-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Chief B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_sales from public.roles where tenant_id = v_tenant_a and code = 'sales_member';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_a, v_user_sales, v_role_sales, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'خزينة روكسي', 'Roxy Cash', 'debit', true, true),
    (v_gl_bank, v_tenant_a, 'asset', '1102', 'بنك ماكينات POS', 'POS Bank', 'debit', true, true),
    (v_gl_inv, v_tenant_a, 'asset', '1301', 'المخزون', 'Inventory', 'debit', true, true),
    (v_gl_vat_out, v_tenant_a, 'liability', '2201', 'ضريبة المخرجات', 'Output VAT', 'credit', true, true),
    (v_gl_cap, v_tenant_a, 'equity', '3101', 'رأس المال', 'Capital', 'credit', true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'مبيعات POS', 'POS Sales', 'credit', true, true),
    (v_gl_cogs, v_tenant_a, 'expense', '5101', 'تكلفة المبيعات', 'COGS', 'debit', true, true),
    (v_gl_exp, v_tenant_a, 'expense', '5201', 'مصروفات إيجار وتشغيل', 'Operating Expenses', 'debit', true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en)
  values
    (v_ta_cash, v_tenant_a, v_br1, v_gl_cash, 'cashbox', 'CSH-POS', 'صندوق الكاشير', 'POS Cashbox'),
    (v_ta_bank, v_tenant_a, v_br1, v_gl_bank, 'bank', 'BNK-POS', 'حساب ماكينة البنك', 'POS Bank');

  insert into public.cost_centers (id, tenant_id, code, name_ar, name_en)
  values (v_cc1, v_tenant_a, 'CC-ROXY', 'مركز تكلفة روكسي', 'Roxy Cost Center');

  insert into public.warehouses (id, tenant_id, branch_id, code, name_ar, name_en, inventory_gl_account_id)
  values (v_wh1, v_tenant_a, v_br1, 'WH-ROXY', 'مخزن روكسي', 'Roxy Warehouse', v_gl_inv);

  insert into public.items (id, tenant_id, sku, barcode, name_ar, name_en, item_type, default_sale_price, default_purchase_cost, default_tax_rate, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id)
  values (v_item, v_tenant_a, 'BLZ-101', '6221000101', 'بليزر نسائي فاخر', 'Luxury Women Blazer', 'stocked', 1500, 100, 14, v_gl_inv, v_gl_cogs, v_gl_sales);

  insert into public.pos_terminals (id, tenant_id, branch_id, warehouse_id, cash_treasury_account_id, bank_treasury_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, code, name_ar, name_en, max_discount_percent)
  values (v_term_id, v_tenant_a, v_br1, v_wh1, v_ta_cash, v_ta_bank, v_gl_sales, v_gl_vat_out, v_gl_cogs, v_gl_inv, 'POS-01', 'كاشير روكسي 1', 'Roxy Register 1', 10.00);

  -- Impersonate Chief Accountant A
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  perform public.create_fiscal_year_with_periods(v_tenant_a, '2026', '2026', date '2026-01-01', date '2026-12-31');

  -- Opening Stock: 10 units @ 100 = 1,000 against Capital
  perform * from public.post_stock_adjustment(
    v_tenant_a, v_wh1, v_item, date '2026-01-01', 'opening_stock', 10, 100, v_gl_cap, 'بضاعة أول المدة'
  );

  -- Capital injection into Cashbox: 10,000
  insert into public.treasury_vouchers (tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id, branch_id, description, amount, created_by)
  values (v_tenant_a, 'receipt', date '2026-01-02', v_ta_cash, v_gl_cap, v_br1, 'تمويل نقدي افتتاحي', 10000.0000, v_user_a)
  returning id into v_v_cap;
  perform * from public.post_treasury_voucher(v_v_cap);

  -- TEST 1: Cashier opens shift & discount guard blocks 20% discount without override permission
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_sales::text, 'role', 'authenticated')::text, true);
  select shift_id into v_shift_id from public.open_pos_shift(v_tenant_a, v_term_id, 1000.0000);

  v_blocked := false;
  begin
    perform * from public.post_pos_sale(
      v_tenant_a, v_shift_id, date '2026-02-10', 'cash', 2736.0000, 0, null,
      jsonb_build_array(jsonb_build_object('item_id', v_item, 'qty', 2, 'unit_price', 1500, 'discount_amount', 600, 'tax_rate', 14))
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [POS Discount Guard]: 20%% discount without override permission was allowed!';
  end if;

  -- TEST 2: Valid Mixed Payment POS Sale (2 units @ 1500 = 3000 + 14% VAT 420 = 3420; Cash 2420 + Card 1000; COGS = 200)
  select grand_total, total_cogs into v_order_total, v_order_cogs
  from public.post_pos_sale(
    v_tenant_a, v_shift_id, date '2026-02-10', 'mixed', 2420.0000, 1000.0000, null,
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'qty', 2, 'unit_price', 1500, 'discount_amount', 0, 'tax_rate', 14))
  );
  if v_order_total <> 3420.0000 or v_order_cogs <> 200.0000 then
    raise exception 'FAIL [POS Sale]: Expected grand_total=3420, COGS=200, got total=%, COGS=%', v_order_total, v_order_cogs;
  end if;

  -- TEST 3: Close Shift & Cash Reconciliation (Opening 1000 + Cash Sales 2420 = 3420; Counted 3410 -> Variance = -10)
  select expected_cash, cash_variance into v_exp_cash, v_variance
  from public.close_pos_shift(v_shift_id, 3410.0000, 'عجز تجريبي 10 جنيه');
  if v_exp_cash <> 3420.0000 or v_variance <> -10.0000 then
    raise exception 'FAIL [POS Shift Close]: Expected cash=3420 var=-10, got exp=% var=%', v_exp_cash, v_variance;
  end if;

  -- TEST 4: Expense Vouchers (Approve -> Post -> Reversal + Second Active Expense 500 EGP + HR)
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  insert into public.expense_categories (id, tenant_id, code, name_ar, name_en, default_gl_account_id)
  values (v_exp_cat_id, v_tenant_a, 'RENT', 'إيجارات', 'Rent', v_gl_exp);

  insert into public.expense_vouchers (tenant_id, voucher_date, category_id, expense_gl_account_id, treasury_account_id, branch_id, cost_center_id, description, amount, is_recurring, recurrence_interval, created_by)
  values (v_tenant_a, date '2026-02-15', v_exp_cat_id, v_gl_exp, v_ta_cash, v_br1, v_cc1, 'مصروف إيجار يتم عكسه', 1200.0000, true, 'monthly', v_user_a)
  returning id into v_exp_v1;

  perform public.approve_expense_voucher(v_exp_v1);
  perform * from public.post_expense_voucher(v_exp_v1);
  perform * from public.reverse_expense_voucher(v_exp_v1, date '2026-02-16', 'تصحيح سند مصروف');

  insert into public.expense_vouchers (tenant_id, voucher_date, category_id, expense_gl_account_id, treasury_account_id, branch_id, cost_center_id, description, amount, created_by)
  values (v_tenant_a, date '2026-02-17', v_exp_cat_id, v_gl_exp, v_ta_cash, v_br1, v_cc1, 'مصروف تشغيل فعلي', 500.0000, v_user_a)
  returning id into v_exp_v2;
  perform * from public.post_expense_voucher(v_exp_v2);

  -- HR foundation insert
  insert into public.departments (id, tenant_id, branch_id, cost_center_id, code, name_ar, name_en)
  values (v_dept_id, v_tenant_a, v_br1, v_cc1, 'SLS', 'المبيعات', 'Sales');

  insert into public.employees (id, tenant_id, department_id, branch_id, employee_code, full_name_ar, full_name_en, job_title_ar, base_salary)
  values (v_emp_id, v_tenant_a, v_dept_id, v_br1, 'EMP-001', 'أحمد محمود', 'Ahmed Mahmoud', 'مدير فرع', 8000);

  insert into public.employee_adjustments (tenant_id, employee_id, branch_id, adjustment_type, amount, created_by)
  values (v_tenant_a, v_emp_id, v_br1, 'advance', 1500, v_user_a);

  -- TEST 5: IAS 1 Income Statement -> Revenue = 3000, Expenses = 200 + 500 = 700, Net = 2300
  select
    coalesce(sum(case when account_type_code = 'revenue' then net_amount else 0 end), 0),
    coalesce(sum(case when account_type_code = 'expense' then net_amount else 0 end), 0)
  into v_is_rev, v_is_exp
  from public.get_income_statement(v_tenant_a, date '2026-01-01', date '2026-12-31', null);
  v_is_net := v_is_rev - v_is_exp;

  if v_is_rev <> 3000.0000 or v_is_exp <> 700.0000 or v_is_net <> 2300.0000 then
    raise exception 'FAIL [IAS 1 Income Statement]: Expected rev=3000 exp=700 net=2300, got rev=% exp=% net=%', v_is_rev, v_is_exp, v_is_net;
  end if;

  -- TEST 6: IAS 1 Balance Sheet Equation: Assets = Liabilities + Equity (incl. 3999-NET = 2300)
  select
    coalesce(sum(case when section_code = 'asset' then balance else 0 end), 0),
    coalesce(sum(case when section_code = 'liability' then balance else 0 end), 0),
    coalesce(sum(case when section_code = 'equity' then balance else 0 end), 0),
    coalesce(sum(case when account_code = '3999-NET' then balance else 0 end), 0)
  into v_bs_asset, v_bs_liab, v_bs_eq, v_bs_net_row
  from public.get_balance_sheet(v_tenant_a, date '2026-12-31', null);

  if v_bs_asset <> (v_bs_liab + v_bs_eq) or v_bs_net_row <> v_is_net then
    raise exception 'FAIL [IAS 1 Balance Sheet]: Assets(%) <> Liab(%) + Eq(%) or NetRow(%) <> ISNet(%)',
      v_bs_asset, v_bs_liab, v_bs_eq, v_bs_net_row, v_is_net;
  end if;

  -- TEST 7: IAS 7 Cash Flow matches Daily Cash Position total (10000 + 3420 - 500 = 12920)
  select coalesce(sum(net_cash_flow), 0) into v_cf_net
  from public.get_cash_flow_summary(v_tenant_a, date '2026-01-01', date '2026-12-31', null);

  select coalesce(sum(current_balance), 0) into v_pos_cash_sum
  from public.get_daily_cash_position(v_tenant_a, date '2026-12-31', null);

  if v_cf_net <> v_pos_cash_sum or v_cf_net <> 12920.0000 then
    raise exception 'FAIL [IAS 7 Cash Flow]: CF(%) <> CashPos(%) expected 12920', v_cf_net, v_pos_cash_sum;
  end if;

  -- TEST 8: Executive Dashboard KPIs reflect real DB figures
  select total_revenue, net_profit, inventory_value
  into v_kpi_rev, v_kpi_net, v_kpi_inv
  from public.get_executive_dashboard_kpis(v_tenant_a, null, null, null);

  if v_kpi_rev <> 3000.0000 or v_kpi_net <> 2300.0000 or v_kpi_inv <> 800.0000 then
    raise exception 'FAIL [Executive KPIs]: Expected rev=3000 net=2300 inv=800, got rev=% net=% inv=%', v_kpi_rev, v_kpi_net, v_kpi_inv;
  end if;

  -- TEST 9: Tenant B Isolation across POS, Expenses & HR
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.pos_orders where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Isolation]: Tenant B saw % POS orders from Tenant A!', v_count;
  end if;

  select count(*) into v_count from public.expense_vouchers where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Isolation]: Tenant B saw % expense vouchers from Tenant A!', v_count;
  end if;

  select count(*) into v_count from public.employees where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Isolation]: Tenant B saw % employees from Tenant A!', v_count;
  end if;

  raise notice 'ALL MK ERP PHASES 8, 9 & 10 TESTS PASSED!';
end;
$$;

rollback;
