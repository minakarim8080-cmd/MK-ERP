-- ============================================================================
-- MK ERP — Multi-Tenant SaaS Foundation
-- Migration 0003: Seed Plans, Permissions & Initial Customer (Michael Roxi)
-- ============================================================================
-- NOTE: Michael Roxi is seeded strictly as an ordinary customer (tenant) record
-- with 3 dynamic branch rows (Roxy, Downtown, Obour). Future customers can be
-- provisioned dynamically via Platform Admin or future self-serve onboarding.
-- ============================================================================

-- 1. Seed Subscription Plans (SaaS Readiness — No Payment Integration Yet)
insert into public.subscription_plans (
  code,
  name,
  name_ar,
  description_ar,
  max_branches,
  max_users,
  trial_days,
  monthly_price_egp,
  features
)
values
  (
    'starter',
    'Starter Plan',
    'الباقة الأساسية',
    'مناسبة للشركات الناشئة حتى فرعين و10 مستخدمين.',
    2,
    10,
    14,
    0,
    '{"audit_retention_days": 90, "multi_branch_transfers": false}'::jsonb
  ),
  (
    'business',
    'Business Multi-Branch',
    'باقة الأعمال متعددة الفروع',
    'مصممة للشركات التجارية متعددة الفروع مع صلاحيات متقدمة وسجل تدقيق شامل.',
    10,
    50,
    14,
    0,
    '{"audit_retention_days": 365, "multi_branch_transfers": true}'::jsonb
  ),
  (
    'enterprise',
    'Enterprise SaaS',
    'باقة المؤسسات الكبرى',
    'سعة مرنة للفروع والمستخدمين مع تقارير مجمعة وحوكمة متقدمة.',
    50,
    250,
    30,
    0,
    '{"audit_retention_days": 1825, "multi_branch_transfers": true, "custom_sla": true}'::jsonb
  )
on conflict (code) do nothing;

-- 2. Seed Canonical Permission Keys
insert into public.permissions (key, module, description, description_ar)
values
  ('tenant.read', 'tenant', 'View company profile and overview', 'عرض بيانات الشركة والنظرة العامة'),
  ('tenant.settings.manage', 'tenant', 'Manage company profile and settings', 'تعديل إعدادات وبيانات الشركة'),
  ('branches.read', 'branches', 'View authorized branches', 'عرض الفروع المصرح بها'),
  ('branches.manage', 'branches', 'Create, update, and toggle branches', 'إضافة وتعديل وتفعيل الفروع'),
  ('members.read', 'members', 'View company users and memberships', 'عرض مستخدمي وعضويات الشركة'),
  ('members.manage', 'members', 'Manage user memberships and branch access', 'إدارة عضويات المستخدمين ونطاق فروعهم'),
  ('roles.read', 'roles', 'View tenant roles and permissions', 'عرض أدوار وصلاحيات الشركة'),
  ('roles.manage', 'roles', 'Create and edit tenant roles and permissions', 'إنشاء وتعديل أدوار وصلاحيات الشركة'),
  ('audit_logs.read', 'audit', 'View tenant audit trail', 'الاطلاع على سجل التدقيق والرقابة الداخلية'),
  ('accounting.access', 'accounting', 'Access financial accounting module (future)', 'الوصول إلى وحدة المحاسبة المالية (مستقبلًا)'),
  ('sales.access', 'sales', 'Access sales module (future)', 'الوصول إلى وحدة المبيعات (مستقبلًا)'),
  ('purchases.access', 'purchases', 'Access purchasing module (future)', 'الوصول إلى وحدة المشتريات (مستقبلًا)'),
  ('inventory.access', 'inventory', 'Access inventory & transfers module (future)', 'الوصول إلى وحدة المخزون والتحويلات (مستقبلًا)'),
  ('treasury.access', 'treasury', 'Access treasuries & banks module (future)', 'الوصول إلى وحدة الخزائن والبنوك (مستقبلًا)'),
  ('reports.access', 'reports', 'Access financial & management reports (future)', 'الوصول إلى التقارير المالية والإدارية (مستقبلًا)')
on conflict (key) do nothing;

-- 3. Seed Initial Customer Tenant: Michael Roxi & its 3 Branches
do $$
declare
  v_business_plan_id uuid;
  v_tenant_id uuid;
begin
  select id into v_business_plan_id
  from public.subscription_plans
  where code = 'business'
  limit 1;

  insert into public.tenants (
    slug,
    name,
    legal_name,
    plan_id,
    subscription_status,
    trial_ends_at,
    max_branches,
    max_users,
    currency_code,
    locale,
    timezone,
    settings
  )
  values (
    'michael-roxi',
    'Michael Roxi',
    'Michael Tadros BELLA',
    v_business_plan_id,
    'active',
    null,
    10,
    50,
    'EGP',
    'ar',
    'Africa/Cairo',
    '{"industry": "women_apparel_wholesale", "onboarding_completed": true}'::jsonb
  )
  on conflict (slug) do nothing;

  select id into v_tenant_id
  from public.tenants
  where slug = 'michael-roxi';

  -- Provision standard system roles & role_permissions for Michael Roxi
  perform public.provision_tenant_defaults(v_tenant_id);

  -- Create the 3 initial customer branches dynamically as database rows
  insert into public.branches (tenant_id, code, name, name_ar, location, is_headquarters, is_active)
  values
    (v_tenant_id, 'ROXY', 'Roxy', 'فرع روكسي', 'القاهرة — روكسي', true, true),
    (v_tenant_id, 'DOWNTOWN', 'Downtown', 'فرع وسط البلد', 'القاهرة — وسط البلد', false, true),
    (v_tenant_id, 'OBOUR', 'Obour', 'فرع العبور', 'مدينة العبور', false, true)
  on conflict (tenant_id, code) do nothing;
end;
$$;
