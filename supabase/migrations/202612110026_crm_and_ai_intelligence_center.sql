-- =============================================================================
-- MK ERP — Milestone 2: CRM Module & Tenant-Aware AI Intelligence Center
-- =============================================================================

-- 1. Granular Permissions for CRM & AI Center
insert into public.permissions (key, module, description, description_ar)
values
  ('crm.read', 'crm', 'View CRM leads, opportunities, and activities', 'عرض العملاء المحتملين والفرص البيعية والأنشطة'),
  ('crm.manage', 'crm', 'Create and update CRM leads, opportunities, and pipelines', 'إدارة العملاء المحتملين والفرص ومراحل البيع'),
  ('crm.convert', 'crm', 'Convert qualified CRM leads into customers and opportunities', 'تحويل العملاء المحتملين إلى عملاء وفرص بيعية'),
  ('ai.access', 'ai', 'Use AI Executive Assistant and view AI insights', 'استخدام المساعد الذكي وعرض مؤشرات الذكاء الاصطناعي'),
  ('ai.financial_analyst', 'ai', 'Run AI financial, risk, and branch profitability analytics', 'تشغيل تحليلات المخاطر والربحية المالية بالذكاء الاصطناعي'),
  ('ai.documents.review', 'ai', 'Stage, review, and approve AI document extractions', 'مراجعة واعتماد مستخلصات الفواتير والمستندات بالذكاء الاصطناعي')
on conflict (key) do update
  set module = excluded.module,
      description = excluded.description,
      description_ar = excluded.description_ar;

-- 2. CRM Tables
create table if not exists public.crm_pipelines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name_ar text not null,
  name_en text not null,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create index if not exists idx_crm_pipelines_tenant
  on public.crm_pipelines (tenant_id, is_active);

drop trigger if exists set_crm_pipelines_updated_at on public.crm_pipelines;
create trigger set_crm_pipelines_updated_at
  before update on public.crm_pipelines
  for each row execute function public.set_updated_at();

create table if not exists public.crm_stages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  pipeline_id uuid not null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  sort_order integer not null default 1,
  win_probability smallint not null default 10 check (win_probability between 0 and 100),
  is_won boolean not null default false,
  is_lost boolean not null default false,
  color_token text not null default 'slate',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (pipeline_id, code),
  check (not (is_won and is_lost)),
  foreign key (tenant_id, pipeline_id) references public.crm_pipelines(tenant_id, id) on delete cascade
);

create index if not exists idx_crm_stages_pipeline
  on public.crm_stages (tenant_id, pipeline_id, sort_order);

drop trigger if exists set_crm_stages_updated_at on public.crm_stages;
create trigger set_crm_stages_updated_at
  before update on public.crm_stages
  for each row execute function public.set_updated_at();

create table if not exists public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  lead_code text not null,
  full_name text not null,
  company_name text,
  email text,
  phone text,
  source text not null default 'direct' check (
    source in ('direct', 'website', 'referral', 'social', 'campaign', 'whatsapp', 'exhibition', 'other')
  ),
  score smallint not null default 50 check (score between 0 and 100),
  status text not null default 'new' check (
    status in ('new', 'contacted', 'qualified', 'converted', 'disqualified')
  ),
  expected_value numeric(18, 4) not null default 0 check (expected_value >= 0),
  assigned_to uuid references auth.users(id),
  notes text,
  tags text[] not null default '{}',
  converted_customer_id uuid references public.customers(id) on delete set null,
  converted_opportunity_id uuid,
  converted_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, lead_code)
);

create index if not exists idx_crm_leads_tenant_status
  on public.crm_leads (tenant_id, status, created_at desc);

create index if not exists idx_crm_leads_contact
  on public.crm_leads (tenant_id, phone, email);

drop trigger if exists set_crm_leads_updated_at on public.crm_leads;
create trigger set_crm_leads_updated_at
  before update on public.crm_leads
  for each row execute function public.set_updated_at();

