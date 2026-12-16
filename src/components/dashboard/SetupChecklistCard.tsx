"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CheckCircle2, Circle, Sparkles } from "lucide-react";
import { provisionCurrentTenantAction } from "@/app/actions/tenant-admin";
import { Card } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";

export interface TenantSetupStatus {
  hasCoa: boolean;
  hasOpenFiscalPeriod: boolean;
  hasWarehouse: boolean;
  hasTaxRates: boolean;
  hasPartyOrItem: boolean;
}

interface SetupChecklistCardProps {
  setupStatus: TenantSetupStatus;
  canManageSetup: boolean;
}

export function SetupChecklistCard({
  setupStatus,
  canManageSetup,
}: SetupChecklistCardProps) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const items = [
    {
      key: "coa",
      done: setupStatus.hasCoa,
      label: "شجرة الحسابات (COA)",
      href: "/accounting/accounts",
    },
    {
      key: "fiscal",
      done: setupStatus.hasOpenFiscalPeriod,
      label: "سنة وفترة مالية مفتوحة",
      href: "/accounting/fiscal-years",
    },
    {
      key: "warehouse",
      done: setupStatus.hasWarehouse,
      label: "مستودع نشط للمخزون",
      href: "/inventory/warehouses",
    },
    {
      key: "tax",
      done: setupStatus.hasTaxRates,
      label: "معدلات ضريبة القيمة المضافة",
      href: "/settings/company",
    },
    {
      key: "master",
      done: setupStatus.hasPartyOrItem,
      label: "أول صنف أو عميل/مورد",
      href: "/inventory/items",
    },
  ];

  const completedCount = items.filter((i) => i.done).length;
  if (completedCount === items.length) {
    return null;
  }

  const needsAutoProvision =
    !setupStatus.hasCoa ||
    !setupStatus.hasOpenFiscalPeriod ||
    !setupStatus.hasWarehouse ||
    !setupStatus.hasTaxRates;

  const handleProvision = () => {
    startTransition(async () => {
      const res = await provisionCurrentTenantAction();
      pushToast({
        title: res.status === "success" ? "تمت التهيئة" : "تعذّرت التهيئة",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        router.refresh();
      }
    });
  };

  return (
    <Card className="border-brand-200/80 bg-gradient-to-l from-brand-50/70 to-white dark:border-brand-900/60 dark:from-brand-950/30 dark:to-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            قائمة جاهزية الشركة للتشغيل ({completedCount} / {items.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            استكمل الإعدادات الأساسية لتبدأ في إنشاء الفواتير والقيود دون عوائق.
          </p>
        </div>

        {needsAutoProvision && canManageSetup ? (
          <button
            type="button"
            disabled={isPending}
            onClick={handleProvision}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-700 px-4 text-xs font-semibold text-white shadow-sm hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {isPending ? "جاري التهيئة..." : "تهيئة البيانات الأساسية تلقائيًا"}
            </span>
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {items.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition ${
              item.done
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300"
                : "border-slate-200 bg-white text-slate-700 hover:border-brand-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            {item.done ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-slate-400" />
            )}
            <span className="truncate">{item.label}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}
