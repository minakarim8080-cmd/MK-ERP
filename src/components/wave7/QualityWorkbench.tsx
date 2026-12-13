"use client";

import { useMemo, useState, useTransition } from "react";
import { CheckCircle2, ClipboardCheck, Plus } from "lucide-react";
import {
  createQualityCheckAction,
  evaluateQualityCheckAction,
} from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  BranchRecord,
  EmployeeRecord,
  ItemRecord,
  QualityCheckRecord,
  WarehouseRecord,
} from "@/types";

const STAGE_LABELS: Record<QualityCheckRecord["check_stage"], string> = {
  incoming_shipment: "استلام مشتريات",
  in_process_mfg: "أثناء التصنيع",
  final_product: "منتج نهائي",
  return_inspection: "فحص مرتجعات",
};

const RESULT_BADGES: Record<
  QualityCheckRecord["result"],
  { label: string; variant: "emerald" | "amber" | "rose" | "slate" }
> = {
  pending: { label: "بانتظار الفحص", variant: "slate" },
  pass: { label: "مطابق (Pass)", variant: "emerald" },
  conditional: { label: "قبول مشروط", variant: "amber" },
  fail: { label: "مرفوض (Fail)", variant: "rose" },
};

interface QualityWorkbenchProps {
  checks: QualityCheckRecord[];
  items: ItemRecord[];
  warehouses: WarehouseRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  activeBranchId: string | "all";
  canManage: boolean;
}

