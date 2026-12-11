-- =============================================================================
-- MK ERP — Phase 3 Automated Verification Tests
-- Covers: Multi-Currency & Dated FX, IAS 21 FX Revaluation, Bank CSV Import
-- & Line Matching, Period Close Checklist, ETA Vault Zero-Read Security,
-- ETA v1.0 Field Validation & Idempotency, and Auditable VAT Return Report.
-- Transactional verification: rolls back completely, leaving zero test data.
-- =============================================================================

begin;

do $$
declare
  v_tenant_a uuid;
  v_tenant_b uuid;
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a_admin uuid;
  v_role_b_admin uuid;

  v_fy_id uuid;
  v_fp_id uuid;
  v_acc_bank_usd uuid;
  v_acc_capital uuid;
  v_acc_fx_gain uuid;
  v_acc_fx_loss uuid;
  v_acc_ar uuid;
  v_acc_sales uuid;
  v_acc_vat_out uuid;
  v_acc_wrong uuid;

  v_rate numeric;
  v_je_open_id uuid;
  v_je_draft_id uuid;
  v_bank_jel_id uuid;
  v_wrong_jel_id uuid;
  v_rev_je_id uuid;
  v_rev_diff numeric;

  v_bank_acct_id uuid;
  v_import_id uuid;
  v_ins_cnt integer;
  v_skip_cnt integer;
  v_line_1_id uuid;
  v_line_2_id uuid;

  v_cl record;
  v_cust_id uuid;
  v_item_id uuid;
  v_inv_id uuid;
  v_val jsonb;
  v_sub_id_1 uuid;
  v_sub_status_1 text;
  v_sub_dup_1 boolean;
  v_sub_id_2 uuid;
  v_sub_status_2 text;
  v_sub_dup_2 boolean;

  v_vat_row record;
  v_blocked boolean;
  v_vault_rows integer;
