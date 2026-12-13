-- ============================================================================
-- MK ERP — Enterprise Wave 7: Complete Business Suite Modules (Odoo Parity)
-- Migration 0069:
--   1. Subscriptions & Recurring Contracts (customer_subscription_plans, customer_subscriptions)
--   2. Documents & Digital Archive (erp_document_folders, erp_documents)
--   3. Knowledge Base & SOPs (knowledge_articles)
--   4. Electronic Signatures & Public Portal (esign_requests + SHA-256 RPCs)
--   5. Maintenance & Equipment Management (maintenance_equipment, maintenance_requests)
--   6. Quality Management & CAPA (quality_checks)
--   7. Marketing Campaigns & ROI (marketing_campaigns)
--   + Permissions, Role Backfills, Module Entitlements & Updated Provisioner
-- ============================================================================

-- 1. Register Wave 7 Permissions (15 granular keys)
insert into public.permissions (key, module, description, description_ar)
values
  ('subscriptions.read', 'subscriptions', 'View customer subscription plans and recurring contracts', 'عرض خطط وعقود الاشتراكات الدورية'),
  ('subscriptions.manage', 'subscriptions', 'Create and manage recurring subscription plans and contracts', 'إنشاء وإدارة خطط وعقود الاشتراكات الدورية'),
  ('subscriptions.bill', 'subscriptions', 'Generate recurring sales invoices from active subscriptions', 'إصدار فواتير المبيعات الدورية من عقود الاشتراكات'),
  ('documents.read', 'documents', 'Browse digital document folders, archive files, and attachments', 'استعراض المجلدات والأرشيف الرقمي للمستندات'),
  ('documents.manage', 'documents', 'Create folders, upload/register documents, and archive files', 'إنشاء مجلدات ورفع وتصنيف وأرشفة المستندات'),
  ('knowledge.read', 'knowledge', 'Read internal company knowledge base articles and SOPs', 'قراءة مقالات قاعدة المعرفة وأدلة التشغيل'),
  ('knowledge.manage', 'knowledge', 'Create, edit, pin, and delete knowledge base articles', 'إنشاء وتعديل وتثبيت وحذف مقالات المعرفة'),
  ('esign.read', 'esign', 'View e-signature requests and signed verification certificates', 'عرض طلبات التوقيع الإلكتروني وشهادات التحقق'),
  ('esign.manage', 'esign', 'Create and manage electronic signature requests and links', 'إنشاء وإدارة طلبات وروابط التوقيع الإلكتروني'),
  ('maintenance.read', 'maintenance', 'View equipment registry and preventive/corrective maintenance requests', 'عرض سجل المعدات وطلبات الصيانة الوقائية والعلاجية'),
  ('maintenance.manage', 'maintenance', 'Register equipment, schedule preventive maintenance, and close repair orders', 'تسجيل المعدات وإدارة أوامر الصيانة وحساب التكاليف'),
  ('quality.read', 'quality', 'View quality inspection checks and CAPA logs', 'عرض فحوصات الجودة وسجلات الإجراءات التصحيحية'),
  ('quality.manage', 'quality', 'Create and evaluate quality inspections across receiving, production, and finished goods', 'إنشاء وتقييم فحوصات الجودة واعتماد النتائج'),
  ('marketing.read', 'marketing', 'View marketing campaigns, audience counts, and ROI metrics', 'عرض الحملات التسويقية ومؤشرات العائد على الإنفاق'),
  ('marketing.manage', 'marketing', 'Create, launch, and track multi-channel marketing campaigns', 'إنشاء وإطلاق ومتابعة نتائج الحملات التسويقية')
on conflict (key) do nothing;

-- 2. Backfill Existing Tenant Roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in (
    'subscriptions.read', 'subscriptions.manage', 'subscriptions.bill',
    'documents.read', 'documents.manage',
    'knowledge.read', 'knowledge.manage',
    'esign.read', 'esign.manage',
    'maintenance.read', 'maintenance.manage',
    'quality.read', 'quality.manage',
    'marketing.read', 'marketing.manage'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'branch_accountant'
  and p.key in (
    'subscriptions.read', 'subscriptions.manage',
    'documents.read', 'documents.manage',
    'knowledge.read',
    'esign.read',
    'maintenance.read', 'maintenance.manage',
    'quality.read', 'quality.manage',
    'marketing.read'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'sales_member'
  and p.key in (
    'subscriptions.read', 'subscriptions.manage', 'subscriptions.bill',
    'documents.read',
    'knowledge.read',
    'esign.read', 'esign.manage',
    'marketing.read', 'marketing.manage'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key in (
    'subscriptions.read', 'documents.read', 'knowledge.read', 'esign.read',
    'maintenance.read', 'quality.read', 'marketing.read'
  )
on conflict (role_id, permission_key) do nothing;

-- 3. Module Entitlements & Subscription Plans Alignment
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.tenant_module_entitlements'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%module_key%'
  loop
    execute format('alter table public.tenant_module_entitlements drop constraint %I', v_con.conname);
  end loop;
end $$;

update public.subscription_plans
set allowed_modules = array(
  select distinct m
  from unnest(
    array_cat(
      coalesce(allowed_modules, array[]::text[]),
      array['subscriptions', 'documents', 'knowledge', 'esign', 'maintenance', 'quality', 'marketing']
    )
  ) as m
)
where not (coalesce(allowed_modules, array[]::text[]) @> array['subscriptions', 'documents', 'knowledge', 'esign', 'maintenance', 'quality', 'marketing']);

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, mk.module_key, true
from public.tenants t
cross join (
  values
    ('subscriptions'),
    ('documents'),
    ('knowledge'),
    ('esign'),
    ('maintenance'),
    ('quality'),
    ('marketing')
) as mk(module_key)
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 4. Wave 7 Multi-Tenant Tables
create table if not exists public.customer_subscription_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'quarterly', 'annual')),
  unit_price numeric(18, 4) not null default 0 check (unit_price >= 0),
  currency_code text not null default 'EGP',
  tax_rate numeric(6, 2) not null default 14 check (tax_rate between 0 and 100),
  service_item_id uuid references public.items(id) on delete set null,
  revenue_gl_account_id uuid references public.accounts(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists idx_cust_sub_plans_tenant
  on public.customer_subscription_plans (tenant_id, is_active);

create table if not exists public.customer_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  subscription_number text not null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  plan_id uuid references public.customer_subscription_plans(id) on delete set null,
  title_ar text not null,
  billing_interval text not null default 'monthly' check (billing_interval in ('monthly', 'quarterly', 'annual')),
  qty numeric(18, 4) not null default 1 check (qty > 0),
  unit_price numeric(18, 4) not null default 0 check (unit_price >= 0),
  tax_rate numeric(6, 2) not null default 14 check (tax_rate between 0 and 100),
  currency_code text not null default 'EGP',
  receivable_gl_account_id uuid references public.accounts(id) on delete set null,
  revenue_gl_account_id uuid references public.accounts(id) on delete set null,
  service_item_id uuid references public.items(id) on delete set null,
  start_date date not null default current_date,
  next_billing_date date not null default current_date,
  end_date date,
  auto_renew boolean not null default true,
  status text not null default 'active' check (status in ('draft', 'active', 'paused', 'cancelled', 'expired')),
  last_billed_at timestamptz,
  last_sales_invoice_id uuid references public.sales_invoices(id) on delete set null,
  total_invoiced_count integer not null default 0,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, subscription_number)
);

create index if not exists idx_cust_subs_tenant_status
  on public.customer_subscriptions (tenant_id, status, next_billing_date asc);

create table if not exists public.erp_document_folders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name_ar text not null,
  name_en text,
  color text not null default 'teal',
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name_ar)
);

create index if not exists idx_erp_doc_folders_tenant
  on public.erp_document_folders (tenant_id, name_ar);

create table if not exists public.erp_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  folder_id uuid references public.erp_document_folders(id) on delete set null,
  document_code text not null,
  title_ar text not null,
  file_name text not null,
  mime_type text not null default 'application/pdf',
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  external_url text,
  tags text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'archived')),
  notes text,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, document_code)
);

create index if not exists idx_erp_documents_tenant_folder
  on public.erp_documents (tenant_id, folder_id, status, created_at desc);

create table if not exists public.knowledge_articles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  article_code text not null,
  title_ar text not null,
  category text not null default 'sop' check (category in ('sop', 'finance_policy', 'hr_guide', 'sales_playbook', 'it_manual', 'general')),
  summary text,
  content_md text not null,
  is_pinned boolean not null default false,
  is_published boolean not null default true,
  author_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, article_code)
);

create index if not exists idx_knowledge_articles_tenant
  on public.knowledge_articles (tenant_id, is_pinned desc, updated_at desc);

