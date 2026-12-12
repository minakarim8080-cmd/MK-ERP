"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Banknote,
  CheckCircle2,
  FileCheck2,
  Plus,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import {
  approvePayrollRunAction,
  generatePayrollRunAction,
  payPayrollRunAction,
  postPayrollRunAction,
  reversePayrollRunAction,
} from "@/app/actions/hr-payroll";
import { PrintDocumentButton } from "@/components/print/PrintDocumentButton";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  EmployeeRecord,
  FiscalPeriodRecord,
  PayrollRunLineRecord,
  PayrollRunRecord,
  PayrollRunStatus,
  TreasuryAccountRecord,
} from "@/types";

const PAYROLL_STATUS_META: Record<
  PayrollRunStatus,
  { label: string; variant: BadgeVariant }
> = {
  draft: { label: "مسودة محتسبة", variant: "slate" },
  approved: { label: "معتمد", variant: "brand" },
  posted: { label: "مرحّل محاسبيًا (مستحق)", variant: "amber" },
  paid: { label: "مصروف بالكامل", variant: "emerald" },
  reversed: { label: "معكوس", variant: "rose" },
};

interface PayrollWorkbenchProps {
  runs: PayrollRunRecord[];
  linesByRunId: Record<string, PayrollRunLineRecord[]>;
  employees: EmployeeRecord[];
  openPeriods: FiscalPeriodRecord[];
  accounts: AccountRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  branches: BranchRecord[];
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  canPost: boolean;
  isTenantWritable: boolean;
}

