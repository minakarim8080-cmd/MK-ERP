-- ============================================================================
-- MK ERP — Professional Chart of Accounts (COA) & Multi-Tenant Templates
-- ============================================================================

-- 1. Extend public.accounts non-destructively
alter table public.accounts
  add column if not exists account_level smallint not null default 1,
  add column if not exists financial_statement text not null default 'balance_sheet',
  add column if not exists main_tab text,
  add column if not exists sub_tab text,
  add column if not exists is_reconcilable boolean not null default false,
  add column if not exists is_system_account boolean not null default false,
  add column if not exists needs_review boolean not null default false,
  add column if not exists review_note text,
  add column if not exists source_reference text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_accounts_level_range' and conrelid = 'public.accounts'::regclass
  ) then
    alter table public.accounts
      add constraint chk_accounts_level_range check (account_level between 1 and 10);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_accounts_financial_statement' and conrelid = 'public.accounts'::regclass
  ) then
    alter table public.accounts
      add constraint chk_accounts_financial_statement
      check (financial_statement in ('balance_sheet', 'income_statement'));
  end if;
end;
$$;

-- Backfill financial_statement & account_level on existing accounts
update public.accounts
set financial_statement = case
  when account_type_code in ('revenue', 'expense') then 'income_statement'
  else 'balance_sheet'
end;

with recursive tree as (
  select id, parent_account_id, 1::smallint as lvl
  from public.accounts
  where parent_account_id is null
  union all
  select c.id, c.parent_account_id, (p.lvl + 1)::smallint
  from public.accounts c
  join tree p on p.id = c.parent_account_id
  where p.lvl < 10
)
update public.accounts a
set account_level = t.lvl
from tree t
where a.id = t.id;

create index if not exists idx_accounts_tenant_parent
  on public.accounts(tenant_id, parent_account_id);

create index if not exists idx_accounts_tenant_statement
  on public.accounts(tenant_id, financial_statement, account_level);

create index if not exists idx_accounts_tenant_review
  on public.accounts(tenant_id)
  where needs_review = true;

-- 2. Strict COA Hierarchy, Posting, Immutability & Delete Guards
create or replace function public.guard_accounts_hierarchy_and_integrity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parent_postable boolean;
  v_parent_level smallint;
  v_curr_parent uuid;
  v_hops integer := 0;
  v_has_children boolean;
  v_has_lines boolean;
  v_has_posted_lines boolean;
begin
  new.account_code := trim(coalesce(new.account_code, ''));
  if char_length(new.account_code) = 0 then
    raise exception 'Account code cannot be empty.' using errcode = 'P0001';
  end if;

  new.account_name_ar := trim(coalesce(new.account_name_ar, ''));
  if char_length(new.account_name_ar) = 0 then
    raise exception 'Arabic account name is required.' using errcode = 'P0001';
  end if;

  -- Header/group accounts can never allow manual journal entries
  if new.is_postable = false then
    new.allow_manual_entries := false;
    new.is_reconcilable := false;
  end if;

  if new.parent_account_id is not null then
    select a.is_postable, a.account_level
      into v_parent_postable, v_parent_level
    from public.accounts a
    where a.id = new.parent_account_id
      and a.tenant_id = new.tenant_id;

    if not found then
      raise exception 'Parent account does not exist in this tenant.'
        using errcode = 'P0001';
    end if;

    if v_parent_postable = true then
      raise exception 'Posting accounts cannot have child accounts. Convert or choose a header account.'
        using errcode = 'P0001';
    end if;

    -- Prevent circular hierarchy
    v_curr_parent := new.parent_account_id;
    while v_curr_parent is not null and v_hops < 12 loop
      if v_curr_parent = new.id then
        raise exception 'Circular parent-child account relationship is not allowed.'
          using errcode = 'P0001';
      end if;
      select a.parent_account_id into v_curr_parent
      from public.accounts a
      where a.id = v_curr_parent and a.tenant_id = new.tenant_id;
      v_hops := v_hops + 1;
    end loop;

    if v_parent_level >= 10 then
      raise exception 'Maximum account hierarchy depth (10 levels) exceeded.'
        using errcode = 'P0001';
    end if;

    new.account_level := v_parent_level + 1;
  else
    new.account_level := 1;
  end if;

  if tg_op = 'UPDATE' then
    -- Cannot switch a group with children to a posting account
    if old.is_postable = false and new.is_postable = true then
      select exists (
        select 1 from public.accounts c
        where c.parent_account_id = old.id and c.tenant_id = old.tenant_id
      ) into v_has_children;
      if v_has_children then
        raise exception 'Cannot mark a parent account with child accounts as posting.'
          using errcode = 'P0001';
      end if;
    end if;

    -- Cannot convert a posting account that has journal lines into a group account
    if old.is_postable = true and new.is_postable = false then
      select exists (
        select 1 from public.journal_entry_lines jel
        where jel.account_id = old.id and jel.tenant_id = old.tenant_id
      ) into v_has_lines;
      if v_has_lines then
        raise exception 'Cannot convert an account with journal transactions into a group account.'
          using errcode = 'P0001';
      end if;
    end if;

    -- Preserve account_code once posted entries exist
    if new.account_code is distinct from old.account_code then
      select exists (
        select 1
        from public.journal_entry_lines jel
        join public.journal_entries je on je.id = jel.journal_entry_id
        where jel.account_id = old.id
          and jel.tenant_id = old.tenant_id
          and je.status in ('posted', 'reversed')
      ) into v_has_posted_lines;
      if v_has_posted_lines then
        raise exception 'Cannot change account_code after posted transactions exist on this account.'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_accounts_hierarchy on public.accounts;
