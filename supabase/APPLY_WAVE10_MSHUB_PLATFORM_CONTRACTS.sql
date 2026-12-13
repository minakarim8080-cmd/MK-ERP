-- ============================================================================
-- MK ERP — WAVE 10 ENTERPRISE UPGRADE (ONE-PASTE SUPABASE SQL EDITOR INSTALLER)
-- MS.HUB Digital Identity, 360° Tenant Cockpit, Per-Branch Modules, & Contracts
-- Safe, idempotent, zero breaking changes, FORCE RLS enabled.
-- ============================================================================

-- 1. Platform Admin Authorization Guard Helper
create or replace function public.assert_platform_admin(
  p_allowed_roles text[] default array['super_admin', 'billing_admin', 'support_admin']
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then
    raise exception 'غير مصرح: يرجى تسجيل الدخول أولاً.'
      using errcode = '42501';
  end if;

  select pa.role
    into v_role
  from public.platform_admins pa
  where pa.user_id = v_uid
    and pa.is_active = true
  limit 1;

  if v_role is null then
    raise exception 'غير مصرح: هذا الإجراء محصور بمسؤولي منصة MK ERP.'
      using errcode = '42501';
  end if;

  if p_allowed_roles is not null and not (v_role = any(p_allowed_roles)) then
    raise exception 'غير مصرح: دورك الحالي (%) لا يملك صلاحية تنفيذ هذا الإجراء.', v_role
      using errcode = '42501';
  end if;

  return v_uid;
end;
$$;

revoke all on function public.assert_platform_admin(text[]) from public;
grant execute on function public.assert_platform_admin(text[]) to authenticated;

-- ============================================================================
-- 2. Provider / Designer Profile Table (MS.HUB Digital — https://mshubdigital.com)
-- ============================================================================
create table if not exists public.platform_provider_profile (
  id integer primary key default 1 check (id = 1),
  company_name_ar text not null default 'MS.HUB Digital — للحلول الرقمية ونظم المؤسسات',
  company_name_en text not null default 'MS.HUB Digital',
  tagline_ar text not null default 'شريكك الاستراتيجي في التحول الرقمي وبناء أنظمة ERP الذكية والحلول المالية المتكاملة',
  website_url text not null default 'https://mshubdigital.com',
  designer_name_ar text not null default 'مينا بهاء — فريق هندسة النظم بـ MS.HUB Digital',
  designer_title_ar text not null default 'مؤسس ومصمم معمارية نظم ERP والذكاء الاصطناعي',
  support_email text not null default 'minakarim8080@gmail.com',
  support_phone text not null default '+20 100 000 0000',
  address_ar text not null default 'القاهرة، جمهورية مصر العربية',
  tax_registration_number text,
  commercial_register text,
  logo_url text,
  stamp_label_ar text not null default 'الختم الرسمي المعتمد — MS.HUB Digital',
  bank_payment_details text,
  about_summary_ar text not null default 'MS.HUB Digital بيت خبرة مصري وإقليمي متخصص في بناء وتطوير أنظمة تخطيط موارد المؤسسات السحابية (MK ERP)، أتمتة الأعمال بالذكاء الاصطناعي، الاستشارات المالية والمحاسبية وفق معايير IFRS/IAS، وتصميم التطبيقات والمواقع والمنصات التجارية عالية الأداء.',
  services_json jsonb not null default '[
    {
      "id": "erp-finance",
      "title_ar": "نظم ERP والخدمات المالية والمحاسبية",
      "description_ar": "تصميم وتطبيق أنظمة MK ERP، تأسيس شجرة الحسابات، القوائم المالية IFRS، التوافق الضريبي والرقابة الداخلية."
    },
    {
      "id": "ai-bi",
      "title_ar": "الأتمتة بالذكاء الاصطناعي ولوحات BI",
      "description_ar": "مساعدات ذكية متصلة ببيانات الشركة الحية، تنبيهات مبكرة للمخاطر، ولوحات قياس تفاعلية لصناع القرار."
    },
    {
      "id": "web-apps",
      "title_ar": "تطوير المنصات السحابية وتطبيقات الويب والجوال",
      "description_ar": "بناء منصات SaaS متعددة الشركات، متاجر إلكترونية، وبوابات عملاء بأعلى معايير الأمان والأداء."
    },
    {
      "id": "growth-ops",
      "title_ar": "التسويق الرقمي وتطوير العمليات التشغيلية",
      "description_ar": "إدارة حملات النمو، تكامل واتساب والبريد وبوابات الدفع، ودعم تشغيلي وتدريب مستمر لفرق العمل."
    }
  ]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.platform_provider_profile enable row level security;
alter table public.platform_provider_profile force row level security;

drop policy if exists provider_profile_authenticated_select on public.platform_provider_profile;
create policy provider_profile_authenticated_select
  on public.platform_provider_profile
  for select
  to authenticated
  using (true);

insert into public.platform_provider_profile (id)
values (1)
on conflict (id) do nothing;

-- ============================================================================
-- 3. Official SaaS Subscription Contracts Table
-- ============================================================================
create table if not exists public.platform_subscription_contracts (
  id uuid primary key default gen_random_uuid(),
  contract_number text not null unique,
  verification_code text not null default upper(substr(md5(gen_random_uuid()::text), 1, 10)),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_id uuid references public.subscription_plans(id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'issued', 'signed', 'expired', 'cancelled')),
  title_ar text not null default 'عقد ترخيص واشتراك وتوريد نظام MK ERP السحابي',
  issue_date date not null default current_date,
  start_date date not null default current_date,
  end_date date,
  billing_cycle text not null default 'annual' check (billing_cycle in ('monthly', 'annual')),
  currency_code text not null default 'EGP',
  setup_fee numeric(18, 4) not null default 0,
  recurring_amount numeric(18, 4) not null default 0,
  discount_amount numeric(18, 4) not null default 0,
  tax_rate numeric(6, 4) not null default 0.14,
  tax_amount numeric(18, 4) not null default 0,
  total_amount numeric(18, 4) not null default 0,
  provider_snapshot jsonb not null default '{}'::jsonb,
  client_snapshot jsonb not null default '{}'::jsonb,
  scope_snapshot jsonb not null default '{}'::jsonb,
  clauses jsonb not null default '[]'::jsonb,
  special_terms text,
  provider_signatory_name text,
  provider_signatory_title text,
  client_signatory_name text,
  client_signatory_title text,
  signed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_contracts_tenant_created
  on public.platform_subscription_contracts (tenant_id, created_at desc);

create index if not exists idx_platform_contracts_status
  on public.platform_subscription_contracts (status);

alter table public.platform_subscription_contracts enable row level security;
alter table public.platform_subscription_contracts force row level security;

drop policy if exists platform_contracts_admin_select on public.platform_subscription_contracts;
create policy platform_contracts_admin_select
  on public.platform_subscription_contracts
  for select
  to authenticated
  using (
    exists (
      select 1 from public.platform_admins pa
      where pa.user_id = auth.uid()
        and pa.is_active = true
    )
    or (
      status in ('issued', 'signed')
      and public.has_tenant_permission(tenant_id, 'tenant.read')
    )
  );

-- ============================================================================
-- 4. RPC: platform_get_tenant_cockpit(p_tenant_id)
-- ============================================================================
create or replace function public.platform_get_tenant_cockpit(
  p_tenant_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant jsonb;
  v_legal jsonb;
  v_branches jsonb;
  v_entitlements jsonb;
  v_members jsonb;
  v_invitations jsonb;
  v_roles jsonb;
  v_all_perms jsonb;
  v_contracts jsonb;
  v_events jsonb;
  v_provider jsonb;
begin
  perform public.assert_platform_admin();

  select (
    to_jsonb(t.*)
    || jsonb_build_object(
      'plan',
      case
        when sp.id is not null then jsonb_build_object(
          'id', sp.id,
          'code', sp.code,
          'name', sp.name,
          'name_ar', sp.name_ar
        )
        else null
      end
    )
  )
  into v_tenant
  from public.tenants t
  left join public.subscription_plans sp on sp.id = t.plan_id
  where t.id = p_tenant_id;

  if v_tenant is null then
    raise exception 'الشركة المطلوبة غير موجودة.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(le.*) order by le.is_default desc, le.created_at asc), '[]'::jsonb)
  into v_legal
  from public.legal_entities le
  where le.tenant_id = p_tenant_id;

  select coalesce(jsonb_agg(to_jsonb(b.*) order by b.is_headquarters desc, b.code asc), '[]'::jsonb)
  into v_branches
  from public.branches b
  where b.tenant_id = p_tenant_id;

  select coalesce(jsonb_agg(to_jsonb(e.*) order by e.module_key asc), '[]'::jsonb)
  into v_entitlements
  from public.tenant_module_entitlements e
  where e.tenant_id = p_tenant_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'user_id', m.user_id,
        'full_name', coalesce(p.full_name, p.email, 'مستخدم'),
        'email', coalesce(p.email, ''),
        'phone', p.phone,
        'role_id', m.role_id,
        'role_code', coalesce(r.code, ''),
        'role_name_ar', coalesce(r.name_ar, ''),
        'branch_scope', m.branch_scope,
        'default_branch_id', m.default_branch_id,
        'assigned_branch_ids', coalesce((
          select jsonb_agg(mb.branch_id)
          from public.membership_branches mb
          where mb.membership_id = m.id
        ), '[]'::jsonb),
        'status', m.status,
        'created_at', m.created_at
      )
      order by m.created_at asc
    ),
    '[]'::jsonb
  )
  into v_members
  from public.memberships m
  left join public.profiles p on p.id = m.user_id
  left join public.roles r on r.id = m.role_id
  where m.tenant_id = p_tenant_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'tenant_id', i.tenant_id,
        'email', i.email,
        'role_id', i.role_id,
        'role_name_ar', r.name_ar,
        'branch_scope', i.branch_scope,
        'assigned_branch_ids', coalesce(to_jsonb(i.assigned_branch_ids), '[]'::jsonb),
        'status', i.status,
        'expires_at', i.expires_at,
        'created_at', i.created_at
      )
      order by i.created_at desc
    ),
    '[]'::jsonb
  )
  into v_invitations
  from public.tenant_invitations i
  left join public.roles r on r.id = i.role_id
  where i.tenant_id = p_tenant_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'tenant_id', r.tenant_id,
        'code', r.code,
        'name', r.name,
        'name_ar', r.name_ar,
        'description_ar', r.description_ar,
        'is_system', r.is_system,
        'permissions', coalesce((
          select jsonb_agg(rp.permission_key order by rp.permission_key)
          from public.role_permissions rp
          where rp.role_id = r.id
        ), '[]'::jsonb)
      )
      order by r.is_system desc, r.code asc
    ),
    '[]'::jsonb
  )
  into v_roles
  from public.roles r
  where r.tenant_id = p_tenant_id;

  select coalesce(
    jsonb_agg(to_jsonb(perm.*) order by perm.module asc, perm.key asc),
    '[]'::jsonb
  )
  into v_all_perms
  from public.permissions perm;

  select coalesce(
    jsonb_agg(to_jsonb(c.*) order by c.created_at desc),
    '[]'::jsonb
  )
  into v_contracts
  from public.platform_subscription_contracts c
  where c.tenant_id = p_tenant_id;

  select coalesce(
    jsonb_agg(to_jsonb(ev.*) order by ev.created_at desc),
    '[]'::jsonb
  )
  into v_events
  from (
    select se.*, sp.name_ar as plan_name_ar
    from public.subscription_events se
    left join public.subscription_plans sp on sp.id = se.plan_id
    where se.tenant_id = p_tenant_id
    order by se.created_at desc
    limit 20
  ) ev;

  select to_jsonb(pp.*) into v_provider
  from public.platform_provider_profile pp
  where pp.id = 1;

  return jsonb_build_object(
    'tenant', v_tenant,
    'legal_entities', v_legal,
    'branches', v_branches,
    'entitlements', v_entitlements,
    'members', v_members,
    'invitations', v_invitations,
    'roles', v_roles,
    'all_permissions', v_all_perms,
    'contracts', v_contracts,
    'subscription_events', v_events,
    'provider_profile', v_provider
  );
