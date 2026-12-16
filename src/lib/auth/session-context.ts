import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import {
  ACTIVE_BRANCH_COOKIE,
  ACTIVE_TENANT_COOKIE,
} from "@/lib/auth/cookies";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BranchRecord,
  BranchScope,
  MembershipStatus,
  PlatformAdminRole,
  ProfileRecord,
  ResolvedSessionContext,
  SubscriptionStatus,
  TenantMembershipSummary,
  TenantRecord,
  TenantSettingsRecord,
} from "@/types";

interface RawPlan {
  code: string;
  name: string;
  name_ar: string;
}

interface RawTenant {
  id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  plan_id: string | null;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string | null;
  max_branches: number;
  max_users: number;
  currency_code: string;
  locale: "ar" | "en";
  timezone: string;
  billing_cycle?: "monthly" | "annual";
  current_period_start?: string | null;
  current_period_end?: string | null;
  grace_ends_at?: string | null;
  canceled_at?: string | null;
  cancel_at_period_end?: boolean;
  locked_price_egp?: number | null;
  locked_plan_version?: number | null;
  billing_email?: string | null;
  billing_phone?: string | null;
  settings: TenantSettingsRecord | null;
  is_active: boolean;
  created_at: string;
  subscription_plans: RawPlan | RawPlan[] | null;
}

interface RawRole {
  id: string;
  code: string;
  name_ar: string;
  role_permissions: Array<{ permission_key: string }> | null;
}

interface RawMembershipRow {
  id: string;
  tenant_id: string;
  role_id: string;
  branch_scope: BranchScope;
  default_branch_id: string | null;
  status: MembershipStatus;
  tenants: RawTenant | RawTenant[] | null;
  roles: RawRole | RawRole[] | null;
}

function unwrapOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

const DEFAULT_ENABLED_MODULES = [
  "overview",
  "accounting",
  "treasury",
  "crm",
  "sales",
  "purchases",
  "inventory",
  "pos",
  "expenses",
  "hr",
  "payroll",
  "assets",
  "manufacturing",
  "projects",
  "support",
  "automations",
  "reports",
  "approvals",
  "ai_center",
  "subscriptions",
  "documents",
  "knowledge",
  "esign",
  "maintenance",
  "quality",
  "marketing",
  "analytics",
  "alerts",
  "field_ops",
  "trade_orders",
];

const EMPTY_CONTEXT: ResolvedSessionContext = {
  isConfigured: false,
  isAuthenticated: false,
  user: null,
  isPlatformAdmin: false,
  platformAdminRole: null,
  memberships: [],
  activeMembership: null,
  activeTenant: null,
  branches: [],
  activeBranchId: "all",
  activeBranch: null,
  enabledModules: DEFAULT_ENABLED_MODULES,
  unreadNotificationsCount: 0,
  isTenantWritable: false,
  subscriptionWarning: null,
};

function evaluateSubscriptionAccess(tenant: TenantRecord | null): {
  isTenantWritable: boolean;
  subscriptionWarning: string | null;
} {
  if (!tenant) {
    return { isTenantWritable: true, subscriptionWarning: null };
  }
  if (
    !tenant.is_active ||
    tenant.subscription_status === "suspended" ||
    tenant.subscription_status === "canceled" ||
    tenant.subscription_status === "archived"
  ) {
    return {
      isTenantWritable: false,
      subscriptionWarning:
        tenant.subscription_status === "canceled"
          ? "تم إلغاء اشتراك هذه الشركة — وضع القراءة وتصدير البيانات والفوترة متاح فقط حتى إعادة التفعيل من صفحة الاشتراك."
          : "تم تعليق اشتراك هذه الشركة مؤقتًا — القراءة وتصدير البيانات والفوترة متاحة فقط حتى إعادة التفعيل أو السداد.",
    };
  }
  if (tenant.subscription_status === "grace_period") {
    const expired =
      tenant.grace_ends_at &&
      new Date(tenant.grace_ends_at).getTime() <= Date.now();
    if (expired) {
      return {
        isTenantWritable: false,
        subscriptionWarning:
          "انتهت مهلة السماح الخاصة بالفوترة — تم قفل إنشاء المستندات الجديدة حتى سداد الفاتورة من صفحة الاشتراك.",
      };
    }
    return {
      isTenantWritable: true,
      subscriptionWarning: tenant.grace_ends_at
        ? `الشركة في مهلة سماح سداد تنتهي في ${new Date(tenant.grace_ends_at).toLocaleDateString("ar-EG")} — يرجى إتمام الدفع من صفحة الفوترة لتجنب الإيقاف.`
        : "الشركة في مهلة سماح سداد — يرجى إتمام الدفع من صفحة الفوترة لتجنب الإيقاف.",
    };
  }
  if (tenant.subscription_status === "past_due") {
    return {
      isTenantWritable: true,
      subscriptionWarning:
        "توجد مستحقات اشتراك متأخرة على هذه الشركة — يرجى مراجعة صفحة الاشتراك والفوترة لتجنب إيقاف العمليات.",
    };
  }
  if (
    tenant.subscription_status === "trial" &&
    tenant.trial_ends_at &&
    new Date(tenant.trial_ends_at).getTime() <= Date.now()
  ) {
    return {
      isTenantWritable: false,
      subscriptionWarning:
        "انتهت الفترة التجريبية لهذه الشركة — يرجى الترقية أو التجديد من صفحة الفوترة لاستئناف العمليات.",
    };
  }
  return { isTenantWritable: true, subscriptionWarning: null };
}

