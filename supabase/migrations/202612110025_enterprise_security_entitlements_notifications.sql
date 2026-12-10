-- =============================================================================
-- MK ERP — Milestone 1: Security Hardening, Module Entitlements, Live
-- Notifications & Global Tenant Record Search
-- =============================================================================

-- 1. Security Hardening: Revoke anon/public/authenticated access from rls_auto_enable()
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

-- 2. Add modules.manage permission (preserved alongside all existing 70 permissions)
insert into public.permissions (key, module, description, description_ar)
values (
  'modules.manage',
  'admin',
  'Enable or configure tenant ERP modules',
  'تفعيل وتخصيص وحدات النظام للشركة'
)
on conflict (key) do update
  set description = excluded.description,
      description_ar = excluded.description_ar;

-- Grant modules.manage to existing tenant_admin roles idempotently
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, 'modules.manage'
from public.roles r
where r.code = 'tenant_admin'
on conflict (role_id, permission_key) do nothing;

-- 3. Tenant Module Entitlements Table
create table if not exists public.tenant_module_entitlements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  module_key text not null check (
    module_key in (
      'overview',
      'accounting',
      'treasury',
      'crm',
      'sales',
      'purchases',
      'inventory',
      'pos',
      'expenses',
      'hr',
      'payroll',
      'marketing',
      'projects',
      'manufacturing',
      'assets',
      'support',
      'reports',
      'approvals',
      'ai_center',
      'automations'
    )
  ),
  is_enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, module_key)
);

create index if not exists idx_tenant_module_entitlements_tenant
  on public.tenant_module_entitlements (tenant_id, module_key);

drop trigger if exists set_tenant_module_entitlements_updated_at on public.tenant_module_entitlements;
create trigger set_tenant_module_entitlements_updated_at
  before update on public.tenant_module_entitlements
  for each row execute function public.set_updated_at();

alter table public.tenant_module_entitlements enable row level security;
alter table public.tenant_module_entitlements force row level security;

drop policy if exists "tenant_module_entitlements_select" on public.tenant_module_entitlements;
create policy "tenant_module_entitlements_select"
  on public.tenant_module_entitlements
  for select
  to authenticated
  using (public.is_tenant_member(tenant_id) or public.is_platform_admin());

drop policy if exists "tenant_module_entitlements_write" on public.tenant_module_entitlements;
create policy "tenant_module_entitlements_write"
  on public.tenant_module_entitlements
  for all
  to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'modules.manage')
    or public.is_platform_admin()
  )
  with check (
    public.has_tenant_permission(tenant_id, 'modules.manage')
    or public.is_platform_admin()
  );

-- 4. Notifications Table
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  recipient_user_id uuid references auth.users(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  category text not null default 'system' check (
    category in ('system', 'accounting', 'treasury', 'crm', 'sales', 'purchases', 'inventory', 'approvals', 'ai')
  ),
  severity text not null default 'info' check (
    severity in ('info', 'success', 'warning', 'critical')
  ),
  title_ar text not null,
  title_en text not null,
  body_ar text,
  body_en text,
  action_href text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_tenant_unread
  on public.notifications (tenant_id, is_read, created_at desc);

create index if not exists idx_notifications_recipient
  on public.notifications (recipient_user_id, is_read, created_at desc);

alter table public.notifications enable row level security;
alter table public.notifications force row level security;

drop policy if exists "notifications_select" on public.notifications;
create policy "notifications_select"
  on public.notifications
  for select
  to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (recipient_user_id is null or recipient_user_id = auth.uid())
  );

drop policy if exists "notifications_insert" on public.notifications;
create policy "notifications_insert"
  on public.notifications
  for insert
  to authenticated
  with check (
    public.is_tenant_member(tenant_id)
    or public.is_platform_admin()
  );

drop policy if exists "notifications_update" on public.notifications;
create policy "notifications_update"
  on public.notifications
  for update
  to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (recipient_user_id is null or recipient_user_id = auth.uid())
  )
  with check (
    public.is_tenant_member(tenant_id)
    and (recipient_user_id is null or recipient_user_id = auth.uid())
  );

