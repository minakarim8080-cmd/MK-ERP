"use client";

import { useMemo, useState } from "react";
import { FileSearch, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import type { AuditLogRecord } from "@/types";

interface AuditLogExplorerClientProps {
  logs: AuditLogRecord[];
}

export function AuditLogExplorerClient({ logs }: AuditLogExplorerClientProps) {
  const [scopeFilter, setScopeFilter] = useState<string>("all");
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [selectedLog, setSelectedLog] = useState<AuditLogRecord | null>(null);

  const entityTypes = useMemo(
    () => Array.from(new Set(logs.map((l) => l.entity_type))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    return logs.filter((l) => {
      if (scopeFilter !== "all" && l.actor_scope !== scopeFilter) return false;
      if (entityFilter !== "all" && l.entity_type !== entityFilter) return false;
      return true;
    });
  }, [logs, scopeFilter, entityFilter]);

  const columns: DataTableColumn<AuditLogRecord>[] = [
    {
      id: "action",
      header: "الإجراء (Action)",
      accessor: (r) => r.action,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
          {r.action}
        </span>
      ),
    },
    {
      id: "entity",
      header: "الكيان",
      accessor: (r) => r.entity_type,
      sortable: true,
      render: (r) => <Badge variant="slate">{r.entity_type}</Badge>,
    },
    {
      id: "scope",
      header: "النطاق",
      accessor: (r) => r.actor_scope,
      render: (r) => (
        <Badge variant={r.actor_scope === "platform" ? "amber" : "brand"}>
          {r.actor_scope === "platform" ? "المنصة" : "الشركة"}
        </Badge>
      ),
    },
    {
      id: "created_at",
      header: "التوقيت",
      accessor: (r) => r.created_at,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-500">
          {r.created_at.slice(0, 19).replace("T", " ")}
        </span>
      ),
    },
    {
      id: "inspect",
      header: "التفاصيل",
      accessor: (r) => JSON.stringify(r.metadata ?? {}),
      align: "end",
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelectedLog(r)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-slate-50 dark:border-slate-700 dark:text-brand-300"
        >
          <FileSearch className="h-3.5 w-3.5" />
          <span>عرض البيانات</span>
        </button>
      ),
    },
  ];

  return (
    <>
      <Card>
        <CardHeader
          title={`سجل التدقيق التفاعلي (${filtered.length} حدث)`}
          subtitle="بحث فوري، فلترة حسب نوع المستند أو النطاق، تصدير CSV، ومعاينة تفاصيل JSON الكاملة"
          action={<Badge variant="brand">Append-Only Immutable</Badge>}
        />
        <DataTable
          rows={filtered}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-audit-log"
          emptyMessage="لا توجد سجلات تدقيق مطابقة."
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">كل النطاقات</option>
                <option value="tenant">نطاق الشركة</option>
                <option value="platform">نطاق المنصة</option>
              </select>
              <select
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">كل الكيانات</option>
                {entityTypes.map((et) => (
                  <option key={et} value={et}>
                    {et}
                  </option>
                ))}
              </select>
            </div>
          }
        />
      </Card>

      {selectedLog ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setSelectedLog(null)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h3 className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                  {selectedLog.action}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {selectedLog.entity_type} • {selectedLog.entity_id ?? "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre
              dir="ltr"
              className="mt-4 max-h-80 overflow-auto rounded-xl bg-slate-950 p-4 text-left font-mono text-xs text-emerald-300"
            >
              {JSON.stringify(selectedLog.metadata ?? {}, null, 2)}
            </pre>
          </div>
        </div>
      ) : null}
    </>
  );
}
