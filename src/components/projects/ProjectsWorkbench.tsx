"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  ExternalLink,
  ListTodo,
  Plus,
  ReceiptText,
} from "lucide-react";
import {
  billProjectTimesheetsAction,
  logProjectTimesheetAction,
  upsertProjectAction,
  upsertProjectTaskAction,
} from "@/app/actions/wave5";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  CustomerRecord,
  EmployeeRecord,
  ErpProjectBillingMode,
  ErpProjectRecord,
  ErpProjectStatus,
  ErpProjectTaskRecord,
  ErpProjectTaskStage,
  ErpProjectTimesheetRecord,
  ErpTaskPriority,
  ItemRecord,
} from "@/types";

interface ProjectsWorkbenchProps {
  projects: ErpProjectRecord[];
  tasks: ErpProjectTaskRecord[];
  timesheets: ErpProjectTimesheetRecord[];
  customers: CustomerRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  accounts: AccountRecord[];
  serviceItems: ItemRecord[];
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  canBill: boolean;
}

const PROJECT_STATUS_META: Record<
  ErpProjectStatus,
  { label: string; variant: "brand" | "emerald" | "amber" | "rose" | "slate" }
> = {
  planning: { label: "تخطيط", variant: "slate" },
  active: { label: "نشط", variant: "emerald" },
  on_hold: { label: "متوقف مؤقتًا", variant: "amber" },
  completed: { label: "مكتمل", variant: "brand" },
  cancelled: { label: "ملغى", variant: "rose" },
};

const TASK_STAGE_META: Record<
  ErpProjectTaskStage,
  { label: string; variant: "brand" | "emerald" | "amber" | "slate" }
> = {
  todo: { label: "قيد الانتظار", variant: "slate" },
  in_progress: { label: "جاري التنفيذ", variant: "brand" },
  review: { label: "مراجعة", variant: "amber" },
  done: { label: "منجز", variant: "emerald" },
};

