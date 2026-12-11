import { redirect } from "next/navigation";
import { InventorySubNav } from "@/components/inventory/InventorySubNav";
import { StocktakingAndLotsWorkbench } from "@/components/inventory/StocktakingAndLotsWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getInventoryDepthData } from "@/lib/operations/phase4-queries";

export const dynamic = "force-dynamic";

export default async function StocktakingPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    redirect("/login");
  }

  if (!hasTenantPermission(ctx, "inventory.read")) {
    return (
      <div className="space-y-6">
        <InventorySubNav />
        <AccessStateNotice variant="permission_denied" />
      </div>
    );
  }

  const data = await getInventoryDepthData(ctx.activeTenant.id);
  const canPostMovements = hasTenantPermission(ctx, "inventory.movements.post");
  const canApproveStocktake =
    hasTenantPermission(ctx, "inventory.stocktake.approve") ||
    (hasTenantPermission(ctx, "inventory.warehouses.manage") && canPostMovements);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            الجرد الفعلي والتحويلات بالطريق وتتبع الدفعات
          </h1>
          <Badge variant="brand">FIFO + WAC + IAS 2</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          مطابقة الأرصدة الفعلية مع تسوية الفروقات واعتمادها محاسبيًا، والتحويل الثنائي بين المستودعات.
        </p>
      </div>

      <InventorySubNav />

      <StocktakingAndLotsWorkbench
        currencyCode={ctx.activeTenant.currency_code}
        transferOrders={data.transferOrders}
        stocktakeSessions={data.stocktakeSessions}
        lots={data.lots}
        warehouses={data.warehouses}
        items={data.items}
        accounts={data.accounts}
        canPostMovements={canPostMovements}
        canApproveStocktake={canApproveStocktake}
      />
    </div>
  );
}
