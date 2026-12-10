"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { InvoicePaymentMode } from "@/types";

export interface CommercialActionState {
  status: "idle" | "success" | "error";
  message: string | null;
  invoiceId?: string;
}

export interface InvoiceLineInput {
  item_id: string;
  description?: string;
  qty: number;
  unit_amount: number;
  discount_amount: number;
  tax_rate: number;
  cost_center_id?: string | null;
}

export async function createTaxRateAction(
  _prev: CommercialActionState,
  formData: FormData
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "taxes.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الضرائب." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const rate = Number(formData.get("rate_percent") ?? 0);
  const outputGl = String(formData.get("output_tax_gl_account_id") ?? "").trim() || null;
  const inputGl = String(formData.get("input_tax_gl_account_id") ?? "").trim() || null;

  if (!code || !nameAr || !nameEn || !(rate >= 0 && rate <= 100)) {
    return { status: "error", message: "يرجى إدخال كود واسم ومعدل ضريبي صحيح (0-100)." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("tax_rates").insert({
    tenant_id: ctx.activeTenant.id,
    code,
    name_ar: nameAr,
    name_en: nameEn,
    rate_percent: rate.toFixed(2),
    output_tax_gl_account_id: outputGl,
    input_tax_gl_account_id: inputGl,
    is_active: true,
  });

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود الضريبة مستخدم بالفعل." : error.message,
    };
  }

  revalidatePath("/sales/new");
  revalidatePath("/purchases/new");
  revalidatePath("/settings/company");
  return { status: "success", message: `تم إنشاء معدل الضريبة "${nameAr}" بنجاح.` };
}

export async function createSalesInvoiceAction(input: {
  payment_mode: InvoicePaymentMode;
  invoice_date: string;
  due_date: string;
  customer_id: string;
  branch_id: string | null;
  warehouse_id: string | null;
  receivable_gl_account_id: string;
  sales_gl_account_id: string;
  tax_gl_account_id: string | null;
  cogs_gl_account_id: string | null;
  inventory_gl_account_id: string | null;
  reference_number: string | null;
  notes: string | null;
  lines: InvoiceLineInput[];
  postImmediately: boolean;
}): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "sales.create")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء فواتير المبيعات." };
  }

  if (
    !input.customer_id ||
    !input.invoice_date ||
    !input.due_date ||
    !input.receivable_gl_account_id ||
    !input.sales_gl_account_id ||
    input.lines.length === 0
  ) {
    return {
      status: "error",
      message: "يرجى استكمال بيانات العميل والتواريخ وحسابات الربط المحاسبي وسطر واحد على الأقل.",
    };
  }

  const supabase = await createSupabaseServerClient();

  const { data: created, error: headErr } = await supabase
    .from("sales_invoices")
    .insert({
      tenant_id: ctx.activeTenant.id,
      document_type: "invoice",
      payment_mode: input.payment_mode,
      invoice_date: input.invoice_date,
      due_date: input.due_date,
      customer_id: input.customer_id,
      branch_id: input.branch_id || null,
      warehouse_id: input.warehouse_id || null,
      salesperson_user_id: ctx.user.id,
      receivable_gl_account_id: input.receivable_gl_account_id,
      sales_gl_account_id: input.sales_gl_account_id,
      tax_gl_account_id: input.tax_gl_account_id || null,
      cogs_gl_account_id: input.cogs_gl_account_id || null,
      inventory_gl_account_id: input.inventory_gl_account_id || null,
      currency_code: ctx.activeTenant.currency_code,
      exchange_rate: "1.000000",
      status: "draft",
      reference_number: input.reference_number || null,
      notes: input.notes || null,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (headErr || !created) {
    return {
      status: "error",
      message: headErr?.message ?? "تعذّر حفظ مسودة فاتورة المبيعات.",
    };
  }

  const lineRows = input.lines.map((l, idx) => ({
    tenant_id: ctx.activeTenant!.id,
    sales_invoice_id: created.id,
    line_number: idx + 1,
    item_id: l.item_id,
    description: l.description?.trim() || null,
    qty: l.qty.toFixed(4),
    unit_price: l.unit_amount.toFixed(4),
    discount_amount: l.discount_amount.toFixed(4),
    tax_rate: l.tax_rate.toFixed(2),
    cost_center_id: l.cost_center_id || null,
  }));

  const { error: linesErr } = await supabase
    .from("sales_invoice_lines")
    .insert(lineRows);

  if (linesErr) {
    await supabase.from("sales_invoices").delete().eq("id", created.id);
    return { status: "error", message: linesErr.message };
  }

  let message = "تم حفظ مسودة فاتورة المبيعات بنجاح.";
  if (input.postImmediately) {
    const { data: posted, error: postErr } = await supabase.rpc(
      "post_sales_invoice",
      { p_invoice_id: created.id }
    );
    if (postErr) {
      revalidatePath("/sales");
      return {
        status: "error",
        message: `تم حفظ المسودة ولكن تعذّر الترحيل: ${postErr.message}`,
        invoiceId: created.id,
      };
    }
    const row = Array.isArray(posted) ? posted[0] : null;
    message = `تم ترحيل فاتورة المبيعات ${row?.invoice_number ?? ""} مع قيد ${row?.journal_entry_number ?? ""} وصرف المخزون بنجاح.`;
  }

  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return { status: "success", message, invoiceId: created.id };
}

export async function postSalesInvoiceAction(
  invoiceId: string
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_sales_invoice", {
    p_invoice_id: invoiceId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/sales");
  revalidatePath(`/sales/${invoiceId}`);
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: `تم ترحيل الفاتورة ${row?.invoice_number ?? ""} (القيد ${row?.journal_entry_number ?? ""}) بنجاح.`,
    invoiceId,
  };
}

