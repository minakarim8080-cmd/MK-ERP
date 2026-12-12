"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Edit3, Plus, X } from "lucide-react";
import {
  createDepartmentAction,
  createEmployeeAction,
  createEmployeeAdjustmentAction,
  type OperationsActionState,
} from "@/app/actions/expenses";
import { updateEmployeePayrollProfileAction } from "@/app/actions/hr-payroll";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  BranchRecord,
  CostCenterRecord,
  DepartmentRecord,
  EmployeeAdjustmentRecord,
  EmployeeRecord,
  EmployeeStatus,
} from "@/types";

const INITIAL_STATE: OperationsActionState = { status: "idle", message: null };

interface HrManagerProps {
  currencyCode: string;
  departments: DepartmentRecord[];
  employees: EmployeeRecord[];
  adjustments: EmployeeAdjustmentRecord[];
  branches: BranchRecord[];
  costCenters?: CostCenterRecord[];
  canManage: boolean;
  isTenantWritable?: boolean;
}

const ADJ_LABELS: Record<string, string> = {
  advance: "سلفة",
  deduction: "خصم",
  bonus: "حافز / مكافأة",
};

export function HrManager({
  currencyCode,
  departments,
  employees,
  adjustments,
  branches,
  costCenters = [],
  canManage,
  isTenantWritable = true,
}: HrManagerProps) {
  const { pushToast } = useUiPreferences();
  const [panel, setPanel] = useState<"employee" | "dept" | "adj" | null>(null);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null>(null);
  const [isProfilePending, startProfileTransition] = useTransition();
  const [editBaseSalary, setEditBaseSalary] = useState(0);
  const [editHousing, setEditHousing] = useState(0);
  const [editTransport, setEditTransport] = useState(0);
  const [editOther, setEditOther] = useState(0);
  const [editSiEmp, setEditSiEmp] = useState(11);
  const [editSiEr, setEditSiEr] = useState(18.75);
  const [editTax, setEditTax] = useState(0);
  const [editPayMethod, setEditPayMethod] = useState<"bank" | "cash">("bank");
  const [editIban, setEditIban] = useState("");
  const [editQuota, setEditQuota] = useState(21);
  const [editCcId, setEditCcId] = useState("");
  const [editStatus, setEditStatus] = useState<EmployeeStatus>("active");
  const today = new Date().toISOString().slice(0, 10);

  const openEditProfile = (emp: EmployeeRecord) => {
    setEditingEmp(emp);
    setEditBaseSalary(emp.base_salary);
    setEditHousing(emp.housing_allowance ?? 0);
    setEditTransport(emp.transport_allowance ?? 0);
    setEditOther(emp.other_allowance ?? 0);
    setEditSiEmp(emp.social_insurance_employee_pct ?? 11);
    setEditSiEr(emp.social_insurance_employer_pct ?? 18.75);
    setEditTax(emp.income_tax_fixed ?? 0);
    setEditPayMethod(emp.payment_method ?? "bank");
    setEditIban(emp.bank_account_iban ?? "");
    setEditQuota(emp.annual_leave_quota_days ?? 21);
    setEditCcId(emp.cost_center_id ?? "");
    setEditStatus(emp.status);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;
    startProfileTransition(async () => {
      const res = await updateEmployeePayrollProfileAction({
        employeeId: editingEmp.id,
        baseSalary: editBaseSalary,
        housingAllowance: editHousing,
        transportAllowance: editTransport,
        otherAllowance: editOther,
        socialInsuranceEmployeePct: editSiEmp,
        socialInsuranceEmployerPct: editSiEr,
        incomeTaxFixed: editTax,
        paymentMethod: editPayMethod,
        bankAccountIban: editIban,
        annualLeaveQuotaDays: editQuota,
        costCenterId: editCcId || null,
        status: editStatus,
      });
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setEditingEmp(null);
    });
  };

  const [empState, empAction, empPending] = useActionState(
    createEmployeeAction,
    INITIAL_STATE
  );
  const [deptState, deptAction, deptPending] = useActionState(
    createDepartmentAction,
    INITIAL_STATE
  );
  const [adjState, adjAction, adjPending] = useActionState(
    createEmployeeAdjustmentAction,
    INITIAL_STATE
  );

  useEffect(() => {
    for (const s of [empState, deptState, adjState]) {
      if (s.status !== "idle" && s.message) {
        pushToast({
          title: s.status === "success" ? "تم الحفظ" : "خطأ",
          description: s.message,
          variant: s.status === "success" ? "success" : "error",
        });
        if (s.status === "success") setPanel(null);
      }
    }
  }, [empState, deptState, adjState, pushToast]);

  const empColumns: DataTableColumn<EmployeeRecord>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.employee_code,
      sortable: true,
      render: (r) => (
        <span className="font-mono text-xs font-semibold">{r.employee_code}</span>
      ),
    },
    {
      id: "name",
      header: "الموظف",
      accessor: (r) => r.full_name_ar,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.full_name_ar}
          </p>
          <p className="text-[11px] text-slate-500">{r.job_title_ar}</p>
        </div>
      ),
    },
    {
      id: "dept",
      header: "القسم / الفرع",
      accessor: (r) => `${r.department_name_ar ?? ""} ${r.branch_name ?? ""}`,
      render: (r) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {r.department_name_ar ?? "—"} • {r.branch_name ?? "عام"}
        </span>
      ),
    },
    {
      id: "salary",
      header: "الأساسي / البدلات",
      accessor: (r) =>
        r.base_salary +
        (r.housing_allowance ?? 0) +
        (r.transport_allowance ?? 0) +
        (r.other_allowance ?? 0),
      sortable: true,
      align: "end",
      render: (r) => {
        const allow =
          (r.housing_allowance ?? 0) +
          (r.transport_allowance ?? 0) +
          (r.other_allowance ?? 0);
        return (
          <div className="text-end">
            <span className="font-mono text-xs font-semibold tabular-nums">
              {formatMoney(r.base_salary, currencyCode)}
            </span>
            {allow > 0 ? (
              <p className="font-mono text-[10px] text-emerald-600">
                +{formatMoney(allow, currencyCode)} بدلات
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => (
        <div className="flex items-center gap-2">
          <Badge variant={r.status === "active" ? "emerald" : "slate"}>
            {r.status === "active"
              ? "نشط"
              : r.status === "on_leave"
                ? "في إجازة"
                : "منتهي الخدمة"}
          </Badge>
          {canManage && isTenantWritable ? (
            <button
              type="button"
              onClick={() => openEditProfile(r)}
              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
            >
              <Edit3 className="h-3 w-3" />
              البدلات والهيكل
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPanel(panel === "employee" ? null : "employee")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة موظف</span>
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === "dept" ? null : "dept")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-4 w-4" />
            <span>إدارة الأقسام ({departments.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setPanel(panel === "adj" ? null : "adj")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-4 w-4" />
            <span>تسجيل سلفة / خصم / حافز</span>
          </button>
        </div>
      ) : null}

      {panel === "dept" ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            إنشاء قسم وظيفي جديد
          </h3>
          <form action={deptAction} className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <input
              name="code"
              required
              placeholder="الكود (SLS)"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_ar"
              required
              placeholder="اسم القسم بالعربية"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_en"
              required
              placeholder="Department Name"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <select
              name="branch_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">كل الفروع</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name_ar || b.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={deptPending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              {deptPending ? "جاري الحفظ..." : "حفظ القسم"}
            </button>
          </form>
        </Card>
      ) : null}

      {panel === "employee" ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            تسجيل موظف جديد
          </h3>
          <form action={empAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              name="employee_code"
              required
              placeholder="كود الموظف (EMP-001) *"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="full_name_ar"
              required
              placeholder="الاسم الكامل بالعربية *"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="full_name_en"
              required
              placeholder="Full Name (English) *"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="job_title_ar"
              required
              placeholder="المسمى الوظيفي *"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <select
              name="department_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">القسم</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name_ar}
                </option>
              ))}
            </select>
            <select
              name="branch_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">الفرع</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name_ar || b.name}
                </option>
              ))}
            </select>
            <input
              name="base_salary"
              type="number"
              step="0.01"
              min="0"
              defaultValue="0"
              placeholder="الراتب الأساسي"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="phone"
              placeholder="الهاتف"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              disabled={empPending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              {empPending ? "جاري الحفظ..." : "حفظ الموظف"}
            </button>
          </form>
        </Card>
      ) : null}

      {panel === "adj" ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            تسجيل سلفة أو خصم أو حافز موظف
          </h3>
          <form action={adjAction} className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <select
              name="employee_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">اختر الموظف *</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employee_code} — {e.full_name_ar}
                </option>
              ))}
            </select>
            <select
              name="adjustment_type"
              defaultValue="advance"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="advance">سلفة</option>
              <option value="deduction">خصم</option>
              <option value="bonus">حافز / مكافأة</option>
            </select>
            <input
              name="adjustment_date"
              type="date"
              defaultValue={today}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="المبلغ *"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              disabled={adjPending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              {adjPending ? "جاري الحفظ..." : "تسجيل الحركة"}
            </button>
          </form>
        </Card>
      ) : null}

      <Card>
        <DataTable
          rows={employees}
          columns={empColumns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-employees"
          emptyMessage="لا يوجد موظفون مسجلون بعد."
        />
      </Card>

      {editingEmp ? (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              هيكل الراتب والبدلات والتأمينات — {editingEmp.full_name_ar} ({editingEmp.employee_code})
            </h3>
            <button
              type="button"
              onClick={() => setEditingEmp(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form onSubmit={handleSaveProfile} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">الراتب الأساسي</label>
              <input type="number" step="0.01" min="0" value={editBaseSalary} onChange={(e) => setEditBaseSalary(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">بدل سكن</label>
              <input type="number" step="0.01" min="0" value={editHousing} onChange={(e) => setEditHousing(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">بدل انتقال</label>
              <input type="number" step="0.01" min="0" value={editTransport} onChange={(e) => setEditTransport(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">بدلات أخرى</label>
              <input type="number" step="0.01" min="0" value={editOther} onChange={(e) => setEditOther(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">تأمينات الموظف (%)</label>
              <input type="number" step="0.25" min="0" max="100" value={editSiEmp} onChange={(e) => setEditSiEmp(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">تأمينات الشركة (%)</label>
              <input type="number" step="0.25" min="0" max="100" value={editSiEr} onChange={(e) => setEditSiEr(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">ضريبة كسب عمل شهرية</label>
              <input type="number" step="0.01" min="0" value={editTax} onChange={(e) => setEditTax(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">رصيد الإجازة السنوية (يوم)</label>
              <input type="number" step="0.5" min="0" value={editQuota} onChange={(e) => setEditQuota(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">طريقة الصرف</label>
              <select value={editPayMethod} onChange={(e) => setEditPayMethod(e.target.value as "bank" | "cash")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                <option value="bank">تحويل بنكي</option>
                <option value="cash">نقدي</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">الحساب البنكي / IBAN</label>
              <input type="text" value={editIban} onChange={(e) => setEditIban(e.target.value)} placeholder="EG..." className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">مركز التكلفة</label>
              <select value={editCcId} onChange={(e) => setEditCcId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                <option value="">حسب القسم / بدون</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>{cc.code} — {cc.name_ar}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-2">
              <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as EmployeeStatus)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                <option value="active">نشط</option>
                <option value="on_leave">في إجازة</option>
                <option value="terminated">منتهي الخدمة</option>
              </select>
              <button type="submit" disabled={isProfilePending} className="whitespace-nowrap rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
                {isProfilePending ? "حفظ..." : "حفظ الهيكل"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
          سجل السلف والخصومات والحوافز
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 text-start">التاريخ</th>
                <th className="py-2 text-start">الموظف</th>
                <th className="py-2 text-start">النوع</th>
                <th className="py-2 text-end">المبلغ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {adjustments.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-400">
                    لا توجد حركات مسجلة بعد.
                  </td>
                </tr>
              ) : (
                adjustments.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 font-mono">{a.adjustment_date}</td>
                    <td className="py-2 font-medium">{a.employee_name_ar}</td>
                    <td className="py-2">
                      <Badge variant="slate">
                        {ADJ_LABELS[a.adjustment_type] ?? a.adjustment_type}
                      </Badge>
                    </td>
                    <td className="py-2 text-end font-mono font-bold tabular-nums">
                      {formatMoney(a.amount, currencyCode)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
