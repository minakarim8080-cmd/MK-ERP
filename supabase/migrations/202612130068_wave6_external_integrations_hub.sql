-- ============================================================================
-- MK ERP — Enterprise Wave 6: Configurable External Integrations Hub,
--           Encrypted/Isolated Secrets Vault, Hosted Invoice Payment Links,
--           Multi-Channel Dispatch Logs & Cloud Document Attachments
-- Migration 0068
-- ============================================================================

-- 0. Controlled Payment Settlement Sync on Posted Commercial Invoices
--    Preserves strict immutability on all financial, tax, party, and GL fields
--    while allowing paid_amount & payment_status updates from settlement RPCs.
create or replace function public.guard_commercial_invoice_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.invoice_internal', true) = 'on';
  v_eta_sync boolean :=
    tg_table_name = 'sales_invoices'
    and current_setting('mk_erp.eta_status_sync', true) = 'on';
  v_settlement_sync boolean :=
    current_setting('mk_erp.payment_settlement_sync', true) = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_internal and (new.status <> 'draft' or new.invoice_number is not null or new.journal_entry_id is not null) then
      raise exception 'Invoices must be created as draft and posted via the server posting RPC.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_internal then
      if old.status in ('posted', 'reversed') then
        if v_eta_sync and (
          (to_jsonb(new) - 'e_invoice_status' - 'e_invoice_uuid' - 'updated_at')
          = (to_jsonb(old) - 'e_invoice_status' - 'e_invoice_uuid' - 'updated_at')
        ) then
          return new;
        end if;

        if v_settlement_sync and (
          (to_jsonb(new) - 'paid_amount' - 'payment_status' - 'updated_at')
          = (to_jsonb(old) - 'paid_amount' - 'payment_status' - 'updated_at')
        ) then
          return new;
        end if;

        raise exception 'Posted or reversed invoices are immutable. Use the reversal workflow instead.'
          using errcode = '42501';
      end if;
      if new.status <> 'draft' then
        raise exception 'Direct status mutation to posted/reversed is prohibited.'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status in ('posted', 'reversed') then
      raise exception 'Posted or reversed invoices cannot be deleted.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create or replace function public._sync_invoice_paid_on_voucher_reverse()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alloc record;
begin
  if new.status = 'reversed' and old.status = 'posted' then
    perform set_config('mk_erp.payment_settlement_sync', 'on', true);
    begin
      for v_alloc in
        select * from public.invoice_payment_allocations
        where treasury_voucher_id = new.id
      loop
        if v_alloc.invoice_kind = 'sales' and v_alloc.sales_invoice_id is not null then
          update public.sales_invoices
          set
            paid_amount = greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)),
            payment_status = case
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) <= 0 then 'unpaid'
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) >= round(grand_total, 2) then 'paid'
              else 'partial'
            end,
            updated_at = now()
          where id = v_alloc.sales_invoice_id;
        elsif v_alloc.invoice_kind = 'purchase' and v_alloc.purchase_invoice_id is not null then
          update public.purchase_invoices
          set
            paid_amount = greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)),
            payment_status = case
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) <= 0 then 'unpaid'
              when greatest(0, round(paid_amount - v_alloc.allocated_amount, 4)) >= round(grand_total, 2) then 'paid'
              else 'partial'
            end,
            updated_at = now()
          where id = v_alloc.purchase_invoice_id;
        end if;
      end loop;
    exception when others then
      perform set_config('mk_erp.payment_settlement_sync', 'off', true);
      raise;
    end;
    perform set_config('mk_erp.payment_settlement_sync', 'off', true);
  end if;
  return new;
end;
$$;

