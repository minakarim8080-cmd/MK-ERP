import type { Metadata } from "next";
import {
  RolesMatrixManager,
  type RoleWithPermsItem,
} from "@/components/tenant-admin/RolesMatrixManager";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PermissionRecord } from "@/types";

export const metadata: Metadata = {
  title: "الأدوار والصلاحيات (RBAC) | MK ERP",
};

interface RawRoleRow {
  id: string;
  code: string;
  name: string;
  name_ar: string;
  description_ar: string | null;
  is_system: boolean;
  role_permissions: Array<{ permission_key: string }> | null;
}

export default async function TenantRolesPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          الأدوار والصلاحيات (RBAC)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead =
    hasTenantPermission(session, "roles.read") ||
    hasTenantPermission(session, "roles.manage");

  if (!canRead) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية عرض الأدوار والصلاحيات (
        <code className="font-mono text-xs">roles.read</code>).
      </Card>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [rolesRes, permsRes] = await Promise.all([
    supabase
      .from("roles")
      .select(
        "id, code, name, name_ar, description_ar, is_system, role_permissions ( permission_key )"
      )
      .eq("tenant_id", session.activeTenant.id)
      .order("is_system", { ascending: false })
      .order("code", { ascending: true }),
    supabase
      .from("permissions")
      .select("key, module, description, description_ar")
      .order("module", { ascending: true })
      .order("key", { ascending: true }),
  ]);

  const roles: RoleWithPermsItem[] = (
    (rolesRes.data ?? []) as unknown as RawRoleRow[]
  ).map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    name_ar: r.name_ar,
    description_ar: r.description_ar,
    is_system: r.is_system,
    permissions: (r.role_permissions ?? []).map((p) => p.permission_key),
  }));

  const allPermissions = (permsRes.data ?? []) as PermissionRecord[];
  const canManageRoles = hasTenantPermission(session, "roles.manage");

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            أدوار وصلاحيات {session.activeTenant.name}
          </h1>
          <Badge variant="brand">Granular RBAC ({allPermissions.length} صلاحية)</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إنشاء أدوار وظيفية مخصّصة بمصفوفة صلاحيات دقيقة تُفرض على الخادم وعلى
          مستوى PostgreSQL RLS.
        </p>
      </div>

      <RolesMatrixManager
        roles={roles}
        allPermissions={allPermissions}
        canManageRoles={canManageRoles}
      />
    </div>
  );
}
