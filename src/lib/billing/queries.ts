import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PlatformBillingOverviewMetrics,
  PlatformCheckoutSessionRecord,
  PlatformSubscriptionInvoiceRecord,
  PlatformWebhookEventRecord,
  SubscriptionPlanRecord,
  SubscriptionPlanVersionRecord,
  TenantBillingPortalData,
  TenantPaymentMethodRecord,
} from "@/types";

const PLAN_SELECT =
  "id, code, name, name_ar, description_ar, max_branches, max_users, trial_days, monthly_price_egp, annual_price_egp, setup_fee_egp, currency_code, billing_interval, grace_period_days, allowed_modules, version_number, price_effective_from, features, is_active";

function normalizePlan(row: Record<string, unknown>): SubscriptionPlanRecord {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    name_ar: String(row.name_ar),
    description_ar: row.description_ar ? String(row.description_ar) : null,
    max_branches: Number(row.max_branches ?? 1),
    max_users: Number(row.max_users ?? 1),
    trial_days: Number(row.trial_days ?? 14),
    monthly_price_egp: Number(row.monthly_price_egp ?? 0),
    annual_price_egp: Number(row.annual_price_egp ?? 0),
    setup_fee_egp: Number(row.setup_fee_egp ?? 0),
    currency_code: String(row.currency_code ?? "EGP"),
    billing_interval: row.billing_interval === "annual" ? "annual" : "monthly",
    grace_period_days: Number(row.grace_period_days ?? 7),
    allowed_modules: Array.isArray(row.allowed_modules)
      ? (row.allowed_modules as string[])
      : [],
    version_number: Number(row.version_number ?? 1),
    price_effective_from: row.price_effective_from
      ? String(row.price_effective_from)
      : undefined,
    features: (row.features ?? {}) as Record<string, unknown> | string[],
    is_active: Boolean(row.is_active),
  };
}

function normalizeInvoice(
  row: Record<string, unknown>
): PlatformSubscriptionInvoiceRecord {
  const tenantRef = row.tenants as { name?: string } | null;
  const planRef = row.subscription_plans as { name_ar?: string } | null;
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    plan_id: String(row.plan_id),
    plan_version: Number(row.plan_version ?? 1),
    invoice_number: String(row.invoice_number),
    billing_cycle: row.billing_cycle === "annual" ? "annual" : "monthly",
    invoice_kind: (row.invoice_kind ?? "subscription") as PlatformSubscriptionInvoiceRecord["invoice_kind"],
    period_start: String(row.period_start),
    period_end: String(row.period_end),
    currency_code: String(row.currency_code ?? "EGP"),
    subtotal_amount: Number(row.subtotal_amount ?? 0),
    credit_applied_amount: Number(row.credit_applied_amount ?? 0),
    tax_rate: Number(row.tax_rate ?? 0.14),
    tax_amount: Number(row.tax_amount ?? 0),
    total_amount: Number(row.total_amount ?? 0),
    status: (row.status ?? "open") as PlatformSubscriptionInvoiceRecord["status"],
    due_at: String(row.due_at),
    paid_at: row.paid_at ? String(row.paid_at) : null,
    provider: String(row.provider ?? "sandbox"),
    provider_reference: row.provider_reference ? String(row.provider_reference) : null,
    notes: row.notes ? String(row.notes) : null,
    created_at: String(row.created_at),
    tenant_name: tenantRef?.name ?? undefined,
    plan_name_ar: planRef?.name_ar ?? undefined,
  };
}