end;
$$;

revoke all on function public.platform_get_tenant_cockpit(uuid) from public;
grant execute on function public.platform_get_tenant_cockpit(uuid) to authenticated;

-- ============================================================================
-- 5. RPC: platform_provision_tenant_complete(p_payload jsonb)
-- Zero Service-Role dependency; provisions tenant + tax + branches + modules + admin
-- ============================================================================
create or replace function public.platform_provision_tenant_complete(
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin']);
  v_name text := trim(coalesce(p_payload->>'name', ''));
  v_legal_name text := nullif(trim(coalesce(p_payload->>'legal_name', '')), '');
  v_slug text := lower(regexp_replace(trim(coalesce(p_payload->>'slug', '')), '[^a-z0-9-]+', '-', 'g'));
  v_plan_id uuid;
  v_plan_rec public.subscription_plans%rowtype;
  v_status text := coalesce(nullif(p_payload->>'subscription_status', ''), 'trial');
  v_billing_cycle text := case when p_payload->>'billing_cycle' = 'annual' then 'annual' else 'monthly' end;
  v_currency text := upper(coalesce(nullif(p_payload->>'currency_code', ''), 'EGP'));
  v_max_branches integer;
  v_max_users integer;
  v_locked_price numeric(18, 4);
  v_trial_days integer;
  v_trial_ends timestamptz;
  v_period_end timestamptz;
  v_settings jsonb;
  v_tenant_id uuid;
  v_legal_entity_id uuid;
  v_branches_arr jsonb := coalesce(p_payload->'branches', '[]'::jsonb);
  v_branch_elem jsonb;
  v_branch_idx integer := 0;
  v_first_branch_id uuid;
  v_created_branch_id uuid;
  v_modules_arr text[];
  v_mod text;
  v_admin_email text := lower(trim(coalesce(p_payload->>'admin_email', '')));
  v_admin_user_id uuid;
  v_admin_role_id uuid;
  v_membership_id uuid;
  v_raw_token text;
  v_token_hash text;
  v_admin_bound boolean := false;
begin
  v_slug := trim(both '-' from v_slug);
  if v_name = '' or v_slug = '' then
    raise exception 'يرجى إدخال اسم الشركة والمعرّف الفريد (Slug).';
  end if;

  if nullif(p_payload->>'plan_id', '') is not null then
    select * into v_plan_rec from public.subscription_plans where id = (p_payload->>'plan_id')::uuid;
  elsif nullif(p_payload->>'plan_code', '') is not null then
    select * into v_plan_rec from public.subscription_plans where code = (p_payload->>'plan_code');
  end if;

  if v_plan_rec.id is null then
    select * into v_plan_rec from public.subscription_plans where is_active = true order by monthly_price_egp asc limit 1;
  end if;

  v_plan_id := v_plan_rec.id;
  v_max_branches := greatest(1, coalesce(nullif(p_payload->>'max_branches', '')::integer, v_plan_rec.max_branches, 3));
  v_max_users := greatest(1, coalesce(nullif(p_payload->>'max_users', '')::integer, v_plan_rec.max_users, 15));
  v_locked_price := nullif(p_payload->>'locked_price_egp', '')::numeric;
  v_trial_days := coalesce(nullif(p_payload->>'trial_days', '')::integer, v_plan_rec.trial_days, 14);

  if v_status = 'trial' then
    v_trial_ends := now() + make_interval(days => greatest(1, v_trial_days));
  else
    v_period_end := case
      when v_billing_cycle = 'annual' then now() + interval '1 year'
      else now() + interval '1 month'
    end;
  end if;

  v_settings := jsonb_strip_nulls(jsonb_build_object(
    'logo_url', nullif(trim(coalesce(p_payload->>'logo_url', '')), ''),
    'tax_registration_number', nullif(trim(coalesce(p_payload->>'tax_registration_number', '')), ''),
    'commercial_register', nullif(trim(coalesce(p_payload->>'commercial_register', '')), ''),
    'tax_activity_code', nullif(trim(coalesce(p_payload->>'tax_activity_code', '')), ''),
    'eta_environment', coalesce(nullif(p_payload->>'eta_environment', ''), 'disabled'),
    'representative_name', nullif(trim(coalesce(p_payload->>'representative_name', '')), ''),
    'representative_title', nullif(trim(coalesce(p_payload->>'representative_title', '')), ''),
    'company_address', nullif(trim(coalesce(p_payload->>'company_address', '')), '')
  ));

  insert into public.tenants (
    slug, name, legal_name, plan_id, subscription_status, trial_ends_at,
    max_branches, max_users, currency_code, locale, timezone,
    billing_cycle, current_period_start, current_period_end,
    locked_price_egp, billing_email, billing_phone, settings, is_active
  )
  values (
    v_slug,
    v_name,
    coalesce(v_legal_name, v_name),
    v_plan_id,
    v_status,
    v_trial_ends,
    v_max_branches,
    v_max_users,
    v_currency,
    'ar',
    coalesce(nullif(p_payload->>'timezone', ''), 'Africa/Cairo'),
    v_billing_cycle,
    now(),
    v_period_end,
    v_locked_price,
    nullif(trim(coalesce(p_payload->>'billing_email', '')), ''),
    nullif(trim(coalesce(p_payload->>'billing_phone', '')), ''),
    coalesce(v_settings, '{}'::jsonb),
    true
  )
  returning id into v_tenant_id;

  perform public.provision_tenant_defaults(v_tenant_id);

  insert into public.legal_entities (
    tenant_id, code, legal_name_ar, legal_name_en,
    tax_registration_number, commercial_register, tax_activity_code,
    country_code, functional_currency, is_default, is_active
  )
  values (
    v_tenant_id,
    'LE-01',
    coalesce(v_legal_name, v_name),
    coalesce(v_legal_name, v_name),
    nullif(trim(coalesce(p_payload->>'tax_registration_number', '')), ''),
    nullif(trim(coalesce(p_payload->>'commercial_register', '')), ''),
    nullif(trim(coalesce(p_payload->>'tax_activity_code', '')), ''),
    'EG',
    v_currency,
    true,
    true
  )
  on conflict do nothing
  returning id into v_legal_entity_id;

  if v_legal_entity_id is null then
    select id into v_legal_entity_id
    from public.legal_entities
    where tenant_id = v_tenant_id
    order by is_default desc, created_at asc
    limit 1;
  end if;

  if jsonb_array_length(v_branches_arr) = 0 then
    v_branches_arr := jsonb_build_array(
      jsonb_build_object('code', 'HQ-01', 'name', 'Main Branch', 'name_ar', 'الفرع الرئيسي', 'is_headquarters', true)
    );
  end if;

  if jsonb_array_length(v_branches_arr) > v_max_branches then
    raise exception 'عدد الفروع المبدئية (%) يتجاوز حد الباقة (%).', jsonb_array_length(v_branches_arr), v_max_branches;
  end if;

  for v_branch_elem in select * from jsonb_array_elements(v_branches_arr)
  loop
    v_branch_idx := v_branch_idx + 1;
    insert into public.branches (
      tenant_id, legal_entity_id, code, name, name_ar, location, phone,
      is_headquarters, is_active
    )
    values (
      v_tenant_id,
      v_legal_entity_id,
      coalesce(nullif(trim(v_branch_elem->>'code'), ''), 'BR-' || lpad(v_branch_idx::text, 2, '0')),
      coalesce(nullif(trim(v_branch_elem->>'name'), ''), nullif(trim(v_branch_elem->>'name_ar'), ''), 'Branch ' || v_branch_idx),
      coalesce(nullif(trim(v_branch_elem->>'name_ar'), ''), nullif(trim(v_branch_elem->>'name'), ''), 'فرع ' || v_branch_idx),
      nullif(trim(coalesce(v_branch_elem->>'location', '')), ''),
      nullif(trim(coalesce(v_branch_elem->>'phone', '')), ''),
      (v_branch_idx = 1) or coalesce((v_branch_elem->>'is_headquarters')::boolean, false),
      true
    )
    returning id into v_created_branch_id;

    if v_first_branch_id is null then
      v_first_branch_id := v_created_branch_id;
    end if;
  end loop;

  if p_payload ? 'enabled_modules' and jsonb_typeof(p_payload->'enabled_modules') = 'array' then
    select array_agg(x)
      into v_modules_arr
    from jsonb_array_elements_text(p_payload->'enabled_modules') as t(x);

    foreach v_mod in array array[
      'overview','accounting','treasury','crm','sales','purchases','inventory','pos',
      'expenses','hr','reports','approvals','ai_center','payroll','marketing',
      'subscriptions','documents','knowledge','esign','maintenance','quality',
      'projects','manufacturing','assets','support','automations','analytics','alerts','field_ops'
    ]
    loop
      insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
      values (
        v_tenant_id,
        v_mod,
        (v_mod in ('overview', 'accounting')) or (v_mod = any(coalesce(v_modules_arr, array[]::text[])))
      )
      on conflict (tenant_id, module_key)
      do update set
        is_enabled = excluded.is_enabled,
        updated_at = now();
    end loop;
  end if;

  if v_admin_email <> '' then
    select id into v_admin_role_id
    from public.roles
    where tenant_id = v_tenant_id and code = 'tenant_admin'
    limit 1;

    select p.id into v_admin_user_id
    from public.profiles p
    where lower(p.email) = v_admin_email
    limit 1;

    if v_admin_role_id is not null then
      if v_admin_user_id is not null then
        select id into v_membership_id
        from public.memberships
        where tenant_id = v_tenant_id and user_id = v_admin_user_id
        limit 1;

        if v_membership_id is not null then
          update public.memberships
          set
            role_id = v_admin_role_id,
            branch_scope = 'all',
            default_branch_id = v_first_branch_id,
            status = 'active'
          where id = v_membership_id;
        else
          insert into public.memberships (tenant_id, user_id, role_id, branch_scope, default_branch_id, status)
          values (v_tenant_id, v_admin_user_id, v_admin_role_id, 'all', v_first_branch_id, 'active')
          returning id into v_membership_id;
        end if;

        update public.profiles
        set default_tenant_id = coalesce(default_tenant_id, v_tenant_id)
        where id = v_admin_user_id;

        v_admin_bound := true;
      else
        v_raw_token := md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text);
        v_token_hash := encode(sha256(convert_to(v_raw_token, 'UTF8')), 'hex');

        insert into public.tenant_invitations (
          tenant_id, email, role_id, branch_scope, assigned_branch_ids,
          token_hash, invited_by, status, expires_at
        )
        values (
          v_tenant_id, v_admin_email, v_admin_role_id, 'all', array[]::uuid[],
          v_token_hash, v_actor, 'pending', now() + interval '14 days'
        );
      end if;
    end if;
  end if;

  insert into public.subscription_events (
    tenant_id, event_type, plan_id, new_status,
    max_branches_snapshot, max_users_snapshot, notes, actor_user_id
  )
  values (
    v_tenant_id,
    case when v_status = 'trial' then 'trial_started' else 'plan_changed' end,
    v_plan_id,
    v_status,
    v_max_branches,
    v_max_users,
    'تأسيس متكامل من لوحة إدارة منصة MK ERP',
    v_actor
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_tenant_id, v_actor, 'platform', 'platform.tenant_provisioned_360', 'tenant', v_tenant_id,
    jsonb_build_object(
      'slug', v_slug,
      'name', v_name,
      'branches_count', v_branch_idx,
      'admin_email', nullif(v_admin_email, ''),
      'admin_bound', v_admin_bound
    )
  );

  return jsonb_build_object(
    'tenant_id', v_tenant_id,
    'slug', v_slug,
    'invite_token', v_raw_token,
    'admin_bound', v_admin_bound
  );
