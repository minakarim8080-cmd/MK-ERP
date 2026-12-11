-- ============================================================================
-- MK ERP — Phase 5: Platform Administration, Role Separation & Plan Management
-- Migration 0048: has_platform_role, is_tenant_writable, Plan-Scoped Module
--                 Entitlements, platform_upsert_subscription_plan, and
--                 get_platform_billing_overview
-- ============================================================================

-- 1. Least-privilege platform admin role check
create or replace function public.has_platform_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
      and pa.is_active = true
      and pa.role = any(p_roles)
  );
$$;

revoke all on function public.has_platform_role(text[]) from public, anon;
grant execute on function public.has_platform_role(text[]) to authenticated, service_role;

-- 2. Updated subscription writability check (grace_period writable until grace_ends_at;
--    suspended, canceled, archived, and expired trial block operational writes while keeping billing/export readable)
create or replace function public.is_tenant_writable(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and t.is_active = true
      and (
        t.subscription_status in ('active', 'past_due')
        or (
          t.subscription_status = 'trial'
          and (t.trial_ends_at is null or t.trial_ends_at > now())
        )
        or (
          t.subscription_status = 'grace_period'
          and (t.grace_ends_at is null or t.grace_ends_at > now())
        )
      )
  );
$$;

revoke all on function public.is_tenant_writable(uuid) from public, anon;
grant execute on function public.is_tenant_writable(uuid) to authenticated, service_role;

-- 3. Enforce subscription plan module entitlements on toggle_tenant_module_entitlement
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
  v_allowed_modules text[];
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'modules.manage')
    or public.has_platform_role(array['super_admin', 'billing_admin'])
  ) then
    raise exception 'Permission denied: modules.manage required.'
      using errcode = '42501';
  end if;

  if p_module_key in ('overview', 'accounting') and p_is_enabled = false then
    raise exception 'Core module (%) cannot be disabled.', p_module_key
      using errcode = 'P0001';
  end if;

  if coalesce(p_is_enabled, true) = true and not public.is_platform_admin() then
    select sp.allowed_modules
      into v_allowed_modules
    from public.tenants t
    join public.subscription_plans sp on sp.id = t.plan_id
    where t.id = p_tenant_id;

    if v_allowed_modules is not null
       and not (p_module_key = any(v_allowed_modules))
    then
      raise exception 'Module (%) is not included in the current subscription plan. Upgrade your plan from Subscription & Billing.', p_module_key
        using errcode = 'P0001';
    end if;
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

revoke all on function public.toggle_tenant_module_entitlement(uuid, text, boolean) from public, anon;
grant execute on function public.toggle_tenant_module_entitlement(uuid, text, boolean) to authenticated, service_role;

