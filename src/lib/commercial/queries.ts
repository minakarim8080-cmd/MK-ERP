import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
  SalesInvoiceLineRecord,
  SalesInvoiceRecord,
  TaxRateRecord,
} from "@/types";

export async function getTaxRates(tenantId: string): Promise<TaxRateRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("tax_rates")
    .select(
      "id, tenant_id, code, name_ar, name_en, rate_percent, output_tax_gl_account_id, input_tax_gl_account_id, is_default, is_active"
    )
    .eq("tenant_id", tenantId)
    .order("is_default", { ascending: false })
    .order("code", { ascending: true });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as TaxRateRecord),
    rate_percent: Number(row.rate_percent ?? 0),
  }));
}

export async function getSalesInvoices(
  tenantId: string,
  branchId?: string | null,
  limit = 100
): Promise<SalesInvoiceRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("sales_invoices")
    .select(
      "id, tenant_id, invoice_number, document_type, payment_mode, invoice_date, due_date, customer_id, branch_id, warehouse_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, total_cogs, status, e_invoice_status, e_invoice_uuid, reference_number, notes, journal_entry_id, reversal_journal_entry_id, reversal_reason, posted_at, reversed_at, created_at, customers(code, name_ar), branches(name, name_ar), warehouses(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("invoice_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (branchId && branchId !== "all") {
    query = query.eq("branch_id", branchId);
  }

  const { data } = await query;

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const cust = row.customers as { code?: string; name_ar?: string } | null;
    const br = row.branches as { name?: string; name_ar?: string } | null;
    const wh = row.warehouses as { name_ar?: string } | null;
    return {
      ...(row as unknown as SalesInvoiceRecord),
      customer_code: cust?.code ?? "",
      customer_name_ar: cust?.name_ar ?? "—",
      branch_name: br?.name_ar || br?.name || null,
      warehouse_name_ar: wh?.name_ar ?? null,
      exchange_rate: Number(row.exchange_rate ?? 1),
      subtotal: Number(row.subtotal ?? 0),
      discount_total: Number(row.discount_total ?? 0),
      tax_total: Number(row.tax_total ?? 0),
      grand_total: Number(row.grand_total ?? 0),
      total_cogs: Number(row.total_cogs ?? 0),
    };
  });
}

export async function getSalesInvoiceDetail(
  tenantId: string,
  invoiceId: string
): Promise<{
  invoice: SalesInvoiceRecord;
  lines: SalesInvoiceLineRecord[];
} | null> {
  const supabase = await createSupabaseServerClient();
  const [invRes, linesRes] = await Promise.all([
    supabase
      .from("sales_invoices")
      .select(
        "id, tenant_id, invoice_number, document_type, payment_mode, invoice_date, due_date, customer_id, branch_id, warehouse_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, total_cogs, status, e_invoice_status, e_invoice_uuid, reference_number, notes, journal_entry_id, reversal_journal_entry_id, reversal_reason, posted_at, reversed_at, created_at, customers(code, name_ar), branches(name, name_ar), warehouses(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .eq("id", invoiceId)
      .maybeSingle(),
    supabase
      .from("sales_invoice_lines")
      .select(
        "id, line_number, item_id, description, qty, unit_price, discount_amount, tax_rate, line_subtotal, line_tax, line_total, cogs_unit_cost, cogs_total, cost_center_id, items(sku, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .eq("sales_invoice_id", invoiceId)
      .order("line_number", { ascending: true }),
  ]);

  if (!invRes.data) return null;
  const row = invRes.data as unknown as Record<string, unknown>;
  const cust = row.customers as { code?: string; name_ar?: string } | null;
  const br = row.branches as { name?: string; name_ar?: string } | null;
  const wh = row.warehouses as { name_ar?: string } | null;

  const invoice: SalesInvoiceRecord = {
    ...(row as unknown as SalesInvoiceRecord),
    customer_code: cust?.code ?? "",
    customer_name_ar: cust?.name_ar ?? "—",
    branch_name: br?.name_ar || br?.name || null,
    warehouse_name_ar: wh?.name_ar ?? null,
    exchange_rate: Number(row.exchange_rate ?? 1),
    subtotal: Number(row.subtotal ?? 0),
    discount_total: Number(row.discount_total ?? 0),
    tax_total: Number(row.tax_total ?? 0),
    grand_total: Number(row.grand_total ?? 0),
    total_cogs: Number(row.total_cogs ?? 0),
  };

  const lines: SalesInvoiceLineRecord[] = (
    (linesRes.data ?? []) as Array<Record<string, unknown>>
  ).map((l) => {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    return {
      id: String(l.id),
      line_number: Number(l.line_number),
      item_id: String(l.item_id),
      item_sku: it?.sku ?? "",
      item_name_ar: it?.name_ar ?? "—",
      description: l.description ? String(l.description) : null,
      qty: Number(l.qty ?? 0),
      unit_price: Number(l.unit_price ?? 0),
      discount_amount: Number(l.discount_amount ?? 0),
      tax_rate: Number(l.tax_rate ?? 0),
      line_subtotal: Number(l.line_subtotal ?? 0),
      line_tax: Number(l.line_tax ?? 0),
      line_total: Number(l.line_total ?? 0),
      cogs_unit_cost: Number(l.cogs_unit_cost ?? 0),
      cogs_total: Number(l.cogs_total ?? 0),
      cost_center_id: l.cost_center_id ? String(l.cost_center_id) : null,
    };
  });

  return { invoice, lines };
}

export async function getPurchaseInvoices(
  tenantId: string,
  branchId?: string | null,
  limit = 100
): Promise<PurchaseInvoiceRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("purchase_invoices")
    .select(
      "id, tenant_id, invoice_number, supplier_invoice_number, document_type, payment_mode, invoice_date, due_date, supplier_id, branch_id, warehouse_id, payable_gl_account_id, inventory_gl_account_id, tax_gl_account_id, currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, status, notes, journal_entry_id, reversal_journal_entry_id, reversal_reason, posted_at, reversed_at, created_at, suppliers(code, name_ar), branches(name, name_ar), warehouses(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("invoice_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (branchId && branchId !== "all") {
    query = query.eq("branch_id", branchId);
  }

  const { data } = await query;

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const supp = row.suppliers as { code?: string; name_ar?: string } | null;
    const br = row.branches as { name?: string; name_ar?: string } | null;
    const wh = row.warehouses as { name_ar?: string } | null;
    return {
      ...(row as unknown as PurchaseInvoiceRecord),
      supplier_code: supp?.code ?? "",
      supplier_name_ar: supp?.name_ar ?? "—",
      branch_name: br?.name_ar || br?.name || null,
      warehouse_name_ar: wh?.name_ar ?? null,
      exchange_rate: Number(row.exchange_rate ?? 1),
      subtotal: Number(row.subtotal ?? 0),
      discount_total: Number(row.discount_total ?? 0),
      tax_total: Number(row.tax_total ?? 0),
      grand_total: Number(row.grand_total ?? 0),
    };
  });
}

