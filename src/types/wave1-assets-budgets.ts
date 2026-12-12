export type DepreciationMethod = "straight_line" | "declining_balance";

export type FixedAssetStatus =
  | "draft"
  | "active"
  | "fully_depreciated"
  | "disposed";

export interface FixedAssetCategoryRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  depreciation_method: DepreciationMethod;
  useful_life_months: number;
  declining_rate_pct: number;
  asset_gl_account_id: string;
  accum_depr_gl_account_id: string;
  depr_expense_gl_account_id: string;
  disposal_gain_loss_gl_account_id: string | null;
  is_active: boolean;
  created_at: string;
}

export interface FixedAssetRecord {
  id: string;
  tenant_id: string;
  category_id: string;
  branch_id: string;
  cost_center_id: string | null;
  asset_code: string;
  name_ar: string;
  name_en: string;
  serial_number: string | null;
  location_details: string | null;
  acquisition_date: string;
  in_service_date: string;
  purchase_cost: number;
  salvage_value: number;
  opening_accum_depreciation: number;
  depreciation_method: DepreciationMethod;
  useful_life_months: number;
  declining_rate_pct: number;
  posted_depreciation_total: number;
  net_book_value: number;
  asset_gl_account_id: string;
  accum_depr_gl_account_id: string;
  depr_expense_gl_account_id: string;
  disposal_gain_loss_gl_account_id: string | null;
  acquisition_journal_entry_id: string | null;
  disposal_journal_entry_id: string | null;
  disposed_at: string | null;
  disposal_proceeds: number | null;
  disposal_gain_loss: number | null;
  status: FixedAssetStatus;
  notes: string | null;
  created_at: string;
  category_name_ar?: string | null;
  branch_name_ar?: string | null;
  cost_center_name_ar?: string | null;
}

export interface FixedAssetDepreciationEntryRecord {
  id: string;
  tenant_id: string;
  asset_id: string;
  fiscal_period_id: string;
  period_end_date: string;
  depreciation_amount: number;
  accumulated_after: number;
  nbv_after: number;
  journal_entry_id: string;
  created_at: string;
  asset_code?: string;
  asset_name_ar?: string;
  period_name_ar?: string;
  journal_entry_number?: string | null;
}

export interface FinancialBudgetRecord {
  id: string;
  tenant_id: string;
  fiscal_year_id: string;
  branch_id: string | null;
  cost_center_id: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  status: "draft" | "active" | "archived";
  alert_threshold_pct: number;
  notes: string | null;
  approved_at: string | null;
  created_at: string;
  fiscal_year_name?: string | null;
  branch_name_ar?: string | null;
  cost_center_name_ar?: string | null;
}

export interface FinancialBudgetLineRecord {
  id: string;
  tenant_id: string;
  budget_id: string;
  account_id: string;
  fiscal_period_id: string | null;
  target_amount: number;
  notes: string | null;
}

export interface BudgetVarianceRow {
  account_id: string;
  account_code: string;
  account_name_ar: string;
  account_type_code: string;
  budgeted_amount: number;
  actual_amount: number;
  variance_amount: number;
  utilization_pct: number;
  health_status:
    | "achieved"
    | "on_track"
    | "under_target"
    | "warning"
    | "over_budget";
}
