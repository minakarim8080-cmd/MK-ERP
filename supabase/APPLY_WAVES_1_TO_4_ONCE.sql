-- ============================================================================
-- MK ERP — COMBINED IDEMPOTENT MIGRATION SCRIPT (WAVES 1 TO 4 REMAINING)
-- Target Database: Supabase PostgreSQL (bdvsaplcgpoyijzkqjoj)
--
-- Includes (in exact dependency order):
--   1. 202612120053_wave1_financial_budgets_rpcs.sql
--   2. 202612120055_wave1_budget_variance_rpc.sql
--   3. 202612120056_wave2_hr_payroll_attendance_leave_schema.sql
--   4. 202612120057_wave2_hr_attendance_leave_and_payroll_rpcs.sql
--   5. 202612120059_wave3_manufacturing_bom_work_orders_schema.sql
--   6. 202612120060_wave3_manufacturing_rpcs.sql
--   7. 202612120062_wave4_recurring_templates_schema.sql
--   8. 202612120063_wave4_recurring_engine_rpcs.sql
--   9. 202612120064_wave4_provision_defaults_permissions.sql (supersedes 0054, 0058, 0061)
--
-- Note: Migrations 0051 and 0052 are already applied on the live database.
-- ============================================================================

-- === SECTION 1: 202612120053_wave1_financial_budgets_rpcs.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 1: Financial Budgets
-- Migration 0053: Budget Upsert & 12-Period Distribution RPC
-- ============================================================================

create or replace function public.upsert_financial_budget_with_lines(
  p_tenant_id uuid,
  p_budget_id uuid default null,
  p_fiscal_year_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_branch_id uuid default null,
  p_cost_center_id uuid default null,
  p_alert_threshold_pct numeric default 90.00,
  p_status text default 'active',
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_fy public.fiscal_years%rowtype;
  v_budget_id uuid := p_budget_id;
  v_elem jsonb;
  v_acc_id uuid;
  v_period_id uuid;
  v_amt numeric(18, 4);
  v_dist boolean;
  v_periods uuid[];
  v_n integer;
  v_idx integer;
  v_each numeric(18, 4);
  v_running numeric(18, 4);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'accounting.budgets.manage') then
    raise exception 'Unauthorized: accounting.budgets.manage permission required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 then
    raise exception 'Budget code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_status not in ('draft', 'active', 'archived') then
    raise exception 'Invalid budget status: %', p_status using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if p_cost_center_id is not null and not exists (
    select 1 from public.cost_centers cc
    where cc.id = p_cost_center_id and cc.tenant_id = p_tenant_id and cc.is_active = true
  ) then
    raise exception 'Invalid or inactive cost center.' using errcode = '22023';
  end if;

  select * into v_fy
  from public.fiscal_years fy
  where fy.id = p_fiscal_year_id and fy.tenant_id = p_tenant_id;

  if not found then
    raise exception 'Fiscal year not found for tenant.' using errcode = 'P0002';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Budget must include at least one account target line.' using errcode = '22023';
  end if;

  if v_budget_id is null then
    insert into public.financial_budgets (
      tenant_id, fiscal_year_id, branch_id, cost_center_id,
      code, name_ar, name_en, status, alert_threshold_pct, notes,
      approved_by, approved_at, created_by
    )
    values (
      p_tenant_id, v_fy.id, p_branch_id, p_cost_center_id,
      v_code, v_name_ar, v_name_en, p_status, coalesce(p_alert_threshold_pct, 90.00),
      nullif(trim(coalesce(p_notes, '')), ''),
      case when p_status = 'active' then v_actor else null end,
      case when p_status = 'active' then now() else null end,
      v_actor
    )
    returning id into v_budget_id;
  else
    update public.financial_budgets
    set
      fiscal_year_id = v_fy.id,
      branch_id = p_branch_id,
      cost_center_id = p_cost_center_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      status = p_status,
      alert_threshold_pct = coalesce(p_alert_threshold_pct, alert_threshold_pct),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      approved_by = case when p_status = 'active' then coalesce(approved_by, v_actor) else approved_by end,
      approved_at = case when p_status = 'active' then coalesce(approved_at, now()) else approved_at end,
      updated_at = now()
    where id = v_budget_id and tenant_id = p_tenant_id;

    if not found then
      raise exception 'Budget not found.' using errcode = 'P0002';
    end if;

    delete from public.financial_budget_lines
    where budget_id = v_budget_id and tenant_id = p_tenant_id;
  end if;

  select array_agg(fp.id order by fp.period_number)
    into v_periods
  from public.fiscal_periods fp
  where fp.fiscal_year_id = v_fy.id and fp.tenant_id = p_tenant_id;

  v_n := coalesce(array_length(v_periods, 1), 0);

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_acc_id := (v_elem ->> 'account_id')::uuid;
    v_amt := round(coalesce((v_elem ->> 'target_amount')::numeric, -1), 4);
    v_dist := coalesce((v_elem ->> 'distribute_evenly')::boolean, false);
    v_period_id := nullif(trim(coalesce(v_elem ->> 'fiscal_period_id', '')), '')::uuid;

    if v_amt < 0 then
      raise exception 'Budget line target amount cannot be negative.' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.accounts a
      where a.id = v_acc_id and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
    ) then
      raise exception 'Budget line account (%) is invalid or non-postable.', v_acc_id
        using errcode = '22023';
    end if;

    if v_dist and v_n > 0 then
      v_each := round(v_amt / v_n::numeric, 2);
      v_running := 0;
      for v_idx in 1 .. v_n loop
        insert into public.financial_budget_lines (
          tenant_id, budget_id, account_id, fiscal_period_id, target_amount, notes
        )
        values (
          p_tenant_id,
          v_budget_id,
          v_acc_id,
          v_periods[v_idx],
          case when v_idx = v_n then round(v_amt - v_running, 2) else v_each end,
          nullif(trim(coalesce(v_elem ->> 'notes', '')), '')
        );
        v_running := round(v_running + v_each, 2);
      end loop;
    else
      if v_period_id is not null and not exists (
        select 1 from public.fiscal_periods fp
        where fp.id = v_period_id and fp.fiscal_year_id = v_fy.id and fp.tenant_id = p_tenant_id
      ) then
        raise exception 'Budget line fiscal period does not belong to selected fiscal year.'
          using errcode = '22023';
      end if;

      insert into public.financial_budget_lines (
        tenant_id, budget_id, account_id, fiscal_period_id, target_amount, notes
      )
      values (
        p_tenant_id, v_budget_id, v_acc_id, v_period_id, v_amt,
        nullif(trim(coalesce(v_elem ->> 'notes', '')), '')
      );
    end if;
  end loop;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'accounting.financial_budget_upserted',
    'financial_budget', v_budget_id,
    jsonb_build_object('code', v_code, 'fiscal_year_id', v_fy.id, 'status', p_status)
  );

  return v_budget_id;
end;
$$;

revoke all on function public.upsert_financial_budget_with_lines(uuid, uuid, uuid, text, text, text, uuid, uuid, numeric, text, text, jsonb) from public, anon;
grant execute on function public.upsert_financial_budget_with_lines(uuid, uuid, uuid, text, text, text, uuid, uuid, numeric, text, text, jsonb) to authenticated, service_role;


-- === SECTION 2: 202612120055_wave1_budget_variance_rpc.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 1: Financial Budgets Variance RPC
-- Migration 0055: Live GL-Backed Budget vs Actual Variance Report
-- ============================================================================

