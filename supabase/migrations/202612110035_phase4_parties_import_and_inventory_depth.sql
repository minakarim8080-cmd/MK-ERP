-- ============================================================================
-- MK ERP — Phase 4 (Step 1A): Party Governance, Previewed CSV Import,
-- Supported Costing (WAC + FIFO Layers), and Lot/Serial/Expiry Tracking
-- ============================================================================

-- 1. Phase 4 Permissions & Backfill
insert into public.permissions (key, module, description, description_ar)
values
  ('sales.orders.manage', 'sales', 'Manage sales quotations, orders, and deliveries', 'إدارة عروض الأسعار وأوامر البيع وأذون التسليم'),
  ('purchases.orders.manage', 'purchases', 'Manage purchase orders and goods receipts', 'إدارة أوامر الشراء وأذون الاستلام المخزني'),
  ('inventory.stocktake.approve', 'inventory', 'Approve and post physical stocktaking variances', 'اعتماد وترحيل فروق الجرد المخزني الفعلي'),
  ('expenses.claims.manage', 'expenses', 'Submit and manage employee expense claims', 'تقديم وإدارة مطالبات وعهد المصروفات'),
  ('reports.export', 'reports', 'Export financial and operational reports', 'تصدير التقارير المالية والتشغيلية')
on conflict (key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
join public.permissions p on (
  (r.code in ('tenant_admin', 'chief_accountant') and p.key in (
    'sales.orders.manage', 'purchases.orders.manage', 'inventory.stocktake.approve',
    'expenses.claims.manage', 'reports.export'
  ))
  or (r.code = 'sales_member' and p.key in ('sales.orders.manage'))
  or (r.code = 'branch_accountant' and p.key in ('expenses.claims.manage', 'reports.export'))
  or (r.code = 'auditor' and p.key in ('reports.export'))
)
on conflict (role_id, permission_key) do nothing;

insert into public.units_of_measure (tenant_id, code, name_ar, name_en, conversion_factor, is_active)
select t.id, u.code, u.name_ar, u.name_en, u.factor, true
from public.tenants t
cross join (
  values
    ('PCS', 'قطعة', 'Piece', 1.000000::numeric),
    ('DOZ', 'دستة (12)', 'Dozen', 12.000000::numeric),
    ('BOX', 'كرتونة (24)', 'Carton', 24.000000::numeric)
) as u(code, name_ar, name_en, factor)
on conflict on constraint uq_uom_tenant_code do nothing;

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
    'accounting.journals.read', 'accounting.journals.create',
    'accounting.journals.approve', 'accounting.journals.post', 'accounting.journals.reverse',
    'accounting.reports.read',
    'treasury.read', 'treasury.accounts.manage',
    'treasury.vouchers.read', 'treasury.vouchers.create',
    'treasury.vouchers.approve', 'treasury.vouchers.post', 'treasury.vouchers.reverse',
    'treasury.reconcile',
    'customers.read', 'customers.manage', 'suppliers.read', 'suppliers.manage', 'parties.opening_balance',
    'inventory.read', 'inventory.items.manage', 'inventory.warehouses.manage', 'inventory.movements.post', 'inventory.stocktake.approve',
    'taxes.manage', 'eta.manage', 'eta.submit',
    'sales.read', 'sales.create', 'sales.post', 'sales.reverse', 'sales.orders.manage',
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse', 'purchases.orders.manage',
    'pos.access', 'pos.terminals.manage', 'pos.shifts.manage', 'pos.checkout', 'pos.discount.override', 'pos.void',
    'expenses.read', 'expenses.create', 'expenses.approve', 'expenses.post', 'expenses.reverse', 'expenses.claims.manage',
    'hr.read', 'hr.manage',
    'crm.read', 'crm.manage', 'crm.convert',
    'ai.access', 'ai.financial_analyst', 'ai.documents.review'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read', 'eta.submit',
    'expenses.read', 'expenses.create', 'expenses.claims.manage',
    'pos.access', 'pos.shifts.manage', 'hr.read',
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
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'hr.read', 'pos.access',
    'crm.read', 'ai.access', 'ai.financial_analyst'
  )
  on conflict (role_id, permission_key) do nothing;

  select upper(coalesce(nullif(t.currency_code, ''), 'EGP'))
    into v_base_curr
  from public.tenants t
  where t.id = p_tenant_id;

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
  values (
    p_tenant_id, v_base_curr, v_base_name_ar, v_base_curr, v_base_curr, 2, true, true
  )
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

  perform public.provision_tenant_module_entitlements(p_tenant_id);
  perform public.provision_crm_defaults(p_tenant_id);
