import type { Metadata } from "next";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getSessionContext } from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "الأدوار والصلاحيات",
};

interface RoleWithPermissions {
  id: string;
  code: string;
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
        <h1 className="text-2xl font-bold text-slate-900">
          الأدوار والصلاحيات (RBAC)
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("roles")
    .select(
      "id, code, name_ar, description_ar, is_system, role_permissions ( permission_key )"
    )
    .eq("tenant_id", session.activeTenant.id)
    .order("is_system", { ascending: false })
    .order("code", { ascending: true });

  const roles = (data ?? []) as unknown as RoleWithPermissions[];

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            أدوار وصلاحيات {session.activeTenant.name}
          </h1>
          <Badge variant="brand">Tenant RBAC</Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          تُنشأ الأدوار القياسية تلقائيًا لكل شركة جديدة عبر{" "}
          <code className="font-mono text-xs">provision_tenant_defaults</code>{" "}
          وتُطبّق على مستوى PostgreSQL RLS والخادم.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((role) => {
          const permKeys = (role.role_permissions ?? []).map(
            (p) => p.permission_key
          );
          return (
            <Card key={role.id}>
              <CardHeader
                title={role.name_ar}
                subtitle={role.description_ar ?? role.code}
                action={
                  <Badge variant={role.is_system ? "brand" : "slate"}>
                    {role.is_system ? "دور قياسي" : "مخصّص"}
                  </Badge>
                }
              />
              <div className="flex flex-wrap gap-1.5 p-5">
                {permKeys.length === 0 ? (
                  <span className="text-xs text-slate-400">
                    لا توجد صلاحيات مرتبطة.
                  </span>
                ) : (
                  permKeys.map((key) => (
                    <span
                      key={key}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                    >
                      {key}
                    </span>
                  ))
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
