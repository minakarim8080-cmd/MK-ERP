"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  Building2,
  CreditCard,
  Crown,
  ExternalLink,
  LogOut,
  Stamp,
  type LucideIcon,
} from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { MsHubLogo } from "@/components/ui/MsHubLogo";
import { PLATFORM_NAV_SECTIONS } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import type { NavIconName, PlatformAdminRole } from "@/types";

const PLATFORM_ICON_MAP: Partial<Record<NavIconName, LucideIcon>> = {
  Crown,
  Building2,
  CreditCard,
  Stamp,
  Activity,
};

interface PlatformShellProps {
  adminName: string;
  adminRole: PlatformAdminRole;
  children: ReactNode;
}

export function PlatformShell({
  adminName,
  adminRole,
  children,
}: PlatformShellProps) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Dedicated Platform Governance Sidebar (distinct from Customer Tenant Sidebar) */}
      <aside className="no-print hidden w-[272px] shrink-0 border-l border-indigo-950 bg-slate-950 text-slate-200 lg:block">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-16 items-center gap-3 border-b border-slate-800 px-5">
            <BrandLogo size="md" variant="indigo" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">
                MK ERP Platform
              </p>
              <p className="truncate text-[11px] text-indigo-300">
                إدارة المنصة — {adminRole === "super_admin" ? "مدير عام المنصة" : adminRole === "billing_admin" ? "مسؤول الفوترة" : "مسؤول دعم المنصة"}
              </p>
            </div>
          </div>

          <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5">
            {PLATFORM_NAV_SECTIONS.map((section) => (
              <div key={section.id}>
                <p className="mb-2 px-3 text-[11px] font-semibold text-slate-400">
                  {section.title}
                </p>
                <ul className="space-y-1">
                  {section.items.map((item) => {
                    const Icon = PLATFORM_ICON_MAP[item.icon] ?? Crown;
                    const isActive =
                      item.href === "/platform"
                        ? pathname === "/platform"
                        : pathname.startsWith(item.href);
                    return (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                            isActive
                              ? "bg-indigo-600 text-white"
                              : "text-slate-300 hover:bg-slate-800 hover:text-white"
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="space-y-2 border-t border-slate-800 p-3">
            {/* MS.HUB Digital Designer Identity */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2">
              <Link href="/about" className="flex min-w-0 items-center gap-2 hover:opacity-85">
                <MsHubLogo size="xs" theme="dark" showWordmark={false} />
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold text-white">
                    MS.HUB Digital
                  </p>
                  <p className="truncate font-mono text-[9.5px] text-amber-300">
                    mshubdigital.com
                  </p>
                </div>
              </Link>
              <a
                href="https://mshubdigital.com"
                target="_blank"
                rel="noopener noreferrer"
                title="موقع MS.HUB Digital"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <Link
              href="/"
              className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              <span>العودة إلى مساحة الشركات</span>
            </Link>

            <form action={signOutAction}>
              <button
                type="submit"
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-right text-xs font-medium text-rose-300 transition-colors hover:bg-rose-950/60"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>تسجيل الخروج</span>
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
              <Crown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>MK ERP — إدارة المنصة</span>
            </span>
            <Link
              href="/about"
              className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-[#163A9E] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-brand-300 dark:hover:bg-slate-700 md:inline-flex"
            >
              <MsHubLogo size="xs" />
            </Link>
            <Link
              href="/"
              className="text-xs font-medium text-slate-500 underline dark:text-slate-400 lg:hidden"
            >
              مساحة الشركات
            </Link>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{adminName}</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium dark:bg-slate-800 dark:text-slate-200">
              {adminRole === "super_admin" ? "مدير عام المنصة" : adminRole === "billing_admin" ? "مسؤول الفوترة" : "مسؤول دعم المنصة"}
            </span>
          </div>
        </header>

        {/* Mobile Platform Navigation */}
        <nav className="no-print flex gap-2 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900 lg:hidden">
          {PLATFORM_NAV_SECTIONS[0]?.items.map((item) => {
            const isActive =
              item.href === "/platform"
                ? pathname === "/platform"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium",
                  isActive
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