create table if not exists public.crm_opportunities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  pipeline_id uuid not null,
  stage_id uuid not null,
  customer_id uuid references public.customers(id) on delete set null,
  lead_id uuid,
  title text not null,
  expected_revenue numeric(18, 4) not null default 0 check (expected_revenue >= 0),
  probability smallint not null default 20 check (probability between 0 and 100),
  expected_close_date date,
  owner_user_id uuid references auth.users(id),
  status text not null default 'open' check (status in ('open', 'won', 'lost')),
  lost_reason text,
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, pipeline_id) references public.crm_pipelines(tenant_id, id) on delete restrict,
  foreign key (tenant_id, stage_id) references public.crm_stages(tenant_id, id) on delete restrict,
  foreign key (tenant_id, lead_id) references public.crm_leads(tenant_id, id) on delete set null
);

create index if not exists idx_crm_opportunities_tenant_stage
  on public.crm_opportunities (tenant_id, stage_id, status);

drop trigger if exists set_crm_opportunities_updated_at on public.crm_opportunities;
create trigger set_crm_opportunities_updated_at
  before update on public.crm_opportunities
  for each row execute function public.set_updated_at();

create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  activity_type text not null default 'call' check (
    activity_type in ('call', 'meeting', 'task', 'email', 'follow_up', 'note')
  ),
  subject text not null,
  description text,
  due_date timestamptz,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  lead_id uuid,
  opportunity_id uuid,
  customer_id uuid references public.customers(id) on delete set null,
  assigned_to uuid references auth.users(id),
  completed_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, lead_id) references public.crm_leads(tenant_id, id) on delete cascade,
  foreign key (tenant_id, opportunity_id) references public.crm_opportunities(tenant_id, id) on delete cascade
);

create index if not exists idx_crm_activities_tenant_due
  on public.crm_activities (tenant_id, status, due_date);

drop trigger if exists set_crm_activities_updated_at on public.crm_activities;
create trigger set_crm_activities_updated_at
  before update on public.crm_activities
  for each row execute function public.set_updated_at();

-- Cross-tenant branch/customer validation trigger for CRM tables
create or replace function public.guard_crm_tenant_references()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.branch_id is not null then
    if not exists (
      select 1 from public.branches b
      where b.id = new.branch_id and b.tenant_id = new.tenant_id
    ) then
      raise exception 'Branch does not belong to this tenant.' using errcode = 'P0001';
    end if;
  end if;

  if tg_table_name in ('crm_opportunities', 'crm_activities') and new.customer_id is not null then
    if not exists (
      select 1 from public.customers c
      where c.id = new.customer_id and c.tenant_id = new.tenant_id
    ) then
      raise exception 'Customer does not belong to this tenant.' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_crm_leads_refs on public.crm_leads;
create trigger trg_guard_crm_leads_refs
  before insert or update on public.crm_leads
  for each row execute function public.guard_crm_tenant_references();

drop trigger if exists trg_guard_crm_opportunities_refs on public.crm_opportunities;
create trigger trg_guard_crm_opportunities_refs
  before insert or update on public.crm_opportunities
  for each row execute function public.guard_crm_tenant_references();

drop trigger if exists trg_guard_crm_activities_refs on public.crm_activities;
create trigger trg_guard_crm_activities_refs
  before insert or update on public.crm_activities
  for each row execute function public.guard_crm_tenant_references();

-- RLS on CRM Tables
alter table public.crm_pipelines enable row level security;
alter table public.crm_pipelines force row level security;
drop policy if exists "crm_pipelines_select" on public.crm_pipelines;
create policy "crm_pipelines_select" on public.crm_pipelines
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'crm.read'));
drop policy if exists "crm_pipelines_write" on public.crm_pipelines;
create policy "crm_pipelines_write" on public.crm_pipelines
  for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'crm.manage'))
  with check (public.has_tenant_permission(tenant_id, 'crm.manage'));

alter table public.crm_stages enable row level security;
alter table public.crm_stages force row level security;
drop policy if exists "crm_stages_select" on public.crm_stages;
create policy "crm_stages_select" on public.crm_stages
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'crm.read'));
drop policy if exists "crm_stages_write" on public.crm_stages;
create policy "crm_stages_write" on public.crm_stages
  for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'crm.manage'))
  with check (public.has_tenant_permission(tenant_id, 'crm.manage'));