end;
$$;

revoke all on function public.platform_provision_tenant_complete(jsonb) from public;
grant execute on function public.platform_provision_tenant_complete(jsonb) to authenticated;

-- ============================================================================
-- 6. RPC: platform_update_tenant_profile_and_tax(p_tenant_id, p_payload)
-- ============================================================================
create or replace function public.platform_update_tenant_profile_and_tax(
  p_tenant_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin']);
  v_cur public.tenants%rowtype;
  v_merged_settings jsonb;
  v_name text;
  v_legal text;
  v_currency text;
  v_tax_num text;
  v_cr text;
  v_tax_act text;
  v_le_id uuid;
begin
  select * into v_cur from public.tenants where id = p_tenant_id;
  if v_cur.id is null then
    raise exception 'الشركة غير موجودة.';
  end if;

  v_name := coalesce(nullif(trim(coalesce(p_payload->>'name', '')), ''), v_cur.name);
  v_legal := coalesce(nullif(trim(coalesce(p_payload->>'legal_name', '')), ''), v_cur.legal_name, v_name);
  v_currency := upper(coalesce(nullif(trim(coalesce(p_payload->>'currency_code', '')), ''), v_cur.currency_code));
  v_tax_num := nullif(trim(coalesce(p_payload->>'tax_registration_number', '')), '');
  v_cr := nullif(trim(coalesce(p_payload->>'commercial_register', '')), '');
  v_tax_act := nullif(trim(coalesce(p_payload->>'tax_activity_code', '')), '');

  v_merged_settings := coalesce(v_cur.settings, '{}'::jsonb) || jsonb_build_object(
    'logo_url', nullif(trim(coalesce(p_payload->>'logo_url', '')), ''),
    'tax_registration_number', v_tax_num,
    'commercial_register', v_cr,
    'tax_activity_code', v_tax_act,
    'eta_environment', coalesce(nullif(p_payload->>'eta_environment', ''), coalesce(v_cur.settings->>'eta_environment', 'disabled')),
    'representative_name', nullif(trim(coalesce(p_payload->>'representative_name', '')), ''),
    'representative_title', nullif(trim(coalesce(p_payload->>'representative_title', '')), ''),
    'company_address', nullif(trim(coalesce(p_payload->>'company_address', '')), ''),
    'enforce_segregation_of_duties', coalesce((p_payload->>'enforce_segregation_of_duties')::boolean, coalesce((v_cur.settings->>'enforce_segregation_of_duties')::boolean, false))
  );

  update public.tenants
  set
    name = v_name,
    legal_name = v_legal,
    currency_code = v_currency,
    timezone = coalesce(nullif(trim(coalesce(p_payload->>'timezone', '')), ''), timezone),
    billing_email = nullif(trim(coalesce(p_payload->>'billing_email', '')), ''),
    billing_phone = nullif(trim(coalesce(p_payload->>'billing_phone', '')), ''),
    is_active = coalesce((p_payload->>'is_active')::boolean, is_active),
    settings = v_merged_settings
  where id = p_tenant_id;

  select id into v_le_id
  from public.legal_entities
  where tenant_id = p_tenant_id
  order by is_default desc, created_at asc
  limit 1;

  if v_le_id is not null then
    update public.legal_entities
    set
      legal_name_ar = v_legal,
      legal_name_en = coalesce(nullif(trim(coalesce(p_payload->>'legal_name_en', '')), ''), legal_name_en, v_legal),
      tax_registration_number = v_tax_num,
      commercial_register = v_cr,
      tax_activity_code = v_tax_act,
      functional_currency = v_currency
    where id = v_le_id;
  else
    insert into public.legal_entities (
      tenant_id, code, legal_name_ar, legal_name_en,
      tax_registration_number, commercial_register, tax_activity_code,
      country_code, functional_currency, is_default, is_active
    )
    values (
      p_tenant_id, 'LE-01', v_legal, v_legal,
      v_tax_num, v_cr, v_tax_act, 'EG', v_currency, true, true
    );
  end if;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'platform', 'platform.tenant_profile_tax_updated', 'tenant', p_tenant_id,
    jsonb_build_object('name', v_name, 'tax_registration_number', v_tax_num, 'commercial_register', v_cr)
  );
