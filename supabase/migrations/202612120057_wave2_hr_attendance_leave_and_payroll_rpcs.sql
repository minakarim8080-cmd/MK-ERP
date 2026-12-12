-- ============================================================================
-- MK ERP — Specialized Modules Wave 2: HR Payroll, Attendance & Leave Engine
-- Migration 0057: Employee Payroll Profile, Attendance, Leave Workflow,
--                 Payroll Calculation, Balanced GL Posting, Disbursement & Reversal
-- ============================================================================

-- 1. Update Employee Payroll & Allowance Profile
create or replace function public.update_employee_payroll_profile(
  p_employee_id uuid,
  p_base_salary numeric,
  p_housing_allowance numeric default 0,
  p_transport_allowance numeric default 0,
  p_other_allowance numeric default 0,
  p_social_insurance_employee_pct numeric default 11.00,
  p_social_insurance_employer_pct numeric default 18.75,
  p_income_tax_fixed numeric default 0,
  p_payment_method text default 'bank',
  p_bank_account_iban text default null,
  p_annual_leave_quota_days numeric default 21.00,
  p_cost_center_id uuid default null,
  p_status text default 'active'
)
returns public.employees
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_emp public.employees%rowtype;
  v_updated public.employees%rowtype;
begin
  select * into v_emp from public.employees where id = p_employee_id for update;
  if not found then
    raise exception 'Employee not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_emp.tenant_id, 'hr.manage') then
    raise exception 'Unauthorized: hr.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_emp.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_emp.branch_id is not null and not public.can_access_branch(v_emp.tenant_id, v_emp.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if p_cost_center_id is not null and not exists (
    select 1 from public.cost_centers cc
    where cc.id = p_cost_center_id and cc.tenant_id = v_emp.tenant_id and cc.is_active = true
  ) then
    raise exception 'Invalid or inactive cost center.' using errcode = '22023';
  end if;

  update public.employees
  set
    base_salary = greatest(0, round(coalesce(p_base_salary, base_salary), 4)),
    housing_allowance = greatest(0, round(coalesce(p_housing_allowance, 0), 4)),
    transport_allowance = greatest(0, round(coalesce(p_transport_allowance, 0), 4)),
    other_allowance = greatest(0, round(coalesce(p_other_allowance, 0), 4)),
    social_insurance_employee_pct = least(100, greatest(0, round(coalesce(p_social_insurance_employee_pct, 0), 2))),
    social_insurance_employer_pct = least(100, greatest(0, round(coalesce(p_social_insurance_employer_pct, 0), 2))),
    income_tax_fixed = greatest(0, round(coalesce(p_income_tax_fixed, 0), 4)),
    payment_method = case when p_payment_method in ('bank', 'cash') then p_payment_method else 'bank' end,
    bank_account_iban = nullif(trim(coalesce(p_bank_account_iban, '')), ''),
    annual_leave_quota_days = greatest(0, round(coalesce(p_annual_leave_quota_days, 21), 2)),
    cost_center_id = p_cost_center_id,
    status = case when p_status in ('active', 'on_leave', 'terminated') then p_status else status end,
    updated_at = now()
  where id = p_employee_id
  returning * into v_updated;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_updated.tenant_id, v_updated.branch_id, v_actor, 'tenant', 'hr.employee_payroll_updated',
    'employee', v_updated.id,
    jsonb_build_object(
      'employee_code', v_updated.employee_code,
      'base_salary', v_updated.base_salary,
      'housing_allowance', v_updated.housing_allowance,
      'transport_allowance', v_updated.transport_allowance
    )
  );

  return v_updated;
end;
$$;

