-- =============================================================================
-- MK ERP — Migration 0031: Phase 3 Egyptian Localization, Dated Tax Rules,
-- ETA e-Invoicing Readiness Vault & Submissions, and Auditable VAT Return Report
-- =============================================================================

-- 1. Granular ETA Permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('eta.manage', 'accounting', 'Configure Egyptian Tax & ETA settings', 'إدارة إعدادات الضرائب والفاتورة الإلكترونية ETA'),
  ('eta.submit', 'accounting', 'Validate and submit e-invoices to ETA', 'فحص وتجهيز وإرسال الفواتير الإلكترونية إلى ETA')
on conflict (key) do update set
  description = excluded.description,
  description_ar = excluded.description_ar;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join (values ('eta.manage'), ('eta.submit')) as p(key)
where r.code in ('tenant_admin', 'chief_accountant')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, 'eta.submit'
from public.roles r
where r.code = 'branch_accountant'
on conflict (role_id, permission_key) do nothing;

-- 2. Extend tax_rates, items, customers, suppliers, sales_invoices non-destructively
alter table public.tax_rates
  add column if not exists tax_type_code text not null default 'T1',
  add column if not exists tax_subtype_code text not null default 'V009',
  add column if not exists is_exempt boolean not null default false,
  add column if not exists exemption_reason_code text,
  add column if not exists exemption_reason_ar text,
  add column if not exists effective_from date not null default date '2020-01-01',
  add column if not exists effective_to date,
  add column if not exists applies_to text not null default 'both',
  add column if not exists rounding_mode text not null default 'line';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tax_rates'::regclass and conname = 'chk_tax_rates_applies_to'
  ) then
    alter table public.tax_rates
      add constraint chk_tax_rates_applies_to check (applies_to in ('sales', 'purchases', 'both'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tax_rates'::regclass and conname = 'chk_tax_rates_rounding_mode'
  ) then
    alter table public.tax_rates
      add constraint chk_tax_rates_rounding_mode check (rounding_mode in ('line', 'invoice'));
  end if;
end;
$$;

alter table public.items
  add column if not exists eta_item_type text not null default 'EGS',
  add column if not exists eta_item_code text,
  add column if not exists eta_unit_type text not null default 'EA';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.items'::regclass and conname = 'chk_items_eta_item_type'
  ) then
    alter table public.items
      add constraint chk_items_eta_item_type check (eta_item_type in ('GS1', 'EGS'));
  end if;
end;
$$;

alter table public.customers
  add column if not exists eta_party_type text not null default 'B',
  add column if not exists country_code text not null default 'EG',
  add column if not exists governorate text,
  add column if not exists building_number text;

alter table public.suppliers
  add column if not exists eta_party_type text not null default 'B',
  add column if not exists country_code text not null default 'EG',
  add column if not exists governorate text,
  add column if not exists building_number text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.customers'::regclass and conname = 'chk_customers_eta_party_type'
  ) then
    alter table public.customers
      add constraint chk_customers_eta_party_type check (eta_party_type in ('B', 'P', 'F'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.suppliers'::regclass and conname = 'chk_suppliers_eta_party_type'
  ) then
    alter table public.suppliers
      add constraint chk_suppliers_eta_party_type check (eta_party_type in ('B', 'P', 'F'));
  end if;
end;
$$;

do $$
declare
  v_cname text;
begin
  select c.conname into v_cname
  from pg_constraint c
  where c.conrelid = 'public.sales_invoices'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%e_invoice_status%'
  limit 1;

  if v_cname is not null then
    execute format('alter table public.sales_invoices drop constraint %I', v_cname);
  end if;

  alter table public.sales_invoices
    add constraint chk_sales_invoices_e_invoice_status
    check (e_invoice_status in (
      'not_submitted', 'draft', 'ready', 'submitted',
      'accepted', 'rejected', 'retry_pending', 'cancelled'
    ));
end;
$$;

-- 3. ETA Non-Secret Configuration Table
create table if not exists public.eta_configurations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  legal_entity_id uuid references public.legal_entities(id) on delete set null,
  environment text not null check (environment in ('preprod', 'production')),
  is_enabled boolean not null default false,
  tax_registration_number text not null default '',
  commercial_register text,
  activity_code text not null default '',
  branch_code text not null default '0',
  issuer_name_ar text not null default '',
  governorate text not null default '',
  street text not null default '',
  building_number text not null default '',
  client_id_masked text,
  has_client_secret boolean not null default false,
  has_signing_cert boolean not null default false,
  last_connection_status text not null default 'not_configured'
    check (last_connection_status in ('not_configured', 'needs_setup', 'connected', 'failed')),
  last_tested_at timestamptz,
  last_error_message text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_eta_config_tenant_env unique (tenant_id, environment)
);

