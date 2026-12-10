import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import type { AuditLogRecord } from "@/types";

interface RecentAuditTableProps {
  logs: AuditLogRecord[];
  showViewAll?: boolean;
}

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ar-EG", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function RecentTransactionsTable({
  logs,
  showViewAll = true,
}: RecentAuditTableProps) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="أحدث أحداث سجل التدقيق والرقابة"
        subtitle="سجل إداري وأمني فعلي غير قابل للتعديل داخل نطاق الشركة"
        action={
          showViewAll ? (
            <Link
              href="/audit-log"
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              عرض السجل الكامل
            </Link>
          ) : (
            <Badge variant="brand">Append-Only</Badge>
          )
        }
      />

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-right text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
              <th className="px-5 py-3">الإجراء (Action)</th>
              <th className="px-4 py-3">الكيان</th>
              <th className="px-4 py-3">النطاق</th>
              <th className="px-5 py-3">التوقيت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-5 py-10 text-center text-xs text-slate-500"
                >
                  لا توجد أحداث تدقيق مسجّلة حتى الآن. ستظهر هنا تلقائيًا عند
                  تعديل الإعدادات أو الفروع أو تبديل الشركة.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="transition-colors hover:bg-slate-50">
                  <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">
                    {log.action}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {log.entity_type}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={log.actor_scope === "platform" ? "amber" : "brand"}
                    >
                      {log.actor_scope === "platform" ? "المنصة" : "الشركة"}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500 tabular-nums">
                    {formatTimestamp(log.created_at)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