-- 2. Record / Update Attendance Log
create or replace function public.upsert_hr_attendance_log(
  p_tenant_id uuid,
  p_employee_id uuid,
  p_work_date date,
  p_status text default 'present',
  p_check_in_time time default '09:00',
  p_check_out_time time default '17:00',
  p_worked_hours numeric default 8.00,
  p_overtime_hours numeric default 0,
  p_notes text default null
)
returns public.hr_attendance_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_emp public.employees%rowtype;
  v_row public.hr_attendance_logs%rowtype;
  v_worked numeric(6, 2) := least(24, greatest(0, round(coalesce(p_worked_hours, 8), 2)));
  v_ot numeric(6, 2) := least(24, greatest(0, round(coalesce(p_overtime_hours, 0), 2)));
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'hr.attendance.manage') then
    raise exception 'Unauthorized: hr.attendance.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_emp
  from public.employees e
  where e.id = p_employee_id and e.tenant_id = p_tenant_id;

  if not found then
    raise exception 'Employee not found in active tenant.' using errcode = 'P0002';
  end if;

  if v_emp.branch_id is not null and not public.can_access_branch(p_tenant_id, v_emp.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if p_status not in ('present', 'late', 'half_day', 'absent', 'remote', 'on_leave') then
    raise exception 'Invalid attendance status.' using errcode = '22023';
  end if;

  if p_status in ('absent', 'on_leave') then
    v_worked := 0;
    v_ot := 0;
  elsif p_status = 'half_day' then
    v_worked := least(v_worked, 4.00);
  end if;

  insert into public.hr_attendance_logs (
    tenant_id, employee_id, branch_id, work_date,
    check_in_time, check_out_time, worked_hours, overtime_hours,
    status, notes, created_by
  )
  values (
    p_tenant_id, p_employee_id, v_emp.branch_id, p_work_date,
    case when p_status in ('absent', 'on_leave') then null else p_check_in_time end,
    case when p_status in ('absent', 'on_leave') then null else p_check_out_time end,
    v_worked, v_ot, p_status, nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  on conflict (tenant_id, employee_id, work_date)
  do update set
    check_in_time = excluded.check_in_time,
    check_out_time = excluded.check_out_time,
    worked_hours = excluded.worked_hours,
    overtime_hours = excluded.overtime_hours,
    status = excluded.status,
    notes = excluded.notes,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

-- 3. Submit Leave Request
create or replace function public.submit_hr_leave_request(
  p_tenant_id uuid,
  p_employee_id uuid,
  p_leave_type_id uuid,
  p_start_date date,
  p_end_date date,
  p_reason text default null
)
returns public.hr_leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_emp public.employees%rowtype;
  v_days numeric(6, 2);
  v_row public.hr_leave_requests%rowtype;
begin
  if v_actor is null or (
    not public.has_tenant_permission(p_tenant_id, 'hr.attendance.manage')
    and not public.has_tenant_permission(p_tenant_id, 'hr.manage')
  ) then
    raise exception 'Unauthorized: hr.attendance.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_emp from public.employees where id = p_employee_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Employee not found.' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.hr_leave_types lt
    where lt.id = p_leave_type_id and lt.tenant_id = p_tenant_id and lt.is_active = true
  ) then
    raise exception 'Active leave type not found.' using errcode = 'P0002';
  end if;

  if p_end_date < p_start_date then
    raise exception 'End date cannot precede start date.' using errcode = '22023';
  end if;

  v_days := (p_end_date - p_start_date + 1)::numeric(6, 2);

  insert into public.hr_leave_requests (
    tenant_id, employee_id, leave_type_id, start_date, end_date,
    total_days, reason, status, created_by
  )
  values (
    p_tenant_id, p_employee_id, p_leave_type_id, p_start_date, p_end_date,
    v_days, nullif(trim(coalesce(p_reason, '')), ''), 'pending', v_actor
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- 4. Approve / Reject Leave Request (syncs attendance logs on approval)
create or replace function public.decide_hr_leave_request(
  p_request_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns public.hr_leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.hr_leave_requests%rowtype;
  v_emp public.employees%rowtype;
  v_day date;
  v_updated public.hr_leave_requests%rowtype;
begin
  select * into v_req from public.hr_leave_requests where id = p_request_id for update;
  if not found then
    raise exception 'Leave request not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_req.tenant_id, 'hr.attendance.manage') then
    raise exception 'Unauthorized: hr.attendance.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_req.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Only pending leave requests can be decided.' using errcode = '22023';
  end if;

  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid decision. Must be approve or reject.' using errcode = '22023';
  end if;

  select * into v_emp from public.employees where id = v_req.employee_id;

  if p_decision = 'approve' then
    update public.hr_leave_requests
    set
      status = 'approved',
      approved_by = v_actor,
      approved_at = now(),
      updated_at = now()
    where id = p_request_id
    returning * into v_updated;

    v_day := v_req.start_date;
    while v_day <= v_req.end_date loop
      insert into public.hr_attendance_logs (
        tenant_id, employee_id, branch_id, work_date,
        worked_hours, overtime_hours, status, notes, created_by
      )
      values (
        v_req.tenant_id, v_req.employee_id, v_emp.branch_id, v_day,
        0, 0, 'on_leave', 'إجازة معتمدة تلقائيًا', v_actor
      )
      on conflict (tenant_id, employee_id, work_date)
      do update set
        status = 'on_leave',
        worked_hours = 0,
        overtime_hours = 0,
        notes = 'إجازة معتمدة تلقائيًا',
        updated_at = now();

      v_day := v_day + 1;
    end loop;
  else
    update public.hr_leave_requests
    set
      status = 'rejected',
      approved_by = v_actor,
      approved_at = now(),
      rejection_reason = nullif(trim(coalesce(p_rejection_reason, '')), ''),
      updated_at = now()
    where id = p_request_id
    returning * into v_updated;
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_updated.tenant_id, v_emp.branch_id, v_actor, 'tenant',
    case when p_decision = 'approve' then 'hr.leave_approved' else 'hr.leave_rejected' end,
    'hr_leave_request', v_updated.id,
    jsonb_build_object('employee_id', v_updated.employee_id, 'total_days', v_updated.total_days)
  );

  return v_updated;
end;
$$;

-- 5. Generate Monthly Payroll Run (Aggregates Base + Allowances + Attendance + Leave + Adjustments)
create or replace function public.generate_payroll_run(
  p_tenant_id uuid,
  p_fiscal_period_id uuid,
  p_run_number text,
  p_pay_date date,
  p_branch_id uuid default null,
  p_salary_expense_gl_account_id uuid default null,
  p_payroll_payable_gl_account_id uuid default null,
  p_employer_insurance_gl_account_id uuid default null,
  p_deductions_payable_gl_account_id uuid default null,
  p_advances_gl_account_id uuid default null,
  p_overtime_multiplier numeric default 1.50,
  p_notes text default null
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_period public.fiscal_periods%rowtype;
  v_run_num text := upper(trim(coalesce(p_run_number, '')));
  v_ot_mult numeric := greatest(1.00, round(coalesce(p_overtime_multiplier, 1.50), 2));
  v_run public.payroll_runs%rowtype;
  v_emp record;

  v_absent numeric(6, 2);
  v_ot_hours numeric(8, 2);
  v_unpaid_leave numeric(6, 2);
  v_bonuses numeric(18, 4);
  v_manual_ded numeric(18, 4);
  v_advances numeric(18, 4);

  v_daily numeric(18, 4);
  v_hourly numeric(18, 4);
  v_ot_amt numeric(18, 4);
  v_abs_ded numeric(18, 4);
  v_gross numeric(18, 4);
  v_earned numeric(18, 4);
  v_si_emp numeric(18, 4);
  v_si_er numeric(18, 4);
  v_tax numeric(18, 4);
  v_other_ded numeric(18, 4);
  v_tot_ded numeric(18, 4);
  v_net numeric(18, 4);

  v_cnt integer := 0;
  v_sum_gross numeric(18, 4) := 0;
  v_sum_allow numeric(18, 4) := 0;
  v_sum_bon_ot numeric(18, 4) := 0;
  v_sum_ded numeric(18, 4) := 0;
  v_sum_adv numeric(18, 4) := 0;
  v_sum_er_ins numeric(18, 4) := 0;
  v_sum_net numeric(18, 4) := 0;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'hr.payroll.manage') then
    raise exception 'Unauthorized: hr.payroll.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if char_length(v_run_num) < 2 then
    raise exception 'Payroll run number is required.' using errcode = '22023';
  end if;

  select * into v_period
  from public.fiscal_periods fp
  where fp.id = p_fiscal_period_id and fp.tenant_id = p_tenant_id;

  if not found then
    raise exception 'Fiscal period not found.' using errcode = 'P0002';
  end if;

  if v_period.status <> 'open' then
    raise exception 'Fiscal period (%) must be open to generate payroll.', v_period.name_ar
      using errcode = '42501';
  end if;

  if p_salary_expense_gl_account_id is null or p_payroll_payable_gl_account_id is null then
    raise exception 'Salary Expense and Payroll Payable GL accounts are required.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.accounts a
    where a.id = p_salary_expense_gl_account_id and a.tenant_id = p_tenant_id
      and a.is_active = true and a.is_postable = true
  ) or not exists (
    select 1 from public.accounts a
    where a.id = p_payroll_payable_gl_account_id and a.tenant_id = p_tenant_id
      and a.is_active = true and a.is_postable = true
  ) then
    raise exception 'Selected payroll GL accounts must belong to tenant and be active postable.'
      using errcode = '22023';
  end if;

  insert into public.payroll_runs (
    tenant_id, branch_id, fiscal_period_id, run_number, period_month, pay_date,
    salary_expense_gl_account_id, employer_insurance_gl_account_id,
    payroll_payable_gl_account_id, deductions_payable_gl_account_id, advances_gl_account_id,
    status, notes, created_by
  )
  values (
    p_tenant_id, p_branch_id, p_fiscal_period_id, v_run_num, v_period.start_date, p_pay_date,
    p_salary_expense_gl_account_id, p_employer_insurance_gl_account_id,
    p_payroll_payable_gl_account_id, p_deductions_payable_gl_account_id, p_advances_gl_account_id,
    'draft', nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  returning * into v_run;

  for v_emp in
    select
      e.*,
      d.name_ar as department_name_ar,
      coalesce(e.cost_center_id, d.cost_center_id) as effective_cost_center_id
    from public.employees e
    left join public.departments d on d.id = e.department_id
    where e.tenant_id = p_tenant_id
      and e.status = 'active'
      and e.hire_date <= v_period.end_date
      and (p_branch_id is null or e.branch_id = p_branch_id)
      and (e.branch_id is null or public.can_access_branch(p_tenant_id, e.branch_id))
    order by e.employee_code
  loop
    select
      coalesce(sum(case when al.status = 'absent' then 1.0 when al.status = 'half_day' then 0.5 else 0 end), 0),
      coalesce(sum(al.overtime_hours), 0)
    into v_absent, v_ot_hours
    from public.hr_attendance_logs al
    where al.tenant_id = p_tenant_id
      and al.employee_id = v_emp.id
      and al.work_date between v_period.start_date and v_period.end_date;

    select coalesce(sum((least(lr.end_date, v_period.end_date) - greatest(lr.start_date, v_period.start_date) + 1)::numeric), 0)
    into v_unpaid_leave
    from public.hr_leave_requests lr
    join public.hr_leave_types lt on lt.id = lr.leave_type_id
    where lr.tenant_id = p_tenant_id
      and lr.employee_id = v_emp.id
      and lr.status = 'approved'
      and lt.is_paid = false
      and lr.start_date <= v_period.end_date
      and lr.end_date >= v_period.start_date;

    select
      coalesce(sum(case when ea.adjustment_type = 'bonus' then ea.amount else 0 end), 0),
      coalesce(sum(case when ea.adjustment_type = 'deduction' then ea.amount else 0 end), 0),
      coalesce(sum(case when ea.adjustment_type = 'advance' then ea.amount else 0 end), 0)
    into v_bonuses, v_manual_ded, v_advances
    from public.employee_adjustments ea
    where ea.tenant_id = p_tenant_id
      and ea.employee_id = v_emp.id
      and ea.status = 'approved'
      and ea.settled_payroll_run_id is null
      and ea.adjustment_date <= v_period.end_date;

    v_daily := round(v_emp.base_salary / 30.0, 4);
    v_hourly := round(v_daily / 8.0, 4);
    v_ot_amt := round(v_ot_hours * v_hourly * v_ot_mult, 2);
    v_abs_ded := least(round(v_emp.base_salary, 2), round((v_absent + v_unpaid_leave) * v_daily, 2));

    v_gross := round(
      v_emp.base_salary
      + v_emp.housing_allowance
      + v_emp.transport_allowance
      + v_emp.other_allowance
      + v_ot_amt
      + v_bonuses,
      2
    );
    v_earned := greatest(0, round(v_gross - v_abs_ded, 2));
    v_si_emp := round(v_emp.base_salary * (v_emp.social_insurance_employee_pct / 100.0), 2);
    v_si_er := round(v_emp.base_salary * (v_emp.social_insurance_employer_pct / 100.0), 2);
    v_tax := round(v_emp.income_tax_fixed, 2);
    v_other_ded := round(v_manual_ded + v_advances + v_si_emp + v_tax, 2);

    if v_other_ded > v_earned then
      raise exception 'Deductions & advances (%) exceed earned pay (%) for employee % (%).',
        v_other_ded, v_earned, v_emp.full_name_ar, v_emp.employee_code
        using errcode = '22023';
    end if;

    v_net := round(v_earned - v_other_ded, 2);
    v_tot_ded := round(v_abs_ded + v_other_ded, 2);

    insert into public.payroll_run_lines (
      tenant_id, payroll_run_id, employee_id, branch_id, cost_center_id, department_name_ar,
      base_salary, housing_allowance, transport_allowance, other_allowance,
      overtime_hours, overtime_amount, bonuses_amount, gross_pay,
      absent_days, unpaid_leave_days, absence_deduction,
      manual_deductions, advances_deducted, social_insurance_employee, income_tax,
      total_deductions, net_pay, social_insurance_employer
    )
    values (
      p_tenant_id, v_run.id, v_emp.id, v_emp.branch_id, v_emp.effective_cost_center_id, v_emp.department_name_ar,
      round(v_emp.base_salary, 2), round(v_emp.housing_allowance, 2),
      round(v_emp.transport_allowance, 2), round(v_emp.other_allowance, 2),
      v_ot_hours, v_ot_amt, round(v_bonuses, 2), v_gross,
      v_absent, v_unpaid_leave, v_abs_ded,
      round(v_manual_ded, 2), round(v_advances, 2), v_si_emp, v_tax,
      v_tot_ded, v_net, v_si_er
    );

    v_cnt := v_cnt + 1;
    v_sum_gross := v_sum_gross + v_gross;
    v_sum_allow := v_sum_allow + round(v_emp.housing_allowance + v_emp.transport_allowance + v_emp.other_allowance, 2);
    v_sum_bon_ot := v_sum_bon_ot + round(v_bonuses + v_ot_amt, 2);
    v_sum_ded := v_sum_ded + v_tot_ded;
    v_sum_adv := v_sum_adv + round(v_advances, 2);
    v_sum_er_ins := v_sum_er_ins + v_si_er;
    v_sum_net := v_sum_net + v_net;
  end loop;

  if v_cnt = 0 then
    raise exception 'No active employees found matching the selected scope.' using errcode = '22023';
  end if;

  update public.payroll_runs
  set
    employees_count = v_cnt,
    total_gross = v_sum_gross,
    total_allowances = v_sum_allow,
    total_bonuses_overtime = v_sum_bon_ot,
    total_deductions = v_sum_ded,
    total_advances_recovered = v_sum_adv,
    total_employer_insurance = v_sum_er_ins,
    total_net_pay = v_sum_net,
    updated_at = now()
  where id = v_run.id
  returning * into v_run;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'hr.payroll_generated',
    'payroll_run', v_run.id,
    jsonb_build_object('run_number', v_run.run_number, 'employees_count', v_cnt, 'total_net_pay', v_sum_net)
  );

  return v_run;
end;
$$;

-- 6. Approve Payroll Run
create or replace function public.approve_payroll_run(p_payroll_run_id uuid)
returns public.payroll_runs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_run public.payroll_runs%rowtype;
  v_updated public.payroll_runs%rowtype;
begin
  select * into v_run from public.payroll_runs where id = p_payroll_run_id for update;
  if not found then
    raise exception 'Payroll run not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_run.tenant_id, 'hr.payroll.manage') then
    raise exception 'Unauthorized: hr.payroll.manage permission required.' using errcode = '42501';
  end if;

  if v_run.status <> 'draft' then
    raise exception 'Only draft payroll runs can be approved.' using errcode = '22023';
  end if;

  update public.payroll_runs
  set
    status = 'approved',
    approved_by = v_actor,
    approved_at = now(),
    updated_at = now()
  where id = p_payroll_run_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- 7. Post Payroll Accrual Journal Entry (Atomic IAS 19 / Double-Entry)
create or replace function public.post_payroll_run(p_payroll_run_id uuid)
returns table (
  out_payroll_run_id uuid,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_run public.payroll_runs%rowtype;
  v_period public.fiscal_periods%rowtype;
  v_base_curr text := 'EGP';
  v_entry_date date;
  v_je_id uuid;
  v_line_no integer := 0;
  v_grp record;

  v_er_ins_gl uuid;
  v_ded_gl uuid;
  v_adv_gl uuid;
  v_earned_exp numeric(18, 4);
  v_er_ins numeric(18, 4);
  v_net numeric(18, 4);
  v_adv numeric(18, 4);
  v_withheld numeric(18, 4);
begin
  select * into v_run from public.payroll_runs where id = p_payroll_run_id for update;
  if not found then
    raise exception 'Payroll run not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_run.tenant_id, 'hr.payroll.post')
     or not public.has_tenant_permission(v_run.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: hr.payroll.post and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_run.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_run.status not in ('draft', 'approved') or v_run.accrual_journal_entry_id is not null then
    raise exception 'Payroll run (%) cannot be posted in status: %.', v_run.run_number, v_run.status
      using errcode = '22023';
  end if;

  select * into v_period from public.fiscal_periods where id = v_run.fiscal_period_id;
  if v_period.status <> 'open' then
    raise exception 'Fiscal period (%) must be open to post payroll.', v_period.name_ar
      using errcode = '42501';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_run.tenant_id;

  v_entry_date := case
    when v_run.pay_date between v_period.start_date and v_period.end_date then v_run.pay_date
    else v_period.end_date
  end;

  v_er_ins_gl := coalesce(v_run.employer_insurance_gl_account_id, v_run.salary_expense_gl_account_id);
  v_ded_gl := coalesce(v_run.deductions_payable_gl_account_id, v_run.payroll_payable_gl_account_id);
  v_adv_gl := coalesce(v_run.advances_gl_account_id, v_ded_gl);

  insert into public.journal_entries (
    tenant_id, entry_date, description, reference_number, source_module, created_by
  )
  values (
    v_run.tenant_id,
    v_entry_date,
    format('استحقاق مسير الرواتب %s — %s', v_run.run_number, v_period.name_ar),
    v_run.run_number,
    'payroll',
    v_actor
  )
  returning id into v_je_id;

  for v_grp in
    select
      prl.branch_id,
      prl.cost_center_id,
      round(sum(prl.gross_pay - prl.absence_deduction), 2) as earned_expense,
      round(sum(prl.social_insurance_employer), 2) as er_ins,
      round(sum(prl.net_pay), 2) as net_pay,
      round(sum(prl.advances_deducted), 2) as adv_rec,
      round(sum(prl.manual_deductions + prl.social_insurance_employee + prl.income_tax + prl.social_insurance_employer), 2) as withheld_total
    from public.payroll_run_lines prl
    where prl.payroll_run_id = p_payroll_run_id
    group by prl.branch_id, prl.cost_center_id
  loop
    v_earned_exp := coalesce(v_grp.earned_expense, 0);
    v_er_ins := coalesce(v_grp.er_ins, 0);
    v_net := coalesce(v_grp.net_pay, 0);
    v_adv := coalesce(v_grp.adv_rec, 0);
    v_withheld := coalesce(v_grp.withheld_total, 0);

    if v_earned_exp > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_run.tenant_id, v_je_id, v_line_no, v_run.salary_expense_gl_account_id,
        v_grp.branch_id, v_grp.cost_center_id,
        format('مصروف الرواتب والأجور المستحقة — %s', v_run.run_number),
        v_base_curr, 1, v_earned_exp, 0, v_earned_exp, 0
      );
    end if;

    if v_er_ins > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_run.tenant_id, v_je_id, v_line_no, v_er_ins_gl,
        v_grp.branch_id, v_grp.cost_center_id,
        format('حصة الشركة في التأمينات الاجتماعية — %s', v_run.run_number),
        v_base_curr, 1, v_er_ins, 0, v_er_ins, 0
      );
    end if;

    if v_net > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_run.tenant_id, v_je_id, v_line_no, v_run.payroll_payable_gl_account_id,
        v_grp.branch_id, v_grp.cost_center_id,
        format('صافي الرواتب المستحقة للعاملين — %s', v_run.run_number),
        v_base_curr, 1, 0, v_net, 0, v_net
      );
    end if;

    if v_adv > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_run.tenant_id, v_je_id, v_line_no, v_adv_gl,
        v_grp.branch_id, v_grp.cost_center_id,
        format('استرداد سلف العاملين — %s', v_run.run_number),
        v_base_curr, 1, 0, v_adv, 0, v_adv
      );
    end if;

    if v_withheld > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_run.tenant_id, v_je_id, v_line_no, v_ded_gl,
        v_grp.branch_id, v_grp.cost_center_id,
        format('تأمينات وضرائب واستقطاعات مستحقة — %s', v_run.run_number),
        v_base_curr, 1, 0, v_withheld, 0, v_withheld
      );
    end if;
  end loop;

  perform public.post_journal_entry(v_je_id);

  -- Mark settled adjustments cleanly so they are never double-settled
  update public.employee_adjustments ea
  set
    status = 'settled',
    settled_payroll_run_id = p_payroll_run_id
  where ea.tenant_id = v_run.tenant_id
    and ea.status = 'approved'
    and ea.settled_payroll_run_id is null
    and ea.adjustment_date <= v_period.end_date
    and exists (
      select 1 from public.payroll_run_lines prl
      where prl.payroll_run_id = p_payroll_run_id and prl.employee_id = ea.employee_id
    );

  update public.payroll_runs
  set
    status = 'posted',
    accrual_journal_entry_id = v_je_id,
    posted_by = v_actor,
    posted_at = now(),
    updated_at = now()
  where id = p_payroll_run_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_run.tenant_id, v_run.branch_id, v_actor, 'tenant', 'hr.payroll_posted',
    'payroll_run', v_run.id,
    jsonb_build_object('run_number', v_run.run_number, 'accrual_journal_entry_id', v_je_id, 'total_net_pay', v_run.total_net_pay)
  );

  return query select v_run.id, v_je_id;
