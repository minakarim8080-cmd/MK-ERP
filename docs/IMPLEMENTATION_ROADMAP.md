# MK ERP — Enterprise Transformation Implementation Roadmap

This roadmap transforms MK ERP from a strong accounting/commercial SaaS core into an enterprise platform rivaling Odoo, Zoho One, and ERPNext while **preserving all existing modules, tests, and customer data (`michael-roxi` & `mk-erp-demo`)**.

---

## Milestone 1 — Security Hardening, Enterprise Shell & Module Entitlements *(Implementing Now)*
- **Database (`202612110025`):**
  - Revoke `rls_auto_enable()` from `anon`/`authenticated`/`public`.
  - Add `tenant_module_entitlements` + RPCs (`provision_tenant_module_entitlements`, `toggle_tenant_module_entitlement`).
  - Add `notifications` + RPCs (`mark_notification_read`, `mark_all_notifications_read`).
  - Add `global_search_records` RPC scoped by `tenant_id`.
- **Application & UI:**
  - Add HTTP security headers (`CSP`, `X-Frame-Options`, `HSTS`, `X-Content-Type-Options`, `Referrer-Policy`) in `next.config.ts`.
  - Sanitize CSV formula injection in `DataTable.tsx` & `CoaWorkbench.tsx`, fix `audit.ts` logging.
  - Upgrade `getSessionContext()`, `Sidebar.tsx` (entitlement + RBAC dual gating), `Header.tsx` (real notifications center + Help/Shortcuts modal), `GlobalSearchModal.tsx` (live DB record search), and `/settings/modules`.

## Milestone 2 — CRM Module & Tenant-Aware AI Intelligence Center *(Implementing Now)*
- **Database (`202612110026`):**
  - CRM tables (`crm_pipelines`, `crm_stages`, `crm_leads`, `crm_opportunities`, `crm_activities`) + RPCs (`provision_crm_defaults`, `convert_crm_lead`, `get_crm_pipeline_summary`).
  - AI governance tables (`ai_interactions`, `ai_document_extractions`) + 7 new permissions (`crm.*`, `ai.*`, `modules.manage`).
- **Application & UI:**
  - Complete `/crm` workbench (KPIs, Kanban pipeline, Leads with duplicate check & 1-click customer/deal conversion, Activities).
  - Complete `/ai` Intelligence Center (Live SQL Executive Assistant with zero invented numbers, Financial Anomaly/Risk Signals, Human-in-the-Loop Document Extraction staging, Immutable AI Governance Log).
- **Verification:** Full transactional SQL test suite (`enterprise_crm_ai_entitlements_test.sql`) + RLS/advisor audit.

## Milestone 3 — Tenant User Lifecycle, Secure Document Storage & Commercial Order Cycle
- Interactive user invitations, role assignment, branch scoping, and custom role permission editor in `/settings/users` and `/settings/roles`.
- Private Supabase Storage bucket `tenant-documents` + attachment component across invoices, vouchers, parties, and CRM.
- Commercial expansion: Sales Quotations, Sales Orders, Purchase Requests, Purchase Orders, Goods Receipts (GRN), and PDF document templates.
- Rate limiting on auth/onboarding + `PlatformAdminRole` granular authorization + `React.cache()` optimization on `getSessionContext()`.

## Milestone 4 — Advanced Accounting, Fixed Assets, Budgeting & Warehouse Depth
- Fixed Asset Register + automated monthly depreciation schedules & posting.
- Department/Branch/Cost-Center Budgeting & Variance Reports.
- Multi-currency FX revaluation + OFX/CSV Bank Statement auto-reconciliation.
- Inventory stocktaking sessions, batch/lot/serial/expiry tracking, and FIFO valuation option.

## Milestone 5 — Complete HRMS & Tenant-Configurable Payroll
- Attendance & shift schedules, leave types/balances/approvals, employment contracts.
- Tenant-configurable salary structures, earnings/deductions, payroll runs, payslips, and atomic payroll-to-GL journal posting.

## Milestone 6 — Workflow Automation Engine & BI Dashboard Builder
- Rule-based trigger/condition/action engine (`workflow_rules`, `workflow_runs`) with escalations & scheduled jobs.
- Drag-and-drop / customizable executive BI widgets (`user_dashboards`) + scheduled custom reports.

## Milestone 7 — Marketing Hub, Projects & Customer Support Desk
- Integrated Marketing Hub (Campaigns, Email Lists/Templates, CRM Attribution, gated external Social API connectors).
- Project Management (Kanban, Milestones, Timesheets, Project Costing).
- Customer Support Desk (Tickets, Priorities, SLA policies, Knowledge Base).

## Milestone 8 — Optional Manufacturing, Egyptian ETA E-Invoicing & Integration Ecosystem
- Optional `manufacturing` module (BOM, Work Centers, Routing, Production Orders, Scrap, QC).
- Live Egyptian ETA e-Invoicing OAuth/submission connector & Payment Gateway webhook adapters (activated strictly upon credential configuration & sandbox verification).
