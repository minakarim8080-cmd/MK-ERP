import type { Metadata } from "next";
import { BranchesManager } from "@/components/tenant-admin/BranchesManager";
import { Badge } from "@/components/ui/Badge";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "إدارة الفروع",
};

export default async function BranchesSettingsPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">إدارة الفروع</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canManage = hasTenantPermission(session, "branches.manage");

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            إدارة فروع {session.activeTenant.name}
          </h1>
          <Badge variant="brand">Dynamic Branches</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          إضافة وتنظيم فروع الشركة ديناميكيًا مع الالتزام بحدود الباقة وعزل
          البيانات التام عبر RLS.
        </p>
      </div>

      <BranchesManager
        branches={session.branches}
        maxBranches={session.activeTenant.max_branches}
        canManage={canManage}
      />
    </div>
  );
}
