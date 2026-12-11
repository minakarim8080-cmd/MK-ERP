-- ============================================================================
-- MK ERP — Phase 5: Platform Administration, Subscriptions & Billing Schema
-- Migration 0047: Subscription Plans Extensions, Plan Versions, Tenant Billing
--                 Columns, Payment Methods (Masked Only), Invoices, Checkout
--                 Sessions, Webhook Events, and Column Guard Hardening
-- ============================================================================

-- 1. Extend public.subscription_plans with pricing intervals, grace, modules & version
alter table public.subscription_plans
  add column if not exists currency_code text not null default 'EGP',
  add column if not exists billing_interval text not null default 'monthly',
  add column if not exists annual_price_egp numeric(14, 2) not null default 0,
  add column if not exists setup_fee_egp numeric(14, 2) not null default 0,
  add column if not exists grace_period_days integer not null default 7,
  add column if not exists allowed_modules text[] not null default array[
    'overview', 'accounting', 'treasury', 'crm', 'sales', 'purchases',
    'inventory', 'pos', 'expenses', 'hr', 'reports', 'approvals', 'ai_center'
  ]::text[],
  add column if not exists version_number integer not null default 1,
  add column if not exists price_effective_from timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_subscription_plans_billing_interval'
      and conrelid = 'public.subscription_plans'::regclass
  ) then
    alter table public.subscription_plans
      add constraint chk_subscription_plans_billing_interval
      check (billing_interval in ('monthly', 'annual'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_subscription_plans_prices_nonneg'
      and conrelid = 'public.subscription_plans'::regclass
  ) then
    alter table public.subscription_plans
      add constraint chk_subscription_plans_prices_nonneg
      check (
        annual_price_egp >= 0
        and setup_fee_egp >= 0
        and grace_period_days between 0 and 60
        and version_number >= 1
      );
  end if;
end $$;

-- 2. Extend public.tenants BEFORE updating catalog prices so existing tenants lock current contract
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.tenants'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%subscription_status%'
  loop
    execute format('alter table public.tenants drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.tenants
  add constraint tenants_subscription_status_check
  check (subscription_status in (
    'trial', 'active', 'past_due', 'grace_period', 'suspended', 'canceled', 'archived'
  ));

alter table public.tenants
  add column if not exists billing_cycle text not null default 'monthly',
  add column if not exists current_period_start timestamptz,
  add column if not exists current_period_end timestamptz,
  add column if not exists grace_ends_at timestamptz,
  add column if not exists canceled_at timestamptz,
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists locked_price_egp numeric(14, 2),
  add column if not exists locked_plan_version integer,
  add column if not exists billing_email text,
  add column if not exists billing_phone text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_tenants_billing_cycle'
      and conrelid = 'public.tenants'::regclass
  ) then
    alter table public.tenants
      add constraint chk_tenants_billing_cycle
      check (billing_cycle in ('monthly', 'annual'));
  end if;
end $$;

-- Lock existing tenant prices at their pre-Phase-5 plan price before catalog defaults update
update public.tenants t
set
  locked_price_egp = coalesce(sp.monthly_price_egp, 0),
  locked_plan_version = coalesce(sp.version_number, 1),
  current_period_start = coalesce(t.current_period_start, t.created_at, now()),
  current_period_end = coalesce(t.current_period_end, t.trial_ends_at, now() + interval '30 days')
from public.subscription_plans sp
where sp.id = t.plan_id
  and t.locked_price_egp is null;

update public.tenants
set
  locked_price_egp = coalesce(locked_price_egp, 0),
  locked_plan_version = coalesce(locked_plan_version, 1),
  current_period_start = coalesce(current_period_start, created_at, now()),
  current_period_end = coalesce(current_period_end, trial_ends_at, now() + interval '30 days')
where locked_price_egp is null;

-- Seed commercial catalog defaults on standard plans if still at 0
update public.subscription_plans
set
  monthly_price_egp = 950.00,
  annual_price_egp = 9500.00,
  grace_period_days = 7,
  allowed_modules = array[
    'overview', 'accounting', 'treasury', 'sales', 'purchases',
    'inventory', 'expenses', 'reports'
  ]::text[],
  updated_at = now()
where code = 'starter' and monthly_price_egp = 0;

update public.subscription_plans
set
  monthly_price_egp = 2400.00,
  annual_price_egp = 24000.00,
  grace_period_days = 7,
  allowed_modules = array[
    'overview', 'accounting', 'treasury', 'crm', 'sales', 'purchases',
    'inventory', 'pos', 'expenses', 'hr', 'reports', 'approvals', 'ai_center'
  ]::text[],
  updated_at = now()
where code = 'business' and monthly_price_egp = 0;

update public.subscription_plans
set
  monthly_price_egp = 5900.00,
  annual_price_egp = 59000.00,
  grace_period_days = 14,
  allowed_modules = array[
    'overview', 'accounting', 'treasury', 'crm', 'sales', 'purchases',
    'inventory', 'pos', 'expenses', 'hr', 'reports', 'approvals',
    'ai_center', 'payroll', 'fixed_assets', 'manufacturing'
  ]::text[],
  updated_at = now()
where code = 'enterprise' and monthly_price_egp = 0;

-- 3. Harden column-level guard on public.tenants with safe transaction-local bypass for vetted RPCs
create or replace function public.guard_tenant_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('mk_erp.bypass_tenant_column_guard', true), '') <> 'on'
     and auth.uid() is not null
     and not public.is_platform_admin()
  then
    if new.plan_id is distinct from old.plan_id
      or new.subscription_status is distinct from old.subscription_status
      or new.trial_ends_at is distinct from old.trial_ends_at
      or new.max_branches is distinct from old.max_branches
      or new.max_users is distinct from old.max_users
      or new.is_active is distinct from old.is_active
      or new.slug is distinct from old.slug
      or new.billing_cycle is distinct from old.billing_cycle
      or new.current_period_start is distinct from old.current_period_start
      or new.current_period_end is distinct from old.current_period_end
      or new.grace_ends_at is distinct from old.grace_ends_at
      or new.canceled_at is distinct from old.canceled_at
      or new.cancel_at_period_end is distinct from old.cancel_at_period_end
      or new.locked_price_egp is distinct from old.locked_price_egp
      or new.locked_plan_version is distinct from old.locked_plan_version
    then
      raise exception 'Only platform administrators can modify tenant subscription, slug, status, or quota limits.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_tenant_privileged_columns() from public, anon, authenticated;
