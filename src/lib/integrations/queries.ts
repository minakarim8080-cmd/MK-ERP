import "server-only";

import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  DocumentAttachmentRecord,
  IntegrationDispatchLogRecord,
  InvoicePaymentLinkRecord,
  PublicInvoicePaymentCheckout,
  TenantIntegrationRecord,
} from "@/types";

function isMissingWave6Schema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.message?.includes("does not exist") === true ||
    error.message?.includes("Could not find the table") === true
  );
}

export async function getIntegrationsHubData(tenantId: string): Promise<{
  migrationReady: boolean;
  integrations: TenantIntegrationRecord[];
  dispatchLogs: IntegrationDispatchLogRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [integRes, logRes] = await Promise.all([
    supabase
      .from("tenant_integrations")
      .select(
        "id, tenant_id, category, provider, is_enabled, environment, public_config, has_api_key, api_key_masked, has_webhook_secret, webhook_secret_masked, last_tested_at, last_test_status, updated_at"
      )
      .eq("tenant_id", tenantId)
      .order("category", { ascending: true }),
    supabase
      .from("integration_dispatch_logs")
      .select(
        "id, tenant_id, category, provider, environment, recipient, subject, entity_type, entity_id, status, response_summary, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(35),
  ]);

  if (isMissingWave6Schema(integRes.error) || isMissingWave6Schema(logRes.error)) {
    return { migrationReady: false, integrations: [], dispatchLogs: [] };
  }

  return {
    migrationReady: true,
    integrations: (integRes.data ?? []) as TenantIntegrationRecord[],
    dispatchLogs: (logRes.data ?? []) as IntegrationDispatchLogRecord[],
  };
}

export async function getInvoiceIntegrationsData(
  tenantId: string,
  entityType: "sales_invoice" | "purchase_invoice",
  invoiceId: string
): Promise<{
  migrationReady: boolean;
  integrations: TenantIntegrationRecord[];
  paymentLinks: InvoicePaymentLinkRecord[];
  attachments: DocumentAttachmentRecord[];
  dispatchLogs: IntegrationDispatchLogRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const [integRes, linksRes, attRes, logRes] = await Promise.all([
    supabase
      .from("tenant_integrations")
      .select(
        "id, tenant_id, category, provider, is_enabled, environment, public_config, has_api_key, api_key_masked, has_webhook_secret, webhook_secret_masked, last_tested_at, last_test_status, updated_at"
      )
      .eq("tenant_id", tenantId),
    entityType === "sales_invoice"
      ? supabase
          .from("invoice_payment_links")
          .select("*")
          .eq("tenant_id", tenantId)
          .eq("sales_invoice_id", invoiceId)
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("document_attachments")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("entity_type", entityType)
      .eq("entity_id", invoiceId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("integration_dispatch_logs")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("entity_id", invoiceId)
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  if (
    isMissingWave6Schema(integRes.error) ||
    isMissingWave6Schema(linksRes.error) ||
    isMissingWave6Schema(attRes.error)
  ) {
    return {
      migrationReady: false,
      integrations: [],
      paymentLinks: [],
      attachments: [],
      dispatchLogs: [],
    };
  }

  const rawAttachments = (attRes.data ?? []) as DocumentAttachmentRecord[];
  const attachments = await attachSignedStorageUrls(rawAttachments);

  return {
    migrationReady: true,
    integrations: (integRes.data ?? []) as TenantIntegrationRecord[],
    paymentLinks: ((linksRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      ...(row as unknown as InvoicePaymentLinkRecord),
      amount_requested: Number(row.amount_requested ?? 0),
    })),
    attachments,
    dispatchLogs: (logRes.data ?? []) as IntegrationDispatchLogRecord[],
  };
}

async function attachSignedStorageUrls(
  attachments: DocumentAttachmentRecord[]
): Promise<DocumentAttachmentRecord[]> {
  if (!isSupabaseAdminConfigured()) return attachments;
  const needSign = attachments.filter(
    (a) => a.storage_provider === "supabase_storage" && a.storage_path
  );
  if (needSign.length === 0) return attachments;

  try {
    const admin = createSupabaseAdminClient();
    const bucket = "mk-erp-documents";
    const resolved = await Promise.all(
      attachments.map(async (item) => {
        if (item.storage_provider !== "supabase_storage" || !item.storage_path) {
          return item;
        }
        const { data } = await admin.storage
          .from(bucket)
          .createSignedUrl(item.storage_path, 3600);
        return {
          ...item,
          signed_url: data?.signedUrl ?? null,
        };
      })
    );
    return resolved;
  } catch {
    return attachments;
  }
}

export async function getPublicPaymentLinkByToken(
  token: string
): Promise<PublicInvoicePaymentCheckout | null> {
  const clean = token.trim();
  if (!clean) return null;

  const client = isSupabaseAdminConfigured()
    ? createSupabaseAdminClient()
    : await createSupabaseServerClient();

  const { data, error } = await client.rpc("get_public_invoice_payment_link", {
    p_token: clean,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return null;
  }

  const row = data[0] as Record<string, unknown>;
  return {
    link_id: String(row.link_id),
    status: row.status as PublicInvoicePaymentCheckout["status"],
    provider: String(row.provider),
    environment: (row.environment === "live" ? "live" : "sandbox") as "sandbox" | "live",
    amount_requested: Number(row.amount_requested ?? 0),
    currency_code: String(row.currency_code ?? "EGP"),
    expires_at: String(row.expires_at),
    paid_at: row.paid_at ? String(row.paid_at) : null,
    payment_method: row.payment_method ? String(row.payment_method) : null,
    provider_reference: row.provider_reference ? String(row.provider_reference) : null,
    company_name: String(row.company_name ?? ""),
    legal_name: row.legal_name ? String(row.legal_name) : null,
    invoice_number: String(row.invoice_number ?? ""),
    invoice_date: String(row.invoice_date ?? ""),
    due_date: String(row.due_date ?? ""),
    customer_name_ar: String(row.customer_name_ar ?? ""),
  };
}
