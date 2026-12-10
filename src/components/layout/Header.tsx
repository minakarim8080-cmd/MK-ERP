"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  Crown,
  FileSpreadsheet,
  FolderTree,
  GitBranch,
  Globe,
  LogIn,
  LogOut,
  Menu,
  MonitorSmartphone,
  Moon,
  PieChart,
  Plus,
  Receipt,
  ReceiptText,
  Search,
  ShoppingBag,
  ShoppingCart,
  Sun,
  UserCircle2,
  Warehouse,
} from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useBranch } from "@/hooks/useBranch";
import { useSidebar } from "@/hooks/useSidebar";
import { useTenant } from "@/hooks/useTenant";
import { SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { cn } from "@/lib/utils";

type OpenMenu = "tenant" | "branch" | "quickCreate" | "notifications" | "user" | null;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "MK";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

interface HeaderProps {
  onOpenSearch: () => void;
}

export function Header({ onOpenSearch }: HeaderProps) {
  const { locale, theme, toggleLocale, toggleTheme } = useUiPreferences();
  const t = SHELL_STRINGS[locale];
  const {
    isConfigured,
    isAuthenticated,
    user,
    isPlatformAdmin,
    memberships,
    activeMembership,
    activeTenant,
    isSwitchingContext,
    switchError,
    switchTenant,
  } = useTenant();
  const {
    branches,
    activeBranchId,
    activeBranch,
    canViewAllBranches,
    switchBranch,
  } = useBranch();
  const { openMobileMenu } = useSidebar();

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpenMenu(null);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const quickCreateLinks = [
    {
      href: "/pos",
      labelAr: "كاشير نقطة البيع (POS)",
      labelEn: "POS Cashier",
      icon: MonitorSmartphone,
    },
    {
      href: "/sales/new",
      labelAr: "فاتورة مبيعات جديدة",
      labelEn: "New Sales Invoice",
      icon: ShoppingCart,
    },
    {
      href: "/purchases/new",
      labelAr: "فاتورة مشتريات جديدة",
      labelEn: "New Purchase Invoice",
      icon: ShoppingBag,
    },
    {
      href: "/expenses",
      labelAr: "سند مصروف جديد",
      labelEn: "New Expense Voucher",
      icon: Receipt,
    },
    {
      href: "/treasury/vouchers/new",
      labelAr: "سند قبض / صرف / تحويل",
      labelEn: "New Treasury Voucher",
      icon: ReceiptText,
    },
    {
      href: "/accounting/journals/new",
      labelAr: "قيد يومية جديد",
      labelEn: "New Journal Entry",
      icon: FileSpreadsheet,
    },
    {
      href: "/inventory/transfers",
      labelAr: "تحويل مخزني بين الفروع",
      labelEn: "Stock Transfer",
      icon: Warehouse,
    },
    {
      href: "/accounting/accounts",
      labelAr: "حساب جديد (شجرة الحسابات)",
      labelEn: "New GL Account",
      icon: FolderTree,
    },
    {
      href: "/cost-centers",
      labelAr: "مركز تكلفة جديد",
      labelEn: "New Cost Center",
      icon: PieChart,
    },
    {
      href: "/settings/branches",
      labelAr: "فرع جديد",
      labelEn: "New Branch",
      icon: GitBranch,
    },
  ];

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
      <div
        ref={containerRef}
        className="flex h-16 items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6"
      >
        {/* Start side: Mobile Trigger + Tenant Switcher + Branch Switcher */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={openMobileMenu}
            aria-label="فتح القائمة الجانبية"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          {activeTenant ? (
            <div className="relative">
              <button
                type="button"
                disabled={isSwitchingContext}
                onClick={() => toggleMenu("tenant")}
                aria-expanded={openMenu === "tenant"}
                aria-haspopup="listbox"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-start transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-slate-800"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-600/10 text-brand-700 dark:text-brand-300">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="hidden min-w-0 sm:block">
                  <p className="max-w-[140px] truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {activeTenant.name}
                  </p>
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {activeMembership?.roleNameAr ?? "عضو نشط"}
                  </p>
                </div>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform",
                    openMenu === "tenant" && "rotate-180"
                  )}
                />
              </button>

              {openMenu === "tenant" ? (
                <div
                  role="listbox"
                  aria-label="تبديل الشركة"
                  className="absolute start-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {locale === "ar" ? "الشركات المصرح لك بها" : "Authorized Companies"}
                    </p>
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {memberships.map((item) => {
                      const isSelected = item.tenantId === activeTenant.id;
                      return (
                        <button
                          key={item.membershipId}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setOpenMenu(null);
                            if (!isSelected) switchTenant(item.tenantId);
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start transition-colors",
                            isSelected
                              ? "bg-brand-50 text-brand-900 dark:bg-brand-900/30 dark:text-brand-100"
                              : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold">
                              {item.tenant.name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {item.roleNameAr} • {item.tenant.slug}
                            </p>
                          </div>
                          {isSelected ? (
                            <Check className="h-4 w-4 shrink-0 text-brand-700 dark:text-brand-300" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-800">
                    <Link
                      href="/onboarding"
                      onClick={() => setOpenMenu(null)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900/30"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>
                        {locale === "ar"
                          ? "تأسيس شركة جديدة (Onboarding)"
                          : "Create New Company"}
                      </span>
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <span className="text-xs font-medium text-slate-500">
              {isConfigured ? "MK ERP" : "MK ERP — Setup"}
            </span>
          )}

          {activeTenant && branches.length > 0 ? (
            <div className="relative">
              <button
                type="button"
                disabled={isSwitchingContext}
                onClick={() => toggleMenu("branch")}
                aria-expanded={openMenu === "branch"}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-start hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <GitBranch className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                <span className="max-w-[110px] truncate text-xs font-medium text-slate-800 dark:text-slate-200 sm:max-w-[140px]">
                  {activeBranchId === "all"
                    ? t.allBranches
                    : activeBranch?.name_ar || activeBranch?.name}
                </span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform",
                    openMenu === "branch" && "rotate-180"
                  )}
                />
              </button>

              {openMenu === "branch" ? (
                <div className="absolute start-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {canViewAllBranches ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        switchBranch("all");
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs font-medium",
                        activeBranchId === "all"
                          ? "bg-brand-50 text-brand-900 dark:bg-brand-900/30 dark:text-brand-100"
                          : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                      )}
                    >
                      <span>
                        {t.allBranches} ({branches.length})
                      </span>
                      {activeBranchId === "all" ? (
                        <Check className="h-4 w-4 text-brand-700" />
                      ) : null}
                    </button>
                  ) : null}
                  {branches.map((branch) => {
                    const isSelected = activeBranchId === branch.id;
                    return (
                      <button
                        key={branch.id}
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          switchBranch(branch.id);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-xs",
                          isSelected
                            ? "bg-brand-50 font-semibold text-brand-900 dark:bg-brand-900/30 dark:text-brand-100"
                            : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                        )}
                      >
                        <span className="truncate">
                          {branch.name_ar || branch.name}
                        </span>
                        {isSelected ? (
                          <Check className="h-4 w-4 text-brand-700" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* End side: Search + Quick Create + Lang + Theme + Notifications + Platform + User */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Global Search Trigger */}
          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 md:inline-flex"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{t.searchPlaceholder}</span>
            <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 shadow-sm dark:bg-slate-900">
              {t.searchHint}
            </kbd>
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            aria-label={t.searchPlaceholder}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 md:hidden"
          >
            <Search className="h-4 w-4" />
          </button>

          {/* Quick Create */}
          {activeTenant ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("quickCreate")}
                aria-label={t.quickCreate}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-brand-800 sm:px-3"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden xl:inline">{t.quickCreate}</span>
              </button>

              {openMenu === "quickCreate" ? (
                <div className="absolute end-0 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {quickCreateLinks.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setOpenMenu(null)}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Icon className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                        <span>{locale === "ar" ? item.labelAr : item.labelEn}</span>
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Language Switcher (RTL <-> LTR) */}
          <button
            type="button"
            onClick={toggleLocale}
            title={t.switchLang}
            aria-label={t.switchLang}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Globe className="h-3.5 w-3.5" />
            <span className="font-mono text-[11px]">
              {locale === "ar" ? "EN" : "AR"}
            </span>
          </button>

          {/* Theme Toggle (Light <-> Dark) */}
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "light" ? t.darkMode : t.lightMode}
            aria-label={theme === "light" ? t.darkMode : t.lightMode}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300"
          >
            {theme === "light" ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Sun className="h-4 w-4" />
            )}
          </button>

          {/* Notifications Center */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu("notifications")}
              aria-label={t.notifications}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Bell className="h-4 w-4" />
            </button>

            {openMenu === "notifications" ? (
              <div className="absolute end-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <p className="border-b border-slate-100 pb-2 text-xs font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
                  {t.notifications}
                </p>
                <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t.noNotifications}
                </p>
                <Link
                  href="/audit-log"
                  onClick={() => setOpenMenu(null)}
                  className="block rounded-lg bg-slate-50 py-1.5 text-center text-xs font-medium text-brand-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-brand-300"
                >
                  {locale === "ar" ? "عرض سجل التدقيق" : "View Audit Trail"}
                </Link>
              </div>
            ) : null}
          </div>

          {isPlatformAdmin ? (
            <Link
              href="/platform"
              title={t.platformAdmin}
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200 xl:inline-flex"
            >
              <Crown className="h-3.5 w-3.5" />
              <span>{locale === "ar" ? "المنصة" : "Platform"}</span>
            </Link>
          ) : null}

          {/* User Menu */}
          {isAuthenticated && user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleMenu("user")}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white dark:bg-brand-600">
                  {getInitials(user.full_name)}
                </div>
                <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
              </button>

              {openMenu === "user" ? (
                <div className="absolute end-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <UserCircle2 className="h-4 w-4 text-slate-400" />
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {user.full_name}
                      </p>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {user.email}
                    </p>
                  </div>
                  <form action={signOutAction} className="mt-1">
                    <button
                      type="submit"
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>{t.signOut}</span>
                    </button>
                  </form>
                </div>
              ) : null}
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-3 text-xs font-semibold text-white hover:bg-brand-800"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{t.signIn}</span>
            </Link>
          )}
        </div>
      </div>

      {switchError ? (
        <div
          role="alert"
          className="border-t border-rose-200 bg-rose-50 px-6 py-2 text-xs font-medium text-rose-700"
        >
          {switchError}
        </div>
      ) : null}
    </header>
  );
}