grant execute on function public.guard_tenant_privileged_columns() to postgres, service_role;

-- 4. Widen subscription_events.event_type constraint
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.subscription_events'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%event_type%'
  loop
    execute format('alter table public.subscription_events drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.subscription_events
  add constraint subscription_events_event_type_check
  check (event_type in (
    'trial_started', 'plan_changed', 'status_changed', 'quota_adjusted',
    'renewed', 'suspended', 'checkout_started', 'checkout_completed',
    'payment_failed', 'grace_started', 'canceled', 'reactivated',
    'invoice_issued', 'refunded'
  ));

-- 5. Immutable Plan Version History
create table if not exists public.subscription_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.subscription_plans(id) on delete cascade,
  version_number integer not null check (version_number >= 1),
  monthly_price_egp numeric(14, 2) not null check (monthly_price_egp >= 0),
  annual_price_egp numeric(14, 2) not null check (annual_price_egp >= 0),
  currency_code text not null default 'EGP',
  trial_days integer not null check (trial_days >= 0),
  grace_period_days integer not null default 7 check (grace_period_days >= 0),
  max_branches integer not null check (max_branches >= 1),
  max_users integer not null check (max_users >= 1),
  allowed_modules text[] not null,
  change_reason text,
  effective_from timestamptz not null default now(),
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (plan_id, version_number)
);

insert into public.subscription_plan_versions (
  plan_id, version_number, monthly_price_egp, annual_price_egp, currency_code,
  trial_days, grace_period_days, max_branches, max_users, allowed_modules,
  change_reason, effective_from
)
select
  id, version_number, monthly_price_egp, annual_price_egp, currency_code,
  trial_days, grace_period_days, max_branches, max_users, allowed_modules,
  'Initial catalog version snapshot', price_effective_from
from public.subscription_plans
on conflict (plan_id, version_number) do nothing;

-- 6. Tenant Masked Payment Methods (STRICT: NO PAN / NO CVV EVER)
create table if not exists public.tenant_payment_methods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  provider text not null check (provider in ('sandbox', 'paymob', 'stripe', 'fawry')),
  provider_token_ref text not null check (
    char_length(provider_token_ref) >= 6
    and provider_token_ref !~ '^[0-9]{12,19}$'
  ),
  brand text not null check (brand in ('visa', 'mastercard', 'meeza', 'amex', 'other')),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  exp_month integer not null check (exp_month between 1 and 12),
  exp_year integer not null check (exp_year between 2024 and 2100),
  holder_name text,
  is_default boolean not null default true,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tenant_payment_methods_tenant
  on public.tenant_payment_methods (tenant_id, is_active, is_default);