end;
$$;

revoke all on function public.provision_tenant_defaults(uuid) from public, anon, authenticated;
grant execute on function public.provision_tenant_defaults(uuid) to service_role;

-- 2. Customers & Suppliers Duplicate Detection & Communication Metadata
alter table public.customers
  add column if not exists preferred_channel text not null default 'email'
    check (preferred_channel in ('email', 'phone', 'whatsapp', 'none')),
  add column if not exists billing_email text;

alter table public.suppliers
  add column if not exists preferred_channel text not null default 'email'
    check (preferred_channel in ('email', 'phone', 'whatsapp', 'none')),
  add column if not exists billing_email text;

create or replace function public.guard_party_master_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trn text;
  v_phone_digits text;
  v_dup_found boolean := false;
  v_self_id uuid := coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);
begin
  v_trn := nullif(trim(coalesce(new.tax_registration_number, '')), '');
  if v_trn is not null then
    if coalesce(new.country_code, 'EG') = 'EG' then
      v_trn := regexp_replace(v_trn, '[\s\-]+', '', 'g');
      if v_trn !~ '^[0-9]{9}$' then
        raise exception 'Egyptian tax registration number (%) must contain exactly 9 digits.', v_trn
          using errcode = '22023';
      end if;
    end if;
    new.tax_registration_number := v_trn;
  else
    new.tax_registration_number := null;
  end if;

  v_phone_digits := regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g');

  if tg_table_name = 'customers' then
    if new.tax_registration_number is not null then
      select exists (
        select 1 from public.customers c
        where c.tenant_id = new.tenant_id
          and c.tax_registration_number = new.tax_registration_number
          and c.id <> v_self_id
      ) into v_dup_found;
      if v_dup_found then
        raise exception 'Duplicate customer tax registration number (%).', new.tax_registration_number
          using errcode = '23505';
      end if;
    end if;

    if length(v_phone_digits) >= 7 then
      select exists (
        select 1 from public.customers c
        where c.tenant_id = new.tenant_id
          and lower(trim(c.name_ar)) = lower(trim(new.name_ar))
          and regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') = v_phone_digits
          and c.id <> v_self_id
      ) into v_dup_found;
      if v_dup_found then
        raise exception 'Duplicate customer record with same name (%) and phone (%).', new.name_ar, new.phone
          using errcode = '23505';
      end if;
    end if;
  elsif tg_table_name = 'suppliers' then
    if new.tax_registration_number is not null then
      select exists (
        select 1 from public.suppliers s
        where s.tenant_id = new.tenant_id
          and s.tax_registration_number = new.tax_registration_number
          and s.id <> v_self_id
      ) into v_dup_found;
      if v_dup_found then
        raise exception 'Duplicate supplier tax registration number (%).', new.tax_registration_number
          using errcode = '23505';
      end if;
    end if;

    if length(v_phone_digits) >= 7 then
      select exists (
        select 1 from public.suppliers s
        where s.tenant_id = new.tenant_id
          and lower(trim(s.name_ar)) = lower(trim(new.name_ar))
          and regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g') = v_phone_digits
          and s.id <> v_self_id
      ) into v_dup_found;
      if v_dup_found then
        raise exception 'Duplicate supplier record with same name (%) and phone (%).', new.name_ar, new.phone
          using errcode = '23505';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_customers_integrity on public.customers;
create trigger trg_guard_customers_integrity
  before insert or update on public.customers
  for each row execute function public.guard_party_master_integrity();

drop trigger if exists trg_guard_suppliers_integrity on public.suppliers;
create trigger trg_guard_suppliers_integrity
  before insert or update on public.suppliers
  for each row execute function public.guard_party_master_integrity();

