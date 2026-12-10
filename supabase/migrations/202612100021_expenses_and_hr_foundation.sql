-- ============================================================================
-- MK ERP — Phase 9: Expenses & HR / Payroll Foundation
-- Migration 0021: Expense Categories, Vouchers (Recurring-Ready + GL),
--                 Departments, Employees & Employee Adjustments
-- ============================================================================

-- 1. Seed Granular Expenses & HR Permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('expenses.read', 'expenses', 'View expense categories and vouchers', 'عرض المصروفات وفئاتها'),
  ('expenses.create', 'expenses', 'Create and edit draft expense vouchers', 'إنشاء مسودات سندات المصروفات'),
  ('expenses.approve', 'expenses', 'Approve expense vouchers', 'اعتماد سندات المصروفات'),
  ('expenses.post', 'expenses', 'Post expense vouchers to Treasury and GL', 'ترحيل المصروفات للخزينة والأستاذ العام'),
  ('expenses.reverse', 'expenses', 'Reverse posted expense vouchers', 'عكس سندات المصروفات المرحّلة'),
  ('hr.read', 'hr', 'View departments, employees, and adjustments', 'عرض الأقسام والموظفين والسلف والخصومات'),
  ('hr.manage', 'hr', 'Manage departments, employees, and adjustments', 'إدارة الأقسام والموظفين والسلف والحوافز')
on conflict (key) do nothing;

-- 2. Expense Categories (Tenant-Scoped)
create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  default_gl_account_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_expense_categories_tenant_code unique (tenant_id, code),
  constraint uq_expense_categories_tenant_id unique (tenant_id, id),
  constraint fk_expense_categories_gl
    foreign key (tenant_id, default_gl_account_id)
    references public.accounts(tenant_id, id)
    on delete restrict
);

create trigger trg_expense_categories_updated_at
before update on public.expense_categories
for each row execute function public.set_updated_at();

