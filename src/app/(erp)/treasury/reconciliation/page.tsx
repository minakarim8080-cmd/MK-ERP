import type { Metadata } from "next";
import { ReconciliationManager } from "@/components/treasury/ReconciliationManager";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getDailyCashPosition,
  getReconciliationHistory,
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
  const [positions, history] = await Promise.all([
    getDailyCashPosition(tenant.id),
    getReconciliationHistory(tenant.id),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          جرد الخزينة والتسوية البنكية — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          مطابقة الرصيد الفعلي في الخزائن وكشوف الحسابات البنكية مع أرصدة الأستاذ
          العام.
        </p>
      </div>

      <TreasurySubNav />

      <ReconciliationManager
        positions={positions}
        cashCounts={history.cashCounts}
        bankReconciliations={history.bankReconciliations}
        currencyCode={tenant.currency_code}
        canReconcile={hasTenantPermission(session, "treasury.reconcile")}
      />
    </div>
  );
}
