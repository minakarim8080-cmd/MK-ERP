"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Clock, HelpCircle, Plus } from "lucide-react";
import {
  createSupportTicketAction,
  updateSupportTicketStatusAction,
} from "@/app/actions/wave5";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  BranchRecord,
  CustomerRecord,
  EmployeeRecord,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
} from "@/types";

interface SupportHelpdeskWorkbenchProps {
  tickets: SupportTicketRecord[];
  customers: CustomerRecord[];
  projects: Array<{ id: string; code: string; name_ar: string }>;
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  activeBranchId: string | "all";
  canManage: boolean;
}

const PRIORITY_META: Record<
  SupportTicketPriority,
  { label: string; variant: "slate" | "brand" | "amber" | "rose" }
> = {
  low: { label: "منخفضة", variant: "slate" },
  medium: { label: "متوسطة", variant: "brand" },
  high: { label: "عالية", variant: "amber" },
  urgent: { label: "حرجة (4س)", variant: "rose" },
};

const STATUS_META: Record<
  SupportTicketStatus,
  { label: string; variant: "rose" | "brand" | "amber" | "emerald" | "slate" }
> = {
  open: { label: "مفتوحة", variant: "rose" },
  in_progress: { label: "قيد المعالجة", variant: "brand" },
  waiting_customer: { label: "بانتظار العميل", variant: "amber" },
  resolved: { label: "تم الحل", variant: "emerald" },
  closed: { label: "مغلقة", variant: "slate" },
};

