import type { Metadata } from "next";
import { AiCenterWorkbench } from "@/components/ai/AiCenterWorkbench";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getAiCenterData } from "@/lib/ai/queries";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "مركز الذكاء الاصطناعي (AI Center) | MK ERP",
};

export default async function AiCenterPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          مركز الذكاء الاصطناعي
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "ai_center")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة مركز الذكاء الاصطناعي معطّلة حاليًا لهذه الشركة. يمكن تفعيلها من
        إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "ai.access")) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية الوصول إلى مركز الذكاء الاصطناعي (
        <code className="font-mono text-xs">ai.access</code>).
      </Card>
    );
  }

  const canFinancialAnalyst = hasTenantPermission(session, "ai.financial_analyst");
  const canReviewDocuments = hasTenantPermission(session, "ai.documents.review");

  const data = await getAiCenterData(
    session.activeTenant.id,
    session.activeTenant.currency_code,
    session.activeBranchId,
    canFinancialAnalyst
  );

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            مركز الذكاء الاصطناعي والحوكمة — {session.activeTenant.name}
          </h1>
          <Badge variant="brand">Tenant-Aware AI Analyst</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          تحليلات تنفيذية لحظية، رصد المخاطر المالية، واستخلاص مستندات باعتماد
          بشري إلزامي تحت عزل RLS الكامل.
        </p>
      </div>

      <AiCenterWorkbench
        data={data}
        tenantName={session.activeTenant.name}
        canFinancialAnalyst={canFinancialAnalyst}
        canReviewDocuments={canReviewDocuments}
      />
    </div>
  );
}