-- Previewed & Validated Party CSV Import RPC
create or replace function public.validate_and_import_parties_csv(
  p_tenant_id uuid,
  p_party_type text,
  p_rows jsonb,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_perm text;
  v_elem jsonb;
  v_idx integer := 0;
  v_code text;
  v_name_ar text;
  v_name_en text;
  v_phone text;
  v_phone_digits text;
  v_email text;
  v_trn text;
  v_country text;
  v_gov text;
  v_addr text;
  v_bldg text;
  v_eta_type text;
  v_terms integer;
  v_limit numeric(18, 4);
  v_open_bal numeric(18, 4);
  v_open_raw text;
  v_row_errors text[];
  v_errors jsonb := '[]'::jsonb;
  v_preview jsonb := '[]'::jsonb;
  v_seen_codes text[] := array[]::text[];
  v_seen_trns text[] := array[]::text[];
  v_seen_name_phones text[] := array[]::text[];
  v_valid_cnt integer := 0;
  v_error_cnt integer := 0;
  v_np_key text;
  v_default_gl uuid;
begin
  if p_party_type not in ('customer', 'supplier') then
    raise exception 'Invalid party type (%).', p_party_type using errcode = '22023';
  end if;

  v_perm := case when p_party_type = 'customer' then 'customers.manage' else 'suppliers.manage' end;
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, v_perm) then
    raise exception 'Unauthorized: % permission is required.', v_perm using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'CSV rows array cannot be empty.' using errcode = '22023';
  end if;

  if p_party_type = 'customer' then
    select receivable_gl_account_id into v_default_gl
    from public.customers where tenant_id = p_tenant_id and receivable_gl_account_id is not null limit 1;
    if v_default_gl is null then
      select id into v_default_gl from public.accounts
      where tenant_id = p_tenant_id and account_type_code = 'asset' and is_postable = true and is_active = true
      order by account_code asc limit 1;
    end if;
  else
    select payable_gl_account_id into v_default_gl
    from public.suppliers where tenant_id = p_tenant_id and payable_gl_account_id is not null limit 1;
    if v_default_gl is null then
      select id into v_default_gl from public.accounts
      where tenant_id = p_tenant_id and account_type_code = 'liability' and is_postable = true and is_active = true
      order by account_code asc limit 1;
    end if;
  end if;

  for v_elem in select value from jsonb_array_elements(p_rows) loop
    v_idx := v_idx + 1;
    v_row_errors := array[]::text[];

    v_code := upper(trim(coalesce(v_elem ->> 'code', '')));
    v_name_ar := trim(coalesce(v_elem ->> 'name_ar', ''));
    v_name_en := coalesce(nullif(trim(coalesce(v_elem ->> 'name_en', '')), ''), v_name_ar);
    v_phone := nullif(trim(coalesce(v_elem ->> 'phone', '')), '');
    v_phone_digits := regexp_replace(coalesce(v_phone, ''), '[^0-9]', '', 'g');
    v_email := nullif(trim(coalesce(v_elem ->> 'email', '')), '');
    v_country := upper(coalesce(nullif(trim(coalesce(v_elem ->> 'country_code', '')), ''), 'EG'));
    v_trn := nullif(regexp_replace(trim(coalesce(v_elem ->> 'tax_registration_number', '')), '[\s\-]+', '', 'g'), '');
    v_gov := nullif(trim(coalesce(v_elem ->> 'governorate', '')), '');
    v_addr := nullif(trim(coalesce(v_elem ->> 'address', '')), '');
    v_bldg := nullif(trim(coalesce(v_elem ->> 'building_number', '')), '');
    v_eta_type := upper(coalesce(nullif(trim(coalesce(v_elem ->> 'eta_party_type', '')), ''), 'B'));
    v_terms := greatest(0, coalesce(nullif(trim(coalesce(v_elem ->> 'payment_terms_days', '')), '')::integer, 30));
    v_limit := greatest(0, coalesce(nullif(trim(coalesce(v_elem ->> 'credit_limit', '')), '')::numeric, 0));

    v_open_raw := trim(coalesce(v_elem ->> 'opening_balance', '0'));
    if v_open_raw <> '' then
      begin
        v_open_bal := v_open_raw::numeric;
      exception when others then
        v_open_bal := 1;
      end;
      if v_open_bal <> 0 then
        v_row_errors := array_append(v_row_errors, 'لا يُسمح بإدخال رصيد افتتاحي في ملف CSV بدون مستند/قيد افتتاحي موثق.');
      end if;
    end if;

    if v_code = '' then
      v_row_errors := array_append(v_row_errors, 'كود السجل (code) مطلوب.');
    end if;
    if v_name_ar = '' then
      v_row_errors := array_append(v_row_errors, 'الاسم بالعربية (name_ar) مطلوب.');
    end if;
    if v_eta_type not in ('B', 'P', 'F') then
      v_row_errors := array_append(v_row_errors, 'نوع الطرف الضريبي يجب أن يكون B أو P أو F.');
    end if;

    if v_trn is not null and v_country = 'EG' and v_trn !~ '^[0-9]{9}$' then
      v_row_errors := array_append(v_row_errors, format('الرقم الضريبي (%s) يجب أن يتكون من 9 أرقام في مصر.', v_trn));
    end if;

    if v_code <> '' then
      if v_code = any(v_seen_codes) then
        v_row_errors := array_append(v_row_errors, format('الكود (%s) مكرر داخل ملف CSV.', v_code));
      else
        v_seen_codes := array_append(v_seen_codes, v_code);
        if (p_party_type = 'customer' and exists (select 1 from public.customers c where c.tenant_id = p_tenant_id and c.code = v_code))
           or (p_party_type = 'supplier' and exists (select 1 from public.suppliers s where s.tenant_id = p_tenant_id and s.code = v_code)) then
          v_row_errors := array_append(v_row_errors, format('الكود (%s) مسجل مسبقًا في الشركة.', v_code));
        end if;
      end if;
    end if;

    if v_trn is not null then
      if v_trn = any(v_seen_trns) then
        v_row_errors := array_append(v_row_errors, format('الرقم الضريبي (%s) مكرر داخل ملف CSV.', v_trn));
      else
        v_seen_trns := array_append(v_seen_trns, v_trn);
        if (p_party_type = 'customer' and exists (select 1 from public.customers c where c.tenant_id = p_tenant_id and c.tax_registration_number = v_trn))
           or (p_party_type = 'supplier' and exists (select 1 from public.suppliers s where s.tenant_id = p_tenant_id and s.tax_registration_number = v_trn)) then
          v_row_errors := array_append(v_row_errors, format('الرقم الضريبي (%s) مسجل مسبقًا لجهة أخرى.', v_trn));
        end if;
      end if;
    end if;

    if v_name_ar <> '' and length(v_phone_digits) >= 7 then
      v_np_key := lower(v_name_ar) || '|' || v_phone_digits;
      if v_np_key = any(v_seen_name_phones) then
        v_row_errors := array_append(v_row_errors, format('الاسم ورقم الهاتف (%s / %s) مكرران داخل الملف.', v_name_ar, v_phone));
      else
        v_seen_name_phones := array_append(v_seen_name_phones, v_np_key);
        if (p_party_type = 'customer' and exists (
              select 1 from public.customers c
              where c.tenant_id = p_tenant_id
                and lower(trim(c.name_ar)) = lower(v_name_ar)
                and regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') = v_phone_digits
            ))
           or (p_party_type = 'supplier' and exists (
              select 1 from public.suppliers s
              where s.tenant_id = p_tenant_id
                and lower(trim(s.name_ar)) = lower(v_name_ar)
                and regexp_replace(coalesce(s.phone, ''), '[^0-9]', '', 'g') = v_phone_digits
            )) then
          v_row_errors := array_append(v_row_errors, format('توجد جهة مسجلة مسبقًا بنفس الاسم (%s) ورقم الهاتف (%s).', v_name_ar, v_phone));
        end if;
      end if;
    end if;

    if coalesce(array_length(v_row_errors, 1), 0) > 0 then
      v_error_cnt := v_error_cnt + 1;
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row_number', v_idx,
        'code', v_code,
        'name_ar', v_name_ar,
        'messages', to_jsonb(v_row_errors)
      ));
    else
      v_valid_cnt := v_valid_cnt + 1;
      v_preview := v_preview || jsonb_build_array(jsonb_build_object(
        'row_number', v_idx,
        'code', v_code,
        'name_ar', v_name_ar,
        'name_en', v_name_en,
        'phone', v_phone,
        'email', v_email,
        'tax_registration_number', v_trn,
        'country_code', v_country,
        'governorate', v_gov,
        'address', v_addr,
        'building_number', v_bldg,
        'eta_party_type', v_eta_type,
        'payment_terms_days', v_terms,
        'credit_limit', v_limit
      ));
    end if;
  end loop;

  if not p_dry_run and v_error_cnt = 0 and v_valid_cnt > 0 then
    if p_party_type = 'customer' then
      insert into public.customers (
        tenant_id, receivable_gl_account_id, code, name_ar, name_en,
        phone, email, tax_registration_number, country_code, governorate,
        address, building_number, eta_party_type, payment_terms_days, credit_limit, is_active
      )
      select
        p_tenant_id, v_default_gl,
        x ->> 'code', x ->> 'name_ar', x ->> 'name_en',
        x ->> 'phone', x ->> 'email', x ->> 'tax_registration_number',
        x ->> 'country_code', x ->> 'governorate', x ->> 'address',
        x ->> 'building_number', x ->> 'eta_party_type',
        (x ->> 'payment_terms_days')::integer, (x ->> 'credit_limit')::numeric, true
      from jsonb_array_elements(v_preview) x;
    else
      insert into public.suppliers (
        tenant_id, payable_gl_account_id, code, name_ar, name_en,
        phone, email, tax_registration_number, country_code, governorate,
        address, building_number, eta_party_type, payment_terms_days, is_active
      )
      select
        p_tenant_id, v_default_gl,
        x ->> 'code', x ->> 'name_ar', x ->> 'name_en',
        x ->> 'phone', x ->> 'email', x ->> 'tax_registration_number',
        x ->> 'country_code', x ->> 'governorate', x ->> 'address',
        x ->> 'building_number', x ->> 'eta_party_type',
        (x ->> 'payment_terms_days')::integer, true
      from jsonb_array_elements(v_preview) x;
    end if;

    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
    )
    values (
      p_tenant_id, v_actor, 'tenant', p_party_type || 's.csv_imported', p_party_type,
      jsonb_build_object('imported_count', v_valid_cnt)
    );
  end if;

  return jsonb_build_object(
    'is_valid', v_error_cnt = 0 and v_valid_cnt > 0,
    'committed', (not p_dry_run) and v_error_cnt = 0 and v_valid_cnt > 0,
    'total_rows', v_idx,
    'valid_rows', v_valid_cnt,
    'error_rows', v_error_cnt,
    'errors', v_errors,
    'preview_rows', v_preview
  );
