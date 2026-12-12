"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Boxes,
  CheckCircle2,
  Factory,
  FileCheck2,
  Layers,
  Play,
  Plus,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  cancelWorkOrderAction,
  completeWorkOrderAction,
  createWorkOrderAction,
  issueWorkOrderMaterialsAction,
  upsertBomAction,
  upsertWorkCenterAction,
} from "@/app/actions/manufacturing";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  ItemRecord,
  MrpBomRecord,
  MrpWorkCenterRecord,
  MrpWorkOrderMaterialRecord,
  MrpWorkOrderRecord,
  WarehouseRecord,
  WorkOrderStatus,
} from "@/types";

const WO_STATUS_META: Record<
  WorkOrderStatus,
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: "مسودة", variant: "slate" },
  released: { label: "مُصدر للتنفيذ", variant: "brand" },
  materials_issued: { label: "تحت التشغيل (WIP)", variant: "amber" },
  completed: { label: "مكتمل التصنيع", variant: "emerald" },
  cancelled: { label: "ملغى", variant: "rose" },
};

interface ManufacturingWorkbenchProps {
  workCenters: MrpWorkCenterRecord[];
  boms: MrpBomRecord[];
  workOrders: MrpWorkOrderRecord[];
  items: ItemRecord[];
  warehouses: WarehouseRecord[];
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  canPost: boolean;
  isTenantWritable: boolean;
}

