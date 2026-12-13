"use client";

import { useState, useTransition } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { createEsignRequestAction } from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { BranchRecord, CustomerRecord, EsignRequestRecord } from "@/types";

const STATUS_META: Record<
  string,
  { label: string; variant: "emerald" | "amber" | "rose" | "slate" | "brand" }
> = {
  pending: { label: "بانتظار التوقيع", variant: "amber" },
  signed: { label: "موقّع وموثّق", variant: "emerald" },
  declined: { label: "مرفوض", variant: "rose" },
  expired: { label: "منتهي الصلاحية", variant: "slate" },
  cancelled: { label: "ملغى", variant: "slate" },
};

interface EsignWorkbenchProps {
  requests: EsignRequestRecord[];
  customers: CustomerRecord[];
  documents: Array<{ id: string; document_code: string; title_ar: string; external_url: string | null }>;
  branches: BranchRecord[];
  activeBranchId: string | "all";
  canManage: boolean;
}

export function EsignWorkbench({
  requests,
  customers,
  documents,
  branches,
  activeBranchId,
  canManage,
}: EsignWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [certRequest, setCertRequest] = useState<EsignRequestRecord | null>(null);

  const [branchId, setBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : ""
  );
  const [customerId, setCustomerId] = useState("");
  const [linkedDocId, setLinkedDocId] = useState("");
  const [documentTitle, setDocumentTitle] = useState("");
  const [documentBody, setDocumentBody] = useState("");
  const [signerName, setSignerName] = useState("");
  const [signerRole, setSignerRole] = useState("المدير المفوض");
  const [signerPhone, setSignerPhone] = useState("");
  const [signerEmail, setSignerEmail] = useState("");

  const handleSelectCustomer = (cid: string) => {
    setCustomerId(cid);
    const c = customers.find((x) => x.id === cid);
    if (c) {
      setSignerName((prev) => prev || c.contact_name || c.name_ar);
      setSignerPhone((prev) => prev || c.phone || "");
      setSignerEmail((prev) => prev || c.email || "");
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedDoc = documents.find((d) => d.id === linkedDocId);
    startTransition(async () => {
      const res = await createEsignRequestAction({
        branchId: branchId || null,
        documentTitle,
        documentBody,
        documentUrl: matchedDoc?.external_url || null,
        linkedDocumentId: linkedDocId || null,
        customerId: customerId || null,
        signerName,
        signerEmail: signerEmail || null,
        signerPhone: signerPhone || null,
        signerRoleTitle: signerRole || null,
        expiresInDays: 14,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الإنشاء", description: res.message, variant: "success" });
        setShowCreateModal(false);
        setDocumentTitle("");
        setDocumentBody("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const getPublicUrl = (token: string) =>
    typeof window !== "undefined"
      ? `${window.location.origin}/sign/${token}`
      : `/sign/${token}`;

  const copyTokenUrl = (token: string) => {
    const url = getPublicUrl(token);
    void navigator.clipboard.writeText(url);
    pushToast({
      title: "تم نسخ رابط التوقيع",
      description: "أرسل الرابط للموقّع لإتمام التوقيع الإلكتروني من هاتفه أو حاسوبه.",
      variant: "info",
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3 text-xs">
          <Badge variant="amber">
            قيد الانتظار: {requests.filter((r) => r.status === "pending").length}
          </Badge>
          <Badge variant="emerald">
            موقّعة: {requests.filter((r) => r.status === "signed").length}
          </Badge>
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            <span>طلب توقيع إلكتروني جديد</span>
          </button>
        ) : null}
      </div>

      <Card>
        <CardHeader
          title="طلبات التوقيع الإلكتروني للعقود والإقرارات"
          subtitle="بوابة توقيع عامة للمستلم مع توثيق فوري وبصمة رقمية SHA-256"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-800/40">
              <tr>
                <th className="px-4 py-3 text-start">المرجع</th>
                <th className="px-4 py-3 text-start">العقد / المستند</th>
                <th className="px-4 py-3 text-start">الموقّع</th>
                <th className="px-4 py-3 text-start">الحالة</th>
                <th className="px-4 py-3 text-start">بوابة التوقيع والشهادة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    لا توجد طلبات توقيع بعد.
                  </td>
                </tr>
              ) : (
                requests.map((req) => {
                  const st = STATUS_META[req.status] ?? {
                    label: req.status,
                    variant: "slate" as const,
                  };
                  const cleanPhone = (req.signer_phone ?? "").replace(/[^\d]/g, "");
                  const waHref = cleanPhone
                    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(
                        `مرحبًا ${req.signer_name}، يرجى مراجعة والتوقيع الإلكتروني على "${req.document_title}" عبر الرابط: ${getPublicUrl(req.public_token)}`
                      )}`
                    : null;

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                        {req.request_number}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {req.document_title}
                        </p>
                        {req.customer_name_ar ? (
                          <p className="text-[11px] text-slate-500">{req.customer_name_ar}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          {req.signer_name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {req.signer_role_title ?? ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <a
                            href={`/sign/${req.public_token}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>فتح البوابة</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => copyTokenUrl(req.public_token)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>نسخ</span>
                          </button>
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>واتساب</span>
                            </a>
                          ) : null}
                          {req.status === "signed" ? (
                            <button
                              type="button"
                              onClick={() => setCertRequest(req)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>شهادة التحقق</span>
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

      {/* Create Request Modal */}
      {showCreateModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              إصدار طلب توقيع إلكتروني جديد
            </h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">العميل (اختياري)</label>
                  <select
                    value={customerId}
                    onChange={(e) => handleSelectCustomer(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">طرف خارجي / مخصص</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">مستند مرتبط (اختياري)</label>
                  <select
                    value={linkedDocId}
                    onChange={(e) => setLinkedDocId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">بدون ربط</option>
                    {documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.document_code} — {d.title_ar}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">عنوان العقد / الإقرار *</label>
                <input
                  required
                  type="text"
                  value={documentTitle}
                  onChange={(e) => setDocumentTitle(e.target.value)}
                  placeholder="مثال: اتفاقية التوريد السنوية والتسهيلات الائتمانية"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">نص البنود والشروط *</label>
                <textarea
                  required
                  rows={4}
                  value={documentBody}
                  onChange={(e) => setDocumentBody(e.target.value)}
                  placeholder="أقر أنا الموقع أدناه بالموافقة على كافة البنود والمواصفات التجارية والمالية الموضحة..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">اسم الموقّع *</label>
                  <input
                    required
                    type="text"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الصفة الوظيفية</label>
                  <input
                    type="text"
                    value={signerRole}
                    onChange={(e) => setSignerRole(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold">رقم الموبايل (لواتساب)</label>
                  <input
                    type="text"
                    value={signerPhone}
                    onChange={(e) => setSignerPhone(e.target.value)}
                    placeholder="2010xxxxxxxx"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">البريد الإلكتروني</label>
                  <input
                    type="email"
                    value={signerEmail}
                    onChange={(e) => setSignerEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الفرع</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">عام</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name_ar || b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 font-bold text-white"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>إصدار رابط التوقيع</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Verification Certificate Modal */}
      {certRequest ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <div className="flex items-center gap-2 text-emerald-600">
              <ShieldCheck className="h-6 w-6" />
              <h2 className="text-base font-extrabold">
                شهادة التوقيع الإلكتروني الموثّقة
              </h2>
            </div>
            <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <p>
                <strong>رقم الطلب:</strong>{" "}
                <span className="font-mono">{certRequest.request_number}</span>
              </p>
              <p>
                <strong>العقد:</strong> {certRequest.document_title}
              </p>
              <p>
                <strong>الاسم القانوني للموقّع:</strong>{" "}
                {certRequest.signature_typed_name ?? certRequest.signer_name}
              </p>
              <p>
                <strong>وقت التوثيق:</strong>{" "}
                <span className="font-mono">{certRequest.signed_at}</span>
              </p>
              {certRequest.signature_svg_data ? (
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="mb-1 text-[10px] font-bold text-slate-400">
                    التوقيع الخطي المرسوم:
                  </p>
                  <svg viewBox="0 0 420 140" className="h-24 w-full">
                    <path
                      d={certRequest.signature_svg_data}
                      fill="none"
                      stroke="#0F4C5C"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              ) : null}
              <div>
                <p className="text-[10px] font-bold text-slate-400">
                  SHA-256 Tamper-Proof Hash:
                </p>
                <p className="mt-0.5 break-all font-mono text-[10px] text-slate-700 dark:text-slate-300">
                  {certRequest.verification_hash}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setCertRequest(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