end;
$$;

revoke all on function public.validate_and_import_parties_csv(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.validate_and_import_parties_csv(uuid, text, jsonb, boolean) to authenticated, service_role;

-- 3. Inventory Depth: Supported Costing (WAC + FIFO), FIFO Layers & Lot/Serial/Expiry Tracking
update public.items
set valuation_method = 'weighted_average'
where valuation_method not in ('weighted_average', 'fifo');

alter table public.items
  drop constraint if exists items_valuation_method_check;
alter table public.items
  add constraint items_valuation_method_check
  check (valuation_method in ('weighted_average', 'fifo'));

alter table public.items
  add column if not exists tracking_mode text not null default 'none'
    check (tracking_mode in ('none', 'lot', 'serial')),
  add column if not exists has_expiry boolean not null default false;

create table if not exists public.inventory_cost_layers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null,
  item_id uuid not null,
  source_movement_id uuid references public.inventory_movements(id) on delete set null,
  layer_date date not null,
  qty_received numeric(18, 4) not null check (qty_received > 0),
  qty_remaining numeric(18, 4) not null check (qty_remaining >= 0 and qty_remaining <= qty_received),
  unit_cost numeric(18, 4) not null check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  constraint fk_inv_layers_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete cascade,
  constraint fk_inv_layers_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete cascade
);