create or replace function public.get_budget_variance_report(
  p_budget_id uuid,
  p_fiscal_period_id uuid default null
)
returns table (
  account_id uuid,
  account_code text,
  account_name_ar text,
  account_type_code text,
  budgeted_amount numeric,
  actual_amount numeric,
  variance_amount numeric,
  utilization_pct numeric,
  health_status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_budget public.financial_budgets%rowtype;
  v_fy public.fiscal_years%rowtype;
  v_period public.fiscal_periods%rowtype;
  v_date_from date;
  v_date_to date;
  v_periods_in_fy integer := 12;
begin
  select * into v_budget from public.financial_budgets where id = p_budget_id;
  if not found then
    raise exception 'Financial budget not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not (
    public.has_tenant_permission(v_budget.tenant_id, 'accounting.budgets.read')
    or public.has_tenant_permission(v_budget.tenant_id, 'accounting.reports.read')
  ) then
    raise exception 'Unauthorized: accounting.budgets.read or accounting.reports.read required.'
      using errcode = '42501';
  end if;

  if v_budget.branch_id is not null and not public.can_access_branch(v_budget.tenant_id, v_budget.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_budget.fiscal_year_id;
  select greatest(1, count(*)::integer) into v_periods_in_fy
  from public.fiscal_periods where fiscal_year_id = v_budget.fiscal_year_id;

  if p_fiscal_period_id is not null then
    select * into v_period
    from public.fiscal_periods
    where id = p_fiscal_period_id and fiscal_year_id = v_budget.fiscal_year_id and tenant_id = v_budget.tenant_id;

    if not found then
      raise exception 'Selected fiscal period does not belong to budget fiscal year.'
        using errcode = '22023';
    end if;
    v_date_from := v_period.start_date;
    v_date_to := v_period.end_date;
  else
    v_date_from := v_fy.start_date;
    v_date_to := v_fy.end_date;
  end if;

  return query
  with budgeted as (
    select
      bl.account_id,
      round(sum(
        case
          when p_fiscal_period_id is null then bl.target_amount
          when bl.fiscal_period_id = p_fiscal_period_id then bl.target_amount
          when bl.fiscal_period_id is null then bl.target_amount / v_periods_in_fy::numeric
          else 0
        end
      ), 2) as budgeted_amount
    from public.financial_budget_lines bl
    where bl.budget_id = v_budget.id and bl.tenant_id = v_budget.tenant_id
    group by bl.account_id
  ),
  actuals as (
    select
      jel.account_id,
      coalesce(sum(jel.base_debit - jel.base_credit), 0)::numeric(18, 4) as net_dr,
      coalesce(sum(jel.base_credit - jel.base_debit), 0)::numeric(18, 4) as net_cr
    from public.journal_entry_lines jel
    join public.journal_entries je
      on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
    where jel.tenant_id = v_budget.tenant_id
      and je.status = 'posted'
      and je.entry_date between v_date_from and v_date_to
      and (v_budget.branch_id is null or jel.branch_id = v_budget.branch_id)
      and (v_budget.cost_center_id is null or jel.cost_center_id = v_budget.cost_center_id)
    group by jel.account_id
  ),
  joined as (
    select
      a.id as account_id,
      a.account_code,
      a.account_name_ar,
      a.account_type_code,
      b.budgeted_amount,
      round(
        case
          when a.account_type_code = 'revenue' or a.normal_balance = 'credit'
            then coalesce(act.net_cr, 0)
          else coalesce(act.net_dr, 0)
        end,
        2
      ) as actual_amount
    from budgeted b
    join public.accounts a on a.id = b.account_id and a.tenant_id = v_budget.tenant_id
    left join actuals act on act.account_id = b.account_id
  )
  select
    j.account_id,
    j.account_code,
    j.account_name_ar,
    j.account_type_code,
    j.budgeted_amount,
    j.actual_amount,
    round(
      case
        when j.account_type_code = 'revenue' then j.actual_amount - j.budgeted_amount
        else j.budgeted_amount - j.actual_amount
      end,
      2
    ) as variance_amount,
    case
      when j.budgeted_amount = 0 then (case when j.actual_amount > 0 then 100.00 else 0.00 end)
      else round((j.actual_amount / j.budgeted_amount) * 100.0, 2)
    end as utilization_pct,
    case
      when j.account_type_code = 'revenue' then
        case
          when j.actual_amount >= j.budgeted_amount then 'achieved'
          when j.budgeted_amount > 0 and ((j.actual_amount / j.budgeted_amount) * 100.0) >= v_budget.alert_threshold_pct then 'on_track'
          else 'under_target'
        end
      else
        case
          when j.actual_amount > j.budgeted_amount then 'over_budget'
          when j.budgeted_amount > 0 and ((j.actual_amount / j.budgeted_amount) * 100.0) >= v_budget.alert_threshold_pct then 'warning'
          else 'on_track'
        end
    end as health_status
  from joined j
  order by j.account_code;
end;
$$;

revoke all on function public.get_budget_variance_report(uuid, uuid) from public, anon;
grant execute on function public.get_budget_variance_report(uuid, uuid) to authenticated, service_role;


-- === SECTION 3: 202612120056_wave2_hr_payroll_attendance_leave_schema.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 2: HR Payroll, Attendance & Leave
-- Migration 0056: Permissions, Module Entitlements, Extended Employee Profile,
--                 Attendance Logs, Leave Management, Payroll Runs & Lines + RLS
-- ============================================================================

-- 1. Register granular HR Attendance & Payroll permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('hr.attendance.read', 'hr', 'View attendance logs and leave requests', 'عرض سجل الحضور والانصراف وطلبات الإجازات'),
  ('hr.attendance.manage', 'hr', 'Record attendance and approve/reject leave requests', 'تسجيل الحضور والانصراف واعتماد الإجازات'),
  ('hr.payroll.read', 'hr', 'View payroll runs and employee payslips', 'عرض مسيرات الرواتب وقسائم الأجر'),
  ('hr.payroll.manage', 'hr', 'Generate and approve monthly payroll runs', 'إعداد وتوليد واعتماد مسيرات الرواتب'),
  ('hr.payroll.post', 'hr', 'Post payroll accruals and disburse salaries via GL/Treasury', 'ترحيل استحقاق الرواتب وصرفها محاسبيًا')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in (
    'hr.attendance.read',
    'hr.attendance.manage',
    'hr.payroll.read',
    'hr.payroll.manage',
    'hr.payroll.post'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'branch_accountant'
  and p.key in (
    'hr.attendance.read',
    'hr.attendance.manage',
    'hr.payroll.read',
    'hr.payroll.manage'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key in ('hr.attendance.read', 'hr.payroll.read')
on conflict (role_id, permission_key) do nothing;

-- Align subscription plans & tenant module entitlements ('payroll')
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_append(allowed_modules, 'payroll')) as m
)
where code in ('business', 'enterprise')
  and not ('payroll' = any(allowed_modules));

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, 'payroll', true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 2. Extend employees with structured payroll & leave profile
alter table public.employees
  add column if not exists cost_center_id uuid references public.cost_centers(id) on delete set null,
  add column if not exists housing_allowance numeric(18, 4) not null default 0 check (housing_allowance >= 0),
  add column if not exists transport_allowance numeric(18, 4) not null default 0 check (transport_allowance >= 0),
  add column if not exists other_allowance numeric(18, 4) not null default 0 check (other_allowance >= 0),
  add column if not exists social_insurance_employee_pct numeric(6, 2) not null default 11.00 check (social_insurance_employee_pct between 0 and 100),
  add column if not exists social_insurance_employer_pct numeric(6, 2) not null default 18.75 check (social_insurance_employer_pct between 0 and 100),
  add column if not exists income_tax_fixed numeric(18, 4) not null default 0 check (income_tax_fixed >= 0),
  add column if not exists payment_method text not null default 'bank' check (payment_method in ('bank', 'cash')),
  add column if not exists bank_account_iban text,
  add column if not exists annual_leave_quota_days numeric(6, 2) not null default 21.00 check (annual_leave_quota_days >= 0);

-- 3. Attendance Logs
create table if not exists public.hr_attendance_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  work_date date not null,
  check_in_time time,
  check_out_time time,
  worked_hours numeric(6, 2) not null default 8.00 check (worked_hours >= 0 and worked_hours <= 24),
  overtime_hours numeric(6, 2) not null default 0 check (overtime_hours >= 0 and overtime_hours <= 24),
  status text not null default 'present'
    check (status in ('present', 'late', 'half_day', 'absent', 'remote', 'on_leave')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, work_date)
);

create index if not exists idx_hr_attendance_tenant_date
  on public.hr_attendance_logs (tenant_id, work_date desc, employee_id);

-- 4. Leave Types & Requests
create table if not exists public.hr_leave_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  is_paid boolean not null default true,
  annual_allowance_days numeric(6, 2) not null default 21.00 check (annual_allowance_days >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

-- Seed default leave types for existing tenants
insert into public.hr_leave_types (tenant_id, code, name_ar, name_en, is_paid, annual_allowance_days)
select t.id, lt.code, lt.name_ar, lt.name_en, lt.is_paid, lt.days
from public.tenants t
cross join (
  values
    ('ANNUAL', 'إجازة سنوية', 'Annual Leave', true, 21.00),
    ('SICK', 'إجازة مرضية', 'Sick Leave', true, 15.00),
    ('EMERGENCY', 'إجازة عارضة', 'Casual / Emergency Leave', true, 6.00),
    ('UNPAID', 'إجازة بدون راتب', 'Unpaid Leave', false, 30.00)
) as lt(code, name_ar, name_en, is_paid, days)
on conflict (tenant_id, code) do nothing;

create table if not exists public.hr_leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  leave_type_id uuid not null references public.hr_leave_types(id) on delete restrict,
  start_date date not null,
  end_date date not null,
  total_days numeric(6, 2) not null check (total_days > 0),
  reason text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists idx_hr_leave_requests_tenant_status
  on public.hr_leave_requests (tenant_id, status, start_date desc);

-- 5. Payroll Runs & Lines
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  fiscal_period_id uuid not null references public.fiscal_periods(id) on delete restrict,
  run_number text not null,
  period_month date not null,
  pay_date date not null,
  salary_expense_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  employer_insurance_gl_account_id uuid references public.accounts(id) on delete restrict,
  payroll_payable_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  deductions_payable_gl_account_id uuid references public.accounts(id) on delete restrict,
  advances_gl_account_id uuid references public.accounts(id) on delete restrict,
  payment_treasury_account_id uuid references public.treasury_accounts(id) on delete restrict,
  employees_count integer not null default 0,
  total_gross numeric(18, 4) not null default 0,
  total_allowances numeric(18, 4) not null default 0,
  total_bonuses_overtime numeric(18, 4) not null default 0,
  total_deductions numeric(18, 4) not null default 0,
  total_advances_recovered numeric(18, 4) not null default 0,
  total_employer_insurance numeric(18, 4) not null default 0,
  total_net_pay numeric(18, 4) not null default 0,
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'posted', 'paid', 'reversed')),
  accrual_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  payment_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  reversal_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  notes text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  paid_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, run_number)
);

create index if not exists idx_payroll_runs_tenant_period
  on public.payroll_runs (tenant_id, period_month desc, status);

create table if not exists public.payroll_run_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  payroll_run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete restrict,
  branch_id uuid references public.branches(id) on delete set null,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  department_name_ar text,
  base_salary numeric(18, 4) not null default 0 check (base_salary >= 0),
  housing_allowance numeric(18, 4) not null default 0 check (housing_allowance >= 0),
  transport_allowance numeric(18, 4) not null default 0 check (transport_allowance >= 0),
  other_allowance numeric(18, 4) not null default 0 check (other_allowance >= 0),
  overtime_hours numeric(8, 2) not null default 0 check (overtime_hours >= 0),
  overtime_amount numeric(18, 4) not null default 0 check (overtime_amount >= 0),
  bonuses_amount numeric(18, 4) not null default 0 check (bonuses_amount >= 0),
  gross_pay numeric(18, 4) not null default 0 check (gross_pay >= 0),
  absent_days numeric(6, 2) not null default 0 check (absent_days >= 0),
  unpaid_leave_days numeric(6, 2) not null default 0 check (unpaid_leave_days >= 0),
  absence_deduction numeric(18, 4) not null default 0 check (absence_deduction >= 0),
  manual_deductions numeric(18, 4) not null default 0 check (manual_deductions >= 0),
  advances_deducted numeric(18, 4) not null default 0 check (advances_deducted >= 0),
  social_insurance_employee numeric(18, 4) not null default 0 check (social_insurance_employee >= 0),
  income_tax numeric(18, 4) not null default 0 check (income_tax >= 0),
  total_deductions numeric(18, 4) not null default 0 check (total_deductions >= 0),
  net_pay numeric(18, 4) not null default 0 check (net_pay >= 0),
  social_insurance_employer numeric(18, 4) not null default 0 check (social_insurance_employer >= 0),
  notes text,
  created_at timestamptz not null default now(),
  unique (payroll_run_id, employee_id)
);

