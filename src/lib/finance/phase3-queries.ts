import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BankStatementImportRecord,
  BankStatementLineRecord,
  CandidateBankJournalLine,
  CurrencyRecord,
  EtaConfigurationRecord,
  EtaSubmissionRecord,
  ExchangeRateRecord,
  FxRevaluationRunRecord,
  LegalEntityRecord,
  SalesInvoiceRecord,
  TaxRateRecord,
  VatTaxReportDocumentSample,
  VatTaxReportRow,
} from "@/types";

export async function getCurrenciesAndFxData(tenantId: string): Promise<{
  currencies: CurrencyRecord[];
  exchangeRates: ExchangeRateRecord[];
  revaluationRuns: FxRevaluationRunRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [currRes, ratesRes, runsRes] = await Promise.all([
    supabase
      .from("currencies")
      .select(
        "id, tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("is_base", { ascending: false })
      .order("code", { ascending: true }),
    supabase
      .from("exchange_rates")
      .select(
        "id, tenant_id, from_currency, to_currency, rate, effective_date, source, notes, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("effective_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("fx_revaluation_runs")
      .select(
        "id, tenant_id, branch_id, as_of_date, currency_code, closing_rate, monetary_gl_account_id, fx_gain_gl_account_id, fx_loss_gl_account_id, foreign_balance, book_base_balance, revalued_base_balance, net_fx_difference, journal_entry_id, notes, created_at, accounts!fk_fx_rev_monetary_gl(account_code, account_name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("as_of_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const currencies = ((currRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => ({
      ...(row as unknown as CurrencyRecord),
      decimal_places: Number(row.decimal_places ?? 2),
      is_base: Boolean(row.is_base),
      is_active: Boolean(row.is_active),
    })
  );

  const exchangeRates = (
    (ratesRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    ...(row as unknown as ExchangeRateRecord),
    rate: Number(row.rate ?? 1),
  }));

  const revaluationRuns = (
    (runsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const acc = row.accounts as
      | { account_code?: string; account_name_ar?: string }
      | Array<{ account_code?: string; account_name_ar?: string }>
      | null;
    const accOne = Array.isArray(acc) ? (acc[0] ?? null) : acc;
    return {
      ...(row as unknown as FxRevaluationRunRecord),
      closing_rate: Number(row.closing_rate ?? 1),
      foreign_balance: Number(row.foreign_balance ?? 0),
      book_base_balance: Number(row.book_base_balance ?? 0),
      revalued_base_balance: Number(row.revalued_base_balance ?? 0),
      net_fx_difference: Number(row.net_fx_difference ?? 0),
      monetary_account_label: accOne
        ? `${accOne.account_code ?? ""} - ${accOne.account_name_ar ?? ""}`
        : undefined,
    };
  });

  return { currencies, exchangeRates, revaluationRuns };
}

export async function getBankReconciliationWorkbenchData(
  tenantId: string,
  bankGlAccountIds: string[]
): Promise<{
  imports: BankStatementImportRecord[];
  lines: BankStatementLineRecord[];
  candidateJournalLines: CandidateBankJournalLine[];
}> {
  const supabase = await createSupabaseServerClient();

  const [importsRes, linesRes, jelRes] = await Promise.all([
    supabase
      .from("bank_statement_imports")
      .select(
        "id, tenant_id, treasury_account_id, filename, statement_from_date, statement_to_date, opening_balance, closing_balance, total_lines, matched_lines, status, created_at, treasury_accounts(name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("bank_statement_lines")
      .select(
        "id, import_id, treasury_account_id, line_number, transaction_date, value_date, description, reference, debit, credit, running_balance, match_status, matched_journal_line_id, matched_treasury_voucher_id, matched_at, exclusion_reason"
      )
      .eq("tenant_id", tenantId)
      .order("transaction_date", { ascending: false })
      .order("line_number", { ascending: true })
      .limit(200),
    bankGlAccountIds.length > 0
      ? supabase
          .from("journal_entry_lines")
          .select(
            "id, journal_entry_id, account_id, description, base_debit, base_credit, journal_entries!inner(entry_number, entry_date, status)"
          )
          .eq("tenant_id", tenantId)
          .in("account_id", bankGlAccountIds)
          .eq("journal_entries.status", "posted")
          .order("created_at", { ascending: false })
          .limit(120)
      : Promise.resolve({ data: [] }),
  ]);

  const imports = ((importsRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const ta = row.treasury_accounts as
        | { name_ar?: string }
        | Array<{ name_ar?: string }>
        | null;
      const taOne = Array.isArray(ta) ? (ta[0] ?? null) : ta;
      return {
        ...(row as unknown as BankStatementImportRecord),
        opening_balance:
          row.opening_balance !== null ? Number(row.opening_balance) : null,
        closing_balance:
          row.closing_balance !== null ? Number(row.closing_balance) : null,
        total_lines: Number(row.total_lines ?? 0),
        matched_lines: Number(row.matched_lines ?? 0),
        bank_account_name: taOne?.name_ar ?? undefined,
      };
    }
  );

  const lines = ((linesRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => ({
      ...(row as unknown as BankStatementLineRecord),
      line_number: Number(row.line_number ?? 0),
      debit: Number(row.debit ?? 0),
      credit: Number(row.credit ?? 0),
      running_balance:
        row.running_balance !== null ? Number(row.running_balance) : null,
    })
  );

  const candidateJournalLines: CandidateBankJournalLine[] = (
    (jelRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const je = row.journal_entries as
      | { entry_number?: string | null; entry_date?: string }
      | Array<{ entry_number?: string | null; entry_date?: string }>
      | null;
    const jeOne = Array.isArray(je) ? (je[0] ?? null) : je;
    return {
      id: String(row.id),
      journal_entry_id: String(row.journal_entry_id),
      entry_number: jeOne?.entry_number ?? null,
      entry_date: String(jeOne?.entry_date ?? ""),
      description: row.description ? String(row.description) : null,
      account_id: String(row.account_id),
      base_debit: Number(row.base_debit ?? 0),
      base_credit: Number(row.base_credit ?? 0),
    };
  });

  return { imports, lines, candidateJournalLines };
}

export async function getEtaAndTaxWorkbenchData(
  tenantId: string,
  params?: { fromDate?: string | null; toDate?: string | null; branchId?: string | null }
): Promise<{
  configs: EtaConfigurationRecord[];
  submissions: EtaSubmissionRecord[];
  taxRates: TaxRateRecord[];
  vatReportRows: VatTaxReportRow[];
  postedInvoices: SalesInvoiceRecord[];
  legalEntities: LegalEntityRecord[];
}> {
  const supabase = await createSupabaseServerClient();
  const branchParam =
    params?.branchId && params.branchId !== "all" ? params.branchId : null;

  const [cfgRes, subRes, taxRes, vatRes, invRes, leRes] = await Promise.all([
    supabase
      .from("eta_configurations")
      .select(
        "id, tenant_id, legal_entity_id, environment, is_enabled, tax_registration_number, commercial_register, activity_code, branch_code, issuer_name_ar, governorate, street, building_number, client_id_masked, has_client_secret, has_signing_cert, last_connection_status, last_tested_at, last_error_message, updated_at"
      )
      .eq("tenant_id", tenantId)
      .order("environment", { ascending: true }),
    supabase
      .from("eta_submissions")
      .select(
        "id, tenant_id, branch_id, sales_invoice_id, document_type, environment, idempotency_key, status, attempt_count, eta_submission_uid, eta_document_uuid, eta_long_id, payload_snapshot, validation_errors, response_summary, rejection_reason, submitted_at, last_checked_at, created_at, sales_invoices(invoice_number, grand_total, customers(name_ar))"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("tax_rates")
      .select(
        "id, tenant_id, code, name_ar, name_en, rate_percent, output_tax_gl_account_id, input_tax_gl_account_id, is_default, is_active, tax_type_code, tax_subtype_code, is_exempt, exemption_reason_code, exemption_reason_ar, effective_from, effective_to, applies_to, rounding_mode"
      )
      .eq("tenant_id", tenantId)
      .order("is_default", { ascending: false })
      .order("code", { ascending: true }),
    supabase.rpc("get_vat_tax_report", {
      p_tenant_id: tenantId,
      p_from_date: params?.fromDate || null,
      p_to_date: params?.toDate || null,
      p_branch_id: branchParam,
    }),
    supabase
      .from("sales_invoices")
      .select(
        "id, tenant_id, invoice_number, document_type, payment_mode, invoice_date, due_date, customer_id, branch_id, warehouse_id, receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, currency_code, exchange_rate, subtotal, discount_total, tax_total, grand_total, total_cogs, status, e_invoice_status, e_invoice_uuid, reference_number, notes, journal_entry_id, reversal_journal_entry_id, reversal_reason, posted_at, reversed_at, created_at, customers(code, name_ar)"
      )
      .eq("tenant_id", tenantId)
      .eq("status", "posted")
      .order("invoice_date", { ascending: false })
      .limit(60),
    supabase
      .from("legal_entities")
      .select(
        "id, tenant_id, code, legal_name_ar, legal_name_en, tax_registration_number, commercial_register, tax_activity_code, country_code, functional_currency, is_default, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("is_default", { ascending: false }),
  ]);

  const configs = (cfgRes.data ?? []) as EtaConfigurationRecord[];

  const submissions: EtaSubmissionRecord[] = (
    (subRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const siRaw = row.sales_invoices as
      | {
          invoice_number?: string | null;
          grand_total?: number;
          customers?: { name_ar?: string } | Array<{ name_ar?: string }> | null;
        }
      | Array<{
          invoice_number?: string | null;
          grand_total?: number;
          customers?: { name_ar?: string } | Array<{ name_ar?: string }> | null;
        }>
      | null;
    const si = Array.isArray(siRaw) ? (siRaw[0] ?? null) : siRaw;
    const cust = si?.customers
      ? Array.isArray(si.customers)
        ? (si.customers[0] ?? null)
        : si.customers
      : null;

    return {
      ...(row as unknown as EtaSubmissionRecord),
      attempt_count: Number(row.attempt_count ?? 0),
      invoice_number: si?.invoice_number ?? null,
      customer_name_ar: cust?.name_ar ?? null,
      grand_total: si?.grand_total !== undefined ? Number(si.grand_total) : undefined,
    };
  });

  const taxRates: TaxRateRecord[] = (
    (taxRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    ...(row as unknown as TaxRateRecord),
    rate_percent: Number(row.rate_percent ?? 0),
  }));

  const vatReportRows: VatTaxReportRow[] = (
    (vatRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    direction: row.direction as VatTaxReportRow["direction"],
    tax_rate: Number(row.tax_rate ?? 0),
    document_count: Number(row.document_count ?? 0),
    taxable_base: Number(row.taxable_base ?? 0),
    tax_amount: Number(row.tax_amount ?? 0),
    gross_total: Number(row.gross_total ?? 0),
    sample_documents: Array.isArray(row.sample_documents)
      ? (row.sample_documents as VatTaxReportDocumentSample[])
      : [],
  }));

  const postedInvoices: SalesInvoiceRecord[] = (
    (invRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const cust = row.customers as
      | { code?: string; name_ar?: string }
      | Array<{ code?: string; name_ar?: string }>
      | null;
    const custOne = Array.isArray(cust) ? (cust[0] ?? null) : cust;
    return {
      ...(row as unknown as SalesInvoiceRecord),
      customer_code: custOne?.code ?? "",
      customer_name_ar: custOne?.name_ar ?? "—",
      exchange_rate: Number(row.exchange_rate ?? 1),
      subtotal: Number(row.subtotal ?? 0),
      discount_total: Number(row.discount_total ?? 0),
      tax_total: Number(row.tax_total ?? 0),
      grand_total: Number(row.grand_total ?? 0),
      total_cogs: Number(row.total_cogs ?? 0),
    };
  });

  const legalEntities = (leRes.data ?? []) as LegalEntityRecord[];

  return {
    configs,
    submissions,
    taxRates,
    vatReportRows,
    postedInvoices,
    legalEntities,
  };
}

export async function getInvoiceEtaSubmissions(
  tenantId: string,
  invoiceId: string
): Promise<EtaSubmissionRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("eta_submissions")
    .select(
      "id, tenant_id, branch_id, sales_invoice_id, document_type, environment, idempotency_key, status, attempt_count, eta_submission_uid, eta_document_uuid, eta_long_id, payload_snapshot, validation_errors, response_summary, rejection_reason, submitted_at, last_checked_at, created_at"
    )
    .eq("tenant_id", tenantId)
    .eq("sales_invoice_id", invoiceId)
    .order("created_at", { ascending: false });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as EtaSubmissionRecord),
    attempt_count: Number(row.attempt_count ?? 0),
  }));
}
