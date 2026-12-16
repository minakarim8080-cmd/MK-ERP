"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  ExternalLink,
  FolderKanban,
  Maximize2,
  Minimize2,
  Pin,
  Search,
  Star,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ErpAppIcon, type ErpAppKey } from "@/components/ui/ErpAppIcon";
import { MsHubLogo } from "@/components/ui/MsHubLogo";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useSidebar } from "@/hooks/useSidebar";
import { useTenant } from "@/hooks/useTenant";
import { getRouteLabel, SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { TENANT_NAV_SECTIONS } from "@/lib/navigation";
import {
  matchesServiceEntry,
  normalizeSearchText,
  SECTOR_CATEGORIES,
  SERVICE_DIRECTORY,
  type SectorId,
} from "@/lib/service-directory";
import { cn } from "@/lib/utils";
import type { NavItem } from "@/types";

const ITEM_APP_ICON_MAP: Record<string, ErpAppKey> = {
  dashboard: "settings",
  "ai-center": "ai",
  "analytics-studio": "analytics",
  "analytics-bi": "analytics",
  "smart-alerts": "alerts",
  "about-mshub": "about_mshub",
  "field-ops": "field_ops",
  "settings-field-tracking": "field_ops",
  "crm-workbench": "crm",
  subscriptions: "subscriptions",
  "accounting-dashboard": "accounting",
  "accounting-accounts": "accounting",
  "accounting-journals": "accounting",
  "accounting-gl": "accounting",
  "accounting-tb": "reports",
  "accounting-fiscal": "accounting",
  "accounting-currencies": "treasury",
  "accounting-fixed-assets": "assets",
  "accounting-budgets": "reports",
  "cost-centers": "accounting",
  "treasury-overview": "treasury",
  "treasury-accounts": "treasury",
  "treasury-vouchers": "treasury",
  "treasury-reconciliation": "treasury",
  "parties-hub": "crm",
  "parties-customers": "crm",
  "parties-suppliers": "purchases",
  "parties-aging": "reports",
  "pos-cashier": "pos",
  "sales-orders": "invoicing",
  "sales-register": "invoicing",
  "sales-new": "invoicing",
  "purchases-orders": "purchases",
  "purchases-register": "purchases",
  "purchases-new": "purchases",
  "inventory-valuation": "inventory",
  "inventory-items": "inventory",
  "inventory-warehouses": "inventory",
  "inventory-stocktaking": "inventory",
  "inventory-transfers": "inventory",
  manufacturing: "manufacturing",
  maintenance: "maintenance",
  quality: "quality",
  expenses: "expenses",
  hr: "hr",
  "hr-attendance": "timesheets",
  "hr-payroll": "payroll",
  reports: "reports",
  projects: "projects",
  support: "support",
  marketing: "marketing",
  documents: "documents",
  knowledge: "knowledge",
  esign: "esign",
  approvals: "projects",
  automations: "automations",
  "settings-company": "settings",
  "settings-billing": "subscriptions",
  "settings-tax-eta": "invoicing",
  "settings-integrations": "settings",
  "settings-branches": "assets",
  "settings-modules": "settings",
  "settings-users": "hr",
  "settings-roles": "settings",
  "audit-log": "reports",
};

const SIDEBAR_SECTOR_PILLS: Array<{ id: SectorId; ar: string; en: string }> = [
  { id: "all", ar: "الكل", en: "All" },
  { id: "finance", ar: "المالية", en: "Finance" },
  { id: "commercial", ar: "المبيعات", en: "Sales" },
  { id: "supply_chain", ar: "المخازن", en: "Supply" },
  { id: "hr_payroll", ar: "الموارد", en: "HR" },
  { id: "operations_field", ar: "الميدان", en: "Field" },
  { id: "intelligence", ar: "BI / AI", en: "BI / AI" },
  { id: "governance", ar: "الإعدادات", en: "Setup" },
];

const SECTION_TO_SECTOR: Record<string, SectorId> = {
  overview: "intelligence",
  crm: "commercial",
  accounting: "finance",
  treasury: "finance",
  parties: "commercial",
  commercial: "commercial",
  inventory: "supply_chain",
  "expenses-hr": "hr_payroll",
  services: "operations_field",
  productivity: "operations_field",
  marketing: "commercial",
  "tenant-admin": "governance",
  operations: "intelligence",
};

function resolveItemAppIcon(item: NavItem, sectionId: string): ErpAppKey {
  if (ITEM_APP_ICON_MAP[item.id]) return ITEM_APP_ICON_MAP[item.id];
  switch (sectionId) {
    case "crm":
      return "crm";
    case "accounting":
      return "accounting";
    case "treasury":
      return "treasury";
    case "commercial":
      return "invoicing";
    case "inventory":
      return "inventory";
    case "expenses-hr":
      return "hr";
    case "services":
      return "projects";
    case "productivity":
      return "documents";
    case "marketing":
      return "marketing";
    default:
      return "settings";
  }
}

function isItemActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (pathname === href) return true;
  if (
    href !== "/accounting" &&
    href !== "/treasury" &&
    href !== "/parties" &&
    href !== "/inventory" &&
    href !== "/sales" &&
    href !== "/purchases" &&
    pathname.startsWith(`${href}/`)
  ) {
    return true;
  }
  return false;
}

