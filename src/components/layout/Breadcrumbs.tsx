"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight, Home } from "lucide-react";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { getRouteLabel } from "@/lib/i18n/dictionary";

const CONTAINER_ONLY_ROUTES = new Set(["/settings"]);

export function Breadcrumbs() {
  const pathname = usePathname();
  const { locale } = useUiPreferences();

  if (!pathname || pathname === "/") return null;

  const segments = pathname.split("/").filter(Boolean);
  const crumbs = segments.map((_, index) => {
    const href = `/${segments.slice(0, index + 1).join("/")}`;
    return {
      href,
      label: getRouteLabel(href, locale),
      isLast: index === segments.length - 1,
    };
  });

  const Sep = locale === "ar" ? ChevronLeft : ChevronRight;

  return (
    <nav
      aria-label="مسار التنقل"
      className="no-print mb-5 inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-1.5 text-xs text-slate-500 shadow-xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400"
    >
      <Link
        href="/"
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-200/60 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <Home className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{locale === "ar" ? "الرئيسية" : "Home"}</span>
      </Link>

      {crumbs.map((crumb) => (
        <span key={crumb.href} className="inline-flex items-center gap-1.5">
          <Sep className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
          {crumb.isLast || CONTAINER_ONLY_ROUTES.has(crumb.href) ? (
            <span
              className={
                crumb.isLast
                  ? "font-semibold text-slate-800 dark:text-slate-200"
                  : "px-1.5 py-0.5 text-slate-500 dark:text-slate-400"
              }
            >
              {crumb.label}
            </span>
          ) : (
            <Link
              href={crumb.href}
              className="rounded px-1.5 py-0.5 hover:bg-slate-200/60 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              {crumb.label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}