end;
$$;

revoke all on function public.platform_update_tenant_profile_and_tax(uuid, jsonb) from public;
grant execute on function public.platform_update_tenant_profile_and_tax(uuid, jsonb) to authenticated;

-- ============================================================================
-- 7. RPC: platform_update_tenant_subscription_full(...)
-- ============================================================================
create or replace function public.platform_update_tenant_subscription_full(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_status text,
  p_billing_cycle text,
  p_max_branches integer,
  p_max_users integer,
  p_locked_price_egp numeric default null,
  p_trial_ends_at timestamptz default null,
  p_period_end timestamptz default null,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin']);
  v_cur public.tenants%rowtype;
  v_cycle text := case when p_billing_cycle = 'annual' then 'annual' else 'monthly' end;
begin
  select * into v_cur from public.tenants where id = p_tenant_id;
  if v_cur.id is null then
    raise exception 'الشركة غير موجودة.';
  end if;

  if coalesce(p_max_branches, 0) < 1 or coalesce(p_max_users, 0) < 1 then
    raise exception 'يجب أن يكون الحد الأقصى للفروع والمستخدمين 1 على الأقل.';
  end if;

  update public.tenants
  set
    plan_id = coalesce(p_plan_id, plan_id),
    subscription_status = p_status,
    billing_cycle = v_cycle,
    max_branches = p_max_branches,
    max_users = p_max_users,
    locked_price_egp = p_locked_price_egp,
    trial_ends_at = p_trial_ends_at,
    current_period_end = coalesce(p_period_end, current_period_end)
  where id = p_tenant_id;

  insert into public.subscription_events (
    tenant_id, event_type, plan_id, previous_status, new_status,
    max_branches_snapshot, max_users_snapshot, notes, actor_user_id
  )
  values (
    p_tenant_id,
    case
      when v_cur.subscription_status is distinct from p_status then 'status_changed'
      when v_cur.plan_id is distinct from p_plan_id then 'plan_changed'
      else 'quota_adjusted'
    end,
    coalesce(p_plan_id, v_cur.plan_id),
    v_cur.subscription_status,
    p_status,
    p_max_branches,
    p_max_users,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''), 'تحديث باقة الاشتراك والتسعير المخصص من لوحة التحكم 360°'),
    v_actor
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'platform', 'platform.subscription_full_updated', 'tenant', p_tenant_id,
    jsonb_build_object(
      'status', p_status,
      'billing_cycle', v_cycle,
      'max_branches', p_max_branches,
      'max_users', p_max_users,
      'locked_price_egp', p_locked_price_egp
    )
  );
