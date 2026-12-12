"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, Plus, Trash2, X } from "lucide-react";
import { upsertFinancialBudgetAction } from "@/app/actions/assets-budgets";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  BudgetVarianceRow,
  CostCenterRecord,
  FinancialBudgetLineRecord,
  FinancialBudgetRecord,
  FiscalPeriodRecord,
  FiscalYearRecord,
} from "@/types";

const HEALTH_META: Record<
  BudgetVarianceRow["health_status"],
  { label: string; variant: BadgeVariant }
> = {
  achieved: { label: "تحقق المستهدف", variant: "emerald" },
  on_track: { label: "ضمن المسار", variant: "brand" },
  warning: { label: "اقترب من الحد", variant: "amber" },
  over_budget: { label: "تجاوز الموازنة", variant: "rose" },
  under_target: { label: "أقل من المستهدف", variant: "amber" },
};

interface DraftBudgetLine {
  key: string;
  account_id: string;
  target_amount: number;
  fiscal_period_id: string;
  distribute_evenly: boolean;
}

interface BudgetsWorkbenchProps {
  budgets: FinancialBudgetRecord[];
  activeBudgetId: string | null;
  selectedPeriodId: string | null;
  budgetLines: FinancialBudgetLineRecord[];
  varianceRows: BudgetVarianceRow[];
  fiscalYears: FiscalYearRecord[];
  fiscalPeriods: FiscalPeriodRecord[];
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  currencyCode: string;
  canManage: boolean;
  isTenantWritable: boolean;
}

