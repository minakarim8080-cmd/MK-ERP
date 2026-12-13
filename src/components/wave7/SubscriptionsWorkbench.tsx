"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  CalendarClock,
  CheckCircle2,
  FilePlus2,
  PauseCircle,
  PlayCircle,
  Plus,
  Repeat,
  XCircle,
} from "lucide-react";
import {
  generateSubscriptionInvoiceAction,
  updateCustomerSubscriptionStatusAction,
  upsertCustomerSubscriptionAction,
  upsertSubscriptionPlanAction,
} from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BillingInterval,
  BranchRecord,
  CustomerRecord,
  CustomerSubscriptionPlanRecord,
  CustomerSubscriptionRecord,
  ItemRecord,
} from "@/types";

const INTERVAL_LABELS: Record<BillingInterval, string> = {
  monthly: "شهري",
  quarterly: "ربع سنوي",
  annual: "سنوي",
};

const STATUS_BADGE: Record<
  string,
  { label: string; variant: "emerald" | "amber" | "rose" | "slate" | "brand" }
> = {
  draft: { label: "مسودة", variant: "slate" },
  active: { label: "نشط", variant: "emerald" },
  paused: { label: "متوقف مؤقتًا", variant: "amber" },
  cancelled: { label: "ملغى", variant: "rose" },
  expired: { label: "منتهي", variant: "slate" },
};

interface SubscriptionsWorkbenchProps {
  plans: CustomerSubscriptionPlanRecord[];
  subscriptions: CustomerSubscriptionRecord[];
  customers: CustomerRecord[];
  branches: BranchRecord[];
  accounts: AccountRecord[];
  serviceItems: ItemRecord[];
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  canBill: boolean;
}

