import type { Metadata } from "next";
import Link from "next/link";
import { CompanyProfileForm } from "@/components/tenant-admin/CompanyProfileForm";
import { TaxAndCompliancePanel } from "@/components/tenant-admin/TaxAndCompliancePanel";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getTaxRates } from "@/lib/commercial/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "إعدادات الشركة",
};

export default async function CompanySettingsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          ملف الشركة وإعداداتها
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canEdit = hasTenantPermission(ctxOrSession(session), "tenant.settings.manage");
  const canManageTaxes = hasTenantPermission(session, "taxes.manage");

  const supabase = await createSupabaseServerClient();
  const [taxRates, coaData, branchesRes, membersRes, integrationsRes, etaRes] =
    await Promise.all([
      getTaxRates(tenant.id),
      getChartOfAccountsData(tenant.id),
      supabase
        .from("branches")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenant.id)
        .eq("is_active", true),
      supabase
        .from("memberships")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenant.id)
        .in("status", ["active", "invited"]),
      supabase
        .from("tenant_integrations")
        .select("category, is_enabled")
        .eq("tenant_id", tenant.id),
      supabase
        .from("eta_configurations")
        .select("is_enabled, last_connection_status")
        .eq("tenant_id", tenant.id),
    ]);

  const integrationList = (integrationsRes.data ?? []) as Array<{
    category: string;
    is_enabled: boolean;
  }>;
  const isEtaActive =
    (etaRes.data ?? []).some(
      (c) => c.is_enabled && c.last_connection_status === "connected"
    ) ||
    integrationList.some(
      (i) => i.category === "eta_live_signer" && i.is_enabled
    );
  const isPaymentGatewayActive = integrationList.some(
    (i) => i.category === "payment_gateway" && i.is_enabled
  );

  const postableAccounts = coaData.accounts.filter(
    (a) => a.is_postable && a.is_active
  );
  const usedBranches = branchesRes.count ?? session.branches.length;
  const usedUsers = membersRes.count ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            ملف الشركة وإعداداتها
          </h1>
          <Badge variant="brand">Tenant Administration</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة البيانات الأساسية لشركة {tenant.name} والضرائب وجاهزية الفاتورة
          الإلكترونية — تظل حدود الاشتراك والباقة محمية ومقصورة على إدارة منصة
          MK ERP.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader
            title="البيانات الأساسية للشركة"
            subtitle={`المعرّف الفريد (Slug): ${tenant.slug}`}
          />
          <CompanyProfileForm tenant={tenant} canEdit={canEdit} />
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader
            title="الاشتراك والاستهلاك (SaaS Plan)"
            subtitle="حدود الباقة محمية على مستوى قاعدة البيانات"
          />
          <dl className="divide-y divide-slate-100 p-5 text-sm dark:divide-slate-800">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-xs text-slate-500">الباقة الحالية</dt>
              <dd className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {tenant.plan?.name_ar ?? "قياسية"}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-xs text-slate-500">حالة الاشتراك</dt>
              <dd>
                <Badge
                  variant={
                    tenant.subscription_status === "active"
                      ? "emerald"
                      : tenant.subscription_status === "trial"
                        ? "amber"
                        : "rose"
                  }
                >
                  {tenant.subscription_status}
                </Badge>
              </dd>
            </div>
            {tenant.trial_ends_at ? (
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-xs text-slate-500">نهاية الفترة التجريبية</dt>
                <dd className="font-mono text-xs text-slate-700 dark:text-slate-300">
                  {new Date(tenant.trial_ends_at).toLocaleDateString("ar-EG")}
                </dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-xs text-slate-500">استهلاك الفروع</dt>
              <dd className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {usedBranches} / {tenant.max_branches}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-xs text-slate-500">استهلاك المستخدمين</dt>
              <dd className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                {usedUsers} / {tenant.max_users}
              </dd>
            </div>
            <div className="pt-3">
              <Link
                href="/settings/billing"
                className="flex w-full items-center justify-center rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                إدارة الباقة والفوترة والترقية
              </Link>
            </div>
          </dl>
        </Card>
      </div>

      <TaxAndCompliancePanel
        settings={tenant.settings ?? {}}
        taxRates={taxRates}
        postableAccounts={postableAccounts}
        canManageSettings={canEdit}
        canManageTaxes={canManageTaxes}
        isEtaActive={isEtaActive}
        isPaymentGatewayActive={isPaymentGatewayActive}
      />
    </div>
  );
}

function ctxOrSession<T>(v: T): T {
  return v;
}
