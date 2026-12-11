import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PlatformBillingOverviewMetrics,
  PlatformSystemHealth,
  PlatformTenantUsageRow,
  SubscriptionEventRecord,
} from "@/types";

export async function getPlatformTenantUsage(): Promise<PlatformTenantUsageRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_platform_tenant_usage");

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as PlatformTenantUsageRow),
    max_branches: Number(row.max_branches ?? 0),
    max_users: Number(row.max_users ?? 0),
    branches_count: Number(row.branches_count ?? 0),
    active_users_count: Number(row.active_users_count ?? 0),
    journals_count: Number(row.journals_count ?? 0),
    sales_invoices_count: Number(row.sales_invoices_count ?? 0),
    purchase_invoices_count: Number(row.purchase_invoices_count ?? 0),
    items_count: Number(row.items_count ?? 0),
    audit_logs_count: Number(row.audit_logs_count ?? 0),
  }));
}

export async function getPlatformSystemHealth(): Promise<PlatformSystemHealth | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_platform_system_health");
  const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
  if (!row) return null;

  return {
    total_tables: Number(row.total_tables ?? 0),
    rls_enabled_tables: Number(row.rls_enabled_tables ?? 0),
    total_tenants: Number(row.total_tenants ?? 0),
    active_tenants: Number(row.active_tenants ?? 0),
    trial_tenants: Number(row.trial_tenants ?? 0),
    suspended_tenants: Number(row.suspended_tenants ?? 0),
    past_due_tenants: Number(row.past_due_tenants ?? 0),
    total_branches: Number(row.total_branches ?? 0),
    total_users: Number(row.total_users ?? 0),
    total_posted_journals: Number(row.total_posted_journals ?? 0),
    total_audit_logs: Number(row.total_audit_logs ?? 0),
    db_size_bytes: Number(row.db_size_bytes ?? 0),
  };
}

export async function getSubscriptionEvents(
  limit = 30
): Promise<SubscriptionEventRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("subscription_events")
    .select(
      "id, tenant_id, event_type, plan_id, previous_status, new_status, max_branches_snapshot, max_users_snapshot, notes, actor_user_id, created_at, tenants(name), subscription_plans(name_ar)"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const tenantRef = row.tenants as { name?: string } | null;
    const planRef = row.subscription_plans as { name_ar?: string } | null;
    return {
      ...(row as unknown as SubscriptionEventRecord),
      tenant_name: tenantRef?.name ?? "—",
      plan_name_ar: planRef?.name_ar ?? null,
    };
  });
}

export async function getPlatformBillingOverview(): Promise<PlatformBillingOverviewMetrics | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_platform_billing_overview");
  const raw = data as Record<string, unknown> | null;
  if (!raw) return null;

  return {
    mrr_egp: Number(raw.mrr_egp ?? 0),
    arr_egp: Number(raw.arr_egp ?? 0),
    collected_30d_egp: Number(raw.collected_30d_egp ?? 0),
    total_collected_egp: Number(raw.total_collected_egp ?? 0),
    open_invoices_count: Number(raw.open_invoices_count ?? 0),
    open_invoices_egp: Number(raw.open_invoices_egp ?? 0),
    failed_invoices_count: Number(raw.failed_invoices_count ?? 0),
    dunning_tenants_count: Number(raw.dunning_tenants_count ?? 0),
    suspended_tenants_count: Number(raw.suspended_tenants_count ?? 0),
    canceled_tenants_count: Number(raw.canceled_tenants_count ?? 0),
    invalid_webhooks_count: Number(raw.invalid_webhooks_count ?? 0),
    processed_webhooks_count: Number(raw.processed_webhooks_count ?? 0),
  };
}