create or replace function public.register_invoice_payment_settlement(
  p_tenant_id uuid,
  p_invoice_kind text,
  p_invoice_id uuid,
  p_treasury_account_id uuid,
  p_payment_date date default current_date,
  p_amount numeric default null,
  p_reference_number text default null,
  p_notes text default null
)
returns table (
  out_voucher_id uuid,
  out_journal_entry_id uuid,
  out_paid_amount numeric,
  out_balance_due numeric,
  out_payment_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_ta public.treasury_accounts%rowtype;
  v_sinv public.sales_invoices%rowtype;
  v_pinv public.purchase_invoices%rowtype;
  v_remaining numeric(18, 4);
  v_amt numeric(18, 4);
  v_new_paid numeric(18, 4);
  v_new_status text;
  v_new_balance numeric(18, 4);
  v_voucher_id uuid;
  v_je_id uuid;
  v_inv_curr text;
  v_inv_exch numeric(18, 6);
  v_branch_id uuid;
  v_inv_num text;
  v_party_name text;
begin
  if v_actor is null
     or not public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.create')
     or not public.has_tenant_permission(p_tenant_id, 'treasury.vouchers.post')
  then
    raise exception 'Unauthorized: treasury.vouchers.create and treasury.vouchers.post required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_invoice_kind not in ('sales', 'purchase') then
    raise exception 'Invalid invoice_kind (%). Must be sales or purchase.', p_invoice_kind
      using errcode = '22023';
  end if;

  select * into v_ta
  from public.treasury_accounts ta
  where ta.id = p_treasury_account_id and ta.tenant_id = p_tenant_id and ta.is_active = true;

  if not found then
    raise exception 'Active treasury cashbox or bank account not found.' using errcode = 'P0002';
  end if;

  if v_ta.branch_id is not null and not public.can_access_branch(p_tenant_id, v_ta.branch_id) then
    raise exception 'Unauthorized branch scope on treasury account.' using errcode = '42501';
  end if;

  if p_invoice_kind = 'sales' then
    select * into v_sinv
    from public.sales_invoices
    where id = p_invoice_id and tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Sales invoice not found.' using errcode = 'P0002';
    end if;

    if v_sinv.status <> 'posted' or v_sinv.document_type <> 'invoice' then
      raise exception 'Only posted sales invoices can be settled with payments.' using errcode = '22023';
    end if;

    if v_sinv.branch_id is not null and not public.can_access_branch(p_tenant_id, v_sinv.branch_id) then
      raise exception 'Unauthorized branch scope on sales invoice.' using errcode = '42501';
    end if;

    v_remaining := round(v_sinv.grand_total - v_sinv.paid_amount, 4);
    v_amt := round(coalesce(p_amount, v_remaining), 4);

    if v_amt <= 0 then
      raise exception 'Payment amount must be greater than zero.' using errcode = '22023';
    end if;

    if round(v_amt, 2) > round(v_remaining, 2) then
      raise exception 'Payment amount (%) exceeds remaining balance due (%).', v_amt, v_remaining
        using errcode = '22023';
    end if;

    select name_ar into v_party_name from public.customers where id = v_sinv.customer_id;
    v_inv_num := coalesce(v_sinv.invoice_number, v_sinv.id::text);
    v_branch_id := coalesce(v_sinv.branch_id, v_ta.branch_id);
    v_inv_curr := coalesce(v_sinv.currency_code, 'EGP');
    v_inv_exch := coalesce(v_sinv.exchange_rate, 1);

    insert into public.treasury_vouchers (
      tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
      customer_id, branch_id, party_name, reference_number, description,
      currency_code, exchange_rate, amount, status, created_by
    )
    values (
      p_tenant_id, 'receipt', p_payment_date, p_treasury_account_id, v_sinv.receivable_gl_account_id,
      v_sinv.customer_id, v_branch_id, v_party_name,
      coalesce(nullif(trim(coalesce(p_reference_number, '')), ''), v_inv_num),
      coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('تحصيل فاتورة مبيعات %s', v_inv_num)),
      v_inv_curr, v_inv_exch, v_amt, 'draft', v_actor
    )
    returning id into v_voucher_id;

    perform * from public.post_treasury_voucher(v_voucher_id);
    select tv.journal_entry_id into v_je_id from public.treasury_vouchers tv where tv.id = v_voucher_id;

    insert into public.invoice_payment_allocations (
      tenant_id, invoice_kind, sales_invoice_id, purchase_invoice_id,
      treasury_voucher_id, allocated_amount, allocation_date, notes, created_by
    )
    values (
      p_tenant_id, 'sales', v_sinv.id, null,
      v_voucher_id, v_amt, p_payment_date, nullif(trim(coalesce(p_notes, '')), ''), v_actor
    );

    v_new_paid := round(v_sinv.paid_amount + v_amt, 4);
    v_new_balance := greatest(0, round(v_sinv.grand_total - v_new_paid, 4));
    v_new_status := case
      when round(v_new_balance, 2) <= 0 then 'paid'
      when v_new_paid > 0 then 'partial'
      else 'unpaid'
    end;

    perform set_config('mk_erp.payment_settlement_sync', 'on', true);
    begin
      update public.sales_invoices
      set paid_amount = v_new_paid, payment_status = v_new_status, updated_at = now()
      where id = v_sinv.id;
    exception when others then
      perform set_config('mk_erp.payment_settlement_sync', 'off', true);
      raise;
    end;
    perform set_config('mk_erp.payment_settlement_sync', 'off', true);

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, v_branch_id, v_actor, 'tenant', 'sales.invoice_payment_registered',
      'sales_invoice', v_sinv.id,
      jsonb_build_object('invoice_number', v_inv_num, 'voucher_id', v_voucher_id, 'amount', v_amt, 'payment_status', v_new_status)
    );
  else
    select * into v_pinv
    from public.purchase_invoices
    where id = p_invoice_id and tenant_id = p_tenant_id
    for update;

    if not found then
      raise exception 'Purchase invoice not found.' using errcode = 'P0002';
    end if;

    if v_pinv.status <> 'posted' or v_pinv.document_type <> 'invoice' then
      raise exception 'Only posted purchase invoices can be settled with payments.' using errcode = '22023';
    end if;

    if v_pinv.branch_id is not null and not public.can_access_branch(p_tenant_id, v_pinv.branch_id) then
      raise exception 'Unauthorized branch scope on purchase invoice.' using errcode = '42501';
    end if;

    v_remaining := round(v_pinv.grand_total - v_pinv.paid_amount, 4);
    v_amt := round(coalesce(p_amount, v_remaining), 4);

    if v_amt <= 0 then
      raise exception 'Payment amount must be greater than zero.' using errcode = '22023';
    end if;

    if round(v_amt, 2) > round(v_remaining, 2) then
      raise exception 'Payment amount (%) exceeds remaining balance due (%).', v_amt, v_remaining
        using errcode = '22023';
    end if;

    select name_ar into v_party_name from public.suppliers where id = v_pinv.supplier_id;
    v_inv_num := coalesce(v_pinv.invoice_number, v_pinv.id::text);
    v_branch_id := coalesce(v_pinv.branch_id, v_ta.branch_id);
    v_inv_curr := coalesce(v_pinv.currency_code, 'EGP');
    v_inv_exch := coalesce(v_pinv.exchange_rate, 1);

    insert into public.treasury_vouchers (
      tenant_id, voucher_type, voucher_date, treasury_account_id, counterparty_gl_account_id,
      supplier_id, branch_id, party_name, reference_number, description,
      currency_code, exchange_rate, amount, status, created_by
    )
    values (
      p_tenant_id, 'payment', p_payment_date, p_treasury_account_id, v_pinv.payable_gl_account_id,
      v_pinv.supplier_id, v_branch_id, v_party_name,
      coalesce(nullif(trim(coalesce(p_reference_number, '')), ''), v_inv_num),
      coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('سداد فاتورة مشتريات %s', v_inv_num)),
      v_inv_curr, v_inv_exch, v_amt, 'draft', v_actor
    )
    returning id into v_voucher_id;

    perform * from public.post_treasury_voucher(v_voucher_id);
    select tv.journal_entry_id into v_je_id from public.treasury_vouchers tv where tv.id = v_voucher_id;

    insert into public.invoice_payment_allocations (
      tenant_id, invoice_kind, sales_invoice_id, purchase_invoice_id,
      treasury_voucher_id, allocated_amount, allocation_date, notes, created_by
    )
    values (
      p_tenant_id, 'purchase', null, v_pinv.id,
      v_voucher_id, v_amt, p_payment_date, nullif(trim(coalesce(p_notes, '')), ''), v_actor
    );

    v_new_paid := round(v_pinv.paid_amount + v_amt, 4);
    v_new_balance := greatest(0, round(v_pinv.grand_total - v_new_paid, 4));
    v_new_status := case
      when round(v_new_balance, 2) <= 0 then 'paid'
      when v_new_paid > 0 then 'partial'
      else 'unpaid'
    end;

    perform set_config('mk_erp.payment_settlement_sync', 'on', true);
    begin
      update public.purchase_invoices
      set paid_amount = v_new_paid, payment_status = v_new_status, updated_at = now()
      where id = v_pinv.id;
    exception when others then
      perform set_config('mk_erp.payment_settlement_sync', 'off', true);
      raise;
    end;
    perform set_config('mk_erp.payment_settlement_sync', 'off', true);

    insert into public.audit_logs (
      tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
    )
    values (
      p_tenant_id, v_branch_id, v_actor, 'tenant', 'purchases.invoice_payment_registered',
      'purchase_invoice', v_pinv.id,
      jsonb_build_object('invoice_number', v_inv_num, 'voucher_id', v_voucher_id, 'amount', v_amt, 'payment_status', v_new_status)
    );
  end if;

  return query select v_voucher_id, v_je_id, v_new_paid, v_new_balance, v_new_status;
