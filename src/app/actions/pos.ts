"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { mapPostingError } from "@/lib/errors/posting-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PosPaymentMethod } from "@/types";

export interface PosActionState {
  status: "idle" | "success" | "error";
  message: string | null;
  orderNumber?: string;
  shiftReport?: {
    expectedCash: number;
    countedCash: number;
    cashVariance: number;
    notes: string;
    closedAt: string;
  };
}

export async function createPosTerminalAction(
  _prev: PosActionState,
  formData: FormData
): Promise<PosActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "pos.terminals.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة نقاط البيع." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const branchId = String(formData.get("branch_id") ?? "").trim();
  const warehouseId = String(formData.get("warehouse_id") ?? "").trim();
  const cashTaId = String(formData.get("cash_treasury_account_id") ?? "").trim();
  const bankTaId = String(formData.get("bank_treasury_account_id") ?? "").trim() || null;
  const salesGlId = String(formData.get("sales_gl_account_id") ?? "").trim();
  const taxGlId = String(formData.get("tax_gl_account_id") ?? "").trim() || null;
  const cogsGlId = String(formData.get("cogs_gl_account_id") ?? "").trim();
  const invGlId = String(formData.get("inventory_gl_account_id") ?? "").trim();
  const maxDiscount = Number(formData.get("max_discount_percent") ?? 10);

  if (
    !code ||
    !nameAr ||
    !nameEn ||
    !branchId ||
    !warehouseId ||
    !cashTaId ||
    !salesGlId ||
    !cogsGlId ||
    !invGlId
  ) {
    return { status: "error", message: "يرجى استكمال جميع الحقول وحسابات الربط المطلوبة لنقطة البيع." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("pos_terminals")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: branchId,
      warehouse_id: warehouseId,
      cash_treasury_account_id: cashTaId,
      bank_treasury_account_id: bankTaId,
      sales_gl_account_id: salesGlId,
      tax_gl_account_id: taxGlId,
      cogs_gl_account_id: cogsGlId,
      inventory_gl_account_id: invGlId,
      code,
      name_ar: nameAr,
      name_en: nameEn,
      max_discount_percent: Number.isFinite(maxDiscount) ? maxDiscount.toFixed(2) : "10.00",
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود نقطة البيع مستخدم بالفعل." : error.message,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "pos.terminal_created",
    entityType: "pos_terminal",
    entityId: created.id,
    metadata: { code, name_ar: nameAr },
  });

  revalidatePath("/pos");
  return { status: "success", message: `تم إنشاء نقطة البيع "${nameAr}" بنجاح.` };
}

export async function openPosShiftAction(
  terminalId: string,
  openingCash: number
): Promise<PosActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("open_pos_shift", {
    p_tenant_id: ctx.activeTenant.id,
    p_terminal_id: terminalId,
    p_opening_cash: openingCash.toFixed(4),
  });

  if (error) {
    return { status: "error", message: mapPostingError(error).messageAr };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/pos");
  return {
    status: "success",
    message: `تم فتح الوردية ${row?.shift_number ?? ""} بنجاح.`,
  };
}

export async function closePosShiftAction(
  shiftId: string,
  countedCash: number,
  notes: string
): Promise<PosActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("close_pos_shift", {
    p_shift_id: shiftId,
    p_counted_cash: countedCash.toFixed(4),
    p_notes: notes.trim() || null,
  });

  if (error) {
    return { status: "error", message: mapPostingError(error).messageAr };
  }

  const row = Array.isArray(data) ? data[0] : null;
  const expectedCash = Number(row?.expected_cash ?? 0);
  const variance = Number(row?.cash_variance ?? 0);
  revalidatePath("/pos");
  return {
    status: "success",
    message: `تم إقفال الوردية بنجاح. المتوقع: ${expectedCash.toFixed(2)} — الفرق: ${variance.toFixed(2)}.`,
    shiftReport: {
      expectedCash,
      countedCash,
      cashVariance: variance,
      notes: notes.trim(),
      closedAt: new Date().toISOString(),
    },
  };
}

export async function postPosSaleAction(input: {
  shiftId: string;
  orderDate: string;
  paymentMethod: PosPaymentMethod;
  cashPaid: number;
  cardPaid: number;
  customerId: string | null;
  lines: Array<{
    item_id: string;
    qty: number;
    unit_price: number;
    discount_amount: number;
    tax_rate: number;
  }>;
  notes?: string;
}): Promise<PosActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_pos_sale", {
    p_tenant_id: ctx.activeTenant.id,
    p_shift_id: input.shiftId,
    p_order_date: input.orderDate,
    p_payment_method: input.paymentMethod,
    p_cash_paid: input.cashPaid.toFixed(4),
    p_card_paid: input.cardPaid.toFixed(4),
    p_customer_id: input.customerId || null,
    p_lines: input.lines,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    return { status: "error", message: mapPostingError(error).messageAr };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/pos");
  revalidatePath("/inventory");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: `تم إصدار وترحيل فاتورة POS ${row?.order_number ?? ""} بإجمالي ${Number(row?.grand_total ?? 0).toFixed(2)}.`,
    orderNumber: row?.order_number ? String(row.order_number) : undefined,
  };
}
