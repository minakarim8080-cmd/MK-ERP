import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { TreasurySubNav } from "@/components/treasury/TreasurySubNav";
import { VouchersDataTable } from "@/components/treasury/VouchersDataTable";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getTreasuryVouchers } from "@/lib/treasury/queries";

export const metadata: Metadata = {
  title: "السندات والتحويلات المالية",
};

export default async function TreasuryVouchersPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">السندات والتحويلات</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const vouchers = await getTreasuryVouchers(tenant.id);
  const canCreate = hasTenantPermission(session, "treasury.vouchers.create");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            سجل السندات والتحويلات — {tenant.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            سندات القبض والصرف والتحويلات الداخلية والإيداع والسحب البنكي مع
            التصدير والفرز والربط الفوري بقيود اليومية.
          </p>
        </div>

        {canCreate ? (
          <Link
            href="/treasury/vouchers/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>سند مالي جديد</span>
          </Link>
        ) : null}
      </div>

      <TreasurySubNav />

      <Card className="overflow-hidden">
        <CardHeader
          title="السندات المالية (Enterprise DataTable)"
          subtitle="يدعم البحث، الفرز، التحكم في الأعمدة، التصدير إلى Excel/CSV، والطباعة"
          action={<Badge variant="brand">{vouchers.length} سند</Badge>}
        />
        <VouchersDataTable
          vouchers={vouchers}
          currencyCode={tenant.currency_code}
        />
      </Card>
    </div>
  );
}
