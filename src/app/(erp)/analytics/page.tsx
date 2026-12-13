import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { BiAnalyticsWorkbench } from "@/components/wave9/BiAnalyticsWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getBiAnalyticsWorkbenchData } from "@/lib/wave9/queries";

export const metadata: Metadata = {
  title: "استوديو لوحات BI والتقارير المتكاملة | MK ERP",
};

export default async function AnalyticsStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          استوديو لوحات BI والتقارير المتكاملة
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "analytics")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة لوحات BI والتقارير المتكاملة معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (
    !hasTenantPermission(session, "analytics.read") &&
    !hasTenantPermission(session, "accounting.reports.read")
  ) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const now = new Date();
  const fromDate = sp.from || `${now.getUTCFullYear()}-01-01`;
  const toDate = sp.to || now.toISOString().slice(0, 10);
  const tenant = session.activeTenant;

  const data = await getBiAnalyticsWorkbenchData(
    tenant.id,
    fromDate,
    toDate,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="analytics" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              استوديو لوحات BI والتقارير المتكاملة — {tenant.name}
            </h1>
            <Badge variant="brand">Custom Dashboards + Multi-Domain SQL BI</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تصميم لوحات قياس مخصصة، تحليل كبار العملاء والأصناف وهامش الربح، المتأخرات، المخزون، وكفاءة المناديب الميدانيين.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جداول استوديو BI لم تُثبّت بعد في قاعدة البيانات. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE9_BI_ALERTS_FIELD_OPS.sql</code>{" "}
          في Supabase SQL Editor لتفعيل الوحدة بالكامل.
        </Card>
      ) : (
        <BiAnalyticsWorkbench
          currencyCode={tenant.currency_code}
          fromDate={fromDate}
          toDate={toDate}
          dashboards={data.dashboards}
          widgets={data.widgets}
          dataset={data.dataset}
          kpis={data.kpis}
          branchesComparison={data.branchesComparison}
          cashPosition={data.cashPosition}
          inventoryValuation={data.inventoryValuation}
          canManage={hasTenantPermission(session, "analytics.manage")}
        />
      )}
    </div>
  );
}