export function QualityWorkbench({
  checks,
  items,
  warehouses,
  employees,
  branches,
  activeBranchId,
  canManage,
}: QualityWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [showCreate, setShowCreate] = useState(false);
  const [evalCheck, setEvalCheck] = useState<QualityCheckRecord | null>(null);

  // Create form
  const [branchId, setBranchId] = useState(activeBranchId !== "all" ? activeBranchId : "");
  const [stage, setStage] = useState<QualityCheckRecord["check_stage"]>("incoming_shipment");
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [whId, setWhId] = useState(warehouses[0]?.id ?? "");
  const [refDoc, setRefDoc] = useState("");
  const [sampleSize, setSampleSize] = useState("50");
  const [inspectorId, setInspectorId] = useState("");

  // Evaluate form
  const [passedQty, setPassedQty] = useState("50");
  const [failedQty, setFailedQty] = useState("0");
  const [result, setResult] = useState<"pass" | "conditional" | "fail">("pass");
  const [defectCat, setDefectCat] = useState("");
  const [capa, setCapa] = useState("");

  const kpis = useMemo(() => {
    const decided = checks.filter((c) => c.result !== "pending");
    const passed = decided.filter(
      (c) => c.result === "pass" || c.result === "conditional"
    ).length;
    const passRate = decided.length > 0 ? Math.round((passed / decided.length) * 100) : 100;
    const pending = checks.filter((c) => c.result === "pending").length;
    const failed = checks.filter((c) => c.result === "fail").length;
    const totalSamples = checks.reduce((s, c) => s + c.sample_size, 0);
    return { passRate, pending, failed, totalSamples };
  }, [checks]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createQualityCheckAction({
        branchId: branchId || null,
        checkStage: stage,
        itemId: itemId || null,
        warehouseId: whId || null,
        referenceDoc: refDoc || null,
        sampleSize: Number(sampleSize) || 1,
        inspectorEmployeeId: inspectorId || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الفتح", description: res.message, variant: "success" });
        setShowCreate(false);
        setRefDoc("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleEvaluate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalCheck) return;
    startTransition(async () => {
      const res = await evaluateQualityCheckAction({
        checkId: evalCheck.id,
        passedQty: Number(passedQty) || 0,
        failedQty: Number(failedQty) || 0,
        result,
        defectCategory: defectCat || null,
        correctiveAction: capa || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الاعتماد", description: res.message, variant: "success" });
        setEvalCheck(null);
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">نسبة المطابقة والجودة</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-emerald-600">
            {kpis.passRate}%
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">فحوصات بانتظار القرار</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-amber-600">
            {kpis.pending}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">شحنات/تشغيلات مرفوضة</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-rose-600">
            {kpis.failed}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">إجمالي العينات المفحوصة</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 dark:text-white">
            {kpis.totalSamples}
          </p>
        </Card>
      </div>

      {canManage ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            <span>فحص جودة جديد</span>
          </button>
        </div>
      ) : null}

      <Card>
        <CardHeader
          title="سجل فحوصات الجودة والإجراءات التصحيحية (CAPA)"
          subtitle="مراقبة الجودة عند الاستلام، أثناء التصنيع، وللمنتج النهائي"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="px-4 py-3 text-start">رقم الفحص</th>
                <th className="px-4 py-3 text-start">المرحلة والصنف</th>
                <th className="px-4 py-3 text-start">العينة / المقبول / المرفوض</th>
                <th className="px-4 py-3 text-start">النتيجة</th>
                <th className="px-4 py-3 text-start">CAPA / الإجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {checks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    لا توجد فحوصات جودة مسجلة بعد.
                  </td>
                </tr>
              ) : (
                checks.map((qc) => {
                  const rb = RESULT_BADGES[qc.result];
                  return (
                    <tr key={qc.id}>
                      <td className="px-4 py-3 font-mono font-bold">
                        {qc.check_number}
                        {qc.reference_doc ? (
                          <p className="text-[10px] font-normal text-slate-400">
                            مرجع: {qc.reference_doc}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {STAGE_LABELS[qc.check_stage]}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {qc.item_name_ar ? `${qc.item_sku} — ${qc.item_name_ar}` : "فحص عام"}
                          {qc.warehouse_name_ar ? ` • ${qc.warehouse_name_ar}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        عينة: {qc.sample_size}{" "}
                        <span className="text-emerald-600">(+{qc.passed_qty})</span>{" "}
                        <span className="text-rose-600">(-{qc.failed_qty})</span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={rb.variant}>{rb.label}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        {qc.corrective_action ? (
                          <p className="mb-1 text-[11px] text-slate-600">{qc.corrective_action}</p>
                        ) : null}
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEvalCheck(qc);
                              setPassedQty(String(qc.passed_qty || qc.sample_size));
                              setFailedQty(String(qc.failed_qty || 0));
                              setResult(qc.result === "pending" ? "pass" : qc.result);
                              setDefectCat(qc.defect_category ?? "");
                              setCapa(qc.corrective_action ?? "");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            <span>تقييم واعتماد</span>
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create Modal */}
      {showCreate ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold">فتح فحص جودة جديد</h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">مرحلة الفحص</label>
                  <select
                    value={stage}
                    onChange={(e) =>
                      setStage(e.target.value as QualityCheckRecord["check_stage"])
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(STAGE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">حجم العينة *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={sampleSize}
                    onChange={(e) => setSampleSize(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">الصنف</label>
                  <select
                    value={itemId}
                    onChange={(e) => setItemId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">عام</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.sku} — {it.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">المستودع</label>
                  <select
                    value={whId}
                    onChange={(e) => setWhId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">غير محدد</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">المستند المرجعي</label>
                  <input
                    type="text"
                    value={refDoc}
                    onChange={(e) => setRefDoc(e.target.value)}
                    placeholder="PO-105 / WO-12"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">المفتش</label>
                  <select
                    value={inspectorId}
                    onChange={(e) => setInspectorId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">تلقائي</option>
                    {employees.map((em) => (
                      <option key={em.id} value={em.id}>
                        {em.full_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الفرع</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">عام</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name_ar || b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-600 px-4 py-2 font-bold text-white"
                >
                  فتح الفحص
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Evaluate Modal */}
      {evalCheck ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold">
              اعتماد نتيجة الفحص {evalCheck.check_number}
            </h2>
            <form onSubmit={handleEvaluate} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">الكمية المطابقة</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={passedQty}
                    onChange={(e) => setPassedQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الكمية المرفوضة</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={failedQty}
                    onChange={(e) => setFailedQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">القرار النهائي</label>
                  <select
                    value={result}
                    onChange={(e) =>
                      setResult(e.target.value as "pass" | "conditional" | "fail")
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="pass">مطابق (Pass)</option>
                    <option value="conditional">قبول مشروط</option>
                    <option value="fail">مرفوض (Fail)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">تصنيف العيب (إن وجد)</label>
                <input
                  type="text"
                  value={defectCat}
                  onChange={(e) => setDefectCat(e.target.value)}
                  placeholder="مثال: عيب تغليف / اختلاف مقاسات"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">الإجراء التصحيحي (CAPA)</label>
                <textarea
                  rows={2}
                  value={capa}
                  onChange={(e) => setCapa(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEvalCheck(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>اعتماد النتيجة</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
