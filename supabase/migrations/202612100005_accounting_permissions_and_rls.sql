-- ============================================================================
-- MK ERP — Phase 3: Core Accounting Engine
-- Migration 0005: Granular Accounting RBAC Permissions & Strict RLS Policies
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Seed Granular Accounting Permissions (Non-Breaking Extension)
-- ----------------------------------------------------------------------------
insert into public.permissions (key, module, description, description_ar)
values
  ('accounting.coa.read', 'accounting', 'View chart of accounts', 'عرض شجرة الحسابات'),
  ('accounting.coa.manage', 'accounting', 'Create and manage chart of accounts', 'إدارة شجرة الحسابات وتصنيفاتها'),
  ('accounting.cost_centers.read', 'accounting', 'View cost centers', 'عرض مراكز التكلفة'),
  ('accounting.cost_centers.manage', 'accounting', 'Create and manage cost centers', 'إدارة مراكز التكلفة'),
  ('accounting.fiscal.read', 'accounting', 'View fiscal years and periods', 'عرض السنوات والفترات المالية'),
  ('accounting.fiscal.manage', 'accounting', 'Create fiscal years and close/lock periods', 'إنشاء السنوات المالية وإغلاق الفترات'),
  ('accounting.fiscal.reopen', 'accounting', 'Reopen closed fiscal periods with audit trail', 'إعادة فتح الفترات المالية المغلقة'),
  ('accounting.journals.read', 'accounting', 'View journal entries and lines', 'عرض قيود اليومية'),
  ('accounting.journals.create', 'accounting', 'Create and edit draft journal entries', 'إنشاء وتعديل مسودات القيود اليومية'),
  ('accounting.journals.approve', 'accounting', 'Approve draft journal entries', 'اعتماد القيود اليومية'),
  ('accounting.journals.post', 'accounting', 'Post balanced journal entries', 'ترحيل القيود اليومية'),
  ('accounting.journals.reverse', 'accounting', 'Reverse posted journal entries', 'عكس القيود اليومية المرحّلة'),
  ('accounting.reports.read', 'accounting', 'View GL, Trial Balance, and cost center reports', 'الاطلاع على الأستاذ العام وميزان المراجعة وتحليل مراكز التكلفة')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Update provision_tenant_defaults() so Future Tenants Receive All Phase 3 Permissions
-- ----------------------------------------------------------------------------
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
begin
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values
    (p_tenant_id, 'tenant_admin', 'Tenant Administrator', 'مدير الشركة', 'صلاحية كاملة لإدارة إعدادات الشركة والفروع والمستخدمين والأدوار داخل نطاق الشركة فقط.', true),
    (p_tenant_id, 'chief_accountant', 'Chief Accountant', 'رئيس الحسابات', 'إشراف مالي ومحاسبي كامل على شجرة الحسابات والفترات واعتماد وترحيل وعكس القيود.', true),
    (p_tenant_id, 'branch_accountant', 'Branch Accountant', 'محاسب فرع', 'إعداد مسودات القيود والاطلاع على تقارير الفروع المخصصة له.', true),
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ عمليات المبيعات ومتابعة العملاء ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'auditor', 'Internal Auditor', 'مراجع داخلي', 'صلاحية قراءة ومراجعة القيود والتقارير المالية وسجل التدقيق.', true)
  on conflict (tenant_id, code) do nothing;

  select id into v_admin_role_id from public.roles where tenant_id = p_tenant_id and code = 'tenant_admin';
  select id into v_chief_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'chief_accountant';
  select id into v_branch_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'branch_accountant';
  select id into v_sales_role_id from public.roles where tenant_id = p_tenant_id and code = 'sales_member';
  select id into v_auditor_role_id from public.roles where tenant_id = p_tenant_id and code = 'auditor';

  -- tenant_admin: all permissions
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_admin_role_id, p.key from public.permissions p
  on conflict (role_id, permission_key) do nothing;

  -- chief_accountant: full accounting + governance read
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_chief_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'accounting.access', 'treasury.access', 'reports.access',
    'accounting.coa.read', 'accounting.coa.manage',
    'accounting.cost_centers.read', 'accounting.cost_centers.manage',
    'accounting.fiscal.read', 'accounting.fiscal.manage', 'accounting.fiscal.reopen',
    'accounting.journals.read', 'accounting.journals.create',
    'accounting.journals.approve', 'accounting.journals.post', 'accounting.journals.reverse',
    'accounting.reports.read'
  )
  on conflict (role_id, permission_key) do nothing;

  -- branch_accountant: read COA/fiscal/cost centers + create draft journals + view reports
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access',
    'accounting.coa.read', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read'
  )
  on conflict (role_id, permission_key) do nothing;

  -- sales_member
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in ('tenant.read', 'branches.read', 'sales.access', 'inventory.access')
  on conflict (role_id, permission_key) do nothing;

  -- auditor: read-only across accounting, reports, and audit logs
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'accounting.coa.read', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read'
  )
  on conflict (role_id, permission_key) do nothing;
end;
$$;

revoke all on function public.provision_tenant_defaults(uuid) from public;
revoke all on function public.provision_tenant_defaults(uuid) from anon;
revoke all on function public.provision_tenant_defaults(uuid) from authenticated;
grant execute on function public.provision_tenant_defaults(uuid) to service_role;

-- Backfill new accounting permissions onto all existing tenants' system roles
do $$
declare
  v_tenant record;
