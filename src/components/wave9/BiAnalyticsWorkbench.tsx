"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  Activity,
  BarChart3,
  Boxes,
  Building2,
  Calendar,
  FileSpreadsheet,
  LayoutGrid,
  MapPin,
  Plus,
  Printer,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  removeBiWidgetAction,
  saveBiWidgetAction,
  upsertBiDashboardAction,
} from "@/app/actions/wave9";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import { cn } from "@/lib/utils";
import type {
  BiAnalyticsDataset,
  BiDashboardRecord,
  BiDashboardWidgetRecord,
  BiOverdueInvoiceRow,
  BiRepLeaderboardRow,
  BiTopCustomerRow,
  BiTopItemRow,
  BiWidgetType,
  BranchComparisonRow,
  DailyCashPositionRow,
  ExecutiveDashboardKpis,
  InventoryValuationRow,
} from "@/types";

interface BiAnalyticsWorkbenchProps {
  currencyCode: string;
  fromDate: string;
  toDate: string;
  dashboards: BiDashboardRecord[];
  widgets: BiDashboardWidgetRecord[];
  dataset: BiAnalyticsDataset;
  kpis: ExecutiveDashboardKpis;
  branchesComparison: BranchComparisonRow[];
  cashPosition: DailyCashPositionRow[];
  inventoryValuation: InventoryValuationRow[];
  canManage: boolean;
}

const WIDGET_CATALOG: Array<{
  type: BiWidgetType;
  labelAr: string;
  descAr: string;
  defaultSpan: 4 | 6 | 12;
}> = [
  {
    type: "revenue_vs_expenses_trend",
    labelAr: "منحنى المبيعات والتحصيل مقابل المشتريات والمصروفات",
    descAr: "تحليل شهري تراكمي لتدفق المبيعات والتحصيل والمصروفات الفعلية.",
    defaultSpan: 12,
  },
  {
    type: "sales_by_customer_top10",
    labelAr: "أكبر 10 عملاء مبيعًا وتحصيلًا",
    descAr: "ترتيب العملاء حسب إجمالي الفوترة ونسبة التحصيل الفعلي.",
    defaultSpan: 6,
  },
  {
    type: "sales_by_item_top10",
    labelAr: "الأصناف الأعلى مبيعًا وهامش ربح (COGS)",
    descAr: "ربحية كل صنف بعد خصم تكلفة البضاعة المباعة.",
    defaultSpan: 6,
  },
  {
    type: "ar_ap_aging_summary",
    labelAr: "مؤشر الفواتير المتأخرة (AR / AP Overdue)",
    descAr: "رصد فواتير العملاء والموردين المتأخرة عن تاريخ الاستحقاق.",
    defaultSpan: 4,
  },
  {
    type: "inventory_health_by_warehouse",
    labelAr: "صحة المخزون وتوزيع المستودعات (IAS 2)",
    descAr: "القيمة الإجمالية للمخزون حسب المستودع وتنبيهات الحد الأدنى.",
    defaultSpan: 4,
  },
  {
    type: "field_reps_performance",
    labelAr: "أداء المناديب الميدانيين والزيارات (GPS)",
    descAr: "إنجاز الزيارات، الالتزام بالنطاق الجغرافي، والتحصيل الميداني.",
    defaultSpan: 4,
  },
  {
    type: "crm_pipeline_funnel",
    labelAr: "قمع الفرص البيعية والـ CRM",
    descAr: "توزيع الفرص على مراحل البيع وقيمة خط الأنابيب المتوقع.",
    defaultSpan: 6,
  },
  {
    type: "branch_profitability_matrix",
    labelAr: "مصفوفة ربحية ومخزون الفروع",
    descAr: "مقارنة الإيرادات والمصروفات وصافي الربح لكل فرع.",
    defaultSpan: 6,
  },
  {
    type: "cash_treasury_distribution",
    labelAr: "توزيع السيولة على الخزائن والبنوك",
    descAr: "الأرصدة الحية لكل خزينة وحساب بنكي مع التدفقات.",
    defaultSpan: 4,
  },
  {
    type: "hr_payroll_attendance_summary",
    labelAr: "التزام الرواتب الشهرية والموظفين",
    descAr: "عدد الموظفين النشطين والتكلفة الشهرية للرواتب والبدلات.",
    defaultSpan: 4,
  },
  {
    type: "support_sla_compliance",
    labelAr: "امتثال خدمة العملاء والتذاكر (SLA)",
    descAr: "عدد التذاكر المفتوحة والتذاكر المتجاوزة لموعد الـ SLA.",
    defaultSpan: 4,
  },
  {
    type: "subscriptions_mrr_arr",
    labelAr: "مؤشرات الاشتراكات والعوائد الدورية (MRR/ARR)",
    descAr: "العقود النشطة والإيراد الشهري والسنوي المتكرر.",
    defaultSpan: 4,
  },
];

function spanToClass(colSpan: 4 | 6 | 12): string {
  if (colSpan === 12) return "col-span-12";
  if (colSpan === 6) return "col-span-12 lg:col-span-6";
  return "col-span-12 md:col-span-6 xl:col-span-4";
}

