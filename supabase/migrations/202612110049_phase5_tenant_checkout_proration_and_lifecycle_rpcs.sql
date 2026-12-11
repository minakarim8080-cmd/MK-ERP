-- ============================================================================
-- MK ERP — Phase 5: Onboarding Plan Integration, Proration, Sandbox Checkout
--                 Sessions, Cancellation & Reactivation
-- Migration 0049
-- ============================================================================

-- 1. Update onboard_new_tenant to bind plan pricing lock & plan-scoped module entitlements
create or replace function public.onboard_new_tenant(
  p_company_name text,
  p_legal_name text default null,
  p_slug text default null,
  p_branch_name_ar text default 'الفرع الرئيسي',
  p_branch_name_en text default 'Main Branch',
  p_plan_code text default 'business',
  p_currency_code text default 'EGP'
)
returns table (
  tenant_id uuid,
  branch_id uuid,
  slug text,
  trial_ends_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_name text := trim(coalesce(p_company_name, ''));
  v_clean_slug text;
  v_currency text := upper(trim(coalesce(p_currency_code, 'EGP')));
  v_plan public.subscription_plans%rowtype;
  v_tenant_id uuid;
  v_branch_id uuid;
  v_admin_role_id uuid;
  v_trial_ends_at timestamptz;
  v_auth_email text;
  v_auth_name text;
begin
  if v_user_id is null then
    raise exception 'Authentication required to onboard a company.'
      using errcode = '42501';
  end if;

  if char_length(v_clean_name) < 2 then
    raise exception 'Company name must be at least 2 characters.'
      using errcode = 'P0001';
  end if;

  if char_length(v_currency) <> 3 then
    raise exception 'Currency code must be a 3-letter ISO code.'
      using errcode = 'P0001';
  end if;

  v_clean_slug := trim(both '-' from regexp_replace(
    lower(trim(coalesce(nullif(trim(coalesce(p_slug, '')), ''), v_clean_name))),
    '[^a-z0-9]+', '-', 'g'
  ));

  if char_length(v_clean_slug) < 3 then
    raise exception 'Please provide an English slug of at least 3 alphanumeric characters.'
      using errcode = 'P0001';
  end if;

  select u.email, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1), 'MK ERP User')
    into v_auth_email, v_auth_name
  from auth.users u
  where u.id = v_user_id;

  insert into public.profiles (id, email, full_name, locale, is_active)
  values (v_user_id, coalesce(v_auth_email, ''), coalesce(v_auth_name, 'MK ERP User'), 'ar', true)
  on conflict (id) do nothing;

  select * into v_plan
  from public.subscription_plans sp
  where sp.code = trim(coalesce(p_plan_code, 'business'))
    and sp.is_active = true;

  if not found then
    raise exception 'Selected subscription plan is not available.'
      using errcode = 'P0001';
  end if;

  v_trial_ends_at := now() + make_interval(days => greatest(coalesce(v_plan.trial_days, 14), 1));

  insert into public.tenants (
    slug, name, legal_name, plan_id, subscription_status, trial_ends_at,
    max_branches, max_users, currency_code, locale, timezone, is_active,
    billing_cycle, current_period_start, current_period_end,
    locked_price_egp, locked_plan_version, billing_email
  )
  values (
    v_clean_slug, v_clean_name, nullif(trim(coalesce(p_legal_name, '')), ''),
    v_plan.id, 'trial', v_trial_ends_at, v_plan.max_branches, v_plan.max_users,
    v_currency, 'ar', 'Africa/Cairo', true,
    'monthly', now(), v_trial_ends_at,
    v_plan.monthly_price_egp, v_plan.version_number, nullif(trim(coalesce(v_auth_email, '')), '')
  )
  returning id into v_tenant_id;

  perform public.provision_tenant_defaults(v_tenant_id);

  -- Scope module entitlements strictly to the selected plan
  update public.tenant_module_entitlements e
  set
    is_enabled = case
      when e.module_key in ('overview', 'accounting') then true
      else (e.module_key = any(v_plan.allowed_modules))
    end,
    updated_at = now()
  where e.tenant_id = v_tenant_id;

  insert into public.branches (
    tenant_id, code, name, name_ar, is_headquarters, is_active
  )
  values (
    v_tenant_id, 'HQ-01',
    coalesce(nullif(trim(coalesce(p_branch_name_en, '')), ''), 'Main Branch'),
    coalesce(nullif(trim(coalesce(p_branch_name_ar, '')), ''), 'الفرع الرئيسي'),
    true, true
  )
  returning id into v_branch_id;

  select r.id into v_admin_role_id
  from public.roles r
  where r.tenant_id = v_tenant_id and r.code = 'tenant_admin';

  insert into public.memberships (
    tenant_id, user_id, role_id, branch_scope, default_branch_id, status
  )
  values (
    v_tenant_id, v_user_id, v_admin_role_id, 'all', v_branch_id, 'active'
  );

  update public.profiles
  set default_tenant_id = v_tenant_id
  where id = v_user_id and default_tenant_id is null;

  insert into public.subscription_events (
    tenant_id, event_type, plan_id, previous_status, new_status,
    max_branches_snapshot, max_users_snapshot, notes, actor_user_id
  )
  values (
    v_tenant_id, 'trial_started', v_plan.id, null, 'trial',
    v_plan.max_branches, v_plan.max_users, 'Self-service onboarding trial started', v_user_id
  );

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_tenant_id, v_branch_id, v_user_id, 'tenant', 'tenant.self_onboarded', 'tenant', v_tenant_id,
    jsonb_build_object(
      'slug', v_clean_slug,
      'plan_code', v_plan.code,
      'locked_price_egp', v_plan.monthly_price_egp,
      'trial_ends_at', v_trial_ends_at
    )
  );

  return query select v_tenant_id, v_branch_id, v_clean_slug, v_trial_ends_at;
