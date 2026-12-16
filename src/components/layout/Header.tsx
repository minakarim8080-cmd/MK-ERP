"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Bell,
  Building2,
  Check,
  CheckCheck,
  ChevronDown,
  Crown,
  FilePlus,
  FileSpreadsheet,
  FolderKanban,
  FolderTree,
  GitBranch,
  Globe,
  Handshake,
  Headphones,
  HelpCircle,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  MonitorSmartphone,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  PieChart,
  Plug,
  Plus,
  Receipt,
  ReceiptText,
  Search,
  ShoppingBag,
  Sparkles,
  Sun,
  UserCircle2,
  X,
} from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import {
  getNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/app/actions/enterprise";
import { runSmartAlertsScanAction } from "@/app/actions/wave9";
import { AppsMegaMenu } from "@/components/layout/AppsMegaMenu";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useBranch } from "@/hooks/useBranch";
import { useSidebar } from "@/hooks/useSidebar";
import { useTenant } from "@/hooks/useTenant";
import { SHELL_STRINGS } from "@/lib/i18n/dictionary";
import { cn } from "@/lib/utils";
import type { NotificationRecord } from "@/types";

type OpenMenu =
  | "megaMenu"
  | "tenant"
  | "branch"
  | "quickCreate"
  | "notifications"
  | "user"
  | null;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "MK";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

interface HeaderProps {
  onOpenSearch: () => void;
  onOpenAppSwitcher: () => void;
}

