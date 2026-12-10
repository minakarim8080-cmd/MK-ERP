import type { Metadata } from "next";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "المستخدمون والعضويات",
};

interface MemberRow {
  id: string;
  branch_scope: "all" | "assigned";
  status: "invited" | "active" | "suspended";
  created_at: string;
  profiles: { full_name: string; email: string } | Array<{ full_name: string; email: string }> | null;
  roles: { code: string; name_ar: string } | Array<{ code: string; name_ar: string }> | null;
}

function pickOne<T>(val: T | T[] | null): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export default async function TenantUsersPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">
          المستخدمون والعضويات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead =
    hasTenantPermission(session, "members.read") ||
    hasTenantPermission(session, "members.manage");

  let rows: MemberRow[] = [];
  if (canRead) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase
      .from("memberships")
      .select(
        `
        id,
        branch_scope,
        status,
        created_at,
        profiles ( full_name, email ),
        roles ( code, name_ar )
      `
      )
      .eq("tenant_id", session.activeTenant.id)
      .order("created_at", { ascending: true });

    rows = (data ?? []) as unknown as MemberRow[];
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            مستخدمو {session.activeTenant.name}
          </h1>
          <Badge variant="brand">
            {rows.length} / {session.activeTenant.max_users}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          قائمة العضويات المصرح لها بالوصول إلى هذه الشركة فقط — كل عضو مرتبط
          بدور وظيفي ونطاق فروع محدد.
        </p>
      </div>

      <Card className="overflow-hidden">
        <CardHeader
          title="عضويات الشركة"
          subtitle="محمية بسياسات RLS على مستوى tenant_id"
        />

        {!canRead ? (
          <div className="p-6 text-sm text-slate-500">
            ليست لديك صلاحية عرض قائمة مستخدمي الشركة (
            <code className="font-mono text-xs">members.read</code>).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">المستخدم</th>
                  <th className="px-4 py-3">البريد الإلكتروني</th>
                  <th className="px-4 py-3">الدور الوظيفي</th>
                  <th className="px-4 py-3">نطاق الفروع</th>
                  <th className="px-5 py-3">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-10 text-center text-xs text-slate-500"
                    >
                      لا توجد عضويات مسجلة.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const profile = pickOne(row.profiles);
                    const role = pickOne(row.roles);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 text-xs font-semibold text-slate-900">
                          {profile?.full_name ?? "—"}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                          {profile?.email ?? "—"}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-800">
                          {role?.name_ar ?? "—"}
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge
                            variant={
                              row.branch_scope === "all" ? "brand" : "slate"
                            }
                          >
                            {row.branch_scope === "all"
                              ? "جميع الفروع"
                              : "فروع مخصصة"}
                          </Badge>
                        </td>
                        <td className="px-5 py-3.5">
                          <Badge
                            variant={
                              row.status === "active"
                                ? "emerald"
                                : row.status === "invited"
                                  ? "amber"
                                  : "rose"
                            }
                          >
                            {row.status === "active"
                              ? "نشط"
                              : row.status === "invited"
                                ? "مدعو"
                                : "موقوف"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
