# MK ERP — Comprehensive Security Audit & Hardening Report

**Audit Date:** 2026-12-11  
**Scope:** Next.js 15 App + Vercel Project (`prj_jxDmdvLtjXQ9DtiRc8crKaoqFrd2`) + Supabase (`bdvsaplcgpoyijzkqjoj`)

---

## 1. Strong Security Controls Already Verified

1. **100% PostgreSQL RLS Coverage:** Verified directly via `pg_class` query — **51 / 51 tables** in `public` have both `relrowsecurity = true` and `relforcerowsecurity = true`.
2. **Search Path Hardening:** Verified directly via `pg_proc` — **0 functions** in `public` lack an explicit `SET search_path`.
3. **Server-Side JWT & Cookie Verification:**
   - `middleware.ts` calls `supabase.auth.getUser()` (server-verified JWT, not spoofable `getSession()`).
   - `getSessionContext()` never trusts `mk_active_tenant_id` / `mk_active_branch_id` cookies without matching them against live RLS-verified `memberships` and `branches`.
4. **Service Role Isolation:** `createSupabaseAdminClient()` in `src/lib/supabase/admin.ts` enforces `import "server-only"` and reads `SUPABASE_SERVICE_ROLE_KEY` exclusively on the server.
5. **Financial Immutability:** Posted journal entries, sales/purchase invoices, treasury vouchers, expense vouchers, inventory movements, and subledger rows are protected by PostgreSQL triggers forbidding mutation outside trusted `SECURITY DEFINER` posting RPCs.
6. **Verified Multi-Tenant Isolation Tests:** 8 transactional SQL suites (`BEGIN ... ROLLBACK`) verify cross-tenant read/write prevention, branch scoping, RBAC denial, and quota limits.

---

## 2. Findings Identified & Remediation Plan

| ID | Severity | Finding (Observed Evidence) | Status | Remediation |
|---|---|---|---|---|
| **SEC-01** | **High** | **Missing HTTP Security Headers** in `next.config.ts` (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`). | **Remediated (`next.config.ts`)** | `async headers()` enforced across all routes. |
| **SEC-02** | **Medium** | **Supabase Advisor `anon_security_definer_function_executable`** on `public.rls_auto_enable()`. | **Remediated (`0025`)** | `REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM public, anon, authenticated;` applied & verified (0 findings). |
| **SEC-03** | **Medium** | **Supabase Advisor `auth_leaked_password_protection` Disabled** in Supabase Auth settings. | **Action Required (Dashboard)** | Enable **Leaked Password Protection** in Supabase Dashboard -> Authentication -> Providers/Security. |
| **SEC-04** | **Medium** | **Vercel Environment Secret Type (`readable-secret`)** on `SUPABASE_SERVICE_ROLE_KEY`. | **Action Required (Dashboard)** | Convert `SUPABASE_SERVICE_ROLE_KEY` in Vercel Project Settings -> Environment Variables to **Sensitive (non-readable)** so team/API inspection cannot read plaintext. |
| **SEC-05** | **Medium** | **Application Rate Limiting** on `signInAction` and `onboardNewTenantAction`. | **Remediated (`rate-limit.ts`)** | Per-isolate sliding-window rate limiter implemented in `src/lib/security/rate-limit.ts`; pair with edge/Upstash store for distributed scale. |
| **SEC-06** | **Medium** | **CSV Formula Injection Risk** in `DataTable.tsx` & `CoaWorkbench.tsx` exports (`=`, `+`, `-`, `@` cell prefixes unescaped). | **Remediated (M1)** | Leading formula characters prefixed with `'` inside CSV serializers. |
| **SEC-07** | **Medium** | **Platform Admin Role Granularity & Error Handling (`platform-admin.ts`).** | **Remediated (Phase 1)** | `createTenantAction` gated to `super_admin` with rollback & `max_branches` check; subscription updates gated to `super_admin`/`billing_admin` via RPC. |
| **SEC-08** | **Low** | **Users, Invitations, Custom Roles & Segregation of Duties.** | **Remediated (`0028`)** | Added `tenant_invitations`, `update_tenant_membership` immediate suspension, `upsert_custom_role_with_permissions`, `legal_entities`, and opt-in `enforce_segregation_of_duties`. |
| **SEC-09** | **Low** | **Silent Catch & Error Message Exposure:** `src/lib/audit.ts` & error boundaries. | **Remediated (M1)** | Logged failures in `audit.ts` and sanitized `error.tsx` / `global-error.tsx`. |
| **SEC-10** | **Low** | **Zero Supabase Storage Buckets:** No secure storage policy exists yet for attachments/OCR files. | **Roadmap (Phase 3/4)** | Provision private `tenant-documents` bucket with `storage.objects` RLS validating `split_part(name, '/', 1)` matches authorized `tenant_id`. |

---

## 3. AI & Automation Security Governance (Milestone 2 Design)
- **Zero-Trust Prompt Handling:** User prompts are checked against injection/exfiltration patterns; AI tools execute strictly against tenant-scoped RLS RPCs using the authenticated user's Supabase session — never via `SUPABASE_SERVICE_ROLE_KEY`.
- **No Unapproved Financial Mutations:** AI Assistant is read-only for ledger analytics; AI Document Intelligence stages extractions in `ai_document_extractions` requiring explicit `ai.documents.review` human approval before creating accounting entries.
- **Immutable AI Audit (`ai_interactions`):** Every prompt, intent, tool call, and response snapshot is logged immutably (`RLS` allows `SELECT` & `INSERT` only; no `UPDATE`/`DELETE`).
