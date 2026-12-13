import { Building2, GitBranch, KeyRound, Users } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

export interface FoundationStatCard {
  id: "branches" | "members" | "roles" | "plan";
  title: string;
  value: string;
  subtitle: string;
  accent: "brand" | "emerald" | "amber" | "slate";
}

const ACCENT_STYLES: Record<FoundationStatCard["accent"], string> = {
  brand:
    "bg-gradient-to-br from-brand-600 to-indigo-600 text-white shadow-sm shadow-brand-600/20",
  emerald:
    "bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-sm shadow-emerald-500/20",
  amber:
    "bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/20",
  slate:
    "bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/20",
};

function getIcon(id: FoundationStatCard["id"]) {
  switch (id) {
    case "branches":
      return GitBranch;
    case "members":
      return Users;
    case "roles":
      return KeyRound;
    default:
      return Building2;
  }
}

export function KpiGrid({ stats }: { stats: FoundationStatCard[] }) {
  return (
    <section
      aria-label="ملخص تأسيس الشركة"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {stats.map((item) => {
        const Icon = getIcon(item.id);
        return (
          <Card
            key={item.id}
            className="p-5 transition-all hover:-translate-y-0.5 hover:shadow-card-hover"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {item.title}
                </p>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
                  {item.value}
                </p>
              </div>
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                  ACCENT_STYLES[item.accent]
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {item.subtitle}
            </p>
          </Card>
        );
      })}
    </section>
  );
}
