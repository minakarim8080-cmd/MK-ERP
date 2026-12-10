"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Search, X } from "lucide-react";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { TENANT_NAV_SECTIONS } from "@/lib/navigation";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

interface SearchEntry {
  href: string;
  labelAr: string;
  labelEn: string;
  groupAr: string;
  groupEn: string;
}

const QUICK_ACTION_ENTRIES: SearchEntry[] = [
  {
    href: "/pos",
    labelAr: "فتح كاشير نقاط البيع (POS)",
    labelEn: "Open POS Cashier",
    groupAr: "إجراء سريع",
    groupEn: "Quick Action",
  },
  {
    href: "/sales/new",
    labelAr: "إنشاء فاتورة مبيعات جديدة",
    labelEn: "New Sales Invoice",
    groupAr: "إجراء سريع",
    groupEn: "Quick Action",
  },
  {
    href: "/purchases/new",
    labelAr: "إنشاء فاتورة مشتريات جديدة",
    labelEn: "New Purchase Invoice",
    groupAr: "إجراء سريع",
    groupEn: "Quick Action",
  },
  {
    href: "/expenses",
    labelAr: "تسجيل سند مصروف جديد",
    labelEn: "New Expense Voucher",
    groupAr: "إجراء سريع",
    groupEn: "Quick Action",
  },
  {
    href: "/reports",
    labelAr: "مركز التقارير المالية الختامية (IFRS)",
    labelEn: "IFRS Financial Statements",
    groupAr: "التقارير",
    groupEn: "Reports",
  },
  {
    href: "/accounting/journals/new",
    labelAr: "إنشاء قيد يومية جديد",
    labelEn: "New Journal Entry",
    groupAr: "إجراء سريع",
    groupEn: "Quick Action",
  },
  {
    href: "/treasury/vouchers/new",
    labelAr: "إنشاء سند قبض / صرف / تحويل جديد",
    labelEn: "New Treasury Voucher / Transfer",
    groupAr: "إجراء سريع",
    groupEn: "Quick Action",
  },
];

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const router = useRouter();
  const { locale } = useUiPreferences();
  const { isPlatformAdmin } = useTenant();
  const t = SHELL_STRINGS[locale];
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const entries = useMemo<SearchEntry[]>(() => {
    const list: SearchEntry[] = [...QUICK_ACTION_ENTRIES];
    for (const sec of TENANT_NAV_SECTIONS) {
      for (const item of sec.items) {
        list.push({
          href: item.href,
          labelAr: item.label,
          labelEn: item.labelEn ?? item.label,
          groupAr: sec.title,
          groupEn: sec.titleEn ?? sec.title,
        });
      }
    }
    if (isPlatformAdmin) {
      list.push({
        href: "/platform",
        labelAr: "لوحة إدارة منصة MK ERP",
        labelEn: "MK ERP Platform Administration",
        groupAr: "المنصة",
        groupEn: "Platform",
      });
    }
    return list;
  }, [isPlatformAdmin]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 10);
    return entries.filter(
      (e) =>
        e.labelAr.toLowerCase().includes(q) ||
        e.labelEn.toLowerCase().includes(q) ||
        e.groupAr.toLowerCase().includes(q) ||
        e.href.toLowerCase().includes(q)
    );
  }, [entries, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="البحث السريع في MK ERP"
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:pt-24"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && results[0]) {
                router.push(results[0].href);
                onClose();
              }
            }}
            placeholder={t.searchPlaceholder}
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {results.length === 0 ? (
            <li className="px-4 py-8 text-center text-xs text-slate-500">
              {t.noResults}
            </li>
          ) : (
            results.map((entry) => (
              <li key={entry.href}>
                <button
                  type="button"
                  onClick={() => {
                    router.push(entry.href);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {locale === "ar" ? entry.labelAr : entry.labelEn}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {locale === "ar" ? entry.groupAr : entry.groupEn}
                    </p>
                  </div>
                  <ArrowLeft className="h-3.5 w-3.5 text-slate-400" />
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
