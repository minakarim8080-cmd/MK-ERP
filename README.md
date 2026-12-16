# MK ERP — Multi-Tenant SaaS Enterprise Resource Planning

MK ERP is an enterprise-grade, Arabic-first (RTL) multi-tenant SaaS ERP platform built with **Next.js App Router (TypeScript)**, **Tailwind CSS**, and **Supabase PostgreSQL** (`SECURITY DEFINER` accounting/inventory engines + 100% `FORCE ROW LEVEL SECURITY`).

## Automated Repository Metrics

<!-- METRICS:START -->
| Metric | Count | Source |
| --- | ---: | --- |
| SQL Migrations | 72 | `supabase/migrations/*.sql` |
| Public Base Tables | 142 | `CREATE TABLE public.*` |
| PostgreSQL RPC Functions | 226 | `CREATE FUNCTION public.*` |
| SQL Verification Suites | 21 | `supabase/tests/*.sql` |
| Next.js App Routes (Pages) | 83 | `src/app/**/page.tsx` |
| Next.js API Route Handlers | 2 | `src/app/**/route.ts` |
<!-- METRICS:END -->

## Architecture & Engineering Docs

- [Posting Paths & GL Lifecycle](docs/posting-paths.md) — unified `post_document()` entrypoint, atomic `create_and_post_*_invoice()` RPCs, and period/immutability invariants.
- [Inventory Costing & Valuation](docs/costing.md) — perpetual Weighted Average Cost (WAC), lot traceability, and `stock_adjustment_documents`.
- [Financial Reporting & Reconciliation](docs/reporting.md) — Trial Balance, IAS 1 Income Statement / Balance Sheet, IAS 7 Cash Flow, and Year-End Closing.

## Verification & Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Apply Supabase migrations in order (`supabase/migrations/*.sql`) or run `supabase/APPLY_WAVE11_AUDIT_REMEDIATION.sql` on an existing database, followed by `supabase/tests/wave11_audit_acceptance_test.sql`.
3. Verify SQL hygiene, types, lint, and production build:
   ```bash
   npm run metrics:readme
   npm run verify:hygiene
   npm run typecheck
   npm run lint
   npm run build
   ```