create index if not exists idx_inv_cost_layers_fifo
  on public.inventory_cost_layers (tenant_id, warehouse_id, item_id, layer_date asc, created_at asc, id asc)
  where qty_remaining > 0;

alter table public.inventory_cost_layers enable row level security;
alter table public.inventory_cost_layers force row level security;

drop policy if exists inv_cost_layers_select on public.inventory_cost_layers;
create policy inv_cost_layers_select on public.inventory_cost_layers
  for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

revoke all on table public.inventory_cost_layers from public, anon;
grant select on table public.inventory_cost_layers to authenticated, service_role;

create or replace function public._apply_stock_movement(
  p_tenant_id uuid,
  p_warehouse_id uuid,
  p_item_id uuid,
  p_movement_date date,
  p_movement_type text,
  p_qty numeric,
  p_unit_cost numeric,
  p_source_module text,
  p_source_document_id uuid,
  p_journal_entry_id uuid,
  p_reference_number text,
  p_notes text,
  p_actor_id uuid
)
returns table (
  movement_id uuid,
  effective_unit_cost numeric,
  effective_total_cost numeric,
  balance_qty_after numeric,
  avg_cost_after numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wh record;
  v_item record;
  v_bal record;
  v_is_inbound boolean;
  v_old_qty numeric(18, 4) := 0;
  v_old_avg numeric(18, 4) := 0;
  v_old_val numeric(18, 4) := 0;
  v_eff_unit_cost numeric(18, 4);
  v_eff_total_cost numeric(18, 4);
  v_new_qty numeric(18, 4);
  v_new_val numeric(18, 4);
  v_new_avg numeric(18, 4);
  v_mov_id uuid;
  v_mov_num text;
  v_rem numeric(18, 4);
  v_take numeric(18, 4);
  v_fifo_cost numeric(18, 4) := 0;
  v_layer record;
begin
  if p_qty is null or p_qty <= 0 then
    raise exception 'Movement quantity must be greater than zero.' using errcode = '22023';
  end if;

  select * into v_wh
  from public.warehouses
  where id = p_warehouse_id and tenant_id = p_tenant_id;

  if v_wh is null or not v_wh.is_active then
    raise exception 'Warehouse not found or inactive.' using errcode = '22023';
  end if;

  select * into v_item
  from public.items
  where id = p_item_id and tenant_id = p_tenant_id;

  if v_item is null or not v_item.is_active then
    raise exception 'Item not found or inactive.' using errcode = '22023';
  end if;

  if v_item.item_type <> 'stocked' then
    raise exception 'Stock movements apply only to stocked inventory items (%).', v_item.sku
      using errcode = '22023';
  end if;

  insert into public.inventory_balances (tenant_id, warehouse_id, item_id, qty_on_hand, avg_unit_cost, total_value)
  values (p_tenant_id, p_warehouse_id, p_item_id, 0, 0, 0)
  on conflict (warehouse_id, item_id) do nothing;

  select * into v_bal
  from public.inventory_balances
  where warehouse_id = p_warehouse_id and item_id = p_item_id
  for update;

  v_old_qty := v_bal.qty_on_hand;
  v_old_avg := v_bal.avg_unit_cost;
  v_old_val := v_bal.total_value;

  v_is_inbound := p_movement_type in (
    'opening_stock', 'purchase_receipt', 'sales_return', 'transfer_in', 'adjustment_in'
  );

  if v_is_inbound then
    v_eff_unit_cost := coalesce(p_unit_cost, v_old_avg, v_item.default_purchase_cost, 0);
    if v_eff_unit_cost < 0 then
      raise exception 'Inbound unit cost cannot be negative.' using errcode = '22023';
    end if;

    v_eff_total_cost := round(p_qty * v_eff_unit_cost, 4);
    v_new_qty := v_old_qty + p_qty;
    v_new_val := round(v_old_val + v_eff_total_cost, 4);
    v_new_avg := case when v_new_qty > 0 then round(v_new_val / v_new_qty, 4) else v_eff_unit_cost end;
  else
    if not v_wh.allow_negative_stock and v_old_qty < p_qty then
      raise exception 'Insufficient stock for item (%) in warehouse (%). Available: %, Requested: %.',
        v_item.sku, v_wh.code, v_old_qty, p_qty
        using errcode = '22023';
    end if;

    if v_item.valuation_method = 'fifo' then
      v_rem := p_qty;
      for v_layer in
        select id, qty_remaining, unit_cost
        from public.inventory_cost_layers
        where tenant_id = p_tenant_id
          and warehouse_id = p_warehouse_id
          and item_id = p_item_id
          and qty_remaining > 0
        order by layer_date asc, created_at asc, id asc
        for update
      loop
        exit when v_rem <= 0;
        v_take := least(v_rem, v_layer.qty_remaining);
        update public.inventory_cost_layers
        set qty_remaining = qty_remaining - v_take
        where id = v_layer.id;
        v_fifo_cost := v_fifo_cost + round(v_take * v_layer.unit_cost, 4);
        v_rem := v_rem - v_take;
      end loop;

      if v_rem > 0 then
        v_fifo_cost := v_fifo_cost + round(v_rem * coalesce(p_unit_cost, v_old_avg, v_item.default_purchase_cost, 0), 4);
      end if;

      v_eff_total_cost := round(v_fifo_cost, 4);
      v_eff_unit_cost := round(v_eff_total_cost / p_qty, 4);
    else
      v_eff_unit_cost := case
        when p_movement_type = 'purchase_return' and p_unit_cost is not null and p_unit_cost > 0 then p_unit_cost
        else v_old_avg
      end;
      v_eff_total_cost := round(p_qty * v_eff_unit_cost, 4);
    end if;

    v_new_qty := v_old_qty - p_qty;
    if v_new_qty = 0 then
      v_new_val := 0;
      v_new_avg := v_eff_unit_cost;
    else
      v_new_val := round(greatest(v_old_val - v_eff_total_cost, 0), 4);
      v_new_avg := case when v_new_qty > 0 then round(v_new_val / v_new_qty, 4) else v_old_avg end;
    end if;
  end if;

  update public.inventory_balances
  set qty_on_hand = v_new_qty,
      avg_unit_cost = v_new_avg,
      total_value = v_new_val,
      updated_at = now()
  where warehouse_id = p_warehouse_id and item_id = p_item_id;

  v_mov_num := format('STK-%s-%s', to_char(p_movement_date, 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 6)));

  insert into public.inventory_movements (
    tenant_id, movement_number, movement_date, movement_type,
    warehouse_id, branch_id, item_id,
    qty_in, qty_out, unit_cost, total_cost,
    balance_qty_after, avg_cost_after,
    source_module, source_document_id, journal_entry_id,
    reference_number, notes, created_by
  )
  values (
    p_tenant_id, v_mov_num, p_movement_date, p_movement_type,
    p_warehouse_id, v_wh.branch_id, p_item_id,
    case when v_is_inbound then p_qty else 0 end,
    case when v_is_inbound then 0 else p_qty end,
    v_eff_unit_cost, v_eff_total_cost,
    v_new_qty, v_new_avg,
    p_source_module, p_source_document_id, p_journal_entry_id,
    p_reference_number, p_notes, p_actor_id
  )
  returning id into v_mov_id;

  if v_is_inbound and v_item.valuation_method = 'fifo' then
    insert into public.inventory_cost_layers (
      tenant_id, warehouse_id, item_id, source_movement_id,
      layer_date, qty_received, qty_remaining, unit_cost
    )
    values (
      p_tenant_id, p_warehouse_id, p_item_id, v_mov_id,
      p_movement_date, p_qty, p_qty, v_eff_unit_cost
    );
  end if;

  return query
  select v_mov_id, v_eff_unit_cost, v_eff_total_cost, v_new_qty, v_new_avg;
