import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { NewJournalEntryForm } from "@/components/accounting/NewJournalEntryForm";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getChartOfAccountsData,
  getCostCenters,
} from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "إنشاء قيد يومية جديد",
};

export default async function NewJournalEntryPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">قيد يومية جديد</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canCreate = hasTenantPermission(session, "accounting.journals.create");
  const canPost = hasTenantPermission(session, "accounting.journals.post");

  if (!canCreate) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">قيد يومية جديد</h1>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
          ليست لديك صلاحية إنشاء قيود يومية (
          <code className="font-mono text-xs">accounting.journals.create</code>).
        </div>
      </div>
    );
  }

  const [coa, costCenters] = await Promise.all([
    getChartOfAccountsData(tenant.id),
    getCostCenters(tenant.id),
  ]);

  const defaultBranchId =
    session.activeBranchId !== "all" ? session.activeBranchId : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            إنشاء قيد يومية جديد — {tenant.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            يُتحقق من التوازن المحاسبي والفترة المفتوحة وحالة الحسابات ذريًا داخل
            PostgreSQL قبل الترحيل.
          </p>
        </div>
        <Link
          href="/accounting/journals"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة لسجل القيود</span>
        </Link>
      </div>

      <AccountingSubNav />

      <NewJournalEntryForm
        accounts={coa.accounts}
        branches={session.branches}
        costCenters={costCenters}
        baseCurrency={tenant.currency_code}
        defaultBranchId={defaultBranchId}
        canPost={canPost}
      />
    </div>
  );
}
