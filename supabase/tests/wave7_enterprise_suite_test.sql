-- ============================================================================
-- MK ERP — Enterprise Wave 7 Verification Suite (7 Gates)
-- ============================================================================
-- Verifies inside a clean ROLLBACK transaction:
--   Gate 1: Subscription Plan + Recurring Contract + Sales Invoice Generation
--   Gate 2: Document Folder + Digital Document Creation & Archive Toggle
--   Gate 3: Knowledge Base SOP Creation & Pinning
--   Gate 4: Electronic Signature Request + Anonymous Public Sign + SHA-256 Hash
--   Gate 5: Maintenance Equipment + Corrective Request + Repair Completion
--   Gate 6: Quality Inspection Creation & Evaluation (CAPA)
--   Gate 7: Marketing Campaign Creation + Launch Dispatch Log + Cross-Tenant RLS
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br_a uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_b uuid;

  v_gl_ar uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_cust_a uuid := gen_random_uuid();
  v_item_a uuid := gen_random_uuid();
  v_wh_a uuid := gen_random_uuid();
  v_fy_id uuid;

  v_sub_plan public.customer_subscription_plans%rowtype;
  v_sub public.customer_subscriptions%rowtype;
  v_inv_id uuid;

  v_folder public.erp_document_folders%rowtype;
  v_doc public.erp_documents%rowtype;
  v_kb public.knowledge_articles%rowtype;

  v_esig public.esign_requests%rowtype;
  v_pub_esig record;
  v_sign_res jsonb;

  v_eqp public.maintenance_equipment%rowtype;
  v_mnt public.maintenance_requests%rowtype;
  v_qc public.quality_checks%rowtype;
  v_cmp public.marketing_campaigns%rowtype;
  v_cross_cnt integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'enterprise' limit 1;
  if v_plan_id is null then
    select id into v_plan_id from public.subscription_plans limit 1;
  end if;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w7-a-' || substr(v_tenant_a::text, 1, 6), 'Wave7 Alpha Co', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w7-b-' || substr(v_tenant_b::text, 1, 6), 'Wave7 Beta Co', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'HQ', 'Main Branch', 'الفرع الرئيسي', true);

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w7-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w7-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, is_active)
  values
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'ذمم العملاء', 'Accounts Receivable', 'debit', 'balance_sheet', true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'إيرادات الاشتراكات', 'Subscription Revenue', 'credit', 'income_statement', true, true);

  insert into public.customers (id, tenant_id, branch_id, receivable_gl_account_id, code, name_ar, name_en, credit_limit, payment_terms_days)
  values (v_cust_a, v_tenant_a, v_br_a, v_gl_ar, 'C-W7', 'عميل الباقة السنوية', 'Annual Retainer Client', 200000, 14);

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, default_sale_price, default_purchase_cost, default_tax_rate, sales_gl_account_id)
  values (v_item_a, v_tenant_a, 'PRD-W7', 'قطعة ملابس فاخرة', 'Luxury Garment', 'stocked', 800, 450, 14, v_gl_sales);

  insert into public.warehouses (id, tenant_id, branch_id, code, name_ar, name_en, inventory_gl_account_id)
  values (v_wh_a, v_tenant_a, v_br_a, 'WH-W7', 'مخزن الجودة', 'QA Warehouse', v_gl_ar);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  v_fy_id := public.create_fiscal_year_with_periods(v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31');

  -- Gate 1: Subscriptions
  v_sub_plan := public.upsert_customer_subscription_plan(v_tenant_a, null, 'GOLD-M', 'باقة الدعم الشهري', 'Monthly Support', 'monthly', 2500, 14, null, v_gl_sales, true);
  v_sub := public.upsert_customer_subscription(v_tenant_a, null, v_cust_a, v_sub_plan.id, v_br_a, 'عقد صيانة ودعم شهري', 'monthly', 2, 2500, 14, v_gl_ar, v_gl_sales, null, current_date, current_date, true, null);
  v_inv_id := public.generate_customer_subscription_invoice(v_sub.id, current_date);
  if v_inv_id is null then
    raise exception 'FAIL [Gate 1]: Expected generated sales invoice UUID.';
  end if;

  -- Gate 2: Documents
  v_folder := public.upsert_erp_document_folder(v_tenant_a, 'ملفات الجودة', 'emerald', 'تقارير الفحص');
  v_doc := public.create_erp_document(v_tenant_a, v_folder.id, v_br_a, 'عقد توريد رسمي', 'supply-contract.pdf', 'application/pdf', 204800, 'https://example.com/supply.pdf', array['عقد', 'مهم'], 'نسخة معتمدة');
  v_doc := public.archive_erp_document(v_doc.id);
  if v_doc.status <> 'archived' then
    raise exception 'FAIL [Gate 2]: Expected archived document status.';
  end if;

  -- Gate 3: Knowledge Base
  v_kb := public.upsert_knowledge_article(v_tenant_a, null, 'دليل إجراءات استلام المخزون', 'sop', 'خطوات الفحص والتسكين', '1. مراجعة أمر الشراء\n2. فحص الجودة\n3. التسكين بالمستودع', true, true);
  if not v_kb.is_pinned then
    raise exception 'FAIL [Gate 3]: Expected pinned KB article.';
  end if;

  -- Gate 4: Electronic Signature
  v_esig := public.create_esign_request(v_tenant_a, v_br_a, 'عقد اشتراك سنوي', 'يقر الطرف الثاني بالموافقة على بنود التوريد والدفع.', null, v_doc.id, v_cust_a, 'أحمد محمود', 'ahmed@test.local', '01000000000', 'المدير المالي', 14);
  set local role anon;
  select * into v_pub_esig from public.get_public_esign_request(v_esig.public_token);
  if v_pub_esig.status <> 'pending' then
    raise exception 'FAIL [Gate 4a]: Expected pending public e-sign status.';
  end if;
  v_sign_res := public.submit_public_esign_signature(v_esig.public_token, 'أحمد محمود علي', 'M 10 20 L 80 30', 'sign', null);
  if (v_sign_res->>'status') <> 'signed' or coalesce(v_sign_res->>'verification_hash', '') = '' then
    raise exception 'FAIL [Gate 4b]: Expected signed SHA-256 verification hash.';
  end if;

  -- Switch back to Tenant A user
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  -- Gate 5: Maintenance
  v_eqp := public.upsert_maintenance_equipment(v_tenant_a, null, v_br_a, 'MCH-01', 'ماكينة قص قماش ليزر', 'production_line', 'SN-9901', null, null, 60, null);
  v_mnt := public.create_maintenance_request(v_tenant_a, v_eqp.id, v_br_a, 'corrective', 'high', 'معايرة رأس الليزر', 'انحراف طفيف في القص', null, current_date);
  v_mnt := public.update_maintenance_request_status(v_mnt.id, 'repaired', 2.5, 450, 'تم استبدال العدسة ومعايرة المحور');
  if v_mnt.status <> 'repaired' then
    raise exception 'FAIL [Gate 5]: Expected repaired maintenance status.';
  end if;

  -- Gate 6: Quality Check
  v_qc := public.create_quality_check(v_tenant_a, v_br_a, 'incoming_shipment', v_item_a, v_wh_a, 'PO-2026-01', 100, null);
  v_qc := public.evaluate_quality_check(v_qc.id, 98, 2, 'conditional', 'عيب تغليف طفيف', 'إعادة تغليف القطعتين');
  if v_qc.result <> 'conditional' then
    raise exception 'FAIL [Gate 6]: Expected conditional quality check result.';
  end if;

  -- Gate 7: Marketing Campaign & Cross-Tenant RLS
  v_cmp := public.upsert_marketing_campaign(v_tenant_a, null, v_br_a, 'حملة موسم الشتاء VIP', 'whatsapp', 'all_customers', 'عروض الشتاء', 'خصم خاص 15% لتجار الجملة', 5000);
  v_cmp := public.launch_marketing_campaign(v_cmp.id);
  if v_cmp.status <> 'running' or v_cmp.sent_count < 1 then
    raise exception 'FAIL [Gate 7a]: Expected running campaign with sent_count >= 1.';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select count(*) into v_cross_cnt from public.esign_requests where tenant_id = v_tenant_a;
  if v_cross_cnt <> 0 then
    raise exception 'FAIL [Gate 7b]: Cross-tenant RLS leaked esign_requests!';
  end if;

  raise notice 'ALL WAVE 7 ENTERPRISE SUITE GATES PASSED (7/7).';
end $$;

rollback;
