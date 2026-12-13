"use client";

import { useMemo, useState, useTransition } from "react";
import { BarChart2, Megaphone, Plus, Rocket } from "lucide-react";
import {
  launchMarketingCampaignAction,
  recordMarketingMetricsAction,
  upsertMarketingCampaignAction,
} from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type { BranchRecord, MarketingCampaignRecord } from "@/types";

const CHANNEL_LABELS: Record<MarketingCampaignRecord["channel"], string> = {
  whatsapp: "واتساب للأعمال",
  email: "البريد الإلكتروني",
  sms: "الرسائل النصية SMS",
  social: "منصات التواصل",
};

const SEGMENT_LABELS: Record<MarketingCampaignRecord["target_segment"], string> = {
  all_customers: "جميع العملاء النشطين",
  vip_customers: "عملاء كبار (لهم حد ائتماني)",
  crm_leads: "العملاء المحتملون (CRM Leads)",
  inactive_customers: "العملاء الخاملون لإعادة التنشيط",
};

const STATUS_BADGE: Record<
  MarketingCampaignRecord["status"],
  { label: string; variant: "emerald" | "amber" | "rose" | "slate" | "brand" }
> = {
  draft: { label: "مسودة", variant: "slate" },
  scheduled: { label: "مجدولة", variant: "amber" },
  running: { label: "قيد الإطلاق", variant: "brand" },
  completed: { label: "مكتملة", variant: "emerald" },
  paused: { label: "متوقفة", variant: "rose" },
};

interface MarketingWorkbenchProps {
  campaigns: MarketingCampaignRecord[];
  branches: BranchRecord[];
  customersCount: number;
  leadsCount: number;
  currencyCode: string;
  activeBranchId: string | "all";
  canManage: boolean;
  initialTab?: string;
}

