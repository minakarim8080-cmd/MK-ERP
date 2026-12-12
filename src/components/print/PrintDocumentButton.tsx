"use client";

import { Printer } from "lucide-react";

interface PrintDocumentButtonProps {
  label?: string;
  className?: string;
}

export function PrintDocumentButton({
  label = "طباعة / PDF",
  className = "",
}: PrintDocumentButtonProps) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className={`no-print inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${className}`}
    >
      <Printer className="h-4 w-4 text-brand-700 dark:text-brand-400" />
      <span>{label}</span>
    </button>
  );
}
