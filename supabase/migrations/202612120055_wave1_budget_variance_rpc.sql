-- ============================================================================
-- MK ERP — Specialized Modules Wave 1: Financial Budgets Variance RPC
-- Migration 0055: Live GL-Backed Budget vs Actual Variance Report
-- ============================================================================

create or replace function public.get_budget_variance_report(
  p_budget_id uuid,
  p_fiscal_period_id uuid default null
)
returns table (
  account_id uuid,
  account_code text,
  account_name_ar text,
  account_type_code text,
  budgeted_amount numeric,
  actual_amount numeric,
  variance_amount numeric,
  utilization_pct numeric,
  health_status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_budget public.financial_budgets%rowtype;
  v_fy public.fiscal_years%rowtype;
  v_period public.fiscal_periods%rowtype;
  v_date_from date;
  v_date_to date;
  v_periods_in_fy integer := 12;
begin
  select * into v_budget from public.financial_budgets where id = p_budget_id;
  if not found then
    raise exception 'Financial budget not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not (
    public.has_tenant_permission(v_budget.tenant_id, 'accounting.budgets.read')
    or public.has_tenant_permission(v_budget.tenant_id, 'accounting.reports.read')
  ) then
    raise exception 'Unauthorized: accounting.budgets.read or accounting.reports.read required.'
      using errcode = '42501';
  end if;

  if v_budget.branch_id is not null and not public.can_access_branch(v_budget.tenant_id, v_budget.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_budget.fiscal_year_id;
  select greatest(1, count(*)::integer) into v_periods_in_fy
  from public.fiscal_periods where fiscal_year_id = v_budget.fiscal_year_id;

  if p_fiscal_period_id is not null then
    select * into v_period
    from public.fiscal_periods
    where id = p_fiscal_period_id and fiscal_year_id = v_budget.fiscal_year_id and tenant_id = v_budget.tenant_id;

    if not found then
      raise exception 'Selected fiscal period does not belong to budget fiscal year.'
        using errcode = '22023';
    end if;
    v_date_from := v_period.start_date;
    v_date_to := v_period.end_date;
  else
    v_date_from := v_fy.start_date;
    v_date_to := v_fy.end_date;
  end if;

  return query
  with budgeted as (
    select
      bl.account_id,
      round(sum(
        case
          when p_fiscal_period_id is null then bl.target_amount
          when bl.fiscal_period_id = p_fiscal_period_id then bl.target_amount
          when bl.fiscal_period_id is null then bl.target_amount / v_periods_in_fy::numeric
          else 0
        end
      ), 2) as budgeted_amount
    from public.financial_budget_lines bl
    where bl.budget_id = v_budget.id and bl.tenant_id = v_budget.tenant_id
    group by bl.account_id
  ),
  actuals as (
    select
      jel.account_id,
      coalesce(sum(jel.base_debit - jel.base_credit), 0)::numeric(18, 4) as net_dr,
      coalesce(sum(jel.base_credit - jel.base_debit), 0)::numeric(18, 4) as net_cr
    from public.journal_entry_lines jel
    join public.journal_entries je
      on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
    where jel.tenant_id = v_budget.tenant_id
      and je.status = 'posted'
      and je.entry_date between v_date_from and v_date_to
      and (v_budget.branch_id is null or jel.branch_id = v_budget.branch_id)
      and (v_budget.cost_center_id is null or jel.cost_center_id = v_budget.cost_center_id)
    group by jel.account_id
  ),
  joined as (
    select
      a.id as account_id,
      a.account_code,
      a.account_name_ar,
      a.account_type_code,
      b.budgeted_amount,
      round(
        case
          when a.account_type_code = 'revenue' or a.normal_balance = 'credit'
            then coalesce(act.net_cr, 0)
          else coalesce(act.net_dr, 0)
        end,
        2
      ) as actual_amount
    from budgeted b
    join public.accounts a on a.id = b.account_id and a.tenant_id = v_budget.tenant_id
    left join actuals act on act.account_id = b.account_id
  )
  select
    j.account_id,
    j.account_code,
    j.account_name_ar,
    j.account_type_code,
    j.budgeted_amount,
    j.actual_amount,
    round(
      case
        when j.account_type_code = 'revenue' then j.actual_amount - j.budgeted_amount
        else j.budgeted_amount - j.actual_amount
      end,
      2
    ) as variance_amount,
    case
      when j.budgeted_amount = 0 then (case when j.actual_amount > 0 then 100.00 else 0.00 end)
      else round((j.actual_amount / j.budgeted_amount) * 100.0, 2)
    end as utilization_pct,
    case
      when j.account_type_code = 'revenue' then
        case
          when j.actual_amount >= j.budgeted_amount then 'achieved'
          when j.budgeted_amount > 0 and ((j.actual_amount / j.budgeted_amount) * 100.0) >= v_budget.alert_threshold_pct then 'on_track'
          else 'under_target'
        end
      else
        case
          when j.actual_amount > j.budgeted_amount then 'over_budget'
          when j.budgeted_amount > 0 and ((j.actual_amount / j.budgeted_amount) * 100.0) >= v_budget.alert_threshold_pct then 'warning'
          else 'on_track'
        end
    end as health_status
  from joined j
  order by j.account_code;
end;
$$;

revoke all on function public.get_budget_variance_report(uuid, uuid) from public, anon;
grant execute on function public.get_budget_variance_report(uuid, uuid) to authenticated, service_role;
