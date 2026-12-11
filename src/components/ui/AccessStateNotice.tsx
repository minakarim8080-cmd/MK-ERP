"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CalendarRange, Lock, ShieldAlert, Inbox } from "lucide-react";
import type { AccessNoticeVariant } from "@/types";

interface AccessStateNoticeProps {
  variant: AccessNoticeVariant;
  title?: string;
  description?: string;
  action?: ReactNode;
}

const DEFAULTS: Record<
  AccessNoticeVariant,
  { title: string; description: string; tone: string }
> = {
  permission_denied: {
    title: "صلاحية غير متوفرة لهذا الإجراء",
    description:
      "حسابك يملك صلاحية العرض فقط أو لا يتضمن الصلاحية المطلوبة لهذه العملية. يمكنك التواصل مع مدير الشركة لتعديل صلاحيات دورك.",
    tone: "border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200",
  },
  read_only_subscription: {
    title: "الاشتراك في وضع القراءة فقط",
    description:
      "لا يمكن إنشاء مستندات أو ترحيل قيود جديدة لأن اشتراك الشركة الحالي غير نشط للكتابة.",
    tone: "border-rose-200 bg-rose-50/80 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200",
  },
  closed_period: {
    title: "الفترة المحاسبية مغلقة",
    description:
      "التاريخ المختار يقع ضمن فترة مالية مغلقة أو مقفلة، ولا يسمح النظام بترحيل قيود بأثر رجعي دون فتح الفترة بصلاحية محاسبية.",
    tone: "border-orange-200 bg-orange-50/80 text-orange-950 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-200",
  },
  empty_module: {
    title: "لا توجد سجلات مسجلة بعد",
    description: "ابدأ بإنشاء أول مستند أو استيراد البيانات الأساسية للبدء في هذا القسم.",
    tone: "border-slate-200 bg-slate-50/80 text-slate-800 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200",
  },
};

export function AccessStateNotice({
  variant,
  title,
  description,
  action,
}: AccessStateNoticeProps) {
  const cfg = DEFAULTS[variant];
  const Icon =
    variant === "permission_denied"
      ? Lock
      : variant === "read_only_subscription"
      ? ShieldAlert
      : variant === "closed_period"
      ? CalendarRange
      : variant === "empty_module"
      ? Inbox
      : AlertTriangle;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${cfg.tone}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-bold">{title ?? cfg.title}</p>
          <p className="mt-0.5 leading-relaxed opacity-90">{description ?? cfg.description}</p>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
