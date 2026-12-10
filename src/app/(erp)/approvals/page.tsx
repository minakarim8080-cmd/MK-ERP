import type { Metadata } from "next";
import { ApprovalsInboxClient } from "@/components/approvals/ApprovalsInboxClient";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getPendingApprovalsInbox } from "@/lib/approvals/queries";
import { getSessionContext } from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "مركز الاعتمادات والترحيل | MK ERP",
};

export default async function ApprovalsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الاعتمادات وسير العمل
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const items = await getPendingApprovalsInbox(
    session.activeTenant.id,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الاعتمادات والترحيل الموحد (Approvals Center)
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          مراجعة واعتماد وترحيل مسودات القيود اليومية، سندات الخزينة والبنوك،
          سندات المصروفات، وفواتير المبيعات والمشتريات من مكان واحد.
        </p>
      </div>

      <ApprovalsInboxClient
        items={items}
        currencyCode={session.activeTenant.currency_code}
      />
    </div>
  );
}
