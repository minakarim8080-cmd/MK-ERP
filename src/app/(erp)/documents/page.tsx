import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { DocumentsWorkbench } from "@/components/wave7/DocumentsWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getDocumentsWorkbenchData } from "@/lib/wave7/queries";

export const metadata: Metadata = {
  title: "المستندات والأرشيف الرقمي | MK ERP",
};

export default async function DocumentsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          المستندات والأرشيف الرقمي
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "documents")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة المستندات معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "documents.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getDocumentsWorkbenchData(tenant.id, session.activeBranchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="documents" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              المستندات والأرشيف الرقمي — {tenant.name}
            </h1>
            <Badge variant="brand">Folders + Tags + e-Sign Ready</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            حفظ العقود والملفات داخل مجلدات منظمة، البحث بالوسوم، ومراجعة مرفقات الفواتير.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جداول وحدة المستندات لم تُثبّت بعد. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE7_ENTERPRISE_SUITE.sql</code>{" "}
          في Supabase SQL Editor.
        </Card>
      ) : (
        <DocumentsWorkbench
          folders={data.folders}
          documents={data.documents}
          attachments={data.attachments}
          branches={data.branches}
          activeBranchId={session.activeBranchId}
          canManage={hasTenantPermission(session, "documents.manage")}
        />
      )}
    </div>
  );
}
