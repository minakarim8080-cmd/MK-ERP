export interface CurrencyRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  symbol: string;
  decimal_places: number;
  is_base: boolean;
  is_active: boolean;
  created_at: string;
}

export interface ExchangeRateRecord {
  id: string;
  tenant_id: string;
  from_currency: string;
  to_currency: string;
  rate: number;
  effective_date: string;
  source: "manual" | "cbe" | "ecb" | "api";
  notes: string | null;
  created_at: string;
}

export interface FxRevaluationRunRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  as_of_date: string;
  currency_code: string;
  closing_rate: number;
  monetary_gl_account_id: string;
  fx_gain_gl_account_id: string;
  fx_loss_gl_account_id: string;
  foreign_balance: number;
  book_base_balance: number;
  revalued_base_balance: number;
  net_fx_difference: number;
  journal_entry_id: string | null;
  notes: string | null;
  created_at: string;
  monetary_account_label?: string;
}

export interface PeriodCloseChecklistResult {
  out_period_id: string;
  period_name_ar: string;
  period_status: string;
  draft_journals_count: number;
  draft_sales_count: number;
  draft_purchases_count: number;
  draft_vouchers_count: number;
  unreconciled_bank_lines_count: number;
  trial_balance_debit: number;
  trial_balance_credit: number;
  is_balanced: boolean;
  is_ready_to_close: boolean;
}

export interface BankStatementImportRecord {
  id: string;
  tenant_id: string;
  treasury_account_id: string;
  filename: string;
  statement_from_date: string | null;
  statement_to_date: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_lines: number;
  matched_lines: number;
  status: "imported" | "in_progress" | "reconciled";
  created_at: string;
  bank_account_name?: string;
}

export interface BankStatementLineRecord {
  id: string;
  import_id: string;
  treasury_account_id: string;
  line_number: number;
  transaction_date: string;
  value_date: string | null;
  description: string;
  reference: string | null;
  debit: number;
  credit: number;
  running_balance: number | null;
  match_status: "unmatched" | "matched" | "excluded";
  matched_journal_line_id: string | null;
  matched_treasury_voucher_id: string | null;
  matched_at: string | null;
  exclusion_reason: string | null;
}

export interface CandidateBankJournalLine {
  id: string;
  journal_entry_id: string;
  entry_number: string | null;
  entry_date: string;
  description: string | null;
  account_id: string;
  base_debit: number;
  base_credit: number;
}

export type EtaEnvironment = "preprod" | "production";

export interface EtaConfigurationRecord {
  id: string;
  tenant_id: string;
  legal_entity_id: string | null;
  environment: EtaEnvironment;
  is_enabled: boolean;
  tax_registration_number: string;
  commercial_register: string | null;
  activity_code: string;
  branch_code: string;
  issuer_name_ar: string;
  governorate: string;
  street: string;
  building_number: string;
  client_id_masked: string | null;
  has_client_secret: boolean;
  has_signing_cert: boolean;
  last_connection_status:
    | "not_configured"
    | "needs_setup"
    | "connected"
    | "failed";
  last_tested_at: string | null;
  last_error_message: string | null;
  updated_at: string;
}

export interface EtaValidationErrorItem {
  field: string;
  message_ar: string;
}

export interface EtaValidationResult {
  is_valid: boolean;
  errors: EtaValidationErrorItem[];
  document_preview: Record<string, unknown>;
}

export interface EtaSubmissionRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  sales_invoice_id: string;
  document_type: "I" | "C" | "D";
  environment: EtaEnvironment;
  idempotency_key: string;
  status:
    | "draft"
    | "ready"
    | "submitted"
    | "accepted"
    | "rejected"
    | "retry_pending"
    | "cancelled";
  attempt_count: number;
  eta_submission_uid: string | null;
  eta_document_uuid: string | null;
  eta_long_id: string | null;
  payload_snapshot: Record<string, unknown>;
  validation_errors: EtaValidationErrorItem[];
  response_summary: Record<string, unknown>;
  rejection_reason: string | null;
  submitted_at: string | null;
  last_checked_at: string | null;
  created_at: string;
  invoice_number?: string | null;
  customer_name_ar?: string | null;
  grand_total?: number;
}

export interface VatTaxReportDocumentSample {
  id: string;
  kind: "sales" | "purchases";
  invoice_number: string;
  invoice_date: string;
  document_type: string;
  tax_total: number;
  grand_total: number;
}

export interface VatTaxReportRow {
  direction: "output_sales" | "input_purchases";
  tax_rate: number;
  document_count: number;
  taxable_base: number;
  tax_amount: number;
  gross_total: number;
  sample_documents: VatTaxReportDocumentSample[];
}