create table if not exists public.esign_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  request_number text not null,
  document_title text not null,
  document_body text not null,
  document_url text,
  linked_document_id uuid references public.erp_documents(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  signer_name text not null,
  signer_email text,
  signer_phone text,
  signer_role_title text,
  public_token text not null unique,
  status text not null default 'pending' check (status in ('pending', 'signed', 'declined', 'expired', 'cancelled')),
  expires_at timestamptz not null,
  signed_at timestamptz,
  signature_typed_name text,
  signature_svg_data text,
  verification_hash text,
  decline_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, request_number)
);

create index if not exists idx_esign_requests_tenant_status
  on public.esign_requests (tenant_id, status, created_at desc);

create table if not exists public.maintenance_equipment (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  equipment_code text not null,
  name_ar text not null,
  category text not null default 'production_line' check (category in ('production_line', 'vehicle', 'hvac_power', 'it_hardware', 'other')),
  serial_number text,
  fixed_asset_id uuid references public.fixed_assets(id) on delete set null,
  work_center_id uuid references public.mrp_work_centers(id) on delete set null,
  maintenance_interval_days integer not null default 90 check (maintenance_interval_days > 0),
  last_maintenance_date date,
  next_maintenance_date date,
  status text not null default 'operational' check (status in ('operational', 'under_maintenance', 'out_of_service')),
  notes text,
  created_at timestamptz not null default now(),
  unique (tenant_id, equipment_code)
);

create index if not exists idx_maintenance_equipment_tenant
  on public.maintenance_equipment (tenant_id, status, next_maintenance_date asc);

create table if not exists public.maintenance_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  request_number text not null,
  equipment_id uuid not null references public.maintenance_equipment(id) on delete cascade,
  maintenance_type text not null default 'preventive' check (maintenance_type in ('preventive', 'corrective', 'emergency')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'critical')),
  subject text not null,
  description text,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  scheduled_date date not null default current_date,
  completed_at timestamptz,
  downtime_hours numeric(8, 2) not null default 0 check (downtime_hours >= 0),
  spare_parts_cost numeric(18, 4) not null default 0 check (spare_parts_cost >= 0),
  status text not null default 'new' check (status in ('new', 'in_progress', 'repaired', 'scrap')),
  resolution_notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, request_number)
);

create index if not exists idx_maintenance_requests_tenant_status
  on public.maintenance_requests (tenant_id, status, priority, scheduled_date asc);

create table if not exists public.quality_checks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  check_number text not null,
  check_stage text not null default 'incoming_shipment' check (check_stage in ('incoming_shipment', 'in_process_mfg', 'final_product', 'return_inspection')),
  item_id uuid references public.items(id) on delete set null,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  reference_doc text,
  sample_size numeric(18, 4) not null default 1 check (sample_size > 0),
  passed_qty numeric(18, 4) not null default 0 check (passed_qty >= 0),
  failed_qty numeric(18, 4) not null default 0 check (failed_qty >= 0),
  result text not null default 'pending' check (result in ('pending', 'pass', 'conditional', 'fail')),
  defect_category text,
  corrective_action text,
  inspector_employee_id uuid references public.employees(id) on delete set null,
  inspected_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, check_number)
);

create index if not exists idx_quality_checks_tenant_result
  on public.quality_checks (tenant_id, result, created_at desc);

create table if not exists public.marketing_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  campaign_code text not null,
  name_ar text not null,
  channel text not null default 'whatsapp' check (channel in ('email', 'whatsapp', 'sms', 'social')),
  target_segment text not null default 'all_customers' check (target_segment in ('all_customers', 'vip_customers', 'crm_leads', 'inactive_customers')),
  subject_or_headline text,
  message_template text not null,
  budget_amount numeric(18, 4) not null default 0 check (budget_amount >= 0),
  spent_amount numeric(18, 4) not null default 0 check (spent_amount >= 0),
  audience_count integer not null default 0,
  sent_count integer not null default 0,
  conversions_count integer not null default 0,
  attributed_revenue numeric(18, 4) not null default 0 check (attributed_revenue >= 0),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'running', 'completed', 'paused')),
  launched_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, campaign_code)
);

create index if not exists idx_marketing_campaigns_tenant_status
  on public.marketing_campaigns (tenant_id, status, created_at desc);

-- Seed default folders for existing tenants
insert into public.erp_document_folders (tenant_id, name_ar, name_en, color, description)
select t.id, f.name_ar, f.name_en, f.color, f.description
from public.tenants t
cross join (
  values
    ('العقود والاتفاقيات', 'Contracts & Agreements', 'plum', 'عقود العملاء والموردين والاتفاقيات القانونية'),
    ('الفواتير والمستندات المالية', 'Financial Documents', 'teal', 'الفواتير المعتمدة ومرفقات التسويات والبنوك'),
    ('الموارد البشرية', 'HR & Personnel', 'amber', 'ملفات الموظفين والهويات وعقود العمل'),
    ('الضرائب والفاتورة الإلكترونية', 'Tax & ETA Compliance', 'sky', 'الإقرارات الضريبية ومستندات مصلحة الضرائب')
) as f(name_ar, name_en, color, description)
on conflict (tenant_id, name_ar) do nothing;

-- 5. Strict RLS + FORCE RLS on all 10 tables
alter table public.customer_subscription_plans enable row level security;
alter table public.customer_subscription_plans force row level security;

alter table public.customer_subscriptions enable row level security;
alter table public.customer_subscriptions force row level security;

alter table public.erp_document_folders enable row level security;
alter table public.erp_document_folders force row level security;

alter table public.erp_documents enable row level security;
alter table public.erp_documents force row level security;

alter table public.knowledge_articles enable row level security;
alter table public.knowledge_articles force row level security;

alter table public.esign_requests enable row level security;
alter table public.esign_requests force row level security;

alter table public.maintenance_equipment enable row level security;
alter table public.maintenance_equipment force row level security;

alter table public.maintenance_requests enable row level security;
alter table public.maintenance_requests force row level security;

alter table public.quality_checks enable row level security;
alter table public.quality_checks force row level security;

alter table public.marketing_campaigns enable row level security;
alter table public.marketing_campaigns force row level security;

drop policy if exists customer_subscription_plans_read on public.customer_subscription_plans;
create policy customer_subscription_plans_read on public.customer_subscription_plans
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'subscriptions.read'));

drop policy if exists customer_subscriptions_read on public.customer_subscriptions;
create policy customer_subscriptions_read on public.customer_subscriptions
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'subscriptions.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists erp_document_folders_read on public.erp_document_folders;
create policy erp_document_folders_read on public.erp_document_folders
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'documents.read'));

drop policy if exists erp_documents_read on public.erp_documents;
create policy erp_documents_read on public.erp_documents
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'documents.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists knowledge_articles_read on public.knowledge_articles;
create policy knowledge_articles_read on public.knowledge_articles
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'knowledge.read'));

drop policy if exists esign_requests_read on public.esign_requests;
create policy esign_requests_read on public.esign_requests
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'esign.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists maintenance_equipment_read on public.maintenance_equipment;
create policy maintenance_equipment_read on public.maintenance_equipment
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'maintenance.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists maintenance_requests_read on public.maintenance_requests;
create policy maintenance_requests_read on public.maintenance_requests
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'maintenance.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists quality_checks_read on public.quality_checks;
create policy quality_checks_read on public.quality_checks
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'quality.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists marketing_campaigns_read on public.marketing_campaigns;
create policy marketing_campaigns_read on public.marketing_campaigns
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'marketing.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

grant select on public.customer_subscription_plans to authenticated;
grant select on public.customer_subscriptions to authenticated;
grant select on public.erp_document_folders to authenticated;
grant select on public.erp_documents to authenticated;
grant select on public.knowledge_articles to authenticated;
grant select on public.esign_requests to authenticated;
grant select on public.maintenance_equipment to authenticated;
grant select on public.maintenance_requests to authenticated;
grant select on public.quality_checks to authenticated;
grant select on public.marketing_campaigns to authenticated;

