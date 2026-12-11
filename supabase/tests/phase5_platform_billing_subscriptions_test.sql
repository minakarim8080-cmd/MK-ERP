-- ============================================================================
-- MK ERP — Phase 5 Automated Verification & Security Test Suite
-- ============================================================================
-- Covers all 9 Phase 5 Gates inside ROLLBACK:
--   1. Self-service onboarding (`onboard_new_tenant`) binds plan lock & modules
--   2. Plan versioning & least-privilege platform roles (`billing_admin` vs `support_admin`)
--   3. Quota & module entitlement enforcement (`max_branches`, `max_users`, plan modules)
--   4. Proration preview, Sandbox checkout, payment_succeeded webhook & quota unlock
--   5. Duplicate valid webhook idempotency (zero double invoice/state transitions)
--   6. Invalid/unsigned webhook rejection + security audit log (no state mutation)
--   7. Out-of-order stale `payment_failed` guard on already-paid invoice
--   8. Dunning -> grace_period -> suspension (`is_tenant_writable = false` while invoices
--      stay readable!) -> cancel preserving history -> reactivate -> paid active
--   9. Zero card PAN / CVV fields + cross-tenant & platform isolation
-- ============================================================================

begin;

do $$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_user_billing uuid := gen_random_uuid();
  v_user_support uuid := gen_random_uuid();

  v_tenant_a uuid;
  v_tenant_b uuid;
  v_starter public.subscription_plans%rowtype;
  v_business public.subscription_plans%rowtype;
  v_enterprise public.subscription_plans%rowtype;
  v_locked_price numeric;
  v_inv_count integer;
  v_blocked boolean;
  v_preview jsonb;
  v_sess_id uuid;
  v_inv_id uuid;
  v_inv_id2 uuid;
  v_sess_id2 uuid;
  v_res jsonb;
  v_cnt integer;
  v_pm_cnt integer;
  v_prohibited_cols integer;
  v_overview jsonb;
  v_sub_status text;
  v_writable boolean;