-- 5. Provision Default Module Entitlements per Tenant (Idempotent)
create or replace function public.provision_tenant_module_entitlements(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
  values
    (p_tenant_id, 'overview', true),
    (p_tenant_id, 'accounting', true),
    (p_tenant_id, 'treasury', true),
    (p_tenant_id, 'crm', true),
    (p_tenant_id, 'sales', true),
    (p_tenant_id, 'purchases', true),
    (p_tenant_id, 'inventory', true),
    (p_tenant_id, 'pos', true),
    (p_tenant_id, 'expenses', true),
    (p_tenant_id, 'hr', true),
    (p_tenant_id, 'reports', true),
    (p_tenant_id, 'approvals', true),
    (p_tenant_id, 'ai_center', true),
    -- Optional / Roadmap Modules (disabled until tenant or roadmap enables them)
    (p_tenant_id, 'payroll', false),
    (p_tenant_id, 'marketing', false),
    (p_tenant_id, 'projects', false),
    (p_tenant_id, 'manufacturing', false),
    (p_tenant_id, 'assets', false),
    (p_tenant_id, 'support', false),
    (p_tenant_id, 'automations', false)
  on conflict (tenant_id, module_key) do nothing;
end;
$$;

-- Backfill all existing tenants idempotently
do $$
declare
  v_t record;
begin
  for v_t in select id from public.tenants loop
    perform public.provision_tenant_module_entitlements(v_t.id);
  end loop;
end;
$$;

-- 6. RPC: Toggle Tenant Module Entitlement (Authorized & Audited)
create or replace function public.toggle_tenant_module_entitlement(
  p_tenant_id uuid,
  p_module_key text,
  p_is_enabled boolean
)
returns public.tenant_module_entitlements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.tenant_module_entitlements%rowtype;
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'modules.manage')
    or public.is_platform_admin()
  ) then
    raise exception 'Permission denied: modules.manage required.'
      using errcode = '42501';
  end if;

  if p_module_key in ('overview', 'accounting') and p_is_enabled = false then
    raise exception 'Core module (%) cannot be disabled.', p_module_key
      using errcode = 'P0001';
  end if;

  insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled, updated_by)
  values (p_tenant_id, p_module_key, coalesce(p_is_enabled, true), v_actor)
  on conflict (tenant_id, module_key)
  do update set
    is_enabled = excluded.is_enabled,
    updated_by = v_actor,
    updated_at = now()
  returning * into v_row;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id,
    v_actor,
    case when public.is_platform_admin() then 'platform' else 'tenant' end,
    'tenant.module_entitlement_updated',
    'tenant_module_entitlement',
    v_row.id,
    jsonb_build_object('module_key', p_module_key, 'is_enabled', v_row.is_enabled)
  );

  return v_row;
end;
$$;

-- 7. RPCs: Notifications Read Management
create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant_id uuid;
  v_recipient uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select n.tenant_id, n.recipient_user_id
    into v_tenant_id, v_recipient
  from public.notifications n
  where n.id = p_notification_id;

  if not found then
    return;
  end if;

  if not public.is_tenant_member(v_tenant_id)
     or (v_recipient is not null and v_recipient <> v_actor) then
    raise exception 'Unauthorized notification access.' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where id = p_notification_id;
end;
$$;

