import Link from "next/link";
import { Building2, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import type { BranchRecord } from "@/types";

interface BranchPerformanceProps {
  branches: BranchRecord[];
  activeBranchId: string | "all";
  canManageBranches: boolean;
}

export function BranchPerformance({
  branches,
  activeBranchId,
  canManageBranches,
}: BranchPerformanceProps) {
  return (
    <Card>
      <CardHeader
        title="فروع الشركة النشطة"
        subtitle="الفروع المحمّلة ديناميكيًا من قاعدة البيانات وفق صلاحياتك"
        action={
          canManageBranches ? (
            <Link
              href="/settings/branches"
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-50"
            >
              إدارة الفروع
            </Link>
          ) : (
            <Badge variant="slate">{branches.length} فرع</Badge>
          )
        }
      />

      {branches.length === 0 ? (
        <div className="px-5 py-8 text-center text-xs text-slate-500">
          لا توجد فروع مسجلة حاليًا لهذه الشركة.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {branches.map((branch) => {
            const isSelected = activeBranchId === branch.id;
            return (
              <div
                key={branch.id}
                className="flex items-start justify-between gap-3 px-5 py-3.5"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {branch.name_ar || branch.name}
                      </p>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                        {branch.code}
                      </span>
                      {branch.is_headquarters ? (
                        <Badge variant="brand">رئيسي</Badge>
                      ) : null}
                      {isSelected ? <Badge variant="emerald">نشط</Badge> : null}
                    </div>
                    {branch.location ? (
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{branch.location}</span>
                      </p>
                    ) : null}
                  </div>
                </div>

                <Badge variant={branch.is_active ? "emerald" : "slate"}>
                  {branch.is_active ? "مفعّل" : "موقوف"}
                </Badge>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
