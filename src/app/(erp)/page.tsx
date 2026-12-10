import type { Metadata } from "next";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { getSessionContext } from "@/lib/auth/session-context";
import { getExecutiveDashboardKpis } from "@/lib/reports/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AuditLogRecord, ExecutiveDashboardKpis } from "@/types";

export const metadata: Metadata = {
  title: "لوحة التحكم",
};

const EMPTY_KPIS: ExecutiveDashboardKpis = {
  total_revenue: 0,
  total_expenses: 0,
  net_profit: 0,
  cash_and_bank_balance: 0,
  total_receivables: 0,
  total_payables: 0,
  inventory_value: 0,
  low_stock_count: 0,
  pending_drafts_count: 0,
};

export default async function DashboardPage() {
  const session = await getSessionContext();

  let membersCount = 0;
  let rolesCount = 0;
  let recentLogs: AuditLogRecord[] = [];
  let kpis: ExecutiveDashboardKpis = EMPTY_KPIS;

  if (session.isConfigured && session.isAuthenticated && session.activeTenant) {
    const supabase = await createSupabaseServerClient();
    const tenantId = session.activeTenant.id;

    const [membersRes, rolesRes, logsRes, liveKpis] = await Promise.all([
      supabase
        .from("memberships")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("status", "active"),
      supabase
        .from("roles")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId),
      supabase
        .from("audit_logs")
        .select(
          "id, tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata, created_at"
        )
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(8),
      getExecutiveDashboardKpis(tenantId, session.activeBranchId),
    ]);

    membersCount = membersRes.count ?? 0;
    rolesCount = rolesRes.count ?? 0;
    recentLogs = (logsRes.data ?? []) as AuditLogRecord[];
    kpis = liveKpis;
  }

  return (
    <DashboardView
      session={session}
      membersCount={membersCount}
      rolesCount={rolesCount}
      recentLogs={recentLogs}
      kpis={kpis}
    />
  );
}
