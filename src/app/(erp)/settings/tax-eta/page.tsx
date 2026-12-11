import type { Metadata } from "next";
import { TaxAndEtaWorkbench } from "@/components/tax/TaxAndEtaWorkbench";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getChartOfAccountsData } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getEtaAndTaxWorkbenchData } from "@/lib/finance/phase3-queries";

export const metadata: Metadata = {
  title: "الضرائب والفاتورة الإلكترونية (ETA) | MK ERP",
};

export default async function TaxAndEtaSettingsPage() {
  const session = await getSessionContext();
  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">الضرائب والفاتورة الإلكترونية (ETA)</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const tenant = session.activeTenant;
  const canReadReports = hasTenantPermission(session, "accounting.reports.read");
  const canManageEta = hasTenantPermission(session, "eta.manage");
  const canSubmitEta = hasTenantPermission(session, "eta.submit");
  const canManageTaxes = hasTenantPermission(session, "taxes.manage");

  if (!canReadReports && !canManageEta && !canSubmitEta && !canManageTaxes) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية الوصول إلى مركز الضرائب والفاتورة الإلكترونية (ETA).
      </Card>
    );
  }

  const [workbench, coaData] = await Promise.all([
    getEtaAndTaxWorkbenchData(tenant.id, {
      branchId: session.activeBranchId,
    }),
    getChartOfAccountsData(tenant.id),
  ]);

  const postableAccounts = coaData.accounts.filter(
    (a) => a.is_postable && a.is_active
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          الضرائب المصرية والفاتورة الإلكترونية (ETA) — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تهيئة ملف المُصدِر وخزنة المفاتيح، القواعد الضريبية المؤرّخة، فحص
          وتجهيز فواتير ETA v1.0، وإقرار ضريبة القيمة المضافة القابل للتدقيق.
        </p>
      </div>

      <TaxAndEtaWorkbench
        currencyCode={tenant.currency_code}
        configs={workbench.configs}
        submissions={workbench.submissions}
        taxRates={workbench.taxRates}
        vatReportRows={workbench.vatReportRows}
        postedInvoices={workbench.postedInvoices}
        postableAccounts={postableAccounts}
        legalEntities={workbench.legalEntities}
        canManageEta={canManageEta}
        canSubmitEta={canSubmitEta}
        canManageTaxes={canManageTaxes}
      />
    </div>
  );
}
