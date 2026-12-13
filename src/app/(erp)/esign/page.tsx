import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { EsignWorkbench } from "@/components/wave7/EsignWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getEsignWorkbenchData } from "@/lib/wave7/queries";

export const metadata: Metadata = {
  title: "التوقيع الإلكتروني للعقود | MK ERP",
};

export default async function EsignPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          التوقيع الإلكتروني وبوابة العقود
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "esign")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة التوقيع الإلكتروني معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "esign.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getEsignWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="esign" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              التوقيع الإلكتروني للعقود — {tenant.name}
            </h1>
            <Badge variant="brand">Public Portal + SVG Signature + SHA-256</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            إصدار روابط توقيع آمنة للعملاء والموردين مع حفظ التوقيع الخطي وشهادة التحقق الرقمية.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جدول طلبات التوقيع الإلكتروني لم يُثبّت بعد. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE7_ENTERPRISE_SUITE.sql</code>{" "}
          في Supabase SQL Editor.
        </Card>
      ) : (
        <EsignWorkbench
          requests={data.requests}
          customers={data.customers}
          documents={data.documents}
          branches={data.branches}
          activeBranchId={session.activeBranchId}
          canManage={hasTenantPermission(session, "esign.manage")}
        />
      )}
    </div>
  );
}
