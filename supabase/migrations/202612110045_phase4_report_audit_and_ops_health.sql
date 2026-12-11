-- ============================================================================
-- MK ERP — Phase 4 (Step 3D): Audited Report Exports & Operations Health Summary
-- ============================================================================

create or replace function public.log_report_export(
  p_tenant_id uuid,
  p_branch_id uuid default null,
  p_report_key text default 'table_export',
  p_format text default 'csv',
  p_row_count integer default 0,
  p_filters jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_log_id uuid;
  v_corr uuid := gen_random_uuid();
begin
  if v_actor is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Unauthorized: active tenant membership is required.' using errcode = '42501';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized: cannot access specified branch.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'report.exported', 'report_export', v_corr,
    jsonb_build_object(
      'report_key', coalesce(nullif(trim(p_report_key), ''), 'table_export'),
      'format', coalesce(nullif(trim(p_format), ''), 'csv'),
      'row_count', greatest(0, coalesce(p_row_count, 0)),
      'filters', coalesce(p_filters, '{}'::jsonb),
      'correlation_id', v_corr
    )
  )
  returning id into v_log_id;

  return v_log_id;
end;
$$;

revoke all on function public.log_report_export(uuid, uuid, text, text, integer, jsonb) from public, anon;
grant execute on function public.log_report_export(uuid, uuid, text, text, integer, jsonb) to authenticated, service_role;

create or replace function public.get_tenant_operations_health(
  p_tenant_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_eta_err integer;
  v_unrec_bank integer;
  v_in_transit integer;
  v_pending_claims integer;
  v_open_shifts integer;
  v_draft_stocktakes integer;
  v_exports jsonb;
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
    or public.has_tenant_permission(p_tenant_id, 'audit_logs.read')
    or public.has_tenant_permission(p_tenant_id, 'audit.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Unauthorized to read operations health.' using errcode = '42501';
  end if;

  select count(*)::integer into v_eta_err
  from public.eta_submissions
  where tenant_id = p_tenant_id and status in ('rejected', 'retry_pending');

  select count(*)::integer into v_unrec_bank
  from public.bank_statement_imports
  where tenant_id = p_tenant_id and status <> 'reconciled';

  select count(*)::integer into v_in_transit
  from public.stock_transfer_orders
  where tenant_id = p_tenant_id and status = 'in_transit';

  select count(*)::integer into v_pending_claims
  from public.expense_claims
  where tenant_id = p_tenant_id and status in ('submitted', 'approved');

  select count(*)::integer into v_open_shifts
  from public.pos_shifts
  where tenant_id = p_tenant_id and status = 'open';

  select count(*)::integer into v_draft_stocktakes
  from public.stocktake_sessions
  where tenant_id = p_tenant_id and status in ('draft', 'submitted');

  select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) into v_exports
  from (
    select
      al.id,
      al.created_at,
      al.actor_user_id,
      coalesce(p.full_name, al.actor_user_id::text) as actor_name,
      al.metadata ->> 'report_key' as report_key,
      al.metadata ->> 'format' as format,
      coalesce((al.metadata ->> 'row_count')::integer, 0) as row_count,
      al.metadata ->> 'correlation_id' as correlation_id
    from public.audit_logs al
    left join public.profiles p on p.id = al.actor_user_id
    where al.tenant_id = p_tenant_id and al.action = 'report.exported'
    order by al.created_at desc
    limit 15
  ) x;

  return jsonb_build_object(
    'eta_failed_or_retry_count', v_eta_err,
    'unreconciled_bank_imports_count', v_unrec_bank,
    'in_transit_transfers_count', v_in_transit,
    'pending_expense_claims_count', v_pending_claims,
    'open_pos_shifts_count', v_open_shifts,
    'draft_stocktakes_count', v_draft_stocktakes,
    'recent_exports', v_exports
  );
end;
$$;

revoke all on function public.get_tenant_operations_health(uuid) from public, anon;
grant execute on function public.get_tenant_operations_health(uuid) to authenticated, service_role;
