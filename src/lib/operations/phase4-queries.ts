import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  CustomerRecord,
  DeliveryNoteRecord,
  ExpenseClaimRecord,
  GoodsReceiptRecord,
  InventoryLotRecord,
  ItemRecord,
  PurchaseOrderRecord,
  SalesInvoiceRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  StockTransferOrderRecord,
  StocktakeSessionRecord,
  SupplierRecord,
  TenantOperationsHealthSummary,
  WarehouseRecord,
} from "@/types";
import { getItemsCatalog, getWarehouses } from "@/lib/inventory/queries";

export async function getPostableAccountsLite(tenantId: string): Promise<AccountRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("accounts")
    .select(
      "id, tenant_id, account_code, account_name_ar, account_name_en, account_type_code, normal_balance, is_postable, is_active"
    )
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .eq("is_postable", true)
    .order("account_code", { ascending: true });

  return (data ?? []) as unknown as AccountRecord[];
}

export async function getSalesTradeCycleData(tenantId: string): Promise<{
  quotations: SalesQuotationRecord[];
  orders: SalesOrderRecord[];
  deliveryNotes: DeliveryNoteRecord[];
  postedInvoices: SalesInvoiceRecord[];
  customers: CustomerRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  accounts: AccountRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [
    sqRes,
    sqLinesRes,
    soRes,
    soLinesRes,
    dnRes,
    dnLinesRes,
    invRes,
    custRes,
    warehouses,
    items,
    accounts,
  ] = await Promise.all([
    supabase
      .from("sales_quotations")
      .select(
        "id, tenant_id, branch_id, quotation_number, quotation_date, valid_until, customer_id, currency_code, grand_total, status, converted_sales_order_id, notes, customers(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("quotation_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("sales_quotation_lines")
      .select(
        "id, quotation_id, line_number, item_id, description, qty, unit_price, discount_amount, tax_rate, line_total, items(sku, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("line_number", { ascending: true }),
    supabase
      .from("sales_orders")
      .select(
        "id, tenant_id, branch_id, warehouse_id, order_number, order_date, expected_delivery_date, customer_id, currency_code, grand_total, status, notes, customers(name_ar), warehouses(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("order_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("sales_order_lines")
      .select(
        "id, sales_order_id, line_number, item_id, description, qty_ordered, qty_delivered, qty_invoiced, unit_price, discount_amount, tax_rate, line_total, items(sku, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("line_number", { ascending: true }),
    supabase
      .from("delivery_notes")
      .select(
        "id, tenant_id, sales_order_id, customer_id, warehouse_id, delivery_number, delivery_date, total_cogs, status, journal_entry_id, notes, customers(name_ar), sales_orders(order_number)"
      )
      .eq("tenant_id", tenantId)
      .order("delivery_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("delivery_note_lines")
      .select(
        "id, delivery_note_id, sales_order_line_id, item_id, qty, qty_returned, cogs_unit_cost, cogs_total, items(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("line_number", { ascending: true }),
    supabase
      .from("sales_invoices")
      .select(
        "id, tenant_id, invoice_number, document_type, payment_mode, invoice_date, due_date, customer_id, delivery_note_id, sales_order_id, grand_total, status, created_at"
      )
      .eq("tenant_id", tenantId)
      .eq("status", "posted")
      .eq("document_type", "invoice")
      .order("invoice_date", { ascending: false })
      .limit(80),
    supabase
      .from("customers")
      .select("id, tenant_id, code, name_ar, name_en, receivable_gl_account_id, is_active")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    getWarehouses(tenantId),
    getItemsCatalog(tenantId),
    getPostableAccountsLite(tenantId),
  ]);

  const sqLineMap = new Map<string, SalesQuotationRecord["lines"]>();
  for (const l of (sqLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    const key = String(l.quotation_id);
    const list = sqLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      line_number: Number(l.line_number),
      item_id: String(l.item_id),
      item_sku: it?.sku ?? null,
      item_name_ar: it?.name_ar ?? null,
      description: l.description ? String(l.description) : null,
      qty: Number(l.qty ?? 0),
      unit_price: Number(l.unit_price ?? 0),
      discount_amount: Number(l.discount_amount ?? 0),
      tax_rate: Number(l.tax_rate ?? 0),
      line_total: Number(l.line_total ?? 0),
    });
    sqLineMap.set(key, list);
  }

  const soLineMap = new Map<string, SalesOrderRecord["lines"]>();
  for (const l of (soLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    const key = String(l.sales_order_id);
    const list = soLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      line_number: Number(l.line_number),
      item_id: String(l.item_id),
      item_sku: it?.sku ?? null,
      item_name_ar: it?.name_ar ?? null,
      description: l.description ? String(l.description) : null,
      qty: Number(l.qty_ordered ?? 0),
      qty_delivered: Number(l.qty_delivered ?? 0),
      qty_invoiced: Number(l.qty_invoiced ?? 0),
      unit_price: Number(l.unit_price ?? 0),
      discount_amount: Number(l.discount_amount ?? 0),
      tax_rate: Number(l.tax_rate ?? 0),
      line_total: Number(l.line_total ?? 0),
    });
    soLineMap.set(key, list);
  }

  const dnLineMap = new Map<string, DeliveryNoteRecord["lines"]>();
  for (const l of (dnLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { name_ar?: string } | null;
    const key = String(l.delivery_note_id);
    const list = dnLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      sales_order_line_id: String(l.sales_order_line_id),
      item_id: String(l.item_id),
      item_name_ar: it?.name_ar ?? null,
      qty: Number(l.qty ?? 0),
      qty_returned: Number(l.qty_returned ?? 0),
      cogs_unit_cost: Number(l.cogs_unit_cost ?? 0),
      cogs_total: Number(l.cogs_total ?? 0),
    });
    dnLineMap.set(key, list);
  }

  const quotations: SalesQuotationRecord[] = ((sqRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const c = r.customers as { name_ar?: string } | null;
    return {
      ...(r as unknown as SalesQuotationRecord),
      customer_name_ar: c?.name_ar ?? "—",
      grand_total: Number(r.grand_total ?? 0),
      lines: sqLineMap.get(String(r.id)) ?? [],
    };
  });

  const orders: SalesOrderRecord[] = ((soRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const c = r.customers as { name_ar?: string } | null;
    const w = r.warehouses as { name_ar?: string } | null;
    return {
      ...(r as unknown as SalesOrderRecord),
      customer_name_ar: c?.name_ar ?? "—",
      warehouse_name_ar: w?.name_ar ?? "—",
      grand_total: Number(r.grand_total ?? 0),
      lines: soLineMap.get(String(r.id)) ?? [],
    };
  });

  const deliveryNotes: DeliveryNoteRecord[] = ((dnRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const c = r.customers as { name_ar?: string } | null;
    const so = r.sales_orders as { order_number?: string } | null;
    return {
      ...(r as unknown as DeliveryNoteRecord),
      customer_name_ar: c?.name_ar ?? "—",
      sales_order_number: so?.order_number ?? null,
      total_cogs: Number(r.total_cogs ?? 0),
      lines: dnLineMap.get(String(r.id)) ?? [],
    };
  });

  return {
    quotations,
    orders,
    deliveryNotes,
    postedInvoices: (invRes.data ?? []) as unknown as SalesInvoiceRecord[],
    customers: (custRes.data ?? []) as unknown as CustomerRecord[],
    warehouses,
    items,
    accounts,
  };
}

export async function getPurchasesTradeCycleData(tenantId: string): Promise<{
  orders: PurchaseOrderRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  suppliers: SupplierRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  accounts: AccountRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [poRes, poLinesRes, grnRes, grnLinesRes, supRes, warehouses, items, accounts] =
    await Promise.all([
      supabase
        .from("purchase_orders")
        .select(
          "id, tenant_id, branch_id, warehouse_id, order_number, order_date, expected_receipt_date, supplier_id, currency_code, grand_total, status, notes, suppliers(name_ar), warehouses(name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("order_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(80),
      supabase
        .from("purchase_order_lines")
        .select(
          "id, purchase_order_id, line_number, item_id, description, qty_ordered, qty_received, qty_billed, unit_cost, discount_amount, tax_rate, line_total, items(sku, name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("line_number", { ascending: true }),
      supabase
        .from("goods_receipts")
        .select(
          "id, tenant_id, purchase_order_id, supplier_id, warehouse_id, grn_number, receipt_date, total_cost, status, journal_entry_id, notes, suppliers(name_ar), purchase_orders(order_number)"
        )
        .eq("tenant_id", tenantId)
        .order("receipt_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(80),
      supabase
        .from("goods_receipt_lines")
        .select(
          "id, goods_receipt_id, purchase_order_line_id, item_id, lot_number, serial_number, expiry_date, qty, unit_cost, total_cost, items(name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("line_number", { ascending: true }),
      supabase
        .from("suppliers")
        .select("id, tenant_id, code, name_ar, name_en, payable_gl_account_id, is_active")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("code", { ascending: true }),
      getWarehouses(tenantId),
      getItemsCatalog(tenantId),
      getPostableAccountsLite(tenantId),
    ]);

  const poLineMap = new Map<string, PurchaseOrderRecord["lines"]>();
  for (const l of (poLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    const key = String(l.purchase_order_id);
    const list = poLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      line_number: Number(l.line_number),
      item_id: String(l.item_id),
      item_sku: it?.sku ?? null,
      item_name_ar: it?.name_ar ?? null,
      description: l.description ? String(l.description) : null,
      qty: Number(l.qty_ordered ?? 0),
      qty_received: Number(l.qty_received ?? 0),
      qty_billed: Number(l.qty_billed ?? 0),
      unit_cost: Number(l.unit_cost ?? 0),
      discount_amount: Number(l.discount_amount ?? 0),
      tax_rate: Number(l.tax_rate ?? 0),
      line_total: Number(l.line_total ?? 0),
    });
    poLineMap.set(key, list);
  }

  const grnLineMap = new Map<string, GoodsReceiptRecord["lines"]>();
  for (const l of (grnLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { name_ar?: string } | null;
    const key = String(l.goods_receipt_id);
    const list = grnLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      purchase_order_line_id: String(l.purchase_order_line_id),
      item_id: String(l.item_id),
      item_name_ar: it?.name_ar ?? null,
      lot_number: l.lot_number ? String(l.lot_number) : null,
      serial_number: l.serial_number ? String(l.serial_number) : null,
      expiry_date: l.expiry_date ? String(l.expiry_date) : null,
      qty: Number(l.qty ?? 0),
      unit_cost: Number(l.unit_cost ?? 0),
      total_cost: Number(l.total_cost ?? 0),
    });
    grnLineMap.set(key, list);
  }

  const orders: PurchaseOrderRecord[] = ((poRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const s = r.suppliers as { name_ar?: string } | null;
    const w = r.warehouses as { name_ar?: string } | null;
    return {
      ...(r as unknown as PurchaseOrderRecord),
      supplier_name_ar: s?.name_ar ?? "—",
      warehouse_name_ar: w?.name_ar ?? "—",
      grand_total: Number(r.grand_total ?? 0),
      lines: poLineMap.get(String(r.id)) ?? [],
    };
  });

  const goodsReceipts: GoodsReceiptRecord[] = ((grnRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const s = r.suppliers as { name_ar?: string } | null;
    const po = r.purchase_orders as { order_number?: string } | null;
    return {
      ...(r as unknown as GoodsReceiptRecord),
      supplier_name_ar: s?.name_ar ?? "—",
      po_number: po?.order_number ?? null,
      total_cost: Number(r.total_cost ?? 0),
      lines: grnLineMap.get(String(r.id)) ?? [],
    };
  });

  return {
    orders,
    goodsReceipts,
    suppliers: (supRes.data ?? []) as unknown as SupplierRecord[],
    warehouses,
    items,
    accounts,
  };
}

export async function getInventoryDepthData(tenantId: string): Promise<{
  transferOrders: StockTransferOrderRecord[];
  stocktakeSessions: StocktakeSessionRecord[];
  lots: InventoryLotRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  accounts: AccountRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [trfRes, trfLinesRes, stkRes, stkLinesRes, lotsRes, warehouses, items, accounts] =
    await Promise.all([
      supabase
        .from("stock_transfer_orders")
        .select(
          "id, tenant_id, transfer_number, transfer_date, received_date, source_warehouse_id, destination_warehouse_id, in_transit_gl_account_id, status, dispatch_journal_entry_id, receipt_journal_entry_id, dispatched_at, received_at, notes"
        )
        .eq("tenant_id", tenantId)
        .order("transfer_date", { ascending: false })
        .limit(60),
      supabase
        .from("stock_transfer_order_lines")
        .select(
          "id, transfer_order_id, line_number, item_id, lot_id, qty, unit_cost, total_cost, items(sku, name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("line_number", { ascending: true }),
      supabase
        .from("stocktake_sessions")
        .select(
          "id, tenant_id, session_number, warehouse_id, count_date, variance_gl_account_id, status, journal_entry_id, notes, approved_at, warehouses(name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("count_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("stocktake_lines")
        .select(
          "id, session_id, item_id, system_qty, counted_qty, variance_qty, unit_cost, notes, items(sku, name_ar)"
        )
        .eq("tenant_id", tenantId),
      supabase
        .from("inventory_lots")
        .select(
          "id, tenant_id, warehouse_id, item_id, lot_number, serial_number, expiry_date, qty_on_hand, unit_cost, notes, created_at, warehouses(name_ar), items(sku, name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("expiry_date", { ascending: true })
        .limit(120),
      getWarehouses(tenantId),
      getItemsCatalog(tenantId),
      getPostableAccountsLite(tenantId),
    ]);

  const whNameMap = new Map(warehouses.map((w) => [w.id, w.name_ar]));

  const trfLineMap = new Map<string, StockTransferOrderRecord["lines"]>();
  for (const l of (trfLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    const key = String(l.transfer_order_id);
    const list = trfLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      transfer_order_id: key,
      line_number: Number(l.line_number),
      item_id: String(l.item_id),
      item_sku: it?.sku ?? null,
      item_name_ar: it?.name_ar ?? null,
      lot_id: l.lot_id ? String(l.lot_id) : null,
      qty: Number(l.qty ?? 0),
      unit_cost: Number(l.unit_cost ?? 0),
      total_cost: Number(l.total_cost ?? 0),
    });
    trfLineMap.set(key, list);
  }

  const stkLineMap = new Map<string, StocktakeSessionRecord["lines"]>();
  for (const l of (stkLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    const key = String(l.session_id);
    const list = stkLineMap.get(key) ?? [];
    list.push({
      id: String(l.id),
      session_id: key,
      item_id: String(l.item_id),
      item_sku: it?.sku ?? null,
      item_name_ar: it?.name_ar ?? null,
      system_qty: Number(l.system_qty ?? 0),
      counted_qty: Number(l.counted_qty ?? 0),
      variance_qty: Number(l.variance_qty ?? 0),
      unit_cost: Number(l.unit_cost ?? 0),
      notes: l.notes ? String(l.notes) : null,
    });
    stkLineMap.set(key, list);
  }

  const transferOrders: StockTransferOrderRecord[] = (
    (trfRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => ({
    ...(r as unknown as StockTransferOrderRecord),
    source_warehouse_name_ar: whNameMap.get(String(r.source_warehouse_id)) ?? "—",
    destination_warehouse_name_ar: whNameMap.get(String(r.destination_warehouse_id)) ?? "—",
    lines: trfLineMap.get(String(r.id)) ?? [],
  }));

  const stocktakeSessions: StocktakeSessionRecord[] = (
    (stkRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => {
    const w = r.warehouses as { name_ar?: string } | null;
    return {
      ...(r as unknown as StocktakeSessionRecord),
      warehouse_name_ar: w?.name_ar ?? "—",
      lines: stkLineMap.get(String(r.id)) ?? [],
    };
  });

  const lots: InventoryLotRecord[] = ((lotsRes.data ?? []) as Array<Record<string, unknown>>).map(
    (r) => {
      const w = r.warehouses as { name_ar?: string } | null;
      const it = r.items as { sku?: string; name_ar?: string } | null;
      return {
        ...(r as unknown as InventoryLotRecord),
        warehouse_name_ar: w?.name_ar ?? "—",
        item_sku: it?.sku ?? null,
        item_name_ar: it?.name_ar ?? "—",
        qty_on_hand: Number(r.qty_on_hand ?? 0),
        unit_cost: Number(r.unit_cost ?? 0),
      };
    }
  );

  return { transferOrders, stocktakeSessions, lots, warehouses, items, accounts };
}

export async function getExpenseClaimsData(tenantId: string): Promise<ExpenseClaimRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("expense_claims")
    .select(
      "id, tenant_id, branch_id, cost_center_id, claim_number, claim_date, claimant_user_id, category_id, expense_gl_account_id, liability_gl_account_id, tax_gl_account_id, description, net_amount, tax_rate, tax_amount, total_amount, receipt_reference, status, rejection_reason, accrual_journal_entry_id, reimbursement_journal_entry_id, created_at, branches(name, name_ar), expense_categories(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("claim_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const b = r.branches as { name?: string; name_ar?: string } | null;
    const c = r.expense_categories as { name_ar?: string } | null;
    return {
      ...(r as unknown as ExpenseClaimRecord),
      branch_name_ar: b?.name_ar || b?.name || null,
      category_name_ar: c?.name_ar ?? null,
      net_amount: Number(r.net_amount ?? 0),
      tax_rate: Number(r.tax_rate ?? 0),
      tax_amount: Number(r.tax_amount ?? 0),
      total_amount: Number(r.total_amount ?? 0),
    };
  });
}

export async function getTenantOperationsHealth(
  tenantId: string
): Promise<TenantOperationsHealthSummary | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_tenant_operations_health", {
    p_tenant_id: tenantId,
  });
  if (error || !data) return null;
  return data as TenantOperationsHealthSummary;
}
