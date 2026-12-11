-- ============================================================================
-- MK ERP — Phase 4 Automated Verification & Isolation Test Suite
-- ============================================================================
-- Covers all 8 Phase 4 Gates across Tenant A and Tenant B inside ROLLBACK:
--   1. Party Governance (Egyptian 9-digit TRN, duplicates, CSV dry-run/commit)
--   2. Exact FIFO Cost Layers + rejection of unsupported 'standard' method
--   3. Full O2C Cycle (Quotation -> SO -> Delivery -> Invoice -> Partial Return)
--   4. Full P2P Cycle (PO -> GRN + Lot/Expiry -> Supplier Bill clearing GRNI)
--   5. In-Transit Stock Transfer (Dispatch -> Receive) & Stocktake Approval
--   6. POS Authorized Refund (pos.void) & Shift Cash Reconciliation
--   7. Expense Claims Lifecycle (Approval Gate + Duplicate Reimbursement Guard)
--   8. Audited Report Exports, Operations Health & Cross-Tenant Isolation
-- ============================================================================

begin;

do $$
declare
  v_plan_id uuid;
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_br1 uuid := gen_random_uuid();
  v_br2 uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_sales uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_role_a uuid;
  v_role_sales uuid;
  v_role_b uuid;

  -- GL accounts Tenant A
  v_gl_cash uuid := gen_random_uuid();
  v_gl_bank uuid := gen_random_uuid();
  v_gl_ar uuid := gen_random_uuid();
  v_gl_inv uuid := gen_random_uuid();
  v_gl_transit uuid := gen_random_uuid();
  v_gl_vat_in uuid := gen_random_uuid();
  v_gl_ap uuid := gen_random_uuid();
  v_gl_grni uuid := gen_random_uuid();
  v_gl_vat_out uuid := gen_random_uuid();
  v_gl_emp_due uuid := gen_random_uuid();
  v_gl_cap uuid := gen_random_uuid();
  v_gl_sales uuid := gen_random_uuid();
  v_gl_cogs uuid := gen_random_uuid();
  v_gl_var uuid := gen_random_uuid();
  v_gl_exp uuid := gen_random_uuid();

  v_ta_cash uuid := gen_random_uuid();
  v_ta_bank uuid := gen_random_uuid();
  v_wh1 uuid := gen_random_uuid();
  v_wh2 uuid := gen_random_uuid();

  v_item_fifo uuid := gen_random_uuid();
  v_item_lot uuid := gen_random_uuid();
  v_cust1 uuid := gen_random_uuid();
  v_sup1 uuid := gen_random_uuid();
  v_term_id uuid := gen_random_uuid();

  v_csv_res jsonb;
  v_blocked boolean;
  v_sq_id uuid;
  v_so_id uuid;
  v_sol_id uuid;
  v_dn_id uuid;
  v_dnl_id uuid;
  v_inv_id uuid;
  v_po_id uuid;
  v_pol_id uuid;
  v_grn_id uuid;
  v_bill_id uuid;
  v_trf_id uuid;
  v_stk_id uuid;
  v_shift_id uuid;
  v_pos_order_id uuid;
  v_claim_id uuid := gen_random_uuid();

  v_qty_on_hand numeric(18, 4);
  v_mov_cnt integer;
  v_unbalanced integer;
  v_exp_cash numeric(18, 4);
  v_variance numeric(18, 4);
  v_health jsonb;
  v_cross_cnt integer;
