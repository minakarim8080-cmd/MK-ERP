"use client";

import { useActionState, useState, useTransition } from "react";
import { Building2, Plus, Power } from "lucide-react";
import {
  createBranchAction,
  toggleBranchStatusAction,
  type TenantActionState,
} from "@/app/actions/tenant-admin";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import type { BranchRecord } from "@/types";

const INITIAL_STATE: TenantActionState = { status: "idle", message: null };

interface BranchesManagerProps {
  branches: BranchRecord[];
  maxBranches: number;
  canManage: boolean;
}

export function BranchesManager({
  branches,
  maxBranches,
  canManage,
}: BranchesManagerProps) {
  const [state, formAction, isCreating] = useActionState(
    createBranchAction,
    INITIAL_STATE
  );
  const [toggleFeedback, setToggleFeedback] = useState<string | null>(null);
  const [isToggling, startToggle] = useTransition();

  const handleToggle = (branchId: string, nextActive: boolean) => {
    setToggleFeedback(null);
    startToggle(async () => {
      const res = await toggleBranchStatusAction(branchId, nextActive);
      setToggleFeedback(res.message);
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Dynamic Branches Table */}
      <Card className="overflow-hidden lg:col-span-8">
        <CardHeader
          title="فروع الشركة المسجّلة"
          subtitle={`المستخدم: ${branches.length} من أصل ${maxBranches} فروع متاحة في الباقة`}
          action={<Badge variant="brand">{branches.length} فروع</Badge>}
        />

        {toggleFeedback ? (
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs font-medium text-slate-700">
            {toggleFeedback}
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">الكود</th>
                <th className="px-4 py-3">اسم الفرع</th>
                <th className="px-4 py-3">الموقع</th>
                <th className="px-4 py-3">الحالة</th>
                {canManage ? <th className="px-5 py-3">إجراء</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {branches.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 5 : 4}
                    className="px-5 py-10 text-center text-xs text-slate-500"
                  >
                    لا توجد فروع مسجلة بعد.
                  </td>
                </tr>
              ) : (
                branches.map((branch) => (
                  <tr key={branch.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-800">
                      {branch.code}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {branch.name_ar || branch.name}
                        </span>
                        {branch.name_ar && branch.name_ar !== branch.name ? (
                          <span className="text-[11px] text-slate-400">
                            ({branch.name})
                          </span>
                        ) : null}
                        {branch.is_headquarters ? (
                          <Badge variant="brand">رئيسي</Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {branch.location || "—"}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={branch.is_active ? "emerald" : "slate"}>
                        {branch.is_active ? "مفعّل" : "موقوف"}
                      </Badge>
                    </td>
                    {canManage ? (
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={() =>
                            handleToggle(branch.id, !branch.is_active)
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50"
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{branch.is_active ? "إيقاف" : "تفعيل"}</span>
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Branch Form */}
      <Card className="lg:col-span-4">
        <CardHeader
          title="إضافة فرع جديد"
          subtitle="يُضاف ديناميكيًا داخل نطاق الشركة النشطة فقط"
          action={
            <Building2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
          }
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
                htmlFor="code"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                كود الفرع (فريد داخل الشركة)
              </label>
              <input
                id="code"
                name="code"
                type="text"
                required
                dir="ltr"
                placeholder="BR-04"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-sm uppercase text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
              />
            </div>

            <div>
              <label
                htmlFor="name"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                الاسم (إنجليزي / مرجعي)
              </label>
              <input
                id="name"
                name="name"
                type="text"
                required
                dir="ltr"
                placeholder="Nasr City"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
              />
            </div>

            <div>
              <label
                htmlFor="name_ar"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                الاسم بالعربية
              </label>
              <input
                id="name_ar"
                name="name_ar"
                type="text"
                placeholder="فرع مدينة نصر"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
              />
            </div>

            <div>
              <label
                htmlFor="location"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                العنوان / الموقع (اختياري)
              </label>
              <input
                id="location"
                name="location"
                type="text"
                placeholder="القاهرة — مدينة نصر"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                name="is_headquarters"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              />
              <span>تعيين كفرع رئيسي (Headquarters)</span>
            </label>

            <button
              type="submit"
              disabled={isCreating || branches.length >= maxBranches}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{isCreating ? "جاري الإضافة..." : "إنشاء الفرع"}</span>
            </button>
          </form>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            تتطلب إضافة الفروع صلاحية{" "}
            <code className="font-mono">branches.manage</code>.
          </div>
        )}
      </Card>
    </div>
  );
}
