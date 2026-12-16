"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { mapPostingError } from "@/lib/errors/posting-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { InvoicePaymentMode } from "@/types";

export interface CommercialActionState {
  status: "idle" | "success" | "error";
  message: string | null;
  invoiceId?: string;
  actionHref?: string;
  actionLabel?: string;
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

function isMissingRpcError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? "").toLowerCase();
  return error.code === "PGRST202" || msg.includes("could not find the function");
}

function sanitizeInvoiceLines(lines: InvoiceLineInput[]) {
  return lines.map((l, idx) => {
    const qty = Number(l.qty || 0);
    const unitAmt = Number(l.unit_amount || 0);
    const disc = Math.max(0, Number(l.discount_amount || 0));
    const rate = Math.min(100, Math.max(0, Number(l.tax_rate || 0)));

    if (!l.item_id) throw new Error(`يرجى اختيار الصنف في السطر رقم ${idx + 1}.`);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(`الكمية في السطر رقم ${idx + 1} يجب أن تكون أكبر من صفر.`);
    }
    if (!Number.isFinite(unitAmt) || unitAmt <= 0) {
      throw new Error(
        `سعر/تكلفة السطر رقم ${idx + 1} يجب أن يكون أكبر من صفر — لا يُسمح بحفظ فواتير أو مسودات بقيمة صفرية.`
      );
    }

    const gross = qty * unitAmt;
    const net = Math.max(0, gross - disc);
    if (net <= 0) {
      throw new Error(
        `صافي السطر رقم ${idx + 1} يجب أن يكون أكبر من صفر.`
      );
    }
    const tax = net * (rate / 100);
    const total = net + tax;

    return {
      line_number: idx + 1,
      item_id: l.item_id,
      description: l.description?.trim() || null,
      qty: qty.toFixed(4),
      unit_amount: unitAmt.toFixed(4),
      discount_amount: disc.toFixed(4),
      tax_rate: rate.toFixed(2),
      gross,
      net,
      tax,
      total,
      cost_center_id: l.cost_center_id || null,
    };
  });
}