end;
$$;

revoke all on function public.platform_update_tenant_subscription_full(uuid, uuid, text, text, integer, integer, numeric, timestamptz, timestamptz, text) from public;
grant execute on function public.platform_update_tenant_subscription_full(uuid, uuid, text, text, integer, integer, numeric, timestamptz, timestamptz, text) to authenticated;

-- ============================================================================
-- 8. RPC: platform_upsert_tenant_branch(...)
-- ============================================================================
create or replace function public.platform_upsert_tenant_branch(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_code text,
  p_name text,
  p_name_ar text,
  p_location text default null,
  p_phone text default null,
  p_is_headquarters boolean default false,
  p_is_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin', 'support_admin']);
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name text := trim(coalesce(p_name, ''));
  v_name_ar text := trim(coalesce(p_name_ar, v_name));
  v_id uuid := p_branch_id;
  v_le_id uuid;
begin
  if v_code = '' or (v_name = '' and v_name_ar = '') then
    raise exception 'يرجى إدخال كود الفرع واسمه.';
  end if;
  if v_name = '' then v_name := v_name_ar; end if;
  if v_name_ar = '' then v_name_ar := v_name; end if;

  if coalesce(p_is_headquarters, false) then
    update public.branches
    set is_headquarters = false
    where tenant_id = p_tenant_id
      and (v_id is null or id <> v_id);
  end if;

  if v_id is not null then
    update public.branches
    set
      code = v_code,
      name = v_name,
      name_ar = v_name_ar,
      location = nullif(trim(coalesce(p_location, '')), ''),
      phone = nullif(trim(coalesce(p_phone, '')), ''),
      is_headquarters = coalesce(p_is_headquarters, is_headquarters),
      is_active = coalesce(p_is_active, is_active)
    where id = v_id and tenant_id = p_tenant_id;

    if not found then
      raise exception 'الفرع غير موجود أو لا يتبع الشركة المحددة.';
    end if;
  else
    select id into v_le_id
    from public.legal_entities
    where tenant_id = p_tenant_id
    order by is_default desc, created_at asc
    limit 1;

    insert into public.branches (
      tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active
    )
    values (
      p_tenant_id, v_le_id, v_code, v_name, v_name_ar,
      nullif(trim(coalesce(p_location, '')), ''),
      nullif(trim(coalesce(p_phone, '')), ''),
      coalesce(p_is_headquarters, false),
      coalesce(p_is_active, true)
    )
    returning id into v_id;
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_id, v_actor, 'platform', 'platform.branch_upserted', 'branch', v_id,
    jsonb_build_object('code', v_code, 'name_ar', v_name_ar, 'is_active', coalesce(p_is_active, true))
  );

  return v_id;
end;
$$;

revoke all on function public.platform_upsert_tenant_branch(uuid, uuid, text, text, text, text, text, boolean, boolean) from public;
grant execute on function public.platform_upsert_tenant_branch(uuid, uuid, text, text, text, text, text, boolean, boolean) to authenticated;

-- ============================================================================
-- 9. RPC: platform_set_tenant_module_entitlement(...) — Company & Per-Branch Scope
-- ============================================================================
create or replace function public.platform_set_tenant_module_entitlement(
  p_tenant_id uuid,
  p_module_key text,
  p_is_enabled boolean,
  p_allowed_branch_ids uuid[] default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin', 'support_admin']);
  v_key text := lower(trim(coalesce(p_module_key, '')));
  v_enabled boolean := p_is_enabled;
  v_existing_cfg jsonb := '{}'::jsonb;
  v_next_cfg jsonb;
  v_branches_json jsonb;
begin
  if v_key = '' then
    raise exception 'يرجى تحديد رمز الوحدة.';
  end if;

  if v_key in ('overview', 'accounting') then
    v_enabled := true;
  end if;

  select coalesce(config, '{}'::jsonb)
    into v_existing_cfg
  from public.tenant_module_entitlements
  where tenant_id = p_tenant_id and module_key = v_key;

  if p_allowed_branch_ids is null or cardinality(p_allowed_branch_ids) = 0 then
    v_branches_json := '[]'::jsonb;
  else
    v_branches_json := to_jsonb(p_allowed_branch_ids);
  end if;

  v_next_cfg := jsonb_set(coalesce(v_existing_cfg, '{}'::jsonb), '{allowed_branch_ids}', v_branches_json, true);

  insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled, config, updated_at)
  values (p_tenant_id, v_key, v_enabled, v_next_cfg, now())
  on conflict (tenant_id, module_key)
  do update set
    is_enabled = excluded.is_enabled,
    config = excluded.config,
    updated_at = now();

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
  )
  values (
    p_tenant_id, v_actor, 'platform', 'platform.module_entitlement_updated', 'tenant_module_entitlement',
    jsonb_build_object(
      'module_key', v_key,
      'is_enabled', v_enabled,
      'allowed_branch_ids', v_branches_json
    )
  );
