-- ============================================================================
-- MK ERP — Phase 8: Point of Sale (POS)
-- Migration 0020: Terminals, Shifts, Cash Reconciliation & Atomic POS Checkout
-- ============================================================================
-- Standards:
--   * Multi-tenant & branch-scoped terminals linked to Treasury & Inventory.
--   * One active open shift per terminal enforced by partial unique index.
--   * Atomic post_pos_sale() deducts IAS 2 stock (WAC), calculates COGS,
--     enforces terminal discount thresholds, updates customer AR if credit,
--     and posts a balanced double-entry journal entry in a single transaction.
-- ============================================================================

-- 1. Seed POS Permissions
insert into public.permissions (key, module, description, description_ar)
values
  ('pos.access', 'pos', 'Access Point of Sale cashier workspace', 'الدخول إلى شاشة نقاط البيع والكاشير'),
  ('pos.terminals.manage', 'pos', 'Configure POS terminals and GL bindings', 'إدارة نقاط البيع وربطها بالمستودعات والخزائن'),
  ('pos.shifts.manage', 'pos', 'Open and close cashier shifts and reconcile cash', 'فتح وإغلاق ورديات الكاشير وتسوية النقدية'),
  ('pos.checkout', 'pos', 'Process POS sales orders and receipts', 'تنفيذ فواتير ومبيعات نقاط البيع'),
  ('pos.discount.override', 'pos', 'Apply discounts exceeding terminal default limit', 'تجاوز الحد الأقصى للخصم في نقطة البيع'),
  ('pos.void', 'pos', 'Void or reverse POS transactions', 'إلغاء أو عكس حركات نقاط البيع')
on conflict (key) do nothing;

