import "server-only";

import { getItemsCatalog, getWarehouses } from "@/lib/inventory/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  ItemRecord,
  MrpBomLineRecord,
  MrpBomRecord,
  MrpWorkCenterRecord,
  MrpWorkOrderMaterialRecord,
  MrpWorkOrderRecord,
  WarehouseRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export async function getManufacturingWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  workCenters: MrpWorkCenterRecord[];
  boms: MrpBomRecord[];
  workOrders: MrpWorkOrderRecord[];
  items: ItemRecord[];
  warehouses: WarehouseRecord[];
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let woQuery = supabase
    .from("mrp_work_orders")
    .select(
      "id, tenant_id, branch_id, cost_center_id, bom_id, finished_item_id, work_center_id, raw_warehouse_id, finished_warehouse_id, wip_gl_account_id, overhead_applied_gl_account_id, finished_goods_gl_account_id, wo_number, order_date, planned_qty, produced_qty, actual_material_cost, actual_labor_cost, actual_overhead_cost, total_production_cost, unit_production_cost, status, issue_journal_entry_id, completion_journal_entry_id, notes, issued_at, completed_at, created_at, branches(name, name_ar), mrp_boms(code), items(sku, name_ar), mrp_work_centers(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("order_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(80);

  if (branchId !== "all") {
    woQuery = woQuery.eq("branch_id", branchId);
  }

  const [
    wcRes,
    bomsRes,
    bomLinesRes,
    woRes,
    woMatsRes,
    items,
    warehouses,
    accountsRes,
    branchesRes,
    ccRes,
  ] = await Promise.all([
    supabase
      .from("mrp_work_centers")
      .select(
        "id, tenant_id, branch_id, cost_center_id, code, name_ar, name_en, hourly_labor_rate, hourly_overhead_rate, capacity_hours_per_day, is_active, branches(name, name_ar), cost_centers(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    supabase
      .from("mrp_boms")
      .select(
        "id, tenant_id, finished_item_id, default_work_center_id, code, name_ar, name_en, version_number, output_qty, routing_hours, is_active, notes, items(sku, name_ar), mrp_work_centers(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    supabase
      .from("mrp_bom_lines")
      .select(
        "id, bom_id, line_number, component_item_id, qty_per_batch, scrap_percent, notes, items(sku, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("line_number", { ascending: true }),
    woQuery,
    supabase
      .from("mrp_work_order_materials")
      .select(
        "id, work_order_id, line_number, component_item_id, planned_qty, issued_qty, unit_cost, total_cost, movement_id, items(sku, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("line_number", { ascending: true }),
    getItemsCatalog(tenantId),
    getWarehouses(tenantId, branchId),
    supabase
      .from("accounts")
      .select(
        "id, tenant_id, account_type_code, category_id, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries, is_reconcilable, is_system_account, is_active, needs_review, review_note, main_tab, sub_tab, source_reference, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .eq("is_postable", true)
      .order("account_code", { ascending: true }),
    supabase
      .from("branches")
      .select(
        "id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
    supabase
      .from("cost_centers")
      .select(
        "id, tenant_id, parent_cost_center_id, code, name_ar, name_en, description, is_active"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
  ]);

  const workCenters: MrpWorkCenterRecord[] = (
    (wcRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const br = unwrap(
      row.branches as
        | { name?: string; name_ar?: string }
        | { name?: string; name_ar?: string }[]
        | null
    );
    const cc = unwrap(
      row.cost_centers as { name_ar?: string } | { name_ar?: string }[] | null
    );
    return {
      ...(row as unknown as MrpWorkCenterRecord),
      branch_name: br?.name_ar || br?.name || null,
      cost_center_name_ar: cc?.name_ar ?? null,
      hourly_labor_rate: Number(row.hourly_labor_rate ?? 0),
      hourly_overhead_rate: Number(row.hourly_overhead_rate ?? 0),
      capacity_hours_per_day: Number(row.capacity_hours_per_day ?? 8),
    };
  });

  const bomLineMap = new Map<string, MrpBomLineRecord[]>();
  for (const row of (bomLinesRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = unwrap(
      row.items as
        | { sku?: string; name_ar?: string }
        | { sku?: string; name_ar?: string }[]
        | null
    );
    const bomId = String(row.bom_id);
    const list = bomLineMap.get(bomId) ?? [];
    list.push({
      ...(row as unknown as MrpBomLineRecord),
      line_number: Number(row.line_number),
      component_sku: it?.sku ?? null,
      component_name_ar: it?.name_ar ?? "—",
      qty_per_batch: Number(row.qty_per_batch ?? 0),
      scrap_percent: Number(row.scrap_percent ?? 0),
    });
    bomLineMap.set(bomId, list);
  }

  const boms: MrpBomRecord[] = (
    (bomsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const it = unwrap(
      row.items as
        | { sku?: string; name_ar?: string }
        | { sku?: string; name_ar?: string }[]
        | null
    );
    const wc = unwrap(
      row.mrp_work_centers as
        | { name_ar?: string }
        | { name_ar?: string }[]
        | null
    );
    return {
      ...(row as unknown as MrpBomRecord),
      finished_item_sku: it?.sku ?? null,
      finished_item_name_ar: it?.name_ar ?? "—",
      work_center_name_ar: wc?.name_ar ?? null,
      version_number: Number(row.version_number ?? 1),
      output_qty: Number(row.output_qty ?? 1),
      routing_hours: Number(row.routing_hours ?? 0),
      lines: bomLineMap.get(String(row.id)) ?? [],
    };
  });

  const whMap = new Map(warehouses.map((w) => [w.id, w.name_ar]));

  const matMap = new Map<string, MrpWorkOrderMaterialRecord[]>();
  for (const row of (woMatsRes.data ?? []) as Array<Record<string, unknown>>) {
    const it = unwrap(
      row.items as
        | { sku?: string; name_ar?: string }
        | { sku?: string; name_ar?: string }[]
        | null
    );
    const woId = String(row.work_order_id);
    const list = matMap.get(woId) ?? [];
    list.push({
      ...(row as unknown as MrpWorkOrderMaterialRecord),
      line_number: Number(row.line_number),
      component_sku: it?.sku ?? null,
      component_name_ar: it?.name_ar ?? "—",
      planned_qty: Number(row.planned_qty ?? 0),
      issued_qty: Number(row.issued_qty ?? 0),
      unit_cost: Number(row.unit_cost ?? 0),
      total_cost: Number(row.total_cost ?? 0),
    });
    matMap.set(woId, list);
  }

  const workOrders: MrpWorkOrderRecord[] = (
    (woRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const br = unwrap(
      row.branches as
        | { name?: string; name_ar?: string }
        | { name?: string; name_ar?: string }[]
        | null
    );
    const bom = unwrap(
      row.mrp_boms as { code?: string } | { code?: string }[] | null
    );
    const it = unwrap(
      row.items as
        | { sku?: string; name_ar?: string }
        | { sku?: string; name_ar?: string }[]
        | null
    );
    const wc = unwrap(
      row.mrp_work_centers as
        | { name_ar?: string }
        | { name_ar?: string }[]
        | null
    );
    return {
      ...(row as unknown as MrpWorkOrderRecord),
      branch_name: br?.name_ar || br?.name || "—",
      bom_code: bom?.code ?? null,
      finished_item_sku: it?.sku ?? null,
      finished_item_name_ar: it?.name_ar ?? "—",
      work_center_name_ar: wc?.name_ar ?? null,
      raw_warehouse_name_ar: whMap.get(String(row.raw_warehouse_id)) ?? "—",
      finished_warehouse_name_ar:
        whMap.get(String(row.finished_warehouse_id)) ?? "—",
      planned_qty: Number(row.planned_qty ?? 0),
      produced_qty: Number(row.produced_qty ?? 0),
      actual_material_cost: Number(row.actual_material_cost ?? 0),
      actual_labor_cost: Number(row.actual_labor_cost ?? 0),
      actual_overhead_cost: Number(row.actual_overhead_cost ?? 0),
      total_production_cost: Number(row.total_production_cost ?? 0),
      unit_production_cost: Number(row.unit_production_cost ?? 0),
      materials: matMap.get(String(row.id)) ?? [],
    };
  });

  return {
    workCenters,
    boms,
    workOrders,
    items,
    warehouses,
    accounts: (accountsRes.data ?? []) as AccountRecord[],
    branches: (branchesRes.data ?? []) as BranchRecord[],
    costCenters: (ccRes.data ?? []) as CostCenterRecord[],
  };
}
