import Link from "next/link";
import { ShieldCheck } from "lucide-react";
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              <span>عرض السجل الكامل</span>
            </Link>
          ) : (
            <Badge variant="brand">Append-Only</Badge>
          )
        }
      />

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-right text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <th className="px-5 py-3">الإجراء (Action)</th>
              <th className="px-4 py-3">الكيان</th>
              <th className="px-4 py-3">النطاق</th>
              <th className="px-5 py-3">التوقيت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {logs.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  لا توجد أحداث تدقيق مسجّلة حتى الآن. ستظهر هنا تلقائيًا عند
                  تعديل الإعدادات أو الفروع أو تبديل الشركة.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr
                  key={log.id}
                  className="transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                >
                  <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {log.action}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                    {log.entity_type}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={log.actor_scope === "platform" ? "amber" : "brand"}
                    >
                      {log.actor_scope === "platform" ? "المنصة" : "الشركة"}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500 tabular-nums dark:text-slate-400">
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
