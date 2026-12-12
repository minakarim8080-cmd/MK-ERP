-- ============================================================================
-- MK ERP — Enterprise Wave 5 Automated Verification Suite
-- ============================================================================
-- Covers all 5 Wave 5 Gates across Tenant A and Tenant B inside ROLLBACK:
--   1. Partial & Full Invoice Payment Settlement + Reversal Consistency Guard
--   2. Year-End Closing Engine to Retained Earnings (P&L preserved, BS balanced)
--   3. Projects, Tasks & Billable Timesheets -> Draft Sales Invoice
--   4. Support Tickets & SLA Deadline Calculation
--   5. Strict Cross-Tenant RLS Isolation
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
  v_gl_ar uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_gl_ret uuid := gen_random_uuid();
  v_gl_exp uuid := gen_random_uuid();

  v_ta_cash uuid := gen_random_uuid();
  v_cust_a uuid := gen_random_uuid();
  v_emp_a uuid := gen_random_uuid();
  v_item_srv uuid := gen_random_uuid();

  v_fy_id uuid;
  v_inv_id uuid;
  v_v1 uuid;
  v_v2 uuid;
  v_paid numeric;
  v_bal numeric;
  v_pstatus text;
  v_blocked boolean;

  v_close_je uuid;
  v_net_inc numeric;
  v_is_rev numeric;
  v_bs_asset numeric;
  v_bs_liab numeric;
  v_bs_eq numeric;

  v_proj public.erp_projects%rowtype;
  v_task public.erp_project_tasks%rowtype;
  v_proj_inv_id uuid;
  v_tkt public.support_tickets%rowtype;
  v_cross_cnt integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w5-a-' || substr(v_tenant_a::text, 1, 6), 'Wave5 Alpha Co', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w5-b-' || substr(v_tenant_b::text, 1, 6), 'Wave5 Beta Co', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, p.key
  from public.roles r
  cross join public.permissions p
  where r.tenant_id in (v_tenant_a, v_tenant_b)
    and r.code in ('tenant_admin', 'chief_accountant')
    and p.key in ('projects.read', 'projects.manage', 'projects.bill', 'support.read', 'support.manage')
  on conflict (role_id, permission_key) do nothing;

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'HQ', 'Main Branch', 'الفرع الرئيسي', true);

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w5-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w5-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, is_active)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'الصندوق الرئيسي', 'Main Cash', 'debit', 'balance_sheet', true, true),
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'ذمم العملاء', 'Accounts Receivable', 'debit', 'balance_sheet', true, true),
    (v_gl_ret, v_tenant_a, 'equity', '3201', 'الأرباح المبقاة', 'Retained Earnings', 'credit', 'balance_sheet', true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'إيرادات خدمات', 'Service Revenue', 'credit', 'income_statement', true, true),
    (v_gl_exp, v_tenant_a, 'expense', '5201', 'مصروف تشغيل', 'Operating Expense', 'debit', 'income_statement', true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en)
  values (v_ta_cash, v_tenant_a, v_br_a, v_gl_cash, 'cashbox', 'CSH-01', 'خزينة رئيسية', 'Main Cashbox');

  insert into public.customers (id, tenant_id, branch_id, receivable_gl_account_id, code, name_ar, name_en, credit_limit, payment_terms_days)
  values (v_cust_a, v_tenant_a, v_br_a, v_gl_ar, 'C-W5', 'عميل مؤسسي', 'Enterprise Client', 500000, 30);

  insert into public.employees (id, tenant_id, branch_id, employee_code, full_name_ar, full_name_en, job_title_ar, base_salary)
  values (v_emp_a, v_tenant_a, v_br_a, 'EMP-W5', 'كريم مهندس', 'Karim Eng', 'استشاري مشاريع', 12000);

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, default_sale_price, default_purchase_cost, default_tax_rate, sales_gl_account_id)
  values (v_item_srv, v_tenant_a, 'SRV-W5', 'خدمة استشارات', 'Consulting', 'service', 1000, 0, 0, v_gl_sales);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  v_fy_id := public.create_fiscal_year_with_periods(v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31');

  -- Gate 1: Posted credit sales invoice (2,000 EGP) -> partial 800 -> full 1,200 -> reversal guard
  insert into public.sales_invoices (
    tenant_id, document_type, payment_mode, invoice_date, due_date, customer_id, branch_id,
    receivable_gl_account_id, sales_gl_account_id, currency_code, exchange_rate, created_by
  )
  values (
    v_tenant_a, 'invoice', 'credit', date '2026-03-01', date '2026-03-31', v_cust_a, v_br_a,
    v_gl_ar, v_gl_sales, 'EGP', 1, v_user_a
  )
  returning id into v_inv_id;

  insert into public.sales_invoice_lines (tenant_id, sales_invoice_id, line_number, item_id, description, qty, unit_price, discount_amount, tax_rate)
  values (v_tenant_a, v_inv_id, 1, v_item_srv, 'تطوير نظام', 2, 1000, 0, 0);

  perform * from public.post_sales_invoice(v_inv_id);

  select out_voucher_id, out_paid_amount, out_balance_due, out_payment_status
  into v_v1, v_paid, v_bal, v_pstatus
  from public.register_invoice_payment_settlement(v_tenant_a, 'sales', v_inv_id, v_ta_cash, date '2026-03-05', 800, 'REF-1', 'دفعة أولى');

  if v_paid <> 800 or v_bal <> 1200 or v_pstatus <> 'partial' then
    raise exception 'FAIL [Gate 1a]: Expected partial 800/1200, got %/%/%', v_paid, v_bal, v_pstatus;
  end if;

  -- Guard blocks reversing invoice while posted allocation exists
  v_blocked := false;
  begin
    perform * from public.reverse_sales_invoice(v_inv_id, date '2026-03-06', 'محاولة عكس مع وجود دفعة');
  exception when data_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 1b]: Reversing sales invoice with posted payment allocation was not blocked!';
  end if;

  select out_voucher_id, out_paid_amount, out_balance_due, out_payment_status
  into v_v2, v_paid, v_bal, v_pstatus
  from public.register_invoice_payment_settlement(v_tenant_a, 'sales', v_inv_id, v_ta_cash, date '2026-03-10', 1200, 'REF-2', 'دفعة نهائية');

  if v_paid <> 2000 or v_bal <> 0 or v_pstatus <> 'paid' then
    raise exception 'FAIL [Gate 1c]: Expected paid 2000/0, got %/%/%', v_paid, v_bal, v_pstatus;
  end if;

  -- Gate 2: Year-End Closing (2,000 net profit -> Retained Earnings) & IS/BS check
  select out_closing_journal_entry_id, out_net_income
  into v_close_je, v_net_inc
  from public.close_fiscal_year_to_retained_earnings(v_fy_id, v_gl_ret, 'إقفال 2026');

  if v_close_je is null or v_net_inc <> 2000 then
    raise exception 'FAIL [Gate 2a]: Expected net_income=2000 and closing JE, got net=% je=%', v_net_inc, v_close_je;
  end if;

  select coalesce(sum(case when account_type_code = 'revenue' then net_amount else 0 end), 0)
  into v_is_rev
  from public.get_income_statement(v_tenant_a, date '2026-01-01', date '2026-12-31', null);

  if v_is_rev <> 2000 then
    raise exception 'FAIL [Gate 2b]: Historical Income Statement revenue expected 2000, got %', v_is_rev;
  end if;

  select
    coalesce(sum(case when section_code = 'asset' then balance else 0 end), 0),
    coalesce(sum(case when section_code = 'liability' then balance else 0 end), 0),
    coalesce(sum(case when section_code = 'equity' then balance else 0 end), 0)
  into v_bs_asset, v_bs_liab, v_bs_eq
  from public.get_balance_sheet(v_tenant_a, date '2026-12-31', null);

  if v_bs_asset <> (v_bs_liab + v_bs_eq) then
    raise exception 'FAIL [Gate 2c]: Balance sheet out of balance after year-end close! A=% L=% E=%', v_bs_asset, v_bs_liab, v_bs_eq;
  end if;

  -- Gate 3: Projects, Tasks & Billable Timesheets -> Draft Sales Invoice
  v_proj := public.upsert_erp_project(
    v_tenant_a, null, v_br_a, 'PRJ-01', 'تنفيذ بوابة العميل', 'Portal Implementation',
    v_cust_a, null, v_emp_a, 'time_and_materials', 50000, 500, date '2026-04-01', null, 'active', null
  );
  v_task := public.upsert_erp_project_task(
    v_tenant_a, v_proj.id, null, 'تحليل المتطلبات', 'Requirements Analysis', v_emp_a, 'in_progress', 'high', 10, date '2026-04-10'
  );
  perform public.log_erp_project_timesheet(
    v_tenant_a, v_proj.id, v_emp_a, v_task.id, date '2026-04-05', 6, 500, true, 'ورشة عمل مع العميل'
  );
  v_proj_inv_id := public.bill_project_timesheets_to_sales_invoice(
    v_proj.id, date '2026-04-15', date '2026-05-15', v_gl_ar, v_gl_sales, v_item_srv
  );
  if v_proj_inv_id is null then
    raise exception 'FAIL [Gate 3]: Project timesheets billing returned null invoice ID!';
  end if;

  -- Gate 4: Support Ticket & SLA Status Workflow
  v_tkt := public.create_support_ticket(
    v_tenant_a, 'انقطاع صلاحيات الفروع', 'العميل يطلب مراجعة الصلاحيات', 'technical', 'urgent',
    v_cust_a, v_proj.id, v_br_a, v_emp_a
  );
  if v_tkt.sla_due_at <= now() then
    raise exception 'FAIL [Gate 4a]: SLA due timestamp was not set in the future!';
  end if;
  v_tkt := public.update_support_ticket_status(v_tkt.id, 'resolved', 'تم إصلاح الصلاحيات', v_emp_a);
  if v_tkt.status <> 'resolved' or v_tkt.resolved_at is null then
    raise exception 'FAIL [Gate 4b]: Support ticket resolution failed!';
  end if;

  -- Gate 5: Tenant B Isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select
    (select count(*) from public.erp_projects where tenant_id = v_tenant_a)
    + (select count(*) from public.support_tickets where tenant_id = v_tenant_a)
    + (select count(*) from public.invoice_payment_allocations where tenant_id = v_tenant_a)
  into v_cross_cnt;

  if v_cross_cnt <> 0 then
    raise exception 'FAIL [Gate 5]: Tenant B saw % rows from Tenant A!', v_cross_cnt;
  end if;

  raise notice 'ALL 5 WAVE 5 ENTERPRISE UPGRADE TESTS PASSED SUCCESSFULLY!';
end $$;

rollback;