function isoOffsetDays(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function BiAnalyticsWorkbench({
  currencyCode,
  fromDate,
  toDate,
  dashboards: initialDashboards,
  widgets: initialWidgets,
  dataset,
  kpis,
  branchesComparison,
  cashPosition,
  inventoryValuation,
  canManage,
}: BiAnalyticsWorkbenchProps) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [tab, setTab] = useState<"studio" | "commercial" | "inventory_aging" | "operations_reps">("studio");
  const [dashboards, setDashboards] = useState(initialDashboards);
  const [widgets, setWidgets] = useState(initialWidgets);
  const [selectedDashId, setSelectedDashId] = useState(
    initialDashboards.find((d) => d.is_default)?.id ?? initialDashboards[0]?.id ?? ""
  );

  const [fromInput, setFromInput] = useState(fromDate);
  const [toInput, setToInput] = useState(toDate);

  // New Dashboard modal state
  const [dashModalOpen, setDashModalOpen] = useState(false);
  const [newDashName, setNewDashName] = useState("");
  const [newDashDesc, setNewDashDesc] = useState("");
  const [newDashDefault, setNewDashDefault] = useState(false);

  // Add Widget modal state
  const [widgetModalOpen, setWidgetModalOpen] = useState(false);
  const [newWidgetType, setNewWidgetType] = useState<BiWidgetType>("crm_pipeline_funnel");
  const [newWidgetSpan, setNewWidgetSpan] = useState<4 | 6 | 12>(6);
  const [newWidgetTitle, setNewWidgetTitle] = useState("");

  const activeDashboard = useMemo(
    () => dashboards.find((d) => d.id === selectedDashId) ?? dashboards[0] ?? null,
    [dashboards, selectedDashId]
  );

  const activeWidgets = useMemo(
    () =>
      widgets
        .filter((w) => w.dashboard_id === activeDashboard?.id && w.is_visible)
        .sort((a, b) => a.position_index - b.position_index),
    [widgets, activeDashboard]
  );

  const warehouseSummary = useMemo(() => {
    const map = new Map<
      string,
      { warehouse_id: string; name_ar: string; items_count: number; low_stock_count: number; total_value: number }
    >();
    for (const row of inventoryValuation) {
      const existing = map.get(row.warehouse_id) ?? {
        warehouse_id: row.warehouse_id,
        name_ar: row.warehouse_name_ar,
        items_count: 0,
        low_stock_count: 0,
        total_value: 0,
      };
      existing.items_count += 1;
      if (row.is_low_stock) existing.low_stock_count += 1;
      existing.total_value += row.total_value;
      map.set(row.warehouse_id, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.total_value - a.total_value);
  }, [inventoryValuation]);

  const netProfitMargin =
    kpis.total_revenue > 0 ? Math.round((kpis.net_profit / kpis.total_revenue) * 100) : 0;

  const applyDateRange = (from: string, to: string) => {
    setFromInput(from);
    setToInput(to);
    router.push(`/analytics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  };

  const handleCreateDashboard = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertBiDashboardAction({
        nameAr: newDashName,
        descriptionAr: newDashDesc,
        isShared: true,
        isDefault: newDashDefault,
      });
      if (res.status === "success" && res.data) {
        setDashboards((prev) => [...prev, res.data!]);
        setSelectedDashId(res.data.id);
        setDashModalOpen(false);
        setNewDashName("");
        setNewDashDesc("");
        pushToast({ title: "تم إنشاء لوحة BI", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر الإنشاء", description: res.message, variant: "error" });
      }
    });
  };

  const handleAddWidget = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDashboard) return;
    startTransition(async () => {
      const res = await saveBiWidgetAction({
        dashboardId: activeDashboard.id,
        widgetType: newWidgetType,
        titleOverrideAr: newWidgetTitle || null,
        colSpan: newWidgetSpan,
      });
      if (res.status === "success" && res.data) {
        setWidgets((prev) => [...prev, res.data!]);
        setWidgetModalOpen(false);
        setNewWidgetTitle("");
        pushToast({ title: "تمت إضافة المؤشر", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّرت الإضافة", description: res.message, variant: "error" });
      }
    });
  };

  const handleResizeWidget = (w: BiDashboardWidgetRecord) => {
    if (!canManage) return;
    const nextSpan: 4 | 6 | 12 = w.col_span === 4 ? 6 : w.col_span === 6 ? 12 : 4;
    startTransition(async () => {
      const res = await saveBiWidgetAction({
        dashboardId: w.dashboard_id,
        widgetId: w.id,
        widgetType: w.widget_type,
        titleOverrideAr: w.title_override_ar,
        colSpan: nextSpan,
        positionIndex: w.position_index,
      });
      if (res.status === "success" && res.data) {
        setWidgets((prev) => prev.map((x) => (x.id === w.id ? res.data! : x)));
      }
    });
  };

  const handleRemoveWidget = (widgetId: string) => {
    if (!canManage) return;
    startTransition(async () => {
      const res = await removeBiWidgetAction(widgetId);
      if (res.status === "success") {
        setWidgets((prev) => prev.filter((x) => x.id !== widgetId));
        pushToast({ title: "تمت الإزالة", description: res.message, variant: "info" });
      } else {
        pushToast({ title: "تعذّر الحذف", description: res.message, variant: "error" });
      }
    });
  };

  // DataTable columns for dedicated deep reports
  const customerCols: DataTableColumn<BiTopCustomerRow>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.code,
      sortable: true,
      render: (r) => <span className="font-mono text-xs text-slate-500">{r.code}</span>,
    },
    {
      id: "name",
      header: "العميل",
      accessor: (r) => r.name_ar,
      sortable: true,
      render: (r) => (
        <Link href={`/parties/customers/${r.customer_id}`} className="font-bold text-brand-700 hover:underline dark:text-brand-300">
          {r.name_ar}
        </Link>
      ),
    },
    {
      id: "count",
      header: "الفواتير",
      accessor: (r) => r.invoices_count,
      sortable: true,
      align: "center",
    },
    {
      id: "billed",
      header: "إجمالي المبيعات",
      accessor: (r) => r.billed_total,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono text-xs font-bold">{formatMoney(r.billed_total, currencyCode)}</span>,
    },
    {
      id: "paid",
      header: "المحصّل فعليًا",
      accessor: (r) => r.paid_total,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">{formatMoney(r.paid_total, currencyCode)}</span>,
    },
    {
      id: "due",
      header: "المتبقي",
      accessor: (r) => r.balance_due,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">{formatMoney(r.balance_due, currencyCode)}</span>,
    },
  ];

  const itemCols: DataTableColumn<BiTopItemRow>[] = [
    {
      id: "sku",
      header: "SKU",
      accessor: (r) => r.sku,
      sortable: true,
      render: (r) => <span className="font-mono text-xs text-slate-500">{r.sku}</span>,
    },
    {
      id: "name",
      header: "الصنف",
      accessor: (r) => r.name_ar,
      sortable: true,
      render: (r) => <span className="font-bold text-slate-900 dark:text-white">{r.name_ar}</span>,
    },
    {
      id: "qty",
      header: "الكمية المباعة",
      accessor: (r) => r.qty_sold,
      sortable: true,
      align: "center",
      render: (r) => <span className="font-mono text-xs">{r.qty_sold}</span>,
    },
    {
      id: "rev",
      header: "الإيراد",
      accessor: (r) => r.revenue_total,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono text-xs font-bold">{formatMoney(r.revenue_total, currencyCode)}</span>,
    },
    {
      id: "cogs",
      header: "التكلفة (COGS)",
      accessor: (r) => r.cogs_total,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono text-xs text-slate-500">{formatMoney(r.cogs_total, currencyCode)}</span>,
    },
    {
      id: "profit",
      header: "مجمل الربح",
      accessor: (r) => r.gross_profit,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
          {formatMoney(r.gross_profit, currencyCode)} ({r.margin_pct}%)
        </span>
      ),
    },
  ];

  const overdueCols: DataTableColumn<BiOverdueInvoiceRow>[] = [
    {
      id: "kind",
      header: "النوع",
      accessor: (r) => r.kind,
      render: (r) => (
        <Badge variant={r.kind === "sales" ? "brand" : "amber"}>
          {r.kind === "sales" ? "مبيعات (تحصيل)" : "مشتريات (سداد)"}
        </Badge>
      ),
    },
    {
      id: "num",
      header: "رقم الفاتورة",
      accessor: (r) => r.invoice_number,
      sortable: true,
      render: (r) => (
        <Link href={r.href} className="font-mono text-xs font-bold text-brand-700 hover:underline dark:text-brand-300">
          {r.invoice_number}
        </Link>
      ),
    },
    {
      id: "party",
      header: "العميل / المورد",
      accessor: (r) => r.party_name_ar,
      sortable: true,
    },
    {
      id: "due",
      header: "تاريخ الاستحقاق",
      accessor: (r) => r.due_date,
      sortable: true,
      render: (r) => <span className="font-mono text-xs">{r.due_date}</span>,
    },
    {
      id: "days",
      header: "أيام التأخير",
      accessor: (r) => r.days_overdue,
      sortable: true,
      align: "center",
      render: (r) => <Badge variant={r.days_overdue > 30 ? "rose" : "amber"}>{r.days_overdue} يوم</Badge>,
    },
    {
      id: "bal",
      header: "المبلغ المستحق",
      accessor: (r) => r.balance_due,
      sortable: true,
      align: "end",
      render: (r) => <span className="font-mono text-xs font-bold">{formatMoney(r.balance_due, currencyCode)}</span>,
    },
  ];

  const repCols: DataTableColumn<BiRepLeaderboardRow>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.rep_code,
      render: (r) => <span className="font-mono text-xs text-slate-500">{r.rep_code}</span>,
    },
    {
      id: "name",
      header: "المندوب",
      accessor: (r) => r.display_name_ar,
      sortable: true,
      render: (r) => <span className="font-bold text-slate-900 dark:text-white">{r.display_name_ar}</span>,
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.current_shift_status,
      render: (r) => (
        <Badge
          variant={
            r.current_shift_status === "on_visit"
              ? "emerald"
              : r.current_shift_status === "active_shift"
              ? "brand"
              : r.current_shift_status === "break"
              ? "amber"
              : "slate"
          }
        >
          {r.current_shift_status === "on_visit"
            ? "في زيارة"
            : r.current_shift_status === "active_shift"
            ? "وردية نشطة"
            : r.current_shift_status === "break"
            ? "استراحة"
            : "خارج الدوام"}
        </Badge>
      ),
    },
    {
      id: "visits",
      header: "المكتملة / الإجمالي",
      accessor: (r) => r.completed_visits,
      sortable: true,
      align: "center",
      render: (r) => (
        <span className="font-mono text-xs font-bold">
          {r.completed_visits} / {r.total_visits}
        </span>
      ),
    },
    {
      id: "geo",
      header: "الامتثال الجغرافي",
      accessor: (r) => r.compliant_visits,
      align: "center",
      render: (r) => (
        <span className="text-xs">
          <span className="font-bold text-emerald-600">{r.compliant_visits}✓</span>{" "}
          {r.breach_visits > 0 ? (
            <span className="font-bold text-rose-600">/ {r.breach_visits} خارج النطاق</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "col",
      header: "التحصيلات الميدانية",
      accessor: (r) => r.collected_total,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold text-brand-700 dark:text-brand-300">
          {formatMoney(r.collected_total, currencyCode)}
        </span>
      ),
    },
  ];

  const renderWidgetContent = (w: BiDashboardWidgetRecord) => {
    const meta = WIDGET_CATALOG.find((c) => c.type === w.widget_type);
    const title = w.title_override_ar || meta?.labelAr || w.widget_type;

    return (
      <Card key={w.id} className={cn("flex flex-col justify-between p-5", spanToClass(w.col_span))}>
        <div className="mb-4 flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{title}</h3>
            {meta?.descAr ? (
              <p className="mt-0.5 text-[11px] text-slate-400">{meta.descAr}</p>
            ) : null}
          </div>
          {canManage ? (
            <div className="no-print flex items-center gap-1">
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleResizeWidget(w)}
                title="تغيير عرض المؤشر (4 / 6 / 12 عمود)"
                className="rounded-lg border border-slate-200 px-2 py-1 font-mono text-[10px] font-bold text-slate-500 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700"
              >
                {w.col_span}/12
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleRemoveWidget(w.id)}
                title="إزالة من اللوحة"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>

        {/* Widget Bodies (100% live PostgreSQL data) */}
        {w.widget_type === "revenue_vs_expenses_trend" ? (
          <div className="space-y-4">
            {dataset.monthly_trend.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                لا توجد حركات فواتير أو مصروفات ضمن الفترة المختارة.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-brand-700 dark:text-brand-300">
                    <span className="h-2.5 w-2.5 rounded-full bg-brand-600" />
                    مبيعات مفوترة
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    محصّل فعليًا
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                    مشتريات + مصروفات
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-12">
                  {dataset.monthly_trend.map((pt) => {
                    const maxMonth = Math.max(
                      1,
                      ...dataset.monthly_trend.map((m) =>
                        Math.max(m.sales_total, m.purchases_total + m.expenses_total)
                      )
                    );
                    const salesH = Math.max(6, Math.round((pt.sales_total / maxMonth) * 100));
                    const collH = Math.max(4, Math.round((pt.collected_total / maxMonth) * 100));
                    const outH = Math.max(
                      4,
                      Math.round(((pt.purchases_total + pt.expenses_total) / maxMonth) * 100)
                    );
                    return (
                      <div key={pt.month} className="flex flex-col items-center rounded-xl border border-slate-100 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="flex h-28 w-full items-end justify-center gap-1">
                          <div
                            title={`مبيعات: ${formatMoney(pt.sales_total, currencyCode)}`}
                            className="w-2.5 rounded-t-md bg-brand-600"
                            style={{ height: `${salesH}%` }}
                          />
                          <div
                            title={`تحصيل: ${formatMoney(pt.collected_total, currencyCode)}`}
                            className="w-2.5 rounded-t-md bg-emerald-500"
                            style={{ height: `${collH}%` }}
                          />
                          <div
                            title={`مشتريات+مصروفات: ${formatMoney(pt.purchases_total + pt.expenses_total, currencyCode)}`}
                            className="w-2.5 rounded-t-md bg-amber-500"
                            style={{ height: `${outH}%` }}
                          />
                        </div>
                        <span className="mt-2 font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300">
                          {pt.month}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : null}

        {w.widget_type === "sales_by_customer_top10" ? (
          <div className="space-y-2.5">
            {dataset.top_customers.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">لا توجد مبيعات عملاء مرحّلة في الفترة.</p>
            ) : (
              dataset.top_customers.slice(0, 6).map((c) => {
                const maxBilled = Math.max(1, dataset.top_customers[0]?.billed_total ?? 1);
                const pct = Math.round((c.billed_total / maxBilled) * 100);
                return (
                  <div key={c.customer_id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <Link href={`/parties/customers/${c.customer_id}`} className="truncate font-bold text-slate-800 hover:text-brand-700 dark:text-slate-100">
                        {c.name_ar}
                      </Link>
                      <span className="font-mono font-bold text-brand-700 dark:text-brand-300">
                        {formatMoney(c.billed_total, currencyCode)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-gradient-to-l from-brand-600 to-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : null}

        {w.widget_type === "sales_by_item_top10" ? (
          <div className="space-y-2.5">
            {dataset.top_items.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">لا توجد حركات أصناف مباعة في الفترة.</p>
            ) : (
              dataset.top_items.slice(0, 6).map((it) => {
                const maxRev = Math.max(1, dataset.top_items[0]?.revenue_total ?? 1);
                const pct = Math.round((it.revenue_total / maxRev) * 100);
                return (
                  <div key={it.item_id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-slate-800 dark:text-slate-100">
                        {it.name_ar} <span className="font-mono text-[10px] text-slate-400">({it.qty_sold})</span>
                      </span>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {formatMoney(it.revenue_total, currencyCode)} · {it.margin_pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : null}

        {w.widget_type === "ar_ap_aging_summary" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 dark:border-rose-900 dark:bg-rose-950/30">
                <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  فواتير عملاء متأخرة ({dataset.overdue_summary.ar_overdue_count})
                </p>
                <p className="mt-1 font-mono text-base font-extrabold text-rose-800 dark:text-rose-200">
                  {formatMoney(dataset.overdue_summary.ar_overdue_total, currencyCode)}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-900 dark:bg-amber-950/30">
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  فواتير موردين متأخرة ({dataset.overdue_summary.ap_overdue_count})
                </p>
                <p className="mt-1 font-mono text-base font-extrabold text-amber-800 dark:text-amber-200">
                  {formatMoney(dataset.overdue_summary.ap_overdue_total, currencyCode)}
                </p>
              </div>
            </div>
            <Link href="/parties/aging" className="inline-flex text-xs font-bold text-brand-700 hover:underline dark:text-brand-300">
              فتح تقرير أعمار الديون التفصيلي ←
            </Link>
          </div>
        ) : null}

        {w.widget_type === "inventory_health_by_warehouse" ? (
          <div className="space-y-2.5 text-xs">
            {warehouseSummary.length === 0 ? (
              <p className="py-6 text-center text-slate-400">لا توجد أرصدة مخزون مسجلة.</p>
            ) : (
              warehouseSummary.slice(0, 5).map((wh) => (
                <div key={wh.warehouse_id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">{wh.name_ar}</p>
                    <p className="text-[10px] text-slate-400">
                      {wh.items_count} صنف · {wh.low_stock_count} نواقص
                    </p>
                  </div>
                  <span className="font-mono font-bold text-brand-700 dark:text-brand-300">
                    {formatMoney(wh.total_value, currencyCode)}
                  </span>
                </div>
              ))
            )}
          </div>
        ) : null}

        {w.widget_type === "field_reps_performance" ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-brand-50/70 p-2.5 dark:bg-brand-950/30">
                <p className="text-[10px] text-slate-500">وردية نشطة</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-brand-700 dark:text-brand-300">
                  {dataset.field_ops_summary.active_shift_reps} / {dataset.field_ops_summary.total_reps}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
                <p className="text-[10px] text-slate-500">زيارات مكتملة</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                  {dataset.field_ops_summary.completed_visits}
                </p>
              </div>
              <div className="rounded-xl bg-amber-50/70 p-2.5 dark:bg-amber-950/30">
                <p className="text-[10px] text-slate-500">تحصيل ميداني</p>
                <p className="mt-0.5 font-mono text-xs font-extrabold text-amber-700 dark:text-amber-300">
                  {formatMoney(dataset.field_ops_summary.total_collected_amount, currencyCode)}
                </p>
              </div>
            </div>
            <Link href="/field-ops" className="inline-flex items-center gap-1 font-bold text-brand-700 hover:underline dark:text-brand-300">
              <MapPin className="h-3.5 w-3.5" />
              <span>فتح خريطة التتبع الحية ←</span>
            </Link>
          </div>
        ) : null}

        {w.widget_type === "crm_pipeline_funnel" ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/60">
                <p className="text-[10px] text-slate-500">العملاء المحتملون</p>
                <p className="font-mono text-base font-extrabold">{dataset.crm_funnel.total_leads}</p>
              </div>
              <div className="rounded-xl bg-brand-50 p-2.5 dark:bg-brand-950/30">
                <p className="text-[10px] text-brand-700 dark:text-brand-300">قيمة الفرص المفتوحة</p>
                <p className="font-mono text-sm font-extrabold text-brand-800 dark:text-brand-200">
                  {formatMoney(dataset.crm_funnel.pipeline_value, currencyCode)}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-2.5 dark:bg-emerald-950/30">
                <p className="text-[10px] text-emerald-700 dark:text-emerald-300">صفقات مكسوبة</p>
                <p className="font-mono text-sm font-extrabold text-emerald-800 dark:text-emerald-200">
                  {formatMoney(dataset.crm_funnel.won_value, currencyCode)}
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              {dataset.crm_funnel.stages.map((st) => (
                <div key={st.stage_name_ar} className="flex items-center justify-between rounded-lg bg-slate-50/70 px-3 py-1.5 dark:bg-slate-800/40">
                  <span className="font-semibold">{st.stage_name_ar} ({st.opps_count})</span>
                  <span className="font-mono font-bold">{formatMoney(st.stage_value, currencyCode)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {w.widget_type === "branch_profitability_matrix" ? (
          <div className="space-y-2 text-xs">
            {branchesComparison.length === 0 ? (
              <p className="py-6 text-center text-slate-400">لا توجد بيانات مقارنة للفروع.</p>
            ) : (
              branchesComparison.map((br) => (
                <div key={br.branch_id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{br.branch_name_ar}</p>
                    <p className="text-[10px] text-slate-400">
                      إيراد: {formatMoney(br.total_revenue, currencyCode)} · مصروف: {formatMoney(br.total_expenses, currencyCode)}
                    </p>
                  </div>
                  <Badge variant={br.net_profit >= 0 ? "emerald" : "rose"}>
                    {formatMoney(br.net_profit, currencyCode)}
                  </Badge>
                </div>
              ))
            )}
          </div>
        ) : null}

        {w.widget_type === "cash_treasury_distribution" ? (
          <div className="space-y-2 text-xs">
            {cashPosition.length === 0 ? (
              <p className="py-6 text-center text-slate-400">لا توجد خزائن أو حسابات بنكية.</p>
            ) : (
              cashPosition.slice(0, 5).map((ca) => (
                <div key={ca.treasury_account_id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{ca.name_ar}</p>
                    <p className="font-mono text-[10px] text-slate-400">{ca.gl_account_code}</p>
                  </div>
                  <span className="font-mono font-bold text-brand-700 dark:text-brand-300">
                    {formatMoney(ca.current_balance, ca.currency_code)}
                  </span>
                </div>
              ))
            )}
          </div>
        ) : null}

        {w.widget_type === "hr_payroll_attendance_summary" ? (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-indigo-50/70 p-3 dark:bg-indigo-950/30">
              <p className="text-slate-500">الموظفون النشطون</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-indigo-700 dark:text-indigo-300">
                {dataset.hr_ops_summary.active_employees}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50/70 p-3 dark:bg-emerald-950/30">
              <p className="text-slate-500">التزام الرواتب الشهري</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                {formatMoney(dataset.hr_ops_summary.monthly_payroll_commitment, currencyCode)}
              </p>
            </div>
          </div>
        ) : null}

        {w.widget_type === "support_sla_compliance" ? (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-brand-50/70 p-3 dark:bg-brand-950/30">
              <p className="text-slate-500">تذاكر مفتوحة</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-brand-700 dark:text-brand-300">
                {dataset.hr_ops_summary.open_tickets}
              </p>
            </div>
            <div className="rounded-xl bg-rose-50/70 p-3 dark:bg-rose-950/30">
              <p className="text-slate-500">تجاوزت سقف SLA</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-rose-700 dark:text-rose-300">
                {dataset.hr_ops_summary.breached_tickets}
              </p>
            </div>
          </div>
        ) : null}

        {w.widget_type === "subscriptions_mrr_arr" ? (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-brand-50/70 p-3 dark:bg-brand-950/30">
              <p className="text-slate-500">MRR شهري متكرر</p>
              <p className="mt-1 font-mono text-base font-extrabold text-brand-700 dark:text-brand-300">
                {formatMoney(dataset.hr_ops_summary.mrr_total, currencyCode)}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50/70 p-3 dark:bg-emerald-950/30">
              <p className="text-slate-500">ARR سنوي متوقع</p>
              <p className="mt-1 font-mono text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                {formatMoney(dataset.hr_ops_summary.mrr_total * 12, currencyCode)}
              </p>
            </div>
          </div>
        ) : null}
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      {/* Control Toolbar */}
      <Card className="no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Dashboard Switcher & Add Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeDashboard?.id ?? ""}
              onChange={(e) => setSelectedDashId(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {dashboards.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name_ar} ({d.code})
                </option>
              ))}
            </select>

            {canManage ? (
              <>
                <button
                  type="button"
                  onClick={() => setDashModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50/80 px-3 text-xs font-bold text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>لوحة BI جديدة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWidgetModalOpen(true)}
                  disabled={!activeDashboard}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-l from-brand-700 via-brand-600 to-indigo-600 px-3.5 text-xs font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>إضافة مؤشر بياني</span>
                </button>
              </>
            ) : null}
          </div>

          {/* Right: Date Range Presets + Print + IFRS Link */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/70 p-1 text-[11px] dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => applyDateRange(isoOffsetDays(30), new Date().toISOString().slice(0, 10))}
                className="rounded-lg px-2.5 py-1 font-bold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-900"
              >
                30 يوم
              </button>
              <button
                type="button"
                onClick={() => applyDateRange(isoOffsetDays(90), new Date().toISOString().slice(0, 10))}
                className="rounded-lg px-2.5 py-1 font-bold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-900"
              >
                90 يوم
              </button>
              <button
                type="button"
                onClick={() =>
                  applyDateRange(
                    `${new Date().getUTCFullYear()}-01-01`,
                    new Date().toISOString().slice(0, 10)
                  )
                }
                className="rounded-lg px-2.5 py-1 font-bold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-900"
              >
                منذ بداية السنة
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="date"
                value={fromInput}
                onChange={(e) => setFromInput(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <span className="text-xs text-slate-400">←</span>
              <input
                type="date"
                value={toInput}
                onChange={(e) => setToInput(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() => applyDateRange(fromInput, toInput)}
                className="h-9 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 dark:bg-brand-600"
              >
                تطبيق
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>طباعة</span>
            </button>

            <Link
              href={`/reports?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>قوائم IFRS</span>
            </Link>
          </div>
        </div>
      </Card>

      {/* Executive Live KPI Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إيرادات الأستاذ العام</span>
            <TrendingUp className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-slate-900 dark:text-white">
            {formatMoney(kpis.total_revenue, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>صافي الربح ({netProfitMargin}%)</span>
            <BarChart3 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
            {formatMoney(kpis.net_profit, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>السيولة النقدية</span>
            <Wallet className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-brand-700 dark:text-brand-300">
            {formatMoney(kpis.cash_and_bank_balance, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>متأخرات العملاء</span>
            <Users className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-rose-700 dark:text-rose-400">
            {formatMoney(dataset.overdue_summary.ar_overdue_total, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>قيمة المخزون</span>
            <Boxes className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-amber-700 dark:text-amber-400">
            {formatMoney(kpis.inventory_value, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تحصيل المناديب</span>
            <MapPin className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-extrabold text-slate-900 dark:text-white">
            {formatMoney(dataset.field_ops_summary.total_collected_amount, currencyCode)}
          </p>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div className="no-print flex flex-wrap gap-1.5 rounded-2xl border border-white/95 bg-white/90 p-1.5 shadow-card ring-1 ring-slate-200/80 dark:border-slate-800 dark:bg-slate-900 dark:ring-slate-800">
        {(
          [
            { id: "studio", label: "استوديو لوحات BI المخصصة", icon: LayoutGrid },
            { id: "commercial", label: "تقارير العملاء والأصناف والربحية", icon: BarChart3 },
            { id: "inventory_aging", label: "الفواتير المتأخرة وصحة المخزون", icon: Activity },
            { id: "operations_reps", label: "أداء المناديب الميدانيين والفروع", icon: Building2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-all",
                tab === item.id
                  ? "bg-gradient-to-l from-brand-700 to-brand-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Custom Bento BI Studio */}
      {tab === "studio" ? (
        activeWidgets.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد مؤشرات مضافة في هذه اللوحة بعد.
            </p>
            {canManage ? (
              <button
                type="button"
                onClick={() => setWidgetModalOpen(true)}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة أول مؤشر بياني</span>
              </button>
            ) : null}
          </Card>
        ) : (
          <div className="grid grid-cols-12 gap-5">
            {activeWidgets.map((w) => renderWidgetContent(w))}
          </div>
        )
      ) : null}

      {/* Tab 2: Top Customers & Items */}
      {tab === "commercial" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="تقرير كبار العملاء — الفوترة والتحصيل الفعلي"
              subtitle={`الفترة من ${fromDate} إلى ${toDate}`}
            />
            <DataTable
              rows={dataset.top_customers}
              columns={customerCols}
              getRowId={(r) => r.customer_id}
              exportFilename="mk-erp-top-customers"
              emptyMessage="لا توجد مبيعات عملاء في الفترة المحددة."
            />
          </Card>

          <Card>
            <CardHeader
              title="تقرير ربحية الأصناف وتكلفة البضاعة المباعة (COGS)"
              subtitle="أعلى الأصناف مبيعًا مع هامش الربح الإجمالي الفعلي"
            />
            <DataTable
              rows={dataset.top_items}
              columns={itemCols}
              getRowId={(r) => r.item_id}
              exportFilename="mk-erp-top-items-margin"
              emptyMessage="لا توجد أصناف مباعة في الفترة المحددة."
            />
          </Card>
        </div>
      ) : null}

      {/* Tab 3: Overdue AR/AP + Warehouse Valuation */}
      {tab === "inventory_aging" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="الفواتير المتأخرة عن الاستحقاق (تحصيل العملاء وسداد الموردين)"
              subtitle="مرتّبة تلقائيًا حسب عدد أيام التأخير لسرعة المعالجة"
            />
            <DataTable
              rows={dataset.overdue_summary.items}
              columns={overdueCols}
              getRowId={(r) => `${r.kind}-${r.invoice_id}`}
              exportFilename="mk-erp-overdue-invoices"
              emptyMessage="لا توجد فواتير متأخرة عن تاريخ الاستحقاق حاليًا — ممتاز!"
            />
          </Card>

          <Card>
            <CardHeader
              title="تقييم المخزون التفصيلي حسب الأصناف والمستودعات (IAS 2)"
              subtitle="يعرض الكميات المتاحة، متوسط التكلفة، وتنبيهات الحد الأدنى"
            />
            <DataTable
              rows={inventoryValuation}
              columns={[
                { id: "sku", header: "SKU", accessor: (r) => r.sku, sortable: true },
                { id: "item", header: "الصنف", accessor: (r) => r.item_name_ar, sortable: true },
                { id: "wh", header: "المستودع", accessor: (r) => r.warehouse_name_ar, sortable: true },
                { id: "qty", header: "الرصيد", accessor: (r) => r.qty_on_hand, sortable: true, align: "center" },
                {
                  id: "status",
                  header: "الحالة",
                  accessor: (r) => (r.is_low_stock ? "نقص" : "آمن"),
                  render: (r) => (
                    <Badge variant={r.is_low_stock ? "rose" : "emerald"}>
                      {r.is_low_stock ? "تحت الحد الأدنى" : "مستقر"}
                    </Badge>
                  ),
                },
                {
                  id: "val",
                  header: "إجمالي القيمة",
                  accessor: (r) => r.total_value,
                  sortable: true,
                  align: "end",
                  render: (r) => <span className="font-mono text-xs font-bold">{formatMoney(r.total_value, currencyCode)}</span>,
                },
              ]}
              getRowId={(r) => `${r.warehouse_id}-${r.item_id}`}
              exportFilename="mk-erp-inventory-health"
            />
          </Card>
        </div>
      ) : null}

      {/* Tab 4: Field Reps + Branches Comparison */}
      {tab === "operations_reps" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader
              title="تقرير كفاءة المناديب الميدانيين والامتثال الجغرافي (GPS)"
              subtitle={`إجمالي المناديب: ${dataset.field_ops_summary.total_reps} · الزيارات المكتملة: ${dataset.field_ops_summary.completed_visits}`}
              action={
                <Link href="/field-ops" className="text-xs font-bold text-brand-700 hover:underline dark:text-brand-300">
                  لوحة التتبع الحية ←
                </Link>
              }
            />
            <DataTable
              rows={dataset.field_ops_summary.reps_leaderboard}
              columns={repCols}
              getRowId={(r) => r.rep_id}
              exportFilename="mk-erp-field-reps-performance"
              emptyMessage="لا يوجد مناديب مسجلون بعد — أضف مناديب الميدان من شاشة تتبع المناديب."
            />
          </Card>

          <Card>
            <CardHeader
              title="مقارنة أداء الفروع (الإيرادات، المصروفات، صافي الربح، والمخزون)"
              subtitle={`الفترة من ${fromDate} إلى ${toDate}`}
            />
            <DataTable
              rows={branchesComparison}
              columns={[
                { id: "code", header: "الكود", accessor: (r) => r.branch_code },
                { id: "name", header: "الفرع", accessor: (r) => r.branch_name_ar, sortable: true },
                {
                  id: "rev",
                  header: "الإيرادات",
                  accessor: (r) => r.total_revenue,
                  align: "end",
                  render: (r) => <span className="font-mono text-xs font-bold text-emerald-700">{formatMoney(r.total_revenue, currencyCode)}</span>,
                },
                {
                  id: "exp",
                  header: "المصروفات",
                  accessor: (r) => r.total_expenses,
                  align: "end",
                  render: (r) => <span className="font-mono text-xs text-rose-700">{formatMoney(r.total_expenses, currencyCode)}</span>,
                },
                {
                  id: "net",
                  header: "صافي الربح",
                  accessor: (r) => r.net_profit,
                  align: "end",
                  render: (r) => <span className="font-mono text-xs font-extrabold">{formatMoney(r.net_profit, currencyCode)}</span>,
                },
                {
                  id: "inv",
                  header: "المخزون",
                  accessor: (r) => r.inventory_value,
                  align: "end",
                  render: (r) => <span className="font-mono text-xs">{formatMoney(r.inventory_value, currencyCode)}</span>,
                },
              ]}
              getRowId={(r) => r.branch_id}
              exportFilename="mk-erp-branches-bi"
            />
          </Card>
        </div>
      ) : null}

      {/* New Dashboard Modal */}
      {dashModalOpen ? (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setDashModalOpen(false)} />
          <form
            onSubmit={handleCreateDashboard}
            className="relative z-10 w-full max-w-md space-y-4 rounded-3xl border border-white bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                إنشاء لوحة BI مخصصة جديدة
              </h3>
              <button type="button" onClick={() => setDashModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">اسم اللوحة</label>
              <input
                type="text"
                required
                value={newDashName}
                onChange={(e) => setNewDashName(e.target.value)}
                placeholder="مثال: لوحة المبيعات والتحصيل اليومي"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">الوصف (اختياري)</label>
              <textarea
                rows={2}
                value={newDashDesc}
                onChange={(e) => setNewDashDesc(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={newDashDefault}
                onChange={(e) => setNewDashDefault(e.target.checked)}
              />
              <span>تعيين كلوحة افتراضية للشركة</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDashModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                حفظ اللوحة
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Add Widget Modal */}
      {widgetModalOpen ? (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setWidgetModalOpen(false)} />
          <form
            onSubmit={handleAddWidget}
            className="relative z-10 w-full max-w-lg space-y-4 rounded-3xl border border-white bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                إضافة مؤشر أو رسم بياني إلى اللوحة
              </h3>
              <button type="button" onClick={() => setWidgetModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">نوع المؤشر</label>
              <select
                value={newWidgetType}
                onChange={(e) => {
                  const val = e.target.value as BiWidgetType;
                  setNewWidgetType(val);
                  const found = WIDGET_CATALOG.find((c) => c.type === val);
                  if (found) setNewWidgetSpan(found.defaultSpan);
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {WIDGET_CATALOG.map((item) => (
                  <option key={item.type} value={item.type}>
                    {item.labelAr}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">العرض في الشبكة</label>
                <select
                  value={newWidgetSpan}
                  onChange={(e) => setNewWidgetSpan(Number(e.target.value) as 4 | 6 | 12)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value={4}>ثُلث العرض (4 أعمدة)</option>
                  <option value={6}>نصف العرض (6 أعمدة)</option>
                  <option value={12}>عرض كامل (12 عمود)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">عنوان مخصص (اختياري)</label>
                <input
                  type="text"
                  value={newWidgetTitle}
                  onChange={(e) => setNewWidgetTitle(e.target.value)}
                  placeholder="اتركه فارغًا للافتراضي"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setWidgetModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold">
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-brand-700 px-4 py-2 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                إضافة المؤشر
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