/**
 * Resolves the authenticated user, platform admin status, authorized tenant memberships,
 * active tenant (strictly verified against PostgreSQL RLS), and accessible branches.
 *
 * SECURITY: Never trusts tenant_id or branch_id cookies without matching them against
 * the user's live RLS-verified memberships and branch records.
 * Cached per-request via React `cache()` to eliminate duplicate auth/DB roundtrips.
 */
export const getSessionContext = cache(
  async (): Promise<ResolvedSessionContext> => {
  if (!isSupabaseConfigured()) {
    return EMPTY_CONTEXT;
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return {
      ...EMPTY_CONTEXT,
      isConfigured: true,
      isAuthenticated: false,
    };
  }

  const cookieStore = await cookies();
  const requestedTenantId = cookieStore.get(ACTIVE_TENANT_COOKIE)?.value ?? null;
  const requestedBranchId = cookieStore.get(ACTIVE_BRANCH_COOKIE)?.value ?? null;

  const [profileRes, platformAdminRes, membershipsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id, email, full_name, phone, avatar_url, locale, default_tenant_id, is_active"
      )
      .eq("id", authUser.id)
      .maybeSingle(),
    supabase
      .from("platform_admins")
      .select("role, is_active")
      .eq("user_id", authUser.id)
      .eq("is_active", true)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select(
        `
        id,
        tenant_id,
        role_id,
        branch_scope,
        default_branch_id,
        status,
        tenants (
          id,
          slug,
          name,
          legal_name,
          plan_id,
          subscription_status,
          trial_ends_at,
          max_branches,
          max_users,
          currency_code,
          locale,
          timezone,
          billing_cycle,
          current_period_start,
          current_period_end,
          grace_ends_at,
          canceled_at,
          cancel_at_period_end,
          locked_price_egp,
          locked_plan_version,
          billing_email,
          billing_phone,
          settings,
          is_active,
          created_at,
          subscription_plans ( code, name, name_ar )
        ),
        roles (
          id,
          code,
          name_ar,
          role_permissions ( permission_key )
        )
      `
      )
      .eq("user_id", authUser.id)
      .eq("status", "active"),
  ]);

  const profile: ProfileRecord = profileRes.data
    ? (profileRes.data as ProfileRecord)
    : {
        id: authUser.id,
        email: authUser.email ?? "",
        full_name:
          (typeof authUser.user_metadata?.full_name === "string" &&
            authUser.user_metadata.full_name) ||
          authUser.email?.split("@")[0] ||
          "مستخدم MK ERP",
        phone: null,
        avatar_url: null,
        locale: "ar",
        default_tenant_id: null,
        is_active: true,
      };

  const platformAdminRow = platformAdminRes.data as {
    role: PlatformAdminRole;
    is_active: boolean;
  } | null;

  const rawMemberships = (membershipsRes.data ?? []) as unknown as RawMembershipRow[];

  const memberships: TenantMembershipSummary[] = rawMemberships
    .map((row): TenantMembershipSummary | null => {
      const tenantRaw = unwrapOne(row.tenants);
      const roleRaw = unwrapOne(row.roles);
      if (!tenantRaw || !roleRaw || !tenantRaw.is_active) {
        return null;
      }

      const planRaw = unwrapOne(tenantRaw.subscription_plans);
      const tenant: TenantRecord = {
        id: tenantRaw.id,
        slug: tenantRaw.slug,
        name: tenantRaw.name,
        legal_name: tenantRaw.legal_name,
        plan_id: tenantRaw.plan_id,
        subscription_status: tenantRaw.subscription_status,
        trial_ends_at: tenantRaw.trial_ends_at,
        max_branches: tenantRaw.max_branches,
        max_users: tenantRaw.max_users,
        currency_code: tenantRaw.currency_code,
        locale: tenantRaw.locale,
        timezone: tenantRaw.timezone,
        billing_cycle: tenantRaw.billing_cycle,
        current_period_start: tenantRaw.current_period_start,
        current_period_end: tenantRaw.current_period_end,
        grace_ends_at: tenantRaw.grace_ends_at,
        canceled_at: tenantRaw.canceled_at,
        cancel_at_period_end: tenantRaw.cancel_at_period_end,
        locked_price_egp:
          tenantRaw.locked_price_egp != null ? Number(tenantRaw.locked_price_egp) : null,
        locked_plan_version: tenantRaw.locked_plan_version ?? null,
        billing_email: tenantRaw.billing_email ?? null,
        billing_phone: tenantRaw.billing_phone ?? null,
        settings: (tenantRaw.settings ?? {}) as TenantSettingsRecord,
        is_active: tenantRaw.is_active,
        created_at: tenantRaw.created_at,
        plan: planRaw,
      };

      return {
        membershipId: row.id,
        tenantId: row.tenant_id,
        roleId: roleRaw.id,
        roleCode: roleRaw.code,
        roleNameAr: roleRaw.name_ar,
        branchScope: row.branch_scope,
        defaultBranchId: row.default_branch_id,
        status: row.status,
        permissions: (roleRaw.role_permissions ?? []).map(
          (item) => item.permission_key
        ),
        tenant,
      };
    })
    .filter((item): item is TenantMembershipSummary => item !== null);

  // Strictly match requested tenant cookie against verified active memberships
  const activeMembership =
    memberships.find((m) => m.tenantId === requestedTenantId) ??
    memberships.find((m) => m.tenantId === profile.default_tenant_id) ??
    memberships[0] ??
    null;

  const activeTenant = activeMembership?.tenant ?? null;

  let branches: BranchRecord[] = [];
  let rawEntitlementRows: Array<{
    module_key: string;
    is_enabled: boolean;
    config?: Record<string, unknown> | null;
  }> = [];
  let enabledModules: string[] = DEFAULT_ENABLED_MODULES;
  let unreadNotificationsCount = 0;

  if (activeTenant) {
    const [branchRes, entitlementsRes, unreadRes] = await Promise.all([
      supabase
        .from("branches")
        .select(
          "id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at"
        )
        .eq("tenant_id", activeTenant.id)
        .order("is_headquarters", { ascending: false })
        .order("name", { ascending: true }),
      supabase
        .from("tenant_module_entitlements")
        .select("module_key, is_enabled, config")
        .eq("tenant_id", activeTenant.id),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", activeTenant.id)
        .eq("is_read", false),
    ]);

    branches = (branchRes.data ?? []) as BranchRecord[];

    rawEntitlementRows = (entitlementsRes.data ?? []) as Array<{
      module_key: string;
      is_enabled: boolean;
      config?: Record<string, unknown> | null;
    }>;
    if (rawEntitlementRows.length > 0) {
      const disabledKeys = new Set(
        rawEntitlementRows.filter((e) => !e.is_enabled).map((e) => e.module_key)
      );
      const enabledFromDb = rawEntitlementRows
        .filter((e) => e.is_enabled)
        .map((e) => e.module_key);
      enabledModules = Array.from(
        new Set([
          ...DEFAULT_ENABLED_MODULES.filter((k) => !disabledKeys.has(k)),
          ...enabledFromDb,
        ])
      );
    }

    unreadNotificationsCount = unreadRes.count ?? 0;
  }

  let activeBranchId: string | "all" = "all";
  let activeBranch: BranchRecord | null = null;

  if (activeMembership && branches.length > 0) {
    if (requestedBranchId && requestedBranchId !== "all") {
      const matched = branches.find((b) => b.id === requestedBranchId) ?? null;
      if (matched) {
        activeBranchId = matched.id;
        activeBranch = matched;
      }
    }

    if (activeBranchId === "all" && activeMembership.branchScope === "assigned") {
      const fallback =
        branches.find((b) => b.id === activeMembership.defaultBranchId) ??
        branches[0] ??
        null;
      if (fallback) {
        activeBranchId = fallback.id;
        activeBranch = fallback;
      }
    }
  }

  // Enforce per-branch module restrictions stored in entitlement config.allowed_branch_ids
  if (activeBranchId !== "all" && rawEntitlementRows.length > 0) {
    const branchRestricted = new Set<string>();
    for (const row of rawEntitlementRows) {
      if (!row.is_enabled) continue;
      if (row.module_key === "overview") continue;
      const allowedIds = row.config?.allowed_branch_ids;
      if (
        Array.isArray(allowedIds) &&
        allowedIds.length > 0 &&
        !allowedIds.includes(activeBranchId)
      ) {
        branchRestricted.add(row.module_key);
      }
    }
    if (branchRestricted.size > 0) {
      enabledModules = enabledModules.filter((k) => !branchRestricted.has(k));
    }
  }

  const { isTenantWritable, subscriptionWarning } =
    evaluateSubscriptionAccess(activeTenant);

  return {
    isConfigured: true,
    isAuthenticated: true,
    user: profile,
    isPlatformAdmin: Boolean(platformAdminRow?.is_active),
    platformAdminRole: platformAdminRow?.is_active ? platformAdminRow.role : null,
    memberships,
    activeMembership,
    activeTenant,
    branches,
    activeBranchId,
    activeBranch,
    enabledModules,
    unreadNotificationsCount,
    isTenantWritable,
    subscriptionWarning,
  };
});

export function hasTenantPermission(
  ctx: ResolvedSessionContext,
  permissionKey: string
): boolean {
  if (!ctx.activeMembership) return false;
  return ctx.activeMembership.permissions.includes(permissionKey);
}

export function isModuleEnabled(
  ctx: ResolvedSessionContext,
  moduleKey: string
): boolean {
  if (!ctx.activeTenant) return true;
  if (moduleKey === "overview" || moduleKey === "accounting") return true;
  return ctx.enabledModules.includes(moduleKey);
}
