import type { Metadata } from "next";
import { TreasuryAccountsManager } from "@/components/treasury/TreasuryAccountsManager";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getTreasuryAccounts } from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "الخزائن والحسابات البنكية",
};

export default async function TreasuryAccountsPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">الخزائن والحسابات البنكية</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const [accounts, coa] = await Promise.all([
    getTreasuryAccounts(tenant.id),
    getChartOfAccountsData(tenant.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الخزائن والحسابات البنكية — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تعريف خزائن الفروع والحسابات البنكية وربط كل منها بحسابها المخصص في
          شجرة الحسابات.
        </p>
      </div>

      <TreasurySubNav />

      <TreasuryAccountsManager
        accounts={accounts}
        glAccounts={coa.accounts}
        branches={session.branches}
        baseCurrency={tenant.currency_code}
        canManage={hasTenantPermission(session, "treasury.accounts.manage")}
      />
    </div>
  );
}