end;
$$;

-- 8. Disburse Net Payroll via Treasury Cashbox/Bank Account
create or replace function public.pay_payroll_run(
  p_payroll_run_id uuid,
  p_treasury_account_id uuid,
  p_payment_date date
)
returns table (
  out_payroll_run_id uuid,
  out_payment_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_run public.payroll_runs%rowtype;
  v_ta public.treasury_accounts%rowtype;
  v_base_curr text := 'EGP';
  v_je_id uuid;
  v_line_no integer := 0;
  v_grp record;
begin
  select * into v_run from public.payroll_runs where id = p_payroll_run_id for update;
  if not found then
    raise exception 'Payroll run not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_run.tenant_id, 'hr.payroll.post')
     or not public.has_tenant_permission(v_run.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: hr.payroll.post and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_run.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_run.status <> 'posted' or v_run.payment_journal_entry_id is not null then
    raise exception 'Payroll run (%) must be posted and unpaid before disbursement.', v_run.run_number
      using errcode = '22023';
  end if;

  if v_run.total_net_pay <= 0 then
    raise exception 'Payroll run net pay must be greater than zero.' using errcode = '22023';
  end if;

  select * into v_ta
  from public.treasury_accounts ta
  where ta.id = p_treasury_account_id and ta.tenant_id = v_run.tenant_id and ta.is_active = true;

  if not found then
    raise exception 'Active treasury cashbox/bank account not found.' using errcode = 'P0002';
  end if;

  if v_ta.branch_id is not null and not public.can_access_branch(v_run.tenant_id, v_ta.branch_id) then
    raise exception 'Unauthorized branch scope on treasury account.' using errcode = '42501';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_run.tenant_id;

  insert into public.journal_entries (
    tenant_id, entry_date, description, reference_number, source_module, created_by
  )
  values (
    v_run.tenant_id,
    p_payment_date,
    format('صرف صافي مسير الرواتب %s من %s', v_run.run_number, v_ta.name_ar),
    format('PAY-%s', v_run.run_number),
    'payroll',
    v_actor
  )
  returning id into v_je_id;

  for v_grp in
    select
      prl.branch_id,
      prl.cost_center_id,
      round(sum(prl.net_pay), 2) as net_pay
    from public.payroll_run_lines prl
    where prl.payroll_run_id = p_payroll_run_id and prl.net_pay > 0
    group by prl.branch_id, prl.cost_center_id
  loop
    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_run.tenant_id, v_je_id, v_line_no, v_run.payroll_payable_gl_account_id,
      v_grp.branch_id, v_grp.cost_center_id,
      format('سداد رواتب مستحقة — %s', v_run.run_number),
      v_base_curr, 1, v_grp.net_pay, 0, v_grp.net_pay, 0
    );
  end loop;

  v_line_no := v_line_no + 1;
  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
    description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
  )
  values (
    v_run.tenant_id, v_je_id, v_line_no, v_ta.gl_account_id,
    v_ta.branch_id, null,
    format('صرف رواتب (%s) — %s', v_ta.name_ar, v_run.run_number),
    v_base_curr, 1, 0, round(v_run.total_net_pay, 2), 0, round(v_run.total_net_pay, 2)
  );

  perform public.post_journal_entry(v_je_id);

  update public.payroll_runs
  set
    status = 'paid',
    payment_treasury_account_id = p_treasury_account_id,
    payment_journal_entry_id = v_je_id,
    paid_at = now(),
    updated_at = now()
  where id = p_payroll_run_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_run.tenant_id, v_run.branch_id, v_actor, 'tenant', 'hr.payroll_paid',
    'payroll_run', v_run.id,
    jsonb_build_object('run_number', v_run.run_number, 'treasury_account_id', p_treasury_account_id, 'payment_journal_entry_id', v_je_id)
  );

  return query select v_run.id, v_je_id;
