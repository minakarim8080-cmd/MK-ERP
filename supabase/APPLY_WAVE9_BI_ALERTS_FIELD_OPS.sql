-- ============================================================================
-- MK ERP — WAVE 9 ENTERPRISE PACK (ONE-CLICK IDEMPOTENT INSTALLER)
-- Includes:
--   1. Integrated BI Dashboards & Multi-Domain Analytics Studio
--      (bi_dashboards, bi_dashboard_widgets, get_bi_analytics_dataset)
--   2. Smart Customizable Alerts, Threshold Rules & Reminders
--      (tenant_alert_rules, smart_reminders, user_notification_preferences,
--       evaluate_tenant_smart_alerts, snooze/dismiss, notifications extensions)
--   3. Field Representatives GPS Location Tracking & Geofence Settings
--      (field_tracking_settings, field_rep_profiles, field_rep_visits,
--       field_rep_location_pings, calculate_haversine_meters, live shift & visits)
-- ============================================================================

-- 1. Register Wave 9 Permissions (7 granular keys)
insert into public.permissions (key, module, description, description_ar)
values
  ('analytics.read', 'analytics', 'View custom BI dashboards and multi-domain operational reports', 'عرض لوحات BI المخصصة والتقارير التحليلية المتكاملة'),
  ('analytics.manage', 'analytics', 'Create and customize BI dashboards and widgets', 'إنشاء وتخصيص لوحات BI وحفظ المؤشرات البيانية'),
  ('alerts.read', 'alerts', 'View smart alerts inbox and personal/team reminders', 'عرض صندوق التنبيهات الذكية والتذكيرات المجدولة'),
  ('alerts.manage', 'alerts', 'Configure company smart alert rules and thresholds', 'تخصيص قواعد ومحركات التنبيهات الذكية للشركة'),
  ('field_ops.read', 'field_ops', 'View field representatives live GPS map, visits, and tracking reports', 'عرض خريطة مواقع المناديب الحية وسجل الزيارات الميدانية'),
  ('field_ops.checkin', 'field_ops', 'Start field shifts, broadcast GPS pings, and check in/out of customer visits', 'بدء الورديات الميدانية وبث الموقع وتثبيت زيارات العملاء عبر GPS'),
  ('field_ops.manage', 'field_ops', 'Manage field rep profiles, visit schedules, customer geo-pins, and tracking settings', 'إدارة ملفات المناديب وجدولة الزيارات وإعدادات التتبع والنطاق الجغرافي')
on conflict (key) do nothing;

-- 2. Backfill Existing Tenant Roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in (
    'analytics.read', 'analytics.manage',
    'alerts.read', 'alerts.manage',
    'field_ops.read', 'field_ops.checkin', 'field_ops.manage'
  )
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'branch_accountant'
  and p.key in ('analytics.read', 'analytics.manage', 'alerts.read', 'field_ops.read')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'sales_member'
  and p.key in ('analytics.read', 'alerts.read', 'field_ops.read', 'field_ops.checkin')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key in ('analytics.read', 'alerts.read', 'field_ops.read')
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
      array['analytics', 'alerts', 'field_ops']
    )
  ) as m
)
where not (coalesce(allowed_modules, array[]::text[]) @> array['analytics', 'alerts', 'field_ops']);

insert into public.tenant_module_entitlements (tenant_id, module_key, is_enabled)
select t.id, mk.module_key, true
from public.tenants t
cross join (
  values
    ('analytics'),
    ('alerts'),
    ('field_ops')
) as mk(module_key)
on conflict (tenant_id, module_key)
do update set is_enabled = true, updated_at = now();

-- 4. Safe Extensions to Existing Tables (notifications, customers, branches)
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.notifications'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%category%'
  loop
    execute format('alter table public.notifications drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.notifications
  add column if not exists dedup_key text,
  add column if not exists snoozed_until timestamptz,
  add column if not exists rule_code text,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.notifications
  add constraint chk_notifications_category
  check (category in (
    'system', 'accounting', 'treasury', 'crm', 'sales', 'purchases',
    'inventory', 'approvals', 'ai', 'hr', 'projects', 'support',
    'subscriptions', 'maintenance', 'quality', 'marketing', 'field_ops', 'reminders'
  ));

create index if not exists idx_notifications_tenant_dedup
  on public.notifications (tenant_id, dedup_key, created_at desc)
  where dedup_key is not null;

alter table public.customers
  add column if not exists latitude numeric(10, 7),
  add column if not exists longitude numeric(10, 7),
  add column if not exists geofence_radius_override_m integer check (geofence_radius_override_m is null or geofence_radius_override_m between 25 and 10000),
  add column if not exists geo_updated_at timestamptz;

alter table public.branches
  add column if not exists latitude numeric(10, 7),
  add column if not exists longitude numeric(10, 7);

-- 5. Wave 9 Multi-Tenant Tables
create table if not exists public.bi_dashboards (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text,
  description_ar text,
  default_range text not null default 'ytd' check (default_range in ('7d', '30d', '90d', 'ytd', 'all')),
  is_shared boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists idx_bi_dashboards_tenant
  on public.bi_dashboards (tenant_id, is_default desc, created_at asc);

create table if not exists public.bi_dashboard_widgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  dashboard_id uuid not null references public.bi_dashboards(id) on delete cascade,
  widget_type text not null check (widget_type in (
    'revenue_vs_expenses_trend',
    'sales_by_customer_top10',
    'sales_by_item_top10',
    'ar_ap_aging_summary',
    'inventory_health_by_warehouse',
    'crm_pipeline_funnel',
    'hr_payroll_attendance_summary',
    'field_reps_performance',
    'branch_profitability_matrix',
    'cash_treasury_distribution',
    'support_sla_compliance',
    'subscriptions_mrr_arr'
  )),
  title_override_ar text,
  col_span integer not null default 6 check (col_span in (4, 6, 12)),
  position_index integer not null default 0,
  is_visible boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_bi_dashboard_widgets_dash
  on public.bi_dashboard_widgets (tenant_id, dashboard_id, position_index asc);

create table if not exists public.tenant_alert_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  rule_code text not null check (rule_code in (
    'low_stock',
    'overdue_receivables',
    'overdue_payables',
    'pending_approvals',
    'subscription_renewal_due',
    'maintenance_due',
    'sla_breach',
    'high_expense',
    'rep_geofence_breach'
  )),
  name_ar text not null,
  description_ar text,
  category text not null,
  severity text not null default 'warning' check (severity in ('info', 'success', 'warning', 'critical')),
  is_enabled boolean not null default true,
  threshold_value numeric(18, 4) not null default 0,
  lead_days integer not null default 3,
  cooldown_hours integer not null default 24 check (cooldown_hours between 1 and 720),
  notify_channels text[] not null default array['in_app']::text[],
  last_evaluated_at timestamptz,
  last_triggered_count integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (tenant_id, rule_code)
);

create table if not exists public.smart_reminders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  assigned_user_id uuid references auth.users(id) on delete set null,
  title_ar text not null,
  notes text,
  module_scope text not null default 'general' check (module_scope in (
    'general', 'accounting', 'sales', 'purchases', 'inventory',
    'crm', 'treasury', 'hr', 'projects', 'support', 'field_ops'
  )),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  remind_at timestamptz not null,
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly')),
  status text not null default 'pending' check (status in ('pending', 'snoozed', 'completed', 'cancelled')),
  snoozed_until timestamptz,
  action_href text,
  last_notified_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_smart_reminders_tenant_due
  on public.smart_reminders (tenant_id, status, remind_at asc);

create table if not exists public.user_notification_preferences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  min_severity text not null default 'all' check (min_severity in ('all', 'warning_and_critical', 'critical_only')),
  muted_categories text[] not null default array[]::text[],
  quiet_hours_enabled boolean not null default false,
  quiet_hours_start time not null default '22:00',
  quiet_hours_end time not null default '07:00',
  browser_push_enabled boolean not null default false,
  auto_scan_on_open boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create table if not exists public.field_tracking_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  is_tracking_enabled boolean not null default true,
  require_gps_for_check_in boolean not null default true,
  geofence_radius_meters integer not null default 250 check (geofence_radius_meters between 25 and 10000),
  block_out_of_range_check_in boolean not null default false,
  max_acceptable_accuracy_meters integer not null default 150 check (max_acceptable_accuracy_meters between 10 and 2000),
  ping_interval_seconds integer not null default 60 check (ping_interval_seconds between 15 and 900),
  stale_offline_minutes integer not null default 30 check (stale_offline_minutes between 5 and 720),
  workday_start_time time not null default '08:30',
  workday_end_time time not null default '18:00',
  track_only_during_shift boolean not null default true,
  auto_alert_on_geofence_breach boolean not null default true,
  retain_ping_history_days integer not null default 90 check (retain_ping_history_days between 7 and 3650),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.field_rep_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  employee_id uuid references public.employees(id) on delete set null,
  rep_code text not null,
  display_name_ar text not null,
  phone text,
  vehicle_type text not null default 'car' check (vehicle_type in ('car', 'motorcycle', 'van', 'foot')),
  plate_number text,
  assigned_region_ar text,
  daily_visit_target integer not null default 8 check (daily_visit_target between 1 and 100),
  current_shift_status text not null default 'off_duty' check (current_shift_status in ('off_duty', 'active_shift', 'on_visit', 'break')),
  shift_started_at timestamptz,
  last_latitude numeric(10, 7),
  last_longitude numeric(10, 7),
  last_accuracy_m numeric(8, 2),
  last_speed_kmh numeric(8, 2),
  last_heading_deg numeric(6, 2),
  last_battery_pct integer check (last_battery_pct is null or last_battery_pct between 0 and 100),
  last_ping_at timestamptz,
  last_known_label text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, rep_code)
);

create index if not exists idx_field_rep_profiles_tenant_status
  on public.field_rep_profiles (tenant_id, is_active, current_shift_status);

create table if not exists public.field_rep_visits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  visit_number text not null,
  rep_id uuid not null references public.field_rep_profiles(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  planned_date date not null default current_date,
  visit_purpose text not null default 'sales_order' check (visit_purpose in ('sales_order', 'collection', 'merchandising', 'support', 'discovery')),
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'missed', 'cancelled')),
  target_latitude numeric(10, 7),
  target_longitude numeric(10, 7),
  allowed_radius_m integer,
  check_in_at timestamptz,
  check_in_lat numeric(10, 7),
  check_in_lng numeric(10, 7),
  check_in_accuracy_m numeric(8, 2),
  check_in_distance_m numeric(10, 2),
  is_within_geofence boolean,
  gps_source text not null default 'browser_gps' check (gps_source in ('browser_gps', 'manual_override')),
  geofence_override_reason text,
  check_out_at timestamptz,
  check_out_lat numeric(10, 7),
  check_out_lng numeric(10, 7),
  duration_minutes integer,
  outcome text check (outcome is null or outcome in ('order_placed', 'payment_collected', 'follow_up_needed', 'customer_absent', 'rejected')),
  collected_amount numeric(18, 4) not null default 0 check (collected_amount >= 0),
  linked_sales_invoice_id uuid references public.sales_invoices(id) on delete set null,
  notes text,
  outcome_notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, visit_number)
);

create index if not exists idx_field_rep_visits_tenant_date
  on public.field_rep_visits (tenant_id, planned_date desc, status);

