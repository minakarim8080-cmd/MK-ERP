import type { Metadata } from "next";
import { BankCsvReconciliationPanel } from "@/components/treasury/BankCsvReconciliationPanel";
import { ReconciliationManager } from "@/components/treasury/ReconciliationManager";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getBankReconciliationWorkbenchData } from "@/lib/finance/phase3-queries";
import {
  getDailyCashPosition,
  getReconciliationHistory,
  getTreasuryAccounts,
} from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "جرد الخزينة والتسوية البنكية",
};

export default async function TreasuryReconciliationPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">جرد الخزينة والتسوية البنكية</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const [positions, history, treasuryAccounts] = await Promise.all([
    getDailyCashPosition(tenant.id),
    getReconciliationHistory(tenant.id),
    getTreasuryAccounts(tenant.id),
  ]);

  const bankGlIds = Array.from(
    new Set(
      treasuryAccounts
        .filter((a) => a.account_kind === "bank")
        .map((a) => a.gl_account_id)
    )
  );
  const bankCsvData = await getBankReconciliationWorkbenchData(
    tenant.id,
    bankGlIds
  );
  const banks = positions.filter((p) => p.account_kind === "bank");
  const canReconcile = hasTenantPermission(session, "treasury.reconcile");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          جرد الخزينة والتسوية البنكية — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          مطابقة الرصيد الفعلي في الخزائن وكشوف الحسابات البنكية CSV مع أرصدة
          الأستاذ العام.
        </p>
      </div>

      <TreasurySubNav />

      <ReconciliationManager
        positions={positions}
        cashCounts={history.cashCounts}
        bankReconciliations={history.bankReconciliations}
        currencyCode={tenant.currency_code}
        canReconcile={canReconcile}
      />

      <BankCsvReconciliationPanel
        banks={banks}
        imports={bankCsvData.imports}
        lines={bankCsvData.lines}
        candidateJournalLines={bankCsvData.candidateJournalLines}
        currencyCode={tenant.currency_code}
        canReconcile={canReconcile}
      />
    </div>
  );
}
