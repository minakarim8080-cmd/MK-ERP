"use client";

import Link from "next/link";
import { ArrowUpLeft } from "lucide-react";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { useTenant } from "@/hooks/useTenant";
import { ERP_MEGA_MENU_CATEGORIES } from "@/lib/app-catalog";
import { cn } from "@/lib/utils";

interface AppsMegaMenuProps {
  onNavigate?: () => void;
  showMiniIcons?: boolean;
  className?: string;
}

export function AppsMegaMenu({
  onNavigate,
  showMiniIcons = false,
  className,
}: AppsMegaMenuProps) {
  const { locale } = useUiPreferences();
  const { isAuthenticated, isModuleEnabled, hasPermission } = useTenant();

  const visibleCategories = ERP_MEGA_MENU_CATEGORIES.map((cat) => {
    const items = cat.items.filter((item) => {
      if (item.moduleKey && !isModuleEnabled(item.moduleKey)) return false;
      if (item.requiredPermission && isAuthenticated && !hasPermission(item.requiredPermission)) {
        return false;
      }
      return true;
    });
    return { ...cat, items };
  }).filter((cat) => cat.items.length > 0);

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-x-9 gap-y-8 sm:grid-cols-2 lg:grid-cols-4",
        className
      )}
    >
      {visibleCategories.map((cat) => (
        <div key={cat.id} className="min-w-0">
          <div className={cn("border-b pb-2.5", cat.borderClass)}>
            <h3 className={cn("text-[15px] font-extrabold tracking-tight", cat.titleColorClass)}>
              {locale === "ar" ? cat.titleAr : cat.titleEn}
            </h3>
          </div>
          <ul className="mt-3 space-y-1.5">
            {cat.items.map((item) => (
              <li key={`${cat.id}-${item.href}-${item.labelAr}`}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  className="group flex items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-[13.5px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {showMiniIcons ? (
                      <ErpAppIcon app={item.app} size="xs" tile={false} />
                    ) : null}
                    <span className="truncate">
                      {locale === "ar" ? item.labelAr : item.labelEn}
                    </span>
                  </span>
                  <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-slate-300 opacity-0 transition-opacity group-hover:text-slate-500 group-hover:opacity-100" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
