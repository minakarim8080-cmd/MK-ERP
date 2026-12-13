import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "brand" | "emerald" | "amber" | "rose" | "slate";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  brand:
    "bg-brand-50 text-brand-800 border-brand-200/80 dark:bg-brand-950/60 dark:text-brand-200 dark:border-brand-800",
  emerald:
    "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-900",
  amber:
    "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900",
  rose:
    "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900",
  slate:
    "bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  brand: "bg-brand-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  slate: "bg-slate-400",
};

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

export function Badge({
  children,
  variant = "slate",
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        VARIANT_CLASSES[variant],
        className
      )}
    >
      <span
        className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_CLASSES[variant])}
        aria-hidden="true"
      />
      {children}
    </span>
  );
}
