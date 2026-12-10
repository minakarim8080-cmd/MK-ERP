# MK ERP — Complete Project Audit & Implementation Inventory

**Audit Date:** 2026-12-11  
**Target Production URL:** `https://mk-erp-two.vercel.app` (Vercel Project: `mk-erp`, `prj_jxDmdvLtjXQ9DtiRc8crKaoqFrd2`)  
**Deployed Production Commit (`main`):** `7e9df892801baee3329bcfbb219a238abd82776c`  
**Local Repository Baseline Inspected:** `d:\Desktop\MK-ERP-git` (including COA migration `202612100024` applied on Supabase, prior to Enterprise Milestones 1 & 2)  
**Supabase Project:** `bdvsaplcgpoyijzkqjoj` (PostgreSQL with Row Level Security)

---

## 1. Executive Summary

MK ERP has progressed substantially beyond a prototype shell into a **working multi-tenant SaaS accounting, treasury, commercial, inventory, POS, and financial reporting core** built on Next.js 15 App Router, React 19, TypeScript (strict mode), Tailwind CSS, and Supabase PostgreSQL.

- **Verified UI Scope:** All **48 App Router pages** present in the repository connect to live Supabase queries and PostgreSQL RPCs (**0 mock-data screens**, **0 unused placeholder routes**).
- **Verified Database Scope:** **51 tables** in `public` (all **51/51** with `RLS enabled` and `FORCE ROW LEVEL SECURITY`), **71 PostgreSQL functions** (all with `SET search_path`), **70 granular RBAC permissions**, **3 subscription plans**, **2 existing tenant records** (`michael-roxi` with 0 accounts and `mk-erp-demo` with 11 accounts), and **7 transactional SQL integration test suites** (`BEGIN ... ROLLBACK`) plus the newly executed COA suite (`coa_module_test.sql`).
- **Key Gaps Identified Against Enterprise Benchmark (Odoo / Zoho One / ERPNext):**
  - Core accounting, treasury, AR/AP subledgers, perpetual WAC inventory, sales/purchase invoices, POS, expenses, and IFRS reports are operational, **whereas** CRM, full Payroll runs, Marketing, Manufacturing, Fixed Assets depreciation schedules, Projects, Customer Support/Helpdesk, Workflow/Automation builder, Document Storage (0 Supabase Storage buckets), and AI Intelligence Center are either foundational or absent.
  - Several **governance, security, and platform hardening gaps** require immediate attention (detailed in `SECURITY_AUDIT.md` and scheduled in Milestone 1).

---

## 2. Technology Stack & Deployment Inventory

### 2.1 Application Stack (`package.json`)
- **Framework:** `next` `^15.5.7` (App Router, `force-dynamic` on ERP & Platform layouts)
- **UI Runtime:** `react` `^19.1.2`, `react-dom` `^19.1.2`, `lucide-react` `^0.483.0`, `tailwindcss` `^3.4.17`
- **Backend / Auth SDK:** `@supabase/ssr` `^0.6.1`, `@supabase/supabase-js` `^2.49.1`, `server-only` `^0.0.1`
- **Language & Quality:** `typescript` `^5.8.2` (`strict: true`), `eslint-config-next` `^15.5.7`
- **Missing Infrastructure Packages:** No schema validation library (`zod`), no JS/E2E test runner (`vitest`/`playwright`), no rate-limiting store/middleware (`@upstash/ratelimit`), no charting library, no telemetry SDK.

### 2.2 Vercel & Environment Configuration
- **Domains:** `mk-erp-two.vercel.app`, `mk-erp-mina-karim-s-projects.vercel.app`, `mk-erp-git-main-mina-karim-s-projects.vercel.app`.
- **SSO Protection:** Enabled on preview/system URLs (`all_except_custom_domains`); Password Protection disabled; Trusted IPs disabled.
- **Environment Variables Verified in Vercel (`filter_project_envs`):**
  - `NEXT_PUBLIC_SUPABASE_URL` (plain, prod/preview/dev)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (plain, prod/preview/dev)
  - `SUPABASE_SERVICE_ROLE_KEY` (encrypted, prod/preview/dev — flagged with `"securityIssues": ["readable-secret"]` in Vercel project settings; should be migrated to Sensitive write-only type)
  - `NEXT_PUBLIC_APP_NAME` (`MK ERP`)
  - `NEXT_PUBLIC_APP_ENV` (`production` / `preview`)
- **`vercel.json`:** Not present.
- **`next.config.ts`:** Contains `reactStrictMode: true` and `poweredByHeader: false`; **missing security headers (`CSP`, `HSTS`, `X-Frame-Options`, etc.)**.

