-- ============================================================================
-- MK ERP — Phase 4: Treasury & Banking Automated Integration Test Suite
-- ============================================================================
-- Verifies receipts, payments, internal transfers, atomic GL integration,
-- duplicate posting prevention, immutability, reversal synchronization,
-- daily cash position accuracy, and 2-tenant RLS isolation inside ROLLBACK.
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_branch_a uuid := gen_random_uuid();
  v_branch_b uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_cash uuid := gen_random_uuid();
  v_gl_bank uuid := gen_random_uuid();
  v_gl_rev uuid := gen_random_uuid();
  v_gl_exp uuid := gen_random_uuid();

  v_ta_cash uuid := gen_random_uuid();
  v_ta_bank uuid := gen_random_uuid();

  v_v_receipt uuid;
  v_v_payment uuid;
  v_v_transfer uuid;
  v_je_id uuid;
  v_cash_bal numeric(18, 4);
  v_bank_bal numeric(18, 4);
  v_tb_debit numeric(18, 4);
  v_tb_credit numeric(18, 4);
  v_count integer;
  v_blocked boolean;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: Run migrations 0001-0009 first.';
  end if;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'tr-test-a-' || substr(v_tenant_a::text, 1, 6), 'Treasury Tenant A', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'tr-test-b-' || substr(v_tenant_b::text, 1, 6), 'Treasury Tenant B', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values
    (v_branch_a, v_tenant_a, 'A1', 'Branch A', 'فرع أ', true),
    (v_branch_b, v_tenant_b, 'B1', 'Branch B', 'فرع ب', true);

  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a, 'treasury-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Treasury A"}'),
    (v_user_b, 'treasury-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Treasury B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  -- Setup GL accounts & Treasury Cashbox/Bank for Tenant A
  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'خزينة رئيسية', 'Main Cash', 'debit', true, true),
    (v_gl_bank, v_tenant_a, 'asset', '1102', 'بنك تجاري', 'Commercial Bank', 'debit', true, true),
    (v_gl_rev, v_tenant_a, 'revenue', '4101', 'إيرادات نقدية', 'Cash Revenue', 'credit', true, true),
    (v_gl_exp, v_tenant_a, 'expense', '5101', 'مصروفات تشغيل', 'Operating Expense', 'debit', true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en)
  values
    (v_ta_cash, v_tenant_a, v_branch_a, v_gl_cash, 'cashbox', 'CSH-01', 'خزينة فرع أ', 'Branch A Cashbox'),
    (v_ta_bank, v_tenant_a, v_branch_a, v_gl_bank, 'bank', 'BNK-01', 'الحساب البنكي الرئيسي', 'Main Bank Account');

  -- Impersonate Tenant A Chief Accountant
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  perform public.create_fiscal_year_with_periods(
    v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31'
  );

  -- TEST 1: Post Receipt Voucher (50,000 EGP) -> Cash = 50,000, GL Journal Posted
  insert into public.treasury_vouchers (
    tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
    branch_id, party_name, description, amount, created_by
  )
  values (
    v_tenant_a, 'receipt', date '2026-02-01', v_ta_cash, v_gl_rev,
    v_branch_a, 'عميل اختباري', 'تحصيل إيراد نقدي', 50000.0000, v_user_a
  )
  returning id into v_v_receipt;

  select journal_entry_id into v_je_id from public.post_treasury_voucher(v_v_receipt);
  if v_je_id is null then
    raise exception 'FAIL [Treasury Test 1]: Receipt voucher did not create linked GL journal entry!';
  end if;

  -- TEST 2: Post Payment Voucher (12,500 EGP) -> Cash = 37,500
  insert into public.treasury_vouchers (
    tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
    branch_id, party_name, description, amount, created_by
  )
  values (
    v_tenant_a, 'payment', date '2026-02-02', v_ta_cash, v_gl_exp,
    v_branch_a, 'مورد خدمات', 'سداد مصروف تشغيل', 12500.0000, v_user_a
  )
  returning id into v_v_payment;

  perform * from public.post_treasury_voucher(v_v_payment);

  -- TEST 3: Post Cash Deposit (20,000 EGP Cash -> Bank) -> Cash = 17,500, Bank = 20,000
  insert into public.treasury_vouchers (
    tenant_id, voucher_type, voucher_date, treasury_account_id, destination_treasury_account_id,
    branch_id, description, amount, created_by
  )
  values (
    v_tenant_a, 'cash_deposit', date '2026-02-03', v_ta_cash, v_ta_bank,
    v_branch_a, 'إيداع نقدي من الخزينة للبنك', 20000.0000, v_user_a
  )
  returning id into v_v_transfer;

  perform * from public.post_treasury_voucher(v_v_transfer);

  -- Verify Daily Cash Position derived from GL
  select current_balance into v_cash_bal
  from public.get_daily_cash_position(v_tenant_a, date '2026-02-28', v_branch_a)
  where treasury_account_id = v_ta_cash;

  select current_balance into v_bank_bal
  from public.get_daily_cash_position(v_tenant_a, date '2026-02-28', v_branch_a)
  where treasury_account_id = v_ta_bank;

  if v_cash_bal <> 17500.0000 or v_bank_bal <> 20000.0000 then
    raise exception 'FAIL [Treasury Test 3]: Expected Cash=17500 & Bank=20000, got Cash=% Bank=%', v_cash_bal, v_bank_bal;
  end if;

  -- TEST 4: Prevent Duplicate Posting & Immutability
  v_blocked := false;
  begin
    perform * from public.post_treasury_voucher(v_v_receipt);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Treasury Test 4a]: Duplicate voucher posting was allowed!';
  end if;

  delete from public.treasury_vouchers where id = v_v_receipt;
  select count(*) into v_count from public.treasury_vouchers where id = v_v_receipt;
  if v_count <> 1 then
    raise exception 'FAIL [Treasury Test 4b]: Posted treasury voucher was deleted!';
  end if;

  -- TEST 5: Atomic Reversal reverses BOTH Voucher and Linked GL Entry (Payment reversed -> Cash returns to 30,000)
  perform * from public.reverse_treasury_voucher(v_v_payment, date '2026-02-04', 'تصحيح مبلغ الصرف');

  select current_balance into v_cash_bal
  from public.get_daily_cash_position(v_tenant_a, date '2026-02-28', v_branch_a)
  where treasury_account_id = v_ta_cash;

  if v_cash_bal <> 30000.0000 then
    raise exception 'FAIL [Treasury Test 5]: After payment reversal expected Cash=30000, got %', v_cash_bal;
  end if;

  -- Verify Trial Balance remains strictly balanced
  select coalesce(sum(ending_debit), 0), coalesce(sum(ending_credit), 0)
  into v_tb_debit, v_tb_credit
  from public.get_trial_balance(v_tenant_a, date '2026-01-01', date '2026-12-31', null, null);

  if v_tb_debit <> v_tb_credit or v_tb_debit <> 50000.0000 then
    raise exception 'FAIL [Treasury Test 6]: Trial balance mismatch (debit=%, credit=%)', v_tb_debit, v_tb_credit;
  end if;

  -- TEST 7: Tenant B Isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.treasury_accounts where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Treasury Test 7a]: Tenant B saw % treasury accounts from Tenant A!', v_count;
  end if;

  select count(*) into v_count from public.treasury_vouchers where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Treasury Test 7b]: Tenant B saw % treasury vouchers from Tenant A!', v_count;
  end if;

  raise notice 'ALL MK ERP PHASE 4 TREASURY & BANKING INTEGRATION TESTS PASSED!';
end;
$$;

rollback;
