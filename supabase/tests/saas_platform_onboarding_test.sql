-- ============================================================================
-- MK ERP — Phases 11 & 12 Automated SaaS Platform, Quota & Onboarding Tests
-- ============================================================================
-- Verifies:
-- 1. Self-service onboard_new_tenant() creates trial tenant + HQ branch + role.
-- 2. guard_tenant_branch_quota() blocks exceeding max_branches.
-- 3. guard_tenant_membership_quota() blocks exceeding max_users.
-- 4. Non-platform-admin cannot call platform metrics or subscription update RPCs.
-- 5. Platform admin platform_update_tenant_subscription() upgrades quotas & logs event.
-- 6. get_platform_tenant_usage() & get_platform_system_health() return accurate counts.
-- 7. get_pending_approvals_inbox() returns real drafts & enforces strict isolation.
-- ============================================================================

begin;

do $$
declare
  v_starter_plan_id uuid;
  v_business_plan_id uuid;

  v_user_owner uuid := gen_random_uuid();
  v_user_extra1 uuid := gen_random_uuid();
  v_user_extra2 uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_user_plat uuid := gen_random_uuid();

  v_new_tenant_id uuid;
  v_new_branch_id uuid;
  v_new_slug text;
  v_trial_ends timestamptz;

  v_tenant_b uuid := gen_random_uuid();
  v_role_b uuid;
  v_role_owner_acc uuid;

  v_usage_row record;
  v_health_row record;
  v_inbox_count integer;
  v_event_count integer;
  v_blocked boolean;
  v_fy_id uuid := gen_random_uuid();
  v_fp_id uuid := gen_random_uuid();
  v_acc_cash uuid := gen_random_uuid();
  v_acc_sales uuid := gen_random_uuid();
  v_je_id uuid := gen_random_uuid();