end;
$$;

revoke all on function public.register_invoice_payment_settlement(uuid, text, uuid, uuid, date, numeric, text, text) from public, anon;
grant execute on function public.register_invoice_payment_settlement(uuid, text, uuid, uuid, date, numeric, text, text) to authenticated, service_role;

-- 1. Register Integrations Permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('integrations.read', 'integrations', 'View configured external integrations, status, and dispatch logs', 'عرض إعدادات بوابات الربط الخارجي وحالتها وسجل الإرسال'),
  ('integrations.manage', 'integrations', 'Enable, disable, and configure external payment, email, WhatsApp, ETA, and storage connectors', 'تفعيل وتعديل وضبط إعدادات بوابات الدفع والبريد وواتساب والتخزين السحابي'),
  ('integrations.dispatch', 'integrations', 'Generate invoice payment links and dispatch notifications via Email or WhatsApp', 'إنشاء روابط سداد إلكترونية وإرسال الفواتير عبر البريد أو واتساب')
on conflict (key) do nothing;

-- Backfill existing tenant roles
insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('tenant_admin', 'chief_accountant')
  and p.key in ('integrations.read', 'integrations.manage', 'integrations.dispatch')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code in ('branch_accountant', 'sales_member')
  and p.key in ('integrations.read', 'integrations.dispatch')