export function ManufacturingWorkbench({
  workCenters,
  boms,
  workOrders,
  items,
  warehouses,
  accounts,
  branches,
  costCenters,
  currencyCode,
  activeBranchId,
  canManage,
  canPost,
  isTenantWritable,
}: ManufacturingWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"orders" | "boms" | "centers">("orders");
  const [selectedWoId, setSelectedWoId] = useState<string>(
    workOrders[0]?.id ?? ""
  );

  const stockedItems = useMemo(
    () => items.filter((i) => i.is_active && i.item_type === "stocked"),
    [items]
  );
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "asset"),
    [accounts]
  );

  // Work Center Drawer
  const [wcOpen, setWcOpen] = useState(false);
  const [wcCode, setWcCode] = useState("WC-01");
  const [wcNameAr, setWcNameAr] = useState("");
  const [wcBranchId, setWcBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : ""
  );
  const [wcCcId, setWcCcId] = useState("");
  const [wcLaborRate, setWcLaborRate] = useState(50);
  const [wcOhRate, setWcOhRate] = useState(30);
  const [wcCapHours, setWcCapHours] = useState(8);

  // BOM Builder Drawer
  const [bomOpen, setBomOpen] = useState(false);
  const [bomCode, setBomCode] = useState("BOM-001");
  const [bomNameAr, setBomNameAr] = useState("");
  const [bomFinishedItemId, setBomFinishedItemId] = useState(
    stockedItems[0]?.id ?? ""
  );
  const [bomWcId, setBomWcId] = useState(workCenters[0]?.id ?? "");
  const [bomOutputQty, setBomOutputQty] = useState(1);
  const [bomHours, setBomHours] = useState(2);
  const [bomLines, setBomLines] = useState<
    Array<{ component_item_id: string; qty_per_batch: number; scrap_percent: number }>
  >([
    {
      component_item_id: stockedItems[1]?.id ?? stockedItems[0]?.id ?? "",
      qty_per_batch: 1,
      scrap_percent: 0,
    },
  ]);

  // Work Order Drawer
  const [woOpen, setWoOpen] = useState(false);
  const [woBranchId, setWoBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : (branches[0]?.id ?? "")
  );
  const [woCcId, setWoCcId] = useState("");
  const [woBomId, setWoBomId] = useState(boms[0]?.id ?? "");
  const [woNumber, setWoNumber] = useState(
    `WO-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-01`
  );
  const [woDate, setWoDate] = useState(new Date().toISOString().slice(0, 10));
  const [woPlannedQty, setWoPlannedQty] = useState(10);
  const [woRawWhId, setWoRawWhId] = useState(warehouses[0]?.id ?? "");
  const [woFgWhId, setWoFgWhId] = useState(warehouses[0]?.id ?? "");
  const [woWipGl, setWoWipGl] = useState(assetAccounts[0]?.id ?? "");
  const [woOhGl, setWoOhGl] = useState(accounts[0]?.id ?? "");
  const [woFgGl, setWoFgGl] = useState("");
  const [woNotes, setWoNotes] = useState("");

  // Completion Modal
  const [completeWo, setCompleteWo] = useState<MrpWorkOrderRecord | null>(null);
  const [compDate, setCompDate] = useState(new Date().toISOString().slice(0, 10));
  const [compQty, setCompQty] = useState(0);
  const [compLabor, setCompLabor] = useState(0);
  const [compOh, setCompOh] = useState(0);
  const [compLot, setCompLot] = useState("");
  const [compExpiry, setCompExpiry] = useState("");

  const selectedWo = useMemo(
    () => workOrders.find((w) => w.id === selectedWoId) ?? workOrders[0] ?? null,
    [workOrders, selectedWoId]
  );

  const kpis = useMemo(() => {
    const activeCount = workOrders.filter(
      (w) => w.status === "released" || w.status === "materials_issued"
    ).length;
    const wipValue = workOrders
      .filter((w) => w.status === "materials_issued")
      .reduce((s, w) => s + w.actual_material_cost, 0);
    const completedQty = workOrders
      .filter((w) => w.status === "completed")
      .reduce((s, w) => s + w.produced_qty, 0);
    const completedCost = workOrders
      .filter((w) => w.status === "completed")
      .reduce((s, w) => s + w.total_production_cost, 0);
    return { activeCount, wipValue, completedQty, completedCost };
  }, [workOrders]);

  const handleSaveWorkCenter = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertWorkCenterAction({
        code: wcCode,
        nameAr: wcNameAr,
        branchId: wcBranchId || null,
        costCenterId: wcCcId || null,
        hourlyLaborRate: wcLaborRate,
        hourlyOverheadRate: wcOhRate,
        capacityHoursPerDay: wcCapHours,
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setWcOpen(false);
        setWcNameAr("");
      }
    });
  };

  const handleSaveBom = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertBomAction({
        code: bomCode,
        nameAr: bomNameAr,
        finishedItemId: bomFinishedItemId,
        defaultWorkCenterId: bomWcId || null,
        outputQty: bomOutputQty,
        routingHours: bomHours,
        lines: bomLines,
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setBomOpen(false);
        setBomNameAr("");
      }
    });
  };

  const handleCreateWo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!woBranchId || !woBomId || !woRawWhId || !woFgWhId || !woWipGl) {
      pushToast({
        title: "بيانات ناقصة",
        description: "يرجى استكمال الفرع وقائمة المواد والمستودعات وحساب WIP.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await createWorkOrderAction({
        branchId: woBranchId,
        bomId: woBomId,
        woNumber,
        orderDate: woDate,
        plannedQty: woPlannedQty,
        rawWarehouseId: woRawWhId,
        finishedWarehouseId: woFgWhId,
        wipGlAccountId: woWipGl,
        overheadAppliedGlAccountId: woOhGl || null,
        finishedGoodsGlAccountId: woFgGl || null,
        costCenterId: woCcId || null,
        notes: woNotes,
      });
      pushToast({
        title: res.status === "success" ? "تم الإصدار" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success" && res.data?.id) {
        setSelectedWoId(res.data.id);
        setWoOpen(false);
      }
    });
  };

  const handleIssueMaterials = (woId: string) => {
    startTransition(async () => {
      const res = await issueWorkOrderMaterialsAction(
        woId,
        new Date().toISOString().slice(0, 10)
      );
      pushToast({
        title: res.status === "success" ? "تم صرف الخامات" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const openCompleteModal = (wo: MrpWorkOrderRecord) => {
    const bom = boms.find((b) => b.id === wo.bom_id);
    const wc = workCenters.find((w) => w.id === wo.work_center_id);
    const estHours = (bom?.routing_hours ?? 0) * (wo.planned_qty / (bom?.output_qty || 1));
    setCompleteWo(wo);
    setCompQty(wo.planned_qty);
    setCompLabor(wc ? Math.round(estHours * wc.hourly_labor_rate * 100) / 100 : 0);
    setCompOh(wc ? Math.round(estHours * wc.hourly_overhead_rate * 100) / 100 : 0);
    setCompLot("");
    setCompExpiry("");
  };

  const handleCompleteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeWo) return;
    startTransition(async () => {
      const res = await completeWorkOrderAction({
        workOrderId: completeWo.id,
        completionDate: compDate,
        actualQty: compQty,
        actualLaborCost: compLabor,
        actualOverheadCost: compOh,
        lotNumber: compLot,
        expiryDate: compExpiry,
      });
      pushToast({
        title: res.status === "success" ? "تم استلام الإنتاج" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setCompleteWo(null);
    });
  };

  const handleCancelWo = (woId: string) => {
    startTransition(async () => {
      const res = await cancelWorkOrderAction(woId);
      pushToast({
        title: res.status === "success" ? "تم الإلغاء" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const materialColumns: DataTableColumn<MrpWorkOrderMaterialRecord>[] = [
    {
      id: "item",
      header: "الخامة / المكون",
      accessor: (r) => `${r.component_sku ?? ""} ${r.component_name_ar ?? ""}`,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold">{r.component_name_ar}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.component_sku}</p>
        </div>
      ),
    },
    {
      id: "planned",
      header: "الكمية المطلوبة (شامل الهالك)",
      accessor: (r) => r.planned_qty,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {formatAmountOnly(r.planned_qty)}
        </span>
      ),
    },
    {
      id: "issued",
      header: "الكمية المنصرفة فعليًا",
      accessor: (r) => r.issued_qty,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {formatAmountOnly(r.issued_qty)}
        </span>
      ),
    },
    {
      id: "unit_cost",
      header: "تكلفة الوحدة (FIFO/WAC)",
      accessor: (r) => r.unit_cost,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {formatMoney(r.unit_cost, currencyCode)}
        </span>
      ),
    },
    {
      id: "total_cost",
      header: "إجمالي التكلفة",
      accessor: (r) => r.total_cost,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums">
          {formatMoney(r.total_cost, currencyCode)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium text-slate-500">أوامر الإنتاج قيد التنفيذ</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.activeCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">رصيد الإنتاج تحت التشغيل (WIP)</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {formatMoney(kpis.wipValue, currencyCode)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">إجمالي الوحدات تامة الصنع</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-brand-700 dark:text-brand-400">
            {formatAmountOnly(kpis.completedQty)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">إجمالي تكلفة الإنتاج المكتمل</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(kpis.completedCost, currencyCode)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("orders")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
              tab === "orders"
                ? "bg-brand-700 text-white"
                : "border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            <Factory className="h-4 w-4" />
            <span>أوامر الإنتاج ({workOrders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("boms")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
              tab === "boms"
                ? "bg-brand-700 text-white"
                : "border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>قوائم المواد BOM ({boms.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("centers")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
              tab === "centers"
                ? "bg-brand-700 text-white"
                : "border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            <Boxes className="h-4 w-4" />
            <span>مراكز العمل ({workCenters.length})</span>
          </button>
        </div>

        {canManage && isTenantWritable ? (
          <div className="flex flex-wrap items-center gap-2">
            {tab === "centers" ? (
              <button
                type="button"
                onClick={() => setWcOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة مركز عمل</span>
              </button>
            ) : null}
            {tab === "boms" ? (
              <button
                type="button"
                onClick={() => setBomOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة قائمة مواد (BOM)</span>
              </button>
            ) : null}
            {tab === "orders" ? (
              <button
                type="button"
                onClick={() => setWoOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" />
                <span>إصدار أمر إنتاج جديد</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {tab === "centers" ? (
        <div className="space-y-4">
          {wcOpen ? (
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">تعريف مركز عمل / خط إنتاج</h3>
                <button type="button" onClick={() => setWcOpen(false)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <form onSubmit={handleSaveWorkCenter} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input type="text" required value={wcCode} onChange={(e) => setWcCode(e.target.value)} placeholder="كود المركز (WC-01)" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                <input type="text" required value={wcNameAr} onChange={(e) => setWcNameAr(e.target.value)} placeholder="اسم خط الإنتاج بالعربية *" className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
                <select value={wcBranchId} onChange={(e) => setWcBranchId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                  <option value="">كل الفروع</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name_ar || b.name}</option>
                  ))}
                </select>
                <select value={wcCcId} onChange={(e) => setWcCcId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                  <option value="">مركز التكلفة (اختياري)</option>
                  {costCenters.map((cc) => (
                    <option key={cc.id} value={cc.id}>{cc.code} — {cc.name_ar}</option>
                  ))}
                </select>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">أجر العمالة / ساعة</label>
                  <input type="number" step="0.01" min="0" value={wcLaborRate} onChange={(e) => setWcLaborRate(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">التكاليف غير المباشرة / ساعة</label>
                  <input type="number" step="0.01" min="0" value={wcOhRate} onChange={(e) => setWcOhRate(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">طاقة التشغيل اليومية (ساعة)</label>
                  <input type="number" step="0.5" min="1" value={wcCapHours} onChange={(e) => setWcCapHours(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div className="flex items-end">
                  <button type="submit" disabled={isPending} className="w-full rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
                    {isPending ? "حفظ..." : "حفظ مركز العمل"}
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 text-start">الكود</th>
                    <th className="py-2 text-start">المركز / الخط</th>
                    <th className="py-2 text-start">الفرع / مركز التكلفة</th>
                    <th className="py-2 text-end">العمالة/س</th>
                    <th className="py-2 text-end">الإضافي/س</th>
                    <th className="py-2 text-end">الطاقة اليومية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {workCenters.length === 0 ? (
                    <tr><td colSpan={6} className="py-8 text-center text-slate-400">لا توجد مراكز عمل معرفة بعد.</td></tr>
                  ) : workCenters.map((wc) => (
                    <tr key={wc.id}>
                      <td className="py-2 font-mono font-semibold">{wc.code}</td>
                      <td className="py-2 font-medium">{wc.name_ar}</td>
                      <td className="py-2 text-slate-500">{wc.branch_name ?? "عام"} • {wc.cost_center_name_ar ?? "—"}</td>
                      <td className="py-2 text-end font-mono">{formatMoney(wc.hourly_labor_rate, currencyCode)}</td>
                      <td className="py-2 text-end font-mono">{formatMoney(wc.hourly_overhead_rate, currencyCode)}</td>
                      <td className="py-2 text-end font-mono">{wc.capacity_hours_per_day} س</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "boms" ? (
        <div className="space-y-4">
          {bomOpen ? (
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">إعداد قائمة مواد قياسية (Bill of Materials)</h3>
                <button type="button" onClick={() => setBomOpen(false)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <form onSubmit={handleSaveBom} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input type="text" required value={bomCode} onChange={(e) => setBomCode(e.target.value)} placeholder="كود BOM *" className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                  <input type="text" required value={bomNameAr} onChange={(e) => setBomNameAr(e.target.value)} placeholder="اسم الوصفة / التركيبة بالعربية *" className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
                  <select value={bomFinishedItemId} onChange={(e) => setBomFinishedItemId(e.target.value)} required className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <option value="">اختر المنتج التام *</option>
                    {stockedItems.map((it) => (
                      <option key={it.id} value={it.id}>{it.sku} — {it.name_ar}</option>
                    ))}
                  </select>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">كمية الخرج القياسية للدفعة</label>
                    <input type="number" step="0.01" min="0.01" required value={bomOutputQty} onChange={(e) => setBomOutputQty(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">ساعات التشغيل القياسية</label>
                    <input type="number" step="0.25" min="0" value={bomHours} onChange={(e) => setBomHours(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">مركز العمل الافتراضي</label>
                    <select value={bomWcId} onChange={(e) => setBomWcId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                      <option value="">اختياري</option>
                      {workCenters.map((wc) => (
                        <option key={wc.id} value={wc.id}>{wc.code} — {wc.name_ar}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">المواد الخام والمكونات</span>
                    <button
                      type="button"
                      onClick={() =>
                        setBomLines((prev) => [
                          ...prev,
                          { component_item_id: stockedItems[0]?.id ?? "", qty_per_batch: 1, scrap_percent: 0 },
                        ])
                      }
                      className="text-xs font-semibold text-brand-700 hover:underline"
                    >
                      + إضافة خامة
                    </button>
                  </div>
                  {bomLines.map((line, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <select
                        value={line.component_item_id}
                        onChange={(e) =>
                          setBomLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, component_item_id: e.target.value } : l))
                          )
                        }
                        className="sm:col-span-6 rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        {stockedItems.map((it) => (
                          <option key={it.id} value={it.id}>{it.sku} — {it.name_ar}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        value={line.qty_per_batch}
                        onChange={(e) =>
                          setBomLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, qty_per_batch: Number(e.target.value) } : l))
                          )
                        }
                        placeholder="الكمية"
                        className="sm:col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={line.scrap_percent}
                        onChange={(e) =>
                          setBomLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, scrap_percent: Number(e.target.value) } : l))
                          )
                        }
                        placeholder="% هالك"
                        className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                      {bomLines.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setBomLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="sm:col-span-1 flex items-center justify-center text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button type="submit" disabled={isPending} className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
                    {isPending ? "جاري الحفظ..." : "حفظ قائمة المواد"}
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {boms.length === 0 ? (
              <Card><p className="py-6 text-center text-xs text-slate-400">لا توجد قوائم مواد مسجلة بعد.</p></Card>
            ) : boms.map((bom) => (
              <Card key={bom.id}>
                <CardHeader
                  title={`${bom.code} — ${bom.name_ar}`}
                  subtitle={`المنتج التام: ${bom.finished_item_sku} (${bom.finished_item_name_ar}) | خرج الدفعة: ${bom.output_qty}`}
                  action={<Badge variant="brand">الإصدار {bom.version_number}</Badge>}
                />
                <div className="mt-3 space-y-1.5 text-xs">
                  {bom.lines.map((l) => (
                    <div key={l.id} className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/50">
                      <span>{l.component_sku} — {l.component_name_ar}</span>
                      <span className="font-mono font-semibold">
                        {formatAmountOnly(l.qty_per_batch)} {l.scrap_percent > 0 ? `(+${l.scrap_percent}% هالك)` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "orders" ? (
        <div className="space-y-6">
          {woOpen ? (
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">إصدار أمر إنتاج جديد (Work Order)</h3>
                <button type="button" onClick={() => setWoOpen(false)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <form onSubmit={handleCreateWo} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">رقم أمر الإنتاج *</label>
                  <input type="text" required value={woNumber} onChange={(e) => setWoNumber(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">قائمة المواد (BOM) *</label>
                  <select value={woBomId} onChange={(e) => setWoBomId(e.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <option value="">اختر BOM...</option>
                    {boms.map((b) => (
                      <option key={b.id} value={b.id}>{b.code} — {b.finished_item_name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">الكمية المخطط إنتاجها *</label>
                  <input type="number" step="0.01" min="0.01" required value={woPlannedQty} onChange={(e) => setWoPlannedQty(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">الفرع *</label>
                  <select value={woBranchId} onChange={(e) => setWoBranchId(e.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name_ar || b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">مستودع صرف الخامات *</label>
                  <select value={woRawWhId} onChange={(e) => setWoRawWhId(e.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>{w.code} — {w.name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">مستودع استلام التام *</label>
                  <select value={woFgWhId} onChange={(e) => setWoFgWhId(e.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>{w.code} — {w.name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">حساب الإنتاج تحت التشغيل (WIP GL) *</label>
                  <select value={woWipGl} onChange={(e) => setWoWipGl(e.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.account_code} — {a.account_name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">حساب امتصاص العمالة والتكاليف الصناعية</label>
                  <select value={woOhGl} onChange={(e) => setWoOhGl(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <option value="">بدون عمالة/أعباء</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.account_code} — {a.account_name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">حساب مخزون الإنتاج التام</label>
                  <select value={woFgGl} onChange={(e) => setWoFgGl(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <option value="">تلقائي من الصنف / المستودع</option>
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.account_code} — {a.account_name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">تاريخ الأمر *</label>
                  <input type="date" required value={woDate} onChange={(e) => setWoDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">مركز التكلفة</label>
                  <select value={woCcId} onChange={(e) => setWoCcId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <option value="">بدون</option>
                    {costCenters.map((cc) => (
                      <option key={cc.id} value={cc.id}>{cc.code} — {cc.name_ar}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end gap-2">
                  <input type="text" value={woNotes} onChange={(e) => setWoNotes(e.target.value)} placeholder="ملاحظات..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
                  <button type="submit" disabled={isPending} className="whitespace-nowrap rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
                    {isPending ? "إصدار..." : "إصدار الأمر"}
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="سجل أوامر الإنتاج" subtitle="صرف الخامات من المستودع → تحميل WIP → استلام التام بحساب التكلفة الفعلية للوحدة" />
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 text-start">رقم الأمر</th>
                    <th className="py-2 text-start">المنتج التام / BOM</th>
                    <th className="py-2 text-end">مخطط / منتج</th>
                    <th className="py-2 text-end">تكلفة الخامات</th>
                    <th className="py-2 text-end">إجمالي التكلفة / الوحدة</th>
                    <th className="py-2 text-start">الحالة</th>
                    <th className="py-2 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {workOrders.length === 0 ? (
                    <tr><td colSpan={7} className="py-8 text-center text-slate-400">لا توجد أوامر إنتاج بعد.</td></tr>
                  ) : workOrders.map((wo) => {
                    const meta = WO_STATUS_META[wo.status];
                    const isSelected = selectedWo?.id === wo.id;
                    return (
                      <tr
                        key={wo.id}
                        onClick={() => setSelectedWoId(wo.id)}
                        className={`cursor-pointer ${isSelected ? "bg-brand-50/60 dark:bg-brand-950/30" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}`}
                      >
                        <td className="py-2.5 font-mono font-bold">{wo.wo_number}</td>
                        <td className="py-2.5">
                          <p className="font-semibold">{wo.finished_item_name_ar}</p>
                          <p className="text-[11px] text-slate-500">{wo.bom_code} • {wo.branch_name}</p>
                        </td>
                        <td className="py-2.5 text-end font-mono tabular-nums">
                          {formatAmountOnly(wo.planned_qty)} / {formatAmountOnly(wo.produced_qty)}
                        </td>
                        <td className="py-2.5 text-end font-mono tabular-nums">
                          {formatMoney(wo.actual_material_cost, currencyCode)}
                        </td>
                        <td className="py-2.5 text-end">
                          <p className="font-mono font-bold tabular-nums">{formatMoney(wo.total_production_cost, currencyCode)}</p>
                          {wo.unit_production_cost > 0 ? (
                            <p className="font-mono text-[10px] text-slate-500">للوحدة: {formatMoney(wo.unit_production_cost, currencyCode)}</p>
                          ) : null}
                        </td>
                        <td className="py-2.5"><Badge variant={meta.variant}>{meta.label}</Badge></td>
                        <td className="py-2.5 text-end" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {canPost && isTenantWritable && (wo.status === "draft" || wo.status === "released") ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleIssueMaterials(wo.id)}
                                className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                              >
                                <Play className="h-3.5 w-3.5" />
                                صرف الخامات
                              </button>
                            ) : null}
                            {canPost && isTenantWritable && wo.status === "materials_issued" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => openCompleteModal(wo)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                استلام التام
                              </button>
                            ) : null}
                            {canManage && isTenantWritable && (wo.status === "draft" || wo.status === "released") ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleCancelWo(wo.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                إلغاء
                              </button>
                            ) : null}
                            {wo.issue_journal_entry_id ? (
                              <Link href={`/accounting/journals/${wo.issue_journal_entry_id}`} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100">
                                <FileCheck2 className="h-3.5 w-3.5" />
                                قيد الصرف
                              </Link>
                            ) : null}
                            {wo.completion_journal_entry_id ? (
                              <Link href={`/accounting/journals/${wo.completion_journal_entry_id}`} className="inline-flex items-center gap-1 rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50">
                                <FileCheck2 className="h-3.5 w-3.5" />
                                قيد التام
                              </Link>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {completeWo ? (
            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">
                  استلام الإنتاج التام وإقفال WIP — {completeWo.wo_number}
                </h3>
                <button type="button" onClick={() => setCompleteWo(null)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <form onSubmit={handleCompleteSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">تاريخ الاستلام *</label>
                  <input type="date" required value={compDate} onChange={(e) => setCompDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">الكمية الفعلية المنتجة *</label>
                  <input type="number" step="0.0001" min="0.0001" required value={compQty} onChange={(e) => setCompQty(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">تكلفة العمالة المباشرة</label>
                  <input type="number" step="0.01" min="0" value={compLabor} onChange={(e) => setCompLabor(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">التكاليف الصناعية غير المباشرة</label>
                  <input type="number" step="0.01" min="0" value={compOh} onChange={(e) => setCompOh(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500">رقم اللوط (اختياري)</label>
                  <input type="text" value={compLot} onChange={(e) => setCompLot(e.target.value)} placeholder="LOT-..." className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
                </div>
                <div className="flex items-end">
                  <button type="submit" disabled={isPending} className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                    {isPending ? "ترحيل..." : "استلام وترحيل التكلفة"}
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          {selectedWo ? (
            <Card>
              <CardHeader
                title={`خامات أمر الإنتاج — ${selectedWo.wo_number}`}
                subtitle={`مستودع الخامات: ${selectedWo.raw_warehouse_name_ar} ← مستودع التام: ${selectedWo.finished_warehouse_name_ar}`}
              />
              <DataTable
                rows={selectedWo.materials}
                columns={materialColumns}
                getRowId={(r) => r.id}
                exportFilename={`mk-erp-wo-materials-${selectedWo.wo_number}`}
                emptyMessage="لا توجد خامات مسجلة لهذا الأمر."
              />
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
