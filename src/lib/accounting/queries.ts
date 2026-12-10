import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountActivitySummary,
  AccountCategoryRecord,
  AccountRecord,
  AccountTypeRecord,
  AuditLogRecord,
  CoaTemplateRecord,
  CostCenterAnalysisRow,
  CostCenterRecord,
  FiscalPeriodRecord,
  FiscalYearRecord,
  GeneralLedgerRow,
  JournalEntryLineRecord,
  JournalEntryRecord,
  TrialBalanceRow,
} from "@/types";

function unwrap<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export async function getAccountingOverview(tenantId: string) {
  const supabase = await createSupabaseServerClient();

  const [
    accountsRes,
    costCentersRes,
    openPeriodsRes,
    draftJournalsRes,
    postedJournalsRes,
    recentJournalsRes,
  ] = await Promise.all([
    supabase
      .from("accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("is_active", true),
    supabase
      .from("cost_centers")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("is_active", true),
    supabase
      .from("fiscal_periods")
      .select("id, name_ar, start_date, end_date, status")
      .eq("tenant_id", tenantId)
      .eq("status", "open")
      .order("start_date", { ascending: true }),
    supabase
      .from("journal_entries")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("status", "draft"),
    supabase
      .from("journal_entries")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .in("status", ["posted", "reversed"]),
    supabase
      .from("journal_entries")
      .select(
        "id, tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number, source_module, status, total_debit, total_credit, created_by, approved_by, approved_at, posted_by, posted_at, reversal_of_entry_id, reversed_by_entry_id, reversal_reason, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  return {
    activeAccountsCount: accountsRes.count ?? 0,
    activeCostCentersCount: costCentersRes.count ?? 0,
    openPeriods: (openPeriodsRes.data ?? []) as Array<
      Pick<FiscalPeriodRecord, "id" | "name_ar" | "start_date" | "end_date" | "status">
    >,
    draftJournalsCount: draftJournalsRes.count ?? 0,
    postedJournalsCount: postedJournalsRes.count ?? 0,
    recentJournals: ((recentJournalsRes.data ?? []) as Array<Record<string, unknown>>).map(
      (row) => ({
        ...(row as unknown as JournalEntryRecord),
        total_debit: Number(row.total_debit ?? 0),
        total_credit: Number(row.total_credit ?? 0),
      })
    ),
  };
}

export async function getChartOfAccountsData(tenantId: string) {
  const supabase = await createSupabaseServerClient();

  const [typesRes, categoriesRes, accountsRes, templatesRes, templateCountsRes, auditRes] =
    await Promise.all([
      supabase
        .from("account_types")
        .select("code, name_en, name_ar, normal_balance, display_order")
        .order("display_order", { ascending: true }),
      supabase
        .from("account_categories")
        .select("id, tenant_id, account_type_code, code, name_ar, name_en")
        .eq("tenant_id", tenantId)
        .order("code", { ascending: true }),
      supabase
        .from("accounts")
        .select(
          "id, tenant_id, account_type_code, category_id, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries, is_reconcilable, is_system_account, is_active, needs_review, review_note, main_tab, sub_tab, source_reference, notes, created_at, updated_at"
        )
        .eq("tenant_id", tenantId)
        .order("account_code", { ascending: true }),
      supabase
        .from("coa_templates")
        .select(
          "id, code, name_ar, name_en, description_ar, country_code, standard_code, is_default, is_active"
        )
        .eq("is_active", true)
        .order("is_default", { ascending: false }),
      supabase.from("coa_template_accounts").select("template_id"),
      supabase
        .from("audit_logs")
        .select(
          "id, tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata, created_at"
        )
        .eq("tenant_id", tenantId)
        .eq("entity_type", "account")
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

  const countMap = new Map<string, number>();
  for (const row of (templateCountsRes.data ?? []) as Array<{ template_id: string }>) {
    countMap.set(row.template_id, (countMap.get(row.template_id) ?? 0) + 1);
  }

  const templates: CoaTemplateRecord[] = (
    (templatesRes.data ?? []) as CoaTemplateRecord[]
  ).map((t) => ({
    ...t,
    accounts_count: countMap.get(t.id) ?? 0,
  }));

  return {
    accountTypes: (typesRes.data ?? []) as AccountTypeRecord[],
    categories: (categoriesRes.data ?? []) as AccountCategoryRecord[],
    accounts: (accountsRes.data ?? []) as AccountRecord[],
    templates,
    auditLogs: (auditRes.data ?? []) as AuditLogRecord[],
  };
}

export async function getAccountActivitySummary(
  tenantId: string,
  accountId: string
): Promise<AccountActivitySummary | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_coa_account_summary", {
    p_tenant_id: tenantId,
    p_account_id: accountId,
  });

  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!row) return null;

  return {
    posted_lines_count: Number(row.posted_lines_count ?? 0),
    draft_lines_count: Number(row.draft_lines_count ?? 0),
    total_debit: Number(row.total_debit ?? 0),
    total_credit: Number(row.total_credit ?? 0),
    net_balance: Number(row.net_balance ?? 0),
    children_count: Number(row.children_count ?? 0),
    last_entry_date: row.last_entry_date ? String(row.last_entry_date) : null,
  };
}

export async function getCostCenters(tenantId: string): Promise<CostCenterRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("cost_centers")
    .select(
      "id, tenant_id, parent_cost_center_id, code, name_ar, name_en, description, is_active"
    )
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  return (data ?? []) as CostCenterRecord[];
}

