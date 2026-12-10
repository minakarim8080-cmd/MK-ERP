-- =============================================================================
-- MK ERP — Enterprise Milestones 1 & 2 Integration & Security Verification Tests
-- Transactional verification: rolls back completely, leaving zero test data.
-- =============================================================================

begin;

do $$
declare
  v_tenant_a uuid;
  v_tenant_b uuid;
  v_user_a_admin uuid := gen_random_uuid();
  v_user_a_auditor uuid := gen_random_uuid();
  v_user_b_admin uuid := gen_random_uuid();
  v_role_a_admin uuid;
  v_role_a_auditor uuid;
  v_role_b_admin uuid;

  v_lead_id uuid;
  v_conv_customer_id uuid;
  v_conv_opp_id uuid;
  v_notif_id uuid;
  v_ai_log_id uuid;
  v_doc_id uuid;

  v_total_leads integer;
  v_open_opps integer;
  v_pipeline_val numeric;
  v_weighted_val numeric;
  v_search_hits integer;
  v_b_hits integer;
  v_blocked boolean;
begin
  -- 1. Verify rls_auto_enable() is NOT executable by anon
  if to_regprocedure('public.rls_auto_enable()') is not null then
    if has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE') then
      raise exception 'FAIL [SEC-02]: public.rls_auto_enable() is still executable by anon!';
    end if;
  end if;

  -- Bootstrap 2 isolated tenants & users
  insert into auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  values
    (v_user_a_admin, '00000000-0000-0000-0000-000000000000', 'm12_a_admin_' || replace(v_user_a_admin::text, '-', '') || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Ent Admin A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_a_auditor, '00000000-0000-0000-0000-000000000000', 'm12_a_auditor_' || replace(v_user_a_auditor::text, '-', '') || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Ent Auditor A"}'::jsonb, 'authenticated', 'authenticated', now(), now()),
    (v_user_b_admin, '00000000-0000-0000-0000-000000000000', 'm12_b_admin_' || replace(v_user_b_admin::text, '-', '') || '@test.local', 'hash', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Ent Admin B"}'::jsonb, 'authenticated', 'authenticated', now(), now());

  insert into public.tenants (slug, name, currency_code, subscription_status, is_active)
  values ('ent-a-' || left(v_user_a_admin::text, 8), 'شركة الأمل للتجارة', 'EGP', 'active', true)
  returning id into v_tenant_a;

  insert into public.tenants (slug, name, currency_code, subscription_status, is_active)
  values ('ent-b-' || left(v_user_b_admin::text, 8), 'شركة النيل المنافسة', 'EGP', 'active', true)
  returning id into v_tenant_b;

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  select id into v_role_a_admin from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_a_auditor from public.roles where tenant_id = v_tenant_a and code = 'auditor';
  select id into v_role_b_admin from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a_admin, v_role_a_admin, 'all', 'active'),
    (v_tenant_a, v_user_a_auditor, v_role_a_auditor, 'all', 'active'),
    (v_tenant_b, v_user_b_admin, v_role_b_admin, 'all', 'active');

  -- Switch to Tenant A Admin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_admin::text, 'role', 'authenticated')::text, true);

  -- 2. Entitlements toggle & core protection
  perform public.toggle_tenant_module_entitlement(v_tenant_a, 'manufacturing', true);
  if not exists (
    select 1 from public.tenant_module_entitlements
    where tenant_id = v_tenant_a and module_key = 'manufacturing' and is_enabled = true
  ) then
    raise exception 'FAIL [Test 2a]: Module entitlement toggle failed!';
  end if;

  v_blocked := false;
  begin
    perform public.toggle_tenant_module_entitlement(v_tenant_a, 'accounting', false);
  exception when raise_exception then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 2b]: Core accounting module was allowed to be disabled!';
  end if;

  -- 3. CRM Lead creation -> atomic convert_crm_lead -> pipeline summary
  insert into public.crm_leads (tenant_id, lead_code, full_name, company_name, phone, source, score, expected_value, created_by)
  values (v_tenant_a, 'LD-TEST-01', 'أحمد محمود', 'أزياء روكسي جملة', '01012345678', 'whatsapp', 85, 150000.00, v_user_a_admin)
  returning id into v_lead_id;

  select c.customer_id, c.opportunity_id
    into v_conv_customer_id, v_conv_opp_id
  from public.convert_crm_lead(v_lead_id, true, true, 150000.00) c;

  if v_conv_customer_id is null or v_conv_opp_id is null then
    raise exception 'FAIL [Test 3a]: Lead conversion did not return customer_id and opportunity_id!';
  end if;

  select s.total_leads, s.open_opportunities_count, s.total_pipeline_value, s.weighted_forecast_value
    into v_total_leads, v_open_opps, v_pipeline_val, v_weighted_val
  from public.get_crm_pipeline_summary(v_tenant_a, null) s;

  -- Stage index 2 is 45% => weighted_forecast = 150000 * 0.45 = 67500
  if v_total_leads <> 1 or v_open_opps <> 1 or v_pipeline_val <> 150000.00 or v_weighted_val <> 67500.00 then
    raise exception 'FAIL [Test 3b]: CRM summary mismatch (leads=%, opps=%, val=%, weighted=%)',
      v_total_leads, v_open_opps, v_pipeline_val, v_weighted_val;
  end if;

  -- 4. Notifications created on lead conversion + mark read
  select id into v_notif_id
  from public.notifications
  where tenant_id = v_tenant_a and category = 'crm'
  limit 1;

  if v_notif_id is null then
    raise exception 'FAIL [Test 4a]: Lead conversion notification was not created!';
  end if;

  perform public.mark_notification_read(v_notif_id);
  if (select is_read from public.notifications where id = v_notif_id) <> true then
    raise exception 'FAIL [Test 4b]: Notification mark_read failed!';
  end if;

  -- 5. Global Search returns Tenant A lead/customer
  select count(*)::integer into v_search_hits
  from public.global_search_records(v_tenant_a, 'روكسي', 10);
  if v_search_hits < 1 then
    raise exception 'FAIL [Test 5a]: global_search_records returned 0 hits for Tenant A!';
  end if;

  -- 6. AI Interaction immutability & Document Extraction review
  insert into public.ai_interactions (tenant_id, user_id, intent, prompt_text, tools_executed, response_markdown)
  values (v_tenant_a, v_user_a_admin, 'crm_pipeline', 'ملخص الفرص', array['get_crm_pipeline_summary'], 'بيان اختباري')
  returning id into v_ai_log_id;

  -- Verify DELETE on ai_interactions hits 0 rows (RLS has no DELETE policy)
  delete from public.ai_interactions where id = v_ai_log_id;
  if not exists (select 1 from public.ai_interactions where id = v_ai_log_id) then
    raise exception 'FAIL [Test 6a]: ai_interactions log was deleted!';
  end if;

  insert into public.ai_document_extractions (tenant_id, document_type, source_filename, raw_text, confidence_score, created_by)
  values (v_tenant_a, 'purchase_invoice', 'sample.txt', 'INV-001 Total 1000', 80, v_user_a_admin)
  returning id into v_doc_id;

  -- 7. Auditor cannot approve AI docs or convert CRM leads or toggle modules
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a_auditor::text, 'role', 'authenticated')::text, true);

  update public.ai_document_extractions set status = 'approved' where id = v_doc_id;
  if (select status from public.ai_document_extractions where id = v_doc_id) <> 'pending_review' then
    raise exception 'FAIL [Test 7a]: Auditor approved AI document extraction!';
  end if;

  v_blocked := false;
  begin
    perform public.toggle_tenant_module_entitlement(v_tenant_a, 'marketing', true);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 7b]: Auditor toggled module entitlement!';
  end if;

  -- 8. Tenant B strict RLS isolation across CRM, AI, Notifications, Search, Entitlements
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b_admin::text, 'role', 'authenticated')::text, true);

  if (select count(*) from public.crm_leads where tenant_id = v_tenant_a) <> 0
     or (select count(*) from public.crm_opportunities where tenant_id = v_tenant_a) <> 0
     or (select count(*) from public.ai_interactions where tenant_id = v_tenant_a) <> 0
     or (select count(*) from public.notifications where tenant_id = v_tenant_a) <> 0 then
    raise exception 'FAIL [Test 8a]: Tenant B leaked Tenant A rows!';
  end if;

  select count(*)::integer into v_b_hits
  from public.global_search_records(v_tenant_b, 'روكسي', 10);
  if v_b_hits <> 0 then
    raise exception 'FAIL [Test 8b]: Tenant B global search matched Tenant A data!';
  end if;

  v_blocked := false;
  begin
    perform public.global_search_records(v_tenant_a, 'روكسي', 10);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Test 8c]: Tenant B queried global_search_records with Tenant A id!';
  end if;
end;
$$;

rollback;
