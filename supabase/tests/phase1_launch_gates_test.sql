-- =============================================================================
-- MK ERP — Phase 1 Launch Gates Verification Tests
-- Transactional verification: rolls back completely, leaving zero test data.
-- =============================================================================

begin;

do $$
declare
  v_tenant_a uuid;
  v_tenant_b uuid;
  v_user_a_admin uuid := gen_random_uuid();
  v_user_a_chief uuid := gen_random_uuid();
  v_user_a_invitee uuid := gen_random_uuid();
  v_user_wrong_email uuid := gen_random_uuid();
  v_user_b_admin uuid := gen_random_uuid();

  v_role_a_admin uuid;
  v_role_a_chief uuid;
  v_role_a_branch uuid;
  v_role_a_auditor uuid;
  v_role_b_admin uuid;

  v_le_a_1 uuid;
  v_le_a_2 uuid;
  v_br_1 uuid;
  v_br_2 uuid;
  v_br_3 uuid;

  v_inv_id uuid;
  v_inv_token text;
  v_inv_exp timestamptz;
  v_inv_revoked_id uuid;
  v_inv_revoked_token text;
  v_inv_expired_token text;
  v_inv_expired_id uuid;

  v_acc_membership_id uuid;
  v_custom_role_id uuid;
  v_je_id uuid;
  v_acc_1 uuid;
  v_acc_2 uuid;
  v_m_admin_id uuid;
  v_blocked boolean;
