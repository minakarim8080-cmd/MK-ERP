export type IntegrationCategory =
  | "payment_gateway"
  | "email_service"
  | "whatsapp_business"
  | "eta_live_signer"
  | "cloud_storage";

export type IntegrationEnvironment = "sandbox" | "live";

export interface TenantIntegrationRecord {
  id: string;
  tenant_id: string;
  category: IntegrationCategory;
  provider: string;
  is_enabled: boolean;
  environment: IntegrationEnvironment;
  public_config: Record<string, unknown>;
  has_api_key: boolean;
  api_key_masked: string | null;
  has_webhook_secret: boolean;
  webhook_secret_masked: string | null;
  last_tested_at: string | null;
  last_test_status: "ok" | "failed" | null;
  updated_at: string;
}

export interface InvoicePaymentLinkRecord {
  id: string;
  tenant_id: string;
  sales_invoice_id: string;
  public_token: string;
  provider: string;
  environment: IntegrationEnvironment;
  treasury_account_id: string | null;
  amount_requested: number;
  currency_code: string;
  status: "active" | "paid" | "expired" | "cancelled";
  payment_method: string | null;
  provider_reference: string | null;
  expires_at: string;
  paid_at: string | null;
  settled_voucher_id: string | null;
  created_at: string;
}

export interface PublicInvoicePaymentCheckout {
  link_id: string;
  status: "active" | "paid" | "expired" | "cancelled";
  provider: string;
  environment: IntegrationEnvironment;
  amount_requested: number;
  currency_code: string;
  expires_at: string;
  paid_at: string | null;
  payment_method: string | null;
  provider_reference: string | null;
  company_name: string;
  legal_name: string | null;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  customer_name_ar: string;
}

export interface IntegrationDispatchLogRecord {
  id: string;
  tenant_id: string;
  category: IntegrationCategory;
  provider: string;
  environment: IntegrationEnvironment;
  recipient: string | null;
  subject: string | null;
  entity_type: string | null;
  entity_id: string | null;
  status: "sent" | "simulated" | "delivered" | "failed";
  response_summary: Record<string, unknown>;
  created_at: string;
}

export interface DocumentAttachmentRecord {
  id: string;
  tenant_id: string;
  entity_type: string;
  entity_id: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  storage_provider: string;
  storage_path: string | null;
  external_url: string | null;
  signed_url?: string | null;
  notes: string | null;
  created_at: string;
}