drop trigger if exists trg_eta_config_set_updated_at on public.eta_configurations;
create trigger trg_eta_config_set_updated_at
  before update on public.eta_configurations
  for each row execute function public.set_updated_at();

alter table public.eta_configurations enable row level security;
alter table public.eta_configurations force row level security;

drop policy if exists eta_configurations_select on public.eta_configurations;
create policy eta_configurations_select on public.eta_configurations
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

drop policy if exists eta_configurations_insert on public.eta_configurations;
create policy eta_configurations_insert on public.eta_configurations
  for insert to authenticated
  with check (
    public.has_tenant_permission(tenant_id, 'eta.manage')
    and public.is_tenant_writable(tenant_id)
  );

drop policy if exists eta_configurations_update on public.eta_configurations;
create policy eta_configurations_update on public.eta_configurations
  for update to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'eta.manage')
    and public.is_tenant_writable(tenant_id)
  )
  with check (
    public.has_tenant_permission(tenant_id, 'eta.manage')
    and public.is_tenant_writable(tenant_id)
  );

-- 4. ETA Credentials Vault (Strictly Server-Only via Service Role — Zero Client Policies)
create table if not exists public.eta_credentials_vault (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  environment text not null check (environment in ('preprod', 'production')),
  client_id_encrypted text,
  client_secret_encrypted text,
  token_pin_encrypted text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint uq_eta_vault_tenant_env unique (tenant_id, environment)
);

alter table public.eta_credentials_vault enable row level security;
alter table public.eta_credentials_vault force row level security;

revoke all on table public.eta_credentials_vault from public, anon, authenticated;

-- 5. ETA E-Invoice Submissions Log & Idempotency Guard
create table if not exists public.eta_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid,
  sales_invoice_id uuid not null,
  document_type text not null default 'I' check (document_type in ('I', 'C', 'D')),
  environment text not null check (environment in ('preprod', 'production')),
  idempotency_key text not null,
  status text not null default 'draft'
    check (status in ('draft', 'ready', 'submitted', 'accepted', 'rejected', 'retry_pending', 'cancelled')),
  attempt_count integer not null default 0,
  eta_submission_uid text,
  eta_document_uuid text,
  eta_long_id text,
  payload_snapshot jsonb not null default '{}'::jsonb,
  validation_errors jsonb not null default '[]'::jsonb,
  response_summary jsonb not null default '{}'::jsonb,
  rejection_reason text,
  reference_submission_id uuid references public.eta_submissions(id) on delete set null,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_eta_sub_tenant_idem unique (tenant_id, idempotency_key),
  constraint fk_eta_sub_sales_invoice foreign key (tenant_id, sales_invoice_id)
    references public.sales_invoices(tenant_id, id) on delete restrict
);

create unique index if not exists uq_eta_sub_one_active_per_invoice
  on public.eta_submissions (tenant_id, sales_invoice_id, environment)
  where status in ('submitted', 'accepted');

create index if not exists idx_eta_submissions_tenant_status
  on public.eta_submissions (tenant_id, environment, status, created_at desc);

drop trigger if exists trg_eta_submissions_set_updated_at on public.eta_submissions;
create trigger trg_eta_submissions_set_updated_at
  before update on public.eta_submissions
  for each row execute function public.set_updated_at();

alter table public.eta_submissions enable row level security;
alter table public.eta_submissions force row level security;