begin
  select id into v_starter_plan_id from public.subscription_plans where code = 'starter' limit 1;
  select id into v_business_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_starter_plan_id is null or v_business_plan_id is null then
    raise exception 'PREREQUISITE: subscription_plans missing.';
  end if;

  -- Seed auth users
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_owner, 'owner-onboard@test.local', 'authenticated', 'authenticated', '{"full_name":"Onboard Owner"}'),
    (v_user_extra1, 'extra1@test.local', 'authenticated', 'authenticated', '{"full_name":"Extra One"}'),
    (v_user_extra2, 'extra2@test.local', 'authenticated', 'authenticated', '{"full_name":"Extra Two"}'),
    (v_user_b, 'tenant-b-user@test.local', 'authenticated', 'authenticated', '{"full_name":"Tenant B User"}'),
    (v_user_plat, 'plat-admin-test@test.local', 'authenticated', 'authenticated', '{"full_name":"Platform Admin"}');

  -- Make v_user_plat an active platform admin
  insert into public.platform_admins (user_id, role, is_active)
  values (v_user_plat, 'super_admin', true);

  -- Create Tenant B for isolation tests
  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values (v_tenant_b, 'iso-tenant-b-' || substr(v_tenant_b::text, 1, 6), 'Isolation Tenant B', v_business_plan_id, 'active', 5, 10);

  perform public.provision_tenant_defaults(v_tenant_b);
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';
  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  -- ==========================================================================
  -- TEST 1: Self-service onboard_new_tenant() as ordinary authenticated user
  -- ==========================================================================
  perform set_config('request.jwt.claim.sub', v_user_owner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  select t.tenant_id, t.branch_id, t.slug, t.trial_ends_at
    into v_new_tenant_id, v_new_branch_id, v_new_slug, v_trial_ends
  from public.onboard_new_tenant(
    'شركة اختبار التأسيس',
    'شركة اختبار التأسيس ذ.م.م',
    'onboard-test-' || substr(v_user_owner::text, 1, 6),
    'الفرع الرئيسي',
    'Headquarters',
    'starter',
    'EGP'
  ) t;

  if v_new_tenant_id is null or v_new_branch_id is null or v_trial_ends is null then
    raise exception 'FAIL [Test 1]: onboard_new_tenant did not return valid IDs.';
  end if;

  reset role;

  select count(*) into v_event_count
  from public.subscription_events
  where tenant_id = v_new_tenant_id and event_type = 'trial_started';
  if v_event_count <> 1 then
    raise exception 'FAIL [Test 1b]: trial_started subscription_event missing.';
  end if;

  -- ==========================================================================
  -- TEST 2: guard_tenant_branch_quota() blocks exceeding max_branches (starter=2)
  -- ==========================================================================
  perform set_config('request.jwt.claim.sub', v_user_owner::text, true);
  set local role authenticated;

  -- 2nd branch should succeed (starter max_branches = 2)
  insert into public.branches (tenant_id, code, name, name_ar, is_active)
  values (v_new_tenant_id, 'BR-02', 'Branch 2', 'الفرع الثاني', true);

  -- 3rd active branch must be BLOCKED
  v_blocked := false;
  begin
    insert into public.branches (tenant_id, code, name, name_ar, is_active)
    values (v_new_tenant_id, 'BR-03', 'Branch 3', 'الفرع الثالث', true);
  exception
    when sqlstate 'P0001' then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 2]: guard_tenant_branch_quota allowed exceeding max_branches!';
  end if;

  -- ==========================================================================
  -- TEST 3: guard_tenant_membership_quota() blocks exceeding max_users
  -- ==========================================================================
  reset role;
  -- Lower max_users to 2 via platform admin JWT context to test quota trigger deterministically
  perform set_config('request.jwt.claim.sub', v_user_plat::text, true);
  update public.tenants set max_users = 2 where id = v_new_tenant_id;
  select id into v_role_owner_acc from public.roles where tenant_id = v_new_tenant_id and code = 'branch_accountant';

  perform set_config('request.jwt.claim.sub', v_user_owner::text, true);
  set local role authenticated;

  -- 2nd user should succeed
  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values (v_new_tenant_id, v_user_extra1, v_role_owner_acc, 'all', 'active');

  -- 3rd user must be BLOCKED
  v_blocked := false;
  begin
    insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
    values (v_new_tenant_id, v_user_extra2, v_role_owner_acc, 'all', 'active');
  exception
    when sqlstate 'P0001' then
      v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 3]: guard_tenant_membership_quota allowed exceeding max_users!';
  end if;

  -- ==========================================================================
  -- TEST 4: Non-platform-admin blocked from Platform RPCs
  -- ==========================================================================
  v_blocked := false;
  begin
    perform * from public.get_platform_tenant_usage();
  exception
    when sqlstate '42501' then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 4a]: Non-platform user accessed get_platform_tenant_usage!';
  end if;

  v_blocked := false;
  begin
    perform * from public.get_platform_system_health();
  exception
    when sqlstate '42501' then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 4b]: Non-platform user accessed get_platform_system_health!';
  end if;

  v_blocked := false;
  begin
    perform * from public.platform_update_tenant_subscription(
      v_new_tenant_id, v_business_plan_id, 'active', 10, 50, null, 'hack attempt'
    );
  exception
    when sqlstate '42501' then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 4c]: Non-platform user called platform_update_tenant_subscription!';
  end if;

  -- ==========================================================================
  -- TEST 5 & 6: Platform Admin updates subscription & reads real usage/health
  -- ==========================================================================
  reset role;
  perform set_config('request.jwt.claim.sub', v_user_plat::text, true);
  set local role authenticated;

  perform * from public.platform_update_tenant_subscription(
    v_new_tenant_id, v_business_plan_id, 'active', 5, 25, null, 'Upgraded to Business'
  );

  select * into v_usage_row
  from public.get_platform_tenant_usage()
  where tenant_id = v_new_tenant_id;

  if v_usage_row.subscription_status <> 'active'
     or v_usage_row.max_branches <> 5
     or v_usage_row.branches_count <> 2
     or v_usage_row.active_users_count <> 2 then
    raise exception 'FAIL [Test 5/6]: Unexpected tenant usage metrics: %', v_usage_row;
  end if;

  select * into v_health_row from public.get_platform_system_health();
  if v_health_row.total_tables < 40 or v_health_row.rls_enabled_tables <> v_health_row.total_tables then
    raise exception 'FAIL [Test 6b]: System health RLS check failed (% / %).',
      v_health_row.rls_enabled_tables, v_health_row.total_tables;
  end if;

  -- Now 3rd branch succeeds for tenant owner after upgrade
  reset role;
  perform set_config('request.jwt.claim.sub', v_user_owner::text, true);
  set local role authenticated;

  insert into public.branches (tenant_id, code, name, name_ar, is_active)
  values (v_new_tenant_id, 'BR-03', 'Branch 3', 'الفرع الثالث', true);

  -- ==========================================================================
  -- TEST 7: Unified Approvals Inbox + Cross-Tenant Isolation
  -- ==========================================================================
  reset role;
  insert into public.fiscal_years (id, tenant_id, code, name_ar, start_date, end_date, status)
  values (v_fy_id, v_new_tenant_id, 'FY26', '2026', '2026-01-01', '2026-12-31', 'open');

  insert into public.fiscal_periods (id, tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status)
  values (v_fp_id, v_new_tenant_id, v_fy_id, 1, 'يناير 2026', '2026-01-01', '2026-01-31', 'open');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_acc_cash, v_new_tenant_id, 'asset', '1101', 'الصندوق', 'Cash', 'debit', true, true),
    (v_acc_sales, v_new_tenant_id, 'revenue', '4101', 'المبيعات', 'Sales', 'credit', true, true);

  insert into public.journal_entries (id, tenant_id, fiscal_period_id, entry_date, description, source_module, status, total_debit, total_credit, created_by)
  values (v_je_id, v_new_tenant_id, v_fp_id, '2026-01-15', 'قيد مسودة للاعتماد', 'manual', 'draft', 1500.0000, 1500.0000, v_user_owner);

  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, debit, credit, base_debit, base_credit)
  values
    (v_new_tenant_id, v_je_id, 1, v_acc_cash, v_new_branch_id, 1500.0000, 0, 1500.0000, 0),
    (v_new_tenant_id, v_je_id, 2, v_acc_sales, v_new_branch_id, 0, 1500.0000, 0, 1500.0000);

  -- Owner sees the draft journal in approvals inbox
  perform set_config('request.jwt.claim.sub', v_user_owner::text, true);
  set local role authenticated;

  select count(*) into v_inbox_count
  from public.get_pending_approvals_inbox(v_new_tenant_id, null)
  where document_type = 'journal_entry' and document_id = v_je_id;

  if v_inbox_count <> 1 then
    raise exception 'FAIL [Test 7a]: Expected 1 draft journal in approvals inbox, got %', v_inbox_count;
  end if;

  -- Tenant B user must be denied access to Tenant A inbox
  reset role;
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;

  v_blocked := false;
  begin
    perform * from public.get_pending_approvals_inbox(v_new_tenant_id, null);
  exception
    when sqlstate '42501' then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 7b]: Cross-tenant user accessed get_pending_approvals_inbox!';
  end if;

  reset role;
  raise notice 'ALL 7 SAAS PLATFORM, QUOTA & ONBOARDING TESTS PASSED SUCCESSFULLY!';
end;
$$;

rollback;
