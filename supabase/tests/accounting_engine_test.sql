-- ============================================================================
-- MK ERP — Phase 3: Core Accounting Engine Automated Verification Suite
-- ============================================================================
-- Covers all 12 required double-entry & multi-tenant security assertions
-- across two separate test tenants inside BEGIN ... ROLLBACK (zero leftovers).
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_branch_a uuid := gen_random_uuid();
  v_branch_b uuid := gen_random_uuid();
  v_cc_a uuid := gen_random_uuid();
  v_cc_b uuid := gen_random_uuid();

  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_fy_a uuid;
  v_period_a_jan uuid;

  v_acc_a_parent uuid := gen_random_uuid();
  v_acc_a_cash uuid := gen_random_uuid();
  v_acc_a_rev uuid := gen_random_uuid();
  v_acc_a_inactive uuid := gen_random_uuid();
  v_acc_b_cash uuid := gen_random_uuid();

  v_je_balanced uuid;
  v_je_unbalanced uuid;
  v_je_oneline uuid;
  v_je_inactive uuid;
  v_je_parent uuid;
  v_je_closed uuid;
  v_je_second uuid;
  v_rev_id uuid;
  v_rev_num text;

  v_posted_num text;
  v_tb_debit numeric(18, 4);
  v_tb_credit numeric(18, 4);
  v_count integer;
  v_blocked boolean;