export function PayrollWorkbench({
  runs,
  linesByRunId,
  employees,
  openPeriods,
  accounts,
  treasuryAccounts,
  branches,
  currencyCode,
  activeBranchId,
  canManage,
  canPost,
  isTenantWritable,
}: PayrollWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [selectedRunId, setSelectedRunId] = useState<string>(runs[0]?.id ?? "");

  // Generate Drawer State
  const [createOpen, setCreateOpen] = useState(false);
  const [fiscalPeriodId, setFiscalPeriodId] = useState(openPeriods[0]?.id ?? "");
  const [branchId, setBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : ""
  );
  const [runNumber, setRunNumber] = useState(
    `PAY-${new Date().toISOString().slice(0, 7)}`
  );
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [overtimeMult, setOvertimeMult] = useState(1.5);

  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "expense"),
    [accounts]
  );
  const liabilityAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "liability"),
    [accounts]
  );
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "asset"),
    [accounts]
  );

  const [salaryExpGl, setSalaryExpGl] = useState(expenseAccounts[0]?.id ?? "");
  const [erInsGl, setErInsGl] = useState(expenseAccounts[0]?.id ?? "");
  const [payableGl, setPayableGl] = useState(liabilityAccounts[0]?.id ?? "");
  const [dedGl, setDedGl] = useState(liabilityAccounts[0]?.id ?? "");
  const [advGl, setAdvGl] = useState(assetAccounts[0]?.id ?? "");
  const [runNotes, setRunNotes] = useState("");

  // Disbursement Modal State
  const [payModalRunId, setPayModalRunId] = useState<string | null>(null);
  const [disburseTreasuryId, setDisburseTreasuryId] = useState(
    treasuryAccounts[0]?.id ?? ""
  );
  const [disburseDate, setDisburseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null,
    [runs, selectedRunId]
  );

  const selectedLines = useMemo(
    () => (selectedRun ? (linesByRunId[selectedRun.id] ?? []) : []),
    [linesByRunId, selectedRun]
  );

  const activeEmpCount = useMemo(
    () => employees.filter((e) => e.status === "active").length,
    [employees]
  );

  const kpis = useMemo(() => {
    const latestPostedOrPaid = runs.find(
      (r) => r.status === "posted" || r.status === "paid"
    );
    const totalPaidYtd = runs
      .filter((r) => r.status === "paid")
      .reduce((acc, r) => acc + r.total_net_pay, 0);
    const pendingAccruals = runs
      .filter((r) => r.status === "posted")
      .reduce((acc, r) => acc + r.total_net_pay, 0);
    return {
      activeEmpCount,
      latestNet: latestPostedOrPaid?.total_net_pay ?? selectedRun?.total_net_pay ?? 0,
      totalPaidYtd,
      pendingAccruals,
    };
  }, [activeEmpCount, runs, selectedRun]);

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fiscalPeriodId || !salaryExpGl || !payableGl) {
      pushToast({
        title: "بيانات ناقصة",
        description: "يرجى اختيار الفترة المالية المفتوحة وحسابي مصروف الرواتب والرواتب المستحقة.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await generatePayrollRunAction({
        fiscalPeriodId,
        runNumber,
        payDate,
        branchId: branchId || null,
        salaryExpenseGlAccountId: salaryExpGl,
        payrollPayableGlAccountId: payableGl,
        employerInsuranceGlAccountId: erInsGl || null,
        deductionsPayableGlAccountId: dedGl || null,
        advancesGlAccountId: advGl || null,
        overtimeMultiplier: overtimeMult,
        notes: runNotes,
      });
      pushToast({
        title: res.status === "success" ? "تم احتساب المسير" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success" && res.data?.id) {
        setSelectedRunId(res.data.id);
        setCreateOpen(false);
      }
    });
  };

  const handleApprove = (runId: string) => {
    startTransition(async () => {
      const res = await approvePayrollRunAction(runId);
      pushToast({
        title: res.status === "success" ? "تم الاعتماد" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handlePost = (runId: string) => {
    startTransition(async () => {
      const res = await postPayrollRunAction(runId);
      pushToast({
        title: res.status === "success" ? "تم الترحيل المحاسبي" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleDisburse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalRunId || !disburseTreasuryId) return;
    startTransition(async () => {
      const res = await payPayrollRunAction({
        payrollRunId: payModalRunId,
        treasuryAccountId: disburseTreasuryId,
        paymentDate: disburseDate,
      });
      pushToast({
        title: res.status === "success" ? "تم الصرف" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setPayModalRunId(null);
    });
  };

  const handleReverse = (runId: string) => {
    const reason = window.prompt("أدخل سبب عكس مسير الرواتب:");
    if (!reason || reason.trim().length < 3) return;
    startTransition(async () => {
      const res = await reversePayrollRunAction({
        payrollRunId: runId,
        reversalDate: new Date().toISOString().slice(0, 10),
        reason: reason.trim(),
      });
      pushToast({
        title: res.status === "success" ? "تم العكس" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const lineColumns: DataTableColumn<PayrollRunLineRecord>[] = [
    {
      id: "emp",
      header: "الموظف",
      accessor: (r) => `${r.employee_code ?? ""} ${r.employee_name_ar ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.employee_name_ar}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.employee_code} • {r.department_name_ar ?? "—"}
          </p>
        </div>
      ),
    },
    {
      id: "base",
      header: "الأساسي + البدلات",
      accessor: (r) =>
        r.base_salary + r.housing_allowance + r.transport_allowance + r.other_allowance,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {formatMoney(
            r.base_salary + r.housing_allowance + r.transport_allowance + r.other_allowance,
            currencyCode
          )}
        </span>
      ),
    },
    {
      id: "bon_ot",
      header: "إضافي ومكافآت",
      accessor: (r) => r.overtime_amount + r.bonuses_amount,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
          +{formatMoney(r.overtime_amount + r.bonuses_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "ded_adv",
      header: "غياب وسلف وتأمينات وضرائب",
      accessor: (r) => r.total_deductions,
      align: "end",
      render: (r) => (
        <div className="text-end">
          <span className="font-mono text-xs tabular-nums text-rose-700 dark:text-rose-400">
            -{formatMoney(r.total_deductions, currencyCode)}
          </span>
          <p className="font-mono text-[10px] text-slate-400">
            سلف: {formatMoney(r.advances_deducted, currencyCode)} | تأمين:{" "}
            {formatMoney(r.social_insurance_employee, currencyCode)}
          </p>
        </div>
      ),
    },
    {
      id: "net",
      header: "صافي المستحق",
      accessor: (r) => r.net_pay,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
          {formatMoney(r.net_pay, currencyCode)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium text-slate-500">الموظفون النشطون المشمولون</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.activeEmpCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">صافي آخر مسير</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-brand-700 dark:text-brand-400">
            {formatMoney(kpis.latestNet, currencyCode)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">مستحقات رواتب بانتظار الصرف</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {formatMoney(kpis.pendingAccruals, currencyCode)}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">إجمالي الرواتب المصروفة</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(kpis.totalPaidYtd, currencyCode)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-500">
          يتم تجميع الحضور، الغياب، الإجازات غير المدفوعة، السلف، والمكافآت تلقائيًا داخل كل مسير.
        </div>
        {canManage && isTenantWritable ? (
          <button
            type="button"
            onClick={() => setCreateOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>احتساب وتوليد مسير رواتب جديد</span>
          </button>
        ) : null}
      </div>

      {createOpen ? (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              إعداد وتوليد مسير الرواتب الشهري (IAS 19)
            </h3>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form onSubmit={handleGenerate} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                رقم المسير *
              </label>
              <input
                type="text"
                required
                value={runNumber}
                onChange={(e) => setRunNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                الفترة المحاسبية المفتوحة *
              </label>
              <select
                value={fiscalPeriodId}
                onChange={(e) => setFiscalPeriodId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر الفترة...</option>
                {openPeriods.map((fp) => (
                  <option key={fp.id} value={fp.id}>
                    {fp.name_ar} ({fp.start_date} → {fp.end_date})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                تاريخ الاستحقاق / الصرف *
              </label>
              <input
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                نطاق الفرع
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">كافة فروع الشركة</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar || b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب مصروف الرواتب والأجور (مدين) *
              </label>
              <select
                value={salaryExpGl}
                onChange={(e) => setSalaryExpGl(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {expenseAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب الرواتب المستحقة للعاملين (دائن) *
              </label>
              <select
                value={payableGl}
                onChange={(e) => setPayableGl(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {liabilityAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب مصروف تأمينات الشركة
              </label>
              <select
                value={erInsGl}
                onChange={(e) => setErInsGl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">نفس حساب مصروف الرواتب</option>
                {expenseAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب التأمينات والضرائب المستحقة
              </label>
              <select
                value={dedGl}
                onChange={(e) => setDedGl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">نفس حساب الرواتب المستحقة</option>
                {liabilityAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب سلف العاملين (للتحصيل)
              </label>
              <select
                value={advGl}
                onChange={(e) => setAdvGl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">تلقائي (حساب الاستقطاعات)</option>
                {assetAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                مُعامل ساعة الإضافي (Overtime Multiplier)
              </label>
              <input
                type="number"
                step="0.25"
                min="1"
                max="3"
                value={overtimeMult}
                onChange={(e) => setOvertimeMult(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="sm:col-span-2 flex items-end gap-2">
              <input
                type="text"
                value={runNotes}
                onChange={(e) => setRunNotes(e.target.value)}
                placeholder="ملاحظات المسير..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                disabled={isPending}
                className="whitespace-nowrap rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {isPending ? "جاري الاحتساب..." : "توليد المسير الآن"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="سجل مسيرات الرواتب"
          subtitle="اختر أي مسير لعرض قسائم الأجر التفصيلية أو تنفيذ الاعتماد والترحيل والصرف"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 text-start">رقم المسير</th>
                <th className="py-2 text-start">الفترة / الفرع</th>
                <th className="py-2 text-end">الموظفون</th>
                <th className="py-2 text-end">إجمالي الاستحقاق</th>
                <th className="py-2 text-end">الاستقطاعات والسلف</th>
                <th className="py-2 text-end">صافي المسير</th>
                <th className="py-2 text-start">الحالة</th>
                <th className="py-2 text-end">الإجراءات المحاسبية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    لا توجد مسيرات رواتب مولّدة بعد.
                  </td>
                </tr>
              ) : (
                runs.map((run) => {
                  const meta = PAYROLL_STATUS_META[run.status];
                  const isSelected = selectedRun?.id === run.id;
                  return (
                    <tr
                      key={run.id}
                      onClick={() => setSelectedRunId(run.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-brand-50/60 dark:bg-brand-950/30"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <td className="py-2.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                        {run.run_number}
                      </td>
                      <td className="py-2.5">
                        <p className="font-medium">{run.fiscal_period_name_ar}</p>
                        <p className="text-[11px] text-slate-500">
                          {run.branch_name} • صرف {run.pay_date}
                        </p>
                      </td>
                      <td className="py-2.5 text-end font-mono tabular-nums">
                        {run.employees_count}
                      </td>
                      <td className="py-2.5 text-end font-mono tabular-nums">
                        {formatMoney(run.total_gross, currencyCode)}
                      </td>
                      <td className="py-2.5 text-end font-mono tabular-nums text-rose-700 dark:text-rose-400">
                        {formatMoney(run.total_deductions, currencyCode)}
                      </td>
                      <td className="py-2.5 text-end font-mono font-bold tabular-nums">
                        {formatMoney(run.total_net_pay, currencyCode)}
                      </td>
                      <td className="py-2.5">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </td>
                      <td
                        className="py-2.5 text-end"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {canManage && isTenantWritable && run.status === "draft" ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleApprove(run.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-brand-300 bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              اعتماد
                            </button>
                          ) : null}
                          {canPost &&
                          isTenantWritable &&
                          (run.status === "draft" || run.status === "approved") ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handlePost(run.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800"
                            >
                              <Send className="h-3.5 w-3.5" />
                              ترحيل الاستحقاق
                            </button>
                          ) : null}
                          {canPost && isTenantWritable && run.status === "posted" ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => setPayModalRunId(run.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              صرف الرواتب
                            </button>
                          ) : null}
                          {canPost &&
                          isTenantWritable &&
                          (run.status === "posted" || run.status === "paid") ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleReverse(run.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              عكس
                            </button>
                          ) : null}
                          {run.accrual_journal_entry_id ? (
                            <Link
                              href={`/accounting/journals/${run.accrual_journal_entry_id}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <FileCheck2 className="h-3.5 w-3.5" />
                              قيد الاستحقاق
                            </Link>
                          ) : null}
                          {run.payment_journal_entry_id ? (
                            <Link
                              href={`/accounting/journals/${run.payment_journal_entry_id}`}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                            >
                              <FileCheck2 className="h-3.5 w-3.5" />
                              قيد الصرف
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {payModalRunId ? (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              صرف صافي الرواتب من الخزينة أو الحساب البنكي
            </h3>
            <button
              type="button"
              onClick={() => setPayModalRunId(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form onSubmit={handleDisburse} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              value={disburseTreasuryId}
              onChange={(e) => setDisburseTreasuryId(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">اختر الخزينة أو البنك *</option>
              {treasuryAccounts.map((ta) => (
                <option key={ta.id} value={ta.id}>
                  {ta.code} — {ta.name_ar} ({ta.currency_code})
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={disburseDate}
              onChange={(e) => setDisburseDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              disabled={isPending}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {isPending ? "جاري الصرف..." : "تأكيد الصرف وترحيل القيد"}
            </button>
          </form>
        </Card>
      ) : null}

      {selectedRun ? (
        <Card>
          <CardHeader
            title={`تفاصيل قسائم الأجر — ${selectedRun.run_number}`}
            subtitle={`حصة الشركة في التأمينات الاجتماعية: ${formatMoney(selectedRun.total_employer_insurance, currencyCode)} | سلف مستردة: ${formatMoney(selectedRun.total_advances_recovered, currencyCode)}`}
            action={<PrintDocumentButton label="طباعة كشف الرواتب / PDF" />}
          />
          <DataTable
            rows={selectedLines}
            columns={lineColumns}
            getRowId={(r) => r.id}
            exportFilename={`mk-erp-payslips-${selectedRun.run_number}`}
            emptyMessage="لا توجد قسائم أجر في هذا المسير."
          />
        </Card>
      ) : null}
    </div>
  );
}
