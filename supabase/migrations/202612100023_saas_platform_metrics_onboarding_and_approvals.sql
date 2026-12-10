-- ============================================================================
-- MK ERP - Phase 11 & 12: Platform Metrics, Quota Guards, Self-Service Onboarding
-- and Unified Approvals Center
-- ============================================================================

-- 1. SaaS Subscription Lifecycle Events (Immutable Audit History)
create table if not exists public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_type text not null check (
    event_type in (
      'trial_started',
      'plan_changed',
      'status_changed',
      'quota_adjusted',
      'renewed',
      'suspended'
    )
  ),
  plan_id uuid references public.subscription_plans(id) on delete set null,
  previous_status text,
  new_status text,
  max_branches_snapshot integer,
  max_users_snapshot integer,
  notes text,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_subscription_events_tenant_created
  on public.subscription_events(tenant_id, created_at desc);

alter table public.subscription_events enable row level security;
alter table public.subscription_events force row level security;

drop policy if exists subscription_events_select_member_or_platform on public.subscription_events;
create policy subscription_events_select_member_or_platform
  on public.subscription_events
  for select
  using (
    public.is_platform_admin()
    or public.has_tenant_permission(tenant_id, 'tenant.read')
  );

drop policy if exists subscription_events_insert_platform_only on public.subscription_events;
create policy subscription_events_insert_platform_only
  on public.subscription_events
  for insert
  with check (public.is_platform_admin());

-- 2. Database-level SaaS Quota Enforcement Triggers
create or replace function public.guard_tenant_branch_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max_branches integer;
  v_active_count integer;
begin
  if (tg_op = 'INSERT' and new.is_active = true)
     or (tg_op = 'UPDATE' and new.is_active = true and coalesce(old.is_active, false) = false) then

    select t.max_branches
      into v_max_branches
    from public.tenants t
    where t.id = new.tenant_id
    for update;

    if not found then
      raise exception 'Tenant not found.' using errcode = 'P0002';
    end if;

    select count(*)::integer
      into v_active_count
    from public.branches b
    where b.tenant_id = new.tenant_id
      and b.is_active = true
      and (tg_op = 'INSERT' or b.id <> new.id);

    if v_active_count >= v_max_branches then
      raise exception 'Tenant branch quota exceeded (max_branches = %). Upgrade subscription plan to add more branches.', v_max_branches
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_tenant_branch_quota on public.branches;
create trigger trg_guard_tenant_branch_quota
  before insert or update of is_active on public.branches
  for each row
  execute function public.guard_tenant_branch_quota();

create or replace function public.guard_tenant_membership_quota()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max_users integer;
  v_used_count integer;
begin
  if (tg_op = 'INSERT' and new.status in ('active', 'invited'))
     or (tg_op = 'UPDATE' and new.status in ('active', 'invited') and old.status not in ('active', 'invited')) then

    select t.max_users
      into v_max_users
    from public.tenants t
    where t.id = new.tenant_id
    for update;

    if not found then
      raise exception 'Tenant not found.' using errcode = 'P0002';
    end if;

    select count(*)::integer
      into v_used_count
    from public.memberships m
    where m.tenant_id = new.tenant_id
      and m.status in ('active', 'invited')
      and (tg_op = 'INSERT' or m.id <> new.id);

    if v_used_count >= v_max_users then
      raise exception 'Tenant user quota exceeded (max_users = %). Upgrade subscription plan to add more users.', v_max_users
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_tenant_membership_quota on public.memberships;
create trigger trg_guard_tenant_membership_quota
  before insert or update of status on public.memberships
  for each row
  execute function public.guard_tenant_membership_quota();