end;
$$;

revoke all on function public._apply_stock_movement(uuid, uuid, uuid, date, text, numeric, numeric, text, uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public._apply_stock_movement(uuid, uuid, uuid, date, text, numeric, numeric, text, uuid, uuid, text, text, uuid) to service_role;

-- Lot / Batch / Serial / Expiry Table
create table if not exists public.inventory_lots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  warehouse_id uuid not null,
  item_id uuid not null,
  lot_number text not null,
  serial_number text,
  expiry_date date,
  qty_on_hand numeric(18, 4) not null default 0 check (qty_on_hand >= 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_inv_lots_tenant_wh_item_lot unique (tenant_id, warehouse_id, item_id, lot_number),
  constraint uq_inv_lots_tenant_id unique (tenant_id, id),
  constraint fk_inv_lots_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete cascade,
  constraint fk_inv_lots_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete cascade
);

create index if not exists idx_inv_lots_lookup
  on public.inventory_lots (tenant_id, warehouse_id, item_id, expiry_date);

drop trigger if exists trg_inventory_lots_updated_at on public.inventory_lots;
create trigger trg_inventory_lots_updated_at
  before update on public.inventory_lots
  for each row execute function public.set_updated_at();

alter table public.inventory_lots enable row level security;
alter table public.inventory_lots force row level security;

drop policy if exists inv_lots_select on public.inventory_lots;
create policy inv_lots_select on public.inventory_lots
  for select to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.read') or public.is_platform_admin());

drop policy if exists inv_lots_manage on public.inventory_lots;
create policy inv_lots_manage on public.inventory_lots
  for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'inventory.movements.post') and public.is_tenant_writable(tenant_id))
  with check (public.has_tenant_permission(tenant_id, 'inventory.movements.post') and public.is_tenant_writable(tenant_id));

revoke all on table public.inventory_lots from public, anon;
grant select, insert, update on table public.inventory_lots to authenticated, service_role;