alter table public.crm_leads enable row level security;
alter table public.crm_leads force row level security;
drop policy if exists "crm_leads_select" on public.crm_leads;
create policy "crm_leads_select" on public.crm_leads
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'crm.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );
drop policy if exists "crm_leads_write" on public.crm_leads;
create policy "crm_leads_write" on public.crm_leads
  for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'crm.manage')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  )
  with check (
    public.has_tenant_permission(tenant_id, 'crm.manage')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

alter table public.crm_opportunities enable row level security;
alter table public.crm_opportunities force row level security;
drop policy if exists "crm_opportunities_select" on public.crm_opportunities;
create policy "crm_opportunities_select" on public.crm_opportunities
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'crm.read')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );
drop policy if exists "crm_opportunities_write" on public.crm_opportunities;
create policy "crm_opportunities_write" on public.crm_opportunities
  for all to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'crm.manage')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  )
  with check (
    public.has_tenant_permission(tenant_id, 'crm.manage')
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

alter table public.crm_activities enable row level security;
alter table public.crm_activities force row level security;
drop policy if exists "crm_activities_select" on public.crm_activities;
create policy "crm_activities_select" on public.crm_activities
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'crm.read')
  );
drop policy if exists "crm_activities_write" on public.crm_activities;
create policy "crm_activities_write" on public.crm_activities
  for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'crm.manage'))
  with check (public.has_tenant_permission(tenant_id, 'crm.manage'));

-- 3. AI Intelligence Center & Governance Tables
create table if not exists public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  intent text not null,
  prompt_text text not null,
  tools_executed text[] not null default '{}',
  response_markdown text not null,
  data_snapshot jsonb not null default '{}'::jsonb,
  provider_used text not null default 'mk_sql_analyst',
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_interactions_tenant_created
  on public.ai_interactions (tenant_id, created_at desc);

alter table public.ai_interactions enable row level security;
alter table public.ai_interactions force row level security;

-- Immutable Audit Policy: SELECT + INSERT only (never UPDATE or DELETE)
drop policy if exists "ai_interactions_select" on public.ai_interactions;
create policy "ai_interactions_select" on public.ai_interactions
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'ai.access'));

drop policy if exists "ai_interactions_insert" on public.ai_interactions;
create policy "ai_interactions_insert" on public.ai_interactions
  for insert to authenticated
  with check (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'ai.access')
    and user_id = auth.uid()
  );

create table if not exists public.ai_document_extractions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  document_type text not null default 'purchase_invoice' check (
    document_type in ('sales_invoice', 'purchase_invoice', 'expense_receipt', 'bank_statement', 'other')
  ),
  source_filename text not null,
  raw_text text not null,
  extracted_data jsonb not null default '{}'::jsonb,
  suggested_journal jsonb not null default '{}'::jsonb,
  confidence_score numeric(5, 2) not null default 0 check (confidence_score between 0 and 100),
  status text not null default 'pending_review' check (
    status in ('pending_review', 'approved', 'rejected')
  ),
  review_notes text,
  created_by uuid not null references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_document_extractions_tenant_status
  on public.ai_document_extractions (tenant_id, status, created_at desc);

drop trigger if exists set_ai_document_extractions_updated_at on public.ai_document_extractions;
create trigger set_ai_document_extractions_updated_at
  before update on public.ai_document_extractions
  for each row execute function public.set_updated_at();

alter table public.ai_document_extractions enable row level security;
alter table public.ai_document_extractions force row level security;

drop policy if exists "ai_document_extractions_select" on public.ai_document_extractions;
create policy "ai_document_extractions_select" on public.ai_document_extractions
  for select to authenticated
  using (public.is_tenant_member(tenant_id) and public.has_tenant_permission(tenant_id, 'ai.access'));

drop policy if exists "ai_document_extractions_insert" on public.ai_document_extractions;
create policy "ai_document_extractions_insert" on public.ai_document_extractions
  for insert to authenticated
  with check (
    public.is_tenant_member(tenant_id)
    and public.has_tenant_permission(tenant_id, 'ai.access')
    and created_by = auth.uid()
  );

