import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BalanceSheetRow,
  BranchComparisonRow,
  CashFlowRow,
  ExecutiveDashboardKpis,
  IncomeStatementRow,
} from "@/types";

export async function getIncomeStatementReport(
  tenantId: string,
  fromDate?: string | null,
  toDate?: string | null,
  branchId?: string | null
): Promise<IncomeStatementRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_income_statement", {
    p_tenant_id: tenantId,
    p_from_date: fromDate || null,
    p_to_date: toDate || null,
    p_branch_id: branchId && branchId !== "all" ? branchId : null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    account_id: String(row.account_id),
    account_code: String(row.account_code),
    account_name_ar: String(row.account_name_ar),
    account_name_en: String(row.account_name_en),
    account_type_code: row.account_type_code as "revenue" | "expense",
    net_amount: Number(row.net_amount ?? 0),
  }));
}

export async function getBalanceSheetReport(
  tenantId: string,
  asOfDate?: string | null,
  branchId?: string | null
): Promise<BalanceSheetRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_balance_sheet", {
    p_tenant_id: tenantId,
    p_as_of_date: asOfDate || null,
    p_branch_id: branchId && branchId !== "all" ? branchId : null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    section_code: row.section_code as "asset" | "liability" | "equity",
    account_code: String(row.account_code),
    account_name_ar: String(row.account_name_ar),
    account_name_en: String(row.account_name_en),
    balance: Number(row.balance ?? 0),
  }));
}

export async function getCashFlowReport(
  tenantId: string,
  fromDate?: string | null,
  toDate?: string | null,
  branchId?: string | null
): Promise<CashFlowRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_cash_flow_summary", {
    p_tenant_id: tenantId,
    p_from_date: fromDate || null,
    p_to_date: toDate || null,
    p_branch_id: branchId && branchId !== "all" ? branchId : null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    activity_group: String(row.activity_group),
    activity_label_ar: String(row.activity_label_ar),
    cash_inflow: Number(row.cash_inflow ?? 0),
    cash_outflow: Number(row.cash_outflow ?? 0),
    net_cash_flow: Number(row.net_cash_flow ?? 0),
  }));
}

export async function getBranchComparisonReport(
  tenantId: string,
  fromDate?: string | null,
  toDate?: string | null
): Promise<BranchComparisonRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_branch_performance_comparison", {
    p_tenant_id: tenantId,
    p_from_date: fromDate || null,
    p_to_date: toDate || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    branch_id: String(row.branch_id),
    branch_code: String(row.branch_code),
    branch_name_ar: String(row.branch_name_ar),
    total_revenue: Number(row.total_revenue ?? 0),
    total_expenses: Number(row.total_expenses ?? 0),
    net_profit: Number(row.net_profit ?? 0),
    inventory_value: Number(row.inventory_value ?? 0),
    posted_entries_count: Number(row.posted_entries_count ?? 0),
  }));
}

export async function getExecutiveDashboardKpis(
  tenantId: string,
  branchId?: string | null
): Promise<ExecutiveDashboardKpis> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_executive_dashboard_kpis", {
    p_tenant_id: tenantId,
    p_from_date: null,
    p_to_date: null,
    p_branch_id: branchId && branchId !== "all" ? branchId : null,
  });

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;

  return {
    total_revenue: Number(row?.total_revenue ?? 0),
    total_expenses: Number(row?.total_expenses ?? 0),
    net_profit: Number(row?.net_profit ?? 0),
    cash_and_bank_balance: Number(row?.cash_and_bank_balance ?? 0),
    total_receivables: Number(row?.total_receivables ?? 0),
    total_payables: Number(row?.total_payables ?? 0),
    inventory_value: Number(row?.inventory_value ?? 0),
    low_stock_count: Number(row?.low_stock_count ?? 0),
    pending_drafts_count: Number(row?.pending_drafts_count ?? 0),
  };
}
