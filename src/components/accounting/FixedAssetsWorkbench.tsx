"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Building2,
  FolderPlus,
  Layers,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  createFixedAssetAction,
  disposeFixedAssetAction,
  runPeriodDepreciationAction,
  upsertFixedAssetCategoryAction,
} from "@/app/actions/assets-budgets";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  DepreciationMethod,
  FiscalPeriodRecord,
  FixedAssetCategoryRecord,
  FixedAssetDepreciationEntryRecord,
  FixedAssetRecord,
  FixedAssetStatus,
} from "@/types";

const STATUS_META: Record<
  FixedAssetStatus,
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: "مسودة", variant: "slate" },
  active: { label: "نشط قيد الإهلاك", variant: "emerald" },
  fully_depreciated: { label: "مهلك بالكامل", variant: "amber" },
  disposed: { label: "مستبعد / مباع", variant: "rose" },
};

interface FixedAssetsWorkbenchProps {
  categories: FixedAssetCategoryRecord[];
  assets: FixedAssetRecord[];
  depreciationHistory: FixedAssetDepreciationEntryRecord[];
  openPeriods: FiscalPeriodRecord[];
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  canDepreciate: boolean;
  isTenantWritable: boolean;
}

export function FixedAssetsWorkbench({
  categories,
  assets,
  depreciationHistory,
  openPeriods,
  accounts,
  branches,
  costCenters,
  currencyCode,
  activeBranchId,
  canManage,
  canDepreciate,
  isTenantWritable,
}: FixedAssetsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"assets" | "categories" | "depreciation">(
    "assets"
  );

  // Depreciation Runner State
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>(
    openPeriods[0]?.id ?? ""
  );

  // Category Form Drawer
  const [catOpen, setCatOpen] = useState(false);
  const [catCode, setCatCode] = useState("");
  const [catNameAr, setCatNameAr] = useState("");
  const [catMethod, setCatMethod] = useState<DepreciationMethod>("straight_line");
  const [catLifeMonths, setCatLifeMonths] = useState(60);
  const [catDecliningPct, setCatDecliningPct] = useState(25);
  const [catAssetGl, setCatAssetGl] = useState("");
  const [catAccumGl, setCatAccumGl] = useState("");
  const [catExpGl, setCatExpGl] = useState("");
  const [catGainLossGl, setCatGainLossGl] = useState("");

  // Asset Creation Drawer
  const [assetOpen, setAssetOpen] = useState(false);
  const [assetCategoryId, setAssetCategoryId] = useState(
    categories[0]?.id ?? ""
  );
  const [assetBranchId, setAssetBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : (branches[0]?.id ?? "")
  );
  const [assetCcId, setAssetCcId] = useState("");
  const [assetCode, setAssetCode] = useState("");
  const [assetNameAr, setAssetNameAr] = useState("");
  const [assetSerial, setAssetSerial] = useState("");
  const [assetLocation, setAssetLocation] = useState("");
  const [acqDate, setAcqDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [inServiceDate, setInServiceDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [purchaseCost, setPurchaseCost] = useState(50000);
  const [salvageValue, setSalvageValue] = useState(0);
  const [openingAccum, setOpeningAccum] = useState(0);
  const [postAcqJe, setPostAcqJe] = useState(false);
  const [fundingGlId, setFundingGlId] = useState("");

  // Disposal Drawer
  const [disposingAsset, setDisposingAsset] = useState<FixedAssetRecord | null>(
    null
  );
  const [disposalDate, setDisposalDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [disposalProceeds, setDisposalProceeds] = useState(0);
  const [disposalProceedsGl, setDisposalProceedsGl] = useState("");
  const [disposalGainLossGl, setDisposalGainLossGl] = useState("");
  const [disposalNotes, setDisposalNotes] = useState("");

  const metrics = useMemo(() => {
    const activeNonDisposed = assets.filter((a) => a.status !== "disposed");
    const totalCost = activeNonDisposed.reduce(
      (s, a) => s + Number(a.purchase_cost ?? 0),
      0
    );
    const totalAccum = activeNonDisposed.reduce(
      (s, a) =>
        s +
        Number(a.opening_accum_depreciation ?? 0) +
        Number(a.posted_depreciation_total ?? 0),
      0
    );
    const totalNbv = activeNonDisposed.reduce(
      (s, a) => s + Number(a.net_book_value ?? 0),
      0
    );
    return {
      totalCost,
      totalAccum,
      totalNbv,
      activeCount: assets.filter((a) => a.status === "active").length,
      fullyDepreciatedCount: assets.filter(
        (a) => a.status === "fully_depreciated"
      ).length,
      disposedCount: assets.filter((a) => a.status === "disposed").length,
    };
  }, [assets]);

  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "asset"),
    [accounts]
  );
  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "expense"),
    [accounts]
  );

  const handleSaveCategory = () => {
    startTransition(async () => {
      const res = await upsertFixedAssetCategoryAction({
        code: catCode,
        nameAr: catNameAr,
        depreciationMethod: catMethod,
        usefulLifeMonths: catLifeMonths,
        decliningRatePct: catDecliningPct,
        assetGlAccountId: catAssetGl,
        accumDeprGlAccountId: catAccumGl,
        deprExpenseGlAccountId: catExpGl,
        disposalGainLossGlAccountId: catGainLossGl || null,
      });
      pushToast({
        title: res.status === "success" ? "تم حفظ الفئة" : "تعذّر الحفظ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setCatOpen(false);
        setCatCode("");
        setCatNameAr("");
      }
    });
  };

  const handleCreateAsset = () => {
    startTransition(async () => {
      const res = await createFixedAssetAction({
        categoryId: assetCategoryId,
        branchId: assetBranchId,
        costCenterId: assetCcId || null,
        assetCode,
        nameAr: assetNameAr,
        serialNumber: assetSerial,
        locationDetails: assetLocation,
        acquisitionDate: acqDate,
        inServiceDate,
        purchaseCost,
        salvageValue,
        openingAccumDepreciation: postAcqJe ? 0 : openingAccum,
        postAcquisitionEntry: postAcqJe,
        fundingGlAccountId: postAcqJe ? fundingGlId : null,
      });
      pushToast({
        title: res.status === "success" ? "تم تسجيل الأصل" : "تعذّر التسجيل",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setAssetOpen(false);
        setAssetCode("");
        setAssetNameAr("");
        setAssetSerial("");
      }
    });
  };

  const handleRunDepreciation = () => {
    if (!selectedPeriodId) return;
    startTransition(async () => {
      const res = await runPeriodDepreciationAction({
        fiscalPeriodId: selectedPeriodId,
        branchId: activeBranchId !== "all" ? activeBranchId : null,
      });
      pushToast({
        title:
          res.status === "success" ? "نتيجة تشغيل الإهلاك" : "تعذّر التشغيل",
        description: res.message,
        variant:
          res.status === "success"
            ? (res.data?.processed_assets_count ?? 0) > 0
              ? "success"
              : "info"
            : "error",
      });
    });
  };

  const handleDisposeAsset = () => {
    if (!disposingAsset) return;
    startTransition(async () => {
      const res = await disposeFixedAssetAction({
        assetId: disposingAsset.id,
        disposalDate,
        proceedsAmount: disposalProceeds,
        proceedsGlAccountId:
          disposalProceeds > 0 ? disposalProceedsGl || null : null,
        gainLossGlAccountId:
          disposalGainLossGl ||
          disposingAsset.disposal_gain_loss_gl_account_id ||
          null,
        notes: disposalNotes,
      });
      pushToast({
        title: res.status === "success" ? "تم استبعاد الأصل" : "تعذّر الاستبعاد",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setDisposingAsset(null);
      }
    });
  };

  const assetColumns: DataTableColumn<FixedAssetRecord>[] = [
    {
      id: "code",
      header: "الأصل الثابت",
      accessor: (r) => `${r.asset_code} ${r.name_ar}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {r.name_ar}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.asset_code} • {r.category_name_ar ?? "—"}
          </p>
        </div>
      ),
    },
    {
      id: "branch",
      header: "الفرع ومركز التكلفة",
      accessor: (r) => r.branch_name_ar ?? "",
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-800 dark:text-slate-200">
            {r.branch_name_ar ?? "—"}
          </p>
          {r.cost_center_name_ar ? (
            <p className="text-[11px] text-slate-500">{r.cost_center_name_ar}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "method",
      header: "طريقة الإهلاك والخدمة",
      accessor: (r) => r.depreciation_method,
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium">
            {r.depreciation_method === "straight_line"
              ? `قسط ثابت (${r.useful_life_months} شهر)`
              : `قسط متناقص (${r.declining_rate_pct}% سنويًا)`}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            تشغيل: {r.in_service_date}
          </p>
        </div>
      ),
    },
    {
      id: "cost",
      header: "التكلفة / المجمع / الصافي (NBV)",
      accessor: (r) => r.net_book_value,
      sortable: true,
      render: (r) => {
        const accum =
          Number(r.opening_accum_depreciation ?? 0) +
          Number(r.posted_depreciation_total ?? 0);
        return (
          <div className="font-mono text-xs tabular-nums">
            <p className="font-bold text-slate-900 dark:text-slate-100">
              صافي: {formatMoney(r.net_book_value, currencyCode)}
            </p>
            <p className="text-[11px] text-slate-500">
              تكلفة: {formatMoney(r.purchase_cost, currencyCode)} • مجمع:{" "}
              {formatMoney(accum, currencyCode)}
            </p>
          </div>
        );
      },
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      sortable: true,
      render: (r) => {
        const meta = STATUS_META[r.status];
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      id: "actions",
      header: "إجراءات",
      accessor: (r) => r.id,
      render: (r) =>
        r.status === "active" || r.status === "fully_depreciated" ? (
          canDepreciate && isTenantWritable ? (
            <button
              type="button"
              onClick={() => {
                setDisposingAsset(r);
                setDisposalProceeds(0);
                setDisposalGainLossGl(r.disposal_gain_loss_gl_account_id ?? "");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
              <span>استبعاد / بيع</span>
            </button>
          ) : null
        ) : r.disposal_journal_entry_id ? (
          <Link
            href={`/accounting/journals/${r.disposal_journal_entry_id}`}
            className="text-[11px] font-semibold text-brand-700 underline"
          >
            قيد الاستبعاد
          </Link>
        ) : null,
    },
  ];

  const deprColumns: DataTableColumn<FixedAssetDepreciationEntryRecord>[] = [
    {
      id: "period",
      header: "الفترة المالية",
      accessor: (r) => r.period_end_date,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {r.period_name_ar}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.period_end_date}
          </p>
        </div>
      ),
    },
    {
      id: "asset",
      header: "الأصل",
      accessor: (r) => `${r.asset_code} ${r.asset_name_ar}`,
      render: (r) => (
        <span className="text-xs font-semibold">
          {r.asset_code} — {r.asset_name_ar}
        </span>
      ),
    },
    {
      id: "amount",
      header: "قسط الإهلاك المرحّل",
      accessor: (r) => r.depreciation_amount,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-amber-700 tabular-nums">
          {formatMoney(r.depreciation_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "nbv",
      header: "المجمع / القيمة الدفترية بعد القيد",
      accessor: (r) => r.nbv_after,
      render: (r) => (
        <span className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
          مجمع: {formatMoney(r.accumulated_after, currencyCode)} • صافي:{" "}
          {formatMoney(r.nbv_after, currencyCode)}
        </span>
      ),
    },
    {
      id: "je",
      header: "القيد المحاسبي",
      accessor: (r) => r.journal_entry_id,
      render: (r) => (
        <Link
          href={`/accounting/journals/${r.journal_entry_id}`}
          className="font-mono text-xs font-semibold text-brand-700 underline"
        >
          {r.journal_entry_number ?? "عرض القيد"}
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {!isTenantWritable ? (
        <AccessStateNotice variant="read_only_subscription" />
      ) : null}

      {/* Executive Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">إجمالي التكلفة التاريخية (الأصول القائمة)</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatMoney(metrics.totalCost, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">مجمع الإهلاك التراكمي</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-amber-700 tabular-nums">
            {formatMoney(metrics.totalAccum, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">صافي القيمة الدفترية (NBV)</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-emerald-700 tabular-nums">
            {formatMoney(metrics.totalNbv, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">حالة سجل الأصول</p>
          <p className="mt-1.5 font-mono text-sm font-bold text-slate-800 dark:text-slate-200">
            نشط: {metrics.activeCount} • مهلك: {metrics.fullyDepreciatedCount} • مستبعد:{" "}
            {metrics.disposedCount}
          </p>
        </Card>
      </div>

      {/* Period Depreciation Runner & Action Buttons */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedPeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              disabled={openPeriods.length === 0 || !canDepreciate}
              aria-label="اختر الفترة المالية لتشغيل الإهلاك"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              {openPeriods.length === 0 ? (
                <option value="">لا توجد فترات مفتوحة</option>
              ) : (
                openPeriods.map((fp) => (
                  <option key={fp.id} value={fp.id}>
                    {fp.name_ar} ({fp.start_date} → {fp.end_date})
                  </option>
                ))
              )}
            </select>
            {canDepreciate && isTenantWritable ? (
              <button
                type="button"
                disabled={isPending || !selectedPeriodId}
                onClick={handleRunDepreciation}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>تشغيل وترحيل الإهلاك الآلي (IAS 16)</span>
              </button>
            ) : null}
          </div>

          {canManage && isTenantWritable ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCatOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>إضافة فئة أصول</span>
              </button>
              <button
                type="button"
                disabled={categories.length === 0}
                onClick={() => setAssetOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>تسجيل أصل ثابت جديد</span>
              </button>
            </div>
          ) : null}
        </div>
      </Card>

      {/* Category Creation Panel */}
      {catOpen && canManage ? (
        <Card className="border-brand-300">
          <CardHeader
            title="تعريف فئة أصول ثابتة وربطها بشجرة الحسابات"
            action={
              <button
                type="button"
                onClick={() => setCatOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <input
                type="text"
                dir="ltr"
                value={catCode}
                onChange={(e) => setCatCode(e.target.value)}
                placeholder="الكود (مثل: MACH)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                value={catNameAr}
                onChange={(e) => setCatNameAr(e.target.value)}
                placeholder="اسم الفئة (مثل: آلات ومعدات)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={catMethod}
                onChange={(e) =>
                  setCatMethod(e.target.value as DepreciationMethod)
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="straight_line">القسط الثابت (Straight-Line)</option>
                <option value="declining_balance">
                  القسط المتناقص (Declining Balance)
                </option>
              </select>
              {catMethod === "straight_line" ? (
                <input
                  type="number"
                  min={1}
                  value={catLifeMonths}
                  onChange={(e) => setCatLifeMonths(Number(e.target.value))}
                  placeholder="العمر الإنتاجي (بالشهور)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              ) : (
                <input
                  type="number"
                  min={1}
                  max={100}
                  step="0.5"
                  value={catDecliningPct}
                  onChange={(e) => setCatDecliningPct(Number(e.target.value))}
                  placeholder="نسبة الإهلاك السنوي %"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select
                value={catAssetGl}
                onChange={(e) => setCatAssetGl(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب تكلفة الأصل *</option>
                {assetAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
              <select
                value={catAccumGl}
                onChange={(e) => setCatAccumGl(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب مجمع الإهلاك *</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
              <select
                value={catExpGl}
                onChange={(e) => setCatExpGl(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب مصروف الإهلاك *</option>
                {expenseAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
              <select
                value={catGainLossGl}
                onChange={(e) => setCatGainLossGl(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">حساب أرباح/خسائر الاستبعاد</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={isPending}
                onClick={handleSaveCategory}
                className="rounded-lg bg-brand-700 px-5 py-2 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                حفظ الفئة
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Fixed Asset Creation Panel */}
      {assetOpen && canManage ? (
        <Card className="border-emerald-300">
          <CardHeader
            title="تسجيل ورسملة أصل ثابت جديد"
            action={
              <button
                type="button"
                onClick={() => setAssetOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select
                value={assetCategoryId}
                onChange={(e) => setAssetCategoryId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر فئة الأصل *</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name_ar}
                  </option>
                ))}
              </select>
              <select
                value={assetBranchId}
                onChange={(e) => setAssetBranchId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar ?? b.name}
                  </option>
                ))}
              </select>
              <select
                value={assetCcId}
                onChange={(e) => setAssetCcId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">مركز التكلفة (اختياري)</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name_ar}
                  </option>
                ))}
              </select>
              <input
                type="text"
                dir="ltr"
                value={assetCode}
                onChange={(e) => setAssetCode(e.target.value)}
                placeholder="كود الأصل (FA-001)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <input
                type="text"
                value={assetNameAr}
                onChange={(e) => setAssetNameAr(e.target.value)}
                placeholder="اسم الأصل بالعربية *"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                value={assetSerial}
                onChange={(e) => setAssetSerial(e.target.value)}
                placeholder="الرقم التسلسلي / اللوحة"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                value={assetLocation}
                onChange={(e) => setAssetLocation(e.target.value)}
                placeholder="الموقع / العهدة"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={acqDate}
                  onChange={(e) => setAcqDate(e.target.value)}
                  aria-label="تاريخ الاقتناء"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="date"
                  value={inServiceDate}
                  onChange={(e) => setInServiceDate(e.target.value)}
                  aria-label="تاريخ التشغيل الفعلي"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block font-semibold">التكلفة</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={purchaseCost}
                  onChange={(e) => setPurchaseCost(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">القيمة التخريدية</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={salvageValue}
                  onChange={(e) => setSalvageValue(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">مجمع إهلاك افتتاحي</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={postAcqJe}
                  value={postAcqJe ? 0 : openingAccum}
                  onChange={(e) => setOpeningAccum(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex flex-col justify-end gap-2">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={postAcqJe}
                    onChange={(e) => setPostAcqJe(e.target.checked)}
                  />
                  <span>ترحيل قيد رسملة واقتناء آليًا</span>
                </label>
                {postAcqJe ? (
                  <select
                    value={fundingGlId}
                    onChange={(e) => setFundingGlId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">حساب الدفع / المورد *</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={isPending}
                onClick={handleCreateAsset}
                className="rounded-lg bg-emerald-700 px-5 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                حفظ الأصل الثابت
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Disposal Modal/Panel */}
      {disposingAsset ? (
        <Card className="border-rose-300">
          <CardHeader
            title={`استبعاد / بيع الأصل الثابت: ${disposingAsset.name_ar} (${disposingAsset.asset_code})`}
            subtitle={`القيمة الدفترية الحالية (NBV): ${formatMoney(disposingAsset.net_book_value, currencyCode)}`}
            action={
              <button
                type="button"
                onClick={() => setDisposingAsset(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="grid grid-cols-1 gap-3 p-5 text-xs sm:grid-cols-4">
            <div>
              <label className="mb-1 block font-semibold">تاريخ الاستبعاد</label>
              <input
                type="date"
                value={disposalDate}
                onChange={(e) => setDisposalDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">قيمة البيع / المتحصلات</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={disposalProceeds}
                onChange={(e) => setDisposalProceeds(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">حساب الخزينة / البنك (إذا وُجد بيع)</label>
              <select
                value={disposalProceedsGl}
                onChange={(e) => setDisposalProceedsGl(e.target.value)}
                disabled={disposalProceeds <= 0}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر حساب المتحصلات</option>
                {assetAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">حساب أرباح/خسائر الاستبعاد</label>
              <select
                value={disposalGainLossGl}
                onChange={(e) => setDisposalGainLossGl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر الحساب *</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <input
                type="text"
                value={disposalNotes}
                onChange={(e) => setDisposalNotes(e.target.value)}
                placeholder="سبب البيع أو التخريد / رقم الفاتورة"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={isPending}
                onClick={handleDisposeAsset}
                className="w-full rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                ترحيل قيد الاستبعاد
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
        {[
          { id: "assets", label: `سجل الأصول الثابتة (${assets.length})`, icon: Building2 },
          { id: "categories", label: `فئات الأصول (${categories.length})`, icon: Layers },
          { id: "depreciation", label: `سجل قيود الإهلاك (${depreciationHistory.length})`, icon: Play },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === item.id
                  ? "bg-brand-700 text-white"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {tab === "assets" ? (
        <Card>
          <div className="p-4">
            <DataTable
              rows={assets}
              columns={assetColumns}
              getRowId={(r) => r.id}
              exportFilename="mk-erp-fixed-assets"
              emptyMessage="لا توجد أصول ثابتة مسجلة بعد. ابدأ بإضافة فئة أصول ثم تسجيل أول أصل."
            />
          </div>
        </Card>
      ) : null}

      {tab === "categories" ? (
        <Card>
          <CardHeader title="فئات الأصول الثابتة وسياسات الإهلاك" />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <th className="px-4 py-3">الكود</th>
                  <th className="px-4 py-3">الاسم</th>
                  <th className="px-4 py-3">طريقة الإهلاك</th>
                  <th className="px-4 py-3">العمر / المعدل</th>
                  <th className="px-4 py-3">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {categories.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      لا توجد فئات أصول بعد.
                    </td>
                  </tr>
                ) : (
                  categories.map((cat) => (
                    <tr key={cat.id}>
                      <td className="px-4 py-3 font-mono font-bold">{cat.code}</td>
                      <td className="px-4 py-3 font-semibold">{cat.name_ar}</td>
                      <td className="px-4 py-3">
                        {cat.depreciation_method === "straight_line"
                          ? "قسط ثابت"
                          : "قسط متناقص"}
                      </td>
                      <td className="px-4 py-3 font-mono">
                        {cat.depreciation_method === "straight_line"
                          ? `${cat.useful_life_months} شهر`
                          : `${cat.declining_rate_pct}%`}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={cat.is_active ? "emerald" : "slate"}>
                          {cat.is_active ? "نشط" : "معطل"}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {tab === "depreciation" ? (
        <Card>
          <div className="p-4">
            <DataTable
              rows={depreciationHistory}
              columns={deprColumns}
              getRowId={(r) => r.id}
              exportFilename="mk-erp-depreciation-ledger"
              emptyMessage="لم يتم تشغيل أي قيد إهلاك بعد."
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