-- 4. Platform Admin tenant subscription manager (least-privilege super_admin / billing_admin)
create or replace function public.platform_update_tenant_subscription(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_subscription_status text,
  p_max_branches integer,
  p_max_users integer,
  p_trial_ends_at timestamptz default null,
  p_notes text default null
)
returns table (
  tenant_id uuid,
  subscription_status text,
  max_branches integer,
  max_users integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.tenants%rowtype;
  v_target_plan public.subscription_plans%rowtype;
  v_event_type text;
  v_effective_plan_id uuid;
  v_grace_days integer := 7;
begin
  if not public.has_platform_role(array['super_admin', 'billing_admin']) then
    raise exception 'Access denied: platform super_admin or billing_admin privileges required.'
      using errcode = '42501';
  end if;

  if p_subscription_status not in (
    'trial', 'active', 'past_due', 'grace_period', 'suspended', 'canceled', 'archived'
  ) then
    raise exception 'Invalid subscription status: %', p_subscription_status
      using errcode = 'P0001';
  end if;

  if p_max_branches < 1 or p_max_users < 1 then
    raise exception 'Quotas max_branches and max_users must be at least 1.'
      using errcode = 'P0001';
  end if;

  select * into v_existing
  from public.tenants t
  where t.id = p_tenant_id
  for update;

  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  v_effective_plan_id := coalesce(p_plan_id, v_existing.plan_id);
  if v_effective_plan_id is not null then
    select * into v_target_plan
    from public.subscription_plans sp
    where sp.id = v_effective_plan_id;

    if not found then
      raise exception 'Selected subscription plan does not exist.'
        using errcode = 'P0001';
    end if;
    v_grace_days := coalesce(v_target_plan.grace_period_days, 7);
  end if;

  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);

  update public.tenants t
  set
    plan_id = v_effective_plan_id,
    subscription_status = p_subscription_status,
    max_branches = p_max_branches,
    max_users = p_max_users,
    trial_ends_at = p_trial_ends_at,
    grace_ends_at = case
      when p_subscription_status = 'grace_period'
        then coalesce(t.grace_ends_at, now() + make_interval(days => v_grace_days))
      when p_subscription_status in ('active', 'trial') then null
      else t.grace_ends_at
    end,
    canceled_at = case
      when p_subscription_status = 'canceled' then coalesce(t.canceled_at, now())
      when p_subscription_status = 'active' then null
      else t.canceled_at
    end,
    cancel_at_period_end = case
      when p_subscription_status in ('active', 'canceled') then false
      else t.cancel_at_period_end
    end,
    locked_price_egp = case
      when p_plan_id is not null and p_plan_id is distinct from v_existing.plan_id and v_target_plan.id is not null
        then v_target_plan.monthly_price_egp
      else t.locked_price_egp
    end,
    locked_plan_version = case
      when p_plan_id is not null and p_plan_id is distinct from v_existing.plan_id and v_target_plan.id is not null
        then v_target_plan.version_number
      else t.locked_plan_version
    end,
    is_active = (p_subscription_status <> 'archived'),
    updated_at = now()
  where t.id = p_tenant_id;

  -- Sync module entitlements if plan changed
  if p_plan_id is not null and p_plan_id is distinct from v_existing.plan_id and v_target_plan.id is not null then
    update public.tenant_module_entitlements e
    set
      is_enabled = case
        when e.module_key in ('overview', 'accounting') then true
        else (e.module_key = any(v_target_plan.allowed_modules))
      end,
      updated_by = auth.uid(),
      updated_at = now()
    where e.tenant_id = p_tenant_id;
  end if;

  if p_subscription_status = 'suspended' then
    v_event_type := 'suspended';
  elsif p_subscription_status = 'canceled' then
    v_event_type := 'canceled';
  elsif p_subscription_status = 'grace_period' then
    v_event_type := 'grace_started';
  elsif p_plan_id is not null and p_plan_id is distinct from v_existing.plan_id then
    v_event_type := 'plan_changed';
  elsif p_max_branches is distinct from v_existing.max_branches
        or p_max_users is distinct from v_existing.max_users then
    v_event_type := 'quota_adjusted';
  elsif p_subscription_status = 'active' and v_existing.subscription_status in ('trial', 'past_due', 'grace_period', 'suspended', 'canceled') then
    v_event_type := 'renewed';
  else
    v_event_type := 'status_changed';
  end if;

  insert into public.subscription_events (
    tenant_id, event_type, plan_id, previous_status, new_status,
    max_branches_snapshot, max_users_snapshot, notes, actor_user_id
  )
  values (
    p_tenant_id, v_event_type, v_effective_plan_id, v_existing.subscription_status,
    p_subscription_status, p_max_branches, p_max_users,
    nullif(trim(coalesce(p_notes, '')), ''), auth.uid()
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, auth.uid(), 'platform', 'platform.tenant_subscription_managed',
    'tenant', p_tenant_id,
    jsonb_build_object(
      'event_type', v_event_type,
      'previous_status', v_existing.subscription_status,
      'new_status', p_subscription_status,
      'plan_id', v_effective_plan_id,
      'max_branches', p_max_branches,
      'max_users', p_max_users,
      'notes', nullif(trim(coalesce(p_notes, '')), '')
    )
  );

  return query select p_tenant_id, p_subscription_status, p_max_branches, p_max_users;
end;
$$;

revoke all on function public.platform_update_tenant_subscription(uuid, uuid, text, integer, integer, timestamptz, text) from public, anon;
grant execute on function public.platform_update_tenant_subscription(uuid, uuid, text, integer, integer, timestamptz, text) to authenticated, service_role;

-- 5. Dynamic Plan Catalog Upsert + Immutable Version History
create or replace function public.platform_upsert_subscription_plan(
  p_plan_id uuid default null,
  p_code text default null,
  p_name text default null,
  p_name_ar text default null,
  p_description_ar text default null,
  p_monthly_price_egp numeric default 0,
  p_annual_price_egp numeric default 0,
  p_currency_code text default 'EGP',
  p_billing_interval text default 'monthly',
  p_trial_days integer default 14,
  p_grace_period_days integer default 7,
  p_max_branches integer default 1,
  p_max_users integer default 5,
  p_allowed_modules text[] default null,
  p_features jsonb default '[]'::jsonb,
  p_is_active boolean default true,
  p_change_reason text default null
)
returns public.subscription_plans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_clean_code text := lower(trim(coalesce(p_code, '')));
  v_clean_name text := trim(coalesce(p_name, ''));
  v_clean_name_ar text := trim(coalesce(p_name_ar, ''));
  v_modules text[];
  v_before jsonb;
  v_plan public.subscription_plans%rowtype;
  v_existing public.subscription_plans%rowtype;