begin
  for v_tenant in select id from public.tenants loop
    perform public.provision_tenant_defaults(v_tenant.id);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Enable & Force Row Level Security on ALL Accounting Tables
-- ----------------------------------------------------------------------------
alter table public.account_types enable row level security;
alter table public.account_types force row level security;

alter table public.account_categories enable row level security;
alter table public.account_categories force row level security;

alter table public.accounts enable row level security;
alter table public.accounts force row level security;

alter table public.cost_centers enable row level security;
alter table public.cost_centers force row level security;

alter table public.fiscal_years enable row level security;
alter table public.fiscal_years force row level security;

alter table public.fiscal_periods enable row level security;
alter table public.fiscal_periods force row level security;

alter table public.journal_entry_sequences enable row level security;
alter table public.journal_entry_sequences force row level security;

alter table public.journal_entries enable row level security;
alter table public.journal_entries force row level security;

alter table public.journal_entry_lines enable row level security;
alter table public.journal_entry_lines force row level security;

-- ----------------------------------------------------------------------------
-- 4. Strict Tenant-Scoped & Role-Based RLS Policies
-- ----------------------------------------------------------------------------

-- account_types (global read-only catalog)
create policy "account_types_select_authenticated"
  on public.account_types for select to authenticated
  using (true);

-- account_categories
create policy "account_categories_select"
  on public.account_categories for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.coa.read')
    or public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  );

create policy "account_categories_manage"
  on public.account_categories for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  );

-- accounts
create policy "accounts_select"
  on public.accounts for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.coa.read')
    or public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "accounts_insert"
  on public.accounts for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  );

create policy "accounts_update"
  on public.accounts for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  );

create policy "accounts_delete"
  on public.accounts for delete to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.coa.manage')
    or public.is_platform_admin()
  );

-- cost_centers
create policy "cost_centers_select"
  on public.cost_centers for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.cost_centers.read')
    or public.has_tenant_permission(tenant_id, 'accounting.cost_centers.manage')
    or public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "cost_centers_manage"
  on public.cost_centers for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.cost_centers.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.cost_centers.manage')
    or public.is_platform_admin()
  );

-- fiscal_years
create policy "fiscal_years_select"
  on public.fiscal_years for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fiscal.read')
    or public.has_tenant_permission(tenant_id, 'accounting.fiscal.manage')
    or public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.is_platform_admin()
  );

create policy "fiscal_years_manage"
  on public.fiscal_years for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fiscal.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.fiscal.manage')
    or public.is_platform_admin()
  );

-- fiscal_periods (reads permitted for authorized roles; status mutations go through controlled RPCs)
create policy "fiscal_periods_select"
  on public.fiscal_periods for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.fiscal.read')
    or public.has_tenant_permission(tenant_id, 'accounting.fiscal.manage')
    or public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.is_platform_admin()
  );

create policy "fiscal_periods_insert"
  on public.fiscal_periods for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.fiscal.manage')
    or public.is_platform_admin()
  );

-- journal_entry_sequences (managed strictly by internal posting engine RPCs)
create policy "journal_sequences_select"
  on public.journal_entry_sequences for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.is_platform_admin()
  );

-- journal_entries (direct client writes restricted strictly to draft entries)
create policy "journal_entries_select"
  on public.journal_entries for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "journal_entries_insert_draft"
  on public.journal_entries for insert to authenticated
  with check (
    status = 'draft'
    and created_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'accounting.journals.create')
  );

create policy "journal_entries_update_draft"
  on public.journal_entries for update to authenticated
  using (
    status = 'draft'
    and public.has_tenant_permission(tenant_id, 'accounting.journals.create')
  )
  with check (
    status = 'draft'
    and public.has_tenant_permission(tenant_id, 'accounting.journals.create')
  );

create policy "journal_entries_delete_draft"
  on public.journal_entries for delete to authenticated
  using (
    status = 'draft'
    and public.has_tenant_permission(tenant_id, 'accounting.journals.create')
  );

-- journal_entry_lines (direct client writes restricted to draft parent journals)
create policy "journal_entry_lines_select"
  on public.journal_entry_lines for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.journals.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "journal_entry_lines_insert_draft"
  on public.journal_entry_lines for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.journals.create')
    and (
      branch_id is null
      or public.can_access_branch(tenant_id, branch_id)
    )
    and exists (
      select 1
      from public.journal_entries je
      where je.id = journal_entry_id
        and je.tenant_id = journal_entry_lines.tenant_id
        and je.status = 'draft'
    )
  );

create policy "journal_entry_lines_update_draft"
  on public.journal_entry_lines for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.journals.create')
    and exists (
      select 1
      from public.journal_entries je
      where je.id = journal_entry_id
        and je.tenant_id = journal_entry_lines.tenant_id
        and je.status = 'draft'
    )
  )
  with check (
    public.has_tenant_permission(tenant_id, 'accounting.journals.create')
    and (
      branch_id is null
      or public.can_access_branch(tenant_id, branch_id)
    )
    and exists (
      select 1
      from public.journal_entries je
      where je.id = journal_entry_id
        and je.tenant_id = journal_entry_lines.tenant_id
        and je.status = 'draft'
    )
  );

create policy "journal_entry_lines_delete_draft"
  on public.journal_entry_lines for delete to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'accounting.journals.create')
    and exists (
      select 1
      from public.journal_entries je
      where je.id = journal_entry_id
        and je.tenant_id = journal_entry_lines.tenant_id
        and je.status = 'draft'
    )
  );
