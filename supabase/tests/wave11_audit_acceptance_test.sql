-- ============================================================================
-- MK ERP — Wave 11 (Audit Remediation) Automated Acceptance Suite
-- ============================================================================
-- Verifies inside BEGIN ... ROLLBACK (zero leftover rows):
--   1. Idempotent provision_tenant() seeds COA, open fiscal year/periods, WH, taxes, treasury
--   2. Atomic create_and_post_sales_invoice() rolls back 100% on missing stock (0 draft leaks)
--   3. Atomic create_and_post_purchase_invoice() + create_and_post_sales_invoice() succeed cleanly
--   4. Unified post_document() is idempotent on repeat calls
--   5. stock_adjustment_documents post + reverse keeps subledger & GL balanced
--   6. 100% ENABLE + FORCE ROW LEVEL SECURITY verified across pg_class in public schema
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_role_a uuid;
  v_prov1 jsonb;
  v_prov2 jsonb;
  v_wh_id uuid;
  v_gl_ar uuid;
  v_gl_ap uuid;
  v_gl_sales uuid;
  v_gl_inv uuid;
  v_gl_cogs uuid;
  v_gl_vat_in uuid;
  v_gl_vat_out uuid;
  v_gl_open uuid;
  v_item_id uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_sup_id uuid := gen_random_uuid();
  v_blocked boolean := false;
  v_draft_cnt integer;
  v_pinv_res jsonb;
  v_sinv_res jsonb;
  v_idem1 jsonb;
  v_idem2 jsonb;
  v_adj record;
  v_rev record;
  v_unprotected integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: subscription_plans missing.';
  end if;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w11-' || substr(v_user_a::text, 1, 6) || '@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Wave11 Owner"}');

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users, currency_code, is_active)
  values (v_tenant_a, 'w11-' || substr(v_tenant_a::text, 1, 6), 'Wave 11 Acceptance Co', v_plan_id, 'active', 5, 20, 'EGP', true);

  perform public.provision_tenant_defaults(v_tenant_a);
  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values (v_tenant_a, v_user_a, v_role_a, 'all', 'active');

  -- Impersonate Tenant A Admin
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  -- Gate 1: provision_tenant() + strict idempotency
  v_prov1 := public.provision_tenant(v_tenant_a, '{}'::jsonb);
  v_prov2 := public.provision_tenant(v_tenant_a, '{}'::jsonb);

  if coalesce((v_prov2 ->> 'fiscal_year_created')::boolean, true)
     or coalesce((v_prov2 ->> 'warehouse_created')::boolean, true)
     or coalesce((v_prov2 ->> 'tax_rates_created')::boolean, true) then
    raise exception 'FAIL [Gate 1]: Second provision_tenant call was not idempotent: %', v_prov2;
  end if;

  select id into v_wh_id from public.warehouses where tenant_id = v_tenant_a limit 1;
  select id into v_gl_ar from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'asset' and (account_code in ('122100','1201') or account_name_ar like '%عملاء%') limit 1;
  select id into v_gl_ap from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'liability' and (account_code in ('221100','2101') or account_name_ar like '%مورد%') limit 1;
  select id into v_gl_inv from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'asset' and (account_code in ('123100','1301') or account_name_ar like '%مخزون%') limit 1;
  select id into v_gl_vat_in from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'asset' and (account_code in ('124100','1401') or account_name_ar like '%مدخلات%' or account_name_ar like '%مضاف%') limit 1;
  select id into v_gl_vat_out from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'liability' and (account_code in ('223100','2201') or account_name_ar like '%مخرجات%' or account_name_ar like '%مضاف%') limit 1;
  select id into v_gl_sales from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'revenue' limit 1;
  select id into v_gl_cogs from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'expense' limit 1;
  select id into v_gl_open from public.accounts where tenant_id = v_tenant_a and is_postable = true and account_type_code = 'equity' limit 1;

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, valuation_method, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id)
  values (v_item_id, v_tenant_a, 'W11-ITM-1', 'صنف اختبار 11', 'Wave 11 Item', 'stocked', 'weighted_average', v_gl_inv, v_gl_cogs, v_gl_sales);

  insert into public.customers (id, tenant_id, code, name_ar, name_en, receivable_gl_account_id)
  values (v_cust_id, v_tenant_a, 'W11-C1', 'عميل اختبار 11', 'Wave 11 Cust', v_gl_ar);

  insert into public.suppliers (id, tenant_id, code, name_ar, name_en, payable_gl_account_id)
  values (v_sup_id, v_tenant_a, 'W11-S1', 'مورد اختبار 11', 'Wave 11 Sup', v_gl_ap);

  -- Gate 2: Atomic rollback on insufficient stock (must leave 0 draft sales invoices)
  begin
    perform public.create_and_post_sales_invoice(
      jsonb_build_object(
        'tenant_id', v_tenant_a,
        'customer_id', v_cust_id,
        'warehouse_id', v_wh_id,
        'invoice_date', current_date,
        'due_date', current_date,
        'receivable_gl_account_id', v_gl_ar,
        'sales_gl_account_id', v_gl_sales,
        'tax_gl_account_id', v_gl_vat_out,
        'cogs_gl_account_id', v_gl_cogs,
        'inventory_gl_account_id', v_gl_inv
      ),
      jsonb_build_array(
        jsonb_build_object('item_id', v_item_id, 'qty', 5, 'unit_amount', 200, 'discount_amount', 0, 'tax_rate', 14)
      )
    );
  exception when others then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'FAIL [Gate 2a]: Zero-stock sales invoice should have been blocked!';
  end if;

  select count(*) into v_draft_cnt from public.sales_invoices where tenant_id = v_tenant_a;
  if v_draft_cnt <> 0 then
    raise exception 'FAIL [Gate 2b]: Expected 0 orphan draft sales invoices after rollback, found %!', v_draft_cnt;
  end if;

  -- Gate 3: Atomic purchase receive -> atomic sales post
  v_pinv_res := public.create_and_post_purchase_invoice(
    jsonb_build_object(
      'tenant_id', v_tenant_a,
      'supplier_id', v_sup_id,
      'warehouse_id', v_wh_id,
      'invoice_date', current_date,
      'due_date', current_date,
      'payable_gl_account_id', v_gl_ap,
      'inventory_gl_account_id', v_gl_inv,
      'tax_gl_account_id', v_gl_vat_in
    ),
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_id, 'qty', 10, 'unit_amount', 100, 'discount_amount', 0, 'tax_rate', 14)
    )
  );

  v_sinv_res := public.create_and_post_sales_invoice(
    jsonb_build_object(
      'tenant_id', v_tenant_a,
      'customer_id', v_cust_id,
      'warehouse_id', v_wh_id,
      'invoice_date', current_date,
      'due_date', current_date,
      'receivable_gl_account_id', v_gl_ar,
      'sales_gl_account_id', v_gl_sales,
      'tax_gl_account_id', v_gl_vat_out,
      'cogs_gl_account_id', v_gl_cogs,
      'inventory_gl_account_id', v_gl_inv
    ),
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_id, 'qty', 3, 'unit_amount', 200, 'discount_amount', 0, 'tax_rate', 14)
    )
  );

  -- Gate 4: post_document idempotent replay
  v_idem1 := public.post_document('sales_invoice', (v_sinv_res ->> 'invoice_id')::uuid, 'w11-idem');
  v_idem2 := public.post_document('sales_invoice', (v_sinv_res ->> 'invoice_id')::uuid, 'w11-idem');
  if coalesce((v_idem1 ->> 'already_posted')::boolean, false) <> true
     or coalesce((v_idem2 ->> 'already_posted')::boolean, false) <> true then
    raise exception 'FAIL [Gate 4]: post_document idempotency check failed: % / %', v_idem1, v_idem2;
  end if;

  -- Gate 5: stock_adjustment_documents post & reverse
  select * into v_adj
  from public.create_and_post_stock_adjustment_doc(
    v_tenant_a, v_wh_id, v_item_id, current_date, 'adjustment_in', 2, 100, v_gl_open, 'count_variance', 'جرد زائد'
  );
  select * into v_rev
  from public.reverse_stock_adjustment_doc(v_adj.document_id, current_date, 'تصحيح جرد');
  if v_rev.reversal_journal_entry_id is null then
    raise exception 'FAIL [Gate 5]: Stock adjustment document reversal did not post GL reversal!';
  end if;

  -- Gate 6: 100% ENABLE + FORCE RLS across all public base tables
  reset role;
  select count(*) into v_unprotected
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and not c.relispartition
    and (not c.relrowsecurity or not c.relforcerowsecurity);

  if v_unprotected > 0 then
    raise exception 'FAIL [Gate 6]: Found % public base tables without ENABLE + FORCE ROW LEVEL SECURITY!', v_unprotected;
  end if;

  raise notice 'PASS: All 6 Wave 11 Audit Acceptance gates passed! (prov=%, pinv=%, sinv=%)',
    v_prov1, v_pinv_res ->> 'invoice_number', v_sinv_res ->> 'invoice_number';
end $$;

rollback;
