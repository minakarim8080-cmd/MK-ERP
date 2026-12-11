import type { SubscriptionPlanRecord } from "./tenant";

export type BillingCycle = "monthly" | "annual";

export interface SubscriptionPlanVersionRecord {
  id: string;
  plan_id: string;
  version_number: number;
  monthly_price_egp: number;
  annual_price_egp: number;
  currency_code: string;
  trial_days: number;
  grace_period_days: number;
  max_branches: number;
  max_users: number;
  allowed_modules: string[];
  change_reason: string | null;
  effective_from: string;
  changed_by: string | null;
  created_at: string;
  plan_code?: string;
  plan_name_ar?: string;
}

export interface TenantPaymentMethodRecord {
  id: string;
  tenant_id: string;
  provider: "sandbox" | "paymob" | "stripe" | "fawry";
  provider_token_ref: string;
  brand: "visa" | "mastercard" | "meeza" | "amex" | "other";
  last4: string;
  exp_month: number;
  exp_year: number;
  holder_name: string | null;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
}

export interface PlatformSubscriptionInvoiceRecord {
  id: string;
  tenant_id: string;
  plan_id: string;
  plan_version: number;
  invoice_number: string;
  billing_cycle: BillingCycle;
  invoice_kind: "subscription" | "upgrade_proration" | "renewal";
  period_start: string;
  period_end: string;
  currency_code: string;
  subtotal_amount: number;
  credit_applied_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  status: "draft" | "open" | "paid" | "failed" | "void" | "refunded";
  due_at: string;
  paid_at: string | null;
  provider: string;
  provider_reference: string | null;
  notes: string | null;
  created_at: string;
  tenant_name?: string;
  plan_name_ar?: string;
}

export interface PlatformCheckoutSessionRecord {
  id: string;
  tenant_id: string;
  plan_id: string;
  invoice_id: string;
  billing_cycle: BillingCycle;
  provider: string;
  mode: "sandbox";
  amount: number;
  currency_code: string;
  status: "pending" | "completed" | "failed" | "expired" | "canceled";
  session_token: string;
  expires_at: string;
  completed_at: string | null;
  created_at: string;
}

export interface PlatformWebhookEventRecord {
  id: string;
  provider: string;
  provider_event_id: string;
  event_type: string;
  signature_valid: boolean;
  tenant_id: string | null;
  invoice_id: string | null;
  checkout_session_id: string | null;
  processing_status:
    | "processed"
    | "duplicate_ignored"
    | "rejected_signature"
    | "ignored_stale"
    | "failed";
  occurred_at: string;
  error_message: string | null;
  processed_at: string;
}

export interface PlatformBillingOverviewMetrics {
  mrr_egp: number;
  arr_egp: number;
  collected_30d_egp: number;
  total_collected_egp: number;
  open_invoices_count: number;
  open_invoices_egp: number;
  failed_invoices_count: number;
  dunning_tenants_count: number;
  suspended_tenants_count: number;
  canceled_tenants_count: number;
  invalid_webhooks_count: number;
  processed_webhooks_count: number;
}

export interface ProrationPreviewResult {
  tenant_id: string;
  current_plan_code: string | null;
  target_plan_id: string;
  target_plan_code: string;
  target_plan_name_ar: string;
  billing_cycle: BillingCycle;
  currency_code: string;
  target_price_egp: number;
  unused_credit_egp: number;
  net_subtotal_egp: number;
  tax_rate: number;
  tax_amount_egp: number;
  total_due_egp: number;
  used_branches: number;
  target_max_branches: number;
  used_users: number;
  target_max_users: number;
  quota_compatible: boolean;
  quota_block_reason: string | null;
}

export interface TenantBillingPortalData {
  plans: SubscriptionPlanRecord[];
  invoices: PlatformSubscriptionInvoiceRecord[];
  paymentMethods: TenantPaymentMethodRecord[];
  pendingSessions: PlatformCheckoutSessionRecord[];
  usedBranches: number;
  usedUsers: number;
}
