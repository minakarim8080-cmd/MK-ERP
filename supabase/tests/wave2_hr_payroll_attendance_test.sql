-- ============================================================================
-- MK ERP — Specialized Modules Wave 2 Automated Verification Suite
-- ============================================================================
-- Covers all 7 Wave 2 Gates across Tenant A and Tenant B inside ROLLBACK:
--   1. Employee Payroll Profile update (allowances, social insurance %, tax)
--   2. Attendance & Overtime logging + Leave Request approval syncing logs
--   3. Approved Unpaid Leave + Absent days + Bonus/Advance integration in Payroll Run
--   4. Atomic Post Payroll Accrual -> Balanced GL JE + Adjustment settlement
--   5. Disburse Net Payroll via Treasury Cashbox/Bank -> Balanced GL JE
--   6. Reversal of Paid Payroll Run -> Reverses both JEs & restores unsettled adjustments
--   7. Cross-tenant RLS isolation & 100% balanced posted journals
-- Triage note (2026-12-14): Aligned test setup to live public.memberships schema.
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br_a uuid := gen_random_uuid();
  v_cc_a uuid := gen_random_uuid();
  v_dept_a uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_sal_exp uuid := gen_random_uuid();
  v_gl_ins_exp uuid := gen_random_uuid();
  v_gl_sal_pay uuid := gen_random_uuid();
  v_gl_ded_pay uuid := gen_random_uuid();
  v_gl_adv uuid := gen_random_uuid();
  v_gl_bank uuid := gen_random_uuid();
  v_ta_bank uuid := gen_random_uuid();

  v_fy_id uuid;
  v_p1_id uuid;
  v_emp_id uuid := gen_random_uuid();
  v_unpaid_type_id uuid;
  v_leave_req_id uuid;

  v_run public.payroll_runs%rowtype;
  v_line public.payroll_run_lines%rowtype;
  v_acc_je uuid;
  v_pay_je uuid;
  v_adj_status text;
  v_unbalanced integer;
  v_cross_cnt integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w2-a-' || substr(v_tenant_a::text, 1, 6), 'Wave2 Alpha Co', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w2-b-' || substr(v_tenant_b::text, 1, 6), 'Wave2 Beta Co', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, p.key
  from public.roles r
  cross join public.permissions p
  where r.tenant_id in (v_tenant_a, v_tenant_b)
    and r.code in ('tenant_admin', 'chief_accountant')
    and p.key in (
      'hr.read', 'hr.manage',
      'hr.attendance.read', 'hr.attendance.manage',
      'hr.payroll.read', 'hr.payroll.manage', 'hr.payroll.post'
    )
  on conflict (role_id, permission_key) do nothing;

  insert into public.hr_leave_types (tenant_id, code, name_ar, name_en, is_paid, annual_allowance_days)
  select t_id, lt.code, lt.name_ar, lt.name_en, lt.is_paid, lt.days
  from unnest(array[v_tenant_a, v_tenant_b]) as t_id
  cross join (
    values
      ('ANNUAL', 'إجازة سنوية', 'Annual Leave', true, 21.00),
      ('UNPAID', 'إجازة بدون راتب', 'Unpaid Leave', false, 30.00)
  ) as lt(code, name_ar, name_en, is_paid, days)
  on conflict (tenant_id, code) do nothing;

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'HQ', 'Main Branch', 'الفرع الرئيسي', true);

  insert into public.cost_centers (id, tenant_id, code, name_ar, name_en)
  values (v_cc_a, v_tenant_a, 'CC-HR', 'الموارد البشرية', 'HR Cost Center');

  insert into public.departments (id, tenant_id, branch_id, cost_center_id, code, name_ar, name_en)
  values (v_dept_a, v_tenant_a, v_br_a, v_cc_a, 'ENG', 'الهندسة', 'Engineering');

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w2-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Chief A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w2-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Chief B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries)
  values
    (v_gl_bank, v_tenant_a, 'asset', '1102', 'البنك الأهلي', 'National Bank', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_adv, v_tenant_a, 'asset', '1141', 'سلف العاملين', 'Employee Advances', 'debit', 'balance_sheet', 3, true, true),
    (v_gl_sal_pay, v_tenant_a, 'liability', '2131', 'رواتب وأجور مستحقة', 'Accrued Payroll', 'credit', 'balance_sheet', 3, true, true),
    (v_gl_ded_pay, v_tenant_a, 'liability', '2132', 'تأمينات وضرائب مستحقة', 'Payroll Taxes & Insurance Payable', 'credit', 'balance_sheet', 3, true, true),
    (v_gl_sal_exp, v_tenant_a, 'expense', '5201', 'مصروف الرواتب والأجور', 'Salaries Expense', 'debit', 'income_statement', 3, true, true),
    (v_gl_ins_exp, v_tenant_a, 'expense', '5202', 'حصة الشركة في التأمينات', 'Employer Social Insurance Expense', 'debit', 'income_statement', 3, true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en, currency_code)
  values (v_ta_bank, v_tenant_a, v_br_a, v_gl_bank, 'bank', 'BNK-01', 'بنك الرواتب', 'Payroll Bank', 'EGP');

  -- Act as User A
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into public.fiscal_years (tenant_id, code, name_ar, start_date, end_date, status)
  values (v_tenant_a, 'FY2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31', 'open')
  returning id into v_fy_id;

  insert into public.fiscal_periods (tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status)
  values (v_tenant_a, v_fy_id, 6, 'يونيو 2026', date '2026-06-01', date '2026-06-30', 'open')
  returning id into v_p1_id;

  -- Create Employee
  insert into public.employees (
    id, tenant_id, department_id, branch_id, cost_center_id,
    employee_code, full_name_ar, full_name_en, job_title_ar, hire_date, base_salary, status
  )
  values (
    v_emp_id, v_tenant_a, v_dept_a, v_br_a, v_cc_a,
    'EMP-W2', 'أحمد سامي', 'Ahmed Samy', 'مهندس برمجيات', date '2026-01-01', 12000, 'active'
  );

  -- Gate 1: Update Payroll Profile
  perform public.update_employee_payroll_profile(
    v_emp_id, 12000, 2000, 1000, 0,
    10.00, 18.00, 300, 'bank', 'EG001234', 21, v_cc_a, 'active'
  );

  -- Gate 2: Log overtime + submit/approve unpaid leave (1 day)
  perform public.upsert_hr_attendance_log(
    v_tenant_a, v_emp_id, date '2026-06-05', 'present', '09:00', '19:00', 8, 4, 'عمل إضافي 4 ساعات'
  );

  select id into v_unpaid_type_id
  from public.hr_leave_types where tenant_id = v_tenant_a and code = 'UNPAID';

  select id into v_leave_req_id
  from public.submit_hr_leave_request(
    v_tenant_a, v_emp_id, v_unpaid_type_id, date '2026-06-10', date '2026-06-10', 'ظرف عائلي'
  );

  perform public.decide_hr_leave_request(v_leave_req_id, 'approve', null);

  if not exists (
    select 1 from public.hr_attendance_logs
    where employee_id = v_emp_id and work_date = date '2026-06-10' and status = 'on_leave'
  ) then
    raise exception 'FAIL [Gate 2]: Leave approval did not sync attendance log to on_leave.';
  end if;

  -- Approved bonus (1000) & advance (1500)
  insert into public.employee_adjustments (
    tenant_id, employee_id, adjustment_type, adjustment_date, amount, status, notes, created_by
  )
  values
    (v_tenant_a, v_emp_id, 'bonus', date '2026-06-15', 1000, 'approved', 'مكافأة مشروع', v_user_a),
    (v_tenant_a, v_emp_id, 'advance', date '2026-06-12', 1500, 'approved', 'سلفة منتصف الشهر', v_user_a);

  -- Gate 3: Generate Payroll Run
  -- Expected: Base 12000, Allowances 3000, Bonus 1000, OT = 4 * (12000/30/8) * 1.5 = 300 => Gross 16300
  -- Unpaid Leave 1 day = 12000/30 = 400. Earned = 15900.
  -- Ded: Emp SI 1200 + Tax 300 + Advance 1500 = 3000 => Net = 12900. Employer SI = 2160.
  select * into v_run
  from public.generate_payroll_run(
    v_tenant_a, v_p1_id, 'PAY-2026-06', date '2026-06-30', v_br_a,
    v_gl_sal_exp, v_gl_sal_pay, v_gl_ins_exp, v_gl_ded_pay, v_gl_adv, 1.50, 'رواتب يونيو'
  );

  select * into v_line from public.payroll_run_lines where payroll_run_id = v_run.id;
  if v_line.gross_pay <> 16300.00 or v_line.absence_deduction <> 400.00 or v_line.net_pay <> 12900.00 or v_line.social_insurance_employer <> 2160.00 then
    raise exception 'FAIL [Gate 3]: Payroll calculation mismatch (gross=%, abs=%, net=%, er_si=%).',
      v_line.gross_pay, v_line.absence_deduction, v_line.net_pay, v_line.social_insurance_employer;
  end if;

  -- Gate 4: Approve & Post Accrual JE + Check adjustment settled
  perform public.approve_payroll_run(v_run.id);
  select out_journal_entry_id into v_acc_je from public.post_payroll_run(v_run.id);

  if v_acc_je is null then
    raise exception 'FAIL [Gate 4]: Accrual journal entry was not posted.';
  end if;

  select status into v_adj_status
  from public.employee_adjustments
  where employee_id = v_emp_id and adjustment_type = 'advance' limit 1;

  if v_adj_status <> 'settled' then
    raise exception 'FAIL [Gate 4]: Employee advance was not marked settled after payroll post.';
  end if;

  -- Gate 5: Disburse Net Payroll via Treasury Bank
  select out_payment_journal_entry_id into v_pay_je
  from public.pay_payroll_run(v_run.id, v_ta_bank, date '2026-06-30');

  if v_pay_je is null then
    raise exception 'FAIL [Gate 5]: Payroll payment journal entry was not posted.';
  end if;

  -- Gate 6: Reverse Paid Payroll Run -> restores adjustments to approved
  perform public.reverse_payroll_run(v_run.id, date '2026-06-30', 'تصحيح احتساب إضافي');

  select status into v_adj_status
  from public.employee_adjustments
  where employee_id = v_emp_id and adjustment_type = 'advance' limit 1;

  if v_adj_status <> 'approved' then
    raise exception 'FAIL [Gate 6]: Reversing payroll did not restore unsettled adjustments.';
  end if;

  -- Gate 7a: Verify every posted journal is 100% balanced
  select count(*) into v_unbalanced
  from (
    select je.id
    from public.journal_entries je
    join public.journal_entry_lines jl on jl.journal_entry_id = je.id
    where je.tenant_id = v_tenant_a and je.status in ('posted', 'reversed')
    group by je.id
    having round(sum(jl.base_debit), 2) <> round(sum(jl.base_credit), 2)
  ) bad;

  if v_unbalanced > 0 then
    raise exception 'FAIL [Gate 7a]: Found % unbalanced Wave 2 journal entries.', v_unbalanced;
  end if;

  -- Gate 7b: Verify cross-tenant RLS isolation as User B
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;
  select count(*) into v_cross_cnt from public.payroll_runs where tenant_id = v_tenant_a;
  reset role;

  if v_cross_cnt > 0 then
    raise exception 'FAIL [Gate 7b]: Tenant B was able to read Tenant A payroll runs!';
  end if;

  raise notice 'PASS: All 7 Wave 2 HR Payroll, Attendance & Leave gates passed successfully!';
end $$;

rollback;