end;
$$;

revoke all on function public.platform_set_tenant_module_entitlement(uuid, text, boolean, uuid[]) from public;
grant execute on function public.platform_set_tenant_module_entitlement(uuid, text, boolean, uuid[]) to authenticated;

-- ============================================================================
-- 10. RPC: platform_manage_tenant_member(...)
-- Assign existing user, update role/branches/status, or issue secure invitation
-- ============================================================================
create or replace function public.platform_manage_tenant_member(
  p_tenant_id uuid,
  p_membership_id uuid,
  p_email text,
  p_role_id uuid,
  p_branch_scope text default 'all',
  p_branch_ids uuid[] default array[]::uuid[],
  p_status text default 'active'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'support_admin']);
  v_email text := lower(trim(coalesce(p_email, '')));
  v_scope text := case when p_branch_scope = 'assigned' then 'assigned' else 'all' end;
  v_status text := case when p_status in ('active', 'suspended', 'invited') then p_status else 'active' end;
  v_valid_branch_ids uuid[];
  v_default_branch uuid;
  v_membership_id uuid := p_membership_id;
  v_user_id uuid;
  v_bid uuid;
  v_raw_token text;
  v_token_hash text;
begin
  if not exists (
    select 1 from public.roles r where r.id = p_role_id and r.tenant_id = p_tenant_id
  ) then
    raise exception 'الدور الوظيفي المختار لا يتبع هذه الشركة.';
  end if;

  if v_scope = 'assigned' then
    select coalesce(array_agg(b.id), array[]::uuid[])
      into v_valid_branch_ids
    from public.branches b
    where b.tenant_id = p_tenant_id
      and b.id = any(coalesce(p_branch_ids, array[]::uuid[]));

    if cardinality(v_valid_branch_ids) = 0 then
      raise exception 'يرجى تحديد فرع واحد على الأقل عند اختيار نطاق فروع محدد.';
    end if;
    v_default_branch := v_valid_branch_ids[1];
  else
    v_valid_branch_ids := array[]::uuid[];
    select id into v_default_branch
    from public.branches
    where tenant_id = p_tenant_id
    order by is_headquarters desc, created_at asc
    limit 1;
  end if;

  if v_membership_id is not null then
    update public.memberships
    set
      role_id = p_role_id,
      branch_scope = v_scope,
      default_branch_id = v_default_branch,
      status = v_status
    where id = v_membership_id and tenant_id = p_tenant_id;

    if not found then
      raise exception 'العضوية المطلوبة غير موجودة.';
    end if;

    delete from public.membership_branches where membership_id = v_membership_id;
    if v_scope = 'assigned' then
      foreach v_bid in array v_valid_branch_ids
      loop
        insert into public.membership_branches (tenant_id, membership_id, branch_id)
        values (p_tenant_id, v_membership_id, v_bid)
        on conflict do nothing;
      end loop;
    end if;

    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, v_actor, 'platform', 'platform.member_updated', 'membership', v_membership_id,
      jsonb_build_object('role_id', p_role_id, 'branch_scope', v_scope, 'status', v_status)
    );

    return jsonb_build_object('mode', 'updated', 'membership_id', v_membership_id);
  end if;

  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'يرجى إدخال بريد إلكتروني صحيح للمستخدم.';
  end if;

  select p.id into v_user_id
  from public.profiles p
  where lower(p.email) = v_email
  limit 1;

  if v_user_id is not null then
    select id into v_membership_id
    from public.memberships
    where tenant_id = p_tenant_id and user_id = v_user_id
    limit 1;

    if v_membership_id is not null then
      update public.memberships
      set
        role_id = p_role_id,
        branch_scope = v_scope,
        default_branch_id = v_default_branch,
        status = 'active'
      where id = v_membership_id;
    else
      insert into public.memberships (
        tenant_id, user_id, role_id, branch_scope, default_branch_id, status
      )
      values (
        p_tenant_id, v_user_id, p_role_id, v_scope, v_default_branch, 'active'
      )
      returning id into v_membership_id;
    end if;

    delete from public.membership_branches where membership_id = v_membership_id;
    if v_scope = 'assigned' then
      foreach v_bid in array v_valid_branch_ids
      loop
        insert into public.membership_branches (tenant_id, membership_id, branch_id)
        values (p_tenant_id, v_membership_id, v_bid)
        on conflict do nothing;
      end loop;
    end if;

    update public.profiles
    set default_tenant_id = coalesce(default_tenant_id, p_tenant_id)
    where id = v_user_id;

    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, v_actor, 'platform', 'platform.member_assigned', 'membership', v_membership_id,
      jsonb_build_object('email', v_email, 'role_id', p_role_id, 'branch_scope', v_scope)
    );

    return jsonb_build_object('mode', 'direct_member', 'membership_id', v_membership_id);
  end if;

  -- User has not signed up in auth/profiles yet -> issue secure invitation token
  v_raw_token := md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text);
  v_token_hash := encode(sha256(convert_to(v_raw_token, 'UTF8')), 'hex');

  insert into public.tenant_invitations (
    tenant_id, email, role_id, branch_scope, assigned_branch_ids,
    token_hash, invited_by, status, expires_at
  )
  values (
    p_tenant_id, v_email, p_role_id, v_scope, v_valid_branch_ids,
    v_token_hash, v_actor, 'pending', now() + interval '14 days'
  );

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
  )
  values (
    p_tenant_id, v_actor, 'platform', 'platform.member_invited', 'tenant_invitation',
    jsonb_build_object('email', v_email, 'role_id', p_role_id, 'branch_scope', v_scope)
  );

  return jsonb_build_object('mode', 'invitation_created', 'invite_token', v_raw_token);
end;
$$;

revoke all on function public.platform_manage_tenant_member(uuid, uuid, text, uuid, text, uuid[], text) from public;
grant execute on function public.platform_manage_tenant_member(uuid, uuid, text, uuid, text, uuid[], text) to authenticated;

