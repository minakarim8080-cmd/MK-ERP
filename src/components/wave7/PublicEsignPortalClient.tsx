"use client";

import { useRef, useState, useTransition } from "react";
import {
  CheckCircle2,
  Eraser,
  ExternalLink,
  PenTool,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { submitPublicEsignAction } from "@/app/actions/wave7";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import type { PublicEsignEnvelope } from "@/types";

interface PublicEsignPortalClientProps {
  envelope: PublicEsignEnvelope;
  token: string;
}

export function PublicEsignPortalClient({
  envelope,
  token,
}: PublicEsignPortalClientProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokes, setStrokes] = useState<string[]>([]);
  const [currentStroke, setCurrentStroke] = useState<string>("");
  const [typedName, setTypedName] = useState(envelope.signer_name || "");
  const [agreed, setAgreed] = useState(false);
  const [declineMode, setDeclineMode] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [status, setStatus] = useState(envelope.status);
  const [hash, setHash] = useState(envelope.verification_hash ?? "");
  const [signedAt, setSignedAt] = useState(envelope.signed_at ?? "");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const fullPathData = [...strokes, currentStroke].filter(Boolean).join(" ");

  const getPoint = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 420);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 140);
    return { x, y };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    setIsDrawing(true);
    setCurrentStroke(`M ${pt.x} ${pt.y}`);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawing) return;
    const pt = getPoint(e);
    setCurrentStroke((prev) => `${prev} L ${pt.x} ${pt.y}`);
  };

  const onPointerUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (currentStroke) {
      setStrokes((prev) => [...prev, currentStroke]);
      setCurrentStroke("");
    }
  };

  const handleSign = () => {
    setErrorMsg(null);
    if (!agreed) {
      setErrorMsg("يرجى الإقرار بمراجعة بنود المستند والموافقة على التوقيع الإلكتروني.");
      return;
    }
    if (typedName.trim().length < 2) {
      setErrorMsg("يرجى كتابة الاسم القانوني الكامل للموقّع.");
      return;
    }

    startTransition(async () => {
      const res = await submitPublicEsignAction({
        token,
        typedName,
        signatureSvg: fullPathData || null,
        decision: "sign",
      });
      if (res.status === "success") {
        setStatus("signed");
        setHash(res.data?.verificationHash ?? "");
        setSignedAt(res.data?.signedAt ?? new Date().toISOString());
      } else {
        setErrorMsg(res.message);
      }
    });
  };

  const handleDecline = () => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await submitPublicEsignAction({
        token,
        typedName,
        decision: "decline",
        declineReason: declineReason || "رفض التوقيع من قِبل الطرف المستلم",
      });
      if (res.status === "success") {
        setStatus("declined");
      } else {
        setErrorMsg(res.message);
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-4">
            <ErpAppIcon app="esign" size="md" tile />
            <div>
              <p className="font-mono text-xs font-bold text-[#00A09D]">
                {envelope.request_number} • {envelope.tenant_name}
              </p>
              <h1 className="mt-1 text-xl font-extrabold text-slate-900">
                {envelope.document_title}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                المطلوب توقيعه: <strong>{envelope.signer_name}</strong>
                {envelope.signer_role_title ? ` (${envelope.signer_role_title})` : ""}
              </p>
            </div>
          </div>
          {envelope.document_url ? (
            <a
              href={envelope.document_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>مرفق PDF</span>
            </a>
          ) : null}
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="border-b border-slate-100 pb-3 text-sm font-extrabold text-slate-800">
            نص المستند والبنود القانونية
          </h2>
          <div className="mt-4 whitespace-pre-wrap text-sm leading-7 text-slate-700">
            {envelope.document_body}
          </div>
        </div>

        {status === "signed" ? (
          <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-950 shadow-sm">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-7 w-7 text-emerald-600" />
              <div>
                <h3 className="text-base font-extrabold">
                  تم اعتماد التوقيع الإلكتروني وتوثيق المستند بنجاح
                </h3>
                <p className="text-xs text-emerald-800">
                  الموقّع: {typedName} • وقت التوثيق:{" "}
                  <span className="font-mono">{signedAt}</span>
                </p>
              </div>
            </div>
            {(envelope.signature_svg_data || fullPathData) ? (
              <div className="mt-4 rounded-2xl border border-emerald-200 bg-white p-3">
                <svg viewBox="0 0 420 140" className="h-24 w-full">
                  <path
                    d={envelope.signature_svg_data || fullPathData}
                    fill="none"
                    stroke="#0F4C5C"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            ) : null}
            {hash ? (
              <div className="mt-3 rounded-xl bg-white/80 p-3 text-[11px]">
                <p className="flex items-center gap-1 font-bold text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>بصمة التحقق الرقمية SHA-256:</span>
                </p>
                <p className="mt-1 break-all font-mono text-[10px] text-slate-700">{hash}</p>
              </div>
            ) : null}
          </div>
        ) : status !== "pending" ? (
          <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center text-rose-900">
            <XCircle className="mx-auto h-8 w-8 text-rose-500" />
            <p className="mt-2 text-sm font-bold">
              هذا الطلب في حالة ({status}) ولم يعد متاحًا للتوقيع.
            </p>
          </div>
        ) : (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <PenTool className="h-4 w-4 text-[#714B67]" />
                <span>لوحة التوقيع الإلكتروني</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setStrokes([]);
                  setCurrentStroke("");
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <Eraser className="h-3.5 w-3.5" />
                <span>مسح التوقيع</span>
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50">
              <svg
                ref={svgRef}
                viewBox="0 0 420 140"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                className="h-40 w-full touch-none cursor-crosshair"
              >
                {fullPathData ? (
                  <path
                    d={fullPathData}
                    fill="none"
                    stroke="#0F4C5C"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}
              </svg>
              <p className="border-t border-slate-200 bg-white px-3 py-1.5 text-center text-[11px] text-slate-400">
                ارسم توقيعك بالماوس أو الإصبع داخل الصندوق أعلاه
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                الاسم القانوني الكامل للموقّع *
              </label>
              <input
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold focus:border-[#00A09D] focus:outline-none"
              />
            </div>

            <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                أقر بقراءة كامل بنود المستند أعلاه وأوافق على اعتماد توقيعي الإلكتروني كالتزام قانوني موثّق عبر منصة MK ERP.
              </span>
            </label>

            {errorMsg ? (
              <p className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                {errorMsg}
              </p>
            ) : null}

            {declineMode ? (
              <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs">
                <label className="block font-bold text-rose-900">سبب الرفض:</label>
                <input
                  type="text"
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  placeholder="اذكر سبب رفض التوقيع..."
                  className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleDecline}
                    className="rounded-lg bg-rose-600 px-3.5 py-1.5 font-bold text-white"
                  >
                    تأكيد الرفض
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeclineMode(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 font-semibold"
                  >
                    تراجع
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeclineMode(true)}
                  className="rounded-xl border border-rose-200 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                >
                  رفض التوقيع
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleSign}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#00A09D] px-6 py-3 text-sm font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{isPending ? "جاري التوثيق..." : "اعتماد وتوقيع المستند"}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
