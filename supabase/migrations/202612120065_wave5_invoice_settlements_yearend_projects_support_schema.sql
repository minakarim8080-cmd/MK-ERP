-- ============================================================================
-- MK ERP — Enterprise Wave 5: Odoo/Zoho Parity Upgrade
-- Migration 0065: Invoice Payment Allocations, Year-End Closing Support,
--                 Projects & Billable Timesheets, Customer Support Helpdesk (SLA)
-- ============================================================================

-- 1. Widen journal_entries.source_module to include 'year_end_closing'
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.journal_entries'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%source_module%'
  loop
    execute format('alter table public.journal_entries drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.journal_entries
  add constraint chk_journal_entries_source_module
  check (source_module in (
    'manual', 'opening_balance', 'reversal', 'system', 'treasury',
    'sales', 'purchases', 'inventory', 'pos', 'expenses', 'payroll',
    'fx_revaluation', 'bank_reconciliation', 'fixed_assets', 'manufacturing',
    'year_end_closing'
  ));

-- 2. Register Projects & Support Permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('projects.read', 'projects', 'View projects, tasks, timesheets, and project profitability', 'عرض المشاريع والمهام وساعات العمل وربحية المشاريع'),
  ('projects.manage', 'projects', 'Create and manage projects, tasks, and timesheets', 'إنشاء وإدارة المشاريع والمهام وتسجيل ساعات العمل'),
  ('projects.bill', 'projects', 'Generate sales invoices from unbilled project timesheets', 'فوترة ساعات المشاريع وإصدار فواتير المبيعات'),
  ('support.read', 'support', 'View customer support tickets and SLA metrics', 'عرض تذاكر الدعم الفني ومؤشرات SLA'),
  ('support.manage', 'support', 'Create, assign, and resolve customer support tickets', 'إنشاء وتعيين وحل تذاكر خدمة العملاء')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in ('projects.read', 'projects.manage', 'projects.bill', 'support.read', 'support.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'branch_accountant'
  and p.key in ('projects.read', 'projects.manage', 'support.read', 'support.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'sales_member'
  and p.key in ('projects.read', 'support.read', 'support.manage')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key in ('projects.read', 'support.read')
on conflict (role_id, permission_key) do nothing;

-- Enable 'projects' and 'support' on business & enterprise plans
update public.subscription_plans
set allowed_modules = array(
  select distinct m from unnest(array_cat(allowed_modules, array['projects', 'support'])) as m
)
where code in ('business', 'enterprise')
  and not (allowed_modules @> array['projects', 'support']);

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, mk.module_key, true
from public.tenants t
join public.subscription_plans sp on sp.id = t.plan_id
cross join (values ('projects'), ('support')) as mk(module_key)
where sp.code in ('business', 'enterprise')
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 3. Invoice Settlement Columns (Partial & Full Payments directly on Invoices)
alter table public.sales_invoices
  add column if not exists paid_amount numeric(18, 4) not null default 0 check (paid_amount >= 0),
  add column if not exists payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partial', 'paid'));

alter table public.purchase_invoices
  add column if not exists paid_amount numeric(18, 4) not null default 0 check (paid_amount >= 0),
  add column if not exists payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partial', 'paid'));

-- Backfill existing posted cash invoices cleanly
update public.sales_invoices
set paid_amount = grand_total, payment_status = 'paid'
where status = 'posted' and payment_mode = 'cash' and paid_amount = 0 and grand_total > 0;

update public.purchase_invoices
set paid_amount = grand_total, payment_status = 'paid'
where status = 'posted' and payment_mode = 'cash' and paid_amount = 0 and grand_total > 0;

-- 4. Invoice Payment Allocations Table
create table if not exists public.invoice_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_kind text not null check (invoice_kind in ('sales', 'purchase')),
  sales_invoice_id uuid references public.sales_invoices(id) on delete cascade,
  purchase_invoice_id uuid references public.purchase_invoices(id) on delete cascade,
  treasury_voucher_id uuid not null references public.treasury_vouchers(id) on delete restrict,
  allocated_amount numeric(18, 4) not null check (allocated_amount > 0),
  allocation_date date not null default current_date,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (invoice_kind = 'sales' and sales_invoice_id is not null and purchase_invoice_id is null)
    or
    (invoice_kind = 'purchase' and purchase_invoice_id is not null and sales_invoice_id is null)
  )
);

create index if not exists idx_inv_pay_alloc_sales
  on public.invoice_payment_allocations (tenant_id, sales_invoice_id)
  where sales_invoice_id is not null;

create index if not exists idx_inv_pay_alloc_purchase
  on public.invoice_payment_allocations (tenant_id, purchase_invoice_id)
  where purchase_invoice_id is not null;

create index if not exists idx_inv_pay_alloc_voucher
  on public.invoice_payment_allocations (treasury_voucher_id);

-- 5. Settlement Consistency Triggers
create or replace function public._sync_invoice_cash_or_reversal_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_posted_alloc boolean := false;
begin
  if new.status = 'posted' and old.status = 'draft' and new.payment_mode = 'cash' then
    new.paid_amount := coalesce(new.grand_total, 0);
    new.payment_status := case when coalesce(new.grand_total, 0) > 0 then 'paid' else 'unpaid' end;
  elsif new.status = 'reversed' and old.status = 'posted' then
    if tg_table_name = 'sales_invoices' then
      select exists (
        select 1
        from public.invoice_payment_allocations a
        join public.treasury_vouchers tv on tv.id = a.treasury_voucher_id
        where a.sales_invoice_id = old.id and tv.status = 'posted'
      ) into v_has_posted_alloc;
    else
      select exists (
        select 1
        from public.invoice_payment_allocations a
        join public.treasury_vouchers tv on tv.id = a.treasury_voucher_id
        where a.purchase_invoice_id = old.id and tv.status = 'posted'
      ) into v_has_posted_alloc;
    end if;

    if v_has_posted_alloc then
      raise exception 'Cannot reverse an invoice with posted payment allocations; reverse the linked treasury voucher first.'
        using errcode = '22023';
    end if;

    if new.payment_mode = 'cash' then
      new.paid_amount := 0;
      new.payment_status := 'unpaid';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sales_invoice_settlement_guard on public.sales_invoices;
create trigger trg_sales_invoice_settlement_guard
  before update of status on public.sales_invoices
  for each row
  execute function public._sync_invoice_cash_or_reversal_guard();

drop trigger if exists trg_purchase_invoice_settlement_guard on public.purchase_invoices;
create trigger trg_purchase_invoice_settlement_guard
  before update of status on public.purchase_invoices
  for each row
  execute function public._sync_invoice_cash_or_reversal_guard();

create or replace function public._sync_invoice_paid_on_voucher_reverse()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc record;
begin
  if new.status = 'reversed' and old.status = 'posted' then
    perform set_config('mk_erp.payment_settlement_sync', 'on', true);
    begin
      for v_alloc in
        select * from public.invoice_payment_allocations
        where treasury_voucher_id = new.id
      loop
        if v_alloc.invoice_kind = 'sales' and v_alloc.sales_invoice_id is not null then
          update public.sales_invoices
          set
            paid_amount = greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)),
            payment_status = case
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) <= 0 then 'unpaid'
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) >= round(grand_total, 2) then 'paid'
              else 'partial'
            end,
            updated_at = now()
          where id = v_alloc.sales_invoice_id;
        elsif v_alloc.invoice_kind = 'purchase' and v_alloc.purchase_invoice_id is not null then
          update public.purchase_invoices
          set
            paid_amount = greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)),
            payment_status = case
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) <= 0 then 'unpaid'
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) >= round(grand_total, 2) then 'paid'
              else 'partial'
            end,
            updated_at = now()
          where id = v_alloc.purchase_invoice_id;
        end if;
      end loop;
    exception when others then
      perform set_config('mk_erp.payment_settlement_sync', 'off', true);
      raise;
    end;
    perform set_config('mk_erp.payment_settlement_sync', 'off', true);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_voucher_reverse_sync_allocations on public.treasury_vouchers;