-- 6. Update provision_tenant_defaults to preserve Wave 1-6 AND include Wave 7 permissions, modules & folders
create or replace function public.provision_tenant_defaults(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_role_id uuid;
  v_chief_acc_role_id uuid;
  v_branch_acc_role_id uuid;
  v_sales_role_id uuid;
  v_auditor_role_id uuid;
  v_base_curr text;
  v_base_name_ar text;
begin
  insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
  values
    (p_tenant_id, 'tenant_admin', 'Tenant Administrator', 'مدير الشركة', 'صلاحية كاملة لإدارة إعدادات الشركة والفروع والمستخدمين والأدوار داخل نطاق الشركة فقط.', true),
    (p_tenant_id, 'chief_accountant', 'Chief Accountant', 'رئيس الحسابات', 'إشراف مالي ومحاسبي كامل على كافة الوحدات والتقارير المالية والاعتمادات.', true),
    (p_tenant_id, 'branch_accountant', 'Branch Accountant', 'محاسب فرع', 'إعداد مسودات القيود والسندات والمصروفات ومتابعة الخزينة والمخزون ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ المبيعات ونقاط البيع وإدارة العملاء ضمن الفروع المخصصة له.', true),
    (p_tenant_id, 'auditor', 'Internal Auditor', 'مراجع داخلي', 'صلاحية قراءة ومراجعة القيود والسندات والتقارير الختامية وسجل التدقيق.', true)
  on conflict (tenant_id, code) do nothing;

  select id into v_admin_role_id from public.roles where tenant_id = p_tenant_id and code = 'tenant_admin';
  select id into v_chief_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'chief_accountant';
  select id into v_branch_acc_role_id from public.roles where tenant_id = p_tenant_id and code = 'branch_accountant';
  select id into v_sales_role_id from public.roles where tenant_id = p_tenant_id and code = 'sales_member';
  select id into v_auditor_role_id from public.roles where tenant_id = p_tenant_id and code = 'auditor';

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_admin_role_id, p.key from public.permissions p
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_chief_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'accounting.access', 'treasury.access', 'reports.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.manage', 'accounting.coa.import', 'accounting.coa.export', 'accounting.coa.template.manage',
    'accounting.cost_centers.read', 'accounting.cost_centers.manage',
    'accounting.fiscal.read', 'accounting.fiscal.manage', 'accounting.fiscal.reopen',
    'accounting.fx.manage',
    'accounting.assets.read', 'accounting.assets.manage', 'accounting.assets.depreciate',
    'accounting.budgets.read', 'accounting.budgets.manage',
    'accounting.journals.read', 'accounting.journals.create',
    'accounting.journals.approve', 'accounting.journals.post', 'accounting.journals.reverse',
    'accounting.reports.read',
    'treasury.read', 'treasury.accounts.manage',
    'treasury.vouchers.read', 'treasury.vouchers.create',
    'treasury.vouchers.approve', 'treasury.vouchers.post', 'treasury.vouchers.reverse',
    'treasury.reconcile',
    'customers.read', 'customers.manage', 'suppliers.read', 'suppliers.manage', 'parties.opening_balance',
    'inventory.read', 'inventory.items.manage', 'inventory.warehouses.manage', 'inventory.movements.post', 'inventory.stocktake.approve',
    'manufacturing.read', 'manufacturing.manage', 'manufacturing.post',
    'automations.read', 'automations.manage',
    'projects.read', 'projects.manage', 'projects.bill',
    'support.read', 'support.manage',
    'integrations.read', 'integrations.manage', 'integrations.dispatch',
    'subscriptions.read', 'subscriptions.manage', 'subscriptions.bill',
    'documents.read', 'documents.manage',
    'knowledge.read', 'knowledge.manage',
    'esign.read', 'esign.manage',
    'maintenance.read', 'maintenance.manage',
    'quality.read', 'quality.manage',
    'marketing.read', 'marketing.manage',
    'taxes.manage', 'eta.manage', 'eta.submit',
    'sales.read', 'sales.create', 'sales.post', 'sales.reverse', 'sales.orders.manage',
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse', 'purchases.orders.manage',
    'pos.access', 'pos.terminals.manage', 'pos.shifts.manage', 'pos.checkout', 'pos.discount.override', 'pos.void',
    'expenses.read', 'expenses.create', 'expenses.approve', 'expenses.post', 'expenses.reverse', 'expenses.claims.manage',
    'hr.read', 'hr.manage',
    'hr.attendance.read', 'hr.attendance.manage',
    'hr.payroll.read', 'hr.payroll.manage', 'hr.payroll.post',
    'crm.read', 'crm.manage', 'crm.convert',
    'ai.access', 'ai.financial_analyst', 'ai.documents.review'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.assets.read', 'accounting.budgets.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read',
    'inventory.read', 'manufacturing.read', 'manufacturing.manage', 'automations.read',
    'projects.read', 'projects.manage', 'support.read', 'support.manage',
    'integrations.read', 'integrations.dispatch',
    'subscriptions.read', 'subscriptions.manage',
    'documents.read', 'documents.manage',
    'knowledge.read', 'esign.read',
    'maintenance.read', 'maintenance.manage',
    'quality.read', 'quality.manage',
    'marketing.read',
    'sales.read', 'purchases.read', 'eta.submit',
    'expenses.read', 'expenses.create', 'expenses.claims.manage',
    'pos.access', 'pos.shifts.manage',
    'hr.read', 'hr.attendance.read', 'hr.attendance.manage', 'hr.payroll.read', 'hr.payroll.manage',
    'crm.read', 'ai.access'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage',
    'inventory.read', 'sales.read', 'sales.create', 'sales.orders.manage',
    'pos.access', 'pos.shifts.manage', 'pos.checkout',
    'projects.read', 'support.read', 'support.manage',
    'integrations.read', 'integrations.dispatch',
    'subscriptions.read', 'subscriptions.manage', 'subscriptions.bill',
    'documents.read', 'knowledge.read',
    'esign.read', 'esign.manage',
    'marketing.read', 'marketing.manage',
    'crm.read', 'crm.manage', 'crm.convert', 'ai.access'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'reports.export',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.assets.read', 'accounting.budgets.read',
    'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read',
    'inventory.read', 'manufacturing.read', 'automations.read',
    'projects.read', 'support.read', 'integrations.read',
    'subscriptions.read', 'documents.read', 'knowledge.read', 'esign.read',
    'maintenance.read', 'quality.read', 'marketing.read',
    'sales.read', 'purchases.read',
    'expenses.read', 'hr.read', 'hr.attendance.read', 'hr.payroll.read', 'pos.access',
    'crm.read', 'ai.access', 'ai.financial_analyst'
  )
  on conflict (role_id, permission_key) do nothing;

  select upper(coalesce(nullif(t.currency_code, ''), 'EGP'))
    into v_base_curr
  from public.tenants t where t.id = p_tenant_id;

  v_base_curr := coalesce(v_base_curr, 'EGP');
  v_base_name_ar := case v_base_curr
    when 'EGP' then 'جنيه مصري'
    when 'SAR' then 'ريال سعودي'
    when 'AED' then 'درهم إماراتي'
    when 'USD' then 'دولار أمريكي'
    else v_base_curr
  end;

  insert into public.currencies (
    tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active
  )
  values (p_tenant_id, v_base_curr, v_base_name_ar, v_base_curr, v_base_curr, 2, true, true)
  on conflict on constraint uq_currencies_tenant_code do nothing;

  insert into public.currencies (
    tenant_id, code, name_ar, name_en, symbol, decimal_places, is_base, is_active
  )
  select p_tenant_id, c.code, c.name_ar, c.name_en, c.symbol, 2, false, true
  from (
    values
      ('EGP', 'جنيه مصري', 'Egyptian Pound', 'EGP'),
      ('USD', 'دولار أمريكي', 'US Dollar', '$'),
      ('EUR', 'يورو', 'Euro', '€'),
      ('SAR', 'ريال سعودي', 'Saudi Riyal', 'SAR')
  ) as c(code, name_ar, name_en, symbol)
  where c.code <> v_base_curr
  on conflict on constraint uq_currencies_tenant_code do nothing;

  insert into public.units_of_measure (tenant_id, code, name_ar, name_en, conversion_factor, is_active)
  values
    (p_tenant_id, 'PCS', 'قطعة', 'Piece', 1.000000, true),
    (p_tenant_id, 'DOZ', 'دستة (12)', 'Dozen', 12.000000, true),
    (p_tenant_id, 'BOX', 'كرتونة (24)', 'Carton', 24.000000, true)
  on conflict on constraint uq_uom_tenant_code do nothing;

  insert into public.hr_leave_types (tenant_id, code, name_ar, name_en, is_paid, annual_allowance_days)
  values
    (p_tenant_id, 'ANNUAL', 'إجازة سنوية', 'Annual Leave', true, 21.00),
    (p_tenant_id, 'SICK', 'إجازة مرضية', 'Sick Leave', true, 15.00),
    (p_tenant_id, 'EMERGENCY', 'إجازة عارضة', 'Casual / Emergency Leave', true, 6.00),
    (p_tenant_id, 'UNPAID', 'إجازة بدون راتب', 'Unpaid Leave', false, 30.00)
  on conflict (tenant_id, code) do nothing;

  perform public.provision_tenant_module_entitlements(p_tenant_id);

  insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
  select p_tenant_id, mk.module_key, true
  from (
    values
      ('subscriptions'), ('documents'), ('knowledge'),
      ('esign'), ('maintenance'), ('quality'), ('marketing')
  ) as mk(module_key)
  on conflict (tenant_id, module_key) do nothing;

  if not exists (
    select 1 from public.erp_document_folders where tenant_id = p_tenant_id
  ) then
    insert into public.erp_document_folders (tenant_id, name_ar, name_en, color, description)
    values
      (p_tenant_id, 'العقود والاتفاقيات', 'Contracts & Agreements', 'plum', 'عقود العملاء والموردين والاتفاقيات القانونية'),
      (p_tenant_id, 'الفواتير والمستندات المالية', 'Financial Documents', 'teal', 'الفواتير المعتمدة ومرفقات التسويات والبنوك'),
      (p_tenant_id, 'الموارد البشرية', 'HR & Personnel', 'amber', 'ملفات الموظفين والهويات وعقود العمل'),
      (p_tenant_id, 'الضرائب والفاتورة الإلكترونية', 'Tax & ETA Compliance', 'sky', 'الإقرارات الضريبية ومستندات مصلحة الضرائب')
    on conflict (tenant_id, name_ar) do nothing;
  end if;

  perform public.provision_crm_defaults(p_tenant_id);
