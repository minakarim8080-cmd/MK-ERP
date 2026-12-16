import Link from "next/link";
import { Plus, Receipt, ShoppingBag } from "lucide-react";
import { PurchaseInvoicesTable } from "@/components/commercial/PurchaseInvoicesTable";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getPurchaseInvoices } from "@/lib/commercial/queries";

export const metadata = {
  title: "فواتير المشتريات",
};

export default async function PurchasesPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">
          يرجى تسجيل الدخول لعرض وحدة المشتريات.
        </p>
      </Card>
    );
  }

  const invoices = await getPurchaseInvoices(
    ctx.activeTenant.id,
    ctx.activeBranchId
  );
  const posted = invoices.filter((i) => i.status === "posted");
  const totalNet = posted.reduce((s, i) => s + i.subtotal, 0);
  const totalVat = posted.reduce((s, i) => s + i.tax_total, 0);
  const totalGrand = posted.reduce((s, i) => s + i.grand_total, 0);
  const currency = ctx.activeTenant.currency_code;
  const canCreate = hasTenantPermission(ctx, "purchases.create");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              المشتريات والتوريدات
            </h1>
            <Badge variant="brand">IAS 2 WAC + AP</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            تسجيل فواتير الموردين واستلام البضاعة وتحديث متوسط التكلفة المرجح والقيود ذريًا.
          </p>
        </div>

        {canCreate ? (
          <Link
            href="/purchases/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>فاتورة مشتريات جديدة</span>
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              صافي المشتريات المرحّلة
            </span>
            <ShoppingBag className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(totalNet, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{posted.length} فاتورة مرحّلة</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              ضريبة القيمة المضافة (مدخلات)
            </span>
            <Receipt className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(totalVat, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">قابلة للخصم الضريبي</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              إجمالي فواتير الموردين
            </span>
            <ShoppingBag className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-brand-700 dark:text-brand-300">
            {formatMoney(totalGrand, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">شامل الضريبة</p>
        </Card>
      </div>

      <Card>
        <PurchaseInvoicesTable rows={invoices} currencyCode={currency} />
      </Card>
    </div>
  );
}