create trigger trg_voucher_reverse_sync_allocations
  after update of status on public.treasury_vouchers
  for each row
  execute function public._sync_invoice_paid_on_voucher_reverse();

-- 6. Fiscal Year Closing Columns
alter table public.fiscal_years
  add column if not exists closing_journal_entry_id uuid references public.journal_entries(id) on delete set null,
  add column if not exists retained_earnings_account_id uuid references public.accounts(id) on delete set null,
  add column if not exists closed_by uuid references auth.users(id) on delete set null;

-- 7. Projects, Tasks & Billable Timesheets Schema
create table if not exists public.erp_projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  manager_employee_id uuid references public.employees(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  billing_mode text not null default 'time_and_materials'
    check (billing_mode in ('fixed_fee', 'time_and_materials', 'internal')),
  budget_amount numeric(18, 4) not null default 0 check (budget_amount >= 0),
  hourly_bill_rate numeric(18, 4) not null default 0 check (hourly_bill_rate >= 0),
  start_date date not null default current_date,
  end_date date,
  status text not null default 'active'
    check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  check (end_date is null or end_date >= start_date)
);

create index if not exists idx_erp_projects_tenant_status
  on public.erp_projects (tenant_id, status, start_date desc);

create table if not exists public.erp_project_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null references public.erp_projects(id) on delete cascade,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  title_ar text not null,
  title_en text not null,
  stage text not null default 'todo'
    check (stage in ('todo', 'in_progress', 'review', 'done')),
  priority text not null default 'medium'
    check (priority in ('low', 'medium', 'high', 'urgent')),
  estimated_hours numeric(8, 2) not null default 0 check (estimated_hours >= 0),
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_erp_project_tasks_project
  on public.erp_project_tasks (project_id, stage);