begin
  -- Bootstrap two isolated tenants + users
  insert into auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'p3_a_' || left(v_user_a::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Phase 3 Admin A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'p3_b_' || left(v_user_b::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Phase 3 Admin B"}'::jsonb, 'authenticated', 'authenticated', now(), now());

  insert into public.tenants (slug, name, currency_code, subscription_status, max_branches, max_users, is_active)
  values ('p3-a-' || left(v_user_a::text, 8), 'شركة المرحلة 3 أ', 'EGP', 'active', 5, 10, true)
  returning id into v_tenant_a;

  insert into public.tenants (slug, name, currency_code, subscription_status, max_branches, max_users, is_active)
  values ('p3-b-' || left(v_user_b::text, 8), 'شركة المرحلة 3 ب', 'EGP', 'active', 5, 10, true)
  returning id into v_tenant_b;

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  select id into v_role_a_admin from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_b_admin from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a_admin, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b_admin, 'all', 'active');

  -- =========================================================================
  -- Test 1: Default Currencies Provisioning, Dated FX & Tenant Isolation
  -- =========================================================================
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  if (select count(*) from public.currencies where tenant_id = v_tenant_a and code in ('EGP', 'USD', 'EUR', 'SAR')) <> 4 then
    raise exception 'FAIL [Test 1a]: Expected 4 provisioned currencies for Tenant A!';
  end if;

  insert into public.exchange_rates (tenant_id, from_currency, to_currency, rate, effective_date, source, created_by)
  values
    (v_tenant_a, 'USD', 'EGP', 48.500000, date '2026-01-15', 'cbe', v_user_a),
    (v_tenant_a, 'USD', 'EGP', 50.000000, date '2026-06-01', 'cbe', v_user_a);

  select effective_rate into v_rate from public.get_effective_exchange_rate(v_tenant_a, 'USD', 'EGP', date '2026-03-10');
  if v_rate <> 48.500000 then
    raise exception 'FAIL [Test 1b]: Expected 48.50 on 2026-03-10, got %!', v_rate;
  end if;

  select effective_rate into v_rate from public.get_effective_exchange_rate(v_tenant_a, 'USD', 'EGP', date '2026-07-01');
  if v_rate <> 50.000000 then
    raise exception 'FAIL [Test 1c]: Expected 50.00 on 2026-07-01, got %!', v_rate;
  end if;

  select effective_rate into v_rate from public.get_effective_exchange_rate(v_tenant_a, 'EGP', 'USD', date '2026-07-01');
  if v_rate <> 0.020000 then
    raise exception 'FAIL [Test 1d]: Expected inverse rate 0.020000, got %!', v_rate;
  end if;

  -- Verify Tenant B isolation on exchange rates & RPC
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  if (select count(*) from public.exchange_rates where tenant_id = v_tenant_a) <> 0 then
    raise exception 'FAIL [Test 1e]: Tenant B saw Tenant A exchange rates!';
  end if;

  v_blocked := false;
  begin
    perform * from public.get_effective_exchange_rate(v_tenant_a, 'USD', 'EGP', date '2026-07-01');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 1f]: Tenant B queried Tenant A FX rate via RPC!';
  end if;

  -- =========================================================================
  -- Test 2: IAS 21 Unrealized FX Revaluation Atomic Posting
  -- =========================================================================
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  select public.create_fiscal_year_with_periods(v_tenant_a, 'FY2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31')
    into v_fy_id;

  select id into v_fp_id
  from public.fiscal_periods
  where tenant_id = v_tenant_a and fiscal_year_id = v_fy_id and period_number = 6;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', '121210', 'بنك CIB دولار', 'CIB USD Bank', 'debit', 'balance_sheet', true, true)
  returning id into v_acc_bank_usd;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'equity', '211100', 'رأس المال المدفوع', 'Paid-in Capital', 'credit', 'balance_sheet', true, true)
  returning id into v_acc_capital;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'revenue', '422102', 'أرباح فروق العملة', 'FX Gain', 'credit', 'income_statement', true, true)
  returning id into v_acc_fx_gain;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'expense', '332102', 'خسائر فروق العملة', 'FX Loss', 'debit', 'income_statement', true, true)
  returning id into v_acc_fx_loss;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', '122100', 'العملاء المحليين', 'Local Customers', 'debit', 'balance_sheet', true, true)
  returning id into v_acc_ar;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'revenue', '411100', 'إيراد مبيعات', 'Sales Revenue', 'credit', 'income_statement', true, true)
  returning id into v_acc_sales;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'liability', '223100', 'ضريبة القيمة المضافة مخرجات', 'Output VAT', 'credit', 'balance_sheet', true, true)
  returning id into v_acc_vat_out;

  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'expense', '321100', 'مصروف رواتب', 'Salaries', 'debit', 'income_statement', true, true)
  returning id into v_acc_wrong;

  -- Post 1,000 USD @ 48.50 = 48,500 EGP
  insert into public.journal_entries (tenant_id, entry_date, description, source_module, created_by)
  values (v_tenant_a, date '2026-06-10', 'إيداع رأس مال بالدولار', 'manual', v_user_a)
  returning id into v_je_open_id;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, description, currency_code, exchange_rate, debit, credit, base_debit, base_credit)
  values (v_tenant_a, v_je_open_id, 1, v_acc_bank_usd, 'إيداع بنكي دولار', 'USD', 48.50, 1000, 0, 48500, 0)
  returning id into v_bank_jel_id;

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, description, currency_code, exchange_rate, debit, credit, base_debit, base_credit)
  values (v_tenant_a, v_je_open_id, 2, v_acc_capital, 'مقابل رأس المال', 'EGP', 1, 0, 48500, 0, 48500);

  perform public.post_journal_entry(v_je_open_id);

  -- Revalue at closing rate 50.00 -> Gain = 50,000 - 48,500 = +1,500 EGP
  select r.out_journal_entry_id, r.net_fx_difference
    into v_rev_je_id, v_rev_diff
  from public.post_fx_revaluation_entry(
    v_tenant_a, date '2026-06-30', 'USD', 50.00,
    v_acc_bank_usd, v_acc_fx_gain, v_acc_fx_loss, null, 'تقييم إقفال يونيو'
  ) r;

  if v_rev_diff <> 1500.00 then
    raise exception 'FAIL [Test 2a]: Expected net FX diff 1500.00, got %!', v_rev_diff;
  end if;

  if (select total_debit from public.journal_entries where id = v_rev_je_id) <> 1500.00
     or (select total_credit from public.journal_entries where id = v_rev_je_id) <> 1500.00 then
    raise exception 'FAIL [Test 2b]: FX revaluation journal entry unbalanced!';
  end if;

  -- Original historical entry must remain immutable at 48,500
  if (select base_debit from public.journal_entry_lines where id = v_bank_jel_id) <> 48500.00 then
    raise exception 'FAIL [Test 2c]: Original posted historical entry was altered!';
  end if;

  -- Zero-diff rerun blocked
  v_blocked := false;
  begin
    perform * from public.post_fx_revaluation_entry(
      v_tenant_a, date '2026-06-30', 'USD', 50.00,
      v_acc_bank_usd, v_acc_fx_gain, v_acc_fx_loss
    );
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 2d]: Zero-diff FX revaluation was not blocked!';
  end if;

  -- =========================================================================
  -- Test 3: Bank Statement CSV Deduplication & GL Line Matching
  -- =========================================================================
  insert into public.treasury_accounts (tenant_id, gl_account_id, account_kind, code, name_ar, name_en, bank_name, currency_code)
  values (v_tenant_a, v_acc_bank_usd, 'bank', 'BNK-USD-01', 'بنك CIB دولار', 'CIB USD Bank', 'CIB', 'USD')
  returning id into v_bank_acct_id;

  select i.out_import_id, i.inserted_count, i.skipped_duplicates
    into v_import_id, v_ins_cnt, v_skip_cnt
  from public.import_bank_statement_lines(
    v_tenant_a, v_bank_acct_id, 'june_2026.csv', 'sha256-hash-file-1',
    '{}'::jsonb,
    '[
      {"transaction_date":"2026-06-10","description":"إيداع رأس مال","reference":"REF-01","debit":0,"credit":48500,"running_balance":48500},
      {"transaction_date":"2026-06-29","description":"رسوم بنكية","reference":"FEE-01","debit":120,"credit":0,"running_balance":48380}
    ]'::jsonb
  ) i;

  if v_ins_cnt <> 2 or v_skip_cnt <> 0 then
    raise exception 'FAIL [Test 3a]: Expected 2 inserted / 0 skipped, got % / %!', v_ins_cnt, v_skip_cnt;
  end if;

  -- Same file hash must be rejected
  v_blocked := false;
  begin
    perform * from public.import_bank_statement_lines(
      v_tenant_a, v_bank_acct_id, 'june_2026_copy.csv', 'sha256-hash-file-1',
      '{}'::jsonb,
      '[{"transaction_date":"2026-06-10","description":"إيداع رأس مال","reference":"REF-01","debit":0,"credit":48500,"running_balance":48500}]'::jsonb
    );
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 3b]: Duplicate bank CSV file_hash was accepted!';
  end if;

  -- Different file hash overlapping 1 line skips duplicate line automatically
  select i.inserted_count, i.skipped_duplicates
    into v_ins_cnt, v_skip_cnt
  from public.import_bank_statement_lines(
    v_tenant_a, v_bank_acct_id, 'june_2026_part2.csv', 'sha256-hash-file-2',
    '{}'::jsonb,
    '[
      {"transaction_date":"2026-06-10","description":"إيداع رأس مال","reference":"REF-01","debit":0,"credit":48500,"running_balance":48500},
      {"transaction_date":"2026-06-30","description":"تسوية إيداع","reference":"REF-02","debit":0,"credit":500,"running_balance":48880}
    ]'::jsonb
  ) i;

  if v_ins_cnt <> 1 or v_skip_cnt <> 1 then
    raise exception 'FAIL [Test 3c]: Expected 1 inserted / 1 skipped duplicate line, got % / %!', v_ins_cnt, v_skip_cnt;
  end if;

  select id into v_line_1_id from public.bank_statement_lines
  where import_id = v_import_id and reference = 'REF-01';
  select id into v_line_2_id from public.bank_statement_lines
  where import_id = v_import_id and reference = 'FEE-01';

  -- Create a draft journal with wrong GL to test matching rejection
  insert into public.journal_entries (tenant_id, entry_date, description, source_module, created_by)
  values (v_tenant_a, date '2026-06-20', 'قيد مسودة غير مرحّل', 'manual', v_user_a)
  returning id into v_je_draft_id;
  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, description, currency_code, exchange_rate, debit, credit, base_debit, base_credit)
  values (v_tenant_a, v_je_draft_id, 1, v_acc_wrong, 'بند غير مرحّل', 'EGP', 1, 100, 0, 100, 0)
  returning id into v_wrong_jel_id;

  v_blocked := false;
  begin
    perform public.match_bank_statement_line(v_line_1_id, 'match', v_wrong_jel_id, null, null);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 3d]: Matched bank line to draft/wrong GL line!';
  end if;

  -- Valid match + exclude completes reconciliation of import 1
  perform public.match_bank_statement_line(v_line_1_id, 'match', v_bank_jel_id, null, null);
  perform public.match_bank_statement_line(v_line_2_id, 'exclude', null, null, 'رسوم بنكية نهاية الشهر');

  if (select status from public.bank_statement_imports where id = v_import_id) <> 'reconciled' then
    raise exception 'FAIL [Test 3e]: Import status did not transition to reconciled!';
  end if;

  -- =========================================================================
  -- Test 4: Period Close Readiness Checklist
  -- =========================================================================
  select * into v_cl from public.get_period_close_checklist(v_fp_id);
  if v_cl.draft_journals_count <> 1 or v_cl.is_balanced <> true or v_cl.is_ready_to_close <> false then
    raise exception 'FAIL [Test 4]: Checklist mismatch (drafts=%, balanced=%, ready=%)!',
      v_cl.draft_journals_count, v_cl.is_balanced, v_cl.is_ready_to_close;
  end if;

  -- =========================================================================
  -- Test 5: ETA Configuration Isolation & Zero-Read Vault Security
  -- =========================================================================
  insert into public.eta_configurations (
    tenant_id, environment, is_enabled, tax_registration_number, activity_code,
    issuer_name_ar, governorate, street, building_number, has_client_secret
  )
  values (
    v_tenant_a, 'preprod', true, '100200300', '4641',
    'شركة المرحلة 3 أ للتجارة', 'القاهرة', 'شارع التحرير', '15', true
  );

  perform set_config('role', 'postgres', true);
  insert into public.eta_credentials_vault (tenant_id, environment, client_id_encrypted, client_secret_encrypted)
  values (v_tenant_a, 'preprod', 'enc-cid', 'enc-csec');

  -- Tenant B sees 0 configs of Tenant A
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  if (select count(*) from public.eta_configurations where tenant_id = v_tenant_a) <> 0 then
    raise exception 'FAIL [Test 5a]: Tenant B saw Tenant A ETA configuration!';
  end if;

  -- Even Tenant A Admin cannot read eta_credentials_vault via authenticated role
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    select count(*) into v_vault_rows from public.eta_credentials_vault;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 5b]: Authenticated user was able to query eta_credentials_vault!';
  end if;

  -- =========================================================================
  -- Test 6: ETA Validation, Idempotency & Rejection/Acceptance Sync
  -- =========================================================================
  insert into public.customers (tenant_id, code, name_ar, name_en, eta_party_type, tax_registration_number, country_code, governorate, address, building_number)
  values (v_tenant_a, 'CUST-ETA-1', 'شركة الأمل للتوزيع', 'Al Amal Dist', 'B', null, 'EG', 'الجيزة', 'الهرم', '10')
  returning id into v_cust_id;

  insert into public.items (tenant_id, sku, name_ar, name_en, item_type, valuation_method, default_sale_price, default_tax_rate, sales_gl_account_id, eta_item_type, eta_item_code, eta_unit_type)
  values (v_tenant_a, 'SRV-ETA-01', 'خدمة استشارية', 'Consulting Service', 'service', 'weighted_average', 1000, 14, v_acc_sales, 'EGS', null, 'EA')
  returning id into v_item_id;

  insert into public.sales_invoices (
    tenant_id, document_type, payment_mode, invoice_date, due_date, customer_id,
    receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id,
    currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, created_by
  )
  values (
    v_tenant_a, 'invoice', 'credit', date '2026-06-25', date '2026-07-25', v_cust_id,
    v_acc_ar, v_acc_sales, v_acc_vat_out,
    'EGP', 1, 1000, 0, 140, 1140, v_user_a
  )
  returning id into v_inv_id;

  insert into public.sales_invoice_lines (
    tenant_id, sales_invoice_id, line_number, item_id, qty, unit_price,
    discount_amount, tax_rate, line_subtotal, line_tax, line_total
  )
  values (
    v_tenant_a, v_inv_id, 1, v_item_id, 1, 1000, 0, 14, 1000, 140, 1140
  );

  -- Fails validation while draft + missing customer TRN + missing item EGS code
  v_val := public.validate_sales_invoice_for_eta(v_inv_id, 'preprod');
  if (v_val ->> 'is_valid')::boolean <> false or jsonb_array_length(v_val -> 'errors') < 3 then
    raise exception 'FAIL [Test 6a]: Expected validation failure on draft/incomplete invoice!';
  end if;

  -- Complete customer TRN + item EGS code & post sales invoice
  update public.customers set tax_registration_number = '200300400' where id = v_cust_id;
  update public.items set eta_item_code = 'EG-100200300-001' where id = v_item_id;
  perform public.post_sales_invoice(v_inv_id);

  v_val := public.validate_sales_invoice_for_eta(v_inv_id, 'preprod');
  if (v_val ->> 'is_valid')::boolean <> true then
    raise exception 'FAIL [Test 6b]: Valid posted invoice failed ETA validation: %', v_val;
  end if;

  -- Prepare twice with same idempotency -> returns existing on 2nd call
  select p.out_submission_id, p.out_status, p.out_is_duplicate
    into v_sub_id_1, v_sub_status_1, v_sub_dup_1
  from public.prepare_eta_submission(v_inv_id, 'preprod', null) p;

  select p.out_submission_id, p.out_status, p.out_is_duplicate
    into v_sub_id_2, v_sub_status_2, v_sub_dup_2
  from public.prepare_eta_submission(v_inv_id, 'preprod', null) p;

  if v_sub_dup_1 <> false or v_sub_dup_2 <> true or v_sub_id_1 <> v_sub_id_2 then
    raise exception 'FAIL [Test 6c]: ETA submission idempotency check failed!';
  end if;

  -- Simulate rejection -> re-prepare -> accept -> verify sync & immutability
  perform public.record_eta_submission_outcome(v_sub_id_1, 'rejected', null, null, null, 'Invalid receiver address', '{}'::jsonb);
  if (select e_invoice_status from public.sales_invoices where id = v_inv_id) <> 'rejected' then
    raise exception 'FAIL [Test 6d]: Sales invoice e_invoice_status did not sync to rejected!';
  end if;

  perform * from public.prepare_eta_submission(v_inv_id, 'preprod', null);
  perform public.record_eta_submission_outcome(v_sub_id_1, 'accepted', 'ETA-UUID-999', 'SUB-888', 'LONG-777', null, '{}'::jsonb);

  if (select e_invoice_status from public.sales_invoices where id = v_inv_id) <> 'accepted'
     or (select e_invoice_uuid from public.sales_invoices where id = v_inv_id) <> 'ETA-UUID-999' then
    raise exception 'FAIL [Test 6e]: Sales invoice did not sync accepted UUID!';
  end if;

  v_blocked := false;
  begin
    perform public.record_eta_submission_outcome(v_sub_id_1, 'rejected', null, null, null, 'tamper', '{}'::jsonb);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 6f]: Accepted ETA submission allowed status overwrite to rejected!';
  end if;

  -- =========================================================================
  -- Test 7: Auditable VAT Return Report Accuracy
  -- =========================================================================
  select * into v_vat_row
  from public.get_vat_tax_report(v_tenant_a, date '2026-06-01', date '2026-06-30', null)
  where direction = 'output_sales' and tax_rate = 14;

  if v_vat_row is null or v_vat_row.taxable_base <> 1000 or v_vat_row.tax_amount <> 140 then
    raise exception 'FAIL [Test 7]: VAT Return Report totals mismatch (base=%, tax=%)!',
      v_vat_row.taxable_base, v_vat_row.tax_amount;
  end if;
end;
$$;

rollback;