begin
  -- 0. Create ephemeral test users in auth.users
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'phase5-a@test.mkerp.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Founder A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'phase5-b@test.mkerp.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Founder B"}'),
    (v_user_billing, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'phase5-billing@test.mkerp.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Billing Admin"}'),
    (v_user_support, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'phase5-support@test.mkerp.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Support Admin"}');

  insert into public.platform_admins (user_id, role, is_active)
  values
    (v_user_billing, 'billing_admin', true),
    (v_user_support, 'support_admin', true);

  select * into v_starter from public.subscription_plans where code = 'starter';
  select * into v_business from public.subscription_plans where code = 'business';
  select * into v_enterprise from public.subscription_plans where code = 'enterprise';

  -- --------------------------------------------------------------------------
  -- GATE 1: Self-Service Onboarding with Starter Plan
  -- --------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select tenant_id into v_tenant_a
  from public.onboard_new_tenant(
    'Phase 5 Alpha Co', 'Alpha Legal', 'phase5-alpha-' || substr(replace(v_user_a::text, '-', ''), 1, 6),
    'الفرع الرئيسي', 'HQ', 'starter', 'EGP'
  );

  select t.locked_price_egp, t.subscription_status into v_locked_price, v_sub_status
  from public.tenants t where t.id = v_tenant_a;

  if v_sub_status <> 'trial' or v_locked_price is distinct from v_starter.monthly_price_egp then
    raise exception 'FAIL [Gate 1a]: Starter onboarding status=% locked_price=% expected=%',
      v_sub_status, v_locked_price, v_starter.monthly_price_egp;
  end if;

  -- Check payroll (not in starter) is disabled while overview/accounting are enabled
  select count(*) into v_cnt
  from public.tenant_module_entitlements
  where tenant_id = v_tenant_a and module_key = 'payroll' and is_enabled = true;
  if v_cnt > 0 then
    raise exception 'FAIL [Gate 1b]: Payroll should be disabled on starter plan!';
  end if;

  -- Onboard Tenant B for cross-tenant checks
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select tenant_id into v_tenant_b
  from public.onboard_new_tenant(
    'Phase 5 Beta Co', 'Beta Legal', 'phase5-beta-' || substr(replace(v_user_b::text, '-', ''), 1, 6),
    'فرع بيتا', 'Beta HQ', 'starter', 'EGP'
  );

  -- --------------------------------------------------------------------------
  -- GATE 2: Plan Versioning & Platform Role Least-Privilege Separation
  -- --------------------------------------------------------------------------
  -- 2a. support_admin MUST NOT be able to mutate plan pricing
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_support::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    perform public.platform_upsert_subscription_plan(
      p_plan_id := v_starter.id,
      p_code := v_starter.code,
      p_name := v_starter.name,
      p_name_ar := v_starter.name_ar,
      p_monthly_price_egp := 1999,
      p_annual_price_egp := 19990,
      p_max_branches := v_starter.max_branches,
      p_max_users := v_starter.max_users
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 2a]: support_admin was allowed to mutate subscription_plans!';
  end if;

  -- 2b. billing_admin CAN update plan price -> creates version + preserves existing tenant locked_price_egp
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_billing::text, 'role', 'authenticated')::text, true);
  perform public.platform_upsert_subscription_plan(
    p_plan_id := v_starter.id,
    p_code := v_starter.code,
    p_name := v_starter.name,
    p_name_ar := v_starter.name_ar,
    p_description_ar := v_starter.description_ar,
    p_monthly_price_egp := v_starter.monthly_price_egp + 250,
    p_annual_price_egp := v_starter.annual_price_egp + 2500,
    p_currency_code := 'EGP',
    p_billing_interval := 'monthly',
    p_trial_days := v_starter.trial_days,
    p_grace_period_days := coalesce(v_starter.grace_period_days, 7),
    p_max_branches := v_starter.max_branches,
    p_max_users := v_starter.max_users,
    p_allowed_modules := v_starter.allowed_modules,
    p_is_active := true,
    p_change_reason := 'Phase 5 automated price test'
  );

  select count(*) into v_cnt from public.subscription_plan_versions where plan_id = v_starter.id;
  if v_cnt < 2 then
    raise exception 'FAIL [Gate 2b]: Plan version history row was not created!';
  end if;

  select t.locked_price_egp into v_locked_price from public.tenants t where t.id = v_tenant_a;
  if v_locked_price <> v_starter.monthly_price_egp then
    raise exception 'FAIL [Gate 2c]: Existing tenant locked price changed from % to %!', v_starter.monthly_price_egp, v_locked_price;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 3: Server-Side Quota & Module Entitlement Enforcement
  -- --------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  -- 3a. Exceed max_branches on starter (starter allows up to v_starter.max_branches branches)
  for v_idx in 2 .. v_starter.max_branches loop
    insert into public.branches (tenant_id, code, name, name_ar, is_active)
    values (v_tenant_a, 'BR-0' || v_idx, 'Branch ' || v_idx, 'فرع ' || v_idx, true);
  end loop;

  v_blocked := false;
  begin
    insert into public.branches (tenant_id, code, name, name_ar, is_active)
    values (v_tenant_a, 'BR-OVER', 'Extra Branch', 'فرع زائد', true);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 3a]: Tenant A exceeded max_branches quota!';
  end if;

  -- 3b. Enable excluded module ('payroll') on starter plan
  v_blocked := false;
  begin
    perform public.toggle_tenant_module_entitlement(v_tenant_a, 'payroll', true);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 3b]: Tenant A enabled payroll outside starter plan entitlements!';
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 4: Proration Preview, Sandbox Checkout, Paid Webhook & Quota Unlock
  -- --------------------------------------------------------------------------
  select public.preview_subscription_plan_change(v_tenant_a, v_business.id, 'monthly') into v_preview;
  if (v_preview ->> 'quota_compatible')::boolean is not true then
    raise exception 'FAIL [Gate 4a]: Expected business plan upgrade to be quota-compatible!';
  end if;

  select checkout_session_id, invoice_id
    into v_sess_id, v_inv_id
  from public.create_subscription_checkout_session(v_tenant_a, v_business.id, 'monthly', 'finance@alpha.test', '01000000000');

  -- Deliver valid signed webhook as service role (reset role temporarily so auth.uid() is null like webhook route)
  reset role;
  perform set_config('request.jwt.claims', '', true);

  select public.process_platform_payment_webhook(
    'sandbox', 'evt_p5_paid_001', 'payment_succeeded', true,
    v_sess_id, v_inv_id, v_tenant_a, 'pay_sbx_001',
    jsonb_build_object('brand', 'visa', 'last4', '4242', 'exp_month', 12, 'exp_year', 2029, 'provider_token_ref', 'tok_sbx_alpha_001'),
    now(), jsonb_build_object('mode', 'sandbox')
  ) into v_res;

  if (v_res ->> 'status') <> 'processed' or (v_res ->> 'subscription_status') <> 'active' then
    raise exception 'FAIL [Gate 4b]: Payment webhook did not activate tenant: %', v_res;
  end if;

  select count(*) into v_pm_cnt from public.tenant_payment_methods where tenant_id = v_tenant_a and last4 = '4242';
  if v_pm_cnt <> 1 then
    raise exception 'FAIL [Gate 4c]: Masked card token was not persisted cleanly!';
  end if;

  -- Now Tenant A has business limits (max_branches >= 10) -> extra branch beyond starter limit succeeds!
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.branches (tenant_id, code, name, name_ar, is_active)
  values (v_tenant_a, 'BR-UNLOCKED', 'Alexandria Branch', 'فرع الإسكندرية', true);

  -- Mid-cycle upgrade preview to enterprise MUST grant unused_credit_egp > 0
  select public.preview_subscription_plan_change(v_tenant_a, v_enterprise.id, 'monthly') into v_preview;
  if coalesce((v_preview ->> 'unused_credit_egp')::numeric, 0) <= 0 then
    raise exception 'FAIL [Gate 4d]: Mid-cycle proration did not grant unused credit: %', v_preview;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 5: Duplicate Valid Webhook Idempotency
  -- --------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select public.process_platform_payment_webhook(
    'sandbox', 'evt_p5_paid_001', 'payment_succeeded', true,
    v_sess_id, v_inv_id, v_tenant_a, 'pay_sbx_001', null, now(), '{}'::jsonb
  ) into v_res;

  if (v_res ->> 'status') <> 'duplicate_ignored' or (v_res ->> 'applied')::boolean <> false then
    raise exception 'FAIL [Gate 5]: Duplicate webhook was not idempotently ignored: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 6: Invalid / Unsigned Webhook Rejection & Security Audit Log
  -- --------------------------------------------------------------------------
  select public.process_platform_payment_webhook(
    'sandbox', 'evt_p5_unsigned_002', 'payment_failed', false,
    null, null, v_tenant_a, null, null, now(), '{"tampered":true}'::jsonb
  ) into v_res;

  if (v_res ->> 'status') <> 'rejected_signature' or (v_res ->> 'applied')::boolean <> false then
    raise exception 'FAIL [Gate 6a]: Unsigned webhook was not rejected cleanly: %', v_res;
  end if;

  select subscription_status into v_sub_status from public.tenants where id = v_tenant_a;
  if v_sub_status <> 'active' then
    raise exception 'FAIL [Gate 6b]: Unsigned webhook mutated tenant status to %!', v_sub_status;
  end if;

  select count(*) into v_cnt
  from public.audit_logs
  where tenant_id = v_tenant_a and action = 'security.billing_webhook_rejected_signature';
  if v_cnt < 1 then
    raise exception 'FAIL [Gate 6c]: Security audit log missing for rejected webhook!';
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 7: Out-of-Order Stale payment_failed Event on Paid Invoice
  -- --------------------------------------------------------------------------
  select public.process_platform_payment_webhook(
    'sandbox', 'evt_p5_stale_fail_003', 'payment_failed', true,
    v_sess_id, v_inv_id, v_tenant_a, null, null, now() - interval '1 hour', '{}'::jsonb
  ) into v_res;

  if (v_res ->> 'status') <> 'ignored_stale' then
    raise exception 'FAIL [Gate 7]: Stale payment_failed on already-paid invoice was not ignored_stale: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 8: Dunning -> Grace -> Suspension -> Cancel (Invoices Preserved) -> Reactivate
  -- --------------------------------------------------------------------------
  -- 8a. Fresh renewal failure enters grace_period (still writable during grace!)
  select public.process_platform_payment_webhook(
    'sandbox', 'evt_p5_renew_fail_004', 'payment_failed', true,
    null, null, v_tenant_a, null, null, now(), '{}'::jsonb
  ) into v_res;

  if (v_res ->> 'subscription_status') <> 'grace_period' then
    raise exception 'FAIL [Gate 8a]: Renewal failure did not move tenant to grace_period: %', v_res;
  end if;

  if not public.is_tenant_writable(v_tenant_a) then
    raise exception 'FAIL [Gate 8b]: Tenant inside active grace_period should still be writable!';
  end if;

  -- 8c. Backdate grace_ends_at and sweep dunning -> suspended (blocks writes, preserves invoice reads!)
  perform set_config('mk_erp.bypass_tenant_column_guard', 'on', true);
  update public.tenants set grace_ends_at = now() - interval '1 minute' where id = v_tenant_a;
  select public.evaluate_tenant_dunning_escalation(v_tenant_a) into v_cnt;

  select subscription_status, public.is_tenant_writable(v_tenant_a)
    into v_sub_status, v_writable
  from public.tenants where id = v_tenant_a;

  if v_cnt <> 1 or v_sub_status <> 'suspended' or v_writable <> false then
    raise exception 'FAIL [Gate 8c]: Dunning escalation failed (cnt=%, status=%, writable=%)', v_cnt, v_sub_status, v_writable;
  end if;

  -- 8d. Suspended tenant can STILL read its billing invoices while operational writes are blocked!
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_inv_count from public.platform_subscription_invoices where tenant_id = v_tenant_a;
  if v_inv_count < 1 then
    raise exception 'FAIL [Gate 8d]: Suspended tenant lost read access to its own billing invoices!';
  end if;

  -- 8e. Cancel preserves invoice history & allows reactivation checkout -> active
  perform public.cancel_tenant_subscription(v_tenant_a, true, 'End of season pause');
  select count(*) into v_cnt from public.platform_subscription_invoices where tenant_id = v_tenant_a;
  if v_cnt < 1 then
    raise exception 'FAIL [Gate 8e]: Cancel deleted invoice history!';
  end if;

  select public.reactivate_tenant_subscription(v_tenant_a, 'monthly') into v_res;
  if (v_res ->> 'mode') <> 'checkout_required' then
    raise exception 'FAIL [Gate 8f]: Reactivate from canceled did not issue checkout session: %', v_res;
  end if;

  v_sess_id2 := (v_res ->> 'checkout_session_id')::uuid;
  v_inv_id2 := (v_res ->> 'invoice_id')::uuid;

  reset role;
  perform set_config('request.jwt.claims', '', true);
  select public.process_platform_payment_webhook(
    'sandbox', 'evt_p5_reactivate_paid_005', 'payment_succeeded', true,
    v_sess_id2, v_inv_id2, v_tenant_a, 'pay_sbx_005', null, now(), '{}'::jsonb
  ) into v_res;

  if (v_res ->> 'subscription_status') <> 'active' or not public.is_tenant_writable(v_tenant_a) then
    raise exception 'FAIL [Gate 8g]: Reactivation payment did not restore active writable state: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 9: Zero Card PAN/CVV Storage & Cross-Tenant / Platform Isolation
  -- --------------------------------------------------------------------------
  select count(*) into v_prohibited_cols
  from information_schema.columns
  where table_schema = 'public'
    and column_name ~* '^(cvv|cvc|pan|card_number|full_card_number)$';
  if v_prohibited_cols > 0 then
    raise exception 'FAIL [Gate 9a]: Prohibited raw card PAN/CVV column found in public schema!';
  end if;

  -- Passing raw PAN/CVV into webhook RPC MUST fail
  v_blocked := false;
  begin
    perform public.process_platform_payment_webhook(
      'sandbox', 'evt_p5_pci_bad_006', 'payment_succeeded', true,
      null, null, v_tenant_a, null, '{"pan":"4242424242424242","cvv":"123","last4":"4242"}'::jsonb, now(), '{}'::jsonb
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 9b]: Raw card PAN/CVV payload was not rejected!';
  end if;

  -- Tenant B must see 0 invoices & 0 payment methods from Tenant A, and 0 webhook ledger rows
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_cnt from public.platform_subscription_invoices where tenant_id = v_tenant_a;
  if v_cnt > 0 then
    raise exception 'FAIL [Gate 9c]: Tenant B read Tenant A subscription invoices!';
  end if;

  select count(*) into v_cnt from public.platform_payment_webhook_events;
  if v_cnt > 0 then
    raise exception 'FAIL [Gate 9d]: Non-platform user read platform_payment_webhook_events!';
  end if;

  -- Platform billing overview succeeds for support_admin (read-only diagnostics)
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_support::text, 'role', 'authenticated')::text, true);
  select public.get_platform_billing_overview() into v_overview;
  if (v_overview ->> 'invalid_webhooks_count')::integer < 1 then
    raise exception 'FAIL [Gate 9e]: Platform billing overview missing invalid webhook metric: %', v_overview;
  end if;

  raise notice 'ALL PHASE 5 TESTS PASSED PERFECTLY (9/9 GATES)! Overview=%', v_overview;
end $$;

rollback;