-- ============================================================================
-- 11. RPC: platform_upsert_tenant_role_permissions(...)
-- ============================================================================
create or replace function public.platform_upsert_tenant_role_permissions(
  p_tenant_id uuid,
  p_role_id uuid,
  p_code text,
  p_name text,
  p_name_ar text,
  p_description_ar text,
  p_permission_keys text[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'support_admin']);
  v_role_id uuid := p_role_id;
  v_code text := lower(regexp_replace(trim(coalesce(p_code, '')), '[^a-z0-9_]+', '_', 'g'));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name text := trim(coalesce(p_name, v_name_ar));
  v_existing_code text;
  v_perm text;
  v_clean_perms text[];
begin
  if v_name_ar = '' then
    raise exception 'يرجى إدخال اسم الدور الوظيفي.';
  end if;

  select coalesce(array_agg(distinct k), array[]::text[])
    into v_clean_perms
  from public.permissions perm
  where perm.key = any(coalesce(p_permission_keys, array[]::text[]));

  if v_role_id is not null then
    select code into v_existing_code
    from public.roles
    where id = v_role_id and tenant_id = p_tenant_id;

    if v_existing_code is null then
      raise exception 'الدور المطلوب غير موجود داخل هذه الشركة.';
    end if;

    if v_existing_code = 'tenant_admin' then
      v_clean_perms := array(
        select distinct unnest(array_cat(v_clean_perms, array['tenant.read', 'roles.read', 'members.read']))
      );
    end if;

    update public.roles
    set
      name = coalesce(nullif(v_name, ''), name),
      name_ar = v_name_ar,
      description_ar = nullif(trim(coalesce(p_description_ar, '')), '')
    where id = v_role_id and tenant_id = p_tenant_id;
  else
    if v_code = '' then
      v_code := 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    end if;

    insert into public.roles (tenant_id, code, name, name_ar, description_ar, is_system)
    values (
      p_tenant_id, v_code, coalesce(nullif(v_name, ''), v_name_ar),
      v_name_ar, nullif(trim(coalesce(p_description_ar, '')), ''), false
    )
    returning id into v_role_id;
  end if;

  delete from public.role_permissions
  where role_id = v_role_id and tenant_id = p_tenant_id;

  foreach v_perm in array v_clean_perms
  loop
    insert into public.role_permissions (tenant_id, role_id, permission_key)
    values (p_tenant_id, v_role_id, v_perm)
    on conflict (role_id, permission_key) do nothing;
  end loop;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'platform', 'platform.role_permissions_updated', 'role', v_role_id,
    jsonb_build_object('name_ar', v_name_ar, 'permissions_count', cardinality(v_clean_perms))
  );

  return v_role_id;
end;
$$;

revoke all on function public.platform_upsert_tenant_role_permissions(uuid, uuid, text, text, text, text, text[]) from public;
grant execute on function public.platform_upsert_tenant_role_permissions(uuid, uuid, text, text, text, text, text[]) to authenticated;

-- ============================================================================
-- 12. RPCs: platform_save_provider_profile & platform_upsert_subscription_contract
-- ============================================================================
create or replace function public.platform_save_provider_profile(
  p_payload jsonb
)
returns public.platform_provider_profile
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin']);
  v_row public.platform_provider_profile%rowtype;
begin
  insert into public.platform_provider_profile (
    id, company_name_ar, company_name_en, tagline_ar, website_url,
    designer_name_ar, designer_title_ar, support_email, support_phone,
    address_ar, tax_registration_number, commercial_register, logo_url,
    stamp_label_ar, bank_payment_details, about_summary_ar, updated_at
  )
  values (
    1,
    coalesce(nullif(trim(p_payload->>'company_name_ar'), ''), 'MS.HUB Digital — للحلول الرقمية ونظم المؤسسات'),
    coalesce(nullif(trim(p_payload->>'company_name_en'), ''), 'MS.HUB Digital'),
    coalesce(nullif(trim(p_payload->>'tagline_ar'), ''), 'شريكك الاستراتيجي في التحول الرقمي وبناء أنظمة ERP الذكية'),
    coalesce(nullif(trim(p_payload->>'website_url'), ''), 'https://mshubdigital.com'),
    coalesce(nullif(trim(p_payload->>'designer_name_ar'), ''), 'مينا بهاء — MS.HUB Digital'),
    coalesce(nullif(trim(p_payload->>'designer_title_ar'), ''), 'مؤسس ومصمم معمارية نظم ERP'),
    coalesce(nullif(trim(p_payload->>'support_email'), ''), 'minakarim8080@gmail.com'),
    coalesce(nullif(trim(p_payload->>'support_phone'), ''), '+20 100 000 0000'),
    coalesce(nullif(trim(p_payload->>'address_ar'), ''), 'القاهرة، جمهورية مصر العربية'),
    nullif(trim(coalesce(p_payload->>'tax_registration_number', '')), ''),
    nullif(trim(coalesce(p_payload->>'commercial_register', '')), ''),
    nullif(trim(coalesce(p_payload->>'logo_url', '')), ''),
    coalesce(nullif(trim(p_payload->>'stamp_label_ar'), ''), 'الختم الرسمي المعتمد — MS.HUB Digital'),
    nullif(trim(coalesce(p_payload->>'bank_payment_details', '')), ''),
    coalesce(nullif(trim(p_payload->>'about_summary_ar'), ''), 'MS.HUB Digital بيت خبرة متخصص في نظم ERP والذكاء الاصطناعي.'),
    now()
  )
  on conflict (id)
  do update set
    company_name_ar = excluded.company_name_ar,
    company_name_en = excluded.company_name_en,
    tagline_ar = excluded.tagline_ar,
    website_url = excluded.website_url,
    designer_name_ar = excluded.designer_name_ar,
    designer_title_ar = excluded.designer_title_ar,
    support_email = excluded.support_email,
    support_phone = excluded.support_phone,
    address_ar = excluded.address_ar,
    tax_registration_number = excluded.tax_registration_number,
    commercial_register = excluded.commercial_register,
    logo_url = excluded.logo_url,
    stamp_label_ar = excluded.stamp_label_ar,
    bank_payment_details = excluded.bank_payment_details,
    about_summary_ar = excluded.about_summary_ar,
    updated_at = now()
  returning * into v_row;

  insert into public.audit_logs (
    actor_user_id, actor_scope, action, entity_type, metadata
  )
  values (
    v_actor, 'platform', 'platform.provider_profile_updated', 'platform_provider_profile',
    jsonb_build_object('company_name_en', v_row.company_name_en, 'website_url', v_row.website_url)
  );

  return v_row;
end;
$$;

revoke all on function public.platform_save_provider_profile(jsonb) from public;
grant execute on function public.platform_save_provider_profile(jsonb) to authenticated;

create or replace function public.platform_upsert_subscription_contract(
  p_payload jsonb
)
returns public.platform_subscription_contracts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin']);
  v_id uuid := nullif(p_payload->>'id', '')::uuid;
  v_tenant_id uuid := nullif(p_payload->>'tenant_id', '')::uuid;
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'draft');
  v_contract_number text := nullif(trim(coalesce(p_payload->>'contract_number', '')), '');
  v_seq integer;
  v_row public.platform_subscription_contracts%rowtype;
