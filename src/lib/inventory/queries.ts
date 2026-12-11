import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  InventoryMovementRecord,
  InventoryMovementType,
  InventoryValuationRow,
  ItemCategoryRecord,
  ItemRecord,
  UomRecord,
  WarehouseRecord,
} from "@/types";

export async function getItemCategories(
  tenantId: string
): Promise<ItemCategoryRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("item_categories")
    .select("id, tenant_id, code, name_ar, name_en, is_active")
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  return (data ?? []) as ItemCategoryRecord[];
}

export async function getUnitsOfMeasure(tenantId: string): Promise<UomRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("units_of_measure")
    .select("id, tenant_id, code, name_ar, name_en, conversion_factor, is_active")
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as UomRecord),
    conversion_factor: Number(row.conversion_factor ?? 1),
  }));
}

export async function getItemsCatalog(tenantId: string): Promise<ItemRecord[]> {
  const supabase = await createSupabaseServerClient();
  const [itemsRes, cats, uoms] = await Promise.all([
    supabase
      .from("items")
      .select(
        "id, tenant_id, category_id, base_uom_id, sku, barcode, name_ar, name_en, item_type, valuation_method, tracking_mode, has_expiry, default_sale_price, default_purchase_cost, default_tax_rate, min_stock_level, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .order("sku", { ascending: true }),
    getItemCategories(tenantId),
    getUnitsOfMeasure(tenantId),
  ]);

  const catMap = new Map(cats.map((c) => [c.id, c.name_ar]));
  const uomMap = new Map(uoms.map((u) => [u.id, u.name_ar]));

  return ((itemsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as ItemRecord),
    category_name_ar: row.category_id ? (catMap.get(String(row.category_id)) ?? null) : null,
    uom_name_ar: row.base_uom_id ? (uomMap.get(String(row.base_uom_id)) ?? null) : null,
    default_sale_price: Number(row.default_sale_price ?? 0),
    default_purchase_cost: Number(row.default_purchase_cost ?? 0),
    default_tax_rate: Number(row.default_tax_rate ?? 0),
    min_stock_level: Number(row.min_stock_level ?? 0),
  }));
}

export async function getWarehouses(
  tenantId: string,
  branchId?: string | null
): Promise<WarehouseRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("warehouses")
    .select(
      "id, tenant_id, branch_id, code, name_ar, name_en, location, inventory_gl_account_id, allow_negative_stock, is_active, branches(name, name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  if (branchId && branchId !== "all") {
    query = query.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const { data } = await query;

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const b = row.branches as { name?: string; name_ar?: string } | null;
    return {
      id: String(row.id),
      tenant_id: String(row.tenant_id),
      branch_id: row.branch_id ? String(row.branch_id) : null,
      branch_name: b?.name_ar || b?.name || null,
      code: String(row.code),
      name_ar: String(row.name_ar),
      name_en: String(row.name_en),
      location: row.location ? String(row.location) : null,
      inventory_gl_account_id: row.inventory_gl_account_id
        ? String(row.inventory_gl_account_id)
        : null,
      allow_negative_stock: Boolean(row.allow_negative_stock),
      is_active: Boolean(row.is_active),
    };
  });
}

export async function getInventoryValuationReport(
  tenantId: string,
  warehouseId?: string | null,
  branchId?: string | null
): Promise<InventoryValuationRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_inventory_valuation", {
    p_tenant_id: tenantId,
    p_warehouse_id: warehouseId || null,
    p_branch_id: branchId && branchId !== "all" ? branchId : null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    item_id: String(row.item_id),
    sku: String(row.sku),
    barcode: row.barcode ? String(row.barcode) : null,
    item_name_ar: String(row.item_name_ar),
    item_name_en: String(row.item_name_en),
    warehouse_id: String(row.warehouse_id),
    warehouse_code: String(row.warehouse_code),
    warehouse_name_ar: String(row.warehouse_name_ar),
    branch_name: row.branch_name ? String(row.branch_name) : null,
    qty_on_hand: Number(row.qty_on_hand ?? 0),
    min_stock_level: Number(row.min_stock_level ?? 0),
    is_low_stock: Boolean(row.is_low_stock),
    avg_unit_cost: Number(row.avg_unit_cost ?? 0),
    total_value: Number(row.total_value ?? 0),
  }));
}

export async function getInventoryMovements(
  tenantId: string,
  limit = 100
): Promise<InventoryMovementRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("inventory_movements")
    .select(
      "id, movement_number, movement_date, movement_type, warehouse_id, item_id, qty_in, qty_out, unit_cost, total_cost, balance_qty_after, avg_cost_after, source_module, journal_entry_id, reference_number, notes, created_at, warehouses(name_ar), items(sku, name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("movement_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const wh = row.warehouses as { name_ar?: string } | null;
    const it = row.items as { sku?: string; name_ar?: string } | null;
    return {
      id: String(row.id),
      movement_number: String(row.movement_number),
      movement_date: String(row.movement_date),
      movement_type: String(row.movement_type) as InventoryMovementType,
      warehouse_id: String(row.warehouse_id),
      warehouse_name_ar: wh?.name_ar ?? "—",
      item_id: String(row.item_id),
      item_sku: it?.sku ?? "—",
      item_name_ar: it?.name_ar ?? "—",
      qty_in: Number(row.qty_in ?? 0),
      qty_out: Number(row.qty_out ?? 0),
      unit_cost: Number(row.unit_cost ?? 0),
      total_cost: Number(row.total_cost ?? 0),
      balance_qty_after: Number(row.balance_qty_after ?? 0),
      avg_cost_after: Number(row.avg_cost_after ?? 0),
      source_module: String(row.source_module),
      journal_entry_id: row.journal_entry_id ? String(row.journal_entry_id) : null,
      reference_number: row.reference_number ? String(row.reference_number) : null,
      notes: row.notes ? String(row.notes) : null,
      created_at: String(row.created_at),
    };
  });
}

export async function getInventoryDashboardData(
  tenantId: string,
  branchId?: string | null
) {
  const [valuation, items, warehouses, recentMovements] = await Promise.all([
    getInventoryValuationReport(tenantId, null, branchId),
    getItemsCatalog(tenantId),
    getWarehouses(tenantId, branchId),
    getInventoryMovements(tenantId, 20),
  ]);

  const totalInventoryValue = valuation.reduce((sum, r) => sum + r.total_value, 0);
  const totalQtyOnHand = valuation.reduce((sum, r) => sum + r.qty_on_hand, 0);
  const lowStockCount = valuation.filter((r) => r.is_low_stock).length;

  return {
    totalInventoryValue,
    totalQtyOnHand,
    lowStockCount,
    itemsCount: items.filter((i) => i.is_active).length,
    warehousesCount: warehouses.filter((w) => w.is_active).length,
    valuation,
    recentMovements,
  };
}
