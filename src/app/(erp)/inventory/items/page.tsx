import type { Metadata } from "next";
import { InventorySubNav } from "@/components/inventory/InventorySubNav";
import { ItemsManager } from "@/components/inventory/ItemsManager";
import { Card } from "@/components/ui/Card";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  getItemCategories,
  getItemsCatalog,
  getUnitsOfMeasure,
  getWarehouses,
} from "@/lib/inventory/queries";

export const metadata: Metadata = {
  title: "دليل الأصناف",
};

export default async function InventoryItemsPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول أولًا.</p>
      </Card>
    );
  }

  const [items, categories, uoms, coa, warehouses] = await Promise.all([
    getItemsCatalog(ctx.activeTenant.id),
    getItemCategories(ctx.activeTenant.id),
    getUnitsOfMeasure(ctx.activeTenant.id),
    getChartOfAccountsData(ctx.activeTenant.id),
    getWarehouses(ctx.activeTenant.id),
  ]);

  const postableAccounts = coa.accounts.filter((a) => a.is_active && a.is_postable);
  const canManage = hasTenantPermission(ctx, "inventory.items.manage");
  const canPostMovements = hasTenantPermission(ctx, "inventory.movements.post");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          دليل الأصناف والباركود ووحدات القياس
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          تعريف الأصناف المخزنية والخدمية وربطها بحسابات المخزون والتكلفة والإيرادات.
        </p>
      </div>

      <InventorySubNav />

      <ItemsManager
        items={items}
        categories={categories}
        uoms={uoms}
        warehouses={warehouses}
        postableAccounts={postableAccounts}
        currencyCode={ctx.activeTenant.currency_code}
        canManage={canManage}
        canPostMovements={canPostMovements}
      />
    </div>
  );
}
