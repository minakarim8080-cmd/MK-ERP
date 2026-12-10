# MK ERP — Database Architecture Reference

**Database Engine:** PostgreSQL 15+ on Supabase (`bdvsaplcgpoyijzkqjoj`)  
**Security Standard:** 100% `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on all `public` tables  
**Precision Standard:** All monetary amounts use `NUMERIC(18, 4)` (or `NUMERIC(18, 6)` for unit costs/exchange rates); zero `FLOAT`/`DOUBLE PRECISION`.

---

## 1. Core Architectural Conventions

1. **UUID Primary Keys:** All tables use `id uuid primary key default gen_random_uuid()`.
2. **Tenant Scoping:** Every tenant-owned table includes `tenant_id uuid not null references public.tenants(id)`.
3. **Cross-Tenant FK Protection:** Sensitive child links enforce composite uniqueness `(tenant_id, id)` or trigger validation (`guard_*`) ensuring parent/account/branch/warehouse references always share the same `tenant_id`.
4. **Immutable Posted Ledgers:** Triggers (`guard_journal_entry_lifecycle`, `guard_journal_entry_lines_immutability`, `guard_commercial_invoice_lifecycle`, `guard_treasury_voucher_lifecycle`, `guard_expense_voucher_lifecycle`, `guard_inventory_movements_immutability`, `guard_party_ledger_immutability`) forbid client edits/deletes to posted documents unless executing inside a `SECURITY DEFINER` RPC setting a transaction-local internal guard.
5. **Security Definer Hardening:** Every `SECURITY DEFINER` RPC specifies `SET search_path = public`, checks caller `auth.uid()` and `has_tenant_permission(...)` / `is_platform_admin()`, and revokes `EXECUTE` from `public` and `anon`.

---

## 2. Domain-Grouped Schema Inventory

### A. Platform SaaS & Multi-Tenancy (9 Tables + Milestone 1 Extensions)
- `subscription_plans` — Commercial plans (`starter`, `business`, `enterprise`), user/branch quotas, trial days, feature metadata.
- `tenants` — Customer organizations (`michael-roxi`, `mk-erp-demo`, future self-registered orgs), currency (`EGP`), locale, settings JSONB.
- `subscription_events` — Audit history of trials, plan changes, quota updates, suspensions.
- `platform_admins` — Dedicated platform operator roster separated from customer roles.
- `branches` — Dynamic company branches (`is_headquarters`, `is_active`, code, address).
- `profiles` — User identity synced from `auth.users`.
- `roles` & `permissions` & `role_permissions` — Tenant-scoped RBAC (70 base permissions + 7 Enterprise permissions added in Milestone 2).
- `memberships` & `membership_branches` — Active/suspended memberships and branch assignment scope (`all` vs `assigned`).
- `audit_logs` — Append-only tenant & platform audit records.
- **`tenant_module_entitlements` (Migration 0025):** Per-tenant module toggles & JSON config (`crm`, `ai_center`, `manufacturing`, etc.).
- **`notifications` (Migration 0025):** Tenant- and user-scoped operational alerts & read-state tracking.

### B. Double-Entry Accounting & COA (8 Tables)
- `account_types` & `account_categories` — IFRS root classifications.
- `accounts` — Hierarchical Chart of Accounts (levels 1–10, string `account_code` unique per tenant, `is_postable`, `allow_manual_entries`, `financial_statement`, `main_tab`, `sub_tab`, `is_reconcilable`, `is_system_account`, `needs_review`, `review_note`, `source_reference`).
- `coa_templates` & `coa_template_accounts` — Platform-level COA templates (`mk_standard_ar_eg` seeded with 103 curated accounts) copied per tenant.
- `cost_centers` — Separate analytical dimension from `branches`.
- `fiscal_years` & `fiscal_periods` — Non-overlapping monthly periods (`open`, `closed`, `locked`) with controlled reopening audit trail.
- `journal_entries`, `journal_entry_lines`, `journal_entry_sequences` — Balanced atomic double-entry engine (`base_debit = base_credit`).

### C. Treasury & Banking (4 Tables)
- `treasury_accounts` — Cashboxes & Bank accounts mapped to GL control accounts.
- `treasury_vouchers` — Receipts, payments, inter-treasury transfers, deposits, withdrawals linked to `journal_entries`.
- `treasury_cash_counts` — Physical drawer counts & variance tracking.
- `bank_reconciliations` — Statement date/balance reconciliation snapshots.

### D. Customers, Suppliers & Subledgers (4 Tables)
- `price_lists` — Wholesale/retail pricing tiers.
- `customers` — Receivables control account link, credit limit, payment terms, TRN/CR.
- `suppliers` — Payables control account link, TRN/CR, terms.
- `party_ledger_entries` — Immutable AR/AP subledger powering statements & FIFO aging (`get_party_aging`).

### E. Inventory & Perpetual Costing (5 Tables)
- `item_categories` & `units_of_measure` — Taxonomy and UoMs.
- `items` — SKU, barcode, default prices/tax, `valuation_method` (WAC supported), GL account links.
- `warehouses` — Branch-linked physical/virtual storage locations.
- `inventory_balances` & `inventory_movements` — Real-time weighted average cost (`qty_on_hand`, `avg_cost`, `stock_value`) and immutable movement ledger.

### F. Commercial Sales, Purchases & POS (9 Tables)
- `tax_rates` — Configurable VAT/tax rates (never hardcoded).
- `sales_invoices` & `sales_invoice_lines` — Sales/return invoices, COGS capture, ETA readiness metadata, linked JE.
- `purchase_invoices` & `purchase_invoice_lines` — Supplier invoices/returns, WAC receipt impact, linked JE.
- `pos_terminals`, `pos_shifts`, `pos_orders`, `pos_order_lines` — POS register shifts, variance detection, fast checkout.

### G. Expenses & Foundational HR (5 Tables)
- `expense_categories` & `expense_vouchers` — Approval & GL posting workflow.
- `departments`, `employees`, `employee_adjustments` — Org units, staff directory, advances/bonuses/deductions.

### H. CRM & AI Intelligence Center (Milestone 2 — Migration 0026: 7 Tables)
- `crm_pipelines` & `crm_stages` — Configurable per-tenant pipeline stages with win probabilities (`0..100`).
- `crm_leads` — Lead capture, source, scoring, status (`new` -> `qualified` -> `converted`), customer/opportunity link.
- `crm_opportunities` — Deal pipeline tracking (`expected_revenue`, `probability`, `expected_close_date`, win/loss tracking).
- `crm_activities` — Calls, meetings, tasks, follow-ups linked to leads, opportunities, or customers.
- `ai_interactions` — Immutable audit log of AI queries, executed SQL tools, snapshot metrics, token/provider usage.
- `ai_document_extractions` — Human-in-the-loop staging for parsed invoices/receipts + suggested balanced journal preview.

---

## 3. Planned Enterprise Schema Roadmap (Milestones 3–8)
- **Milestones 3–4 (Operations):** `sales_quotations`, `sales_orders`, `purchase_requests`, `purchase_orders`, `goods_receipts`, `stocktake_sessions`, `fixed_assets`, `asset_depreciation_schedules`, `budgets`, `budget_lines`.
- **Milestones 5–6 (HRMS, Payroll & Marketing):** `attendance_logs`, `leave_types`, `leave_requests`, `salary_structures`, `payroll_runs`, `payslips`, `marketing_campaigns`, `marketing_segments`, `email_templates`, `social_posts`.
- **Milestones 7–8 (Projects, Support, Optional Manufacturing, Automation & Storage):** `projects`, `project_tasks`, `timesheets`, `support_tickets`, `sla_policies`, `bills_of_materials`, `production_orders`, `workflow_rules`, `workflow_runs`, `documents` + Supabase Storage bucket `tenant-documents`.
