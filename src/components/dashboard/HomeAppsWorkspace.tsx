"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LayoutGrid, ListTree, Search, SlidersHorizontal } from "lucide-react";
import { AppsMegaMenu } from "@/components/layout/AppsMegaMenu";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { ERP_APP_GRID_ITEMS } from "@/lib/app-catalog";
import { cn } from "@/lib/utils";

interface HomeAppsWorkspaceProps {
  tenantName: string;
  currencyCode: string;
  branchLabel: string;
}

export function HomeAppsWorkspace({
  tenantName,
  currencyCode,
  branchLabel,
}: HomeAppsWorkspaceProps) {
  const { locale } = useUiPreferences();
  const { isAuthenticated, isModuleEnabled, hasPermission } = useTenant();
  const [viewMode, setViewMode] = useState<"grid" | "directory">("grid");
  const [search, setSearch] = useState("");

  const visibleApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ERP_APP_GRID_ITEMS.filter((item) => {
      if (item.moduleKey && !isModuleEnabled(item.moduleKey)) return false;
      if (
        item.requiredPermission &&
        isAuthenticated &&
        !hasPermission(item.requiredPermission)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.labelAr.toLowerCase().includes(q) ||
        item.labelEn.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q)
      );
    });
  }, [search, isAuthenticated, isModuleEnabled, hasPermission]);

  return (
    <section className="rounded-3xl border border-slate-200/90 bg-gradient-to-b from-[#F4F6F9] to-white p-5 shadow-card dark:border-slate-800 dark:from-slate-900 dark:to-slate-900/90 sm:p-7">
      {/* Top Toolbar */}
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-5 dark:border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-xl">
              {tenantName}
            </h1>
            <span className="rounded-full bg-[#714B67]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#714B67] dark:bg-teal-950/60 dark:text-teal-300">
              {currencyCode}
            </span>
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {branchLabel}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {locale === "ar"
              ? "مساحة العمل الموحدة — افتح أي تطبيق مباشرة أو استعرض القطاعات الكاملة"
              : "Unified ERP App Workspace — launch any module or browse all domains"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* App Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (e.target.value.trim() && viewMode !== "grid") {
                  setViewMode("grid");
                }
              }}
              placeholder={locale === "ar" ? "تصفية التطبيقات..." : "Filter apps..."}
              className="h-9 w-44 rounded-xl border border-slate-200 bg-white ps-8 pe-3 text-xs text-slate-800 focus:border-[#714B67] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-52"
            />
          </div>

          {/* Segmented View Toggle: Floating Tiles Grid (Screenshot 2) vs Categorized Directory (Screenshot 1) */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/90 p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-all",
                viewMode === "grid"
                  ? "bg-white text-[#714B67] shadow-xs dark:bg-slate-900 dark:text-teal-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>{locale === "ar" ? "التطبيقات" : "Apps"}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("directory")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-all",
                viewMode === "directory"
                  ? "bg-white text-[#714B67] shadow-xs dark:bg-slate-900 dark:text-teal-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              )}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>{locale === "ar" ? "دليل القطاعات" : "Directory"}</span>
            </button>
          </div>

          <Link
            href="/settings/modules"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#00A09D]" />
            <span className="hidden sm:inline">
              {locale === "ar" ? "تخصيص الوحدات" : "Modules"}
            </span>
          </Link>
        </div>
      </div>

      {/* Main App Canvas */}
      {viewMode === "grid" ? (
        visibleApps.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {locale === "ar"
              ? "لا توجد تطبيقات مطابقة لبحثك."
              : "No matching applications."}
          </div>
        ) : (
          <div className="mx-auto grid max-w-5xl grid-cols-3 gap-x-4 gap-y-7 py-2 sm:grid-cols-4 md:grid-cols-6">
            {visibleApps.map((app) => (
              <Link
                key={app.id}
                href={app.href}
                className="group flex flex-col items-center text-center"
              >
                <ErpAppIcon app={app.app} size="lg" tile />
                <span className="mt-2.5 line-clamp-1 text-[12.5px] font-bold text-slate-700 transition-colors group-hover:text-slate-950 dark:text-slate-200 dark:group-hover:text-white">
                  {locale === "ar" ? app.labelAr : app.labelEn}
                </span>
              </Link>
            ))}
          </div>
        )
      ) : (
        <div className="rounded-2xl border border-slate-100 bg-white p-6 dark:border-slate-800 dark:bg-slate-950/50">
          <AppsMegaMenu showMiniIcons />
        </div>
      )}
    </section>
  );
}
