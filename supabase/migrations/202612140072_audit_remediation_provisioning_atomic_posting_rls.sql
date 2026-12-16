-- ============================================================================
-- MK ERP — Wave 11 (Milestone 1 Remediation):
--   * Fix Grant Signature Mismatch on reverse_purchase_invoice (Migration 018)
--   * Deprecated Read-Only tenant_members Compatibility View over memberships
--   * 100% ENABLE + FORCE ROW LEVEL SECURITY Across All Public Base Tables
--   * Diagnostic posting_attempts Table
--   * Idempotent provision_tenant(p_tenant_id, p_options) + Existing Tenant Backfill
--   * First-Class stock_adjustment_documents + Atomic Post & Reversal RPCs
--   * Preflight Posting Blocker Validator (preflight_invoice_posting)
--   * Unified Idempotent post_document() Entrypoint
--   * Atomic create_and_post_sales_invoice() & create_and_post_purchase_invoice()
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Corrective Grant Signature on public.reverse_purchase_invoice (Migration 018 fix)
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.reverse_purchase_invoice(uuid,date,text)') is not null then
    execute 'revoke all on function public.reverse_purchase_invoice(uuid, date, text) from public, anon';
    execute 'grant execute on function public.reverse_purchase_invoice(uuid, date, text) to authenticated';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Deprecated Compatibility View: public.tenant_members -> public.memberships
--    Never duplicate membership state; exposes a safe read-only projection.
-- ----------------------------------------------------------------------------
drop view if exists public.tenant_members;
create view public.tenant_members
with (security_invoker = true)
as
select
  m.id,
  m.tenant_id,
  m.user_id,
  m.role_id,
  m.branch_scope,
  m.status,
  (m.status = 'active') as is_active,
  (m.branch_scope = 'all') as all_branches
from public.memberships m;

comment on view public.tenant_members is
  'DEPRECATED compatibility view over public.memberships (security_invoker=true). Always read/write public.memberships directly.';

grant select on public.tenant_members to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Diagnostic Table: public.posting_attempts
-- ----------------------------------------------------------------------------
create table if not exists public.posting_attempts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  document_type text not null,
  document_id uuid,
  action text not null default 'post',
  idempotency_key text,
  succeeded boolean not null default false,
  error_code text,
  error_message text,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_posting_attempts_tenant_created
  on public.posting_attempts (tenant_id, created_at desc);

alter table public.posting_attempts enable row level security;
alter table public.posting_attempts force row level security;

drop policy if exists posting_attempts_tenant_select on public.posting_attempts;
create policy posting_attempts_tenant_select
  on public.posting_attempts
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.memberships m
      where m.tenant_id = posting_attempts.tenant_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

drop policy if exists posting_attempts_tenant_insert on public.posting_attempts;
create policy posting_attempts_tenant_insert
  on public.posting_attempts
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.memberships m
      where m.tenant_id = posting_attempts.tenant_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