export function SupportHelpdeskWorkbench({
  tickets,
  customers,
  projects,
  employees,
  branches,
  activeBranchId,
  canManage,
}: SupportHelpdeskWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<SupportTicketCategory>("technical");
  const [priority, setPriority] = useState<SupportTicketPriority>("medium");
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [projectId, setProjectId] = useState("");
  const [branchId, setBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : (branches[0]?.id ?? "")
  );
  const [assignedEmpId, setAssignedEmpId] = useState(employees[0]?.id ?? "");

  const metrics = useMemo(() => {
    const open = tickets.filter(
      (t) => t.status !== "resolved" && t.status !== "closed"
    ).length;
    const breached = tickets.filter((t) => t.is_sla_breached).length;
    const urgent = tickets.filter(
      (t) =>
        t.priority === "urgent" &&
        t.status !== "resolved" &&
        t.status !== "closed"
    ).length;
    const resolved = tickets.filter(
      (t) => t.status === "resolved" || t.status === "closed"
    ).length;
    return { open, breached, urgent, resolved };
  }, [tickets]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createSupportTicketAction({
        subject,
        description: description || null,
        category,
        priority,
        customerId: customerId || null,
        projectId: projectId || null,
        branchId: branchId || null,
        assignedEmployeeId: assignedEmpId || null,
      });
      if (res.status === "success") {
        setSubject("");
        setDescription("");
      }
      pushToast({
        title: res.status === "success" ? "تم فتح التذكرة" : "تعذّر الحفظ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleStatusChange = (
    ticket: SupportTicketRecord,
    nextStatus: SupportTicketStatus
  ) => {
    startTransition(async () => {
      const res = await updateSupportTicketStatusAction({
        ticketId: ticket.id,
        status: nextStatus,
      });
      pushToast({
        title: res.status === "success" ? "تم تحديث التذكرة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const columns: DataTableColumn<SupportTicketRecord>[] = [
    {
      id: "ticket",
      header: "التذكرة",
      accessor: (r) => `${r.ticket_number} ${r.subject}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-[11px] font-bold text-brand-700 dark:text-brand-300">
            {r.ticket_number}
          </p>
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {r.subject}
          </p>
          <p className="text-[11px] text-slate-500">
            {r.customer_name_ar ?? "عميل عام"}
            {r.project_name_ar ? ` • ${r.project_name_ar}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "priority",
      header: "الأولوية",
      accessor: (r) => r.priority,
      render: (r) => {
        const pm = PRIORITY_META[r.priority];
        return <Badge variant={pm.variant}>{pm.label}</Badge>;
      },
    },
    {
      id: "sla",
      header: "استحقاق SLA",
      accessor: (r) => r.sla_due_at,
      render: (r) => (
        <div>
          <Badge variant={r.is_sla_breached ? "rose" : "slate"}>
            {r.is_sla_breached ? "متجاوز SLA" : "ضمن SLA"}
          </Badge>
          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
            {r.sla_due_at.slice(0, 16).replace("T", " ")}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => {
        const sm = STATUS_META[r.status];
        return <Badge variant={sm.variant}>{sm.label}</Badge>;
      },
    },
    {
      id: "actions",
      header: "الإجراء السريع",
      accessor: (r) => r.assigned_employee_name ?? "",
      render: (r) =>
        canManage ? (
          <div className="flex flex-wrap gap-1">
            {r.status === "open" ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleStatusChange(r, "in_progress")}
                className="rounded border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
              >
                بدء المعالجة
              </button>
            ) : null}
            {r.status !== "resolved" && r.status !== "closed" ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleStatusChange(r, "resolved")}
                className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                إغلاق بالحل
              </button>
            ) : null}
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">
            {r.assigned_employee_name ?? "—"}
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تذاكر مفتوحة</span>
            <HelpCircle className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {metrics.open}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تجاوزات SLA</span>
            <AlertCircle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-600">
            {metrics.breached}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تذاكر حرجة قيد المتابعة</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {metrics.urgent}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تذاكر محلولة ومغلقة</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {metrics.resolved}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <Card>
            <CardHeader
              title="سجل تذاكر الدعم وخدمة العملاء"
              subtitle="تُحسب مهل SLA تلقائيًا حسب أولوية التذكرة"
            />
            <DataTable
              rows={tickets}
              columns={columns}
              getRowId={(r) => r.id}
              exportFilename="mk-erp-support-tickets"
              emptyMessage="لا توجد تذاكر دعم فني حتى الآن."
            />
          </Card>
        </div>

        <Card className="h-fit xl:col-span-4">
          <CardHeader
            title="فتح تذكرة دعم جديدة"
            subtitle="ربط بالعميل والمشروع ومراقبة SLA"
            action={<Plus className="h-4 w-4 text-brand-600" />}
          />
          {canManage ? (
            <form onSubmit={handleCreate} className="space-y-3 p-5 text-xs">
              <div>
                <label className="mb-1 block font-semibold">موضوع التذكرة</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="وصف موجز للمشكلة أو الطلب..."
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold">التصنيف</label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as SupportTicketCategory)
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="technical">دعم فني</option>
                    <option value="billing">فواتير ومالية</option>
                    <option value="delivery">توريد وتسليم</option>
                    <option value="inquiry">استفسار</option>
                    <option value="complaint">شكوى</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الأولوية وSLA</label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as SupportTicketPriority)
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="low">منخفضة (48 ساعة)</option>
                    <option value="medium">متوسطة (24 ساعة)</option>
                    <option value="high">عالية (12 ساعة)</option>
                    <option value="urgent">حرجة (4 ساعات)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold">العميل</label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">عام / بدون تحديد</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name_ar}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold">المشروع</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">—</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">تعيين للموظف</label>
                  <select
                    value={assignedEmpId}
                    onChange={(e) => setAssignedEmpId(e.target.value)}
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
              </div>

              <div>
                <label className="mb-1 block font-semibold">الفرع</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">الكل</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name_ar || b.name}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="تفاصيل التذكرة..."
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900"
              />

              <button
                type="submit"
                disabled={isPending}
                className="w-full rounded-lg bg-brand-700 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {isPending ? "جاري الإنشاء..." : "فتح التذكرة"}
              </button>
            </form>
          ) : (
            <p className="p-5 text-xs text-slate-500">
              صلاحية <code className="font-mono">support.manage</code> مطلوبة.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
