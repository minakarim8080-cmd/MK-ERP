"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Activity,
  ExternalLink,
  PauseCircle,
  Play,
  PlayCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  executeDueRecurringTemplatesAction,
  toggleRecurringTemplateStatusAction,
  upsertRecurringTemplateAction,
} from "@/app/actions/automations";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  CustomerRecord,
  ItemRecord,
  RecurringExecutionLogRecord,
  RecurringFrequency,
  RecurringTemplateKind,
  RecurringTemplateRecord,
  RecurringTemplateStatus,
  WarehouseRecord,
} from "@/types";

const FREQ_LABELS: Record<RecurringFrequency, string> = {
  weekly: "أسبوعي",
  monthly: "شهري",
  quarterly: "ربع سنوي",
  yearly: "سنوي",
};

const TPL_STATUS_META: Record<
  RecurringTemplateStatus,
  { label: string; variant: BadgeVariant }
> = {
  active: { label: "نشط", variant: "emerald" },
  paused: { label: "متوقف مؤقتًا", variant: "amber" },
  completed: { label: "مكتمل", variant: "slate" },
};

interface AutomationsWorkbenchProps {
  templates: RecurringTemplateRecord[];
  executionLogs: RecurringExecutionLogRecord[];
  accounts: AccountRecord[];
  customers: CustomerRecord[];
  items: ItemRecord[];
  warehouses: WarehouseRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  isTenantWritable: boolean;
}

