export type WorkOrderStatus =
  | "draft"
  | "released"
  | "materials_issued"
  | "completed"
  | "cancelled";

export interface MrpWorkCenterRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  cost_center_id: string | null;
  cost_center_name_ar?: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  hourly_labor_rate: number;
  hourly_overhead_rate: number;
  capacity_hours_per_day: number;
  is_active: boolean;
}

export interface MrpBomLineRecord {
  id: string;
  bom_id: string;
  line_number: number;
  component_item_id: string;
  component_sku?: string | null;
  component_name_ar?: string | null;
  qty_per_batch: number;
  scrap_percent: number;
  notes: string | null;
}

export interface MrpBomRecord {
  id: string;
  tenant_id: string;
  finished_item_id: string;
  finished_item_sku?: string | null;
  finished_item_name_ar?: string | null;
  default_work_center_id: string | null;
  work_center_name_ar?: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  version_number: number;
  output_qty: number;
  routing_hours: number;
  is_active: boolean;
  notes: string | null;
  lines: MrpBomLineRecord[];
}

export interface MrpWorkOrderMaterialRecord {
  id: string;
  work_order_id: string;
  line_number: number;
  component_item_id: string;
  component_sku?: string | null;
  component_name_ar?: string | null;
  planned_qty: number;
  issued_qty: number;
  unit_cost: number;
  total_cost: number;
  movement_id: string | null;
}

export interface MrpWorkOrderRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  branch_name?: string | null;
  cost_center_id: string | null;
  bom_id: string;
  bom_code?: string | null;
  finished_item_id: string;
  finished_item_sku?: string | null;
  finished_item_name_ar?: string | null;
  work_center_id: string | null;
  work_center_name_ar?: string | null;
  raw_warehouse_id: string;
  raw_warehouse_name_ar?: string | null;
  finished_warehouse_id: string;
  finished_warehouse_name_ar?: string | null;
  wip_gl_account_id: string;
  overhead_applied_gl_account_id: string | null;
  finished_goods_gl_account_id: string | null;
  wo_number: string;
  order_date: string;
  planned_qty: number;
  produced_qty: number;
  actual_material_cost: number;
  actual_labor_cost: number;
  actual_overhead_cost: number;
  total_production_cost: number;
  unit_production_cost: number;
  status: WorkOrderStatus;
  issue_journal_entry_id: string | null;
  completion_journal_entry_id: string | null;
  notes: string | null;
  issued_at: string | null;
  completed_at: string | null;
  created_at: string;
  materials: MrpWorkOrderMaterialRecord[];
}
