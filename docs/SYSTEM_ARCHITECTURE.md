# MK ERP — Unified Enterprise System Architecture

## 1. Architectural Principles

1. **Single Multi-Tenant Shared Schema with Strict RLS Isolation:** Every business entity belongs to a `tenant_id` (UUID) and, where operational, a `branch_id` (UUID) validated via composite foreign keys and PostgreSQL `FORCE ROW LEVEL SECURITY`. Customer tenants like *Michael Roxi* (Roxy, Downtown, Obour) are database rows — never hardcoded in logic.
2. **Modular Domain Boundaries:** Core Accounting acts as the immutable Financial System of Record. Operational modules (Treasury, Sales, Purchases, POS, Expenses, Inventory, CRM, HRMS/Payroll, Assets, Projects) never duplicate ledger math; they invoke atomic PostgreSQL posting RPCs that write balanced `NUMERIC(18,4)` entries.
3. **Entitlement + RBAC Double-Gate:** Every module and route is gated by two independent layers:
   - **Tenant Module Entitlement (`tenant_module_entitlements`):** Whether the company/plan enables the module (e.g., `crm`, `ai_center`, `manufacturing`).
   - **User Role & Branch Scope (`roles`, `role_permissions`, `memberships.branch_scope`, `membership_branches`):** Whether the authenticated user may view/create/approve/post/export within that branch scope.
4. **Zero-Trust Browser Boundary:** `SUPABASE_SERVICE_ROLE_KEY` and future AI/Payment API keys exist strictly in server-only modules (`import "server-only"`). Browser cookies (`mk_active_tenant_id`, `mk_active_branch_id`) are never trusted without re-verifying against live RLS-filtered `memberships` and `branches`.

---

## 2. Layered Application Architecture (Next.js App Router)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Presentation Layer (React 19 + Tailwind RTL/LTR + Dark/Light + Lucide)   │
│  • ErpShell: Collapsible Sidebar (Entitlement + RBAC gated)              │
│  • Header: Tenant Switcher, Branch Selector, Live Notifications, Help    │
│  • GlobalSearchModal (Ctrl+K): Static Routes + Live SQL Global Search    │
│  • Workbench Modules: Accounting, Treasury, CRM, Sales, Inventory, AI    │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │ Typed Server Actions (`src/app/actions/*`)
                                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Application & Service Layer (`src/lib/*`, `import "server-only"`)        │
│  • Auth & Context Resolver (`getSessionContext` + `hasTenantPermission`) │
│  • AI Analyst Engine (Intent + Guardrails + Live SQL RPC + Optional LLM) │
│  • Validators & Formatters (COA CSV Validator, Money/Date formatters)    │
│  • Audit & Notification Dispatchers                                      │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │ Parameterized `@supabase/ssr` Calls (User JWT)
                                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ PostgreSQL Data & Posting Engine (Supabase + FORCE RLS + Triggers)       │
│  • Atomic RPCs (`SECURITY DEFINER`, `SET search_path = public`)          │
│  • Immutability Guards (Posted JEs, Invoices, Movements, Audit, AI Logs) │
│  • Composite FK Tenant Checks + Quota Triggers                           │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Core Subsystems Design

### 3.1 Multi-Tenant Entitlement Engine (Milestone 1)
- Table `public.tenant_module_entitlements` stores per-tenant enablement (`is_enabled`) and module JSON config (`config`).
- Core modules (`accounting`, `treasury`, `reports`, `approvals`) default to active; commercial & growth modules (`crm`, `sales`, `purchases`, `inventory`, `pos`, `expenses`, `hr`, `ai_center`) enable by plan/config; specialized verticals (`payroll`, `marketing`, `projects`, `manufacturing`, `assets`, `support`, `automations`) remain optional and disabled until activated.
- Managed via `/settings/modules` (`modules.manage` permission) and platform administration, with every change recorded in `audit_logs`.

### 3.2 Notification & Command Search Architecture (Milestone 1)
- **`public.notifications`:** Tenant- and user-targeted operational notifications (lead conversion alerts, approval requests, low-stock warnings, AI extraction alerts) with read/unread tracking (`mark_notification_read`, `mark_all_notifications_read`).
- **`global_search_records` RPC:** Server-enforced full-prefix/ILIKE search scoped by `tenant_id` across Accounts, Customers, Suppliers, Items, Sales/Purchase Invoices, and CRM Leads/Opportunities.

### 3.3 Shared Accounting Posting Contract
Every financial event follows one invariant:
1. Validate caller session (`auth.uid()`) and tenant permission (`has_tenant_permission`).
2. Lock target draft row `FOR UPDATE` (idempotent duplicate-posting protection).
3. Validate open `fiscal_period` & `fiscal_year`.
4. Validate active, postable leaf accounts belonging to the same `tenant_id`.
5. Compute and verify `SUM(base_debit) = SUM(base_credit) > 0` in `NUMERIC(18,4)`.
6. Transition status inside transaction-local GUC (`mk_erp.posting_internal = 'on'`) and append immutable `audit_logs`.

### 3.4 AI Intelligence & Governance Architecture (Milestone 2)
- **Grounded Execution:** Queries strictly authorized Supabase RPCs inside the caller's authenticated JWT session (`get_executive_dashboard_kpis`, `get_branch_performance_comparison`, `get_party_aging`, `get_daily_cash_position`, `get_inventory_valuation`, `get_income_statement`, `get_balance_sheet`, `get_crm_pipeline_summary`).
- **Zero-Hallucination Policy:** Numeric outputs come verbatim from PostgreSQL `NUMERIC` results. Optional LLM enrichment (if server env key is configured) may only summarize verified snapshot data.
- **Prompt Injection & Access Controls:** Rejects system-override/SQL/key extraction prompts before execution; gates access via `ai.access`, `ai.financial_analyst`, and `ai.documents.review` permissions.
- **Human-in-the-Loop Document Intelligence:** `ai_document_extractions` stages parsed invoice/receipt fields + suggested balanced journal preview in `pending_review`; an authorized reviewer must explicitly approve or reject before any accounting draft is created.
- **Immutable AI Audit (`ai_interactions`):** Logs user prompt, detected intent, executed tools, response, and provider metadata; RLS + DB constraints forbid user edits/deletes.

### 3.5 Planned Extension Subsystems (Milestones 3–8)
- **Workflow & Automation Engine:** `workflow_rules` (event/schedule triggers + JSON conditions) -> `workflow_runs` -> actions (approval request, notification, webhook dispatch).
- **Unified Document Management:** Private Supabase Storage bucket `tenant-documents` keyed by `<tenant_id>/<entity_type>/<entity_id>/<uuid>-<filename>` with RLS path checks + `public.documents` metadata.
- **Connector Architecture:** Dedicated server-only adapter interface per external channel (Email/SMTP/Resend, WhatsApp Business, Egyptian ETA e-Invoicing, Payment Gateways) gated by explicit configuration verification — never simulating external success.
- **Egyptian Localization:** Multi-currency (`EGP` base default), dynamic `tax_rates`, TRN/CR company/party validation, Arabic/English bilingual output, configurable document prefixes, and ETA JSON payload staging readiness.
