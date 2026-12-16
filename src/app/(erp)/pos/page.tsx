import type { Metadata } from "next";
import { PosWorkbench } from "@/components/pos/PosWorkbench";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getItemsCatalog, getWarehouses } from "@/lib/inventory/queries";
import { getCustomersWithBalances } from "@/lib/parties/queries";
import {
  getPosShifts,
  getPosTerminals,
  getRecentPosOrders,
} from "@/lib/pos/queries";
import { getTreasuryAccounts } from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "نقطة البيع (POS)",
};

export default async function PosPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول لفتح شاشة نقاط البيع.</p>
      </Card>
    );
  }

  const tenantId = ctx.activeTenant.id;
  const [
    terminals,
    shifts,
    recentOrders,
    items,
    customers,
    warehouses,
    treasuryAccounts,
    coa,
  ] = await Promise.all([
    getPosTerminals(tenantId, ctx.activeBranchId),
    getPosShifts(tenantId, 20),
    getRecentPosOrders(tenantId, 20),
    getItemsCatalog(tenantId),
    getCustomersWithBalances(tenantId),
    getWarehouses(tenantId),
    getTreasuryAccounts(tenantId),
    getChartOfAccountsData(tenantId),
  ]);

  const postableAccounts = coa.accounts.filter((a) => a.is_active && a.is_postable);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              نقاط البيع السريعة (POS)
            </h1>
            <Badge variant="brand">خصم لحظي + ورديات + GL</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            واجهة الكاشير بالباركود مع فتح وإقفال الورديات، وتحديث المخزون وتوليد القيد المزدوج ذريًا.
          </p>
        </div>
      </div>

      <PosWorkbench
        currencyCode={ctx.activeTenant.currency_code}
        terminals={terminals}
        shifts={shifts}
        recentOrders={recentOrders}
        items={items}
        customers={customers}
        branches={ctx.branches}
        warehouses={warehouses}
        treasuryAccounts={treasuryAccounts}
        postableAccounts={postableAccounts}
        canManageTerminals={hasTenantPermission(ctx, "pos.terminals.manage")}
        canManageShifts={hasTenantPermission(ctx, "pos.shifts.manage")}
        canCheckout={hasTenantPermission(ctx, "pos.checkout")}
        canVoid={hasTenantPermission(ctx, "pos.void")}
      />
    </div>
  );
}