begin
  -- Bootstrap test users & 2 isolated tenants
  insert into auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  values
    (v_user_a_admin, '00000000-0000-0000-0000-000000000000', 'p1_a_admin_' || left(v_user_a_admin::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Admin A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_a_chief, '00000000-0000-0000-0000-000000000000', 'p1_a_chief_' || left(v_user_a_chief::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Chief A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_a_invitee, '00000000-0000-0000-0000-000000000000', 'invitee_' || left(v_user_a_invitee::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Invitee User"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_wrong_email, '00000000-0000-0000-0000-000000000000', 'wrong_' || left(v_user_wrong_email::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Wrong Email"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_b_admin, '00000000-0000-0000-0000-000000000000', 'p1_b_admin_' || left(v_user_b_admin::text, 8) || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Admin B"}'::jsonb, 'authenticated', 'authenticated', now(), now());

  insert into public.tenants (slug, name, currency_code, subscription_status, max_branches, max_users, settings, is_active)
  values ('p1-a-' || left(v_user_a_admin::text, 8), 'شركة المرحلة 1 أ', 'EGP', 'active', 5, 4, '{"enforce_segregation_of_duties": true}'::jsonb, true)
  returning id into v_tenant_a;

  insert into public.tenants (slug, name, currency_code, subscription_status, max_branches, max_users, is_active)
  values ('p1-b-' || left(v_user_b_admin::text, 8), 'شركة المرحلة 1 ب', 'EGP', 'active', 5, 5, true)
  returning id into v_tenant_b;

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  select id into v_role_a_admin from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_a_chief from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_a_branch from public.roles where tenant_id = v_tenant_a and code = 'branch_accountant';
  select id into v_role_a_auditor from public.roles where tenant_id = v_tenant_a and code = 'auditor';
  select id into v_role_b_admin from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values (v_tenant_a, v_user_a_admin, v_role_a_admin, 'all', 'active')
  returning id into v_m_admin_id;

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a_chief, v_role_a_chief, 'all', 'active'),
    (v_tenant_b, v_user_b_admin, v_role_b_admin, 'all', 'active');

  -- =========================================================================
  -- Test 1: Legal Entity Separation & 3 Branches inside Tenant A
  -- =========================================================================
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);

  insert into public.legal_entities (tenant_id, code, legal_name_ar, legal_name_en, tax_registration_number, is_default)
  values
    (v_tenant_a, 'LE-01', 'شركة أ التجارية ش.م.م', 'Company A Trading LLC', '100-200-300', true)
    returning id into v_le_a_1;

  insert into public.legal_entities (tenant_id, code, legal_name_ar, legal_name_en, tax_registration_number, is_default)
  values
    (v_tenant_a, 'LE-02', 'شركة أ للتصنيع ش.م.م', 'Company A Manufacturing LLC', '400-500-600', false)
    returning id into v_le_a_2;

  insert into public.branches (tenant_id, legal_entity_id, code, name, name_ar, is_headquarters)
  values (v_tenant_a, v_le_a_1, 'BR-01', 'Branch 1', 'الفرع 1', true) returning id into v_br_1;
  insert into public.branches (tenant_id, legal_entity_id, code, name, name_ar, is_headquarters)
  values (v_tenant_a, v_le_a_1, 'BR-02', 'Branch 2', 'الفرع 2', false) returning id into v_br_2;
  insert into public.branches (tenant_id, legal_entity_id, code, name, name_ar, is_headquarters)
  values (v_tenant_a, v_le_a_2, 'BR-03', 'Branch 3', 'الفرع 3', false) returning id into v_br_3;

  -- Verify Tenant B cannot see Tenant A's legal entities
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b_admin::text, 'role', 'authenticated')::text, true);
  if (select count(*) from public.legal_entities where tenant_id = v_tenant_a) <> 0 then
    raise exception 'FAIL [Test 1]: Tenant B saw Tenant A legal entities!';
  end if;

  -- =========================================================================
  -- Test 2 & 3: Invitation Creation (Token Hash, Branch Scope, Quota Guard)
  -- =========================================================================
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);

  -- Create a revoked invitation (does not count toward quota once revoked)
  select i.invitation_id, i.raw_token into v_inv_revoked_id, v_inv_revoked_token
  from public.create_tenant_invitation(v_tenant_a, 'revoked_' || left(v_user_a_invitee::text, 8) || '@test.local', v_role_a_branch, 'assigned', array[v_br_1], 7) i;
  perform public.revoke_tenant_invitation(v_inv_revoked_id);

  -- Create a valid invitation scoped strictly to Branch 1 & 2 (3rd slot of max_users = 4)
  select i.invitation_id, i.raw_token, i.expires_at into v_inv_id, v_inv_token, v_inv_exp
  from public.create_tenant_invitation(
    v_tenant_a,
    'invitee_' || left(v_user_a_invitee::text, 8) || '@test.local',
    v_role_a_branch,
    'assigned',
    array[v_br_1, v_br_2],
    7
  ) i;

  if (select token_hash from public.tenant_invitations where id = v_inv_id) = v_inv_token then
    raise exception 'FAIL [Test 2]: Invitation raw token stored unhashed!';
  end if;

  -- Create 4th pending invitation to fill quota (2 active + 2 pending = 4 = max_users)
  select i.invitation_id, i.raw_token into v_inv_expired_id, v_inv_expired_token
  from public.create_tenant_invitation(v_tenant_a, 'extra@test.local', v_role_a_branch, 'all', '{}', 7) i;

  -- 5th invitation MUST be blocked by max_users = 4 quota
  v_blocked := false;
  begin
    perform public.create_tenant_invitation(v_tenant_a, 'overquota@test.local', v_role_a_branch, 'all', '{}', 7);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 3]: max_users quota was bypassed on invitation creation!';
  end if;

  -- Expire v_inv_expired_id artificially and verify accept fails
  perform set_config('role', 'postgres', true);
  update public.tenant_invitations set expires_at = now() - interval '1 hour' where id = v_inv_expired_id;
  perform set_config('role', 'authenticated', true);

  -- =========================================================================
  -- Test 4: Revoked, Expired, and Wrong-Email Invitations Rejected
  -- =========================================================================
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_wrong_email::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    perform public.accept_tenant_invitation(v_inv_token);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 4a]: Wrong email accepted invitation!'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_invitee::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    perform public.accept_tenant_invitation(v_inv_revoked_token);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 4b]: Revoked invitation was accepted!'; end if;

  v_blocked := false;
  begin
    perform public.accept_tenant_invitation(v_inv_expired_token);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 4c]: Expired invitation was accepted!'; end if;

  -- =========================================================================
  -- Test 5: Valid Invitation Acceptance -> Branch Scope Enforced + Single Use
  -- =========================================================================
  select a.membership_id into v_acc_membership_id
  from public.accept_tenant_invitation(v_inv_token) a;

  if not public.can_access_branch(v_tenant_a, v_br_1) or public.can_access_branch(v_tenant_a, v_br_3) then
    raise exception 'FAIL [Test 5a]: Branch scope mismatch for invited user!';
  end if;

  -- Replay same token fails
  v_blocked := false;
  begin
    perform public.accept_tenant_invitation(v_inv_token);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 5b]: Invitation token accepted twice!'; end if;

  -- =========================================================================
  -- Test 6 & 7: Immediate Membership Suspension + Last Admin Protection
  -- =========================================================================
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);
  perform public.update_tenant_membership(v_acc_membership_id, v_role_a_branch, 'assigned', array[v_br_1], 'suspended');

  -- Immediately revoked! Switch to invitee and verify is_tenant_member is false
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_invitee::text, 'role', 'authenticated')::text, true);
  if public.is_tenant_member(v_tenant_a) then
    raise exception 'FAIL [Test 6]: Suspended user still passes is_tenant_member!';
  end if;

  -- Admin cannot suspend self / demote last active tenant_admin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    perform public.update_tenant_membership(v_m_admin_id, v_role_a_branch, 'all', '{}', 'active');
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 7]: Last tenant_admin was allowed to demote self!'; end if;

  -- =========================================================================
  -- Test 8: Custom Role CRUD + System Role Protection
  -- =========================================================================
  select public.upsert_custom_role_with_permissions(
    v_tenant_a, null, 'qa_reviewer', 'QA Reviewer', 'مراجع جودة', 'دور مخصّص للاختبار',
    array['tenant.read', 'accounting.journals.read']
  ) into v_custom_role_id;

  if (select count(*) from public.role_permissions where role_id = v_custom_role_id) <> 2 then
    raise exception 'FAIL [Test 8a]: Custom role permissions count mismatch!';
  end if;

  v_blocked := false;
  begin
    perform public.delete_custom_role(v_role_a_auditor);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 8b]: System role was deleted!'; end if;

  perform public.delete_custom_role(v_custom_role_id);

  -- =========================================================================
  -- Test 9: Segregation of Duties (Creator cannot approve own Journal Entry)
  -- =========================================================================
  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'asset', '121100', 'الصندوق', 'Cash', 'debit', 'balance_sheet', true, true) returning id into v_acc_1;
  insert into public.accounts (tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, allow_manual_entries)
  values (v_tenant_a, 'revenue', '411100', 'مبيعات', 'Sales', 'credit', 'income_statement', true, true) returning id into v_acc_2;

  insert into public.journal_entries (tenant_id, entry_date, description, source_module, created_by)
  values (v_tenant_a, date '2026-12-10', 'قيد اختبار فصل الواجبات', 'manual', v_user_a_admin)
  returning id into v_je_id;
  insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, debit, credit, base_debit, base_credit)
  values (v_tenant_a, v_je_id, 1, v_acc_1, 500, 0, 500, 0), (v_tenant_a, v_je_id, 2, v_acc_2, 0, 500, 0, 500);

  -- Creator (Admin A) blocked from self-approving!
  v_blocked := false;
  begin
    perform public.approve_journal_entry(v_je_id);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL [Test 9a]: Creator approved own journal entry under SoD!'; end if;

  -- Second authorized approver (Chief Accountant A) succeeds!
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_chief::text, 'role', 'authenticated')::text, true);
  perform public.approve_journal_entry(v_je_id);
  if (select approved_by from public.journal_entries where id = v_je_id) <> v_user_a_chief then
    raise exception 'FAIL [Test 9b]: Second approver failed to approve journal entry!';
  end if;
end;
$$;

rollback;