end;
$$;

-- ============================================================================
-- 7. Wave 7 RPCs
-- ============================================================================

-- 7.1 Subscriptions & Recurring Contracts
create or replace function public.upsert_customer_subscription_plan(
  p_tenant_id uuid,
  p_plan_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_billing_interval text default 'monthly',
  p_unit_price numeric default 0,
  p_tax_rate numeric default 14,
  p_service_item_id uuid default null,
  p_revenue_gl_account_id uuid default null,
  p_is_active boolean default true
)
returns public.customer_subscription_plans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name_ar, ''));
  v_curr text := 'EGP';
  v_row public.customer_subscription_plans%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'subscriptions.manage') then
    raise exception 'Unauthorized: subscriptions.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then
    raise exception 'Plan Arabic name is required.' using errcode = '22023';
  end if;
  if p_billing_interval not in ('monthly', 'quarterly', 'annual') then
    raise exception 'Invalid billing_interval.' using errcode = '22023';
  end if;

  if v_code = '' then
    v_code := 'PLAN-' || upper(substr(gen_random_uuid()::text, 1, 6));
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_curr
  from public.tenants where id = p_tenant_id;

  if p_plan_id is not null then
    update public.customer_subscription_plans
    set
      code = v_code,
      name_ar = v_name,
      name_en = nullif(trim(coalesce(p_name_en, '')), ''),
      billing_interval = p_billing_interval,
      unit_price = greatest(0, round(coalesce(p_unit_price, 0), 4)),
      tax_rate = least(100, greatest(0, coalesce(p_tax_rate, 14))),
      service_item_id = p_service_item_id,
      revenue_gl_account_id = p_revenue_gl_account_id,
      is_active = coalesce(p_is_active, true)
    where id = p_plan_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'Subscription plan not found.' using errcode = 'P0002';
    end if;
  else
    insert into public.customer_subscription_plans (
      tenant_id, code, name_ar, name_en, billing_interval, unit_price, currency_code,
      tax_rate, service_item_id, revenue_gl_account_id, is_active
    )
    values (
      p_tenant_id, v_code, v_name, nullif(trim(coalesce(p_name_en, '')), ''),
      p_billing_interval, greatest(0, round(coalesce(p_unit_price, 0), 4)), v_curr,
      least(100, greatest(0, coalesce(p_tax_rate, 14))),
      p_service_item_id, p_revenue_gl_account_id, coalesce(p_is_active, true)
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.upsert_customer_subscription(
  p_tenant_id uuid,
  p_subscription_id uuid default null,
  p_customer_id uuid default null,
  p_plan_id uuid default null,
  p_branch_id uuid default null,
  p_title_ar text default null,
  p_billing_interval text default 'monthly',
  p_qty numeric default 1,
  p_unit_price numeric default 0,
  p_tax_rate numeric default 14,
  p_receivable_gl_account_id uuid default null,
  p_revenue_gl_account_id uuid default null,
  p_service_item_id uuid default null,
  p_start_date date default current_date,
  p_next_billing_date date default current_date,
  p_auto_renew boolean default true,
  p_notes text default null
)
returns public.customer_subscriptions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := trim(coalesce(p_title_ar, ''));
  v_curr text := 'EGP';
  v_sub_num text;
  v_row public.customer_subscriptions%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'subscriptions.manage') then
    raise exception 'Unauthorized: subscriptions.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_customer_id is null then
    raise exception 'Customer is required.' using errcode = '22023';
  end if;
  if char_length(v_title) < 2 then
    raise exception 'Subscription contract title is required.' using errcode = '22023';
  end if;
  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;
  if p_billing_interval not in ('monthly', 'quarterly', 'annual') then
    raise exception 'Invalid billing interval.' using errcode = '22023';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_curr
  from public.tenants where id = p_tenant_id;

  if p_subscription_id is not null then
    update public.customer_subscriptions
    set
      branch_id = p_branch_id,
      customer_id = p_customer_id,
      plan_id = p_plan_id,
      title_ar = v_title,
      billing_interval = p_billing_interval,
      qty = greatest(0.01, coalesce(p_qty, 1)),
      unit_price = greatest(0, round(coalesce(p_unit_price, 0), 4)),
      tax_rate = least(100, greatest(0, coalesce(p_tax_rate, 14))),
      receivable_gl_account_id = p_receivable_gl_account_id,
      revenue_gl_account_id = p_revenue_gl_account_id,
      service_item_id = p_service_item_id,
      start_date = coalesce(p_start_date, start_date),
      next_billing_date = coalesce(p_next_billing_date, next_billing_date),
      auto_renew = coalesce(p_auto_renew, true),
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      updated_at = now()
    where id = p_subscription_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'Subscription contract not found.' using errcode = 'P0002';
    end if;
  else
    v_sub_num := format('SUB-%s-%s', to_char(now(), 'YYYYMM'), upper(substr(gen_random_uuid()::text, 1, 5)));
    insert into public.customer_subscriptions (
      tenant_id, branch_id, subscription_number, customer_id, plan_id, title_ar,
      billing_interval, qty, unit_price, tax_rate, currency_code,
      receivable_gl_account_id, revenue_gl_account_id, service_item_id,
      start_date, next_billing_date, auto_renew, status, notes, created_by
    )
    values (
      p_tenant_id, p_branch_id, v_sub_num, p_customer_id, p_plan_id, v_title,
      p_billing_interval, greatest(0.01, coalesce(p_qty, 1)), greatest(0, round(coalesce(p_unit_price, 0), 4)),
      least(100, greatest(0, coalesce(p_tax_rate, 14))), v_curr,
      p_receivable_gl_account_id, p_revenue_gl_account_id, p_service_item_id,
      coalesce(p_start_date, current_date), coalesce(p_next_billing_date, current_date),
      coalesce(p_auto_renew, true), 'active', nullif(trim(coalesce(p_notes, '')), ''), v_actor
    )
    returning * into v_row;

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, p_branch_id, v_actor, 'tenant', 'subscriptions.contract_created',
      'customer_subscription', v_row.id,
      jsonb_build_object('subscription_number', v_row.subscription_number, 'unit_price', v_row.unit_price)
    );
  end if;

  return v_row;
end;
$$;

create or replace function public.update_customer_subscription_status(
  p_subscription_id uuid,
  p_status text
)
returns public.customer_subscriptions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sub public.customer_subscriptions%rowtype;
  v_updated public.customer_subscriptions%rowtype;
begin
  select * into v_sub from public.customer_subscriptions where id = p_subscription_id for update;
  if not found then
    raise exception 'Subscription contract not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_sub.tenant_id, 'subscriptions.manage') then
    raise exception 'Unauthorized: subscriptions.manage permission required.' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'active', 'paused', 'cancelled', 'expired') then
    raise exception 'Invalid subscription status.' using errcode = '22023';
  end if;

  update public.customer_subscriptions
  set status = p_status, updated_at = now()
  where id = p_subscription_id
  returning * into v_updated;

  return v_updated;
end;
$$;

