"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Pin,
  Star,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ErpAppIcon, type ErpAppKey } from "@/components/ui/ErpAppIcon";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useSidebar } from "@/hooks/useSidebar";
import { useTenant } from "@/hooks/useTenant";
import { getRouteLabel, SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { TENANT_NAV_SECTIONS } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { NavItem } from "@/types";

const ITEM_APP_ICON_MAP: Record<string, ErpAppKey> = {
  dashboard: "settings",
  "ai-center": "ai",
  "analytics-studio": "analytics",
  "analytics-bi": "analytics",
  "smart-alerts": "alerts",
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
        setOpenGroups((prev) => (prev[section.id] ? prev : { ...prev, [section.id]: true }));
      }
    }
  }, [pathname]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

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

        {/* Active Tenant Badge */}
        {!collapsed && activeTenant ? (
          <div className="mx-3 mt-3 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {t.activeCompany}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>
            <p className="mt-1 truncate text-xs font-bold text-slate-900 dark:text-white">
              {activeTenant.name}
            </p>
          </div>
        ) : null}

        {/* Navigation */}
        <nav
          aria-label="أقسام النظام"
          className="flex-1 space-y-2.5 overflow-y-auto px-3 py-4"
        >
          {/* Pinned Favorites */}
          {!collapsed && pinnedPaths.length > 0 ? (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-2 dark:border-amber-900/40 dark:bg-amber-950/20">
              <p className="mb-1.5 flex items-center gap-1.5 px-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                <span>{t.favorites}</span>
              </p>
              <ul className="space-y-0.5">
                {pinnedPaths.map((href) => (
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
              if (!item.requiredPermission || !isAuthenticated) return true;
              return hasPermission(item.requiredPermission);
            });
            if (visibleItems.length === 0) return null;

            const isGroupOpen = collapsed || openGroups[section.id] === true;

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
                      {!isGroupOpen ? (
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          {visibleItems.length}
                        </span>
                      ) : null}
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
          {!collapsed && recentPaths.length > 1 ? (
            <div className="border-t border-slate-200/80 pt-3 dark:border-slate-800">
              <p className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[10px] font-semibold text-slate-400">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>{t.recent}</span>
              </p>
              <ul className="space-y-0.5">
                {recentPaths.slice(0, 4).map((href) => (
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

        {/* Footer Controls */}
        <div className="shrink-0 space-y-2 border-t border-slate-200/80 p-3 dark:border-slate-800">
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
              {!collapsed ? <span>{t.collapseSidebar}</span> : null}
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
          isSidebarCollapsed ? "w-[92px]" : "w-[288px]"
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
          <div className="relative z-10 h-full w-[288px] max-w-[85vw] bg-white shadow-2xl dark:bg-slate-900">
            {renderSidebarContent(true)}
          </div>
        </div>
      ) : null}
    </>
  );
}
