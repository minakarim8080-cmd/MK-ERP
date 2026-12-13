import type { Metadata } from "next";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { ErpAppIcon } from "@/components/ui/ErpAppIcon";
import { KnowledgeWorkbench } from "@/components/wave7/KnowledgeWorkbench";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getKnowledgeWorkbenchData } from "@/lib/wave7/queries";

export const metadata: Metadata = {
  title: "قاعدة المعرفة والأدلة | MK ERP",
};

export default async function KnowledgePage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          قاعدة المعرفة والأدلة التشغيلية
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "knowledge")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة المعرفة معطّلة حاليًا لهذه الشركة. يمكنك تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "knowledge.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getKnowledgeWorkbenchData(tenant.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <ErpAppIcon app="knowledge" size="md" tile />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              قاعدة المعرفة والأدلة التشغيلية — {tenant.name}
            </h1>
            <Badge variant="brand">Internal Wiki + SOPs</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            مرجع موحد لسياسات الشركة، إجراءات التشغيل القياسية SOPs، وأدلة الفرق.
          </p>
        </div>
      </div>

      {!data.migrationReady ? (
        <Card className="border-amber-200 bg-amber-50 p-5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          جدول قاعدة المعرفة لم يُثبّت بعد. يرجى تشغيل الملف{" "}
          <code className="font-mono font-bold">supabase/APPLY_WAVE7_ENTERPRISE_SUITE.sql</code>{" "}
          في Supabase SQL Editor.
        </Card>
      ) : (
        <KnowledgeWorkbench
          articles={data.articles}
          canManage={hasTenantPermission(session, "knowledge.manage")}
        />
      )}
    </div>
  );
}
