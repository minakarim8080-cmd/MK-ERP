"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Calculator,
  CalendarRange,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Crown,
  FileSearch,
  FileSpreadsheet,
  FolderTree,
  GitBranch,
  Handshake,
  HelpCircle,
  KeyRound,
  Landmark,
  LayoutDashboard,
  MonitorSmartphone,
  PieChart,
  Pin,
  Receipt,
  ReceiptText,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Truck,
  UserCog,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useSidebar } from "@/hooks/useSidebar";
import { useTenant } from "@/hooks/useTenant";
import { getRouteLabel, SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { TENANT_NAV_SECTIONS } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { NavIconName } from "@/types";

const ICON_MAP: Record<NavIconName, LucideIcon> = {
  LayoutDashboard,
  Calculator,
  BookOpen,
  ShoppingCart,
  ShoppingBag,
  Truck,
  Warehouse,
  Boxes,
  Users,
  Wallet,
  Landmark,
  PieChart,
  ShieldCheck,
  ChartNoAxesCombined,
  BarChart3,
  FileSearch,
  Building2,
  GitBranch,
  UserRound,
  UserCog,
  KeyRound,
  Settings,
  Crown,
  CreditCard,
  Activity,
  FolderTree,
  FileSpreadsheet,
  Scale,
  CalendarRange,
  ReceiptText,
  ScaleIcon: Scale,
  MonitorSmartphone,
  Receipt,
  Briefcase,
  Handshake,
  Sparkles,
  SlidersHorizontal,
  HelpCircle,
};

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
      initial[section.id] = section.defaultOpen !== false;
    }
    return initial;
  });

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderSidebarContent = (isMobile: boolean) => {
    const collapsed = !isMobile && isSidebarCollapsed;

    return (
      <div className="flex h-full flex-col bg-sidebar text-slate-200">
        {/* Brand */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-sidebar-border px-4",
            collapsed ? "justify-center" : "justify-between"
          )}
        >
          <Link
            href="/"
            onClick={closeMobileMenu}
            className="flex items-center gap-3 overflow-hidden"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold tracking-tight text-white shadow-sm">
              MK
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-wide text-white">
                  MK ERP
                </p>
                <p className="truncate text-[11px] text-slate-400">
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
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-sidebar-hover hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>

        {/* Active Tenant Badge */}
        {!collapsed && activeTenant ? (
          <div className="mx-3 mt-3 rounded-lg border border-slate-800 bg-slate-800/60 px-3 py-2">
            <p className="text-[10px] font-medium text-slate-400">
              {t.activeCompany}
            </p>
            <p className="mt-0.5 truncate text-xs font-semibold text-white">
              {activeTenant.name}
            </p>
          </div>
        ) : null}

        {/* Navigation */}
        <nav
          aria-label="أقسام النظام"
          className="flex-1 space-y-4 overflow-y-auto px-3 py-4"
        >
          {/* Pinned Favorites */}
          {!collapsed && pinnedPaths.length > 0 ? (
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300/90">
                <Star className="h-3 w-3" aria-hidden="true" />
                <span>{t.favorites}</span>
              </p>
              <ul className="space-y-0.5">
                {pinnedPaths.map((href) => (
                  <li key={href} className="group flex items-center">
                    <Link
                      href={href}
                      onClick={closeMobileMenu}
                      className={cn(
                        "flex-1 truncate rounded-md px-2.5 py-1.5 text-xs transition-colors",
                        pathname === href
                          ? "bg-brand-700/80 font-semibold text-white"
                          : "text-slate-300 hover:bg-sidebar-hover hover:text-white"
                      )}
                    >
                      {getRouteLabel(href, locale)}
                    </Link>
                    <button
                      type="button"
                      onClick={() => togglePinPath(href)}
                      aria-label="إزالة من المفضلة"
                      className="rounded p-1 text-amber-400 opacity-0 transition-opacity hover:bg-slate-800 group-hover:opacity-100"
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

            const isGroupOpen = collapsed || openGroups[section.id] !== false;

            return (
              <div key={section.id}>
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(section.id)}
                    className="mb-1.5 flex w-full items-center justify-between rounded px-2.5 py-1 text-[11px] font-semibold text-slate-400 transition-colors hover:text-slate-200"
                  >
                    <span>
                      {locale === "ar"
                        ? section.title
                        : (section.titleEn ?? section.title)}
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        !isGroupOpen && "-rotate-90"
                      )}
                    />
                  </button>
                ) : (
                  <div className="mx-auto mb-2 h-px w-6 bg-slate-800" />
                )}

                {isGroupOpen ? (
                  <ul className="space-y-0.5">
                    {visibleItems.map((item) => {
                      const Icon = ICON_MAP[item.icon];
                      const itemLabel =
                        locale === "ar"
                          ? item.label
                          : (item.labelEn ?? item.label);
                      const isActive =
                        item.href === "/"
                          ? pathname === "/"
                          : pathname === item.href ||
                            (item.href !== "/accounting" &&
                              item.href !== "/treasury" &&
                              item.href !== "/parties" &&
                              item.href !== "/inventory" &&
                              item.href !== "/sales" &&
                              item.href !== "/purchases" &&
                              pathname.startsWith(`${item.href}/`));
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
                              "flex flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-medium transition-all",
                              collapsed ? "justify-center px-2" : "justify-between",
                              isActive
                                ? "bg-brand-700/90 text-white shadow-sm"
                                : "text-slate-300 hover:bg-sidebar-hover hover:text-white"
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Icon
                                className={cn(
                                  "h-[17px] w-[17px] shrink-0",
                                  isActive
                                    ? "text-brand-100"
                                    : "text-slate-400 group-hover:text-slate-200"
                                )}
                                aria-hidden="true"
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
                                "rounded p-1 transition-opacity hover:bg-slate-800",
                                pinned
                                  ? "text-amber-400 opacity-80"
                                  : "text-slate-500 opacity-0 group-hover:opacity-100"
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
            <div className="border-t border-slate-800/80 pt-3">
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
                      className="block truncate rounded-md px-2.5 py-1 text-[11px] text-slate-400 hover:bg-sidebar-hover hover:text-slate-200"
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
        <div className="shrink-0 space-y-2 border-t border-sidebar-border p-3">
          {isPlatformAdmin ? (
            <Link
              href="/platform"
              onClick={closeMobileMenu}
              title={collapsed ? t.platformAdmin : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border border-indigo-500/30 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25 hover:text-white",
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
                "flex w-full items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-sidebar-hover hover:text-white",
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
          "no-print hidden shrink-0 border-e border-sidebar-border transition-[width] duration-200 lg:block",
          isSidebarCollapsed ? "w-[76px]" : "w-[276px]"
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {isMobileMenuOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="القائمة الجانبية"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
            onClick={closeMobileMenu}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-[280px] max-w-[85vw] shadow-2xl">
            {renderSidebarContent(true)}
          </div>
        </div>
      ) : null}
    </>
  );
}