create index if not exists idx_payroll_run_lines_run
  on public.payroll_run_lines (payroll_run_id, employee_id);

-- Link settled employee adjustments to payroll runs (prevent double settlement)
alter table public.employee_adjustments
  add column if not exists settled_payroll_run_id uuid references public.payroll_runs(id) on delete set null;

-- 6. Strict RLS + FORCE RLS on all 5 Wave 2 tables
alter table public.hr_attendance_logs enable row level security;
alter table public.hr_attendance_logs force row level security;

alter table public.hr_leave_types enable row level security;
alter table public.hr_leave_types force row level security;

alter table public.hr_leave_requests enable row level security;
alter table public.hr_leave_requests force row level security;

alter table public.payroll_runs enable row level security;
alter table public.payroll_runs force row level security;

alter table public.payroll_run_lines enable row level security;
alter table public.payroll_run_lines force row level security;

drop policy if exists hr_attendance_logs_read on public.hr_attendance_logs;
create policy hr_attendance_logs_read
  on public.hr_attendance_logs
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'hr.attendance.read')
      or public.has_tenant_permission(tenant_id, 'hr.read')
    )
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists hr_leave_types_read on public.hr_leave_types;
create policy hr_leave_types_read
  on public.hr_leave_types
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'hr.attendance.read')
      or public.has_tenant_permission(tenant_id, 'hr.read')
    )
  );

drop policy if exists hr_leave_requests_read on public.hr_leave_requests;
create policy hr_leave_requests_read
  on public.hr_leave_requests
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'hr.attendance.read')
      or public.has_tenant_permission(tenant_id, 'hr.read')
    )
  );

drop policy if exists payroll_runs_read on public.payroll_runs;
create policy payroll_runs_read
  on public.payroll_runs
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'hr.payroll.read')
      or public.has_tenant_permission(tenant_id, 'hr.read')
    )
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists payroll_run_lines_read on public.payroll_run_lines;
create policy payroll_run_lines_read
  on public.payroll_run_lines
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'hr.payroll.read')
      or public.has_tenant_permission(tenant_id, 'hr.read')
    )
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

grant select on public.hr_attendance_logs to authenticated;
grant select on public.hr_leave_types to authenticated;
grant select on public.hr_leave_requests to authenticated;
grant select on public.payroll_runs to authenticated;
grant select on public.payroll_run_lines to authenticated;


-- === SECTION 4: 202612120057_wave2_hr_attendance_leave_and_payroll_rpcs.sql ===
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


-- === SECTION 5: 202612120059_wave3_manufacturing_bom_work_orders_schema.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 3: Manufacturing (BOM, Work Centers & MRP)
-- Migration 0059: Permissions, Module Entitlements, Work Centers,
--                 Bills of Materials (BOM), Work Orders & WIP Schema + RLS
-- ============================================================================

-- 1. Register Manufacturing permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('manufacturing.read', 'manufacturing', 'View work centers, BOMs, and production work orders', 'عرض مراكز العمل وقوائم المواد وأوامر الإنتاج'),
  ('manufacturing.manage', 'manufacturing', 'Create and manage work centers, BOMs, and work orders', 'إدارة مراكز العمل وقوائم المواد وأوامر الإنتاج'),
  ('manufacturing.post', 'manufacturing', 'Issue raw materials to WIP and complete production orders', 'صرف الخامات واستلام الإنتاج التام وترحيل قيود التصنيع')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in ('manufacturing.read', 'manufacturing.manage', 'manufacturing.post')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'branch_accountant'
  and p.key in ('manufacturing.read', 'manufacturing.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key = 'manufacturing.read'
on conflict (role_id, permission_key) do nothing;

-- Align 'manufacturing' module on business & enterprise plans
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_append(allowed_modules, 'manufacturing')) as m
)
where code in ('business', 'enterprise')
  and not ('manufacturing' = any(allowed_modules));

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, 'manufacturing', true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 2. Work Centers / Production Lines
create table if not exists public.mrp_work_centers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  hourly_labor_rate numeric(18, 4) not null default 0 check (hourly_labor_rate >= 0),
  hourly_overhead_rate numeric(18, 4) not null default 0 check (hourly_overhead_rate >= 0),
  capacity_hours_per_day numeric(6, 2) not null default 8.00 check (capacity_hours_per_day > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

-- 3. Bills of Materials (BOM) & Component Lines
create table if not exists public.mrp_boms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  finished_item_id uuid not null references public.items(id) on delete restrict,
  default_work_center_id uuid references public.mrp_work_centers(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  version_number integer not null default 1 check (version_number >= 1),
  output_qty numeric(18, 4) not null default 1 check (output_qty > 0),
  routing_hours numeric(10, 2) not null default 0 check (routing_hours >= 0),
  is_active boolean not null default true,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists idx_mrp_boms_tenant_item
  on public.mrp_boms (tenant_id, finished_item_id, is_active);

create table if not exists public.mrp_bom_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bom_id uuid not null references public.mrp_boms(id) on delete cascade,
  line_number integer not null,
  component_item_id uuid not null references public.items(id) on delete restrict,
  qty_per_batch numeric(18, 4) not null check (qty_per_batch > 0),
  scrap_percent numeric(6, 2) not null default 0 check (scrap_percent between 0 and 100),
  notes text,
  created_at timestamptz not null default now(),
  unique (bom_id, line_number)
);

-- 4. Work Orders & Material Consumption
create table if not exists public.mrp_work_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  bom_id uuid not null references public.mrp_boms(id) on delete restrict,
  finished_item_id uuid not null references public.items(id) on delete restrict,
  work_center_id uuid references public.mrp_work_centers(id) on delete set null,
  raw_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  finished_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  wip_gl_account_id uuid not null references public.accounts(id) on delete restrict,
  overhead_applied_gl_account_id uuid references public.accounts(id) on delete restrict,
  finished_goods_gl_account_id uuid references public.accounts(id) on delete restrict,
  wo_number text not null,
  order_date date not null default current_date,
  planned_qty numeric(18, 4) not null check (planned_qty > 0),
  produced_qty numeric(18, 4) not null default 0 check (produced_qty >= 0),
  actual_material_cost numeric(18, 4) not null default 0 check (actual_material_cost >= 0),
  actual_labor_cost numeric(18, 4) not null default 0 check (actual_labor_cost >= 0),
  actual_overhead_cost numeric(18, 4) not null default 0 check (actual_overhead_cost >= 0),
  total_production_cost numeric(18, 4) not null default 0 check (total_production_cost >= 0),
  unit_production_cost numeric(18, 4) not null default 0 check (unit_production_cost >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'released', 'materials_issued', 'completed', 'cancelled')),
  issue_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  completion_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  notes text,
  released_at timestamptz,
  issued_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, wo_number)
);

create index if not exists idx_mrp_work_orders_tenant_status
  on public.mrp_work_orders (tenant_id, status, order_date desc);

create table if not exists public.mrp_work_order_materials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  work_order_id uuid not null references public.mrp_work_orders(id) on delete cascade,
  line_number integer not null,
  component_item_id uuid not null references public.items(id) on delete restrict,
  planned_qty numeric(18, 4) not null check (planned_qty > 0),
  issued_qty numeric(18, 4) not null default 0 check (issued_qty >= 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  movement_id uuid references public.inventory_movements(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (work_order_id, line_number)
);

-- 5. Strict RLS + FORCE RLS on all 5 tables
alter table public.mrp_work_centers enable row level security;
alter table public.mrp_work_centers force row level security;

alter table public.mrp_boms enable row level security;
alter table public.mrp_boms force row level security;

alter table public.mrp_bom_lines enable row level security;
alter table public.mrp_bom_lines force row level security;

alter table public.mrp_work_orders enable row level security;
alter table public.mrp_work_orders force row level security;

alter table public.mrp_work_order_materials enable row level security;
alter table public.mrp_work_order_materials force row level security;

drop policy if exists mrp_work_centers_read on public.mrp_work_centers;
create policy mrp_work_centers_read on public.mrp_work_centers
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists mrp_boms_read on public.mrp_boms;
create policy mrp_boms_read on public.mrp_boms
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
  );

drop policy if exists mrp_bom_lines_read on public.mrp_bom_lines;
create policy mrp_bom_lines_read on public.mrp_bom_lines
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
  );

drop policy if exists mrp_work_orders_read on public.mrp_work_orders;
create policy mrp_work_orders_read on public.mrp_work_orders
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
    and public.can_access_branch(tenant_id, branch_id)
  );

drop policy if exists mrp_work_order_materials_read on public.mrp_work_order_materials;
create policy mrp_work_order_materials_read on public.mrp_work_order_materials
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'manufacturing.read')
  );

grant select on public.mrp_work_centers to authenticated;
grant select on public.mrp_boms to authenticated;
grant select on public.mrp_bom_lines to authenticated;
grant select on public.mrp_work_orders to authenticated;
grant select on public.mrp_work_order_materials to authenticated;


-- === SECTION 6: 202612120060_wave3_manufacturing_rpcs.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 3: Manufacturing & WIP Costing Engine
-- Migration 0060: Work Centers, BOMs, Work Orders, Raw Material Issue (WIP),
--                 and Finished Goods Completion + IAS 2 GL Journals
-- ============================================================================

-- Ensure inventory_movements.source_module accepts 'manufacturing' if constrained
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.inventory_movements'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%source_module%'
      and pg_get_constraintdef(c.oid) not ilike '%manufacturing%'
  loop
    execute format('alter table public.inventory_movements drop constraint %I', v_con.conname);
    alter table public.inventory_movements
      add constraint chk_inv_movements_source_module
      check (source_module in (
        'manual', 'opening_stock', 'inventory', 'sales', 'purchases',
        'pos', 'stocktake', 'transfer', 'manufacturing'
      ));
  end loop;
