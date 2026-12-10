import type { Metadata } from "next";
import { PartiesSubNav } from "@/components/parties/PartiesSubNav";
import { SuppliersManager } from "@/components/parties/SuppliersManager";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getSuppliersWithBalances } from "@/lib/parties/queries";

export const metadata: Metadata = {
  title: "الموردون والمصانع",
};

export default async function SuppliersPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">الموردون والمصانع</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const [suppliers, coa] = await Promise.all([
    getSuppliersWithBalances(tenant.id),
    getChartOfAccountsData(tenant.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الموردون والمصانع — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة الموردين وشروط السداد والبيانات الضريبية وكشوف الحسابات
          والمستحقات.
        </p>
      </div>

      <PartiesSubNav />

      <SuppliersManager
        suppliers={suppliers}
        glAccounts={coa.accounts}
        currencyCode={tenant.currency_code}
        canManage={hasTenantPermission(session, "suppliers.manage")}
      />
    </div>
  );
}
