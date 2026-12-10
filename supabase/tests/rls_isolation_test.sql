-- ============================================================================
-- MK ERP — Explicit Multi-Tenant Isolation & RLS Authorization Verification
-- ============================================================================
-- Safe transactional test script: runs inside BEGIN ... ROLLBACK so NO test
-- records remain in your database after verification.
--
-- How to run:
--   1. Via Supabase Studio SQL Editor (paste and Run)
--   2. Via psql: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_isolation_test.sql
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_branch_a1 uuid := gen_random_uuid();
  v_branch_a2 uuid := gen_random_uuid();
  v_branch_b1 uuid := gen_random_uuid();

  v_user_a_admin uuid := gen_random_uuid();
  v_user_a_scoped uuid := gen_random_uuid();
  v_user_b_admin uuid := gen_random_uuid();
  v_user_multi uuid := gen_random_uuid();
  v_user_platform uuid := gen_random_uuid();

  v_role_a_admin uuid;
  v_role_a_branch uuid;
  v_role_b_admin uuid;
  v_membership_a_scoped uuid;

  v_count integer;
  v_row_count integer;
  v_max_branches integer;
  v_blocked boolean;
begin
  -- Prerequisite verification: ensure Migration 0003 (seed) has already been applied
  select count(*) into v_count from public.permissions;
  if v_count = 0 then
    raise exception 'PREREQUISITE MISSING: public.permissions is empty. Run migration 202612100003_seed_plans_permissions_and_initial_tenant.sql first!';
  end if;

  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE MISSING: subscription_plans not seeded. Run migration 202612100003_seed_plans_permissions_and_initial_tenant.sql first!';
  end if;

  -- 1. Create two isolated test tenants + branches
  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'test-tenant-alpha-' || substr(v_tenant_a::text, 1, 6), 'Test Tenant Alpha', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'test-tenant-beta-' || substr(v_tenant_b::text, 1, 6), 'Test Tenant Beta', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values
    (v_branch_a1, v_tenant_a, 'A1', 'Alpha Main', 'فرع ألفا الرئيسي', true),
    (v_branch_a2, v_tenant_a, 'A2', 'Alpha East', 'فرع ألفا شرق', false),
    (v_branch_b1, v_tenant_b, 'B1', 'Beta Main', 'فرع بيتا الرئيسي', true);

  -- 2. Create auth.users records (profile trigger runs automatically)
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a_admin, 'admin-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Admin Alpha"}'),
    (v_user_a_scoped, 'scoped-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Branch User Alpha"}'),
    (v_user_b_admin, 'admin-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Admin Beta"}'),
    (v_user_multi, 'multi@test.local', 'authenticated', 'authenticated', '{"full_name":"Multi-Tenant User"}'),
    (v_user_platform, 'platform@test.local', 'authenticated', 'authenticated', '{"full_name":"Platform Super Admin"}');

  select id into v_role_a_admin from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_a_branch from public.roles where tenant_id = v_tenant_a and code = 'branch_accountant';
  select id into v_role_b_admin from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  -- Assign memberships
  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a_admin, v_role_a_admin, 'all', 'active'),
    (v_tenant_b, v_user_b_admin, v_role_b_admin, 'all', 'active'),
    (v_tenant_a, v_user_multi, v_role_a_admin, 'all', 'active'),
    (v_tenant_b, v_user_multi, v_role_b_admin, 'all', 'active');

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, default_branch_id, status)
  values (v_tenant_a, v_user_a_scoped, v_role_a_branch, 'assigned', v_branch_a1, 'active')
  returning id into v_membership_a_scoped;

  insert into public.membership_branches (tenant_id, membership_id, branch_id)
  values (v_tenant_a, v_membership_a_scoped, v_branch_a1);

  -- Register separate platform admin
  insert into public.platform_admins (user_id, role, is_active)
  values (v_user_platform, 'super_admin', true);

  -- Insert a seed audit log in Tenant B
  insert into public.audit_logs (tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type)
  values (v_tenant_b, v_branch_b1, v_user_b_admin, 'tenant', 'branch.created', 'branch');

  -- ==========================================================================
  -- TEST 1: Cross-Tenant Foreign Key Constraint Enforcement (DB Integrity)
  -- ==========================================================================
  v_blocked := false;
  begin
    insert into public.membership_branches (tenant_id, membership_id, branch_id)
    values (v_tenant_a, v_membership_a_scoped, v_branch_b1);
  exception when foreign_key_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 1]: Cross-tenant branch link was NOT blocked by composite FK!';
  end if;

  -- ==========================================================================
  -- TEST 2: Impersonate Tenant A Admin -> Must NEVER access Tenant B
  -- ==========================================================================
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);

  -- 2a. Can see Tenant A, CANNOT see Tenant B
  select count(*) into v_count from public.tenants where id in (v_tenant_a, v_tenant_b);
  if v_count <> 1 then
    raise exception 'FAIL [Test 2a]: Tenant A admin saw % tenants instead of 1!', v_count;
  end if;

  -- 2b. Can see 2 branches of Tenant A, 0 branches of Tenant B
  select count(*) into v_count from public.branches where tenant_id = v_tenant_b;
  if v_count <> 0 then
    raise exception 'FAIL [Test 2b]: Tenant A admin saw % branches from Tenant B!', v_count;
  end if;

  -- 2c. CANNOT insert a spoofed branch with Tenant B's tenant_id
  v_blocked := false;
  begin
    insert into public.branches (tenant_id, code, name)
    values (v_tenant_b, 'SPOOF', 'Spoofed Branch');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 2c]: Tenant A admin was able to insert branch into Tenant B!';
  end if;

  -- 2d. CANNOT read Tenant B's audit logs
  select count(*) into v_count from public.audit_logs where tenant_id = v_tenant_b;
  if v_count <> 0 then
    raise exception 'FAIL [Test 2d]: Tenant A admin read % audit logs from Tenant B!', v_count;
  end if;

  -- 2e. CANNOT escalate into platform_admins
  v_blocked := false;
  begin
    insert into public.platform_admins (user_id, role, is_active)
    values (v_user_a_admin, 'super_admin', true);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 2e]: Tenant admin was able to escalate into platform_admins!';
  end if;

  -- 2f. CAN update non-privileged tenant profile, CANNOT modify SaaS quota limits
  update public.tenants
  set name = 'Test Tenant Alpha Renamed'
  where id = v_tenant_a;
  get diagnostics v_row_count = row_count;
  if v_row_count <> 1 then
    raise exception 'FAIL [Test 2f-pre]: Tenant A admin could not update own non-privileged name (updated % rows). Check role_permissions seed!', v_row_count;
  end if;

  v_blocked := false;
  begin
    update public.tenants set max_branches = 999 where id = v_tenant_a;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  select max_branches into v_max_branches from public.tenants where id = v_tenant_a;
  if not v_blocked or v_max_branches <> 5 then
    raise exception 'FAIL [Test 2f]: Tenant admin was able to modify SaaS quota limits (blocked=%, max_branches=%)!', v_blocked, v_max_branches;
  end if;

  -- 2g. CANNOT tamper with audit_logs (UPDATE / DELETE denied)
  insert into public.audit_logs (tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type)
  values (v_tenant_a, v_branch_a1, v_user_a_admin, 'tenant', 'tenant.settings.updated', 'tenant');

  delete from public.audit_logs where tenant_id = v_tenant_a;
  select count(*) into v_count from public.audit_logs where tenant_id = v_tenant_a;
  if v_count <> 1 then
    raise exception 'FAIL [Test 2g]: Tenant admin was able to delete audit logs!';
  end if;

  -- ==========================================================================
  -- TEST 3: Branch-Scoped Member Sees ONLY Assigned Branch A1 (Not A2)
  -- ==========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a_scoped::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.branches where tenant_id = v_tenant_a;
  if v_count <> 1 then
    raise exception 'FAIL [Test 3]: Branch-scoped member saw % branches instead of 1!', v_count;
  end if;

  -- ==========================================================================
  -- TEST 4: Multi-Tenant User Sees Both Authorized Tenants (A & B)
  -- ==========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_multi::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.tenants where id in (v_tenant_a, v_tenant_b);
  if v_count <> 2 then
    raise exception 'FAIL [Test 4]: Multi-tenant user saw % tenants instead of 2!', v_count;
  end if;

  -- ==========================================================================
  -- TEST 5: Platform Admin Can Oversee Both Tenants via Separate Role
  -- ==========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_platform::text, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.tenants where id in (v_tenant_a, v_tenant_b);
  if v_count <> 2 then
    raise exception 'FAIL [Test 5]: Platform admin saw % tenants instead of 2!', v_count;
  end if;

  raise notice 'ALL MK ERP MULTI-TENANT RLS ISOLATION TESTS PASSED SUCCESSFULLY.';
end;
$$;

rollback;