-- 3. Platform Administration Usage & Health RPCs (Platform Admin Only)
create or replace function public.get_platform_tenant_usage()
returns table (
  tenant_id uuid,
  slug text,
  name text,
  legal_name text,
  plan_id uuid,
  plan_code text,
  plan_name_ar text,
  subscription_status text,
  trial_ends_at timestamptz,
  is_active boolean,
  currency_code text,
  max_branches integer,
  max_users integer,
  branches_count integer,
  active_users_count integer,
  journals_count integer,
  sales_invoices_count integer,
  purchase_invoices_count integer,
  items_count integer,
  audit_logs_count integer,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Access denied: platform administrator privileges required.'
      using errcode = '42501';
  end if;

  return query
  select
    t.id as tenant_id,
    t.slug,
    t.name,
    t.legal_name,
    t.plan_id,
    sp.code as plan_code,
    sp.name_ar as plan_name_ar,
    t.subscription_status,
    t.trial_ends_at,
    t.is_active,
    t.currency_code,
    t.max_branches,
    t.max_users,
    (select count(*)::integer from public.branches b where b.tenant_id = t.id and b.is_active = true) as branches_count,
    (select count(*)::integer from public.memberships m where m.tenant_id = t.id and m.status in ('active', 'invited')) as active_users_count,
    (select count(*)::integer from public.journal_entries je where je.tenant_id = t.id) as journals_count,
    (select count(*)::integer from public.sales_invoices si where si.tenant_id = t.id) as sales_invoices_count,
    (select count(*)::integer from public.purchase_invoices pi where pi.tenant_id = t.id) as purchase_invoices_count,
    (select count(*)::integer from public.items it where it.tenant_id = t.id) as items_count,
    (select count(*)::integer from public.audit_logs al where al.tenant_id = t.id) as audit_logs_count,
    t.created_at
  from public.tenants t
  left join public.subscription_plans sp on sp.id = t.plan_id
  order by t.created_at desc;
end;
$$;

create or replace function public.get_platform_system_health()
returns table (
  total_tables integer,
  rls_enabled_tables integer,
  total_tenants integer,
  active_tenants integer,
  trial_tenants integer,
  suspended_tenants integer,
  past_due_tenants integer,
  total_branches integer,
  total_users integer,
  total_posted_journals integer,
  total_audit_logs integer,
  db_size_bytes bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Access denied: platform administrator privileges required.'
      using errcode = '42501';
  end if;

  return query
  select
    (
      select count(*)::integer
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    ) as total_tables,
    (
      select count(*)::integer
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity = true
    ) as rls_enabled_tables,
    (select count(*)::integer from public.tenants) as total_tenants,
    (select count(*)::integer from public.tenants where subscription_status = 'active') as active_tenants,
    (select count(*)::integer from public.tenants where subscription_status = 'trial') as trial_tenants,
    (select count(*)::integer from public.tenants where subscription_status = 'suspended') as suspended_tenants,
    (select count(*)::integer from public.tenants where subscription_status = 'past_due') as past_due_tenants,
    (select count(*)::integer from public.branches where is_active = true) as total_branches,
    (select count(*)::integer from public.profiles where is_active = true) as total_users,
    (select count(*)::integer from public.journal_entries where status = 'posted') as total_posted_journals,
    (select count(*)::integer from public.audit_logs) as total_audit_logs,
    pg_database_size(current_database())::bigint as db_size_bytes;
end;
$$;

create or replace function public.platform_update_tenant_subscription(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_subscription_status text,
  p_max_branches integer,
  p_max_users integer,
  p_trial_ends_at timestamptz default null,
  p_notes text default null
)
returns table (
  tenant_id uuid,
  subscription_status text,
  max_branches integer,
  max_users integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.tenants%rowtype;
  v_event_type text;
begin
  if not public.is_platform_admin() then
    raise exception 'Access denied: platform administrator privileges required.'
      using errcode = '42501';
  end if;

  if p_subscription_status not in ('trial', 'active', 'past_due', 'suspended', 'archived') then
    raise exception 'Invalid subscription status: %', p_subscription_status
      using errcode = 'P0001';
  end if;

  if p_max_branches < 1 or p_max_users < 1 then
    raise exception 'Quotas max_branches and max_users must be at least 1.'
      using errcode = 'P0001';
  end if;

  if p_plan_id is not null and not exists (select 1 from public.subscription_plans sp where sp.id = p_plan_id) then
    raise exception 'Selected subscription plan does not exist.'
      using errcode = 'P0001';
  end if;

  select *
    into v_existing
  from public.tenants t
  where t.id = p_tenant_id
  for update;

  if not found then
    raise exception 'Tenant not found.' using errcode = 'P0002';
  end if;

  update public.tenants t
  set
    plan_id = coalesce(p_plan_id, t.plan_id),
    subscription_status = p_subscription_status,
    max_branches = p_max_branches,
    max_users = p_max_users,
    trial_ends_at = p_trial_ends_at,
    is_active = (p_subscription_status <> 'archived'),
    updated_at = now()
  where t.id = p_tenant_id;

  if p_subscription_status = 'suspended' then
    v_event_type := 'suspended';
  elsif p_plan_id is not null and p_plan_id is distinct from v_existing.plan_id then
    v_event_type := 'plan_changed';
  elsif p_max_branches is distinct from v_existing.max_branches
        or p_max_users is distinct from v_existing.max_users then
    v_event_type := 'quota_adjusted';
  elsif p_subscription_status = 'active' and v_existing.subscription_status in ('trial', 'past_due', 'suspended') then
    v_event_type := 'renewed';
  else
    v_event_type := 'status_changed';
  end if;

  insert into public.subscription_events (
    tenant_id,
    event_type,
    plan_id,
    previous_status,
    new_status,
    max_branches_snapshot,
    max_users_snapshot,
    notes,
    actor_user_id
  )
  values (
    p_tenant_id,
    v_event_type,
    coalesce(p_plan_id, v_existing.plan_id),
    v_existing.subscription_status,
    p_subscription_status,
    p_max_branches,
    p_max_users,
    nullif(trim(coalesce(p_notes, '')), ''),
    auth.uid()
  );

  insert into public.audit_logs (
    tenant_id,
    actor_user_id,
    actor_scope,
    action,
    entity_type,
    entity_id,
    metadata
  )
  values (
    p_tenant_id,
    auth.uid(),
    'platform',
    'platform.tenant_subscription_managed',
    'tenant',
    p_tenant_id,
    jsonb_build_object(
      'event_type', v_event_type,
      'previous_status', v_existing.subscription_status,
      'new_status', p_subscription_status,
      'plan_id', coalesce(p_plan_id, v_existing.plan_id),
      'max_branches', p_max_branches,
      'max_users', p_max_users,
      'notes', nullif(trim(coalesce(p_notes, '')), '')
    )
  );

  return query
  select p_tenant_id, p_subscription_status, p_max_branches, p_max_users;
end;
$$;

-- 4. Customer Self-Service Onboarding RPC
create or replace function public.onboard_new_tenant(
  p_company_name text,
  p_legal_name text default null,
  p_slug text default null,
  p_branch_name_ar text default 'الفرع الرئيسي',
  p_branch_name_en text default 'Main Branch',
  p_plan_code text default 'business',
  p_currency_code text default 'EGP'
)
returns table (
  tenant_id uuid,
  branch_id uuid,
  slug text,
  trial_ends_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_name text := trim(coalesce(p_company_name, ''));
  v_clean_slug text;
  v_currency text := upper(trim(coalesce(p_currency_code, 'EGP')));
  v_plan public.subscription_plans%rowtype;
  v_tenant_id uuid;
  v_branch_id uuid;
  v_admin_role_id uuid;
  v_trial_ends_at timestamptz;
  v_auth_email text;
  v_auth_name text;
begin
  if v_user_id is null then
    raise exception 'Authentication required to onboard a company.'
      using errcode = '42501';
  end if;

  if char_length(v_clean_name) < 2 then
    raise exception 'Company name must be at least 2 characters.'
      using errcode = 'P0001';
  end if;

  if char_length(v_currency) <> 3 then
    raise exception 'Currency code must be a 3-letter ISO code.'
      using errcode = 'P0001';
  end if;

  v_clean_slug := trim(both '-' from regexp_replace(
    lower(trim(coalesce(nullif(trim(coalesce(p_slug, '')), ''), v_clean_name))),
    '[^a-z0-9]+',
    '-',
    'g'
  ));

  if char_length(v_clean_slug) < 3 then
    raise exception 'Please provide an English slug of at least 3 alphanumeric characters.'
      using errcode = 'P0001';
  end if;

  -- Ensure profile row exists for caller
  select u.email, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1), 'MK ERP User')
    into v_auth_email, v_auth_name
  from auth.users u
  where u.id = v_user_id;

  insert into public.profiles (id, email, full_name, locale, is_active)
  values (v_user_id, coalesce(v_auth_email, ''), coalesce(v_auth_name, 'MK ERP User'), 'ar', true)
  on conflict (id) do nothing;

  select *
    into v_plan
  from public.subscription_plans sp
  where sp.code = trim(coalesce(p_plan_code, 'business'))
    and sp.is_active = true;

  if not found then
    raise exception 'Selected subscription plan is not available.'
      using errcode = 'P0001';
  end if;

  v_trial_ends_at := now() + make_interval(days => greatest(coalesce(v_plan.trial_days, 14), 1));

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
    is_active
  )
  values (
    v_clean_slug,
    v_clean_name,
    nullif(trim(coalesce(p_legal_name, '')), ''),
    v_plan.id,
    'trial',
    v_trial_ends_at,
    v_plan.max_branches,
    v_plan.max_users,
    v_currency,
    'ar',
    'Africa/Cairo',
    true
  )
  returning id into v_tenant_id;

  -- Provision RBAC roles and default permissions
  perform public.provision_tenant_defaults(v_tenant_id);

  -- Create HQ Branch
  insert into public.branches (
    tenant_id,
    code,
    name,
    name_ar,
    is_headquarters,
    is_active
  )
  values (
    v_tenant_id,
    'HQ-01',
    coalesce(nullif(trim(coalesce(p_branch_name_en, '')), ''), 'Main Branch'),
    coalesce(nullif(trim(coalesce(p_branch_name_ar, '')), ''), 'الفرع الرئيسي'),
    true,
    true
  )
  returning id into v_branch_id;

  -- Assign calling user as tenant_admin with all-branch scope
  select r.id
    into v_admin_role_id
  from public.roles r
  where r.tenant_id = v_tenant_id
    and r.code = 'tenant_admin';

  insert into public.memberships (
    tenant_id,
    user_id,
    role_id,
    branch_scope,
    default_branch_id,
    status
  )
  values (
    v_tenant_id,
    v_user_id,
    v_admin_role_id,
    'all',
    v_branch_id,
    'active'
  );

  update public.profiles
  set default_tenant_id = v_tenant_id
  where id = v_user_id
    and default_tenant_id is null;

  insert into public.subscription_events (
    tenant_id,
    event_type,
    plan_id,
    previous_status,
    new_status,
    max_branches_snapshot,
    max_users_snapshot,
    notes,
    actor_user_id
  )
  values (
    v_tenant_id,
    'trial_started',
    v_plan.id,
    null,
    'trial',
    v_plan.max_branches,
    v_plan.max_users,
    'Self-service onboarding trial started',
    v_user_id
  );

  insert into public.audit_logs (
    tenant_id,
    branch_id,
    actor_user_id,
    actor_scope,
    action,
    entity_type,
    entity_id,
    metadata
  )
  values (
    v_tenant_id,
    v_branch_id,
    v_user_id,
    'tenant',
    'tenant.self_onboarded',
    'tenant',
    v_tenant_id,
    jsonb_build_object(
      'slug', v_clean_slug,
      'plan_code', v_plan.code,
      'trial_ends_at', v_trial_ends_at
    )
  );

  return query
  select v_tenant_id, v_branch_id, v_clean_slug, v_trial_ends_at;
end;
$$;

-- 5. Unified Approvals Inbox RPC
create or replace function public.get_pending_approvals_inbox(
  p_tenant_id uuid,
  p_branch_id uuid default null
)
returns table (
  document_type text,
  document_id uuid,
  document_number text,
  document_date date,
  title text,
  counterparty text,
  amount numeric,
  status text,
  branch_id uuid,
  branch_name text,
  detail_href text,
  can_approve boolean,
  can_post boolean,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_can_read_journals boolean;
  v_can_approve_journals boolean;
  v_can_post_journals boolean;
  v_can_read_vouchers boolean;
  v_can_approve_vouchers boolean;
  v_can_post_vouchers boolean;
  v_can_read_expenses boolean;
  v_can_approve_expenses boolean;
  v_can_post_expenses boolean;
  v_can_read_sales boolean;
  v_can_post_sales boolean;
  v_can_read_purchases boolean;
  v_can_post_purchases boolean;
begin
  if not public.is_tenant_member(p_tenant_id) then
    raise exception 'Access denied: user is not an active member of this tenant.'
      using errcode = '42501';
  end if;

  v_can_read_journals    := public.has_tenant_permission(p_tenant_id, 'accounting.journals.read');
  v_can_approve_journals := public.has_tenant_permission(p_tenant_id, 'accounting.journals.approve');
  v_can_post_journals    := public.has_tenant_permission(p_tenant_id, 'accounting.journals.post');

  v_can_read_vouchers    := public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.read');
  v_can_approve_vouchers := public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.approve');
  v_can_post_vouchers    := public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.post');

  v_can_read_expenses    := public.has_tenant_permission(p_tenant_id, 'expenses.read');
  v_can_approve_expenses := public.has_tenant_permission(p_tenant_id, 'expenses.approve');
  v_can_post_expenses    := public.has_tenant_permission(p_tenant_id, 'expenses.post');

  v_can_read_sales       := public.has_tenant_permission(p_tenant_id, 'sales.read');
  v_can_post_sales       := public.has_tenant_permission(p_tenant_id, 'sales.post');

  v_can_read_purchases   := public.has_tenant_permission(p_tenant_id, 'purchases.read');
  v_can_post_purchases   := public.has_tenant_permission(p_tenant_id, 'purchases.post');

  return query
  -- 1. Draft Journal Entries
  select
    'journal_entry'::text as document_type,
    je.id as document_id,
    coalesce(je.entry_number, 'مسودة قيد') as document_number,
    je.entry_date as document_date,
    je.description as title,
    coalesce(je.reference_number, je.source_module) as counterparty,
    greatest(je.total_debit, je.total_credit) as amount,
    case when je.approved_by is not null then 'approved'::text else 'draft'::text end as status,
    null::uuid as branch_id,
    null::text as branch_name,
    ('/accounting/journals/' || je.id::text)::text as detail_href,
    (v_can_approve_journals and je.approved_by is null) as can_approve,
    v_can_post_journals as can_post,
    je.created_at
  from public.journal_entries je
  where v_can_read_journals
    and je.tenant_id = p_tenant_id
    and je.status = 'draft'
    and (
      p_branch_id is null
      or exists (
        select 1
        from public.journal_entry_lines jel
        where jel.journal_entry_id = je.id
          and jel.branch_id = p_branch_id
      )
    )

  union all

  -- 2. Draft & Approved Treasury Vouchers
  select
    'treasury_voucher'::text as document_type,
    tv.id as document_id,
    coalesce(tv.voucher_number, 'مسودة سند') as document_number,
    tv.voucher_date as document_date,
    tv.description as title,
    coalesce(tv.party_name, tv.voucher_type) as counterparty,
    tv.base_amount as amount,
    tv.status,
    tv.branch_id,
    coalesce(b.name_ar, b.name) as branch_name,
    ('/treasury/vouchers/' || tv.id::text)::text as detail_href,
    (v_can_approve_vouchers and tv.status = 'draft') as can_approve,
    v_can_post_vouchers as can_post,
    tv.created_at
  from public.treasury_vouchers tv
  left join public.branches b on b.id = tv.branch_id
  where v_can_read_vouchers
    and tv.tenant_id = p_tenant_id
    and tv.status in ('draft', 'approved')
    and (p_branch_id is null or tv.branch_id = p_branch_id)
    and (tv.branch_id is null or public.can_access_branch(p_tenant_id, tv.branch_id))

  union all

  -- 3. Draft & Approved Expense Vouchers
  select
    'expense_voucher'::text as document_type,
    ev.id as document_id,
    coalesce(ev.voucher_number, 'مسودة مصروف') as document_number,
    ev.voucher_date as document_date,
    ev.description as title,
    coalesce(ev.payee_name, 'مصروف تشغيلي') as counterparty,
    ev.amount as amount,
    ev.status,
    ev.branch_id,
    coalesce(b.name_ar, b.name) as branch_name,
    '/expenses'::text as detail_href,
    (v_can_approve_expenses and ev.status = 'draft') as can_approve,
    v_can_post_expenses as can_post,
    ev.created_at
  from public.expense_vouchers ev
  left join public.branches b on b.id = ev.branch_id
  where v_can_read_expenses
    and ev.tenant_id = p_tenant_id
    and ev.status in ('draft', 'approved')
    and (p_branch_id is null or ev.branch_id = p_branch_id)
    and (ev.branch_id is null or public.can_access_branch(p_tenant_id, ev.branch_id))

  union all

  -- 4. Draft Sales Invoices
  select
    'sales_invoice'::text as document_type,
    si.id as document_id,
    coalesce(si.invoice_number, 'مسودة فاتورة مبيعات') as document_number,
    si.invoice_date as document_date,
    coalesce(si.notes, 'فاتورة مبيعات بانتظار الترحيل') as title,
    coalesce(c.name_ar, 'عميل') as counterparty,
    si.grand_total as amount,
    si.status,
    si.branch_id,
    coalesce(b.name_ar, b.name) as branch_name,
    ('/sales/' || si.id::text)::text as detail_href,
    false as can_approve,
    v_can_post_sales as can_post,
    si.created_at
  from public.sales_invoices si
  left join public.customers c on c.id = si.customer_id
  left join public.branches b on b.id = si.branch_id
  where v_can_read_sales
    and si.tenant_id = p_tenant_id
    and si.status = 'draft'
    and (p_branch_id is null or si.branch_id = p_branch_id)
    and (si.branch_id is null or public.can_access_branch(p_tenant_id, si.branch_id))

  union all

  -- 5. Draft Purchase Invoices
  select
    'purchase_invoice'::text as document_type,
    pi.id as document_id,
    coalesce(pi.invoice_number, 'مسودة فاتورة مشتريات') as document_number,
    pi.invoice_date as document_date,
    coalesce(pi.notes, 'فاتورة مشتريات بانتظار الترحيل') as title,
    coalesce(s.name_ar, 'مورد') as counterparty,
    pi.grand_total as amount,
    pi.status,
    pi.branch_id,
    coalesce(b.name_ar, b.name) as branch_name,
    ('/purchases/' || pi.id::text)::text as detail_href,
    false as can_approve,
    v_can_post_purchases as can_post,
    pi.created_at
  from public.purchase_invoices pi
  left join public.suppliers s on s.id = pi.supplier_id
  left join public.branches b on b.id = pi.branch_id
  where v_can_read_purchases
    and pi.tenant_id = p_tenant_id
    and pi.status = 'draft'
    and (p_branch_id is null or pi.branch_id = p_branch_id)
    and (pi.branch_id is null or public.can_access_branch(p_tenant_id, pi.branch_id))

  order by created_at desc;
end;
$$;

-- 6. Function Privilege Hardening (Revoke anon execute on SECURITY DEFINER helpers & triggers)
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

revoke all on function public.is_tenant_member(uuid) from public, anon;
grant execute on function public.is_tenant_member(uuid) to authenticated;

revoke all on function public.has_tenant_permission(uuid, text) from public, anon;
grant execute on function public.has_tenant_permission(uuid, text) to authenticated;

revoke all on function public.can_access_branch(uuid, uuid) from public, anon;
grant execute on function public.can_access_branch(uuid, uuid) to authenticated;

revoke all on function public.shares_tenant_with(uuid) from public, anon;
grant execute on function public.shares_tenant_with(uuid) to authenticated;

revoke all on function public.get_platform_tenant_usage() from public, anon;
grant execute on function public.get_platform_tenant_usage() to authenticated;

revoke all on function public.get_platform_system_health() from public, anon;
grant execute on function public.get_platform_system_health() to authenticated;

revoke all on function public.platform_update_tenant_subscription(uuid, uuid, text, integer, integer, timestamptz, text) from public, anon;
grant execute on function public.platform_update_tenant_subscription(uuid, uuid, text, integer, integer, timestamptz, text) to authenticated;

revoke all on function public.onboard_new_tenant(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.onboard_new_tenant(text, text, text, text, text, text, text) to authenticated;

revoke all on function public.get_pending_approvals_inbox(uuid, uuid) from public, anon;
grant execute on function public.get_pending_approvals_inbox(uuid, uuid) to authenticated;

-- Trigger functions: revoke direct RPC execution from public, anon, authenticated
revoke all on function public.guard_tenant_privileged_columns() from public, anon, authenticated;
revoke all on function public.guard_profile_privileged_columns() from public, anon, authenticated;
revoke all on function public.guard_journal_entry_lifecycle() from public, anon, authenticated;
revoke all on function public.guard_journal_entry_lines_immutability() from public, anon, authenticated;
revoke all on function public.guard_treasury_voucher_lifecycle() from public, anon, authenticated;
revoke all on function public.guard_party_ledger_immutability() from public, anon, authenticated;
revoke all on function public.guard_inventory_movements_immutability() from public, anon, authenticated;
revoke all on function public.guard_commercial_invoice_lifecycle() from public, anon, authenticated;
revoke all on function public.guard_expense_voucher_lifecycle() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.guard_tenant_branch_quota() from public, anon, authenticated;
revoke all on function public.guard_tenant_membership_quota() from public, anon, authenticated;