-- 3. Expense Vouchers (Recurring-Ready, Branch & Cost Center Allocated, GL Linked)
create table if not exists public.expense_vouchers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  voucher_number text,
  voucher_date date not null,
  category_id uuid,
  expense_gl_account_id uuid not null,
  treasury_account_id uuid not null,
  branch_id uuid,
  cost_center_id uuid,
  payee_name text,
  description text not null,
  amount numeric(18, 4) not null check (amount > 0),
  is_recurring boolean not null default false,
  recurrence_interval text check (recurrence_interval is null or recurrence_interval in ('monthly', 'quarterly', 'yearly')),
  status text not null default 'draft' check (status in ('draft', 'approved', 'posted', 'reversed')),
  journal_entry_id uuid,
  reversal_journal_entry_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  posted_at timestamptz,
  reversed_by uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  reversal_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_expense_vouchers_tenant_id unique (tenant_id, id),
  constraint fk_exp_vouch_cat foreign key (tenant_id, category_id) references public.expense_categories(tenant_id, id) on delete set null,
  constraint fk_exp_vouch_gl foreign key (tenant_id, expense_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_exp_vouch_ta foreign key (tenant_id, treasury_account_id) references public.treasury_accounts(tenant_id, id) on delete restrict,
  constraint fk_exp_vouch_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete restrict,
  constraint fk_exp_vouch_cc foreign key (tenant_id, cost_center_id) references public.cost_centers(tenant_id, id) on delete restrict,
  constraint fk_exp_vouch_je foreign key (tenant_id, journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict,
  constraint fk_exp_vouch_rev_je foreign key (tenant_id, reversal_journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict
);

create unique index if not exists uq_expense_vouchers_number
  on public.expense_vouchers (tenant_id, voucher_number) where voucher_number is not null;
create index if not exists idx_expense_vouchers_tenant_date
  on public.expense_vouchers (tenant_id, voucher_date desc, created_at desc);

create trigger trg_expense_vouchers_updated_at
before update on public.expense_vouchers
for each row execute function public.set_updated_at();

create or replace function public.guard_expense_voucher_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.expense_internal', true) = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_internal and (new.status <> 'draft' or new.voucher_number is not null or new.journal_entry_id is not null) then
      raise exception 'Expense vouchers must start as draft and use server RPCs for approval/posting.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_internal then
      if old.status in ('posted', 'reversed') then
        raise exception 'Posted or reversed expense vouchers are immutable. Use reverse_expense_voucher().'
          using errcode = '42501';
      end if;
      if new.status <> 'draft' or new.journal_entry_id is distinct from old.journal_entry_id then
        raise exception 'Direct status transitions on expense vouchers are prohibited.'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then
      raise exception 'Posted or reversed expense vouchers cannot be deleted.' using errcode = '42501';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create trigger trg_guard_expense_voucher_lifecycle
before insert or update or delete on public.expense_vouchers
for each row execute function public.guard_expense_voucher_lifecycle();

-- 4. HR Foundation: Departments, Employees & Advances / Deductions / Bonuses
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  cost_center_id uuid,
  code text not null,
  name_ar text not null,
  name_en text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_departments_tenant_code unique (tenant_id, code),
  constraint uq_departments_tenant_id unique (tenant_id, id),
  constraint fk_departments_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete set null,
  constraint fk_departments_cc foreign key (tenant_id, cost_center_id) references public.cost_centers(tenant_id, id) on delete set null
);

create trigger trg_departments_updated_at
before update on public.departments
for each row execute function public.set_updated_at();

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  department_id uuid,
  branch_id uuid,
  user_id uuid references auth.users(id) on delete set null,
  employee_code text not null,
  full_name_ar text not null,
  full_name_en text not null,
  job_title_ar text not null,
  hire_date date not null default current_date,
  base_salary numeric(18, 4) not null default 0 check (base_salary >= 0),
  phone text,
  email text,
  status text not null default 'active' check (status in ('active', 'on_leave', 'terminated')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_employees_tenant_code unique (tenant_id, employee_code),
  constraint uq_employees_tenant_id unique (tenant_id, id),
  constraint fk_employees_dept foreign key (tenant_id, department_id) references public.departments(tenant_id, id) on delete set null,
  constraint fk_employees_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete set null
);

create index if not exists idx_employees_tenant_status on public.employees (tenant_id, status);

create trigger trg_employees_updated_at
before update on public.employees
for each row execute function public.set_updated_at();

create table if not exists public.employee_adjustments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  branch_id uuid,
  adjustment_type text not null check (adjustment_type in ('advance', 'deduction', 'bonus')),
  adjustment_date date not null default current_date,
  amount numeric(18, 4) not null check (amount > 0),
  status text not null default 'draft' check (status in ('draft', 'approved', 'settled')),
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint fk_emp_adj_employee foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade,
  constraint fk_emp_adj_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete set null
);

create index if not exists idx_emp_adjustments_tenant_emp on public.employee_adjustments (tenant_id, employee_id, adjustment_date desc);

-- 5. Enable & Force Strict Multi-Tenant RLS
alter table public.expense_categories enable row level security;
alter table public.expense_categories force row level security;
alter table public.expense_vouchers enable row level security;
alter table public.expense_vouchers force row level security;
alter table public.departments enable row level security;
alter table public.departments force row level security;
alter table public.employees enable row level security;
alter table public.employees force row level security;
alter table public.employee_adjustments enable row level security;
alter table public.employee_adjustments force row level security;

create policy "expense_categories_select"
  on public.expense_categories for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'expenses.read') or public.is_platform_admin());

create policy "expense_categories_manage"
  on public.expense_categories for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'expenses.create') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'expenses.create') or public.is_platform_admin());

create policy "expense_vouchers_select"
  on public.expense_vouchers for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'expenses.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "expense_vouchers_insert_draft"
  on public.expense_vouchers for insert to authenticated
  with check (
    status = 'draft'
    and created_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'expenses.create')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

