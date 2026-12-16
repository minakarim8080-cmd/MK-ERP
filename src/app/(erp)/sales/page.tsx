import Link from "next/link";
import { Plus, Receipt, ShoppingCart, TrendingUp } from "lucide-react";
import { SalesInvoicesTable } from "@/components/commercial/SalesInvoicesTable";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getSalesInvoices } from "@/lib/commercial/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = {
  title: "فواتير المبيعات",
};

export default async function SalesPage() {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return (
      <Card>
        <p className="text-sm text-slate-600">يرجى تسجيل الدخول لعرض وحدة المبيعات.</p>
      </Card>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [invoices, etaCfgRes, etaIntRes] = await Promise.all([
    getSalesInvoices(ctx.activeTenant.id, ctx.activeBranchId),
    supabase
      .from("eta_configurations")
      .select("is_enabled, last_connection_status")
      .eq("tenant_id", ctx.activeTenant.id),
    supabase
      .from("tenant_integrations")
      .select("is_enabled")
      .eq("tenant_id", ctx.activeTenant.id)
      .eq("category", "eta_live_signer"),
  ]);
  const isEtaConnected =
    (etaCfgRes.data ?? []).some(
      (c) => c.is_enabled && c.last_connection_status === "connected"
    ) || (etaIntRes.data ?? []).some((i) => i.is_enabled);
  const posted = invoices.filter((i) => i.status === "posted");
  const totalSales = posted.reduce((s, i) => s + i.subtotal, 0);
  const totalVat = posted.reduce((s, i) => s + i.tax_total, 0);
  const totalCogs = posted.reduce((s, i) => s + i.total_cogs, 0);
  const grossProfit = totalSales - totalCogs;
  const currency = ctx.activeTenant.currency_code;
  const canCreate = hasTenantPermission(ctx, "sales.create");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              المبيعات والفوترة
            </h1>
            <Badge variant="brand">IFRS 15 + IAS 2 COGS</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            إدارة فواتير المبيعات النقدية والآجلة مع الربط الذري بالمخزون والعملاء والأستاذ العام.
          </p>
        </div>

        {canCreate ? (
          <Link
            href="/sales/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>فاتورة مبيعات جديدة</span>
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              صافي المبيعات المرحّلة
            </span>
            <ShoppingCart className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(totalSales, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">{posted.length} فاتورة مرحّلة</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              تكلفة البضاعة المباعة (COGS)
            </span>
            <Receipt className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(totalCogs, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">محسوبة لحظيًا بـ WAC</p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">مجمل الربح</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(grossProfit, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            الهامش:{" "}
            {totalSales > 0 ? `${((grossProfit / totalSales) * 100).toFixed(1)}%` : "—"}
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              ضريبة القيمة المضافة (مخرجات)
            </span>
            <Receipt className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(totalVat, currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {isEtaConnected
              ? "الفاتورة الإلكترونية (ETA): مفعّلة"
              : "الفاتورة الإلكترونية (ETA): قيد التفعيل"}
          </p>
        </Card>
      </div>

      <Card>
        <SalesInvoicesTable rows={invoices} currencyCode={currency} />
      </Card>
    </div>
  );
}
