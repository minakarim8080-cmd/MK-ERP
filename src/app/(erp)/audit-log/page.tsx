import type { Metadata } from "next";
import { RecentTransactionsTable } from "@/components/dashboard/RecentTransactionsTable";
import { Badge } from "@/components/ui/Badge";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AuditLogRecord } from "@/types";

export const metadata: Metadata = {
  title: "سجل التدقيق والرقابة",
};

export default async function TenantAuditLogPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">
          سجل التدقيق والرقابة
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead = hasTenantPermission(session, "audit_logs.read");
  let logs: AuditLogRecord[] = [];

  if (canRead) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase
      .from("audit_logs")
      .select(
        "id, tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata, created_at"
      )
      .eq("tenant_id", session.activeTenant.id)
      .order("created_at", { ascending: false })
      .limit(50);

    logs = (data ?? []) as AuditLogRecord[];
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            سجل التدقيق والرقابة الداخلية
          </h1>
          <Badge variant="brand">{session.activeTenant.name}</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          سجل غير قابل للتعديل أو الحذف (Append-Only) محمي بسياسات RLS لتتبع
          الإجراءات الإدارية والأمنية داخل الشركة.
        </p>
      </div>

      {!canRead ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          ليست لديك صلاحية الاطلاع على سجل التدقيق (
          <code className="font-mono text-xs">audit_logs.read</code>).
        </div>
      ) : (
        <RecentTransactionsTable logs={logs} showViewAll={false} />
      )}
    </div>
  );
}