create policy "expense_vouchers_update_draft"
  on public.expense_vouchers for update to authenticated
  using (status = 'draft' and public.has_tenant_permission(tenant_id, 'expenses.create'))
  with check (status = 'draft' and public.has_tenant_permission(tenant_id, 'expenses.create'));

create policy "expense_vouchers_delete_draft"
  on public.expense_vouchers for delete to authenticated
  using (status = 'draft' and public.has_tenant_permission(tenant_id, 'expenses.create'));

create policy "departments_select"
  on public.departments for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'hr.read') or public.is_platform_admin());

create policy "departments_manage"
  on public.departments for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'hr.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'hr.manage') or public.is_platform_admin());

create policy "employees_select"
  on public.employees for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'hr.read') or public.is_platform_admin());

create policy "employees_manage"
  on public.employees for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'hr.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'hr.manage') or public.is_platform_admin());

create policy "employee_adjustments_select"
  on public.employee_adjustments for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'hr.read') or public.is_platform_admin());

create policy "employee_adjustments_manage"
  on public.employee_adjustments for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'hr.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'hr.manage') or public.is_platform_admin());

-- 6. Atomic Expense Approval, Posting & Reversal RPCs
create or replace function public.approve_expense_voucher(p_voucher_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_v record;
begin
  select * into v_v from public.expense_vouchers where id = p_voucher_id for update;
  if v_v is null then
    raise exception 'Expense voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_v.tenant_id, 'expenses.approve') then
    raise exception 'Unauthorized: expenses.approve permission is required.' using errcode = '42501';
  end if;

  if v_v.status <> 'draft' then
    raise exception 'Only draft expense vouchers can be approved.' using errcode = '22023';
  end if;

  perform set_config('mk_erp.expense_internal', 'on', true);
  update public.expense_vouchers
  set status = 'approved',
      approved_by = v_actor_id,
      approved_at = now()
  where id = v_v.id;
  perform set_config('mk_erp.expense_internal', 'off', true);

  insert into public.audit_logs (tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata)
  values (v_v.tenant_id, v_v.branch_id, v_actor_id, 'tenant', 'expenses.voucher_approved', 'expense_voucher', v_v.id, jsonb_build_object('amount', v_v.amount));
end;
$$;

create or replace function public.post_expense_voucher(p_voucher_id uuid)
returns table (
  voucher_id uuid,
  voucher_number text,
  journal_entry_id uuid,
  journal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_v record;
  v_ta record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_jseq bigint;
  v_vnum text;
  v_jnum text;
  v_je_id uuid;
  v_now timestamptz := now();
begin
  select * into v_v from public.expense_vouchers where id = p_voucher_id for update;
  if v_v is null then
    raise exception 'Expense voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_v.tenant_id, 'expenses.post') then
    raise exception 'Unauthorized: expenses.post permission is required.' using errcode = '42501';
  end if;

  if v_v.status not in ('draft', 'approved') then
    raise exception 'Duplicate posting prevented: expense voucher is already %.', v_v.status using errcode = '22023';
  end if;

  select fp.* into v_period from public.fiscal_periods fp
  where fp.tenant_id = v_v.tenant_id and v_v.voucher_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Expense date (%) is not within an open fiscal period.', v_v.voucher_date using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_v.tenant_id;
  select * into v_ta from public.treasury_accounts where id = v_v.treasury_account_id and tenant_id = v_v.tenant_id;

  if v_ta is null or not v_ta.is_active then
    raise exception 'Treasury account is missing or inactive.' using errcode = '22023';
  end if;

  if v_v.expense_gl_account_id = v_ta.gl_account_id then
    raise exception 'Expense GL account and treasury GL account must be distinct.' using errcode = '22023';
  end if;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_v.tenant_id, v_fy.id, 'EXP', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_vnum := format('EXP-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_v.tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_jnum := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.expense_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_v.tenant_id, v_period.id, v_jnum, v_v.voucher_date,
    format('[%s] %s', v_vnum, v_v.description), v_vnum,
    'expenses', 'posted', v_v.amount, v_v.amount,
    v_v.created_by, coalesce(v_v.approved_by, v_actor_id), coalesce(v_v.approved_at, v_now), v_actor_id, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, description, debit, credit
  )
  values
    (v_v.tenant_id, v_je_id, 1, v_v.expense_gl_account_id, v_v.branch_id, v_v.cost_center_id, v_v.description, v_v.amount, 0),
    (v_v.tenant_id, v_je_id, 2, v_ta.gl_account_id, coalesce(v_v.branch_id, v_ta.branch_id), v_v.cost_center_id, format('سداد مصروف %s', v_vnum), 0, v_v.amount);

  update public.expense_vouchers
  set status = 'posted',
      voucher_number = v_vnum,
      journal_entry_id = v_je_id,
      approved_by = coalesce(approved_by, v_actor_id),
      approved_at = coalesce(approved_at, v_now),
      posted_by = v_actor_id,
      posted_at = v_now
  where id = v_v.id;

  perform set_config('mk_erp.expense_internal', 'off', true);
  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.audit_logs (tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata)
  values (
    v_v.tenant_id, v_v.branch_id, v_actor_id, 'tenant', 'expenses.voucher_posted', 'expense_voucher', v_v.id,
    jsonb_build_object('voucher_number', v_vnum, 'journal_entry_id', v_je_id, 'amount', v_v.amount)
  );

  return query select v_v.id, v_vnum, v_je_id, v_jnum;
end;
$$;

create or replace function public.reverse_expense_voucher(
  p_voucher_id uuid,
  p_reversal_date date,
  p_reason text
)
returns table (
  voucher_id uuid,
  reversal_journal_entry_id uuid,
  reversal_journal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_v record;
  v_rev_je_id uuid;
  v_rev_je_num text;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A clear audit reason is required to reverse an expense voucher.' using errcode = '22023';
  end if;

  select * into v_v from public.expense_vouchers where id = p_voucher_id for update;
  if v_v is null then
    raise exception 'Expense voucher not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_v.tenant_id, 'expenses.reverse') then
    raise exception 'Unauthorized: expenses.reverse permission is required.' using errcode = '42501';
  end if;

  if v_v.status <> 'posted' or v_v.journal_entry_id is null then
    raise exception 'Only posted expense vouchers can be reversed.' using errcode = '22023';
  end if;

  select r.reversal_entry_id, r.reversal_entry_number
  into v_rev_je_id, v_rev_je_num
  from public.reverse_journal_entry(v_v.journal_entry_id, p_reversal_date, p_reason) r;

  perform set_config('mk_erp.expense_internal', 'on', true);
  update public.expense_vouchers
  set status = 'reversed',
      reversal_journal_entry_id = v_rev_je_id,
      reversed_by = v_actor_id,
      reversed_at = now(),
      reversal_reason = trim(p_reason)
  where id = v_v.id;
  perform set_config('mk_erp.expense_internal', 'off', true);

  insert into public.audit_logs (tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata)
  values (
    v_v.tenant_id, v_v.branch_id, v_actor_id, 'tenant', 'expenses.voucher_reversed', 'expense_voucher', v_v.id,
    jsonb_build_object('voucher_number', v_v.voucher_number, 'reversal_journal_entry_id', v_rev_je_id, 'reason', trim(p_reason))
  );

  return query select v_v.id, v_rev_je_id, v_rev_je_num;
end;
$$;

revoke all on function public.approve_expense_voucher(uuid) from public, anon;
revoke all on function public.post_expense_voucher(uuid) from public, anon;
revoke all on function public.reverse_expense_voucher(uuid, date, text) from public, anon;

grant execute on function public.approve_expense_voucher(uuid) to authenticated;
grant execute on function public.post_expense_voucher(uuid) to authenticated;
grant execute on function public.reverse_expense_voucher(uuid, date, text) to authenticated;
