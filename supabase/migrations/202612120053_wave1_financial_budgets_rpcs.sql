-- ============================================================================
-- MK ERP — Specialized Modules Wave 1: Financial Budgets
-- Migration 0053: Budget Upsert & 12-Period Distribution RPC
-- ============================================================================

create or replace function public.upsert_financial_budget_with_lines(
  p_tenant_id uuid,
  p_budget_id uuid default null,
  p_fiscal_year_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_branch_id uuid default null,
  p_cost_center_id uuid default null,
  p_alert_threshold_pct numeric default 90.00,
  p_status text default 'active',
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_fy public.fiscal_years%rowtype;
  v_budget_id uuid := p_budget_id;
  v_elem jsonb;
  v_acc_id uuid;
  v_period_id uuid;
  v_amt numeric(18, 4);
  v_dist boolean;
  v_periods uuid[];
  v_n integer;
  v_idx integer;
  v_each numeric(18, 4);
  v_running numeric(18, 4);
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'accounting.budgets.manage') then
    raise exception 'Unauthorized: accounting.budgets.manage permission required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if char_length(v_code) < 1 or char_length(v_name_ar) < 2 then
    raise exception 'Budget code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_status not in ('draft', 'active', 'archived') then
    raise exception 'Invalid budget status: %', p_status using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if p_cost_center_id is not null and not exists (
    select 1 from public.cost_centers cc
    where cc.id = p_cost_center_id and cc.tenant_id = p_tenant_id and cc.is_active = true
  ) then
    raise exception 'Invalid or inactive cost center.' using errcode = '22023';
  end if;

  select * into v_fy
  from public.fiscal_years fy
  where fy.id = p_fiscal_year_id and fy.tenant_id = p_tenant_id;

  if not found then
    raise exception 'Fiscal year not found for tenant.' using errcode = 'P0002';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Budget must include at least one account target line.' using errcode = '22023';
  end if;

  if v_budget_id is null then
    insert into public.financial_budgets (
      tenant_id, fiscal_year_id, branch_id, cost_center_id,
      code, name_ar, name_en, status, alert_threshold_pct, notes,
      approved_by, approved_at, created_by
    )
    values (
      p_tenant_id, v_fy.id, p_branch_id, p_cost_center_id,
      v_code, v_name_ar, v_name_en, p_status, coalesce(p_alert_threshold_pct, 90.00),
      nullif(trim(coalesce(p_notes, '')), ''),
      case when p_status = 'active' then v_actor else null end,
      case when p_status = 'active' then now() else null end,
      v_actor
    )
    returning id into v_budget_id;
  else
    update public.financial_budgets
    set
      fiscal_year_id = v_fy.id,
      branch_id = p_branch_id,
      cost_center_id = p_cost_center_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      status = p_status,
      alert_threshold_pct = coalesce(p_alert_threshold_pct, alert_threshold_pct),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      approved_by = case when p_status = 'active' then coalesce(approved_by, v_actor) else approved_by end,
      approved_at = case when p_status = 'active' then coalesce(approved_at, now()) else approved_at end,
      updated_at = now()
    where id = v_budget_id and tenant_id = p_tenant_id;

    if not found then
      raise exception 'Budget not found.' using errcode = 'P0002';
    end if;

    delete from public.financial_budget_lines
    where budget_id = v_budget_id and tenant_id = p_tenant_id;
  end if;

  select array_agg(fp.id order by fp.period_number)
    into v_periods
  from public.fiscal_periods fp
  where fp.fiscal_year_id = v_fy.id and fp.tenant_id = p_tenant_id;

  v_n := coalesce(array_length(v_periods, 1), 0);

  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_acc_id := (v_elem ->> 'account_id')::uuid;
    v_amt := round(coalesce((v_elem ->> 'target_amount')::numeric, -1), 4);
    v_dist := coalesce((v_elem ->> 'distribute_evenly')::boolean, false);
    v_period_id := nullif(trim(coalesce(v_elem ->> 'fiscal_period_id', '')), '')::uuid;

    if v_amt < 0 then
      raise exception 'Budget line target amount cannot be negative.' using errcode = '22023';
    end if;

    if not exists (
      select 1 from public.accounts a
      where a.id = v_acc_id and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
    ) then
      raise exception 'Budget line account (%) is invalid or non-postable.', v_acc_id
        using errcode = '22023';
    end if;

    if v_dist and v_n > 0 then
      v_each := round(v_amt / v_n::numeric, 2);
      v_running := 0;
      for v_idx in 1 .. v_n loop
        insert into public.financial_budget_lines (
          tenant_id, budget_id, account_id, fiscal_period_id, target_amount, notes
        )
        values (
          p_tenant_id,
          v_budget_id,
          v_acc_id,
          v_periods[v_idx],
          case when v_idx = v_n then round(v_amt - v_running, 2) else v_each end,
          nullif(trim(coalesce(v_elem ->> 'notes', '')), '')
        );
        v_running := round(v_running + v_each, 2);
      end loop;
    else
      if v_period_id is not null and not exists (
        select 1 from public.fiscal_periods fp
        where fp.id = v_period_id and fp.fiscal_year_id = v_fy.id and fp.tenant_id = p_tenant_id
      ) then
        raise exception 'Budget line fiscal period does not belong to selected fiscal year.'
          using errcode = '22023';
      end if;

      insert into public.financial_budget_lines (
        tenant_id, budget_id, account_id, fiscal_period_id, target_amount, notes
      )
      values (
        p_tenant_id, v_budget_id, v_acc_id, v_period_id, v_amt,
        nullif(trim(coalesce(v_elem ->> 'notes', '')), '')
      );
    end if;
  end loop;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'accounting.financial_budget_upserted',
    'financial_budget', v_budget_id,
    jsonb_build_object('code', v_code, 'fiscal_year_id', v_fy.id, 'status', p_status)
  );

  return v_budget_id;
end;
$$;

revoke all on function public.upsert_financial_budget_with_lines(uuid, uuid, uuid, text, text, text, uuid, uuid, numeric, text, text, jsonb) from public, anon;
grant execute on function public.upsert_financial_budget_with_lines(uuid, uuid, uuid, text, text, text, uuid, uuid, numeric, text, text, jsonb) to authenticated, service_role;