end $$;

-- 1. Create / Update Work Center
create or replace function public.upsert_mrp_work_center(
  p_tenant_id uuid,
  p_work_center_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_branch_id uuid default null,
  p_cost_center_id uuid default null,
  p_hourly_labor_rate numeric default 0,
  p_hourly_overhead_rate numeric default 0,
  p_capacity_hours_per_day numeric default 8,
  p_is_active boolean default true
)
returns public.mrp_work_centers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_row public.mrp_work_centers%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 then
    raise exception 'Work center code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if p_cost_center_id is not null and not exists (
    select 1 from public.cost_centers cc
    where cc.id = p_cost_center_id and cc.tenant_id = p_tenant_id and cc.is_active = true
  ) then
    raise exception 'Invalid or inactive cost center.' using errcode = '22023';
  end if;

  if p_work_center_id is null then
    insert into public.mrp_work_centers (
      tenant_id, branch_id, cost_center_id, code, name_ar, name_en,
      hourly_labor_rate, hourly_overhead_rate, capacity_hours_per_day, is_active
    )
    values (
      p_tenant_id, p_branch_id, p_cost_center_id, v_code, v_name_ar, v_name_en,
      greatest(0, coalesce(p_hourly_labor_rate, 0)),
      greatest(0, coalesce(p_hourly_overhead_rate, 0)),
      greatest(0.5, coalesce(p_capacity_hours_per_day, 8)),
      coalesce(p_is_active, true)
    )
    returning * into v_row;
  else
    update public.mrp_work_centers
    set
      branch_id = p_branch_id,
      cost_center_id = p_cost_center_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      hourly_labor_rate = greatest(0, coalesce(p_hourly_labor_rate, hourly_labor_rate)),
      hourly_overhead_rate = greatest(0, coalesce(p_hourly_overhead_rate, hourly_overhead_rate)),
      capacity_hours_per_day = greatest(0.5, coalesce(p_capacity_hours_per_day, capacity_hours_per_day)),
      is_active = coalesce(p_is_active, is_active),
      updated_at = now()
    where id = p_work_center_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Work center not found.' using errcode = 'P0002';
    end if;
  end if;

  return v_row;
end;
$$;

-- 2. Create / Update Bill of Materials (BOM) with Component Lines
create or replace function public.upsert_mrp_bom_with_lines(
  p_tenant_id uuid,
  p_bom_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_finished_item_id uuid default null,
  p_default_work_center_id uuid default null,
  p_output_qty numeric default 1,
  p_routing_hours numeric default 0,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_bom_id uuid := p_bom_id;
  v_elem jsonb;
  v_line_no integer := 0;
  v_comp_id uuid;
  v_qty numeric(18, 4);
  v_scrap numeric(6, 2);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 or coalesce(p_output_qty, 0) <= 0 then
    raise exception 'BOM code, Arabic name, and positive output quantity are required.' using errcode = '22023';
  end if;

  if p_finished_item_id is null or not exists (
    select 1 from public.items i
    where i.id = p_finished_item_id and i.tenant_id = p_tenant_id and i.is_active = true and i.item_type = 'stocked'
  ) then
    raise exception 'Finished item must be an active stocked item in the active tenant.' using errcode = '22023';
  end if;

  if p_default_work_center_id is not null and not exists (
    select 1 from public.mrp_work_centers wc
    where wc.id = p_default_work_center_id and wc.tenant_id = p_tenant_id and wc.is_active = true
  ) then
    raise exception 'Selected work center is invalid or inactive.' using errcode = '22023';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'BOM must contain at least one raw material component line.' using errcode = '22023';
  end if;

  if v_bom_id is null then
    insert into public.mrp_boms (
      tenant_id, finished_item_id, default_work_center_id,
      code, name_ar, name_en, output_qty, routing_hours, notes, created_by
    )
    values (
      p_tenant_id, p_finished_item_id, p_default_work_center_id,
      v_code, v_name_ar, v_name_en, round(p_output_qty, 4), greatest(0, coalesce(p_routing_hours, 0)),
      nullif(trim(coalesce(p_notes, '')), ''), v_actor
    )
    returning id into v_bom_id;
  else
    update public.mrp_boms
    set
      finished_item_id = p_finished_item_id,
      default_work_center_id = p_default_work_center_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      output_qty = round(p_output_qty, 4),
      routing_hours = greatest(0, coalesce(p_routing_hours, 0)),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      version_number = version_number + 1,
      updated_at = now()
    where id = v_bom_id and tenant_id = p_tenant_id;

    if not found then
      raise exception 'BOM not found.' using errcode = 'P0002';
    end if;

    delete from public.mrp_bom_lines where bom_id = v_bom_id and tenant_id = p_tenant_id;
  end if;

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    v_comp_id := (v_elem ->> 'component_item_id')::uuid;
    v_qty := round(coalesce((v_elem ->> 'qty_per_batch')::numeric, 0), 4);
    v_scrap := least(100, greatest(0, round(coalesce((v_elem ->> 'scrap_percent')::numeric, 0), 2)));

    if v_qty <= 0 then
      raise exception 'Component line % quantity must be greater than zero.', v_line_no using errcode = '22023';
    end if;

    if v_comp_id = p_finished_item_id then
      raise exception 'Finished item cannot be its own BOM component (circular reference).' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.items i
      where i.id = v_comp_id and i.tenant_id = p_tenant_id and i.is_active = true and i.item_type = 'stocked'
    ) then
      raise exception 'BOM component item on line % must be an active stocked item.', v_line_no using errcode = '22023';
    end if;

    insert into public.mrp_bom_lines (
      tenant_id, bom_id, line_number, component_item_id, qty_per_batch, scrap_percent, notes
    )
    values (
      p_tenant_id, v_bom_id, v_line_no, v_comp_id, v_qty, v_scrap,
      nullif(trim(coalesce(v_elem ->> 'notes', '')), '')
    );
  end loop;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'tenant', 'manufacturing.bom_upserted', 'mrp_bom', v_bom_id,
    jsonb_build_object('code', v_code, 'finished_item_id', p_finished_item_id, 'lines_count', v_line_no)
  );

  return v_bom_id;
end;
$$;

-- 3. Create Work Order & Explode BOM Materials
create or replace function public.create_mrp_work_order(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_bom_id uuid,
  p_wo_number text,
  p_order_date date,
  p_planned_qty numeric,
  p_raw_warehouse_id uuid,
  p_finished_warehouse_id uuid,
  p_wip_gl_account_id uuid,
  p_overhead_applied_gl_account_id uuid default null,
  p_finished_goods_gl_account_id uuid default null,
  p_work_center_id uuid default null,
  p_cost_center_id uuid default null,
  p_release_immediately boolean default true,
  p_notes text default null
)
returns public.mrp_work_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo_num text := upper(trim(coalesce(p_wo_number, '')));
  v_bom public.mrp_boms%rowtype;
  v_wc_id uuid;
  v_raw_wh public.warehouses%rowtype;
  v_fg_wh public.warehouses%rowtype;
  v_fg_item public.items%rowtype;
  v_fg_gl uuid;
  v_wo public.mrp_work_orders%rowtype;
  v_line record;
  v_line_no integer := 0;
  v_req_qty numeric(18, 4);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is null or not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized or missing branch.' using errcode = '42501';
  end if;

  if char_length(v_wo_num) < 2 or coalesce(p_planned_qty, 0) <= 0 then
    raise exception 'Work order number and positive planned quantity are required.' using errcode = '22023';
  end if;

  select * into v_bom from public.mrp_boms where id = p_bom_id and tenant_id = p_tenant_id and is_active = true;
  if not found then
    raise exception 'Active BOM not found.' using errcode = 'P0002';
  end if;

  select * into v_fg_item from public.items where id = v_bom.finished_item_id and tenant_id = p_tenant_id;
  select * into v_raw_wh from public.warehouses where id = p_raw_warehouse_id and tenant_id = p_tenant_id and is_active = true;
  if not found then
    raise exception 'Active raw material warehouse not found.' using errcode = 'P0002';
  end if;

  select * into v_fg_wh from public.warehouses where id = p_finished_warehouse_id and tenant_id = p_tenant_id and is_active = true;
  if not found then
    raise exception 'Active finished goods warehouse not found.' using errcode = 'P0002';
  end if;

  v_fg_gl := coalesce(p_finished_goods_gl_account_id, v_fg_item.inventory_gl_account_id, v_fg_wh.inventory_gl_account_id);

  if p_wip_gl_account_id is null or v_fg_gl is null then
    raise exception 'WIP and Finished Goods GL accounts are required.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.accounts a
    where a.id = p_wip_gl_account_id and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
  ) or not exists (
    select 1 from public.accounts a
    where a.id = v_fg_gl and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
  ) then
    raise exception 'Selected WIP/Finished Goods GL accounts must be active and postable.' using errcode = '22023';
  end if;

  v_wc_id := coalesce(p_work_center_id, v_bom.default_work_center_id);

  insert into public.mrp_work_orders (
    tenant_id, branch_id, cost_center_id, bom_id, finished_item_id, work_center_id,
    raw_warehouse_id, finished_warehouse_id, wip_gl_account_id, overhead_applied_gl_account_id,
    finished_goods_gl_account_id, wo_number, order_date, planned_qty, status,
    released_at, notes, created_by
  )
  values (
    p_tenant_id, p_branch_id, p_cost_center_id, v_bom.id, v_bom.finished_item_id, v_wc_id,
    p_raw_warehouse_id, p_finished_warehouse_id, p_wip_gl_account_id, p_overhead_applied_gl_account_id,
    v_fg_gl, v_wo_num, p_order_date, round(p_planned_qty, 4),
    case when coalesce(p_release_immediately, true) then 'released' else 'draft' end,
    case when coalesce(p_release_immediately, true) then now() else null end,
    nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  returning * into v_wo;

  for v_line in
    select * from public.mrp_bom_lines
    where bom_id = v_bom.id and tenant_id = p_tenant_id
    order by line_number
  loop
    v_line_no := v_line_no + 1;
    v_req_qty := round(
      (v_line.qty_per_batch / v_bom.output_qty) * p_planned_qty * (1 + (v_line.scrap_percent / 100.0)),
      4
    );

    insert into public.mrp_work_order_materials (
      tenant_id, work_order_id, line_number, component_item_id, planned_qty
    )
    values (
      p_tenant_id, v_wo.id, v_line_no, v_line.component_item_id, greatest(0.0001, v_req_qty)
    );
  end loop;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'manufacturing.work_order_created',
    'mrp_work_order', v_wo.id,
    jsonb_build_object('wo_number', v_wo.wo_number, 'planned_qty', v_wo.planned_qty, 'materials_count', v_line_no)
  );

  return v_wo;
