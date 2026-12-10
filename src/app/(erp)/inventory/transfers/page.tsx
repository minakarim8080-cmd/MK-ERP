import { InventorySubNav } from "@/components/inventory/InventorySubNav";
import { TransfersManager } from "@/components/inventory/TransfersManager";
import { Card } from "@/components/ui/Card";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getInventoryMovements,
  getItemsCatalog,
  getWarehouses,
} from "@/lib/inventory/queries";

export default async function InventoryTransfersPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول أولًا.</p>
      </Card>
    );
  }

  const [warehouses, items, movements] = await Promise.all([
    getWarehouses(ctx.activeTenant.id),
    getItemsCatalog(ctx.activeTenant.id),
    getInventoryMovements(ctx.activeTenant.id, 150),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          التحويلات المخزنية وسجل الحركات
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          تحويل الأصناف بين مستودعات الفروع ومتابعة سجل الحركات غير القابل للتعديل.
        </p>
      </div>

      <InventorySubNav />

      <TransfersManager
        warehouses={warehouses}
        items={items}
        movements={movements}
        currencyCode={ctx.activeTenant.currency_code}
        canPostMovements={hasTenantPermission(ctx, "inventory.movements.post")}
      />
    </div>
  );
}
