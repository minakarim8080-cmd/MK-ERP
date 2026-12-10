-- ============================================================================
-- MK ERP — Phase 4: Treasury & Banking
-- Migration 0008: Treasury Permissions & Strict Multi-Tenant RLS Policies
-- ============================================================================

-- 1. Seed Granular Treasury Permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('treasury.read', 'treasury', 'View cashboxes, bank accounts, and cash position', 'عرض الخزائن والبنوك والموقف النقدي'),
  ('treasury.accounts.manage', 'treasury', 'Create and manage cashboxes and bank accounts', 'إدارة الخزائن والحسابات البنكية'),
  ('treasury.vouchers.read', 'treasury', 'View receipt, payment, and transfer vouchers', 'عرض سندات القبض والصرف والتحويلات'),
  ('treasury.vouchers.create', 'treasury', 'Create and edit draft treasury vouchers', 'إنشاء مسودات سندات القبض والصرف والتحويل'),
  ('treasury.vouchers.approve', 'treasury', 'Approve draft treasury vouchers', 'اعتماد السندات المالية'),
  ('treasury.vouchers.post', 'treasury', 'Post treasury vouchers to accounting ledger', 'ترحيل السندات المالية وربطها بالأستاذ العام'),
  ('treasury.vouchers.reverse', 'treasury', 'Reverse posted treasury vouchers', 'عكس السندات المالية المرحّلة'),
  ('treasury.reconcile', 'treasury', 'Record cash counts and bank reconciliations', 'تسجيل جرد الخزائن والتسويات البنكية')
on conflict (key) do nothing;

-- 2. Update provision_tenant_defaults() with Treasury Permissions & Backfill Existing Tenants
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
    (p_tenant_id, 'chief_accountant', 'Chief Accountant', 'رئيس الحسابات', 'إشراف مالي ومحاسبي كامل على المحاسبة والخزائن والبنوك والاعتماد والترحيل.', true),
    (p_tenant_id, 'branch_accountant', 'Branch Accountant', 'محاسب فرع', 'إعداد مسودات القيود والسندات وجرد الخزينة ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ عمليات المبيعات ومتابعة العملاء ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'auditor', 'Internal Auditor', 'مراجع داخلي', 'صلاحية قراءة ومراجعة القيود والسندات والتقارير المالية وسجل التدقيق.', true)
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

  -- chief_accountant: full accounting + full treasury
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
    'accounting.reports.read',
    'treasury.read', 'treasury.accounts.manage',
    'treasury.vouchers.read', 'treasury.vouchers.create',
    'treasury.vouchers.approve', 'treasury.vouchers.post', 'treasury.vouchers.reverse',
    'treasury.reconcile'
  )
  on conflict (role_id, permission_key) do nothing;

  -- branch_accountant: read + create draft vouchers + cash counts
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access',
    'accounting.coa.read', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile'
  )
  on conflict (role_id, permission_key) do nothing;

  -- sales_member
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in ('tenant.read', 'branches.read', 'sales.access', 'inventory.access')
  on conflict (role_id, permission_key) do nothing;

  -- auditor: read-only across accounting, treasury, reports, and audit logs
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'accounting.coa.read', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read'
  )
  on conflict (role_id, permission_key) do nothing;
end;
$$;

revoke all on function public.provision_tenant_defaults(uuid) from public, anon, authenticated;
grant execute on function public.provision_tenant_defaults(uuid) to service_role;

do $$
declare
  v_tenant record;
begin
  for v_tenant in select id from public.tenants loop
    perform public.provision_tenant_defaults(v_tenant.id);
  end loop;
end;
$$;

-- 3. Enable & Force RLS on All Treasury Tables
alter table public.treasury_accounts enable row level security;
alter table public.treasury_accounts force row level security;

alter table public.treasury_vouchers enable row level security;
alter table public.treasury_vouchers force row level security;

alter table public.treasury_cash_counts enable row level security;
alter table public.treasury_cash_counts force row level security;

alter table public.bank_reconciliations enable row level security;
alter table public.bank_reconciliations force row level security;

-- 4. Strict Tenant & Branch-Aware RLS Policies

-- treasury_accounts
create policy "treasury_accounts_select"
  on public.treasury_accounts for select to authenticated
  using (
    (
      public.has_tenant_permission(tenant_id, 'treasury.read')
      or public.has_tenant_permission(tenant_id, 'treasury.vouchers.read')
      or public.has_tenant_permission(tenant_id, 'treasury.accounts.manage')
    )
    and (
      branch_id is null
      or public.can_access_branch(tenant_id, branch_id)
      or public.has_tenant_permission(tenant_id, 'treasury.accounts.manage')
    )
    or public.is_platform_admin()
  );

create policy "treasury_accounts_manage"
  on public.treasury_accounts for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'treasury.accounts.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'treasury.accounts.manage')
    or public.is_platform_admin()
  );

-- treasury_vouchers
create policy "treasury_vouchers_select"
  on public.treasury_vouchers for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'treasury.vouchers.read')
    or public.has_tenant_permission(tenant_id, 'treasury.read')
    or public.is_platform_admin()
  );

create policy "treasury_vouchers_insert_draft"
  on public.treasury_vouchers for insert to authenticated
  with check (
    status = 'draft'
    and created_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'treasury.vouchers.create')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

create policy "treasury_vouchers_update_draft"
  on public.treasury_vouchers for update to authenticated
  using (
    status = 'draft'
    and public.has_tenant_permission(tenant_id, 'treasury.vouchers.create')
  )
  with check (
    status = 'draft'
    and public.has_tenant_permission(tenant_id, 'treasury.vouchers.create')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

create policy "treasury_vouchers_delete_draft"
  on public.treasury_vouchers for delete to authenticated
  using (
    status = 'draft'
    and public.has_tenant_permission(tenant_id, 'treasury.vouchers.create')
  );

-- treasury_cash_counts
create policy "treasury_cash_counts_select"
  on public.treasury_cash_counts for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'treasury.read')
    or public.is_platform_admin()
  );

create policy "treasury_cash_counts_insert"
  on public.treasury_cash_counts for insert to authenticated
  with check (
    counted_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'treasury.reconcile')
  );

-- bank_reconciliations
create policy "bank_reconciliations_select"
  on public.bank_reconciliations for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'treasury.read')
    or public.is_platform_admin()
  );

create policy "bank_reconciliations_insert"
  on public.bank_reconciliations for insert to authenticated
  with check (
    reconciled_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'treasury.reconcile')
  );