export async function getPlatformPlansAndBillingData(): Promise<{
  plans: SubscriptionPlanRecord[];
  versions: SubscriptionPlanVersionRecord[];
  invoices: PlatformSubscriptionInvoiceRecord[];
  webhookEvents: PlatformWebhookEventRecord[];
  overview: PlatformBillingOverviewMetrics | null;
}> {
  const supabase = await createSupabaseServerClient();

  const [plansRes, versionsRes, invoicesRes, webhooksRes, overviewRes] =
    await Promise.all([
      supabase
        .from("subscription_plans")
        .select(PLAN_SELECT)
        .order("max_branches", { ascending: true }),
      supabase
        .from("subscription_plan_versions")
        .select(
          "id, plan_id, version_number, monthly_price_egp, annual_price_egp, currency_code, trial_days, grace_period_days, max_branches, max_users, allowed_modules, change_reason, effective_from, changed_by, created_at, subscription_plans(code, name_ar)"
        )
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("platform_subscription_invoices")
        .select(
          "id, tenant_id, plan_id, plan_version, invoice_number, billing_cycle, invoice_kind, period_start, period_end, currency_code, subtotal_amount, credit_applied_amount, tax_rate, tax_amount, total_amount, status, due_at, paid_at, provider, provider_reference, notes, created_at, tenants(name), subscription_plans(name_ar)"
        )
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("platform_payment_webhook_events")
        .select(
          "id, provider, provider_event_id, event_type, signature_valid, tenant_id, invoice_id, checkout_session_id, processing_status, occurred_at, error_message, processed_at"
        )
        .order("processed_at", { ascending: false })
        .limit(50),
      supabase.rpc("get_platform_billing_overview"),
    ]);

  const plans = ((plansRes.data ?? []) as Array<Record<string, unknown>>).map(
    normalizePlan
  );

  const versions = (
    (versionsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const planRef = row.subscription_plans as {
      code?: string;
      name_ar?: string;
    } | null;
    return {
      id: String(row.id),
      plan_id: String(row.plan_id),
      version_number: Number(row.version_number ?? 1),
      monthly_price_egp: Number(row.monthly_price_egp ?? 0),
      annual_price_egp: Number(row.annual_price_egp ?? 0),
      currency_code: String(row.currency_code ?? "EGP"),
      trial_days: Number(row.trial_days ?? 14),
      grace_period_days: Number(row.grace_period_days ?? 7),
      max_branches: Number(row.max_branches ?? 1),
      max_users: Number(row.max_users ?? 1),
      allowed_modules: Array.isArray(row.allowed_modules)
        ? (row.allowed_modules as string[])
        : [],
      change_reason: row.change_reason ? String(row.change_reason) : null,
      effective_from: String(row.effective_from),
      changed_by: row.changed_by ? String(row.changed_by) : null,
      created_at: String(row.created_at),
      plan_code: planRef?.code ?? undefined,
      plan_name_ar: planRef?.name_ar ?? undefined,
    } satisfies SubscriptionPlanVersionRecord;
  });

  const invoices = (
    (invoicesRes.data ?? []) as Array<Record<string, unknown>>
  ).map(normalizeInvoice);

  const webhookEvents = (
    (webhooksRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    id: String(row.id),
    provider: String(row.provider),
    provider_event_id: String(row.provider_event_id),
    event_type: String(row.event_type),
    signature_valid: Boolean(row.signature_valid),
    tenant_id: row.tenant_id ? String(row.tenant_id) : null,
    invoice_id: row.invoice_id ? String(row.invoice_id) : null,
    checkout_session_id: row.checkout_session_id
      ? String(row.checkout_session_id)
      : null,
    processing_status: String(
      row.processing_status
    ) as PlatformWebhookEventRecord["processing_status"],
    occurred_at: String(row.occurred_at),
    error_message: row.error_message ? String(row.error_message) : null,
    processed_at: String(row.processed_at),
  }));

  const rawOverview = overviewRes.data as Record<string, unknown> | null;
  const overview: PlatformBillingOverviewMetrics | null = rawOverview
    ? {
        mrr_egp: Number(rawOverview.mrr_egp ?? 0),
        arr_egp: Number(rawOverview.arr_egp ?? 0),
        collected_30d_egp: Number(rawOverview.collected_30d_egp ?? 0),
        total_collected_egp: Number(rawOverview.total_collected_egp ?? 0),
        open_invoices_count: Number(rawOverview.open_invoices_count ?? 0),
        open_invoices_egp: Number(rawOverview.open_invoices_egp ?? 0),
        failed_invoices_count: Number(rawOverview.failed_invoices_count ?? 0),
        dunning_tenants_count: Number(rawOverview.dunning_tenants_count ?? 0),
        suspended_tenants_count: Number(rawOverview.suspended_tenants_count ?? 0),
        canceled_tenants_count: Number(rawOverview.canceled_tenants_count ?? 0),
        invalid_webhooks_count: Number(rawOverview.invalid_webhooks_count ?? 0),
        processed_webhooks_count: Number(rawOverview.processed_webhooks_count ?? 0),
      }
    : null;

  return { plans, versions, invoices, webhookEvents, overview };
}

export async function getTenantBillingPortalData(
  tenantId: string
): Promise<TenantBillingPortalData> {
  const supabase = await createSupabaseServerClient();

  const [plansRes, invoicesRes, methodsRes, sessionsRes, branchesRes, usersRes] =
    await Promise.all([
      supabase
        .from("subscription_plans")
        .select(PLAN_SELECT)
        .eq("is_active", true)
        .order("max_branches", { ascending: true }),
      supabase
        .from("platform_subscription_invoices")
        .select(
          "id, tenant_id, plan_id, plan_version, invoice_number, billing_cycle, invoice_kind, period_start, period_end, currency_code, subtotal_amount, credit_applied_amount, tax_rate, tax_amount, total_amount, status, due_at, paid_at, provider, provider_reference, notes, created_at, subscription_plans(name_ar)"
        )
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("tenant_payment_methods")
        .select(
          "id, tenant_id, provider, provider_token_ref, brand, last4, exp_month, exp_year, holder_name, is_default, is_active, created_at"
        )
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("platform_checkout_sessions")
        .select(
          "id, tenant_id, plan_id, invoice_id, billing_cycle, provider, mode, amount, currency_code, status, session_token, expires_at, completed_at, created_at"
        )
        .eq("tenant_id", tenantId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("branches")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("is_active", true),
      supabase
        .from("memberships")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .in("status", ["active", "invited"]),
    ]);

  return {
    plans: ((plansRes.data ?? []) as Array<Record<string, unknown>>).map(
      normalizePlan
    ),
    invoices: ((invoicesRes.data ?? []) as Array<Record<string, unknown>>).map(
      normalizeInvoice
    ),
    paymentMethods: (methodsRes.data ?? []) as TenantPaymentMethodRecord[],
    pendingSessions: ((sessionsRes.data ?? []) as Array<Record<string, unknown>>).map(
      (row) => ({
        id: String(row.id),
        tenant_id: String(row.tenant_id),
        plan_id: String(row.plan_id),
        invoice_id: String(row.invoice_id),
        billing_cycle: row.billing_cycle === "annual" ? "annual" : "monthly",
        provider: String(row.provider ?? "sandbox"),
        mode: "sandbox",
        amount: Number(row.amount ?? 0),
        currency_code: String(row.currency_code ?? "EGP"),
        status: (row.status ?? "pending") as PlatformCheckoutSessionRecord["status"],
        session_token: String(row.session_token),
        expires_at: String(row.expires_at),
        completed_at: row.completed_at ? String(row.completed_at) : null,
        created_at: String(row.created_at),
      })
    ),
    usedBranches: branchesRes.count ?? 0,
    usedUsers: usersRes.count ?? 0,
  };
}
