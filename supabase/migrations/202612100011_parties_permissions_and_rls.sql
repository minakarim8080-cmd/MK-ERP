-- ============================================================================
-- MK ERP — Phase 5: Customers & Suppliers
-- Migration 0011: Granular Parties Permissions & Strict Multi-Tenant RLS
-- ============================================================================

insert into public.permissions (key, module, description, description_ar)
values
  ('customers.read', 'parties', 'View customers, price lists, and statements', 'عرض العملاء وقوائم الأسعار وكشوف الحساب'),
  ('customers.manage', 'parties', 'Create and update customers and price lists', 'إدارة العملاء وقوائم الأسعار وحدود الائتمان'),
  ('suppliers.read', 'parties', 'View suppliers and payable statements', 'عرض الموردين وكشوف حساباتهم'),
  ('suppliers.manage', 'parties', 'Create and update suppliers', 'إدارة الموردين وشروط التوريد'),
  ('parties.opening_balance', 'parties', 'Post customer/supplier opening balances to GL', 'ترحيل الأرصدة الافتتاحية للعملاء والموردين')
on conflict (key) do nothing;

-- Update provision_tenant_defaults() with Phase 5 Permissions & Backfill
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
    (p_tenant_id, 'chief_accountant', 'Chief Accountant', 'رئيس الحسابات', 'إشراف مالي ومحاسبي كامل على المحاسبة والخزائن والعملاء والموردين.', true),
    (p_tenant_id, 'branch_accountant', 'Branch Accountant', 'محاسب فرع', 'إعداد مسودات القيود والسندات ومتابعة العملاء والموردين ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ عمليات المبيعات وإدارة العملاء ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'auditor', 'Internal Auditor', 'مراجع داخلي', 'صلاحية قراءة ومراجعة القيود والسندات وكشوف الحسابات والتقارير وسجل التدقيق.', true)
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
    'treasury.reconcile',
    'customers.read', 'customers.manage', 'suppliers.read', 'suppliers.manage', 'parties.opening_balance'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access',
    'accounting.coa.read', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'accounting.coa.read', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read'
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

-- Enable & Force RLS
alter table public.price_lists enable row level security;
alter table public.price_lists force row level security;

alter table public.customers enable row level security;
alter table public.customers force row level security;

alter table public.suppliers enable row level security;
alter table public.suppliers force row level security;

alter table public.party_ledger_entries enable row level security;
alter table public.party_ledger_entries force row level security;

-- price_lists
create policy "price_lists_select"
  on public.price_lists for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'customers.read')
    or public.has_tenant_permission(tenant_id, 'customers.manage')
    or public.is_platform_admin()
  );

create policy "price_lists_manage"
  on public.price_lists for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'customers.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'customers.manage')
    or public.is_platform_admin()
  );

-- customers
create policy "customers_select"
  on public.customers for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'customers.read')
    or public.has_tenant_permission(tenant_id, 'customers.manage')
    or public.has_tenant_permission(tenant_id, 'treasury.vouchers.read')
    or public.is_platform_admin()
  );

create policy "customers_manage"
  on public.customers for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'customers.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'customers.manage')
    or public.is_platform_admin()
  );

-- suppliers
create policy "suppliers_select"
  on public.suppliers for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'suppliers.read')
    or public.has_tenant_permission(tenant_id, 'suppliers.manage')
    or public.has_tenant_permission(tenant_id, 'treasury.vouchers.read')
    or public.is_platform_admin()
  );

create policy "suppliers_manage"
  on public.suppliers for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'suppliers.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'suppliers.manage')
    or public.is_platform_admin()
  );

-- party_ledger_entries (Read-Only for clients; inserts happen strictly inside atomic RPCs)
create policy "party_ledger_select"
  on public.party_ledger_entries for select to authenticated
  using (
    (party_type = 'customer' and public.has_tenant_permission(tenant_id, 'customers.read'))
    or (party_type = 'supplier' and public.has_tenant_permission(tenant_id, 'suppliers.read'))
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );
