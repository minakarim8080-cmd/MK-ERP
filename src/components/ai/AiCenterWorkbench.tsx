"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileScan,
  History,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  askAiAssistantAction,
  reviewAiDocumentAction,
  stageAiDocumentAction,
} from "@/app/actions/ai";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { AiCenterData } from "@/lib/ai/queries";
import type { AiAssistantTurnResult, AiDocumentType } from "@/types";

interface AiCenterWorkbenchProps {
  data: AiCenterData;
  tenantName: string;
  canFinancialAnalyst: boolean;
  canReviewDocuments: boolean;
}

type AiTab = "assistant" | "documents" | "governance";

const QUICK_PROMPTS = [
  "ما هو الموقف النقدي والبنكي الحالي؟",
  "أي فرع يحقق أعلى صافي ربح؟",
  "من هم العملاء أصحاب الذمم المتأخرة؟",
  "ما قيمة المخزون الحالية وهل توجد أصناف منخفضة؟",
  "ما أكبر بنود المصروفات المسجلة؟",
  "ما حالة مسار المبيعات والفرص في CRM؟",
  "اعرض الملخص التنفيذي لصافي الربح والإيرادات.",
];

export function AiCenterWorkbench({
  data,
  tenantName,
  canFinancialAnalyst,
  canReviewDocuments,
}: AiCenterWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [tab, setTab] = useState<AiTab>("assistant");
  const [isPending, startTransition] = useTransition();

  // Assistant state
  const [prompt, setPrompt] = useState("");
  const [lastTurn, setLastTurn] = useState<AiAssistantTurnResult | null>(null);

  // Document Intelligence staging state
  const [docType, setDocType] = useState<AiDocumentType>("purchase_invoice");
  const [filename, setFilename] = useState("supplier-invoice-sample.txt");
  const [rawText, setRawText] = useState("");

  const submitPrompt = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    startTransition(async () => {
      const res = await askAiAssistantAction(clean);
      setLastTurn(res);
      if (res.blockedReason) {
        pushToast({
          title: "تنبيه الحوكمة الأمنية",
          description: res.answerMarkdown,
          variant: "error",
        });
      }
    });
  };

  const handleStageDocument = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await stageAiDocumentAction({
        document_type: docType,
        source_filename: filename,
        raw_text: rawText,
      });
      pushToast({
        title: res.status === "success" ? "تم استخلاص المستند" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setRawText("");
      }
    });
  };

  const handleReviewDocument = (
    id: string,
    decision: "approved" | "rejected"
  ) => {
    startTransition(async () => {
      const res = await reviewAiDocumentAction(id, decision);
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <div className="space-y-6">
      {/* Governance Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-emerald-600" />
          <div className="text-xs">
            <p className="font-bold text-slate-900 dark:text-slate-100">
              بيئة ذكاء اصطناعي معزولة ومحوكمة — {tenantName}
            </p>
            <p className="text-slate-500">
              تستند الإجابات حصريًا إلى استعلامات SQL المصرح بها ضمن RLS، دون
              تخمين أو اختلاق أرقام، ومع سجل تدقيق غير قابل للتعديل.
            </p>
          </div>
        </div>
        <Badge variant={data.providerConfigured ? "emerald" : "brand"}>
          {data.providerConfigured
            ? "محرك SQL + LLM خادمي نشط"
            : "محرك SQL التحليلي الفوري (Zero-Hallucination)"}
        </Badge>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setTab("assistant")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            tab === "assistant"
              ? "bg-brand-700 text-white"
              : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          <Bot className="h-4 w-4" />
          <span>المساعد التنفيذي والمخاطر</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("documents")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            tab === "documents"
              ? "bg-brand-700 text-white"
              : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          <FileScan className="h-4 w-4" />
          <span>ذكاء المستندات والفواتير ({data.extractions.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("governance")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            tab === "governance"
              ? "bg-brand-700 text-white"
              : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
          }`}
        >
          <History className="h-4 w-4" />
          <span>سجل حوكمة الذكاء الاصطناعي ({data.interactions.length})</span>
        </button>
      </div>

      {/* TAB 1: ASSISTANT & FINANCIAL RISK SIGNALS */}
      {tab === "assistant" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <CardHeader
                title="اسأل محلل MK ERP الذكي"
                subtitle="اختر سؤالاً جاهزاً أو اكتب استفسارك بالعربية أو الإنجليزية عن أرقام شركتك الحية."
              />
              <div className="space-y-4 p-5">
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      disabled={isPending}
                      onClick={() => {
                        setPrompt(qp);
                        submitPrompt(qp);
                      }}
                      className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {qp}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitPrompt(prompt);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="مثال: ما هي أرصدة الخزائن أو العملاء المتأخرين؟"
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={isPending || prompt.trim().length < 3}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                    <span>{isPending ? "جارٍ التحليل..." : "تحليل"}</span>
                  </button>
                </form>

                {lastTurn ? (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-brand-600" />
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          النتيجة التحليلية الموثّقة
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant="slate">{lastTurn.providerUsed}</Badge>
                        {lastTurn.toolsExecuted.map((tool) => (
                          <Badge key={tool} variant="brand">
                            {tool}
                          </Badge>
                        ))}
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                      {lastTurn.answerMarkdown}
                    </p>

                    {lastTurn.metrics.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {lastTurn.metrics.map((m) => (
                          <div
                            key={m.label}
                            className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
                          >
                            <p className="text-[10px] text-slate-500">
                              {m.label}
                            </p>
                            <p className="mt-0.5 text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                              {m.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {lastTurn.rows && lastTurn.rows.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                        <table className="w-full border-collapse text-start text-[11px]">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800">
                              {Object.keys(lastTurn.rows[0]).map((col) => (
                                <th
                                  key={col}
                                  className="px-3 py-2 text-start font-semibold text-slate-600 dark:text-slate-300"
                                >
                                  {col.replace(/_/g, " ")}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {lastTurn.rows.map((r, idx) => (
                              <tr key={idx}>
                                {Object.values(r).map((val, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="px-3 py-2 tabular-nums text-slate-800 dark:text-slate-200"
                                  >
                                    {String(val)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Card>
          </div>

          {/* Risk & Anomaly Signals Column */}
          <div>
            <Card>
              <CardHeader
                title="مؤشرات المخاطر والشذوذ المالي"
                subtitle="رصد فوري من الأستاذ العام والمخزون وأعمار الديون"
              />
              <div className="space-y-3 p-4">
                {!canFinancialAnalyst ? (
                  <p className="text-xs text-slate-500">
                    صلاحية <code className="font-mono">ai.financial_analyst</code>{" "}
                    مطلوبة لعرض تنبيهات المخاطر المالية.
                  </p>
                ) : data.riskSignals.length === 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                    لا توجد تنبيهات مخاطر أو تأخير حرجة حاليًا في هذه الشركة.
                  </div>
                ) : (
                  data.riskSignals.map((sig) => (
                    <div
                      key={sig.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle
                            className={`h-4 w-4 shrink-0 ${
                              sig.severity === "critical"
                                ? "text-rose-600"
                                : sig.severity === "warning"
                                  ? "text-amber-600"
                                  : "text-brand-600"
                            }`}
                          />
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {sig.titleAr}
                          </p>
                        </div>
                        <Badge
                          variant={
                            sig.severity === "critical"
                              ? "rose"
                              : sig.severity === "warning"
                                ? "amber"
                                : "brand"
                          }
                        >
                          {sig.metricValue}
                        </Badge>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                        {sig.detailAr}
                      </p>
                      <Link
                        href={sig.href}
                        className="mt-2 inline-block text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300"
                      >
                        مراجعة المصدر ←
                      </Link>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* TAB 2: DOCUMENT INTELLIGENCE (HUMAN-IN-THE-LOOP) */}
      {tab === "documents" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="استخلاص واقتراح القيود من الفواتير والمستندات (Human-in-the-Loop)"
              subtitle="يتم استخلاص البيانات وبناء معاينة قيد متوازن في وضع انتظار الاعتماد؛ لا يتم ترحيل أي قيد مالي تلقائيًا دون مراجعة بشرية."
            />
            <form onSubmit={handleStageDocument} className="space-y-3 p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as AiDocumentType)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="purchase_invoice">فاتورة مشتريات / مورد</option>
                  <option value="sales_invoice">فاتورة مبيعات</option>
                  <option value="expense_receipt">إيصال مصروف</option>
                  <option value="bank_statement">إشعار / كشف بنكي</option>
                </select>
                <input
                  type="text"
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                  placeholder="اسم الملف المرجعي"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <textarea
                rows={4}
                required
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="الصق هنا نص الفاتورة أو الإيصال (مثال: شركة النور للتوريدات | رقم INV-2026-14 | التاريخ 2026-12-10 | ضريبة 140 | الإجمالي 1140)..."
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  <FileScan className="h-4 w-4" />
                  <span>استخلاص وتجهيز للمراجعة</span>
                </button>
              </div>
            </form>
          </Card>

          <Card>
            <CardHeader title="قائمة انتظار المراجعة والاعتماد البشري" />
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.extractions.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">
                  لا توجد مستندات مستخلصة بعد.
                </p>
              ) : (
                data.extractions.map((doc) => (
                  <div key={doc.id} className="space-y-2 p-5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {doc.source_filename}
                        </span>
                        <Badge variant="slate">{doc.document_type}</Badge>
                        <Badge variant="brand">
                          ثقة {doc.confidence_score}%
                        </Badge>
                        <Badge
                          variant={
                            doc.status === "approved"
                              ? "emerald"
                              : doc.status === "rejected"
                                ? "rose"
                                : "amber"
                          }
                        >
                          {doc.status === "approved"
                            ? "معتمد بشريًا"
                            : doc.status === "rejected"
                              ? "مرفوض"
                              : "بانتظار الاعتماد"}
                        </Badge>
                      </div>

                      {doc.status === "pending_review" && canReviewDocuments ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() =>
                              handleReviewDocument(doc.id, "approved")
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>اعتماد</span>
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() =>
                              handleReviewDocument(doc.id, "rejected")
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>رفض</span>
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60 sm:grid-cols-4">
                      <div>
                        <span className="text-[10px] text-slate-500">الطرف</span>
                        <p className="font-semibold">
                          {doc.extracted_data.vendor_or_party ?? "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500">المرجع</span>
                        <p className="font-mono">
                          {doc.extracted_data.document_number ?? "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500">الضريبة</span>
                        <p className="tabular-nums">
                          {doc.extracted_data.tax_amount ?? 0}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500">الإجمالي</span>
                        <p className="font-bold tabular-nums">
                          {doc.extracted_data.total_amount ?? 0}{" "}
                          {doc.extracted_data.currency_code ?? ""}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 3: AI GOVERNANCE LOG */}
      {tab === "governance" ? (
        <Card className="overflow-hidden">
          <CardHeader
            title="سجل التدقيق والحوكمة لتفاعلات الذكاء الاصطناعي"
            subtitle="سجل غير قابل للتعديل أو الحذف يوثّق كل استعلام والأدوات المستخدمة."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                  <th className="px-4 py-3 text-start">التوقيت</th>
                  <th className="px-4 py-3 text-start">النية (Intent)</th>
                  <th className="px-4 py-3 text-start">الطلب</th>
                  <th className="px-4 py-3 text-start">الأدوات المنفّذة</th>
                  <th className="px-4 py-3 text-start">المزود</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.interactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-slate-400"
                    >
                      لا توجد تفاعلات مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  data.interactions.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {row.created_at.replace("T", " ").slice(0, 16)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="brand">{row.intent}</Badge>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 font-medium">
                        {row.prompt_text}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {row.tools_executed.join(", ") || "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {row.provider_used}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
