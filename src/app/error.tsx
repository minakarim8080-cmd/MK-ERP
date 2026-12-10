"use client";

import { useEffect } from "react";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error("MK ERP Runtime Error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold text-rose-600">MK ERP</p>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          حدث خطأ غير متوقع أثناء تحميل الصفحة
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          تعذّر إتمام الطلب مؤقتًا. يرجى إعادة المحاولة أو تزويد الدعم الفني برقم المرجع{" "}
          {error.digest ? (
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">
              {error.digest}
            </code>
          ) : (
            "من سجل الخادم"
          )}
          .
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800"
        >
          إعادة المحاولة
        </button>
      </div>
    </div>
  );
}
