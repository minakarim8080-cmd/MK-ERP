"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ACCOUNTING_TABS = [
  { label: "لوحة المحاسبة", href: "/accounting", exact: true },
  { label: "شجرة الحسابات", href: "/accounting/accounts", exact: false },
  { label: "قيود اليومية", href: "/accounting/journals", exact: false },
  { label: "الأستاذ العام", href: "/accounting/general-ledger", exact: false },
  { label: "ميزان المراجعة", href: "/accounting/trial-balance", exact: false },
  { label: "السنوات والفترات", href: "/accounting/fiscal-years", exact: false },
  { label: "العملات وأسعار الصرف", href: "/accounting/currencies", exact: false },
  { label: "الأصول الثابتة", href: "/accounting/fixed-assets", exact: false },
  { label: "الموازنات والانحرافات", href: "/accounting/budgets", exact: false },
  { label: "مراكز التكلفة", href: "/cost-centers", exact: false },
];

export function AccountingSubNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="تنقل وحدة المحاسبة"
      className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-card"
    >
      {ACCOUNTING_TABS.map((tab) => {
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
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