create index if not exists idx_field_rep_visits_rep_date
  on public.field_rep_visits (tenant_id, rep_id, planned_date desc);

create table if not exists public.field_rep_location_pings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  rep_id uuid not null references public.field_rep_profiles(id) on delete cascade,
  visit_id uuid references public.field_rep_visits(id) on delete set null,
  event_type text not null default 'live_ping' check (event_type in ('shift_start', 'live_ping', 'visit_check_in', 'visit_check_out', 'shift_end')),
  latitude numeric(10, 7) not null,
  longitude numeric(10, 7) not null,
  accuracy_m numeric(8, 2),
  speed_kmh numeric(8, 2),
  heading_deg numeric(6, 2),
  battery_pct integer check (battery_pct is null or battery_pct between 0 and 100),
  distance_from_target_m numeric(10, 2),
  is_within_geofence boolean,
  gps_source text not null default 'browser_gps' check (gps_source in ('browser_gps', 'manual_override')),
  notes text,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_field_rep_pings_rep_time
  on public.field_rep_location_pings (tenant_id, rep_id, recorded_at desc);

-- 6. Enable RLS & Select Policies
alter table public.bi_dashboards enable row level security;
alter table public.bi_dashboard_widgets enable row level security;
alter table public.tenant_alert_rules enable row level security;
alter table public.smart_reminders enable row level security;
alter table public.user_notification_preferences enable row level security;
alter table public.field_tracking_settings enable row level security;
alter table public.field_rep_profiles enable row level security;
alter table public.field_rep_visits enable row level security;
alter table public.field_rep_location_pings enable row level security;

drop policy if exists bi_dashboards_read on public.bi_dashboards;
create policy bi_dashboards_read on public.bi_dashboards
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (is_shared = true or owner_user_id = (select auth.uid()))
  );

drop policy if exists bi_dashboard_widgets_read on public.bi_dashboard_widgets;
create policy bi_dashboard_widgets_read on public.bi_dashboard_widgets
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists tenant_alert_rules_read on public.tenant_alert_rules;
create policy tenant_alert_rules_read on public.tenant_alert_rules
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists smart_reminders_read on public.smart_reminders;
create policy smart_reminders_read on public.smart_reminders
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      assigned_user_id is null
      or assigned_user_id = (select auth.uid())
      or created_by = (select auth.uid())
      or public.has_tenant_permission(tenant_id, 'alerts.manage')
    )
  );

drop policy if exists user_notif_prefs_read on public.user_notification_preferences;
create policy user_notif_prefs_read on public.user_notification_preferences
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and user_id = (select auth.uid())
  );

drop policy if exists field_tracking_settings_read on public.field_tracking_settings;
create policy field_tracking_settings_read on public.field_tracking_settings
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists field_rep_profiles_read on public.field_rep_profiles;
create policy field_rep_profiles_read on public.field_rep_profiles
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (public.has_tenant_permission(tenant_id, 'field_ops.read') or user_id = (select auth.uid()))
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists field_rep_visits_read on public.field_rep_visits;
create policy field_rep_visits_read on public.field_rep_visits
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'field_ops.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists field_rep_pings_read on public.field_rep_location_pings;
create policy field_rep_pings_read on public.field_rep_location_pings
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'field_ops.read')
  );

grant select on public.bi_dashboards to authenticated;
grant select on public.bi_dashboard_widgets to authenticated;
grant select on public.tenant_alert_rules to authenticated;
grant select on public.smart_reminders to authenticated;
grant select on public.user_notification_preferences to authenticated;
grant select on public.field_tracking_settings to authenticated;
grant select on public.field_rep_profiles to authenticated;
grant select on public.field_rep_visits to authenticated;
grant select on public.field_rep_location_pings to authenticated;

-- 7. Wave 9 Tenant Provisioning Helper + Backfill
create or replace function public.provision_wave9_tenant_defaults(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dash_id uuid;
begin
  -- Default field tracking settings
  insert into public.field_tracking_settings (tenant_id)
  values (p_tenant_id)
  on conflict (tenant_id) do nothing;

  -- Default 9 customizable alert rules
  insert into public.tenant_alert_rules (
    tenant_id, rule_code, name_ar, description_ar, category, severity,
    is_enabled, threshold_value, lead_days, cooldown_hours, notify_channels
  )
  values
    (p_tenant_id, 'low_stock', 'تنبيه وصول الأصناف للحد الأدنى للمخزون', 'فحص كميات المستودعات مقارنة بالحد الأدنى المعتمد لكل صنف (IAS 2).', 'inventory', 'warning', true, 0, 0, 24, array['in_app']::text[]),
    (p_tenant_id, 'overdue_receivables', 'فواتير مبيعات متأخرة التحصيل عن الاستحقاق', 'رصد فواتير العملاء المرحّلة المتأخرة عن تاريخ الاستحقاق بقيمة تفوق الحد الأدنى.', 'sales', 'warning', true, 1000, 1, 24, array['in_app']::text[]),
    (p_tenant_id, 'overdue_payables', 'فواتير موردين مستحقة السداد', 'تنبيه استباقي قبل أو عند استحقاق فواتير الموردين.', 'purchases', 'info', true, 1000, 3, 24, array['in_app']::text[]),
    (p_tenant_id, 'pending_approvals', 'مسودات ومطالبات معلقة بانتظار الاعتماد', 'قيود يومية وفواتير ومصروفات مسودة تحتاج مراجعة وترحيل.', 'approvals', 'info', true, 1, 1, 12, array['in_app']::text[]),
    (p_tenant_id, 'subscription_renewal_due', 'عقود اشتراكات يحل موعد تجديدها وفوترتها', 'متابعة عقود الاشتراكات الدورية المستحقة للفوترة خلال نافذة الأيام المحددة.', 'subscriptions', 'info', true, 0, 5, 24, array['in_app']::text[]),
    (p_tenant_id, 'maintenance_due', 'معدات مستحقة للصيانة الوقائية الدورية', 'متابعة تواريخ الصيانة الوقائية الدورية للمعدات والآلات.', 'maintenance', 'warning', true, 0, 3, 24, array['in_app']::text[]),
    (p_tenant_id, 'sla_breach', 'تذاكر دعم فني تجاوزت سقف SLA', 'تذاكر خدمة العملاء المفتوحة التي تخطت الموعد الأقصى للاستجابة.', 'support', 'critical', true, 0, 0, 6, array['in_app']::text[]),
    (p_tenant_id, 'high_expense', 'سندات مصروفات تتجاوز سقف المراجعة', 'تنبيه فوري عند وجود سند مصروفات تساوي أو تفوق قيمته الحد المحدد.', 'accounting', 'warning', true, 10000, 0, 24, array['in_app']::text[]),
    (p_tenant_id, 'rep_geofence_breach', 'تسجيل زيارة مندوب خارج النطاق الجغرافي للعميل', 'رصد تسجيل الوصول الميداني خارج نصف القطر الجغرافي المسموح للعميل.', 'field_ops', 'critical', true, 250, 0, 4, array['in_app']::text[])
  on conflict (tenant_id, rule_code) do nothing;

  -- Default Executive BI Dashboard + 6 Widgets
  select id into v_dash_id
  from public.bi_dashboards
  where tenant_id = p_tenant_id and code = 'EXEC-MAIN'
  limit 1;

  if v_dash_id is null then
    insert into public.bi_dashboards (
      tenant_id, code, name_ar, name_en, description_ar, default_range, is_shared, is_default
    )
    values (
      p_tenant_id,
      'EXEC-MAIN',
      'لوحة القيادة التحليلية الشاملة',
      'Executive BI Command Studio',
      'مؤشرات الإيرادات والتكاليف، كبار العملاء والأصناف، أعمار الذمم، وأداء المناديب والربحية.',
      'ytd',
      true,
      true
    )
    returning id into v_dash_id;

    insert into public.bi_dashboard_widgets (
      tenant_id, dashboard_id, widget_type, col_span, position_index
    )
    values
      (p_tenant_id, v_dash_id, 'revenue_vs_expenses_trend', 12, 1),
      (p_tenant_id, v_dash_id, 'sales_by_customer_top10', 6, 2),
      (p_tenant_id, v_dash_id, 'sales_by_item_top10', 6, 3),
      (p_tenant_id, v_dash_id, 'ar_ap_aging_summary', 4, 4),
      (p_tenant_id, v_dash_id, 'inventory_health_by_warehouse', 4, 5),
      (p_tenant_id, v_dash_id, 'field_reps_performance', 4, 6);
  end if;
end;
$$;

select public.provision_wave9_tenant_defaults(id) from public.tenants;

-- 8. Update provision_tenant_defaults for future onboarded tenants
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
    (p_tenant_id, 'sales_member', 'Sales Representative', 'مسؤول مبيعات', 'تنفيذ المبيعات ونقاط البيع والزيارات الميدانية وإدارة العملاء ضمن الفروع المخصصة له.', true),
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
    'analytics.read', 'analytics.manage',
    'alerts.read', 'alerts.manage',
    'field_ops.read', 'field_ops.checkin', 'field_ops.manage',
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
    'analytics.read', 'analytics.manage', 'alerts.read', 'field_ops.read',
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
    'analytics.read', 'alerts.read', 'field_ops.read', 'field_ops.checkin',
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
    'analytics.read', 'alerts.read', 'field_ops.read',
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
      ('esign'), ('maintenance'), ('quality'), ('marketing'),
      ('analytics'), ('alerts'), ('field_ops')
  ) as mk(module_key)
  on conflict (tenant_id, module_key) do nothing;

  if to_regclass('public.erp_document_folders') is not null then
    execute $doc$
      insert into public.erp_document_folders (tenant_id, name_ar, name_en, color, description)
      select $1, f.name_ar, f.name_en, f.color, f.description
      from (
        values
          ('العقود والاتفاقيات', 'Contracts & Agreements', 'plum', 'عقود العملاء والموردين والاتفاقيات القانونية'),
          ('الفواتير والمستندات المالية', 'Financial Documents', 'teal', 'الفواتير المعتمدة ومرفقات التسويات والبنوك'),
          ('الموارد البشرية', 'HR & Personnel', 'amber', 'ملفات الموظفين والهويات وعقود العمل'),
          ('الضرائب والفاتورة الإلكترونية', 'Tax & ETA Compliance', 'sky', 'الإقرارات الضريبية ومستندات مصلحة الضرائب')
      ) as f(name_ar, name_en, color, description)
      where not exists (select 1 from public.erp_document_folders df where df.tenant_id = $1)
      on conflict (tenant_id, name_ar) do nothing
    $doc$ using p_tenant_id;
  end if;

  perform public.provision_crm_defaults(p_tenant_id);
  perform public.provision_wave9_tenant_defaults(p_tenant_id);
end;
$$;

-- ============================================================================
-- 9. Wave 9 RPCs — Haversine Geometry, BI Analytics, Smart Alerts & Field GPS
-- ============================================================================

