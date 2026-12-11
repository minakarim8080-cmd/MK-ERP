-- ============================================================================
-- MK ERP — Phase 5: Idempotent Payment Webhooks, Out-of-Order Guards & Dunning
-- Migration 0050
-- ============================================================================

-- 1. Signed Idempotent Payment Webhook Processor
create or replace function public.process_platform_payment_webhook(
  p_provider text,
  p_provider_event_id text,
  p_event_type text,
  p_signature_valid boolean,
  p_checkout_session_id uuid default null,
  p_invoice_id uuid default null,
  p_tenant_id uuid default null,
  p_provider_ref text default null,
  p_masked_card jsonb default null,
  p_occurred_at timestamptz default now(),
  p_raw_summary jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_provider text := lower(trim(coalesce(p_provider, 'sandbox')));
  v_event_id text := trim(coalesce(p_provider_event_id, ''));
  v_event_type text := lower(trim(coalesce(p_event_type, '')));
  v_occurred_at timestamptz := coalesce(p_occurred_at, now());
  v_session public.platform_checkout_sessions%rowtype;
  v_invoice public.platform_subscription_invoices%rowtype;
  v_tenant public.tenants%rowtype;
  v_plan public.subscription_plans%rowtype;
  v_tenant_id uuid := p_tenant_id;
  v_invoice_id uuid := p_invoice_id;
  v_session_id uuid := p_checkout_session_id;
  v_existing_status text;
  v_cycle text;
  v_plan_id uuid;
  v_locked_price numeric(14, 2);
  v_period_end timestamptz;
  v_grace_ends timestamptz;
  v_last4 text;
  v_brand text;
  v_token_ref text;
  v_exp_month integer;
  v_exp_year integer;
  v_holder text;
begin
  if char_length(v_event_id) < 3 then
    raise exception 'provider_event_id is required.' using errcode = 'P0001';
  end if;

  -- Strict PCI guard: reject any raw PAN/CVV anywhere in payload
  if (p_masked_card is not null and (p_masked_card ?| array['pan', 'card_number', 'cvv', 'cvc', 'full_number', 'full_card_number']))
     or (p_raw_summary is not null and (p_raw_summary ?| array['pan', 'card_number', 'cvv', 'cvc', 'full_number', 'full_card_number']))
  then
    raise exception 'Security violation: raw card PAN or CVV is strictly prohibited.'
      using errcode = '42501';
  end if;

  if v_session_id is not null then
    select * into v_session from public.platform_checkout_sessions where id = v_session_id for update;
    if found then
      v_tenant_id := coalesce(v_tenant_id, v_session.tenant_id);
      v_invoice_id := coalesce(v_invoice_id, v_session.invoice_id);
    end if;
  end if;

  if v_invoice_id is not null then
    select * into v_invoice from public.platform_subscription_invoices where id = v_invoice_id for update;
    if found then
      v_tenant_id := coalesce(v_tenant_id, v_invoice.tenant_id);
    end if;
  end if;

  -- Caller authorization: webhook route (auth.uid() is null via service_role),
  -- billing/super platform admin, or sandbox tenant admin for own tenant
  if v_actor is not null and not (
    public.has_platform_role(array['super_admin', 'billing_admin'])
    or (v_tenant_id is not null and public.has_tenant_permission(v_tenant_id, 'tenant.settings.manage'))
  ) then
    raise exception 'Permission denied to invoke payment webhook processor.'
      using errcode = '42501';
  end if;

  -- Reject unsigned / invalid signature cleanly and record security event without mutating tenant
  if not coalesce(p_signature_valid, false) then
    insert into public.platform_payment_webhook_events (
      provider, provider_event_id, event_type, signature_valid,
      tenant_id, invoice_id, checkout_session_id, processing_status,
      occurred_at, payload_summary, error_message
    )
    values (
      v_provider, v_event_id, v_event_type, false,
      v_tenant_id, v_invoice_id, v_session_id, 'rejected_signature',
      v_occurred_at, coalesce(p_raw_summary, '{}'::jsonb), 'Invalid or missing webhook HMAC signature'
    )
    on conflict (provider, provider_event_id) do nothing;

    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      v_tenant_id, v_actor, 'system', 'security.billing_webhook_rejected_signature',
      'payment_webhook', v_invoice_id,
      jsonb_build_object(
        'provider', v_provider,
        'provider_event_id', v_event_id,
        'event_type', v_event_type
      )
    );

    return jsonb_build_object('status', 'rejected_signature', 'applied', false);
  end if;

  -- Idempotency check on (provider, provider_event_id)
  select processing_status into v_existing_status
  from public.platform_payment_webhook_events
  where provider = v_provider and provider_event_id = v_event_id;

  if found and v_existing_status in ('processed', 'ignored_stale', 'duplicate_ignored') then
    return jsonb_build_object(
      'status', 'duplicate_ignored',
      'applied', false,
      'previous_status', v_existing_status
    );
  end if;

  if v_tenant_id is null then
    raise exception 'Unable to resolve tenant_id for webhook event %.', v_event_id
      using errcode = 'P0002';
  end if;

  select * into v_tenant from public.tenants where id = v_tenant_id for update;
  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  v_plan_id := coalesce(v_session.plan_id, v_invoice.plan_id, v_tenant.plan_id);
  if v_plan_id is not null then
    select * into v_plan from public.subscription_plans where id = v_plan_id;
  end if;

  v_cycle := coalesce(v_session.billing_cycle, v_invoice.billing_cycle, v_tenant.billing_cycle, 'monthly');

  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);

  if v_event_type in ('payment_succeeded', 'subscription_renewed') then
    if v_invoice.id is not null and v_invoice.status = 'refunded' then
      insert into public.platform_payment_webhook_events (
        provider, provider_event_id, event_type, signature_valid, tenant_id,
        invoice_id, checkout_session_id, processing_status, occurred_at,
        payload_summary, error_message
      )
      values (
        v_provider, v_event_id, v_event_type, true, v_tenant_id,
        v_invoice.id, v_session.id, 'ignored_stale', v_occurred_at,
        coalesce(p_raw_summary, '{}'::jsonb), 'Invoice already refunded'
      )
      on conflict (provider, provider_event_id) do nothing;
      return jsonb_build_object('status', 'ignored_stale', 'applied', false);
    end if;

    if v_invoice.id is not null then
      update public.platform_subscription_invoices
      set
        status = 'paid',
        paid_at = v_occurred_at,
        provider = v_provider,
        provider_reference = coalesce(nullif(trim(coalesce(p_provider_ref, '')), ''), v_event_id),
        updated_at = now()
      where id = v_invoice.id;
    end if;

    if v_session.id is not null then
      update public.platform_checkout_sessions
      set status = 'completed', completed_at = v_occurred_at
      where id = v_session.id;
    end if;

    v_locked_price := case
      when v_plan.id is null then coalesce(v_tenant.locked_price_egp, 0)
      when v_cycle = 'annual' then v_plan.annual_price_egp
      else v_plan.monthly_price_egp
    end;
    v_period_end := v_occurred_at + case when v_cycle = 'annual' then interval '1 year' else interval '1 month' end;

    update public.tenants
    set
      plan_id = coalesce(v_plan.id, plan_id),
      subscription_status = 'active',
      max_branches = coalesce(v_plan.max_branches, max_branches),
      max_users = coalesce(v_plan.max_users, max_users),
      billing_cycle = v_cycle,
      locked_price_egp = v_locked_price,
      locked_plan_version = coalesce(v_plan.version_number, locked_plan_version, 1),
      current_period_start = v_occurred_at,
      current_period_end = v_period_end,
      grace_ends_at = null,
      canceled_at = null,
      cancel_at_period_end = false,
      is_active = true,
      updated_at = now()
    where id = v_tenant_id;

    if v_plan.id is not null then
      update public.tenant_module_entitlements e
      set
        is_enabled = case
          when e.module_key in ('overview', 'accounting') then true
          else (e.module_key = any(v_plan.allowed_modules))
        end,
        updated_at = now()
      where e.tenant_id = v_tenant_id;
    end if;

    if p_masked_card is not null and (p_masked_card ->> 'last4') ~ '^[0-9]{4}$' then
      v_last4 := p_masked_card ->> 'last4';
      v_brand := coalesce(nullif(lower(p_masked_card ->> 'brand'), ''), 'visa');
      if v_brand not in ('visa', 'mastercard', 'meeza', 'amex', 'other') then
        v_brand := 'other';
      end if;
      v_exp_month := greatest(1, least(12, coalesce((p_masked_card ->> 'exp_month')::integer, 12)));
      v_exp_year := greatest(2024, least(2100, coalesce((p_masked_card ->> 'exp_year')::integer, 2030)));
      v_holder := nullif(trim(coalesce(p_masked_card ->> 'holder_name', '')), '');
      v_token_ref := coalesce(
        nullif(trim(coalesce(p_masked_card ->> 'provider_token_ref', '')), ''),
        'tok_' || v_provider || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)
      );

      update public.tenant_payment_methods
      set is_default = false, updated_at = now()
      where tenant_id = v_tenant_id and is_default = true;

      insert into public.tenant_payment_methods (
        tenant_id, provider, provider_token_ref, brand, last4,
        exp_month, exp_year, holder_name, is_default, is_active, created_by
      )
      values (
        v_tenant_id,
        case when v_provider in ('sandbox', 'paymob', 'stripe', 'fawry') then v_provider else 'sandbox' end,
        v_token_ref, v_brand, v_last4, v_exp_month, v_exp_year, v_holder, true, true, v_actor
      );
    end if;

    insert into public.subscription_events (
      tenant_id, event_type, plan_id, previous_status, new_status,
      max_branches_snapshot, max_users_snapshot, notes, actor_user_id
    )
    values (
      v_tenant_id,
      case when v_event_type = 'subscription_renewed' then 'renewed' else 'checkout_completed' end,
      coalesce(v_plan.id, v_tenant.plan_id), v_tenant.subscription_status, 'active',
      coalesce(v_plan.max_branches, v_tenant.max_branches),
      coalesce(v_plan.max_users, v_tenant.max_users),
      format('Payment confirmed via %s (%s)', v_provider, v_event_id),
      v_actor
    );

    insert into public.notifications (
      tenant_id, category, severity, title_ar, title_en, body_ar, body_en, action_href
    )
    values (
      v_tenant_id, 'system', 'success',
      'تم تفعيل الاشتراك وتأكيد السداد',
      'Subscription Activated & Payment Confirmed',
      format('تم تأكيد سداد اشتراك باقة (%s) وتحديث الصلاحيات والحدود فورًا.', coalesce(v_plan.name_ar, 'MK ERP')),
      'Subscription payment confirmed and tenant limits unlocked.',
      '/settings/billing'
    );

  elsif v_event_type = 'payment_failed' then
    -- Out-of-order guard: ignore stale failure arriving after newer paid invoice or active period start
    if (v_invoice.id is not null and v_invoice.status = 'paid')
       or (v_tenant.subscription_status = 'active'
           and v_tenant.current_period_start is not null
           and v_occurred_at < v_tenant.current_period_start)
    then
      insert into public.platform_payment_webhook_events (
        provider, provider_event_id, event_type, signature_valid, tenant_id,
        invoice_id, checkout_session_id, processing_status, occurred_at,
        payload_summary, error_message
      )
      values (
        v_provider, v_event_id, v_event_type, true, v_tenant_id,
        v_invoice.id, v_session.id, 'ignored_stale', v_occurred_at,
        coalesce(p_raw_summary, '{}'::jsonb), 'Stale failure event ignored because newer payment succeeded'
      )
      on conflict (provider, provider_event_id) do nothing;
      return jsonb_build_object('status', 'ignored_stale', 'applied', false);
    end if;

    if v_invoice.id is not null then
      update public.platform_subscription_invoices
      set status = 'failed', updated_at = now()
      where id = v_invoice.id;
    end if;

    if v_session.id is not null then
      update public.platform_checkout_sessions
      set status = 'failed'
      where id = v_session.id;
    end if;

    v_grace_ends := case
      when coalesce(v_plan.grace_period_days, 7) > 0
        then v_occurred_at + make_interval(days => coalesce(v_plan.grace_period_days, 7))
      else null
    end;

    update public.tenants
    set
      subscription_status = case when v_grace_ends is not null then 'grace_period' else 'past_due' end,
      grace_ends_at = v_grace_ends,
      updated_at = now()
    where id = v_tenant_id;

    insert into public.subscription_events (
      tenant_id, event_type, plan_id, previous_status, new_status,
      max_branches_snapshot, max_users_snapshot, notes, actor_user_id
    )
    values (
      v_tenant_id, 'payment_failed', v_tenant.plan_id, v_tenant.subscription_status,
      case when v_grace_ends is not null then 'grace_period' else 'past_due' end,
      v_tenant.max_branches, v_tenant.max_users,
      format('Payment failed (%s); dunning grace until %s', v_event_id, coalesce(v_grace_ends::text, 'none')),
      v_actor
    );

    insert into public.notifications (
      tenant_id, category, severity, title_ar, title_en, body_ar, body_en, action_href
    )
    values (
      v_tenant_id, 'system', 'critical',
      'فشل سداد الاشتراك — بدأت مهلة السماح',
      'Subscription Payment Failed — Grace Period Started',
      'تعذّر تحصيل دفعة الاشتراك. يرجى تحديث وسيلة الدفع أو إتمام السداد من صفحة الفوترة قبل تعليق الكتابة.',
      'Subscription payment failed. Settle your open invoice to avoid suspension.',
      '/settings/billing'
    );

  elsif v_event_type = 'grace_expired' then
    if v_tenant.subscription_status not in ('past_due', 'grace_period') then
      insert into public.platform_payment_webhook_events (
        provider, provider_event_id, event_type, signature_valid, tenant_id,
        invoice_id, checkout_session_id, processing_status, occurred_at,
        payload_summary, error_message
      )
      values (
        v_provider, v_event_id, v_event_type, true, v_tenant_id,
        v_invoice_id, v_session_id, 'ignored_stale', v_occurred_at,
        coalesce(p_raw_summary, '{}'::jsonb), 'Tenant not in past_due/grace_period'
      )
      on conflict (provider, provider_event_id) do nothing;
      return jsonb_build_object('status', 'ignored_stale', 'applied', false);
    end if;

    update public.tenants
    set subscription_status = 'suspended', updated_at = now()
    where id = v_tenant_id;

    insert into public.subscription_events (
      tenant_id, event_type, plan_id, previous_status, new_status,
      max_branches_snapshot, max_users_snapshot, notes, actor_user_id
    )
    values (
      v_tenant_id, 'suspended', v_tenant.plan_id, v_tenant.subscription_status, 'suspended',
      v_tenant.max_branches, v_tenant.max_users, 'Grace period expired; tenant moved to read-only suspended state', v_actor
    );

  elsif v_event_type = 'refunded' then
    if v_invoice.id is not null then
      update public.platform_subscription_invoices
      set status = 'refunded', updated_at = now()
      where id = v_invoice.id;
    end if;

    insert into public.subscription_events (
      tenant_id, event_type, plan_id, previous_status, new_status,
      max_branches_snapshot, max_users_snapshot, notes, actor_user_id
    )
    values (
      v_tenant_id, 'refunded', v_tenant.plan_id, v_tenant.subscription_status, v_tenant.subscription_status,
      v_tenant.max_branches, v_tenant.max_users, format('Subscription invoice refunded (%s)', v_event_id), v_actor
    );
  else
    raise exception 'Unsupported billing webhook event_type: %', v_event_type
      using errcode = 'P0001';
  end if;

  insert into public.platform_payment_webhook_events (
    provider, provider_event_id, event_type, signature_valid, tenant_id,
    invoice_id, checkout_session_id, processing_status, occurred_at, payload_summary
  )
  values (
    v_provider, v_event_id, v_event_type, true, v_tenant_id,
    v_invoice.id, v_session.id, 'processed', v_occurred_at, coalesce(p_raw_summary, '{}'::jsonb)
  )
  on conflict (provider, provider_event_id) do update
    set processing_status = 'processed', processed_at = now();

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_tenant_id, v_actor, 'system', 'billing.webhook_processed',
    'platform_subscription_invoice', coalesce(v_invoice.id, v_tenant_id),
    jsonb_build_object(
      'provider', v_provider,
      'provider_event_id', v_event_id,
      'event_type', v_event_type
    )
  );

  return jsonb_build_object(
    'status', 'processed',
    'applied', true,
    'tenant_id', v_tenant_id,
    'subscription_status', (select subscription_status from public.tenants where id = v_tenant_id)
  );
