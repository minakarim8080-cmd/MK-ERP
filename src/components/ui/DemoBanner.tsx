import { Database, ShieldCheck } from "lucide-react";

interface SetupNoticeBannerProps {
  isConfigured: boolean;
  compact?: boolean;
}

export function SetupNoticeBanner({
  isConfigured,
  compact = false,
}: SetupNoticeBannerProps) {
  if (isConfigured) {
    return (
      <div
        role="status"
        className="flex items-center gap-3 rounded-xl border border-brand-200/80 bg-brand-50/70 px-4 py-3 text-brand-950"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="text-xs leading-relaxed">
          <span className="font-semibold">
            منصة MK ERP — العزل متعدد المستأجرين مفعّل (PostgreSQL RLS)
          </span>
          {!compact ? (
            <p className="mt-0.5 text-brand-800">
              جميع البيانات الظاهرة مرتبطة حصريًا بالشركة والفرع المصرح بهما
              لجلسة المستخدم الحالية دون أي بيانات مالية وهمية.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200/90 bg-amber-50/80 px-4 py-3 text-amber-950"
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
        <Database className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="text-xs leading-relaxed">
        <p className="font-semibold">
          بانتظار ربط مشروع Supabase (`.env.local` غير مُعدّ بعد)
        </p>
        {!compact ? (
          <p className="mt-0.5 text-amber-800">
            أضف مفاتيح مشروع Supabase في <code>.env.local</code> وطبّق ملفات
            الـ Migrations الموجودة في <code>supabase/migrations/</code> لتفعيل
            تسجيل الدخول وعرض بيانات الشركات والفروع الحقيقية.
          </p>
        ) : null}
      </div>
    </div>
  );
}
