import type { Metadata } from "next";
import { RecentTransactionsTable } from "@/components/dashboard/RecentTransactionsTable";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AuditLogRecord } from "@/types";

export const metadata: Metadata = {
  title: "سجل تدقيق المنصة",
};

export default async function PlatformAuditPage() {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("audit_logs")
    .select(
      "id, tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(100);

  const logs = (data ?? []) as AuditLogRecord[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          سجل التدقيق الشامل للمنصة
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          تتبع غير قابل للتعديل لإنشاء الشركات وتغيير حالات الاشتراك والإجراءات
          الحساسة عبر MK ERP.
        </p>
      </div>

      <RecentTransactionsTable logs={logs} showViewAll={false} />
    </div>
  );
}
