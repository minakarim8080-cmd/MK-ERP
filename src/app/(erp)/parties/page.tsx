import type { Metadata } from "next";
import Link from "next/link";
import { ChartNoAxesCombined, Tag, Truck, Users } from "lucide-react";
import { PartiesSubNav } from "@/components/parties/PartiesSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { formatMoney } from "@/lib/accounting/format";
import { getSessionContext } from "@/lib/auth/session-context";
import {
  getCustomersWithBalances,
  getPriceLists,
  getSuppliersWithBalances,
} from "@/lib/parties/queries";

export const metadata: Metadata = {
  title: "العملاء والموردون",
};

export default async function PartiesHubPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">العملاء والموردون</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const branchFilter =
    session.activeBranchId !== "all" ? session.activeBranchId : null;

  const [customers, suppliers, priceLists] = await Promise.all([
    getCustomersWithBalances(tenant.id, branchFilter),
    getSuppliersWithBalances(tenant.id, branchFilter),
    getPriceLists(tenant.id),
  ]);

  const totalAr = customers.reduce((sum, c) => sum + (c.current_balance ?? 0), 0);
  const totalAp = suppliers.reduce((sum, s) => sum + (s.current_balance ?? 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            العملاء والموردون — {tenant.name}
          </h1>
          <Badge variant="brand">AR / AP Subledger</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة الذمم المدينة والدائنة وقوائم الأسعار وحدود الائتمان المرتبطة
          مباشرة بالأستاذ العام والخزائن.
        </p>
      </div>

      <PartiesSubNav />

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/parties/customers">
          <Card className="p-5 transition-shadow hover:shadow-md">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">إجمالي ذمم العملاء (AR)</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(totalAr, tenant.currency_code)}
                </p>
              </div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <Users className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
              {customers.length} عميل مسجّل
            </p>
          </Card>
        </Link>

        <Link href="/parties/suppliers">
          <Card className="p-5 transition-shadow hover:shadow-md">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">إجمالي مستحقات الموردين (AP)</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(totalAp, tenant.currency_code)}
                </p>
              </div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <Truck className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
              {suppliers.length} مورد مسجّل
            </p>
          </Card>
        </Link>

        <Link href="/parties/customers">
          <Card className="p-5 transition-shadow hover:shadow-md">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">قوائم الأسعار</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {priceLists.length}
                </p>
              </div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                <Tag className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
              شرائح تسعير وخصومات للعملاء
            </p>
          </Card>
        </Link>

        <Link href="/parties/aging">
          <Card className="p-5 transition-shadow hover:shadow-md">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">صافي مركز الذمم</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(totalAr - totalAp, tenant.currency_code)}
                </p>
              </div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <ChartNoAxesCombined className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800">
              عرض تقارير أعمار الديون التفصيلية
            </p>
          </Card>
        </Link>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="أعلى أرصدة العملاء"
            action={
              <Link href="/parties/customers" className="text-xs font-semibold text-brand-700 hover:underline">
                إدارة العملاء
              </Link>
            }
          />
          <div className="divide-y divide-slate-100 p-4 text-xs dark:divide-slate-800">
            {customers.slice(0, 6).length === 0 ? (
              <p className="py-6 text-center text-slate-500">لا يوجد عملاء مسجّلون بعد.</p>
            ) : (
              customers.slice(0, 6).map((c) => (
                <Link
                  key={c.id}
                  href={`/parties/customers/${c.id}`}
                  className="flex items-center justify-between py-2.5 hover:text-brand-700"
                >
                  <div>
                    <p className="font-semibold">{c.name_ar}</p>
                    <p className="font-mono text-[11px] text-slate-400">{c.code}</p>
                  </div>
                  <span className="font-bold tabular-nums">
                    {formatMoney(c.current_balance ?? 0, tenant.currency_code)}
                  </span>
                </Link>
              ))
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="أعلى أرصدة الموردين"
            action={
              <Link href="/parties/suppliers" className="text-xs font-semibold text-brand-700 hover:underline">
                إدارة الموردين
              </Link>
            }
          />
          <div className="divide-y divide-slate-100 p-4 text-xs dark:divide-slate-800">
            {suppliers.slice(0, 6).length === 0 ? (
              <p className="py-6 text-center text-slate-500">لا يوجد موردون مسجّلون بعد.</p>
            ) : (
              suppliers.slice(0, 6).map((s) => (
                <Link
                  key={s.id}
                  href={`/parties/suppliers/${s.id}`}
                  className="flex items-center justify-between py-2.5 hover:text-brand-700"
                >
                  <div>
                    <p className="font-semibold">{s.name_ar}</p>
                    <p className="font-mono text-[11px] text-slate-400">{s.code}</p>
                  </div>
                  <span className="font-bold tabular-nums">
                    {formatMoney(s.current_balance ?? 0, tenant.currency_code)}
                  </span>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
