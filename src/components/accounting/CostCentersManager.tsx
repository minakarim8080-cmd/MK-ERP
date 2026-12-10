"use client";

import { useActionState, useState, useTransition } from "react";
import { PieChart, Plus, Power } from "lucide-react";
import {
  createCostCenterAction,
  toggleCostCenterStatusAction,
  type AccountingActionState,
} from "@/app/actions/accounting";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type { CostCenterAnalysisRow, CostCenterRecord } from "@/types";

const INITIAL_STATE: AccountingActionState = { status: "idle", message: null };

interface CostCentersManagerProps {
  costCenters: CostCenterRecord[];
  analysis: CostCenterAnalysisRow[];
  currencyCode: string;
  canManage: boolean;
}

export function CostCentersManager({
  costCenters,
  analysis,
  currencyCode,
  canManage,
}: CostCentersManagerProps) {
  const [state, formAction, isCreating] = useActionState(
    createCostCenterAction,
    INITIAL_STATE
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isToggling, startToggle] = useTransition();

  const analysisById = new Map(analysis.map((row) => [row.cost_center_id, row]));

  const handleToggle = (id: string, nextActive: boolean) => {
    setFeedback(null);
    startToggle(async () => {
      const res = await toggleCostCenterStatusAction(id, nextActive);
      setFeedback(res.message);
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <Card className="overflow-hidden xl:col-span-8">
        <CardHeader
          title="دليل وتحليل مراكز التكلفة"
          subtitle="مراكز التكلفة بُعد تحليلي مستقل عن الفروع وتُحسب أرصدتها من القيود المرحّلة"
          action={<Badge variant="brand">{costCenters.length} مركز</Badge>}
        />

        {feedback ? (
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs text-slate-700">
            {feedback}
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">الكود</th>
                <th className="px-4 py-3">مركز التكلفة</th>
                <th className="px-4 py-3">إجمالي المدين</th>
                <th className="px-4 py-3">إجمالي الدائن</th>
                <th className="px-4 py-3">صافي الحركة</th>
                <th className="px-4 py-3">الحالة</th>
                {canManage ? <th className="px-5 py-3">إجراء</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {costCenters.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 7 : 6}
                    className="px-5 py-10 text-center text-xs text-slate-500"
                  >
                    لا توجد مراكز تكلفة مسجّلة حتى الآن.
                  </td>
                </tr>
              ) : (
                costCenters.map((cc) => {
                  const stat = analysisById.get(cc.id);
                  return (
                    <tr key={cc.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-bold text-slate-800">
                        {cc.code}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-slate-900">
                          {cc.name_ar}
                        </p>
                        <p className="text-[11px] text-slate-400">{cc.name_en}</p>
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-slate-800">
                        {formatMoney(stat?.total_debit ?? 0, currencyCode)}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-slate-800">
                        {formatMoney(stat?.total_credit ?? 0, currencyCode)}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold tabular-nums text-slate-900">
                        {formatMoney(stat?.net_movement ?? 0, currencyCode)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={cc.is_active ? "emerald" : "slate"}>
                          {cc.is_active ? "نشط" : "موقوف"}
                        </Badge>
                      </td>
                      {canManage ? (
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => handleToggle(cc.id, !cc.is_active)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>{cc.is_active ? "إيقاف" : "تفعيل"}</span>
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="xl:col-span-4">
        <CardHeader
          title="إضافة مركز تكلفة جديد"
          subtitle="يمكن ربطه بسطور القيود اليومية بشكل مستقل عن الفروع"
          action={<PieChart className="h-4 w-4 text-brand-600" />}
        />

        {canManage ? (
          <form action={formAction} className="space-y-4 p-5">
            {state.message ? (
              <div
                role="status"
                className={
                  state.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                }
              >
                {state.message}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="cc-code"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                كود مركز التكلفة
              </label>
              <input
                id="cc-code"
                name="code"
                type="text"
                required
                dir="ltr"
                placeholder="CC-OPS"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm uppercase text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cc-name-ar"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                الاسم بالعربية
              </label>
              <input
                id="cc-name-ar"
                name="name_ar"
                type="text"
                required
                placeholder="التشغيل والإدارة"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cc-name-en"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                الاسم بالإنجليزية
              </label>
              <input
                id="cc-name-en"
                name="name_en"
                type="text"
                required
                dir="ltr"
                placeholder="Operations & Admin"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cc-desc"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                وصف (اختياري)
              </label>
              <textarea
                id="cc-desc"
                name="description"
                rows={2}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{isCreating ? "جاري الإنشاء..." : "إنشاء مركز التكلفة"}</span>
            </button>
          </form>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            تتطلب إضافة مراكز التكلفة صلاحية{" "}
            <code className="font-mono">accounting.cost_centers.manage</code>.
          </div>
        )}
      </Card>
    </div>
  );
}