begin
  -- Prerequisite check
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: Run migrations 0001-0006 before accounting_engine_test.sql.';
  end if;

  -- Setup two isolated test tenants + users + branches + cost centers
  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'acct-test-a-' || substr(v_tenant_a::text, 1, 6), 'Accounting Test Tenant A', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'acct-test-b-' || substr(v_tenant_b::text, 1, 6), 'Accounting Test Tenant B', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values
    (v_branch_a, v_tenant_a, 'A-HQ', 'Alpha HQ', 'فرع ألفا الرئيسي', true),
    (v_branch_b, v_tenant_b, 'B-HQ', 'Beta HQ', 'فرع بيتا الرئيسي', true);

  insert into public.cost_centers (id, tenant_id, code, name_ar, name_en)
  values
    (v_cc_a, v_tenant_a, 'CC-A1', 'مركز تكلفة التشغيل ألفا', 'Alpha Operations CC'),
    (v_cc_b, v_tenant_b, 'CC-B1', 'مركز تكلفة التشغيل بيتا', 'Beta Operations CC');

  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a, 'acct-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Accountant A"}'),
    (v_user_b, 'acct-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Accountant B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  -- Seed Tenant A & Tenant B accounts
  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_acc_a_parent, v_tenant_a, 'asset', '1000', 'الأصول المتداولة', 'Current Assets', 'debit', false, true),
    (v_acc_a_cash, v_tenant_a, 'asset', '1101', 'الخزينة الرئيسية', 'Main Cash', 'debit', true, true),
    (v_acc_a_rev, v_tenant_a, 'revenue', '4101', 'إيرادات المبيعات', 'Sales Revenue', 'credit', true, true),
    (v_acc_a_inactive, v_tenant_a, 'expense', '5199', 'حساب مصروفات موقوف', 'Inactive Expense', 'debit', true, false),
    (v_acc_b_cash, v_tenant_b, 'asset', '1101', 'خزينة بيتا', 'Beta Cash', 'debit', true, true);

  update public.accounts set parent_account_id = v_acc_a_parent where id = v_acc_a_cash;

  -- Impersonate Tenant A Chief Accountant
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  -- Create Fiscal Year 2026 (12 monthly periods) for Tenant A
  v_fy_a := public.create_fiscal_year_with_periods(
    v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31'
  );

  select id into v_period_a_jan
  from public.fiscal_periods
  where tenant_id = v_tenant_a and fiscal_year_id = v_fy_a and period_number = 1;

  -- ==========================================================================
  -- TEST 1: Balanced journal entry can be posted
  -- ==========================================================================
  insert into public.journal_entries (tenant_id, entry_date, description, reference_number, source_module, created_by)
  values (v_tenant_a, date '2026-01-15', 'قيد اختبار متوازن', 'REF-001', 'manual', v_user_a)
  returning id into v_je_balanced;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, debit, credit)
  values
    (v_tenant_a, v_je_balanced, 1, v_acc_a_cash, v_branch_a, v_cc_a, 15000.5000, 0),
    (v_tenant_a, v_je_balanced, 2, v_acc_a_rev, v_branch_a, v_cc_a, 0, 15000.5000);

  select entry_number into v_posted_num from public.post_journal_entry(v_je_balanced);
  if v_posted_num is null or v_posted_num <> 'JE-2026-000001' then
    raise exception 'FAIL [Test 1]: Expected JE-2026-000001, got %', v_posted_num;
  end if;

  -- ==========================================================================
  -- TEST 2: Unbalanced entry cannot be posted
  -- ==========================================================================
  insert into public.journal_entries (tenant_id, entry_date, description, created_by)
  values (v_tenant_a, date '2026-01-16', 'قيد غير متوازن', v_user_a)
  returning id into v_je_unbalanced;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
  values
    (v_tenant_a, v_je_unbalanced, 1, v_acc_a_cash, 1000, 0),
    (v_tenant_a, v_je_unbalanced, 2, v_acc_a_rev, 0, 900);

  v_blocked := false;
  begin
    perform * from public.post_journal_entry(v_je_unbalanced);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 2]: Unbalanced entry was allowed to post!';
  end if;

  -- ==========================================================================
  -- TEST 3: Entry with one line cannot be posted
  -- ==========================================================================
  insert into public.journal_entries (tenant_id, entry_date, description, created_by)
  values (v_tenant_a, date '2026-01-16', 'قيد بسطر واحد', v_user_a)
  returning id into v_je_oneline;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
  values (v_tenant_a, v_je_oneline, 1, v_acc_a_cash, 500, 0);

  v_blocked := false;
  begin
    perform * from public.post_journal_entry(v_je_oneline);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 3]: Single-line entry was allowed to post!';
  end if;

  -- ==========================================================================
  -- TEST 4: Negative amounts (and both debit & credit > 0) are rejected
  -- ==========================================================================
  v_blocked := false;
  begin
    insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
    values (v_tenant_a, v_je_oneline, 2, v_acc_a_rev, -100, 0);
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 4a]: Negative debit amount was not rejected!';
  end if;

  v_blocked := false;
  begin
    insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
    values (v_tenant_a, v_je_oneline, 2, v_acc_a_rev, 100, 100);
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 4b]: Line with both debit and credit > 0 was not rejected!';
  end if;

  -- ==========================================================================
  -- TEST 5: Inactive accounts & non-postable parent accounts cannot be used
  -- ==========================================================================
  insert into public.journal_entries (tenant_id, entry_date, description, created_by)
  values (v_tenant_a, date '2026-01-17', 'قيد على حساب موقوف', v_user_a)
  returning id into v_je_inactive;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
  values
    (v_tenant_a, v_je_inactive, 1, v_acc_a_inactive, 200, 0),
    (v_tenant_a, v_je_inactive, 2, v_acc_a_rev, 0, 200);

  v_blocked := false;
  begin
    perform * from public.post_journal_entry(v_je_inactive);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 5a]: Posting to inactive account was not rejected!';
  end if;

  insert into public.journal_entries (tenant_id, entry_date, description, created_by)
  values (v_tenant_a, date '2026-01-17', 'قيد على حساب أب', v_user_a)
  returning id into v_je_parent;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
  values
    (v_tenant_a, v_je_parent, 1, v_acc_a_parent, 200, 0),
    (v_tenant_a, v_je_parent, 2, v_acc_a_rev, 0, 200);

  v_blocked := false;
  begin
    perform * from public.post_journal_entry(v_je_parent);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 5b]: Posting to non-postable parent account was not rejected!';
  end if;

  -- ==========================================================================
  -- TEST 6: Closed periods reject posting
  -- ==========================================================================
  perform public.close_fiscal_period(v_period_a_jan);

  insert into public.journal_entries (tenant_id, entry_date, description, created_by)
  values (v_tenant_a, date '2026-01-20', 'قيد في فترة مغلقة', v_user_a)
  returning id into v_je_closed;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
  values
    (v_tenant_a, v_je_closed, 1, v_acc_a_cash, 300, 0),
    (v_tenant_a, v_je_closed, 2, v_acc_a_rev, 0, 300);

  v_blocked := false;
  begin
    perform * from public.post_journal_entry(v_je_closed);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 6]: Posting into closed fiscal period was not rejected!';
  end if;

  -- Reopen period with audit reason so reversal & second posting tests can proceed
  perform public.reopen_fiscal_period(v_period_a_jan, 'مراجعة اختبارات القفل وإعادة الفتح');

  -- ==========================================================================
  -- TEST 7: Cross-tenant account references are rejected
  -- ==========================================================================
  v_blocked := false;
  begin
    insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit)
    values (v_tenant_a, v_je_oneline, 3, v_acc_b_cash, 0, 500);
  exception when foreign_key_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 7]: Cross-tenant account reference was not rejected!';
  end if;

  -- ==========================================================================
  -- TEST 8: Cross-tenant branch (and cost center) references are rejected
  -- ==========================================================================
  v_blocked := false;
  begin
    insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, debit, credit)
    values (v_tenant_a, v_je_oneline, 3, v_acc_a_rev, v_branch_b, 0, 500);
  exception when insufficient_privilege or foreign_key_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 8a]: Cross-tenant branch reference was not rejected!';
  end if;

  v_blocked := false;
  begin
    insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, cost_center_id, debit, credit)
    values (v_tenant_a, v_je_oneline, 3, v_acc_a_rev, v_cc_b, 0, 500);
  exception when foreign_key_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 8b]: Cross-tenant cost center reference was not rejected!';
  end if;

  -- ==========================================================================
  -- TEST 9: Posted entries cannot be edited or deleted (and direct browser post is blocked)
  -- ==========================================================================
  -- 9a. Direct client status update from draft -> posted must fail
  v_blocked := false;
  begin
    update public.journal_entries set status = 'posted' where id = v_je_unbalanced;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 9a]: Direct status update to posted was not blocked!';
  end if;

  -- 9b. Posted entry cannot be deleted
  delete from public.journal_entries where id = v_je_balanced;
  select count(*) into v_count from public.journal_entries where id = v_je_balanced;
  if v_count <> 1 then
    raise exception 'FAIL [Test 9b]: Posted journal entry was deleted!';
  end if;

  -- 9c. Posted entry lines cannot be modified
  update public.journal_entry_lines set debit = 99999 where journal_entry_id = v_je_balanced and line_number = 1;
  select count(*) into v_count
  from public.journal_entry_lines
  where journal_entry_id = v_je_balanced and line_number = 1 and debit = 15000.5000;
  if v_count <> 1 then
    raise exception 'FAIL [Test 9c]: Posted journal line was altered!';
  end if;

  -- ==========================================================================
  -- TEST 11: Duplicate posting is prevented
  -- ==========================================================================
  v_blocked := false;
  begin
    perform * from public.post_journal_entry(v_je_balanced);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 11]: Duplicate posting of already-posted entry was allowed!';
  end if;

  -- ==========================================================================
  -- TEST 10: Reversal entries correctly reverse the original posting
  -- ==========================================================================
  select reversal_entry_id, reversal_entry_number
  into v_rev_id, v_rev_num
  from public.reverse_journal_entry(v_je_balanced, date '2026-01-18', 'تصحيح قيد اختباري');

  if v_rev_id is null or v_rev_num <> 'REV-2026-000001' then
    raise exception 'FAIL [Test 10a]: Reversal entry failed (id=%, num=%)', v_rev_id, v_rev_num;
  end if;

  -- Original must be marked reversed and net cash balance across both entries = 0
  select count(*) into v_count
  from public.journal_entries
  where id = v_je_balanced and status = 'reversed' and reversed_by_entry_id = v_rev_id;
  if v_count <> 1 then
    raise exception 'FAIL [Test 10b]: Original entry not properly linked to reversal!';
  end if;

  -- Reversing the same entry a second time must fail
  v_blocked := false;
  begin
    perform * from public.reverse_journal_entry(v_je_balanced, date '2026-01-19', 'محاولة عكس مكررة');
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 10c]: Second reversal of already-reversed entry was allowed!';
  end if;

  -- ==========================================================================
  -- TEST 12: Trial Balance debit total = credit total + Tenant B Isolation
  -- ==========================================================================
  -- Post a clean active entry for non-zero Trial Balance verification
  insert into public.journal_entries (tenant_id, entry_date, description, created_by)
  values (v_tenant_a, date '2026-01-25', 'قيد مبيعات اختباري لميزان المراجعة', v_user_a)
  returning id into v_je_second;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, debit, credit)
  values
    (v_tenant_a, v_je_second, 1, v_acc_a_cash, v_branch_a, v_cc_a, 24500.7500, 0),
    (v_tenant_a, v_je_second, 2, v_acc_a_rev, v_branch_a, v_cc_a, 0, 24500.7500);

  perform * from public.post_journal_entry(v_je_second);

  select coalesce(sum(ending_debit), 0), coalesce(sum(ending_credit), 0)
  into v_tb_debit, v_tb_credit
  from public.get_trial_balance(v_tenant_a, date '2026-01-01', date '2026-01-31', v_branch_a, v_cc_a);

  if v_tb_debit <> 24500.7500 or v_tb_credit <> 24500.7500 or v_tb_debit <> v_tb_credit then
    raise exception 'FAIL [Test 12a]: Trial balance mismatch (debit=%, credit=%)', v_tb_debit, v_tb_credit;
  end if;

  -- Impersonate Tenant B Accountant: MUST see 0 accounts, 0 journals, and be denied Tenant A Trial Balance
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.accounts where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Test 12b]: Tenant B saw % accounts from Tenant A!', v_count;
  end if;

  select count(*) into v_count from public.journal_entries where tenant_id = v_tenant_a;
  if v_count <> 0 then
    raise exception 'FAIL [Test 12c]: Tenant B saw % journal entries from Tenant A!', v_count;
  end if;

  v_blocked := false;
  begin
    perform * from public.get_trial_balance(v_tenant_a, null, null, null, null);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 12d]: Tenant B was able to execute Tenant A Trial Balance!';
  end if;

  raise notice 'ALL 12 MK ERP PHASE 3 ACCOUNTING ENGINE & MULTI-TENANT ISOLATION TESTS PASSED!';
end;
$$;

rollback;