end;
$$;

-- 2. Deterministic Proration & Quota Compatibility Preview
create or replace function public.preview_subscription_plan_change(
  p_tenant_id uuid,
  p_target_plan_id uuid,
  p_billing_cycle text default 'monthly'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant public.tenants%rowtype;
  v_current_plan public.subscription_plans%rowtype;
  v_target_plan public.subscription_plans%rowtype;
  v_used_branches integer := 0;
  v_used_users integer := 0;
  v_quota_compatible boolean := true;
  v_block_reason text := null;
  v_target_price numeric(14, 2) := 0;
  v_current_price numeric(14, 2) := 0;
  v_total_sec numeric := 0;
  v_rem_sec numeric := 0;
  v_unused_credit numeric(14, 2) := 0;
  v_net_subtotal numeric(14, 2) := 0;
  v_tax_rate numeric(6, 4) := 0.1400;
  v_tax_amount numeric(14, 2) := 0;
  v_total_due numeric(14, 2) := 0;
begin
  if auth.uid() is not null and not (
    public.has_tenant_permission(p_tenant_id, 'tenant.read')
    or public.is_platform_admin()
  ) then
    raise exception 'Permission denied to preview subscription changes for this tenant.'
      using errcode = '42501';
  end if;

  if p_billing_cycle not in ('monthly', 'annual') then
    raise exception 'Invalid billing cycle: %', p_billing_cycle using errcode = 'P0001';
  end if;

  select * into v_tenant from public.tenants where id = p_tenant_id;
  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  select * into v_target_plan from public.subscription_plans where id = p_target_plan_id and is_active = true;
  if not found then
    raise exception 'Target subscription plan is not active or does not exist.' using errcode = 'P0001';
  end if;

  if v_tenant.plan_id is not null then
    select * into v_current_plan from public.subscription_plans where id = v_tenant.plan_id;
  end if;

  select count(*)::integer into v_used_branches
  from public.branches where tenant_id = p_tenant_id and is_active = true;

  select count(*)::integer into v_used_users
  from public.memberships where tenant_id = p_tenant_id and status in ('active', 'invited');

  if v_used_branches > v_target_plan.max_branches then
    v_quota_compatible := false;
    v_block_reason := format('الشركة تستخدم حاليًا %s فروع بينما الباقة المختارة تسمح بحد أقصى %s فروع.', v_used_branches, v_target_plan.max_branches);
  elsif v_used_users > v_target_plan.max_users then
    v_quota_compatible := false;
    v_block_reason := format('الشركة تستخدم حاليًا %s مستخدمين بينما الباقة المختارة تسمح بحد أقصى %s مستخدمين.', v_used_users, v_target_plan.max_users);
  end if;

  v_target_price := case
    when p_billing_cycle = 'annual' then v_target_plan.annual_price_egp
    else v_target_plan.monthly_price_egp
  end;

  if v_tenant.subscription_status = 'active'
     and v_tenant.current_period_start is not null
     and v_tenant.current_period_end is not null
     and v_tenant.current_period_end > now()
     and (v_tenant.plan_id is distinct from v_target_plan.id or v_tenant.billing_cycle is distinct from p_billing_cycle)
  then
    v_total_sec := greatest(extract(epoch from (v_tenant.current_period_end - v_tenant.current_period_start)), 86400);
    v_rem_sec := greatest(extract(epoch from (v_tenant.current_period_end - now())), 0);
    v_current_price := coalesce(
      v_tenant.locked_price_egp,
      case when v_tenant.billing_cycle = 'annual' then v_current_plan.annual_price_egp else v_current_plan.monthly_price_egp end,
      0
    );
    v_unused_credit := round((v_current_price * least(1, v_rem_sec / v_total_sec))::numeric, 2);
  end if;

  v_net_subtotal := greatest(round(v_target_price - v_unused_credit, 2), 0);
  v_tax_amount := round(v_net_subtotal * v_tax_rate, 2);
  v_total_due := round(v_net_subtotal + v_tax_amount, 2);

  return jsonb_build_object(
    'tenant_id', p_tenant_id,
    'current_plan_code', v_current_plan.code,
    'target_plan_id', v_target_plan.id,
    'target_plan_code', v_target_plan.code,
    'target_plan_name_ar', v_target_plan.name_ar,
    'billing_cycle', p_billing_cycle,
    'currency_code', v_target_plan.currency_code,
    'target_price_egp', v_target_price,
    'unused_credit_egp', v_unused_credit,
    'net_subtotal_egp', v_net_subtotal,
    'tax_rate', v_tax_rate,
    'tax_amount_egp', v_tax_amount,
    'total_due_egp', v_total_due,
    'used_branches', v_used_branches,
    'target_max_branches', v_target_plan.max_branches,
    'used_users', v_used_users,
    'target_max_users', v_target_plan.max_users,
    'quota_compatible', v_quota_compatible,
    'quota_block_reason', v_block_reason
  );
end;
$$;

revoke all on function public.preview_subscription_plan_change(uuid, uuid, text) from public, anon;
grant execute on function public.preview_subscription_plan_change(uuid, uuid, text) to authenticated, service_role;

-- 3. Create Hosted Sandbox Checkout Session & Open Invoice
create or replace function public.create_subscription_checkout_session(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_billing_cycle text default 'monthly',
  p_billing_email text default null,
  p_billing_phone text default null
)
returns table (
  checkout_session_id uuid,
  invoice_id uuid,
  invoice_number text,
  session_token text,
  subtotal_amount numeric,
  credit_applied_amount numeric,
  tax_amount numeric,
  total_amount numeric,
  currency_code text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_preview jsonb;
  v_plan public.subscription_plans%rowtype;
  v_tenant public.tenants%rowtype;
  v_inv_id uuid;
  v_sess_id uuid;
  v_inv_no text;
  v_sess_tok text;
  v_period_start timestamptz := now();
  v_period_end timestamptz;
  v_kind text;
  v_subtotal numeric(14, 2);
  v_credit numeric(14, 2);
  v_tax numeric(14, 2);
  v_total numeric(14, 2);
begin
  if v_actor is not null and not (
    public.has_tenant_permission(p_tenant_id, 'tenant.settings.manage')
    or public.has_platform_role(array['super_admin', 'billing_admin'])
  ) then
    raise exception 'Permission denied: tenant.settings.manage or platform billing privileges required.'
      using errcode = '42501';
  end if;

  select * into v_tenant from public.tenants where id = p_tenant_id for update;
  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  select * into v_plan from public.subscription_plans where id = p_plan_id and is_active = true;
  if not found then
    raise exception 'Selected subscription plan is not active.' using errcode = 'P0001';
  end if;

  v_preview := public.preview_subscription_plan_change(p_tenant_id, p_plan_id, p_billing_cycle);
  if coalesce((v_preview ->> 'quota_compatible')::boolean, false) = false then
    raise exception '%', coalesce(v_preview ->> 'quota_block_reason', 'Current tenant usage exceeds target plan quota limits.')
      using errcode = 'P0001';
  end if;

  v_subtotal := (v_preview ->> 'net_subtotal_egp')::numeric(14, 2);
  v_credit := (v_preview ->> 'unused_credit_egp')::numeric(14, 2);
  v_tax := (v_preview ->> 'tax_amount_egp')::numeric(14, 2);
  v_total := (v_preview ->> 'total_due_egp')::numeric(14, 2);
  v_period_end := v_period_start + case when p_billing_cycle = 'annual' then interval '1 year' else interval '1 month' end;
  v_kind := case
    when v_tenant.subscription_status = 'active' and v_tenant.plan_id is distinct from p_plan_id then 'upgrade_proration'
    when v_tenant.subscription_status in ('active', 'past_due', 'grace_period', 'suspended', 'canceled') then 'renewal'
    else 'subscription'
  end;

  v_inv_no := 'SUB-' || to_char(now(), 'YYYYMM') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_sess_tok := 'cs_sbx_' || replace(gen_random_uuid()::text, '-', '');

  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);

  if nullif(trim(coalesce(p_billing_email, '')), '') is not null
     or nullif(trim(coalesce(p_billing_phone, '')), '') is not null then
    update public.tenants
    set
      billing_email = coalesce(nullif(trim(coalesce(p_billing_email, '')), ''), billing_email),
      billing_phone = coalesce(nullif(trim(coalesce(p_billing_phone, '')), ''), billing_phone),
      updated_at = now()
    where id = p_tenant_id;
  end if;

  insert into public.platform_subscription_invoices (
    tenant_id, plan_id, plan_version, invoice_number, billing_cycle, invoice_kind,
    period_start, period_end, currency_code, subtotal_amount, credit_applied_amount,
    tax_rate, tax_amount, total_amount, status, due_at, provider, line_items, notes
  )
  values (
    p_tenant_id, v_plan.id, v_plan.version_number, v_inv_no, p_billing_cycle, v_kind,
    v_period_start, v_period_end, v_plan.currency_code, v_subtotal, v_credit,
    0.1400, v_tax, v_total, 'open', now(), 'sandbox',
    jsonb_build_array(jsonb_build_object(
      'plan_code', v_plan.code,
      'plan_name_ar', v_plan.name_ar,
      'billing_cycle', p_billing_cycle,
      'list_price', (v_preview ->> 'target_price_egp')::numeric,
      'proration_credit', v_credit,
      'net_subtotal', v_subtotal
    )),
    format('Checkout session for %s (%s)', v_plan.name_ar, p_billing_cycle)
  )
  returning id into v_inv_id;

  insert into public.platform_checkout_sessions (
    tenant_id, plan_id, invoice_id, billing_cycle, provider, mode,
    amount, currency_code, status, session_token, expires_at, created_by
  )
  values (
    p_tenant_id, v_plan.id, v_inv_id, p_billing_cycle, 'sandbox', 'sandbox',
    v_total, v_plan.currency_code, 'pending', v_sess_tok, now() + interval '2 hours', v_actor
  )
  returning id into v_sess_id;

  insert into public.subscription_events (
    tenant_id, event_type, plan_id, previous_status, new_status,
    max_branches_snapshot, max_users_snapshot, notes, actor_user_id
  )
  values (
    p_tenant_id, 'invoice_issued', v_plan.id, v_tenant.subscription_status, v_tenant.subscription_status,
    v_plan.max_branches, v_plan.max_users, format('Issued invoice %s (%s EGP)', v_inv_no, v_total), v_actor
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor,
    case when public.is_platform_admin() then 'platform' else 'tenant' end,
    'billing.checkout_session_created', 'platform_checkout_session', v_sess_id,
    jsonb_build_object('invoice_id', v_inv_id, 'invoice_number', v_inv_no, 'plan_code', v_plan.code, 'total_amount', v_total)
  );

  return query select v_sess_id, v_inv_id, v_inv_no, v_sess_tok, v_subtotal, v_credit, v_tax, v_total, v_plan.currency_code;
end;
$$;

revoke all on function public.create_subscription_checkout_session(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.create_subscription_checkout_session(uuid, uuid, text, text, text) to authenticated, service_role;

-- 4. Cancel & Reactivate Subscription Lifecycle RPCs
create or replace function public.cancel_tenant_subscription(
  p_tenant_id uuid,
  p_immediate boolean default true,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant public.tenants%rowtype;
  v_new_status text;
begin
  if v_actor is not null and not (
    public.has_tenant_permission(p_tenant_id, 'tenant.settings.manage')
    or public.has_platform_role(array['super_admin', 'billing_admin'])
  ) then
    raise exception 'Permission denied to cancel subscription.' using errcode = '42501';
  end if;

  select * into v_tenant from public.tenants where id = p_tenant_id for update;
  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);

  if p_immediate or v_tenant.subscription_status in ('trial', 'past_due', 'grace_period', 'suspended') then
    v_new_status := 'canceled';
    update public.tenants
    set
      subscription_status = 'canceled',
      canceled_at = now(),
      cancel_at_period_end = false,
      updated_at = now()
    where id = p_tenant_id;
  else
    v_new_status := v_tenant.subscription_status;
    update public.tenants
    set
      cancel_at_period_end = true,
      canceled_at = now(),
      updated_at = now()
    where id = p_tenant_id;
  end if;

  insert into public.subscription_events (
    tenant_id, event_type, plan_id, previous_status, new_status,
    max_branches_snapshot, max_users_snapshot, notes, actor_user_id
  )
  values (
    p_tenant_id, 'canceled', v_tenant.plan_id, v_tenant.subscription_status, v_new_status,
    v_tenant.max_branches, v_tenant.max_users,
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Subscription canceled while preserving billing & financial history'),
    v_actor
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor,
    case when public.is_platform_admin() then 'platform' else 'tenant' end,
    'billing.subscription_canceled', 'tenant', p_tenant_id,
    jsonb_build_object('immediate', p_immediate, 'previous_status', v_tenant.subscription_status, 'new_status', v_new_status, 'reason', p_reason)
  );

  return jsonb_build_object(
    'tenant_id', p_tenant_id,
    'subscription_status', v_new_status,
    'cancel_at_period_end', (not p_immediate and v_new_status = 'active')
  );
end;
$$;

create or replace function public.reactivate_tenant_subscription(
  p_tenant_id uuid,
  p_billing_cycle text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant public.tenants%rowtype;
  v_sess record;
begin
  if v_actor is not null and not (
    public.has_tenant_permission(p_tenant_id, 'tenant.settings.manage')
    or public.has_platform_role(array['super_admin', 'billing_admin'])
  ) then
    raise exception 'Permission denied to reactivate subscription.' using errcode = '42501';
  end if;

  select * into v_tenant from public.tenants where id = p_tenant_id for update;
  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  if v_tenant.plan_id is null then
    raise exception 'No plan assigned to this tenant.' using errcode = 'P0001';
  end if;

  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);

  if v_tenant.subscription_status = 'active'
     and v_tenant.cancel_at_period_end = true
     and v_tenant.current_period_end is not null
     and v_tenant.current_period_end > now()
  then
    update public.tenants
    set cancel_at_period_end = false, canceled_at = null, updated_at = now()
    where id = p_tenant_id;

    insert into public.subscription_events (
      tenant_id, event_type, plan_id, previous_status, new_status,
      max_branches_snapshot, max_users_snapshot, notes, actor_user_id
    )
    values (
      p_tenant_id, 'reactivated', v_tenant.plan_id, 'active', 'active',
      v_tenant.max_branches, v_tenant.max_users, 'Scheduled cancellation reversed before period end', v_actor
    );

    return jsonb_build_object('mode', 'resumed_active', 'subscription_status', 'active');
  end if;

  select * into v_sess
  from public.create_subscription_checkout_session(
    p_tenant_id,
    v_tenant.plan_id,
    coalesce(nullif(trim(coalesce(p_billing_cycle, '')), ''), v_tenant.billing_cycle, 'monthly'),
    v_tenant.billing_email,
    v_tenant.billing_phone
  );

  return jsonb_build_object(
    'mode', 'checkout_required',
    'checkout_session_id', v_sess.checkout_session_id,
    'invoice_id', v_sess.invoice_id,
    'invoice_number', v_sess.invoice_number,
    'session_token', v_sess.session_token,
    'total_amount', v_sess.total_amount,
    'currency_code', v_sess.currency_code
  );
end;
$$;

revoke all on function public.cancel_tenant_subscription(uuid, boolean, text) from public, anon;
grant execute on function public.cancel_tenant_subscription(uuid, boolean, text) to authenticated, service_role;

revoke all on function public.reactivate_tenant_subscription(uuid, text) from public, anon;
grant execute on function public.reactivate_tenant_subscription(uuid, text) to authenticated, service_role;
