-- ============================================================================
-- MK ERP — Specialized Modules Wave 1 Automated Verification Suite
-- ============================================================================
-- Covers all 7 Wave 1 Gates across Tenant A and Tenant B inside ROLLBACK:
--   1. Asset Category & Capitalization (`post_acquisition_entry := true`) -> balanced JE
--   2. Period Depreciation Run (Straight-Line + Declining-Balance + fully_depreciated)
--   3. Idempotent re-run (`processed = 0`) & closed period rejection (`42501`)
--   4. Asset Disposal with Gain (`proceeds > NBV`) and Loss (`proceeds < NBV`)
--   5. Financial Budget 12-period even distribution (zero rounding drift)
--   6. Live GL-backed Budget vs Actual Variance (`over_budget` / `achieved`)
--   7. Cross-tenant RLS isolation & 100% balanced posted journals
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br_a uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_bank uuid := gen_random_uuid();
  v_gl_asset uuid := gen_random_uuid();
  v_gl_accum uuid := gen_random_uuid();
  v_gl_depr_exp uuid := gen_random_uuid();
  v_gl_gain_loss uuid := gen_random_uuid();
  v_gl_rev uuid := gen_random_uuid();
  v_gl_opex uuid := gen_random_uuid();

  v_fy_id uuid;
  v_p1_id uuid;
  v_p2_id uuid;

  v_cat_sl uuid;
  v_cat_db uuid;
  v_asset_sl uuid;
  v_asset_db uuid;
  v_asset_full uuid;

  v_depr_cnt integer;
  v_depr_tot numeric;
  v_depr_je uuid;
  v_nbv numeric;
  v_status text;

  v_disp_je uuid;
  v_gain_loss numeric;
  v_blocked boolean;

  v_budget_id uuid;
  v_sum_budget numeric;
  v_je_id uuid;
  v_var_row record;
  v_unbalanced integer;
  v_cross_cnt integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w1-a-' || substr(v_tenant_a::text, 1, 6), 'Wave1 Alpha Co', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w1-b-' || substr(v_tenant_b::text, 1, 6), 'Wave1 Beta Co', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  -- Grant Wave 1 permissions inside test regardless of whether 0054 was run yet
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, p.key
  from public.roles r
  cross join public.permissions p
  where r.tenant_id in (v_tenant_a, v_tenant_b)
    and r.code in ('tenant_admin', 'chief_accountant')
    and p.key in (
      'accounting.assets.read', 'accounting.assets.manage', 'accounting.assets.depreciate',
      'accounting.budgets.read', 'accounting.budgets.manage'
    )
  on conflict (role_id, permission_key) do nothing;

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'HQ', 'Main Branch', 'الفرع الرئيسي', true);

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w1-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Chief A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w1-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Chief B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, is_active)
  values
    (v_gl_bank, v_tenant_a, 'asset', '1102', 'البنك', 'Bank', 'debit', 'balance_sheet', true, true),
    (v_gl_asset, v_tenant_a, 'asset', '1501', 'آلات ومعدات', 'Machinery', 'debit', 'balance_sheet', true, true),
    (v_gl_accum, v_tenant_a, 'asset', '1591', 'مجمع إهلاك آلات', 'Accum Depr', 'credit', 'balance_sheet', true, true),
    (v_gl_rev, v_tenant_a, 'revenue', '4101', 'إيرادات المبيعات', 'Sales Revenue', 'credit', 'income_statement', true, true),
    (v_gl_gain_loss, v_tenant_a, 'revenue', '4201', 'أرباح وخسائر استبعاد أصول', 'Asset Disposal Gain/Loss', 'credit', 'income_statement', true, true),
    (v_gl_opex, v_tenant_a, 'expense', '5201', 'مصروفات إيجار وتشغيل', 'Operating Expenses', 'debit', 'income_statement', true, true),
    (v_gl_depr_exp, v_tenant_a, 'expense', '5301', 'مصروف الإهلاك', 'Depreciation Expense', 'debit', 'income_statement', true, true);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  v_fy_id := public.create_fiscal_year_with_periods(v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31');
  select id into v_p1_id from public.fiscal_periods where fiscal_year_id = v_fy_id and period_number = 1;
  select id into v_p2_id from public.fiscal_periods where fiscal_year_id = v_fy_id and period_number = 2;

  -- --------------------------------------------------------------------------
  -- GATE 1: Asset Category & Capitalization
  -- --------------------------------------------------------------------------
  select id into v_cat_sl from public.upsert_fixed_asset_category(
    v_tenant_a, null, 'MACH', 'آلات ومعدات', 'Machinery',
    'straight_line', 12, 25.00, v_gl_asset, v_gl_accum, v_gl_depr_exp, v_gl_gain_loss, true
  );
  select id into v_cat_db from public.upsert_fixed_asset_category(
    v_tenant_a, null, 'COMP', 'حاسبات', 'Computers',
    'declining_balance', 36, 24.00, v_gl_asset, v_gl_accum, v_gl_depr_exp, v_gl_gain_loss, true
  );

  -- SL Asset: Cost = 12,000, Salvage = 0, 12 months => 1,000/month
  select id into v_asset_sl from public.create_or_activate_fixed_asset(
    v_tenant_a, v_cat_sl, v_br_a, null, 'FA-SL-01', 'ماكينة قص', 'Cutting Machine',
    'SN-100', 'Floor 1', date '2026-01-01', date '2026-01-01', 12000, 0, 0,
    null, null, null, true, v_gl_bank, 'Capitalized SL machine'
  );

  -- DB Asset: Cost = 10,000, Declining 24%/year => 200/month in Jan
  select id into v_asset_db from public.create_or_activate_fixed_asset(
    v_tenant_a, v_cat_db, v_br_a, null, 'FA-DB-01', 'خادم سحابي محلي', 'Server',
    'SN-200', 'Server Room', date '2026-01-01', date '2026-01-01', 10000, 0, 0,
    null, null, null, true, v_gl_bank, 'Capitalized DB server'
  );

  -- Final-month SL asset: Cost = 12,000, Opening Accum = 11,000 -> Jan depr 1,000 -> fully_depreciated
  select id into v_asset_full from public.create_or_activate_fixed_asset(
    v_tenant_a, v_cat_sl, v_br_a, null, 'FA-END-01', 'أصل في آخر شهر', 'Ending Asset',
    null, null, date '2025-02-01', date '2025-02-01', 12000, 0, 11000,
    null, 12, null, false, null, null
  );

  -- --------------------------------------------------------------------------
  -- GATE 2: Period Depreciation Run (SL + DB + fully_depreciated)
  -- --------------------------------------------------------------------------
  select processed_assets_count, total_depreciation, out_journal_entry_id
    into v_depr_cnt, v_depr_tot, v_depr_je
  from public.run_period_depreciation(v_tenant_a, v_p1_id, null);

  if v_depr_cnt <> 3 or v_depr_tot <> 2200.00 then
    raise exception 'FAIL [Gate 2a]: Expected 3 assets and 2200.00 depreciation (1000+200+1000), got count=% total=%',
      v_depr_cnt, v_depr_tot;
  end if;

  select status, net_book_value into v_status, v_nbv from public.fixed_assets where id = v_asset_full;
  if v_status <> 'fully_depreciated' or v_nbv <> 0 then
    raise exception 'FAIL [Gate 2b]: Final-period asset did not become fully_depreciated (status=%, nbv=%)', v_status, v_nbv;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 3: Idempotency & Closed Period Guard
  -- --------------------------------------------------------------------------
  select processed_assets_count, total_depreciation
    into v_depr_cnt, v_depr_tot
  from public.run_period_depreciation(v_tenant_a, v_p1_id, null);

  if v_depr_cnt <> 0 or v_depr_tot <> 0 then
    raise exception 'FAIL [Gate 3a]: Duplicate depreciation run was not idempotent!';
  end if;

  perform public.close_fiscal_period(v_p2_id);
  v_blocked := false;
  begin
    perform * from public.run_period_depreciation(v_tenant_a, v_p2_id, null);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 3b]: Depreciation ran inside a closed fiscal period!';
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 4: Disposal with Gain & Disposal with Loss
  -- --------------------------------------------------------------------------
  -- Dispose SL asset (NBV = 11,000) for Proceeds = 13,500 => Gain = +2,500
  select out_journal_entry_id, net_gain_loss into v_disp_je, v_gain_loss
  from public.dispose_fixed_asset(v_asset_sl, date '2026-01-31', 13500, v_gl_bank, v_gl_gain_loss, 'Sold with profit');
  if v_gain_loss <> 2500.00 then
    raise exception 'FAIL [Gate 4a]: Expected +2500 disposal gain, got %', v_gain_loss;
  end if;

  -- Dispose DB asset (NBV = 9,800) for Proceeds = 7,000 => Loss = -2,800
  select out_journal_entry_id, net_gain_loss into v_disp_je, v_gain_loss
  from public.dispose_fixed_asset(v_asset_db, date '2026-01-31', 7000, v_gl_bank, v_gl_gain_loss, 'Sold with loss');
  if v_gain_loss <> -2800.00 then
    raise exception 'FAIL [Gate 4b]: Expected -2800 disposal loss, got %', v_gain_loss;
  end if;

  select status, net_book_value into v_status, v_nbv from public.fixed_assets where id = v_asset_sl;
  if v_status <> 'disposed' or v_nbv <> 0 then
    raise exception 'FAIL [Gate 4c]: Disposed asset status=% nbv=%', v_status, v_nbv;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 5: Financial Budget 12-Period Distribution
  -- --------------------------------------------------------------------------
  v_budget_id := public.upsert_financial_budget_with_lines(
    v_tenant_a, null, v_fy_id, 'BUD-2026', 'موازنة 2026', 'FY2026 Budget',
    v_br_a, null, 85.00, 'active', 'Wave 1 test budget',
    jsonb_build_array(
      jsonb_build_object('account_id', v_gl_rev, 'target_amount', 120000, 'distribute_evenly', true),
      jsonb_build_object('account_id', v_gl_opex, 'target_amount', 10000, 'distribute_evenly', true)
    )
  );

  select round(sum(target_amount), 2) into v_sum_budget
  from public.financial_budget_lines where budget_id = v_budget_id;
  if v_sum_budget <> 130000.00 then
    raise exception 'FAIL [Gate 5]: Distributed budget total expected 130000.00, got %', v_sum_budget;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 6: Live GL-Backed Variance Report
  -- --------------------------------------------------------------------------
  insert into public.journal_entries (tenant_id, entry_date, description, source_module, created_by)
  values (v_tenant_a, date '2026-01-15', 'مبيعات ومصروفات اختبار الموازنة', 'manual', v_user_a)
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id,
    description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
  )
  values
    (v_tenant_a, v_je_id, 1, v_gl_bank, v_br_a, 'تحصيل مبيعات', 'EGP', 1, 15000, 0, 15000, 0),
    (v_tenant_a, v_je_id, 2, v_gl_rev, v_br_a, 'إيراد فعلي', 'EGP', 1, 0, 15000, 0, 15000),
    (v_tenant_a, v_je_id, 3, v_gl_opex, v_br_a, 'مصروف فعلي', 'EGP', 1, 1200, 0, 1200, 0),
    (v_tenant_a, v_je_id, 4, v_gl_bank, v_br_a, 'سداد مصروف', 'EGP', 1, 0, 1200, 0, 1200);

  perform public.post_journal_entry(v_je_id);

  -- Period 1 OPEX budget = round(10000/12, 2) = 833.33; actual = 1200 -> over_budget!
  select * into v_var_row
  from public.get_budget_variance_report(v_budget_id, v_p1_id)
  where account_id = v_gl_opex;

  if v_var_row.actual_amount <> 1200.00 or v_var_row.health_status <> 'over_budget' then
    raise exception 'FAIL [Gate 6a]: OPEX variance mismatch: actual=% status=%', v_var_row.actual_amount, v_var_row.health_status;
  end if;

  -- Period 1 Revenue budget = 10000; actual = 15000 -> achieved!
  select * into v_var_row
  from public.get_budget_variance_report(v_budget_id, v_p1_id)
  where account_id = v_gl_rev;

  if v_var_row.actual_amount <> 15000.00 or v_var_row.health_status <> 'achieved' then
    raise exception 'FAIL [Gate 6b]: Revenue variance mismatch: actual=% status=%', v_var_row.actual_amount, v_var_row.health_status;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 7: Cross-Tenant Isolation & Balanced Ledger Check
  -- --------------------------------------------------------------------------
  select count(*) into v_unbalanced
  from public.journal_entries
  where tenant_id = v_tenant_a and round(total_debit, 4) <> round(total_credit, 4);
  if v_unbalanced > 0 then
    raise exception 'FAIL [Gate 7a]: Unbalanced journal entries found!';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select count(*) into v_cross_cnt from public.fixed_assets where tenant_id = v_tenant_a;
  if v_cross_cnt > 0 then
    raise exception 'FAIL [Gate 7b]: Tenant B read Tenant A fixed_assets!';
  end if;

  v_blocked := false;
  begin
    perform * from public.get_budget_variance_report(v_budget_id, null);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 7c]: Tenant B accessed Tenant A budget variance report!';
  end if;

  raise notice 'ALL 7 WAVE 1 GATES PASSED PERFECTLY!';
end $$;

rollback;