export function ProjectsWorkbench({
  projects,
  tasks,
  timesheets,
  customers,
  employees,
  branches,
  costCenters,
  accounts,
  serviceItems,
  currencyCode,
  activeBranchId,
  canManage,
  canBill,
}: ProjectsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"projects" | "tasks" | "timesheets" | "billing">(
    "projects"
  );
  const [lastCreatedInvoiceId, setLastCreatedInvoiceId] = useState<string | null>(
    null
  );

  // Project form
  const defaultBranchId =
    activeBranchId !== "all" ? activeBranchId : (branches[0]?.id ?? "");
  const [projBranchId, setProjBranchId] = useState(defaultBranchId);
  const [projCode, setProjCode] = useState("");
  const [projNameAr, setProjNameAr] = useState("");
  const [projCustomerId, setProjCustomerId] = useState(customers[0]?.id ?? "");
  const [projCcId, setProjCcId] = useState(costCenters[0]?.id ?? "");
  const [projManagerId, setProjManagerId] = useState(employees[0]?.id ?? "");
  const [projBillingMode, setProjBillingMode] =
    useState<ErpProjectBillingMode>("time_and_materials");
  const [projBudget, setProjBudget] = useState("25000");
  const [projRate, setProjRate] = useState("350");
  const [projStart, setProjStart] = useState(new Date().toISOString().slice(0, 10));

  // Task form
  const [taskProjectId, setTaskProjectId] = useState(projects[0]?.id ?? "");
  const [taskTitleAr, setTaskTitleAr] = useState("");
  const [taskEmpId, setTaskEmpId] = useState(employees[0]?.id ?? "");
  const [taskPriority, setTaskPriority] = useState<ErpTaskPriority>("medium");
  const [taskEstHours, setTaskEstHours] = useState("8");

  // Timesheet form
  const [tsProjectId, setTsProjectId] = useState(projects[0]?.id ?? "");
  const [tsEmpId, setTsEmpId] = useState(employees[0]?.id ?? "");
  const [tsTaskId, setTsTaskId] = useState("");
  const [tsDate, setTsDate] = useState(new Date().toISOString().slice(0, 10));
  const [tsHours, setTsHours] = useState("4");
  const [tsBillable, setTsBillable] = useState(true);
  const [tsNotes, setTsNotes] = useState("");

  // Billing form
  const billableProjects = useMemo(
    () =>
      projects.filter(
        (p) => p.customer_id && p.unbilled_billable_hours > 0
      ),
    [projects]
  );
  const [billProjectId, setBillProjectId] = useState(
    billableProjects[0]?.id ?? ""
  );
  const revenueAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "revenue"),
    [accounts]
  );
  const arAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "asset"),
    [accounts]
  );
  const [billArGlId, setBillArGlId] = useState(arAccounts[0]?.id ?? "");
  const [billSalesGlId, setBillSalesGlId] = useState(revenueAccounts[0]?.id ?? "");
  const [billServiceItemId, setBillServiceItemId] = useState(
    serviceItems[0]?.id ?? ""
  );
  const [billDate, setBillDate] = useState(new Date().toISOString().slice(0, 10));
  const [billDueDate, setBillDueDate] = useState(
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  );

  const summary = useMemo(() => {
    const activeCount = projects.filter((p) => p.status === "active").length;
    const totalHours = projects.reduce((s, p) => s + p.total_hours_logged, 0);
    const totalCost = projects.reduce((s, p) => s + p.total_labor_cost, 0);
    const unbilledAmount = projects.reduce(
      (s, p) => s + p.unbilled_billable_amount,
      0
    );
    return { activeCount, totalHours, totalCost, unbilledAmount };
  }, [projects]);

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertProjectAction({
        branchId: projBranchId,
        code: projCode,
        nameAr: projNameAr,
        customerId: projCustomerId || null,
        costCenterId: projCcId || null,
        managerEmployeeId: projManagerId || null,
        billingMode: projBillingMode,
        budgetAmount: Number(projBudget) || 0,
        hourlyBillRate: Number(projRate) || 0,
        startDate: projStart,
        status: "active",
      });
      if (res.status === "success") {
        setProjCode("");
        setProjNameAr("");
      }
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertProjectTaskAction({
        projectId: taskProjectId,
        titleAr: taskTitleAr,
        assignedEmployeeId: taskEmpId || null,
        stage: "todo",
        priority: taskPriority,
        estimatedHours: Number(taskEstHours) || 0,
      });
      if (res.status === "success") setTaskTitleAr("");
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleMoveTaskStage = (
    task: ErpProjectTaskRecord,
    nextStage: ErpProjectTaskStage
  ) => {
    startTransition(async () => {
      const res = await upsertProjectTaskAction({
        projectId: task.project_id,
        taskId: task.id,
        stage: nextStage,
      });
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleLogTimesheet = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await logProjectTimesheetAction({
        projectId: tsProjectId,
        employeeId: tsEmpId,
        taskId: tsTaskId || null,
        workDate: tsDate,
        hours: Number(tsHours) || 1,
        isBillable: tsBillable,
        notes: tsNotes || null,
      });
      if (res.status === "success") setTsNotes("");
      pushToast({
        title: res.status === "success" ? "تم التسجيل" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleBillTimesheets = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await billProjectTimesheetsAction({
        projectId: billProjectId,
        invoiceDate: billDate,
        dueDate: billDueDate,
        receivableGlAccountId: billArGlId || null,
        salesGlAccountId: billSalesGlId || null,
        serviceItemId: billServiceItemId || null,
      });
      if (res.status === "success" && res.data?.salesInvoiceId) {
        setLastCreatedInvoiceId(res.data.salesInvoiceId);
      }
      pushToast({
        title: res.status === "success" ? "تم إصدار مسودة الفاتورة" : "تعذّر الفوترة",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const projectColumns: DataTableColumn<ErpProjectRecord>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.code,
      sortable: true,
      render: (r) => <span className="font-mono font-bold">{r.code}</span>,
    },
    {
      id: "name",
      header: "المشروع والعميل",
      accessor: (r) => `${r.name_ar} ${r.customer_name_ar ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {r.name_ar}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.customer_name_ar ? `العميل: ${r.customer_name_ar}` : "مشروع داخلي"} •{" "}
            {r.branch_name ?? "—"}
          </p>
        </div>
      ),
    },
    {
      id: "hours",
      header: "الساعات المسجلة",
      accessor: (r) => r.total_hours_logged,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono tabular-nums">
          {r.total_hours_logged.toFixed(2)} س
        </span>
      ),
    },
    {
      id: "cost",
      header: "التكلفة الفعلية",
      accessor: (r) => r.total_labor_cost,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {formatMoney(r.total_labor_cost, currencyCode)}
        </span>
      ),
    },
    {
      id: "unbilled",
      header: "قابل للفوترة (غير مفوتر)",
      accessor: (r) => r.unbilled_billable_amount,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
          {formatMoney(r.unbilled_billable_amount, currencyCode)}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => {
        const meta = PROJECT_STATUS_META[r.status] ?? PROJECT_STATUS_META.active;
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
  ];

  const timesheetColumns: DataTableColumn<ErpProjectTimesheetRecord>[] = [
    {
      id: "date",
      header: "التاريخ",
      accessor: (r) => r.work_date,
      sortable: true,
      render: (r) => <span className="font-mono">{r.work_date}</span>,
    },
    {
      id: "project",
      header: "المشروع والمهمة",
      accessor: (r) => `${r.project_code ?? ""} ${r.task_title_ar ?? ""}`,
      render: (r) => (
        <div>
          <p className="font-semibold">
            {r.project_code} — {r.project_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.task_title_ar ?? "عام"} • {r.employee_name_ar}
          </p>
        </div>
      ),
    },
    {
      id: "hours",
      header: "الساعات",
      accessor: (r) => r.hours,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono font-bold">{r.hours}</span>,
    },
    {
      id: "bill",
      header: "قيمة الفوترة",
      accessor: (r) => (r.is_billable ? r.hours * r.hourly_bill_rate : 0),
      align: "end",
      render: (r) =>
        r.is_billable ? (
          <span className="font-mono tabular-nums">
            {formatMoney(r.hours * r.hourly_bill_rate, currencyCode)}
          </span>
        ) : (
          <span className="text-slate-400">داخلي</span>
        ),
    },
    {
      id: "billed",
      header: "حالة الفوترة",
      accessor: (r) => (r.billed_sales_invoice_id ? "billed" : "unbilled"),
      render: (r) =>
        r.billed_sales_invoice_id ? (
          <Link
            href={`/sales/${r.billed_sales_invoice_id}`}
            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
          >
            <span>تمت الفوترة</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        ) : (
          <Badge variant={r.is_billable ? "amber" : "slate"}>
            {r.is_billable ? "جاهز للفوترة" : "غير قابل للفوترة"}
          </Badge>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>المشاريع النشطة</span>
            <Briefcase className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {summary.activeCount} / {projects.length}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إجمالي الساعات المسجلة</span>
            <Clock className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {summary.totalHours.toFixed(1)} س
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تكلفة العمالة الفعلية</span>
            <ListTodo className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatMoney(summary.totalCost, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>ساعات جاهزة للفوترة</span>
            <ReceiptText className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(summary.unbilledAmount, currencyCode)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {(
          [
            { id: "projects", label: "المشاريع والربحية" },
            { id: "tasks", label: `المهام (${tasks.length})` },
            { id: "timesheets", label: `ساعات العمل (${timesheets.length})` },
            { id: "billing", label: "فوترة الساعات للعملاء" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === item.id
                ? "bg-brand-700 text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "projects" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <Card>
              <CardHeader
                title="سجل المشاريع والربحية"
                subtitle="تتبع الميزانيات والساعات والتكاليف مقارنة بالمبالغ القابلة للفوترة"
              />
              <DataTable
                rows={projects}
                columns={projectColumns}
                getRowId={(r) => r.id}
                exportFilename="mk-erp-projects"
                emptyMessage="لا توجد مشاريع مسجلة بعد."
              />
            </Card>
          </div>

          <Card className="h-fit xl:col-span-4">
            <CardHeader
              title="إنشاء مشروع جديد"
              subtitle="يرتبط بالعميل والفرع ومركز التكلفة"
              action={<Plus className="h-4 w-4 text-brand-600" />}
            />
            {canManage ? (
              <form onSubmit={handleCreateProject} className="space-y-3 p-5 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-semibold">كود المشروع</label>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      placeholder="PRJ-2026-01"
                      value={projCode}
                      onChange={(e) => setProjCode(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">الفرع</label>
                    <select
                      required
                      value={projBranchId}
                      onChange={(e) => setProjBranchId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name_ar || b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold">اسم المشروع</label>
                  <input
                    type="text"
                    required
                    value={projNameAr}
                    onChange={(e) => setProjNameAr(e.target.value)}
                    placeholder="تنفيذ وتطوير نظام ERP..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold">العميل</label>
                  <select
                    value={projCustomerId}
                    onChange={(e) => setProjCustomerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">مشروع داخلي (بدون عميل)</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-semibold">مدير المشروع</label>
                    <select
                      value={projManagerId}
                      onChange={(e) => setProjManagerId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="">—</option>
                      {employees.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.full_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">مركز التكلفة</label>
                    <select
                      value={projCcId}
                      onChange={(e) => setProjCcId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="">—</option>
                      {costCenters.map((cc) => (
                        <option key={cc.id} value={cc.id}>
                          {cc.name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-semibold">سعر الساعة</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={projRate}
                      onChange={(e) => setProjRate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">الميزانية</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={projBudget}
                      onChange={(e) => setProjBudget(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-semibold">نمط الفوترة</label>
                    <select
                      value={projBillingMode}
                      onChange={(e) =>
                        setProjBillingMode(e.target.value as ErpProjectBillingMode)
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="time_and_materials">بالساعات (T&M)</option>
                      <option value="fixed_fee">عقد ثابت</option>
                      <option value="internal">مشروع داخلي</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">تاريخ البدء</label>
                    <input
                      type="date"
                      value={projStart}
                      onChange={(e) => setProjStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isPending}
                  className="w-full rounded-lg bg-brand-700 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {isPending ? "جاري الحفظ..." : "حفظ المشروع"}
                </button>
              </form>
            ) : (
              <p className="p-5 text-xs text-slate-500">
                صلاحية <code className="font-mono">projects.manage</code> مطلوبة لإنشاء المشاريع.
              </p>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "tasks" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="space-y-3 xl:col-span-8">
            {tasks.length === 0 ? (
              <Card className="p-8 text-center text-xs text-slate-500">
                لا توجد مهام مسجلة بعد.
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {tasks.map((t) => {
                  const st = TASK_STAGE_META[t.stage] ?? TASK_STAGE_META.todo;
                  return (
                    <Card key={t.id} className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-[11px] text-slate-500">
                            {t.project_code} — {t.project_name_ar}
                          </p>
                          <h3 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                            {t.title_ar}
                          </h3>
                        </div>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500">
                        المسؤول: {t.assigned_employee_name ?? "غير محدد"} • المقدر:{" "}
                        {t.estimated_hours} س
                      </p>
                      {canManage ? (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                          {(["todo", "in_progress", "review", "done"] as const).map(
                            (stage) => (
                              <button
                                key={stage}
                                type="button"
                                disabled={isPending || t.stage === stage}
                                onClick={() => handleMoveTaskStage(t, stage)}
                                className={`rounded px-2 py-1 text-[11px] font-medium ${
                                  t.stage === stage
                                    ? "bg-brand-700 text-white"
                                    : "border border-slate-200 hover:bg-slate-50 dark:border-slate-700"
                                }`}
                              >
                                {TASK_STAGE_META[stage].label}
                              </button>
                            )
                          )}
                        </div>
                      ) : null}
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          <Card className="h-fit xl:col-span-4">
            <CardHeader title="إضافة مهمة جديدة" subtitle="توزيع مهام التنفيذ" />
            {canManage ? (
              <form onSubmit={handleCreateTask} className="space-y-3 p-5 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">المشروع</label>
                  <select
                    required
                    value={taskProjectId}
                    onChange={(e) => setTaskProjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">عنوان المهمة</label>
                  <input
                    type="text"
                    required
                    value={taskTitleAr}
                    onChange={(e) => setTaskTitleAr(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold">الموظف</label>
                    <select
                      value={taskEmpId}
                      onChange={(e) => setTaskEmpId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="">—</option>
                      {employees.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.full_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">الأولوية</label>
                    <select
                      value={taskPriority}
                      onChange={(e) =>
                        setTaskPriority(e.target.value as ErpTaskPriority)
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="low">منخفضة</option>
                      <option value="medium">متوسطة</option>
                      <option value="high">عالية</option>
                      <option value="urgent">عاجلة</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الساعات المقدرة</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    dir="ltr"
                    value={taskEstHours}
                    onChange={(e) => setTaskEstHours(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isPending || projects.length === 0}
                  className="w-full rounded-lg bg-brand-700 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  إضافة المهمة
                </button>
              </form>
            ) : (
              <p className="p-5 text-xs text-slate-500">عرض فقط</p>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "timesheets" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <Card>
              <CardHeader
                title="سجل ساعات العمل (Timesheets)"
                subtitle="تُحتسب تكلفة الساعة تلقائيًا من راتب الموظف وسعر الفوترة من المشروع"
              />
              <DataTable
                rows={timesheets}
                columns={timesheetColumns}
                getRowId={(r) => r.id}
                exportFilename="mk-erp-timesheets"
                emptyMessage="لم يتم تسجيل ساعات عمل بعد."
              />
            </Card>
          </div>

          <Card className="h-fit xl:col-span-4">
            <CardHeader title="تسجيل ساعات عمل" subtitle="إدراج ساعات للمشروع" />
            {canManage ? (
              <form onSubmit={handleLogTimesheet} className="space-y-3 p-5 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">المشروع</label>
                  <select
                    required
                    value={tsProjectId}
                    onChange={(e) => setTsProjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الموظف</label>
                  <select
                    required
                    value={tsEmpId}
                    onChange={(e) => setTsEmpId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {employees.map((em) => (
                      <option key={em.id} value={em.id}>
                        {em.full_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">المهمة (اختياري)</label>
                  <select
                    value={tsTaskId}
                    onChange={(e) => setTsTaskId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">عام على المشروع</option>
                    {tasks
                      .filter((tk) => tk.project_id === tsProjectId)
                      .map((tk) => (
                        <option key={tk.id} value={tk.id}>
                          {tk.title_ar}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold">التاريخ</label>
                    <input
                      type="date"
                      required
                      value={tsDate}
                      onChange={(e) => setTsDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">عدد الساعات</label>
                    <input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="24"
                      required
                      dir="ltr"
                      value={tsHours}
                      onChange={(e) => setTsHours(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={tsBillable}
                    onChange={(e) => setTsBillable(e.target.checked)}
                  />
                  <span>ساعات قابلة للفوترة على العميل (Billable)</span>
                </label>
                <input
                  type="text"
                  value={tsNotes}
                  onChange={(e) => setTsNotes(e.target.value)}
                  placeholder="وصف العمل المنجز..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={isPending || projects.length === 0 || employees.length === 0}
                  className="w-full rounded-lg bg-brand-700 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  تسجيل الساعات
                </button>
              </form>
            ) : (
              <p className="p-5 text-xs text-slate-500">عرض فقط</p>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "billing" ? (
        <Card className="p-6">
          <div className="max-w-2xl space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                تحويل ساعات العمل غير المفوترة إلى فاتورة مبيعات
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                يجمع النظام كل الساعات القابلة للفوترة وغير المفوترة للمشروع المحدد وينشئ مسودة فاتورة مبيعات جاهزة للمراجعة والترحيل.
              </p>
            </div>

            {lastCreatedInvoiceId ? (
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <span className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4" />
                  تم إصدار مسودة فاتورة المبيعات بنجاح!
                </span>
                <Link
                  href={`/sales/${lastCreatedInvoiceId}`}
                  className="inline-flex items-center gap-1 font-bold underline"
                >
                  <span>فتح الفاتورة للترحيل</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : null}

            {canBill ? (
              <form onSubmit={handleBillTimesheets} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">المشروع</label>
                  <select
                    required
                    value={billProjectId}
                    onChange={(e) => setBillProjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {billableProjects.length === 0 ? (
                      <option value="">لا توجد مشاريع بساعات قابلة للفوترة حاليًا</option>
                    ) : (
                      billableProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name_ar} ({p.unbilled_billable_hours} س ={" "}
                          {formatMoney(p.unbilled_billable_amount, currencyCode)})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold">حساب الذمم المدينة (AR)</label>
                    <select
                      value={billArGlId}
                      onChange={(e) => setBillArGlId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {arAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} — {a.account_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">حساب إيرادات المشاريع</label>
                    <select
                      value={billSalesGlId}
                      onChange={(e) => setBillSalesGlId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {revenueAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} — {a.account_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-semibold">صنف الخدمة (اختياري)</label>
                    <select
                      value={billServiceItemId}
                      onChange={(e) => setBillServiceItemId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="">إنشاء تلقائي (SRV-PROJ)</option>
                      {serviceItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">تاريخ الفاتورة</label>
                    <input
                      type="date"
                      required
                      value={billDate}
                      onChange={(e) => setBillDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">تاريخ الاستحقاق</label>
                    <input
                      type="date"
                      required
                      value={billDueDate}
                      onChange={(e) => setBillDueDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isPending || billableProjects.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <ReceiptText className="h-4 w-4" />
                  <span>إصدار فاتورة مبيعات بالساعات غير المفوترة</span>
                </button>
              </form>
            ) : (
              <p className="text-xs text-amber-700">
                تتطلب الفوترة صلاحيتي <code className="font-mono">projects.bill</code> و{" "}
                <code className="font-mono">sales.create</code>.
              </p>
            )}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