end;
$$;

-- 4. Issue Raw Materials to WIP (Deducts Stock + Posts Balanced JE: Dr WIP / Cr Raw Inventory)
create or replace function public.issue_work_order_materials(
  p_work_order_id uuid,
  p_issue_date date default current_date
)
returns table (
  out_work_order_id uuid,
  out_total_material_cost numeric,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo public.mrp_work_orders%rowtype;
  v_raw_wh public.warehouses%rowtype;
  v_base_curr text := 'EGP';
  v_je_id uuid;
  v_line_no integer := 0;
  v_mat record;
  v_mov record;
  v_inv_gl uuid;
  v_line_cost numeric(18, 4);
  v_total_mat numeric(18, 4) := 0;
  v_mov_ids uuid[] := array[]::uuid[];
  v_cr_rows jsonb := '[]'::jsonb;
  v_cr_elem jsonb;
begin
  select * into v_wo from public.mrp_work_orders where id = p_work_order_id for update;
  if not found then
    raise exception 'Work order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_wo.tenant_id, 'manufacturing.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'inventory.movements.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: manufacturing.post, inventory.movements.post, and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_wo.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if not public.can_access_branch(v_wo.tenant_id, v_wo.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if v_wo.status not in ('draft', 'released') or v_wo.issue_journal_entry_id is not null then
    raise exception 'Work order (%) materials cannot be issued in status: %.', v_wo.wo_number, v_wo.status
      using errcode = '22023';
  end if;

  select * into v_raw_wh from public.warehouses where id = v_wo.raw_warehouse_id and tenant_id = v_wo.tenant_id;
  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_wo.tenant_id;

  for v_mat in
    select
      m.*,
      i.sku,
      i.name_ar as item_name_ar,
      i.inventory_gl_account_id as item_inv_gl
    from public.mrp_work_order_materials m
    join public.items i on i.id = m.component_item_id and i.tenant_id = m.tenant_id
    where m.work_order_id = v_wo.id
    order by m.line_number
    for update of m
  loop
    select * into v_mov from public._apply_stock_movement(
      v_wo.tenant_id,
      v_wo.raw_warehouse_id,
      v_mat.component_item_id,
      p_issue_date,
      'adjustment_out',
      v_mat.planned_qty,
      null,
      'manufacturing',
      v_wo.id,
      null,
      v_wo.wo_number,
      format('صرف خامات لأمر الإنتاج %s', v_wo.wo_number),
      v_actor
    );

    v_line_cost := round(v_mov.effective_total_cost, 2);
    v_inv_gl := coalesce(v_mat.item_inv_gl, v_raw_wh.inventory_gl_account_id);
    if v_line_cost > 0 and v_inv_gl is null then
      raise exception 'Inventory GL account is missing for raw material (%) and warehouse (%).', v_mat.sku, v_raw_wh.code
        using errcode = '22023';
    end if;

    update public.mrp_work_order_materials
    set
      issued_qty = v_mat.planned_qty,
      unit_cost = v_mov.effective_unit_cost,
      total_cost = v_line_cost,
      movement_id = v_mov.movement_id
    where id = v_mat.id;

    v_mov_ids := array_append(v_mov_ids, v_mov.movement_id);
    v_total_mat := round(v_total_mat + v_line_cost, 2);

    if v_line_cost > 0 then
      v_cr_rows := v_cr_rows || jsonb_build_array(jsonb_build_object(
        'account_id', v_inv_gl,
        'amount', v_line_cost,
        'label', format('صرف %s (%s)', v_mat.item_name_ar, v_mat.sku)
      ));
    end if;
  end loop;

  if v_total_mat > 0 then
    insert into public.journal_entries (
      tenant_id, entry_date, description, reference_number, source_module, created_by
    )
    values (
      v_wo.tenant_id,
      p_issue_date,
      format('صرف خامات للإنتاج تحت التشغيل — أمر %s', v_wo.wo_number),
      v_wo.wo_number,
      'manufacturing',
      v_actor
    )
    returning id into v_je_id;

    v_line_no := 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_wo.tenant_id, v_je_id, v_line_no, v_wo.wip_gl_account_id, v_wo.branch_id, v_wo.cost_center_id,
      format('تحميل خامات على الإنتاج تحت التشغيل — %s', v_wo.wo_number),
      v_base_curr, 1, v_total_mat, 0, v_total_mat, 0
    );

    for v_cr_elem in select * from jsonb_array_elements(v_cr_rows) loop
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, (v_cr_elem ->> 'account_id')::uuid,
        v_wo.branch_id, v_wo.cost_center_id, v_cr_elem ->> 'label',
        v_base_curr, 1, 0, (v_cr_elem ->> 'amount')::numeric, 0, (v_cr_elem ->> 'amount')::numeric
      );
    end loop;

    perform public.post_journal_entry(v_je_id);

    update public.inventory_movements
    set journal_entry_id = v_je_id
    where id = any(v_mov_ids);
  end if;

  update public.mrp_work_orders
  set
    status = 'materials_issued',
    actual_material_cost = v_total_mat,
    total_production_cost = v_total_mat,
    issue_journal_entry_id = v_je_id,
    issued_at = now(),
    updated_at = now()
  where id = v_wo.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_wo.tenant_id, v_wo.branch_id, v_actor, 'tenant', 'manufacturing.materials_issued',
    'mrp_work_order', v_wo.id,
    jsonb_build_object('wo_number', v_wo.wo_number, 'actual_material_cost', v_total_mat, 'journal_entry_id', v_je_id)
  );

  return query select v_wo.id, v_total_mat, v_je_id;
end;
$$;

-- 5. Complete Production Work Order (Receives Finished Goods + Absorbs Labor/OH + Clears WIP)
create or replace function public.complete_work_order(
  p_work_order_id uuid,
  p_completion_date date default current_date,
  p_actual_qty numeric default null,
  p_actual_labor_cost numeric default 0,
  p_actual_overhead_cost numeric default 0,
  p_lot_number text default null,
  p_expiry_date date default null
)
returns table (
  out_work_order_id uuid,
  out_unit_cost numeric,
  out_total_cost numeric,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo public.mrp_work_orders%rowtype;
  v_fg_item public.items%rowtype;
  v_base_curr text := 'EGP';
  v_qty numeric(18, 4);
  v_mat numeric(18, 4);
  v_labor numeric(18, 4) := greatest(0, round(coalesce(p_actual_labor_cost, 0), 2));
  v_oh numeric(18, 4) := greatest(0, round(coalesce(p_actual_overhead_cost, 0), 2));
  v_tot_cost numeric(18, 4);
  v_unit_cost numeric(18, 4);
  v_mov record;
  v_fg_val numeric(18, 4);
  v_applied_gl uuid;
  v_applied_amt numeric(18, 4);
  v_je_id uuid;
  v_line_no integer := 0;
  v_lot_num text := nullif(trim(coalesce(p_lot_number, '')), '');
begin
  select * into v_wo from public.mrp_work_orders where id = p_work_order_id for update;
  if not found then
    raise exception 'Work order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_wo.tenant_id, 'manufacturing.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'inventory.movements.post')
     or not public.has_tenant_permission(v_wo.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: manufacturing.post, inventory.movements.post, and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_wo.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_wo.status <> 'materials_issued' or v_wo.completion_journal_entry_id is not null then
    raise exception 'Work order (%) must have materials_issued status before completion.', v_wo.wo_number
      using errcode = '22023';
  end if;

  v_qty := round(coalesce(p_actual_qty, v_wo.planned_qty), 4);
  if v_qty <= 0 then
    raise exception 'Produced quantity must be greater than zero.' using errcode = '22023';
  end if;

  select * into v_fg_item from public.items where id = v_wo.finished_item_id and tenant_id = v_wo.tenant_id;

  v_mat := round(v_wo.actual_material_cost, 2);
  v_tot_cost := round(v_mat + v_labor + v_oh, 2);
  v_unit_cost := round(v_tot_cost / v_qty, 4);

  if (v_labor + v_oh) > 0 and v_wo.overhead_applied_gl_account_id is null then
    raise exception 'Overhead/Labor applied GL account is required when labor or overhead cost > 0.'
      using errcode = '22023';
  end if;

  select * into v_mov from public._apply_stock_movement(
    v_wo.tenant_id,
    v_wo.finished_warehouse_id,
    v_wo.finished_item_id,
    p_completion_date,
    'adjustment_in',
    v_qty,
    v_unit_cost,
    'manufacturing',
    v_wo.id,
    null,
    v_wo.wo_number,
    format('استلام منتج تام (%s) من أمر الإنتاج %s', v_fg_item.sku, v_wo.wo_number),
    v_actor
  );

  if v_lot_num is not null then
    insert into public.inventory_lots (
      tenant_id, warehouse_id, item_id, lot_number, expiry_date, qty_on_hand, unit_cost, notes
    )
    values (
      v_wo.tenant_id, v_wo.finished_warehouse_id, v_wo.finished_item_id,
      v_lot_num, p_expiry_date, v_qty, v_unit_cost,
      format('دفعة إنتاج أمر %s', v_wo.wo_number)
    )
    on conflict on constraint uq_inv_lots_tenant_wh_item_lot
    do update set
      qty_on_hand = public.inventory_lots.qty_on_hand + excluded.qty_on_hand,
      unit_cost = excluded.unit_cost,
      updated_at = now();
  end if;

  v_fg_val := round(v_mov.effective_total_cost, 2);
  v_applied_gl := coalesce(v_wo.overhead_applied_gl_account_id, v_wo.wip_gl_account_id);
  v_applied_amt := round(v_fg_val - v_mat, 2);

  if v_fg_val > 0 then
    select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
    from public.tenants where id = v_wo.tenant_id;

    insert into public.journal_entries (
      tenant_id, entry_date, description, reference_number, source_module, created_by
    )
    values (
      v_wo.tenant_id,
      p_completion_date,
      format('استلام إنتاج تام وإقفال WIP — أمر %s (%s)', v_wo.wo_number, v_fg_item.name_ar),
      v_wo.wo_number,
      'manufacturing',
      v_actor
    )
    returning id into v_je_id;

    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_wo.tenant_id, v_je_id, v_line_no, v_wo.finished_goods_gl_account_id,
      v_wo.branch_id, v_wo.cost_center_id,
      format('إضافة مخزون منتج تام (%s × %s)', v_qty, v_fg_item.name_ar),
      v_base_curr, 1, v_fg_val, 0, v_fg_val, 0
    );

    if v_applied_amt < 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, v_applied_gl,
        v_wo.branch_id, v_wo.cost_center_id,
        format('فرق تقريب تكلفة تصنيع — %s', v_wo.wo_number),
        v_base_curr, 1, abs(v_applied_amt), 0, abs(v_applied_amt), 0
      );
    end if;

    if v_mat > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, v_wo.wip_gl_account_id,
        v_wo.branch_id, v_wo.cost_center_id,
        format('إقفال حساب الإنتاج تحت التشغيل (WIP) — %s', v_wo.wo_number),
        v_base_curr, 1, 0, v_mat, 0, v_mat
      );
    end if;

    if v_applied_amt > 0 then
      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        v_wo.tenant_id, v_je_id, v_line_no, v_applied_gl,
        v_wo.branch_id, v_wo.cost_center_id,
        format('تكاليف عمالة وتكاليف صناعية محمّلة — %s', v_wo.wo_number),
        v_base_curr, 1, 0, v_applied_amt, 0, v_applied_amt
      );
    end if;

    perform public.post_journal_entry(v_je_id);

    update public.inventory_movements
    set journal_entry_id = v_je_id
    where id = v_mov.movement_id;
  end if;

  update public.mrp_work_orders
  set
    status = 'completed',
    produced_qty = v_qty,
    actual_labor_cost = v_labor,
    actual_overhead_cost = v_oh,
    total_production_cost = v_fg_val,
    unit_production_cost = v_unit_cost,
    completion_journal_entry_id = v_je_id,
    completed_at = now(),
    updated_at = now()
  where id = v_wo.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_wo.tenant_id, v_wo.branch_id, v_actor, 'tenant', 'manufacturing.work_order_completed',
    'mrp_work_order', v_wo.id,
    jsonb_build_object(
      'wo_number', v_wo.wo_number,
      'produced_qty', v_qty,
      'unit_production_cost', v_unit_cost,
      'total_production_cost', v_fg_val,
      'journal_entry_id', v_je_id
    )
  );

  return query select v_wo.id, v_unit_cost, v_fg_val, v_je_id;