begin
  if not public.has_platform_role(array['super_admin', 'billing_admin']) then
    raise exception 'Access denied: super_admin or billing_admin role required.'
      using errcode = '42501';
  end if;

  if char_length(v_clean_name) < 2 or char_length(v_clean_name_ar) < 2 then
    raise exception 'Plan English and Arabic names must be at least 2 characters.'
      using errcode = 'P0001';
  end if;

  if coalesce(p_max_branches, 0) < 1 or coalesce(p_max_users, 0) < 1 then
    raise exception 'Plan quotas max_branches and max_users must be at least 1.'
      using errcode = 'P0001';
  end if;

  if coalesce(p_monthly_price_egp, -1) < 0 or coalesce(p_annual_price_egp, -1) < 0
     or coalesce(p_trial_days, -1) < 0 or coalesce(p_grace_period_days, -1) < 0 then
    raise exception 'Plan pricing, trial_days, and grace_period_days cannot be negative.'
      using errcode = 'P0001';
  end if;

  v_modules := coalesce(
    p_allowed_modules,
    array['overview', 'accounting', 'treasury', 'sales', 'purchases', 'inventory', 'expenses', 'reports']::text[]
  );
  if not ('overview' = any(v_modules)) then
    v_modules := array_prepend('overview', v_modules);
  end if;
  if not ('accounting' = any(v_modules)) then
    v_modules := array_prepend('accounting', v_modules);
  end if;

  if p_plan_id is null then
    if v_clean_code !~ '^[a-z0-9_-]{2,32}$' then
      raise exception 'Plan code must be 2-32 lowercase alphanumeric, underscore, or hyphen characters.'
        using errcode = 'P0001';
    end if;

    insert into public.subscription_plans (
      code, name, name_ar, description_ar, monthly_price_egp, annual_price_egp,
      currency_code, billing_interval, trial_days, grace_period_days,
      max_branches, max_users, allowed_modules, features, is_active,
      version_number, price_effective_from
    )
    values (
      v_clean_code, v_clean_name, v_clean_name_ar, nullif(trim(coalesce(p_description_ar, '')), ''),
      round(p_monthly_price_egp, 2), round(p_annual_price_egp, 2),
      upper(trim(coalesce(p_currency_code, 'EGP'))),
      case when p_billing_interval = 'annual' then 'annual' else 'monthly' end,
      p_trial_days, p_grace_period_days, p_max_branches, p_max_users,
      v_modules, coalesce(p_features, '[]'::jsonb), coalesce(p_is_active, true),
      1, now()
    )
    returning * into v_plan;
    v_before := null;
  else
    select * into v_existing
    from public.subscription_plans
    where id = p_plan_id
    for update;

    if not found then
      raise exception 'Subscription plan not found.' using errcode = 'P0002';
    end if;

    v_before := to_jsonb(v_existing);

    update public.subscription_plans
    set
      name = v_clean_name,
      name_ar = v_clean_name_ar,
      description_ar = nullif(trim(coalesce(p_description_ar, '')), ''),
      monthly_price_egp = round(p_monthly_price_egp, 2),
      annual_price_egp = round(p_annual_price_egp, 2),
      currency_code = upper(trim(coalesce(p_currency_code, 'EGP'))),
      billing_interval = case when p_billing_interval = 'annual' then 'annual' else 'monthly' end,
      trial_days = p_trial_days,
      grace_period_days = p_grace_period_days,
      max_branches = p_max_branches,
      max_users = p_max_users,
      allowed_modules = v_modules,
      features = coalesce(p_features, '[]'::jsonb),
      is_active = coalesce(p_is_active, true),
      version_number = v_existing.version_number + 1,
      price_effective_from = case
        when v_existing.monthly_price_egp is distinct from round(p_monthly_price_egp, 2)
          or v_existing.annual_price_egp is distinct from round(p_annual_price_egp, 2)
        then now()
        else v_existing.price_effective_from
      end,
      updated_at = now()
    where id = p_plan_id
    returning * into v_plan;
  end if;

  insert into public.subscription_plan_versions (
    plan_id, version_number, monthly_price_egp, annual_price_egp, currency_code,
    trial_days, grace_period_days, max_branches, max_users, allowed_modules,
    change_reason, effective_from, changed_by
  )
  values (
    v_plan.id, v_plan.version_number, v_plan.monthly_price_egp, v_plan.annual_price_egp,
    v_plan.currency_code, v_plan.trial_days, v_plan.grace_period_days,
    v_plan.max_branches, v_plan.max_users, v_plan.allowed_modules,
    coalesce(nullif(trim(coalesce(p_change_reason, '')), ''), 'Plan version update via Platform Console'),
    v_plan.price_effective_from, v_actor
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    null, v_actor, 'platform', 'platform.subscription_plan_upserted',
    'subscription_plan', v_plan.id,
    jsonb_build_object(
      'code', v_plan.code,
      'version_number', v_plan.version_number,
      'change_reason', nullif(trim(coalesce(p_change_reason, '')), ''),
      'before', v_before,
      'after', jsonb_build_object(
        'monthly_price_egp', v_plan.monthly_price_egp,
        'annual_price_egp', v_plan.annual_price_egp,
        'max_branches', v_plan.max_branches,
        'max_users', v_plan.max_users,
        'trial_days', v_plan.trial_days,
        'grace_period_days', v_plan.grace_period_days,
        'is_active', v_plan.is_active
      )
    )
  );

  return v_plan;
