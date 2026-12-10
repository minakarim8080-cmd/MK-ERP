# MK ERP — Competitor Feature Gap Analysis

**Benchmark Targets:** Odoo Enterprise, Zoho One (Books / CRM / People / Inventory / Analytics / Campaigns / Desk / Projects), ERPNext / Frappe  
**MK ERP Baseline:** Verified repository + Supabase schema (`bdvsaplcgpoyijzkqjoj`) prior to Milestone 1 & 2 changes.

---

## 1. Benchmark Comparison Matrix

Legend: `Full` = Production-ready & DB-tested | `Partial` = Foundational / incomplete workflow | `Config Only` = Readiness fields without live API | `Missing` = Not yet built.

| Functional Domain | Odoo | Zoho | ERPNext | MK ERP (Current) | Business Value | Tech Complexity | Dependencies | Priority | Implementation Approach |
|---|---|---|---|---|---|---|---|---|---|
| **Multi-Tenant SaaS Platform & Quotas** | Multi-DB / Odoo.sh | Multi-org | Frappe Bench | **Partial** (51 RLS tables, plans, quotas; lacks module gating, automated billing, suspension lock) | Critical | Medium | `tenants`, `subscription_plans` | **P0** | Add `tenant_module_entitlements`, UI/middleware status lock, billing webhooks (when configured). |
| **Core Financial Accounting (COA, GL, TB, Journals, Fiscal Periods, Cost Centers)** | Full | Zoho Books | Full | **Full** (Double-entry RPCs, immutable GL, 10-level COA, template engine, period close/lock) | Critical | High | `accounts`, `journal_entries`, `fiscal_periods` | **P0** | Complete; maintain strict atomic RPC pattern for all future sub-modules. |
| **IFRS Financial Statements (IS, BS, CF, Branch Comparison)** | Full | Zoho Books | Full | **Full** (`get_income_statement`, `get_balance_sheet`, `get_cash_flow_summary`) | Critical | Medium | Core Accounting | **P0** | Enhance with comparative multi-period columns & custom report builder (P2). |
| **Budgeting & Variance Analysis** | Full | Zoho Books | Full | **Missing** | High | Medium | `accounts`, `cost_centers`, `branches` | **P2** | Add `budgets`, `budget_lines`, actual-vs-budget variance RPC using `journal_entry_lines`. |
| **Multi-Currency Revaluation & FX Gain/Loss** | Full | Zoho Books | Full | **Partial** (`exchange_rate`, `base_debit`/`base_credit` exist; lacks automated FX revaluation batch) | High | Medium | `journal_entries` | **P2** | Add `currencies`, `exchange_rates`, and period-end unrealized FX revaluation RPC. |
| **Fixed Assets & Depreciation** | Full | Zoho Books (Limited) | Full | **Missing** | High | High | `accounts`, `branches`, `cost_centers` | **P2** | Add `fixed_assets`, depreciation schedules (SL/DB), and atomic monthly depreciation JE posting. |
| **Treasury, Banking & Reconciliation** | Full | Zoho Books | Full | **Full** (Cashboxes, banks, vouchers, cash counts, manual bank recon) | High | Medium | Core Accounting | **P1** | Add CSV/OFX bank statement import & auto-matching rules. |
| **CRM (Leads, Contacts, Pipelines, Opportunities, Activities)** | Odoo CRM | Zoho CRM | ERPNext CRM | **Missing** -> **Milestone 2** | Critical | Medium | `customers`, `branches`, `memberships` | **P0** | Build `crm_pipelines`, `crm_stages`, `crm_leads`, `crm_opportunities`, `crm_activities` + atomic `convert_crm_lead`. |
| **Sales Cycle (Quotations, SO, Invoices, Returns, Price Lists)** | Full | Zoho Books/Inventory | Full | **Partial** (Invoices, returns/credit notes, price lists built; missing Quotes & Sales Orders) | Critical | Medium | `customers`, `items`, `crm_opportunities` | **P1** | Add `sales_quotations` and `sales_orders` converting cleanly into existing `sales_invoices`. |
| **Purchases & Procurement (PR, RFQ, PO, GRN, Invoices)** | Full | Zoho Inventory/Books | Full | **Partial** (Purchase invoices & supplier returns built; missing PR, RFQ comparison, PO, GRN) | High | Medium | `suppliers`, `items`, `warehouses` | **P1** | Add `purchase_requests`, `purchase_orders`, `goods_receipts` before invoice matching (3-way match). |
| **Inventory & Warehouses (WAC, FIFO, Transfers, Lots, Stocktake)** | Full | Zoho Inventory | Full | **Partial** (Perpetual WAC, transfers, adjustments, movement ledger built; missing FIFO costing, lots/serials/expiry, physical count sessions) | Critical | High | `items`, `warehouses`, `branches` | **P1** | Add `stocktake_sessions` + optional FIFO valuation layers while keeping WAC default for wholesale apparel (Michael Roxi). |
| **Point of Sale (POS)** | Full | Zoho POS (Limited) | Full | **Full** (Terminals, shifts, variance, split payments, GL/inventory integration) | High | Medium | Inventory, Treasury, Accounting | **P1** | Add offline queue resilience & barcode hardware print templates. |
| **HRMS & Payroll** | Odoo HR | Zoho People | Full | **Partial** (Departments, employees, ad-hoc adjustments only) | High | High | `branches`, `departments`, Accounting | **P1** | Add `attendance_logs`, `leave_types`/`leave_requests`, `salary_structures`, and tenant-configurable `payroll_runs` -> GL RPC. |
| **Marketing Hub (Campaigns, Email, Social, Attribution)** | Odoo Marketing | Zoho Campaigns/Social | ERPNext (Basic) | **Missing** | Medium | High | CRM, Notification/Connector layer | **P2** | Build tenant campaigns, segments, email queue, and gated external social/email adapters (never simulate API success). |
| **Projects & Timesheets** | Odoo Project | Zoho Projects | Full | **Missing** | Medium | Medium | `employees`, `customers`, Accounting | **P2** | Add `projects`, `project_tasks` (Kanban), `timesheets`, and project profitability via `cost_centers`. |
| **Manufacturing (BOM, Work Orders, MRP, QC)** | Full | Missing | Full | **Missing** | Medium | Very High | Inventory, Accounting | **P3** | Implement as strictly optional module (`manufacturing` entitlement) for production tenants only. |
| **Customer Support & Service Desk** | Helpdesk | Zoho Desk | Support | **Missing** | Medium | Medium | `customers`, Notifications | **P2** | Add `support_tickets`, SLA timers, KB articles, and email/WhatsApp webhook ingestion readiness. |
| **Workflow & Automation Engine** | Automated Actions | Zoho Flow / Deluge | Workflows | **Partial** (Unified approvals inbox exists; no configurable triggers/conditions/actions builder) | High | High | Notifications, Approvals, Permissions | **P1** | Build `workflow_rules`, `workflow_runs`, threshold rules (e.g., high-value invoice approval, low-stock alert). |
| **AI Intelligence Center & Document OCR** | Odoo AI (Basic) | Zia | Frappe AI | **Missing** -> **Milestone 2** | **Differentiator (High)** | High | All live SQL RPCs + Audit + Doc staging | **P0** | Tenant-aware Live SQL Analyst (`ai_interactions`), Risk Signals, Human-in-the-Loop `ai_document_extractions` + optional server-side LLM. |
| **Documents & Cloud Storage** | Documents | WorkDrive | File Manager | **Missing** (0 Supabase Storage buckets) | High | Medium | Supabase Storage RLS | **P1** | Provision private `tenant-documents` bucket with strict `tenant_id/` path RLS + `documents` metadata table. |
| **Custom Report Builder & Scheduled BI** | Spreadsheet/BI | Zoho Analytics | Report Builder | **Partial** (Fixed IFRS + AR/AP/Inventory/POS reports; no drag-and-drop widget builder) | High | High | All module queries | **P2** | Add saved report views, custom executive dashboard layouts, and scheduled email PDF/CSV exports. |
| **User / Role Self-Management & Auth Lifecycle** | Full | Full | Full | **Missing** (`/settings/users` & `/settings/roles` are read-only) | Critical | Medium | `memberships`, `roles`, Supabase Admin Invite | **P1** | Add server-verified user invite/role-assignment actions + custom role permission matrix editor. |
| **Egyptian Localization (VAT, ETA E-Invoicing, RTL)** | Localization pack | Tax module | Localization | **Partial** (`EGP`, configurable `tax_rates`, TRN/CR, ETA & gateway readiness fields; no live ETA OAuth/signing or payment webhooks) | Critical | High | `sales_invoices`, `tenants.settings` | **P1** | Keep configurable tax rates; build ETA v1.0 JSON payload generator + test-mode connector behind feature flag. |

---

## 2. Strategic Positioning Summary

- **Where MK ERP Already Excels:** Atomic PostgreSQL double-entry integrity, 100% `FORCE ROW LEVEL SECURITY` multi-tenant isolation, Perpetual WAC inventory + COGS accounting integration, unified multi-document approvals, and clean Arabic/English multi-branch ledger modeling.
- **Where MK ERP Can Surpass Legacy Suites:** Real-time **AI Financial & Business Analyst** backed directly by deterministic SQL RPCs + human-approved Document OCR + natural-language automation rules, paired with a high-density bilingual RTL/LTR SaaS experience.
