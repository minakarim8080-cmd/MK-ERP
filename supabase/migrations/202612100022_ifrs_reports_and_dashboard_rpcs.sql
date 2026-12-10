-- ============================================================================
-- MK ERP — Phase 10: IFRS Financial Statements, Branch Comparison & Live KPIs
-- Migration 0022: Provisioning Update + Authoritative Real-Data Reporting RPCs
-- ============================================================================

-- 1. Update provision_tenant_defaults() with all Phases 1–10 permissions & backfill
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

  -- tenant_admin receives every system permission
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
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse',
    'pos.access', 'pos.terminals.manage', 'pos.shifts.manage', 'pos.checkout', 'pos.discount.override', 'pos.void',
    'expenses.read', 'expenses.create', 'expenses.approve', 'expenses.post', 'expenses.reverse',
    'hr.read', 'hr.manage'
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
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'expenses.create', 'pos.access', 'pos.shifts.manage', 'hr.read'
  )
  on conflict (role_id, permission_key) do nothing;

  -- sales_member
  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage',
    'inventory.read', 'sales.read', 'sales.create',
    'pos.access', 'pos.shifts.manage', 'pos.checkout'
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
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'hr.read', 'pos.access'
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

-- ----------------------------------------------------------------------------
-- 2. IFRS Income Statement (Profit & Loss)
-- ----------------------------------------------------------------------------
create or replace function public.get_income_statement(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns table (
  account_id uuid,
  account_code text,
  account_name_ar text,
  account_name_en text,
  account_type_code text,
  net_amount numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: accounting.reports.read permission is required.' using errcode = '42501';
  end if;

  return query
  select
    a.id,
    a.account_code,
    a.account_name_ar,
    a.account_name_en,
    a.account_type_code,
    coalesce(sum(
      case
        when a.account_type_code = 'revenue' then (l.base_credit - l.base_debit)
        else (l.base_debit - l.base_credit)
      end
    ), 0)::numeric(18, 4) as net_amount
  from public.accounts a
  join public.journal_entry_lines l
    on l.account_id = a.id and l.tenant_id = a.tenant_id
  join public.journal_entries je
    on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
  where a.tenant_id = p_tenant_id
    and a.account_type_code in ('revenue', 'expense')
    and je.status in ('posted', 'reversed')
    and (p_from_date is null or je.entry_date >= p_from_date)
    and (p_to_date is null or je.entry_date <= p_to_date)
    and (p_branch_id is null or l.branch_id = p_branch_id)
  group by a.id, a.account_code, a.account_name_ar, a.account_name_en, a.account_type_code
  having coalesce(sum(l.base_debit - l.base_credit), 0) <> 0
  order by a.account_type_code desc, a.account_code asc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. IFRS Balance Sheet (Statement of Financial Position)
--    Includes cumulative Current Period Net Earnings inside Equity so
--    Assets = Liabilities + Equity always reconciles strictly.
-- ----------------------------------------------------------------------------
create or replace function public.get_balance_sheet(
  p_tenant_id uuid,
  p_as_of_date date default current_date,
  p_branch_id uuid default null
)
returns table (
  section_code text,
  account_code text,
  account_name_ar text,
  account_name_en text,
  balance numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_as_of date := coalesce(p_as_of_date, current_date);
  v_net_earnings numeric(18, 4) := 0;
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: accounting.reports.read permission is required.' using errcode = '42501';
  end if;

  select coalesce(sum(
    case
      when a.account_type_code = 'revenue' then (l.base_credit - l.base_debit)
      when a.account_type_code = 'expense' then -(l.base_debit - l.base_credit)
      else 0
    end
  ), 0)::numeric(18, 4)
  into v_net_earnings
  from public.journal_entry_lines l
  join public.journal_entries je on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
  join public.accounts a on a.id = l.account_id and a.tenant_id = l.tenant_id
  where l.tenant_id = p_tenant_id
    and a.account_type_code in ('revenue', 'expense')
    and je.status in ('posted', 'reversed')
    and je.entry_date <= v_as_of
    and (p_branch_id is null or l.branch_id = p_branch_id);

  return query
  select
    a.account_type_code as section_code,
    a.account_code,
    a.account_name_ar,
    a.account_name_en,
    coalesce(sum(
      case
        when a.account_type_code = 'asset' then (l.base_debit - l.base_credit)
        else (l.base_credit - l.base_debit)
      end
    ), 0)::numeric(18, 4) as balance
  from public.accounts a
  join public.journal_entry_lines l on l.account_id = a.id and l.tenant_id = a.tenant_id
  join public.journal_entries je on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
  where a.tenant_id = p_tenant_id
    and a.account_type_code in ('asset', 'liability', 'equity')
    and je.status in ('posted', 'reversed')
    and je.entry_date <= v_as_of
    and (p_branch_id is null or l.branch_id = p_branch_id)
  group by a.account_type_code, a.account_code, a.account_name_ar, a.account_name_en
  having coalesce(sum(l.base_debit - l.base_credit), 0) <> 0

  union all

  select
    'equity'::text,
    '3999-NET'::text,
    'صافي ربح / (خسارة) الفترة الجارية'::text,
    'Current Period Net Earnings'::text,
    v_net_earnings
  where v_net_earnings <> 0

  order by 1 asc, 2 asc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. IAS 7 Cash Flow Summary (Direct Treasury GL Movements by Activity)
-- ----------------------------------------------------------------------------
create or replace function public.get_cash_flow_summary(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns table (
  activity_group text,
  activity_label_ar text,
  cash_inflow numeric(18, 4),
  cash_outflow numeric(18, 4),
  net_cash_flow numeric(18, 4)
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.has_tenant_permission(p_tenant_id, 'treasury.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized to read cash flow summary.' using errcode = '42501';
  end if;

  return query
  with cash_gl_accounts as (
    select distinct ta.gl_account_id
    from public.treasury_accounts ta
    where ta.tenant_id = p_tenant_id
  )
  select
    je.source_module as activity_group,
    case je.source_module
      when 'sales' then 'متحصلات المبيعات النقدية'
      when 'pos' then 'متحصلات نقاط البيع (POS)'
      when 'purchases' then 'مدفوعات المشتريات النقدية'
      when 'expenses' then 'مدفوعات المصروفات التشغيلية'
      when 'treasury' then 'سندات القبض والصرف والتحويلات البنكية'
      when 'opening_balance' then 'أرصدة نقدية وبنكية افتتاحية'
      when 'reversal' then 'تسويات وعكوسات نقدية'
      else 'قيود وحركات نقدية أخرى'
    end as activity_label_ar,
    coalesce(sum(l.base_debit), 0)::numeric(18, 4) as cash_inflow,
    coalesce(sum(l.base_credit), 0)::numeric(18, 4) as cash_outflow,
    coalesce(sum(l.base_debit - l.base_credit), 0)::numeric(18, 4) as net_cash_flow
  from public.journal_entry_lines l
  join public.journal_entries je on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
  join cash_gl_accounts cga on cga.gl_account_id = l.account_id
  where l.tenant_id = p_tenant_id
    and je.status in ('posted', 'reversed')
    and (p_from_date is null or je.entry_date >= p_from_date)
    and (p_to_date is null or je.entry_date <= p_to_date)
    and (p_branch_id is null or l.branch_id = p_branch_id)
  group by je.source_module
  order by je.source_module asc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Branch Profitability & Valuation Comparison Report
-- ----------------------------------------------------------------------------
create or replace function public.get_branch_performance_comparison(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null
)
returns table (
  branch_id uuid,
  branch_code text,
  branch_name_ar text,
  total_revenue numeric(18, 4),
  total_expenses numeric(18, 4),
  net_profit numeric(18, 4),
  inventory_value numeric(18, 4),
  posted_entries_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: accounting.reports.read permission is required.' using errcode = '42501';
  end if;

  return query
  with gl_by_branch as (
    select
      l.branch_id as bid,
      coalesce(sum(case when a.account_type_code = 'revenue' then (l.base_credit - l.base_debit) else 0 end), 0)::numeric(18, 4) as rev,
      coalesce(sum(case when a.account_type_code = 'expense' then (l.base_debit - l.base_credit) else 0 end), 0)::numeric(18, 4) as exp,
      count(distinct je.id) as entries_cnt
    from public.journal_entry_lines l
    join public.journal_entries je on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
    join public.accounts a on a.id = l.account_id and a.tenant_id = l.tenant_id
    where l.tenant_id = p_tenant_id
      and je.status in ('posted', 'reversed')
      and (p_from_date is null or je.entry_date >= p_from_date)
      and (p_to_date is null or je.entry_date <= p_to_date)
    group by l.branch_id
  ),
  inv_by_branch as (
    select
      w.branch_id as bid,
      coalesce(sum(ib.total_value), 0)::numeric(18, 4) as inv_val
    from public.inventory_balances ib
    join public.warehouses w on w.id = ib.warehouse_id and w.tenant_id = ib.tenant_id
    where ib.tenant_id = p_tenant_id
    group by w.branch_id
  )
  select
    b.id,
    b.code,
    coalesce(b.name_ar, b.name),
    coalesce(g.rev, 0)::numeric(18, 4),
    coalesce(g.exp, 0)::numeric(18, 4),
    (coalesce(g.rev, 0) - coalesce(g.exp, 0))::numeric(18, 4),
    coalesce(iv.inv_val, 0)::numeric(18, 4),
    coalesce(g.entries_cnt, 0)::bigint
  from public.branches b
  left join gl_by_branch g on g.bid = b.id
  left join inv_by_branch iv on iv.bid = b.id
  where b.tenant_id = p_tenant_id
    and b.is_active = true
  order by b.code asc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Live Executive Dashboard KPIs (100% Real Posted PostgreSQL Data)
-- ----------------------------------------------------------------------------
create or replace function public.get_executive_dashboard_kpis(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns table (
  total_revenue numeric(18, 4),
  total_expenses numeric(18, 4),
  net_profit numeric(18, 4),
  cash_and_bank_balance numeric(18, 4),
  total_receivables numeric(18, 4),
  total_payables numeric(18, 4),
  inventory_value numeric(18, 4),
  low_stock_count bigint,
  pending_drafts_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rev numeric(18, 4) := 0;
  v_exp numeric(18, 4) := 0;
  v_cash numeric(18, 4) := 0;
  v_ar numeric(18, 4) := 0;
  v_ap numeric(18, 4) := 0;
  v_inv numeric(18, 4) := 0;
  v_low bigint := 0;
  v_drafts bigint := 0;
begin
  if auth.uid() is null or not (
    public.is_tenant_member(p_tenant_id)
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized: tenant membership required.' using errcode = '42501';
  end if;

  select
    coalesce(sum(case when a.account_type_code = 'revenue' then (l.base_credit - l.base_debit) else 0 end), 0)::numeric(18, 4),
    coalesce(sum(case when a.account_type_code = 'expense' then (l.base_debit - l.base_credit) else 0 end), 0)::numeric(18, 4)
  into v_rev, v_exp
  from public.journal_entry_lines l
  join public.journal_entries je on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
  join public.accounts a on a.id = l.account_id and a.tenant_id = l.tenant_id
  where l.tenant_id = p_tenant_id
    and je.status in ('posted', 'reversed')
    and (p_from_date is null or je.entry_date >= p_from_date)
    and (p_to_date is null or je.entry_date <= p_to_date)
    and (p_branch_id is null or l.branch_id = p_branch_id);

  with cash_gls as (
    select distinct ta.gl_account_id
    from public.treasury_accounts ta
    where ta.tenant_id = p_tenant_id
      and (p_branch_id is null or ta.branch_id is null or ta.branch_id = p_branch_id)
  )
  select coalesce(sum(l.base_debit - l.base_credit), 0)::numeric(18, 4)
  into v_cash
  from public.journal_entry_lines l
  join public.journal_entries je on je.id = l.journal_entry_id and je.tenant_id = l.tenant_id
  join cash_gls cg on cg.gl_account_id = l.account_id
  where l.tenant_id = p_tenant_id
    and je.status in ('posted', 'reversed')
    and (p_to_date is null or je.entry_date <= p_to_date);

  select
    coalesce(sum(case when ple.party_type = 'customer' then (ple.debit - ple.credit) else 0 end), 0)::numeric(18, 4),
    coalesce(sum(case when ple.party_type = 'supplier' then (ple.credit - ple.debit) else 0 end), 0)::numeric(18, 4)
  into v_ar, v_ap
  from public.party_ledger_entries ple
  where ple.tenant_id = p_tenant_id
    and (p_branch_id is null or ple.branch_id = p_branch_id);

  select
    coalesce(sum(ib.total_value), 0)::numeric(18, 4),
    count(*) filter (where ib.qty_on_hand <= i.min_stock_level)
  into v_inv, v_low
  from public.inventory_balances ib
  join public.warehouses w on w.id = ib.warehouse_id and w.tenant_id = ib.tenant_id
  join public.items i on i.id = ib.item_id and i.tenant_id = ib.tenant_id
  where ib.tenant_id = p_tenant_id
    and (p_branch_id is null or w.branch_id = p_branch_id);

  select
    (select count(*) from public.journal_entries where tenant_id = p_tenant_id and status = 'draft')
    + (select count(*) from public.treasury_vouchers where tenant_id = p_tenant_id and status = 'draft')
    + (select count(*) from public.sales_invoices where tenant_id = p_tenant_id and status = 'draft')
    + (select count(*) from public.purchase_invoices where tenant_id = p_tenant_id and status = 'draft')
    + (select count(*) from public.expense_vouchers where tenant_id = p_tenant_id and status in ('draft', 'approved'))
  into v_drafts;

  return query
  select
    v_rev,
    v_exp,
    (v_rev - v_exp)::numeric(18, 4),
    v_cash,
    v_ar,
    v_ap,
    v_inv,
    coalesce(v_low, 0)::bigint,
    coalesce(v_drafts, 0)::bigint;
end;
$$;

revoke all on function public.get_income_statement(uuid, date, date, uuid) from public, anon;
revoke all on function public.get_balance_sheet(uuid, date, uuid) from public, anon;
revoke all on function public.get_cash_flow_summary(uuid, date, date, uuid) from public, anon;
revoke all on function public.get_branch_performance_comparison(uuid, date, date) from public, anon;
revoke all on function public.get_executive_dashboard_kpis(uuid, date, date, uuid) from public, anon;

grant execute on function public.get_income_statement(uuid, date, date, uuid) to authenticated;
grant execute on function public.get_balance_sheet(uuid, date, uuid) to authenticated;
grant execute on function public.get_cash_flow_summary(uuid, date, date, uuid) to authenticated;
grant execute on function public.get_branch_performance_comparison(uuid, date, date) to authenticated;
grant execute on function public.get_executive_dashboard_kpis(uuid, date, date, uuid) to authenticated;