create trigger trg_guard_accounts_hierarchy
  before insert or update on public.accounts
  for each row
  execute function public.guard_accounts_hierarchy_and_integrity();

create or replace function public.guard_accounts_delete_protection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.is_system_account = true then
    raise exception 'System accounts cannot be deleted. Deactivate instead if permitted.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.accounts c
    where c.parent_account_id = old.id and c.tenant_id = old.tenant_id
  ) then
    raise exception 'Cannot delete a parent account that has child accounts.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.journal_entry_lines jel
    where jel.account_id = old.id and jel.tenant_id = old.tenant_id
  ) then
    raise exception 'Cannot delete an account with journal transactions. Deactivate it instead.'
      using errcode = 'P0001';
  end if;

  return old;
end;
$$;

drop trigger if exists trg_guard_accounts_delete on public.accounts;
create trigger trg_guard_accounts_delete
  before delete on public.accounts
  for each row
  execute function public.guard_accounts_delete_protection();

-- 3. Platform-Level SaaS COA Templates
create table if not exists public.coa_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_ar text not null,
  name_en text not null,
  description_ar text,
  country_code text not null default 'EG',
  standard_code text not null default 'EAS/IFRS',
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coa_template_accounts (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.coa_templates(id) on delete cascade,
  account_code text not null,
  parent_code text,
  account_name_ar text not null,
  account_name_en text not null,
  account_type_code text not null references public.account_types(code) on delete restrict,
  normal_balance text not null check (normal_balance in ('debit', 'credit')),
  financial_statement text not null check (financial_statement in ('balance_sheet', 'income_statement')),
  account_level smallint not null check (account_level between 1 and 10),
  is_postable boolean not null default true,
  is_reconcilable boolean not null default false,
  main_tab text,
  sub_tab text,
  source_reference text,
  sort_order integer not null default 0,
  constraint uq_coa_template_account_code unique (template_id, account_code)
);

create index if not exists idx_coa_template_accounts_order
  on public.coa_template_accounts(template_id, account_level, sort_order);

alter table public.coa_templates enable row level security;
alter table public.coa_templates force row level security;
alter table public.coa_template_accounts enable row level security;
alter table public.coa_template_accounts force row level security;

drop policy if exists coa_templates_select_authenticated on public.coa_templates;
create policy coa_templates_select_authenticated
  on public.coa_templates
  for select
  using ((is_active = true and auth.uid() is not null) or public.is_platform_admin());

drop policy if exists coa_templates_manage_platform on public.coa_templates;
create policy coa_templates_manage_platform
  on public.coa_templates
  for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

drop policy if exists coa_template_accounts_select_authenticated on public.coa_template_accounts;
create policy coa_template_accounts_select_authenticated
  on public.coa_template_accounts
  for select
  using (
    (auth.uid() is not null and exists (
      select 1 from public.coa_templates t
      where t.id = template_id and t.is_active = true
    ))
    or public.is_platform_admin()
  );

drop policy if exists coa_template_accounts_manage_platform on public.coa_template_accounts;
create policy coa_template_accounts_manage_platform
  on public.coa_template_accounts
  for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- 4. Granular COA Permissions + Role Updates
insert into public.permissions (key, module, description, description_ar)
values
  ('accounting.coa.import', 'accounting', 'Import Chart of Accounts', 'استيراد شجرة الحسابات وتطبيق القوالب'),
  ('accounting.coa.export', 'accounting', 'Export Chart of Accounts', 'تصدير وطباعة شجرة الحسابات'),
  ('accounting.coa.template.manage', 'accounting', 'Manage COA Templates', 'إدارة قوالب شجرة الحسابات')
on conflict (key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join (
  select unnest(array['accounting.coa.import', 'accounting.coa.export', 'accounting.coa.template.manage']) as key
) p
where r.code in ('tenant_admin', 'chief_accountant')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, 'accounting.coa.export'
from public.roles r
where r.code = 'auditor'
on conflict (role_id, permission_key) do nothing;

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
    'accounting.access', 'treasury.access', 'reports.access',
    'accounting.coa.read', 'accounting.coa.manage', 'accounting.coa.import', 'accounting.coa.export', 'accounting.coa.template.manage',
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
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse',
    'pos.access', 'pos.terminals.manage', 'pos.shifts.manage', 'pos.checkout', 'pos.discount.override', 'pos.void',
    'expenses.read', 'expenses.create', 'expenses.approve', 'expenses.post', 'expenses.reverse',
    'hr.read', 'hr.manage'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'expenses.create', 'pos.access', 'pos.shifts.manage', 'hr.read'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage',
    'inventory.read', 'sales.read', 'sales.create',
    'pos.access', 'pos.shifts.manage', 'pos.checkout'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'hr.read', 'pos.access'
  )
  on conflict (role_id, permission_key) do nothing;
end;
$$;

-- 5. Seed Platform Default COA Template (Curated & Validated Hierarchy from 8 Source Images)
do $$
declare
  v_tpl_id uuid;