function revalidateCommercialPaths(invoiceId?: string) {
  revalidatePath("/sales");
  revalidatePath("/purchases");
  if (invoiceId) {
    revalidatePath(`/sales/${invoiceId}`);
    revalidatePath(`/purchases/${invoiceId}`);
  }
  revalidatePath("/inventory");
  revalidatePath("/inventory/warehouses");
  revalidatePath("/parties");
  revalidatePath("/parties/aging");
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/accounting/general-ledger");
  revalidatePath("/reports");
  revalidatePath("/");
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
  if (input.postImmediately && !hasTenantPermission(ctx, "sales.post")) {
    return { status: "error", message: "ليست لديك صلاحية ترحيل فواتير المبيعات." };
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
      message: !input.customer_id
        ? "يرجى اختيار العميل وإضافة صنف واحد على الأقل قبل حفظ المسودة أو الترحيل."
        : "يرجى استكمال بيانات العميل والتواريخ وحسابات الربط المحاسبي وسطر واحد على الأقل.",
    };
  }

  let computedLines;
  try {
    computedLines = sanitizeInvoiceLines(input.lines);
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "بيانات أسطر الفاتورة غير صالحة.",
    };
  }

  const totalNetOrGrand = computedLines.reduce((s, l) => s + l.total, 0);
  if (totalNetOrGrand <= 0) {
    return {
      status: "error",
      message: "لا يمكن حفظ فاتورة أو مسودة بإجمالي صفري.",
    };
  }

  const supabase = await createSupabaseServerClient();

  if (input.postImmediately) {
    const { data: atomicData, error: atomicError } = await supabase.rpc(
      "create_and_post_sales_invoice",
      {
        p_header: {
          tenant_id: ctx.activeTenant.id,
          document_type: "invoice",
          payment_mode: input.payment_mode,
          invoice_date: input.invoice_date,
          due_date: input.due_date,
          customer_id: input.customer_id,
          branch_id: input.branch_id || null,
          warehouse_id: input.warehouse_id || null,
          receivable_gl_account_id: input.receivable_gl_account_id,
          sales_gl_account_id: input.sales_gl_account_id,
          tax_gl_account_id: input.tax_gl_account_id || null,
          cogs_gl_account_id: input.cogs_gl_account_id || null,
          inventory_gl_account_id: input.inventory_gl_account_id || null,
          reference_number: input.reference_number?.trim() || null,
          notes: input.notes?.trim() || null,
        },
        p_lines: computedLines.map((l) => ({
          item_id: l.item_id,
          description: l.description,
          qty: Number(l.qty),
          unit_amount: Number(l.unit_amount),
          discount_amount: Number(l.discount_amount),
          tax_rate: Number(l.tax_rate),
          cost_center_id: l.cost_center_id,
        })),
      }
    );

    if (!atomicError) {
      const resObj = (atomicData ?? {}) as {
        invoice_id?: string;
        invoice_number?: string;
        journal_entry_number?: string;
      };
      revalidateCommercialPaths(resObj.invoice_id);
      return {
        status: "success",
        message: resObj.invoice_number
          ? `تم حفظ وترحيل الفاتورة ${resObj.invoice_number} والقيد ${resObj.journal_entry_number ?? ""} ذريًا بنجاح.`
          : "تم حفظ وترحيل فاتورة المبيعات ذريًا بنجاح.",
        invoiceId: resObj.invoice_id,
      };
    }

    if (!isMissingRpcError(atomicError)) {
      const mapped = mapPostingError(atomicError);
      return {
        status: "error",
        message: mapped.messageAr,
        actionHref: mapped.actionHref,
        actionLabel: mapped.actionLabel,
      };
    }
  }

  // Draft insert (or transactional fallback if migration 072 is not yet applied)
  const subtotal = computedLines.reduce((s, l) => s + l.gross, 0);
  const discountTotal = computedLines.reduce(
    (s, l) => s + Number(l.discount_amount),
    0
  );
  const taxTotal = computedLines.reduce((s, l) => s + l.tax, 0);
  const grandTotal = computedLines.reduce((s, l) => s + l.total, 0);

  const { data: inv, error: invErr } = await supabase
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
      receivable_gl_account_id: input.receivable_gl_account_id,
      sales_gl_account_id: input.sales_gl_account_id,
      tax_gl_account_id: input.tax_gl_account_id || null,
      cogs_gl_account_id: input.cogs_gl_account_id || null,
      inventory_gl_account_id: input.inventory_gl_account_id || null,
      reference_number: input.reference_number?.trim() || null,
      notes: input.notes?.trim() || null,
      subtotal: subtotal.toFixed(4),
      discount_total: discountTotal.toFixed(4),
      tax_total: taxTotal.toFixed(4),
      grand_total: grandTotal.toFixed(4),
      status: "draft",
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (invErr || !inv) {
    const mapped = mapPostingError(invErr, "تعذّر حفظ فاتورة المبيعات.");
    return { status: "error", message: mapped.messageAr };
  }

  const { error: linesErr } = await supabase.from("sales_invoice_lines").insert(
    computedLines.map((l) => ({
      tenant_id: ctx.activeTenant!.id,
      sales_invoice_id: inv.id,
      line_number: l.line_number,
      item_id: l.item_id,
      description: l.description,
      qty: l.qty,
      unit_price: l.unit_amount,
      discount_amount: l.discount_amount,
      tax_rate: l.tax_rate,
      line_subtotal: l.net.toFixed(4),
      line_tax: l.tax.toFixed(4),
      line_total: l.total.toFixed(4),
      cost_center_id: l.cost_center_id,
    }))
  );

  if (linesErr) {
    await supabase
      .from("sales_invoices")
      .delete()
      .eq("id", inv.id)
      .eq("tenant_id", ctx.activeTenant.id);
    const mapped = mapPostingError(linesErr, "تعذّر حفظ أسطر الفاتورة.");
    return { status: "error", message: mapped.messageAr };
  }

  if (input.postImmediately) {
    const { data: postData, error: postErr } = await supabase.rpc(
      "post_sales_invoice",
      { p_invoice_id: inv.id }
    );
    if (postErr) {
      // Strictly roll back orphaned draft on save-and-post failure
      await supabase
        .from("sales_invoices")
        .delete()
        .eq("id", inv.id)
        .eq("tenant_id", ctx.activeTenant.id);
      const mapped = mapPostingError(postErr);
      return {
        status: "error",
        message: mapped.messageAr,
        actionHref: mapped.actionHref,
        actionLabel: mapped.actionLabel,
      };
    }

    const row = Array.isArray(postData) ? postData[0] : null;
    revalidateCommercialPaths(inv.id);
    return {
      status: "success",
      message: row?.invoice_number
        ? `تم حفظ وترحيل الفاتورة ${row.invoice_number} بنجاح.`
        : "تم حفظ وترحيل فاتورة المبيعات بنجاح.",
      invoiceId: inv.id,
    };
  }

  revalidateCommercialPaths(inv.id);
  return {
    status: "success",
    message: "تم حفظ مسودة فاتورة المبيعات بنجاح.",
    invoiceId: inv.id,
  };
}