export function SubscriptionsWorkbench({
  plans,
  subscriptions,
  customers,
  branches,
  accounts,
  serviceItems,
  currencyCode,
  activeBranchId,
  canManage,
  canBill,
}: SubscriptionsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"contracts" | "plans">("contracts");
  const [showSubModal, setShowSubModal] = useState(false);
  const [showPlanModal, setShowPlanModal] = useState(false);

  // Contract Form
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [planId, setPlanId] = useState("");
  const [branchId, setBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : (branches[0]?.id ?? "")
  );
  const [titleAr, setTitleAr] = useState("");
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("monthly");
  const [qty, setQty] = useState("1");
  const [unitPrice, setUnitPrice] = useState("2500");
  const [taxRate, setTaxRate] = useState("14");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [nextBillingDate, setNextBillingDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [subNotes, setSubNotes] = useState("");

  // Plan Form
  const [planCode, setPlanCode] = useState("");
  const [planNameAr, setPlanNameAr] = useState("");
  const [planInterval, setPlanInterval] = useState<BillingInterval>("monthly");
  const [planPrice, setPlanPrice] = useState("2500");
  const [planTax, setPlanTax] = useState("14");
  const [planServiceItemId, setPlanServiceItemId] = useState(serviceItems[0]?.id ?? "");
  const [planRevenueGl, setPlanRevenueGl] = useState("");

  const revenueAccounts = useMemo(
    () => accounts.filter((a) => a.account_type_code === "revenue"),
    [accounts]
  );

  const metrics = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    let mrr = 0;
    let activeCount = 0;
    let dueCount = 0;

    for (const s of subscriptions) {
      if (s.status !== "active") continue;
      activeCount += 1;
      const lineTotal = s.qty * s.unit_price;
      if (s.billing_interval === "monthly") mrr += lineTotal;
      else if (s.billing_interval === "quarterly") mrr += lineTotal / 3;
      else if (s.billing_interval === "annual") mrr += lineTotal / 12;

      if (s.next_billing_date <= today) dueCount += 1;
    }

    return {
      mrr,
      arr: mrr * 12,
      activeCount,
      dueCount,
    };
  }, [subscriptions]);

  const handleSelectPlan = (selectedId: string) => {
    setPlanId(selectedId);
    const p = plans.find((x) => x.id === selectedId);
    if (p) {
      setTitleAr((prev) => prev || p.name_ar);
      setBillingInterval(p.billing_interval);
      setUnitPrice(String(p.unit_price));
      setTaxRate(String(p.tax_rate));
    }
  };

  const handleSaveContract = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertCustomerSubscriptionAction({
        customerId,
        planId: planId || null,
        branchId: branchId || null,
        titleAr,
        billingInterval,
        qty: Number(qty) || 1,
        unitPrice: Number(unitPrice) || 0,
        taxRate: Number(taxRate) || 0,
        startDate,
        nextBillingDate,
        notes: subNotes || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        setShowSubModal(false);
        setTitleAr("");
        setSubNotes("");
      } else {
        pushToast({ title: "تعذر الحفظ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertSubscriptionPlanAction({
        code: planCode || null,
        nameAr: planNameAr,
        billingInterval: planInterval,
        unitPrice: Number(planPrice) || 0,
        taxRate: Number(planTax) || 0,
        serviceItemId: planServiceItemId || null,
        revenueGlAccountId: planRevenueGl || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تمت الإضافة", description: res.message, variant: "success" });
        setShowPlanModal(false);
        setPlanCode("");
        setPlanNameAr("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleGenerateInvoice = (subId: string) => {
    startTransition(async () => {
      const res = await generateSubscriptionInvoiceAction(subId);
      if (res.status === "success") {
        pushToast({
          title: "تم إصدار الفاتورة",
          description: res.message,
          variant: "success",
        });
      } else {
        pushToast({ title: "تعذر التوليد", description: res.message, variant: "error" });
      }
    });
  };

  const handleStatusChange = (
    subId: string,
    status: "active" | "paused" | "cancelled"
  ) => {
    startTransition(async () => {
      const res = await updateCustomerSubscriptionStatusAction(subId, status);
      if (res.status === "success") {
        pushToast({ title: "تم التحديث", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">الإيراد الشهري المتكرر (MRR)</p>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-emerald-600">
            {formatMoney(metrics.mrr, currencyCode)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">محسوب تلقائيًا من العقود النشطة</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">الإيراد السنوي المتوقع (ARR)</p>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-slate-900 dark:text-white">
            {formatMoney(metrics.arr, currencyCode)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">إسقاط سنوي للعقود الدورية</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">العقود النشطة</p>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-brand-600 dark:text-brand-400">
            {metrics.activeCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">من إجمالي {subscriptions.length} عقد</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">مستحقة الفوترة الآن</p>
          <p className="mt-1.5 font-mono text-xl font-extrabold text-amber-600">
            {metrics.dueCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">موعدها اليوم أو متأخرة</p>
        </Card>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab("contracts")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
              tab === "contracts"
                ? "bg-brand-600 text-white"
                : "text-slate-600 hover:bg-slate-50 dark:text-slate-300"
            }`}
          >
            عقود الاشتراكات ({subscriptions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("plans")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
              tab === "plans"
                ? "bg-brand-600 text-white"
                : "text-slate-600 hover:bg-slate-50 dark:text-slate-300"
            }`}
          >
            باقات الاشتراك ({plans.length})
          </button>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowPlanModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Repeat className="h-3.5 w-3.5 text-amber-500" />
              <span>إضافة باقة دورية</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSubModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" />
              <span>عقد اشتراك جديد</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Contracts Tab */}
      {tab === "contracts" ? (
        <Card>
          <CardHeader
            title="سجل عقود الاشتراكات والفوترة المتكررة"
            subtitle="توليد فواتير المبيعات مباشرة وتحديث تاريخ الاستحقاق القادم"
          />
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
                <tr>
                  <th className="px-4 py-3 text-start">رقم العقد</th>
                  <th className="px-4 py-3 text-start">العميل والوصف</th>
                  <th className="px-4 py-3 text-start">الدورية</th>
                  <th className="px-4 py-3 text-start">القيمة (قبل الضريبة)</th>
                  <th className="px-4 py-3 text-start">الفاتورة القادمة</th>
                  <th className="px-4 py-3 text-start">الحالة</th>
                  <th className="px-4 py-3 text-start">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subscriptions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      لا توجد عقود اشتراك مسجلة بعد. أنشئ أول عقد من الزر أعلاه.
                    </td>
                  </tr>
                ) : (
                  subscriptions.map((sub) => {
                    const st = STATUS_BADGE[sub.status] ?? {
                      label: sub.status,
                      variant: "slate" as const,
                    };
                    return (
                      <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                          {sub.subscription_number}
                          <p className="text-[10px] font-normal text-slate-400">
                            فواتير صادرة: {sub.total_invoiced_count}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-slate-900 dark:text-white">
                            {sub.title_ar}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {sub.customer_name_ar}
                            {sub.plan_name_ar ? ` • ${sub.plan_name_ar}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                          {INTERVAL_LABELS[sub.billing_interval]}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                          {formatMoney(sub.qty * sub.unit_price, sub.currency_code)}
                          <p className="text-[10px] font-normal text-slate-400">
                            ضريبة {sub.tax_rate}%
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="h-3.5 w-3.5 text-amber-500" />
                            {sub.next_billing_date}
                          </span>
                          {sub.last_sales_invoice_id ? (
                            <Link
                              href={`/sales/${sub.last_sales_invoice_id}`}
                              className="mt-0.5 block text-[10px] font-semibold text-brand-600 hover:underline"
                            >
                              عرض آخر فاتورة ←
                            </Link>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {canBill && sub.status === "active" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleGenerateInvoice(sub.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 disabled:opacity-50 dark:bg-brand-950/60 dark:text-brand-300"
                              >
                                <FilePlus2 className="h-3.5 w-3.5" />
                                <span>إصدار فاتورة</span>
                              </button>
                            ) : null}
                            {canManage && sub.status === "active" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleStatusChange(sub.id, "paused")}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-50"
                              >
                                <PauseCircle className="h-3.5 w-3.5" />
                                <span>إيقاف</span>
                              </button>
                            ) : null}
                            {canManage && sub.status === "paused" ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleStatusChange(sub.id, "active")}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                              >
                                <PlayCircle className="h-3.5 w-3.5" />
                                <span>استئناف</span>
                              </button>
                            ) : null}
                            {canManage &&
                            (sub.status === "active" || sub.status === "paused") ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleStatusChange(sub.id, "cancelled")}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>إنهاء</span>
                              </button>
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
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.length === 0 ? (
            <Card className="col-span-full p-8 text-center text-xs text-slate-400">
              لا توجد باقات اشتراك معرفة بعد.
            </Card>
          ) : (
            plans.map((p) => (
              <Card key={p.id} className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-brand-700 dark:text-brand-300">
                      {p.code}
                    </span>
                    <h3 className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                      {p.name_ar}
                    </h3>
                  </div>
                  <Badge variant={p.is_active ? "emerald" : "slate"}>
                    {INTERVAL_LABELS[p.billing_interval]}
                  </Badge>
                </div>
                <p className="mt-4 font-mono text-2xl font-extrabold text-emerald-600">
                  {formatMoney(p.unit_price, p.currency_code)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  ضريبة {p.tax_rate}% • {p.is_active ? "متاحة للتعاقد" : "موقوفة"}
                </p>
              </Card>
            ))
          )}
        </div>
      )}

      {/* New Contract Modal */}
      {showSubModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              إضافة عقد اشتراك دوري جديد
            </h2>
            <form onSubmit={handleSaveContract} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">العميل *</label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">اختر العميل</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الباقة (اختياري)</label>
                  <select
                    value={planId}
                    onChange={(e) => handleSelectPlan(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">تعاقد مخصص</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name_ar} ({formatMoney(p.unit_price, p.currency_code)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold">عنوان العقد / الخدمة *</label>
                <input
                  required
                  type="text"
                  value={titleAr}
                  onChange={(e) => setTitleAr(e.target.value)}
                  placeholder="مثال: اشتراك الباقة السنوية للدعم والصيانة"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold">الدورية</label>
                  <select
                    value={billingInterval}
                    onChange={(e) => setBillingInterval(e.target.value as BillingInterval)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="monthly">شهري</option>
                    <option value="quarterly">ربع سنوي</option>
                    <option value="annual">سنوي</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الكمية</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">سعر الوحدة</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الضريبة %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold">الفرع</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">عام على الشركة</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name_ar || b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">تاريخ البدء</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">موعد الفاتورة الأولى</label>
                  <input
                    type="date"
                    value={nextBillingDate}
                    onChange={(e) => setNextBillingDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold">ملاحظات العقد</label>
                <textarea
                  rows={2}
                  value={subNotes}
                  onChange={(e) => setSubNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSubModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>حفظ العقد</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Plan Modal */}
      {showPlanModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              إضافة باقة اشتراك دورية
            </h2>
            <form onSubmit={handleSavePlan} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">كود الباقة</label>
                  <input
                    type="text"
                    value={planCode}
                    onChange={(e) => setPlanCode(e.target.value)}
                    placeholder="GOLD-M"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الدورية</label>
                  <select
                    value={planInterval}
                    onChange={(e) => setPlanInterval(e.target.value as BillingInterval)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="monthly">شهري</option>
                    <option value="quarterly">ربع سنوي</option>
                    <option value="annual">سنوي</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">اسم الباقة بالعربية *</label>
                <input
                  required
                  type="text"
                  value={planNameAr}
                  onChange={(e) => setPlanNameAr(e.target.value)}
                  placeholder="الباقة الذهبية للدعم الفني"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">السعر</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={planPrice}
                    onChange={(e) => setPlanPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الضريبة %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={planTax}
                    onChange={(e) => setPlanTax(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">صنف الخدمة (اختياري)</label>
                  <select
                    value={planServiceItemId}
                    onChange={(e) => setPlanServiceItemId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">تلقائي</option>
                    {serviceItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.sku} — {it.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">حساب الإيراد (GL)</label>
                  <select
                    value={planRevenueGl}
                    onChange={(e) => setPlanRevenueGl(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">حساب المبيعات الافتراضي</option>
                    {revenueAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPlanModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-700 px-4 py-2 font-bold text-white disabled:opacity-50"
                >
                  حفظ الباقة
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
