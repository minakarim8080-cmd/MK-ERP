"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Database, Loader2, Search, X } from "lucide-react";
import { globalSearchRecordsAction } from "@/app/actions/enterprise";
import { Badge } from "@/components/ui/Badge";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { TENANT_NAV_SECTIONS } from "@/lib/navigation";
import type { GlobalSearchHit } from "@/types";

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

const ENTITY_LABELS: Record<string, { ar: string; en: string }> = {
  account: { ar: "حساب", en: "Account" },
  customer: { ar: "عميل", en: "Customer" },
  supplier: { ar: "مورد", en: "Supplier" },
  item: { ar: "صنف", en: "Item" },
  sales_invoice: { ar: "مبيعات", en: "Sales Inv" },
  purchase_invoice: { ar: "مشتريات", en: "Purchase Inv" },
  crm_lead: { ar: "عميل محتمل", en: "CRM Lead" },
  crm_opportunity: { ar: "فرصة", en: "Opportunity" },
};

const QUICK_ACTION_ENTRIES: SearchEntry[] = [
  {
    href: "/ai",
    labelAr: "اسأل المساعد التنفيذي الذكي (AI)",
    labelEn: "Ask AI Executive Assistant",
    groupAr: "الذكاء الاصطناعي",
    groupEn: "AI Center",
  },
  {
    href: "/crm",
    labelAr: "إدارة العملاء المحتملين والفرص (CRM)",
    labelEn: "CRM Leads & Sales Pipeline",
    groupAr: "CRM",
    groupEn: "CRM",
  },
  {
    href: "/projects",
    labelAr: "المشاريع وساعات العمل والفوترة",
    labelEn: "Projects, Tasks & Timesheets",
    groupAr: "الخدمات",
    groupEn: "Services",
  },
  {
    href: "/support",
    labelAr: "خدمة العملاء وتذاكر الدعم (SLA)",
    labelEn: "Support Desk & SLA Tickets",
    groupAr: "الخدمات",
    groupEn: "Services",
  },
  {
    href: "/subscriptions",
    labelAr: "الاشتراكات والعقود الدورية",
    labelEn: "Subscriptions & Recurring Billing",
    groupAr: "المبيعات",
    groupEn: "Sales",
  },
  {
    href: "/documents",
    labelAr: "المستندات والأرشيف الرقمي",
    labelEn: "Documents & Archive",
    groupAr: "الإنتاجية",
    groupEn: "Productivity",
  },
  {
    href: "/knowledge",
    labelAr: "قاعدة المعرفة والأدلة التشغيلية",
    labelEn: "Knowledge Base & SOPs",
    groupAr: "الإنتاجية",
    groupEn: "Productivity",
  },
  {
    href: "/esign",
    labelAr: "التوقيع الإلكتروني وبوابة العقود",
    labelEn: "Electronic Signatures",
    groupAr: "المالية",
    groupEn: "Finance",
  },
  {
    href: "/maintenance",
    labelAr: "الصيانة وإدارة المعدات",
    labelEn: "Maintenance & Equipment",
    groupAr: "سلسلة التوريد",
    groupEn: "Supply Chain",
  },
  {
    href: "/quality",
    labelAr: "إدارة الجودة والفحص (CAPA)",
    labelEn: "Quality Control & CAPA",
    groupAr: "سلسلة التوريد",
    groupEn: "Supply Chain",
  },
  {
    href: "/marketing",
    labelAr: "مركز التسويق والحملات (WhatsApp / Email)",
    labelEn: "Marketing Campaigns & ROI",
    groupAr: "التسويق",
    groupEn: "Marketing",
  },
  {
    href: "/manufacturing",
    labelAr: "التصنيع وقوائم المواد (BOM)",
    labelEn: "Manufacturing & Work Orders",
    groupAr: "التصنيع",
    groupEn: "Manufacturing",
  },
  {
    href: "/automations",
    labelAr: "الأتمتة والفواتير المتكررة",
    labelEn: "Recurring Billing & Automations",
    groupAr: "الأتمتة",
    groupEn: "Automations",
  },
  {
    href: "/settings/integrations",
    labelAr: "بوابات الدفع والربط الخارجي (Paymob / WhatsApp / Email)",
    labelEn: "External Integrations & Payment Gateways",
    groupAr: "الإعدادات",
    groupEn: "Settings",
  },
  {
    href: "/accounting/fixed-assets",
    labelAr: "الأصول الثابتة والإهلاك",
    labelEn: "Fixed Assets & Depreciation",
    groupAr: "المحاسبة",
    groupEn: "Accounting",
  },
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
    href: "/analytics",
    labelAr: "استوديو لوحات BI والتقارير المتكاملة",
    labelEn: "BI Dashboards & Multi-Domain Analytics",
    groupAr: "التقارير والتحليلات",
    groupEn: "BI & Analytics",
  },
  {
    href: "/alerts",
    labelAr: "مركز التنبيهات والقواعد والتذكيرات الذكية",
    labelEn: "Smart Alerts & Reminders Center",
    groupAr: "التنبيهات",
    groupEn: "Smart Alerts",
  },
  {
    href: "/field-ops",
    labelAr: "خريطة تتبع المناديب والزيارات (GPS)",
    labelEn: "Field Reps Live GPS Tracking & Visits",
    groupAr: "العمليات الميدانية",
    groupEn: "Field Operations",
  },
  {
    href: "/settings/field-tracking",
    labelAr: "إعدادات تتبع المناديب والنطاق الجغرافي",
    labelEn: "Field Tracking & Geofence Settings",
    groupAr: "الإعدادات",
    groupEn: "Settings",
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
  const { isPlatformAdmin, activeTenant, isModuleEnabled } = useTenant();
  const t = SHELL_STRINGS[locale];
  const [query, setQuery] = useState("");
  const [dbHits, setDbHits] = useState<GlobalSearchHit[]>([]);
  const [isSearchingDb, setIsSearchingDb] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setDbHits([]);
    }
  }, [open]);

  // Debounced live tenant-scoped record lookup
  useEffect(() => {
    if (!open || !activeTenant) return;
    const clean = query.trim();
    if (clean.length < 2) {
      setDbHits([]);
      setIsSearchingDb(false);
      return;
    }

    let cancelled = false;
    setIsSearchingDb(true);
    const timer = window.setTimeout(async () => {
      try {
        const hits = await globalSearchRecordsAction(clean);
        if (!cancelled) setDbHits(hits);
      } finally {
        if (!cancelled) setIsSearchingDb(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, activeTenant]);

  const entries = useMemo<SearchEntry[]>(() => {
    const list: SearchEntry[] = [...QUICK_ACTION_ENTRIES];
    for (const sec of TENANT_NAV_SECTIONS) {
      if (sec.moduleKey && !isModuleEnabled(sec.moduleKey)) continue;
      for (const item of sec.items) {
        if (item.moduleKey && !isModuleEnabled(item.moduleKey)) continue;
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
  }, [isPlatformAdmin, isModuleEnabled]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 8);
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
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-14 sm:pt-20"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter") {
                const target = dbHits[0]?.href ?? results[0]?.href;
                if (target) {
                  router.push(target);
                  onClose();
                }
              }
            }}
            placeholder={
              locale === "ar"
                ? "ابحث في الشاشات، الحسابات، العملاء، الموردين، الأصناف، أو الفواتير..."
                : "Search pages, accounts, customers, suppliers, items, or invoices..."
            }
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          {isSearchingDb ? (
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {dbHits.length > 0 ? (
            <div>
              <div className="flex items-center gap-1.5 bg-slate-50 px-4 py-1.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                <Database className="h-3.5 w-3.5" />
                <span>
                  {locale === "ar"
                    ? "سجلات الشركة المطابقة"
                    : "Matching Company Records"}
                </span>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {dbHits.map((hit) => {
                  const tag = ENTITY_LABELS[hit.entity_type] ?? {
                    ar: hit.entity_type,
                    en: hit.entity_type,
                  };
                  return (
                    <li key={`${hit.entity_type}-${hit.entity_id}`}>
                      <button
                        type="button"
                        onClick={() => {
                          router.push(hit.href);
                          onClose();
                        }}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Badge variant="brand">
                              {locale === "ar" ? tag.ar : tag.en}
                            </Badge>
                            <span className="font-mono text-[11px] text-slate-500">
                              {hit.code}
                            </span>
                            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {hit.title}
                            </p>
                          </div>
                          {hit.subtitle ? (
                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {hit.subtitle}
                            </p>
                          ) : null}
                        </div>
                        <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {results.length === 0 && dbHits.length === 0 ? (
              <li className="px-4 py-8 text-center text-xs text-slate-500">
                {t.noResults}
              </li>
            ) : (
              results.map((entry) => (
                <li key={`${entry.href}-${entry.labelAr}`}>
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
    </div>
  );
}
