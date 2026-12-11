import { redirect } from "next/navigation";
import { PurchasesTradeCycleWorkbench } from "@/components/commercial/PurchasesTradeCycleWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getPurchasesTradeCycleData } from "@/lib/operations/phase4-queries";

export const dynamic = "force-dynamic";

export default async function PurchaseOrdersPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    redirect("/login");
  }

  const canRead = hasTenantPermission(ctx, "purchases.read");
  if (!canRead) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          دورة المشتريات (أوامر الشراء والاستلام GRN)
        </h1>
        <AccessStateNotice variant="permission_denied" />
      </div>
    );
  }

  const data = await getPurchasesTradeCycleData(ctx.activeTenant.id);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            أوامر الشراء وإيصالات الاستلام (P2P / GRN)
          </h1>
          <Badge variant="brand">GRNI Control</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          استلام المخزون مقابل حساب GRNI ثم تسويته بفاتورة المورد دون ازدواجية المخزون.
        </p>
      </div>
      <PurchasesTradeCycleWorkbench
        currencyCode={ctx.activeTenant.currency_code}
        activeBranchId={ctx.activeBranchId}
        orders={data.orders}
        goodsReceipts={data.goodsReceipts}
        suppliers={data.suppliers}
        warehouses={data.warehouses}
        items={data.items}
        accounts={data.accounts}
        canManageOrders={
          hasTenantPermission(ctx, "purchases.orders.manage") ||
          hasTenantPermission(ctx, "purchases.create")
        }
        canPostPurchases={hasTenantPermission(ctx, "purchases.post")}
      />
    </div>
  );
}