-- 2. POS Terminals (Branch + Warehouse + Treasury + GL Mapping)
create table if not exists public.pos_terminals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid not null,
  warehouse_id uuid not null,
  cash_treasury_account_id uuid not null,
  bank_treasury_account_id uuid,
  sales_gl_account_id uuid not null,
  tax_gl_account_id uuid,
  cogs_gl_account_id uuid not null,
  inventory_gl_account_id uuid not null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  max_discount_percent numeric(6, 2) not null default 10.00
    check (max_discount_percent >= 0 and max_discount_percent <= 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_pos_terminals_tenant_code unique (tenant_id, code),
  constraint uq_pos_terminals_tenant_id unique (tenant_id, id),
  constraint fk_pos_term_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete restrict,
  constraint fk_pos_term_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_pos_term_cash foreign key (tenant_id, cash_treasury_account_id) references public.treasury_accounts(tenant_id, id) on delete restrict,
  constraint fk_pos_term_bank foreign key (tenant_id, bank_treasury_account_id) references public.treasury_accounts(tenant_id, id) on delete restrict,
  constraint fk_pos_term_sales_gl foreign key (tenant_id, sales_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_pos_term_tax_gl foreign key (tenant_id, tax_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_pos_term_cogs_gl foreign key (tenant_id, cogs_gl_account_id) references public.accounts(tenant_id, id) on delete restrict,
  constraint fk_pos_term_inv_gl foreign key (tenant_id, inventory_gl_account_id) references public.accounts(tenant_id, id) on delete restrict
);

create index if not exists idx_pos_terminals_tenant_branch on public.pos_terminals (tenant_id, branch_id, is_active);

create trigger trg_pos_terminals_updated_at
before update on public.pos_terminals
for each row execute function public.set_updated_at();

-- 3. Cashier Shifts & Cash Reconciliation
create table if not exists public.pos_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  terminal_id uuid not null,
  branch_id uuid not null,
  cashier_user_id uuid not null references auth.users(id) on delete restrict,
  shift_number text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  opening_cash numeric(18, 4) not null default 0 check (opening_cash >= 0),
  expected_cash numeric(18, 4),
  counted_cash numeric(18, 4) check (counted_cash is null or counted_cash >= 0),
  cash_variance numeric(18, 4),
  closed_at timestamptz,
  closing_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_pos_shifts_tenant_id unique (tenant_id, id),
  constraint uq_pos_shifts_number unique (tenant_id, shift_number),
  constraint fk_pos_shifts_terminal foreign key (tenant_id, terminal_id) references public.pos_terminals(tenant_id, id) on delete restrict,
  constraint fk_pos_shifts_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete restrict
);

create unique index if not exists uq_pos_shifts_one_open_per_terminal
  on public.pos_shifts (tenant_id, terminal_id)
  where status = 'open';

create index if not exists idx_pos_shifts_tenant_status on public.pos_shifts (tenant_id, status, opened_at desc);

create trigger trg_pos_shifts_updated_at
before update on public.pos_shifts
for each row execute function public.set_updated_at();

-- 4. POS Orders & Lines
create table if not exists public.pos_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  shift_id uuid not null,
  terminal_id uuid not null,
  branch_id uuid not null,
  warehouse_id uuid not null,
  customer_id uuid,
  order_number text not null,
  order_date date not null,
  payment_method text not null check (payment_method in ('cash', 'card', 'mixed', 'credit')),
  cash_paid numeric(18, 4) not null default 0 check (cash_paid >= 0),
  card_paid numeric(18, 4) not null default 0 check (card_paid >= 0),
  credit_amount numeric(18, 4) not null default 0 check (credit_amount >= 0),
  subtotal numeric(18, 4) not null default 0 check (subtotal >= 0),
  discount_total numeric(18, 4) not null default 0 check (discount_total >= 0),
  tax_total numeric(18, 4) not null default 0 check (tax_total >= 0),
  grand_total numeric(18, 4) not null default 0 check (grand_total >= 0),
  total_cogs numeric(18, 4) not null default 0 check (total_cogs >= 0),
  status text not null default 'completed' check (status in ('completed', 'voided')),
  journal_entry_id uuid,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint uq_pos_orders_tenant_id unique (tenant_id, id),
  constraint uq_pos_orders_number unique (tenant_id, order_number),
  constraint fk_pos_orders_shift foreign key (tenant_id, shift_id) references public.pos_shifts(tenant_id, id) on delete restrict,
  constraint fk_pos_orders_terminal foreign key (tenant_id, terminal_id) references public.pos_terminals(tenant_id, id) on delete restrict,
  constraint fk_pos_orders_branch foreign key (tenant_id, branch_id) references public.branches(tenant_id, id) on delete restrict,
  constraint fk_pos_orders_wh foreign key (tenant_id, warehouse_id) references public.warehouses(tenant_id, id) on delete restrict,
  constraint fk_pos_orders_cust foreign key (tenant_id, customer_id) references public.customers(tenant_id, id) on delete restrict,
  constraint fk_pos_orders_je foreign key (tenant_id, journal_entry_id) references public.journal_entries(tenant_id, id) on delete restrict
);

create index if not exists idx_pos_orders_shift on public.pos_orders (tenant_id, shift_id, created_at desc);

create table if not exists public.pos_order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  pos_order_id uuid not null,
  line_number integer not null check (line_number > 0),
  item_id uuid not null,
  qty numeric(18, 4) not null check (qty > 0),
  unit_price numeric(18, 4) not null check (unit_price >= 0),
  discount_amount numeric(18, 4) not null default 0 check (discount_amount >= 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  line_subtotal numeric(18, 4) not null default 0,
  line_tax numeric(18, 4) not null default 0,
  line_total numeric(18, 4) not null default 0,
  cogs_unit_cost numeric(18, 4) not null default 0,
  cogs_total numeric(18, 4) not null default 0,
  constraint uq_pos_order_lines_num unique (pos_order_id, line_number),
  constraint fk_pos_lines_order foreign key (tenant_id, pos_order_id) references public.pos_orders(tenant_id, id) on delete cascade,
  constraint fk_pos_lines_item foreign key (tenant_id, item_id) references public.items(tenant_id, id) on delete restrict
);

-- 5. Enable & Force Strict Multi-Tenant RLS
alter table public.pos_terminals enable row level security;
alter table public.pos_terminals force row level security;
alter table public.pos_shifts enable row level security;
alter table public.pos_shifts force row level security;
alter table public.pos_orders enable row level security;
alter table public.pos_orders force row level security;
alter table public.pos_order_lines enable row level security;
alter table public.pos_order_lines force row level security;