-- 9.1 Exact Haversine Distance in Meters
create or replace function public.calculate_haversine_meters(
  p_lat1 numeric,
  p_lon1 numeric,
  p_lat2 numeric,
  p_lon2 numeric
)
returns numeric
language sql
immutable
as $$
  select case
    when p_lat1 is null or p_lon1 is null or p_lat2 is null or p_lon2 is null then null
    else round(
      (
        6371000.0 * 2.0 * asin(
          least(
            1.0,
            sqrt(
              power(sin(radians((p_lat2::double precision - p_lat1::double precision) / 2.0)), 2)
              + cos(radians(p_lat1::double precision))
              * cos(radians(p_lat2::double precision))
              * power(sin(radians((p_lon2::double precision - p_lon1::double precision) / 2.0)), 2)
            )
          )
        )
      )::numeric,
      2
    )
  end;
$$;

-- 9.2 BI Multi-Domain Analytics Aggregator RPC
create or replace function public.get_bi_analytics_dataset(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_from date := coalesce(p_from_date, date_trunc('year', current_date)::date);
  v_to date := coalesce(p_to_date, current_date);
  v_monthly jsonb := '[]'::jsonb;
  v_top_customers jsonb := '[]'::jsonb;
  v_top_items jsonb := '[]'::jsonb;
  v_overdue_summary jsonb := '{}'::jsonb;
  v_crm_funnel jsonb := '{}'::jsonb;
  v_hr_ops jsonb := '{}'::jsonb;
  v_field_ops jsonb := '{}'::jsonb;
  v_open_tickets integer := 0;
  v_breached_tickets integer := 0;
  v_active_subs integer := 0;
  v_mrr_total numeric := 0;
  v_active_emps integer := 0;
  v_monthly_payroll numeric := 0;
begin
  if v_actor is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;
  if not (
    public.has_tenant_permission(p_tenant_id, 'analytics.read')
    or public.has_tenant_permission(p_tenant_id, 'accounting.reports.read')
  ) then
    raise exception 'Unauthorized: analytics.read permission required.' using errcode = '42501';
  end if;
  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  -- Monthly Revenue vs Purchases vs Expenses Trend
  with months as (
    select to_char(gs, 'YYYY-MM') as month_key
    from generate_series(
      date_trunc('month', v_from)::date,
      date_trunc('month', v_to)::date,
      interval '1 month'
    ) as gs
  ),
  sales_m as (
    select
      to_char(si.invoice_date, 'YYYY-MM') as month_key,
      coalesce(sum(si.grand_total), 0) as sales_total,
      coalesce(sum(coalesce(si.paid_amount, 0)), 0) as collected_total
    from public.sales_invoices si
    where si.tenant_id = p_tenant_id
      and si.status = 'posted'
      and si.document_type = 'invoice'
      and si.invoice_date between v_from and v_to
      and (p_branch_id is null or si.branch_id = p_branch_id)
    group by 1
  ),
  purch_m as (
    select
      to_char(pi.invoice_date, 'YYYY-MM') as month_key,
      coalesce(sum(pi.grand_total), 0) as purchases_total
    from public.purchase_invoices pi
    where pi.tenant_id = p_tenant_id
      and pi.status = 'posted'
      and pi.document_type = 'invoice'
      and pi.invoice_date between v_from and v_to
      and (p_branch_id is null or pi.branch_id = p_branch_id)
    group by 1
  ),
  exp_m as (
    select
      to_char(ev.voucher_date, 'YYYY-MM') as month_key,
      coalesce(sum(ev.amount), 0) as expenses_total
    from public.expense_vouchers ev
    where ev.tenant_id = p_tenant_id
      and ev.status = 'posted'
      and ev.voucher_date between v_from and v_to
      and (p_branch_id is null or ev.branch_id = p_branch_id)
    group by 1
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'month', m.month_key,
        'sales_total', round(coalesce(s.sales_total, 0), 2),
        'collected_total', round(coalesce(s.collected_total, 0), 2),
        'purchases_total', round(coalesce(p.purchases_total, 0), 2),
        'expenses_total', round(coalesce(e.expenses_total, 0), 2)
      )
      order by m.month_key asc
    ),
    '[]'::jsonb
  )
  into v_monthly
  from months m
  left join sales_m s on s.month_key = m.month_key
  left join purch_m p on p.month_key = m.month_key
  left join exp_m e on e.month_key = m.month_key;

  -- Top 10 Customers
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'customer_id', t.customer_id,
        'code', t.code,
        'name_ar', t.name_ar,
        'invoices_count', t.invoices_count,
        'billed_total', t.billed_total,
        'paid_total', t.paid_total,
        'balance_due', t.balance_due
      )
    ),
    '[]'::jsonb
  )
  into v_top_customers
  from (
    select
      c.id as customer_id,
      c.code,
      c.name_ar,
      count(si.id)::integer as invoices_count,
      round(coalesce(sum(si.grand_total), 0), 2) as billed_total,
      round(coalesce(sum(coalesce(si.paid_amount, 0)), 0), 2) as paid_total,
      round(coalesce(sum(greatest(0, si.grand_total - coalesce(si.paid_amount, 0))), 0), 2) as balance_due
    from public.sales_invoices si
    join public.customers c on c.id = si.customer_id and c.tenant_id = si.tenant_id
    where si.tenant_id = p_tenant_id
      and si.status = 'posted'
      and si.document_type = 'invoice'
      and si.invoice_date between v_from and v_to
      and (p_branch_id is null or si.branch_id = p_branch_id)
    group by c.id, c.code, c.name_ar
    order by billed_total desc
    limit 10
  ) t;

  -- Top 10 Items
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'item_id', t.item_id,
        'sku', t.sku,
        'name_ar', t.name_ar,
        'qty_sold', t.qty_sold,
        'revenue_total', t.revenue_total,
        'cogs_total', t.cogs_total,
        'gross_profit', t.gross_profit,
        'margin_pct', t.margin_pct
      )
    ),
    '[]'::jsonb
  )
  into v_top_items
  from (
    select
      it.id as item_id,
      it.sku,
      it.name_ar,
      round(coalesce(sum(sil.qty), 0), 2) as qty_sold,
      round(coalesce(sum(sil.line_subtotal), 0), 2) as revenue_total,
      round(coalesce(sum(coalesce(sil.cogs_total, 0)), 0), 2) as cogs_total,
      round(coalesce(sum(sil.line_subtotal - coalesce(sil.cogs_total, 0)), 0), 2) as gross_profit,
      case
        when coalesce(sum(sil.line_subtotal), 0) > 0
          then round(((sum(sil.line_subtotal - coalesce(sil.cogs_total, 0))) / sum(sil.line_subtotal)) * 100.0, 1)
        else 0
      end as margin_pct
    from public.sales_invoice_lines sil
    join public.sales_invoices si on si.id = sil.sales_invoice_id and si.tenant_id = sil.tenant_id
    join public.items it on it.id = sil.item_id and it.tenant_id = sil.tenant_id
    where sil.tenant_id = p_tenant_id
      and si.status = 'posted'
      and si.document_type = 'invoice'
      and si.invoice_date between v_from and v_to
      and (p_branch_id is null or si.branch_id = p_branch_id)
    group by it.id, it.sku, it.name_ar
    order by revenue_total desc
    limit 10
  ) t;

  -- Overdue AR & AP Aging Summary + Top 25 Items
  with overdue_rows as (
    select
      'sales'::text as kind,
      si.id as invoice_id,
      coalesce(si.invoice_number, '—') as invoice_number,
      c.name_ar as party_name_ar,
      si.due_date,
      greatest(0, (current_date - si.due_date))::integer as days_overdue,
      round(greatest(0, si.grand_total - coalesce(si.paid_amount, 0)), 2) as balance_due,
      '/sales/' || si.id::text as href
    from public.sales_invoices si
    join public.customers c on c.id = si.customer_id and c.tenant_id = si.tenant_id
    where si.tenant_id = p_tenant_id
      and si.status = 'posted'
      and si.document_type = 'invoice'
      and coalesce(si.payment_status, 'unpaid') in ('unpaid', 'partial')
      and si.grand_total - coalesce(si.paid_amount, 0) > 0.01
      and si.due_date < current_date
      and (p_branch_id is null or si.branch_id = p_branch_id)
    union all
    select
      'purchase'::text as kind,
      pi.id as invoice_id,
      coalesce(pi.invoice_number, '—') as invoice_number,
      sup.name_ar as party_name_ar,
      pi.due_date,
      greatest(0, (current_date - pi.due_date))::integer as days_overdue,
      round(greatest(0, pi.grand_total - coalesce(pi.paid_amount, 0)), 2) as balance_due,
      '/purchases/' || pi.id::text as href
    from public.purchase_invoices pi
    join public.suppliers sup on sup.id = pi.supplier_id and sup.tenant_id = pi.tenant_id
    where pi.tenant_id = p_tenant_id
      and pi.status = 'posted'
      and pi.document_type = 'invoice'
      and coalesce(pi.payment_status, 'unpaid') in ('unpaid', 'partial')
      and pi.grand_total - coalesce(pi.paid_amount, 0) > 0.01
      and pi.due_date < current_date
      and (p_branch_id is null or pi.branch_id = p_branch_id)
  )
  select jsonb_build_object(
    'ar_overdue_count', coalesce((select count(*)::integer from overdue_rows where kind = 'sales'), 0),
    'ar_overdue_total', coalesce((select round(sum(balance_due), 2) from overdue_rows where kind = 'sales'), 0),
    'ap_overdue_count', coalesce((select count(*)::integer from overdue_rows where kind = 'purchase'), 0),
    'ap_overdue_total', coalesce((select round(sum(balance_due), 2) from overdue_rows where kind = 'purchase'), 0),
    'items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'kind', r.kind,
            'invoice_id', r.invoice_id,
            'invoice_number', r.invoice_number,
            'party_name_ar', r.party_name_ar,
            'due_date', r.due_date,
            'days_overdue', r.days_overdue,
            'balance_due', r.balance_due,
            'href', r.href
          )
        )
        from (
          select * from overdue_rows order by days_overdue desc, balance_due desc limit 25
        ) r
      ),
      '[]'::jsonb
    )
  )
  into v_overdue_summary;

  -- CRM Funnel (safe if crm tables exist)
  if to_regclass('public.crm_opportunities') is not null and to_regclass('public.crm_leads') is not null then
    execute $crm$
      select jsonb_build_object(
        'total_leads', coalesce((select count(*)::integer from public.crm_leads where tenant_id = $1 and ($2::uuid is null or branch_id = $2 or branch_id is null)), 0),
        'converted_leads', coalesce((select count(*)::integer from public.crm_leads where tenant_id = $1 and status = 'converted' and ($2::uuid is null or branch_id = $2 or branch_id is null)), 0),
        'open_opportunities', coalesce((select count(*)::integer from public.crm_opportunities where tenant_id = $1 and status = 'open' and ($2::uuid is null or branch_id = $2 or branch_id is null)), 0),
        'pipeline_value', coalesce((select round(sum(expected_revenue), 2) from public.crm_opportunities where tenant_id = $1 and status = 'open' and ($2::uuid is null or branch_id = $2 or branch_id is null)), 0),
        'won_value', coalesce((select round(sum(expected_revenue), 2) from public.crm_opportunities where tenant_id = $1 and status = 'won' and ($2::uuid is null or branch_id = $2 or branch_id is null)), 0),
        'stages', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'stage_name_ar', s.name_ar,
              'opps_count', coalesce(o.cnt, 0),
              'stage_value', coalesce(o.val, 0)
            )
            order by s.sort_order asc
          )
          from public.crm_stages s
          left join (
            select stage_id, count(*)::integer as cnt, round(sum(expected_revenue), 2) as val
            from public.crm_opportunities
            where tenant_id = $1 and ($2::uuid is null or branch_id = $2 or branch_id is null)
            group by stage_id
          ) o on o.stage_id = s.id
          where s.tenant_id = $1
        ), '[]'::jsonb)
      )
    $crm$
    into v_crm_funnel
    using p_tenant_id, p_branch_id;
  else
    v_crm_funnel := jsonb_build_object(
      'total_leads', 0, 'converted_leads', 0, 'open_opportunities', 0,
      'pipeline_value', 0, 'won_value', 0, 'stages', '[]'::jsonb
    );
  end if;

  -- HR, Support & Subscriptions Summary
  select
    count(*)::integer,
    coalesce(round(sum(base_salary + coalesce(housing_allowance, 0) + coalesce(transport_allowance, 0) + coalesce(other_allowance, 0)), 2), 0)
  into v_active_emps, v_monthly_payroll
  from public.employees
  where tenant_id = p_tenant_id
    and status = 'active'
    and (p_branch_id is null or branch_id = p_branch_id or branch_id is null);

  if to_regclass('public.support_tickets') is not null then
    execute $sup$
      select
        count(*) filter (where status not in ('resolved', 'closed'))::integer,
        count(*) filter (where status not in ('resolved', 'closed') and sla_due_at < now())::integer
      from public.support_tickets
      where tenant_id = $1 and ($2::uuid is null or branch_id = $2 or branch_id is null)
    $sup$
    into v_open_tickets, v_breached_tickets
    using p_tenant_id, p_branch_id;
  end if;

  if to_regclass('public.customer_subscriptions') is not null then
    execute $sub$
      select
        count(*) filter (where status = 'active')::integer,
        coalesce(round(sum(
          case
            when billing_interval = 'monthly' then qty * unit_price
            when billing_interval = 'quarterly' then (qty * unit_price) / 3.0
            else (qty * unit_price) / 12.0
          end
        ) filter (where status = 'active'), 2), 0)
      from public.customer_subscriptions
      where tenant_id = $1 and ($2::uuid is null or branch_id = $2 or branch_id is null)
    $sub$
    into v_active_subs, v_mrr_total
    using p_tenant_id, p_branch_id;
  end if;

  v_hr_ops := jsonb_build_object(
    'active_employees', coalesce(v_active_emps, 0),
    'monthly_payroll_commitment', coalesce(v_monthly_payroll, 0),
    'open_tickets', coalesce(v_open_tickets, 0),
    'breached_tickets', coalesce(v_breached_tickets, 0),
    'active_subscriptions', coalesce(v_active_subs, 0),
    'mrr_total', coalesce(v_mrr_total, 0)
  );

  -- Field Ops Performance & Leaderboard
  with rep_stats as (
    select
      rp.id as rep_id,
      rp.rep_code,
      rp.display_name_ar,
      rp.current_shift_status,
      rp.daily_visit_target,
      count(v.id)::integer as total_visits,
      count(v.id) filter (where v.status = 'completed')::integer as completed_visits,
      count(v.id) filter (where v.is_within_geofence = true)::integer as compliant_visits,
      count(v.id) filter (where v.is_within_geofence = false)::integer as breach_visits,
      round(coalesce(sum(v.collected_amount) filter (where v.status = 'completed'), 0), 2) as collected_total
    from public.field_rep_profiles rp
    left join public.field_rep_visits v
      on v.rep_id = rp.id
      and v.tenant_id = rp.tenant_id
      and v.planned_date between v_from and v_to
    where rp.tenant_id = p_tenant_id
      and rp.is_active = true
      and (p_branch_id is null or rp.branch_id = p_branch_id or rp.branch_id is null)
    group by rp.id, rp.rep_code, rp.display_name_ar, rp.current_shift_status, rp.daily_visit_target
  )
  select jsonb_build_object(
    'total_reps', coalesce((select count(*)::integer from rep_stats), 0),
    'active_shift_reps', coalesce((select count(*)::integer from rep_stats where current_shift_status in ('active_shift', 'on_visit')), 0),
    'total_visits', coalesce((select sum(total_visits)::integer from rep_stats), 0),
    'completed_visits', coalesce((select sum(completed_visits)::integer from rep_stats), 0),
    'geofence_compliant_visits', coalesce((select sum(compliant_visits)::integer from rep_stats), 0),
    'geofence_breach_visits', coalesce((select sum(breach_visits)::integer from rep_stats), 0),
    'total_collected_amount', coalesce((select round(sum(collected_total), 2) from rep_stats), 0),
    'reps_leaderboard', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'rep_id', rs.rep_id,
            'rep_code', rs.rep_code,
            'display_name_ar', rs.display_name_ar,
            'current_shift_status', rs.current_shift_status,
            'daily_visit_target', rs.daily_visit_target,
            'total_visits', rs.total_visits,
            'completed_visits', rs.completed_visits,
            'compliant_visits', rs.compliant_visits,
            'breach_visits', rs.breach_visits,
            'collected_total', rs.collected_total
          )
          order by rs.completed_visits desc, rs.collected_total desc
        )
        from rep_stats rs
      ),
      '[]'::jsonb
    )
  )
  into v_field_ops;

  return jsonb_build_object(
    'from_date', v_from,
    'to_date', v_to,
    'monthly_trend', v_monthly,
    'top_customers', v_top_customers,
    'top_items', v_top_items,
    'overdue_summary', v_overdue_summary,
    'crm_funnel', v_crm_funnel,
    'hr_ops_summary', v_hr_ops,
    'field_ops_summary', v_field_ops
  );
