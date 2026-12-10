import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { PendingApprovalItem } from "@/types";

export async function getPendingApprovalsInbox(
  tenantId: string,
  branchId?: string | null
): Promise<PendingApprovalItem[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_pending_approvals_inbox", {
    p_tenant_id: tenantId,
    p_branch_id: branchId && branchId !== "all" ? branchId : null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as PendingApprovalItem),
    amount: Number(row.amount ?? 0),
    can_approve: Boolean(row.can_approve),
    can_post: Boolean(row.can_post),
  }));
}
