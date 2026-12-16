"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { mapPostingError } from "@/lib/errors/posting-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ItemTrackingMode, ItemType, ValuationMethod } from "@/types";

export interface InventoryActionState {
  status: "idle" | "success" | "error";
  message: string | null;
}

export async function createCategoryAction(
  _prev: InventoryActionState,
  formData: FormData
): Promise<InventoryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "inventory.items.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة تصنيفات الأصناف." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "الكود والاسم بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("item_categories").insert({
    tenant_id: ctx.activeTenant.id,
    code,
    name_ar: nameAr,
    name_en: nameEn,
    is_active: true,
  });

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود التصنيف مستخدم بالفعل." : error.message,
    };
  }

  revalidatePath("/inventory/items");
  return { status: "success", message: `تم إنشاء التصنيف "${nameAr}" بنجاح.` };
}

export async function createUomAction(
  _prev: InventoryActionState,
  formData: FormData
): Promise<InventoryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "inventory.items.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة وحدات القياس." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const factor = Number(formData.get("conversion_factor") ?? 1);

  if (!code || !nameAr || !nameEn || !(factor > 0)) {
    return { status: "error", message: "يرجى إدخال الكود والاسم ومعامل تحويل موجب." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("units_of_measure").insert({
    tenant_id: ctx.activeTenant.id,
    code,
    name_ar: nameAr,
    name_en: nameEn,
    conversion_factor: factor.toFixed(6),
    is_active: true,
  });

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود وحدة القياس مستخدم بالفعل." : error.message,
    };
  }

  revalidatePath("/inventory/items");
  return { status: "success", message: `تم إنشاء وحدة القياس "${nameAr}" بنجاح.` };
}