end;
$$;

-- 9.3 BI Dashboard & Widget Mutations
create or replace function public.upsert_bi_dashboard(
  p_tenant_id uuid,
  p_dashboard_id uuid default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_description_ar text default null,
  p_default_range text default 'ytd',
  p_is_shared boolean default true,
  p_is_default boolean default false
)
returns public.bi_dashboards
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := trim(coalesce(p_name_ar, ''));
  v_code text;
  v_row public.bi_dashboards%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'analytics.manage') then
    raise exception 'Unauthorized: analytics.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then
    raise exception 'Dashboard Arabic name is required.' using errcode = '22023';
  end if;
  if p_default_range not in ('7d', '30d', '90d', 'ytd', 'all') then
    raise exception 'Invalid default_range.' using errcode = '22023';
  end if;

  if coalesce(p_is_default, false) then
    update public.bi_dashboards
    set is_default = false, updated_at = now()
    where tenant_id = p_tenant_id;
  end if;

  if p_dashboard_id is not null then
    update public.bi_dashboards
    set
      name_ar = v_name,
      name_en = nullif(trim(coalesce(p_name_en, '')), ''),
      description_ar = nullif(trim(coalesce(p_description_ar, '')), ''),
      default_range = p_default_range,
      is_shared = coalesce(p_is_shared, true),
      is_default = coalesce(p_is_default, is_default),
      updated_at = now()
    where id = p_dashboard_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'BI dashboard not found.' using errcode = 'P0002';
    end if;
  else
    v_code := 'BI-' || upper(substr(gen_random_uuid()::text, 1, 6));
    insert into public.bi_dashboards (
      tenant_id, owner_user_id, code, name_ar, name_en, description_ar,
      default_range, is_shared, is_default
    )
    values (
      p_tenant_id, v_actor, v_code, v_name,
      nullif(trim(coalesce(p_name_en, '')), ''),
      nullif(trim(coalesce(p_description_ar, '')), ''),
      p_default_range, coalesce(p_is_shared, true), coalesce(p_is_default, false)
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.save_bi_dashboard_widget(
  p_tenant_id uuid,
  p_dashboard_id uuid,
  p_widget_id uuid default null,
  p_widget_type text default 'revenue_vs_expenses_trend',
  p_title_override_ar text default null,
  p_col_span integer default 6,
  p_position_index integer default null
)
returns public.bi_dashboard_widgets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_next_pos integer;
  v_row public.bi_dashboard_widgets%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'analytics.manage') then
    raise exception 'Unauthorized: analytics.manage permission required.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.bi_dashboards d where d.id = p_dashboard_id and d.tenant_id = p_tenant_id) then
    raise exception 'BI dashboard not found.' using errcode = 'P0002';
  end if;
  if p_col_span not in (4, 6, 12) then
    raise exception 'col_span must be 4, 6, or 12.' using errcode = '22023';
  end if;

  if p_widget_id is not null then
    update public.bi_dashboard_widgets
    set
      widget_type = coalesce(p_widget_type, widget_type),
      title_override_ar = nullif(trim(coalesce(p_title_override_ar, '')), ''),
      col_span = coalesce(p_col_span, col_span),
      position_index = coalesce(p_position_index, position_index)
    where id = p_widget_id and tenant_id = p_tenant_id and dashboard_id = p_dashboard_id
    returning * into v_row;
    if not found then
      raise exception 'Widget not found.' using errcode = 'P0002';
    end if;
  else
    select coalesce(max(position_index), 0) + 1 into v_next_pos
    from public.bi_dashboard_widgets
    where tenant_id = p_tenant_id and dashboard_id = p_dashboard_id;

    insert into public.bi_dashboard_widgets (
      tenant_id, dashboard_id, widget_type, title_override_ar, col_span, position_index
    )
    values (
      p_tenant_id, p_dashboard_id, p_widget_type,
      nullif(trim(coalesce(p_title_override_ar, '')), ''),
      p_col_span, coalesce(p_position_index, v_next_pos)
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.remove_bi_dashboard_widget(p_widget_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_w public.bi_dashboard_widgets%rowtype;
begin
  select * into v_w from public.bi_dashboard_widgets where id = p_widget_id;
  if not found then
    raise exception 'Widget not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.has_tenant_permission(v_w.tenant_id, 'analytics.manage') then
    raise exception 'Unauthorized: analytics.manage permission required.' using errcode = '42501';
  end if;
  delete from public.bi_dashboard_widgets where id = p_widget_id;
end;
$$;

-- 9.4 Smart Alert Rules, Notification Preferences & Reminders RPCs
create or replace function public.update_tenant_alert_rule(
  p_tenant_id uuid,
  p_rule_code text,
  p_is_enabled boolean,
  p_severity text default 'warning',
  p_threshold_value numeric default 0,
  p_lead_days integer default 3,
  p_cooldown_hours integer default 24,
  p_notify_channels text[] default array['in_app']::text[]
)
returns public.tenant_alert_rules
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.tenant_alert_rules%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'alerts.manage') then
    raise exception 'Unauthorized: alerts.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if p_severity not in ('info', 'success', 'warning', 'critical') then
    raise exception 'Invalid severity.' using errcode = '22023';
  end if;

  update public.tenant_alert_rules
  set
    is_enabled = coalesce(p_is_enabled, is_enabled),
    severity = p_severity,
    threshold_value = greatest(0, coalesce(p_threshold_value, 0)),
    lead_days = greatest(0, least(365, coalesce(p_lead_days, 0))),
    cooldown_hours = greatest(1, least(720, coalesce(p_cooldown_hours, 24))),
    notify_channels = coalesce(nullif(p_notify_channels, '{}'::text[]), array['in_app']::text[]),
    updated_at = now()
  where tenant_id = p_tenant_id and rule_code = p_rule_code
  returning * into v_row;

  if not found then
    raise exception 'Alert rule not found.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

create or replace function public.save_user_notification_preferences(
  p_tenant_id uuid,
  p_min_severity text default 'all',
  p_muted_categories text[] default array[]::text[],
  p_quiet_hours_enabled boolean default false,
  p_quiet_hours_start time default '22:00',
  p_quiet_hours_end time default '07:00',
  p_browser_push_enabled boolean default false,
  p_auto_scan_on_open boolean default true
)
returns public.user_notification_preferences
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.user_notification_preferences%rowtype;
begin
  if v_actor is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;
  if p_min_severity not in ('all', 'warning_and_critical', 'critical_only') then
    raise exception 'Invalid min_severity.' using errcode = '22023';
  end if;

  insert into public.user_notification_preferences (
    tenant_id, user_id, min_severity, muted_categories,
    quiet_hours_enabled, quiet_hours_start, quiet_hours_end,
    browser_push_enabled, auto_scan_on_open, updated_at
  )
  values (
    p_tenant_id, v_actor, p_min_severity, coalesce(p_muted_categories, array[]::text[]),
    coalesce(p_quiet_hours_enabled, false), coalesce(p_quiet_hours_start, '22:00'::time),
    coalesce(p_quiet_hours_end, '07:00'::time), coalesce(p_browser_push_enabled, false),
    coalesce(p_auto_scan_on_open, true), now()
  )
  on conflict (tenant_id, user_id)
  do update set
    min_severity = excluded.min_severity,
    muted_categories = excluded.muted_categories,
    quiet_hours_enabled = excluded.quiet_hours_enabled,
    quiet_hours_start = excluded.quiet_hours_start,
    quiet_hours_end = excluded.quiet_hours_end,
    browser_push_enabled = excluded.browser_push_enabled,
    auto_scan_on_open = excluded.auto_scan_on_open,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.upsert_smart_reminder(
  p_tenant_id uuid,
  p_reminder_id uuid default null,
  p_branch_id uuid default null,
  p_assigned_user_id uuid default null,
  p_title_ar text default null,
  p_notes text default null,
  p_module_scope text default 'general',
  p_priority text default 'normal',
  p_remind_at timestamptz default now() + interval '1 hour',
  p_recurrence text default 'none',
  p_action_href text default null
)
returns public.smart_reminders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_title text := trim(coalesce(p_title_ar, ''));
  v_row public.smart_reminders%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'alerts.read') then
    raise exception 'Unauthorized: alerts.read permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_title) < 2 then
    raise exception 'Reminder title is required.' using errcode = '22023';
  end if;
  if p_module_scope not in ('general','accounting','sales','purchases','inventory','crm','treasury','hr','projects','support','field_ops') then
    raise exception 'Invalid module_scope.' using errcode = '22023';
  end if;
  if p_priority not in ('low','normal','high','urgent') then
    raise exception 'Invalid priority.' using errcode = '22023';
  end if;
  if p_recurrence not in ('none','daily','weekly','monthly') then
    raise exception 'Invalid recurrence.' using errcode = '22023';
  end if;

  if p_reminder_id is not null then
    update public.smart_reminders
    set
      branch_id = p_branch_id,
      assigned_user_id = coalesce(p_assigned_user_id, assigned_user_id),
      title_ar = v_title,
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      module_scope = p_module_scope,
      priority = p_priority,
      remind_at = coalesce(p_remind_at, remind_at),
      recurrence = p_recurrence,
      action_href = nullif(trim(coalesce(p_action_href, '')), ''),
      updated_at = now()
    where id = p_reminder_id and tenant_id = p_tenant_id
      and (created_by = v_actor or assigned_user_id = v_actor or public.has_tenant_permission(p_tenant_id, 'alerts.manage'))
    returning * into v_row;
    if not found then
      raise exception 'Reminder not found or unauthorized.' using errcode = 'P0002';
    end if;
  else
    insert into public.smart_reminders (
      tenant_id, branch_id, created_by, assigned_user_id, title_ar, notes,
      module_scope, priority, remind_at, recurrence, status, action_href
    )
    values (
      p_tenant_id, p_branch_id, v_actor, coalesce(p_assigned_user_id, v_actor),
      v_title, nullif(trim(coalesce(p_notes, '')), ''),
      p_module_scope, p_priority, coalesce(p_remind_at, now() + interval '1 hour'),
      p_recurrence, 'pending', nullif(trim(coalesce(p_action_href, '')), '')
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.act_on_smart_reminder(
  p_reminder_id uuid,
  p_action text,
  p_snooze_minutes integer default 60
)
returns public.smart_reminders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_rem public.smart_reminders%rowtype;
  v_next_at timestamptz;
begin
  select * into v_rem from public.smart_reminders where id = p_reminder_id;
  if not found then
    raise exception 'Reminder not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not public.is_tenant_member(v_rem.tenant_id) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;
  if not (
    v_rem.created_by = v_actor
    or v_rem.assigned_user_id = v_actor
    or public.has_tenant_permission(v_rem.tenant_id, 'alerts.manage')
  ) then
    raise exception 'Unauthorized to modify this reminder.' using errcode = '42501';
  end if;

  if p_action = 'complete' then
    if v_rem.recurrence <> 'none' then
      v_next_at := case v_rem.recurrence
        when 'daily' then greatest(now(), v_rem.remind_at) + interval '1 day'
        when 'weekly' then greatest(now(), v_rem.remind_at) + interval '7 days'
        else greatest(now(), v_rem.remind_at) + interval '1 month'
      end;
      update public.smart_reminders
      set
        remind_at = v_next_at,
        status = 'pending',
        snoozed_until = null,
        completed_at = now(),
        updated_at = now()
      where id = p_reminder_id
      returning * into v_rem;
    else
      update public.smart_reminders
      set status = 'completed', completed_at = now(), snoozed_until = null, updated_at = now()
      where id = p_reminder_id
      returning * into v_rem;
    end if;
  elsif p_action = 'snooze' then
    v_next_at := now() + make_interval(mins => greatest(5, coalesce(p_snooze_minutes, 60)));
    update public.smart_reminders
    set status = 'snoozed', snoozed_until = v_next_at, updated_at = now()
    where id = p_reminder_id
    returning * into v_rem;
  elsif p_action = 'cancel' then
    update public.smart_reminders
    set status = 'cancelled', updated_at = now()
    where id = p_reminder_id
    returning * into v_rem;
  elsif p_action = 'reopen' then
    update public.smart_reminders
    set status = 'pending', snoozed_until = null, updated_at = now()
    where id = p_reminder_id
    returning * into v_rem;
  else
    raise exception 'Invalid reminder action.' using errcode = '22023';
  end if;

  return v_rem;
end;
$$;

create or replace function public.snooze_or_dismiss_notification(
  p_notification_id uuid,
  p_action text,
  p_snooze_minutes integer default 60
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_n public.notifications%rowtype;
begin
  select * into v_n from public.notifications where id = p_notification_id;
  if not found then
    return;
  end if;
  if v_actor is null or not public.is_tenant_member(v_n.tenant_id) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;
  if not (
    v_n.recipient_user_id is null
    or v_n.recipient_user_id = v_actor
    or public.has_tenant_permission(v_n.tenant_id, 'alerts.manage')
  ) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;

  if p_action = 'mark_read' then
    update public.notifications
    set is_read = true, read_at = now()
    where id = p_notification_id;
  elsif p_action = 'snooze' then
    update public.notifications
    set snoozed_until = now() + make_interval(mins => greatest(5, coalesce(p_snooze_minutes, 60))),
        is_read = false
    where id = p_notification_id;
  elsif p_action = 'delete' then
    delete from public.notifications where id = p_notification_id;
  else
    raise exception 'Invalid notification action.' using errcode = '22023';
  end if;
end;
$$;

-- 9.5 Smart Alert Rules Evaluation Engine
create or replace function public.evaluate_tenant_smart_alerts(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_rule public.tenant_alert_rules%rowtype;
  v_evaluated integer := 0;
  v_generated integer := 0;
  v_reminders_promoted integer := 0;
  v_count integer := 0;
  v_total_amt numeric := 0;
  v_dedup text;
  v_title_ar text;
  v_title_en text;
  v_body_ar text;
  v_body_en text;
  v_href text;
  v_rem public.smart_reminders%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'alerts.read') then
    raise exception 'Unauthorized: alerts.read permission required.' using errcode = '42501';
  end if;

  perform public.provision_wave9_tenant_defaults(p_tenant_id);

  for v_rule in
    select * from public.tenant_alert_rules
    where tenant_id = p_tenant_id and is_enabled = true
    order by rule_code asc
  loop
    v_evaluated := v_evaluated + 1;
    v_count := 0;
    v_total_amt := 0;
    v_dedup := format('rule:%s:%s', v_rule.rule_code, to_char(current_date, 'YYYY-MM-DD'));
    v_title_ar := null;
    v_title_en := null;
    v_body_ar := null;
    v_body_en := null;
    v_href := '/alerts';

    if v_rule.rule_code = 'low_stock' then
      select count(*)::integer into v_count
      from public.get_inventory_valuation(p_tenant_id, null, null) iv
      where iv.is_low_stock = true;

      if v_count > 0 then
        v_title_ar := format('نواقص مخزون: %s صنف عند الحد الأدنى أو أقل', v_count);
        v_title_en := format('Low Stock Alert: %s items below minimum', v_count);
        v_body_ar := 'يرجى مراجعة تقييم المخزون وإصدار أوامر شراء لتعويض الكميات.';
        v_body_en := 'Review inventory valuation and replenish low-stock items.';
        v_href := '/inventory';
      end if;

    elsif v_rule.rule_code = 'overdue_receivables' then
      select count(*)::integer, coalesce(round(sum(greatest(0, si.grand_total - coalesce(si.paid_amount, 0))), 2), 0)
      into v_count, v_total_amt
      from public.sales_invoices si
      where si.tenant_id = p_tenant_id
        and si.status = 'posted'
        and si.document_type = 'invoice'
        and coalesce(si.payment_status, 'unpaid') in ('unpaid', 'partial')
        and (si.grand_total - coalesce(si.paid_amount, 0)) >= greatest(0.01, v_rule.threshold_value)
        and si.due_date <= current_date - make_interval(days => greatest(0, v_rule.lead_days));

      if v_count > 0 then
        v_title_ar := format('تحصيلات متأخرة: %s فاتورة مبيعات بإجمالي %s', v_count, v_total_amt);
        v_title_en := format('Overdue Receivables: %s invoices totaling %s', v_count, v_total_amt);
        v_body_ar := 'فواتير عملاء تخطت موعد الاستحقاق وتحتاج متابعة التحصيل.';
        v_body_en := 'Customer invoices exceeded due date and require collection follow-up.';
        v_href := '/parties/aging';
      end if;

    elsif v_rule.rule_code = 'overdue_payables' then
      select count(*)::integer, coalesce(round(sum(greatest(0, pi.grand_total - coalesce(pi.paid_amount, 0))), 2), 0)
      into v_count, v_total_amt
      from public.purchase_invoices pi
      where pi.tenant_id = p_tenant_id
        and pi.status = 'posted'
        and pi.document_type = 'invoice'
        and coalesce(pi.payment_status, 'unpaid') in ('unpaid', 'partial')
        and (pi.grand_total - coalesce(pi.paid_amount, 0)) >= greatest(0.01, v_rule.threshold_value)
        and pi.due_date <= current_date + make_interval(days => greatest(0, v_rule.lead_days));

      if v_count > 0 then
        v_title_ar := format('فواتير موردين مستحقة: %s فاتورة بقيمة %s', v_count, v_total_amt);
        v_title_en := format('Due Supplier Bills: %s bills totaling %s', v_count, v_total_amt);
        v_body_ar := 'فواتير موردين قريبة أو متأخرة السداد ضمن نافذة المراقبة.';
        v_body_en := 'Supplier bills due soon or overdue for payment.';
        v_href := '/purchases';
      end if;

    elsif v_rule.rule_code = 'pending_approvals' then
      select (
        (select count(*)::integer from public.journal_entries je where je.tenant_id = p_tenant_id and je.status = 'draft')
        + (select count(*)::integer from public.sales_invoices si where si.tenant_id = p_tenant_id and si.status = 'draft')
        + (select count(*)::integer from public.expense_vouchers ev where ev.tenant_id = p_tenant_id and ev.status in ('draft', 'approved'))
      )
      into v_count;

      if v_count >= greatest(1, v_rule.threshold_value::integer) then
        v_title_ar := format('صندوق الاعتمادات: %s مستند بانتظار المراجعة والترحيل', v_count);
        v_title_en := format('Pending Approvals: %s documents awaiting action', v_count);
        v_body_ar := 'توجد مسودات قيود وفواتير ومصروفات بانتظار الاعتماد في مركز الموافقات.';
        v_body_en := 'Draft journals, invoices, and expenses are awaiting review.';
        v_href := '/approvals';
      else
        v_count := 0;
      end if;

    elsif v_rule.rule_code = 'high_expense' then
      select count(*)::integer, coalesce(round(sum(ev.amount), 2), 0)
      into v_count, v_total_amt
      from public.expense_vouchers ev
      where ev.tenant_id = p_tenant_id
        and ev.voucher_date >= current_date - interval '7 days'
        and ev.status in ('draft', 'approved', 'posted')
        and ev.amount >= greatest(1, v_rule.threshold_value);

      if v_count > 0 then
        v_title_ar := format('مصروفات مرتفعة القيمة: %s سند تخطى سقف %s', v_count, v_rule.threshold_value);
        v_title_en := format('High Expense Vouchers: %s vouchers above threshold', v_count);
        v_body_ar := 'يوصى بمراجعة بنود السندات مرتفعة القيمة خلال آخر 7 أيام.';
        v_body_en := 'Review high-value expense vouchers from the last 7 days.';
        v_href := '/expenses';
      end if;

    elsif v_rule.rule_code = 'rep_geofence_breach' then
      select count(*)::integer into v_count
      from public.field_rep_visits fv
      where fv.tenant_id = p_tenant_id
        and fv.planned_date >= current_date - interval '1 day'
        and fv.is_within_geofence = false;

      if v_count > 0 then
        v_title_ar := format('مخالفات نطاق جغرافي: %s زيارة مسجلة خارج موقع العميل', v_count);
        v_title_en := format('Field Geofence Breaches: %s out-of-range check-ins', v_count);
        v_body_ar := 'تم تسجيل وصول مناديب خارج النطاق الجغرافي المسموح للعميل.';
        v_body_en := 'Field visit check-ins occurred outside customer geofence radius.';
        v_href := '/field-ops';
      end if;

    elsif v_rule.rule_code = 'subscription_renewal_due' and to_regclass('public.customer_subscriptions') is not null then
      execute $sub_chk$
        select count(*)::integer
        from public.customer_subscriptions cs
        where cs.tenant_id = $1
          and cs.status = 'active'
          and cs.next_billing_date <= current_date + make_interval(days => greatest(0, $2))
      $sub_chk$ into v_count using p_tenant_id, v_rule.lead_days;

      if v_count > 0 then
        v_title_ar := format('اشتراكات مستحقة للفوترة: %s عقد دوري قريب التجديد', v_count);
        v_title_en := format('Subscriptions Due: %s contracts ready for billing', v_count);
        v_body_ar := 'توجد عقود اشتراك عملاء حل موعد إصدار فواتيرها الدورية.';
        v_body_en := 'Active recurring subscriptions are due for billing.';
        v_href := '/subscriptions';
      end if;

    elsif v_rule.rule_code = 'maintenance_due' and to_regclass('public.maintenance_equipment') is not null then
      execute $mnt_chk$
        select count(*)::integer
        from public.maintenance_equipment me
        where me.tenant_id = $1
          and me.status <> 'out_of_service'
          and me.next_maintenance_date is not null
          and me.next_maintenance_date <= current_date + make_interval(days => greatest(0, $2))
      $mnt_chk$ into v_count using p_tenant_id, v_rule.lead_days;

      if v_count > 0 then
        v_title_ar := format('صيانة وقائية مستحقة: %s معدة تحتاج فحص دوري', v_count);
        v_title_en := format('Preventive Maintenance Due: %s machines', v_count);
        v_body_ar := 'معدات اقترب أو حل موعد صيانتها الوقائية المجدولة.';
        v_body_en := 'Equipment preventive maintenance schedules are due.';
        v_href := '/maintenance';
      end if;

    elsif v_rule.rule_code = 'sla_breach' and to_regclass('public.support_tickets') is not null then
      execute $sla_chk$
        select count(*)::integer
        from public.support_tickets st
        where st.tenant_id = $1
          and st.status not in ('resolved', 'closed')
          and st.sla_due_at < now()
      $sla_chk$ into v_count using p_tenant_id;

      if v_count > 0 then
        v_title_ar := format('تجاوز SLA: %s تذكرة دعم فني متأخرة عن الموعد', v_count);
        v_title_en := format('SLA Breach: %s overdue support tickets', v_count);
        v_body_ar := 'تذاكر دعم فني مفتوحة تجاوزت وقت الاستجابة المتفق عليه.';
        v_body_en := 'Open support tickets have breached their SLA due time.';
        v_href := '/support';
      end if;
    end if;

    update public.tenant_alert_rules
    set last_evaluated_at = now(),
        last_triggered_count = coalesce(v_count, 0),
        updated_at = now()
    where id = v_rule.id;

    if v_count > 0 and v_title_ar is not null then
      if not exists (
        select 1 from public.notifications n
        where n.tenant_id = p_tenant_id
          and n.dedup_key = v_dedup
          and n.created_at > now() - make_interval(hours => v_rule.cooldown_hours)
      ) then
        insert into public.notifications (
          tenant_id, recipient_user_id, category, severity, title_ar, title_en,
          body_ar, body_en, action_href, dedup_key, rule_code, metadata
        )
        values (
          p_tenant_id, null, v_rule.category, v_rule.severity,
          v_title_ar, v_title_en, v_body_ar, v_body_en, v_href,
          v_dedup, v_rule.rule_code, jsonb_build_object('count', v_count, 'amount', v_total_amt)
        );
        v_generated := v_generated + 1;
      end if;
    end if;
  end loop;

  -- Promote due smart reminders into user notifications
  for v_rem in
    select * from public.smart_reminders r
    where r.tenant_id = p_tenant_id
      and r.status in ('pending', 'snoozed')
      and coalesce(r.snoozed_until, r.remind_at) <= now()
      and (r.last_notified_at is null or r.last_notified_at < now() - interval '30 minutes')
  loop
    insert into public.notifications (
      tenant_id, recipient_user_id, branch_id, category, severity,
      title_ar, title_en, body_ar, body_en, action_href, dedup_key, rule_code
    )
    values (
      p_tenant_id,
      coalesce(v_rem.assigned_user_id, v_rem.created_by),
      v_rem.branch_id,
      'reminders',
      case when v_rem.priority = 'urgent' then 'critical' when v_rem.priority = 'high' then 'warning' else 'info' end,
      'تذكير مجدول: ' || v_rem.title_ar,
      'Reminder: ' || v_rem.title_ar,
      coalesce(v_rem.notes, 'موعد تنفيذ التذكير قد حان الآن.'),
      coalesce(v_rem.notes, 'Your scheduled reminder is now due.'),
      coalesce(v_rem.action_href, '/alerts'),
      format('rem:%s:%s', v_rem.id, to_char(now(), 'YYYY-MM-DD-HH24')),
      'smart_reminder'
    );

    update public.smart_reminders
    set last_notified_at = now(), updated_at = now()
    where id = v_rem.id;

    v_reminders_promoted := v_reminders_promoted + 1;
  end loop;

  return jsonb_build_object(
    'evaluated_rules', v_evaluated,
    'generated_notifications', v_generated,
    'due_reminders_promoted', v_reminders_promoted
  );
end;
$$;

-- 9.6 Field Representatives Tracking Settings, Geo-Pinning, Live Pings & Visits RPCs
create or replace function public.save_field_tracking_settings(
  p_tenant_id uuid,
  p_is_tracking_enabled boolean default true,
  p_require_gps_for_check_in boolean default true,
  p_geofence_radius_meters integer default 250,
  p_block_out_of_range_check_in boolean default false,
  p_max_acceptable_accuracy_meters integer default 150,
  p_ping_interval_seconds integer default 60,
  p_stale_offline_minutes integer default 30,
  p_workday_start_time time default '08:30',
  p_workday_end_time time default '18:00',
  p_track_only_during_shift boolean default true,
  p_auto_alert_on_geofence_breach boolean default true,
  p_retain_ping_history_days integer default 90
)
returns public.field_tracking_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.field_tracking_settings%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'field_ops.manage') then
    raise exception 'Unauthorized: field_ops.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  insert into public.field_tracking_settings (
    tenant_id, is_tracking_enabled, require_gps_for_check_in, geofence_radius_meters,
    block_out_of_range_check_in, max_acceptable_accuracy_meters, ping_interval_seconds,
    stale_offline_minutes, workday_start_time, workday_end_time,
    track_only_during_shift, auto_alert_on_geofence_breach, retain_ping_history_days,
    updated_by, updated_at
  )
  values (
    p_tenant_id,
    coalesce(p_is_tracking_enabled, true),
    coalesce(p_require_gps_for_check_in, true),
    greatest(25, least(10000, coalesce(p_geofence_radius_meters, 250))),
    coalesce(p_block_out_of_range_check_in, false),
    greatest(10, least(2000, coalesce(p_max_acceptable_accuracy_meters, 150))),
    greatest(15, least(900, coalesce(p_ping_interval_seconds, 60))),
    greatest(5, least(720, coalesce(p_stale_offline_minutes, 30))),
    coalesce(p_workday_start_time, '08:30'::time),
    coalesce(p_workday_end_time, '18:00'::time),
    coalesce(p_track_only_during_shift, true),
    coalesce(p_auto_alert_on_geofence_breach, true),
    greatest(7, least(3650, coalesce(p_retain_ping_history_days, 90))),
    v_actor, now()
  )
  on conflict (tenant_id)
  do update set
    is_tracking_enabled = excluded.is_tracking_enabled,
    require_gps_for_check_in = excluded.require_gps_for_check_in,
    geofence_radius_meters = excluded.geofence_radius_meters,
    block_out_of_range_check_in = excluded.block_out_of_range_check_in,
    max_acceptable_accuracy_meters = excluded.max_acceptable_accuracy_meters,
    ping_interval_seconds = excluded.ping_interval_seconds,
    stale_offline_minutes = excluded.stale_offline_minutes,
    workday_start_time = excluded.workday_start_time,
    workday_end_time = excluded.workday_end_time,
    track_only_during_shift = excluded.track_only_during_shift,
    auto_alert_on_geofence_breach = excluded.auto_alert_on_geofence_breach,
    retain_ping_history_days = excluded.retain_ping_history_days,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.upsert_field_rep_profile(
  p_tenant_id uuid,
  p_rep_id uuid default null,
  p_branch_id uuid default null,
  p_user_id uuid default null,
  p_employee_id uuid default null,
  p_rep_code text default null,
  p_display_name_ar text default null,
  p_phone text default null,
  p_vehicle_type text default 'car',
  p_plate_number text default null,
  p_assigned_region_ar text default null,
  p_daily_visit_target integer default 8,
  p_is_active boolean default true
)
returns public.field_rep_profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := trim(coalesce(p_display_name_ar, ''));
  v_code text := upper(trim(coalesce(p_rep_code, '')));
  v_row public.field_rep_profiles%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'field_ops.manage') then
    raise exception 'Unauthorized: field_ops.manage permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then
    raise exception 'Representative name is required.' using errcode = '22023';
  end if;
  if p_vehicle_type not in ('car', 'motorcycle', 'van', 'foot') then
    raise exception 'Invalid vehicle_type.' using errcode = '22023';
  end if;
  if v_code = '' then
    v_code := 'REP-' || upper(substr(gen_random_uuid()::text, 1, 5));
  end if;

  if p_rep_id is not null then
    update public.field_rep_profiles
    set
      branch_id = p_branch_id,
      user_id = p_user_id,
      employee_id = p_employee_id,
      rep_code = v_code,
      display_name_ar = v_name,
      phone = nullif(trim(coalesce(p_phone, '')), ''),
      vehicle_type = p_vehicle_type,
      plate_number = nullif(trim(coalesce(p_plate_number, '')), ''),
      assigned_region_ar = nullif(trim(coalesce(p_assigned_region_ar, '')), ''),
      daily_visit_target = greatest(1, least(100, coalesce(p_daily_visit_target, 8))),
      is_active = coalesce(p_is_active, true),
      updated_at = now()
    where id = p_rep_id and tenant_id = p_tenant_id
    returning * into v_row;
    if not found then
      raise exception 'Field representative not found.' using errcode = 'P0002';
    end if;
  else
    insert into public.field_rep_profiles (
      tenant_id, branch_id, user_id, employee_id, rep_code, display_name_ar,
      phone, vehicle_type, plate_number, assigned_region_ar, daily_visit_target, is_active
    )
    values (
      p_tenant_id, p_branch_id, p_user_id, p_employee_id, v_code, v_name,
      nullif(trim(coalesce(p_phone, '')), ''), p_vehicle_type,
      nullif(trim(coalesce(p_plate_number, '')), ''),
      nullif(trim(coalesce(p_assigned_region_ar, '')), ''),
      greatest(1, least(100, coalesce(p_daily_visit_target, 8))),
      coalesce(p_is_active, true)
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

create or replace function public.set_customer_geo_location(
  p_tenant_id uuid,
  p_customer_id uuid,
  p_latitude numeric,
  p_longitude numeric,
  p_geofence_radius_override_m integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'field_ops.manage')
    or public.has_tenant_permission(p_tenant_id, 'customers.manage')
  ) then
    raise exception 'Unauthorized: field_ops.manage or customers.manage permission required.' using errcode = '42501';
  end if;
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Invalid GPS latitude/longitude coordinates.' using errcode = '22023';
  end if;

  update public.customers
  set
    latitude = round(p_latitude, 7),
    longitude = round(p_longitude, 7),
    geofence_radius_override_m = case
      when p_geofence_radius_override_m is null then null
      else greatest(25, least(10000, p_geofence_radius_override_m))
    end,
    geo_updated_at = now()
  where id = p_customer_id and tenant_id = p_tenant_id;

  if not found then
    raise exception 'Customer not found.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.record_field_rep_gps_ping(
  p_tenant_id uuid,
  p_rep_id uuid,
  p_event_type text default 'live_ping',
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_accuracy_m numeric default null,
  p_speed_kmh numeric default null,
  p_heading_deg numeric default null,
  p_battery_pct integer default null,
  p_gps_source text default 'browser_gps',
  p_label text default null
)
returns public.field_rep_profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_rep public.field_rep_profiles%rowtype;
  v_cfg public.field_tracking_settings%rowtype;
  v_new_shift_status text;
  v_ping_event text := coalesce(p_event_type, 'live_ping');
