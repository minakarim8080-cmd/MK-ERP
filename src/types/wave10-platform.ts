import type {
  BranchRecord,
  BranchScope,
  LegalEntityRecord,
  PermissionRecord,
  SubscriptionEventRecord,
  SubscriptionStatus,
  TenantInvitationRecord,
  TenantModuleEntitlementRecord,
  TenantRecord,
} from "./tenant";

export interface PlatformProviderServiceItem {
  id: string;
  title_ar: string;
  description_ar: string;
}

export interface PlatformProviderProfile {
  id: number;
  company_name_ar: string;
  company_name_en: string;
  tagline_ar: string;
  website_url: string;
  designer_name_ar: string;
  designer_title_ar: string;
  support_email: string;
  support_phone: string | null;
  address_ar: string;
  tax_registration_number: string | null;
  commercial_register: string | null;
  logo_url: string | null;
  stamp_label_ar: string;
  bank_payment_details: string | null;
  about_summary_ar: string;
  services_json: PlatformProviderServiceItem[];
  updated_at?: string;
}

export type SubscriptionContractStatus =
  | "draft"
  | "issued"
  | "signed"
  | "expired"
  | "cancelled";

export interface ContractClauseItem {
  id: string;
  title_ar: string;
  body_ar: string;
}

export interface ContractModuleScopeItem {
  module_key: string;
  title_ar: string;
  branch_names: string[];
  all_branches: boolean;
}

export interface PlatformSubscriptionContractRecord {
  id: string;
  contract_number: string;
  verification_code: string;
  tenant_id: string;
  plan_id: string | null;
  status: SubscriptionContractStatus;
  title_ar: string;
  issue_date: string;
  start_date: string;
  end_date: string | null;
  billing_cycle: "monthly" | "annual";
  currency_code: string;
  setup_fee: number;
  recurring_amount: number;
  discount_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  provider_snapshot: Record<string, unknown>;
  client_snapshot: Record<string, unknown>;
  scope_snapshot: {
    plan_name_ar?: string;
    max_branches?: number;
    max_users?: number;
    branches?: Array<{ code: string; name_ar: string; location?: string | null }>;
    modules?: ContractModuleScopeItem[];
  };
  clauses: ContractClauseItem[];
  special_terms: string | null;
  provider_signatory_name: string | null;
  provider_signatory_title: string | null;
  client_signatory_name: string | null;
  client_signatory_title: string | null;
  signed_at: string | null;
  created_at: string;
  updated_at: string;
  tenant_name?: string;
}

export interface PlatformTenantCockpitMember {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role_id: string;
  role_code: string;
  role_name_ar: string;
  branch_scope: BranchScope;
  default_branch_id: string | null;
  assigned_branch_ids: string[];
  status: "invited" | "active" | "suspended";
  created_at: string;
}

export interface PlatformTenantCockpitRole {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  name_ar: string;
  description_ar: string | null;
  is_system: boolean;
  permissions: string[];
}

export interface PlatformTenantCockpitData {
  tenant: TenantRecord;
  legal_entities: LegalEntityRecord[];
  branches: BranchRecord[];
  entitlements: TenantModuleEntitlementRecord[];
  members: PlatformTenantCockpitMember[];
  invitations: TenantInvitationRecord[];
  roles: PlatformTenantCockpitRole[];
  all_permissions: PermissionRecord[];
  contracts: PlatformSubscriptionContractRecord[];
  subscription_events: SubscriptionEventRecord[];
  provider_profile: PlatformProviderProfile | null;
}

export interface ProvisionCompleteTenantInput {
  name: string;
  legal_name?: string;
  slug: string;
  plan_id?: string;
  plan_code?: string;
  subscription_status: SubscriptionStatus;
  billing_cycle: "monthly" | "annual";
  currency_code: string;
  max_branches: number;
  max_users: number;
  locked_price_egp?: number | null;
  trial_days?: number;
  logo_url?: string;
  tax_registration_number?: string;
  commercial_register?: string;
  tax_activity_code?: string;
  eta_environment?: "disabled" | "preprod" | "production";
  representative_name?: string;
  representative_title?: string;
  company_address?: string;
  billing_email?: string;
  billing_phone?: string;
  branches: Array<{ code?: string; name: string; name_ar?: string; location?: string }>;
  enabled_modules?: string[];
  admin_email?: string;
  admin_full_name?: string;
  admin_password?: string;
}