create table if not exists public.erp_project_timesheets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null references public.erp_projects(id) on delete cascade,
  task_id uuid references public.erp_project_tasks(id) on delete set null,
  employee_id uuid not null references public.employees(id) on delete restrict,
  work_date date not null default current_date,
  hours numeric(6, 2) not null check (hours > 0 and hours <= 24),
  hourly_cost_rate numeric(18, 4) not null default 0 check (hourly_cost_rate >= 0),
  hourly_bill_rate numeric(18, 4) not null default 0 check (hourly_bill_rate >= 0),
  is_billable boolean not null default true,
  billed_sales_invoice_id uuid references public.sales_invoices(id) on delete set null,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_erp_project_timesheets_project
  on public.erp_project_timesheets (tenant_id, project_id, work_date desc);

-- 8. Customer Support Helpdesk & SLA Tickets Schema
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  project_id uuid references public.erp_projects(id) on delete set null,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  ticket_number text not null,
  subject text not null,
  description text,
  category text not null default 'technical'
    check (category in ('technical', 'billing', 'delivery', 'inquiry', 'complaint')),
  priority text not null default 'medium'
    check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  sla_due_at timestamptz not null,
  resolved_at timestamptz,
  resolution_notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, ticket_number)
);

create index if not exists idx_support_tickets_tenant_status
  on public.support_tickets (tenant_id, status, priority, sla_due_at asc);

-- 9. Strict RLS + FORCE RLS on all 5 Wave 5 tables
alter table public.invoice_payment_allocations enable row level security;
alter table public.invoice_payment_allocations force row level security;

alter table public.erp_projects enable row level security;
alter table public.erp_projects force row level security;

alter table public.erp_project_tasks enable row level security;
alter table public.erp_project_tasks force row level security;

alter table public.erp_project_timesheets enable row level security;
alter table public.erp_project_timesheets force row level security;

alter table public.support_tickets enable row level security;
alter table public.support_tickets force row level security;

drop policy if exists invoice_payment_allocations_read on public.invoice_payment_allocations;
create policy invoice_payment_allocations_read
  on public.invoice_payment_allocations
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'sales.read')
      or public.has_tenant_permission(tenant_id, 'purchases.read')
      or public.has_tenant_permission(tenant_id, 'treasury.vouchers.read')
    )
  );

drop policy if exists erp_projects_read on public.erp_projects;
create policy erp_projects_read
  on public.erp_projects
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'projects.read')
    and public.can_access_branch(tenant_id, branch_id)
  );

drop policy if exists erp_project_tasks_read on public.erp_project_tasks;
create policy erp_project_tasks_read
  on public.erp_project_tasks
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'projects.read')
  );

drop policy if exists erp_project_timesheets_read on public.erp_project_timesheets;
create policy erp_project_timesheets_read
  on public.erp_project_timesheets
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'projects.read')
  );

drop policy if exists support_tickets_read on public.support_tickets;
create policy support_tickets_read
  on public.support_tickets
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'support.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

grant select on public.invoice_payment_allocations to authenticated;
grant select on public.erp_projects to authenticated;
grant select on public.erp_project_tasks to authenticated;
grant select on public.erp_project_timesheets to authenticated;
grant select on public.support_tickets to authenticated;
