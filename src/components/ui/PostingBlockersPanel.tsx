import Link from "next/link";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import type { PostingBlocker } from "@/lib/errors/posting-errors";

interface PostingBlockersPanelProps {
  blockers: PostingBlocker[];
  title?: string;
}

export function PostingBlockersPanel({
  blockers,
  title = "موانع ترحيل المستند — يجب معالجتها قبل الترحيل:",
}: PostingBlockersPanelProps) {
  if (blockers.length === 0) return null;

  return (
    <div
      role="alert"
      className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-sm dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-100"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-bold text-amber-900 dark:text-amber-200">{title}</p>
          <ul className="space-y-1.5">
            {blockers.map((b, idx) => (
              <li
                key={`${b.code}-${b.lineNo ?? idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white/80 px-3 py-2 dark:border-amber-800/60 dark:bg-slate-900/60"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-amber-900 dark:text-amber-200">
                    {b.titleAr}:{" "}
                  </span>
                  <span className="text-slate-700 dark:text-slate-300">{b.messageAr}</span>
                </div>
                {b.actionHref && b.actionLabel ? (
                  <Link
                    href={b.actionHref}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-700"
                  >
                    <span>{b.actionLabel}</span>
                    <ArrowLeft className="h-3 w-3" />
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