begin
  select id into v_plan_id from public.subscription_plans where code = 'business' limit 1;
  if v_plan_id is null then
    raise exception 'PREREQUISITE: subscription_plans missing.';
  end if;

  insert into public.tenants (id, slug, name, plan_id, subscription_status, max_branches, max_users)
  values
    (v_tenant_a, 'p4-test-a-' || substr(v_tenant_a::text, 1, 6), 'Phase4 Tenant A', v_plan_id, 'active', 5, 20),
    (v_tenant_b, 'p4-test-b-' || substr(v_tenant_b::text, 1, 6), 'Phase4 Tenant B', v_plan_id, 'active', 5, 20);

  perform public.provision_tenant_defaults(v_tenant_a);
  perform public.provision_tenant_defaults(v_tenant_b);

  insert into public.branches (id, tenant_id, code, name, name_ar, is_headquarters)
  values
    (v_br1, v_tenant_a, 'BR1', 'Main Branch', 'الفرع الرئيسي', true),
    (v_br2, v_tenant_a, 'BR2', 'Warehouse Branch', 'فرع المخزن', false);

  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values
    (v_user_a, 'p4-a@test.local', 'authenticated', 'authenticated', '{"full_name":"Chief A"}'),
    (v_user_sales, 'p4-sales@test.local', 'authenticated', 'authenticated', '{"full_name":"Sales A"}'),
    (v_user_b, 'p4-b@test.local', 'authenticated', 'authenticated', '{"full_name":"Chief B"}');

  select id into v_role_a from public.roles where tenant_id = v_tenant_a and code = 'chief_accountant';
  select id into v_role_sales from public.roles where tenant_id = v_tenant_a and code = 'sales_member';
  select id into v_role_b from public.roles where tenant_id = v_tenant_b and code = 'chief_accountant';

  insert into public.memberships (tenant_id, user_id, role_id, branch_scope, status)
  values
    (v_tenant_a, v_user_a, v_role_a, 'all', 'active'),
    (v_tenant_a, v_user_sales, v_role_sales, 'all', 'active'),
    (v_tenant_b, v_user_b, v_role_b, 'all', 'active');

  insert into public.accounts (id, tenant_id, account_type_code, account_code, account_name_ar, account_name_en, normal_balance, is_postable, is_active)
  values
    (v_gl_cash, v_tenant_a, 'asset', '1101', 'خزينة', 'Cash', 'debit', true, true),
    (v_gl_bank, v_tenant_a, 'asset', '1102', 'بنك', 'Bank', 'debit', true, true),
    (v_gl_ar, v_tenant_a, 'asset', '1201', 'عملاء', 'AR', 'debit', true, true),
    (v_gl_inv, v_tenant_a, 'asset', '1301', 'مخزون', 'Inventory', 'debit', true, true),
    (v_gl_transit, v_tenant_a, 'asset', '1302', 'بضاعة بالطريق', 'In-Transit Inventory', 'debit', true, true),
    (v_gl_vat_in, v_tenant_a, 'asset', '1401', 'ضريبة مدخلات', 'Input VAT', 'debit', true, true),
    (v_gl_ap, v_tenant_a, 'liability', '2101', 'موردون', 'AP', 'credit', true, true),
    (v_gl_grni, v_tenant_a, 'liability', '2102', 'بضاعة مستلمة غير مفوترة', 'GRNI', 'credit', true, true),
    (v_gl_vat_out, v_tenant_a, 'liability', '2201', 'ضريبة مخرجات', 'Output VAT', 'credit', true, true),
    (v_gl_emp_due, v_tenant_a, 'liability', '2301', 'ذمم موظفين مستحقة', 'Due to Employees', 'credit', true, true),
    (v_gl_cap, v_tenant_a, 'equity', '3101', 'رأس المال', 'Capital', 'credit', true, true),
    (v_gl_sales, v_tenant_a, 'revenue', '4101', 'المبيعات', 'Sales', 'credit', true, true),
    (v_gl_cogs, v_tenant_a, 'expense', '5101', 'تكلفة المبيعات', 'COGS', 'debit', true, true),
    (v_gl_var, v_tenant_a, 'expense', '5102', 'فروقات جرد', 'Inventory Variance', 'debit', true, true),
    (v_gl_exp, v_tenant_a, 'expense', '5201', 'مصروفات تشغيل', 'Operating Expenses', 'debit', true, true);

  insert into public.treasury_accounts (id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en)
  values
    (v_ta_cash, v_tenant_a, v_br1, v_gl_cash, 'cashbox', 'CSH-1', 'خزينة 1', 'Cashbox 1'),
    (v_ta_bank, v_tenant_a, v_br1, v_gl_bank, 'bank', 'BNK-1', 'بنك 1', 'Bank 1');

  insert into public.warehouses (id, tenant_id, branch_id, code, name_ar, name_en, inventory_gl_account_id)
  values
    (v_wh1, v_tenant_a, v_br1, 'WH-1', 'مخزن 1', 'WH 1', v_gl_inv),
    (v_wh2, v_tenant_a, v_br2, 'WH-2', 'مخزن 2', 'WH 2', v_gl_inv);

  insert into public.customers (id, tenant_id, code, name_ar, name_en, phone, tax_registration_number, receivable_gl_account_id)
  values (v_cust1, v_tenant_a, 'C-100', 'عميل جملة 1', 'Wholesale Cust 1', '01001112233', '123456789', v_gl_ar);

  insert into public.suppliers (id, tenant_id, code, name_ar, name_en, phone, tax_registration_number, payable_gl_account_id)
  values (v_sup1, v_tenant_a, 'S-100', 'مورد مصنع 1', 'Factory Sup 1', '01112223344', '987654321', v_gl_ap);

  -- Impersonate Chief Accountant A
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);

  perform public.create_fiscal_year_with_periods(v_tenant_a, '2026', '2026', date '2026-01-01', date '2026-12-31');

  -- --------------------------------------------------------------------------
  -- GATE 1: Party Governance & CSV Dry-Run / Import
  -- --------------------------------------------------------------------------
  v_blocked := false;
  begin
    insert into public.customers (tenant_id, code, name_ar, name_en, tax_registration_number, receivable_gl_account_id)
    values (v_tenant_a, 'C-BAD', 'عميل خطأ', 'Bad TRN', '12345', v_gl_ar);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 1a]: Non-9-digit Egyptian TRN was accepted!';
  end if;

  v_blocked := false;
  begin
    insert into public.customers (tenant_id, code, name_ar, name_en, tax_registration_number, receivable_gl_account_id)
    values (v_tenant_a, 'C-DUP', 'عميل مكرر', 'Dup TRN', '123456789', v_gl_ar);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 1b]: Duplicate TRN within tenant was accepted!';
  end if;

  select public.validate_and_import_parties_csv(
    v_tenant_a,
    'customer',
    jsonb_build_array(
      jsonb_build_object('code', 'C-101', 'name_ar', 'عميل برصيد', 'opening_balance', 500, 'tax_registration_number', '223344556'),
      jsonb_build_object('code', 'C-102', 'name_ar', 'عميل سليم', 'phone', '01099887766', 'tax_registration_number', '334455667', 'opening_balance', 0)
    ),
    true
  ) into v_csv_res;
  if (v_csv_res ->> 'valid_rows')::int <> 1 or (v_csv_res ->> 'error_rows')::int <> 1 then
    raise exception 'FAIL [Gate 1c]: CSV dry-run validation mismatch: %', v_csv_res;
  end if;

  select public.validate_and_import_parties_csv(
    v_tenant_a,
    'customer',
    jsonb_build_array(
      jsonb_build_object('code', 'C-102', 'name_ar', 'عميل سليم', 'phone', '01099887766', 'tax_registration_number', '334455667', 'opening_balance', 0)
    ),
    false
  ) into v_csv_res;
  if (v_csv_res ->> 'inserted_count')::int <> 1 then
    raise exception 'FAIL [Gate 1d]: Valid CSV commit failed: %', v_csv_res;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 2: Supported Valuation ('weighted_average','fifo') + Exact FIFO Costing
  -- --------------------------------------------------------------------------
  v_blocked := false;
  begin
    insert into public.items (tenant_id, sku, name_ar, name_en, item_type, valuation_method)
    values (v_tenant_a, 'BAD-STD', 'صنف غير مدعوم', 'Bad Std', 'stocked', 'standard');
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 2a]: Unsupported standard valuation_method was accepted!';
  end if;

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, valuation_method, default_sale_price, default_purchase_cost, default_tax_rate, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id)
  values (v_item_fifo, v_tenant_a, 'DRS-FIFO', 'فستان FIFO', 'FIFO Dress', 'stocked', 'fifo', 500, 100, 14, v_gl_inv, v_gl_cogs, v_gl_sales);

  insert into public.items (id, tenant_id, sku, name_ar, name_en, item_type, valuation_method, tracking_mode, has_expiry, default_sale_price, default_purchase_cost, default_tax_rate, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id)
  values (v_item_lot, v_tenant_a, 'BAG-LOT', 'صنف بتشغيلة', 'Lot Tracked Item', 'stocked', 'weighted_average', 'lot', true, 300, 120, 14, v_gl_inv, v_gl_cogs, v_gl_sales);

  -- Two FIFO inbound layers: 5 @ 100, then 5 @ 200
  perform * from public.post_stock_adjustment(v_tenant_a, v_wh1, v_item_fifo, date '2026-01-05', 'opening_stock', 5, 100, v_gl_cap, 'Layer 1');
  perform * from public.post_stock_adjustment(v_tenant_a, v_wh1, v_item_fifo, date '2026-01-06', 'adjustment_in', 5, 200, v_gl_cap, 'Layer 2');

  -- --------------------------------------------------------------------------
  -- GATE 3: Full O2C Cycle (Quotation -> SO -> Delivery 7 units -> Invoice -> Partial Return 2 units)
  -- Expected FIFO COGS for 7 units = (5*100) + (2*200) = 900.0000
  -- --------------------------------------------------------------------------
  v_sq_id := public.create_sales_quotation(
    v_tenant_a, v_cust1, v_br1, date '2026-02-01', date '2026-02-28', 'EGP', 1,
    jsonb_build_array(jsonb_build_object('item_id', v_item_fifo, 'qty', 7, 'unit_price', 500, 'tax_rate', 14))
  );

  v_so_id := public.convert_quotation_to_sales_order(
    v_sq_id, v_wh1, v_gl_ar, v_gl_sales, v_gl_vat_out, v_gl_cogs, v_gl_inv
  );
  select id into v_sol_id from public.sales_order_lines where sales_order_id = v_so_id limit 1;

  select out_delivery_note_id into v_dn_id
  from public.post_sales_delivery_note(
    v_so_id, v_wh1, date '2026-02-02',
    jsonb_build_array(jsonb_build_object('sales_order_line_id', v_sol_id, 'qty', 7)),
    'تسليم FIFO 7 قطع'
  );

  -- Check FIFO COGS & remaining stock (10 - 7 = 3)
  select total_cogs into v_qty_on_hand from public.delivery_notes where id = v_dn_id;
  if v_qty_on_hand <> 900.0000 then
    raise exception 'FAIL [Gate 2b/3a]: FIFO COGS for 7 units expected 900.0000, got %', v_qty_on_hand;
  end if;

  select out_invoice_id into v_inv_id
  from public.create_and_post_invoice_from_delivery(v_dn_id, date '2026-02-02', date '2026-03-02', 'credit');

  -- Stock must NOT be double deducted when invoice posts
  select qty_on_hand into v_qty_on_hand from public.inventory_balances where warehouse_id = v_wh1 and item_id = v_item_fifo;
  if v_qty_on_hand <> 3.0000 then
    raise exception 'FAIL [Gate 3b]: Stock double-deducted or wrong after linked invoice! Expected 3, got %', v_qty_on_hand;
  end if;

  -- Partial Sales Return of 2 units
  select id into v_dnl_id from public.delivery_note_lines where delivery_note_id = v_dn_id limit 1;
  perform * from public.post_partial_sales_return(
    v_dn_id, v_inv_id, date '2026-02-03',
    jsonb_build_array(jsonb_build_object('delivery_note_line_id', v_dnl_id, 'qty', 2)),
    'مرتجع جزئي مقاس غير مطابق'
  );
  select qty_on_hand into v_qty_on_hand from public.inventory_balances where warehouse_id = v_wh1 and item_id = v_item_fifo;
  if v_qty_on_hand <> 5.0000 then
    raise exception 'FAIL [Gate 3c]: Expected stock=5 after 2-unit partial return, got %', v_qty_on_hand;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 4: Full P2P Cycle (PO -> GRN w/ Lot & Expiry -> Supplier Bill clearing GRNI)
  -- --------------------------------------------------------------------------
  v_po_id := public.create_and_confirm_purchase_order(
    v_tenant_a, v_sup1, v_br1, v_wh1, date '2026-02-05', date '2026-02-10',
    v_gl_ap, v_gl_inv, v_gl_grni, v_gl_vat_in, 'EGP', 1,
    jsonb_build_array(jsonb_build_object('item_id', v_item_lot, 'qty', 10, 'unit_cost', 120, 'tax_rate', 14))
  );
  select id into v_pol_id from public.purchase_order_lines where purchase_order_id = v_po_id limit 1;

  -- Without lot/expiry for tracked item must fail
  v_blocked := false;
  begin
    perform * from public.post_purchase_goods_receipt(
      v_po_id, v_wh1, date '2026-02-06',
      jsonb_build_array(jsonb_build_object('purchase_order_line_id', v_pol_id, 'qty', 10))
    );
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 4a]: Tracked lot/expiry item received without lot/expiry!';
  end if;

  select out_grn_id into v_grn_id
  from public.post_purchase_goods_receipt(
    v_po_id, v_wh1, date '2026-02-06',
    jsonb_build_array(jsonb_build_object(
      'purchase_order_line_id', v_pol_id, 'qty', 10,
      'lot_number', 'LOT-2026-A', 'expiry_date', '2027-12-31'
    ))
  );

  select out_invoice_id into v_bill_id
  from public.create_and_post_bill_from_grn(v_grn_id, date '2026-02-07', date '2026-03-07', 'SUP-INV-99', 'credit');

  -- Stock for v_item_lot must be exactly 10 (no double receipt on bill)
  select qty_on_hand into v_qty_on_hand from public.inventory_balances where warehouse_id = v_wh1 and item_id = v_item_lot;
  if v_qty_on_hand <> 10.0000 then
    raise exception 'FAIL [Gate 4b]: Stock double-received on GRN Bill! Expected 10, got %', v_qty_on_hand;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 5: In-Transit Transfer + Stocktake Session Approval
  -- --------------------------------------------------------------------------
  select transfer_order_id into v_trf_id
  from public.create_and_dispatch_transfer_order(
    v_tenant_a, v_wh1, v_wh2, v_gl_transit, date '2026-02-08',
    jsonb_build_array(jsonb_build_object('item_id', v_item_fifo, 'qty', 2))
  );
  perform * from public.receive_transfer_order(v_trf_id, date '2026-02-09');

  select qty_on_hand into v_qty_on_hand from public.inventory_balances where warehouse_id = v_wh2 and item_id = v_item_fifo;
  if v_qty_on_hand <> 2.0000 then
    raise exception 'FAIL [Gate 5a]: Destination WH stock expected 2 after transfer receipt, got %', v_qty_on_hand;
  end if;

  -- Stocktake on WH-1: system has 3 units of v_item_fifo; actual count = 2 (-1 shortage)
  v_stk_id := public.create_stocktake_session(v_tenant_a, v_wh1, date '2026-02-10', v_gl_var, 'جرد تجريبي');
  perform public.update_stocktake_counts(
    v_stk_id,
    jsonb_build_array(jsonb_build_object('item_id', v_item_fifo, 'counted_qty', 2)),
    true
  );
  perform * from public.approve_and_post_stocktake_session(v_stk_id);

  select qty_on_hand into v_qty_on_hand from public.inventory_balances where warehouse_id = v_wh1 and item_id = v_item_fifo;
  if v_qty_on_hand <> 2.0000 then
    raise exception 'FAIL [Gate 5b]: Expected WH-1 stock=2 after stocktake shortage approval, got %', v_qty_on_hand;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 6: POS Authorized Refund & Shift Cash Reconciliation
  -- --------------------------------------------------------------------------
  insert into public.pos_terminals (id, tenant_id, branch_id, warehouse_id, cash_treasury_account_id, bank_treasury_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, code, name_ar, name_en)
  values (v_term_id, v_tenant_a, v_br1, v_wh1, v_ta_cash, v_ta_bank, v_gl_sales, v_gl_vat_out, v_gl_cogs, v_gl_inv, 'POS-P4', 'كاشير P4', 'POS P4');

  select shift_id into v_shift_id from public.open_pos_shift(v_tenant_a, v_term_id, 500.0000);
  select order_id into v_pos_order_id from public.post_pos_sale(
    v_tenant_a, v_shift_id, date '2026-02-11', 'cash', 342.0000, 0, null,
    jsonb_build_array(jsonb_build_object('item_id', v_item_lot, 'qty', 1, 'unit_price', 300, 'discount_amount', 0, 'tax_rate', 14))
  );

  -- Unauthorized user (sales_member without pos.void) must be blocked from refund
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_sales::text, 'role', 'authenticated')::text, true);
  v_blocked := false;
  begin
    perform * from public.refund_pos_order(v_pos_order_id, v_shift_id, date '2026-02-11', 'محاولة رد غير مصرحة');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 6a]: Unauthorized user refunded POS order!';
  end if;

  -- Chief accountant refunds POS order
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform * from public.refund_pos_order(v_pos_order_id, v_shift_id, date '2026-02-11', 'رد بناء على طلب العميل');

  -- Close shift: Opening 500 + Sale 342 - Refund 342 = 500 expected cash
  select expected_cash, cash_variance into v_exp_cash, v_variance
  from public.close_pos_shift(v_shift_id, 500.0000);
  if v_exp_cash <> 500.0000 or v_variance <> 0.0000 then
    raise exception 'FAIL [Gate 6b]: POS shift close expected=500 var=0 after refund, got exp=% var=%', v_exp_cash, v_variance;
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 7: Expense Claims Lifecycle (Approval Gate + Single Reimbursement)
  -- --------------------------------------------------------------------------
  insert into public.expense_claims (
    id, tenant_id, branch_id, claim_date, claimant_user_id,
    expense_gl_account_id, liability_gl_account_id, description,
    net_amount, tax_rate, tax_amount, total_amount, status
  )
  values (
    v_claim_id, v_tenant_a, v_br1, date '2026-02-12', v_user_a,
    v_gl_exp, v_gl_emp_due, 'انتقالات عملاء فرع', 250.0000, 0, 0, 250.0000, 'submitted'
  );

  -- Cannot post before approval
  v_blocked := false;
  begin
    perform * from public.post_approved_expense_claim(v_claim_id);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 7a]: Posted unapproved expense claim!';
  end if;

  perform public.decide_expense_claim(v_claim_id, 'approve', null);
  perform * from public.post_approved_expense_claim(v_claim_id);
  perform * from public.reimburse_posted_expense_claim(v_claim_id, v_ta_cash, date '2026-02-12');

  -- Duplicate reimbursement must fail
  v_blocked := false;
  begin
    perform * from public.reimburse_posted_expense_claim(v_claim_id, v_ta_cash, date '2026-02-12');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 7b]: Duplicate expense claim reimbursement was allowed!';
  end if;

  -- --------------------------------------------------------------------------
  -- GATE 8: Audited Exports, Operations Health, GL Balance & Cross-Tenant Isolation
  -- --------------------------------------------------------------------------
  perform public.log_report_export(v_tenant_a, v_br1, 'mk-erp-trial-balance', 'csv', 15, '{"search":""}'::jsonb);
  select public.get_tenant_operations_health(v_tenant_a) into v_health;
  if jsonb_array_length(v_health -> 'recent_exports') < 1 then
    raise exception 'FAIL [Gate 8a]: Report export audit row missing from operations health: %', v_health;
  end if;

  select count(*) into v_unbalanced
  from public.journal_entries
  where tenant_id = v_tenant_a and round(total_debit, 4) <> round(total_credit, 4);
  if v_unbalanced > 0 then
    raise exception 'FAIL [Gate 8b]: Unbalanced journal entries found for Tenant A!';
  end if;

  -- Switch to Tenant B user and confirm 0 visibility into Tenant A's documents
  perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  select count(*) into v_cross_cnt
  from public.sales_orders where tenant_id = v_tenant_a;
  if v_cross_cnt > 0 then
    raise exception 'FAIL [Gate 8c]: Tenant B read Tenant A sales orders!';
  end if;

  v_blocked := false;
  begin
    select public.get_tenant_operations_health(v_tenant_a) into v_health;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL [Gate 8d]: Tenant B accessed Tenant A operations health!';
  end if;

  raise notice 'ALL PHASE 4 TESTS PASSED PERFECTLY (8/8 GATES + ZERO REGRESSIONS)!';
end $$;

rollback;