create or replace function public.generate_customer_subscription_invoice(
  p_subscription_id uuid,
  p_invoice_date date default current_date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sub public.customer_subscriptions%rowtype;
  v_plan public.customer_subscription_plans%rowtype;
  v_cust public.customers%rowtype;
  v_ar_gl uuid;
  v_sales_gl uuid;
  v_item_id uuid;
  v_inv_id uuid;
  v_next_date date;
  v_due_date date;
begin
  select * into v_sub from public.customer_subscriptions where id = p_subscription_id for update;
  if not found then
    raise exception 'Subscription contract not found.' using errcode = 'P0002';
  end if;

  if v_actor is null
     or not public.has_tenant_permission(v_sub.tenant_id, 'subscriptions.bill')
     or not public.has_tenant_permission(v_sub.tenant_id, 'sales.create')
  then
    raise exception 'Unauthorized: subscriptions.bill and sales.create required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_sub.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if v_sub.status <> 'active' then
    raise exception 'Only active subscription contracts can generate recurring invoices.' using errcode = '22023';
  end if;

  if v_sub.plan_id is not null then
    select * into v_plan from public.customer_subscription_plans where id = v_sub.plan_id;
  end if;
  select * into v_cust from public.customers where id = v_sub.customer_id and tenant_id = v_sub.tenant_id;

  v_ar_gl := coalesce(v_sub.receivable_gl_account_id, v_cust.receivable_gl_account_id);
  if v_ar_gl is null then
    select a.id into v_ar_gl
    from public.accounts a
    where a.tenant_id = v_sub.tenant_id and a.account_type_code = 'asset' and a.is_active = true and a.is_postable = true
    order by a.account_code asc limit 1;
  end if;

  v_sales_gl := coalesce(v_sub.revenue_gl_account_id, v_plan.revenue_gl_account_id);
  if v_sales_gl is null then
    select a.id into v_sales_gl
    from public.accounts a
    where a.tenant_id = v_sub.tenant_id and a.account_type_code = 'revenue' and a.is_active = true and a.is_postable = true
    order by a.account_code asc limit 1;
  end if;

  if v_ar_gl is null or v_sales_gl is null then
    raise exception 'Receivable and Sales Revenue GL accounts are required.' using errcode = '22023';
  end if;

  v_item_id := coalesce(v_sub.service_item_id, v_plan.service_item_id);
  if v_item_id is null then
    select i.id into v_item_id
    from public.items i
    where i.tenant_id = v_sub.tenant_id and i.item_type = 'service' and i.is_active = true
    order by case when i.sku = 'SRV-SUB' then 0 else 1 end, i.sku asc
    limit 1;

    if v_item_id is null then
      insert into public.items (
        tenant_id, sku, name_ar, name_en, item_type,
        default_sale_price, default_purchase_cost, default_tax_rate,
        sales_gl_account_id, is_active
      )
      values (
        v_sub.tenant_id, 'SRV-SUB', 'اشتراك دوري وخدمات متكررة', 'Recurring Subscription Service', 'service',
        v_sub.unit_price, 0, v_sub.tax_rate, v_sales_gl, true
      )
      returning id into v_item_id;
    end if;
  end if;

  v_due_date := p_invoice_date + greatest(0, coalesce(v_cust.payment_terms_days, 14));

  insert into public.sales_invoices (
    tenant_id, document_type, payment_mode, invoice_date, due_date,
    customer_id, branch_id, warehouse_id,
    receivable_gl_account_id, sales_gl_account_id,
    currency_code, exchange_rate, reference_number, notes, created_by
  )
  values (
    v_sub.tenant_id, 'invoice', 'credit', p_invoice_date, v_due_date,
    v_sub.customer_id, coalesce(v_sub.branch_id, v_cust.branch_id), null,
    v_ar_gl, v_sales_gl,
    coalesce(nullif(v_sub.currency_code, ''), 'EGP'), 1, v_sub.subscription_number,
    format('فوترة اشتراك دوري %s — %s', v_sub.subscription_number, v_sub.title_ar),
    v_actor
  )
  returning id into v_inv_id;

  insert into public.sales_invoice_lines (
    tenant_id, sales_invoice_id, line_number, item_id, description,
    qty, unit_price, discount_amount, tax_rate
  )
  values (
    v_sub.tenant_id, v_inv_id, 1, v_item_id,
    format('%s (%s)', v_sub.title_ar, v_sub.subscription_number),
    v_sub.qty, v_sub.unit_price, 0, v_sub.tax_rate
  );

  v_next_date := case v_sub.billing_interval
    when 'annual' then (coalesce(v_sub.next_billing_date, p_invoice_date) + interval '1 year')::date
    when 'quarterly' then (coalesce(v_sub.next_billing_date, p_invoice_date) + interval '3 months')::date
    else (coalesce(v_sub.next_billing_date, p_invoice_date) + interval '1 month')::date
  end;

  update public.customer_subscriptions
  set
    next_billing_date = v_next_date,
    last_billed_at = now(),
    last_sales_invoice_id = v_inv_id,
    total_invoiced_count = total_invoiced_count + 1,
    updated_at = now()
  where id = v_sub.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_sub.tenant_id, v_sub.branch_id, v_actor, 'tenant', 'subscriptions.invoice_generated',
    'customer_subscription', v_sub.id,
    jsonb_build_object('subscription_number', v_sub.subscription_number, 'sales_invoice_id', v_inv_id, 'next_billing_date', v_next_date)
  );

  return v_inv_id;
end;
$$;

-- 7.2 Documents & Archive
create or replace function public.upsert_erp_document_folder(
  p_tenant_id uuid,
  p_name_ar text,
  p_color text default 'teal',
  p_description text default null
)
returns public.erp_document_folders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := trim(coalesce(p_name_ar, ''));
  v_row public.erp_document_folders%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'documents.manage') then
    raise exception 'Unauthorized: documents.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then
    raise exception 'Folder name is required.' using errcode = '22023';
  end if;

  insert into public.erp_document_folders (tenant_id, name_ar, color, description, created_by)
  values (p_tenant_id, v_name, coalesce(nullif(trim(p_color), ''), 'teal'), nullif(trim(coalesce(p_description, '')), ''), v_actor)
  on conflict (tenant_id, name_ar)
  do update set color = excluded.color, description = excluded.description
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.create_erp_document(
  p_tenant_id uuid,
  p_folder_id uuid default null,
  p_branch_id uuid default null,
  p_title_ar text default null,
  p_file_name text default null,
  p_mime_type text default 'application/pdf',
  p_file_size_bytes bigint default 0,
  p_external_url text default null,
  p_tags text[] default '{}',
  p_notes text default null
)
returns public.erp_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := trim(coalesce(p_title_ar, ''));
  v_fname text := trim(coalesce(p_file_name, ''));
  v_code text;
  v_row public.erp_documents%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'documents.manage') then
    raise exception 'Unauthorized: documents.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_title) < 2 or char_length(v_fname) < 1 then
    raise exception 'Document title and file name are required.' using errcode = '22023';
  end if;
  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  v_code := format('DOC-%s-%s', to_char(now(), 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 5)));

  insert into public.erp_documents (
    tenant_id, branch_id, folder_id, document_code, title_ar, file_name,
    mime_type, file_size_bytes, external_url, tags, status, notes, uploaded_by
  )
  values (
    p_tenant_id, p_branch_id, p_folder_id, v_code, v_title, v_fname,
    coalesce(nullif(trim(p_mime_type), ''), 'application/pdf'),
    greatest(0, coalesce(p_file_size_bytes, 0)),
    nullif(trim(coalesce(p_external_url, '')), ''),
    coalesce(p_tags, '{}'),
    'active',
    nullif(trim(coalesce(p_notes, '')), ''),
    v_actor
  )
  returning * into v_row;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'documents.created',
    'erp_document', v_row.id, jsonb_build_object('document_code', v_code, 'file_name', v_fname)
  );

  return v_row;
end;
$$;

create or replace function public.archive_erp_document(p_document_id uuid)
returns public.erp_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_doc public.erp_documents%rowtype;
  v_updated public.erp_documents%rowtype;
begin
  select * into v_doc from public.erp_documents where id = p_document_id for update;
  if not found then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_doc.tenant_id, 'documents.manage') then
    raise exception 'Unauthorized: documents.manage permission required.' using errcode = '42501';
  end if;

  update public.erp_documents
  set status = case when status = 'active' then 'archived' else 'active' end, updated_at = now()
  where id = p_document_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- 7.3 Knowledge Base