end;
$$;

-- 9. Reverse Posted / Paid Payroll Run Safely
create or replace function public.reverse_payroll_run(
  p_payroll_run_id uuid,
  p_reversal_date date,
  p_reason text
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_run public.payroll_runs%rowtype;
  v_acc_rev_id uuid;
  v_updated public.payroll_runs%rowtype;
begin
  select * into v_run from public.payroll_runs where id = p_payroll_run_id for update;
  if not found then
    raise exception 'Payroll run not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_run.tenant_id, 'hr.payroll.post')
     or not public.has_tenant_permission(v_run.tenant_id, 'accounting.journals.reverse')
  then
    raise exception 'Unauthorized: hr.payroll.post and accounting.journals.reverse required.'
      using errcode = '42501';
  end if;

  if v_run.status not in ('posted', 'paid') or v_run.accrual_journal_entry_id is null then
    raise exception 'Only posted or paid payroll runs can be reversed.' using errcode = '22023';
  end if;

  if v_run.payment_journal_entry_id is not null then
    perform public.reverse_journal_entry(v_run.payment_journal_entry_id, p_reversal_date, p_reason);
  end if;

  select reversal_entry_id into v_acc_rev_id
  from public.reverse_journal_entry(v_run.accrual_journal_entry_id, p_reversal_date, p_reason);

  update public.employee_adjustments
  set
    status = 'approved',
    settled_payroll_run_id = null
  where settled_payroll_run_id = p_payroll_run_id;

  update public.payroll_runs
  set
    status = 'reversed',
    reversal_journal_entry_id = v_acc_rev_id,
    updated_at = now()
  where id = p_payroll_run_id
  returning * into v_updated;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_run.tenant_id, v_run.branch_id, v_actor, 'tenant', 'hr.payroll_reversed',
    'payroll_run', v_run.id,
    jsonb_build_object('run_number', v_run.run_number, 'reversal_journal_entry_id', v_acc_rev_id, 'reason', p_reason)
  );

  return v_updated;