begin
  select * into v_rep from public.field_rep_profiles
  where id = p_rep_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Field representative not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'field_ops.manage')
    or (public.has_tenant_permission(p_tenant_id, 'field_ops.checkin') and (v_rep.user_id is null or v_rep.user_id = v_actor))
  ) then
    raise exception 'Unauthorized to broadcast GPS for this representative.' using errcode = '42501';
  end if;

  perform public.provision_wave9_tenant_defaults(p_tenant_id);
  select * into v_cfg from public.field_tracking_settings where tenant_id = p_tenant_id;

  if not v_cfg.is_tracking_enabled and v_ping_event = 'live_ping' then
    raise exception 'التتبع الميداني متوقف حاليًا من إعدادات الشركة.' using errcode = '42501';
  end if;

  if p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude is null or p_longitude not between -180 and 180) then
    raise exception 'إحداثيات GPS غير صالحة.' using errcode = '22023';
  end if;

  v_new_shift_status := case p_event_type
    when 'shift_start' then 'active_shift'
    when 'break' then 'break'
    when 'shift_end' then 'off_duty'
    else v_rep.current_shift_status
  end;

  update public.field_rep_profiles
  set
    current_shift_status = v_new_shift_status,
    shift_started_at = case when p_event_type = 'shift_start' then now() when p_event_type = 'shift_end' then null else shift_started_at end,
    last_latitude = coalesce(round(p_latitude, 7), last_latitude),
    last_longitude = coalesce(round(p_longitude, 7), last_longitude),
    last_accuracy_m = coalesce(round(p_accuracy_m, 2), last_accuracy_m),
    last_speed_kmh = coalesce(round(p_speed_kmh, 2), last_speed_kmh),
    last_heading_deg = coalesce(round(p_heading_deg, 2), last_heading_deg),
    last_battery_pct = coalesce(p_battery_pct, last_battery_pct),
    last_ping_at = now(),
    last_known_label = coalesce(nullif(trim(coalesce(p_label, '')), ''), last_known_label),
    updated_at = now()
  where id = p_rep_id
  returning * into v_rep;

  if p_latitude is not null and p_longitude is not null then
    insert into public.field_rep_location_pings (
      tenant_id, branch_id, rep_id, event_type, latitude, longitude,
      accuracy_m, speed_kmh, heading_deg, battery_pct, gps_source, notes
    )
    values (
      p_tenant_id,
      v_rep.branch_id,
      p_rep_id,
      case when v_ping_event = 'break' then 'live_ping' else v_ping_event end,
      round(p_latitude, 7),
      round(p_longitude, 7),
      round(p_accuracy_m, 2),
      round(p_speed_kmh, 2),
      round(p_heading_deg, 2),
      p_battery_pct,
      case when p_gps_source in ('browser_gps', 'manual_override') then p_gps_source else 'browser_gps' end,
      nullif(trim(coalesce(p_label, '')), '')
    );
  end if;

  return v_rep;
