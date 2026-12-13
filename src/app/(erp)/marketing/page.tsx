import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { MarketingWorkbench } from "@/components/wave7/MarketingWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getMarketingWorkbenchData } from "@/lib/wave7/queries";

export const metadata: Metadata = {
  title: "التسويق وأتمتة الحملات | MK ERP",
};

export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          التسويق وأتمتة الحملات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "marketing")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة التسويق معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "marketing.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getMarketingWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="marketing" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              التسويق وأتمتة الحملات — {tenant.name}
            </h1>
            <Badge variant="brand">WhatsApp + Email + SMS + ROI</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            إطلاق حملات تسويقية للعملاء والفرص البيعية وقياس التحويلات والعائد على الإنفاق.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جدول الحملات التسويقية لم يُثبّت بعد. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE7_ENTERPRISE_SUITE.sql</code>{" "}
          في Supabase SQL Editor.
        </Card>
      ) : (
        <MarketingWorkbench
          campaigns={data.campaigns}
          branches={data.branches}
          customersCount={data.customersCount}
          leadsCount={data.leadsCount}
          currencyCode={tenant.currency_code}
          activeBranchId={session.activeBranchId}
          canManage={hasTenantPermission(session, "marketing.manage")}
          initialTab={sp.tab}
        />
      )}
    </div>
  );
}
