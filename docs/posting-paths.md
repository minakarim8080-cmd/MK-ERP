# MK ERP — Posting Paths & Accounting Lifecycle (`docs/posting-paths.md`)

All financial and inventory postings in MK ERP execute inside PostgreSQL `SECURITY DEFINER` RPCs so that General Ledger entries, subledgers (AR/AP, inventory, treasury), document numbering, and audit logs commit or roll back as a single atomic unit.

## 1. Unified Entrypoint

`public.post_document(p_document_type text, p_document_id uuid, p_idempotency_key text default null) returns jsonb`
(added in Migration `072`) dispatches idempotently to the module engine and records diagnostics in `public.posting_attempts`:

| `document_type` | Underlying Engine RPC | Subledgers Updated |
| --- | --- | --- |
| `sales_invoice` | `post_sales_invoice(uuid)` | GL (`AR / Revenue / VAT / COGS / Inventory`), `stock_movements` (sale issue), `party_ledger_entries` (when credit) |
| `purchase_invoice` | `post_purchase_invoice(uuid)` | GL (`Inventory / VAT / AP`), `stock_movements` (purchase receipt), `party_ledger_entries` (when credit) |
| `journal_entry` | `post_journal_entry(uuid)` | GL (`journal_entries` + `journal_entry_lines`) |
| `treasury_voucher` | `post_treasury_voucher(uuid)` | GL, treasury balance, `party_ledger_entries` (when customer/supplier linked) |
| `expense_voucher` | `post_expense_voucher(uuid)` | GL (`Expense / Treasury`) |

Calling `post_document()` on an already-`posted` document returns `{ already_posted: true, ... }` cleanly without duplicating journal or stock movements.

## 2. Atomic Create-and-Post RPCs (Zero Orphan Drafts)

To guarantee that clicking **"حفظ وترحيل"** on a new invoice never leaves behind an unposted draft if stock, period, or GL checks fail:
- `public.create_and_post_sales_invoice(p_header jsonb, p_lines jsonb)`
- `public.create_and_post_purchase_invoice(p_header jsonb, p_lines jsonb)`

Both run header insert, line insert, and `post_*_invoice()` inside a single database transaction.

## 3. Preflight Validation & Invariants

- **Fiscal Period Gate:** Posting requires an `open` row in `public.fiscal_periods` covering the document date.
- **GL Immutability:** Posted and reversed `journal_entries`, `sales_invoices`, and `purchase_invoices` are protected by lifecycle triggers. Corrections must use `reverse_sales_invoice`, `reverse_purchase_invoice`, `reverse_journal_entry`, `reverse_treasury_voucher`, `reverse_expense_voucher`, or `reverse_stock_adjustment_doc`.
- **Preflight UI RPC:** `public.preflight_invoice_posting(...)` returns structured blockers (`MISSING_PARTY`, `CLOSED_FISCAL_PERIOD`, `WAREHOUSE_REQUIRED`, `INSUFFICIENT_STOCK`) before submit.
