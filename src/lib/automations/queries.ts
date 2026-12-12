import "server-only";

import { getItemsCatalog, getWarehouses } from "@/lib/inventory/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  CustomerRecord,
  ItemRecord,
  RecurringExecutionLogRecord,
  RecurringTemplateRecord,
  WarehouseRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export async function getAutomationsWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  templates: RecurringTemplateRecord[];
  executionLogs: RecurringExecutionLogRecord[];
  accounts: AccountRecord[];
  customers: CustomerRecord[];
  items: ItemRecord[];
  warehouses: WarehouseRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let tplQuery = supabase
    .from("recurring_templates")
    .select(
      "id, tenant_id, branch_id, template_kind, code, name_ar, name_en, frequency, interval_count, start_date, next_run_date, end_date, auto_post, payload, status, runs_count, last_run_at, notes, created_at, branches(name, name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("next_run_date", { ascending: true })
    .order("code", { ascending: true });

  if (branchId !== "all") {
    tplQuery = tplQuery.eq("branch_id", branchId);
  }

  const [
    tplRes,
    logRes,
    accountsRes,
    custRes,
    items,
    warehouses,
    branchesRes,
    ccRes,
  ] = await Promise.all([
    tplQuery,
    supabase
      .from("recurring_execution_logs")
      .select(
        "id, tenant_id, template_id, scheduled_date, executed_at, generated_document_type, generated_document_id, status, error_message, recurring_templates(code, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("executed_at", { ascending: false })
      .limit(100),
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
      .from("customers")
      .select(
        "id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, credit_limit, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("name_ar", { ascending: true }),
    getItemsCatalog(tenantId),
    getWarehouses(tenantId, branchId),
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

  const templates: RecurringTemplateRecord[] = (
    (tplRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const br = unwrap(
      row.branches as
        | { name?: string; name_ar?: string }
        | { name?: string; name_ar?: string }[]
        | null
    );
    return {
      ...(row as unknown as RecurringTemplateRecord),
      branch_name: br?.name_ar || br?.name || "—",
      interval_count: Number(row.interval_count ?? 1),
      runs_count: Number(row.runs_count ?? 0),
      payload: (row.payload as Record<string, unknown>) ?? {},
    };
  });

  const executionLogs: RecurringExecutionLogRecord[] = (
    (logRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const tpl = unwrap(
      row.recurring_templates as
        | { code?: string; name_ar?: string }
        | { code?: string; name_ar?: string }[]
        | null
    );
    return {
      ...(row as unknown as RecurringExecutionLogRecord),
      template_code: tpl?.code ?? null,
      template_name_ar: tpl?.name_ar ?? "—",
    };
  });

  return {
    templates,
    executionLogs,
    accounts: (accountsRes.data ?? []) as AccountRecord[],
    customers: ((custRes.data ?? []) as Array<Record<string, unknown>>).map(
      (c) => ({
        ...(c as unknown as CustomerRecord),
        credit_limit: Number(c.credit_limit ?? 0),
        payment_terms_days: Number(c.payment_terms_days ?? 30),
      })
    ),
    items,
    warehouses,
    branches: (branchesRes.data ?? []) as BranchRecord[],
    costCenters: (ccRes.data ?? []) as CostCenterRecord[],
  };
}