### 2.3 Codebase Surface Inventory
- **Routes:** **48 `page.tsx` files**, **2 route-group layouts** (`(erp)/layout.tsx`, `(platform)/layout.tsx`), **0 API Route Handlers (`route.ts`)**.
- **Server Actions:** **13 files** under `src/app/actions/` (`accounting`, `approvals`, `auth`, `commercial`, `context`, `expenses`, `inventory`, `onboarding`, `parties`, `platform-admin`, `pos`, `tenant-admin`, `treasury`).
- **Components:** **50 component files** across 19 folders (legacy `ChartOfAccountsManager.tsx` and `ModulePlaceholder.tsx` are unused).
- **Domain Libraries & Hooks:** **24 files** under `src/lib/`, **11 files** under `src/types/`, **3 hooks** under `src/hooks/`. (`src/lib/demo-data.ts` is an empty stub.)

---

## 3. Feature-by-Feature Audit Classification

Legend:
- **1 — Fully implemented and tested**
- **2 — Implemented but incomplete**
- **3 — UI only / mock data**
- **4 — Missing**
- **5 — Implemented with security or architectural problems**

| Domain / Feature | Code & DB Evidence | Classification | Technical Findings & Exact Gaps |
|---|---|---|---|
| **Multi-Tenant Core & Auth** | `tenants`, `branches`, `profiles`, `memberships`, `roles`, `permissions`, `src/middleware.ts`, `getSessionContext()` | **2 — Implemented but incomplete** | Strong RLS & server cookie verification; lacks self-service user invitation/role editing UI (`/settings/users` & `/settings/roles` are read-only), password reset flow, and subscription expiration lockout in app middleware. Also `getSessionContext()` is called twice per page render without React `cache()`. |
| **Platform SaaS Console** | `/platform`, `/platform/tenants`, `/platform/plans`, `/platform/audit`, `platform_admins`, `subscription_plans`, `subscription_events` | **5 — Architectural / security gaps** | Good RPC health & usage tracking, but `createTenantAction` uses `SUPABASE_SERVICE_ROLE_KEY` and ignores errors from `provision_tenant_defaults` / initial branch inserts without checking `max_branches`; `PlatformAdminRole` granularity (`billing_admin` / `support_admin`) is not enforced; `/platform/plans` is read-only. |
| **Module Entitlements / Gating** | `subscription_plans.features` column | **4 — Missing** | `subscription_plans.features` is read in UI only and never gates sidebar links, routes, or server actions. |
| **Enterprise Shell (RTL/LTR, Dark, Search, Notifications)** | `ErpShell.tsx`, `Sidebar.tsx`, `Header.tsx`, `GlobalSearchModal.tsx`, `UiPreferencesProvider.tsx` | **2 — Implemented but incomplete** | Good layout structure, `Ctrl+K` route search, favorites/recent, CSV/print DataTable. Gaps: `Header` Notifications Bell is static empty state; `GlobalSearchModal` only searches static routes (no DB records); `layout.tsx` hardcodes `lang="ar" dir="rtl"` causing SSR flash; several pages omit `dark:` styles or use physical classes (`right-3`, `text-right`); `DataTable.tsx` & `CoaWorkbench.tsx` CSV export lack formula-injection escaping (`=`, `+`, `-`, `@`). |
| **Chart of Accounts (COA)** | `accounts`, `coa_templates`, `coa_template_accounts`, `CoaWorkbench.tsx`, `coa_module_test.sql` | **1 — Fully implemented and tested** | Complete multi-level hierarchy (1–10), string `account_code`, immutable code after posting, header posting block, `mk_standard_ar_eg` platform template (103 rows), repeatable batch import + validation report (424 extracted source rows + 8 missing-section alerts), 9 SQL assertions passed. (Local `npm run build` still pending user run after COA wiring.) |
| **Double-Entry Journals, GL, Trial Balance, Fiscal Years, Cost Centers** | `journal_entries`, `journal_entry_lines`, `fiscal_years`, `fiscal_periods`, `cost_centers`, `accounting_engine_test.sql` | **1 — Fully implemented and tested** | Atomic `post_journal_entry` (`FOR UPDATE`), period locking, balanced `NUMERIC` validation, immutable posted entries, reversal entries, branch + cost-center dimensions. (Minor UX: `/accounting/journals` filters search in JS across 100 rows.) |
| **IFRS Financial Statements (IS, BS, CF, Branch Comparison)** | `/reports`, `get_income_statement`, `get_balance_sheet`, `get_cash_flow_summary`, `get_branch_performance_comparison` | **1 — Fully implemented and tested** | Live GL aggregation; tested in `pos_expenses_reports_test.sql`. Lacks custom report builder, scheduled reports, and dedicated Excel (`.xlsx`) export (CSV only). |
| **Budgeting & Financial Forecasting** | None | **4 — Missing** | No `budgets` or budget-vs-actual variance tables/reports. |
| **Fixed Assets & Depreciation** | None | **4 — Missing** | Only GL accounts exist; no fixed asset register, capitalization, or monthly depreciation posting engine. |
| **Treasury & Banking** | `/treasury/*`, `treasury_accounts`, `treasury_vouchers`, `treasury_cash_counts`, `bank_reconciliations`, `treasury_engine_test.sql` | **1 — Fully implemented and tested** | Cashboxes/banks, receipt/payment/transfer/deposit/withdrawal vouchers, atomic GL posting + reversal, cash counts, bank reconciliations. Lacks automated OFX/CSV bank statement line matching. |
| **Customers, Suppliers, Subledgers & Aging** | `/parties/*`, `customers`, `suppliers`, `price_lists`, `party_ledger_entries`, `parties_engine_test.sql` | **1 — Fully implemented and tested** | Independent AR/AP subledgers, credit limit guards, FIFO invoice aging (`get_party_aging`), opening balances. |
| **Sales & Purchases** | `/sales/*`, `/purchases/*`, `sales_invoices`, `purchase_invoices`, `inventory_sales_purchases_test.sql` | **1 — Fully implemented and tested** | Credit/cash sales & purchase invoices, return/credit/debit document types, VAT calculation, atomic stock + COGS + AR/AP posting and reversal. Missing: standalone Sales Quotations / Sales Orders / Purchase Requisitions / RFQ comparisons / PDF invoice templates. |
| **Inventory & Warehouses** | `/inventory/*`, `items`, `warehouses`, `inventory_balances`, `inventory_movements`, `inventory_sales_purchases_test.sql` | **1 — Fully implemented and tested** | Perpetual Inventory with Weighted Average Cost (IAS 2), inter-warehouse transfers, stock adjustments, immutable `inventory_movements`. Missing: FIFO layer costing option, lot/batch/serial/expiry tracking, stock reservations, cycle counting workflow. |
| **Point of Sale (POS)** | `/pos`, `pos_terminals`, `pos_shifts`, `pos_orders`, `pos_order_lines`, `pos_expenses_reports_test.sql` | **1 — Fully implemented and tested** | Shift open/close variance tracking, cash/card/split checkout, discount authorization limits, automatic inventory + GL posting. |
| **Expenses & Approvals Inbox** | `/expenses`, `/approvals`, `expense_vouchers`, `get_pending_approvals_inbox` | **1 — Fully implemented and tested** | Draft -> Approve -> Post -> Reverse lifecycle and unified approvals queue. Lacks configurable multi-step rule builder & escalation workflows. |
| **HRMS & Payroll** | `/hr`, `departments`, `employees`, `employee_adjustments` | **2 — Implemented but incomplete** | Stores departments, employees, and one-off advances/bonuses/deductions; **missing** attendance/shifts, leave management, contracts, recruitment, payroll calculation engine (`payroll_runs`, `payslips`), and payroll GL posting. |
| **CRM (Leads, Opportunities, Pipeline, Activities)** | None | **4 — Missing** | **Planned for Milestone 2.** |
| **AI Intelligence Center & Document OCR** | None | **4 — Missing** | **Planned for Milestone 2.** |
| **Marketing Hub (Email, Social, Automation)** | None | **4 — Missing** | No tables, UI, or connectors exist. |
| **Projects & Timesheets** | None | **4 — Missing** | No tables or UI exist. |
| **Manufacturing (BOM, Work Orders, MRP)** | None | **4 — Missing** | Should be optional module-gated per tenant. |
| **Customer Support / Helpdesk** | None | **4 — Missing** | No ticket/SLA/KB tables or UI exist. |
| **Document Management & Cloud Storage** | 0 Storage buckets in Supabase | **4 — Missing** | No attachments table or storage buckets provisioned. |
| **API Rate Limiting, Security Headers & Defense-in-Depth Action Auth** | `next.config.ts`, `src/app/actions/*.ts`, `src/lib/audit.ts` | **5 — Security / architectural gaps** | Missing HTTP security headers, missing rate limiting, inconsistent TS-level permission checks before RLS/RPC calls, silent error swallowing in `audit.ts`, raw `error.message` display in `error.tsx`. |

---

## 4. Immediate Action Items Taken in Step 2–3
1. Remediate HTTP security headers (`next.config.ts`), `rls_auto_enable()` `anon` execution lint, and `audit.ts` logging.
2. Introduce tenant **Module Entitlements (`tenant_module_entitlements`)**, live **Notifications (`notifications`)**, and tenant-scoped **Global Record Search (`global_search_records`)**.
3. Deliver **CRM (`/crm`)** and **AI Intelligence Center (`/ai`)** with strict RLS, immutable AI audit trail, human-in-the-loop document staging, and zero fabricated figures.