export async function reverseSalesInvoiceAction(
  invoiceId: string,
  reversalDate: string,
  reason: string
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reverse_sales_invoice", {
    p_invoice_id: invoiceId,
    p_reversal_date: reversalDate,
    p_reason: reason,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/sales");
  revalidatePath(`/sales/${invoiceId}`);
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: `تم عكس الفاتورة وإرجاع المخزون بالقيد العكسي ${row?.reversal_journal_entry_number ?? ""}.`,
    invoiceId,
  };
}

export async function createPurchaseInvoiceAction(input: {
  payment_mode: InvoicePaymentMode;
  invoice_date: string;
  due_date: string;
  supplier_id: string;
  supplier_invoice_number: string | null;
  branch_id: string | null;
  warehouse_id: string | null;
  payable_gl_account_id: string;
  inventory_gl_account_id: string;
  tax_gl_account_id: string | null;
  notes: string | null;
  lines: InvoiceLineInput[];
  postImmediately: boolean;
}): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "purchases.create")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء فواتير المشتريات." };
  }

  if (
    !input.supplier_id ||
    !input.invoice_date ||
    !input.due_date ||
    !input.payable_gl_account_id ||
    !input.inventory_gl_account_id ||
    input.lines.length === 0
  ) {
    return {
      status: "error",
      message: "يرجى استكمال بيانات المورد والتواريخ وحسابات الربط المحاسبي وسطر واحد على الأقل.",
    };
  }

  const supabase = await createSupabaseServerClient();

  const { data: created, error: headErr } = await supabase
    .from("purchase_invoices")
    .insert({
      tenant_id: ctx.activeTenant.id,
      document_type: "invoice",
      payment_mode: input.payment_mode,
      invoice_date: input.invoice_date,
      due_date: input.due_date,
      supplier_id: input.supplier_id,
      supplier_invoice_number: input.supplier_invoice_number || null,
      branch_id: input.branch_id || null,
      warehouse_id: input.warehouse_id || null,
      payable_gl_account_id: input.payable_gl_account_id,
      inventory_gl_account_id: input.inventory_gl_account_id,
      tax_gl_account_id: input.tax_gl_account_id || null,
      currency_code: ctx.activeTenant.currency_code,
      exchange_rate: "1.000000",
      status: "draft",
      notes: input.notes || null,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (headErr || !created) {
    return {
      status: "error",
      message: headErr?.message ?? "تعذّر حفظ مسودة فاتورة المشتريات.",
    };
  }

  const lineRows = input.lines.map((l, idx) => ({
    tenant_id: ctx.activeTenant!.id,
    purchase_invoice_id: created.id,
    line_number: idx + 1,
    item_id: l.item_id,
    description: l.description?.trim() || null,
    qty: l.qty.toFixed(4),
    unit_cost: l.unit_amount.toFixed(4),
    discount_amount: l.discount_amount.toFixed(4),
    tax_rate: l.tax_rate.toFixed(2),
    cost_center_id: l.cost_center_id || null,
  }));

  const { error: linesErr } = await supabase
    .from("purchase_invoice_lines")
    .insert(lineRows);

  if (linesErr) {
    await supabase.from("purchase_invoices").delete().eq("id", created.id);
    return { status: "error", message: linesErr.message };
  }

  let message = "تم حفظ مسودة فاتورة المشتريات بنجاح.";
  if (input.postImmediately) {
    const { data: posted, error: postErr } = await supabase.rpc(
      "post_purchase_invoice",
      { p_invoice_id: created.id }
    );
    if (postErr) {
      revalidatePath("/purchases");
      return {
        status: "error",
        message: `تم حفظ المسودة ولكن تعذّر الترحيل: ${postErr.message}`,
        invoiceId: created.id,
      };
    }
    const row = Array.isArray(posted) ? posted[0] : null;
    message = `تم ترحيل فاتورة المشتريات ${row?.invoice_number ?? ""} مع استلام المخزون وتحديث WAC والقيد ${row?.journal_entry_number ?? ""}.`;
  }

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return { status: "success", message, invoiceId: created.id };
}

export async function postPurchaseInvoiceAction(
  invoiceId: string
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_purchase_invoice", {
    p_invoice_id: invoiceId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/purchases");
  revalidatePath(`/purchases/${invoiceId}`);
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: `تم ترحيل فاتورة المشتريات ${row?.invoice_number ?? ""} (القيد ${row?.journal_entry_number ?? ""}) بنجاح.`,
    invoiceId,
  };
}

export async function reversePurchaseInvoiceAction(
  invoiceId: string,
  reversalDate: string,
  reason: string
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reverse_purchase_invoice", {
    p_invoice_id: invoiceId,
    p_reversal_date: reversalDate,
    p_reason: reason,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/purchases");
  revalidatePath(`/purchases/${invoiceId}`);
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: `تم عكس فاتورة المشتريات وإخراج المرتجع بالقيد العكسي ${row?.reversal_journal_entry_number ?? ""}.`,
    invoiceId,
  };
}