create or replace function public.upsert_knowledge_article(
  p_tenant_id uuid,
  p_article_id uuid default null,
  p_title_ar text default null,
  p_category text default 'sop',
  p_summary text default null,
  p_content_md text default null,
  p_is_pinned boolean default false,
  p_is_published boolean default true
)
returns public.knowledge_articles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := trim(coalesce(p_title_ar, ''));
  v_content text := trim(coalesce(p_content_md, ''));
  v_code text;
  v_row public.knowledge_articles%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'knowledge.manage') then
    raise exception 'Unauthorized: knowledge.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_title) < 2 or char_length(v_content) < 5 then
    raise exception 'Article title and content are required.' using errcode = '22023';
  end if;
  if p_category not in ('sop', 'finance_policy', 'hr_guide', 'sales_playbook', 'it_manual', 'general') then
    raise exception 'Invalid article category.' using errcode = '22023';
  end if;

  if p_article_id is not null then
    update public.knowledge_articles
    set
      title_ar = v_title,
      category = p_category,
      summary = nullif(trim(coalesce(p_summary, '')), ''),
      content_md = v_content,
      is_pinned = coalesce(p_is_pinned, false),
      is_published = coalesce(p_is_published, true),
      updated_at = now()
    where id = p_article_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'Knowledge article not found.' using errcode = 'P0002';
    end if;
  else
    v_code := format('KB-%s-%s', to_char(now(), 'YYYYMM'), upper(substr(gen_random_uuid()::text, 1, 5)));
    insert into public.knowledge_articles (
      tenant_id, article_code, title_ar, category, summary, content_md,
      is_pinned, is_published, author_user_id
    )
    values (
      p_tenant_id, v_code, v_title, p_category,
      nullif(trim(coalesce(p_summary, '')), ''), v_content,
      coalesce(p_is_pinned, false), coalesce(p_is_published, true), v_actor
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.delete_knowledge_article(p_article_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_art public.knowledge_articles%rowtype;
begin
  select * into v_art from public.knowledge_articles where id = p_article_id for update;
  if not found then
    return false;
  end if;
  if v_actor is null or not public.has_tenant_permission(v_art.tenant_id, 'knowledge.manage') then
    raise exception 'Unauthorized: knowledge.manage permission required.' using errcode = '42501';
  end if;

  delete from public.knowledge_articles where id = p_article_id;
  return true;
end;
$$;

-- 7.4 Electronic Signatures + Public Portal RPCs
create or replace function public.create_esign_request(
  p_tenant_id uuid,
  p_branch_id uuid default null,
  p_document_title text default null,
  p_document_body text default null,
  p_document_url text default null,
  p_linked_document_id uuid default null,
  p_customer_id uuid default null,
  p_signer_name text default null,
  p_signer_email text default null,
  p_signer_phone text default null,
  p_signer_role_title text default null,
  p_expires_in_days integer default 14
)
returns public.esign_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := trim(coalesce(p_document_title, ''));
  v_body text := trim(coalesce(p_document_body, ''));
  v_signer text := trim(coalesce(p_signer_name, ''));
  v_token text;
  v_num text;
  v_row public.esign_requests%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'esign.manage') then
    raise exception 'Unauthorized: esign.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_title) < 2 or char_length(v_body) < 5 or char_length(v_signer) < 2 then
    raise exception 'Document title, terms body, and signer name are required.' using errcode = '22023';
  end if;
  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  v_num := format('SIG-%s-%s', to_char(now(), 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 5)));
  v_token := 'esig_' || replace(gen_random_uuid()::text, '-', '') || substr(md5(random()::text), 1, 12);

  insert into public.esign_requests (
    tenant_id, branch_id, request_number, document_title, document_body, document_url,
    linked_document_id, customer_id, signer_name, signer_email, signer_phone,
    signer_role_title, public_token, status, expires_at, created_by
  )
  values (
    p_tenant_id, p_branch_id, v_num, v_title, v_body, nullif(trim(coalesce(p_document_url, '')), ''),
    p_linked_document_id, p_customer_id, v_signer,
    nullif(trim(coalesce(p_signer_email, '')), ''),
    nullif(trim(coalesce(p_signer_phone, '')), ''),
    nullif(trim(coalesce(p_signer_role_title, '')), ''),
    v_token, 'pending', now() + make_interval(days => greatest(1, least(90, coalesce(p_expires_in_days, 14)))),
    v_actor
  )
  returning * into v_row;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'esign.request_created',
    'esign_request', v_row.id, jsonb_build_object('request_number', v_num, 'signer_name', v_signer)
  );

  return v_row;
end;
$$;

create or replace function public.get_public_esign_request(p_public_token text)
returns table (
  request_id uuid,
  request_number text,
  tenant_name text,
  document_title text,
  document_body text,
  document_url text,
  signer_name text,
  signer_role_title text,
  status text,
  expires_at timestamptz,
  signed_at timestamptz,
  signature_typed_name text,
  signature_svg_data text,
  verification_hash text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_clean text := trim(coalesce(p_public_token, ''));
begin
  if v_clean = '' then
    return;
  end if;

  update public.esign_requests er
  set status = 'expired'
  where er.public_token = v_clean
    and er.status = 'pending'
    and er.expires_at <= now();

  return query
  select
    er.id as request_id,
    er.request_number,
    t.name as tenant_name,
    er.document_title,
    er.document_body,
    er.document_url,
    er.signer_name,
    er.signer_role_title,
    er.status,
    er.expires_at,
    er.signed_at,
    er.signature_typed_name,
    er.signature_svg_data,
    er.verification_hash
  from public.esign_requests er
  join public.tenants t on t.id = er.tenant_id
  where er.public_token = v_clean;
end;
$$;

create or replace function public.submit_public_esign_signature(
  p_public_token text,
  p_typed_name text default null,
  p_signature_svg text default null,
  p_decision text default 'sign',
  p_decline_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := trim(coalesce(p_public_token, ''));
  v_typed text := trim(coalesce(p_typed_name, ''));
  v_req public.esign_requests%rowtype;
  v_hash text;
  v_now timestamptz := now();
begin
  if v_clean = '' then
    raise exception 'Invalid e-signature token.' using errcode = '22023';
  end if;

  select * into v_req
  from public.esign_requests
  where public_token = v_clean
  for update;

  if not found then
    raise exception 'Signature request not found.' using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'This signature request is already %.', v_req.status using errcode = '22023';
  end if;

  if v_req.expires_at <= v_now then
    update public.esign_requests set status = 'expired' where id = v_req.id;
    raise exception 'This signature request has expired.' using errcode = '22023';
  end if;

  if coalesce(p_decision, 'sign') = 'decline' then
    update public.esign_requests
    set
      status = 'declined',
      decline_reason = nullif(trim(coalesce(p_decline_reason, '')), '')
    where id = v_req.id;

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      v_req.tenant_id, v_req.branch_id, null, 'system', 'esign.document_declined',
      'esign_request', v_req.id,
      jsonb_build_object('request_number', v_req.request_number, 'reason', p_decline_reason)
    );

    return jsonb_build_object('status', 'declined');
  end if;

  if char_length(v_typed) < 2 then
    raise exception 'Full legal signer name is required to sign.' using errcode = '22023';
  end if;

  v_hash := encode(
    sha256(
      convert_to(
        v_req.id::text || '|' || v_req.document_title || '|' || v_typed || '|' || clock_timestamp()::text,
        'UTF8'
      )
    ),
    'hex'
  );

  update public.esign_requests
  set
    status = 'signed',
    signed_at = v_now,
    signature_typed_name = v_typed,
    signature_svg_data = nullif(trim(coalesce(p_signature_svg, '')), ''),
    verification_hash = v_hash
  where id = v_req.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_req.tenant_id, v_req.branch_id, null, 'system', 'esign.document_signed',
    'esign_request', v_req.id,
    jsonb_build_object('request_number', v_req.request_number, 'signed_by', v_typed, 'verification_hash', v_hash)
  );

  return jsonb_build_object('status', 'signed', 'verification_hash', v_hash, 'signed_at', v_now);
end;
$$;