on conflict (role_id, permission_key) do nothing;

insert into public.role_permissions (tenant_id, role_id, permission_key)
select r.tenant_id, r.id, p.key
from public.roles r
cross join public.permissions p
where r.code = 'auditor'
  and p.key in ('integrations.read')
on conflict (role_id, permission_key) do nothing;

-- 2. Update provision_tenant_defaults so newly onboarded tenants inherit integrations permissions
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
  perform public.provision_crm_defaults(p_tenant_id);
end;
$$;

-- 3. Wave 6 Tables (with Strict RLS + FORCE RLS)
create table if not exists public.tenant_integrations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category text not null check (
    category in ('payment_gateway', 'email_service', 'whatsapp_business', 'eta_live_signer', 'cloud_storage')
  ),
  provider text not null,
  is_enabled boolean not null default false,
  environment text not null default 'sandbox' check (environment in ('sandbox', 'live')),
  public_config jsonb not null default '{}'::jsonb,
  has_api_key boolean not null default false,
  api_key_masked text,
  has_webhook_secret boolean not null default false,
  webhook_secret_masked text,
  last_tested_at timestamptz,
  last_test_status text check (last_test_status in ('ok', 'failed')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, category)
);

create index if not exists idx_tenant_integrations_tenant
  on public.tenant_integrations (tenant_id, category);

create table if not exists public.tenant_integration_secrets (
  integration_id uuid primary key references public.tenant_integrations(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  api_key text,
  webhook_secret text,
  updated_at timestamptz not null default now()
);

create table if not exists public.invoice_payment_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  sales_invoice_id uuid not null references public.sales_invoices(id) on delete cascade,
  public_token text not null unique,
  provider text not null,
  environment text not null default 'sandbox' check (environment in ('sandbox', 'live')),
  treasury_account_id uuid references public.treasury_accounts(id) on delete set null,
  amount_requested numeric(18, 4) not null check (amount_requested > 0),
  currency_code text not null default 'EGP',
  status text not null default 'active' check (status in ('active', 'paid', 'expired', 'cancelled')),
  payment_method text,
  provider_reference text,
  expires_at timestamptz not null,
  paid_at timestamptz,
  settled_voucher_id uuid references public.treasury_vouchers(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_invoice_payment_links_invoice
  on public.invoice_payment_links (tenant_id, sales_invoice_id, created_at desc);

create table if not exists public.integration_dispatch_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category text not null,
  provider text not null,
  environment text not null,
  recipient text,
  subject text,
  entity_type text,
  entity_id uuid,
  status text not null check (status in ('sent', 'simulated', 'delivered', 'failed')),
  response_summary jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_integration_dispatch_logs_tenant
  on public.integration_dispatch_logs (tenant_id, created_at desc);

create table if not exists public.document_attachments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  file_name text not null,
  mime_type text not null default 'application/pdf',
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  storage_provider text not null default 'supabase_storage',
  storage_path text,
  external_url text,
  notes text,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_document_attachments_entity
  on public.document_attachments (tenant_id, entity_type, entity_id, created_at desc);

-- RLS + FORCE RLS
alter table public.tenant_integrations enable row level security;
alter table public.tenant_integrations force row level security;

alter table public.tenant_integration_secrets enable row level security;
alter table public.tenant_integration_secrets force row level security;

alter table public.invoice_payment_links enable row level security;
alter table public.invoice_payment_links force row level security;

alter table public.integration_dispatch_logs enable row level security;
alter table public.integration_dispatch_logs force row level security;

alter table public.document_attachments enable row level security;
alter table public.document_attachments force row level security;

-- Lock down secrets vault completely from client roles
revoke all on public.tenant_integration_secrets from public, anon, authenticated;
grant all on public.tenant_integration_secrets to service_role;

drop policy if exists tenant_integrations_read on public.tenant_integrations;
create policy tenant_integrations_read
  on public.tenant_integrations
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'integrations.read')
      or public.has_tenant_permission(tenant_id, 'integrations.dispatch')
      or public.has_tenant_permission(tenant_id, 'sales.read')
    )
  );

drop policy if exists invoice_payment_links_read on public.invoice_payment_links;
create policy invoice_payment_links_read
  on public.invoice_payment_links
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'sales.read')
      or public.has_tenant_permission(tenant_id, 'integrations.read')
    )
  );

drop policy if exists integration_dispatch_logs_read on public.integration_dispatch_logs;
create policy integration_dispatch_logs_read
  on public.integration_dispatch_logs
  for select to authenticated
  using (
    public.is_tenant_member(tenant_id)
    and (
      public.has_tenant_permission(tenant_id, 'integrations.read')
      or public.has_tenant_permission(tenant_id, 'sales.read')
    )
  );