begin
  insert into public.coa_templates (code, name_ar, name_en, description_ar, country_code, standard_code, is_default, is_active)
  values (
    'mk_standard_ar_eg',
    'الدليل المحاسبي القياسي (شجرة MK ERP المعتمدة)',
    'MK ERP Standard Arabic Chart of Accounts',
    'قالب شجرة حسابات خماسي المستويات منقّح ومطابق للتصنيفات المالية الدولية دون تكرار في الأكواد، مستخلص من الدليل المحاسبي المعتمد.',
    'EG',
    'EAS/IFRS',
    true,
    true
  )
  on conflict (code) do update
    set name_ar = excluded.name_ar,
        description_ar = excluded.description_ar,
        is_default = true,
        is_active = true
  returning id into v_tpl_id;

  insert into public.coa_template_accounts (
    template_id, account_code, parent_code, account_name_ar, account_name_en,
    account_type_code, normal_balance, financial_statement, account_level,
    is_postable, is_reconcilable, main_tab, sub_tab, source_reference, sort_order
  )
  values
    -- LEVEL 1 ROOTS
    (v_tpl_id, '1', null, 'الاصول', 'Assets', 'asset', 'debit', 'balance_sheet', 1, false, false, null, null, 'P1', 10),
    (v_tpl_id, '2', null, 'الالتزامات وحقوق الملكية', 'Liabilities & Equity', 'liability', 'credit', 'balance_sheet', 1, false, false, null, null, 'P4', 200),
    (v_tpl_id, '3', null, 'المصروفات', 'Costs & Expenses', 'expense', 'debit', 'income_statement', 1, false, false, null, null, 'P5', 400),
    (v_tpl_id, '4', null, 'الايرادات', 'Revenues', 'revenue', 'credit', 'income_statement', 1, false, false, null, null, 'P8', 600),

    -- LEVEL 2 & 3 & 4 & 5: ASSETS (1)
    (v_tpl_id, '11', '1', 'الاصول الغير متداولة', 'Non-Current Assets', 'asset', 'debit', 'balance_sheet', 2, false, false, null, null, 'P1', 11),
    (v_tpl_id, '111', '11', 'الاراضي', 'Land', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P1', 12),
    (v_tpl_id, '1111', '111', 'الاراضي المنشأة', 'Developed Land', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P1', 13),
    (v_tpl_id, '111100', '1111', 'ارض المبني الاداري الرئيسي', 'HQ Admin Building Land', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'الاراضي', 'P1', 14),
    (v_tpl_id, '111101', '1111', 'ارض المبني الاداري الفرعي', 'Branch Admin Building Land', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'الاراضي', 'P1', 15),
    (v_tpl_id, '112', '11', 'ممتلكات والات ومعدات', 'Property, Plant & Equipment', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P1', 20),
    (v_tpl_id, '1121', '112', 'المباني وانشاءات الادارة', 'Admin Buildings & Construction', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P1', 21),
    (v_tpl_id, '112100', '1121', 'مبني الادارة الرئيسي', 'HQ Admin Building', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'ممتلكات والات ومعدات', 'P1', 22),
    (v_tpl_id, '1125', '112', 'الالات ومعدات الانتاج', 'Machinery & Production Equipment', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P1', 23),
    (v_tpl_id, '112500', '1125', 'الالات ومعدات الانتاج 1', 'Machinery & Equipment 1', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'ممتلكات والات ومعدات', 'P1', 24),
    (v_tpl_id, '1127', '112', 'اجهزة الحاسب الي', 'Computer Equipment', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P1', 25),
    (v_tpl_id, '112700', '1127', 'كمبيوترات', 'Computers', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'ممتلكات والات ومعدات', 'P1', 26),
    (v_tpl_id, '1129', '112', 'اثاث وتجهيزات', 'Furniture & Fixtures', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P1', 27),
    (v_tpl_id, '112900', '1129', 'مكاتب وكراسي', 'Desks & Chairs', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'ممتلكات والات ومعدات', 'P1', 28),
    (v_tpl_id, '113', '11', 'الاصول الغير ملموسة', 'Intangible Assets', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P1', 30),
    (v_tpl_id, '1131', '113', 'الاصول الغير ملموسة', 'Intangible Assets Group', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P1', 31),
    (v_tpl_id, '113100', '1131', 'البرامج المحاسبية', 'Accounting Software', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'الاصول الغير ملموسة', 'P1', 32),
    (v_tpl_id, '116', '11', 'مشروعات تحت التنفيذ', 'Projects Under Construction', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P2', 35),
    (v_tpl_id, '1161', '116', 'مشروعات تحت التنفيذ', 'Projects Under Construction Group', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 36),
    (v_tpl_id, '116100', '1161', 'مشروع تحت التنفيذ 1', 'Project Under Construction 1', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول الغير متداولة', 'مشروعات تحت التنفيذ', 'P2', 37),

    -- CURRENT ASSETS (12)
    (v_tpl_id, '12', '1', 'الاصول المتداولة', 'Current Assets', 'asset', 'debit', 'balance_sheet', 2, false, false, null, null, 'P2', 50),
    (v_tpl_id, '121', '12', 'النقدية ومافي حكمها', 'Cash & Cash Equivalents', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P2', 51),
    (v_tpl_id, '1211', '121', 'النقدية بالصندوق', 'Cash on Hand', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 52),
    (v_tpl_id, '121100', '1211', 'النقدية بالصندوق ( جنية )', 'Cash on Hand (EGP)', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'النقدية ومافي حكمها', 'P2', 53),
    (v_tpl_id, '1212', '121', 'النقدية بالبنك', 'Cash at Bank', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 54),
    (v_tpl_id, '121200', '1212', 'النقدية بالبنك الرئيسي (جنية )', 'Main Bank Account (EGP)', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'النقدية ومافي حكمها', 'P2', 55),
    (v_tpl_id, '1213', '121', 'استثمارات متداولة اقل من 3 شهور', 'Short-Term Deposits & Checks', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 56),
    (v_tpl_id, '121301', '1213', 'شيكات تحت التحصيل', 'Checks Under Collection', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'النقدية ومافي حكمها', 'P2', 57),

    (v_tpl_id, '122', '12', 'العملاء واوراق القبض', 'Customers & Notes Receivable', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P2', 60),
    (v_tpl_id, '1221', '122', 'عملاء محليين', 'Local Customers', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 61),
    (v_tpl_id, '122100', '1221', 'حساب العملاء العام', 'Trade Accounts Receivable', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'العملاء واوراق القبض', 'P2', 62),
    (v_tpl_id, '1223', '122', 'اوراق قبض', 'Notes Receivable', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 63),
    (v_tpl_id, '122300', '1223', 'اوراق قبض', 'Notes Receivable', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'العملاء واوراق القبض', 'P2', 64),

    (v_tpl_id, '123', '12', 'المخزون', 'Inventory', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P2', 70),
    (v_tpl_id, '1231', '123', 'مخزون بضائع', 'Merchandise Inventory', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P2', 71),
    (v_tpl_id, '123100', '1231', 'مخزون بضاعة للبيع', 'Merchandise for Sale', 'asset', 'debit', 'balance_sheet', 5, true, false, 'الاصول المتداولة', 'المخزون', 'P2', 72),

    (v_tpl_id, '124', '12', 'ارصدة مدينة اخري', 'Other Debit Balances', 'asset', 'debit', 'balance_sheet', 3, false, false, null, null, 'P3', 80),
    (v_tpl_id, '1241', '124', 'ضريبة القيمة المضافة على المدخلات', 'Input VAT', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P3', 81),
    (v_tpl_id, '124100', '1241', 'ضريبة القيمة المضافة على المدخلات', 'Input VAT', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'ارصدة مدينة اخري', 'P3', 82),
    (v_tpl_id, '1242', '124', 'ضريبة الخصم والتحصيل', 'Withholding Tax Receivable', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P3', 83),
    (v_tpl_id, '124201', '1242', 'ضريبة الخصم والتحصيل - تحت ح الضريبة', 'WHT Tax Credit', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'ارصدة مدينة اخري', 'P3', 84),
    (v_tpl_id, '1246', '124', 'سلف الموظفين', 'Employee Advances', 'asset', 'debit', 'balance_sheet', 4, false, false, null, null, 'P3', 85),
    (v_tpl_id, '124600', '1246', 'سلف الموظفين العامة', 'General Employee Advances', 'asset', 'debit', 'balance_sheet', 5, true, true, 'الاصول المتداولة', 'ارصدة مدينة اخري', 'P3', 86),

    -- EQUITY (21) & LIABILITIES (22) — Clean Non-Duplicate Codes
    (v_tpl_id, '21', '2', 'حقوق الملكية', 'Owners Equity', 'equity', 'credit', 'balance_sheet', 2, false, false, null, null, 'P4', 201),
    (v_tpl_id, '211', '21', 'راس المال', 'Share Capital', 'equity', 'credit', 'balance_sheet', 3, false, false, null, null, 'P4', 202),
    (v_tpl_id, '2111', '211', 'راس المال', 'Capital Group', 'equity', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 203),
    (v_tpl_id, '211100', '2111', 'راس المال المدفوع', 'Paid-In Capital', 'equity', 'credit', 'balance_sheet', 5, true, false, 'حقوق الملكية', 'راس المال', 'P4', 204),
    (v_tpl_id, '212', '21', 'الاحتياطيات', 'Reserves', 'equity', 'credit', 'balance_sheet', 3, false, false, null, null, 'P4', 210),
    (v_tpl_id, '2121', '212', 'الاحتياطي', 'Reserves Group', 'equity', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 211),
    (v_tpl_id, '212100', '2121', 'الاحتياطي العام', 'General Reserve', 'equity', 'credit', 'balance_sheet', 5, true, false, 'حقوق الملكية', 'الاحتياطيات', 'P4', 212),
    (v_tpl_id, '213', '21', 'الارباح المحتجزة', 'Retained Earnings', 'equity', 'credit', 'balance_sheet', 3, false, false, null, null, 'P4', 215),
    (v_tpl_id, '2131', '213', 'الارباح المحتجزة', 'Retained Earnings Group', 'equity', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 216),
    (v_tpl_id, '213100', '2131', 'الارباح محتجزة سنوات سابقة', 'Prior Years Retained Earnings', 'equity', 'credit', 'balance_sheet', 5, true, false, 'حقوق الملكية', 'الارباح المحتجزة', 'P4', 217),
    (v_tpl_id, '214', '21', 'الارباح وخسائر العام', 'Current Year P&L', 'equity', 'credit', 'balance_sheet', 3, false, false, null, null, 'P4', 220),
    (v_tpl_id, '2141', '214', 'الارباح وخسائر العام', 'Current Year P&L Group', 'equity', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 221),
    (v_tpl_id, '214100', '2141', 'الارباح وخسائر العام', 'Current Year Net Income', 'equity', 'credit', 'balance_sheet', 5, true, false, 'حقوق الملكية', 'الارباح وخسائر العام', 'P4', 222),

    (v_tpl_id, '22', '2', 'الالتزامات', 'Liabilities', 'liability', 'credit', 'balance_sheet', 2, false, false, null, null, 'P4', 250),
    (v_tpl_id, '221', '22', 'الالتزامات الغير متداولة', 'Non-Current Liabilities', 'liability', 'credit', 'balance_sheet', 3, false, false, null, null, 'P4', 251),
    (v_tpl_id, '2211', '221', 'مخصص اهلاك الاصول الثابتة', 'Accumulated Depreciation', 'liability', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 252),
    (v_tpl_id, '221100', '2211', 'مخصص اهلاك مباني', 'Accumulated Depreciation - Buildings', 'liability', 'credit', 'balance_sheet', 5, true, false, 'الالتزامات غير متداولة', 'مخصص اهلاك الاصول الثابتة', 'P4', 253),
    (v_tpl_id, '2213', '221', 'قروض طويلة الاجل', 'Long-Term Loans', 'liability', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 255),
    (v_tpl_id, '221300', '2213', 'قرض طويل الاجل', 'Long-Term Bank Loan', 'liability', 'credit', 'balance_sheet', 5, true, false, 'الالتزامات غير متداولة', 'قروض طويلة الاجل', 'P4', 256),

    (v_tpl_id, '222', '22', 'الالتزامات المتداولة', 'Current Liabilities', 'liability', 'credit', 'balance_sheet', 3, false, false, null, null, 'P4', 270),
    (v_tpl_id, '2221', '222', 'الدائنون واوراق الدفع', 'Suppliers & Notes Payable', 'liability', 'credit', 'balance_sheet', 4, false, false, null, null, 'P4', 271),
    (v_tpl_id, '222100', '2221', 'حساب الموردين العام', 'Trade Accounts Payable', 'liability', 'credit', 'balance_sheet', 5, true, true, 'الالتزامات متداولة', 'الدائنون واوراق الدفع', 'P4', 272),
    (v_tpl_id, '222102', '2221', 'اوراق الدفع', 'Notes Payable', 'liability', 'credit', 'balance_sheet', 5, true, true, 'الالتزامات متداولة', 'الدائنون واوراق الدفع', 'P4', 273),
    (v_tpl_id, '223', '222', 'ارصدة دائنة اخري', 'Other Credit Balances', 'liability', 'credit', 'balance_sheet', 4, false, false, null, null, 'P5', 280),
    (v_tpl_id, '223100', '223', 'ضريبة القيمة المضافة على المخرجات', 'Output VAT Payable', 'liability', 'credit', 'balance_sheet', 5, true, true, 'الالتزامات متداولة', 'ارصدة دائنة اخري', 'P5', 281),
    (v_tpl_id, '223106', '223', 'مصروف الاجور والرواتب المستحقة', 'Accrued Salaries & Wages', 'liability', 'credit', 'balance_sheet', 5, true, false, 'الالتزامات متداولة', 'ارصدة دائنة اخري', 'P5', 282),
    (v_tpl_id, '223109', '223', 'الدفعات المقدمة من العملاء', 'Customer Advance Payments', 'liability', 'credit', 'balance_sheet', 5, true, true, 'الالتزامات متداولة', 'ارصدة دائنة اخري', 'P5', 283),

    -- EXPENSES & COGS (3)
    (v_tpl_id, '31', '3', 'تكلفة البضاعة المباعة', 'Cost of Goods Sold', 'expense', 'debit', 'income_statement', 2, false, false, null, null, 'P5', 401),
    (v_tpl_id, '312', '31', 'تكلفة المبيعات - تجاري - مستمر', 'COGS - Perpetual Commercial', 'expense', 'debit', 'income_statement', 3, false, false, null, null, 'P5', 402),
    (v_tpl_id, '3121', '312', 'تكلفة البضاعة المباعة', 'COGS Group', 'expense', 'debit', 'income_statement', 4, false, false, null, null, 'P5', 403),
    (v_tpl_id, '312100', '3121', 'تكلفة البضاعة المباعة', 'Cost of Goods Sold', 'expense', 'debit', 'income_statement', 5, true, false, 'المصروفات', 'تكلفة المبيعات - تجاري - مستمر', 'P5', 404),

    (v_tpl_id, '32', '3', 'المصروفات التشغيلية', 'Operating Expenses', 'expense', 'debit', 'income_statement', 2, false, false, null, null, 'P6', 420),
    (v_tpl_id, '321', '32', 'مصروفات ادارية وعمومية', 'General & Administrative Expenses', 'expense', 'debit', 'income_statement', 3, false, false, null, null, 'P6', 421),
    (v_tpl_id, '3211', '321', 'مصروف الرواتب والاجور', 'Salaries & Wages Expense', 'expense', 'debit', 'income_statement', 4, false, false, null, null, 'P6', 422),
    (v_tpl_id, '321100', '3211', 'راتب الاساسي - اداري', 'Basic Salary - Admin', 'expense', 'debit', 'income_statement', 5, true, false, 'المصروفات', 'مصروفات ادارية وعمومية', 'P6', 423),
    (v_tpl_id, '3214', '321', 'مصروف كهرباء ومياه واتصالات', 'Utilities & Telecom', 'expense', 'debit', 'income_statement', 4, false, false, null, null, 'P6', 424),
    (v_tpl_id, '321400', '3214', 'مصروف كهرباء', 'Electricity Expense', 'expense', 'debit', 'income_statement', 5, true, false, 'المصروفات', 'مصروفات ادارية وعمومية', 'P6', 425),
    (v_tpl_id, '3217', '321', 'مصاريف الايجارات', 'Rent Expenses', 'expense', 'debit', 'income_statement', 4, false, false, null, null, 'P6', 426),
    (v_tpl_id, '321702', '3217', 'مصروف ايجار مباني', 'Building Rent Expense', 'expense', 'debit', 'income_statement', 5, true, false, 'المصروفات', 'مصروفات ادارية وعمومية', 'P6', 427),

    (v_tpl_id, '322', '32', 'مصروفات بيعية وتسويقية', 'Selling & Marketing Expenses', 'expense', 'debit', 'income_statement', 3, false, false, null, null, 'P7', 440),
    (v_tpl_id, '3221', '322', 'مصروفات بيعية وتسويقية', 'Selling & Marketing Group', 'expense', 'debit', 'income_statement', 4, false, false, null, null, 'P7', 441),
    (v_tpl_id, '322124', '3221', 'مصروف دعاية واعلان', 'Advertising & Marketing Expense', 'expense', 'debit', 'income_statement', 5, true, false, 'المصروفات', 'مصروفات بيعية وتسويقية', 'P7', 442),

    (v_tpl_id, '33', '3', 'المصروفات الغير تشغيلية', 'Non-Operating Expenses', 'expense', 'debit', 'income_statement', 2, false, false, null, null, 'P7', 460),
    (v_tpl_id, '331', '33', 'مصروفات تمويلية', 'Finance Costs', 'expense', 'debit', 'income_statement', 3, false, false, null, null, 'P7', 461),
    (v_tpl_id, '3311', '331', 'مصروف الفوائد', 'Interest Expense', 'expense', 'debit', 'income_statement', 4, false, false, null, null, 'P7', 462),
    (v_tpl_id, '331100', '3311', 'مصروف فوائد قروض قصيرة الاجل', 'Short-Term Loan Interest', 'expense', 'debit', 'income_statement', 5, true, false, 'المصروفات', 'مصروفات تمويلية', 'P7', 463),

    -- REVENUES (4)
    (v_tpl_id, '41', '4', 'ايرادات النشاط', 'Operating Revenues', 'revenue', 'credit', 'income_statement', 2, false, false, null, null, 'P8', 601),
    (v_tpl_id, '411', '41', 'ايراد مبيعات', 'Sales Revenue', 'revenue', 'credit', 'income_statement', 3, false, false, null, null, 'P8', 602),
    (v_tpl_id, '4111', '411', 'ايراد مبيعات - محلي', 'Local Sales Revenue', 'revenue', 'credit', 'income_statement', 4, false, false, null, null, 'P8', 603),
    (v_tpl_id, '411100', '4111', 'ايراد مبيعات - المحلي', 'Local Sales Revenue', 'revenue', 'credit', 'income_statement', 5, true, false, 'الايرادات', 'ايرادات النشاط', 'P8', 604),
    (v_tpl_id, '411101', '4111', 'مردودات مبيعات - المحلي', 'Local Sales Returns', 'revenue', 'debit', 'income_statement', 5, true, false, 'الايرادات', 'ايرادات النشاط', 'P8', 605),
    (v_tpl_id, '411103', '4111', 'خصم مسموح به مبيعات - المحلي', 'Local Sales Discount Allowed', 'revenue', 'debit', 'income_statement', 5, true, false, 'الايرادات', 'ايرادات النشاط', 'P8', 606),
    (v_tpl_id, '42', '4', 'ايرادات اخري', 'Other Revenues', 'revenue', 'credit', 'income_statement', 2, false, false, null, null, 'P8', 620),
    (v_tpl_id, '421', '42', 'ايرادات اخري', 'Other Revenues Group', 'revenue', 'credit', 'income_statement', 3, false, false, null, null, 'P8', 621),
    (v_tpl_id, '4211', '421', 'ايرادات متنوعة', 'Miscellaneous Revenues', 'revenue', 'credit', 'income_statement', 4, false, false, null, null, 'P8', 622),
    (v_tpl_id, '421100', '4211', 'ايرادات بيع الاصول الثابتة', 'Gain on Sale of Fixed Assets', 'revenue', 'credit', 'income_statement', 5, true, false, 'الايرادات', 'ايرادات اخري', 'P8', 623)
  on conflict (template_id, account_code) do nothing;
end;
$$;

-- 6. RPC: Apply Platform COA Template to Tenant (Idempotent & Multi-Tenant Safe)
create or replace function public.apply_coa_template_to_tenant(
  p_tenant_id uuid,
  p_template_code text default 'mk_standard_ar_eg'
)
returns table (
  inserted_count integer,
  skipped_count integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tpl_id uuid;
  v_row record;
  v_parent_id uuid;
  v_inserted integer := 0;
  v_skipped integer := 0;
begin
  if not (
    public.has_tenant_permission(p_tenant_id, 'accounting.coa.manage')
    or public.has_tenant_permission(p_tenant_id, 'accounting.coa.import')
    or public.is_platform_admin()
  ) then
    raise exception 'Permission denied: accounting.coa.manage or accounting.coa.import required.'
      using errcode = '42501';
  end if;

  select id into v_tpl_id
  from public.coa_templates
  where code = trim(coalesce(p_template_code, 'mk_standard_ar_eg'))
    and is_active = true;

  if v_tpl_id is null then
    raise exception 'COA template not found or inactive.' using errcode = 'P0001';
  end if;

  for v_row in
    select *
    from public.coa_template_accounts
    where template_id = v_tpl_id
    order by account_level asc, sort_order asc, account_code asc
  loop
    if exists (
      select 1 from public.accounts a
      where a.tenant_id = p_tenant_id and a.account_code = v_row.account_code
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_parent_id := null;
    if v_row.parent_code is not null then
      select a.id into v_parent_id
      from public.accounts a
      where a.tenant_id = p_tenant_id and a.account_code = v_row.parent_code;
    end if;

    insert into public.accounts (
      tenant_id, account_type_code, parent_account_id, account_code,
      account_name_ar, account_name_en, normal_balance, financial_statement,
      account_level, is_postable, allow_manual_entries, is_reconcilable,
      is_active, is_system_account, main_tab, sub_tab, source_reference
    )
    values (
      p_tenant_id, v_row.account_type_code, v_parent_id, v_row.account_code,
      v_row.account_name_ar, v_row.account_name_en, v_row.normal_balance, v_row.financial_statement,
      v_row.account_level, v_row.is_postable, v_row.is_postable, v_row.is_reconcilable,
      true, false, v_row.main_tab, v_row.sub_tab, coalesce(v_row.source_reference, p_template_code)
    );

    v_inserted := v_inserted + 1;
  end loop;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
  )
  values (
    p_tenant_id, auth.uid(), 'tenant', 'accounting.coa_template_applied', 'account',
    jsonb_build_object(
      'template_code', p_template_code,
      'inserted_count', v_inserted,
      'skipped_count', v_skipped
    )
  );

  return query select v_inserted, v_skipped;
end;
$$;

-- 7. RPC: Validated Batch Import (Repeatable without Duplicate Accounts)
create or replace function public.import_coa_accounts_batch(
  p_tenant_id uuid,
  p_rows jsonb,
  p_source_label text default 'import_wizard'
)
returns table (
  inserted_count integer,
  skipped_count integer,
  error_count integer,
  errors jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_parent_id uuid;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_err_count integer := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  if not (
    public.has_tenant_permission(p_tenant_id, 'accounting.coa.import')
    or public.has_tenant_permission(p_tenant_id, 'accounting.coa.manage')
  ) then
    raise exception 'Permission denied: accounting.coa.import required.'
      using errcode = '42501';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows must be a JSON array.' using errcode = 'P0001';
  end if;

  for v_item in
    select
      trim(coalesce(x ->> 'account_code', '')) as account_code,
      nullif(trim(coalesce(x ->> 'parent_code', '')), '') as parent_code,
      trim(coalesce(x ->> 'account_name_ar', '')) as account_name_ar,
      coalesce(nullif(trim(coalesce(x ->> 'account_name_en', '')), ''), trim(coalesce(x ->> 'account_name_ar', ''))) as account_name_en,
      coalesce(nullif(trim(coalesce(x ->> 'account_type_code', '')), ''), 'asset') as account_type_code,
      coalesce(nullif(trim(coalesce(x ->> 'normal_balance', '')), ''), 'debit') as normal_balance,
      coalesce(nullif(trim(coalesce(x ->> 'financial_statement', '')), ''), 'balance_sheet') as financial_statement,
      greatest(1, least(10, coalesce((x ->> 'account_level')::integer, 1))) as account_level,
      coalesce((x ->> 'is_postable')::boolean, true) as is_postable,
      coalesce((x ->> 'allow_manual_entries')::boolean, coalesce((x ->> 'is_postable')::boolean, true)) as allow_manual_entries,
      coalesce((x ->> 'is_reconcilable')::boolean, false) as is_reconcilable,
      coalesce((x ->> 'needs_review')::boolean, false) as needs_review,
      nullif(trim(coalesce(x ->> 'review_note', '')), '') as review_note,
      nullif(trim(coalesce(x ->> 'main_tab', '')), '') as main_tab,
      nullif(trim(coalesce(x ->> 'sub_tab', '')), '') as sub_tab,
      nullif(trim(coalesce(x ->> 'source_reference', '')), '') as source_reference
    from jsonb_array_elements(p_rows) as x
    order by greatest(1, least(10, coalesce((x ->> 'account_level')::integer, 1))) asc,
             trim(coalesce(x ->> 'account_code', '')) asc
  loop
    begin
      if char_length(v_item.account_code) = 0 or char_length(v_item.account_name_ar) = 0 then
        v_err_count := v_err_count + 1;
        v_errors := v_errors || jsonb_build_object(
          'account_code', v_item.account_code,
          'error', 'Missing account_code or account_name_ar'
        );
        continue;
      end if;

      if exists (
        select 1 from public.accounts a
        where a.tenant_id = p_tenant_id and a.account_code = v_item.account_code
      ) then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      v_parent_id := null;
      if v_item.parent_code is not null then
        select a.id into v_parent_id
        from public.accounts a
        where a.tenant_id = p_tenant_id and a.account_code = v_item.parent_code;

        if v_parent_id is null then
          v_err_count := v_err_count + 1;
          v_errors := v_errors || jsonb_build_object(
            'account_code', v_item.account_code,
            'error', format('Parent code %s not found in tenant', v_item.parent_code)
          );
          continue;
        end if;
      end if;

      insert into public.accounts (
        tenant_id, account_type_code, parent_account_id, account_code,
        account_name_ar, account_name_en, normal_balance, financial_statement,
        account_level, is_postable, allow_manual_entries, is_reconcilable,
        needs_review, review_note, main_tab, sub_tab, source_reference, is_active
      )
      values (
        p_tenant_id, v_item.account_type_code, v_parent_id, v_item.account_code,
        v_item.account_name_ar, v_item.account_name_en, v_item.normal_balance, v_item.financial_statement,
        v_item.account_level::smallint, v_item.is_postable, v_item.allow_manual_entries, v_item.is_reconcilable,
        v_item.needs_review, v_item.review_note, v_item.main_tab, v_item.sub_tab,
        coalesce(v_item.source_reference, p_source_label), true
      );

      v_inserted := v_inserted + 1;
    exception when others then
      v_err_count := v_err_count + 1;
      v_errors := v_errors || jsonb_build_object(
        'account_code', v_item.account_code,
        'error', sqlerrm
      );
    end;
  end loop;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
  )
  values (
    p_tenant_id, auth.uid(), 'tenant', 'accounting.coa_imported', 'account',
    jsonb_build_object(
      'source_label', p_source_label,
      'inserted_count', v_inserted,
      'skipped_count', v_skipped,
      'error_count', v_err_count
    )
  );

  return query select v_inserted, v_skipped, v_err_count, v_errors;
end;
$$;

-- 8. RPC: Live Account Activity Summary (for Details Inspector)
create or replace function public.get_coa_account_summary(
  p_tenant_id uuid,
  p_account_id uuid
)
returns table (
  posted_lines_count integer,
  draft_lines_count integer,
  total_debit numeric,
  total_credit numeric,
  net_balance numeric,
  children_count integer,
  last_entry_date date
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_normal_balance text;
begin
  if not public.is_tenant_member(p_tenant_id) then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  select a.normal_balance into v_normal_balance
  from public.accounts a
  where a.id = p_account_id and a.tenant_id = p_tenant_id;

  if not found then
    raise exception 'Account not found in active tenant.' using errcode = 'P0002';
  end if;

  return query
  select
    count(*) filter (where je.status in ('posted', 'reversed'))::integer as posted_lines_count,
    count(*) filter (where je.status = 'draft')::integer as draft_lines_count,
    coalesce(sum(jel.base_debit) filter (where je.status in ('posted', 'reversed')), 0)::numeric(18, 4) as total_debit,
    coalesce(sum(jel.base_credit) filter (where je.status in ('posted', 'reversed')), 0)::numeric(18, 4) as total_credit,
    case
      when v_normal_balance = 'debit'
        then (coalesce(sum(jel.base_debit) filter (where je.status in ('posted', 'reversed')), 0)
              - coalesce(sum(jel.base_credit) filter (where je.status in ('posted', 'reversed')), 0))::numeric(18, 4)
      else (coalesce(sum(jel.base_credit) filter (where je.status in ('posted', 'reversed')), 0)
            - coalesce(sum(jel.base_debit) filter (where je.status in ('posted', 'reversed')), 0))::numeric(18, 4)
    end as net_balance,
    (select count(*)::integer from public.accounts c where c.tenant_id = p_tenant_id and c.parent_account_id = p_account_id) as children_count,
    max(je.entry_date) filter (where je.status in ('posted', 'reversed')) as last_entry_date
  from public.journal_entry_lines jel
  join public.journal_entries je on je.id = jel.journal_entry_id
  where jel.tenant_id = p_tenant_id
    and jel.account_id = p_account_id;
end;
$$;

-- 9. Security Hardening on New Functions
revoke all on function public.apply_coa_template_to_tenant(uuid, text) from public, anon;
grant execute on function public.apply_coa_template_to_tenant(uuid, text) to authenticated;

revoke all on function public.import_coa_accounts_batch(uuid, jsonb, text) from public, anon;
grant execute on function public.import_coa_accounts_batch(uuid, jsonb, text) to authenticated;

revoke all on function public.get_coa_account_summary(uuid, uuid) from public, anon;
grant execute on function public.get_coa_account_summary(uuid, uuid) to authenticated;

revoke all on function public.guard_accounts_hierarchy_and_integrity() from public, anon, authenticated;
revoke all on function public.guard_accounts_delete_protection() from public, anon, authenticated;