end;
$$;

-- 6. Cancel Unissued Work Order
create or replace function public.cancel_mrp_work_order(p_work_order_id uuid)
returns public.mrp_work_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_wo public.mrp_work_orders%rowtype;
  v_updated public.mrp_work_orders%rowtype;
begin
  select * into v_wo from public.mrp_work_orders where id = p_work_order_id for update;
  if not found then
    raise exception 'Work order not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_wo.tenant_id, 'manufacturing.manage') then
    raise exception 'Unauthorized: manufacturing.manage permission required.' using errcode = '42501';
  end if;

  if v_wo.status not in ('draft', 'released') then
    raise exception 'Only draft or released work orders can be cancelled.' using errcode = '22023';
  end if;

  update public.mrp_work_orders
  set status = 'cancelled', updated_at = now()
  where id = p_work_order_id
  returning * into v_updated;

  return v_updated;
end;
$$;

revoke all on function public.upsert_mrp_work_center(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.upsert_mrp_work_center(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, numeric, boolean) to authenticated, service_role;

revoke all on function public.upsert_mrp_bom_with_lines(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, text, jsonb) from public, anon;
grant execute on function public.upsert_mrp_bom_with_lines(uuid, uuid, text, text, text, uuid, uuid, numeric, numeric, text, jsonb) to authenticated, service_role;

revoke all on function public.create_mrp_work_order(uuid, uuid, uuid, text, date, numeric, uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean, text) from public, anon;
grant execute on function public.create_mrp_work_order(uuid, uuid, uuid, text, date, numeric, uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean, text) to authenticated, service_role;

revoke all on function public.issue_work_order_materials(uuid, date) from public, anon;
grant execute on function public.issue_work_order_materials(uuid, date) to authenticated, service_role;

revoke all on function public.complete_work_order(uuid, date, numeric, numeric, numeric, text, date) from public, anon;
grant execute on function public.complete_work_order(uuid, date, numeric, numeric, numeric, text, date) to authenticated, service_role;

revoke all on function public.cancel_mrp_work_order(uuid) from public, anon;
grant execute on function public.cancel_mrp_work_order(uuid) to authenticated, service_role;


-- === SECTION 7: 202612120062_wave4_recurring_templates_schema.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 4: Recurring Automation & Print Readiness
-- Migration 0062: Automations Permissions, Module Entitlements,
--                 Recurring Templates & Execution Logs Schema + RLS
-- ============================================================================

-- 1. Register Automations permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('automations.read', 'automations', 'View recurring invoices, recurring journals, and run logs', 'عرض قوالب الفواتير والقيود المتكررة وسجل التشغيل'),
  ('automations.manage', 'automations', 'Create, pause, and execute recurring invoices and journal templates', 'إدارة وتشغيل الفواتير والقيود المتكررة التلقائية')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in ('automations.read', 'automations.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('branch_accountant', 'auditor')
  and p.key = 'automations.read'
on conflict (role_id, permission_key) do nothing;

-- Align 'automations' module on business & enterprise plans
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_append(allowed_modules, 'automations')) as m
)
where code in ('business', 'enterprise')
  and not ('automations' = any(allowed_modules));

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, 'automations', true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 2. Recurring Templates Table
create table if not exists public.recurring_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  template_kind text not null check (template_kind in ('journal_entry', 'sales_invoice')),
  code text not null,
  name_ar text not null,
  name_en text not null,
  frequency text not null default 'monthly'
    check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  interval_count integer not null default 1 check (interval_count between 1 and 24),
  start_date date not null,
  next_run_date date not null,
  end_date date,
  auto_post boolean not null default false,
  payload jsonb not null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed')),
  runs_count integer not null default 0 check (runs_count >= 0),
  last_run_at timestamptz,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  check (end_date is null or end_date >= start_date)
);

create index if not exists idx_recurring_templates_due
  on public.recurring_templates (tenant_id, status, next_run_date);

-- 3. Recurring Execution Logs (Idempotent per template + scheduled_date)
create table if not exists public.recurring_execution_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  template_id uuid not null references public.recurring_templates(id) on delete cascade,
  scheduled_date date not null,
  executed_at timestamptz not null default now(),
  generated_document_type text not null
    check (generated_document_type in ('journal_entry', 'sales_invoice')),
  generated_document_id uuid,
  status text not null check (status in ('generated_draft', 'auto_posted', 'failed')),
  error_message text,
  executed_by uuid references auth.users(id) on delete set null,
  unique (template_id, scheduled_date)
);

create index if not exists idx_recurring_exec_logs_tenant
  on public.recurring_execution_logs (tenant_id, executed_at desc);

-- 4. Strict RLS + FORCE RLS
alter table public.recurring_templates enable row level security;
alter table public.recurring_templates force row level security;

alter table public.recurring_execution_logs enable row level security;
alter table public.recurring_execution_logs force row level security;

drop policy if exists recurring_templates_read on public.recurring_templates;
create policy recurring_templates_read on public.recurring_templates
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'automations.read')
    and public.can_access_branch(tenant_id, branch_id)
  );

drop policy if exists recurring_execution_logs_read on public.recurring_execution_logs;
create policy recurring_execution_logs_read on public.recurring_execution_logs
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'automations.read')
  );

grant select on public.recurring_templates to authenticated;
grant select on public.recurring_execution_logs to authenticated;


-- === SECTION 8: 202612120063_wave4_recurring_engine_rpcs.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 4: Recurring Automation Engine RPCs
-- Migration 0063: Upsert Template, Pause/Resume & Idempotent Due Execution
-- ============================================================================