export async function getFiscalYearsAndPeriods(tenantId: string) {
  const supabase = await createSupabaseServerClient();
  const [yearsRes, periodsRes] = await Promise.all([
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
      .order("start_date", { ascending: true }),
  ]);

  return {
    fiscalYears: (yearsRes.data ?? []) as FiscalYearRecord[],
    fiscalPeriods: (periodsRes.data ?? []) as FiscalPeriodRecord[],
  };
}

export async function getJournalEntries(
  tenantId: string,
  filters?: {
    status?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
  }
): Promise<JournalEntryRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("journal_entries")
    .select(
      "id, tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number, source_module, status, total_debit, total_credit, created_by, approved_by, approved_at, posted_by, posted_at, reversal_of_entry_id, reversed_by_entry_id, reversal_reason, created_at"
    )
    .eq("tenant_id", tenantId)
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);

  if (filters?.status && ["draft", "posted", "reversed"].includes(filters.status)) {
    query = query.eq("status", filters.status);
  }
  if (filters?.fromDate) {
    query = query.gte("entry_date", filters.fromDate);
  }
  if (filters?.toDate) {
    query = query.lte("entry_date", filters.toDate);
  }

  const { data } = await query;
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as JournalEntryRecord),
    total_debit: Number(row.total_debit ?? 0),
    total_credit: Number(row.total_credit ?? 0),
  }));

  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (r.entry_number ?? "").toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.reference_number ?? "").toLowerCase().includes(q)
    );
  }

  return rows;
}

export async function getJournalEntryDetail(
  tenantId: string,
  journalId: string
): Promise<{
  entry: JournalEntryRecord | null;
  lines: JournalEntryLineRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [entryRes, linesRes] = await Promise.all([
    supabase
      .from("journal_entries")
      .select(
        "id, tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number, source_module, status, total_debit, total_credit, created_by, approved_by, approved_at, posted_by, posted_at, reversal_of_entry_id, reversed_by_entry_id, reversal_reason, created_at"
      )
      .eq("tenant_id", tenantId)
      .eq("id", journalId)
      .maybeSingle(),
    supabase
      .from("journal_entry_lines")
      .select(
        `
        id,
        tenant_id,
        journal_entry_id,
        line_number,
        account_id,
        branch_id,
        cost_center_id,
        description,
        currency_code,
        exchange_rate,
        debit,
        credit,
        base_debit,
        base_credit,
        accounts ( account_code, account_name_ar, account_name_en ),
        branches ( code, name, name_ar ),
        cost_centers ( code, name_ar, name_en )
      `
      )
      .eq("tenant_id", tenantId)
      .eq("journal_entry_id", journalId)
      .order("line_number", { ascending: true }),
  ]);

  if (!entryRes.data) {
    return { entry: null, lines: [] };
  }

  const rawEntry = entryRes.data as Record<string, unknown>;
  const entry: JournalEntryRecord = {
    ...(rawEntry as unknown as JournalEntryRecord),
    total_debit: Number(rawEntry.total_debit ?? 0),
    total_credit: Number(rawEntry.total_credit ?? 0),
  };

  const lines: JournalEntryLineRecord[] = (
    (linesRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    journal_entry_id: String(row.journal_entry_id),
    line_number: Number(row.line_number),
    account_id: String(row.account_id),
    branch_id: row.branch_id ? String(row.branch_id) : null,
    cost_center_id: row.cost_center_id ? String(row.cost_center_id) : null,
    description: row.description ? String(row.description) : null,
    currency_code: String(row.currency_code ?? "EGP"),
    exchange_rate: Number(row.exchange_rate ?? 1),
    debit: Number(row.debit ?? 0),
    credit: Number(row.credit ?? 0),
    base_debit: Number(row.base_debit ?? 0),
    base_credit: Number(row.base_credit ?? 0),
    account: unwrap(
      row.accounts as
        | { account_code: string; account_name_ar: string; account_name_en: string }
        | Array<{ account_code: string; account_name_ar: string; account_name_en: string }>
        | null
    ),
    branch: unwrap(
      row.branches as
        | { code: string; name: string; name_ar: string | null }
        | Array<{ code: string; name: string; name_ar: string | null }>
        | null
    ),
    cost_center: unwrap(
      row.cost_centers as
        | { code: string; name_ar: string; name_en: string }
        | Array<{ code: string; name_ar: string; name_en: string }>
        | null
    ),
  }));

  return { entry, lines };
}