end;
$$;

revoke all on function public.platform_upsert_subscription_plan(uuid, text, text, text, text, numeric, numeric, text, text, integer, integer, integer, integer, text[], jsonb, boolean, text) from public, anon;
grant execute on function public.platform_upsert_subscription_plan(uuid, text, text, text, text, numeric, numeric, text, text, integer, integer, integer, integer, text[], jsonb, boolean, text) to authenticated, service_role;

-- 6. Platform Revenue, Dunning & Security Webhook Overview
create or replace function public.get_platform_billing_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_mrr numeric(14, 2) := 0;
  v_collected_30d numeric(14, 2) := 0;
  v_total_collected numeric(14, 2) := 0;
  v_open_invoices_count integer := 0;
  v_open_invoices_egp numeric(14, 2) := 0;
  v_failed_invoices_count integer := 0;
  v_dunning_count integer := 0;
  v_suspended_count integer := 0;
  v_canceled_count integer := 0;
  v_invalid_webhooks integer := 0;
  v_processed_webhooks integer := 0;
begin
  if not public.is_platform_admin() then
    raise exception 'Access denied: platform administrator privileges required.'
      using errcode = '42501';
  end if;

  select coalesce(sum(
    case
      when t.billing_cycle = 'annual'
        then coalesce(t.locked_price_egp, sp.annual_price_egp, 0) / 12.0
      else coalesce(t.locked_price_egp, sp.monthly_price_egp, 0)
    end
  ), 0)::numeric(14, 2)
  into v_mrr
  from public.tenants t
  left join public.subscription_plans sp on sp.id = t.plan_id
  where t.is_active = true
    and t.subscription_status in ('active', 'past_due', 'grace_period');

  select
    coalesce(sum(total_amount) filter (where status = 'paid' and paid_at >= now() - interval '30 days'), 0)::numeric(14, 2),
    coalesce(sum(total_amount) filter (where status = 'paid'), 0)::numeric(14, 2),
    count(*) filter (where status = 'open')::integer,
    coalesce(sum(total_amount) filter (where status = 'open'), 0)::numeric(14, 2),
    count(*) filter (where status = 'failed')::integer
  into v_collected_30d, v_total_collected, v_open_invoices_count, v_open_invoices_egp, v_failed_invoices_count
  from public.platform_subscription_invoices;

  select
    count(*) filter (where subscription_status in ('past_due', 'grace_period'))::integer,
    count(*) filter (where subscription_status = 'suspended')::integer,
    count(*) filter (where subscription_status = 'canceled')::integer
  into v_dunning_count, v_suspended_count, v_canceled_count
  from public.tenants;

  select
    count(*) filter (where signature_valid = false)::integer,
    count(*) filter (where processing_status = 'processed')::integer
  into v_invalid_webhooks, v_processed_webhooks
  from public.platform_payment_webhook_events;

  return jsonb_build_object(
    'mrr_egp', v_mrr,
    'arr_egp', round(v_mrr * 12, 2),
    'collected_30d_egp', v_collected_30d,
    'total_collected_egp', v_total_collected,
    'open_invoices_count', v_open_invoices_count,
    'open_invoices_egp', v_open_invoices_egp,
    'failed_invoices_count', v_failed_invoices_count,
    'dunning_tenants_count', v_dunning_count,
    'suspended_tenants_count', v_suspended_count,
    'canceled_tenants_count', v_canceled_count,
    'invalid_webhooks_count', v_invalid_webhooks,
    'processed_webhooks_count', v_processed_webhooks
  );
end;
$$;

revoke all on function public.get_platform_billing_overview() from public, anon;
grant execute on function public.get_platform_billing_overview() to authenticated, service_role;
