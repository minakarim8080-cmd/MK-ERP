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
