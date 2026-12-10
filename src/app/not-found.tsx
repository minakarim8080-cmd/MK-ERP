import Link from "next/link";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="font-mono text-sm font-bold text-brand-700">404</p>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          الصفحة غير موجودة
        </h1>
        <p className="mt-2 text-xs text-slate-600">
          تأكد من صحة الرابط أو ارجع إلى لوحة تحكم MK ERP.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800"
        >
          العودة إلى الرئيسية
        </Link>
      </div>
    </div>
  );
}