-- 7. Platform Subscription Invoices
create table if not exists public.platform_subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  plan_version integer not null default 1 check (plan_version >= 1),
  invoice_number text not null unique,
  billing_cycle text not null check (billing_cycle in ('monthly', 'annual')),
  invoice_kind text not null default 'subscription' check (
    invoice_kind in ('subscription', 'upgrade_proration', 'renewal')
  ),
  period_start timestamptz not null,
  period_end timestamptz not null,
  currency_code text not null default 'EGP',
  subtotal_amount numeric(14, 2) not null check (subtotal_amount >= 0),
  credit_applied_amount numeric(14, 2) not null default 0 check (credit_applied_amount >= 0),
  tax_rate numeric(6, 4) not null default 0.1400 check (tax_rate >= 0),
  tax_amount numeric(14, 2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(14, 2) not null check (total_amount >= 0),
  status text not null default 'open' check (
    status in ('draft', 'open', 'paid', 'failed', 'void', 'refunded')
  ),
  due_at timestamptz not null default now(),
  paid_at timestamptz,
  provider text not null default 'sandbox',
  provider_reference text,
  line_items jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_sub_invoices_tenant_created
  on public.platform_subscription_invoices (tenant_id, created_at desc);

-- 8. Sandbox Checkout Sessions
create table if not exists public.platform_checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id) on delete restrict,
  invoice_id uuid not null references public.platform_subscription_invoices(id) on delete cascade,
  billing_cycle text not null check (billing_cycle in ('monthly', 'annual')),
  provider text not null default 'sandbox' check (provider in ('sandbox', 'paymob', 'stripe', 'fawry')),
  mode text not null default 'sandbox' check (mode in ('sandbox')),
  amount numeric(14, 2) not null check (amount >= 0),
  currency_code text not null default 'EGP',
  status text not null default 'pending' check (
    status in ('pending', 'completed', 'failed', 'expired', 'canceled')
  ),
  session_token text not null unique,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_platform_checkout_sessions_tenant
  on public.platform_checkout_sessions (tenant_id, created_at desc);

-- 9. Signed Idempotent Webhook Event Ledger
create table if not exists public.platform_payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  signature_valid boolean not null,
  tenant_id uuid references public.tenants(id) on delete set null,
  invoice_id uuid references public.platform_subscription_invoices(id) on delete set null,
  checkout_session_id uuid references public.platform_checkout_sessions(id) on delete set null,
  processing_status text not null check (
    processing_status in ('processed', 'duplicate_ignored', 'rejected_signature', 'ignored_stale', 'failed')
  ),
  occurred_at timestamptz not null default now(),
  payload_summary jsonb not null default '{}'::jsonb,
  error_message text,
  processed_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

-- 10. RLS + FORCE RLS & Read Policies
alter table public.subscription_plan_versions enable row level security;
alter table public.subscription_plan_versions force row level security;

alter table public.tenant_payment_methods enable row level security;
alter table public.tenant_payment_methods force row level security;

alter table public.platform_subscription_invoices enable row level security;
alter table public.platform_subscription_invoices force row level security;

alter table public.platform_checkout_sessions enable row level security;
alter table public.platform_checkout_sessions force row level security;

alter table public.platform_payment_webhook_events enable row level security;
alter table public.platform_payment_webhook_events force row level security;

drop policy if exists subscription_plan_versions_read on public.subscription_plan_versions;
create policy subscription_plan_versions_read
  on public.subscription_plan_versions
  for select
  to authenticated
  using (true);

drop policy if exists tenant_payment_methods_read on public.tenant_payment_methods;
create policy tenant_payment_methods_read
  on public.tenant_payment_methods
  for select
  to authenticated
  using (
    public.is_platform_admin()
    or (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'tenant.read'))
  );

drop policy if exists platform_subscription_invoices_read on public.platform_subscription_invoices;
create policy platform_subscription_invoices_read
  on public.platform_subscription_invoices
  for select
  to authenticated
  using (
    public.is_platform_admin()
    or (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'tenant.read'))
  );

drop policy if exists platform_checkout_sessions_read on public.platform_checkout_sessions;
create policy platform_checkout_sessions_read
  on public.platform_checkout_sessions
  for select
  to authenticated
  using (
    public.is_platform_admin()
    or (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'tenant.read'))
  );

drop policy if exists platform_payment_webhook_events_read on public.platform_payment_webhook_events;
create policy platform_payment_webhook_events_read
  on public.platform_payment_webhook_events
  for select
  to authenticated
  using (public.is_platform_admin());

grant select on public.subscription_plan_versions to authenticated;
grant select on public.tenant_payment_methods to authenticated;
grant select on public.platform_subscription_invoices to authenticated;
grant select on public.platform_checkout_sessions to authenticated;
grant select on public.platform_payment_webhook_events to authenticated;