create policy "pos_terminals_select"
  on public.pos_terminals for select to authenticated
  using (
    (
      (public.has_tenant_permission(tenant_id, 'pos.access') or public.has_tenant_permission(tenant_id, 'pos.terminals.manage'))
      and (public.can_access_branch(tenant_id, branch_id) or public.has_tenant_permission(tenant_id, 'pos.terminals.manage'))
    )
    or public.is_platform_admin()
  );

create policy "pos_terminals_manage"
  on public.pos_terminals for all to authenticated
  using (public.has_tenant_permission(tenant_id, 'pos.terminals.manage') or public.is_platform_admin())
  with check (public.has_tenant_permission(tenant_id, 'pos.terminals.manage') or public.is_platform_admin());

create policy "pos_shifts_select"
  on public.pos_shifts for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'pos.access')
    or public.has_tenant_permission(tenant_id, 'pos.shifts.manage')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "pos_orders_select"
  on public.pos_orders for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'pos.access')
    or public.has_tenant_permission(tenant_id, 'sales.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

create policy "pos_order_lines_select"
  on public.pos_order_lines for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'pos.access')
    or public.has_tenant_permission(tenant_id, 'sales.read')
    or public.has_tenant_permission(tenant_id, 'accounting.reports.read')
    or public.is_platform_admin()
  );

-- 6. Atomic RPC: Open Cashier Shift
create or replace function public.open_pos_shift(
  p_tenant_id uuid,
  p_terminal_id uuid,
  p_opening_cash numeric(18, 4) default 0
)
returns table (
  shift_id uuid,
  shift_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_term record;
  v_shift_id uuid;
  v_shift_num text;
begin
  if v_actor_id is null or not (
    public.has_tenant_permission(p_tenant_id, 'pos.shifts.manage')
    or public.has_tenant_permission(p_tenant_id, 'pos.checkout')
  ) then
    raise exception 'Unauthorized: POS shift permission is required.' using errcode = '42501';
  end if;

  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Opening cash cannot be negative.' using errcode = '22023';
  end if;

  select * into v_term
  from public.pos_terminals
  where id = p_terminal_id and tenant_id = p_tenant_id;

  if v_term is null or not v_term.is_active then
    raise exception 'POS terminal not found or inactive.' using errcode = '22023';
  end if;

  if not public.can_access_branch(p_tenant_id, v_term.branch_id) then
    raise exception 'Unauthorized: user does not have access to terminal branch.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.pos_shifts
    where tenant_id = p_tenant_id and terminal_id = p_terminal_id and status = 'open'
  ) then
    raise exception 'An open shift already exists for this POS terminal.' using errcode = '22023';
  end if;

  v_shift_num := format('SHF-%s-%s', to_char(now(), 'YYYYMMDD'), upper(substr(gen_random_uuid()::text, 1, 5)));

  insert into public.pos_shifts (
    tenant_id, terminal_id, branch_id, cashier_user_id, shift_number, status, opening_cash
  )
  values (
    p_tenant_id, p_terminal_id, v_term.branch_id, v_actor_id, v_shift_num, 'open', round(p_opening_cash, 4)
  )
  returning id into v_shift_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_term.branch_id, v_actor_id, 'tenant', 'pos.shift_opened', 'pos_shift', v_shift_id,
    jsonb_build_object('shift_number', v_shift_num, 'terminal_code', v_term.code, 'opening_cash', p_opening_cash)
  );

  return query select v_shift_id, v_shift_num;
end;
$$;