-- 7.5 Maintenance & Equipment
create or replace function public.upsert_maintenance_equipment(
  p_tenant_id uuid,
  p_equipment_id uuid default null,
  p_branch_id uuid default null,
  p_code text default null,
  p_name_ar text default null,
  p_category text default 'production_line',
  p_serial_number text default null,
  p_fixed_asset_id uuid default null,
  p_work_center_id uuid default null,
  p_interval_days integer default 90,
  p_notes text default null
)
returns public.maintenance_equipment
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name_ar, ''));
  v_interval integer := greatest(1, coalesce(p_interval_days, 90));
  v_row public.maintenance_equipment%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'maintenance.manage') then
    raise exception 'Unauthorized: maintenance.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then
    raise exception 'Equipment Arabic name is required.' using errcode = '22023';
  end if;
  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;
  if v_code = '' then
    v_code := 'EQP-' || upper(substr(gen_random_uuid()::text, 1, 6));
  end if;

  if p_equipment_id is not null then
    update public.maintenance_equipment
    set
      branch_id = p_branch_id,
      equipment_code = v_code,
      name_ar = v_name,
      category = coalesce(p_category, 'production_line'),
      serial_number = nullif(trim(coalesce(p_serial_number, '')), ''),
      fixed_asset_id = p_fixed_asset_id,
      work_center_id = p_work_center_id,
      maintenance_interval_days = v_interval,
      notes = nullif(trim(coalesce(p_notes, '')), '')
    where id = p_equipment_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'Maintenance equipment not found.' using errcode = 'P0002';
    end if;
  else
    insert into public.maintenance_equipment (
      tenant_id, branch_id, equipment_code, name_ar, category, serial_number,
      fixed_asset_id, work_center_id, maintenance_interval_days, next_maintenance_date, status, notes
    )
    values (
      p_tenant_id, p_branch_id, v_code, v_name, coalesce(p_category, 'production_line'),
      nullif(trim(coalesce(p_serial_number, '')), ''),
      p_fixed_asset_id, p_work_center_id, v_interval, current_date + v_interval, 'operational',
      nullif(trim(coalesce(p_notes, '')), '')
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.create_maintenance_request(
  p_tenant_id uuid,
  p_equipment_id uuid,
  p_branch_id uuid default null,
  p_maintenance_type text default 'preventive',
  p_priority text default 'medium',
  p_subject text default null,
  p_description text default null,
  p_assigned_employee_id uuid default null,
  p_scheduled_date date default current_date
)
returns public.maintenance_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_subj text := trim(coalesce(p_subject, ''));
  v_num text;
  v_eq public.maintenance_equipment%rowtype;
  v_row public.maintenance_requests%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'maintenance.manage') then
    raise exception 'Unauthorized: maintenance.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_subj) < 3 then
    raise exception 'Maintenance request subject is required.' using errcode = '22023';
  end if;

  select * into v_eq from public.maintenance_equipment where id = p_equipment_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Equipment not found.' using errcode = 'P0002';
  end if;

  v_num := format('MNT-%s-%s', to_char(now(), 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 5)));

  insert into public.maintenance_requests (
    tenant_id, branch_id, request_number, equipment_id, maintenance_type, priority,
    subject, description, assigned_employee_id, scheduled_date, status, created_by
  )
  values (
    p_tenant_id, coalesce(p_branch_id, v_eq.branch_id), v_num, p_equipment_id,
    coalesce(p_maintenance_type, 'preventive'), coalesce(p_priority, 'medium'),
    v_subj, nullif(trim(coalesce(p_description, '')), ''),
    p_assigned_employee_id, coalesce(p_scheduled_date, current_date), 'new', v_actor
  )
  returning * into v_row;

  if coalesce(p_maintenance_type, 'preventive') in ('corrective', 'emergency') then
    update public.maintenance_equipment
    set status = 'under_maintenance'
    where id = p_equipment_id and status = 'operational';
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_row.branch_id, v_actor, 'tenant', 'maintenance.request_created',
    'maintenance_request', v_row.id, jsonb_build_object('request_number', v_num, 'equipment_id', p_equipment_id)
  );

  return v_row;
end;
$$;

create or replace function public.update_maintenance_request_status(
  p_request_id uuid,
  p_status text,
  p_downtime_hours numeric default 0,
  p_spare_parts_cost numeric default 0,
  p_resolution_notes text default null
)
returns public.maintenance_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_req public.maintenance_requests%rowtype;
  v_updated public.maintenance_requests%rowtype;
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found then
    raise exception 'Maintenance request not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_req.tenant_id, 'maintenance.manage') then
    raise exception 'Unauthorized: maintenance.manage permission required.' using errcode = '42501';
  end if;
  if p_status not in ('new', 'in_progress', 'repaired', 'scrap') then
    raise exception 'Invalid maintenance status.' using errcode = '22023';
  end if;

  update public.maintenance_requests
  set
    status = p_status,
    downtime_hours = greatest(0, coalesce(p_downtime_hours, downtime_hours)),
    spare_parts_cost = greatest(0, round(coalesce(p_spare_parts_cost, spare_parts_cost), 4)),
    resolution_notes = coalesce(nullif(trim(coalesce(p_resolution_notes, '')), ''), resolution_notes),
    completed_at = case when p_status in ('repaired', 'scrap') then coalesce(completed_at, now()) else null end,
    updated_at = now()
  where id = p_request_id
  returning * into v_updated;

  if p_status = 'repaired' then
    update public.maintenance_equipment
    set
      status = 'operational',
      last_maintenance_date = current_date,
      next_maintenance_date = current_date + maintenance_interval_days
    where id = v_req.equipment_id;
  elsif p_status = 'scrap' then
    update public.maintenance_equipment
    set status = 'out_of_service'
    where id = v_req.equipment_id;
  elsif p_status = 'in_progress' then
    update public.maintenance_equipment
    set status = 'under_maintenance'
    where id = v_req.equipment_id;
  end if;

  return v_updated;
end;
$$;

-- 7.6 Quality Management
create or replace function public.create_quality_check(
  p_tenant_id uuid,
  p_branch_id uuid default null,
  p_check_stage text default 'incoming_shipment',
  p_item_id uuid default null,
  p_warehouse_id uuid default null,
  p_reference_doc text default null,
  p_sample_size numeric default 1,
  p_inspector_employee_id uuid default null
)
returns public.quality_checks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_num text;
  v_row public.quality_checks%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'quality.manage') then
    raise exception 'Unauthorized: quality.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  v_num := format('QC-%s-%s', to_char(now(), 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 5)));

  insert into public.quality_checks (
    tenant_id, branch_id, check_number, check_stage, item_id, warehouse_id,
    reference_doc, sample_size, result, inspector_employee_id, created_by
  )
  values (
    p_tenant_id, p_branch_id, v_num, coalesce(p_check_stage, 'incoming_shipment'),
    p_item_id, p_warehouse_id, nullif(trim(coalesce(p_reference_doc, '')), ''),
    greatest(0.01, coalesce(p_sample_size, 1)), 'pending', p_inspector_employee_id, v_actor
  )
  returning * into v_row;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'quality.check_created',
    'quality_check', v_row.id, jsonb_build_object('check_number', v_num, 'stage', v_row.check_stage)
  );

  return v_row;
end;
$$;

create or replace function public.evaluate_quality_check(
  p_check_id uuid,
  p_passed_qty numeric,
  p_failed_qty numeric,
  p_result text,
  p_defect_category text default null,
  p_corrective_action text default null
)
returns public.quality_checks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_qc public.quality_checks%rowtype;
  v_updated public.quality_checks%rowtype;
begin
  select * into v_qc from public.quality_checks where id = p_check_id for update;
  if not found then
    raise exception 'Quality check not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_qc.tenant_id, 'quality.manage') then
    raise exception 'Unauthorized: quality.manage permission required.' using errcode = '42501';
  end if;
  if p_result not in ('pending', 'pass', 'conditional', 'fail') then
    raise exception 'Invalid quality result.' using errcode = '22023';
  end if;

  update public.quality_checks
  set
    passed_qty = greatest(0, coalesce(p_passed_qty, 0)),
    failed_qty = greatest(0, coalesce(p_failed_qty, 0)),
    result = p_result,
    defect_category = nullif(trim(coalesce(p_defect_category, '')), ''),
    corrective_action = nullif(trim(coalesce(p_corrective_action, '')), ''),
    inspected_at = case when p_result <> 'pending' then now() else null end
  where id = p_check_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- 7.7 Marketing Campaigns & ROI