export function Sidebar() {
  const pathname = usePathname();
  const { locale, pinnedPaths, recentPaths, togglePinPath, isPinned } =
    useUiPreferences();
  const t = SHELL_STRINGS[locale];
  const {
    isSidebarCollapsed,
    isMobileMenuOpen,
    toggleSidebarCollapsed,
    closeMobileMenu,
  } = useSidebar();
  const {
    activeTenant,
    isPlatformAdmin,
    isAuthenticated,
    hasPermission,
    isModuleEnabled,
  } = useTenant();

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [selectedSector, setSelectedSector] = useState<SectorId>("all");

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const section of TENANT_NAV_SECTIONS) {
      const matchesCurrent = section.items.some((item) =>
        isItemActivePath(pathname, item.href)
      );
      initial[section.id] = section.defaultOpen === true || matchesCurrent;
    }
    return initial;
  });

  useEffect(() => {
    for (const section of TENANT_NAV_SECTIONS) {
      if (section.items.some((item) => isItemActivePath(pathname, item.href))) {
        setOpenGroups((prev) =>
          prev[section.id] ? prev : { ...prev, [section.id]: true }
        );
      }
    }
  }, [pathname]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isHrefEnabled = useMemo(() => {
    const hrefModuleMap = new Map<string, string>();
    for (const sec of TENANT_NAV_SECTIONS) {
      for (const it of sec.items) {
        const modKey = it.moduleKey ?? sec.moduleKey;
        if (modKey) hrefModuleMap.set(it.href, modKey);
      }
    }
    for (const entry of SERVICE_DIRECTORY) {
      if (entry.moduleKey && !hrefModuleMap.has(entry.href)) {
        hrefModuleMap.set(entry.href, entry.moduleKey);
      }
    }
    return (href: string) => {
      const modKey = hrefModuleMap.get(href);
      return modKey ? isModuleEnabled(modKey) : true;
    };
  }, [isModuleEnabled]);

  const visiblePinnedPaths = useMemo(
    () => pinnedPaths.filter(isHrefEnabled),
    [pinnedPaths, isHrefEnabled]
  );

  const visibleRecentPaths = useMemo(
    () => recentPaths.filter(isHrefEnabled),
    [recentPaths, isHrefEnabled]
  );

  const normalizedQuery = useMemo(
    () => normalizeSearchText(sidebarQuery),
    [sidebarQuery]
  );

  const isFiltering = normalizedQuery.length > 0 || selectedSector !== "all";

  const matchedServices = useMemo(() => {
    if (!isFiltering) return [];
    return SERVICE_DIRECTORY.filter((entry) => {
      if (entry.moduleKey && !isModuleEnabled(entry.moduleKey)) return false;
      if (
        entry.requiredPermission &&
        isAuthenticated &&
        !hasPermission(entry.requiredPermission)
      ) {
        return false;
      }
      return matchesServiceEntry(entry, normalizedQuery, selectedSector);
    });
  }, [
    isFiltering,
    normalizedQuery,
    selectedSector,
    isModuleEnabled,
    isAuthenticated,
    hasPermission,
  ]);

  const areAllExpanded = useMemo(
    () => TENANT_NAV_SECTIONS.every((s) => openGroups[s.id] === true),
    [openGroups]
  );

  const handleToggleAllGroups = () => {
    const nextValue = !areAllExpanded;
    const next: Record<string, boolean> = {};
    for (const section of TENANT_NAV_SECTIONS) {
      next[section.id] = nextValue;
    }
    setOpenGroups(next);
  };

  const tenantLogoUrl = activeTenant?.settings?.logo_url;

  const renderSidebarContent = (isMobile: boolean) => {
    const collapsed = !isMobile && isSidebarCollapsed;

    return (
      <div className="flex h-full flex-col bg-transparent text-slate-700 dark:text-slate-200">
        {/* Brand */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-slate-100 px-4 dark:border-slate-800",
            collapsed ? "justify-center" : "justify-between"
          )}
        >
          <Link
            href="/"
            onClick={closeMobileMenu}
            className="flex items-center gap-3 overflow-hidden"
          >
            <BrandLogo size="md" />
            {!collapsed ? (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-extrabold tracking-wide text-slate-900 dark:text-white">
                    MK ERP
                  </p>
                  <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                    BENTO
                  </span>
                </div>
                <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {t.brandSubtitle}
                </p>
              </div>
            ) : null}
          </Link>

          {isMobile ? (
            <button
              type="button"
              onClick={closeMobileMenu}
              aria-label="إغلاق القائمة الجانبية"
              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>

        {/* Active Tenant Badge + Client Logo */}
        {!collapsed && activeTenant ? (
          <div className="mx-3 mt-3 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="flex items-center gap-2.5">
              {tenantLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={tenantLogoUrl}
                  alt={activeTenant.name}
                  className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {t.activeCompany}
                  </p>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Live
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs font-bold text-slate-900 dark:text-white">
                  {activeTenant.name}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {/* Smart Sidebar Search & Sector Finder */}
        {!collapsed ? (
          <div className="mx-3 mt-2.5 space-y-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder={
                  locale === "ar"
                    ? "ابحث عن خدمة، قسم، أو قطاع..."
                    : "Search service, dept, or sector..."
                }
                aria-label="بحث في خدمات وأقسام النظام"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/90 py-1.5 ps-8 pe-7 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
              />
              {sidebarQuery ? (
                <button
                  type="button"
                  onClick={() => setSidebarQuery("")}
                  aria-label="مسح البحث"
                  className="absolute end-1.5 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            {/* Quick Sector Filter Chips + Expand/Collapse */}
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex flex-1 items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                {SIDEBAR_SECTOR_PILLS.map((pill) => {
                  const active = selectedSector === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setSelectedSector(pill.id)}
                      className={cn(
                        "shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-semibold transition-colors",
                        active
                          ? "bg-brand-700 text-white shadow-xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      )}
                    >
                      {locale === "ar" ? pill.ar : pill.en}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleToggleAllGroups}
                title={areAllExpanded ? "طي جميع الأقسام" : "توسيع جميع الأقسام"}
                className="shrink-0 rounded-lg border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {areAllExpanded ? (
                  <Minimize2 className="h-3 w-3" />
                ) : (
                  <Maximize2 className="h-3 w-3" />
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto mt-2.5">
            <button
              type="button"
              onClick={() => {
                toggleSidebarCollapsed();
                window.setTimeout(() => searchInputRef.current?.focus(), 180);
              }}
              title="بحث عن خدمة أو قطاع"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Navigation */}
        <nav
          aria-label="أقسام النظام"
          className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3"
        >
          {/* Granular Search Matches across Services, Departments & Sectors */}
          {!collapsed && isFiltering ? (
            <div className="space-y-1.5 rounded-xl border border-brand-200/80 bg-brand-50/40 p-2 dark:border-brand-900/40 dark:bg-brand-950/20">
              <div className="flex items-center justify-between px-1.5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold text-brand-700 dark:text-brand-300">
                  <FolderKanban className="h-3 w-3" />
                  <span>
                    {locale === "ar"
                      ? `الخدمات والقطاعات المطابقة (${matchedServices.length})`
                      : `Matching Services (${matchedServices.length})`}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarQuery("");
                    setSelectedSector("all");
                  }}
                  className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400"
                >
                  {locale === "ar" ? "إعادة ضبط" : "Reset"}
                </button>
              </div>
              {matchedServices.length === 0 ? (
                <p className="px-2 py-3 text-center text-[11px] text-slate-500">
                  {locale === "ar"
                    ? "لا توجد خدمات مطابقة في هذا القطاع."
                    : "No matching services in this sector."}
                </p>
              ) : (
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {matchedServices.slice(0, 20).map((svc) => {
                    const isActive = isItemActivePath(pathname, svc.href);
                    return (
                      <li key={svc.id}>
                        <Link
                          href={svc.href}
                          onClick={closeMobileMenu}
                          className={cn(
                            "flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors",
                            isActive
                              ? "bg-white font-bold text-brand-700 shadow-xs ring-1 ring-brand-200 dark:bg-slate-800 dark:text-brand-300"
                              : "hover:bg-white/90 dark:hover:bg-slate-800/70"
                          )}
                        >
                          <ErpAppIcon app={svc.appIcon} size="xs" tile={false} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[11px] font-bold text-slate-800 dark:text-slate-100">
                              {locale === "ar" ? svc.titleAr : svc.titleEn}
                            </p>
                            <p className="truncate text-[9.5px] text-slate-500 dark:text-slate-400">
                              {svc.sectorAr} • {svc.departmentAr}
                            </p>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}

          {/* Pinned Favorites */}
          {!collapsed && !isFiltering && visiblePinnedPaths.length > 0 ? (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-2 dark:border-amber-900/40 dark:bg-amber-950/20">
              <p className="mb-1.5 flex items-center gap-1.5 px-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                <span>{t.favorites}</span>
              </p>
              <ul className="space-y-0.5">
                {visiblePinnedPaths.map((href) => (
                  <li key={href} className="group flex items-center">
                    <Link
                      href={href}
                      onClick={closeMobileMenu}
                      className={cn(
                        "flex-1 truncate rounded-lg px-2 py-1.5 text-xs transition-colors",
                        pathname === href
                          ? "bg-white font-bold text-brand-700 shadow-xs ring-1 ring-brand-200 dark:bg-slate-800 dark:text-brand-300"
                          : "text-slate-700 hover:bg-white/80 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                      )}
                    >
                      {getRouteLabel(href, locale)}
                    </Link>
                    <button
                      type="button"
                      onClick={() => togglePinPath(href)}
                      aria-label="إزالة من المفضلة"
                      className="rounded p-1 text-amber-500 opacity-0 transition-opacity hover:bg-amber-100 group-hover:opacity-100 dark:hover:bg-slate-800"
                    >
                      <Pin className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Expandable Module Groups */}
          {TENANT_NAV_SECTIONS.map((section) => {
            if (section.moduleKey && !isModuleEnabled(section.moduleKey)) {
              return null;
            }
            const visibleItems = section.items.filter((item) => {
              if (item.moduleKey && !isModuleEnabled(item.moduleKey)) {
                return false;
              }
              if (item.requiredPermission && isAuthenticated && !hasPermission(item.requiredPermission)) {
                return false;
              }
              if (isFiltering && normalizedQuery) {
                const sectionText = normalizeSearchText(
                  `${section.title} ${section.titleEn ?? ""} ${item.label} ${item.labelEn ?? ""} ${item.href}`
                );
                if (!sectionText.includes(normalizedQuery)) return false;
              }
              if (
                selectedSector !== "all" &&
                SECTION_TO_SECTOR[section.id] !== selectedSector &&
                !(item.href === "/about" && selectedSector === "mshub")
              ) {
                return false;
              }
              return true;
            });

            if (visibleItems.length === 0) return null;

            const isGroupOpen = collapsed || isFiltering || openGroups[section.id] === true;

            return (
              <div key={section.id}>
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(section.id)}
                    className="mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-bold tracking-wide text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-700 dark:hover:bg-slate-800/50 dark:hover:text-slate-200"
                  >
                    <span className="truncate">
                      {locale === "ar"
                        ? section.title
                        : (section.titleEn ?? section.title)}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {visibleItems.length}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 transition-transform duration-150",
                          !isGroupOpen && "-rotate-90"
                        )}
                      />
                    </span>
                  </button>
                ) : (
                  <div className="mx-auto my-2 h-px w-7 bg-slate-200 dark:bg-slate-800" />
                )}

                {isGroupOpen ? (
                  <ul className="space-y-1">
                    {visibleItems.map((item) => {
                      const appIconKey = resolveItemAppIcon(item, section.id);
                      const itemLabel =
                        locale === "ar"
                          ? item.label
                          : (item.labelEn ?? item.label);
                      const isActive = isItemActivePath(pathname, item.href);
                      const pinned = isPinned(item.href);

                      return (
                        <li
                          key={item.id}
                          className="group relative flex items-center"
                        >
                          <Link
                            href={item.href}
                            onClick={closeMobileMenu}
                            title={collapsed ? itemLabel : undefined}
                            className={cn(
                              "relative flex flex-1 items-center gap-2.5 rounded-xl px-2 py-1.5 text-xs font-medium transition-all",
                              collapsed ? "justify-center px-2 py-2" : "justify-between",
                              isActive
                                ? "bg-gradient-to-l from-brand-600/12 to-emerald-500/8 font-bold text-brand-700 ring-1 ring-brand-500/25 shadow-xs dark:from-brand-500/20 dark:to-emerald-500/10 dark:text-brand-200 dark:ring-brand-400/30"
                                : "text-slate-600 hover:bg-slate-100/75 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white"
                            )}
                          >
                            {isActive && !collapsed ? (
                              <span
                                aria-hidden="true"
                                className="absolute start-0 top-1.5 bottom-1.5 w-1 rounded-full bg-brand-600 dark:bg-brand-400"
                              />
                            ) : null}
                            <span className="flex min-w-0 items-center gap-2.5">
                              <ErpAppIcon
                                app={appIconKey}
                                size="xs"
                                tile
                                className={cn(
                                  isActive && "ring-brand-300 dark:ring-brand-500/50"
                                )}
                              />
                              {!collapsed ? (
                                <span className="truncate">{itemLabel}</span>
                              ) : null}
                            </span>
                          </Link>

                          {!collapsed ? (
                            <button
                              type="button"
                              onClick={() => togglePinPath(item.href)}
                              title={pinned ? "إزالة التثبيت" : "تثبيت في المفضلة"}
                              className={cn(
                                "rounded-md p-1 transition-opacity hover:bg-slate-100 dark:hover:bg-slate-800",
                                pinned
                                  ? "text-amber-500 opacity-90"
                                  : "text-slate-400 opacity-0 group-hover:opacity-100"
                              )}
                            >
                              <Pin className="h-3 w-3" />
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            );
          })}

          {/* Recently Visited */}
          {!collapsed && !isFiltering && visibleRecentPaths.length > 1 ? (
            <div className="border-t border-slate-200/80 pt-3 dark:border-slate-800">
              <p className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[10px] font-semibold text-slate-400">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>{t.recent}</span>
              </p>
              <ul className="space-y-0.5">
                {visibleRecentPaths.slice(0, 4).map((href) => (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={closeMobileMenu}
                      className="block truncate rounded-lg px-2.5 py-1 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      {getRouteLabel(href, locale)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </nav>

        {/* Footer Controls + MS.HUB Digital Identity */}
        <div className="shrink-0 space-y-2 border-t border-slate-200/80 p-3 dark:border-slate-800">
          {!collapsed ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#185ADB]/20 bg-gradient-to-l from-[#F7FAFF] to-[#FFF6F3] px-2.5 py-2 dark:border-slate-800 dark:from-slate-800/80 dark:to-slate-900">
              <Link
                href="/about"
                onClick={closeMobileMenu}
                className="flex min-w-0 items-center gap-2 hover:opacity-85"
              >
                <MsHubLogo size="xs" showWordmark={false} />
                <div className="min-w-0">
                  <p className="truncate text-[10.5px] font-extrabold text-[#163A9E] dark:text-white">
                    MS.HUB Digital
                  </p>
                  <p className="truncate text-[9.5px] text-slate-500 dark:text-slate-400">
                    من نحن • mshubdigital.com
                  </p>
                </div>
              </Link>
              <a
                href="https://mshubdigital.com"
                target="_blank"
                rel="noopener noreferrer"
                title="موقع MS.HUB Digital"
                className="shrink-0 rounded-lg p-1 text-[#F06A4E] hover:bg-white dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          ) : (
            <Link
              href="/about"
              onClick={closeMobileMenu}
              title="من نحن — MS.HUB Digital"
              className="flex items-center justify-center rounded-xl border border-[#185ADB]/20 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <MsHubLogo size="xs" showWordmark={false} />
            </Link>
          )}

          {isPlatformAdmin ? (
            <Link
              href="/platform"
              onClick={closeMobileMenu}
              title={collapsed ? t.platformAdmin : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200",
                collapsed && "justify-center px-2"
              )}
            >
              <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed ? <span>{t.platformAdmin}</span> : null}
            </Link>
          ) : null}

          {!isMobile ? (
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label={t.collapseSidebar}
              className={cn(
                "flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300",
                collapsed ? "justify-center px-2" : "justify-between"
              )}
            >
              {!collapsed ? (
                <span className="flex items-center gap-2">
                  <span>{t.collapseSidebar}</span>
                  <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[9px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                    {SECTOR_CATEGORIES.length - 1} قطاعات
                  </span>
                </span>
              ) : null}
              {collapsed ? (
                locale === "ar" ? (
                  <ChevronLeft className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )
              ) : locale === "ar" ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={cn(
          "no-print hidden shrink-0 py-3 ps-3 transition-[width] duration-200 lg:block",
          isSidebarCollapsed ? "w-[92px]" : "w-[296px]"
        )}
      >
        <div className="sticky top-3 h-[calc(100vh-24px)] overflow-hidden rounded-[26px] border border-white/95 bg-white/88 backdrop-blur-2xl ring-1 ring-slate-200/80 shadow-island dark:border-slate-800 dark:bg-slate-900/88 dark:ring-slate-800">
          {renderSidebarContent(false)}
        </div>
      </aside>

      {isMobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="القائمة الجانبية"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={closeMobileMenu}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-[296px] max-w-[85vw] bg-white shadow-2xl dark:bg-slate-900">
            {renderSidebarContent(true)}
          </div>
        </div>
      ) : null}
    </>
  );
}
