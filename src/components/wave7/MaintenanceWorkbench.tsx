"use client";

import { useMemo, useState, useTransition } from "react";
import { CheckCircle2, Plus, Wrench } from "lucide-react";
import {
  createMaintenanceRequestAction,
  updateMaintenanceRequestStatusAction,
  upsertMaintenanceEquipmentAction,
} from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  BranchRecord,
  EmployeeRecord,
  MaintenanceEquipmentCategory,
  MaintenanceEquipmentRecord,
  MaintenanceRequestRecord,
} from "@/types";

const EQ_CAT_LABELS: Record<MaintenanceEquipmentCategory, string> = {
  production_line: "خط إنتاج / ماكينة",
  vehicle: "سيارة / أسطول نقل",
  hvac_power: "تكييف ومولدات",
  it_hardware: "أجهزة وتقنية معلومات",
  other: "أخرى",
};

const REQ_STATUS: Record<
  string,
  { label: string; variant: "emerald" | "amber" | "rose" | "slate" | "brand" }
> = {
  new: { label: "جديد", variant: "amber" },
  in_progress: { label: "جاري الإصلاح", variant: "brand" },
  repaired: { label: "تم الإصلاح", variant: "emerald" },
  scrap: { label: "تكهين / خارج الخدمة", variant: "rose" },
};

const EQ_STATUS: Record<
  string,
  { label: string; variant: "emerald" | "amber" | "rose" }
> = {
  operational: { label: "قيد التشغيل", variant: "emerald" },
  under_maintenance: { label: "تحت الصيانة", variant: "amber" },
  out_of_service: { label: "خارج الخدمة", variant: "rose" },
};

interface MaintenanceWorkbenchProps {
  equipment: MaintenanceEquipmentRecord[];
  requests: MaintenanceRequestRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  assets: Array<{ id: string; asset_code: string; name_ar: string }>;
  workCenters: Array<{ id: string; code: string; name_ar: string }>;
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
}

