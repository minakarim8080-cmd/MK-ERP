export type TreasuryAccountKind = "cashbox" | "bank";

export type TreasuryVoucherType =
  | "receipt"
  | "payment"
  | "internal_transfer"
  | "cash_deposit"
  | "bank_withdrawal";

export type TreasuryVoucherStatus = "draft" | "posted" | "reversed";

export interface TreasuryAccountRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  gl_account_id: string;
  account_kind: TreasuryAccountKind;
  code: string;
  name_ar: string;
  name_en: string;
  bank_name: string | null;
  account_number: string | null;
  iban: string | null;
  currency_code: string;
  is_active: boolean;
  gl_account?: { account_code: string; account_name_ar: string } | null;
  branch?: { code: string; name: string; name_ar: string | null } | null;
}

export interface TreasuryVoucherRecord {
  id: string;
  tenant_id: string;
  voucher_number: string | null;
  voucher_type: TreasuryVoucherType;
  voucher_date: string;
  treasury_account_id: string;
  destination_treasury_account_id: string | null;
  counterparty_gl_account_id: string | null;
  branch_id: string | null;
  cost_center_id: string | null;
  party_name: string | null;
  reference_number: string | null;
  description: string;
  currency_code: string;
  exchange_rate: number;
  amount: number;
  base_amount: number;
  status: TreasuryVoucherStatus;
  journal_entry_id: string | null;
  reversal_journal_entry_id: string | null;
  approved_at: string | null;
  posted_at: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
  created_at: string;
  source_account?: { code: string; name_ar: string; account_kind: TreasuryAccountKind } | null;
  destination_account?: { code: string; name_ar: string; account_kind: TreasuryAccountKind } | null;
  counterparty_account?: { account_code: string; account_name_ar: string } | null;
}

export interface DailyCashPositionRow {
  treasury_account_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  account_kind: TreasuryAccountKind;
  bank_name: string | null;
  branch_name: string | null;
  gl_account_code: string;
  currency_code: string;
  total_inflow: number;
  total_outflow: number;
  current_balance: number;
  is_active: boolean;
}

export interface TreasuryCashCountRecord {
  id: string;
  treasury_account_id: string;
  count_date: string;
  expected_balance: number;
  counted_balance: number;
  variance: number;
  notes: string | null;
  created_at: string;
  account_name_ar?: string;
}

export interface BankReconciliationRecord {
  id: string;
  treasury_account_id: string;
  statement_date: string;
  statement_balance: number;
  book_balance: number;
  difference: number;
  status: "open" | "reconciled";
  notes: string | null;
  created_at: string;
  account_name_ar?: string;
}

export const VOUCHER_TYPE_LABELS: Record<
  TreasuryVoucherType,
  { ar: string; en: string }
> = {
  receipt: { ar: "سند قبض", en: "Receipt Voucher" },
  payment: { ar: "سند صرف", en: "Payment Voucher" },
  internal_transfer: { ar: "تحويل داخلي", en: "Internal Transfer" },
  cash_deposit: { ar: "إيداع بنكي", en: "Cash Deposit" },
  bank_withdrawal: { ar: "سحب بنكي", en: "Bank Withdrawal" },
};
