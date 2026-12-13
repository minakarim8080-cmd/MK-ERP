"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Database, Loader2, Search, X } from "lucide-react";
import { globalSearchRecordsAction } from "@/app/actions/enterprise";
import { Badge } from "@/components/ui/Badge";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { SHELL_STRINGS } from "@/lib/i18n/dictionary";
import {
  matchesServiceEntry,
  normalizeSearchText,
  SECTOR_CATEGORIES,
  SERVICE_DIRECTORY,
  type SectorId,
} from "@/lib/service-directory";
import { cn } from "@/lib/utils";
import type { GlobalSearchHit } from "@/types";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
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

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const router = useRouter();
  const { locale } = useUiPreferences();
  const { isPlatformAdmin, activeTenant, isModuleEnabled, hasPermission, isAuthenticated } =
    useTenant();
  const t = SHELL_STRINGS[locale];
  const [query, setQuery] = useState("");
  const [selectedSector, setSelectedSector] = useState<SectorId>("all");
  const [dbHits, setDbHits] = useState<GlobalSearchHit[]>([]);
  const [isSearchingDb, setIsSearchingDb] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSelectedSector("all");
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

  const serviceResults = useMemo(() => {
    const normQ = normalizeSearchText(query);
    const items = SERVICE_DIRECTORY.filter((entry) => {
      if (entry.moduleKey && !isModuleEnabled(entry.moduleKey)) return false;
      if (
        entry.requiredPermission &&
        isAuthenticated &&
        !hasPermission(entry.requiredPermission)
      ) {
        return false;
      }
      return matchesServiceEntry(entry, normQ, selectedSector);
    });

    if (isPlatformAdmin) {
      const platformEntries = [
        {
          id: "plat-overview",
          titleAr: "إدارة منصة MK ERP (Platform Admin)",
          titleEn: "MK ERP Platform Administration",
          departmentAr: "حوكمة المنصة",
          sectorId: "governance" as const,
          sectorAr: "إدارة المنصة",
          href: "/platform",
          appIcon: "settings" as const,
          keywords: ["منصة", "platform", "admin", "saas"],
        },
        {
          id: "plat-tenants",
          titleAr: "الشركات المشتركة ولوحة التحكم 360°",
          titleEn: "Tenants & 360 Control Cockpit",
          departmentAr: "حوكمة المنصة",
          sectorId: "governance" as const,
          sectorAr: "إدارة المنصة",
          href: "/platform/tenants",
          appIcon: "settings" as const,
          keywords: ["شركات", "اشتراكات", "فروع", "يوزر", "tenants"],
        },
        {
          id: "plat-contracts",
          titleAr: "استوديو العقود الرسمية وهوية MS.HUB",
          titleEn: "Official SaaS Contracts & MS.HUB Identity",
          departmentAr: "حوكمة المنصة",
          sectorId: "governance" as const,
          sectorAr: "إدارة المنصة",
          href: "/platform/contracts",
          appIcon: "esign" as const,
          keywords: ["عقد", "عقود رسمية", "مصمم", "mshub", "contracts"],
        },
      ].filter((e) => matchesServiceEntry(e, normQ, selectedSector));
      return [...platformEntries, ...items];
    }

    return normQ || selectedSector !== "all" ? items : items.slice(0, 12);
  }, [
    query,
    selectedSector,
    isPlatformAdmin,
    isModuleEnabled,
    isAuthenticated,
    hasPermission,
  ]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="البحث الشامل في الخدمات والقطاعات والسجلات"
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-12 sm:pt-16"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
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
                const target = dbHits[0]?.href ?? serviceResults[0]?.href;
                if (target) {
                  router.push(target);
                  onClose();
                }
              }
            }}
            placeholder={
              locale === "ar"
                ? "ابحث عن أي خدمة أو قسم أو قطاع أو عميل أو فاتورة..."
                : "Search any service, department, sector, customer, or invoice..."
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

        {/* Sector Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-100 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/50">
          {SECTOR_CATEGORIES.map((sec) => {
            const active = selectedSector === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSelectedSector(sec.id)}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  active
                    ? "bg-brand-700 text-white shadow-xs"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700"
                )}
              >
                {locale === "ar" ? sec.shortAr : sec.labelEn}
              </button>
            );
          })}
        </div>

        <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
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
            {serviceResults.length === 0 && dbHits.length === 0 ? (
              <li className="px-4 py-8 text-center text-xs text-slate-500">
                {t.noResults}
              </li>
            ) : (
              serviceResults.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => {
                      router.push(entry.href);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ErpAppIcon app={entry.appIcon} size="xs" tile />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                          {locale === "ar" ? entry.titleAr : entry.titleEn}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {entry.sectorAr} • {entry.departmentAr}
                        </p>
                      </div>
                    </div>
                    <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" />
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
