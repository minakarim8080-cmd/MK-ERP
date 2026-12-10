import type { Metadata } from "next";
import { ModuleEntitlementsManager } from "@/components/settings/ModuleEntitlementsManager";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { TenantModuleEntitlementRecord } from "@/types";

export const metadata: Metadata = {
  title: "وحدات النظام المفعّلة | MK ERP",
};

export default async function TenantModulesPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          وحدات النظام المفعّلة
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canManage =
    hasTenantPermission(session, "modules.manage") || session.isPlatformAdmin;

  if (!canManage && !hasTenantPermission(session, "tenant.read")) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية عرض إعدادات وحدات الشركة (
        <code className="font-mono text-xs">modules.manage</code>).
      </Card>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("tenant_module_entitlements")
    .select("id, tenant_id, module_key, is_enabled, config, updated_at")
    .eq("tenant_id", session.activeTenant.id)
    .order("module_key", { ascending: true });

  const entitlements = (data ?? []) as TenantModuleEntitlementRecord[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          وحدات النظام المفعّلة — {session.activeTenant.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إظهار أو إخفاء وحدات ERP حسب نشاط الشركة والباقة دون التأثير على الشركات
          الأخرى المشتركة على منصة MK ERP.
        </p>
      </div>

      <ModuleEntitlementsManager
        entitlements={entitlements}
        canManage={canManage}
      />
    </div>
  );
}
