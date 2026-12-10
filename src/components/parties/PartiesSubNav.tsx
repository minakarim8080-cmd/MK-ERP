"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const PARTIES_TABS = [
  { label: "نظرة عامة", href: "/parties", exact: true },
  { label: "العملاء وقوائم الأسعار", href: "/parties/customers", exact: false },
  { label: "الموردون والمصانع", href: "/parties/suppliers", exact: false },
  { label: "أعمار الذمم (AR/AP Aging)", href: "/parties/aging", exact: false },
];

export function PartiesSubNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="تنقل وحدة العملاء والموردين"
      className="no-print flex items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-card dark:border-slate-800 dark:bg-slate-900"
    >
      {PARTIES_TABS.map((tab) => {
        const isActive = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
              isActive
                ? "bg-brand-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