end;
$$;

-- 2. Scheduled / On-Demand Dunning Grace-Period Escalation Sweep
create or replace function public.evaluate_tenant_dunning_escalation(
  p_tenant_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  if auth.uid() is not null and not public.has_platform_role(array['super_admin', 'billing_admin']) then
    raise exception 'Access denied: platform super_admin or billing_admin privileges required.'
      using errcode = '42501';
  end if;

  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);

  for v_row in
    select id, plan_id, subscription_status, max_branches, max_users
    from public.tenants
    where (p_tenant_id is null or id = p_tenant_id)
      and subscription_status = 'grace_period'
      and grace_ends_at is not null
      and grace_ends_at <= now()
    for update
  loop
    update public.tenants
    set subscription_status = 'suspended', updated_at = now()
    where id = v_row.id;

    insert into public.subscription_events (
      tenant_id, event_type, plan_id, previous_status, new_status,
      max_branches_snapshot, max_users_snapshot, notes, actor_user_id
    )
    values (
      v_row.id, 'suspended', v_row.plan_id, v_row.subscription_status, 'suspended',
      v_row.max_branches, v_row.max_users, 'Grace period deadline elapsed; auto-suspended', auth.uid()
    );

    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      v_row.id, auth.uid(),
      case when auth.uid() is null then 'system' else 'platform' end,
      'billing.dunning_grace_expired', 'tenant', v_row.id,
      jsonb_build_object('previous_status', v_row.subscription_status, 'new_status', 'suspended')
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.process_platform_payment_webhook(text, text, text, boolean, uuid, uuid, uuid, text, jsonb, timestamptz, jsonb) from public, anon;
grant execute on function public.process_platform_payment_webhook(text, text, text, boolean, uuid, uuid, uuid, text, jsonb, timestamptz, jsonb) to authenticated, service_role;

revoke all on function public.evaluate_tenant_dunning_escalation(uuid) from public, anon;
grant execute on function public.evaluate_tenant_dunning_escalation(uuid) to authenticated, service_role;
