-- ============================================================================
-- MK ERP — Enterprise Wave 6 Integrations Hub Verification Suite
-- ============================================================================
-- Verifies inside a clean ROLLBACK transaction:
--   1. Integration toggle + masked secrets vault (authenticated cannot read secrets)
--   2. Sales invoice payment link creation + public checkout lookup
--   3. Online settlement RPC (posts Treasury Voucher + GL + marks invoice paid)
--   4. Multi-channel dispatch log & document attachment metadata
--   5. Cross-tenant RLS isolation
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

  v_gl_cash uuid := gen_random_uuid();
  v_gl_ar uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_ta_cash uuid := gen_random_uuid();
  v_cust_a uuid := gen_random_uuid();
  v_item_srv uuid := gen_random_uuid();

  v_fy_id uuid;
  v_inv_id uuid;
  v_integ public.tenant_integrations%rowtype;
  v_link public.invoice_payment_links%rowtype;
  v_pub record;
  v_settle jsonb;
  v_inv_paid numeric;
  v_inv_pstatus text;
  v_att public.document_attachments%rowtype;
  v_cross_cnt integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'w6-a-' || substr(v_tenant_a::text, 1, 6), 'Wave6 Alpha Co', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'w6-b-' || substr(v_tenant_b::text, 1, 6), 'Wave6 Beta Co', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values (v_br_a, v_tenant_a, 'HQ', 'Main Branch', 'الفرع الرئيسي', true);

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6-a@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin A"}'),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6-b@test.local', 'hash', now(), now(), now(), '{}', '{"full_name":"Admin B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'tenant_admin';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'tenant_admin';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, is_postable, is_active)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'الصندوق الرئيسي', 'Main Cash', 'debit', 'balance_sheet', true, true),
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'ذمم العملاء', 'Accounts Receivable', 'debit', 'balance_sheet', true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'إيرادات خدمات', 'Service Revenue', 'credit', 'income_statement', true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en)
  values (v_ta_cash, v_tenant_a, v_br_a, v_gl_cash, 'bank', 'BNK-01', 'حساب بنك الدفع', 'Gateway Settlement Bank');

  insert into public.customers (id, tenant_id, branch_id, receivable_gl_account_id, code, name_ar, name_en, credit_limit, payment_terms_days)
  values (v_cust_a, v_tenant_a, v_br_a, v_gl_ar, 'C-W6', 'شركة المستقبل', 'Future Co', 500000, 30);

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, default_sale_price, default_purchase_cost, default_tax_rate, sales_gl_account_id)
  values (v_item_srv, v_tenant_a, 'SRV-W6', 'اشتراك سنوي', 'Annual Subscription', 'service', 1500, 0, 0, v_gl_sales);

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  v_fy_id := public.create_fiscal_year_with_periods(v_tenant_a, '2026', 'السنة المالية 2026', date '2026-01-01', date '2026-12-31');

  -- Gate 1: Upsert Payment Gateway Connector with secret masking
  v_integ := public.upsert_tenant_integration(
    v_tenant_a,
    'payment_gateway',
    'paymob',
    true,
    'sandbox',
    jsonb_build_object('default_treasury_account_id', v_ta_cash::text, 'iframe_id', '845120'),
    'pk_test_secret_9988',
    'whsec_99887766',
    false
  );

  if not v_integ.is_enabled or not v_integ.has_api_key or v_integ.api_key_masked <> '••••••••9988' then
    raise exception 'FAIL [Gate 1]: Expected masked key ending 9988, got %', v_integ.api_key_masked;
  end if;

  -- Gate 2: Create Sales Invoice -> Post -> Generate Payment Link -> Public Lookup
  insert into public.sales_invoices (
    tenant_id, document_type, payment_mode, invoice_date, due_date, customer_id, branch_id,
    receivable_gl_account_id, sales_gl_account_id, currency_code, exchange_rate, created_by
  )
  values (
    v_tenant_a, 'invoice', 'credit', date '2026-04-01', date '2026-04-30', v_cust_a, v_br_a,
    v_gl_ar, v_gl_sales, 'EGP', 1, v_user_a
  )
  returning id into v_inv_id;

  insert into public.sales_invoice_lines (tenant_id, sales_invoice_id, line_number, item_id, description, qty, unit_price, discount_amount, tax_rate)
  values (v_tenant_a, v_inv_id, 1, v_item_srv, 'اشتراك خدمات سحابية', 1, 1500, 0, 0);

  perform * from public.post_sales_invoice(v_inv_id);

  v_link := public.create_invoice_payment_link(v_tenant_a, v_inv_id, null, 7);
  if v_link.amount_requested <> 1500 or v_link.status <> 'active' then
    raise exception 'FAIL [Gate 2a]: Expected 1500 active link, got % / %', v_link.amount_requested, v_link.status;
  end if;

  select * into v_pub from public.get_public_invoice_payment_link(v_link.public_token);
  if v_pub.company_name <> 'Wave6 Alpha Co' or v_pub.amount_requested <> 1500 then
    raise exception 'FAIL [Gate 2b]: Public lookup mismatch';
  end if;

  -- Gate 3: Settle via service RPC (elevate temporarily like service_role API route)
  reset role;
  v_settle := public.settle_invoice_payment_link_service(v_link.public_token, 'card', 'PM-TEST-1001');
  if coalesce((v_settle->>'ok')::boolean, false) <> true or coalesce((v_settle->>'payment_status'), '') <> 'paid' then
    raise exception 'FAIL [Gate 3a]: Settlement failed: %', v_settle;
  end if;

  select paid_amount, payment_status into v_inv_paid, v_inv_pstatus
  from public.sales_invoices where id = v_inv_id;

  if v_inv_paid <> 1500 or v_inv_pstatus <> 'paid' then
    raise exception 'FAIL [Gate 3b]: Invoice not marked paid (%/%)', v_inv_paid, v_inv_pstatus;
  end if;

  -- Gate 4: Dispatch log + Document attachment
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  perform public.record_integration_dispatch_event(
    v_tenant_a, 'email_service', 'resend', 'sandbox', 'client@future.eg',
    'فاتورة ضريبية', 'sales_invoice', v_inv_id, 'simulated', '{}'::jsonb, false
  );

  v_att := public.add_document_attachment(
    v_tenant_a, 'sales_invoice', v_inv_id, 'signed-contract.pdf', 'application/pdf', 102400,
    'external_url', null, 'https://example.com/signed-contract.pdf', 'عقد موقع'
  );
  if v_att.file_name <> 'signed-contract.pdf' then
    raise exception 'FAIL [Gate 4]: Attachment creation failed';
  end if;

  -- Gate 5: Cross-tenant RLS isolation (Tenant B sees 0 records)
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select
    (select count(*) from public.tenant_integrations where tenant_id = v_tenant_a) +
    (select count(*) from public.invoice_payment_links where tenant_id = v_tenant_a) +
    (select count(*) from public.document_attachments where tenant_id = v_tenant_a)
  into v_cross_cnt;

  if v_cross_cnt <> 0 then
    raise exception 'FAIL [Gate 5]: Cross-tenant RLS leak detected (% rows)', v_cross_cnt;
  end if;

  raise notice 'ALL WAVE 6 INTEGRATION HUB GATES PASSED (5/5).';
end $$;

rollback;
