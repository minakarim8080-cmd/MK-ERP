"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface Wave3ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

export async function upsertWorkCenterAction(input: {
  workCenterId?: string | null;
  code: string;
  nameAr: string;
  nameEn?: string;
  branchId?: string | null;
  costCenterId?: string | null;
  hourlyLaborRate: number;
  hourlyOverheadRate: number;
  capacityHoursPerDay: number;
}): Promise<Wave3ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "manufacturing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة مراكز العمل." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_mrp_work_center", {
    p_tenant_id: ctx.activeTenant.id,
    p_work_center_id: input.workCenterId || null,
    p_code: input.code,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || input.nameAr,
    p_branch_id: input.branchId || null,
    p_cost_center_id: input.costCenterId || null,
    p_hourly_labor_rate: input.hourlyLaborRate,
    p_hourly_overhead_rate: input.hourlyOverheadRate,
    p_capacity_hours_per_day: input.capacityHoursPerDay,
    p_is_active: true,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/manufacturing");
  return {
    status: "success",
    message: "تم حفظ مركز العمل ومعدلات التشغيل بنجاح.",
    data: { id: String((data as { id: string }).id) },
  };
}

export async function upsertBomAction(input: {
  bomId?: string | null;
  code: string;
  nameAr: string;
  nameEn?: string;
  finishedItemId: string;
  defaultWorkCenterId?: string | null;
  outputQty: number;
  routingHours: number;
  notes?: string;
  lines: Array<{
    component_item_id: string;
    qty_per_batch: number;
    scrap_percent: number;
    notes?: string;
  }>;
}): Promise<Wave3ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "manufacturing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إعداد قوائم المواد (BOM)." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_mrp_bom_with_lines", {
    p_tenant_id: ctx.activeTenant.id,
    p_bom_id: input.bomId || null,
    p_code: input.code,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || input.nameAr,
    p_finished_item_id: input.finishedItemId,
    p_default_work_center_id: input.defaultWorkCenterId || null,
    p_output_qty: input.outputQty,
    p_routing_hours: input.routingHours,
    p_notes: input.notes || null,
    p_lines: input.lines,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/manufacturing");
  return {
    status: "success",
    message: "تم حفظ قائمة المواد (BOM) ومكوناتها بنجاح.",
    data: { id: String(data) },
  };
}

export async function createWorkOrderAction(input: {
  branchId: string;
  bomId: string;
  woNumber: string;
  orderDate: string;
  plannedQty: number;
  rawWarehouseId: string;
  finishedWarehouseId: string;
  wipGlAccountId: string;
  overheadAppliedGlAccountId?: string | null;
  finishedGoodsGlAccountId?: string | null;
  workCenterId?: string | null;
  costCenterId?: string | null;
  notes?: string;
}): Promise<Wave3ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "manufacturing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إصدار أوامر الإنتاج." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_mrp_work_order", {
    p_tenant_id: ctx.activeTenant.id,
    p_branch_id: input.branchId,
    p_bom_id: input.bomId,
    p_wo_number: input.woNumber,
    p_order_date: input.orderDate,
    p_planned_qty: input.plannedQty,
    p_raw_warehouse_id: input.rawWarehouseId,
    p_finished_warehouse_id: input.finishedWarehouseId,
    p_wip_gl_account_id: input.wipGlAccountId,
    p_overhead_applied_gl_account_id: input.overheadAppliedGlAccountId || null,
    p_finished_goods_gl_account_id: input.finishedGoodsGlAccountId || null,
    p_work_center_id: input.workCenterId || null,
    p_cost_center_id: input.costCenterId || null,
    p_release_immediately: true,
    p_notes: input.notes || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/manufacturing");
  return {
    status: "success",
    message: "تم إصدار أمر الإنتاج وحساب احتياجات الخامات من BOM بنجاح.",
    data: { id: String((data as { id: string }).id) },
  };
}

export async function issueWorkOrderMaterialsAction(
  workOrderId: string,
  issueDate: string
): Promise<Wave3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "manufacturing.post") ||
    !hasTenantPermission(ctx, "inventory.movements.post")
  ) {
    return {
      status: "error",
      message: "يلزم صلاحية صرف خامات الإنتاج وحركات المخزون.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("issue_work_order_materials", {
    p_work_order_id: workOrderId,
    p_issue_date: issueDate,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : data;
  revalidatePath("/manufacturing");
  revalidatePath("/inventory");
  revalidatePath("/inventory/transfers");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/");

  return {
    status: "success",
    message: `تم صرف الخامات للإنتاج تحت التشغيل (WIP) بتكلفة ${Number(
      (row as { out_total_material_cost?: number })?.out_total_material_cost ?? 0
    ).toFixed(2)} بنجاح.`,
  };
}

export async function completeWorkOrderAction(input: {
  workOrderId: string;
  completionDate: string;
  actualQty: number;
  actualLaborCost: number;
  actualOverheadCost: number;
  lotNumber?: string;
  expiryDate?: string;
}): Promise<Wave3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "manufacturing.post") ||
    !hasTenantPermission(ctx, "inventory.movements.post")
  ) {
    return {
      status: "error",
      message: "يلزم صلاحية استلام الإنتاج التام وحركات المخزون.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("complete_work_order", {
    p_work_order_id: input.workOrderId,
    p_completion_date: input.completionDate,
    p_actual_qty: input.actualQty,
    p_actual_labor_cost: input.actualLaborCost,
    p_actual_overhead_cost: input.actualOverheadCost,
    p_lot_number: input.lotNumber || null,
    p_expiry_date: input.expiryDate || null,
  });

  if (error) return { status: "error", message: error.message };

  const row = Array.isArray(data) ? data[0] : data;
  revalidatePath("/manufacturing");
  revalidatePath("/inventory");
  revalidatePath("/inventory/stocktaking");
  revalidatePath("/inventory/transfers");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: `تم استلام الإنتاج التام وتقفيل WIP بتكلفة وحدة ${Number(
      (row as { out_unit_cost?: number })?.out_unit_cost ?? 0
    ).toFixed(2)} بنجاح.`,
  };
}

export async function cancelWorkOrderAction(
  workOrderId: string
): Promise<Wave3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!hasTenantPermission(ctx, "manufacturing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إلغاء أوامر الإنتاج." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_mrp_work_order", {
    p_work_order_id: workOrderId,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/manufacturing");
  return { status: "success", message: "تم إلغاء أمر الإنتاج بنجاح." };
}