export async function createItemAction(
  _prev: InventoryActionState,
  formData: FormData
): Promise<InventoryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "inventory.items.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الأصناف." };
  }

  const sku = String(formData.get("sku") ?? "").trim().toUpperCase();
  const barcode = String(formData.get("barcode") ?? "").trim() || null;
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const itemType = (String(formData.get("item_type") ?? "stocked") as ItemType);
  const rawVal = String(formData.get("valuation_method") ?? "weighted_average").trim();
  const valuationMethod: ValuationMethod = rawVal === "fifo" ? "fifo" : "weighted_average";
  const rawTrack = String(formData.get("tracking_mode") ?? "none").trim();
  const trackingMode: ItemTrackingMode =
    rawTrack === "lot" || rawTrack === "serial" ? rawTrack : "none";
  const hasExpiryRaw = formData.get("has_expiry");
  const hasExpiry = hasExpiryRaw === "true" || hasExpiryRaw === "on" || hasExpiryRaw === "1";
  const categoryId = String(formData.get("category_id") ?? "").trim() || null;
  const baseUomId = String(formData.get("base_uom_id") ?? "").trim() || null;
  const salePrice = Number(formData.get("default_sale_price") ?? 0);
  const purchaseCost = Number(formData.get("default_purchase_cost") ?? 0);
  const taxRate = Number(formData.get("default_tax_rate") ?? 0);
  const minStock = Number(formData.get("min_stock_level") ?? 0);
  const invGl = String(formData.get("inventory_gl_account_id") ?? "").trim() || null;
  const cogsGl = String(formData.get("cogs_gl_account_id") ?? "").trim() || null;
  const salesGl = String(formData.get("sales_gl_account_id") ?? "").trim() || null;

  if (!sku || !nameAr || !nameEn) {
    return { status: "error", message: "كود الصنف (SKU) والاسم بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("items")
    .insert({
      tenant_id: ctx.activeTenant.id,
      category_id: categoryId,
      base_uom_id: baseUomId,
      sku,
      barcode,
      name_ar: nameAr,
      name_en: nameEn,
      item_type: itemType,
      valuation_method: valuationMethod,
      tracking_mode: trackingMode,
      has_expiry: hasExpiry,
      default_sale_price: Number.isFinite(salePrice) && salePrice >= 0 ? salePrice.toFixed(4) : "0.0000",
      default_purchase_cost:
        Number.isFinite(purchaseCost) && purchaseCost >= 0 ? purchaseCost.toFixed(4) : "0.0000",
      default_tax_rate:
        Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100 ? taxRate.toFixed(2) : "0.00",
      min_stock_level: Number.isFinite(minStock) && minStock >= 0 ? minStock.toFixed(4) : "0.0000",
      inventory_gl_account_id: invGl,
      cogs_gl_account_id: cogsGl,
      sales_gl_account_id: salesGl,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message:
        error.code === "23505"
          ? "كود الصنف (SKU) أو الباركود مستخدم بالفعل داخل الشركة."
          : error.message,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "inventory.item_created",
    entityType: "item",
    entityId: created.id,
    metadata: { sku, name_ar: nameAr, item_type: itemType },
  });

  // Optional Opening Stock Receipt upon stocked item creation
  const openingQty = Number(formData.get("opening_qty") ?? 0);
  const openingUnitCost = Number(formData.get("opening_unit_cost") ?? 0);
  const openingWarehouseId = String(formData.get("opening_warehouse_id") ?? "").trim();
  const openingOffsetGlId = String(
    formData.get("opening_offset_gl_account_id") ?? ""
  ).trim();

  let openingMsg = "";
  if (
    itemType === "stocked" &&
    Number.isFinite(openingQty) &&
    openingQty > 0 &&
    openingWarehouseId &&
    openingOffsetGlId
  ) {
    const today = new Date().toISOString().slice(0, 10);
    const costStr =
      Number.isFinite(openingUnitCost) && openingUnitCost >= 0
        ? openingUnitCost.toFixed(4)
        : "0.0000";

    const docRes = await supabase.rpc("create_and_post_stock_adjustment_doc", {
      p_tenant_id: ctx.activeTenant.id,
      p_warehouse_id: openingWarehouseId,
      p_item_id: created.id,
      p_movement_date: today,
      p_direction: "opening_stock",
      p_qty: openingQty.toFixed(4),
      p_unit_cost: costStr,
      p_offset_gl_account_id: openingOffsetGlId,
      p_reason_code: "opening_balance",
      p_notes: `رصيد افتتاحي عند تعريف الصنف ${sku}`,
    });

    let openingErr = docRes.error;
    if (
      openingErr &&
      (openingErr.code === "PGRST202" ||
        openingErr.message.toLowerCase().includes("could not find the function"))
    ) {
      const legacyRes = await supabase.rpc("post_stock_adjustment", {
        p_tenant_id: ctx.activeTenant.id,
        p_warehouse_id: openingWarehouseId,
        p_item_id: created.id,
        p_movement_date: today,
        p_direction: "opening_stock",
        p_qty: openingQty.toFixed(4),
        p_unit_cost: costStr,
        p_offset_gl_account_id: openingOffsetGlId,
        p_notes: `رصيد افتتاحي عند تعريف الصنف ${sku}`,
      });
      openingErr = legacyRes.error;
    }

    if (openingErr) {
      const mapped = mapPostingError(openingErr);
      openingMsg = ` (تم حفظ الصنف، لكن تعذّر ترحيل الرصيد الافتتاحي: ${mapped.messageAr})`;
    } else {
      openingMsg = ` وتم ترحيل الرصيد الافتتاحي (${openingQty}) بنجاح.`;
    }
    revalidatePath("/inventory/warehouses");
    revalidatePath("/accounting/journals");
    revalidatePath("/accounting/trial-balance");
  }

  revalidatePath("/inventory");
  revalidatePath("/inventory/items");
  return {
    status: "success",
    message: `تم تسجيل الصنف "${nameAr}" (${sku}) بنجاح.${openingMsg}`,
  };
}

export async function createWarehouseAction(
  _prev: InventoryActionState,
  formData: FormData
): Promise<InventoryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }
  if (!hasTenantPermission(ctx, "inventory.warehouses.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة المستودعات." };
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const nameAr = String(formData.get("name_ar") ?? "").trim();
  const nameEn = String(formData.get("name_en") ?? "").trim();
  const branchId = String(formData.get("branch_id") ?? "").trim() || null;
  const location = String(formData.get("location") ?? "").trim() || null;
  const invGl = String(formData.get("inventory_gl_account_id") ?? "").trim() || null;

  if (!code || !nameAr || !nameEn) {
    return { status: "error", message: "كود المستودع واسمه بالعربية والإنجليزية مطلوبة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("warehouses")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: branchId,
      code,
      name_ar: nameAr,
      name_en: nameEn,
      location,
      inventory_gl_account_id: invGl,
      allow_negative_stock: false,
      is_active: true,
    })
    .select("id")
    .single();

  if (error) {
    return {
      status: "error",
      message: error.code === "23505" ? "كود المستودع مستخدم بالفعل." : error.message,
    };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "inventory.warehouse_created",
    entityType: "warehouse",
    entityId: created.id,
    metadata: { code, name_ar: nameAr },
  });

  revalidatePath("/inventory");
  revalidatePath("/inventory/warehouses");
  return { status: "success", message: `تم إنشاء المستودع "${nameAr}" بنجاح.` };
}

