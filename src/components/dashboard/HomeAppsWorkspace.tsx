"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpLeft, LayoutGrid, ListTree, Search, SlidersHorizontal } from "lucide-react";
import { AppsMegaMenu } from "@/components/layout/AppsMegaMenu";
import { Card } from "@/components/ui/Card";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { ERP_APP_GRID_ITEMS } from "@/lib/app-catalog";
import { cn } from "@/lib/utils";

interface HomeAppsWorkspaceProps {
  tenantName: string;
}

export function HomeAppsWorkspace({ tenantName }: HomeAppsWorkspaceProps) {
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
        item.taglineAr.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q)
      );
    });
  }, [search, isAuthenticated, isModuleEnabled, hasPermission]);

  return (
    <Card className="p-5 sm:p-6">
      {/* Toolbar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              {locale === "ar"
                ? `تطبيقات ووحدات ${tenantName}`
                : `${tenantName} Applications`}
            </h2>
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
              {visibleApps.length}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {locale === "ar"
              ? "اختر أي موديول للانتقال المباشر أو بدّل إلى دليل القطاعات الكامل"
              : "Launch any ERP module or browse by business domain"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* App Filter */}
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
              className="h-9 w-44 rounded-xl border border-slate-200 bg-slate-50/70 ps-8 pe-3 text-xs text-slate-800 focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-52"
            />
          </div>

          {/* Segmented View Toggle */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-all",
                viewMode === "grid"
                  ? "bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300"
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
                  ? "bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              )}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>{locale === "ar" ? "دليل القطاعات" : "Directory"}</span>
            </button>
          </div>

          <Link
            href="/settings/modules"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            <span className="hidden sm:inline">
              {locale === "ar" ? "تخصيص الوحدات" : "Modules"}
            </span>
          </Link>
        </div>
      </div>

      {/* Main Tactile Bento App Grid */}
      {viewMode === "grid" ? (
        visibleApps.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            {locale === "ar"
              ? "لا توجد تطبيقات مطابقة لبحثك."
              : "No matching applications."}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {visibleApps.map((app) => (
              <Link
                key={app.id}
                href={app.href}
                className="group relative flex flex-col items-center rounded-2xl border border-slate-200/80 bg-gradient-to-b from-slate-50/70 to-white p-3.5 text-center transition-all duration-200 hover:-translate-y-1 hover:border-brand-300 hover:bg-white hover:shadow-card-hover dark:border-slate-800 dark:from-slate-800/40 dark:to-slate-900 dark:hover:border-brand-500/50"
              >
                <ArrowUpLeft className="absolute end-2.5 top-2.5 h-3.5 w-3.5 text-brand-500 opacity-0 transition-opacity group-hover:opacity-100" />
                <ErpAppIcon app={app.app} size="md" tile />
                <span className="mt-2.5 line-clamp-1 text-xs font-extrabold text-slate-800 transition-colors group-hover:text-brand-700 dark:text-slate-100 dark:group-hover:text-brand-300">
                  {locale === "ar" ? app.labelAr : app.labelEn}
                </span>
                <span className="mt-0.5 line-clamp-1 text-[10px] font-medium text-slate-400">
                  {app.taglineAr}
                </span>
              </Link>
            ))}
          </div>
        )
      ) : (
        <div className="rounded-2xl border border-slate-100 bg-slate-50/40 p-5 dark:border-slate-800 dark:bg-slate-950/50">
          <AppsMegaMenu showMiniIcons />
        </div>
      )}
    </Card>
  );
}