create or replace function public.mark_all_notifications_read(p_tenant_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer := 0;
begin
  if v_actor is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true,
      read_at = now()
  where tenant_id = p_tenant_id
    and is_read = false
    and (recipient_user_id is null or recipient_user_id = v_actor);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 8. RPC: Tenant-Scoped Global Record Search (Ctrl+K Command Palette)
create or replace function public.global_search_records(
  p_tenant_id uuid,
  p_query text,
  p_limit integer default 12
)
returns table (
  entity_type text,
  entity_id uuid,
  code text,
  title text,
  subtitle text,
  href text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q text := trim(coalesce(p_query, ''));
  v_pattern text;
  v_lim integer := greatest(1, least(coalesce(p_limit, 12), 30));
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  if char_length(v_q) < 2 then
    return;
  end if;

  v_pattern := '%' || replace(replace(v_q, '%', '\%'), '_', '\_') || '%';

  return query
  select * from (
    (
      select
        'account'::text as entity_type,
        a.id as entity_id,
        a.account_code as code,
        a.account_name_ar as title,
        coalesce(a.account_name_en, a.account_type_code) as subtitle,
        ('/accounting/general-ledger?accountId=' || a.id::text) as href
      from public.accounts a
      where a.tenant_id = p_tenant_id
        and (a.account_code ilike v_pattern or a.account_name_ar ilike v_pattern or a.account_name_en ilike v_pattern)
      order by a.account_code asc
      limit 4
    )
    union all
    (
      select
        'customer'::text,
        c.id,
        c.code,
        c.name_ar,
        coalesce(c.phone, c.email, c.name_en),
        '/parties/customers/' || c.id::text
      from public.customers c
      where c.tenant_id = p_tenant_id
        and (c.code ilike v_pattern or c.name_ar ilike v_pattern or c.name_en ilike v_pattern or coalesce(c.phone, '') ilike v_pattern)
      order by c.name_ar asc
      limit 4
    )
    union all
    (
      select
        'supplier'::text,
        s.id,
        s.code,
        s.name_ar,
        coalesce(s.phone, s.email, s.name_en),
        '/parties/suppliers/' || s.id::text
      from public.suppliers s
      where s.tenant_id = p_tenant_id
        and (s.code ilike v_pattern or s.name_ar ilike v_pattern or s.name_en ilike v_pattern or coalesce(s.phone, '') ilike v_pattern)
      order by s.name_ar asc
      limit 4
    )
    union all
    (
      select
        'item'::text,
        i.id,
        i.sku,
        i.name_ar,
        coalesce(i.barcode, i.name_en),
        '/inventory/items'::text
      from public.items i
      where i.tenant_id = p_tenant_id
        and (i.sku ilike v_pattern or coalesce(i.barcode, '') ilike v_pattern or i.name_ar ilike v_pattern or i.name_en ilike v_pattern)
      order by i.name_ar asc
      limit 4
    )
    union all
    (
      select
        'sales_invoice'::text,
        si.id,
        coalesce(si.invoice_number, left(si.id::text, 8)),
        coalesce(si.invoice_number, 'مسودة فاتورة مبيعات') || ' (' || si.status || ')',
        'تاريخ ' || si.invoice_date::text || ' • ' || si.grand_total::text,
        '/sales/' || si.id::text
      from public.sales_invoices si
      where si.tenant_id = p_tenant_id
        and (coalesce(si.invoice_number, '') ilike v_pattern or coalesce(si.reference_number, '') ilike v_pattern)
      order by si.invoice_date desc
      limit 3
    )
    union all
    (
      select
        'purchase_invoice'::text,
        pi.id,
        coalesce(pi.invoice_number, left(pi.id::text, 8)),
        coalesce(pi.invoice_number, 'مسودة فاتورة مشتريات') || ' (' || pi.status || ')',
        'تاريخ ' || pi.invoice_date::text || ' • ' || pi.grand_total::text,
        '/purchases/' || pi.id::text
      from public.purchase_invoices pi
      where pi.tenant_id = p_tenant_id
        and (coalesce(pi.invoice_number, '') ilike v_pattern or coalesce(pi.supplier_invoice_number, '') ilike v_pattern)
      order by pi.invoice_date desc
      limit 3
    )
  ) combined
  limit v_lim;
end;
$$;

-- 9. Security Hardening on New Functions
revoke all on function public.provision_tenant_module_entitlements(uuid) from public, anon;
grant execute on function public.provision_tenant_module_entitlements(uuid) to authenticated;

revoke all on function public.toggle_tenant_module_entitlement(uuid, text, boolean) from public, anon;
grant execute on function public.toggle_tenant_module_entitlement(uuid, text, boolean) to authenticated;

revoke all on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated;

revoke all on function public.mark_all_notifications_read(uuid) from public, anon;
grant execute on function public.mark_all_notifications_read(uuid) to authenticated;

revoke all on function public.global_search_records(uuid, text, integer) from public, anon;
grant execute on function public.global_search_records(uuid, text, integer) to authenticated;