drop policy if exists "ai_document_extractions_update" on public.ai_document_extractions;
create policy "ai_document_extractions_update" on public.ai_document_extractions
  for update to authenticated
  using (public.has_tenant_permission(tenant_id, 'ai.documents.review'))
  with check (public.has_tenant_permission(tenant_id, 'ai.documents.review'));

-- 4. CRM Provisioning & Operational RPCs
create or replace function public.provision_crm_defaults(p_tenant_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pipeline_id uuid;
begin
  select id into v_pipeline_id
  from public.crm_pipelines
  where tenant_id = p_tenant_id and is_default = true
  limit 1;

  if v_pipeline_id is null then
    insert into public.crm_pipelines (tenant_id, name_ar, name_en, is_default, is_active)
    values (p_tenant_id, 'مسار المبيعات القياسي', 'Standard Sales Pipeline', true, true)
    returning id into v_pipeline_id;
  end if;

  insert into public.crm_stages (tenant_id, pipeline_id, code, name_ar, name_en, sort_order, win_probability, is_won, is_lost, color_token)
  values
    (p_tenant_id, v_pipeline_id, 'new', 'فرصة جديدة', 'New Lead', 1, 10, false, false, 'slate'),
    (p_tenant_id, v_pipeline_id, 'contacted', 'تواصل أولي', 'Contacted', 2, 25, false, false, 'sky'),
    (p_tenant_id, v_pipeline_id, 'qualified', 'تأهيل والاحتياج', 'Qualified', 3, 45, false, false, 'indigo'),
    (p_tenant_id, v_pipeline_id, 'proposal', 'عرض سعر', 'Proposal Sent', 4, 65, false, false, 'amber'),
    (p_tenant_id, v_pipeline_id, 'negotiation', 'تفاوض وإغلاق', 'Negotiation', 5, 80, false, false, 'brand'),
    (p_tenant_id, v_pipeline_id, 'won', 'صفقة رابحة', 'Closed Won', 6, 100, true, false, 'emerald'),
    (p_tenant_id, v_pipeline_id, 'lost', 'صفقة مفقودة', 'Closed Lost', 7, 0, false, true, 'rose')
  on conflict (pipeline_id, code) do nothing;

  return v_pipeline_id;
end;
$$;

create or replace function public.convert_crm_lead(
  p_lead_id uuid,
  p_create_customer boolean default true,
  p_create_opportunity boolean default true,
  p_expected_revenue numeric default null
)
returns table (
  lead_id uuid,
  customer_id uuid,
  opportunity_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_lead public.crm_leads%rowtype;
  v_currency text := 'EGP';
  v_customer_id uuid;
  v_opportunity_id uuid;
  v_pipeline_id uuid;
  v_stage_id uuid;
  v_stage_prob smallint := 45;
  v_cust_code text;
  v_rev numeric(18, 4);
begin
  select * into v_lead
  from public.crm_leads
  where id = p_lead_id
  for update;

  if not found then
    raise exception 'CRM lead not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_lead.tenant_id, 'crm.convert') then
    raise exception 'Permission denied: crm.convert required.' using errcode = '42501';
  end if;

  if v_lead.status = 'converted' then
    raise exception 'Lead is already converted.' using errcode = '22023';
  end if;

  select t.currency_code into v_currency
  from public.tenants t where t.id = v_lead.tenant_id;

  v_customer_id := v_lead.converted_customer_id;

  if coalesce(p_create_customer, true) and v_customer_id is null then
    v_cust_code := 'CUS-CRM-' || upper(right(replace(v_lead.id::text, '-', ''), 6));

    insert into public.customers (
      tenant_id, branch_id, code, name_ar, name_en,
      contact_name, phone, email, credit_limit, payment_terms_days,
      currency_code, is_active, notes
    )
    values (
      v_lead.tenant_id,
      v_lead.branch_id,
      v_cust_code,
      coalesce(nullif(trim(v_lead.company_name), ''), v_lead.full_name),
      coalesce(nullif(trim(v_lead.company_name), ''), v_lead.full_name),
      v_lead.full_name,
      v_lead.phone,
      v_lead.email,
      0,
      30,
      coalesce(v_currency, 'EGP'),
      true,
      coalesce(v_lead.notes, 'تم التحويل من سجل CRM: ' || v_lead.lead_code)
    )
    on conflict (tenant_id, code) do update
      set updated_at = now()
    returning id into v_customer_id;
  end if;

  v_opportunity_id := v_lead.converted_opportunity_id;
  v_rev := greatest(0, coalesce(p_expected_revenue, v_lead.expected_value, 0));

  if coalesce(p_create_opportunity, true) and v_opportunity_id is null then
    v_pipeline_id := public.provision_crm_defaults(v_lead.tenant_id);

    select id, win_probability
      into v_stage_id, v_stage_prob
    from public.crm_stages
    where tenant_id = v_lead.tenant_id
      and pipeline_id = v_pipeline_id
      and is_won = false
      and is_lost = false
    order by sort_order asc
    offset 2
    limit 1;

    if v_stage_id is null then
      select id, win_probability into v_stage_id, v_stage_prob
      from public.crm_stages
      where tenant_id = v_lead.tenant_id and pipeline_id = v_pipeline_id
      order by sort_order asc
      limit 1;
    end if;

    insert into public.crm_opportunities (
      tenant_id, branch_id, pipeline_id, stage_id, customer_id, lead_id,
      title, expected_revenue, probability, owner_user_id, status, notes, created_by
    )
    values (
      v_lead.tenant_id,
      v_lead.branch_id,
      v_pipeline_id,
      v_stage_id,
      v_customer_id,
      v_lead.id,
      coalesce(nullif(trim(v_lead.company_name), ''), v_lead.full_name) || ' — فرصة بيعية',
      v_rev,
      coalesce(v_stage_prob, 45),
      coalesce(v_lead.assigned_to, v_actor),
      'open',
      v_lead.notes,
      v_actor
    )
    returning id into v_opportunity_id;
  end if;

  update public.crm_leads
  set status = 'converted',
      converted_customer_id = v_customer_id,
      converted_opportunity_id = v_opportunity_id,
      converted_at = now(),
      updated_at = now()
  where id = v_lead.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_lead.tenant_id,
    v_lead.branch_id,
    v_actor,
    'tenant',
    'crm.lead_converted',
    'crm_lead',
    v_lead.id,
    jsonb_build_object(
      'lead_code', v_lead.lead_code,
      'customer_id', v_customer_id,
      'opportunity_id', v_opportunity_id,
      'expected_revenue', v_rev
    )
  );

  insert into public.notifications (
    tenant_id, recipient_user_id, branch_id, category, severity,
    title_ar, title_en, body_ar, body_en, action_href
  )
  values (
    v_lead.tenant_id,
    v_actor,
    v_lead.branch_id,
    'crm',
    'success',
    'تم تحويل عميل محتمل بنجاح',
    'CRM Lead Converted',
    format('تم تحويل %s (%s) إلى عميل وفرصة بيعية بقيمة متوقعة %s', v_lead.full_name, v_lead.lead_code, v_rev),
    format('Lead %s (%s) converted with expected revenue %s', v_lead.full_name, v_lead.lead_code, v_rev),
    '/crm'
  );

  return query select v_lead.id, v_customer_id, v_opportunity_id;
end;
$$;

create or replace function public.get_crm_pipeline_summary(
  p_tenant_id uuid,
  p_branch_id uuid default null
)
returns table (
  total_leads integer,
  qualified_leads integer,
  converted_leads integer,
  open_opportunities_count integer,
  total_pipeline_value numeric,
  weighted_forecast_value numeric,
  won_value numeric,
  won_count integer,
  lost_count integer,
  conversion_rate numeric,
  overdue_activities_count integer,
  stage_breakdown jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_leads integer := 0;
  v_qualified integer := 0;
  v_converted integer := 0;
  v_open_opps integer := 0;
  v_pipeline_val numeric(18, 4) := 0;
  v_weighted_val numeric(18, 4) := 0;
  v_won_val numeric(18, 4) := 0;
  v_won_cnt integer := 0;
  v_lost_cnt integer := 0;
  v_conv_rate numeric(6, 2) := 0;
  v_overdue integer := 0;
  v_stages jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not (
    public.is_tenant_member(p_tenant_id)
    and public.has_tenant_permission(p_tenant_id, 'crm.read')
  ) then
    raise exception 'Permission denied: crm.read required.' using errcode = '42501';
  end if;

  select
    count(*)::integer,
    count(*) filter (where l.status = 'qualified')::integer,
    count(*) filter (where l.status = 'converted')::integer
  into v_total_leads, v_qualified, v_converted
  from public.crm_leads l
  where l.tenant_id = p_tenant_id
    and (p_branch_id is null or l.branch_id = p_branch_id);

  select
    count(*) filter (where o.status = 'open')::integer,
    coalesce(sum(o.expected_revenue) filter (where o.status = 'open'), 0)::numeric(18, 4),
    coalesce(sum((o.expected_revenue * o.probability) / 100.0) filter (where o.status = 'open'), 0)::numeric(18, 4),
    coalesce(sum(o.expected_revenue) filter (where o.status = 'won'), 0)::numeric(18, 4),
    count(*) filter (where o.status = 'won')::integer,
    count(*) filter (where o.status = 'lost')::integer
  into v_open_opps, v_pipeline_val, v_weighted_val, v_won_val, v_won_cnt, v_lost_cnt
  from public.crm_opportunities o
  where o.tenant_id = p_tenant_id
    and (p_branch_id is null or o.branch_id = p_branch_id);

  if v_total_leads > 0 then
    v_conv_rate := round((v_converted::numeric / v_total_leads::numeric) * 100.0, 2);
  end if;

  select count(*)::integer into v_overdue
  from public.crm_activities a
  where a.tenant_id = p_tenant_id
    and (p_branch_id is null or a.branch_id = p_branch_id)
    and a.status = 'open'
    and a.due_date is not null
    and a.due_date < now();

  select coalesce(jsonb_agg(jsonb_build_object(
    'stage_id', s.id,
    'code', s.code,
    'name_ar', s.name_ar,
    'name_en', s.name_en,
    'sort_order', s.sort_order,
    'win_probability', s.win_probability,
    'opportunities_count', coalesce(agg.cnt, 0),
    'total_value', coalesce(agg.val, 0)
  ) order by s.sort_order asc), '[]'::jsonb)
  into v_stages
  from public.crm_stages s
  left join (
    select o.stage_id, count(*)::integer as cnt, coalesce(sum(o.expected_revenue), 0)::numeric(18, 4) as val
    from public.crm_opportunities o
    where o.tenant_id = p_tenant_id
      and (p_branch_id is null or o.branch_id = p_branch_id)
    group by o.stage_id
  ) agg on agg.stage_id = s.id
  where s.tenant_id = p_tenant_id;

  return query select
    v_total_leads, v_qualified, v_converted, v_open_opps,
    v_pipeline_val, v_weighted_val, v_won_val, v_won_cnt,
    v_lost_cnt, v_conv_rate, v_overdue, v_stages;
end;
$$;

-- 5. Update provision_tenant_defaults (preserving ALL existing 70+ permissions & adding CRM/AI + entitlements)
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
    'accounting.access', 'treasury.access', 'reports.access',
    'accounting.coa.read', 'accounting.coa.manage', 'accounting.coa.import', 'accounting.coa.export', 'accounting.coa.template.manage',
    'accounting.cost_centers.read', 'accounting.cost_centers.manage',
    'accounting.fiscal.read', 'accounting.fiscal.manage', 'accounting.fiscal.reopen',
    'accounting.journals.read', 'accounting.journals.create',
    'accounting.journals.approve', 'accounting.journals.post', 'accounting.journals.reverse',
    'accounting.reports.read',
    'treasury.read', 'treasury.accounts.manage',
    'treasury.vouchers.read', 'treasury.vouchers.create',
    'treasury.vouchers.approve', 'treasury.vouchers.post', 'treasury.vouchers.reverse',
    'treasury.reconcile',
    'customers.read', 'customers.manage', 'suppliers.read', 'suppliers.manage', 'parties.opening_balance',
    'inventory.read', 'inventory.items.manage', 'inventory.warehouses.manage', 'inventory.movements.post',
    'taxes.manage',
    'sales.read', 'sales.create', 'sales.post', 'sales.reverse',
    'purchases.read', 'purchases.create', 'purchases.post', 'purchases.reverse',
    'pos.access', 'pos.terminals.manage', 'pos.shifts.manage', 'pos.checkout', 'pos.discount.override', 'pos.void',
    'expenses.read', 'expenses.create', 'expenses.approve', 'expenses.post', 'expenses.reverse',
    'hr.read', 'hr.manage',
    'crm.read', 'crm.manage', 'crm.convert',
    'ai.access', 'ai.financial_analyst', 'ai.documents.review'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_branch_acc_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'accounting.access', 'treasury.access',
    'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read', 'accounting.fiscal.read',
    'accounting.journals.read', 'accounting.journals.create', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read', 'treasury.vouchers.create', 'treasury.reconcile',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'expenses.create', 'pos.access', 'pos.shifts.manage', 'hr.read',
    'crm.read', 'ai.access'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_sales_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'sales.access', 'inventory.access',
    'customers.read', 'customers.manage',
    'inventory.read', 'sales.read', 'sales.create',
    'pos.access', 'pos.shifts.manage', 'pos.checkout',
    'crm.read', 'crm.manage', 'crm.convert', 'ai.access'
  )
  on conflict (role_id, permission_key) do nothing;

  insert into public.role_permissions (tenant_id, role_id, permission_key)
  select p_tenant_id, v_auditor_role_id, p.key from public.permissions p
  where p.key in (
    'tenant.read', 'branches.read', 'members.read', 'roles.read', 'audit_logs.read',
    'reports.access', 'accounting.coa.read', 'accounting.coa.export', 'accounting.cost_centers.read',
    'accounting.fiscal.read', 'accounting.journals.read', 'accounting.reports.read',
    'treasury.read', 'treasury.vouchers.read',
    'customers.read', 'suppliers.read',
    'inventory.read', 'sales.read', 'purchases.read',
    'expenses.read', 'hr.read', 'pos.access',
    'crm.read', 'ai.access', 'ai.financial_analyst'
  )
  on conflict (role_id, permission_key) do nothing;

  perform public.provision_tenant_module_entitlements(p_tenant_id);
  perform public.provision_crm_defaults(p_tenant_id);
end;
$$;

-- Backfill existing tenants with new permissions & default CRM pipeline
do $$
declare
  v_t record;
begin
  for v_t in select id from public.tenants loop
    perform public.provision_tenant_defaults(v_t.id);
  end loop;
end;
$$;

-- 6. Enhance global_search_records to include CRM Leads & Opportunities
create or replace function public.global_search_records(
  p_tenant_id uuid,
  p_query text,
  p_limit integer default 12
)
returns table (
  entity_type text,
  entity_id uuid,
  code text,
  title text,
  subtitle text,
  href text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q text := trim(coalesce(p_query, ''));
  v_pattern text;
  v_lim integer := greatest(1, least(coalesce(p_limit, 12), 30));
  v_can_crm boolean := public.has_tenant_permission(p_tenant_id, 'crm.read');
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Access denied.' using errcode = '42501';
  end if;

  if char_length(v_q) < 2 then
    return;
  end if;

  v_pattern := '%' || replace(replace(v_q, '%', '\%'), '_', '\_') || '%';

  return query
  select * from (
    (
      select
        'account'::text as entity_type,
        a.id as entity_id,
        a.account_code as code,
        a.account_name_ar as title,
        coalesce(a.account_name_en, a.account_type_code) as subtitle,
        ('/accounting/general-ledger?accountId=' || a.id::text) as href
      from public.accounts a
      where a.tenant_id = p_tenant_id
        and (a.account_code ilike v_pattern or a.account_name_ar ilike v_pattern or a.account_name_en ilike v_pattern)
      order by a.account_code asc
      limit 4
    )
    union all
    (
      select
        'customer'::text,
        c.id,
        c.code,
        c.name_ar,
        coalesce(c.phone, c.email, c.name_en),
        '/parties/customers/' || c.id::text
      from public.customers c
      where c.tenant_id = p_tenant_id
        and (c.code ilike v_pattern or c.name_ar ilike v_pattern or c.name_en ilike v_pattern or coalesce(c.phone, '') ilike v_pattern)
      order by c.name_ar asc
      limit 4
    )
    union all
    (
      select
        'supplier'::text,
        s.id,
        s.code,
        s.name_ar,
        coalesce(s.phone, s.email, s.name_en),
        '/parties/suppliers/' || s.id::text
      from public.suppliers s
      where s.tenant_id = p_tenant_id
        and (s.code ilike v_pattern or s.name_ar ilike v_pattern or s.name_en ilike v_pattern or coalesce(s.phone, '') ilike v_pattern)
      order by s.name_ar asc
      limit 3
    )
    union all
    (
      select
        'item'::text,
        i.id,
        i.sku,
        i.name_ar,
        coalesce(i.barcode, i.name_en),
        '/inventory/items'::text
      from public.items i
      where i.tenant_id = p_tenant_id
        and (i.sku ilike v_pattern or coalesce(i.barcode, '') ilike v_pattern or i.name_ar ilike v_pattern or i.name_en ilike v_pattern)
      order by i.name_ar asc
      limit 3
    )
    union all
    (
      select
        'sales_invoice'::text,
        si.id,
        coalesce(si.invoice_number, left(si.id::text, 8)),
        coalesce(si.invoice_number, 'مسودة فاتورة مبيعات') || ' (' || si.status || ')',
        'تاريخ ' || si.invoice_date::text || ' • ' || si.grand_total::text,
        '/sales/' || si.id::text
      from public.sales_invoices si
      where si.tenant_id = p_tenant_id
        and (coalesce(si.invoice_number, '') ilike v_pattern or coalesce(si.reference_number, '') ilike v_pattern)
      order by si.invoice_date desc
      limit 3
    )
    union all
    (
      select
        'purchase_invoice'::text,
        pi.id,
        coalesce(pi.invoice_number, left(pi.id::text, 8)),
        coalesce(pi.invoice_number, 'مسودة فاتورة مشتريات') || ' (' || pi.status || ')',
        'تاريخ ' || pi.invoice_date::text || ' • ' || pi.grand_total::text,
        '/purchases/' || pi.id::text
      from public.purchase_invoices pi
      where pi.tenant_id = p_tenant_id
        and (coalesce(pi.invoice_number, '') ilike v_pattern or coalesce(pi.supplier_invoice_number, '') ilike v_pattern)
      order by pi.invoice_date desc
      limit 3
    )
    union all
    (
      select
        'crm_lead'::text,
        l.id,
        l.lead_code,
        l.full_name,
        coalesce(l.company_name, l.phone, l.email, l.status),
        '/crm'::text
      from public.crm_leads l
      where v_can_crm
        and l.tenant_id = p_tenant_id
        and (l.lead_code ilike v_pattern or l.full_name ilike v_pattern or coalesce(l.company_name, '') ilike v_pattern or coalesce(l.phone, '') ilike v_pattern)
      order by l.created_at desc
      limit 3
    )
    union all
    (
      select
        'crm_opportunity'::text,
        o.id,
        o.status,
        o.title,
        'قيمة متوقعة ' || o.expected_revenue::text,
        '/crm'::text
      from public.crm_opportunities o
      where v_can_crm
        and o.tenant_id = p_tenant_id
        and o.title ilike v_pattern
      order by o.created_at desc
      limit 3
    )
  ) combined
  limit v_lim;
end;
$$;

-- 7. Security Hardening on New Functions
revoke all on function public.guard_crm_tenant_references() from public, anon, authenticated;

revoke all on function public.provision_crm_defaults(uuid) from public, anon;
grant execute on function public.provision_crm_defaults(uuid) to authenticated;

revoke all on function public.convert_crm_lead(uuid, boolean, boolean, numeric) from public, anon;
grant execute on function public.convert_crm_lead(uuid, boolean, boolean, numeric) to authenticated;

revoke all on function public.get_crm_pipeline_summary(uuid, uuid) from public, anon;
grant execute on function public.get_crm_pipeline_summary(uuid, uuid) to authenticated;

revoke all on function public.global_search_records(uuid, text, integer) from public, anon;
grant execute on function public.global_search_records(uuid, text, integer) to authenticated;
