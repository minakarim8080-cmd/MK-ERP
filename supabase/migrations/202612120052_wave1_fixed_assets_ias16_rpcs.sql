-- ============================================================================
-- MK ERP — Specialized Modules Wave 1: Fixed Assets Engine (IAS 16)
-- Migration 0052: Categories, Capitalization, Period Depreciation & Disposal
-- ============================================================================

-- 1. Create / Update Fixed Asset Category
create or replace function public.upsert_fixed_asset_category(
  p_tenant_id uuid,
  p_category_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_depreciation_method text default 'straight_line',
  p_useful_life_months integer default 60,
  p_declining_rate_pct numeric default 25.00,
  p_asset_gl_account_id uuid default null,
  p_accum_depr_gl_account_id uuid default null,
  p_depr_expense_gl_account_id uuid default null,
  p_disposal_gain_loss_gl_account_id uuid default null,
  p_is_active boolean default true
)
returns public.fixed_asset_categories
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_row public.fixed_asset_categories%rowtype;
  v_needed integer := 3;
  v_valid integer := 0;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'accounting.assets.manage') then
    raise exception 'Unauthorized: accounting.assets.manage permission required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 then
    raise exception 'Category code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_asset_gl_account_id is null or p_accum_depr_gl_account_id is null or p_depr_expense_gl_account_id is null then
    raise exception 'Asset, Accumulated Depreciation, and Depreciation Expense GL accounts are required.'
      using errcode = '22023';
  end if;

  if p_asset_gl_account_id = p_accum_depr_gl_account_id
     or p_accum_depr_gl_account_id = p_depr_expense_gl_account_id then
    raise exception 'Asset, Accumulated Depreciation, and Depreciation Expense GL accounts must be distinct.'
      using errcode = '22023';
  end if;

  if p_disposal_gain_loss_gl_account_id is not null then
    v_needed := (
      select count(distinct x) from unnest(array[
        p_asset_gl_account_id, p_accum_depr_gl_account_id,
        p_depr_expense_gl_account_id, p_disposal_gain_loss_gl_account_id
      ]) x
    );
  else
    v_needed := (
      select count(distinct x) from unnest(array[
        p_asset_gl_account_id, p_accum_depr_gl_account_id, p_depr_expense_gl_account_id
      ]) x
    );
  end if;

  select count(*) into v_valid
  from public.accounts a
  where a.tenant_id = p_tenant_id
    and a.is_active = true
    and a.is_postable = true
    and a.id in (
      p_asset_gl_account_id,
      p_accum_depr_gl_account_id,
      p_depr_expense_gl_account_id,
      coalesce(p_disposal_gain_loss_gl_account_id, p_asset_gl_account_id)
    );

  if v_valid <> v_needed then
    raise exception 'All category GL accounts must belong to the tenant and be active postable accounts.'
      using errcode = '22023';
  end if;

  if p_category_id is null then
    insert into public.fixed_asset_categories (
      tenant_id, code, name_ar, name_en, depreciation_method,
      useful_life_months, declining_rate_pct,
      asset_gl_account_id, accum_depr_gl_account_id,
      depr_expense_gl_account_id, disposal_gain_loss_gl_account_id, is_active
    )
    values (
      p_tenant_id, v_code, v_name_ar, v_name_en, coalesce(p_depreciation_method, 'straight_line'),
      p_useful_life_months, coalesce(p_declining_rate_pct, 25.00),
      p_asset_gl_account_id, p_accum_depr_gl_account_id,
      p_depr_expense_gl_account_id, p_disposal_gain_loss_gl_account_id, coalesce(p_is_active, true)
    )
    returning * into v_row;
  else
    update public.fixed_asset_categories
    set
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      depreciation_method = coalesce(p_depreciation_method, depreciation_method),
      useful_life_months = coalesce(p_useful_life_months, useful_life_months),
      declining_rate_pct = coalesce(p_declining_rate_pct, declining_rate_pct),
      asset_gl_account_id = p_asset_gl_account_id,
      accum_depr_gl_account_id = p_accum_depr_gl_account_id,
      depr_expense_gl_account_id = p_depr_expense_gl_account_id,
      disposal_gain_loss_gl_account_id = p_disposal_gain_loss_gl_account_id,
      is_active = coalesce(p_is_active, is_active),
      updated_at = now()
    where id = p_category_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Asset category not found.' using errcode = 'P0002';
    end if;
  end if;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'tenant', 'accounting.asset_category_upserted',
    'fixed_asset_category', v_row.id,
    jsonb_build_object('code', v_row.code, 'method', v_row.depreciation_method, 'life_months', v_row.useful_life_months)
  );

  return v_row;
