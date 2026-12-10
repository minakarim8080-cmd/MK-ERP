-- ============================================================================
-- MK ERP — Phase 6: Sales, Purchases & Taxes
-- Migration 0017: Permissions & Strict Multi-Tenant RLS Policies
-- ============================================================================

insert into public.permissions (key, module, description, description_ar)
values
  ('taxes.manage', 'accounting', 'Configure tenant tax rates (VAT / WHT)', 'إدارة معدلات الضرائب القابلة للتهيئة'),
  ('sales.read', 'sales', 'View sales invoices and analytics', 'عرض فواتير وتقارير المبيعات'),
  ('sales.create', 'sales', 'Create and edit draft sales invoices', 'إنشاء مسودات فواتير المبيعات'),
  ('sales.post', 'sales', 'Post sales invoices to inventory, AR, and GL', 'ترحيل فواتير المبيعات للمخزون والأستاذ العام'),
  ('sales.reverse', 'sales', 'Reverse posted sales invoices (Credit Notes)', 'عكس فواتير المبيعات وإشعارات الدائن'),
  ('purchases.read', 'purchases', 'View purchase invoices and analytics', 'عرض فواتير وتقارير المشتريات'),
  ('purchases.create', 'purchases', 'Create and edit draft purchase invoices', 'إنشاء مسودات فواتير المشتريات'),
  ('purchases.post', 'purchases', 'Post purchase invoices to inventory, AP, and GL', 'ترحيل فواتير المشتريات للمخزون والأستاذ العام'),
  ('purchases.reverse', 'purchases', 'Reverse posted purchase invoices (Debit Notes)', 'عكس فواتير المشتريات وإشعارات المدين')
on conflict (key) do nothing;

-- Update provision_tenant_defaults() so newly provisioned future tenants receive
-- all Phase 1–7 permissions automatically, and backfill existing tenants.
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
    (p_tenant_id, 'chief_accountant', 'Chief Accountant', 'رئيس الحسابات', 'إشراف مالي ومحاسبي كامل على المحاسبة والخزائن والعملاء والموردين والمخزون والفواتير.', true),
    (p_tenant_id, 'branch_accountant', 'Branch Accountant', 'محاسب فرع', 'إعداد مسودات القيود والسندات ومتابعة العملاء والموردين والمخزون ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ عمليات المبيعات وإدارة العملاء ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'auditor', 'Internal Auditor', 'مراجع داخلي', 'صلاحية قراءة ومراجعة القيود والسندات والفواتير والمخزون والتقارير وسجل التدقيق.', true)
  on conflict (tenant_id, code) do nothing;

  select id into v_admin_role_id from public.roles where tenant_id = p_tenant_id and code = 'tenant_admin';
  select id into v_chief_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'chief_accountant';
  select id into v_branch_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'branch_accountant';
  select id into v_sales_role_id from public.roles where tenant_id = p_tenant_id and code = 'sales_member';
  select id into v_auditor_role_id from public.roles where tenant_id = p_tenant_id and code = 'auditor';

  -- tenant_admin gets all tenant permissions
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_admin_role_id, p.key from public.permissions p
  on conflict (role_id, permission_key) do nothing;

  -- chief_accountant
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
    'customers.read', 'customers.manage', 'suppliers.read', 'suppliers.manage', 'parties.opening_balance',
    'inventory.read', 'inventory.items.manage', 'inventory.warehouses.manage', 'inventory.movements.post',
    'taxes.manage',
    'sales.read', 'sales.create', 'sales.post', 'sales.reverse',
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse'
  )
  on conflict (role_id, permission_key) do nothing;

  -- branch_accountant
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access',
    'accounting.coa.read', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read'
  )
  on conflict (role_id, permission_key) do nothing;

  -- sales_member
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage',
    'inventory.read', 'sales.read', 'sales.create'
  )
  on conflict (role_id, permission_key) do nothing;

  -- auditor
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'accounting.coa.read', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read'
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

alter table public.tax_rates enable row level security;
alter table public.tax_rates force row level security;

alter table public.sales_invoices enable row level security;
alter table public.sales_invoices force row level security;

alter table public.sales_invoice_lines enable row level security;
alter table public.sales_invoice_lines force row level security;

alter table public.purchase_invoices enable row level security;
alter table public.purchase_invoices force row level security;

alter table public.purchase_invoice_lines enable row level security;
alter table public.purchase_invoice_lines force row level security;

-- tax_rates
create policy "tax_rates_select"
  on public.tax_rates for select to authenticated
  using (public.is_tenant_member(tenant_id) or public.is_platform_admin());

create policy "tax_rates_manage"
  on public.tax_rates for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'taxes.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'taxes.manage') or public.is_platform_admin());

-- sales_invoices
create policy "sales_invoices_select"
  on public.sales_invoices for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'sales.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "sales_invoices_insert_draft"
  on public.sales_invoices for insert to authenticated
  with check (
    status = 'draft'
    and created_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'sales.create')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

create policy "sales_invoices_update_draft"
  on public.sales_invoices for update to authenticated
  using (status = 'draft' and public.has_tenant_permission(tenant_id, 'sales.create'))
  with check (status = 'draft' and public.has_tenant_permission(tenant_id, 'sales.create'));

create policy "sales_invoices_delete_draft"
  on public.sales_invoices for delete to authenticated
  using (status = 'draft' and public.has_tenant_permission(tenant_id, 'sales.create'));

-- sales_invoice_lines
create policy "sales_lines_select"
  on public.sales_invoice_lines for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'sales.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "sales_lines_manage_draft"
  on public.sales_invoice_lines for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'sales.create')
    and exists (
      select 1 from public.sales_invoices si
      where si.id = sales_invoice_id and si.tenant_id = sales_invoice_lines.tenant_id and si.status = 'draft'
    )
  )
  with check (
    public.has_tenant_permission(tenant_id, 'sales.create')
    and exists (
      select 1 from public.sales_invoices si
      where si.id = sales_invoice_id and si.tenant_id = sales_invoice_lines.tenant_id and si.status = 'draft'
    )
  );

-- purchase_invoices
create policy "purchase_invoices_select"
  on public.purchase_invoices for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'purchases.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "purchase_invoices_insert_draft"
  on public.purchase_invoices for insert to authenticated
  with check (
    status = 'draft'
    and created_by = (select auth.uid())
    and public.has_tenant_permission(tenant_id, 'purchases.create')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

create policy "purchase_invoices_update_draft"
  on public.purchase_invoices for update to authenticated
  using (status = 'draft' and public.has_tenant_permission(tenant_id, 'purchases.create'))
  with check (status = 'draft' and public.has_tenant_permission(tenant_id, 'purchases.create'));

create policy "purchase_invoices_delete_draft"
  on public.purchase_invoices for delete to authenticated
  using (status = 'draft' and public.has_tenant_permission(tenant_id, 'purchases.create'));

-- purchase_invoice_lines
create policy "purchase_lines_select"
  on public.purchase_invoice_lines for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'purchases.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "purchase_lines_manage_draft"
  on public.purchase_invoice_lines for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'purchases.create')
    and exists (
      select 1 from public.purchase_invoices pi
      where pi.id = purchase_invoice_id and pi.tenant_id = purchase_invoice_lines.tenant_id and pi.status = 'draft'
    )
  )
  with check (
    public.has_tenant_permission(tenant_id, 'purchases.create')
    and exists (
      select 1 from public.purchase_invoices pi
      where pi.id = purchase_invoice_id and pi.tenant_id = purchase_invoice_lines.tenant_id and pi.status = 'draft'
    )
  );