-- 1. Create / Update Recurring Template (Journal Entry or Sales Invoice)
create or replace function public.upsert_recurring_template(
  p_tenant_id uuid,
  p_template_id uuid default null,
  p_branch_id uuid default null,
  p_template_kind text default 'journal_entry',
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_frequency text default 'monthly',
  p_interval_count integer default 1,
  p_start_date date default current_date,
  p_end_date date default null,
  p_auto_post boolean default false,
  p_payload jsonb default '{}'::jsonb,
  p_notes text default null
)
returns public.recurring_templates
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_lines jsonb;
  v_elem jsonb;
  v_sum_d numeric(18, 4) := 0;
  v_sum_c numeric(18, 4) := 0;
  v_row public.recurring_templates%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'automations.manage') then
    raise exception 'Unauthorized: automations.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is null or not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized or missing branch.' using errcode = '42501';
  end if;

  if p_template_kind not in ('journal_entry', 'sales_invoice') then
    raise exception 'Invalid template_kind (%).', p_template_kind using errcode = '22023';
  end if;

  if char_length(v_code) < 2 or char_length(v_name_ar) < 2 then
    raise exception 'Template code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'End date cannot precede start date.' using errcode = '22023';
  end if;

  v_lines := p_payload -> 'lines';
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'Template payload must contain at least one line.' using errcode = '22023';
  end if;

  if p_template_kind = 'journal_entry' then
    if jsonb_array_length(v_lines) < 2 then
      raise exception 'Recurring journal template requires at least two lines.' using errcode = '22023';
    end if;

    for v_elem in select * from jsonb_array_elements(v_lines) loop
      if not exists (
        select 1 from public.accounts a
        where a.id = (v_elem ->> 'account_id')::uuid
          and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
      ) then
        raise exception 'Journal template line contains an invalid or inactive GL account.' using errcode = '22023';
      end if;
      v_sum_d := v_sum_d + round(coalesce((v_elem ->> 'debit')::numeric, 0), 4);
      v_sum_c := v_sum_c + round(coalesce((v_elem ->> 'credit')::numeric, 0), 4);
    end loop;

    if v_sum_d <= 0 or round(v_sum_d, 2) <> round(v_sum_c, 2) then
      raise exception 'Recurring journal template must be strictly balanced (debit=% credit=%).', v_sum_d, v_sum_c
        using errcode = '22023';
    end if;
  else
    if not exists (
      select 1 from public.customers c
      where c.id = (p_payload ->> 'customer_id')::uuid and c.tenant_id = p_tenant_id and c.is_active = true
    ) then
      raise exception 'Sales invoice template requires an active customer in tenant.' using errcode = '22023';
    end if;
  end if;

  if p_template_id is null then
    insert into public.recurring_templates (
      tenant_id, branch_id, template_kind, code, name_ar, name_en,
      frequency, interval_count, start_date, next_run_date, end_date,
      auto_post, payload, status, notes, created_by
    )
    values (
      p_tenant_id, p_branch_id, p_template_kind, v_code, v_name_ar, v_name_en,
      coalesce(p_frequency, 'monthly'), greatest(1, least(24, coalesce(p_interval_count, 1))),
      p_start_date, p_start_date, p_end_date,
      coalesce(p_auto_post, false), p_payload, 'active',
      nullif(trim(coalesce(p_notes, '')), ''), v_actor
    )
    returning * into v_row;
  else
    update public.recurring_templates
    set
      branch_id = p_branch_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      frequency = coalesce(p_frequency, frequency),
      interval_count = greatest(1, least(24, coalesce(p_interval_count, interval_count))),
      end_date = p_end_date,
      auto_post = coalesce(p_auto_post, auto_post),
      payload = p_payload,
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      updated_at = now()
    where id = p_template_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Recurring template not found.' using errcode = 'P0002';
    end if;
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'automations.template_upserted',
    'recurring_template', v_row.id,
    jsonb_build_object('code', v_row.code, 'kind', v_row.template_kind, 'frequency', v_row.frequency)
  );

  return v_row;
end;
$$;

-- 2. Pause / Resume Recurring Template
create or replace function public.toggle_recurring_template_status(
  p_template_id uuid,
  p_status text
)
returns public.recurring_templates
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tpl public.recurring_templates%rowtype;
  v_updated public.recurring_templates%rowtype;
begin
  select * into v_tpl from public.recurring_templates where id = p_template_id for update;
  if not found then
    raise exception 'Recurring template not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_tpl.tenant_id, 'automations.manage') then
    raise exception 'Unauthorized: automations.manage permission required.' using errcode = '42501';
  end if;

  if p_status not in ('active', 'paused') then
    raise exception 'Status must be active or paused.' using errcode = '22023';
  end if;

  update public.recurring_templates
  set status = p_status, updated_at = now()
  where id = p_template_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- 3. Execute Due Recurring Templates Idempotently
create or replace function public.execute_due_recurring_templates(
  p_tenant_id uuid,
  p_as_of_date date default current_date,
  p_template_id uuid default null
)
returns table (
  processed_count integer,
  posted_count integer,
  draft_count integer,
  failed_count integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_base_curr text := 'EGP';
  v_tpl public.recurring_templates%rowtype;
  v_run_date date;
  v_next_date date;
  v_doc_id uuid;
  v_elem jsonb;
  v_line_no integer;
  v_log_status text;
  v_err text;
  v_terms integer;

  v_proc integer := 0;
  v_post integer := 0;
  v_draft integer := 0;
  v_fail integer := 0;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'automations.manage') then
    raise exception 'Unauthorized: automations.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = p_tenant_id;

  for v_tpl in
    select *
    from public.recurring_templates rt
    where rt.tenant_id = p_tenant_id
      and rt.status = 'active'
      and rt.next_run_date <= p_as_of_date
      and (p_template_id is null or rt.id = p_template_id)
      and public.can_access_branch(p_tenant_id, rt.branch_id)
    order by rt.next_run_date asc, rt.code asc
    for update
  loop
    v_run_date := v_tpl.next_run_date;

    -- Idempotency check
    if exists (
      select 1 from public.recurring_execution_logs l
      where l.template_id = v_tpl.id and l.scheduled_date = v_run_date
    ) then
      continue;
    end if;

    v_doc_id := null;
    v_log_status := 'generated_draft';
    v_err := null;

    begin
      if v_tpl.template_kind = 'journal_entry' then
        insert into public.journal_entries (
          tenant_id, entry_date, description, reference_number, source_module, created_by
        )
        values (
          p_tenant_id,
          v_run_date,
          coalesce(nullif(v_tpl.payload ->> 'description', ''), v_tpl.name_ar),
          format('REC-%s-%s', v_tpl.code, to_char(v_run_date, 'YYYYMMDD')),
          'manual',
          v_actor
        )
        returning id into v_doc_id;

        v_line_no := 0;
        for v_elem in select * from jsonb_array_elements(v_tpl.payload -> 'lines') loop
          v_line_no := v_line_no + 1;
          insert into public.journal_entry_lines (
            tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
            description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
          )
          values (
            p_tenant_id,
            v_doc_id,
            v_line_no,
            (v_elem ->> 'account_id')::uuid,
            v_tpl.branch_id,
            nullif(v_elem ->> 'cost_center_id', '')::uuid,
            coalesce(nullif(v_elem ->> 'description', ''), v_tpl.name_ar),
            v_base_curr,
            1,
            round(coalesce((v_elem ->> 'debit')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'credit')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'debit')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'credit')::numeric, 0), 4)
          );
        end loop;

        if v_tpl.auto_post and public.has_tenant_permission(p_tenant_id, 'accounting.journals.post') then
          perform public.post_journal_entry(v_doc_id);
          v_log_status := 'auto_posted';
        end if;

      elsif v_tpl.template_kind = 'sales_invoice' then
        v_terms := greatest(0, coalesce((v_tpl.payload ->> 'payment_terms_days')::integer, 30));

        insert into public.sales_invoices (
          tenant_id, document_type, payment_mode, invoice_date, due_date,
          customer_id, branch_id, warehouse_id,
          receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id,
          cogs_gl_account_id, inventory_gl_account_id,
          currency_code, exchange_rate, reference_number, notes, created_by
        )
        values (
          p_tenant_id,
          'invoice',
          coalesce(nullif(v_tpl.payload ->> 'payment_mode', ''), 'credit'),
          v_run_date,
          v_run_date + v_terms,
          (v_tpl.payload ->> 'customer_id')::uuid,
          v_tpl.branch_id,
          nullif(v_tpl.payload ->> 'warehouse_id', '')::uuid,
          (v_tpl.payload ->> 'receivable_gl_account_id')::uuid,
          (v_tpl.payload ->> 'sales_gl_account_id')::uuid,
          nullif(v_tpl.payload ->> 'tax_gl_account_id', '')::uuid,
          nullif(v_tpl.payload ->> 'cogs_gl_account_id', '')::uuid,
          nullif(v_tpl.payload ->> 'inventory_gl_account_id', '')::uuid,
          v_base_curr,
          1,
          format('REC-%s-%s', v_tpl.code, to_char(v_run_date, 'YYYYMMDD')),
          coalesce(nullif(v_tpl.payload ->> 'notes', ''), format('فاتورة متكررة: %s', v_tpl.name_ar)),
          v_actor
        )
        returning id into v_doc_id;

        v_line_no := 0;
        for v_elem in select * from jsonb_array_elements(v_tpl.payload -> 'lines') loop
          v_line_no := v_line_no + 1;
          insert into public.sales_invoice_lines (
            tenant_id, sales_invoice_id, line_number, item_id, description,
            qty, unit_price, discount_amount, tax_rate
          )
          values (
            p_tenant_id,
            v_doc_id,
            v_line_no,
            nullif(v_elem ->> 'item_id', '')::uuid,
            coalesce(nullif(v_elem ->> 'description', ''), v_tpl.name_ar),
            round(coalesce((v_elem ->> 'qty')::numeric, 1), 4),
            round(coalesce((v_elem ->> 'unit_price')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'discount_amount')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'tax_rate')::numeric, 0), 2)
          );
        end loop;

        if v_tpl.auto_post and public.has_tenant_permission(p_tenant_id, 'sales.post') then
          perform * from public.post_sales_invoice(v_doc_id);
          v_log_status := 'auto_posted';
        end if;
      end if;

      v_next_date := case v_tpl.frequency
        when 'weekly' then (v_run_date + (7 * v_tpl.interval_count))
        when 'monthly' then (v_run_date + make_interval(months => v_tpl.interval_count))::date
        when 'quarterly' then (v_run_date + make_interval(months => 3 * v_tpl.interval_count))::date
        when 'yearly' then (v_run_date + make_interval(years => v_tpl.interval_count))::date
        else (v_run_date + make_interval(months => 1))::date
      end;

      insert into public.recurring_execution_logs (
        tenant_id, template_id, scheduled_date, generated_document_type,
        generated_document_id, status, executed_by
      )
      values (
        p_tenant_id, v_tpl.id, v_run_date, v_tpl.template_kind,
        v_doc_id, v_log_status, v_actor
      );

      update public.recurring_templates
      set
        next_run_date = v_next_date,
        runs_count = runs_count + 1,
        last_run_at = now(),
        status = case when end_date is not null and v_next_date > end_date then 'completed' else 'active' end,
        updated_at = now()
      where id = v_tpl.id;

      v_proc := v_proc + 1;
      if v_log_status = 'auto_posted' then
        v_post := v_post + 1;
      else
        v_draft := v_draft + 1;
      end if;

    exception when others then
      v_err := sqlerrm;
      insert into public.recurring_execution_logs (
        tenant_id, template_id, scheduled_date, generated_document_type,
        generated_document_id, status, error_message, executed_by
      )
      values (
        p_tenant_id, v_tpl.id, v_run_date, v_tpl.template_kind,
        null, 'failed', v_err, v_actor
      )
      on conflict (template_id, scheduled_date) do nothing;
      v_fail := v_fail + 1;
    end;
  end loop;

  if v_proc > 0 or v_fail > 0 then
    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
    )
    values (
      p_tenant_id, v_actor, 'tenant', 'automations.recurring_executed', 'recurring_template',
      jsonb_build_object('as_of_date', p_as_of_date, 'processed', v_proc, 'posted', v_post, 'drafts', v_draft, 'failed', v_fail)
    );
  end if;

  return query select v_proc, v_post, v_draft, v_fail;
end;
$$;

revoke all on function public.upsert_recurring_template(uuid, uuid, uuid, text, text, text, text, text, integer, date, date, boolean, jsonb, text) from public, anon;
grant execute on function public.upsert_recurring_template(uuid, uuid, uuid, text, text, text, text, text, integer, date, date, boolean, jsonb, text) to authenticated, service_role;

revoke all on function public.toggle_recurring_template_status(uuid, text) from public, anon;
grant execute on function public.toggle_recurring_template_status(uuid, text) to authenticated, service_role;

revoke all on function public.execute_due_recurring_templates(uuid, date, uuid) from public, anon;
grant execute on function public.execute_due_recurring_templates(uuid, date, uuid) to authenticated, service_role;


-- === SECTION 9: 202612120064_wave4_provision_defaults_permissions.sql ===
-- ============================================================================
-- MK ERP — Specialized Modules Wave 4: Tenant Default Provisioning Update
-- Migration 0064: Ensure newly onboarded tenants inherit Automations permissions
-- ============================================================================

create or replace function public.provision_tenant_defaults(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_role_id uuid;
  v_chief_acc_role_id uuid;
  v_branch_acc_role_id uuid;
  v_sales_role_id uuid;
  v_auditor_role_id uuid;
  v_base_curr text;
  v_base_name_ar text;
begin
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values
    (p_tenant_id, 'tenant_admin', 'Tenant Administrator', 'مدير الشركة', 'صلاحية كاملة لإدارة إعدادات الشركة والفروع والمستخدمين والأدوار داخل نطاق الشركة فقط.', true),
    (p_tenant_id, 'chief_accountant', 'Chief Accountant', 'رئيس الحسابات', 'إشراف مالي ومحاسبي كامل على كافة الوحدات والتقارير المالية والاعتمادات.', true),
    (p_tenant_id, 'branch_accountant', 'Branch Accountant', 'محاسب فرع', 'إعداد مسودات القيود والسندات والمصروفات ومتابعة الخزينة والمخزون ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ المبيعات ونقاط البيع وإدارة العملاء ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'auditor', 'Internal Auditor', 'مراجع داخلي', 'صلاحية قراءة ومراجعة القيود والسندات والتقارير الختامية وسجل التدقيق.', true)
  on conflict (tenant_id, code) do nothing;

  select id into v_admin_role_id from public.roles where tenant_id = p_tenant_id and code = 'tenant_admin';
  select id into v_chief_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'chief_accountant';
  select id into v_branch_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'branch_accountant';
  select id into v_sales_role_id from public.roles where tenant_id = p_tenant_id and code = 'sales_member';
  select id into v_auditor_role_id from public.roles where tenant_id = p_tenant_id and code = 'auditor';

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_admin_role_id, p.key from public.permissions p
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_chief_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'accounting.access', 'treasury.access', 'reports.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.manage', 'accounting.coa.import', 'accounting.coa.export', 'accounting.coa.template.manage',
    'accounting.cost_centers.read', 'accounting.cost_centers.manage',
    'accounting.fiscal.read', 'accounting.fiscal.manage', 'accounting.fiscal.reopen',
    'accounting.fx.manage',
    'accounting.assets.read', 'accounting.assets.manage', 'accounting.assets.depreciate',
    'accounting.budgets.read', 'accounting.budgets.manage',
    'accounting.journals.read', 'accounting.journals.create',
    'accounting.journals.approve', 'accounting.journals.post', 'accounting.journals.reverse',
    'accounting.reports.read',
    'treasury.read', 'treasury.accounts.manage',
    'treasury.vouchers.read', 'treasury.vouchers.create',
    'treasury.vouchers.approve', 'treasury.vouchers.post', 'treasury.vouchers.reverse',
    'treasury.reconcile',
    'customers.read', 'customers.manage', 'suppliers.read', 'suppliers.manage', 'parties.opening_balance',
    'inventory.read', 'inventory.items.manage', 'inventory.warehouses.manage', 'inventory.movements.post', 'inventory.stocktake.approve',
    'manufacturing.read', 'manufacturing.manage', 'manufacturing.post',
    'automations.read', 'automations.manage',
    'taxes.manage', 'eta.manage', 'eta.submit',
    'sales.read', 'sales.create', 'sales.post', 'sales.reverse', 'sales.orders.manage',
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse', 'purchases.orders.manage',
    'pos.access', 'pos.terminals.manage', 'pos.shifts.manage', 'pos.checkout', 'pos.discount.override', 'pos.void',
    'expenses.read', 'expenses.create', 'expenses.approve', 'expenses.post', 'expenses.reverse', 'expenses.claims.manage',
    'hr.read', 'hr.manage',
    'hr.attendance.read', 'hr.attendance.manage',
    'hr.payroll.read', 'hr.payroll.manage', 'hr.payroll.post',
    'crm.read', 'crm.manage', 'crm.convert',
    'ai.access', 'ai.financial_analyst', 'ai.documents.review'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.assets.read', 'accounting.budgets.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read',
    'inventory.read', 'manufacturing.read', 'manufacturing.manage', 'automations.read',
    'sales.read', 'purchases.read', 'eta.submit',
    'expenses.read', 'expenses.create', 'expenses.claims.manage',
    'pos.access', 'pos.shifts.manage',
    'hr.read', 'hr.attendance.read', 'hr.attendance.manage', 'hr.payroll.read', 'hr.payroll.manage',
    'crm.read', 'ai.access'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage',
    'inventory.read', 'sales.read', 'sales.create', 'sales.orders.manage',
    'pos.access', 'pos.shifts.manage', 'pos.checkout',
    'crm.read', 'crm.manage', 'crm.convert', 'ai.access'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.assets.read', 'accounting.budgets.read',
    'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read',
    'inventory.read', 'manufacturing.read', 'automations.read', 'sales.read', 'purchases.read',
    'expenses.read', 'hr.read', 'hr.attendance.read', 'hr.payroll.read', 'pos.access',
    'crm.read', 'ai.access', 'ai.financial_analyst'
  )
  on conflict (role_id, permission_key) do nothing;

  select upper(coalesce(nullif(t.currency_code, ''), 'EGP'))
    into v_base_curr
  from public.tenants t where t.id = p_tenant_id;

  v_base_curr := coalesce(v_base_curr, 'EGP');
  v_base_name_ar := case v_base_curr
    when 'EGP' then 'جنيه مصري'
    when 'SAR' then 'ريال سعودي'
    when 'AED' then 'درهم إماراتي'
    when 'USD' then 'دولار أمريكي'
    else v_base_curr
  end;

  insert into public.currencies (
    tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active
  )
  values (p_tenant_id, v_base_curr, v_base_name_ar, v_base_curr, v_base_curr, 2, true, true)
  on conflict on constraint uq_currencies_tenant_code do nothing;

  insert into public.currencies (
    tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active
  )
  select p_tenant_id, c.code, c.name_ar, c.name_en, c.symbol, 2, false, true
  from (
    values
      ('EGP', 'جنيه مصري', 'Egyptian Pound', 'EGP'),
      ('USD', 'دولار أمريكي', 'US Dollar', '$'),
      ('EUR', 'يورو', 'Euro', '€'),
      ('SAR', 'ريال سعودي', 'Saudi Riyal', 'SAR')
  ) as c(code, name_ar, name_en, symbol)
  where c.code <> v_base_curr
  on conflict on constraint uq_currencies_tenant_code do nothing;

  insert into public.units_of_measure (tenant_id, code, name_ar, name_en, conversion_factor, is_active)
  values
    (p_tenant_id, 'PCS', 'قطعة', 'Piece', 1.000000, true),
    (p_tenant_id, 'DOZ', 'دستة (12)', 'Dozen', 12.000000, true),
    (p_tenant_id, 'BOX', 'كرتونة (24)', 'Carton', 24.000000, true)
  on conflict on constraint uq_uom_tenant_code do nothing;

  insert into public.hr_leave_types (tenant_id, code, name_ar, name_en, is_paid, annual_allowance_days)
  values
    (p_tenant_id, 'ANNUAL', 'إجازة سنوية', 'Annual Leave', true, 21.00),
    (p_tenant_id, 'SICK', 'إجازة مرضية', 'Sick Leave', true, 15.00),
    (p_tenant_id, 'EMERGENCY', 'إجازة عارضة', 'Casual / Emergency Leave', true, 6.00),
    (p_tenant_id, 'UNPAID', 'إجازة بدون راتب', 'Unpaid Leave', false, 30.00)
  on conflict (tenant_id, code) do nothing;

  perform public.provision_tenant_module_entitlements(p_tenant_id);
  perform public.provision_crm_defaults(p_tenant_id);
end;
$$;

notify pgrst, 'reload schema';
