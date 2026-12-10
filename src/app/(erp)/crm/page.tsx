import type { Metadata } from "next";
import { CrmWorkbench } from "@/components/crm/CrmWorkbench";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
  isModuleEnabled,
} from "@/lib/auth/session-context";
import { getCrmWorkbenchData } from "@/lib/crm/queries";

export const metadata: Metadata = {
  title: "إدارة علاقات العملاء (CRM) | MK ERP",
};

export default async function CrmPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          إدارة علاقات العملاء (CRM)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!isModuleEnabled(session, "crm")) {
    return (
      <Card className="p-6 text-sm text-amber-700">
        وحدة إدارة علاقات العملاء (CRM) معطّلة حاليًا لهذه الشركة. يمكن لمدير
        الشركة تفعيلها من إعدادات الوحدات.
      </Card>
    );
  }

  if (!hasTenantPermission(session, "crm.read")) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية عرض وحدة إدارة علاقات العملاء (
        <code className="font-mono text-xs">crm.read</code>).
      </Card>
    );
  }

  const data = await getCrmWorkbenchData(
    session.activeTenant.id,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            إدارة علاقات العملاء ومسار المبيعات (CRM) — {session.activeTenant.name}
          </h1>
          <Badge variant="brand">Leads + Kanban + Customer Conversion</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة العملاء المحتملين، اكتشاف التكرار، متابعة الفرص البيعية والتوقع
          المرجّح، وتحويل الصفقات مباشرة إلى دليل العملاء.
        </p>
      </div>

      <CrmWorkbench
        data={data}
        currencyCode={session.activeTenant.currency_code}
        canManage={hasTenantPermission(session, "crm.manage")}
        canConvert={hasTenantPermission(session, "crm.convert")}
      />
    </div>
  );
}
