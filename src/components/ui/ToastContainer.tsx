"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { cn } from "@/lib/utils";

export function ToastContainer() {
  const { toasts, dismissToast } = useUiPreferences();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print pointer-events-none fixed top-5 left-1/2 z-50 flex w-96 max-w-[92vw] -translate-x-1/2 flex-col gap-2 [&>*]:pointer-events-auto"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.variant === "success"
            ? CheckCircle2
            : toast.variant === "error"
              ? AlertCircle
              : Info;
        return (
          <div
            key={toast.id}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur",
              toast.variant === "success" &&
                "border-emerald-200 bg-emerald-50/95 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/95 dark:text-emerald-100",
              toast.variant === "error" &&
                "border-rose-200 bg-rose-50/95 text-rose-950 dark:border-rose-900 dark:bg-rose-950/95 dark:text-rose-100",
              toast.variant === "info" &&
                "border-slate-200 bg-white/95 text-slate-900 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold">{toast.title}</p>
              {toast.description ? (
                <p className="mt-0.5 text-[11px] opacity-85">
                  {toast.description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="إغلاق التنبيه"
              className="rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
