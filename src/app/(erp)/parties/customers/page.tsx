import type { Metadata } from "next";
import { CustomersManager } from "@/components/parties/CustomersManager";
import { PartiesSubNav } from "@/components/parties/PartiesSubNav";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getCustomersWithBalances,
  getPriceLists,
} from "@/lib/parties/queries";

export const metadata: Metadata = {
  title: "العملاء وقوائم الأسعار",
};

export default async function CustomersPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">العملاء وقوائم الأسعار</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const [customers, priceLists, coa] = await Promise.all([
    getCustomersWithBalances(tenant.id),
    getPriceLists(tenant.id),
    getChartOfAccountsData(tenant.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          العملاء وقوائم الأسعار — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          ملفات العملاء، حدود الائتمان، شروط السداد، وقوائم الأسعار مع كشوف
          حسابات فورية.
        </p>
      </div>

      <PartiesSubNav />

      <CustomersManager
        customers={customers}
        priceLists={priceLists}
        branches={session.branches}
        glAccounts={coa.accounts}
        currencyCode={tenant.currency_code}
        canManage={hasTenantPermission(session, "customers.manage")}
      />
    </div>
  );
}