-- 7. Atomic RPC: Post POS Sale (IAS 2 Stock + COGS + IFRS 15 Revenue + VAT + Treasury/AR)
create or replace function public.post_pos_sale(
  p_tenant_id uuid,
  p_shift_id uuid,
  p_order_date date,
  p_payment_method text,
  p_cash_paid numeric(18, 4),
  p_card_paid numeric(18, 4),
  p_customer_id uuid,
  p_lines jsonb,
  p_notes text default null
)
returns table (
  order_id uuid,
  order_number text,
  journal_entry_id uuid,
  grand_total numeric(18, 4),
  total_cogs numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_shift record;
  v_term record;
  v_cash_ta record;
  v_bank_ta record;
  v_cust record;
  v_period record;
  v_fy record;
  v_elem jsonb;
  v_item record;
  v_mov record;
  v_order_id uuid := gen_random_uuid();
  v_order_num text;
  v_je_num text;
  v_je_id uuid;
  v_seq bigint;
  v_jseq bigint;
  v_line_no integer := 0;
  v_je_line_no integer := 1;
  v_qty numeric(18, 4);
  v_price numeric(18, 4);
  v_disc numeric(18, 4);
  v_tax_rate numeric(6, 2);
  v_gross numeric(18, 4);
  v_net numeric(18, 4);
  v_ltax numeric(18, 4);
  v_ltot numeric(18, 4);
  v_subtotal numeric(18, 4) := 0;
  v_discount_total numeric(18, 4) := 0;
  v_tax_total numeric(18, 4) := 0;
  v_grand_total numeric(18, 4) := 0;
  v_total_cogs numeric(18, 4) := 0;
  v_cash numeric(18, 4) := round(coalesce(p_cash_paid, 0), 4);
  v_card numeric(18, 4) := round(coalesce(p_card_paid, 0), 4);
  v_credit numeric(18, 4) := 0;
  v_current_ar numeric(18, 4) := 0;
  v_total_je_debit numeric(18, 4);
  v_now timestamptz := now();
  v_can_override boolean;
  v_prepared_lines jsonb := '[]'::jsonb;
begin
  if v_actor_id is null or not public.has_tenant_permission(p_tenant_id, 'pos.checkout') then
    raise exception 'Unauthorized: pos.checkout permission is required.' using errcode = '42501';
  end if;

  if p_payment_method not in ('cash', 'card', 'mixed', 'credit') then
    raise exception 'Invalid payment method: %', p_payment_method using errcode = '22023';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'POS order must contain at least one item line.' using errcode = '22023';
  end if;

  select * into v_shift from public.pos_shifts where id = p_shift_id and tenant_id = p_tenant_id for update;
  if v_shift is null or v_shift.status <> 'open' then
    raise exception 'POS shift is missing or already closed.' using errcode = '22023';
  end if;

  select * into v_term from public.pos_terminals where id = v_shift.terminal_id and tenant_id = p_tenant_id;
  if v_term is null or not v_term.is_active then
    raise exception 'POS terminal is inactive or missing.' using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id and p_order_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Order date (%) does not fall within an open fiscal period.', p_order_date using errcode = '42501';
  end if;

  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = p_tenant_id;
  v_can_override := public.has_tenant_permission(p_tenant_id, 'pos.discount.override');

  -- Pre-validate lines and calculate order totals
  for v_elem in select * from jsonb_array_elements(p_lines) loop
    v_line_no := v_line_no + 1;
    select * into v_item from public.items
    where id = (v_elem->>'item_id')::uuid and tenant_id = p_tenant_id and is_active = true;

    if v_item is null then
      raise exception 'Item on POS line % not found or inactive.', v_line_no using errcode = '22023';
    end if;

    v_qty := round(coalesce((v_elem->>'qty')::numeric, 0), 4);
    v_price := round(coalesce((v_elem->>'unit_price')::numeric, v_item.default_sale_price), 4);
    v_disc := round(coalesce((v_elem->>'discount_amount')::numeric, 0), 4);
    v_tax_rate := round(coalesce((v_elem->>'tax_rate')::numeric, v_item.default_tax_rate), 2);

    if v_qty <= 0 or v_price < 0 or v_disc < 0 or v_tax_rate < 0 or v_tax_rate > 100 then
      raise exception 'Invalid quantity, price, discount, or tax rate on POS line %.', v_line_no using errcode = '22023';
    end if;

    v_gross := round(v_qty * v_price, 4);
    if v_disc > v_gross then
      raise exception 'Discount cannot exceed line gross amount on line %.', v_line_no using errcode = '22023';
    end if;

    if v_gross > 0 and ((v_disc / v_gross) * 100.0) > v_term.max_discount_percent and not v_can_override then
      raise exception 'Discount exceeds terminal limit (% %%). Override permission required.', v_term.max_discount_percent
        using errcode = '42501';
    end if;

    v_net := round(v_gross - v_disc, 4);
    v_ltax := round(v_net * (v_tax_rate / 100.0), 4);
    v_ltot := round(v_net + v_ltax, 4);

    v_subtotal := v_subtotal + v_net;
    v_discount_total := v_discount_total + v_disc;
    v_tax_total := v_tax_total + v_ltax;
    v_grand_total := v_grand_total + v_ltot;

    v_prepared_lines := v_prepared_lines || jsonb_build_array(jsonb_build_object(
      'line_number', v_line_no,
      'item_id', v_item.id,
      'item_type', v_item.item_type,
      'qty', v_qty,
      'unit_price', v_price,
      'discount_amount', v_disc,
      'tax_rate', v_tax_rate,
      'line_subtotal', v_net,
      'line_tax', v_ltax,
      'line_total', v_ltot
    ));
  end loop;

  if v_grand_total <= 0 then
    raise exception 'POS order grand total must be positive.' using errcode = '22023';
  end if;

  if v_tax_total > 0 and v_term.tax_gl_account_id is null then
    raise exception 'Output VAT GL account must be configured on POS terminal.' using errcode = '22023';
  end if;

  -- Payment validation
  if v_cash < 0 or v_card < 0 then
    raise exception 'Payment amounts cannot be negative.' using errcode = '22023';
  end if;

  if p_payment_method = 'credit' then
    v_credit := round(v_grand_total - v_cash - v_card, 4);
  else
    v_credit := 0;
  end if;

  if (v_cash + v_card + v_credit) <> v_grand_total or v_credit < 0 then
    raise exception 'Payment amounts (% cash + % card + % credit) must equal grand total (%).',
      v_cash, v_card, v_credit, v_grand_total using errcode = '22023';
  end if;

  select * into v_cash_ta from public.treasury_accounts where id = v_term.cash_treasury_account_id and tenant_id = p_tenant_id;
  if v_card > 0 then
    if v_term.bank_treasury_account_id is null then
      raise exception 'Card/POS bank treasury account is not configured on terminal.' using errcode = '22023';
    end if;
    select * into v_bank_ta from public.treasury_accounts where id = v_term.bank_treasury_account_id and tenant_id = p_tenant_id;
  end if;

  if v_credit > 0 then
    if p_customer_id is null then
      raise exception 'Customer selection is required for credit POS sales.' using errcode = '22023';
    end if;
    select * into v_cust from public.customers where id = p_customer_id and tenant_id = p_tenant_id;
    if v_cust is null or v_cust.receivable_gl_account_id is null then
      raise exception 'Customer receivable GL account is missing.' using errcode = '22023';
    end if;
    if v_cust.credit_limit > 0 then
      select coalesce(sum(ple.debit - ple.credit), 0) into v_current_ar
      from public.party_ledger_entries ple
      where ple.tenant_id = p_tenant_id and ple.party_type = 'customer' and ple.customer_id = v_cust.id;
      if (v_current_ar + v_credit) > v_cust.credit_limit then
        raise exception 'Customer credit limit exceeded for POS credit sale.' using errcode = '22023';
      end if;
    end if;
  end if;

  -- Allocate numbers
  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (p_tenant_id, v_fy.id, 'POS', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_order_num := format('POS-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (p_tenant_id, v_fy.id, 'JE', 1)
  on conflict (tenant_id, fiscal_year_id, prefix)
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  -- Execute stock movements & collect COGS
  declare
    v_final_lines jsonb := '[]'::jsonb;
    v_cogs_u numeric(18, 4);
    v_cogs_t numeric(18, 4);
  begin
    for v_elem in select * from jsonb_array_elements(v_prepared_lines) loop
      v_cogs_u := 0;
      v_cogs_t := 0;
      if (v_elem->>'item_type') = 'stocked' then
        select * into v_mov from public._apply_stock_movement(
          p_tenant_id, v_term.warehouse_id, (v_elem->>'item_id')::uuid, p_order_date,
          'sales_issue', (v_elem->>'qty')::numeric, null, 'pos', v_order_id, null, v_order_num, p_notes, v_actor_id
        );
        v_cogs_u := v_mov.effective_unit_cost;
        v_cogs_t := v_mov.effective_total_cost;
        v_total_cogs := v_total_cogs + v_cogs_t;
      end if;
      v_final_lines := v_final_lines || jsonb_build_array(
        v_elem || jsonb_build_object('cogs_unit_cost', v_cogs_u, 'cogs_total', v_cogs_t)
      );
    end loop;

    v_total_je_debit := round(v_grand_total + v_total_cogs, 4);

    perform set_config('mk_erp.posting_internal', 'on', true);

    insert into public.journal_entries (
      tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
      source_module, status, total_debit, total_credit,
      created_by, approved_by, approved_at, posted_by, posted_at
    )
    values (
      p_tenant_id, v_period.id, v_je_num, p_order_date,
      format('مبيعات نقطة بيع %s (%s)', v_order_num, v_term.name_ar), v_order_num,
      'pos', 'posted', v_total_je_debit, v_total_je_debit,
      v_actor_id, v_actor_id, v_now, v_actor_id, v_now
    )
    returning id into v_je_id;

    if v_cash > 0 then
      insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit)
      values (p_tenant_id, v_je_id, v_je_line_no, v_cash_ta.gl_account_id, v_term.branch_id, format('نقدية نقطة بيع %s', v_order_num), v_cash, 0);
      v_je_line_no := v_je_line_no + 1;
    end if;

    if v_card > 0 then
      insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit)
      values (p_tenant_id, v_je_id, v_je_line_no, v_bank_ta.gl_account_id, v_term.branch_id, format('شبكة/بطاقة نقطة بيع %s', v_order_num), v_card, 0);
      v_je_line_no := v_je_line_no + 1;
    end if;

    if v_credit > 0 then
      insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit)
      values (p_tenant_id, v_je_id, v_je_line_no, v_cust.receivable_gl_account_id, v_term.branch_id, format('آجل عميل نقطة بيع %s', v_order_num), v_credit, 0);
      v_je_line_no := v_je_line_no + 1;
    end if;

    insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit)
    values (p_tenant_id, v_je_id, v_je_line_no, v_term.sales_gl_account_id, v_term.branch_id, format('إيراد نقطة بيع %s', v_order_num), 0, v_subtotal);
    v_je_line_no := v_je_line_no + 1;

    if v_tax_total > 0 then
      insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit)
      values (p_tenant_id, v_je_id, v_je_line_no, v_term.tax_gl_account_id, v_term.branch_id, format('ضريبة مبيعات نقطة بيع %s', v_order_num), 0, v_tax_total);
      v_je_line_no := v_je_line_no + 1;
    end if;

    if v_total_cogs > 0 then
      insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_number, account_id, branch_id, description, debit, credit)
      values
        (p_tenant_id, v_je_id, v_je_line_no, v_term.cogs_gl_account_id, v_term.branch_id, format('تكلفة بضاعة مباعة POS %s', v_order_num), v_total_cogs, 0),
        (p_tenant_id, v_je_id, v_je_line_no + 1, v_term.inventory_gl_account_id, v_term.branch_id, format('صرف مخزون POS %s', v_order_num), 0, v_total_cogs);
    end if;

    perform set_config('mk_erp.posting_internal', 'off', true);

    insert into public.pos_orders (
      id, tenant_id, shift_id, terminal_id, branch_id, warehouse_id, customer_id,
      order_number, order_date, payment_method, cash_paid, card_paid, credit_amount,
      subtotal, discount_total, tax_total, grand_total, total_cogs, status, journal_entry_id, notes, created_by
    )
    values (
      v_order_id, p_tenant_id, v_shift.id, v_term.id, v_term.branch_id, v_term.warehouse_id, p_customer_id,
      v_order_num, p_order_date, p_payment_method, v_cash, v_card, v_credit,
      v_subtotal, v_discount_total, v_tax_total, v_grand_total, v_total_cogs, 'completed', v_je_id, p_notes, v_actor_id
    );

    insert into public.pos_order_lines (
      tenant_id, pos_order_id, line_number, item_id, qty, unit_price, discount_amount,
      tax_rate, line_subtotal, line_tax, line_total, cogs_unit_cost, cogs_total
    )
    select
      p_tenant_id, v_order_id, (x->>'line_number')::integer, (x->>'item_id')::uuid,
      (x->>'qty')::numeric, (x->>'unit_price')::numeric, (x->>'discount_amount')::numeric,
      (x->>'tax_rate')::numeric, (x->>'line_subtotal')::numeric, (x->>'line_tax')::numeric,
      (x->>'line_total')::numeric, (x->>'cogs_unit_cost')::numeric, (x->>'cogs_total')::numeric
    from jsonb_array_elements(v_final_lines) x;
  end;

  if v_credit > 0 then
    insert into public.party_ledger_entries (
      tenant_id, party_type, customer_id, branch_id, entry_date, due_date,
      source_type, source_id, journal_entry_id, reference_number, description, debit, credit
    )
    values (
      p_tenant_id, 'customer', p_customer_id, v_term.branch_id,
      p_order_date, p_order_date, 'sales_invoice', v_order_id, v_je_id, v_order_num,
      format('فاتورة نقطة بيع آجلة %s', v_order_num), v_credit, 0
    );
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, v_term.branch_id, v_actor_id, 'tenant', 'pos.order_posted', 'pos_order', v_order_id,
    jsonb_build_object('order_number', v_order_num, 'grand_total', v_grand_total, 'total_cogs', v_total_cogs, 'journal_entry_id', v_je_id)
  );

  return query select v_order_id, v_order_num, v_je_id, v_grand_total, v_total_cogs;
