"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext, hasTenantPermission } from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PartyCsvImportRow,
  PartyCsvImportValidationResult,
  PartyType,
} from "@/types";

export interface Phase4ActionResult<T = unknown> {
  status: "success" | "error";
  message: string;
  data?: T;
}

export async function validateAndImportPartiesCsvAction(input: {
  partyType: PartyType;
  rows: PartyCsvImportRow[];
  dryRun: boolean;
}): Promise<Phase4ActionResult<PartyCsvImportValidationResult>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("validate_and_import_parties_csv", {
    p_tenant_id: ctx.activeTenant.id,
    p_party_type: input.partyType,
    p_rows: input.rows,
    p_dry_run: input.dryRun,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const res = data as PartyCsvImportValidationResult;
  if (!input.dryRun && res.inserted_count > 0) {
    revalidatePath(input.partyType === "customer" ? "/parties/customers" : "/parties/suppliers");
  }

  return {
    status: "success",
    message: input.dryRun
      ? `تم فحص ${res.total_rows} صف: ${res.valid_rows} صالح، ${res.error_rows} به أخطاء.`
      : `تم استيراد ${res.inserted_count} سجل بنجاح.`,
    data: res,
  };
}

export async function createAndDispatchTransferOrderAction(input: {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  inTransitGlAccountId: string;
  transferDate: string;
  lines: Array<{ item_id: string; qty: number; lot_id?: string | null }>;
  notes?: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_and_dispatch_transfer_order", {
    p_tenant_id: ctx.activeTenant.id,
    p_source_warehouse_id: input.sourceWarehouseId,
    p_destination_warehouse_id: input.destinationWarehouseId,
    p_in_transit_gl_account_id: input.inTransitGlAccountId,
    p_transfer_date: input.transferDate,
    p_lines: input.lines,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/inventory");
  revalidatePath("/inventory/stocktaking");
  revalidatePath("/inventory/transfers");
  return {
    status: "success",
    message: `تم شحن أمر التحويل ${row?.transfer_number ?? ""} قيد النقل.`,
  };
}

export async function receiveTransferOrderAction(input: {
  transferOrderId: string;
  receiveDate: string;
  notes?: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("receive_transfer_order", {
    p_transfer_order_id: input.transferOrderId,
    p_receive_date: input.receiveDate,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/inventory");
  revalidatePath("/inventory/stocktaking");
  revalidatePath("/inventory/transfers");
  return { status: "success", message: "تم استلام التحويل وإقفال حساب بضاعة بالطريق." };
}

export async function createStocktakeSessionAction(input: {
  warehouseId: string;
  countDate: string;
  varianceGlAccountId: string;
  notes?: string;
}): Promise<Phase4ActionResult<string>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_stocktake_session", {
    p_tenant_id: ctx.activeTenant.id,
    p_warehouse_id: input.warehouseId,
    p_count_date: input.countDate,
    p_variance_gl_account_id: input.varianceGlAccountId,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/inventory/stocktaking");
  return { status: "success", message: "تم فتح جلسة الجرد الفعلي وتحميل أرصدة النظام.", data: String(data) };
}

export async function updateStocktakeCountsAction(input: {
  sessionId: string;
  counts: Array<{ item_id: string; counted_qty: number; notes?: string }>;
  submit: boolean;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_stocktake_counts", {
    p_session_id: input.sessionId,
    p_counts: input.counts,
    p_submit: input.submit,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/inventory/stocktaking");
  return {
    status: "success",
    message: input.submit ? "تم حفظ الكميات المعدودة وتقديم الجرد للاعتماد." : "تم حفظ الكميات المعدودة.",
  };
}

export async function approveAndPostStocktakeSessionAction(
  sessionId: string
): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("approve_and_post_stocktake_session", {
    p_session_id: sessionId,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/inventory");
  revalidatePath("/inventory/stocktaking");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  return { status: "success", message: "تم اعتماد وترحيل تسويات الجرد المخزنية والمحاسبية بنجاح." };
}

export async function createSalesQuotationAction(input: {
  customerId: string;
  branchId: string | null;
  quotationDate: string;
  validUntil: string | null;
  currencyCode?: string;
  exchangeRate?: number;
  lines: Array<{
    item_id: string;
    qty: number;
    unit_price: number;
    discount_amount?: number;
    tax_rate?: number;
  }>;
  notes?: string;
}): Promise<Phase4ActionResult<string>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_sales_quotation", {
    p_tenant_id: ctx.activeTenant.id,
    p_customer_id: input.customerId,
    p_branch_id: input.branchId || ctx.activeBranchId || null,
    p_quotation_date: input.quotationDate,
    p_valid_until: input.validUntil || null,
    p_currency_code: input.currencyCode ?? "EGP",
    p_exchange_rate: input.exchangeRate ?? 1,
    p_lines: input.lines,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/sales/orders");
  return { status: "success", message: "تم إنشاء عرض السعر بنجاح.", data: String(data) };
}

export async function convertQuotationToOrderAction(input: {
  quotationId: string;
  warehouseId: string;
  receivableGlAccountId: string;
  salesGlAccountId: string;
  taxGlAccountId: string | null;
  cogsGlAccountId: string;
  inventoryGlAccountId: string;
}): Promise<Phase4ActionResult<string>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("convert_quotation_to_sales_order", {
    p_quotation_id: input.quotationId,
    p_warehouse_id: input.warehouseId,
    p_receivable_gl_account_id: input.receivableGlAccountId,
    p_sales_gl_account_id: input.salesGlAccountId,
    p_tax_gl_account_id: input.taxGlAccountId,
    p_cogs_gl_account_id: input.cogsGlAccountId,
    p_inventory_gl_account_id: input.inventoryGlAccountId,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/sales/orders");
  return { status: "success", message: "تم تحويل عرض السعر إلى أمر بيع مؤكد.", data: String(data) };
}

export async function createAndConfirmSalesOrderAction(input: {
  customerId: string;
  branchId: string | null;
  warehouseId: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  receivableGlAccountId: string;
  salesGlAccountId: string;
  taxGlAccountId: string | null;
  cogsGlAccountId: string;
  inventoryGlAccountId: string;
  lines: Array<{
    item_id: string;
    qty: number;
    unit_price: number;
    discount_amount?: number;
    tax_rate?: number;
  }>;
  notes?: string;
}): Promise<Phase4ActionResult<string>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_and_confirm_sales_order", {
    p_tenant_id: ctx.activeTenant.id,
    p_customer_id: input.customerId,
    p_branch_id: input.branchId || ctx.activeBranchId || null,
    p_warehouse_id: input.warehouseId,
    p_order_date: input.orderDate,
    p_expected_delivery_date: input.expectedDeliveryDate || null,
    p_receivable_gl_account_id: input.receivableGlAccountId,
    p_sales_gl_account_id: input.salesGlAccountId,
    p_tax_gl_account_id: input.taxGlAccountId,
    p_cogs_gl_account_id: input.cogsGlAccountId,
    p_inventory_gl_account_id: input.inventoryGlAccountId,
    p_currency_code: "EGP",
    p_exchange_rate: 1,
    p_lines: input.lines,
    p_quotation_id: null,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/sales/orders");
  return { status: "success", message: "تم إنشاء وتأكيد أمر البيع بنجاح.", data: String(data) };
}

export async function postSalesDeliveryNoteAction(input: {
  salesOrderId: string;
  warehouseId: string;
  deliveryDate: string;
  lines: Array<{ sales_order_line_id: string; qty: number; lot_id?: string | null }>;
  notes?: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_sales_delivery_note", {
    p_sales_order_id: input.salesOrderId,
    p_warehouse_id: input.warehouseId,
    p_delivery_date: input.deliveryDate,
    p_lines: input.lines,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/sales/orders");
  revalidatePath("/inventory");
  revalidatePath("/accounting/journals");
  return {
    status: "success",
    message: `تم ترحيل إذن التسليم ${row?.out_delivery_number ?? ""} وصرف المخزون وتكلفة المبيعات.`,
  };
}

export async function createInvoiceFromDeliveryAction(input: {
  deliveryNoteId: string;
  invoiceDate: string;
  dueDate: string;
  paymentMode: "credit" | "cash";
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_and_post_invoice_from_delivery", {
    p_delivery_note_id: input.deliveryNoteId,
    p_invoice_date: input.invoiceDate,
    p_due_date: input.dueDate,
    p_payment_mode: input.paymentMode,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/sales/orders");
  revalidatePath("/sales");
  revalidatePath("/accounting/journals");
  return {
    status: "success",
    message: `تم إصدار وترحيل الفاتورة ${row?.out_invoice_number ?? ""} من إذن التسليم دون تكرار خصم المخزون.`,
  };
}

export async function postPartialSalesReturnAction(input: {
  deliveryNoteId: string;
  salesInvoiceId: string | null;
  returnDate: string;
  lines: Array<{ delivery_note_line_id: string; qty: number }>;
  reason: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("post_partial_sales_return", {
    p_delivery_note_id: input.deliveryNoteId,
    p_sales_invoice_id: input.salesInvoiceId,
    p_return_date: input.returnDate,
    p_lines: input.lines,
    p_reason: input.reason,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/sales/orders");
  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/accounting/journals");
  return { status: "success", message: "تم ترحيل المرتجع الجزئي وإشعار الدائن واسترداد المخزون." };
}

export async function createAndConfirmPurchaseOrderAction(input: {
  supplierId: string;
  branchId: string | null;
  warehouseId: string;
  orderDate: string;
  expectedReceiptDate: string | null;
  payableGlAccountId: string;
  inventoryGlAccountId: string;
  grniGlAccountId: string;
  taxGlAccountId: string | null;
  lines: Array<{
    item_id: string;
    qty: number;
    unit_cost: number;
    discount_amount?: number;
    tax_rate?: number;
  }>;
  notes?: string;
}): Promise<Phase4ActionResult<string>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_and_confirm_purchase_order", {
    p_tenant_id: ctx.activeTenant.id,
    p_supplier_id: input.supplierId,
    p_branch_id: input.branchId || ctx.activeBranchId || null,
    p_warehouse_id: input.warehouseId,
    p_order_date: input.orderDate,
    p_expected_receipt_date: input.expectedReceiptDate || null,
    p_payable_gl_account_id: input.payableGlAccountId,
    p_inventory_gl_account_id: input.inventoryGlAccountId,
    p_grni_gl_account_id: input.grniGlAccountId,
    p_tax_gl_account_id: input.taxGlAccountId,
    p_currency_code: "EGP",
    p_exchange_rate: 1,
    p_lines: input.lines,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/purchases/orders");
  return { status: "success", message: "تم إنشاء وتأكيد أمر الشراء بنجاح.", data: String(data) };
}

export async function postPurchaseGoodsReceiptAction(input: {
  purchaseOrderId: string;
  warehouseId: string;
  receiptDate: string;
  lines: Array<{
    purchase_order_line_id: string;
    qty: number;
    lot_number?: string;
    serial_number?: string;
    expiry_date?: string;
  }>;
  notes?: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_purchase_goods_receipt", {
    p_purchase_order_id: input.purchaseOrderId,
    p_warehouse_id: input.warehouseId,
    p_receipt_date: input.receiptDate,
    p_lines: input.lines,
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/purchases/orders");
  revalidatePath("/inventory");
  revalidatePath("/inventory/stocktaking");
  revalidatePath("/accounting/journals");
  return {
    status: "success",
    message: `تم استلام البضاعة ${row?.out_grn_number ?? ""} وتوريدها بالمخزون مقابل حساب بضاعة مستلمة غير مفوترة (GRNI).`,
  };
}

export async function createBillFromGrnAction(input: {
  goodsReceiptId: string;
  invoiceDate: string;
  dueDate: string;
  supplierInvoiceNumber?: string;
  paymentMode: "credit" | "cash";
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_and_post_bill_from_grn", {
    p_goods_receipt_id: input.goodsReceiptId,
    p_invoice_date: input.invoiceDate,
    p_due_date: input.dueDate,
    p_supplier_invoice_number: input.supplierInvoiceNumber?.trim() || null,
    p_payment_mode: input.paymentMode,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/purchases/orders");
  revalidatePath("/purchases");
  revalidatePath("/accounting/journals");
  return {
    status: "success",
    message: `تم إصدار وترحيل فاتورة المورد ${row?.out_invoice_number ?? ""} وإقفال حساب GRNI.`,
  };
}

export async function refundPosOrderAction(input: {
  orderId: string;
  activeShiftId: string;
  refundDate: string;
  reason: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("refund_pos_order", {
    p_order_id: input.orderId,
    p_active_shift_id: input.activeShiftId,
    p_refund_date: input.refundDate,
    p_reason: input.reason,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/pos");
  revalidatePath("/inventory");
  revalidatePath("/accounting/journals");
  return {
    status: "success",
    message: `تم إصدار مرتجع نقطة البيع ${row?.out_refund_number ?? ""} وإعادة البضاعة للمخزون.`,
  };
}

export async function submitExpenseClaimAction(input: {
  branchId: string | null;
  costCenterId: string | null;
  claimDate: string;
  categoryId: string | null;
  expenseGlAccountId: string;
  liabilityGlAccountId: string;
  taxGlAccountId: string | null;
  description: string;
  netAmount: number;
  taxRate: number;
  receiptReference?: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (
    !hasTenantPermission(ctx, "expenses.claims.manage") &&
    !hasTenantPermission(ctx, "expenses.create")
  ) {
    return { status: "error", message: "ليست لديك صلاحية تقديم مطالبات المصروفات." };
  }

  const net = Number(input.netAmount.toFixed(4));
  const tax = Number(((net * input.taxRate) / 100).toFixed(4));
  const total = Number((net + tax).toFixed(4));

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("expense_claims").insert({
    tenant_id: ctx.activeTenant.id,
    branch_id: input.branchId || ctx.activeBranchId || null,
    cost_center_id: input.costCenterId || null,
    claim_date: input.claimDate,
    claimant_user_id: ctx.user.id,
    category_id: input.categoryId || null,
    expense_gl_account_id: input.expenseGlAccountId,
    liability_gl_account_id: input.liabilityGlAccountId,
    tax_gl_account_id: input.taxGlAccountId || null,
    description: input.description.trim(),
    net_amount: net.toFixed(4),
    tax_rate: input.taxRate.toFixed(2),
    tax_amount: tax.toFixed(4),
    total_amount: total.toFixed(4),
    receipt_reference: input.receiptReference?.trim() || null,
    status: "submitted",
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/expenses");
  return { status: "success", message: "تم رفع مطالبة الموظف للاعتماد المالي." };
}

export async function decideExpenseClaimAction(input: {
  claimId: string;
  decision: "approve" | "reject";
  reason?: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("decide_expense_claim", {
    p_claim_id: input.claimId,
    p_decision: input.decision,
    p_reason: input.reason?.trim() || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/expenses");
  return {
    status: "success",
    message: input.decision === "approve" ? "تم اعتماد المطالبة." : "تم رفض المطالبة مع تسجيل السبب.",
  };
}

export async function postApprovedExpenseClaimAction(
  claimId: string
): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_approved_expense_claim", {
    p_claim_id: claimId,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/expenses");
  revalidatePath("/accounting/journals");
  return {
    status: "success",
    message: `تم ترحيل قيد استحقاق المطالبة ${row?.out_claim_number ?? ""} بنجاح.`,
  };
}

export async function reimburseExpenseClaimAction(input: {
  claimId: string;
  treasuryAccountId: string;
  paymentDate: string;
}): Promise<Phase4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reimburse_posted_expense_claim", {
    p_claim_id: input.claimId,
    p_treasury_account_id: input.treasuryAccountId,
    p_payment_date: input.paymentDate,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/expenses");
  revalidatePath("/accounting/journals");
  revalidatePath("/treasury");
  return { status: "success", message: "تم صرف المطالبة من الخزينة/البنك وإقفال التزام الموظف." };
}

export async function logReportExportAction(input: {
  reportKey: string;
  format?: string;
  rowCount: number;
  filters?: Record<string, unknown>;
}): Promise<void> {
  try {
    const ctx = await getSessionContext();
    if (!ctx.isAuthenticated || !ctx.activeTenant) return;

    const supabase = await createSupabaseServerClient();
    await supabase.rpc("log_report_export", {
      p_tenant_id: ctx.activeTenant.id,
      p_branch_id: ctx.activeBranchId ?? null,
      p_report_key: input.reportKey,
      p_format: input.format ?? "csv",
      p_row_count: input.rowCount,
      p_filters: input.filters ?? {},
    });
  } catch {
    // Non-blocking audit hook for browser downloads
  }
}