export function BudgetsWorkbench({
  budgets,
  activeBudgetId,
  selectedPeriodId,
  varianceRows,
  fiscalYears,
  fiscalPeriods,
  accounts,
  branches,
  costCenters,
  currencyCode,
  canManage,
  isTenantWritable,
}: BudgetsWorkbenchProps) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [builderOpen, setBuilderOpen] = useState(false);
  const [code, setCode] = useState("BUD-2026");
  const [nameAr, setNameAr] = useState("الموازنة التشغيلية السنوية");
  const [fyId, setFyId] = useState(fiscalYears[0]?.id ?? "");
  const [branchId, setBranchId] = useState("");
  const [ccId, setCcId] = useState("");
  const [thresholdPct, setThresholdPct] = useState(90);
  const [lines, setLines] = useState<DraftBudgetLine[]>(() => [
    {
      key: "l-1",
      account_id: accounts[0]?.id ?? "",
      target_amount: 120000,
      fiscal_period_id: "",
      distribute_evenly: true,
    },
  ]);

  const activeBudget =
    budgets.find((b) => b.id === activeBudgetId) ?? budgets[0] ?? null;

  const periodsForActiveBudget = useMemo(
    () =>
      activeBudget
        ? fiscalPeriods.filter(
            (fp) => fp.fiscal_year_id === activeBudget.fiscal_year_id
          )
        : [],
    [activeBudget, fiscalPeriods]
  );

  const periodsForBuilderFy = useMemo(
    () => fiscalPeriods.filter((fp) => fp.fiscal_year_id === fyId),
    [fiscalPeriods, fyId]
  );

  const summary = useMemo(() => {
    const rev = varianceRows.filter((r) => r.account_type_code === "revenue");
    const exp = varianceRows.filter((r) => r.account_type_code !== "revenue");
    const budRev = rev.reduce((s, r) => s + r.budgeted_amount, 0);
    const actRev = rev.reduce((s, r) => s + r.actual_amount, 0);
    const budExp = exp.reduce((s, r) => s + r.budgeted_amount, 0);
    const actExp = exp.reduce((s, r) => s + r.actual_amount, 0);
    const alerts = varianceRows.filter(
      (r) => r.health_status === "over_budget" || r.health_status === "warning"
    ).length;
    return { budRev, actRev, budExp, actExp, alerts };
  }, [varianceRows]);

  const handleFilterChange = (nextBudgetId: string, nextPeriodId: string) => {
    const params = new URLSearchParams();
    if (nextBudgetId) params.set("budgetId", nextBudgetId);
    if (nextPeriodId) params.set("periodId", nextPeriodId);
    router.push(`/accounting/budgets?${params.toString()}`);
  };

  const addDraftLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `l-${Date.now()}`,
        account_id: accounts[0]?.id ?? "",
        target_amount: 0,
        fiscal_period_id: "",
        distribute_evenly: true,
      },
    ]);
  };

  const handleSaveBudget = () => {
    startTransition(async () => {
      const res = await upsertFinancialBudgetAction({
        fiscalYearId: fyId,
        code,
        nameAr,
        branchId: branchId || null,
        costCenterId: ccId || null,
        alertThresholdPct: thresholdPct,
        status: "active",
        lines: lines
          .filter((l) => l.account_id)
          .map((l) => ({
            account_id: l.account_id,
            target_amount: l.target_amount,
            fiscal_period_id: l.distribute_evenly
              ? null
              : l.fiscal_period_id || null,
            distribute_evenly: l.distribute_evenly,
          })),
      });
      pushToast({
        title: res.status === "success" ? "تم اعتماد الموازنة" : "تعذّر الحفظ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success" && res.data?.id) {
        setBuilderOpen(false);
        router.push(`/accounting/budgets?budgetId=${res.data.id}`);
      }
    });
  };

  const columns: DataTableColumn<BudgetVarianceRow>[] = [
    {
      id: "account",
      header: "الحساب المحاسبي",
      accessor: (r) => `${r.account_code} ${r.account_name_ar}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {r.account_name_ar}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.account_code} •{" "}
            {r.account_type_code === "revenue" ? "إيرادات" : "مصروفات"}
          </p>
        </div>
      ),
    },
    {
      id: "budgeted",
      header: "المخطط (الموازنة)",
      accessor: (r) => r.budgeted_amount,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatMoney(r.budgeted_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "actual",
      header: "الفعلي من الأستاذ العام",
      accessor: (r) => r.actual_amount,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
          {formatMoney(r.actual_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "variance",
      header: "الانحراف (Variance)",
      accessor: (r) => r.variance_amount,
      sortable: true,
      render: (r) => (
        <span
          className={`font-mono text-xs font-bold tabular-nums ${
            r.variance_amount >= 0 ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          {r.variance_amount >= 0 ? "+" : ""}
          {formatMoney(r.variance_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "util",
      header: "نسبة الاستهلاك / التحقيق",
      accessor: (r) => r.utilization_pct,
      sortable: true,
      render: (r) => {
        const barW = Math.min(100, Math.max(0, r.utilization_pct));
        const barColor =
          r.health_status === "over_budget"
            ? "bg-rose-600"
            : r.health_status === "warning"
              ? "bg-amber-500"
              : r.health_status === "achieved"
                ? "bg-emerald-600"
                : "bg-brand-600";
        return (
          <div className="min-w-[110px]">
            <div className="flex justify-between font-mono text-[11px] tabular-nums">
              <span>{r.utilization_pct.toFixed(1)}%</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={`h-full rounded-full ${barColor}`}
                style={{ width: `${barW}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      id: "health",
      header: "الحالة الرقابية",
      accessor: (r) => r.health_status,
      render: (r) => {
        const meta = HEALTH_META[r.health_status];
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      {!isTenantWritable ? (
        <AccessStateNotice variant="read_only_subscription" />
      ) : null}

      {/* Filter & Actions Bar */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeBudget?.id ?? ""}
              onChange={(e) => handleFilterChange(e.target.value, "")}
              disabled={budgets.length === 0}
              aria-label="اختر الموازنة التقديرية"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
            >
              {budgets.length === 0 ? (
                <option value="">لا توجد موازنات مسجلة</option>
              ) : (
                budgets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name_ar} ({b.fiscal_year_name ?? ""})
                  </option>
                ))
              )}
            </select>

            <select
              value={selectedPeriodId ?? ""}
              onChange={(e) =>
                handleFilterChange(activeBudget?.id ?? "", e.target.value)
              }
              disabled={!activeBudget}
              aria-label="اختر الفترة المالية"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">إجمالي السنة المالية بالكامل</option>
              {periodsForActiveBudget.map((fp) => (
                <option key={fp.id} value={fp.id}>
                  {fp.name_ar} ({fp.start_date})
                </option>
              ))}
            </select>
          </div>

          {canManage && isTenantWritable ? (
            <button
              type="button"
              disabled={fiscalYears.length === 0}
              onClick={() => setBuilderOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إنشاء موازنة تقديرية جديدة</span>
            </button>
          ) : null}
        </div>
      </Card>

      {/* Budget Summary KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">الإيرادات المستهدفة / الفعلية</p>
          <p className="mt-1.5 font-mono text-lg font-bold text-emerald-700 tabular-nums">
            {formatMoney(summary.actRev, currencyCode)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            المستهدف: {formatMoney(summary.budRev, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">المصروفات المرصودة / الفعلية</p>
          <p className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatMoney(summary.actExp, currencyCode)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            المرصود: {formatMoney(summary.budExp, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">صافي التشغيل الفعلي مقابل المخطط</p>
          <p className="mt-1.5 font-mono text-lg font-bold text-brand-700 tabular-nums">
            {formatMoney(summary.actRev - summary.actExp, currencyCode)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            المخطط: {formatMoney(summary.budRev - summary.budExp, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">تنبيهات تجاوز أو اقتراب الحد</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-rose-700 tabular-nums">
            {summary.alerts} بنود
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            نسبة التنبيه:{" "}
            {activeBudget?.alert_threshold_pct?.toFixed(0) ?? 90}%
          </p>
        </Card>
      </div>

      {/* Create Budget Builder */}
      {builderOpen && canManage ? (
        <Card className="border-brand-300">
          <CardHeader
            title="إعداد موازنة مالية جديدة مع توزيع آلي على الفترات"
            action={
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <div className="space-y-4 p-5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <input
                type="text"
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="الكود (BUD-2026)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder="اسم الموازنة"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 sm:col-span-2 dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={fyId}
                onChange={(e) => setFyId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                {fiscalYears.map((fy) => (
                  <option key={fy.id} value={fy.id}>
                    {fy.name_ar}
                  </option>
                ))}
              </select>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">كافة الفروع</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar ?? b.name}
                  </option>
                ))}
              </select>
              <select
                value={ccId}
                onChange={(e) => setCcId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">كافة مراكز التكلفة</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3">
              <label className="font-semibold">نسبة تنبيه الاقتراب (%):</label>
              <input
                type="number"
                min={10}
                max={150}
                value={thresholdPct}
                onChange={(e) => setThresholdPct(Number(e.target.value))}
                className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div
                  key={line.key}
                  className="grid grid-cols-1 items-center gap-2 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-12 dark:border-slate-800"
                >
                  <select
                    value={line.account_id}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, account_id: e.target.value } : l
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-4 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar} (
                        {a.account_type_code === "revenue" ? "إيراد" : "مصروف"})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.target_amount}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, target_amount: Number(e.target.value) }
                            : l
                        )
                      )
                    }
                    placeholder="المبلغ المستهدف"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono sm:col-span-3 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <label className="flex items-center gap-1.5 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={line.distribute_evenly}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, distribute_evenly: e.target.checked }
                              : l
                          )
                        )
                      }
                    />
                    <span>توزيع شهري متساوٍ</span>
                  </label>
                  <select
                    disabled={line.distribute_evenly}
                    value={line.fiscal_period_id}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, fiscal_period_id: e.target.value }
                            : l
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 disabled:bg-slate-100 sm:col-span-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">السنة كاملة</option>
                    {periodsForBuilderFy.map((fp) => (
                      <option key={fp.id} value={fp.id}>
                        {fp.name_ar}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={lines.length <= 1}
                    onClick={() =>
                      setLines((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="flex justify-center text-rose-600 disabled:opacity-30 sm:col-span-1"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={addDraftLine}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة حساب</span>
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleSaveBudget}
                className="rounded-lg bg-brand-700 px-5 py-2 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                اعتماد وحفظ الموازنة
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Variance Analysis Table */}
      <Card>
        <CardHeader
          title="تحليل الانحرافات الفعلي مقابل المخطط (Budget vs Actual)"
          subtitle={
            activeBudget
              ? `${activeBudget.name_ar} • ${activeBudget.branch_name_ar ?? "جميع الفروع"} • ${activeBudget.cost_center_name_ar ?? "جميع مراكز التكلفة"}`
              : "أنشئ أول موازنة لمتابعة الانحرافات اللحظية من قيود الأستاذ العام"
          }
          action={<BarChart3 className="h-4 w-4 text-brand-600" />}
        />
        <div className="p-4">
          <DataTable
            rows={varianceRows}
            columns={columns}
            getRowId={(r) => r.account_id}
            exportFilename="mk-erp-budget-variance"
            emptyMessage="لا توجد بنود موازنة للعرض حتى الآن."
          />
        </div>
      </Card>
    </div>
  );
}