create or replace function public.upsert_marketing_campaign(
  p_tenant_id uuid,
  p_campaign_id uuid default null,
  p_branch_id uuid default null,
  p_name_ar text default null,
  p_channel text default 'whatsapp',
  p_target_segment text default 'all_customers',
  p_subject_or_headline text default null,
  p_message_template text default null,
  p_budget_amount numeric default 0
)
returns public.marketing_campaigns
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := trim(coalesce(p_name_ar, ''));
  v_msg text := trim(coalesce(p_message_template, ''));
  v_aud integer := 0;
  v_code text;
  v_row public.marketing_campaigns%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'marketing.manage') then
    raise exception 'Unauthorized: marketing.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_msg) < 3 then
    raise exception 'Campaign name and message content are required.' using errcode = '22023';
  end if;

  if p_target_segment = 'crm_leads' then
    select count(*)::integer into v_aud from public.crm_leads where tenant_id = p_tenant_id;
  elsif p_target_segment = 'vip_customers' then
    select count(*)::integer into v_aud from public.customers where tenant_id = p_tenant_id and is_active = true and coalesce(credit_limit, 0) > 0;
  else
    select count(*)::integer into v_aud from public.customers where tenant_id = p_tenant_id and is_active = true;
  end if;

  if p_campaign_id is not null then
    update public.marketing_campaigns
    set
      branch_id = p_branch_id,
      name_ar = v_name,
      channel = coalesce(p_channel, 'whatsapp'),
      target_segment = coalesce(p_target_segment, 'all_customers'),
      subject_or_headline = nullif(trim(coalesce(p_subject_or_headline, '')), ''),
      message_template = v_msg,
      budget_amount = greatest(0, round(coalesce(p_budget_amount, 0), 4)),
      audience_count = v_aud,
      updated_at = now()
    where id = p_campaign_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'Marketing campaign not found.' using errcode = 'P0002';
    end if;
  else
    v_code := format('CMP-%s-%s', to_char(now(), 'YYYYMM'), upper(substr(gen_random_uuid()::text, 1, 5)));
    insert into public.marketing_campaigns (
      tenant_id, branch_id, campaign_code, name_ar, channel, target_segment,
      subject_or_headline, message_template, budget_amount, audience_count, status, created_by
    )
    values (
      p_tenant_id, p_branch_id, v_code, v_name, coalesce(p_channel, 'whatsapp'),
      coalesce(p_target_segment, 'all_customers'),
      nullif(trim(coalesce(p_subject_or_headline, '')), ''), v_msg,
      greatest(0, round(coalesce(p_budget_amount, 0), 4)), v_aud, 'draft', v_actor
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.launch_marketing_campaign(p_campaign_id uuid)
returns public.marketing_campaigns
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_cmp public.marketing_campaigns%rowtype;
  v_integ public.tenant_integrations%rowtype;
  v_cat text;
  v_provider text := 'direct_channel';
  v_env text := 'sandbox';
  v_disp_status text := 'simulated';
  v_updated public.marketing_campaigns%rowtype;
begin
  select * into v_cmp from public.marketing_campaigns where id = p_campaign_id for update;
  if not found then
    raise exception 'Marketing campaign not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_cmp.tenant_id, 'marketing.manage') then
    raise exception 'Unauthorized: marketing.manage permission required.' using errcode = '42501';
  end if;

  v_cat := case when v_cmp.channel = 'email' then 'email_service' else 'whatsapp_business' end;
  select * into v_integ
  from public.tenant_integrations
  where tenant_id = v_cmp.tenant_id and category = v_cat and is_enabled = true
  limit 1;

  if found then
    v_provider := v_integ.provider;
    v_env := v_integ.environment;
    if v_integ.environment = 'live' then
      v_disp_status := 'sent';
    end if;
  end if;

  update public.marketing_campaigns
  set
    status = 'running',
    sent_count = greatest(audience_count, 1),
    launched_at = coalesce(launched_at, now()),
    updated_at = now()
  where id = p_campaign_id
  returning * into v_updated;

  insert into public.integration_dispatch_logs (
    tenant_id, category, provider, environment, recipient, subject,
    entity_type, entity_id, status, response_summary, created_by
  )
  values (
    v_cmp.tenant_id, v_cat, v_provider, v_env,
    format('%s (%s)', v_cmp.target_segment, greatest(v_cmp.audience_count, 1)),
    coalesce(v_cmp.subject_or_headline, v_cmp.name_ar),
    'marketing_campaign', v_cmp.id, v_disp_status,
    jsonb_build_object('campaign_code', v_cmp.campaign_code, 'channel', v_cmp.channel, 'sent_count', v_updated.sent_count),
    v_actor
  );

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_cmp.tenant_id, v_cmp.branch_id, v_actor, 'tenant', 'marketing.campaign_launched',
    'marketing_campaign', v_cmp.id,
    jsonb_build_object('campaign_code', v_cmp.campaign_code, 'sent_count', v_updated.sent_count)
  );

  return v_updated;
end;
$$;

create or replace function public.record_marketing_campaign_metrics(
  p_campaign_id uuid,
  p_spent_amount numeric,
  p_conversions_count integer,
  p_attributed_revenue numeric,
  p_status text default 'completed'
)
returns public.marketing_campaigns
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_cmp public.marketing_campaigns%rowtype;
  v_updated public.marketing_campaigns%rowtype;
begin
  select * into v_cmp from public.marketing_campaigns where id = p_campaign_id for update;
  if not found then
    raise exception 'Marketing campaign not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_cmp.tenant_id, 'marketing.manage') then
    raise exception 'Unauthorized: marketing.manage permission required.' using errcode = '42501';
  end if;

  update public.marketing_campaigns
  set
    spent_amount = greatest(0, round(coalesce(p_spent_amount, spent_amount), 4)),
    conversions_count = greatest(0, coalesce(p_conversions_count, conversions_count)),
    attributed_revenue = greatest(0, round(coalesce(p_attributed_revenue, attributed_revenue), 4)),
    status = case when p_status in ('draft', 'scheduled', 'running', 'completed', 'paused') then p_status else status end,
    updated_at = now()
  where id = p_campaign_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- 8. Function Execute Grants (Strict Least Privilege)
revoke all on function public.upsert_customer_subscription_plan(uuid, uuid, text, text, text, text, numeric, numeric, uuid, uuid, boolean) from public, anon;
grant execute on function public.upsert_customer_subscription_plan(uuid, uuid, text, text, text, text, numeric, numeric, uuid, uuid, boolean) to authenticated, service_role;

revoke all on function public.upsert_customer_subscription(uuid, uuid, uuid, uuid, uuid, text, text, numeric, numeric, numeric, uuid, uuid, uuid, date, date, boolean, text) from public, anon;
grant execute on function public.upsert_customer_subscription(uuid, uuid, uuid, uuid, uuid, text, text, numeric, numeric, numeric, uuid, uuid, uuid, date, date, boolean, text) to authenticated, service_role;

revoke all on function public.update_customer_subscription_status(uuid, text) from public, anon;
grant execute on function public.update_customer_subscription_status(uuid, text) to authenticated, service_role;

revoke all on function public.generate_customer_subscription_invoice(uuid, date) from public, anon;
grant execute on function public.generate_customer_subscription_invoice(uuid, date) to authenticated, service_role;

revoke all on function public.upsert_erp_document_folder(uuid, text, text, text) from public, anon;
grant execute on function public.upsert_erp_document_folder(uuid, text, text, text) to authenticated, service_role;

revoke all on function public.create_erp_document(uuid, uuid, uuid, text, text, text, bigint, text, text[], text) from public, anon;
grant execute on function public.create_erp_document(uuid, uuid, uuid, text, text, text, bigint, text, text[], text) to authenticated, service_role;

revoke all on function public.archive_erp_document(uuid) from public, anon;
grant execute on function public.archive_erp_document(uuid) to authenticated, service_role;

revoke all on function public.upsert_knowledge_article(uuid, uuid, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.upsert_knowledge_article(uuid, uuid, text, text, text, text, boolean, boolean) to authenticated, service_role;

revoke all on function public.delete_knowledge_article(uuid) from public, anon;
grant execute on function public.delete_knowledge_article(uuid) to authenticated, service_role;

revoke all on function public.create_esign_request(uuid, uuid, text, text, text, uuid, uuid, text, text, text, text, integer) from public, anon;
grant execute on function public.create_esign_request(uuid, uuid, text, text, text, uuid, uuid, text, text, text, text, integer) to authenticated, service_role;

revoke all on function public.get_public_esign_request(text) from public;
grant execute on function public.get_public_esign_request(text) to anon, authenticated, service_role;

revoke all on function public.submit_public_esign_signature(text, text, text, text, text) from public;
grant execute on function public.submit_public_esign_signature(text, text, text, text, text) to anon, authenticated, service_role;

revoke all on function public.upsert_maintenance_equipment(uuid, uuid, uuid, text, text, text, text, uuid, uuid, integer, text) from public, anon;
grant execute on function public.upsert_maintenance_equipment(uuid, uuid, uuid, text, text, text, text, uuid, uuid, integer, text) to authenticated, service_role;

revoke all on function public.create_maintenance_request(uuid, uuid, uuid, text, text, text, text, uuid, date) from public, anon;
grant execute on function public.create_maintenance_request(uuid, uuid, uuid, text, text, text, text, uuid, date) to authenticated, service_role;

revoke all on function public.update_maintenance_request_status(uuid, text, numeric, numeric, text) from public, anon;
grant execute on function public.update_maintenance_request_status(uuid, text, numeric, numeric, text) to authenticated, service_role;

revoke all on function public.create_quality_check(uuid, uuid, text, uuid, uuid, text, numeric, uuid) from public, anon;
grant execute on function public.create_quality_check(uuid, uuid, text, uuid, uuid, text, numeric, uuid) to authenticated, service_role;

revoke all on function public.evaluate_quality_check(uuid, numeric, numeric, text, text, text) from public, anon;
grant execute on function public.evaluate_quality_check(uuid, numeric, numeric, text, text, text) to authenticated, service_role;

revoke all on function public.upsert_marketing_campaign(uuid, uuid, uuid, text, text, text, text, text, numeric) from public, anon;
grant execute on function public.upsert_marketing_campaign(uuid, uuid, uuid, text, text, text, text, text, numeric) to authenticated, service_role;

revoke all on function public.launch_marketing_campaign(uuid) from public, anon;
grant execute on function public.launch_marketing_campaign(uuid) to authenticated, service_role;

revoke all on function public.record_marketing_campaign_metrics(uuid, numeric, integer, numeric, text) from public, anon;
grant execute on function public.record_marketing_campaign_metrics(uuid, numeric, integer, numeric, text) to authenticated, service_role;

notify pgrst, 'reload schema';