export async function postStockAdjustmentAction(
  _prev: InventoryActionState,
  formData: FormData
): Promise<InventoryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const warehouseId = String(formData.get("warehouse_id") ?? "").trim();
  const itemId = String(formData.get("item_id") ?? "").trim();
  const movementDate = String(formData.get("movement_date") ?? "").trim();
  const direction = String(formData.get("direction") ?? "opening_stock").trim();
  const reasonCode = String(formData.get("reason_code") ?? "count_variance").trim();
  const qty = Number(formData.get("qty") ?? 0);
  const unitCost = Number(formData.get("unit_cost") ?? 0);
  const offsetGlId = String(formData.get("offset_gl_account_id") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!warehouseId || !itemId || !movementDate || !offsetGlId || !(qty > 0)) {
    return {
      status: "error",
      message: "يرجى استكمال المستودع والصنف والتاريخ وحساب المقابل وكمية موجبة.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const unitCostStr =
    Number.isFinite(unitCost) && unitCost >= 0 ? unitCost.toFixed(4) : "0.0000";

  let docNumber: string | undefined;
  let entryNumber: string | undefined;

  const docRes = await supabase.rpc("create_and_post_stock_adjustment_doc", {
    p_tenant_id: ctx.activeTenant.id,
    p_warehouse_id: warehouseId,
    p_item_id: itemId,
    p_movement_date: movementDate,
    p_direction: direction,
    p_qty: qty.toFixed(4),
    p_unit_cost: unitCostStr,
    p_offset_gl_account_id: offsetGlId,
    p_reason_code: reasonCode,
    p_notes: notes,
  });

  let rpcError = docRes.error;
  if (!rpcError) {
    const row = Array.isArray(docRes.data) ? docRes.data[0] : null;
    docNumber = row?.adjustment_number;
    entryNumber = row?.entry_number;
  } else if (
    rpcError.code === "PGRST202" ||
    rpcError.message.toLowerCase().includes("could not find the function")
  ) {
    const legacyRes = await supabase.rpc("post_stock_adjustment", {
      p_tenant_id: ctx.activeTenant.id,
      p_warehouse_id: warehouseId,
      p_item_id: itemId,
      p_movement_date: movementDate,
      p_direction: direction,
      p_qty: qty.toFixed(4),
      p_unit_cost: unitCostStr,
      p_offset_gl_account_id: offsetGlId,
      p_notes: notes,
    });
    rpcError = legacyRes.error;
    const row = Array.isArray(legacyRes.data) ? legacyRes.data[0] : null;
    entryNumber = row?.entry_number;
  }

  if (rpcError) {
    const mapped = mapPostingError(rpcError);
    return { status: "error", message: mapped.messageAr };
  }

  revalidatePath("/inventory");
  revalidatePath("/inventory/warehouses");
  revalidatePath("/inventory/transfers");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: entryNumber
      ? `تم ترحيل مستند التسوية ${docNumber ?? ""} وإنشاء القيد ${entryNumber} بنجاح.`
      : "تم ترحيل الحركة المخزنية بنجاح.",
  };
}

export async function postStockTransferAction(
  _prev: InventoryActionState,
  formData: FormData
): Promise<InventoryActionState> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const sourceWarehouseId = String(formData.get("source_warehouse_id") ?? "").trim();
  const destinationWarehouseId = String(formData.get("destination_warehouse_id") ?? "").trim();
  const itemId = String(formData.get("item_id") ?? "").trim();
  const transferDate = String(formData.get("transfer_date") ?? "").trim();
  const qty = Number(formData.get("qty") ?? 0);
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!sourceWarehouseId || !destinationWarehouseId || !itemId || !transferDate || !(qty > 0)) {
    return {
      status: "error",
      message: "يرجى اختيار مستودع المصدر والوجهة والصنف والتاريخ وكمية موجبة.",
    };
  }

  if (sourceWarehouseId === destinationWarehouseId) {
    return { status: "error", message: "لا يمكن التحويل إلى نفس المستودع." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_stock_transfer", {
    p_tenant_id: ctx.activeTenant.id,
    p_source_warehouse_id: sourceWarehouseId,
    p_destination_warehouse_id: destinationWarehouseId,
    p_item_id: itemId,
    p_transfer_date: transferDate,
    p_qty: qty.toFixed(4),
    p_notes: notes,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data) ? data[0] : null;
  revalidatePath("/inventory");
  revalidatePath("/inventory/transfers");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");

  return {
    status: "success",
    message: `تم تنفيذ التحويل المخزني بنجاح بتكلفة إجمالية ${Number(row?.total_cost ?? 0).toFixed(2)}.`,
  };
}