export async function postSalesInvoiceAction(
  invoiceId: string
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: docRes, error: docErr } = await supabase.rpc("post_document", {
    p_document_type: "sales_invoice",
    p_document_id: invoiceId,
  });

  if (!docErr) {
    const info = (docRes ?? {}) as {
      document_number?: string;
      journal_entry_number?: string;
      already_posted?: boolean;
    };
    revalidateCommercialPaths(invoiceId);
    return {
      status: "success",
      message: info.already_posted
        ? `الفاتورة ${info.document_number ?? ""} مرحّلة بالفعل.`
        : `تم ترحيل الفاتورة ${info.document_number ?? ""} بالقيد ${info.journal_entry_number ?? ""} وصرف المخزون ذريًا بنجاح.`,
      invoiceId,
    };
  }

  if (!isMissingRpcError(docErr)) {
    const mapped = mapPostingError(docErr);
    return {
      status: "error",
      message: mapped.messageAr,
      actionHref: mapped.actionHref,
      actionLabel: mapped.actionLabel,
    };
  }

  const { data, error } = await supabase.rpc("post_sales_invoice", {
    p_invoice_id: invoiceId,
  });

  if (error) {
    const mapped = mapPostingError(error);
    return {
      status: "error",
      message: mapped.messageAr,
      actionHref: mapped.actionHref,
      actionLabel: mapped.actionLabel,
    };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidateCommercialPaths(invoiceId);
  return {
    status: "success",
    message: row?.invoice_number
      ? `تم ترحيل الفاتورة ${row.invoice_number} بالقيد ${row.journal_entry_number} وصرف المخزون ذريًا بنجاح.`
      : "تم ترحيل فاتورة المبيعات بنجاح.",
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
    const mapped = mapPostingError(error);
    return {
      status: "error",
      message: mapped.messageAr,
      actionHref: mapped.actionHref,
      actionLabel: mapped.actionLabel,
    };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidateCommercialPaths(invoiceId);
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
  if (input.postImmediately && !hasTenantPermission(ctx, "purchases.post")) {
    return { status: "error", message: "ليست لديك صلاحية ترحيل فواتير المشتريات." };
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
      message: !input.supplier_id
        ? "يرجى اختيار المورد وإضافة صنف واحد على الأقل قبل حفظ المسودة أو الترحيل."
        : "يرجى استكمال بيانات المورد والتواريخ وحسابات الربط المحاسبي وسطر واحد على الأقل.",
    };
  }

  let computedLines;
  try {
    computedLines = sanitizeInvoiceLines(input.lines);
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "بيانات أسطر الفاتورة غير صالحة.",
    };
  }

  const totalPurchaseGrand = computedLines.reduce((s, l) => s + l.total, 0);
  if (totalPurchaseGrand <= 0) {
    return {
      status: "error",
      message: "لا يمكن حفظ فاتورة مشتريات أو مسودة بإجمالي صفري.",
    };
  }

  const supabase = await createSupabaseServerClient();

  if (input.postImmediately) {
    const { data: atomicData, error: atomicError } = await supabase.rpc(
      "create_and_post_purchase_invoice",
      {
        p_header: {
          tenant_id: ctx.activeTenant.id,
          supplier_invoice_number: input.supplier_invoice_number?.trim() || null,
          document_type: "invoice",
          payment_mode: input.payment_mode,
          invoice_date: input.invoice_date,
          due_date: input.due_date,
          supplier_id: input.supplier_id,
          branch_id: input.branch_id || null,
          warehouse_id: input.warehouse_id || null,
          payable_gl_account_id: input.payable_gl_account_id,
          inventory_gl_account_id: input.inventory_gl_account_id,
          tax_gl_account_id: input.tax_gl_account_id || null,
          notes: input.notes?.trim() || null,
        },
        p_lines: computedLines.map((l) => ({
          item_id: l.item_id,
          description: l.description,
          qty: Number(l.qty),
          unit_amount: Number(l.unit_amount),
          discount_amount: Number(l.discount_amount),
          tax_rate: Number(l.tax_rate),
          cost_center_id: l.cost_center_id,
        })),
      }
    );

    if (!atomicError) {
      const resObj = (atomicData ?? {}) as {
        invoice_id?: string;
        invoice_number?: string;
        journal_entry_number?: string;
      };
      revalidateCommercialPaths(resObj.invoice_id);
      return {
        status: "success",
        message: resObj.invoice_number
          ? `تم حفظ وترحيل فاتورة المشتريات ${resObj.invoice_number} والقيد ${resObj.journal_entry_number ?? ""} ذريًا بنجاح.`
          : "تم حفظ وترحيل فاتورة المشتريات ذريًا بنجاح.",
        invoiceId: resObj.invoice_id,
      };
    }

    if (!isMissingRpcError(atomicError)) {
      const mapped = mapPostingError(atomicError);
      return {
        status: "error",
        message: mapped.messageAr,
        actionHref: mapped.actionHref,
        actionLabel: mapped.actionLabel,
      };
    }
  }

  const subtotal = computedLines.reduce((s, l) => s + l.gross, 0);
  const discountTotal = computedLines.reduce(
    (s, l) => s + Number(l.discount_amount),
    0
  );
  const taxTotal = computedLines.reduce((s, l) => s + l.tax, 0);
  const grandTotal = computedLines.reduce((s, l) => s + l.total, 0);

  const { data: inv, error: invErr } = await supabase
    .from("purchase_invoices")
    .insert({
      tenant_id: ctx.activeTenant.id,
      supplier_invoice_number: input.supplier_invoice_number?.trim() || null,
      document_type: "invoice",
      payment_mode: input.payment_mode,
      invoice_date: input.invoice_date,
      due_date: input.due_date,
      supplier_id: input.supplier_id,
      branch_id: input.branch_id || null,
      warehouse_id: input.warehouse_id || null,
      payable_gl_account_id: input.payable_gl_account_id,
      inventory_gl_account_id: input.inventory_gl_account_id,
      tax_gl_account_id: input.tax_gl_account_id || null,
      notes: input.notes?.trim() || null,
      subtotal: subtotal.toFixed(4),
      discount_total: discountTotal.toFixed(4),
      tax_total: taxTotal.toFixed(4),
      grand_total: grandTotal.toFixed(4),
      status: "draft",
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (invErr || !inv) {
    const mapped = mapPostingError(invErr, "تعذّر حفظ فاتورة المشتريات.");
    return { status: "error", message: mapped.messageAr };
  }

  const { error: linesErr } = await supabase.from("purchase_invoice_lines").insert(
    computedLines.map((l) => ({
      tenant_id: ctx.activeTenant!.id,
      purchase_invoice_id: inv.id,
      line_number: l.line_number,
      item_id: l.item_id,
      description: l.description,
      qty: l.qty,
      unit_cost: l.unit_amount,
      discount_amount: l.discount_amount,
      tax_rate: l.tax_rate,
      line_subtotal: l.net.toFixed(4),
      line_tax: l.tax.toFixed(4),
      line_total: l.total.toFixed(4),
      cost_center_id: l.cost_center_id,
    }))
  );

  if (linesErr) {
    await supabase
      .from("purchase_invoices")
      .delete()
      .eq("id", inv.id)
      .eq("tenant_id", ctx.activeTenant.id);
    const mapped = mapPostingError(linesErr, "تعذّر حفظ أسطر فاتورة المشتريات.");
    return { status: "error", message: mapped.messageAr };
  }

  if (input.postImmediately) {
    const { data: postData, error: postErr } = await supabase.rpc(
      "post_purchase_invoice",
      { p_invoice_id: inv.id }
    );
    if (postErr) {
      await supabase
        .from("purchase_invoices")
        .delete()
        .eq("id", inv.id)
        .eq("tenant_id", ctx.activeTenant.id);
      const mapped = mapPostingError(postErr);
      return {
        status: "error",
        message: mapped.messageAr,
        actionHref: mapped.actionHref,
        actionLabel: mapped.actionLabel,
      };
    }

    const row = Array.isArray(postData) ? postData[0] : null;
    revalidateCommercialPaths(inv.id);
    return {
      status: "success",
      message: row?.invoice_number
        ? `تم حفظ وترحيل فاتورة المشتريات ${row.invoice_number} بنجاح.`
        : "تم حفظ وترحيل فاتورة المشتريات بنجاح.",
      invoiceId: inv.id,
    };
  }

  revalidateCommercialPaths(inv.id);
  return {
    status: "success",
    message: "تم حفظ مسودة فاتورة المشتريات بنجاح.",
    invoiceId: inv.id,
  };
}

export async function postPurchaseInvoiceAction(
  invoiceId: string
): Promise<CommercialActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: docRes, error: docErr } = await supabase.rpc("post_document", {
    p_document_type: "purchase_invoice",
    p_document_id: invoiceId,
  });

  if (!docErr) {
    const info = (docRes ?? {}) as {
      document_number?: string;
      journal_entry_number?: string;
      already_posted?: boolean;
    };
    revalidateCommercialPaths(invoiceId);
    return {
      status: "success",
      message: info.already_posted
        ? `فاتورة المشتريات ${info.document_number ?? ""} مرحّلة بالفعل.`
        : `تم ترحيل فاتورة المشتريات ${info.document_number ?? ""} وإضافة المخزون بالقيد ${info.journal_entry_number ?? ""} بنجاح.`,
      invoiceId,
    };
  }

  if (!isMissingRpcError(docErr)) {
    const mapped = mapPostingError(docErr);
    return {
      status: "error",
      message: mapped.messageAr,
      actionHref: mapped.actionHref,
      actionLabel: mapped.actionLabel,
    };
  }

  const { data, error } = await supabase.rpc("post_purchase_invoice", {
    p_invoice_id: invoiceId,
  });

  if (error) {
    const mapped = mapPostingError(error);
    return {
      status: "error",
      message: mapped.messageAr,
      actionHref: mapped.actionHref,
      actionLabel: mapped.actionLabel,
    };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidateCommercialPaths(invoiceId);
  return {
    status: "success",
    message: row?.invoice_number
      ? `تم ترحيل فاتورة المشتريات ${row.invoice_number} وإضافة المخزون بالقيد ${row.journal_entry_number} بنجاح.`
      : "تم ترحيل فاتورة المشتريات بنجاح.",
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
    const mapped = mapPostingError(error);
    return {
      status: "error",
      message: mapped.messageAr,
      actionHref: mapped.actionHref,
      actionLabel: mapped.actionLabel,
    };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidateCommercialPaths(invoiceId);
  return {
    status: "success",
    message: `تم عكس فاتورة المشتريات وإخراج المرتجع بالقيد العكسي ${row?.reversal_journal_entry_number ?? ""}.`,
    invoiceId,
  };
}