drop policy if exists eta_submissions_select on public.eta_submissions;
create policy eta_submissions_select on public.eta_submissions
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
  );

drop policy if exists eta_submissions_no_direct_write on public.eta_submissions;
create policy eta_submissions_no_direct_write on public.eta_submissions
  for insert to authenticated
  with check (false);

-- 6. RPC: Validate Sales Invoice for ETA v1.0 & Build Official JSON Preview
create or replace function public.validate_sales_invoice_for_eta(
  p_invoice_id uuid,
  p_environment text default 'preprod'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_env text := coalesce(nullif(trim(p_environment), ''), 'preprod');
  v_inv record;
  v_cust record;
  v_cfg record;
  v_line record;
  v_errors jsonb := '[]'::jsonb;
  v_eta_lines jsonb := '[]'::jsonb;
  v_line_count integer := 0;
  v_doc_type text;
  v_trn_rx text := '^[0-9]{9}$';
  v_preview jsonb;
begin
  select * into v_inv
  from public.sales_invoices si
  where si.id = p_invoice_id;

  if v_inv is null then
    raise exception 'Sales invoice not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.is_tenant_member(v_inv.tenant_id) then
    raise exception 'Permission denied.' using errcode = '42501';
  end if;

  if v_inv.branch_id is not null and not public.can_access_branch(v_inv.tenant_id, v_inv.branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  if v_inv.status <> 'posted' then
    v_errors := v_errors || jsonb_build_array(jsonb_build_object(
      'field', 'status',
      'message_ar', 'يجب ترحيل الفاتورة محاسبيًا أولًا قبل تجهيزها لمنظومة الفاتورة الإلكترونية.'
    ));
  end if;

  select * into v_cfg
  from public.eta_configurations ec
  where ec.tenant_id = v_inv.tenant_id
    and ec.environment = v_env;

  if v_cfg is null then
    v_errors := v_errors || jsonb_build_array(jsonb_build_object(
      'field', 'eta_configuration',
      'message_ar', format('لم يتم إعداد ملف الفاتورة الإلكترونية (ETA) لبيئة %s بعد.', v_env)
    ));
  else
    if coalesce(v_cfg.tax_registration_number, '') !~ v_trn_rx then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'field', 'issuer.tax_registration_number',
        'message_ar', 'رقم التسجيل الضريبي للمُصدِر يجب أن يتكون من 9 أرقام صحيحة.'
      ));
    end if;
    if trim(coalesce(v_cfg.activity_code, '')) = '' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'field', 'issuer.activity_code',
        'message_ar', 'كود النشاط الضريبي (taxpayerActivityCode) إلزامي.'
      ));
    end if;
    if trim(coalesce(v_cfg.issuer_name_ar, '')) = '' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'field', 'issuer.name',
        'message_ar', 'الاسم القانوني للمُصدِر إلزامي.'
      ));
    end if;
    if trim(coalesce(v_cfg.governorate, '')) = '' or trim(coalesce(v_cfg.street, '')) = '' or trim(coalesce(v_cfg.building_number, '')) = '' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'field', 'issuer.address',
        'message_ar', 'عنوان المُصدِر (المحافظة، الشارع، رقم المبنى) مطلوب في مخطط ETA.'
      ));
    end if;
  end if;

  if v_inv.tax_total > 0 and v_inv.tax_gl_account_id is null then
    v_errors := v_errors || jsonb_build_array(jsonb_build_object(
      'field', 'tax_gl_account_id',
      'message_ar', 'يوجد ضريبة على الفاتورة بدون ربط حساب ضريبة القيمة المضافة في شجرة الحسابات.'
    ));
  end if;

  select * into v_cust
  from public.customers c
  where c.id = v_inv.customer_id and c.tenant_id = v_inv.tenant_id;

  if v_cust is null then
    v_errors := v_errors || jsonb_build_array(jsonb_build_object(
      'field', 'customer',
      'message_ar', 'بيانات العميل غير مكتملة.'
    ));
  elsif coalesce(v_cust.eta_party_type, 'B') = 'B' and coalesce(v_cust.tax_registration_number, '') !~ v_trn_rx then
    v_errors := v_errors || jsonb_build_array(jsonb_build_object(
      'field', 'receiver.tax_registration_number',
      'message_ar', format('العميل التجاري (%s) يجب أن يملك رقم تسجيل ضريبي من 9 أرقام.', v_cust.name_ar)
    ));
  end if;

  for v_line in
    select l.*, i.sku, i.name_ar as item_name_ar, i.eta_item_type, i.eta_item_code, i.eta_unit_type
    from public.sales_invoice_lines l
    join public.items i on i.id = l.item_id and i.tenant_id = l.tenant_id
    where l.sales_invoice_id = v_inv.id and l.tenant_id = v_inv.tenant_id
    order by l.line_number
  loop
    v_line_count := v_line_count + 1;
    if trim(coalesce(v_line.eta_item_code, '')) = '' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'field', format('lines[%s].eta_item_code', v_line.line_number),
        'message_ar', format('الصنف (%s) يفتقد كود ETA القياسي (GS1/EGS).', v_line.item_name_ar)
      ));
    end if;

    v_eta_lines := v_eta_lines || jsonb_build_array(jsonb_build_object(
      'description', coalesce(nullif(v_line.description, ''), v_line.item_name_ar),
      'itemType', coalesce(v_line.eta_item_type, 'EGS'),
      'itemCode', coalesce(nullif(v_line.eta_item_code, ''), v_line.sku),
      'unitType', coalesce(nullif(v_line.eta_unit_type, ''), 'EA'),
      'quantity', v_line.qty,
      'internalCode', v_line.sku,
      'unitValue', jsonb_build_object(
        'currencySold', v_inv.currency_code,
        'amountEGP', round(v_line.unit_price * v_inv.exchange_rate, 4)
      ),
      'salesTotal', round(v_line.qty * v_line.unit_price * v_inv.exchange_rate, 4),
      'discount', jsonb_build_object(
        'rate', 0,
        'amount', round(v_line.discount_amount * v_inv.exchange_rate, 4)
      ),
      'netTotal', round(v_line.line_subtotal * v_inv.exchange_rate, 4),
      'taxableItems', jsonb_build_array(jsonb_build_object(
        'taxType', 'T1',
        'subType', case when v_line.tax_rate = 0 then 'V001' else 'V009' end,
        'rate', v_line.tax_rate,
        'amount', round(v_line.line_tax * v_inv.exchange_rate, 4)
      )),
      'total', round(v_line.line_total * v_inv.exchange_rate, 4)
    ));
  end loop;

  if v_line_count = 0 then
    v_errors := v_errors || jsonb_build_array(jsonb_build_object(
      'field', 'invoiceLines',
      'message_ar', 'الفاتورة لا تحتوي على أي بنود.'
    ));
  end if;

  v_doc_type := case when v_inv.document_type = 'return' then 'C' else 'I' end;

  v_preview := jsonb_build_object(
    'documentType', v_doc_type,
    'documentTypeVersion', '1.0',
    'environment', v_env,
    'dateTimeIssued', to_char(coalesce(v_inv.posted_at, v_inv.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'taxpayerActivityCode', coalesce(v_cfg.activity_code, ''),
    'internalID', coalesce(v_inv.invoice_number, v_inv.id::text),
    'issuer', jsonb_build_object(
      'type', 'B',
      'id', coalesce(v_cfg.tax_registration_number, ''),
      'name', coalesce(v_cfg.issuer_name_ar, ''),
      'address', jsonb_build_object(
        'branchID', coalesce(v_cfg.branch_code, '0'),
        'country', 'EG',
        'governate', coalesce(v_cfg.governorate, ''),
        'regionCity', coalesce(v_cfg.governorate, ''),
        'street', coalesce(v_cfg.street, ''),
        'buildingNumber', coalesce(v_cfg.building_number, '')
      )
    ),
    'receiver', jsonb_build_object(
      'type', coalesce(v_cust.eta_party_type, 'B'),
      'id', coalesce(v_cust.tax_registration_number, ''),
      'name', coalesce(v_cust.name_ar, ''),
      'address', jsonb_build_object(
        'country', coalesce(v_cust.country_code, 'EG'),
        'governate', coalesce(v_cust.governorate, ''),
        'street', coalesce(v_cust.address, ''),
        'buildingNumber', coalesce(v_cust.building_number, '')
      )
    ),
    'invoiceLines', v_eta_lines,
    'totalSalesAmount', round((v_inv.subtotal + v_inv.discount_total) * v_inv.exchange_rate, 4),
    'totalDiscountAmount', round(v_inv.discount_total * v_inv.exchange_rate, 4),
    'netAmount', round(v_inv.subtotal * v_inv.exchange_rate, 4),
    'taxTotals', jsonb_build_array(jsonb_build_object(
      'taxType', 'T1',
      'amount', round(v_inv.tax_total * v_inv.exchange_rate, 4)
    )),
    'totalAmount', round(v_inv.grand_total * v_inv.exchange_rate, 4)
  );

  return jsonb_build_object(
    'is_valid', (jsonb_array_length(v_errors) = 0),
    'errors', v_errors,
    'document_preview', v_preview
  );
end;
$$;

revoke all on function public.validate_sales_invoice_for_eta(uuid, text) from public, anon;
grant execute on function public.validate_sales_invoice_for_eta(uuid, text) to authenticated;

-- 7. RPC: Idempotent Prepare ETA Submission
create or replace function public.prepare_eta_submission(
  p_invoice_id uuid,
  p_environment text default 'preprod',
  p_idempotency_key text default null
)
returns table (
  out_submission_id uuid,
  out_status text,
  out_is_duplicate boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_env text := coalesce(nullif(trim(p_environment), ''), 'preprod');
  v_inv record;
  v_idem text;
  v_existing record;
  v_validation jsonb;
  v_doc_type text;
  v_sub_id uuid;
  v_first_err text;
begin
  if v_env not in ('preprod', 'production') then
    raise exception 'Invalid ETA environment (%).', v_env using errcode = '22023';
  end if;

  select * into v_inv
  from public.sales_invoices si
  where si.id = p_invoice_id
  for update;

  if v_inv is null then
    raise exception 'Sales invoice not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_inv.tenant_id, 'eta.submit') then
    raise exception 'Unauthorized: eta.submit permission is required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_inv.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  v_idem := coalesce(
    nullif(trim(coalesce(p_idempotency_key, '')), ''),
    'eta-' || p_invoice_id::text || '-' || v_env
  );

  select * into v_existing
  from public.eta_submissions es
  where es.tenant_id = v_inv.tenant_id
    and es.idempotency_key = v_idem
  for update;

  if found and v_existing.status not in ('rejected', 'cancelled') then
    return query select v_existing.id, v_existing.status, true;
    return;
  end if;

  if exists (
    select 1 from public.eta_submissions es2
    where es2.tenant_id = v_inv.tenant_id
      and es2.sales_invoice_id = p_invoice_id
      and es2.environment = v_env
      and es2.status in ('submitted', 'accepted')
  ) then
    raise exception 'Duplicate ETA submission blocked: invoice already has an active or accepted submission in %.', v_env
      using errcode = '23505';
  end if;

  v_validation := public.validate_sales_invoice_for_eta(p_invoice_id, v_env);
  if coalesce((v_validation ->> 'is_valid')::boolean, false) = false then
    v_first_err := coalesce(v_validation -> 'errors' -> 0 ->> 'message_ar', 'فشل التحقق من حقول الفاتورة الإلكترونية.');
    raise exception 'ETA Validation Failed: %', v_first_err using errcode = '22023';
  end if;

  v_doc_type := case when v_inv.document_type = 'return' then 'C' else 'I' end;

  if v_existing.id is not null then
    update public.eta_submissions
    set status = 'ready',
        payload_snapshot = coalesce(v_validation -> 'document_preview', '{}'::jsonb),
        validation_errors = '[]'::jsonb,
        rejection_reason = null
    where id = v_existing.id
    returning id into v_sub_id;
  else
    insert into public.eta_submissions (
      tenant_id, branch_id, sales_invoice_id, document_type, environment,
      idempotency_key, status, payload_snapshot, validation_errors
    )
    values (
      v_inv.tenant_id, v_inv.branch_id, p_invoice_id, v_doc_type, v_env,
      v_idem, 'ready', coalesce(v_validation -> 'document_preview', '{}'::jsonb), '[]'::jsonb
    )
    returning id into v_sub_id;
  end if;

  update public.sales_invoices
  set e_invoice_status = 'ready'
  where id = p_invoice_id and tenant_id = v_inv.tenant_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_inv.branch_id, v_actor, 'tenant', 'eta.submission_prepared', 'eta_submission', v_sub_id,
    jsonb_build_object('sales_invoice_id', p_invoice_id, 'environment', v_env, 'idempotency_key', v_idem)
  );

  return query select v_sub_id, 'ready'::text, false;
end;
$$;

revoke all on function public.prepare_eta_submission(uuid, text, text) from public, anon;
grant execute on function public.prepare_eta_submission(uuid, text, text) to authenticated;

-- 8. RPC: Record ETA Submission Outcome (Server/Adapter Callback or Controlled Status Sync)
create or replace function public.record_eta_submission_outcome(
  p_submission_id uuid,
  p_status text,
  p_eta_document_uuid text default null,
  p_eta_submission_uid text default null,
  p_eta_long_id text default null,
  p_rejection_reason text default null,
  p_response_summary jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_sub record;
begin
  if p_status not in ('submitted', 'accepted', 'rejected', 'retry_pending', 'cancelled') then
    raise exception 'Invalid ETA outcome status (%).', p_status using errcode = '22023';
  end if;

  select * into v_sub
  from public.eta_submissions es
  where es.id = p_submission_id
  for update;

  if v_sub is null then
    raise exception 'ETA submission not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_sub.tenant_id, 'eta.submit') then
    raise exception 'Unauthorized: eta.submit permission is required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_sub.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_sub.status = 'accepted' and p_status <> 'cancelled' then
    raise exception 'Accepted ETA submission is immutable and can only be cancelled.' using errcode = '22023';
  end if;

  update public.eta_submissions
  set status = p_status,
      attempt_count = attempt_count + 1,
      eta_document_uuid = coalesce(nullif(trim(coalesce(p_eta_document_uuid, '')), ''), eta_document_uuid),
      eta_submission_uid = coalesce(nullif(trim(coalesce(p_eta_submission_uid, '')), ''), eta_submission_uid),
      eta_long_id = coalesce(nullif(trim(coalesce(p_eta_long_id, '')), ''), eta_long_id),
      rejection_reason = case
        when p_status in ('rejected', 'retry_pending') then nullif(trim(coalesce(p_rejection_reason, '')), '')
        else null
      end,
      response_summary = coalesce(p_response_summary, '{}'::jsonb),
      submitted_by = v_actor,
      submitted_at = coalesce(submitted_at, now()),
      last_checked_at = now()
  where id = p_submission_id;

  update public.sales_invoices
  set e_invoice_status = p_status,
      e_invoice_uuid = coalesce(nullif(trim(coalesce(p_eta_document_uuid, '')), ''), e_invoice_uuid)
  where id = v_sub.sales_invoice_id and tenant_id = v_sub.tenant_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_sub.tenant_id, v_sub.branch_id, v_actor, 'tenant', 'eta.outcome_' || p_status, 'eta_submission', p_submission_id,
    jsonb_build_object(
      'sales_invoice_id', v_sub.sales_invoice_id,
      'status', p_status,
      'eta_document_uuid', p_eta_document_uuid,
      'rejection_reason', p_rejection_reason
    )
  );
end;
$$;

revoke all on function public.record_eta_submission_outcome(uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.record_eta_submission_outcome(uuid, text, text, text, text, text, jsonb) to authenticated;

-- 9. RPC: Auditable Egyptian VAT Tax Return Report (Output vs Input with Source Drill-Down)
create or replace function public.get_vat_tax_report(
  p_tenant_id uuid,
  p_from_date date default null,
  p_to_date date default null,
  p_branch_id uuid default null
)
returns table (
  direction text,
  tax_rate numeric,
  document_count bigint,
  taxable_base numeric,
  tax_amount numeric,
  gross_total numeric,
  sample_documents jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'accounting.reports.read') then
    raise exception 'Permission denied: accounting.reports.read required.' using errcode = '42501';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  return query
  with sales_agg as (
    select
      'output_sales'::text as direction,
      sil.tax_rate,
      count(distinct si.id)::bigint as document_count,
      coalesce(sum(
        (case when si.document_type = 'return' then -1 else 1 end)
        * sil.line_subtotal * si.exchange_rate
      ), 0)::numeric(18, 4) as taxable_base,
      coalesce(sum(
        (case when si.document_type = 'return' then -1 else 1 end)
        * sil.line_tax * si.exchange_rate
      ), 0)::numeric(18, 4) as tax_amount,
      coalesce(sum(
        (case when si.document_type = 'return' then -1 else 1 end)
        * sil.line_total * si.exchange_rate
      ), 0)::numeric(18, 4) as gross_total,
      coalesce(jsonb_agg(distinct jsonb_build_object(
        'id', si.id,
        'kind', 'sales',
        'invoice_number', coalesce(si.invoice_number, si.id::text),
        'invoice_date', si.invoice_date,
        'document_type', si.document_type,
        'tax_total', si.tax_total,
        'grand_total', si.grand_total
      )) filter (where si.id is not null), '[]'::jsonb) as sample_documents
    from public.sales_invoice_lines sil
    join public.sales_invoices si
      on si.id = sil.sales_invoice_id and si.tenant_id = sil.tenant_id
    where si.tenant_id = p_tenant_id
      and si.status = 'posted'
      and (p_from_date is null or si.invoice_date >= p_from_date)
      and (p_to_date is null or si.invoice_date <= p_to_date)
      and (p_branch_id is null or si.branch_id = p_branch_id)
      and (si.branch_id is null or public.can_access_branch(p_tenant_id, si.branch_id))
    group by sil.tax_rate
  ),
  purch_agg as (
    select
      'input_purchases'::text as direction,
      pil.tax_rate,
      count(distinct pi.id)::bigint as document_count,
      coalesce(sum(
        (case when pi.document_type = 'return' then -1 else 1 end)
        * pil.line_subtotal * pi.exchange_rate
      ), 0)::numeric(18, 4) as taxable_base,
      coalesce(sum(
        (case when pi.document_type = 'return' then -1 else 1 end)
        * pil.line_tax * pi.exchange_rate
      ), 0)::numeric(18, 4) as tax_amount,
      coalesce(sum(
        (case when pi.document_type = 'return' then -1 else 1 end)
        * pil.line_total * pi.exchange_rate
      ), 0)::numeric(18, 4) as gross_total,
      coalesce(jsonb_agg(distinct jsonb_build_object(
        'id', pi.id,
        'kind', 'purchases',
        'invoice_number', coalesce(pi.invoice_number, pi.id::text),
        'invoice_date', pi.invoice_date,
        'document_type', pi.document_type,
        'tax_total', pi.tax_total,
        'grand_total', pi.grand_total
      )) filter (where pi.id is not null), '[]'::jsonb) as sample_documents
    from public.purchase_invoice_lines pil
    join public.purchase_invoices pi
      on pi.id = pil.purchase_invoice_id and pi.tenant_id = pil.tenant_id
    where pi.tenant_id = p_tenant_id
      and pi.status = 'posted'
      and (p_from_date is null or pi.invoice_date >= p_from_date)
      and (p_to_date is null or pi.invoice_date <= p_to_date)
      and (p_branch_id is null or pi.branch_id = p_branch_id)
      and (pi.branch_id is null or public.can_access_branch(p_tenant_id, pi.branch_id))
    group by pil.tax_rate
  )
  select * from sales_agg
  union all
  select * from purch_agg
  order by direction desc, tax_rate desc;
end;
$$;

revoke all on function public.get_vat_tax_report(uuid, date, date, uuid) from public, anon;
grant execute on function public.get_vat_tax_report(uuid, date, date, uuid) to authenticated;
