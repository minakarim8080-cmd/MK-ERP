"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ApprovalDocumentType } from "@/types";

export interface ApprovalActionResult {
  status: "success" | "error";
  message: string;
}

export async function approveDocumentAction(
  documentType: ApprovalDocumentType,
  documentId: string
): Promise<ApprovalActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  let error: { message: string } | null = null;

  if (documentType === "journal_entry") {
    const res = await supabase.rpc("approve_journal_entry", {
      p_journal_entry_id: documentId,
    });
    error = res.error;
  } else if (documentType === "treasury_voucher") {
    const res = await supabase.rpc("approve_treasury_voucher", {
      p_voucher_id: documentId,
    });
    error = res.error;
  } else if (documentType === "expense_voucher") {
    const res = await supabase.rpc("approve_expense_voucher", {
      p_voucher_id: documentId,
    });
    error = res.error;
  } else {
    return {
      status: "error",
      message: "هذا النوع من المستندات يُرحّل مباشرة دون خطوة اعتماد منفصلة.",
    };
  }

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/approvals");
  revalidatePath("/accounting/journals");
  revalidatePath("/treasury/vouchers");
  revalidatePath("/expenses");
  revalidatePath("/");

  return { status: "success", message: "تم اعتماد المستند بنجاح." };
}

export async function postDocumentAction(
  documentType: ApprovalDocumentType,
  documentId: string
): Promise<ApprovalActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "جلسة غير مصرح بها." };
  }

  const supabase = await createSupabaseServerClient();
  let error: { message: string } | null = null;

  if (documentType === "journal_entry") {
    const res = await supabase.rpc("post_journal_entry", {
      p_journal_entry_id: documentId,
    });
    error = res.error;
  } else if (documentType === "treasury_voucher") {
    const res = await supabase.rpc("post_treasury_voucher", {
      p_voucher_id: documentId,
    });
    error = res.error;
  } else if (documentType === "expense_voucher") {
    const res = await supabase.rpc("post_expense_voucher", {
      p_voucher_id: documentId,
    });
    error = res.error;
  } else if (documentType === "sales_invoice") {
    const res = await supabase.rpc("post_sales_invoice", {
      p_invoice_id: documentId,
    });
    error = res.error;
  } else if (documentType === "purchase_invoice") {
    const res = await supabase.rpc("post_purchase_invoice", {
      p_invoice_id: documentId,
    });
    error = res.error;
  }

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/approvals");
  revalidatePath("/accounting");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/treasury");
  revalidatePath("/treasury/vouchers");
  revalidatePath("/expenses");
  revalidatePath("/sales");
  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/parties");
  revalidatePath("/reports");
  revalidatePath("/");

  return {
    status: "success",
    message: "تم ترحيل المستند ذريًا وتحديث القيود والأرصدة بنجاح.",
  };
}
