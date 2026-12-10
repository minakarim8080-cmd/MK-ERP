"use client";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  return (
    <html lang="ar" dir="rtl">
      <body className="flex min-h-screen items-center justify-center bg-slate-50 p-6 font-sans text-slate-900">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="text-xs font-semibold text-rose-600">MK ERP</p>
          <h1 className="mt-2 text-xl font-bold">
            تعذّر تحميل التطبيق مؤقتًا
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            يرجى تحديث الصفحة أو إعادة المحاولة.{" "}
            {error.digest ? `المرجع: ${error.digest}` : ""}
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-6 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            إعادة المحاولة
          </button>
        </div>
      </body>
    </html>
  );
}
