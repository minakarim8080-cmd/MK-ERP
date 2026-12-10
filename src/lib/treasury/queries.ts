import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BankReconciliationRecord,
  DailyCashPositionRow,
  TreasuryAccountRecord,
  TreasuryCashCountRecord,
  TreasuryVoucherRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export async function getTreasuryAccounts(
  tenantId: string
): Promise<TreasuryAccountRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("treasury_accounts")
    .select(
      `
      id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en,
      bank_name, account_number, iban, currency_code, is_active,
      accounts ( account_code, account_name_ar ),
      branches ( code, name, name_ar )
    `
    )
    .eq("tenant_id", tenantId)
    .order("account_kind", { ascending: true })
    .order("code", { ascending: true });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    branch_id: row.branch_id ? String(row.branch_id) : null,
    gl_account_id: String(row.gl_account_id),
    account_kind: row.account_kind as TreasuryAccountRecord["account_kind"],
    code: String(row.code),
    name_ar: String(row.name_ar),
    name_en: String(row.name_en),
    bank_name: row.bank_name ? String(row.bank_name) : null,
    account_number: row.account_number ? String(row.account_number) : null,
    iban: row.iban ? String(row.iban) : null,
    currency_code: String(row.currency_code ?? "EGP"),
    is_active: Boolean(row.is_active),
    gl_account: unwrap(
      row.accounts as
        | { account_code: string; account_name_ar: string }
        | Array<{ account_code: string; account_name_ar: string }>
        | null
    ),
    branch: unwrap(
      row.branches as
        | { code: string; name: string; name_ar: string | null }
        | Array<{ code: string; name: string; name_ar: string | null }>
        | null
    ),
  }));
}

export async function getDailyCashPosition(
  tenantId: string,
  params?: { asOfDate?: string | null; branchId?: string | null }
): Promise<DailyCashPositionRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_daily_cash_position", {
    p_tenant_id: tenantId,
    p_as_of_date: params?.asOfDate || null,
    p_branch_id: params?.branchId || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    treasury_account_id: String(row.treasury_account_id),
    code: String(row.code),
    name_ar: String(row.name_ar),
    name_en: String(row.name_en),
    account_kind: row.account_kind as DailyCashPositionRow["account_kind"],
    bank_name: row.bank_name ? String(row.bank_name) : null,
    branch_name: row.branch_name ? String(row.branch_name) : null,
    gl_account_code: String(row.gl_account_code),
    currency_code: String(row.currency_code ?? "EGP"),
    total_inflow: Number(row.total_inflow ?? 0),
    total_outflow: Number(row.total_outflow ?? 0),
    current_balance: Number(row.current_balance ?? 0),
    is_active: Boolean(row.is_active),
  }));
}

export async function getTreasuryVouchers(
  tenantId: string
): Promise<TreasuryVoucherRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("treasury_vouchers")
    .select(
      `
      id, tenant_id, voucher_number, voucher_type, voucher_date,
      treasury_account_id, destination_treasury_account_id, counterparty_gl_account_id,
      branch_id, cost_center_id, party_name, reference_number, description,
      currency_code, exchange_rate, amount, base_amount, status,
      journal_entry_id, reversal_journal_entry_id,
      approved_at, posted_at, reversed_at, reversal_reason, created_at
    `
    )
    .eq("tenant_id", tenantId)
    .order("voucher_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(150);

  const [accounts, glAccountsRes] = await Promise.all([
    getTreasuryAccounts(tenantId),
    supabase
      .from("accounts")
      .select("id, account_code, account_name_ar")
      .eq("tenant_id", tenantId),
  ]);

  const taById = new Map(accounts.map((a) => [a.id, a]));
  const glById = new Map(
    ((glAccountsRes.data ?? []) as Array<{ id: string; account_code: string; account_name_ar: string }>).map(
      (a) => [a.id, a]
    )
  );

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const srcId = String(row.treasury_account_id);
    const dstId = row.destination_treasury_account_id
      ? String(row.destination_treasury_account_id)
      : null;
    const cpId = row.counterparty_gl_account_id
      ? String(row.counterparty_gl_account_id)
      : null;

    const src = taById.get(srcId);
    const dst = dstId ? taById.get(dstId) : undefined;
    const cp = cpId ? glById.get(cpId) : undefined;

    return {
      ...(row as unknown as TreasuryVoucherRecord),
      exchange_rate: Number(row.exchange_rate ?? 1),
      amount: Number(row.amount ?? 0),
      base_amount: Number(row.base_amount ?? 0),
      source_account: src
        ? { code: src.code, name_ar: src.name_ar, account_kind: src.account_kind }
        : null,
      destination_account: dst
        ? { code: dst.code, name_ar: dst.name_ar, account_kind: dst.account_kind }
        : null,
      counterparty_account: cp
        ? { account_code: cp.account_code, account_name_ar: cp.account_name_ar }
        : null,
    };
  });
}

export async function getTreasuryVoucherById(
  tenantId: string,
  voucherId: string
): Promise<TreasuryVoucherRecord | null> {
  const all = await getTreasuryVouchers(tenantId);
  return all.find((v) => v.id === voucherId) ?? null;
}

export async function getReconciliationHistory(tenantId: string): Promise<{
  cashCounts: TreasuryCashCountRecord[];
  bankReconciliations: BankReconciliationRecord[];
}> {
  const supabase = await createSupabaseServerClient();
  const [accounts, countsRes, reconRes] = await Promise.all([
    getTreasuryAccounts(tenantId),
    supabase
      .from("treasury_cash_counts")
      .select(
        "id, treasury_account_id, count_date, expected_balance, counted_balance, variance, notes, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("count_date", { ascending: false })
      .limit(50),
    supabase
      .from("bank_reconciliations")
      .select(
        "id, treasury_account_id, statement_date, statement_balance, book_balance, difference, status, notes, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("statement_date", { ascending: false })
      .limit(50),
  ]);

  const nameById = new Map(accounts.map((a) => [a.id, a.name_ar]));

  return {
    cashCounts: ((countsRes.data ?? []) as Array<Record<string, unknown>>).map(
      (r) => ({
        id: String(r.id),
        treasury_account_id: String(r.treasury_account_id),
        count_date: String(r.count_date),
        expected_balance: Number(r.expected_balance ?? 0),
        counted_balance: Number(r.counted_balance ?? 0),
        variance: Number(r.variance ?? 0),
        notes: r.notes ? String(r.notes) : null,
        created_at: String(r.created_at),
        account_name_ar: nameById.get(String(r.treasury_account_id)),
      })
    ),
    bankReconciliations: (
      (reconRes.data ?? []) as Array<Record<string, unknown>>
    ).map((r) => ({
      id: String(r.id),
      treasury_account_id: String(r.treasury_account_id),
      statement_date: String(r.statement_date),
      statement_balance: Number(r.statement_balance ?? 0),
      book_balance: Number(r.book_balance ?? 0),
      difference: Number(r.difference ?? 0),
      status: r.status as BankReconciliationRecord["status"],
      notes: r.notes ? String(r.notes) : null,
      created_at: String(r.created_at),
      account_name_ar: nameById.get(String(r.treasury_account_id)),
    })),
  };
}
