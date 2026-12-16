import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { InvoiceForm } from "@/components/commercial/InvoiceForm";
import { Card } from "@/components/ui/Card";
import {
  getAccountingOverview,
  getChartOfAccountsData,
  getCostCenters,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getTaxRates } from "@/lib/commercial/queries";
import { getItemsCatalog, getWarehouses } from "@/lib/inventory/queries";
import { getSuppliersWithBalances } from "@/lib/parties/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "فاتورة مشتريات جديدة",
};

export default async function NewPurchaseInvoicePage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول أولًا.</p>
      </Card>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [suppliers, warehouses, items, coa, costCenters, taxRates, overview, balRes] =
    await Promise.all([
      getSuppliersWithBalances(ctx.activeTenant.id),
      getWarehouses(ctx.activeTenant.id),
      getItemsCatalog(ctx.activeTenant.id),
      getChartOfAccountsData(ctx.activeTenant.id),
      getCostCenters(ctx.activeTenant.id),
      getTaxRates(ctx.activeTenant.id),
      getAccountingOverview(ctx.activeTenant.id),
      supabase
        .from("inventory_balances")
        .select("warehouse_id, item_id, qty_on_hand, avg_unit_cost")
        .eq("tenant_id", ctx.activeTenant.id),
    ]);

  const postableAccounts = coa.accounts.filter((a) => a.is_active && a.is_postable);
  const stockBalances = (balRes.data ?? []).map((b) => ({
    warehouse_id: String(b.warehouse_id),
    item_id: String(b.item_id),
    qty_on_hand: Number(b.qty_on_hand ?? 0),
    avg_unit_cost: Number(b.avg_unit_cost ?? 0),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            إنشاء فاتورة مشتريات جديدة
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            عند الترحيل يتم استلام الأصناف للمستودع وإعادة حساب متوسط التكلفة (IAS 2 WAC) وإثبات استحقاق المورد والقيد ذريًا.
          </p>
        </div>
        <Link
          href="/purchases"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <ArrowRight className="h-4 w-4" />
          <span>سجل المشتريات</span>
        </Link>
      </div>

      <InvoiceForm
        mode="purchases"
        currencyCode={ctx.activeTenant.currency_code}
        suppliers={suppliers}
        branches={ctx.branches}
        warehouses={warehouses}
        items={items}
        postableAccounts={postableAccounts}
        costCenters={costCenters}
        taxRates={taxRates}
        openPeriods={overview.openPeriods}
        stockBalances={stockBalances}
        defaultBranchId={
          ctx.activeBranchId !== "all" ? ctx.activeBranchId : null
        }
        canPost={hasTenantPermission(ctx, "purchases.post")}
      />
    </div>
  );
}
