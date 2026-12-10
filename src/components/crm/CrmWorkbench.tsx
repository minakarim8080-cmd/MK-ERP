"use client";

import { useMemo, useState, useTransition } from "react";
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Handshake,
  Plus,
  Sparkles,
  TrendingUp,
  UserPlus,
} from "lucide-react";
import {
  completeCrmActivityAction,
  convertLeadAction,
  createCrmActivityAction,
  createLeadAction,
  createOpportunityAction,
  moveOpportunityStageAction,
  updateLeadStatusAction,
} from "@/app/actions/crm";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type { CrmWorkbenchData } from "@/lib/crm/queries";
import type {
  CrmActivityType,
  CrmLeadRecord,
  CrmLeadSource,
  CrmLeadStatus,
} from "@/types";

interface CrmWorkbenchProps {
  data: CrmWorkbenchData;
  currencyCode: string;
  canManage: boolean;
  canConvert: boolean;
}

type CrmTab = "pipeline" | "leads" | "activities";

const SOURCE_LABELS: Record<CrmLeadSource, string> = {
  direct: "مباشر",
  website: "الموقع الإلكتروني",
  referral: "ترشيح عميل",
  social: "منصات التواصل",
  campaign: "حملة إعلانية",
  whatsapp: "واتساب",
  exhibition: "معرض / فعالية",
  other: "أخرى",
};

const LEAD_STATUS_META: Record<
  CrmLeadStatus,
  { label: string; variant: "slate" | "brand" | "amber" | "emerald" | "rose" }
> = {
  new: { label: "جديد", variant: "slate" },
  contacted: { label: "تم التواصل", variant: "brand" },
  qualified: { label: "مؤهل", variant: "amber" },
  converted: { label: "تم التحويل", variant: "emerald" },
  disqualified: { label: "مستبعد", variant: "rose" },
};

