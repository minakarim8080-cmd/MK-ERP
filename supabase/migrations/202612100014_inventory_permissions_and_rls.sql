-- ============================================================================
-- MK ERP — Phase 7: Inventory & Warehouses
-- Migration 0014: Inventory Permissions & Strict Multi-Tenant RLS Policies
-- ============================================================================

insert into public.permissions (key, module, description, description_ar)
values
  ('inventory.read', 'inventory', 'View items, warehouses, stock levels, and valuation', 'عرض الأصناف والمستودعات وأرصدة وتقييم المخزون'),
  ('inventory.items.manage', 'inventory', 'Create and manage items, categories, and UOMs', 'إدارة الأصناف والتصنيفات ووحدات القياس'),
  ('inventory.warehouses.manage', 'inventory', 'Create and manage warehouses', 'إدارة المستودعات وربطها بالفروع'),
  ('inventory.movements.post', 'inventory', 'Post stock receipts, issues, transfers, and adjustments', 'تنفيذ حركات الإضافة والصرف والتحويل والجرد')
on conflict (key) do nothing;

-- Backfill new inventory permissions onto tenant_admin, chief_accountant, branch_accountant, sales_member, auditor
do $$
declare
  v_role record;
begin
  for v_role in
    select id, tenant_id, code from public.roles where is_system = true
  loop
    if v_role.code in ('tenant_admin', 'chief_accountant') then
      insert into public.role_permissions (tenant_id, role_id, permission_key)
      select v_role.tenant_id, v_role.id, p.key
      from public.permissions p
      where p.key like 'inventory.%'
      on conflict (role_id, permission_key) do nothing;
    elsif v_role.code in ('branch_accountant', 'sales_member', 'auditor') then
      insert into public.role_permissions (tenant_id, role_id, permission_key)
      values (v_role.tenant_id, v_role.id, 'inventory.read')
      on conflict (role_id, permission_key) do nothing;
    end if;
  end loop;
end;
$$;

-- Enable & Force RLS
alter table public.item_categories enable row level security;
alter table public.item_categories force row level security;

alter table public.units_of_measure enable row level security;
alter table public.units_of_measure force row level security;

alter table public.items enable row level security;
alter table public.items force row level security;

alter table public.warehouses enable row level security;
alter table public.warehouses force row level security;

alter table public.inventory_balances enable row level security;
alter table public.inventory_balances force row level security;

alter table public.inventory_movements enable row level security;
alter table public.inventory_movements force row level security;

-- item_categories
create policy "item_categories_select"
  on public.item_categories for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

create policy "item_categories_manage"
  on public.item_categories for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.items.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'inventory.items.manage') or public.is_platform_admin());

-- units_of_measure
create policy "uom_select"
  on public.units_of_measure for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

create policy "uom_manage"
  on public.units_of_measure for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.items.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'inventory.items.manage') or public.is_platform_admin());

-- items
create policy "items_select"
  on public.items for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

create policy "items_manage"
  on public.items for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.items.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'inventory.items.manage') or public.is_platform_admin());

-- warehouses
create policy "warehouses_select"
  on public.warehouses for select to authenticated
  using (
    (
      public.has_tenant_permission(tenant_id, 'inventory.read')
      and (branch_id is null or public.can_access_branch(tenant_id, branch_id) or public.has_tenant_permission(tenant_id, 'inventory.warehouses.manage'))
    )
    or public.is_platform_admin()
  );

create policy "warehouses_manage"
  on public.warehouses for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.warehouses.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'inventory.warehouses.manage') or public.is_platform_admin());

-- inventory_balances & inventory_movements (Read-Only for clients; mutated ONLY via atomic RPCs)
create policy "inv_balances_select"
  on public.inventory_balances for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

create policy "inv_movements_select"
  on public.inventory_movements for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());
