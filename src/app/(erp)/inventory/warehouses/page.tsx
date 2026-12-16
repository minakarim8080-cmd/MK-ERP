import type { Metadata } from "next";
import { InventorySubNav } from "@/components/inventory/InventorySubNav";
import { WarehousesManager } from "@/components/inventory/WarehousesManager";
import { Card } from "@/components/ui/Card";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getItemsCatalog, getWarehouses } from "@/lib/inventory/queries";

export const metadata: Metadata = {
  title: "المستودعات والأرصدة الافتتاحية",
};

interface InventoryWarehousesPageProps {
  searchParams?: Promise<{ item?: string; warehouse?: string }>;
}

export default async function InventoryWarehousesPage({
  searchParams,
}: InventoryWarehousesPageProps) {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول أولًا.</p>
      </Card>
    );
  }

  const resolvedParams = searchParams ? await searchParams : {};
  const [warehouses, items, coa] = await Promise.all([
    getWarehouses(ctx.activeTenant.id),
    getItemsCatalog(ctx.activeTenant.id),
    getChartOfAccountsData(ctx.activeTenant.id),
  ]);

  const postableAccounts = coa.accounts.filter((a) => a.is_active && a.is_postable);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          المستودعات والأرصدة الافتتاحية والجرد
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          إدارة مستودعات الفروع وترحيل الأرصدة الافتتاحية وفروق الجرد مع القيد المزدوج التلقائي.
        </p>
      </div>

      <InventorySubNav />

      <WarehousesManager
        warehouses={warehouses}
        branches={ctx.branches}
        items={items}
        postableAccounts={postableAccounts}
        canManageWarehouses={hasTenantPermission(ctx, "inventory.warehouses.manage")}
        canPostMovements={hasTenantPermission(ctx, "inventory.movements.post")}
        initialItemId={resolvedParams.item}
        initialWarehouseId={resolvedParams.warehouse}
      />
    </div>
  );
}
