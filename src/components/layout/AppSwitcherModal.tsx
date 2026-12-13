"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpLeft, Globe, LayoutGrid, ListTree, Search, X } from "lucide-react";
import { AppsMegaMenu } from "@/components/layout/AppsMegaMenu";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { MsHubLogo } from "@/components/ui/MsHubLogo";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import {
  matchesServiceEntry,
  normalizeSearchText,
  SECTOR_CATEGORIES,
  SERVICE_DIRECTORY,
  type SectorId,
} from "@/lib/service-directory";
import { cn } from "@/lib/utils";

interface AppSwitcherModalProps {
  open: boolean;
  onClose: () => void;
}

export function AppSwitcherModal({ open, onClose }: AppSwitcherModalProps) {
  const { locale } = useUiPreferences();
  const { activeTenant, isAuthenticated, isModuleEnabled, hasPermission } = useTenant();
  const [query, setQuery] = useState("");
  const [selectedSector, setSelectedSector] = useState<SectorId>("all");
  const [viewMode, setViewMode] = useState<"grid" | "directory">("grid");

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSelectedSector("all");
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

  const filteredServices = useMemo(() => {
    const normQ = normalizeSearchText(query);
    return SERVICE_DIRECTORY.filter((entry) => {
      if (entry.moduleKey && !isModuleEnabled(entry.moduleKey)) return false;
      if (
        entry.requiredPermission &&
        isAuthenticated &&
        !hasPermission(entry.requiredPermission)
      ) {
        return false;
      }
      return matchesServiceEntry(entry, normQ, selectedSector);
    });
  }, [query, selectedSector, isAuthenticated, isModuleEnabled, hasPermission]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="مبدّل خدمات وقطاعات MK ERP"
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#EEF2F9]/95 backdrop-blur-2xl dark:bg-[#060B16]/96"
    >
      {/* Floating Glass Top Bar */}
      <div className="sticky top-0 z-10 border-b border-white/80 bg-white/85 px-4 py-3.5 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <div>
              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {activeTenant?.name ?? "MK ERP"}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {locale === "ar"
                  ? "دليل الخدمات والأقسام والقطاعات الذكي — MS.HUB Digital"
                  : "Smart Services & Sectors Directory — MS.HUB Digital"}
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
                  ? "ابحث عن أي خدمة أو قسم أو قطاع..."
                  : "Search any service, department, or sector..."
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 ps-9 pe-3 text-xs text-slate-900 focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
                    ? "bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>{locale === "ar" ? "الخدمات" : "Services"}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("directory")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                  viewMode === "directory"
                    ? "bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300"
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

        {/* Sector Filter Pills */}
        {viewMode === "grid" ? (
          <div className="mx-auto mt-3 flex max-w-6xl items-center gap-1.5 overflow-x-auto pb-0.5">
            {SECTOR_CATEGORIES.map((sec) => {
              const active = selectedSector === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSector(sec.id)}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "bg-brand-700 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                  )}
                >
                  {locale === "ar" ? sec.labelAr : sec.labelEn}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Bento Content */}
      <div className="mx-auto w-full max-w-6xl flex-1 px-5 py-7 sm:px-8">
        {viewMode === "grid" ? (
          filteredServices.length === 0 ? (
            <div className="rounded-3xl border border-white/90 bg-white/90 p-12 text-center text-sm text-slate-500 ring-1 ring-slate-200/75 dark:border-slate-800 dark:bg-slate-900">
              {locale === "ar"
                ? "لا توجد خدمات مطابقة لعبارة البحث في هذا القطاع."
                : "No matching services found in this sector."}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {filteredServices.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={onClose}
                  className="group relative flex flex-col items-center rounded-2xl border border-white/95 bg-white/85 p-4 text-center ring-1 ring-slate-200/75 shadow-card transition-all duration-200 hover:-translate-y-1 hover:bg-white hover:ring-brand-300 hover:shadow-card-hover dark:border-slate-800 dark:bg-slate-900/85 dark:ring-slate-800"
                >
                  <ArrowUpLeft className="absolute end-3 top-3 h-3.5 w-3.5 text-brand-500 opacity-0 transition-opacity group-hover:opacity-100" />
                  <ErpAppIcon app={item.appIcon} size="md" tile />
                  <span className="mt-3 line-clamp-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {locale === "ar" ? item.titleAr : item.titleEn}
                  </span>
                  <span className="mt-1 line-clamp-1 text-[10px] font-medium text-slate-400">
                    {item.departmentAr}
                  </span>
                </Link>
              ))}
            </div>
          )
        ) : (
          <div className="rounded-3xl border border-white/95 bg-white/92 p-8 ring-1 ring-slate-200/80 shadow-card dark:border-slate-800 dark:bg-slate-900">
            <AppsMegaMenu onNavigate={onClose} showMiniIcons />
          </div>
        )}
      </div>

      {/* MS.HUB Digital Footer Bar */}
      <div className="border-t border-white/80 bg-white/85 px-6 py-3 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <MsHubLogo size="xs" />
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              منصة MK ERP مطوّرة ومصممة بالكامل بواسطة MS.HUB Digital
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/about"
              onClick={onClose}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100"
            >
              من نحن
            </Link>
            <a
              href="https://mshubdigital.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-[#163A9E] px-3 py-1.5 font-mono text-xs font-bold text-white hover:bg-[#185ADB]"
              dir="ltr"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>mshubdigital.com</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