end;
$$;

create or replace function public.create_field_rep_visit(
  p_tenant_id uuid,
  p_rep_id uuid,
  p_customer_id uuid,
  p_planned_date date default current_date,
  p_visit_purpose text default 'sales_order',
  p_notes text default null
)
returns public.field_rep_visits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_rep public.field_rep_profiles%rowtype;
  v_cust public.customers%rowtype;
  v_cfg public.field_tracking_settings%rowtype;
  v_num text;
  v_row public.field_rep_visits%rowtype;
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'field_ops.manage')
    or public.has_tenant_permission(p_tenant_id, 'field_ops.checkin')
  ) then
    raise exception 'Unauthorized: field_ops permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_rep from public.field_rep_profiles where id = p_rep_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Field representative not found.' using errcode = 'P0002';
  end if;
  select * into v_cust from public.customers where id = p_customer_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'Customer not found.' using errcode = 'P0002';
  end if;

  perform public.provision_wave9_tenant_defaults(p_tenant_id);
  select * into v_cfg from public.field_tracking_settings where tenant_id = p_tenant_id;

  v_num := format('VIS-%s-%s', to_char(now(), 'YYYYMM'), upper(substr(gen_random_uuid()::text, 1, 5)));

  insert into public.field_rep_visits (
    tenant_id, branch_id, visit_number, rep_id, customer_id, planned_date,
    visit_purpose, status, target_latitude, target_longitude, allowed_radius_m,
    notes, created_by
  )
  values (
    p_tenant_id, coalesce(v_rep.branch_id, v_cust.branch_id), v_num, p_rep_id, p_customer_id,
    coalesce(p_planned_date, current_date),
    case when p_visit_purpose in ('sales_order','collection','merchandising','support','discovery') then p_visit_purpose else 'sales_order' end,
    'planned',
    v_cust.latitude,
    v_cust.longitude,
    coalesce(v_cust.geofence_radius_override_m, v_cfg.geofence_radius_meters),
    nullif(trim(coalesce(p_notes, '')), ''),
    v_actor
  )
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.check_in_field_visit(
  p_tenant_id uuid,
  p_visit_id uuid default null,
  p_rep_id uuid default null,
  p_customer_id uuid default null,
  p_visit_purpose text default 'sales_order',
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_accuracy_m numeric default null,
  p_gps_source text default 'browser_gps',
  p_override_reason text default null
)
returns public.field_rep_visits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_visit public.field_rep_visits%rowtype;
  v_rep public.field_rep_profiles%rowtype;
  v_cust public.customers%rowtype;
  v_cfg public.field_tracking_settings%rowtype;
  v_dist numeric;
  v_radius integer;
  v_within boolean;