export function CrmWorkbench({
  data,
  currencyCode,
  canManage,
  canConvert,
}: CrmWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [tab, setTab] = useState<CrmTab>("pipeline");
  const [isPending, startTransition] = useTransition();

  // Lead creation state
  const [leadName, setLeadName] = useState("");
  const [leadCompany, setLeadCompany] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadSource, setLeadSource] = useState<CrmLeadSource>("direct");
  const [leadScore, setLeadScore] = useState("60");
  const [leadValue, setLeadValue] = useState("0");

  // Opportunity creation state
  const defaultPipeline = data.pipelines[0] ?? null;
  const firstStage = data.stages[0] ?? null;
  const [oppTitle, setOppTitle] = useState("");
  const [oppStageId, setOppStageId] = useState(firstStage?.id ?? "");
  const [oppRevenue, setOppRevenue] = useState("0");
  const [oppCloseDate, setOppCloseDate] = useState("");

  // Activity creation state
  const [actType, setActType] = useState<CrmActivityType>("call");
  const [actSubject, setActSubject] = useState("");
  const [actDueDate, setActDueDate] = useState("");
  const [actOppId, setActOppId] = useState("");

  // Duplicate detection warning on phone/email while typing
  const duplicateLeadMatch = useMemo(() => {
    const p = leadPhone.trim();
    const e = leadEmail.trim().toLowerCase();
    if (p.length < 4 && e.length < 4) return null;
    return (
      data.leads.find(
        (l) =>
          (p.length >= 4 && l.phone && l.phone.includes(p)) ||
          (e.length >= 4 && l.email && l.email.toLowerCase() === e)
      ) ?? null
    );
  }, [data.leads, leadPhone, leadEmail]);

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createLeadAction({
        full_name: leadName,
        company_name: leadCompany,
        phone: leadPhone,
        email: leadEmail,
        source: leadSource,
        score: Number(leadScore),
        expected_value: Number(leadValue),
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setLeadName("");
        setLeadCompany("");
        setLeadPhone("");
        setLeadEmail("");
        setLeadValue("0");
      }
    });
  };

  const handleConvertLead = (lead: CrmLeadRecord) => {
    startTransition(async () => {
      const res = await convertLeadAction({
        leadId: lead.id,
        createCustomer: true,
        createOpportunity: true,
        expectedRevenue: lead.expected_value,
      });
      pushToast({
        title: res.status === "success" ? "تم التحويل" : "تعذّر التحويل",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCreateOpportunity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!defaultPipeline || !oppStageId) return;
    startTransition(async () => {
      const res = await createOpportunityAction({
        title: oppTitle,
        pipelineId: defaultPipeline.id,
        stageId: oppStageId,
        expectedRevenue: Number(oppRevenue),
        expectedCloseDate: oppCloseDate || undefined,
      });
      pushToast({
        title: res.status === "success" ? "تمت الإضافة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setOppTitle("");
        setOppRevenue("0");
      }
    });
  };

  const handleCreateActivity = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createCrmActivityAction({
        activity_type: actType,
        subject: actSubject,
        due_date: actDueDate || undefined,
        opportunity_id: actOppId || null,
      });
      pushToast({
        title: res.status === "success" ? "تمت الجدولة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setActSubject("");
        setActDueDate("");
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Card className="p-4">
          <p className="text-xs text-slate-500">إجمالي العملاء المحتملين</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {data.summary.total_leads}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">فرص مفتوحة</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-brand-700 dark:text-brand-300">
            {data.summary.open_opportunities_count}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">قيمة المسار البيعي</p>
          <p className="mt-1 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(data.summary.total_pipeline_value, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">التوقع المرجّح</p>
          <p className="mt-1 text-base font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
            {formatMoney(data.summary.weighted_forecast_value, currencyCode)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">معدل التحويل</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
            {data.summary.conversion_rate}%
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">متابعات متأخرة</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-rose-600">
            {data.summary.overdue_activities_count}
          </p>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setTab("pipeline")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            tab === "pipeline"
              ? "bg-brand-700 text-white"
              : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          <span>مسار الفرص (Kanban Pipeline)</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("leads")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            tab === "leads"
              ? "bg-brand-700 text-white"
              : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          <UserPlus className="h-4 w-4" />
          <span>العملاء المحتملون ({data.leads.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("activities")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            tab === "activities"
              ? "bg-brand-700 text-white"
              : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          <CalendarClock className="h-4 w-4" />
          <span>الأنشطة والمتابعات ({data.activities.length})</span>
        </button>
      </div>

      {/* TAB 1: KANBAN PIPELINE */}
      {tab === "pipeline" ? (
        <div className="space-y-4">
          {canManage && defaultPipeline ? (
            <Card>
              <CardHeader
                title="إضافة فرصة بيعية جديدة"
                subtitle={`المسار النشط: ${defaultPipeline.name_ar}`}
              />
              <form
                onSubmit={handleCreateOpportunity}
                className="grid grid-cols-1 gap-3 p-5 md:grid-cols-5"
              >
                <input
                  type="text"
                  required
                  value={oppTitle}
                  onChange={(e) => setOppTitle(e.target.value)}
                  placeholder="عنوان الصفقة / الفرصة..."
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 md:col-span-2"
                />
                <select
                  value={oppStageId}
                  onChange={(e) => setOppStageId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {data.stages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name_ar} ({s.win_probability}%)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={oppRevenue}
                  onChange={(e) => setOppRevenue(e.target.value)}
                  placeholder="القيمة المتوقعة"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={oppCloseDate}
                    onChange={(e) => setOppCloseDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>إضافة</span>
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-4 overflow-x-auto md:grid-cols-2 xl:grid-cols-4">
            {data.stages.map((stage) => {
              const stageOpps = data.opportunities.filter(
                (o) => o.stage_id === stage.id
              );
              const stageTotal = stageOpps.reduce(
                (sum, o) => sum + o.expected_revenue,
                0
              );

              return (
                <Card
                  key={stage.id}
                  className="flex flex-col bg-slate-50/70 dark:bg-slate-900/50"
                >
                  <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {stage.name_ar}
                      </h3>
                      <Badge variant={stage.is_won ? "emerald" : stage.is_lost ? "rose" : "slate"}>
                        {stageOpps.length} • {stage.win_probability}%
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold tabular-nums text-slate-500">
                      {formatMoney(stageTotal, currencyCode)}
                    </p>
                  </div>

                  <div className="flex-1 space-y-2.5 p-3">
                    {stageOpps.length === 0 ? (
                      <p className="py-6 text-center text-[11px] text-slate-400">
                        لا توجد فرص في هذه المرحلة
                      </p>
                    ) : (
                      stageOpps.map((opp) => (
                        <div
                          key={opp.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                        >
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {opp.title}
                          </p>
                          {opp.customer_name_ar ? (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              العميل: {opp.customer_name_ar}
                            </p>
                          ) : null}
                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="font-semibold tabular-nums text-brand-700 dark:text-brand-300">
                              {formatMoney(opp.expected_revenue, currencyCode)}
                            </span>
                            {opp.expected_close_date ? (
                              <span className="font-mono text-slate-400">
                                {opp.expected_close_date}
                              </span>
                            ) : null}
                          </div>

                          {canManage ? (
                            <select
                              aria-label="نقل المرحلة"
                              value={opp.stage_id}
                              disabled={isPending}
                              onChange={(e) => {
                                const nextStageId = e.target.value;
                                startTransition(async () => {
                                  const res = await moveOpportunityStageAction(
                                    opp.id,
                                    nextStageId
                                  );
                                  pushToast({
                                    title:
                                      res.status === "success"
                                        ? "تم تحديث المرحلة"
                                        : "خطأ",
                                    description: res.message,
                                    variant:
                                      res.status === "success"
                                        ? "success"
                                        : "error",
                                  });
                                });
                              }}
                              className="mt-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                            >
                              {data.stages.map((st) => (
                                <option key={st.id} value={st.id}>
                                  نقل إلى: {st.name_ar}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* TAB 2: LEADS MANAGER */}
      {tab === "leads" ? (
        <div className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader
                title="تسجيل عميل محتمل جديد (Lead Capture)"
                subtitle="يكتشف تكرار الهاتف أو البريد الإلكتروني قبل التسجيل، ويمكن تحويله مباشرةً إلى عميل وفرصة بيعية."
              />
              <form onSubmit={handleCreateLead} className="space-y-3 p-5">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={leadName}
                    onChange={(e) => setLeadName(e.target.value)}
                    placeholder="الاسم الكامل *"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    value={leadCompany}
                    onChange={(e) => setLeadCompany(e.target.value)}
                    placeholder="اسم الشركة / البوتيك"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    placeholder="رقم الهاتف"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="email"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    placeholder="البريد الإلكتروني"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <select
                    value={leadSource}
                    onChange={(e) =>
                      setLeadSource(e.target.value as CrmLeadSource)
                    }
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(SOURCE_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        المصدر: {label}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={leadScore}
                      onChange={(e) => setLeadScore(e.target.value)}
                      placeholder="التقييم 0-100"
                      className="w-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={leadValue}
                      onChange={(e) => setLeadValue(e.target.value)}
                      placeholder="القيمة المتوقعة"
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                {duplicateLeadMatch ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                    تنبيه تكرار محتمل: يوجد سجل مشابه بالفعل (
                    <strong>{duplicateLeadMatch.full_name}</strong> —{" "}
                    <span className="font-mono">{duplicateLeadMatch.lead_code}</span>).
                  </div>
                ) : null}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>حفظ العميل المحتمل</span>
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <CardHeader title="قائمة العملاء المحتملين (Leads)" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                    <th className="px-4 py-3 text-start">الكود</th>
                    <th className="px-4 py-3 text-start">الاسم / الشركة</th>
                    <th className="px-4 py-3 text-start">التواصل</th>
                    <th className="px-4 py-3 text-start">المصدر</th>
                    <th className="px-4 py-3 text-start">التقييم</th>
                    <th className="px-4 py-3 text-start">القيمة المتوقعة</th>
                    <th className="px-4 py-3 text-start">الحالة</th>
                    <th className="px-4 py-3 text-start">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.leads.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-slate-400"
                      >
                        لا يوجد عملاء محتملون بعد.
                      </td>
                    </tr>
                  ) : (
                    data.leads.map((lead) => {
                      const badge = LEAD_STATUS_META[lead.status];
                      return (
                        <tr key={lead.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                            {lead.lead_code}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {lead.full_name}
                            </p>
                            {lead.company_name ? (
                              <p className="text-[11px] text-slate-500">
                                {lead.company_name}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-300">
                            <p>{lead.phone || "—"}</p>
                            <p className="text-slate-400">{lead.email || ""}</p>
                          </td>
                          <td className="px-4 py-3">
                            {SOURCE_LABELS[lead.source]}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold">
                            {lead.score}/100
                          </td>
                          <td className="px-4 py-3 font-semibold tabular-nums">
                            {formatMoney(lead.expected_value, currencyCode)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {canManage && lead.status !== "converted" ? (
                                <select
                                  value={lead.status}
                                  disabled={isPending}
                                  onChange={(e) => {
                                    const st = e.target.value as CrmLeadStatus;
                                    startTransition(async () => {
                                      const res = await updateLeadStatusAction(
                                        lead.id,
                                        st
                                      );
                                      pushToast({
                                        title:
                                          res.status === "success"
                                            ? "تم التحديث"
                                            : "خطأ",
                                        description: res.message,
                                        variant:
                                          res.status === "success"
                                            ? "success"
                                            : "error",
                                      });
                                    });
                                  }}
                                  className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                                >
                                  <option value="new">جديد</option>
                                  <option value="contacted">تم التواصل</option>
                                  <option value="qualified">مؤهل</option>
                                  <option value="disqualified">مستبعد</option>
                                </select>
                              ) : null}

                              {canConvert && lead.status !== "converted" ? (
                                <button
                                  type="button"
                                  disabled={isPending}
                                  onClick={() => handleConvertLead(lead)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  <ArrowRightLeft className="h-3 w-3" />
                                  <span>تحويل لعميل وصفقة</span>
                                </button>
                              ) : lead.status === "converted" ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                                  <Handshake className="h-3.5 w-3.5" />
                                  <span>محوّل</span>
                                </span>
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
        </div>
      ) : null}

      {/* TAB 3: ACTIVITIES & FOLLOW-UPS */}
      {tab === "activities" ? (
        <div className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader title="جدولة نشاط متابعة (مكالمة / اجتماع / مهمة)" />
              <form
                onSubmit={handleCreateActivity}
                className="grid grid-cols-1 gap-3 p-5 md:grid-cols-4"
              >
                <select
                  value={actType}
                  onChange={(e) => setActType(e.target.value as CrmActivityType)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="call">مكالمة هاتفية</option>
                  <option value="meeting">اجتماع</option>
                  <option value="follow_up">متابعة عرض سعر</option>
                  <option value="task">مهمة داخلية</option>
                  <option value="email">بريد إلكتروني</option>
                </select>
                <input
                  type="text"
                  required
                  value={actSubject}
                  onChange={(e) => setActSubject(e.target.value)}
                  placeholder="موضوع النشاط *"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <select
                  value={actOppId}
                  onChange={(e) => setActOppId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">بدون ربط بفرصة محددة</option>
                  {data.opportunities.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="datetime-local"
                    value={actDueDate}
                    onChange={(e) => setActDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-800"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>جدولة</span>
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="جدول الأنشطة والمهام" />
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.activities.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">
                  لا توجد أنشطة مجدولة بعد.
                </p>
              ) : (
                data.activities.map((act) => (
                  <div
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            act.status === "done"
                              ? "emerald"
                              : act.status === "cancelled"
                                ? "slate"
                                : "amber"
                          }
                        >
                          {act.activity_type}
                        </Badge>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {act.subject}
                        </p>
                      </div>
                      {act.due_date ? (
                        <p className="mt-1 font-mono text-[11px] text-slate-500">
                          موعد التنفيذ: {act.due_date.replace("T", " ").slice(0, 16)}
                        </p>
                      ) : null}
                    </div>
                    {act.status === "open" && canManage ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          startTransition(async () => {
                            const res = await completeCrmActivityAction(act.id);
                            pushToast({
                              title:
                                res.status === "success" ? "تم الإتمام" : "خطأ",
                              description: res.message,
                              variant:
                                res.status === "success" ? "success" : "error",
                            });
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>تحديد كمنجز</span>
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
