"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const INVENTORY_TABS = [
  { label: "تقييم المخزون (IAS 2)", href: "/inventory", exact: true },
  { label: "دليل الأصناف والباركود", href: "/inventory/items", exact: false },
  { label: "المستودعات والجرد الافتتاحي", href: "/inventory/warehouses", exact: false },
  { label: "الجرد الفعلي وبضاعة بالطريق", href: "/inventory/stocktaking", exact: false },
  { label: "التحويلات وسجل الحركات", href: "/inventory/transfers", exact: false },
];

export function InventorySubNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="تنقل وحدة المخزون والمستودعات"
      className="no-print flex items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-card dark:border-slate-800 dark:bg-slate-900"
    >
      {INVENTORY_TABS.map((tab) => {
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