drop policy if exists document_attachments_read on public.document_attachments;
create policy document_attachments_read
  on public.document_attachments
  for select to authenticated
  using (public.is_tenant_member(tenant_id));

grant select on public.tenant_integrations to authenticated;
grant select on public.invoice_payment_links to authenticated;
grant select on public.integration_dispatch_logs to authenticated;
grant select on public.document_attachments to authenticated;

-- 4. RPCs
create or replace function public.upsert_tenant_integration(
  p_tenant_id uuid,
  p_category text,
  p_provider text,
  p_is_enabled boolean,
  p_environment text,
  p_public_config jsonb default '{}'::jsonb,
  p_api_key text default null,
  p_webhook_secret text default null,
  p_clear_secrets boolean default false
)
returns public.tenant_integrations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_existing public.tenant_integrations%rowtype;
  v_clean_key text := nullif(trim(coalesce(p_api_key, '')), '');
  v_clean_wh text := nullif(trim(coalesce(p_webhook_secret, '')), '');
  v_has_key boolean := false;
  v_key_masked text := null;
  v_has_wh boolean := false;
  v_wh_masked text := null;
  v_result public.tenant_integrations%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'integrations.manage') then
    raise exception 'Unauthorized: integrations.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_category not in ('payment_gateway', 'email_service', 'whatsapp_business', 'eta_live_signer', 'cloud_storage') then
    raise exception 'Invalid integration category (%).', p_category using errcode = '22023';
  end if;

  if p_environment not in ('sandbox', 'live') then
    raise exception 'Invalid environment (%). Must be sandbox or live.', p_environment using errcode = '22023';
  end if;

  select * into v_existing
  from public.tenant_integrations
  where tenant_id = p_tenant_id and category = p_category;

  if p_clear_secrets then
    v_has_key := false;
    v_key_masked := null;
    v_has_wh := false;
    v_wh_masked := null;
  else
    if v_clean_key is not null then
      v_has_key := true;
      v_key_masked := '••••••••' || right(v_clean_key, least(4, length(v_clean_key)));
    elsif found then
      v_has_key := v_existing.has_api_key;
      v_key_masked := v_existing.api_key_masked;
    end if;

    if v_clean_wh is not null then
      v_has_wh := true;
      v_wh_masked := '••••••••' || right(v_clean_wh, least(4, length(v_clean_wh)));
    elsif found then
      v_has_wh := v_existing.has_webhook_secret;
      v_wh_masked := v_existing.webhook_secret_masked;
    end if;
  end if;

  insert into public.tenant_integrations (
    tenant_id, category, provider, is_enabled, environment, public_config,
    has_api_key, api_key_masked, has_webhook_secret, webhook_secret_masked,
    updated_by, updated_at
  )
  values (
    p_tenant_id, p_category, trim(p_provider), coalesce(p_is_enabled, false), p_environment,
    coalesce(p_public_config, '{}'::jsonb),
    v_has_key, v_key_masked, v_has_wh, v_wh_masked,
    v_actor, now()
  )
  on conflict (tenant_id, category) do update
  set
    provider = excluded.provider,
    is_enabled = excluded.is_enabled,
    environment = excluded.environment,
    public_config = excluded.public_config,
    has_api_key = excluded.has_api_key,
    api_key_masked = excluded.api_key_masked,
    has_webhook_secret = excluded.has_webhook_secret,
    webhook_secret_masked = excluded.webhook_secret_masked,
    updated_by = v_actor,
    updated_at = now()
  returning * into v_result;

  if p_clear_secrets then
    insert into public.tenant_integration_secrets (integration_id, tenant_id, api_key, webhook_secret, updated_at)
    values (v_result.id, p_tenant_id, null, null, now())
    on conflict (integration_id) do update
    set api_key = null, webhook_secret = null, updated_at = now();
  elsif v_clean_key is not null or v_clean_wh is not null then
    insert into public.tenant_integration_secrets (integration_id, tenant_id, api_key, webhook_secret, updated_at)
    values (v_result.id, p_tenant_id, v_clean_key, v_clean_wh, now())
    on conflict (integration_id) do update
    set
      api_key = coalesce(v_clean_key, public.tenant_integration_secrets.api_key),
      webhook_secret = coalesce(v_clean_wh, public.tenant_integration_secrets.webhook_secret),
      updated_at = now();
  end if;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_actor, 'tenant', 'integrations.configured', 'tenant_integration', v_result.id,
    jsonb_build_object(
      'category', v_result.category,
      'provider', v_result.provider,
      'is_enabled', v_result.is_enabled,
      'environment', v_result.environment,
      'has_api_key', v_result.has_api_key,
      'has_webhook_secret', v_result.has_webhook_secret
    )
  );

  return v_result;
end;
$$;

revoke all on function public.upsert_tenant_integration(uuid, text, text, boolean, text, jsonb, text, text, boolean) from public, anon;
grant execute on function public.upsert_tenant_integration(uuid, text, text, boolean, text, jsonb, text, text, boolean) to authenticated, service_role;

