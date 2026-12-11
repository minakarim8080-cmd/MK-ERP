import { redirect } from "next/navigation";
import { SalesTradeCycleWorkbench } from "@/components/commercial/SalesTradeCycleWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getSalesTradeCycleData } from "@/lib/operations/phase4-queries";

export const dynamic = "force-dynamic";

export default async function SalesOrdersPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    redirect("/login");
  }

  const canRead = hasTenantPermission(ctx, "sales.read");
  if (!canRead) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          دورة المبيعات (عروض الأسعار والأوامر والتسليم)
        </h1>
        <AccessStateNotice variant="permission_denied" />
      </div>
    );
  }

  const data = await getSalesTradeCycleData(ctx.activeTenant.id);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            عروض الأسعار وأوامر البيع وأذون التسليم (O2C)
          </h1>
          <Badge variant="brand">O2C متكامل</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          التحويل الكامل من عرض السعر إلى أمر البيع ثم إذن التسليم فالفاتورة دون تكرار خصم المخزون.
        </p>
      </div>
      <SalesTradeCycleWorkbench
        currencyCode={ctx.activeTenant.currency_code}
        activeBranchId={ctx.activeBranchId}
        quotations={data.quotations}
        orders={data.orders}
        deliveryNotes={data.deliveryNotes}
        postedInvoices={data.postedInvoices}
        customers={data.customers}
        warehouses={data.warehouses}
        items={data.items}
        accounts={data.accounts}
        canManageOrders={
          hasTenantPermission(ctx, "sales.orders.manage") ||
          hasTenantPermission(ctx, "sales.create")
        }
        canPostSales={hasTenantPermission(ctx, "sales.post")}
        canReverseSales={hasTenantPermission(ctx, "sales.reverse")}
      />
    </div>
  );
}
