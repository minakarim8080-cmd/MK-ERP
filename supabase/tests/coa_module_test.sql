-- =============================================================================
-- MK ERP — Chart of Accounts (COA) & Template Integration Tests
-- Transactional verification: rolls back completely, leaving zero test data.
-- =============================================================================

begin;

do $$
declare
  v_tenant_a uuid;
  v_tenant_b uuid;
  v_user_a_admin uuid := gen_random_uuid();
  v_user_a_auditor uuid := gen_random_uuid();
  v_user_b_admin uuid := gen_random_uuid();
  v_role_a_admin uuid;
  v_role_a_auditor uuid;
  v_role_b_admin uuid;

  v_l1_id uuid;
  v_l2_id uuid;
  v_l3_id uuid;
  v_l4_id uuid;
  v_l5_id uuid;
  v_l5_offset_id uuid;
  v_b_l1_id uuid;
  v_dummy_id uuid;

  v_fy_id uuid;
  v_je_id uuid;
  v_je_header_id uuid;

  v_ins_1 integer;
  v_skip_1 integer;
  v_ins_2 integer;
  v_skip_2 integer;

  v_batch_ins integer;
  v_batch_skip integer;
  v_batch_err integer;
  v_batch_errs jsonb;

  v_b_count integer;
  v_summary_posted integer;
  v_summary_debit numeric;
  v_summary_credit numeric;
  v_summary_net numeric;
  v_blocked boolean;