create or replace function public.record_integration_dispatch_event(
  p_tenant_id uuid,
  p_category text,
  p_provider text,
  p_environment text,
  p_recipient text,
  p_subject text,
  p_entity_type text,
  p_entity_id uuid,
  p_status text,
  p_response_summary jsonb default '{}'::jsonb,
  p_is_connection_test boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_log_id uuid;
begin
  if v_actor is null
     or (
       not public.has_tenant_permission(p_tenant_id, 'integrations.dispatch')
       and not public.has_tenant_permission(p_tenant_id, 'integrations.manage')
     )
  then
    raise exception 'Unauthorized: integrations.dispatch or integrations.manage required.' using errcode = '42501';
  end if;

  insert into public.integration_dispatch_logs (
    tenant_id, category, provider, environment, recipient, subject,
    entity_type, entity_id, status, response_summary, created_by
  )
  values (
    p_tenant_id, p_category, p_provider, p_environment,
    nullif(trim(coalesce(p_recipient, '')), ''),
    nullif(trim(coalesce(p_subject, '')), ''),
    nullif(trim(coalesce(p_entity_type, '')), ''),
    p_entity_id,
    p_status,
    coalesce(p_response_summary, '{}'::jsonb),
    v_actor
  )
  returning id into v_log_id;

  if p_is_connection_test then
    update public.tenant_integrations
    set
      last_tested_at = now(),
      last_test_status = case when p_status = 'failed' then 'failed' else 'ok' end,
      updated_at = now()
    where tenant_id = p_tenant_id
      and category = p_category;
  end if;

  return v_log_id;
end;
$$;

revoke all on function public.record_integration_dispatch_event(uuid, text, text, text, text, text, text, uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.record_integration_dispatch_event(uuid, text, text, text, text, text, text, uuid, text, jsonb, boolean) to authenticated, service_role;

create or replace function public.create_invoice_payment_link(
  p_tenant_id uuid,
  p_sales_invoice_id uuid,
  p_treasury_account_id uuid default null,
  p_expires_in_days integer default 7
)
returns public.invoice_payment_links
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_integ public.tenant_integrations%rowtype;
  v_sinv public.sales_invoices%rowtype;
  v_ta_id uuid;
  v_remaining numeric(18, 4);
  v_token text;
  v_link public.invoice_payment_links%rowtype;
begin
  if v_actor is null
     or (
       not public.has_tenant_permission(p_tenant_id, 'integrations.dispatch')
       and not public.has_tenant_permission(p_tenant_id, 'sales.create')
     )
  then
    raise exception 'Unauthorized: integrations.dispatch or sales.create permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select * into v_integ
  from public.tenant_integrations
  where tenant_id = p_tenant_id and category = 'payment_gateway';

  if not found or not v_integ.is_enabled then
    raise exception 'يرجى تفعيل بوابة الدفع الإلكتروني أولاً من إعدادات الربط الخارجي (/settings/integrations).'
      using errcode = '22023';
  end if;

  select * into v_sinv
  from public.sales_invoices
  where id = p_sales_invoice_id and tenant_id = p_tenant_id;

  if not found then
    raise exception 'Sales invoice not found.' using errcode = 'P0002';
  end if;

  if v_sinv.status <> 'posted' or v_sinv.document_type <> 'invoice' then
    raise exception 'لا يمكن إنشاء رابط دفع إلكتروني إلا لفاتورة مبيعات مرحّلة.' using errcode = '22023';
  end if;

  v_remaining := round(v_sinv.grand_total - v_sinv.paid_amount, 4);
  if round(v_remaining, 2) <= 0 then
    raise exception 'الفاتورة مسددة بالكامل بالفعل.' using errcode = '22023';
  end if;

  v_ta_id := coalesce(
    p_treasury_account_id,
    nullif(trim(coalesce(v_integ.public_config->>'default_treasury_account_id', '')), '')::uuid
  );

  if v_ta_id is null or not exists (
    select 1 from public.treasury_accounts ta
    where ta.id = v_ta_id and ta.tenant_id = p_tenant_id and ta.is_active = true
  ) then
    raise exception 'يرجى تحديد حساب خزينة أو بنك افتراضي نشط لتسوية مدفوعات البوابة.'
      using errcode = '22023';
  end if;

  v_token := md5(gen_random_uuid()::text || clock_timestamp()::text)
    || substr(md5(gen_random_uuid()::text), 1, 16);

  insert into public.invoice_payment_links (
    tenant_id, sales_invoice_id, public_token, provider, environment,
    treasury_account_id, amount_requested, currency_code, status, expires_at, created_by
  )
  values (
    p_tenant_id, v_sinv.id, v_token, v_integ.provider, v_integ.environment,
    v_ta_id, v_remaining, coalesce(v_sinv.currency_code, 'EGP'), 'active',
    now() + make_interval(days => greatest(1, least(90, coalesce(p_expires_in_days, 7)))),
    v_actor
  )
  returning * into v_link;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_sinv.branch_id, v_actor, 'tenant', 'sales.payment_link_created',
    'sales_invoice', v_sinv.id,
    jsonb_build_object(
      'link_id', v_link.id,
      'provider', v_link.provider,
      'environment', v_link.environment,
      'amount', v_link.amount_requested
    )
  );

  return v_link;
end;
$$;

revoke all on function public.create_invoice_payment_link(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.create_invoice_payment_link(uuid, uuid, uuid, integer) to authenticated, service_role;

create or replace function public.get_public_invoice_payment_link(p_token text)
returns table (
  link_id uuid,
  status text,
  provider text,
  environment text,
  amount_requested numeric,
  currency_code text,
  expires_at timestamptz,
  paid_at timestamptz,
  payment_method text,
  provider_reference text,
  company_name text,
  legal_name text,
  invoice_number text,
  invoice_date date,
  due_date date,
  customer_name_ar text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_clean_token text := trim(coalesce(p_token, ''));
begin
  if v_clean_token = '' then
    return;
  end if;

  update public.invoice_payment_links ipl
  set status = 'expired'
  where ipl.public_token = v_clean_token
    and ipl.status = 'active'
    and ipl.expires_at <= now();

  return query
  select
    l.id as link_id,
    l.status,
    l.provider,
    l.environment,
    l.amount_requested,
    l.currency_code,
    l.expires_at,
    l.paid_at,
    l.payment_method,
    l.provider_reference,
    t.name as company_name,
    t.legal_name,
    coalesce(si.invoice_number, si.id::text) as invoice_number,
    si.invoice_date,
    si.due_date,
    c.name_ar as customer_name_ar
  from public.invoice_payment_links l
  join public.tenants t on t.id = l.tenant_id
  join public.sales_invoices si on si.id = l.sales_invoice_id and si.tenant_id = l.tenant_id
  join public.customers c on c.id = si.customer_id and c.tenant_id = l.tenant_id
  where l.public_token = v_clean_token
  limit 1;
end;
$$;

revoke all on function public.get_public_invoice_payment_link(text) from public;
grant execute on function public.get_public_invoice_payment_link(text) to anon, authenticated, service_role;

create or replace function public.settle_invoice_payment_link_service(
  p_token text,
  p_payment_method text default 'card',
  p_provider_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_token text := trim(coalesce(p_token, ''));
  v_link public.invoice_payment_links%rowtype;
  v_sinv public.sales_invoices%rowtype;
  v_remaining numeric(18, 4);
  v_settle_amt numeric(18, 4);
  v_actor uuid;
  v_prev_claims text;
  v_ref text;
  v_settle record;
begin
  select * into v_link
  from public.invoice_payment_links
  where public_token = v_clean_token
  for update;

  if not found then
    raise exception 'Payment link not found.' using errcode = 'P0002';
  end if;

  if v_link.status = 'paid' then
    return jsonb_build_object(
      'ok', true,
      'already_paid', true,
      'link_id', v_link.id,
      'voucher_id', v_link.settled_voucher_id,
      'provider_reference', v_link.provider_reference
    );
  end if;

  if v_link.status <> 'active' then
    raise exception 'Payment link is no longer active (%).', v_link.status using errcode = '22023';
  end if;

  if v_link.expires_at <= now() then
    update public.invoice_payment_links set status = 'expired' where id = v_link.id;
    raise exception 'Payment link has expired.' using errcode = '22023';
  end if;

  if v_link.treasury_account_id is null then
    raise exception 'Treasury settlement account missing on payment link.' using errcode = '22023';
  end if;

  select * into v_sinv
  from public.sales_invoices
  where id = v_link.sales_invoice_id and tenant_id = v_link.tenant_id
  for update;

  if not found or v_sinv.status <> 'posted' then
    raise exception 'Target sales invoice is not posted.' using errcode = '22023';
  end if;

  v_remaining := round(v_sinv.grand_total - v_sinv.paid_amount, 4);
  if round(v_remaining, 2) <= 0 then
    update public.invoice_payment_links
    set status = 'paid', paid_at = now(), payment_method = coalesce(p_payment_method, 'card')
    where id = v_link.id;
    return jsonb_build_object('ok', true, 'already_paid', true, 'link_id', v_link.id);
  end if;

  v_settle_amt := least(v_link.amount_requested, v_remaining);

  -- Resolve authorized tenant actor for register_invoice_payment_settlement
  if v_link.created_by is not null and exists (
    select 1
    from public.memberships m
    join public.role_permissions rp on rp.role_id = m.role_id and rp.tenant_id = m.tenant_id
    where m.tenant_id = v_link.tenant_id
      and m.user_id = v_link.created_by
      and m.status = 'active'
      and rp.permission_key = 'treasury.vouchers.post'
  ) then
    v_actor := v_link.created_by;
  else
    select m.user_id into v_actor
    from public.memberships m
    join public.roles r on r.id = m.role_id
    where m.tenant_id = v_link.tenant_id
      and m.status = 'active'
      and r.code in ('tenant_admin', 'chief_accountant')
    order by case when r.code = 'tenant_admin' then 1 else 2 end
    limit 1;
  end if;

  if v_actor is null then
    raise exception 'No authorized active member found to post treasury receipt.' using errcode = '42501';
  end if;

  v_ref := coalesce(
    nullif(trim(coalesce(p_provider_reference, '')), ''),
    'ONLINE-' || upper(substr(v_link.public_token, 1, 8))
  );

  v_prev_claims := current_setting('request.jwt.claims', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_actor::text, 'role', 'authenticated')::text,
    true
  );

  begin
    select * into v_settle
    from public.register_invoice_payment_settlement(
      v_link.tenant_id,
      'sales',
      v_link.sales_invoice_id,
      v_link.treasury_account_id,
      current_date,
      v_settle_amt,
      v_ref,
      format('تحصيل إلكتروني عبر %s (%s)', v_link.provider, coalesce(p_payment_method, 'card'))
    );
  exception when others then
    perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);
    raise;
  end;

  perform set_config('request.jwt.claims', coalesce(v_prev_claims, ''), true);

  update public.invoice_payment_links
  set
    status = 'paid',
    paid_at = now(),
    payment_method = coalesce(nullif(trim(coalesce(p_payment_method, '')), ''), 'card'),
    provider_reference = v_ref,
    settled_voucher_id = v_settle.out_voucher_id
  where id = v_link.id;

  insert into public.integration_dispatch_logs (
    tenant_id, category, provider, environment, recipient, subject,
    entity_type, entity_id, status, response_summary, created_by
  )
  values (
    v_link.tenant_id, 'payment_gateway', v_link.provider, v_link.environment,
    coalesce(v_sinv.invoice_number, v_sinv.id::text),
    format('تحصيل فاتورة مبيعات إلكترونيًا بمبلغ %s %s', v_settle_amt, v_link.currency_code),
    'sales_invoice', v_link.sales_invoice_id, 'delivered',
    jsonb_build_object(
      'voucher_id', v_settle.out_voucher_id,
      'journal_entry_id', v_settle.out_journal_entry_id,
      'provider_reference', v_ref,
      'payment_status', v_settle.out_payment_status
    ),
    v_actor
  );

  return jsonb_build_object(
    'ok', true,
    'already_paid', false,
    'link_id', v_link.id,
    'voucher_id', v_settle.out_voucher_id,
    'journal_entry_id', v_settle.out_journal_entry_id,
    'paid_amount', v_settle.out_paid_amount,
    'balance_due', v_settle.out_balance_due,
    'payment_status', v_settle.out_payment_status,
    'provider_reference', v_ref
  );
end;
$$;

revoke all on function public.settle_invoice_payment_link_service(text, text, text) from public, anon, authenticated;
grant execute on function public.settle_invoice_payment_link_service(text, text, text) to service_role;

create or replace function public.add_document_attachment(
  p_tenant_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_file_name text,
  p_mime_type text default 'application/pdf',
  p_file_size_bytes bigint default 0,
  p_storage_provider text default 'external_url',
  p_storage_path text default null,
  p_external_url text default null,
  p_notes text default null
)
returns public.document_attachments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.document_attachments%rowtype;
begin
  if v_actor is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  insert into public.document_attachments (
    tenant_id, entity_type, entity_id, file_name, mime_type,
    file_size_bytes, storage_provider, storage_path, external_url, notes, uploaded_by
  )
  values (
    p_tenant_id, trim(p_entity_type), p_entity_id, trim(p_file_name),
    coalesce(nullif(trim(coalesce(p_mime_type, '')), ''), 'application/octet-stream'),
    greatest(0, coalesce(p_file_size_bytes, 0)),
    coalesce(nullif(trim(coalesce(p_storage_provider, '')), ''), 'external_url'),
    nullif(trim(coalesce(p_storage_path, '')), ''),
    nullif(trim(coalesce(p_external_url, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''),
    v_actor
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.add_document_attachment(uuid, text, uuid, text, text, bigint, text, text, text, text) from public, anon;
grant execute on function public.add_document_attachment(uuid, text, uuid, text, text, bigint, text, text, text, text) to authenticated, service_role;

create or replace function public.delete_document_attachment(
  p_tenant_id uuid,
  p_attachment_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_actor is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'Unauthorized.' using errcode = '42501';
  end if;

  delete from public.document_attachments
  where id = p_attachment_id and tenant_id = p_tenant_id;

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.delete_document_attachment(uuid, uuid) from public, anon;
grant execute on function public.delete_document_attachment(uuid, uuid) to authenticated, service_role;
