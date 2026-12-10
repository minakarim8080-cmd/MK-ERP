import "server-only";

import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface RecordAuditLogInput {
  tenantId: string | null;
  branchId?: string | null;
  actorUserId: string;
  actorScope: "tenant" | "platform";
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Appends an immutable entry to public.audit_logs.
 * Tenant-scoped actions write through the user's RLS-enforced Supabase client;
 * Platform-scoped actions write through the server-only client after platform_admin verification.
 */
export async function recordAuditLog(input: RecordAuditLogInput): Promise<void> {
  try {
    const client =
      input.actorScope === "platform" && isSupabaseAdminConfigured()
        ? createSupabaseAdminClient()
        : await createSupabaseServerClient();

    const { error } = await client.from("audit_logs").insert({
      tenant_id: input.tenantId,
      branch_id: input.branchId ?? null,
      actor_user_id: input.actorUserId,
      actor_scope: input.actorScope,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      metadata: input.metadata ?? {},
    });
    if (error) {
      console.error("MK ERP Audit Log Write Failed:", error.message);
    }
  } catch (err) {
    // Audit logging failures should never crash user actions or leak stack traces to the browser.
    console.error("MK ERP Audit Log Exception:", err instanceof Error ? err.message : "unknown");
  }
}