begin
  if v_actor is null or not (
    public.has_tenant_permission(p_tenant_id, 'field_ops.checkin')
    or public.has_tenant_permission(p_tenant_id, 'field_ops.manage')
  ) then
    raise exception 'Unauthorized: field_ops.checkin permission required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  perform public.provision_wave9_tenant_defaults(p_tenant_id);
  select * into v_cfg from public.field_tracking_settings where tenant_id = p_tenant_id;

  if p_visit_id is not null then
    select * into v_visit from public.field_rep_visits where id = p_visit_id and tenant_id = p_tenant_id;
    if not found then
      raise exception 'Visit not found.' using errcode = 'P0002';
    end if;
  else
    if p_rep_id is null or p_customer_id is null then
      raise exception 'Representative and Customer are required for ad-hoc check-in.' using errcode = '22023';
    end if;
    select * into v_visit from public.create_field_rep_visit(
      p_tenant_id, p_rep_id, p_customer_id, current_date, p_visit_purpose, null
    );
  end if;

  select * into v_rep from public.field_rep_profiles where id = v_visit.rep_id;
  select * into v_cust from public.customers where id = v_visit.customer_id;

  if v_cfg.require_gps_for_check_in and (p_latitude is null or p_longitude is null or p_gps_source <> 'browser_gps') then
    raise exception 'تتطلب سياسة الشركة تفعيل الـ GPS الفعلي من الجهاز لتسجيل الوصول.' using errcode = '22023';
  end if;

  if p_latitude is not null and p_accuracy_m is not null and p_accuracy_m > v_cfg.max_acceptable_accuracy_meters and coalesce(trim(p_override_reason), '') = '' then
    raise exception 'دقة إشارة GPS (% م) أقل من الحد المسموح (% م). يرجى الانتظار لتحسن الإشارة أو إدخال سبب التجاوز.', round(p_accuracy_m, 0), v_cfg.max_acceptable_accuracy_meters using errcode = '22023';
  end if;

  v_radius := coalesce(v_visit.allowed_radius_m, v_cust.geofence_radius_override_m, v_cfg.geofence_radius_meters);
  if v_cust.latitude is not null and v_cust.longitude is not null and p_latitude is not null and p_longitude is not null then
    v_dist := public.calculate_haversine_meters(p_latitude, p_longitude, v_cust.latitude, v_cust.longitude);
    v_within := (v_dist <= v_radius);

    if v_cfg.block_out_of_range_check_in and not v_within then
      raise exception 'تعذّر تسجيل الزيارة: موقعك الحالي يبعد % متر عن موقع العميل، والحد الأقصى المسموح هو % متر.', round(v_dist, 0), v_radius using errcode = '42501';
    end if;
  else
    v_dist := null;
    v_within := null;
  end if;

  update public.field_rep_visits
  set
    status = 'in_progress',
    target_latitude = v_cust.latitude,
    target_longitude = v_cust.longitude,
    allowed_radius_m = v_radius,
    check_in_at = now(),
    check_in_lat = round(p_latitude, 7),
    check_in_lng = round(p_longitude, 7),
    check_in_accuracy_m = round(p_accuracy_m, 2),
    check_in_distance_m = v_dist,
    is_within_geofence = v_within,
    gps_source = case when p_gps_source in ('browser_gps', 'manual_override') then p_gps_source else 'browser_gps' end,
    geofence_override_reason = nullif(trim(coalesce(p_override_reason, '')), ''),
    updated_at = now()
  where id = v_visit.id
  returning * into v_visit;

  update public.field_rep_profiles
  set
    current_shift_status = 'on_visit',
    shift_started_at = coalesce(shift_started_at, now()),
    last_latitude = coalesce(round(p_latitude, 7), last_latitude),
    last_longitude = coalesce(round(p_longitude, 7), last_longitude),
    last_accuracy_m = coalesce(round(p_accuracy_m, 2), last_accuracy_m),
    last_ping_at = now(),
    last_known_label = 'زيارة: ' || v_cust.name_ar,
    updated_at = now()
  where id = v_rep.id;

  if p_latitude is not null and p_longitude is not null then
    insert into public.field_rep_location_pings (
      tenant_id, branch_id, rep_id, visit_id, event_type, latitude, longitude,
      accuracy_m, distance_from_target_m, is_within_geofence, gps_source, notes
    )
    values (
      p_tenant_id, v_visit.branch_id, v_rep.id, v_visit.id, 'visit_check_in',
      round(p_latitude, 7), round(p_longitude, 7), round(p_accuracy_m, 2),
      v_dist, v_within, v_visit.gps_source, v_cust.name_ar
    );
  end if;

  if v_within = false and v_cfg.auto_alert_on_geofence_breach then
    insert into public.notifications (
      tenant_id, recipient_user_id, branch_id, category, severity,
      title_ar, title_en, body_ar, body_en, action_href, dedup_key, rule_code,
      metadata
    )
    values (
      p_tenant_id, null, v_visit.branch_id, 'field_ops', 'critical',
      format('تنبيه نطاق جغرافي: %s لدى %s', v_rep.display_name_ar, v_cust.name_ar),
      format('Geofence Breach: %s at %s', v_rep.display_name_ar, v_cust.name_ar),
      format('تم تسجيل وصول على بُعد %s متر بينما الحد المسموح %s متر.', round(coalesce(v_dist, 0), 0), v_radius),
      format('Check-in distance %sm exceeds allowed %sm radius.', round(coalesce(v_dist, 0), 0), v_radius),
      '/field-ops',
      format('geofence:%s', v_visit.id),
      'rep_geofence_breach',
      jsonb_build_object('visit_id', v_visit.id, 'rep_id', v_rep.id, 'distance_m', v_dist, 'allowed_m', v_radius)
    );
  end if;

  return v_visit;