begin
  -- 0. Bootstrap two isolated test tenants + users + roles
  insert into auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  values
    (v_user_a_admin, '00000000-0000-0000-0000-000000000000', 'coa_a_admin_' || replace(v_user_a_admin::text, '-', '') || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"COA Admin A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_a_auditor, '00000000-0000-0000-0000-000000000000', 'coa_a_auditor_' || replace(v_user_a_auditor::text, '-', '') || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"COA Auditor A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_b_admin, '00000000-0000-0000-0000-000000000000', 'coa_b_admin_' || replace(v_user_b_admin::text, '-', '') || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"COA Admin B"}'::jsonb, 'authenticated', 'authenticated', now(), now());

  insert into public.tenants (slug, name, currency_code, subscription_status, is_active)
  values
    ('coa-test-a-' || left(v_user_a_admin::text, 8), 'شركة اختبار أ', 'EGP', 'active', true)
  returning id into v_tenant_a;

  insert into public.tenants (slug, name, currency_code, subscription_status, is_active)
  values
    ('coa-test-b-' || left(v_user_b_admin::text, 8), 'شركة اختبار ب', 'EGP', 'active', true)
  returning id into v_tenant_b;

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  select id into v_role_a_admin from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_a_auditor from public.roles where tenant_id = v_tenant_a and code = 'auditor';
  select id into v_role_b_admin from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a_admin, v_role_a_admin, 'all', 'active'),
    (v_tenant_a, v_user_a_auditor, v_role_a_auditor, 'all', 'active'),
    (v_tenant_b, v_user_b_admin, v_role_b_admin, 'all', 'active');

  -- Open fiscal year & periods for Tenant A (as Admin A)
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);

  -- Create fiscal year & periods directly as postgres then switch back
  perform set_config('role', 'postgres', true);
  insert into public.fiscal_years (tenant_id, code, name_ar, start_date, end_date, status)
  values (v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31', 'open')
  returning id into v_fy_id;

  insert into public.fiscal_periods (tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status)
  values (v_tenant_a, v_fy_id, 12, 'ديسمبر 2026', date '2026-12-01', date '2026-12-31', 'open');

  -- Switch to Tenant A Admin via JWT claims + authenticated role
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);

  -- =========================================================================
  -- Test 1: Apply platform COA template & verify idempotency on repeat
  -- =========================================================================
  select t.inserted_count, t.skipped_count
    into v_ins_1, v_skip_1
  from public.apply_coa_template_to_tenant(v_tenant_a, 'mk_standard_ar_eg') t;

  if v_ins_1 < 50 then
    raise exception 'FAIL [Test 1a]: Expected >= 50 template accounts inserted, got %', v_ins_1;
  end if;

  select t.inserted_count, t.skipped_count
    into v_ins_2, v_skip_2
  from public.apply_coa_template_to_tenant(v_tenant_a, 'mk_standard_ar_eg') t;

  if v_ins_2 <> 0 or v_skip_2 <> v_ins_1 then
    raise exception 'FAIL [Test 1b]: Expected idempotent repeat (0 inserted, % skipped), got (% inserted, % skipped)',
      v_ins_1, v_ins_2, v_skip_2;
  end if;

  -- =========================================================================
  -- Test 2: Hierarchy account_level auto-calculation (L1 -> L5)
  -- =========================================================================
  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', '9', 'أصل اختبار', 'Test Asset', 'debit', 'balance_sheet', false, false)
  returning id into v_l1_id;

  insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', v_l1_id, '91', 'مستوى 2', 'L2', 'debit', 'balance_sheet', false, false)
  returning id into v_l2_id;

  insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', v_l2_id, '911', 'مستوى 3', 'L3', 'debit', 'balance_sheet', false, false)
  returning id into v_l3_id;

  insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', v_l3_id, '9111', 'مستوى 4', 'L4', 'debit', 'balance_sheet', false, false)
  returning id into v_l4_id;

  insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', v_l4_id, '911100', 'مستوى 5 فرعي', 'L5 Posting', 'debit', 'balance_sheet', true, true)
  returning id into v_l5_id;

  if (select account_level from public.accounts where id = v_l5_id) <> 5 then
    raise exception 'FAIL [Test 2]: Expected account_level = 5 for L5 account';
  end if;

  -- =========================================================================
  -- Test 3: Unique (tenant_id, account_code) duplicate rejection
  -- =========================================================================
  v_blocked := false;
  begin
    insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable)
    values (v_tenant_a, 'asset', v_l4_id, '911100', 'كود مكرر', 'Dup Code', 'debit', 'balance_sheet', true);
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 3]: Duplicate account_code within same tenant was allowed!';
  end if;

  -- =========================================================================
  -- Test 4: Posting account cannot have child accounts
  -- =========================================================================
  v_blocked := false;
  begin
    insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable)
    values (v_tenant_a, 'asset', v_l5_id, '9111001', 'ابن تحت فرعي', 'Child under posting', 'debit', 'balance_sheet', true);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 4]: Child account created under posting account!';
  end if;

  -- =========================================================================
  -- Test 5: Circular parent-child update rejection
  -- =========================================================================
  v_blocked := false;
  begin
    update public.accounts set parent_account_id = v_l3_id where id = v_l1_id;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 5]: Circular hierarchy (L1 parent -> L3) was allowed!';
  end if;

  -- =========================================================================
  -- Test 6: Cross-tenant parent_account_id rejection & RLS tenant isolation
  -- =========================================================================
  -- Switch to Tenant B Admin and create one root account
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b_admin::text, 'role', 'authenticated')::text, true);

  select count(*) into v_b_count from public.accounts;
  if v_b_count <> 0 then
    raise exception 'FAIL [Test 6a]: Tenant B can see % accounts belonging to Tenant A!', v_b_count;
  end if;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_b, 'asset', '1', 'أصول الشركة ب', 'Tenant B Assets', 'debit', 'balance_sheet', false, false)
  returning id into v_b_l1_id;

  -- Switch back to Tenant A Admin and attempt linking parent_account_id to Tenant B's account
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    insert into public.accounts (tenant_id, account_type_code, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable)
    values (v_tenant_a, 'asset', v_b_l1_id, '999', 'ربط عابر للشركات', 'Cross tenant parent', 'debit', 'balance_sheet', false);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 6b]: Cross-tenant parent_account_id was allowed!';
  end if;

  -- =========================================================================
  -- Test 7: Group account cannot be posted to via post_journal_entry;
  --         Deleting account with lines blocked; Changing code after posting blocked;
  --         get_coa_account_summary returns exact posted figures
  -- =========================================================================
  select id into v_l5_offset_id
  from public.accounts
  where tenant_id = v_tenant_a and account_code = '211100';

  -- 7a: Attempt posting to group account v_l4_id
  insert into public.journal_entries (tenant_id, entry_date, description, source_module, created_by)
  values (v_tenant_a, date '2026-12-10', 'اختبار منع ترحيل التجميعي', 'manual', v_user_a_admin)
  returning id into v_je_header_id;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit, base_debit, base_credit)
  values
    (v_tenant_a, v_je_header_id, 1, v_l4_id, 1000, 0, 1000, 0),
    (v_tenant_a, v_je_header_id, 2, v_l5_offset_id, 0, 1000, 0, 1000);

  v_blocked := false;
  begin
    perform public.post_journal_entry(v_je_header_id);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 7a]: Posting to non-postable group account succeeded!';
  end if;

  -- 7b: Valid posting to v_l5_id & v_l5_offset_id
  insert into public.journal_entries (tenant_id, entry_date, description, source_module, created_by)
  values (v_tenant_a, date '2026-12-10', 'قيد اختبار حقيقي', 'manual', v_user_a_admin)
  returning id into v_je_id;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit, base_debit, base_credit)
  values
    (v_tenant_a, v_je_id, 1, v_l5_id, 2500.50, 0, 2500.50, 0),
    (v_tenant_a, v_je_id, 2, v_l5_offset_id, 0, 2500.50, 0, 2500.50);

  perform public.post_journal_entry(v_je_id);

  -- 7c: Attempt deleting account with lines
  v_blocked := false;
  begin
    delete from public.accounts where id = v_l5_id;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 7c]: Account with journal lines was deleted!';
  end if;

  -- 7d: Attempt changing account_code after posted transactions exist
  v_blocked := false;
  begin
    update public.accounts set account_code = '911199' where id = v_l5_id;
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 7d]: Account code was changed after posted lines!';
  end if;

  -- 7e: Soft deactivation allowed on account
  update public.accounts set is_active = false where id = v_l5_id;

  -- 7f: get_coa_account_summary reflects exact posted balances
  select s.posted_lines_count, s.total_debit, s.total_credit, s.net_balance
    into v_summary_posted, v_summary_debit, v_summary_credit, v_summary_net
  from public.get_coa_account_summary(v_tenant_a, v_l5_id) s;

  if v_summary_posted <> 1 or v_summary_debit <> 2500.50 or v_summary_credit <> 0 or v_summary_net <> 2500.50 then
    raise exception 'FAIL [Test 7f]: Unexpected summary values: posted=%, debit=%, credit=%, net=%',
      v_summary_posted, v_summary_debit, v_summary_credit, v_summary_net;
  end if;

  -- =========================================================================
  -- Test 8: Batch import skips duplicates and inserts valid rows cleanly
  -- =========================================================================
  select b.inserted_count, b.skipped_count, b.error_count, b.errors
    into v_batch_ins, v_batch_skip, v_batch_err, v_batch_errs
  from public.import_coa_accounts_batch(
    v_tenant_a,
    jsonb_build_array(
      jsonb_build_object(
        'account_code', '911100',
        'parent_code', '9111',
        'account_name_ar', 'مكرر موجود',
        'account_type_code', 'asset',
        'normal_balance', 'debit',
        'financial_statement', 'balance_sheet',
        'account_level', 5,
        'is_postable', true
      ),
      jsonb_build_object(
        'account_code', '911101',
        'parent_code', '9111',
        'account_name_ar', 'حساب مستورد جديد',
        'account_name_en', 'New Imported Account',
        'account_type_code', 'asset',
        'normal_balance', 'debit',
        'financial_statement', 'balance_sheet',
        'account_level', 5,
        'is_postable', true,
        'needs_review', true,
        'review_note', 'ملاحظة مراجعة اختبارية'
      )
    ),
    'coa_test_batch'
  ) b;

  if v_batch_ins <> 1 or v_batch_skip <> 1 or v_batch_err <> 0 then
    raise exception 'FAIL [Test 8]: Expected (ins=1, skip=1, err=0), got (ins=%, skip=%, err=%, errs=%)',
      v_batch_ins, v_batch_skip, v_batch_err, v_batch_errs;
  end if;

  -- =========================================================================
  -- Test 9: Auditor (read-only) blocked from creating/modifying COA via RLS & RPC
  -- =========================================================================
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_auditor::text, 'role', 'authenticated')::text, true);

  v_blocked := false;
  begin
    insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable)
    values (v_tenant_a, 'asset', '9888', 'محاولة غير مصرحة', 'Unauthorized', 'debit', 'balance_sheet', false);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 9a]: Auditor was able to insert into public.accounts!';
  end if;

  v_blocked := false;
  begin
    perform public.import_coa_accounts_batch(v_tenant_a, '[]'::jsonb, 'unauthorized');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 9b]: Auditor was able to call import_coa_accounts_batch!';
  end if;

  raise notice 'ALL_9_COA_INTEGRATION_TESTS_PASSED';
end;
$$;

rollback;