end;
$$;

revoke all on function public.update_employee_payroll_profile(uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, text, text, numeric, uuid, text) from public, anon;
grant execute on function public.update_employee_payroll_profile(uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, text, text, numeric, uuid, text) to authenticated, service_role;

revoke all on function public.upsert_hr_attendance_log(uuid, uuid, date, text, time, time, numeric, numeric, text) from public, anon;
grant execute on function public.upsert_hr_attendance_log(uuid, uuid, date, text, time, time, numeric, numeric, text) to authenticated, service_role;

revoke all on function public.submit_hr_leave_request(uuid, uuid, uuid, date, date, text) from public, anon;
grant execute on function public.submit_hr_leave_request(uuid, uuid, uuid, date, date, text) to authenticated, service_role;

revoke all on function public.decide_hr_leave_request(uuid, text, text) from public, anon;
grant execute on function public.decide_hr_leave_request(uuid, text, text) to authenticated, service_role;

revoke all on function public.generate_payroll_run(uuid, uuid, text, date, uuid, uuid, uuid, uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.generate_payroll_run(uuid, uuid, text, date, uuid, uuid, uuid, uuid, uuid, uuid, numeric, text) to authenticated, service_role;

revoke all on function public.approve_payroll_run(uuid) from public, anon;
grant execute on function public.approve_payroll_run(uuid) to authenticated, service_role;

revoke all on function public.post_payroll_run(uuid) from public, anon;
grant execute on function public.post_payroll_run(uuid) to authenticated, service_role;

revoke all on function public.pay_payroll_run(uuid, uuid, date) from public, anon;
grant execute on function public.pay_payroll_run(uuid, uuid, date) to authenticated, service_role;

revoke all on function public.reverse_payroll_run(uuid, date, text) from public, anon;
grant execute on function public.reverse_payroll_run(uuid, date, text) to authenticated, service_role;