export function MarketingWorkbench({
  campaigns,
  branches,
  customersCount,
  leadsCount,
  currencyCode,
  activeBranchId,
  canManage,
  initialTab,
}: MarketingWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [filterTab, setFilterTab] = useState<string>(
    initialTab && ["all", "email_sms", "whatsapp", "roi"].includes(initialTab)
      ? initialTab
      : "all"
  );
  const [showModal, setShowModal] = useState(false);
  const [metricsModal, setMetricsModal] = useState<MarketingCampaignRecord | null>(null);

  // Create form
  const [branchId, setBranchId] = useState(activeBranchId !== "all" ? activeBranchId : "");
  const [nameAr, setNameAr] = useState("");
  const [channel, setChannel] = useState<MarketingCampaignRecord["channel"]>("whatsapp");
  const [segment, setSegment] =
    useState<MarketingCampaignRecord["target_segment"]>("all_customers");
  const [subject, setSubject] = useState("");
  const [messageTemplate, setMessageTemplate] = useState("");
  const [budgetAmount, setBudgetAmount] = useState("2500");

  // Metrics form
  const [spentAmount, setSpentAmount] = useState("0");
  const [conversions, setConversions] = useState("0");
  const [revenue, setRevenue] = useState("0");
  const [nextStatus, setNextStatus] =
    useState<MarketingCampaignRecord["status"]>("completed");

  const filtered = useMemo(() => {
    if (filterTab === "email_sms") {
      return campaigns.filter((c) => c.channel === "email" || c.channel === "sms");
    }
    if (filterTab === "whatsapp") {
      return campaigns.filter((c) => c.channel === "whatsapp");
    }
    return campaigns;
  }, [campaigns, filterTab]);

  const kpis = useMemo(() => {
    const totalSent = campaigns.reduce((s, c) => s + c.sent_count, 0);
    const totalConv = campaigns.reduce((s, c) => s + c.conversions_count, 0);
    const totalSpent = campaigns.reduce((s, c) => s + c.spent_amount, 0);
    const totalRev = campaigns.reduce((s, c) => s + c.attributed_revenue, 0);
    const roiPct =
      totalSpent > 0 ? Math.round(((totalRev - totalSpent) / totalSpent) * 100) : 0;
    return { totalSent, totalConv, totalSpent, totalRev, roiPct };
  }, [campaigns]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertMarketingCampaignAction({
        branchId: branchId || null,
        nameAr,
        channel,
        targetSegment: segment,
        subjectOrHeadline: subject || null,
        messageTemplate,
        budgetAmount: Number(budgetAmount) || 0,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        setShowModal(false);
        setNameAr("");
        setSubject("");
        setMessageTemplate("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleLaunch = (id: string) => {
    startTransition(async () => {
      const res = await launchMarketingCampaignAction(id);
      if (res.status === "success") {
        pushToast({ title: "تم الإطلاق", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveMetrics = (e: React.FormEvent) => {
    e.preventDefault();
    if (!metricsModal) return;
    startTransition(async () => {
      const res = await recordMarketingMetricsAction({
        campaignId: metricsModal.id,
        spentAmount: Number(spentAmount) || 0,
        conversionsCount: Number(conversions) || 0,
        attributedRevenue: Number(revenue) || 0,
        status: nextStatus,
      });
      if (res.status === "success") {
        pushToast({ title: "تم التحديث", description: res.message, variant: "success" });
        setMetricsModal(null);
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">إجمالي الرسائل المرسلة</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 dark:text-white">
            {kpis.totalSent}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            عملاء متاحون: {customersCount} • Leads: {leadsCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">التحويلات والصفقات</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-emerald-600">
            {kpis.totalConv}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">الإيراد المحقق من الحملات</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-emerald-600">
            {formatMoney(kpis.totalRev, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">العائد على الإنفاق (ROI)</p>
          <p className="mt-1 font-mono text-xl font-extrabold text-brand-700 dark:text-brand-300">
            {kpis.roiPct}%
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            الإنفاق: {formatMoney(kpis.totalSpent, currencyCode)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          {[
            { id: "all", label: "كل الحملات" },
            { id: "whatsapp", label: "WhatsApp" },
            { id: "email_sms", label: "البريد وSMS" },
            { id: "roi", label: "تحليل العائد (ROI)" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                filterTab === t.id ? "bg-brand-600 text-white" : "text-slate-600"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            <span>حملة تسويقية جديدة</span>
          </button>
        ) : null}
      </div>

      <Card>
        <CardHeader
          title="إدارة الحملات التسويقية متعددة القنوات"
          subtitle="استهداف تلقائي من قاعدة العملاء أو CRM وإطلاق عبر بوابات البريد وواتساب"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="px-4 py-3 text-start">الحملة</th>
                <th className="px-4 py-3 text-start">القناة والشريحة</th>
                <th className="px-4 py-3 text-start">الجمهور / المُرسل</th>
                <th className="px-4 py-3 text-start">الميزانية / العائد</th>
                <th className="px-4 py-3 text-start">الحالة</th>
                <th className="px-4 py-3 text-start">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    لا توجد حملات مسجلة بعد. أنشئ أول حملة تسويقية للعملاء أو الـ Leads.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const st = STATUS_BADGE[c.status];
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-3">
                        <span className="font-mono text-[10px] font-bold text-slate-400">
                          {c.campaign_code}
                        </span>
                        <p className="font-bold text-slate-900 dark:text-white">{c.name_ar}</p>
                        {c.subject_or_headline ? (
                          <p className="text-[11px] text-slate-500">{c.subject_or_headline}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-sky-700">{CHANNEL_LABELS[c.channel]}</p>
                        <p className="text-[11px] text-slate-500">
                          {SEGMENT_LABELS[c.target_segment]}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        جمهور: {c.audience_count} • مرسل: {c.sent_count}
                        <p className="text-[11px] text-emerald-600">
                          تحويلات: {c.conversions_count}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <p>إنفاق: {formatMoney(c.spent_amount, currencyCode)}</p>
                        <p className="font-bold text-emerald-600">
                          عائد: {formatMoney(c.attributed_revenue, currencyCode)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {canManage && c.status === "draft" ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleLaunch(c.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300"
                            >
                              <Rocket className="h-3.5 w-3.5" />
                              <span>إطلاق الآن</span>
                            </button>
                          ) : null}
                          {canManage ? (
                            <button
                              type="button"
                              onClick={() => {
                                setMetricsModal(c);
                                setSpentAmount(String(c.spent_amount));
                                setConversions(String(c.conversions_count));
                                setRevenue(String(c.attributed_revenue));
                                setNextStatus(c.status === "draft" ? "running" : "completed");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <BarChart2 className="h-3.5 w-3.5" />
                              <span>النتائج</span>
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

      {/* Create Campaign Modal */}
      {showModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="flex items-center gap-2 text-base font-extrabold">
              <Megaphone className="h-4 w-4 text-sky-600" />
              <span>إنشاء حملة تسويقية جديدة</span>
            </h2>
            <form onSubmit={handleSave} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">اسم الحملة *</label>
                <input
                  required
                  type="text"
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  placeholder="مثال: عروض تجار الجملة لموسم الشتاء"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">القناة</label>
                  <select
                    value={channel}
                    onChange={(e) =>
                      setChannel(e.target.value as MarketingCampaignRecord["channel"])
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(CHANNEL_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الشريحة المستهدفة</label>
                  <select
                    value={segment}
                    onChange={(e) =>
                      setSegment(
                        e.target.value as MarketingCampaignRecord["target_segment"]
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(SEGMENT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">عنوان الرسالة / العرض</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الميزانية المرصودة</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={budgetAmount}
                    onChange={(e) => setBudgetAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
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
                <label className="mb-1 block font-semibold">نص الرسالة *</label>
                <textarea
                  required
                  rows={3}
                  value={messageTemplate}
                  onChange={(e) => setMessageTemplate(e.target.value)}
                  placeholder="اكتب محتوى العرض التسويقي هنا..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-600 px-4 py-2 font-bold text-white"
                >
                  حفظ الحملة
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Metrics Modal */}
      {metricsModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold">
              تحديث نتائج وعائد {metricsModal.campaign_code}
            </h2>
            <form onSubmit={handleSaveMetrics} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">الإنفاق الفعلي</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={spentAmount}
                    onChange={(e) => setSpentAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">عدد التحويلات</label>
                  <input
                    type="number"
                    min="0"
                    value={conversions}
                    onChange={(e) => setConversions(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">الإيراد المحقق</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={revenue}
                    onChange={(e) => setRevenue(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">حالة الحملة</label>
                  <select
                    value={nextStatus}
                    onChange={(e) =>
                      setNextStatus(e.target.value as MarketingCampaignRecord["status"])
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="running">قيد الإطلاق</option>
                    <option value="completed">مكتملة</option>
                    <option value="paused">متوقفة</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMetricsModal(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-700 px-4 py-2 font-bold text-white"
                >
                  حفظ النتائج
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
