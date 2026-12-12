export type AccountTypeCode =
  | "asset"
  | "liability"
  | "equity"
  | "revenue"
  | "expense";

export type NormalBalance = "debit" | "credit";

export type FinancialStatementType = "balance_sheet" | "income_statement";

export type FiscalStatus = "open" | "closed" | "locked";

export type JournalStatus = "draft" | "posted" | "reversed";

export type JournalSourceModule =
  | "manual"
  | "opening_balance"
  | "reversal"
  | "system"
  | "treasury"
  | "sales"
  | "purchases"
  | "inventory"
  | "pos"
  | "expenses"
  | "payroll"
  | "fx_revaluation"
  | "bank_reconciliation"
  | "fixed_assets"
  | "manufacturing"
  | "year_end_closing";

export interface AccountTypeRecord {
  code: AccountTypeCode;
  name_en: string;
  name_ar: string;
  normal_balance: NormalBalance;
  display_order: number;
}

export interface AccountCategoryRecord {
  id: string;
  tenant_id: string;
  account_type_code: AccountTypeCode;
  code: string;
  name_ar: string;
  name_en: string;
}

export interface AccountRecord {
  id: string;
  tenant_id: string;
  account_type_code: AccountTypeCode;
  category_id: string | null;
  parent_account_id: string | null;
  account_code: string;
  account_name_ar: string;
  account_name_en: string;
  normal_balance: NormalBalance;
  financial_statement: FinancialStatementType;
  account_level: number;
  is_postable: boolean;
  allow_manual_entries: boolean;
  is_reconcilable: boolean;
  is_system_account: boolean;
  is_active: boolean;
  needs_review: boolean;
  review_note: string | null;
  main_tab: string | null;
  sub_tab: string | null;
  source_reference: string | null;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CoaTemplateRecord {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  description_ar: string | null;
  country_code: string;
  standard_code: string;
  is_default: boolean;
  is_active: boolean;
  accounts_count?: number;
}

export interface AccountActivitySummary {
  posted_lines_count: number;
  draft_lines_count: number;
  total_debit: number;
  total_credit: number;
  net_balance: number;
  children_count: number;
  last_entry_date: string | null;
}

export interface RawCoaImportRow {
  row_id: string;
  account_code: string;
  account_name_ar: string;
  account_name_en?: string;
  raw_nature: string;
  raw_statement: string;
  raw_level: string;
  raw_type: string;
  sub_tab: string;
  main_tab: string;
  parent_code: string | null;
  source_page: number;
  source_row: number;
}

export interface ValidatedCoaRow {
  row_id: string;
  source_page: number;
  source_row: number;
  account_code: string;
  parent_code: string | null;
  account_name_ar: string;
  account_name_en: string;
  account_type_code: AccountTypeCode;
  normal_balance: NormalBalance;
  financial_statement: FinancialStatementType;
  account_level: number;
  is_postable: boolean;
  allow_manual_entries: boolean;
  is_reconcilable: boolean;
  main_tab: string | null;
  sub_tab: string | null;
  source_reference: string;
  severity: "valid" | "warning" | "error";
  is_duplicate: boolean;
  is_uncertain: boolean;
  already_exists: boolean;
  excluded: boolean;
  issues: string[];
}

export interface CoaValidationReport {
  totalExtracted: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
  duplicateCodeCount: number;
  uncertainCount: number;
  alreadyExistsCount: number;
  missingSections: string[];
  rows: ValidatedCoaRow[];
}

export interface CostCenterRecord {
  id: string;
  tenant_id: string;
  parent_cost_center_id: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  description: string | null;
  is_active: boolean;
}

export interface FiscalYearRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  start_date: string;
  end_date: string;
  status: FiscalStatus;
  closed_at: string | null;
  closing_journal_entry_id?: string | null;
  retained_earnings_account_id?: string | null;
}

export interface FiscalPeriodRecord {
  id: string;
  tenant_id: string;
  fiscal_year_id: string;
  period_number: number;
  name_ar: string;
  start_date: string;
  end_date: string;
  status: FiscalStatus;
  closed_at: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
}

export interface JournalEntryRecord {
  id: string;
  tenant_id: string;
  fiscal_period_id: string | null;
  entry_number: string | null;
  entry_date: string;
  description: string;
  reference_number: string | null;
  source_module: JournalSourceModule;
  status: JournalStatus;
  total_debit: number;
  total_credit: number;
  created_by: string;
  approved_by: string | null;
  approved_at: string | null;
  posted_by: string | null;
  posted_at: string | null;
  reversal_of_entry_id: string | null;
  reversed_by_entry_id: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface JournalEntryLineRecord {
  id: string;
  tenant_id: string;
  journal_entry_id: string;
  line_number: number;
  account_id: string;
  branch_id: string | null;
  cost_center_id: string | null;
  description: string | null;
  currency_code: string;
  exchange_rate: number;
  debit: number;
  credit: number;
  base_debit: number;
  base_credit: number;
  account?: Pick<
    AccountRecord,
    "account_code" | "account_name_ar" | "account_name_en"
  > | null;
  branch?: { code: string; name: string; name_ar: string | null } | null;
  cost_center?: Pick<CostCenterRecord, "code" | "name_ar" | "name_en"> | null;
}

export interface TrialBalanceRow {
  account_id: string;
  account_code: string;
  account_name_ar: string;
  account_name_en: string;
  account_type_code: AccountTypeCode;
  normal_balance: NormalBalance;
  total_debit: number;
  total_credit: number;
  ending_debit: number;
  ending_credit: number;
}

export interface GeneralLedgerRow {
  line_id: string;
  journal_entry_id: string;
  entry_number: string | null;
  entry_date: string;
  entry_status: JournalStatus;
  reference_number: string | null;
  account_id: string;
  account_code: string;
  account_name_ar: string;
  branch_name: string | null;
  cost_center_name: string | null;
  line_description: string;
  base_debit: number;
  base_credit: number;
  running_balance: number;
}

export interface CostCenterAnalysisRow {
  cost_center_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  lines_count: number;
  total_debit: number;
  total_credit: number;
  net_movement: number;
}