export function AutomationsWorkbench({
  templates,
  executionLogs,
  accounts,
  customers,
  items,
  warehouses,
  branches,
  costCenters,
  currencyCode,
  activeBranchId,
  canManage,
  isTenantWritable,
}: AutomationsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const today = new Date().toISOString().slice(0, 10);

  const [asOfDate, setAsOfDate] = useState(today);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Template form state
  const [kind, setKind] = useState<RecurringTemplateKind>("journal_entry");
  const [branchId, setBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : (branches[0]?.id ?? "")
  );
  const [code, setCode] = useState("REC-001");
  const [nameAr, setNameAr] = useState("");
  const [frequency, setFrequency] = useState<RecurringFrequency>("monthly");
  const [intervalCount, setIntervalCount] = useState(1);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [autoPost, setAutoPost] = useState(false);
  const [notes, setNotes] = useState("");

  // Journal template lines
  const [jeDesc, setJeDesc] = useState("");
  const [jeLines, setJeLines] = useState<
    Array<{
      account_id: string;
      cost_center_id: string;
      description: string;
      debit: number;
      credit: number;
    }>
  >([
    {
      account_id: accounts[0]?.id ?? "",
      cost_center_id: "",
      description: "",
      debit: 1000,
      credit: 0,
    },
    {
      account_id: accounts[1]?.id ?? accounts[0]?.id ?? "",
      cost_center_id: "",
      description: "",
      debit: 0,
      credit: 1000,
    },
  ]);

  // Sales Invoice template state
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "asset"),
    [accounts]
  );
  const revenueAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "revenue"),
    [accounts]
  );
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [arGl, setArGl] = useState(assetAccounts[0]?.id ?? "");
  const [salesGl, setSalesGl] = useState(revenueAccounts[0]?.id ?? "");
  const [invLines, setInvLines] = useState<
    Array<{ item_id: string; description: string; qty: number; unit_price: number; tax_rate: number }>
  >([
    {
      item_id: items[0]?.id ?? "",
      description: items[0]?.name_ar ?? "اشتراك شهري",
      qty: 1,
      unit_price: 1000,
      tax_rate: 14,
    },
  ]);

  const jeSumDebit = useMemo(
    () => jeLines.reduce((s, l) => s + Number(l.debit || 0), 0),
    [jeLines]
  );
  const jeSumCredit = useMemo(
    () => jeLines.reduce((s, l) => s + Number(l.credit || 0), 0),
    [jeLines]
  );

  const kpis = useMemo(() => {
    const activeCount = templates.filter((t) => t.status === "active").length;
    const dueCount = templates.filter(
      (t) => t.status === "active" && t.next_run_date <= asOfDate
    ).length;
    const autoPostedCount = executionLogs.filter(
      (l) => l.status === "auto_posted"
    ).length;
    const totalRuns = executionLogs.length;
    return { activeCount, dueCount, autoPostedCount, totalRuns };
  }, [templates, executionLogs, asOfDate]);

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) {
      pushToast({
        title: "بيانات ناقصة",
        description: "يرجى تحديد الفرع.",
        variant: "error",
      });
      return;
    }

    let payload: Record<string, unknown>;
    if (kind === "journal_entry") {
      if (Math.abs(jeSumDebit - jeSumCredit) > 0.001 || jeSumDebit <= 0) {
        pushToast({
          title: "القيد غير متوازن",
          description: "يجب أن يتساوى إجمالي المدين مع إجمالي الدائن ويكون موجبًا.",
          variant: "error",
        });
        return;
      }
      payload = {
        description: jeDesc || nameAr,
        lines: jeLines,
      };
    } else {
      if (!customerId || !arGl || !salesGl) {
        pushToast({
          title: "بيانات ناقصة",
          description: "اختر العميل وحسابي العملاء والمبيعات.",
          variant: "error",
        });
        return;
      }
      payload = {
        customer_id: customerId,
        warehouse_id: warehouseId || null,
        payment_mode: "credit",
        payment_terms_days: 30,
        receivable_gl_account_id: arGl,
        sales_gl_account_id: salesGl,
        notes,
        lines: invLines,
      };
    }

    startTransition(async () => {
      const res = await upsertRecurringTemplateAction({
        branchId,
        templateKind: kind,
        code,
        nameAr,
        frequency,
        intervalCount,
        startDate,
        endDate: endDate || null,
        autoPost,
        payload,
        notes,
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setDrawerOpen(false);
        setNameAr("");
      }
    });
  };

  const handleRunDue = (templateId?: string) => {
    startTransition(async () => {
      const res = await executeDueRecurringTemplatesAction({
        asOfDate,
        templateId: templateId || null,
      });
      pushToast({
        title: res.status === "success" ? "نتيجة التشغيل" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleToggleStatus = (tpl: RecurringTemplateRecord) => {
    const next = tpl.status === "active" ? "paused" : "active";
    startTransition(async () => {
      const res = await toggleRecurringTemplateStatusAction(tpl.id, next);
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const logColumns: DataTableColumn<RecurringExecutionLogRecord>[] = [
    {
      id: "date",
      header: "تاريخ الاستحقاق",
      accessor: (r) => r.scheduled_date,
      sortable: true,
      render: (r) => <span className="font-mono text-xs">{r.scheduled_date}</span>,
    },
    {
      id: "tpl",
      header: "القالب",
      accessor: (r) => `${r.template_code ?? ""} ${r.template_name_ar ?? ""}`,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold">{r.template_name_ar}</p>
          <p className="font-mono text-[11px] text-slate-500">{r.template_code}</p>
        </div>
      ),
    },
    {
      id: "type",
      header: "النوع",
      accessor: (r) => r.generated_document_type,
      render: (r) => (
        <Badge variant="brand">
          {r.generated_document_type === "journal_entry"
            ? "قيد يومية"
            : "فاتورة مبيعات"}
        </Badge>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => (
        <div>
          <Badge
            variant={
              r.status === "auto_posted"
                ? "emerald"
                : r.status === "generated_draft"
                  ? "slate"
                  : "rose"
            }
          >
            {r.status === "auto_posted"
              ? "مرحّل تلقائيًا"
              : r.status === "generated_draft"
                ? "مسودة منشأة"
                : "فشل"}
          </Badge>
          {r.error_message ? (
            <p className="mt-0.5 text-[10px] text-rose-600">{r.error_message}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "doc",
      header: "المستند الناتج",
      accessor: (r) => r.generated_document_id ?? "",
      render: (r) =>
        r.generated_document_id ? (
          <Link
            href={
              r.generated_document_type === "journal_entry"
                ? `/accounting/journals/${r.generated_document_id}`
                : `/sales/${r.generated_document_id}`
            }
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-400"
          >
            <span>فتح المستند</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium text-slate-500">القوالب النشطة</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.activeCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">قوالب مستحقة حتى {asOfDate}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {kpis.dueCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">عمليات مرحّلة تلقائيًا</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {kpis.autoPostedCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-slate-500">إجمالي السجل التنفيذي</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-brand-700 dark:text-brand-400">
            {kpis.totalRuns}
          </p>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-brand-700" />
            <span className="text-xs font-bold">تشغيل الدورات المستحقة حتى تاريخ:</span>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            {canManage && isTenantWritable ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleRunDue()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                <span>{isPending ? "جاري التنفيذ..." : "تشغيل المستحق الآن"}</span>
              </button>
            ) : null}
          </div>

          {canManage && isTenantWritable ? (
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
            >
              <Plus className="h-4 w-4" />
              <span>إنشاء قالب متكرر جديد</span>
            </button>
          ) : null}
        </div>
      </Card>

      {drawerOpen ? (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold">تعريف قالب فاتورة أو قيد يومية متكرر</h3>
            <button type="button" onClick={() => setDrawerOpen(false)}>
              <X className="h-4 w-4 text-slate-400" />
            </button>
          </div>
          <form onSubmit={handleSaveTemplate} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as RecurringTemplateKind)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="journal_entry">قيد يومية متكرر (إيجار / اشتراك)</option>
                <option value="sales_invoice">فاتورة مبيعات متكررة (عقد دوري)</option>
              </select>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="كود القالب (REC-RENT)"
                className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                required
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder="اسم القالب بالعربية *"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar || b.name}
                  </option>
                ))}
              </select>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="weekly">أسبوعي</option>
                <option value="monthly">شهري</option>
                <option value="quarterly">ربع سنوي</option>
                <option value="yearly">سنوي</option>
              </select>
              <input
                type="number"
                min={1}
                max={24}
                value={intervalCount}
                onChange={(e) => setIntervalCount(Number(e.target.value))}
                placeholder="كل كم دورة"
                className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="flex items-center gap-3">
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <label className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={autoPost}
                    onChange={(e) => setAutoPost(e.target.checked)}
                  />
                  <span>ترحيل تلقائي</span>
                </label>
              </div>
            </div>

            {kind === "journal_entry" ? (
              <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={jeDesc}
                    onChange={(e) => setJeDesc(e.target.value)}
                    placeholder="وصف القيد المتكرر..."
                    className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <span className="font-mono text-xs font-bold">
                    مدين: {formatMoney(jeSumDebit, currencyCode)} | دائن:{" "}
                    {formatMoney(jeSumCredit, currencyCode)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setJeLines((prev) => [
                        ...prev,
                        {
                          account_id: accounts[0]?.id ?? "",
                          cost_center_id: "",
                          description: "",
                          debit: 0,
                          credit: 0,
                        },
                      ])
                    }
                    className="text-xs font-semibold text-brand-700 hover:underline"
                  >
                    + سطر قيد
                  </button>
                </div>
                {jeLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <select
                      value={line.account_id}
                      onChange={(e) =>
                        setJeLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, account_id: e.target.value } : l
                          )
                        )
                      }
                      className="sm:col-span-5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} — {a.account_name_ar}
                        </option>
                      ))}
                    </select>
                    <select
                      value={line.cost_center_id}
                      onChange={(e) =>
                        setJeLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, cost_center_id: e.target.value } : l
                          )
                        )
                      }
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">بدون مركز</option>
                      {costCenters.map((cc) => (
                        <option key={cc.id} value={cc.id}>
                          {cc.code}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.debit}
                      onChange={(e) =>
                        setJeLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, debit: Number(e.target.value) } : l
                          )
                        )
                      }
                      placeholder="مدين"
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.credit}
                      onChange={(e) =>
                        setJeLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, credit: Number(e.target.value) } : l
                          )
                        )
                      }
                      placeholder="دائن"
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    {jeLines.length > 2 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setJeLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="sm:col-span-1 flex items-center justify-center text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <select
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">اختر العميل *</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))}
                  </select>
                  <select
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">بدون مستودع (خدمة)</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name_ar}
                      </option>
                    ))}
                  </select>
                  <select
                    value={arGl}
                    onChange={(e) => setArGl(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                  <select
                    value={salesGl}
                    onChange={(e) => setSalesGl(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {revenueAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                {invLines.map((l, idx) => (
                  <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <select
                      value={l.item_id}
                      onChange={(e) => {
                        const it = items.find((x) => x.id === e.target.value);
                        setInvLines((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  item_id: e.target.value,
                                  description: it?.name_ar ?? row.description,
                                  unit_price: it?.default_sale_price || row.unit_price,
                                }
                              : row
                          )
                        );
                      }}
                      className="sm:col-span-5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">اختر الصنف / الخدمة</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name_ar}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={l.description}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, description: e.target.value } : row
                          )
                        )
                      }
                      placeholder="الوصف"
                      className="sm:col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={l.qty}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, qty: Number(e.target.value) } : row
                          )
                        )
                      }
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={l.unit_price}
                      onChange={(e) =>
                        setInvLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, unit_price: Number(e.target.value) } : row
                          )
                        )
                      }
                      className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات إضافية..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {isPending ? "جاري الحفظ..." : "حفظ القالب المتكرر"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="القوالب المتكررة المجدولة"
          subtitle="الفواتير والقيود المتكررة المفعّلة مع منع التكرار لنفس تاريخ الاستحقاق"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 text-start">الكود</th>
                <th className="py-2 text-start">القالب / النوع</th>
                <th className="py-2 text-start">التكرار</th>
                <th className="py-2 text-start">الاستحقاق القادم</th>
                <th className="py-2 text-end">مرات التنفيذ</th>
                <th className="py-2 text-start">الحالة</th>
                <th className="py-2 text-end">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {templates.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    لا توجد قوالب متكررة مسجلة بعد.
                  </td>
                </tr>
              ) : (
                templates.map((tpl) => {
                  const meta = TPL_STATUS_META[tpl.status];
                  return (
                    <tr key={tpl.id}>
                      <td className="py-2.5 font-mono font-bold">{tpl.code}</td>
                      <td className="py-2.5">
                        <p className="font-semibold">{tpl.name_ar}</p>
                        <p className="text-[11px] text-slate-500">
                          {tpl.template_kind === "journal_entry"
                            ? "قيد يومية"
                            : "فاتورة مبيعات"}{" "}
                          • {tpl.branch_name} • {tpl.auto_post ? "ترحيل تلقائي" : "مسودة"}
                        </p>
                      </td>
                      <td className="py-2.5">
                        كل {tpl.interval_count} {FREQ_LABELS[tpl.frequency]}
                      </td>
                      <td className="py-2.5 font-mono">{tpl.next_run_date}</td>
                      <td className="py-2.5 text-end font-mono tabular-nums">
                        {tpl.runs_count}
                      </td>
                      <td className="py-2.5">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </td>
                      <td className="py-2.5 text-end">
                        {canManage && isTenantWritable ? (
                          <div className="inline-flex items-center gap-1.5">
                            {tpl.status === "active" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleRunDue(tpl.id)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <Play className="h-3.5 w-3.5" />
                                تشغيل
                              </button>
                            ) : null}
                            {tpl.status !== "completed" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleToggleStatus(tpl)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                {tpl.status === "active" ? (
                                  <>
                                    <PauseCircle className="h-3.5 w-3.5" />
                                    إيقاف
                                  </>
                                ) : (
                                  <>
                                    <PlayCircle className="h-3.5 w-3.5" />
                                    استئناف
                                  </>
                                )}
                              </button>
                            ) : null}
                          </div>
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

      <Card>
        <CardHeader
          title="سجل تنفيذ القوالب المتكررة"
          subtitle="تتبع كافة المستندات المولّدة مع روابط مباشرة لفتح القيود والفواتير"
        />
        <DataTable
          rows={executionLogs}
          columns={logColumns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-recurring-logs"
          emptyMessage="لم يتم تنفيذ أي قالب متكرر بعد."
        />
      </Card>
    </div>
  );
}
