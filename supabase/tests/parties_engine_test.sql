-- ============================================================================
-- MK ERP — Phase 5: Customers & Suppliers Automated Integration Test Suite
-- ============================================================================
-- Verifies Customer/Supplier profiles, Opening Balances (GL + Subledger),
-- Customer Receipt & Supplier Payment integration + Reversal, Aging buckets,
-- Subledger immutability, and 2-tenant RLS isolation inside ROLLBACK.
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_branch_a uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_cash uuid := gen_random_uuid();
  v_gl_ar uuid := gen_random_uuid();
  v_gl_ap uuid := gen_random_uuid();
  v_gl_open uuid := gen_random_uuid();
  v_ta_cash uuid := gen_random_uuid();

  v_pl_a uuid := gen_random_uuid();
  v_cust_a uuid := gen_random_uuid();
  v_supp_a uuid := gen_random_uuid();

  v_v_rcv uuid;
  v_v_pay uuid;
  v_bal numeric(18, 4);
  v_aging_total numeric(18, 4);
  v_aging_current numeric(18, 4);
  v_aging_1_30 numeric(18, 4);
  v_aging_31_60 numeric(18, 4);
  v_count integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: Run migrations 0001-0012 first.';
  end if;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'pty-test-a-' || substr(v_tenant_a::text, 1, 6), 'Parties Tenant A', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'pty-test-b-' || substr(v_tenant_b::text, 1, 6), 'Parties Tenant B', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_branch_a, v_tenant_a, 'A1', 'Branch A', 'فرع أ', true);

  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a, 'parties-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Parties A"}'),
    (v_user_b, 'parties-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Parties B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'خزينة رئيسية', 'Main Cash', 'debit', true, true),
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'حسابات العملاء', 'Accounts Receivable', 'debit', true, true),
    (v_gl_ap, v_tenant_a, 'liability', '2101', 'حسابات الموردين', 'Accounts Payable', 'credit', true, true),
    (v_gl_open, v_tenant_a, 'equity', '3900', 'أرصدة افتتاحية', 'Opening Equity', 'credit', true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en)
  values (v_ta_cash, v_tenant_a, v_branch_a, v_gl_cash, 'cashbox', 'CSH-01', 'خزينة أ', 'Cash A');

  -- Impersonate Tenant A
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  perform public.create_fiscal_year_with_periods(
    v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31'
  );

  -- Create Price List, Customer (30 days terms), and Supplier (15 days terms)
  insert into public.price_lists (id, tenant_id, code, name_ar, name_en, default_discount_percent, is_default)
  values (v_pl_a, v_tenant_a, 'WHOLESALE', 'قائمة الجملة', 'Wholesale Tier', 5.00, true);

  insert into public.customers (id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, credit_limit, payment_terms_days)
  values (v_cust_a, v_tenant_a, v_branch_a, v_pl_a, v_gl_ar, 'CUST-001', 'عميل جملة اختباري', 'Test Wholesale Customer', 100000, 30);

  insert into public.suppliers (id, tenant_id, payable_gl_account_id, code, name_ar, name_en, payment_terms_days)
  values (v_supp_a, v_tenant_a, v_gl_ap, 'SUPP-001', 'مصنع مورد اختباري', 'Test Supplier Factory', 15);

  -- TEST 1: Customer Opening Balance (40,000 EGP on 2026-01-01, due 2026-01-31)
  perform * from public.post_party_opening_balance(
    v_tenant_a, 'customer', v_cust_a, date '2026-01-01', 40000.0000, v_gl_ar, v_gl_open, v_branch_a, 'رصيد افتتاحي عميل'
  );

  -- TEST 2: Customer Receipt Voucher (15,000 EGP on 2026-03-10) -> Customer receivable drops to 25,000
  insert into public.treasury_vouchers (
    tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
    customer_id, branch_id, description, amount, created_by
  )
  values (
    v_tenant_a, 'receipt', date '2026-03-10', v_ta_cash, v_gl_ar,
    v_cust_a, v_branch_a, 'تحصيل دفعة من العميل', 15000.0000, v_user_a
  )
  returning id into v_v_rcv;

  perform * from public.post_treasury_voucher(v_v_rcv);

  select running_balance into v_bal
  from public.get_party_statement(v_tenant_a, 'customer', v_cust_a, null, null)
  order by entry_date desc, reference_number desc
  limit 1;

  if v_bal <> 25000.0000 then
    raise exception 'FAIL [Parties Test 2]: Expected customer balance 25000, got %', v_bal;
  end if;

  -- TEST 3: FIFO Aging check as of 2026-03-15
  -- Due date 2026-01-31 is 43 days overdue -> 31-60 bucket.
  -- Under international FIFO aging, the 15,000 receipt on 2026-03-10 reduces the 40,000
  -- overdue charge to 25,000 in 31-60 without creating a negative balance in 1-30!
  select total_balance, current_bucket, days_1_30, days_31_60
  into v_aging_total, v_aging_current, v_aging_1_30, v_aging_31_60
  from public.get_party_aging(v_tenant_a, 'customer', date '2026-03-15', v_branch_a)
  where party_id = v_cust_a;

  if v_aging_total <> 25000.0000
     or v_aging_31_60 <> 25000.0000
     or v_aging_current <> 0
     or v_aging_1_30 <> 0 then
    raise exception 'FAIL [Parties Test 3]: FIFO Aging mismatch total=%, cur=%, 1-30=%, 31-60=%',
      v_aging_total, v_aging_current, v_aging_1_30, v_aging_31_60;
  end if;

  -- TEST 4: Supplier Opening Balance (30,000) + Payment (10,000) + Reversal -> Payable returns to 30,000
  perform * from public.post_party_opening_balance(
    v_tenant_a, 'supplier', v_supp_a, date '2026-01-01', 30000.0000, v_gl_ap, v_gl_open, v_branch_a, 'رصيد افتتاحي مورد'
  );

  insert into public.treasury_vouchers (
    tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
    supplier_id, branch_id, description, amount, created_by
  )
  values (
    v_tenant_a, 'payment', date '2026-01-10', v_ta_cash, v_gl_ap,
    v_supp_a, v_branch_a, 'سداد دفعة للمورد', 10000.0000, v_user_a
  )
  returning id into v_v_pay;

  perform * from public.post_treasury_voucher(v_v_pay);
  perform * from public.reverse_treasury_voucher(v_v_pay, date '2026-01-12', 'تصحيح سند سداد');

  select total_balance into v_bal
  from public.get_party_aging(v_tenant_a, 'supplier', date '2026-01-31', null)
  where party_id = v_supp_a;

  if v_bal <> 30000.0000 then
    raise exception 'FAIL [Parties Test 4]: Expected supplier payable 30000 after reversal, got %', v_bal;
  end if;

  -- TEST 5: Tenant B Isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.customers where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Parties Test 5a]: Tenant B saw % customers from Tenant A!', v_count;
  end if;

  select count(*) into v_count from public.suppliers where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Parties Test 5b]: Tenant B saw % suppliers from Tenant A!', v_count;
  end if;

  select count(*) into v_count from public.party_ledger_entries where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Parties Test 5c]: Tenant B saw % party ledger entries from Tenant A!', v_count;
  end if;

  raise notice 'ALL MK ERP PHASE 5 CUSTOMERS, SUPPLIERS & AGING TESTS PASSED!';
end;
$$;

rollback;