export function MaintenanceWorkbench({
  equipment,
  requests,
  employees,
  branches,
  assets,
  workCenters,
  currencyCode,
  activeBranchId,
  canManage,
}: MaintenanceWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"requests" | "equipment">("requests");
  const [showReqModal, setShowReqModal] = useState(false);
  const [showEqModal, setShowEqModal] = useState(false);
  const [closingReq, setClosingReq] = useState<MaintenanceRequestRecord | null>(null);

  // Request Form
  const [reqEqId, setReqEqId] = useState(equipment[0]?.id ?? "");
  const [reqType, setReqType] = useState<"preventive" | "corrective" | "emergency">("corrective");
  const [reqPrio, setReqPrio] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [reqSubj, setReqSubj] = useState("");
  const [reqDesc, setReqDesc] = useState("");
  const [reqEmpId, setReqEmpId] = useState("");
  const [reqDate, setReqDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Equipment Form
  const [eqCode, setEqCode] = useState("");
  const [eqName, setEqName] = useState("");
  const [eqCat, setEqCat] = useState<MaintenanceEquipmentCategory>("production_line");
  const [eqSerial, setEqSerial] = useState("");
  const [eqBranch, setEqBranch] = useState(activeBranchId !== "all" ? activeBranchId : "");
  const [eqAssetId, setEqAssetId] = useState("");
  const [eqWcId, setEqWcId] = useState("");
  const [eqInterval, setEqInterval] = useState("90");

  // Close Form
  const [closeStatus, setCloseStatus] = useState<"repaired" | "scrap">("repaired");
  const [closeDowntime, setCloseDowntime] = useState("2");
  const [closeCost, setCloseCost] = useState("0");
  const [closeNotes, setCloseNotes] = useState("");

  const kpis = useMemo(() => {
    const operational = equipment.filter((e) => e.status === "operational").length;
    const underMaint = equipment.filter((e) => e.status === "under_maintenance").length;
    const openReqs = requests.filter(
      (r) => r.status === "new" || r.status === "in_progress"
    ).length;
    const totalCost = requests.reduce((acc, r) => acc + r.spare_parts_cost, 0);
    return { operational, underMaint, openReqs, totalCost };
  }, [equipment, requests]);

  const handleSaveEquipment = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertMaintenanceEquipmentAction({
        branchId: eqBranch || null,
        code: eqCode || null,
        nameAr: eqName,
        category: eqCat,
        serialNumber: eqSerial || null,
        fixedAssetId: eqAssetId || null,
        workCenterId: eqWcId || null,
        intervalDays: Number(eqInterval) || 90,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        setShowEqModal(false);
        setEqCode("");
        setEqName("");
        setEqSerial("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleCreateRequest = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createMaintenanceRequestAction({
        equipmentId: reqEqId,
        maintenanceType: reqType,
        priority: reqPrio,
        subject: reqSubj,
        description: reqDesc || null,
        assignedEmployeeId: reqEmpId || null,
        scheduledDate: reqDate,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الإنشاء", description: res.message, variant: "success" });
        setShowReqModal(false);
        setReqSubj("");
        setReqDesc("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleStartRepair = (id: string) => {
    startTransition(async () => {
      const res = await updateMaintenanceRequestStatusAction({
        requestId: id,
        status: "in_progress",
      });
      if (res.status === "success") {
        pushToast({ title: "تم البدء", description: res.message, variant: "info" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleCompleteRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingReq) return;
    startTransition(async () => {
      const res = await updateMaintenanceRequestStatusAction({
        requestId: closingReq.id,
        status: closeStatus,
        downtimeHours: Number(closeDowntime) || 0,
        sparePartsCost: Number(closeCost) || 0,
        resolutionNotes: closeNotes || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الإغلاق", description: res.message, variant: "success" });
        setClosingReq(null);
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">معدات قيد التشغيل</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-emerald-600">
            {kpis.operational}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">تحت الصيانة حاليًا</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-amber-600">
            {kpis.underMaint}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">طلبات الصيانة المفتوحة</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-brand-700 dark:text-brand-300">
            {kpis.openReqs}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">إجمالي تكلفة قطع الغيار</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 dark:text-white">
            {formatMoney(kpis.totalCost, currencyCode)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab("requests")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              tab === "requests" ? "bg-brand-600 text-white" : "text-slate-600"
            }`}
          >
            طلبات الصيانة ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("equipment")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              tab === "equipment" ? "bg-brand-600 text-white" : "text-slate-600"
            }`}
          >
            سجل المعدات ({equipment.length})
          </button>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowEqModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Wrench className="h-3.5 w-3.5 text-sky-600" />
              <span>تسجيل معدة جديدة</span>
            </button>
            <button
              type="button"
              disabled={equipment.length === 0}
              onClick={() => {
                setReqEqId(equipment[0]?.id ?? "");
                setShowReqModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>أمر صيانة جديد</span>
            </button>
          </div>
        ) : null}
      </div>

      {tab === "requests" ? (
        <Card>
          <CardHeader
            title="أوامر الصيانة الوقائية والطارئة"
            subtitle="تتبع حالة الإصلاح وساعات التوقف وتحديث موعد الصيانة القادم تلقائيًا"
          />
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-start">رقم الطلب</th>
                  <th className="px-4 py-3 text-start">المعدة والعطل</th>
                  <th className="px-4 py-3 text-start">النوع والأولوية</th>
                  <th className="px-4 py-3 text-start">التكلفة / التوقف</th>
                  <th className="px-4 py-3 text-start">الحالة</th>
                  <th className="px-4 py-3 text-start">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {requests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      لا توجد طلبات صيانة بعد. سجّل معدة أولًا ثم افتح أمر صيانة.
                    </td>
                  </tr>
                ) : (
                  requests.map((r) => {
                    const st = REQ_STATUS[r.status] ?? {
                      label: r.status,
                      variant: "slate" as const,
                    };
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-mono font-bold">{r.request_number}</td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900 dark:text-white">{r.subject}</p>
                          <p className="text-[11px] text-slate-500">
                            {r.equipment_code} — {r.equipment_name_ar}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-semibold">
                            {r.maintenance_type === "preventive"
                              ? "وقائية"
                              : r.maintenance_type === "emergency"
                                ? "طارئة"
                                : "علاجية"}
                          </span>
                          <p className="text-[11px] text-slate-400">
                            المجدول: {r.scheduled_date}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          {formatMoney(r.spare_parts_cost, currencyCode)}
                          <p className="text-[11px] text-slate-400">{r.downtime_hours} ساعة توقف</p>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          {canManage && r.status === "new" ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleStartRepair(r.id)}
                              className="me-1 rounded-lg bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                            >
                              بدء الإصلاح
                            </button>
                          ) : null}
                          {canManage &&
                          (r.status === "new" || r.status === "in_progress") ? (
                            <button
                              type="button"
                              onClick={() => {
                                setClosingReq(r);
                                setCloseStatus("repaired");
                                setCloseDowntime(String(r.downtime_hours || 2));
                                setCloseCost(String(r.spare_parts_cost || 0));
                                setCloseNotes("");
                              }}
                              className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                            >
                              إغلاق وإتمام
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
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {equipment.length === 0 ? (
            <Card className="col-span-full p-10 text-center text-xs text-slate-400">
              لا توجد معدات مسجلة بعد.
            </Card>
          ) : (
            equipment.map((eq) => {
              const st = EQ_STATUS[eq.status] ?? {
                label: eq.status,
                variant: "amber" as const,
              };
              return (
                <Card key={eq.id} className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-bold text-sky-600">
                        {eq.equipment_code}
                      </span>
                      <h3 className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                        {eq.name_ar}
                      </h3>
                    </div>
                    <Badge variant={st.variant}>{st.label}</Badge>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {EQ_CAT_LABELS[eq.category]}
                    {eq.serial_number ? ` • S/N: ${eq.serial_number}` : ""}
                  </p>
                  <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800">
                    <p>دورية الصيانة: كل {eq.maintenance_interval_days} يوم</p>
                    <p>الصيانة القادمة: {eq.next_maintenance_date ?? "غير محدد"}</p>
                    {eq.asset_name_ar ? <p>الأصل الثابت: {eq.asset_name_ar}</p> : null}
                    {eq.work_center_name_ar ? <p>مركز العمل: {eq.work_center_name_ar}</p> : null}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Equipment Modal */}
      {showEqModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold">تسجيل معدة / ماكينة جديدة</h2>
            <form onSubmit={handleSaveEquipment} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">الكود (تلقائي إذا ترك فارغًا)</label>
                  <input
                    type="text"
                    value={eqCode}
                    onChange={(e) => setEqCode(e.target.value)}
                    placeholder="MCH-01"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">التصنيف</label>
                  <select
                    value={eqCat}
                    onChange={(e) => setEqCat(e.target.value as MaintenanceEquipmentCategory)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(EQ_CAT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">اسم المعدة بالعربية *</label>
                <input
                  required
                  type="text"
                  value={eqName}
                  onChange={(e) => setEqName(e.target.value)}
                  placeholder="مثال: ماكينة خياطة صناعية خط 1"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">الرقم التسلسلي</label>
                  <input
                    type="text"
                    value={eqSerial}
                    onChange={(e) => setEqSerial(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">دورية الصيانة (أيام)</label>
                  <input
                    type="number"
                    min="1"
                    value={eqInterval}
                    onChange={(e) => setEqInterval(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold">الفرع</label>
                  <select
                    value={eqBranch}
                    onChange={(e) => setEqBranch(e.target.value)}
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
                <div>
                  <label className="mb-1 block font-semibold">ربط بأصل ثابت</label>
                  <select
                    value={eqAssetId}
                    onChange={(e) => setEqAssetId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">بدون</option>
                    {assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.asset_code} — {a.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">ربط بمركز عمل</label>
                  <select
                    value={eqWcId}
                    onChange={(e) => setEqWcId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">بدون</option>
                    {workCenters.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEqModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-700 px-4 py-2 font-bold text-white"
                >
                  حفظ المعدة
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Maintenance Request Modal */}
      {showReqModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold">فتح أمر صيانة جديد</h2>
            <form onSubmit={handleCreateRequest} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">المعدة *</label>
                <select
                  required
                  value={reqEqId}
                  onChange={(e) => setReqEqId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  {equipment.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.equipment_code} — {eq.name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">النوع</label>
                  <select
                    value={reqType}
                    onChange={(e) =>
                      setReqType(e.target.value as "preventive" | "corrective" | "emergency")
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="preventive">وقائية</option>
                    <option value="corrective">علاجية</option>
                    <option value="emergency">طارئة</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الأولوية</label>
                  <select
                    value={reqPrio}
                    onChange={(e) =>
                      setReqPrio(e.target.value as "low" | "medium" | "high" | "critical")
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="low">منخفضة</option>
                    <option value="medium">متوسطة</option>
                    <option value="high">عالية</option>
                    <option value="critical">حرجة</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">التاريخ</label>
                  <input
                    type="date"
                    value={reqDate}
                    onChange={(e) => setReqDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">وصف العطل / المهمة *</label>
                <input
                  required
                  type="text"
                  value={reqSubj}
                  onChange={(e) => setReqSubj(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">الفني المسؤول</label>
                <select
                  value={reqEmpId}
                  onChange={(e) => setReqEmpId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">غير محدد</option>
                  {employees.map((em) => (
                    <option key={em.id} value={em.id}>
                      {em.full_name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReqModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-600 px-4 py-2 font-bold text-white"
                >
                  إنشاء الأمر
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Close Maintenance Request Modal */}
      {closingReq ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold">
              إغلاق أمر الصيانة {closingReq.request_number}
            </h2>
            <form onSubmit={handleCompleteRequest} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">النتيجة النهائية</label>
                <select
                  value={closeStatus}
                  onChange={(e) => setCloseStatus(e.target.value as "repaired" | "scrap")}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="repaired">تم الإصلاح (تعود للتشغيل)</option>
                  <option value="scrap">تكهين (خارج الخدمة)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">ساعات التوقف</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={closeDowntime}
                    onChange={(e) => setCloseDowntime(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">تكلفة قطع الغيار</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={closeCost}
                    onChange={(e) => setCloseCost(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">تقرير الصيانة</label>
                <textarea
                  rows={2}
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClosingReq(null)}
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
                  <span>حفظ وإغلاق</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