export function Header({ onOpenSearch, onOpenAppSwitcher }: HeaderProps) {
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
    unreadNotificationsCount,
    subscriptionWarning,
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
  const { isSidebarCollapsed, toggleSidebarCollapsed, openMobileMenu } = useSidebar();

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(unreadNotificationsCount);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setUnreadCount(unreadNotificationsCount);
  }, [unreadNotificationsCount]);

  // '?' keyboard shortcut opens Help & Shortcuts dialog (when not typing in an input)
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (!inField && e.key === "?") {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
      }
      if (e.key === "Escape") {
        setHelpOpen(false);
        setOpenMenu(null);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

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

  const loadNotifications = async () => {
    if (!activeTenant) return;
    setLoadingNotifications(true);
    try {
      const rows = await getNotificationsAction();
      setNotifications(rows);
      setUnreadCount(rows.filter((n) => !n.is_read).length);
    } finally {
      setLoadingNotifications(false);
    }
  };

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((prev) => {
      const next = prev === menu ? null : menu;
      if (next === "notifications") {
        void loadNotifications();
      }
      return next;
    });
  };

  const quickCreateLinks = [
    {
      href: "/ai",
      labelAr: "المساعد التنفيذي (AI)",
      labelEn: "AI Executive Assistant",
      icon: Sparkles,
      tone: "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300",
    },
    {
      href: "/crm",
      labelAr: "عميل محتمل / فرصة CRM",
      labelEn: "New CRM Lead / Deal",
      icon: Handshake,
      tone: "bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300",
    },
    {
      href: "/pos",
      labelAr: "كاشير نقطة البيع (POS)",
      labelEn: "POS Cashier",
      icon: MonitorSmartphone,
      tone: "bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300",
    },
    {
      href: "/sales/new",
      labelAr: "فاتورة مبيعات جديدة",
      labelEn: "New Sales Invoice",
      icon: FilePlus,
      tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    {
      href: "/purchases/new",
      labelAr: "فاتورة مشتريات جديدة",
      labelEn: "New Purchase Invoice",
      icon: ShoppingBag,
      tone: "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300",
    },
    {
      href: "/treasury/vouchers/new",
      labelAr: "سند قبض / صرف / تحويل",
      labelEn: "New Treasury Voucher",
      icon: ReceiptText,
      tone: "bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-300",
    },
    {
      href: "/accounting/journals/new",
      labelAr: "قيد يومية جديد",
      labelEn: "New Journal Entry",
      icon: FileSpreadsheet,
      tone: "bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300",
    },
    {
      href: "/expenses",
      labelAr: "سند مصروف تشغيلي",
      labelEn: "New Expense Voucher",
      icon: Receipt,
      tone: "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300",
    },
    {
      href: "/projects",
      labelAr: "مشروع / ساعات عمل",
      labelEn: "Project / Timesheet",
      icon: FolderKanban,
      tone: "bg-fuchsia-50 text-fuchsia-600 dark:bg-fuchsia-950/60 dark:text-fuchsia-300",
    },
    {
      href: "/support",
      labelAr: "تذكرة دعم فني (SLA)",
      labelEn: "Support Ticket (SLA)",
      icon: Headphones,
      tone: "bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300",
    },
    {
      href: "/inventory/transfers",
      labelAr: "تحويل مخزني بين الفروع",
      labelEn: "Stock Transfer",
      icon: ArrowLeftRight,
      tone: "bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-300",
    },
    {
      href: "/settings/integrations",
      labelAr: "بوابات الدفع والربط",
      labelEn: "Payment & API Integrations",
      icon: Plug,
      tone: "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300",
    },
    {
      href: "/accounting/accounts",
      labelAr: "دليل الحسابات (COA)",
      labelEn: "Chart of Accounts",
      icon: FolderTree,
      tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    },
    {
      href: "/cost-centers",
      labelAr: "مركز تكلفة جديد",
      labelEn: "New Cost Center",
      icon: PieChart,
      tone: "bg-lime-50 text-lime-700 dark:bg-lime-950/60 dark:text-lime-300",
    },
  ];

  return (
    <header className="no-print sticky top-3 z-30 mx-4 mt-3 rounded-2xl border border-white/95 bg-white/85 backdrop-blur-2xl ring-1 ring-slate-200/80 shadow-island dark:border-slate-800 dark:bg-slate-900/85 dark:ring-slate-800 sm:mx-6 lg:mx-7">
      <div
        ref={containerRef}
        className="flex min-h-[60px] items-center justify-between gap-2 px-3.5 sm:gap-3 sm:px-5"
      >
        {/* Start side: MK Bento Workspace Switcher + Sidebar Toggle + Mega-Menu + Tenant & Branch Switchers */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={openMobileMenu}
            aria-label="فتح القائمة الجانبية"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* MK Bento Workspace Switcher */}
          <button
            type="button"
            onClick={onOpenAppSwitcher}
            title={locale === "ar" ? "شاشة التطبيقات (Alt+A)" : "App Switcher (Alt+A)"}
            aria-label={locale === "ar" ? "فتح شاشة التطبيقات" : "Open App Switcher"}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white shadow-xs transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <svg viewBox="0 0 18 18" className="h-4 w-4" aria-hidden="true">
              <rect x="1" y="1" width="9" height="6" rx="2" fill="#2563EB" />
              <rect x="12" y="1" width="5" height="6" rx="2" fill="#10B981" />
              <rect x="1" y="9" width="5" height="8" rx="2" fill="#6366F1" />
              <rect x="8" y="9" width="9" height="8" rx="2" fill="#0EA5E9" />
            </svg>
          </button>

          {/* Desktop Sidebar Collapse / Expand Toggle */}
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            title={
              isSidebarCollapsed
                ? locale === "ar"
                  ? "توسيع القائمة الجانبية"
                  : "Expand Sidebar"
                : locale === "ar"
                  ? "طي القائمة الجانبية"
                  : "Collapse Sidebar"
            }
            aria-label={t.collapseSidebar}
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 lg:inline-flex"
          >
            {isSidebarCollapsed ? (
              <PanelRightOpen className="h-4 w-4" />
            ) : (
              <PanelRightClose className="h-4 w-4" />
            )}
          </button>

          {/* Mega-Menu Categorized Apps Directory */}
          <div className="relative hidden md:block">
            <button
              type="button"
              onClick={() => toggleMenu("megaMenu")}
              aria-expanded={openMenu === "megaMenu"}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors",
                openMenu === "megaMenu"
                  ? "border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-950/50 dark:text-brand-300"
                  : "border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              )}
            >
              <span>{locale === "ar" ? "القطاعات والتطبيقات" : "Apps Directory"}</span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform",
                  openMenu === "megaMenu" && "rotate-180"
                )}
              />
            </button>

            {openMenu === "megaMenu" ? (
              <div className="absolute start-0 mt-2.5 w-[860px] max-w-[92vw] rounded-2xl border border-white/95 bg-white/95 p-7 backdrop-blur-2xl ring-1 ring-slate-200/80 shadow-elevated dark:border-slate-700 dark:bg-slate-900/95">
                <AppsMegaMenu
                  onNavigate={() => setOpenMenu(null)}
                  showMiniIcons
                />
              </div>
            ) : null}
          </div>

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
                <span className="max-w-[72px] truncate text-xs font-medium text-slate-800 dark:text-slate-200 sm:max-w-[140px]">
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
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {/* Global Search Trigger */}
          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden min-w-[210px] items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-slate-100/70 px-3 py-1.5 text-xs text-slate-500 transition-all hover:border-brand-300 hover:bg-white hover:text-slate-800 hover:shadow-xs dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-400 md:inline-flex"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              <span>{t.searchPlaceholder}</span>
            </span>
            <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              {t.searchHint}
            </kbd>
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            aria-label={t.searchPlaceholder}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 md:hidden"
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
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-l from-brand-700 via-brand-600 to-indigo-600 px-2.5 text-xs font-semibold text-white shadow-sm shadow-brand-600/25 transition-all hover:brightness-105 sm:px-3"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden xl:inline">{t.quickCreate}</span>
              </button>

              {openMenu === "quickCreate" ? (
                <div className="absolute end-0 mt-2 grid w-[420px] max-w-[92vw] grid-cols-1 gap-1 rounded-2xl border border-slate-200/90 bg-white p-2 shadow-elevated dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2">
                  {quickCreateLinks.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setOpenMenu(null)}
                        className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/80"
                      >
                        <span
                          className={cn(
                            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                            item.tone
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="truncate">
                          {locale === "ar" ? item.labelAr : item.labelEn}
                        </span>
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
            className="hidden h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:inline-flex"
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
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="absolute -top-1 -end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </button>

            {openMenu === "notifications" ? (
              <div className="absolute end-0 mt-2 w-80 max-w-[92vw] rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {t.notifications}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await runSmartAlertsScanAction();
                        await loadNotifications();
                      }}
                      className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      {locale === "ar" ? "فحص ذكي" : "Smart Scan"}
                    </button>
                    {unreadCount > 0 ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await markAllNotificationsReadAction();
                          setNotifications((prev) =>
                            prev.map((n) => ({ ...n, is_read: true }))
                          );
                          setUnreadCount(0);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline dark:text-brand-300"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>{locale === "ar" ? "الكل مقروء" : "Read all"}</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                  {loadingNotifications ? (
                    <div className="flex items-center justify-center py-6 text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                  ) : notifications.length === 0 ? (
                    <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      {t.noNotifications}
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={cn(
                          "py-2.5 transition-colors",
                          !n.is_read && "bg-brand-50/40 dark:bg-brand-950/20"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2 px-1">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {locale === "ar" ? n.title_ar : n.title_en}
                            </p>
                            {(locale === "ar" ? n.body_ar : n.body_en) ? (
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                {locale === "ar" ? n.body_ar : n.body_en}
                              </p>
                            ) : null}
                            {n.action_href ? (
                              <Link
                                href={n.action_href}
                                onClick={async () => {
                                  if (!n.is_read) {
                                    await markNotificationReadAction(n.id);
                                  }
                                  setOpenMenu(null);
                                }}
                                className="mt-1 inline-block text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300"
                              >
                                {locale === "ar" ? "فتح السجل" : "Open record"}
                              </Link>
                            ) : null}
                          </div>
                          {!n.is_read ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await markNotificationReadAction(n.id);
                                setNotifications((prev) =>
                                  prev.map((row) =>
                                    row.id === n.id
                                      ? { ...row, is_read: true }
                                      : row
                                  )
                                );
                                setUnreadCount((c) => Math.max(0, c - 1));
                              }}
                              title={locale === "ar" ? "تمييز كمقروء" : "Mark read"}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-700 dark:hover:bg-slate-800"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <Link
                  href="/alerts"
                  onClick={() => setOpenMenu(null)}
                  className="mt-2 block rounded-lg bg-brand-700 py-1.5 text-center text-xs font-bold text-white hover:bg-brand-800"
                >
                  {locale === "ar"
                    ? "فتح مركز التنبيهات والتذكيرات الذكية ←"
                    : "Open Smart Alerts & Reminders"}
                </Link>
              </div>
            ) : null}
          </div>

          {/* Help & Keyboard Shortcuts */}
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            title={locale === "ar" ? "مركز المساعدة والاختصارات (?)" : "Help & Shortcuts (?)"}
            aria-label={locale === "ar" ? "مركز المساعدة" : "Help Center"}
            className="hidden h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:inline-flex"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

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

      {subscriptionWarning ? (
        <div
          role="status"
          className="border-t border-amber-200 bg-amber-50 px-6 py-2 text-xs font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200"
        >
          {subscriptionWarning}
        </div>
      ) : null}

      {switchError ? (
        <div
          role="alert"
          className="border-t border-rose-200 bg-rose-50 px-6 py-2 text-xs font-medium text-rose-700"
        >
          {switchError}
        </div>
      ) : null}

      {helpOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="مركز المساعدة واختصارات لوحة المفاتيح"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setHelpOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-5 w-5 text-brand-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {locale === "ar"
                    ? "مركز المساعدة واختصارات MK ERP"
                    : "MK ERP Help & Keyboard Shortcuts"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <span className="text-slate-700 dark:text-slate-200">
                  {locale === "ar"
                    ? "فتح البحث الشامل ولوحة الأوامر"
                    : "Open Global Command Search"}
                </span>
                <kbd className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900">
                  Ctrl / ⌘ + K
                </kbd>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <span className="text-slate-700 dark:text-slate-200">
                  {locale === "ar"
                    ? "فتح أو إغلاق نافذة الاختصارات"
                    : "Toggle Help & Shortcuts"}
                </span>
                <kbd className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900">
                  ?
                </kbd>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                <span className="text-slate-700 dark:text-slate-200">
                  {locale === "ar" ? "تبديل وضع اللغة (AR/EN)" : "Switch Language"}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  RTL ↔ LTR
                </span>
              </div>
              <div className="rounded-xl border border-brand-200 bg-brand-50/70 p-3 text-brand-900 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-200">
                <p className="font-semibold">
                  {locale === "ar"
                    ? "تحتاج مساعدة فورية في البيانات؟"
                    : "Need instant answers from live data?"}
                </p>
                <p className="mt-1 text-[11px] opacity-90">
                  {locale === "ar"
                    ? "استخدم مركز الذكاء الاصطناعي للاستعلام عن المبيعات، النقدية، الذمم المتأخرة، وربحية الفروع."
                    : "Use the AI Intelligence Center to query live sales, cash, overdue receivables, and branch profitability."}
                </p>
                <Link
                  href="/ai"
                  onClick={() => setHelpOpen(false)}
                  className="mt-2 inline-flex items-center gap-1.5 font-semibold underline"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {locale === "ar" ? "الانتقال إلى مركز الذكاء الاصطناعي" : "Open AI Center"}
                  </span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
