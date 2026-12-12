import type { Metadata } from "next";
import { ManufacturingWorkbench } from "@/components/manufacturing/ManufacturingWorkbench";
import { AccessStateNotice } from "@/components/ui/AccessStateNotice";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { getManufacturingWorkbenchData } from "@/lib/manufacturing/queries";

export const metadata: Metadata = {
  title: "التصنيع وقوائم المواد (MRP) | MK ERP",
};

export default async function ManufacturingPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          التصنيع وقوائم المواد وأوامر الإنتاج (MRP)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  if (!hasTenantPermission(session, "manufacturing.read")) {
    return <AccessStateNotice variant="permission_denied" />;
  }

  const tenant = session.activeTenant;
  const data = await getManufacturingWorkbenchData(
    tenant.id,
    session.activeBranchId
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          التصنيع وقوائم المواد وأوامر الإنتاج (MRP) — {tenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إدارة مراكز العمل، قوائم المواد متعددة المكونات مع نسب الهالك، صرف
          الخامات لحساب الإنتاج تحت التشغيل (WIP)، واستلام المنتج التام بتكلفته
          الفعلية.
        </p>
      </div>

      <ManufacturingWorkbench
        workCenters={data.workCenters}
        boms={data.boms}
        workOrders={data.workOrders}
        items={data.items}
        warehouses={data.warehouses}
        accounts={data.accounts}
        branches={data.branches}
        costCenters={data.costCenters}
        currencyCode={tenant.currency_code}
        activeBranchId={session.activeBranchId}
        canManage={hasTenantPermission(session, "manufacturing.manage")}
        canPost={
          hasTenantPermission(session, "manufacturing.post") &&
          hasTenantPermission(session, "inventory.movements.post")
        }
        isTenantWritable={session.isTenantWritable}
      />
    </div>
  );
}