end;
$$;

-- 8. Atomic RPC: Close Shift & Reconcile Cash Drawer
create or replace function public.close_pos_shift(
  p_shift_id uuid,
  p_counted_cash numeric(18, 4),
  p_notes text default null
)
returns table (
  shift_id uuid,
  expected_cash numeric(18, 4),
  counted_cash numeric(18, 4),
  cash_variance numeric(18, 4)
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_shift record;
  v_sales_cash numeric(18, 4) := 0;
  v_expected numeric(18, 4);
  v_variance numeric(18, 4);
begin
  select * into v_shift from public.pos_shifts where id = p_shift_id for update;
  if v_shift is null then
    raise exception 'POS shift not found.' using errcode = 'P0002';
  end if;

  if v_actor_id is null or not (
    public.has_tenant_permission(v_shift.tenant_id, 'pos.shifts.manage')
    or (v_shift.cashier_user_id = v_actor_id and public.has_tenant_permission(v_shift.tenant_id, 'pos.checkout'))
  ) then
    raise exception 'Unauthorized to close this POS shift.' using errcode = '42501';
  end if;

  if v_shift.status <> 'open' then
    raise exception 'POS shift is already closed.' using errcode = '22023';
  end if;

  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'Counted cash cannot be negative.' using errcode = '22023';
  end if;

  select coalesce(sum(o.cash_paid), 0)::numeric(18, 4) into v_sales_cash
  from public.pos_orders o
  where o.shift_id = v_shift.id and o.tenant_id = v_shift.tenant_id and o.status = 'completed';

  v_expected := round(v_shift.opening_cash + v_sales_cash, 4);
  v_variance := round(p_counted_cash - v_expected, 4);

  update public.pos_shifts
  set status = 'closed',
      expected_cash = v_expected,
      counted_cash = round(p_counted_cash, 4),
      cash_variance = v_variance,
      closed_at = now(),
      closing_notes = p_notes
  where id = v_shift.id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_shift.tenant_id, v_shift.branch_id, v_actor_id, 'tenant', 'pos.shift_closed', 'pos_shift', v_shift.id,
    jsonb_build_object('shift_number', v_shift.shift_number, 'expected_cash', v_expected, 'counted_cash', p_counted_cash, 'cash_variance', v_variance)
  );

  return query select v_shift.id, v_expected, round(p_counted_cash, 4), v_variance;
end;
$$;

revoke all on function public.open_pos_shift(uuid, uuid, numeric) from public, anon;
revoke all on function public.post_pos_sale(uuid, uuid, date, text, numeric, numeric, uuid, jsonb, text) from public, anon;
revoke all on function public.close_pos_shift(uuid, numeric, text) from public, anon;

grant execute on function public.open_pos_shift(uuid, uuid, numeric) to authenticated;
grant execute on function public.post_pos_sale(uuid, uuid, date, text, numeric, numeric, uuid, jsonb, text) to authenticated;
grant execute on function public.close_pos_shift(uuid, numeric, text) to authenticated;
