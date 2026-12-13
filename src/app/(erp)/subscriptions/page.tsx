import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { SubscriptionsWorkbench } from "@/components/wave7/SubscriptionsWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getSubscriptionsWorkbenchData } from "@/lib/wave7/queries";

export const metadata: Metadata = {
  title: "الاشتراكات والعقود الدورية | MK ERP",
};

export default async function SubscriptionsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الاشتراكات والعقود الدورية
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "subscriptions")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة الاشتراكات معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "subscriptions.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getSubscriptionsWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="subscriptions" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              الاشتراكات والعقود الدورية — {tenant.name}
            </h1>
            <Badge variant="brand">MRR / ARR + Recurring Invoicing</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            إدارة الباقات الشهرية والسنوية، العقود المستحقة، وتوليد فواتير المبيعات الدورية بضغطة زر.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جداول وحدة الاشتراكات لم تُثبّت بعد في قاعدة البيانات. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE7_ENTERPRISE_SUITE.sql</code>{" "}
          في Supabase SQL Editor لتفعيل الوحدة بالكامل.
        </Card>
      ) : (
        <SubscriptionsWorkbench
          plans={data.plans}
          subscriptions={data.subscriptions}
          customers={data.customers}
          branches={data.branches}
          accounts={data.accounts}
          serviceItems={data.serviceItems}
          currencyCode={tenant.currency_code}
          activeBranchId={session.activeBranchId}
          canManage={hasTenantPermission(session, "subscriptions.manage")}
          canBill={
            hasTenantPermission(session, "subscriptions.bill") &&
            hasTenantPermission(session, "sales.create")
          }
        />
      )}
    </div>
  );
}
