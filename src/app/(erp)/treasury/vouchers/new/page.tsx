import type { Metadata } from "next";
import { NewVoucherForm } from "@/components/treasury/NewVoucherForm";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getChartOfAccountsData,
  getCostCenters,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getCustomersWithBalances,
  getSuppliersWithBalances,
} from "@/lib/parties/queries";
import { getTreasuryAccounts } from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "سند مالي جديد",
};

export default async function NewTreasuryVoucherPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">سند مالي جديد</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const [treasuryAccounts, coa, costCenters, customers, suppliers] =
    await Promise.all([
      getTreasuryAccounts(tenant.id),
      getChartOfAccountsData(tenant.id),
      getCostCenters(tenant.id),
      getCustomersWithBalances(tenant.id),
      getSuppliersWithBalances(tenant.id),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          إنشاء سند قبض / صرف / تحويل — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          التكامل الذري ينشئ ويرحّل القيد المحاسبي المزدوج ويحدّث حساب العميل أو
          المورد تلقائيًا.
        </p>
      </div>

      <TreasurySubNav />

      <NewVoucherForm
        treasuryAccounts={treasuryAccounts}
        glAccounts={coa.accounts}
        branches={session.branches}
        costCenters={costCenters}
        customers={customers}
        suppliers={suppliers}
        baseCurrency={tenant.currency_code}
        defaultBranchId={
          session.activeBranchId !== "all" ? session.activeBranchId : null
        }
        canPost={hasTenantPermission(session, "treasury.vouchers.post")}
      />
    </div>
  );
}
