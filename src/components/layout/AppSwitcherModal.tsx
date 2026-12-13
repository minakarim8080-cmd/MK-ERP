"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { LayoutGrid, ListTree, Search, X } from "lucide-react";
import { AppsMegaMenu } from "@/components/layout/AppsMegaMenu";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { ERP_APP_GRID_ITEMS } from "@/lib/app-catalog";
import { cn } from "@/lib/utils";

interface AppSwitcherModalProps {
  open: boolean;
  onClose: () => void;
}

export function AppSwitcherModal({ open, onClose }: AppSwitcherModalProps) {
  const { locale } = useUiPreferences();
  const { activeTenant, isAuthenticated, isModuleEnabled, hasPermission } = useTenant();
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "directory">("grid");

  useEffect(() => {
    if (!open) {
      setQuery("");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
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
  }, [query, isAuthenticated, isModuleEnabled, hasPermission]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="مبدّل تطبيقات MK ERP"
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#F4F6F9]/97 backdrop-blur-xl dark:bg-slate-950/96"
    >
      {/* Top Bar */}
      <div className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/85 px-4 py-3.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <div>
              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {activeTenant?.name ?? "MK ERP"}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {locale === "ar"
                  ? "منظومة التطبيقات المتكاملة"
                  : "Integrated ERP App Suite"}
              </p>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 max-w-md min-w-[210px]">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim() && viewMode !== "grid") {
                  setViewMode("grid");
                }
              }}
              placeholder={
                locale === "ar"
                  ? "ابحث عن أي تطبيق أو وحدة..."
                  : "Search any application..."
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 ps-9 pe-3 text-xs text-slate-900 focus:border-[#714B67] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {/* View Mode + Close */}
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                  viewMode === "grid"
                    ? "bg-white text-[#714B67] shadow-sm dark:bg-slate-900 dark:text-teal-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>{locale === "ar" ? "الأيقونات" : "Apps"}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("directory")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                  viewMode === "directory"
                    ? "bg-white text-[#714B67] shadow-sm dark:bg-slate-900 dark:text-teal-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                )}
              >
                <ListTree className="h-3.5 w-3.5" />
                <span>{locale === "ar" ? "القطاعات" : "Directory"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق شاشة التطبيقات"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:px-8">
        {viewMode === "grid" ? (
          filteredApps.length === 0 ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {locale === "ar"
                ? "لا توجد تطبيقات مطابقة لعبارة البحث."
                : "No matching applications found."}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-x-5 gap-y-8 sm:grid-cols-4 md:grid-cols-6">
              {filteredApps.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={onClose}
                  className="group flex flex-col items-center text-center"
                >
                  <ErpAppIcon app={item.app} size="lg" tile />
                  <span className="mt-3 line-clamp-1 text-[13px] font-bold text-slate-700 transition-colors group-hover:text-slate-950 dark:text-slate-200 dark:group-hover:text-white">
                    {locale === "ar" ? item.labelAr : item.labelEn}
                  </span>
                </Link>
              ))}
            </div>
          )
        ) : (
          <div className="rounded-3xl border border-slate-200/90 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <AppsMegaMenu onNavigate={onClose} showMiniIcons />
          </div>
        )}
      </div>
    </div>
  );
}