-- ----------------------------------------------------------------------------
-- 4. First-Class Stock Adjustment Documents & Atomic Post / Reversal RPCs
-- ----------------------------------------------------------------------------
create table if not exists public.stock_adjustment_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  adjustment_number text not null,
  warehouse_id uuid not null,
  item_id uuid not null,
  movement_date date not null,
  direction text not null check (direction in ('opening_stock', 'adjustment_in', 'adjustment_out')),
  reason_code text not null default 'count_variance'
    check (reason_code in ('opening_balance', 'count_variance', 'damage', 'revaluation', 'other')),
  qty numeric(18, 4) not null check (qty > 0),
  unit_cost numeric(18, 4) not null default 0 check (unit_cost >= 0),
  total_cost numeric(18, 4) not null default 0 check (total_cost >= 0),
  offset_gl_account_id uuid not null,
  notes text,
  status text not null default 'posted' check (status in ('posted', 'reversed')),
  stock_movement_id uuid,
  journal_entry_id uuid,
  reversal_movement_id uuid,
  reversal_journal_entry_id uuid,
  reversal_reason text,
  reversed_by uuid references auth.users(id) on delete set null,
  reversed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint uq_stock_adj_docs_tenant_num unique (tenant_id, adjustment_number),
  constraint fk_stock_adj_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_stock_adj_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict,
  constraint fk_stock_adj_gl foreign key (tenant_id, offset_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_stock_adj_je foreign key (tenant_id, journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict,
  constraint fk_stock_adj_rev_je foreign key (tenant_id, reversal_journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict
);

create index if not exists idx_stock_adj_docs_tenant_date
  on public.stock_adjustment_documents (tenant_id, movement_date desc, created_at desc);

alter table public.stock_adjustment_documents enable row level security;
alter table public.stock_adjustment_documents force row level security;

drop policy if exists stock_adj_docs_tenant_select on public.stock_adjustment_documents;
create policy stock_adj_docs_tenant_select
  on public.stock_adjustment_documents
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.memberships m
      where m.tenant_id = stock_adjustment_documents.tenant_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

create or replace function public.create_and_post_stock_adjustment_doc(
  p_tenant_id uuid,
  p_warehouse_id uuid,
  p_item_id uuid,
  p_movement_date date,
  p_direction text,
  p_qty numeric(18, 4),
  p_unit_cost numeric(18, 4),
  p_offset_gl_account_id uuid,
  p_reason_code text default 'count_variance',
  p_notes text default null
)
returns table (
  document_id uuid,
  adjustment_number text,
  movement_id uuid,
  journal_entry_id uuid,
  entry_number text,
  total_cost numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_dir text := case lower(trim(coalesce(p_direction, '')))
    when 'increase' then 'adjustment_in'
    when 'decrease' then 'adjustment_out'
    else lower(trim(coalesce(p_direction, 'opening_stock')))
  end;
  v_reason text := coalesce(nullif(trim(p_reason_code), ''), 'count_variance');
  v_fy record;
  v_seq bigint;
  v_doc_num text;
  v_doc_id uuid;
  v_post record;
begin
  if v_actor_id is null or not public.has_tenant_permission(p_tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.'
      using errcode = '42501';
  end if;

  if v_reason not in ('opening_balance', 'count_variance', 'damage', 'revaluation', 'other') then
    v_reason := 'other';
  end if;

  select * into v_post
  from public.post_stock_adjustment(
    p_tenant_id,
    p_warehouse_id,
    p_item_id,
    p_movement_date,
    v_dir,
    p_qty,
    p_unit_cost,
    p_offset_gl_account_id,
    p_notes
  );

  select fy.* into v_fy
  from public.fiscal_periods fp
  join public.fiscal_years fy on fy.id = fp.fiscal_year_id and fy.tenant_id = fp.tenant_id
  where fp.tenant_id = p_tenant_id
    and p_movement_date between fp.start_date and fp.end_date
  limit 1;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (p_tenant_id, v_fy.id, 'ADJ', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;

  v_doc_num := format('ADJ-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.stock_adjustment_documents (
    tenant_id, adjustment_number, warehouse_id, item_id, movement_date,
    direction, reason_code, qty, unit_cost, total_cost, offset_gl_account_id,
    notes, status, stock_movement_id, journal_entry_id, created_by
  )
  values (
    p_tenant_id, v_doc_num, p_warehouse_id, p_item_id, p_movement_date,
    v_dir, v_reason, p_qty,
    case when p_qty > 0 then round(v_post.total_cost / p_qty, 4) else coalesce(p_unit_cost, 0) end,
    v_post.total_cost,
    p_offset_gl_account_id,
    p_notes, 'posted', v_post.movement_id, v_post.journal_entry_id, v_actor_id
  )
  returning id into v_doc_id;

  return query
  select v_doc_id, v_doc_num, v_post.movement_id, v_post.journal_entry_id, v_post.entry_number, v_post.total_cost;
end;
$$;

revoke all on function public.create_and_post_stock_adjustment_doc(uuid, uuid, uuid, date, text, numeric, numeric, uuid, text, text) from public, anon;
grant execute on function public.create_and_post_stock_adjustment_doc(uuid, uuid, uuid, date, text, numeric, numeric, uuid, text, text) to authenticated;

create or replace function public.reverse_stock_adjustment_doc(
  p_document_id uuid,
  p_reversal_date date,
  p_reason text default null
)
returns table (
  document_id uuid,
  reversal_movement_id uuid,
  reversal_journal_entry_id uuid,
  reversal_entry_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_doc public.stock_adjustment_documents%rowtype;
  v_opp_dir text;
  v_rev record;
begin
  select * into v_doc
  from public.stock_adjustment_documents
  where id = p_document_id
  for update;

  if v_doc is null then
    raise exception 'Stock adjustment document not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not public.has_tenant_permission(v_doc.tenant_id, 'inventory.movements.post') then
    raise exception 'Unauthorized: inventory.movements.post permission is required.'
      using errcode = '42501';
  end if;

  if v_doc.status <> 'posted' then
    raise exception 'Stock adjustment document (%) is already reversed.', v_doc.adjustment_number
      using errcode = '22023';
  end if;

  v_opp_dir := case
    when v_doc.direction in ('opening_stock', 'adjustment_in') then 'adjustment_out'
    else 'adjustment_in'
  end;

  select * into v_rev
  from public.post_stock_adjustment(
    v_doc.tenant_id,
    v_doc.warehouse_id,
    v_doc.item_id,
    coalesce(p_reversal_date, current_date),
    v_opp_dir,
    v_doc.qty,
    v_doc.unit_cost,
    v_doc.offset_gl_account_id,
    format('عكس مستند تسوية %s: %s', v_doc.adjustment_number, coalesce(nullif(trim(p_reason), ''), 'عكس تسوية مخزنية'))
  );

  update public.stock_adjustment_documents
  set status = 'reversed',
      reversal_movement_id = v_rev.movement_id,
      reversal_journal_entry_id = v_rev.journal_entry_id,
      reversal_reason = coalesce(nullif(trim(p_reason), ''), 'عكس تسوية مخزنية'),
      reversed_by = v_actor_id,
      reversed_at = now()
  where id = v_doc.id;

  return query
  select v_doc.id, v_rev.movement_id, v_rev.journal_entry_id, v_rev.entry_number;
end;
$$;

revoke all on function public.reverse_stock_adjustment_doc(uuid, date, text) from public, anon;
grant execute on function public.reverse_stock_adjustment_doc(uuid, date, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Idempotent Tenant Provisioning RPC: public.provision_tenant()
-- ----------------------------------------------------------------------------
create or replace function public.provision_tenant(
  p_tenant_id uuid,
  p_options jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_tenant public.tenants%rowtype;
  v_is_plat boolean := false;
  v_allowed boolean := false;
  v_hq_branch_id uuid;
  v_year integer := extract(year from current_date)::integer;
  v_fy_id uuid;
  v_month integer;
  v_m_start date;
  v_m_end date;
  v_month_names text[] := array[
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];
  v_gl_inv uuid;
  v_gl_cash uuid;
  v_gl_vat_out uuid;
  v_gl_vat_in uuid;
  v_coa_before integer := 0;
  v_coa_after integer := 0;
  v_coa_inserted integer := 0;
  v_fy_created boolean := false;
  v_wh_created boolean := false;
  v_tax_created boolean := false;
  v_treasury_created boolean := false;
begin
  select * into v_tenant from public.tenants where id = p_tenant_id;
  if v_tenant is null then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is not null then
    select exists (
      select 1 from public.platform_admins pa
      where pa.user_id = v_actor_id and pa.is_active = true
    ) into v_is_plat;

    v_allowed := v_is_plat
      or public.has_tenant_permission(p_tenant_id, 'tenant.settings.manage')
      or exists (
        select 1
        from public.memberships m
        join public.roles r on r.id = m.role_id and r.tenant_id = m.tenant_id
        where m.tenant_id = p_tenant_id
          and m.user_id = v_actor_id
          and m.status = 'active'
          and r.code in ('tenant_admin', 'owner')
      );

    if not v_allowed then
      raise exception 'Unauthorized: tenant owner/admin or platform admin permission is required.'
        using errcode = '42501';
    end if;
  end if;

  -- A. Roles, Permissions, Currencies, UOMs, Leave Types, Module Entitlements, CRM Defaults
  if to_regprocedure('public.provision_tenant_defaults(uuid)') is not null then
    perform public.provision_tenant_defaults(p_tenant_id);
  end if;

  -- Optional Wave 9 / Wave 5 default helpers if present
  if to_regprocedure('public.provision_wave9_tenant_defaults(uuid)') is not null then
    begin
      perform public.provision_wave9_tenant_defaults(p_tenant_id);
    exception when others then null;
    end;
  end if;

  -- B. Headquarters Branch
  select id into v_hq_branch_id
  from public.branches
  where tenant_id = p_tenant_id
  order by is_headquarters desc, created_at asc
  limit 1;

  if v_hq_branch_id is null then
    insert into public.branches (tenant_id, code, name, name_ar, is_headquarters, is_active)
    values (p_tenant_id, 'HQ', 'Headquarters', 'الفرع الرئيسي', true, true)
    returning id into v_hq_branch_id;
  end if;

  -- C. Standard Chart of Accounts (idempotent)
  select count(*) into v_coa_before from public.accounts where tenant_id = p_tenant_id;

  if v_coa_before = 0 then
    if to_regprocedure('public.apply_coa_template_to_tenant(uuid,text)') is not null then
      begin
        perform * from public.apply_coa_template_to_tenant(p_tenant_id, 'mk_standard_ar_eg');
      exception when others then
        null;
      end;
    end if;

    select count(*) into v_coa_after from public.accounts where tenant_id = p_tenant_id;

    -- Fallback minimal operational COA if template copy could not run under system backfill context
    if v_coa_after = 0 then
      insert into public.accounts (
        tenant_id, account_type_code, account_code, account_name_ar, account_name_en,
        normal_balance, financial_statement, is_postable, allow_manual_entries, is_active, is_system_account
      )
      values
        (p_tenant_id, 'asset',     '121100', 'النقدية بالصندوق الرئيسي', 'Main Cashbox',          'debit',  'balance_sheet',    true, true, true, true),
        (p_tenant_id, 'asset',     '121200', 'النقدية بالبنك',           'Bank Account',          'debit',  'balance_sheet',    true, true, true, true),
        (p_tenant_id, 'asset',     '122100', 'العملاء (ذمم مدينة)',      'Accounts Receivable',   'debit',  'balance_sheet',    true, false, true, true),
        (p_tenant_id, 'asset',     '123100', 'مخزون البضاعة',            'Merchandise Inventory', 'debit',  'balance_sheet',    true, false, true, true),
        (p_tenant_id, 'asset',     '124100', 'ضريبة القيمة المضافة مدخلات', 'Input VAT',          'debit',  'balance_sheet',    true, true, true, true),
        (p_tenant_id, 'liability', '221100', 'الموردون (ذمم دائنة)',     'Accounts Payable',      'credit', 'balance_sheet',    true, false, true, true),
        (p_tenant_id, 'liability', '223100', 'ضريبة القيمة المضافة مخرجات', 'Output VAT',         'credit', 'balance_sheet',    true, true, true, true),
        (p_tenant_id, 'equity',    '311100', 'رأس المال والأرصدة الافتتاحية', 'Capital & Opening', 'credit', 'balance_sheet',  true, true, true, true),
        (p_tenant_id, 'revenue',   '411100', 'إيرادات المبيعات',         'Sales Revenue',         'credit', 'income_statement', true, true, true, true),
        (p_tenant_id, 'expense',   '312100', 'تكلفة البضاعة المباعة',    'Cost of Goods Sold',    'debit',  'income_statement', true, true, true, true),
        (p_tenant_id, 'expense',   '321700', 'مصروفات تشغيلية وعمومية',  'Operating Expenses',    'debit',  'income_statement', true, true, true, true)
      on conflict (tenant_id, account_code) do nothing;
    end if;

    select count(*) into v_coa_after from public.accounts where tenant_id = p_tenant_id;
    v_coa_inserted := greatest(v_coa_after - v_coa_before, 0);
  end if;

  -- D. Current-Year Open Fiscal Year & 12 Monthly Periods
  if not exists (select 1 from public.fiscal_years where tenant_id = p_tenant_id) then
    insert into public.fiscal_years (tenant_id, code, name_ar, start_date, end_date, status)
    values (
      p_tenant_id,
      v_year::text,
      format('السنة المالية %s', v_year),
      make_date(v_year, 1, 1),
      make_date(v_year, 12, 31),
      'open'
    )
    on conflict (tenant_id, code) do nothing
    returning id into v_fy_id;

    if v_fy_id is not null then
      for v_month in 1..12 loop
        v_m_start := make_date(v_year, v_month, 1);
        v_m_end := (v_m_start + interval '1 month - 1 day')::date;
        insert into public.fiscal_periods (
          tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status
        )
        values (
          p_tenant_id, v_fy_id, v_month,
          format('%s %s', v_month_names[v_month], v_year),
          v_m_start, v_m_end, 'open'
        )
        on conflict (tenant_id, fiscal_year_id, period_number) do nothing;
      end loop;
      v_fy_created := true;
    end if;
  end if;

  -- Resolve canonical GL account IDs for operational defaults
  select id into v_gl_inv
  from public.accounts
  where tenant_id = p_tenant_id and is_postable = true and is_active = true
    and (account_code in ('123100', '1301', '1231') or account_name_ar like '%مخزون%')
  order by case when account_code = '123100' then 0 when account_code = '1301' then 1 else 2 end, account_code
  limit 1;

  select id into v_gl_cash
  from public.accounts
  where tenant_id = p_tenant_id and is_postable = true and is_active = true
    and account_type_code = 'asset'
    and (account_code in ('121100', '1101', '1211') or account_name_ar like '%صندوق%' or account_name_ar like '%نقد%')
  order by case when account_code = '121100' then 0 when account_code = '1101' then 1 else 2 end, account_code
  limit 1;

  select id into v_gl_vat_out
  from public.accounts
  where tenant_id = p_tenant_id and is_postable = true and is_active = true
    and account_type_code = 'liability'
    and (account_code in ('223100', '2201') or account_name_ar like '%مخرجات%' or account_name_ar like '%القيمة المضافة%')
  order by case when account_code = '223100' then 0 when account_code = '2201' then 1 else 2 end, account_code
  limit 1;

  select id into v_gl_vat_in
  from public.accounts
  where tenant_id = p_tenant_id and is_postable = true and is_active = true
    and account_type_code = 'asset'
    and (account_code in ('124100', '1401') or account_name_ar like '%مدخلات%' or account_name_ar like '%القيمة المضافة%')
  order by case when account_code = '124100' then 0 when account_code = '1401' then 1 else 2 end, account_code
  limit 1;

  -- E. Main Warehouse
  if not exists (select 1 from public.warehouses where tenant_id = p_tenant_id) then
    insert into public.warehouses (
      tenant_id, branch_id, code, name_ar, name_en, inventory_gl_account_id, allow_negative_stock, is_active
    )
    values (
      p_tenant_id, v_hq_branch_id, 'MAIN', 'المستودع الرئيسي', 'Main Warehouse',
      v_gl_inv, false, true
    )
    on conflict (tenant_id, code) do nothing;
    v_wh_created := true;
  end if;

  -- F. Standard Egyptian Tax Rates (VAT 14% & Exempt 0%)
  if not exists (select 1 from public.tax_rates where tenant_id = p_tenant_id) then
    insert into public.tax_rates (
      tenant_id, code, name_ar, name_en, rate_percent,
      output_tax_gl_account_id, input_tax_gl_account_id, is_default, is_active
    )
    values
      (p_tenant_id, 'VAT14', 'ضريبة القيمة المضافة 14%', 'VAT 14%', 14.00, v_gl_vat_out, v_gl_vat_in, true, true),
      (p_tenant_id, 'EXEMPT', 'معفى من الضريبة 0%', 'Tax Exempt 0%', 0.00, v_gl_vat_out, v_gl_vat_in, false, true)
    on conflict (tenant_id, code) do nothing;
    v_tax_created := true;
  end if;

  -- G. Main Treasury Cashbox
  if v_gl_cash is not null
     and not exists (select 1 from public.treasury_accounts where tenant_id = p_tenant_id) then
    insert into public.treasury_accounts (
      tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en, currency_code, is_active
    )
    values (
      p_tenant_id, v_hq_branch_id, v_gl_cash, 'cashbox', 'CSH-MAIN',
      'الخزينة الرئيسية', 'Main Cashbox',
      upper(coalesce(nullif(v_tenant.currency_code, ''), 'EGP')), true
    )
    on conflict (tenant_id, code) do nothing;
    v_treasury_created := true;
  end if;

  return jsonb_build_object(
    'tenant_id', p_tenant_id,
    'coa_inserted', v_coa_inserted,
    'fiscal_year_created', v_fy_created,
    'warehouse_created', v_wh_created,
    'tax_rates_created', v_tax_created,
    'treasury_created', v_treasury_created
  );
end;
$$;

revoke all on function public.provision_tenant(uuid, jsonb) from public, anon;
grant execute on function public.provision_tenant(uuid, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Preflight Invoice Posting Blocker Validator
-- ----------------------------------------------------------------------------
create or replace function public.preflight_invoice_posting(
  p_tenant_id uuid,
  p_document_type text,
  p_branch_id uuid,
  p_warehouse_id uuid,
  p_invoice_date date,
  p_party_id uuid,
  p_lines jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_blockers jsonb := '[]'::jsonb;
  v_period record;
  v_line jsonb;
  v_idx integer := 0;
  v_item_id uuid;
  v_qty numeric(18, 4);
  v_item record;
  v_bal numeric(18, 4);
  v_allow_neg boolean := false;
begin
  if v_actor_id is null or not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = v_actor_id and m.status = 'active'
  ) then
    raise exception 'Unauthorized preflight check.' using errcode = '42501';
  end if;

  if p_party_id is null then
    v_blockers := v_blockers || jsonb_build_object(
      'code', 'MISSING_PARTY',
      'field', 'party_id',
      'message_ar', case when p_document_type = 'sales' then 'يجب اختيار العميل قبل الترحيل.' else 'يجب اختيار المورد قبل الترحيل.' end
    );
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_invoice_date between fp.start_date and fp.end_date
  limit 1;

  if v_period is null or v_period.status <> 'open' then
    v_blockers := v_blockers || jsonb_build_object(
      'code', 'CLOSED_FISCAL_PERIOD',
      'field', 'invoice_date',
      'message_ar', format('التاريخ (%s) لا يقع داخل فترة مالية مفتوحة.', coalesce(p_invoice_date::text, '—')),
      'action_href', '/accounting/fiscal-years',
      'action_label', 'إدارة الفترات المالية'
    );
  end if;

  if p_warehouse_id is not null then
    select allow_negative_stock into v_allow_neg
    from public.warehouses where id = p_warehouse_id and tenant_id = p_tenant_id;
  end if;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_idx := v_idx + 1;
    v_item_id := nullif(v_line ->> 'item_id', '')::uuid;
    v_qty := coalesce((v_line ->> 'qty')::numeric, 0);

    if v_item_id is not null and v_qty > 0 then
      select id, sku, name_ar, item_type into v_item
      from public.items
      where id = v_item_id and tenant_id = p_tenant_id;

      if v_item is not null and v_item.item_type = 'stocked' then
        if p_warehouse_id is null then
          v_blockers := v_blockers || jsonb_build_object(
            'code', 'WAREHOUSE_REQUIRED',
            'field', 'warehouse_id',
            'line_no', v_idx,
            'message_ar', format('السطر %s (%s): يجب تحديد المستودع لأن الصنف مخزني.', v_idx, v_item.name_ar),
            'action_href', '/inventory/warehouses',
            'action_label', 'المستودعات'
          );
        elsif p_document_type = 'sales' and not coalesce(v_allow_neg, false) then
          select coalesce(qty_on_hand, 0) into v_bal
          from public.inventory_balances
          where tenant_id = p_tenant_id
            and warehouse_id = p_warehouse_id
            and item_id = v_item_id;

          v_bal := coalesce(v_bal, 0);
          if v_bal < v_qty then
            v_blockers := v_blockers || jsonb_build_object(
              'code', 'INSUFFICIENT_STOCK',
              'field', format('lines.%s.qty', v_idx - 1),
              'line_no', v_idx,
              'available_qty', v_bal,
              'requested_qty', v_qty,
              'message_ar', format('السطر %s (%s): الرصيد المتاح %s أقل من الكمية المطلوبة %s.', v_idx, v_item.name_ar, v_bal, v_qty),
              'action_href', format('/inventory/warehouses?item=%s&warehouse=%s', v_item_id, p_warehouse_id),
              'action_label', 'إدخال رصيد مخزني'
            );
          end if;
        end if;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', jsonb_array_length(v_blockers) = 0,
    'blockers', v_blockers
  );
end;
$$;

revoke all on function public.preflight_invoice_posting(uuid, text, uuid, uuid, date, uuid, jsonb) from public, anon;
grant execute on function public.preflight_invoice_posting(uuid, text, uuid, uuid, date, uuid, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Unified Idempotent post_document() Entrypoint + Attempt Logger
-- ----------------------------------------------------------------------------
create or replace function public.post_document(
  p_document_type text,
  p_document_id uuid,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_tenant_id uuid;
  v_status text;
  v_doc_num text;
  v_je_id uuid;
  v_je_num text;
  v_s record;
  v_p record;
  v_j record;
  v_t record;
  v_e record;
begin
  case p_document_type
    when 'sales_invoice' then
      select tenant_id, status, invoice_number, journal_entry_id
        into v_tenant_id, v_status, v_doc_num, v_je_id
      from public.sales_invoices where id = p_document_id;
      if v_tenant_id is null then
        raise exception 'Sales invoice not found.' using errcode = 'P0002';
      end if;
      if v_status = 'posted' then
        return jsonb_build_object(
          'already_posted', true, 'document_type', p_document_type,
          'document_id', p_document_id, 'document_number', v_doc_num,
          'journal_entry_id', v_je_id
        );
      end if;
      select * into v_s from public.post_sales_invoice(p_document_id);
      v_doc_num := v_s.invoice_number;
      v_je_id := v_s.journal_entry_id;
      v_je_num := v_s.journal_entry_number;

    when 'purchase_invoice' then
      select tenant_id, status, invoice_number, journal_entry_id
        into v_tenant_id, v_status, v_doc_num, v_je_id
      from public.purchase_invoices where id = p_document_id;
      if v_tenant_id is null then
        raise exception 'Purchase invoice not found.' using errcode = 'P0002';
      end if;
      if v_status = 'posted' then
        return jsonb_build_object(
          'already_posted', true, 'document_type', p_document_type,
          'document_id', p_document_id, 'document_number', v_doc_num,
          'journal_entry_id', v_je_id
        );
      end if;
      select * into v_p from public.post_purchase_invoice(p_document_id);
      v_doc_num := v_p.invoice_number;
      v_je_id := v_p.journal_entry_id;
      v_je_num := v_p.journal_entry_number;

    when 'journal_entry' then
      select tenant_id, status, entry_number, id
        into v_tenant_id, v_status, v_doc_num, v_je_id
      from public.journal_entries where id = p_document_id;
      if v_tenant_id is null then
        raise exception 'Journal entry not found.' using errcode = 'P0002';
      end if;
      if v_status = 'posted' then
        return jsonb_build_object(
          'already_posted', true, 'document_type', p_document_type,
          'document_id', p_document_id, 'document_number', v_doc_num,
          'journal_entry_id', v_je_id
        );
      end if;
      select * into v_j from public.post_journal_entry(p_document_id);
      v_doc_num := v_j.entry_number;
      v_je_id := p_document_id;
      v_je_num := v_j.entry_number;

    when 'treasury_voucher' then
      select tenant_id, status, voucher_number, journal_entry_id
        into v_tenant_id, v_status, v_doc_num, v_je_id
      from public.treasury_vouchers where id = p_document_id;
      if v_tenant_id is null then
        raise exception 'Treasury voucher not found.' using errcode = 'P0002';
      end if;
      if v_status = 'posted' then
        return jsonb_build_object(
          'already_posted', true, 'document_type', p_document_type,
          'document_id', p_document_id, 'document_number', v_doc_num,
          'journal_entry_id', v_je_id
        );
      end if;
      select * into v_t from public.post_treasury_voucher(p_document_id);
      v_doc_num := coalesce(to_jsonb(v_t) ->> 'voucher_number', v_doc_num);
      v_je_id := coalesce((to_jsonb(v_t) ->> 'journal_entry_id')::uuid, v_je_id);
      v_je_num := to_jsonb(v_t) ->> 'journal_entry_number';

    when 'expense_voucher' then
      select tenant_id, status, voucher_number, journal_entry_id
        into v_tenant_id, v_status, v_doc_num, v_je_id
      from public.expense_vouchers where id = p_document_id;
      if v_tenant_id is null then
        raise exception 'Expense voucher not found.' using errcode = 'P0002';
      end if;
      if v_status = 'posted' then
        return jsonb_build_object(
          'already_posted', true, 'document_type', p_document_type,
          'document_id', p_document_id, 'document_number', v_doc_num,
          'journal_entry_id', v_je_id
        );
      end if;
      select * into v_e from public.post_expense_voucher(p_document_id);
      v_doc_num := coalesce(to_jsonb(v_e) ->> 'voucher_number', v_doc_num);
      v_je_id := coalesce((to_jsonb(v_e) ->> 'journal_entry_id')::uuid, v_je_id);
      v_je_num := to_jsonb(v_e) ->> 'journal_entry_number';

    else
      raise exception 'Unsupported document_type for post_document: %', p_document_type
        using errcode = '22023';
  end case;

  insert into public.posting_attempts (
    tenant_id, document_type, document_id, action, idempotency_key, succeeded, actor_id
  )
  values (
    v_tenant_id, p_document_type, p_document_id, 'post', p_idempotency_key, true, v_actor_id
  );

  return jsonb_build_object(
    'already_posted', false,
    'document_type', p_document_type,
    'document_id', p_document_id,
    'document_number', v_doc_num,
    'journal_entry_id', v_je_id,
    'journal_entry_number', v_je_num
  );
end;
$$;

revoke all on function public.post_document(text, uuid, text) from public, anon;
grant execute on function public.post_document(text, uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Atomic Create-and-Post Sales & Purchase Invoice RPCs (Zero Orphan Drafts)
-- ----------------------------------------------------------------------------
create or replace function public.create_and_post_sales_invoice(
  p_header jsonb,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_tenant_id uuid := nullif(p_header ->> 'tenant_id', '')::uuid;
  v_inv_id uuid;
  v_line jsonb;
  v_idx integer := 0;
  v_qty numeric(18, 4);
  v_price numeric(18, 4);
  v_disc numeric(18, 4);
  v_tax_rate numeric(6, 2);
  v_net numeric(18, 4);
  v_tax numeric(18, 4);
  v_total numeric(18, 4);
  v_subtotal numeric(18, 4) := 0;
  v_disc_total numeric(18, 4) := 0;
  v_tax_total numeric(18, 4) := 0;
  v_grand_total numeric(18, 4) := 0;
  v_post record;
begin
  if v_actor_id is null
     or v_tenant_id is null
     or not public.has_tenant_permission(v_tenant_id, 'sales.create')
     or not public.has_tenant_permission(v_tenant_id, 'sales.post') then
    raise exception 'Unauthorized: sales.create and sales.post permissions are required.'
      using errcode = '42501';
  end if;

  if jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 then
    raise exception 'Sales invoice must contain at least one positive line.'
      using errcode = '22023';
  end if;

  insert into public.sales_invoices (
    tenant_id, document_type, payment_mode, invoice_date, due_date,
    customer_id, branch_id, warehouse_id,
    receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id,
    cogs_gl_account_id, inventory_gl_account_id,
    reference_number, notes, status, created_by
  )
  values (
    v_tenant_id,
    coalesce(nullif(p_header ->> 'document_type', ''), 'invoice'),
    coalesce(nullif(p_header ->> 'payment_mode', ''), 'credit'),
    (p_header ->> 'invoice_date')::date,
    (p_header ->> 'due_date')::date,
    (p_header ->> 'customer_id')::uuid,
    nullif(p_header ->> 'branch_id', '')::uuid,
    nullif(p_header ->> 'warehouse_id', '')::uuid,
    (p_header ->> 'receivable_gl_account_id')::uuid,
    (p_header ->> 'sales_gl_account_id')::uuid,
    nullif(p_header ->> 'tax_gl_account_id', '')::uuid,
    nullif(p_header ->> 'cogs_gl_account_id', '')::uuid,
    nullif(p_header ->> 'inventory_gl_account_id', '')::uuid,
    nullif(p_header ->> 'reference_number', ''),
    nullif(p_header ->> 'notes', ''),
    'draft',
    v_actor_id
  )
  returning id into v_inv_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_idx := v_idx + 1;
    v_qty := round(coalesce((v_line ->> 'qty')::numeric, 0), 4);
    v_price := round(coalesce((v_line ->> 'unit_amount')::numeric, 0), 4);
    v_disc := round(coalesce((v_line ->> 'discount_amount')::numeric, 0), 4);
    v_tax_rate := round(coalesce((v_line ->> 'tax_rate')::numeric, 0), 2);
    v_net := greatest(round(v_qty * v_price - v_disc, 4), 0);
    v_tax := round(v_net * v_tax_rate / 100.0, 4);
    v_total := round(v_net + v_tax, 4);

    v_subtotal := v_subtotal + round(v_qty * v_price, 4);
    v_disc_total := v_disc_total + v_disc;
    v_tax_total := v_tax_total + v_tax;
    v_grand_total := v_grand_total + v_total;

    insert into public.sales_invoice_lines (
      tenant_id, sales_invoice_id, line_number, item_id, description,
      qty, unit_price, discount_amount, tax_rate,
      line_subtotal, line_tax, line_total, cost_center_id
    )
    values (
      v_tenant_id, v_inv_id, v_idx,
      (v_line ->> 'item_id')::uuid,
      nullif(v_line ->> 'description', ''),
      v_qty, v_price, v_disc, v_tax_rate,
      v_net, v_tax, v_total,
      nullif(v_line ->> 'cost_center_id', '')::uuid
    );
  end loop;

  update public.sales_invoices
  set subtotal = v_subtotal,
      discount_total = v_disc_total,
      tax_total = v_tax_total,
      grand_total = v_grand_total
  where id = v_inv_id;

  -- Executes inside the exact same transaction; any exception rolls back the draft too!
  select * into v_post from public.post_sales_invoice(v_inv_id);

  return jsonb_build_object(
    'invoice_id', v_post.invoice_id,
    'invoice_number', v_post.invoice_number,
    'journal_entry_id', v_post.journal_entry_id,
    'journal_entry_number', v_post.journal_entry_number,
    'grand_total', v_post.grand_total,
    'total_cogs', v_post.total_cogs
  );
end;
$$;

revoke all on function public.create_and_post_sales_invoice(jsonb, jsonb) from public, anon;
grant execute on function public.create_and_post_sales_invoice(jsonb, jsonb) to authenticated;

create or replace function public.create_and_post_purchase_invoice(
  p_header jsonb,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_tenant_id uuid := nullif(p_header ->> 'tenant_id', '')::uuid;
  v_inv_id uuid;
  v_line jsonb;
  v_idx integer := 0;
  v_qty numeric(18, 4);
  v_cost numeric(18, 4);
  v_disc numeric(18, 4);
  v_tax_rate numeric(6, 2);
  v_net numeric(18, 4);
  v_tax numeric(18, 4);
  v_total numeric(18, 4);
  v_subtotal numeric(18, 4) := 0;
  v_disc_total numeric(18, 4) := 0;
  v_tax_total numeric(18, 4) := 0;
  v_grand_total numeric(18, 4) := 0;
  v_post record;
begin
  if v_actor_id is null
     or v_tenant_id is null
     or not public.has_tenant_permission(v_tenant_id, 'purchases.create')
     or not public.has_tenant_permission(v_tenant_id, 'purchases.post') then
    raise exception 'Unauthorized: purchases.create and purchases.post permissions are required.'
      using errcode = '42501';
  end if;

  if jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 then
    raise exception 'Purchase invoice must contain at least one positive line.'
      using errcode = '22023';
  end if;

  insert into public.purchase_invoices (
    tenant_id, supplier_invoice_number, document_type, payment_mode,
    invoice_date, due_date, supplier_id, branch_id, warehouse_id,
    payable_gl_account_id, inventory_gl_account_id, tax_gl_account_id,
    notes, status, created_by
  )
  values (
    v_tenant_id,
    nullif(p_header ->> 'supplier_invoice_number', ''),
    coalesce(nullif(p_header ->> 'document_type', ''), 'invoice'),
    coalesce(nullif(p_header ->> 'payment_mode', ''), 'credit'),
    (p_header ->> 'invoice_date')::date,
    (p_header ->> 'due_date')::date,
    (p_header ->> 'supplier_id')::uuid,
    nullif(p_header ->> 'branch_id', '')::uuid,
    nullif(p_header ->> 'warehouse_id', '')::uuid,
    (p_header ->> 'payable_gl_account_id')::uuid,
    (p_header ->> 'inventory_gl_account_id')::uuid,
    nullif(p_header ->> 'tax_gl_account_id', '')::uuid,
    nullif(p_header ->> 'notes', ''),
    'draft',
    v_actor_id
  )
  returning id into v_inv_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_idx := v_idx + 1;
    v_qty := round(coalesce((v_line ->> 'qty')::numeric, 0), 4);
    v_cost := round(coalesce((v_line ->> 'unit_amount')::numeric, 0), 4);
    v_disc := round(coalesce((v_line ->> 'discount_amount')::numeric, 0), 4);
    v_tax_rate := round(coalesce((v_line ->> 'tax_rate')::numeric, 0), 2);
    v_net := greatest(round(v_qty * v_cost - v_disc, 4), 0);
    v_tax := round(v_net * v_tax_rate / 100.0, 4);
    v_total := round(v_net + v_tax, 4);

    v_subtotal := v_subtotal + round(v_qty * v_cost, 4);
    v_disc_total := v_disc_total + v_disc;
    v_tax_total := v_tax_total + v_tax;
    v_grand_total := v_grand_total + v_total;

    insert into public.purchase_invoice_lines (
      tenant_id, purchase_invoice_id, line_number, item_id, description,
      qty, unit_cost, discount_amount, tax_rate,
      line_subtotal, line_tax, line_total, cost_center_id
    )
    values (
      v_tenant_id, v_inv_id, v_idx,
      (v_line ->> 'item_id')::uuid,
      nullif(v_line ->> 'description', ''),
      v_qty, v_cost, v_disc, v_tax_rate,
      v_net, v_tax, v_total,
      nullif(v_line ->> 'cost_center_id', '')::uuid
    );
  end loop;

  update public.purchase_invoices
  set subtotal = v_subtotal,
      discount_total = v_disc_total,
      tax_total = v_tax_total,
      grand_total = v_grand_total
  where id = v_inv_id;

  select * into v_post from public.post_purchase_invoice(v_inv_id);

  return jsonb_build_object(
    'invoice_id', v_post.invoice_id,
    'invoice_number', v_post.invoice_number,
    'journal_entry_id', v_post.journal_entry_id,
    'journal_entry_number', v_post.journal_entry_number,
    'grand_total', v_post.grand_total
  );
end;
$$;

revoke all on function public.create_and_post_purchase_invoice(jsonb, jsonb) from public, anon;
grant execute on function public.create_and_post_purchase_invoice(jsonb, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. 100% ENABLE + FORCE ROW LEVEL SECURITY Across All Public Base Tables
--    + Explicit Classification Comments on Platform/Global Reference Tables
-- ----------------------------------------------------------------------------
do $$
declare
  v_tbl record;
begin
  for v_tbl in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relispartition
  loop
    execute format('alter table public.%I enable row level security', v_tbl.relname);
    execute format('alter table public.%I force row level security', v_tbl.relname);
  end loop;
end $$;

do $$
declare
  v_global text[] := array[
    'subscription_plans', 'permissions', 'account_types',
    'coa_templates', 'coa_template_accounts', 'platform_admins',
    'platform_provider_profile', 'webhook_events', 'plan_module_catalog'
  ];
  v_name text;
begin
  foreach v_name in array v_global loop
    if to_regclass(format('public.%I', v_name)) is not null then
      execute format(
        'comment on table public.%I is %L',
        v_name,
        'Global/Platform reference or system table with FORCE RLS enabled; scoped by explicit platform/read-only policies.'
      );
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 10. Idempotent Backfill for Existing Tenants Missing Core Operational Setup
-- ----------------------------------------------------------------------------
do $$
declare
  v_t record;
begin
  for v_t in
    select t.id
    from public.tenants t
    where t.is_active = true
      and (
        not exists (select 1 from public.fiscal_years fy where fy.tenant_id = t.id)
        or not exists (select 1 from public.warehouses w where w.tenant_id = t.id)
        or not exists (select 1 from public.tax_rates tr where tr.tenant_id = t.id)
        or not exists (select 1 from public.accounts a where a.tenant_id = t.id)
      )
  loop
    perform public.provision_tenant(v_t.id, jsonb_build_object('backfill', true));
  end loop;
end $$;
