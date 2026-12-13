"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  Banknote,
  BarChart3,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarRange,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Coins,
  CreditCard,
  Crown,
  Factory,
  FileCheck,
  FilePlus,
  FileSearch,
  FileSpreadsheet,
  FolderKanban,
  FolderTree,
  GitBranch,
  Handshake,
  Headphones,
  HelpCircle,
  KeyRound,
  Landmark,
  LayoutDashboard,
  MonitorSmartphone,
  Package,
  PieChart,
  Pin,
  Plug,
  Receipt,
  ReceiptText,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Star,
  Truck,
  UserCheck,
  UserCog,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  Webhook,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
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
  ArrowLeftRight,
  Banknote,
  CalendarCheck,
  ClipboardCheck,
  Coins,
  Factory,
  FileCheck,
  FilePlus,
  FolderKanban,
  Headphones,
  Package,
  Plug,
  Stamp,
  UserCheck,
  Webhook,
  Zap,
};

const SECTION_ICON_STYLES: Record<string, string> = {
  overview: "bg-teal-500/15 text-teal-300 ring-1 ring-teal-400/20",
  crm: "bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/20",
  accounting: "bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/20",
  treasury: "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/20",
  parties: "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-400/20",
  commercial: "bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/20",
  inventory: "bg-orange-500/15 text-orange-300 ring-1 ring-orange-400/20",
  "expenses-hr": "bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/20",
  "reports-center": "bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/20",
  services: "bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-fuchsia-400/20",
  "tenant-admin": "bg-slate-400/15 text-slate-300 ring-1 ring-slate-400/20",
  operations: "bg-lime-500/15 text-lime-300 ring-1 ring-lime-400/20",
};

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

  // Automatically expand whichever section owns the currently active route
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
      <div className="flex h-full flex-col bg-gradient-to-b from-[#090f1d] via-[#0b1324] to-[#080d1a] text-slate-200">
        {/* Brand */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-slate-800/80 px-4",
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
                <p className="truncate text-sm font-extrabold tracking-wide text-white">
                  MK ERP
                </p>
                <p className="truncate text-[10px] text-slate-400">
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
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>

        {/* Active Tenant Badge */}
        {!collapsed && activeTenant ? (
          <div className="mx-3 mt-3 rounded-xl border border-slate-800/90 bg-slate-900/70 px-3 py-2.5 shadow-inner">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-medium text-slate-400">
                {t.activeCompany}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live
              </span>
            </div>
            <p className="mt-1 truncate text-xs font-bold text-white">
              {activeTenant.name}
            </p>
          </div>
        ) : null}

        {/* Navigation */}
        <nav
          aria-label="أقسام النظام"
          className="flex-1 space-y-3 overflow-y-auto px-3 py-4"
        >
          {/* Pinned Favorites */}
          {!collapsed && pinnedPaths.length > 0 ? (
            <div className="rounded-xl border border-amber-500/15 bg-amber-500/[0.04] p-2">
              <p className="mb-1.5 flex items-center gap-1.5 px-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                <Star className="h-3 w-3 fill-amber-300/60" aria-hidden="true" />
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
                          ? "bg-brand-600/25 font-semibold text-teal-200"
                          : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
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

            const isGroupOpen = collapsed || openGroups[section.id] === true;
            const iconBoxTone =
              SECTION_ICON_STYLES[section.id] ??
              "bg-slate-700/40 text-slate-300 ring-1 ring-white/10";

            return (
              <div key={section.id}>
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(section.id)}
                    className="mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-bold tracking-wide text-slate-400 transition-colors hover:bg-slate-800/40 hover:text-slate-200"
                  >
                    <span className="truncate">
                      {locale === "ar"
                        ? section.title
                        : (section.titleEn ?? section.title)}
                    </span>
                    <span className="flex items-center gap-1.5">
                      {!isGroupOpen ? (
                        <span className="rounded-full bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-400">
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
                  <div className="mx-auto my-2 h-px w-7 bg-slate-800" />
                )}

                {isGroupOpen ? (
                  <ul className="space-y-1">
                    {visibleItems.map((item) => {
                      const Icon = ICON_MAP[item.icon];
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
                                ? "bg-gradient-to-l from-brand-600/25 via-brand-700/20 to-indigo-600/15 font-semibold text-white ring-1 ring-brand-500/35 shadow-sm"
                                : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
                            )}
                          >
                            {isActive && !collapsed ? (
                              <span
                                aria-hidden="true"
                                className="absolute start-0 top-1.5 bottom-1.5 w-1 rounded-full bg-brand-400"
                              />
                            ) : null}
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={cn(
                                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-105",
                                  isActive
                                    ? "bg-gradient-to-br from-brand-500 to-indigo-600 text-white shadow-sm"
                                    : iconBoxTone
                                )}
                              >
                                <Icon className="h-[15px] w-[15px]" aria-hidden="true" />
                              </span>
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
                                "rounded-md p-1 transition-opacity hover:bg-slate-800",
                                pinned
                                  ? "text-amber-400 opacity-85"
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
                      className="block truncate rounded-lg px-2.5 py-1 text-[11px] text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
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
        <div className="shrink-0 space-y-2 border-t border-slate-800/80 p-3">
          {isPlatformAdmin ? (
            <Link
              href="/platform"
              onClick={closeMobileMenu}
              title={collapsed ? t.platformAdmin : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border border-indigo-500/35 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition-colors hover:bg-indigo-500/25 hover:text-white",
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
                "flex w-full items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white",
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
          "no-print hidden shrink-0 border-e border-slate-800 transition-[width] duration-200 lg:block",
          isSidebarCollapsed ? "w-[78px]" : "w-[284px]"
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
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={closeMobileMenu}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-[288px] max-w-[85vw] shadow-2xl">
            {renderSidebarContent(true)}
          </div>
        </div>
      ) : null}
    </>
  );
}
