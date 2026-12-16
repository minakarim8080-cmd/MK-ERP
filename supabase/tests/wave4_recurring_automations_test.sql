-- ============================================================================
-- MK ERP — Specialized Modules Wave 4 Automated Verification Suite
-- ============================================================================
-- Covers all 6 Wave 4 Recurring Automation Gates inside ROLLBACK:
--   1. Unbalanced recurring journal template rejection
--   2. Valid monthly recurring journal (auto_post=true) -> balanced posted JE
--   3. Idempotent re-run on same date -> processed_count = 0
--   4. Monthly recurring sales invoice (auto_post=false) -> draft invoice + lines
--   5. Paused template skipped by execution engine
--   6. Cross-tenant RLS isolation across templates & execution logs
-- Triage note (2026-12-14): Aligned test setup to live public.memberships schema.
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

  v_gl_cash uuid := gen_random_uuid();
  v_gl_rent uuid := gen_random_uuid();
  v_gl_ar uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_cust_a uuid := gen_random_uuid();

  v_tpl_je public.recurring_templates%rowtype;
  v_tpl_inv public.recurring_templates%rowtype;

  v_proc integer;
  v_post integer;
  v_draft integer;
  v_fail integer;
  v_unbalanced integer;
  v_cross_cnt integer;
  v_blocked boolean;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w4-a-' || substr(v_tenant_a::text, 1, 6), 'Wave4 Alpha Co', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w4-b-' || substr(v_tenant_b::text, 1, 6), 'Wave4 Beta Co', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, p.key
  from public.roles r
  cross join public.permissions p
  where r.tenant_id in (v_tenant_a, v_tenant_b)
    and r.code in ('tenant_admin', 'chief_accountant')
    and p.key in ('automations.read', 'automations.manage')
  on conflict (role_id, permission_key) do nothing;

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'HQ', 'Main Branch', 'الفرع الرئيسي', true);

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w4-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w4-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'الصندوق الرئيسي', 'Main Cash', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'ذمم العملاء', 'Accounts Receivable', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'إيراد اشتراكات', 'Subscription Revenue', 'credit', 'income_statement', 3, true, true),
    (v_gl_rent, v_tenant_a, 'expense', '5210', 'مصروف إيجار', 'Rent Expense', 'debit', 'income_statement', 3, true, true);

  insert into public.customers (id, tenant_id, branch_id, receivable_gl_account_id, code, name_ar, name_en, credit_limit, payment_terms_days)
  values (v_cust_a, v_tenant_a, v_br_a, v_gl_ar, 'C-REC', 'شركة النيل للاشتراكات', 'Nile Co', 50000, 30);

  -- Impersonate User A
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  perform public.create_fiscal_year_with_periods(
    v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31'
  );

  -- Gate 1: Reject unbalanced journal template
  v_blocked := false;
  begin
    perform public.upsert_recurring_template(
      v_tenant_a, null, v_br_a, 'journal_entry', 'REC-BAD', 'قيد غير متوازن', 'Unbalanced',
      'monthly', 1, date '2026-04-01', null, true,
      jsonb_build_object(
        'description', 'غير متوازن',
        'lines', jsonb_build_array(
          jsonb_build_object('account_id', v_gl_rent, 'debit', 500, 'credit', 0),
          jsonb_build_object('account_id', v_gl_cash, 'debit', 0, 'credit', 400)
        )
      ),
      null
    );
  exception when sqlstate '22023' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 1]: Unbalanced recurring journal template was not rejected!';
  end if;

  -- Gate 2: Create balanced monthly recurring journal (auto_post=true) and execute
  select * into v_tpl_je from public.upsert_recurring_template(
    v_tenant_a, null, v_br_a, 'journal_entry', 'REC-RENT', 'إيجار المقر الشهري', 'Monthly Rent',
    'monthly', 1, date '2026-04-01', null, true,
    jsonb_build_object(
      'description', 'إثبات إيجار شهر أبريل',
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', v_gl_rent, 'debit', 8000, 'credit', 0),
        jsonb_build_object('account_id', v_gl_cash, 'debit', 0, 'credit', 8000)
      )
    ),
    'عقد إيجار سنوي'
  );

  select processed_count, posted_count, draft_count, failed_count
  into v_proc, v_post, v_draft, v_fail
  from public.execute_due_recurring_templates(v_tenant_a, date '2026-04-05', v_tpl_je.id);

  if v_proc <> 1 or v_post <> 1 or v_fail <> 0 then
    raise exception 'FAIL [Gate 2]: Expected 1 posted recurring JE, got proc=% post=% fail=%', v_proc, v_post, v_fail;
  end if;

  -- Gate 3: Idempotent re-run on same date -> 0 processed (next_run_date moved to 2026-05-01)
  select processed_count into v_proc
  from public.execute_due_recurring_templates(v_tenant_a, date '2026-04-05', v_tpl_je.id);

  if v_proc <> 0 then
    raise exception 'FAIL [Gate 3]: Idempotent re-run processed % templates instead of 0!', v_proc;
  end if;

  -- Gate 4: Monthly recurring sales invoice (auto_post=false) -> draft invoice
  select * into v_tpl_inv from public.upsert_recurring_template(
    v_tenant_a, null, v_br_a, 'sales_invoice', 'REC-SUB', 'اشتراك صيانة شهري', 'Monthly Retainer',
    'monthly', 1, date '2026-04-10', null, false,
    jsonb_build_object(
      'customer_id', v_cust_a,
      'payment_mode', 'credit',
      'payment_terms_days', 30,
      'receivable_gl_account_id', v_gl_ar,
      'sales_gl_account_id', v_gl_sales,
      'lines', jsonb_build_array(
        jsonb_build_object('description', 'باقة دعم فني شهرية', 'qty', 1, 'unit_price', 3000, 'tax_rate', 14)
      )
    ),
    null
  );

  select processed_count, draft_count into v_proc, v_draft
  from public.execute_due_recurring_templates(v_tenant_a, date '2026-04-10', v_tpl_inv.id);

  if v_proc <> 1 or v_draft <> 1 then
    raise exception 'FAIL [Gate 4]: Expected 1 draft recurring invoice, got proc=% draft=%', v_proc, v_draft;
  end if;

  -- Gate 5: Pausing template prevents execution on May 1
  perform public.toggle_recurring_template_status(v_tpl_je.id, 'paused');

  select processed_count into v_proc
  from public.execute_due_recurring_templates(v_tenant_a, date '2026-05-05', v_tpl_je.id);

  if v_proc <> 0 then
    raise exception 'FAIL [Gate 5]: Paused template executed unexpectedly!';
  end if;

  -- Gate 6a: Verify all posted journals are strictly balanced
  select count(*) into v_unbalanced
  from (
    select je.id
    from public.journal_entries je
    join public.journal_entry_lines jl on jl.journal_entry_id = je.id
    where je.tenant_id = v_tenant_a and je.status = 'posted'
    group by je.id
    having round(sum(jl.base_debit), 2) <> round(sum(jl.base_credit), 2)
  ) bad;

  if v_unbalanced > 0 then
    raise exception 'FAIL [Gate 6a]: Found % unbalanced journals.', v_unbalanced;
  end if;

  -- Gate 6b: Cross-tenant isolation as User B
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;
  select count(*) into v_cross_cnt from public.recurring_templates where tenant_id = v_tenant_a;
  reset role;

  if v_cross_cnt > 0 then
    raise exception 'FAIL [Gate 6b]: Tenant B read Tenant A recurring templates!';
  end if;

  raise notice 'PASS: All 6 Wave 4 Recurring Automations gates passed successfully!';
end $$;

rollback;
