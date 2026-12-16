# MK ERP — Financial Reporting & Reconciliation Invariants (`docs/reporting.md`)

All statutory financial statements in MK ERP derive strictly from **posted** (`status = 'posted'`) or **reversed-pair** entries so draft documents never distort balances.

## 1. Core Financial Reports

- **Trial Balance (`get_trial_balance`):** Aggregates posted `journal_entry_lines.base_debit` and `base_credit` per account. Every posted journal satisfies $\sum \text{base\_debit} = \sum \text{base\_credit}$ to 4 decimal places (`numeric(18,4)`).
- **Income Statement (`get_income_statement`, IAS 1):** Covers `revenue` (credit-normal positive net revenue) and `expense` (debit-normal positive net expense) within `[start_date, end_date]`.
- **Balance Sheet (`get_balance_sheet`, IAS 1):** Cumulative balances as of `as_of_date` across `asset`, `liability`, and `equity`, dynamically injecting current-period/unclosed net profit row `3999-NET` so:
  $$\text{Assets} = \text{Liabilities} + \text{Equity}$$
- **Cash Flow (`get_cash_flow_statement`, IAS 7):** Reconciles net cash movement across cash/bank GL accounts mapped in `treasury_accounts`.
- **AR / AP Aging:** Derived from `party_ledger_entries` (and payment settlements), matching the receivable/payable GL control accounts when all customer/supplier transactions run through commercial & treasury engines.

## 2. Year-End Closing

Closing a fiscal year creates a closing journal entry transferring `revenue` and `expense` accounts to Retained Earnings and locks periods (`status = 'closed' | 'locked'`), blocking backdated postings without an explicit audit-logged period reopen.