end;
$$;

create or replace function public.check_out_field_visit(
  p_visit_id uuid,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_outcome text default 'order_placed',
  p_collected_amount numeric default 0,
  p_linked_sales_invoice_id uuid default null,
  p_outcome_notes text default null
)
returns public.field_rep_visits
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_visit public.field_rep_visits%rowtype;
  v_dur integer;
begin
  select * into v_visit from public.field_rep_visits where id = p_visit_id;
  if not found then
    raise exception 'Visit not found.' using errcode = 'P0002';
  end if;
  if v_actor is null or not (
    public.has_tenant_permission(v_visit.tenant_id, 'field_ops.checkin')
    or public.has_tenant_permission(v_visit.tenant_id, 'field_ops.manage')
  ) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;

  v_dur := case
    when v_visit.check_in_at is not null
      then greatest(1, round(extract(epoch from (now() - v_visit.check_in_at)) / 60.0)::integer)
    else 0
  end;

  update public.field_rep_visits
  set
    status = 'completed',
    check_out_at = now(),
    check_out_lat = round(p_latitude, 7),
    check_out_lng = round(p_longitude, 7),
    duration_minutes = v_dur,
    outcome = case when p_outcome in ('order_placed','payment_collected','follow_up_needed','customer_absent','rejected') then p_outcome else 'follow_up_needed' end,
    collected_amount = greatest(0, round(coalesce(p_collected_amount, 0), 4)),
    linked_sales_invoice_id = p_linked_sales_invoice_id,
    outcome_notes = nullif(trim(coalesce(p_outcome_notes, '')), ''),
    updated_at = now()
  where id = p_visit_id
  returning * into v_visit;

  update public.field_rep_profiles
  set
    current_shift_status = 'active_shift',
    last_latitude = coalesce(round(p_latitude, 7), last_latitude),
    last_longitude = coalesce(round(p_longitude, 7), last_longitude),
    last_ping_at = now(),
    updated_at = now()
  where id = v_visit.rep_id;

  if p_latitude is not null and p_longitude is not null then
    insert into public.field_rep_location_pings (
      tenant_id, branch_id, rep_id, visit_id, event_type, latitude, longitude,
      gps_source, notes
    )
    values (
      v_visit.tenant_id, v_visit.branch_id, v_visit.rep_id, v_visit.id, 'visit_check_out',
      round(p_latitude, 7), round(p_longitude, 7), v_visit.gps_source, p_outcome
    );
  end if;

  return v_visit;
end;
$$;

-- 10. Strict Least-Privilege Execute Grants
revoke all on function public.calculate_haversine_meters(numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.calculate_haversine_meters(numeric, numeric, numeric, numeric) to authenticated, service_role;

revoke all on function public.provision_wave9_tenant_defaults(uuid) from public, anon;
grant execute on function public.provision_wave9_tenant_defaults(uuid) to authenticated, service_role;

revoke all on function public.get_bi_analytics_dataset(uuid, date, date, uuid) from public, anon;
grant execute on function public.get_bi_analytics_dataset(uuid, date, date, uuid) to authenticated, service_role;

revoke all on function public.upsert_bi_dashboard(uuid, uuid, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.upsert_bi_dashboard(uuid, uuid, text, text, text, text, boolean, boolean) to authenticated, service_role;

revoke all on function public.save_bi_dashboard_widget(uuid, uuid, uuid, text, text, integer, integer) from public, anon;
grant execute on function public.save_bi_dashboard_widget(uuid, uuid, uuid, text, text, integer, integer) to authenticated, service_role;

revoke all on function public.remove_bi_dashboard_widget(uuid) from public, anon;
grant execute on function public.remove_bi_dashboard_widget(uuid) to authenticated, service_role;

revoke all on function public.update_tenant_alert_rule(uuid, text, boolean, text, numeric, integer, integer, text[]) from public, anon;
grant execute on function public.update_tenant_alert_rule(uuid, text, boolean, text, numeric, integer, integer, text[]) to authenticated, service_role;

revoke all on function public.save_user_notification_preferences(uuid, text, text[], boolean, time, time, boolean, boolean) from public, anon;
grant execute on function public.save_user_notification_preferences(uuid, text, text[], boolean, time, time, boolean, boolean) to authenticated, service_role;

revoke all on function public.upsert_smart_reminder(uuid, uuid, uuid, uuid, text, text, text, text, timestamptz, text, text) from public, anon;
grant execute on function public.upsert_smart_reminder(uuid, uuid, uuid, uuid, text, text, text, text, timestamptz, text, text) to authenticated, service_role;

revoke all on function public.act_on_smart_reminder(uuid, text, integer) from public, anon;
grant execute on function public.act_on_smart_reminder(uuid, text, integer) to authenticated, service_role;

revoke all on function public.snooze_or_dismiss_notification(uuid, text, integer) from public, anon;
grant execute on function public.snooze_or_dismiss_notification(uuid, text, integer) to authenticated, service_role;

revoke all on function public.evaluate_tenant_smart_alerts(uuid) from public, anon;
grant execute on function public.evaluate_tenant_smart_alerts(uuid) to authenticated, service_role;

revoke all on function public.save_field_tracking_settings(uuid, boolean, boolean, integer, boolean, integer, integer, integer, time, time, boolean, boolean, integer) from public, anon;
grant execute on function public.save_field_tracking_settings(uuid, boolean, boolean, integer, boolean, integer, integer, integer, time, time, boolean, boolean, integer) to authenticated, service_role;

revoke all on function public.upsert_field_rep_profile(uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, integer, boolean) from public, anon;
grant execute on function public.upsert_field_rep_profile(uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, text, integer, boolean) to authenticated, service_role;

revoke all on function public.set_customer_geo_location(uuid, uuid, numeric, numeric, integer) from public, anon;
grant execute on function public.set_customer_geo_location(uuid, uuid, numeric, numeric, integer) to authenticated, service_role;

revoke all on function public.record_field_rep_gps_ping(uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, integer, text, text) from public, anon;
grant execute on function public.record_field_rep_gps_ping(uuid, uuid, text, numeric, numeric, numeric, numeric, numeric, integer, text, text) to authenticated, service_role;

revoke all on function public.create_field_rep_visit(uuid, uuid, uuid, date, text, text) from public, anon;
grant execute on function public.create_field_rep_visit(uuid, uuid, uuid, date, text, text) to authenticated, service_role;

revoke all on function public.check_in_field_visit(uuid, uuid, uuid, uuid, text, numeric, numeric, numeric, text, text) from public, anon;
grant execute on function public.check_in_field_visit(uuid, uuid, uuid, uuid, text, numeric, numeric, numeric, text, text) to authenticated, service_role;

revoke all on function public.check_out_field_visit(uuid, numeric, numeric, text, numeric, uuid, text) from public, anon;
grant execute on function public.check_out_field_visit(uuid, numeric, numeric, text, numeric, uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
