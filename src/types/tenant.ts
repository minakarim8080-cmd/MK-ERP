export type SubscriptionStatus =
  | "trial"
  | "active"
  | "past_due"
  | "grace_period"
  | "suspended"
  | "canceled"
  | "archived";

export type PlatformAdminRole =
  | "super_admin"
  | "support_admin"
  | "billing_admin";

export type BranchScope = "all" | "assigned";

export type MembershipStatus = "invited" | "active" | "suspended";

export interface SubscriptionPlanRecord {
  id: string;
  code: string;
  name: string;
  name_ar: string;
  description_ar: string | null;
  max_branches: number;
  max_users: number;
  trial_days: number;
  monthly_price_egp: number;
  annual_price_egp?: number;
  setup_fee_egp?: number;
  currency_code?: string;
  billing_interval?: "monthly" | "annual";
  grace_period_days?: number;
  allowed_modules?: string[];
  version_number?: number;
  price_effective_from?: string;
  features: Record<string, unknown> | string[];
  is_active: boolean;
}

export interface TenantSettingsRecord {
  logo_url?: string;
  tax_registration_number?: string;
  commercial_register?: string;
  tax_activity_code?: string;
  representative_name?: string;
  representative_title?: string;
  company_address?: string;
  eta_environment?: "disabled" | "preprod" | "production";
  eta_client_id_masked?: string;
  document_prefixes?: {
    sales?: string;
    purchases?: string;
    journal?: string;
    voucher?: string;
  };
  payment_gateway_provider?: "none" | "paymob" | "fawry" | "stripe";
  payment_gateway_mode?: "sandbox" | "live";
  enforce_segregation_of_duties?: boolean;
}

export interface TenantRecord {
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
  is_active: boolean;
  created_at: string;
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
  settings?: TenantSettingsRecord;
  plan?: Pick<SubscriptionPlanRecord, "code" | "name" | "name_ar"> | null;
}

export interface PlatformTenantUsageRow {
  tenant_id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  plan_id: string | null;
  plan_code: string | null;
  plan_name_ar: string | null;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string | null;
  is_active: boolean;
  currency_code: string;
  max_branches: number;
  max_users: number;
  branches_count: number;
  active_users_count: number;
  journals_count: number;
  sales_invoices_count: number;
  purchase_invoices_count: number;
  items_count: number;
  audit_logs_count: number;
  created_at: string;
}

export interface PlatformSystemHealth {
  total_tables: number;
  rls_enabled_tables: number;
  total_tenants: number;
  active_tenants: number;
  trial_tenants: number;
  suspended_tenants: number;
  past_due_tenants: number;
  total_branches: number;
  total_users: number;
  total_posted_journals: number;
  total_audit_logs: number;
  db_size_bytes: number;
}

export interface SubscriptionEventRecord {
  id: string;
  tenant_id: string;
  event_type:
    | "trial_started"
    | "plan_changed"
    | "status_changed"
    | "quota_adjusted"
    | "renewed"
    | "suspended"
    | "checkout_started"
    | "checkout_completed"
    | "payment_failed"
    | "grace_started"
    | "canceled"
    | "reactivated"
    | "invoice_issued"
    | "refunded"
    | string;
  plan_id: string | null;
  previous_status: string | null;
  new_status: string | null;
  max_branches_snapshot: number | null;
  max_users_snapshot: number | null;
  notes: string | null;
  actor_user_id: string | null;
  created_at: string;
  tenant_name?: string;
  plan_name_ar?: string | null;
}

export type ApprovalDocumentType =
  | "journal_entry"
  | "treasury_voucher"
  | "expense_voucher"
  | "sales_invoice"
  | "purchase_invoice";

export interface PendingApprovalItem {
  document_type: ApprovalDocumentType;
  document_id: string;
  document_number: string;
  document_date: string;
  title: string;
  counterparty: string;
  amount: number;
  status: string;
  branch_id: string | null;
  branch_name: string | null;
  detail_href: string;
  can_approve: boolean;
  can_post: boolean;
  created_at: string;
}

export interface BranchRecord {
  id: string;
  tenant_id: string;
  legal_entity_id?: string | null;
  code: string;
  name: string;
  name_ar: string | null;
  location: string | null;
  phone: string | null;
  is_headquarters: boolean;
  is_active: boolean;
  created_at: string;
}

export interface LegalEntityRecord {
  id: string;
  tenant_id: string;
  code: string;
  legal_name_ar: string;
  legal_name_en: string;
  tax_registration_number: string | null;
  commercial_register: string | null;
  tax_activity_code: string | null;
  country_code: string;
  functional_currency: string;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
}

export interface TenantInvitationRecord {
  id: string;
  tenant_id: string;
  email: string;
  role_id: string;
  branch_scope: BranchScope;
  assigned_branch_ids: string[];
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  created_at: string;
  role_name_ar?: string | null;
}

export interface ProfileRecord {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  locale: "ar" | "en";
  default_tenant_id: string | null;
  is_active: boolean;
}

export interface RoleRecord {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  name_ar: string;
  description_ar: string | null;
  is_system: boolean;
  permissions?: string[];
}

export interface PermissionRecord {
  key: string;
  module: string;
  description: string;
  description_ar: string;
}

export interface TenantMembershipSummary {
  membershipId: string;
  tenantId: string;
  roleId: string;
  roleCode: string;
  roleNameAr: string;
  branchScope: BranchScope;
  defaultBranchId: string | null;
  status: MembershipStatus;
  permissions: string[];
  tenant: TenantRecord;
}

export interface AuditLogRecord {
  id: string;
  tenant_id: string | null;
  branch_id: string | null;
  actor_user_id: string | null;
  actor_scope: "tenant" | "platform" | "system";
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface TenantModuleEntitlementRecord {
  id: string;
  tenant_id: string;
  module_key: string;
  is_enabled: boolean;
  config: Record<string, unknown>;
  updated_at: string;
}

export interface NotificationRecord {
  id: string;
  tenant_id: string;
  recipient_user_id: string | null;
  branch_id: string | null;
  category:
    | "system"
    | "accounting"
    | "treasury"
    | "crm"
    | "sales"
    | "purchases"
    | "inventory"
    | "approvals"
    | "ai"
    | "hr"
    | "projects"
    | "support"
    | "subscriptions"
    | "maintenance"
    | "quality"
    | "marketing"
    | "field_ops"
    | "reminders";
  severity: "info" | "success" | "warning" | "critical";
  title_ar: string;
  title_en: string;
  body_ar: string | null;
  body_en: string | null;
  action_href: string | null;
  dedup_key?: string | null;
  snoozed_until?: string | null;
  rule_code?: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface GlobalSearchHit {
  entity_type: string;
  entity_id: string;
  code: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface ResolvedSessionContext {
  isConfigured: boolean;
  isAuthenticated: boolean;
  user: ProfileRecord | null;
  isPlatformAdmin: boolean;
  platformAdminRole: PlatformAdminRole | null;
  memberships: TenantMembershipSummary[];
  activeMembership: TenantMembershipSummary | null;
  activeTenant: TenantRecord | null;
  branches: BranchRecord[];
  activeBranchId: string | "all";
  activeBranch: BranchRecord | null;
  enabledModules: string[];
  unreadNotificationsCount: number;
  isTenantWritable: boolean;
  subscriptionWarning: string | null;
}