begin
  if v_tenant_id is null then
    raise exception 'يرجى تحديد الشركة المشتركة قبل حفظ العقد.';
  end if;

  if v_contract_number is null then
    select count(*) + 1 into v_seq from public.platform_subscription_contracts;
    v_contract_number := 'MSHUB-CTR-' || to_char(current_date, 'YYYY') || '-' || lpad(v_seq::text, 4, '0');
  end if;

  if v_id is not null then
    update public.platform_subscription_contracts
    set
      contract_number = v_contract_number,
      plan_id = nullif(p_payload->>'plan_id', '')::uuid,
      status = v_status,
      title_ar = coalesce(nullif(trim(p_payload->>'title_ar'), ''), title_ar),
      issue_date = coalesce(nullif(p_payload->>'issue_date', '')::date, issue_date),
      start_date = coalesce(nullif(p_payload->>'start_date', '')::date, start_date),
      end_date = nullif(p_payload->>'end_date', '')::date,
      billing_cycle = coalesce(nullif(p_payload->>'billing_cycle', ''), billing_cycle),
      currency_code = coalesce(nullif(p_payload->>'currency_code', ''), currency_code),
      setup_fee = coalesce(nullif(p_payload->>'setup_fee', '')::numeric, 0),
      recurring_amount = coalesce(nullif(p_payload->>'recurring_amount', '')::numeric, 0),
      discount_amount = coalesce(nullif(p_payload->>'discount_amount', '')::numeric, 0),
      tax_rate = coalesce(nullif(p_payload->>'tax_rate', '')::numeric, 0.14),
      tax_amount = coalesce(nullif(p_payload->>'tax_amount', '')::numeric, 0),
      total_amount = coalesce(nullif(p_payload->>'total_amount', '')::numeric, 0),
      provider_snapshot = coalesce(p_payload->'provider_snapshot', provider_snapshot),
      client_snapshot = coalesce(p_payload->'client_snapshot', client_snapshot),
      scope_snapshot = coalesce(p_payload->'scope_snapshot', scope_snapshot),
      clauses = coalesce(p_payload->'clauses', clauses),
      special_terms = nullif(p_payload->>'special_terms', ''),
      provider_signatory_name = nullif(p_payload->>'provider_signatory_name', ''),
      provider_signatory_title = nullif(p_payload->>'provider_signatory_title', ''),
      client_signatory_name = nullif(p_payload->>'client_signatory_name', ''),
      client_signatory_title = nullif(p_payload->>'client_signatory_title', ''),
      signed_at = case
        when v_status = 'signed' then coalesce(signed_at, now())
        else signed_at
      end,
      updated_at = now()
    where id = v_id and tenant_id = v_tenant_id
    returning * into v_row;

    if v_row.id is null then
      raise exception 'العقد غير موجود.';
    end if;
  else
    insert into public.platform_subscription_contracts (
      contract_number, tenant_id, plan_id, status, title_ar,
      issue_date, start_date, end_date, billing_cycle, currency_code,
      setup_fee, recurring_amount, discount_amount, tax_rate, tax_amount, total_amount,
      provider_snapshot, client_snapshot, scope_snapshot, clauses, special_terms,
      provider_signatory_name, provider_signatory_title,
      client_signatory_name, client_signatory_title,
      signed_at, created_by
    )
    values (
      v_contract_number,
      v_tenant_id,
      nullif(p_payload->>'plan_id', '')::uuid,
      v_status,
      coalesce(nullif(trim(p_payload->>'title_ar'), ''), 'عقد ترخيص واشتراك وتوريد نظام MK ERP السحابي'),
      coalesce(nullif(p_payload->>'issue_date', '')::date, current_date),
      coalesce(nullif(p_payload->>'start_date', '')::date, current_date),
      nullif(p_payload->>'end_date', '')::date,
      coalesce(nullif(p_payload->>'billing_cycle', ''), 'annual'),
      coalesce(nullif(p_payload->>'currency_code', ''), 'EGP'),
      coalesce(nullif(p_payload->>'setup_fee', '')::numeric, 0),
      coalesce(nullif(p_payload->>'recurring_amount', '')::numeric, 0),
      coalesce(nullif(p_payload->>'discount_amount', '')::numeric, 0),
      coalesce(nullif(p_payload->>'tax_rate', '')::numeric, 0.14),
      coalesce(nullif(p_payload->>'tax_amount', '')::numeric, 0),
      coalesce(nullif(p_payload->>'total_amount', '')::numeric, 0),
      coalesce(p_payload->'provider_snapshot', '{}'::jsonb),
      coalesce(p_payload->'client_snapshot', '{}'::jsonb),
      coalesce(p_payload->'scope_snapshot', '{}'::jsonb),
      coalesce(p_payload->'clauses', '[]'::jsonb),
      nullif(p_payload->>'special_terms', ''),
      nullif(p_payload->>'provider_signatory_name', ''),
      nullif(p_payload->>'provider_signatory_title', ''),
      nullif(p_payload->>'client_signatory_name', ''),
      nullif(p_payload->>'client_signatory_title', ''),
      case when v_status = 'signed' then now() else null end,
      v_actor
    )
    returning * into v_row;
  end if;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_tenant_id, v_actor, 'platform', 'platform.subscription_contract_saved', 'platform_subscription_contract', v_row.id,
    jsonb_build_object('contract_number', v_row.contract_number, 'status', v_row.status, 'total_amount', v_row.total_amount)
  );

  return v_row;
end;
$$;

revoke all on function public.platform_upsert_subscription_contract(jsonb) from public;
grant execute on function public.platform_upsert_subscription_contract(jsonb) to authenticated;

create or replace function public.platform_update_contract_status(
  p_contract_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.assert_platform_admin(array['super_admin', 'billing_admin']);
  v_tenant_id uuid;
  v_num text;
begin
  if p_status not in ('draft', 'issued', 'signed', 'expired', 'cancelled') then
    raise exception 'حالة العقد غير صالحة.';
  end if;

  update public.platform_subscription_contracts
  set
    status = p_status,
    signed_at = case when p_status = 'signed' then coalesce(signed_at, now()) else signed_at end,
    updated_at = now()
  where id = p_contract_id
  returning tenant_id, contract_number into v_tenant_id, v_num;

  if v_tenant_id is null then
    raise exception 'العقد غير موجود.';
  end if;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_tenant_id, v_actor, 'platform', 'platform.subscription_contract_status_changed', 'platform_subscription_contract', p_contract_id,
    jsonb_build_object('contract_number', v_num, 'status', p_status)
  );
end;
$$;

revoke all on function public.platform_update_contract_status(uuid, text) from public;
grant execute on function public.platform_update_contract_status(uuid, text) to authenticated;

notify pgrst, 'reload schema';
