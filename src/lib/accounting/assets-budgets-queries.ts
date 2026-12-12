import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  BranchRecord,
  BudgetVarianceRow,
  CostCenterRecord,
  FinancialBudgetLineRecord,
  FinancialBudgetRecord,
  FiscalPeriodRecord,
  FiscalYearRecord,
  FixedAssetCategoryRecord,
  FixedAssetDepreciationEntryRecord,
  FixedAssetRecord,
} from "@/types";

function unwrap<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export async function getFixedAssetsWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  categories: FixedAssetCategoryRecord[];
  assets: FixedAssetRecord[];
  depreciationHistory: FixedAssetDepreciationEntryRecord[];
  openPeriods: FiscalPeriodRecord[];
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let assetsQuery = supabase
    .from("fixed_assets")
    .select(
      "id, tenant_id, category_id, branch_id, cost_center_id, asset_code, name_ar, name_en, serial_number, location_details, acquisition_date, in_service_date, purchase_cost, salvage_value, opening_accum_depreciation, depreciation_method, useful_life_months, declining_rate_pct, posted_depreciation_total, net_book_value, asset_gl_account_id, accum_depr_gl_account_id, depr_expense_gl_account_id, disposal_gain_loss_gl_account_id, acquisition_journal_entry_id, disposal_journal_entry_id, disposed_at, disposal_proceeds, disposal_gain_loss, status, notes, created_at, fixed_asset_categories(name_ar), branches(name_ar, name), cost_centers(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("asset_code", { ascending: true });

  if (branchId !== "all") {
    assetsQuery = assetsQuery.eq("branch_id", branchId);
  }

  const [
    catRes,
    assetsRes,
    deprRes,
    periodsRes,
    accountsRes,
    branchesRes,
    ccRes,
  ] = await Promise.all([
    supabase
      .from("fixed_asset_categories")
      .select(
        "id, tenant_id, code, name_ar, name_en, depreciation_method, useful_life_months, declining_rate_pct, asset_gl_account_id, accum_depr_gl_account_id, depr_expense_gl_account_id, disposal_gain_loss_gl_account_id, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    assetsQuery,
    supabase
      .from("fixed_asset_depreciation_entries")
      .select(
        "id, tenant_id, asset_id, fiscal_period_id, period_end_date, depreciation_amount, accumulated_after, nbv_after, journal_entry_id, created_at, fixed_assets(asset_code, name_ar), fiscal_periods(name_ar), journal_entries(entry_number)"
      )
      .eq("tenant_id", tenantId)
      .order("period_end_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("fiscal_periods")
      .select(
        "id, tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status, closed_at, reopened_at, reopen_reason"
      )
      .eq("tenant_id", tenantId)
      .eq("status", "open")
      .order("start_date", { ascending: true }),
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

  const categories = (
    (catRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    ...(row as unknown as FixedAssetCategoryRecord),
    useful_life_months: Number(row.useful_life_months ?? 60),
    declining_rate_pct: Number(row.declining_rate_pct ?? 25),
  }));

  const assets = (
    (assetsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const cat = unwrap(
      row.fixed_asset_categories as
        | { name_ar?: string }
        | { name_ar?: string }[]
        | null
    );
    const br = unwrap(
      row.branches as
        | { name_ar?: string; name?: string }
        | { name_ar?: string; name?: string }[]
        | null
    );
    const cc = unwrap(
      row.cost_centers as { name_ar?: string } | { name_ar?: string }[] | null
    );
    return {
      ...(row as unknown as FixedAssetRecord),
      purchase_cost: Number(row.purchase_cost ?? 0),
      salvage_value: Number(row.salvage_value ?? 0),
      opening_accum_depreciation: Number(row.opening_accum_depreciation ?? 0),
      useful_life_months: Number(row.useful_life_months ?? 60),
      declining_rate_pct: Number(row.declining_rate_pct ?? 25),
      posted_depreciation_total: Number(row.posted_depreciation_total ?? 0),
      net_book_value: Number(row.net_book_value ?? 0),
      disposal_proceeds:
        row.disposal_proceeds != null ? Number(row.disposal_proceeds) : null,
      disposal_gain_loss:
        row.disposal_gain_loss != null ? Number(row.disposal_gain_loss) : null,
      category_name_ar: cat?.name_ar ?? null,
      branch_name_ar: br?.name_ar ?? br?.name ?? null,
      cost_center_name_ar: cc?.name_ar ?? null,
    };
  });

  const depreciationHistory = (
    (deprRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const ast = unwrap(
      row.fixed_assets as
        | { asset_code?: string; name_ar?: string }
        | { asset_code?: string; name_ar?: string }[]
        | null
    );
    const fp = unwrap(
      row.fiscal_periods as
        | { name_ar?: string }
        | { name_ar?: string }[]
        | null
    );
    const je = unwrap(
      row.journal_entries as
        | { entry_number?: string | null }
        | { entry_number?: string | null }[]
        | null
    );
    return {
      ...(row as unknown as FixedAssetDepreciationEntryRecord),
      depreciation_amount: Number(row.depreciation_amount ?? 0),
      accumulated_after: Number(row.accumulated_after ?? 0),
      nbv_after: Number(row.nbv_after ?? 0),
      asset_code: ast?.asset_code ?? "—",
      asset_name_ar: ast?.name_ar ?? "—",
      period_name_ar: fp?.name_ar ?? "—",
      journal_entry_number: je?.entry_number ?? null,
    };
  });

  return {
    categories,
    assets,
    depreciationHistory,
    openPeriods: (periodsRes.data ?? []) as FiscalPeriodRecord[],
    accounts: (accountsRes.data ?? []) as AccountRecord[],
    branches: (branchesRes.data ?? []) as BranchRecord[],
    costCenters: (ccRes.data ?? []) as CostCenterRecord[],
  };
}

export async function getBudgetsWorkbenchData(
  tenantId: string,
  selectedBudgetId?: string | null,
  selectedPeriodId?: string | null
): Promise<{
  budgets: FinancialBudgetRecord[];
  activeBudgetId: string | null;
  budgetLines: FinancialBudgetLineRecord[];
  varianceRows: BudgetVarianceRow[];
  fiscalYears: FiscalYearRecord[];
  fiscalPeriods: FiscalPeriodRecord[];
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [budgetsRes, fyRes, periodsRes, accountsRes, branchesRes, ccRes] =
    await Promise.all([
      supabase
        .from("financial_budgets")
        .select(
          "id, tenant_id, fiscal_year_id, branch_id, cost_center_id, code, name_ar, name_en, status, alert_threshold_pct, notes, approved_at, created_at, fiscal_years(name_ar), branches(name_ar, name), cost_centers(name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false }),
      supabase
        .from("fiscal_years")
        .select("id, tenant_id, code, name_ar, start_date, end_date, status, closed_at")
        .eq("tenant_id", tenantId)
        .order("start_date", { ascending: false }),
      supabase
        .from("fiscal_periods")
        .select(
          "id, tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status, closed_at, reopened_at, reopen_reason"
        )
        .eq("tenant_id", tenantId)
        .order("period_number", { ascending: true }),
      supabase
        .from("accounts")
        .select(
          "id, tenant_id, account_type_code, category_id, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries, is_reconcilable, is_system_account, is_active, needs_review, review_note, main_tab, sub_tab, source_reference, notes"
        )
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .eq("is_postable", true)
        .in("account_type_code", ["revenue", "expense"])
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

  const budgets = (
    (budgetsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const fy = unwrap(
      row.fiscal_years as { name_ar?: string } | { name_ar?: string }[] | null
    );
    const br = unwrap(
      row.branches as
        | { name_ar?: string; name?: string }
        | { name_ar?: string; name?: string }[]
        | null
    );
    const cc = unwrap(
      row.cost_centers as { name_ar?: string } | { name_ar?: string }[] | null
    );
    return {
      ...(row as unknown as FinancialBudgetRecord),
      alert_threshold_pct: Number(row.alert_threshold_pct ?? 90),
      fiscal_year_name: fy?.name_ar ?? null,
      branch_name_ar: br?.name_ar ?? br?.name ?? null,
      cost_center_name_ar: cc?.name_ar ?? null,
    };
  });

  const activeBudgetId =
    budgets.find((b) => b.id === selectedBudgetId)?.id ??
    budgets[0]?.id ??
    null;

  let budgetLines: FinancialBudgetLineRecord[] = [];
  let varianceRows: BudgetVarianceRow[] = [];

  if (activeBudgetId) {
    const [linesRes, varianceRes] = await Promise.all([
      supabase
        .from("financial_budget_lines")
        .select(
          "id, tenant_id, budget_id, account_id, fiscal_period_id, target_amount, notes"
        )
        .eq("budget_id", activeBudgetId)
        .eq("tenant_id", tenantId),
      supabase.rpc("get_budget_variance_report", {
        p_budget_id: activeBudgetId,
        p_fiscal_period_id: selectedPeriodId || null,
      }),
    ]);

    budgetLines = (
      (linesRes.data ?? []) as Array<Record<string, unknown>>
    ).map((r) => ({
      ...(r as unknown as FinancialBudgetLineRecord),
      target_amount: Number(r.target_amount ?? 0),
    }));

    varianceRows = (
      (varianceRes.data ?? []) as Array<Record<string, unknown>>
    ).map((r) => ({
      account_id: String(r.account_id),
      account_code: String(r.account_code),
      account_name_ar: String(r.account_name_ar),
      account_type_code: String(r.account_type_code),
      budgeted_amount: Number(r.budgeted_amount ?? 0),
      actual_amount: Number(r.actual_amount ?? 0),
      variance_amount: Number(r.variance_amount ?? 0),
      utilization_pct: Number(r.utilization_pct ?? 0),
      health_status: String(
        r.health_status
      ) as BudgetVarianceRow["health_status"],
    }));
  }

  return {
    budgets,
    activeBudgetId,
    budgetLines,
    varianceRows,
    fiscalYears: (fyRes.data ?? []) as FiscalYearRecord[],
    fiscalPeriods: (periodsRes.data ?? []) as FiscalPeriodRecord[],
    accounts: (accountsRes.data ?? []) as AccountRecord[],
    branches: (branchesRes.data ?? []) as BranchRecord[],
    costCenters: (ccRes.data ?? []) as CostCenterRecord[],
  };
}