export async function getPurchaseInvoiceDetail(
  tenantId: string,
  invoiceId: string
): Promise<{
  invoice: PurchaseInvoiceRecord;
  lines: PurchaseInvoiceLineRecord[];
} | null> {
  const supabase = await createSupabaseServerClient();
  const [invRes, linesRes] = await Promise.all([
    supabase
      .from("purchase_invoices")
      .select(
        "id, tenant_id, invoice_number, supplier_invoice_number, document_type, payment_mode, invoice_date, due_date, supplier_id, branch_id, warehouse_id, payable_gl_account_id, inventory_gl_account_id, tax_gl_account_id, currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, status, notes, journal_entry_id, reversal_journal_entry_id, reversal_reason, posted_at, reversed_at, created_at, suppliers(code, name_ar), branches(name, name_ar), warehouses(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .eq("id", invoiceId)
      .maybeSingle(),
    supabase
      .from("purchase_invoice_lines")
      .select(
        "id, line_number, item_id, description, qty, unit_cost, discount_amount, tax_rate, line_subtotal, line_tax, line_total, cost_center_id, items(sku, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .eq("purchase_invoice_id", invoiceId)
      .order("line_number", { ascending: true }),
  ]);

  if (!invRes.data) return null;
  const row = invRes.data as unknown as Record<string, unknown>;
  const supp = row.suppliers as { code?: string; name_ar?: string } | null;
  const br = row.branches as { name?: string; name_ar?: string } | null;
  const wh = row.warehouses as { name_ar?: string } | null;

  const invoice: PurchaseInvoiceRecord = {
    ...(row as unknown as PurchaseInvoiceRecord),
    supplier_code: supp?.code ?? "",
    supplier_name_ar: supp?.name_ar ?? "—",
    branch_name: br?.name_ar || br?.name || null,
    warehouse_name_ar: wh?.name_ar ?? null,
    exchange_rate: Number(row.exchange_rate ?? 1),
    subtotal: Number(row.subtotal ?? 0),
    discount_total: Number(row.discount_total ?? 0),
    tax_total: Number(row.tax_total ?? 0),
    grand_total: Number(row.grand_total ?? 0),
  };

  const lines: PurchaseInvoiceLineRecord[] = (
    (linesRes.data ?? []) as Array<Record<string, unknown>>
  ).map((l) => {
    const it = l.items as { sku?: string; name_ar?: string } | null;
    return {
      id: String(l.id),
      line_number: Number(l.line_number),
      item_id: String(l.item_id),
      item_sku: it?.sku ?? "",
      item_name_ar: it?.name_ar ?? "—",
      description: l.description ? String(l.description) : null,
      qty: Number(l.qty ?? 0),
      unit_cost: Number(l.unit_cost ?? 0),
      discount_amount: Number(l.discount_amount ?? 0),
      tax_rate: Number(l.tax_rate ?? 0),
      line_subtotal: Number(l.line_subtotal ?? 0),
      line_tax: Number(l.line_tax ?? 0),
      line_total: Number(l.line_total ?? 0),
      cost_center_id: l.cost_center_id ? String(l.cost_center_id) : null,
    };
  });

  return { invoice, lines };
}
