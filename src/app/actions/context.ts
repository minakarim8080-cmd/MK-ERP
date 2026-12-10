"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { recordAuditLog } from "@/lib/audit";
import {
  ACTIVE_BRANCH_COOKIE,
  ACTIVE_TENANT_COOKIE,
  getContextCookieOptions,
} from "@/lib/auth/cookies";
import { getSessionContext } from "@/lib/auth/session-context";

export interface ActionResult {
  ok: boolean;
  message: string;
}

/**
 * Switches the user's active tenant securely.
 * SECURITY: Re-verifies active membership server-side; rejects any unauthorized tenant_id.
 */
export async function switchTenantAction(
  tenantId: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();

  if (!ctx.isAuthenticated || !ctx.user) {
    return { ok: false, message: "يجب تسجيل الدخول أولًا." };
  }

  const authorized = ctx.memberships.find((m) => m.tenantId === tenantId);
  if (!authorized) {
    return { ok: false, message: "غير مصرح لك بالوصول إلى هذه الشركة." };
  }

  const cookieStore = await cookies();
  const opts = getContextCookieOptions();
  cookieStore.set(ACTIVE_TENANT_COOKIE, authorized.tenantId, opts);
  cookieStore.delete(ACTIVE_BRANCH_COOKIE);

  await recordAuditLog({
    tenantId: authorized.tenantId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "tenant.context_switched",
    entityType: "tenant",
    entityId: authorized.tenantId,
    metadata: { tenant_slug: authorized.tenant.slug },
  });

  revalidatePath("/", "layout");
  return { ok: true, message: `تم التبديل إلى ${authorized.tenant.name}` };
}

/**
 * Switches the user's active branch within the server-verified active tenant.
 */
export async function switchBranchAction(
  branchId: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();

  if (!ctx.isAuthenticated || !ctx.user || !ctx.activeMembership || !ctx.activeTenant) {
    return { ok: false, message: "لا يوجد سياق شركة نشط." };
  }

  const cookieStore = await cookies();
  const opts = getContextCookieOptions();

  if (branchId === "all") {
    if (ctx.activeMembership.branchScope !== "all") {
      return {
        ok: false,
        message: "صلاحيتك مقتصرة على الفروع المخصصة لك فقط.",
      };
    }
    cookieStore.set(ACTIVE_BRANCH_COOKIE, "all", opts);
    revalidatePath("/", "layout");
    return { ok: true, message: "تم اختيار عرض جميع فروع الشركة." };
  }

  const authorizedBranch = ctx.branches.find((b) => b.id === branchId);
  if (!authorizedBranch) {
    return { ok: false, message: "غير مصرح لك بالوصول إلى هذا الفرع." };
  }

  cookieStore.set(ACTIVE_BRANCH_COOKIE, authorizedBranch.id, opts);
  revalidatePath("/", "layout");
  return { ok: true, message: `تم اختيار ${authorizedBranch.name_ar ?? authorizedBranch.name}` };
}
