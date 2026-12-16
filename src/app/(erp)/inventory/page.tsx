import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Boxes, Layers, Warehouse } from "lucide-react";
import { InventorySubNav } from "@/components/inventory/InventorySubNav";
import { InventoryValuationTable } from "@/components/inventory/InventoryValuationTable";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import { getSessionContext } from "@/lib/auth/session-context";
import { getInventoryDashboardData } from "@/lib/inventory/queries";

export const metadata: Metadata = {
  title: "المخزون والمستودعات",
};

export default async function InventoryPage() {
  const ctx = await getSessionContext();

  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          يرجى تسجيل الدخول واختيار شركة نشطة لعرض وحدة المخزون والمستودعات.
        </p>
      </Card>
    );
  }

  const data = await getInventoryDashboardData(
    ctx.activeTenant.id,
    ctx.activeBranchId
  );
  const currency = ctx.activeTenant.currency_code;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              المخزون والمستودعات
            </h1>
            <Badge variant="brand">IAS 2 — جرد مستمر WAC</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            تقييم لحظي للمخزون بمتوسط التكلفة المرجح المتكامل ذريًا مع الأستاذ العام.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/inventory/items"
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            إدارة الأصناف
          </Link>
          <Link
            href="/inventory/transfers"
            className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            تحويل مخزني بين الفروع
          </Link>
        </div>
      </div>

      <InventorySubNav />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              إجمالي قيمة المخزون (WAC)
            </span>
            <Layers className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(data.totalInventoryValue, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            إجمالي الكميات: {formatAmountOnly(data.totalQtyOnHand)}
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">الأصناف النشطة</span>
            <Boxes className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {data.itemsCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">أصناف مخزنية وخدمية</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">المستودعات النشطة</span>
            <Warehouse className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {data.warehousesCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">مرتبطة بفروع الشركة</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              تنبيهات الحد الأدنى للطلب
            </span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
            {data.lowStockCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            أصناف وصلت أو قلت عن الحد الأدنى
          </p>
        </Card>
      </div>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              تقرير تقييم المخزون حسب الصنف والمستودع
            </h2>
            <p className="text-xs text-slate-500">
              يُحسب تلقائيًا من أرصدة الحركات المرحّلة فقط — لا يقبل تعديلًا يدويًا.
            </p>
          </div>
        </div>
        <InventoryValuationTable rows={data.valuation} currencyCode={currency} />
      </Card>
    </div>
  );
}