end;
$$;

-- 2. Register & Capitalize Fixed Asset (optionally posting acquisition JE)
create or replace function public.create_or_activate_fixed_asset(
  p_tenant_id uuid,
  p_category_id uuid,
  p_branch_id uuid,
  p_cost_center_id uuid default null,
  p_asset_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_serial_number text default null,
  p_location_details text default null,
  p_acquisition_date date default current_date,
  p_in_service_date date default current_date,
  p_purchase_cost numeric default 0,
  p_salvage_value numeric default 0,
  p_opening_accum_depreciation numeric default 0,
  p_depreciation_method text default null,
  p_useful_life_months integer default null,
  p_declining_rate_pct numeric default null,
  p_post_acquisition_entry boolean default false,
  p_funding_gl_account_id uuid default null,
  p_notes text default null
)
returns public.fixed_assets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_cat public.fixed_asset_categories%rowtype;
  v_code text := upper(trim(coalesce(p_asset_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_cost numeric(18, 4) := round(coalesce(p_purchase_cost, 0), 4);
  v_salvage numeric(18, 4) := round(coalesce(p_salvage_value, 0), 4);
  v_open_depr numeric(18, 4) := round(coalesce(p_opening_accum_depreciation, 0), 4);
  v_nbv numeric(18, 4);
  v_base_curr text := 'EGP';
  v_je_id uuid := null;
  v_asset public.fixed_assets%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'accounting.assets.manage') then
    raise exception 'Unauthorized: accounting.assets.manage permission required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is null or not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized or missing branch.' using errcode = '42501';
  end if;

  select * into v_cat
  from public.fixed_asset_categories c
  where c.id = p_category_id and c.tenant_id = p_tenant_id and c.is_active = true;

  if not found then
    raise exception 'Active fixed asset category not found.' using errcode = 'P0002';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 or v_cost <= 0 then
    raise exception 'Asset code, Arabic name, and positive purchase cost are required.'
      using errcode = '22023';
  end if;

  if p_in_service_date < p_acquisition_date then
    raise exception 'In-service date cannot precede acquisition date.' using errcode = '22023';
  end if;

  if v_salvage < 0 or v_open_depr < 0 or (v_salvage + v_open_depr > v_cost) then
    raise exception 'Salvage value plus opening accumulated depreciation cannot exceed purchase cost.'
      using errcode = '22023';
  end if;

  if p_cost_center_id is not null and not exists (
    select 1 from public.cost_centers cc
    where cc.id = p_cost_center_id and cc.tenant_id = p_tenant_id and cc.is_active = true
  ) then
    raise exception 'Selected cost center is invalid or inactive.' using errcode = '22023';
  end if;

  v_nbv := round(v_cost - v_open_depr, 4);

  if coalesce(p_post_acquisition_entry, false) then
    if not public.has_tenant_permission(p_tenant_id, 'accounting.journals.post') then
      raise exception 'Unauthorized: accounting.journals.post required to capitalize asset to GL.'
        using errcode = '42501';
    end if;

    if v_open_depr <> 0 then
      raise exception 'Opening accumulated depreciation must be 0 when posting an acquisition journal.'
        using errcode = '22023';
    end if;

    if p_funding_gl_account_id is null or not exists (
      select 1 from public.accounts a
      where a.id = p_funding_gl_account_id and a.tenant_id = p_tenant_id
        and a.is_active = true and a.is_postable = true
    ) then
      raise exception 'Valid active funding/supplier GL account is required for acquisition journal.'
        using errcode = '22023';
    end if;

    select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
    from public.tenants where id = p_tenant_id;

    insert into public.journal_entries (
      tenant_id, entry_date, description, reference_number, source_module, created_by
    )
    values (
      p_tenant_id,
      p_acquisition_date,
      format('رسملة واقتناء أصل ثابت: %s (%s)', v_name_ar, v_code),
      format('FA-ACQ-%s', v_code),
      'fixed_assets',
      v_actor
    )
    returning id into v_je_id;

    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values
      (p_tenant_id, v_je_id, 1, v_cat.asset_gl_account_id, p_branch_id, p_cost_center_id,
       format('قيمة اقتناء الأصل %s', v_name_ar), v_base_curr, 1, v_cost, 0, v_cost, 0),
      (p_tenant_id, v_je_id, 2, p_funding_gl_account_id, p_branch_id, p_cost_center_id,
       format('مقابل اقتناء الأصل %s', v_name_ar), v_base_curr, 1, 0, v_cost, 0, v_cost);

    perform public.post_journal_entry(v_je_id);
  end if;

  insert into public.fixed_assets (
    tenant_id, category_id, branch_id, cost_center_id, asset_code, name_ar, name_en,
    serial_number, location_details, acquisition_date, in_service_date,
    purchase_cost, salvage_value, opening_accum_depreciation,
    depreciation_method, useful_life_months, declining_rate_pct,
    posted_depreciation_total, net_book_value,
    asset_gl_account_id, accum_depr_gl_account_id,
    depr_expense_gl_account_id, disposal_gain_loss_gl_account_id,
    acquisition_journal_entry_id, status, notes, created_by
  )
  values (
    p_tenant_id, v_cat.id, p_branch_id, p_cost_center_id, v_code, v_name_ar, v_name_en,
    nullif(trim(coalesce(p_serial_number, '')), ''),
    nullif(trim(coalesce(p_location_details, '')), ''),
    p_acquisition_date, p_in_service_date,
    v_cost, v_salvage, v_open_depr,
    coalesce(p_depreciation_method, v_cat.depreciation_method),
    coalesce(p_useful_life_months, v_cat.useful_life_months),
    coalesce(p_declining_rate_pct, v_cat.declining_rate_pct),
    0, v_nbv,
    v_cat.asset_gl_account_id, v_cat.accum_depr_gl_account_id,
    v_cat.depr_expense_gl_account_id, v_cat.disposal_gain_loss_gl_account_id,
    v_je_id,
    case when v_nbv <= v_salvage then 'fully_depreciated' else 'active' end,
    nullif(trim(coalesce(p_notes, '')), ''),
    v_actor
  )
  returning * into v_asset;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'accounting.fixed_asset_created',
    'fixed_asset', v_asset.id,
    jsonb_build_object(
      'asset_code', v_asset.asset_code,
      'purchase_cost', v_asset.purchase_cost,
      'net_book_value', v_asset.net_book_value,
      'acquisition_journal_entry_id', v_je_id
    )
  );

  return v_asset;
end;
$$;

-- 3. Run Periodic IAS 16 Depreciation & Post Balanced GL Journal
create or replace function public.run_period_depreciation(
  p_tenant_id uuid,
  p_fiscal_period_id uuid,
  p_branch_id uuid default null
)
returns table (
  processed_assets_count integer,
  total_depreciation numeric,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_period public.fiscal_periods%rowtype;
  v_base_curr text := 'EGP';
  v_asset public.fixed_assets%rowtype;
  v_period_days integer;
  v_active_days integer;
  v_factor numeric;
  v_cap numeric(18, 4);
  v_monthly numeric(18, 4);
  v_depr numeric(18, 4);
  v_new_nbv numeric(18, 4);
  v_new_accum numeric(18, 4);
  v_count integer := 0;
  v_total_depr numeric(18, 4) := 0;
  v_line_no integer := 0;
  v_je_id uuid := null;
begin
  if v_actor is null
     or not public.has_tenant_permission(p_tenant_id, 'accounting.assets.depreciate')
     or not public.has_tenant_permission(p_tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: accounting.assets.depreciate and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_period
  from public.fiscal_periods fp
  where fp.id = p_fiscal_period_id and fp.tenant_id = p_tenant_id
  for share;

  if not found then
    raise exception 'Fiscal period not found.' using errcode = 'P0002';
  end if;

  if v_period.status <> 'open' then
    raise exception 'Cannot run depreciation in fiscal period (%) with status: %.', v_period.name_ar, v_period.status
      using errcode = '42501';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = p_tenant_id;

  v_period_days := greatest(1, (v_period.end_date - v_period.start_date + 1));

  for v_asset in
    select fa.*
    from public.fixed_assets fa
    where fa.tenant_id = p_tenant_id
      and fa.status = 'active'
      and fa.in_service_date <= v_period.end_date
      and fa.net_book_value > fa.salvage_value
      and (p_branch_id is null or fa.branch_id = p_branch_id)
      and public.can_access_branch(p_tenant_id, fa.branch_id)
      and not exists (
        select 1 from public.fixed_asset_depreciation_entries de
        where de.asset_id = fa.id and de.fiscal_period_id = p_fiscal_period_id
      )
    order by fa.asset_code
    for update
  loop
    v_cap := round(v_asset.net_book_value - v_asset.salvage_value, 2);
    v_active_days := case
      when v_asset.in_service_date > v_period.start_date
        then greatest(1, (v_period.end_date - v_asset.in_service_date + 1))
      else v_period_days
    end;
    v_factor := least(1.0, v_active_days::numeric / v_period_days::numeric);

    if v_asset.depreciation_method = 'straight_line' then
      v_monthly := (v_asset.purchase_cost - v_asset.salvage_value) / v_asset.useful_life_months::numeric;
    else
      v_monthly := (v_asset.net_book_value * (v_asset.declining_rate_pct / 100.0)) / 12.0;
    end if;

    v_depr := least(v_cap, round(v_monthly * v_factor, 2));

    if v_depr > 0 then
      if v_je_id is null then
        insert into public.journal_entries (
          tenant_id, entry_date, description, reference_number, source_module, created_by
        )
        values (
          p_tenant_id,
          v_period.end_date,
          format('قيد إهلاك الأصول الثابتة — %s', v_period.name_ar),
          format('FA-DEP-%s', to_char(v_period.end_date, 'YYYYMM')),
          'fixed_assets',
          v_actor
        )
        returning id into v_je_id;
      end if;

      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        p_tenant_id, v_je_id, v_line_no, v_asset.depr_expense_gl_account_id,
        v_asset.branch_id, v_asset.cost_center_id,
        format('مصروف إهلاك (%s) — %s', v_asset.asset_code, v_asset.name_ar),
        v_base_curr, 1, v_depr, 0, v_depr, 0
      );

      v_line_no := v_line_no + 1;
      insert into public.journal_entry_lines (
        tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
        description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
      )
      values (
        p_tenant_id, v_je_id, v_line_no, v_asset.accum_depr_gl_account_id,
        v_asset.branch_id, v_asset.cost_center_id,
        format('مجمع إهلاك (%s) — %s', v_asset.asset_code, v_asset.name_ar),
        v_base_curr, 1, 0, v_depr, 0, v_depr
      );

      v_new_nbv := round(v_asset.net_book_value - v_depr, 4);
      v_new_accum := round(v_asset.opening_accum_depreciation + v_asset.posted_depreciation_total + v_depr, 4);

      insert into public.fixed_asset_depreciation_entries (
        tenant_id, asset_id, fiscal_period_id, period_end_date,
        depreciation_amount, accumulated_after, nbv_after, journal_entry_id, created_by
      )
      values (
        p_tenant_id, v_asset.id, p_fiscal_period_id, v_period.end_date,
        v_depr, v_new_accum, v_new_nbv, v_je_id, v_actor
      );

      update public.fixed_assets
      set
        posted_depreciation_total = round(posted_depreciation_total + v_depr, 4),
        net_book_value = v_new_nbv,
        status = case when v_new_nbv <= salvage_value then 'fully_depreciated' else 'active' end,
        updated_at = now()
      where id = v_asset.id;

      v_count := v_count + 1;
      v_total_depr := round(v_total_depr + v_depr, 2);
    end if;
  end loop;

  if v_je_id is not null and v_count > 0 then
    perform public.post_journal_entry(v_je_id);

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, p_branch_id, v_actor, 'tenant', 'accounting.depreciation_posted',
      'fiscal_period', p_fiscal_period_id,
      jsonb_build_object(
        'processed_assets_count', v_count,
        'total_depreciation', v_total_depr,
        'journal_entry_id', v_je_id
      )
    );
  end if;

  return query select v_count, v_total_depr, v_je_id;
end;
$$;

-- 4. Fixed Asset Disposal / Derecognition (IAS 16)
create or replace function public.dispose_fixed_asset(
  p_asset_id uuid,
  p_disposal_date date,
  p_proceeds_amount numeric default 0,
  p_proceeds_gl_account_id uuid default null,
  p_gain_loss_gl_account_id uuid default null,
  p_notes text default null
)
returns table (
  out_journal_entry_id uuid,
  net_gain_loss numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_asset public.fixed_assets%rowtype;
  v_base_curr text := 'EGP';
  v_cost numeric(18, 4);
  v_accum numeric(18, 4);
  v_nbv numeric(18, 4);
  v_proceeds numeric(18, 4) := round(coalesce(p_proceeds_amount, 0), 2);
  v_gain_loss numeric(18, 4);
  v_gl_gain_loss uuid;
  v_je_id uuid;
  v_line_no integer := 0;
begin
  select * into v_asset from public.fixed_assets where id = p_asset_id for update;
  if not found then
    raise exception 'Fixed asset not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_asset.tenant_id, 'accounting.assets.depreciate')
     or not public.has_tenant_permission(v_asset.tenant_id, 'accounting.journals.post')
  then
    raise exception 'Unauthorized: accounting.assets.depreciate and accounting.journals.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_asset.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if not public.can_access_branch(v_asset.tenant_id, v_asset.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if v_asset.status not in ('active', 'fully_depreciated') then
    raise exception 'Asset status (%) cannot be disposed.', v_asset.status using errcode = '22023';
  end if;

  if p_disposal_date < v_asset.in_service_date or v_proceeds < 0 then
    raise exception 'Invalid disposal date or negative proceeds.' using errcode = '22023';
  end if;

  v_cost := round(v_asset.purchase_cost, 2);
  v_accum := round(v_asset.opening_accum_depreciation + v_asset.posted_depreciation_total, 2);
  v_nbv := round(v_cost - v_accum, 2);
  v_gain_loss := round(v_proceeds - v_nbv, 2);
  v_gl_gain_loss := coalesce(p_gain_loss_gl_account_id, v_asset.disposal_gain_loss_gl_account_id);

  if v_proceeds > 0 and (
    p_proceeds_gl_account_id is null or not exists (
      select 1 from public.accounts a
      where a.id = p_proceeds_gl_account_id and a.tenant_id = v_asset.tenant_id
        and a.is_active = true and a.is_postable = true
    )
  ) then
    raise exception 'Valid proceeds cash/bank/receivable GL account is required when proceeds > 0.'
      using errcode = '22023';
  end if;

  if v_gain_loss <> 0 and (
    v_gl_gain_loss is null or not exists (
      select 1 from public.accounts a
      where a.id = v_gl_gain_loss and a.tenant_id = v_asset.tenant_id
        and a.is_active = true and a.is_postable = true
    )
  ) then
    raise exception 'Valid disposal gain/loss GL account is required when gain or loss is non-zero.'
      using errcode = '22023';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = v_asset.tenant_id;

  insert into public.journal_entries (
    tenant_id, entry_date, description, reference_number, source_module, created_by
  )
  values (
    v_asset.tenant_id,
    p_disposal_date,
    format('استبعاد / بيع أصل ثابت: %s (%s)', v_asset.name_ar, v_asset.asset_code),
    format('FA-DISP-%s', v_asset.asset_code),
    'fixed_assets',
    v_actor
  )
  returning id into v_je_id;

  if v_proceeds > 0 then
    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_asset.tenant_id, v_je_id, v_line_no, p_proceeds_gl_account_id,
      v_asset.branch_id, v_asset.cost_center_id,
      format('متحصلات استبعاد %s', v_asset.asset_code), v_base_curr, 1, v_proceeds, 0, v_proceeds, 0
    );
  end if;

  if v_accum > 0 then
    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_asset.tenant_id, v_je_id, v_line_no, v_asset.accum_depr_gl_account_id,
      v_asset.branch_id, v_asset.cost_center_id,
      format('إقفال مجمع إهلاك %s', v_asset.asset_code), v_base_curr, 1, v_accum, 0, v_accum, 0
    );
  end if;

  if v_gain_loss < 0 then
    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_asset.tenant_id, v_je_id, v_line_no, v_gl_gain_loss,
      v_asset.branch_id, v_asset.cost_center_id,
      format('خسارة استبعاد أصل ثابت %s', v_asset.asset_code), v_base_curr, 1, abs(v_gain_loss), 0, abs(v_gain_loss), 0
    );
  end if;

  v_line_no := v_line_no + 1;
  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
    description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
  )
  values (
    v_asset.tenant_id, v_je_id, v_line_no, v_asset.asset_gl_account_id,
    v_asset.branch_id, v_asset.cost_center_id,
    format('استبعاد تكلفة أصل ثابت %s', v_asset.asset_code), v_base_curr, 1, 0, v_cost, 0, v_cost
  );

  if v_gain_loss > 0 then
    v_line_no := v_line_no + 1;
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values (
      v_asset.tenant_id, v_je_id, v_line_no, v_gl_gain_loss,
      v_asset.branch_id, v_asset.cost_center_id,
      format('ربح بيع/استبعاد أصل ثابت %s', v_asset.asset_code), v_base_curr, 1, 0, v_gain_loss, 0, v_gain_loss
    );
  end if;

  perform public.post_journal_entry(v_je_id);

  update public.fixed_assets
  set
    status = 'disposed',
    net_book_value = 0,
    disposed_at = p_disposal_date,
    disposal_proceeds = v_proceeds,
    disposal_gain_loss = v_gain_loss,
    disposal_journal_entry_id = v_je_id,
    notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), notes),
    updated_at = now()
  where id = v_asset.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_asset.tenant_id, v_asset.branch_id, v_actor, 'tenant', 'accounting.fixed_asset_disposed',
    'fixed_asset', v_asset.id,
    jsonb_build_object(
      'asset_code', v_asset.asset_code,
      'disposal_date', p_disposal_date,
      'proceeds', v_proceeds,
      'net_book_value_before', v_nbv,
      'gain_loss', v_gain_loss,
      'journal_entry_id', v_je_id
    )
  );

  return query select v_je_id, v_gain_loss;
end;
$$;

revoke all on function public.upsert_fixed_asset_category(uuid, uuid, text, text, text, text, integer, numeric, uuid, uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.upsert_fixed_asset_category(uuid, uuid, text, text, text, text, integer, numeric, uuid, uuid, uuid, uuid, boolean) to authenticated, service_role;

revoke all on function public.create_or_activate_fixed_asset(uuid, uuid, uuid, uuid, text, text, text, text, text, date, date, numeric, numeric, numeric, text, integer, numeric, boolean, uuid, text) from public, anon;
grant execute on function public.create_or_activate_fixed_asset(uuid, uuid, uuid, uuid, text, text, text, text, text, date, date, numeric, numeric, numeric, text, integer, numeric, boolean, uuid, text) to authenticated, service_role;

revoke all on function public.run_period_depreciation(uuid, uuid, uuid) from public, anon;
grant execute on function public.run_period_depreciation(uuid, uuid, uuid) to authenticated, service_role;

revoke all on function public.dispose_fixed_asset(uuid, date, numeric, uuid, uuid, text) from public, anon;
grant execute on function public.dispose_fixed_asset(uuid, date, numeric, uuid, uuid, text) to authenticated, service_role;
