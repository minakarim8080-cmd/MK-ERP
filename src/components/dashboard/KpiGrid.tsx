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
  brand: "bg-brand-50 text-brand-700 border-brand-100",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-100",
  amber: "bg-amber-50 text-amber-700 border-amber-100",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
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
          <Card key={item.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">
                  {item.title}
                </p>
                <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {item.value}
                </p>
              </div>
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                  ACCENT_STYLES[item.accent]
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              {item.subtitle}
            </p>
          </Card>
        );
      })}
    </section>
  );
}