export async function getTrialBalanceReport(
  tenantId: string,
  params?: {
    fromDate?: string | null;
    toDate?: string | null;
    branchId?: string | null;
    costCenterId?: string | null;
  }
): Promise<TrialBalanceRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_trial_balance", {
    p_tenant_id: tenantId,
    p_from_date: params?.fromDate || null,
    p_to_date: params?.toDate || null,
    p_branch_id: params?.branchId || null,
    p_cost_center_id: params?.costCenterId || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    account_id: String(row.account_id),
    account_code: String(row.account_code),
    account_name_ar: String(row.account_name_ar),
    account_name_en: String(row.account_name_en),
    account_type_code: row.account_type_code as TrialBalanceRow["account_type_code"],
    normal_balance: row.normal_balance as TrialBalanceRow["normal_balance"],
    total_debit: Number(row.total_debit ?? 0),
    total_credit: Number(row.total_credit ?? 0),
    ending_debit: Number(row.ending_debit ?? 0),
    ending_credit: Number(row.ending_credit ?? 0),
  }));
}

export async function getGeneralLedgerReport(
  tenantId: string,
  params?: {
    accountId?: string | null;
    fromDate?: string | null;
    toDate?: string | null;
    branchId?: string | null;
    costCenterId?: string | null;
  }
): Promise<GeneralLedgerRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_general_ledger", {
    p_tenant_id: tenantId,
    p_account_id: params?.accountId || null,
    p_from_date: params?.fromDate || null,
    p_to_date: params?.toDate || null,
    p_branch_id: params?.branchId || null,
    p_cost_center_id: params?.costCenterId || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    line_id: String(row.line_id),
    journal_entry_id: String(row.journal_entry_id),
    entry_number: row.entry_number ? String(row.entry_number) : null,
    entry_date: String(row.entry_date),
    entry_status: row.entry_status as GeneralLedgerRow["entry_status"],
    reference_number: row.reference_number ? String(row.reference_number) : null,
    account_id: String(row.account_id),
    account_code: String(row.account_code),
    account_name_ar: String(row.account_name_ar),
    branch_name: row.branch_name ? String(row.branch_name) : null,
    cost_center_name: row.cost_center_name ? String(row.cost_center_name) : null,
    line_description: String(row.line_description ?? ""),
    base_debit: Number(row.base_debit ?? 0),
    base_credit: Number(row.base_credit ?? 0),
    running_balance: Number(row.running_balance ?? 0),
  }));
}

export async function getCostCenterAnalysisReport(
  tenantId: string,
  params?: {
    fromDate?: string | null;
    toDate?: string | null;
    branchId?: string | null;
  }
): Promise<CostCenterAnalysisRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_cost_center_analysis", {
    p_tenant_id: tenantId,
    p_from_date: params?.fromDate || null,
    p_to_date: params?.toDate || null,
    p_branch_id: params?.branchId || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    cost_center_id: String(row.cost_center_id),
    code: String(row.code),
    name_ar: String(row.name_ar),
    name_en: String(row.name_en),
    lines_count: Number(row.lines_count ?? 0),
    total_debit: Number(row.total_debit ?? 0),
    total_credit: Number(row.total_credit ?? 0),
    net_movement: Number(row.net_movement ?? 0),
  }));
}
