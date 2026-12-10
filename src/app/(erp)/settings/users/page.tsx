import type { Metadata } from "next";
import {
  UsersAndInvitationsManager,
  type MemberItem,
  type RoleOption,
} from "@/components/tenant-admin/UsersAndInvitationsManager";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BranchScope,
  LegalEntityRecord,
  TenantInvitationRecord,
} from "@/types";

export const metadata: Metadata = {
  title: "المستخدمون والدعوات والكيانات القانونية | MK ERP",
};

interface RawMembershipQueryRow {
  id: string;
  user_id: string;
  role_id: string;
  branch_scope: BranchScope;
  status: "invited" | "active" | "suspended";
  created_at: string;
  profiles:
    | { full_name: string; email: string }
    | Array<{ full_name: string; email: string }>
    | null;
  roles:
    | { code: string; name_ar: string }
    | Array<{ code: string; name_ar: string }>
    | null;
  membership_branches: Array<{ branch_id: string }> | null;
}

interface RawInvitationQueryRow {
  id: string;
  tenant_id: string;
  email: string;
  role_id: string;
  branch_scope: BranchScope;
  assigned_branch_ids: string[] | null;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  created_at: string;
  roles: { name_ar: string } | Array<{ name_ar: string }> | null;
}

function pickOne<T>(val: T | T[] | null): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export default async function TenantUsersPage() {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant || !session.user) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          المستخدمون والدعوات والعضويات
        </h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const canRead =
    hasTenantPermission(session, "members.read") ||
    hasTenantPermission(session, "members.manage");
  const canManageMembers = hasTenantPermission(session, "members.manage");
  const canManageSettings =
    hasTenantPermission(session, "tenant.settings.manage") ||
    hasTenantPermission(session, "roles.manage");

  if (!canRead) {
    return (
      <Card className="p-6 text-sm text-rose-700">
        ليست لديك صلاحية عرض قائمة مستخدمي الشركة (
        <code className="font-mono text-xs">members.read</code>).
      </Card>
    );
  }

  const supabase = await createSupabaseServerClient();
  const tenantId = session.activeTenant.id;

  const [membersRes, invitesRes, rolesRes, legalRes] = await Promise.all([
    supabase
      .from("memberships")
      .select(
        `
        id,
        user_id,
        role_id,
        branch_scope,
        status,
        created_at,
        profiles ( full_name, email ),
        roles ( code, name_ar ),
        membership_branches ( branch_id )
      `
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: true }),
    supabase
      .from("tenant_invitations")
      .select(
        `
        id,
        tenant_id,
        email,
        role_id,
        branch_scope,
        assigned_branch_ids,
        status,
        expires_at,
        created_at,
        roles ( name_ar )
      `
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("roles")
      .select("id, code, name_ar")
      .eq("tenant_id", tenantId)
      .order("is_system", { ascending: false })
      .order("code", { ascending: true }),
    supabase
      .from("legal_entities")
      .select(
        "id, tenant_id, code, legal_name_ar, legal_name_en, tax_registration_number, commercial_register, tax_activity_code, country_code, functional_currency, is_default, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("is_default", { ascending: false })
      .order("code", { ascending: true }),
  ]);

  const members: MemberItem[] = (
    (membersRes.data ?? []) as unknown as RawMembershipQueryRow[]
  ).map((row) => {
    const profile = pickOne(row.profiles);
    const role = pickOne(row.roles);
    return {
      id: row.id,
      userId: row.user_id,
      fullName: profile?.full_name ?? "مستخدم",
      email: profile?.email ?? "",
      roleId: row.role_id,
      roleCode: role?.code ?? "",
      roleNameAr: role?.name_ar ?? "عضو",
      branchScope: row.branch_scope,
      assignedBranchIds: (row.membership_branches ?? []).map(
        (mb) => mb.branch_id
      ),
      status: row.status,
      createdAt: row.created_at,
    };
  });

  const invitations: TenantInvitationRecord[] = (
    (invitesRes.data ?? []) as unknown as RawInvitationQueryRow[]
  ).map((inv) => {
    const r = pickOne(inv.roles);
    return {
      id: inv.id,
      tenant_id: inv.tenant_id,
      email: inv.email,
      role_id: inv.role_id,
      branch_scope: inv.branch_scope,
      assigned_branch_ids: inv.assigned_branch_ids ?? [],
      status: inv.status,
      expires_at: inv.expires_at,
      created_at: inv.created_at,
      role_name_ar: r?.name_ar ?? null,
    };
  });

  const roles = (rolesRes.data ?? []) as RoleOption[];
  const legalEntities = (legalRes.data ?? []) as LegalEntityRecord[];
  const sodEnforced = Boolean(
    session.activeTenant.settings?.enforce_segregation_of_duties
  );

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            مستخدمو ودعوات {session.activeTenant.name}
          </h1>
          <Badge variant="brand">
            {members.filter((m) => m.status === "active").length} /{" "}
            {session.activeTenant.max_users}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          إصدار دعوات آمنة مربوطة بالبريد الإلكتروني، ضبط الأدوار ونطاق الفروع،
          تعليق العضويات فورًا، وفصل الكيانات القانونية عن الفروع.
        </p>
      </div>

      <UsersAndInvitationsManager
        currentUserId={session.user.id}
        maxUsers={session.activeTenant.max_users}
        sodEnforced={sodEnforced}
        members={members}
        invitations={invitations}
        roles={roles}
        branches={session.branches}
        legalEntities={legalEntities}
        canManageMembers={canManageMembers}
        canManageSettings={canManageSettings}
      />
    </div>
  );
}
