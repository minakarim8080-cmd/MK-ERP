-- ============================================================================
-- MK ERP — Phase 4 (Step 3B): Employee Expense Claims Table & Security Guard
-- ============================================================================

create table if not exists public.expense_claims (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  branch_id uuid references public.branches(id),
  cost_center_id uuid references public.cost_centers(id),
  claim_number text,
  claim_date date not null default current_date,
  employee_id uuid references public.employees(id),
  claimant_user_id uuid not null references auth.users(id),
  category_id uuid references public.expense_categories(id),
  expense_gl_account_id uuid not null references public.accounts(id),
  liability_gl_account_id uuid not null references public.accounts(id),
  tax_gl_account_id uuid references public.accounts(id),
  description text not null,
  net_amount numeric(18, 4) not null check (net_amount > 0),
  tax_rate numeric(6, 2) not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  tax_amount numeric(18, 4) not null default 0 check (tax_amount >= 0),
  total_amount numeric(18, 4) not null check (total_amount > 0),
  receipt_reference text,
  attachment_url text,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'posted', 'reimbursed')),
  rejection_reason text,
  accrual_journal_entry_id uuid references public.journal_entries(id),
  reimbursement_treasury_account_id uuid references public.treasury_accounts(id),
  reimbursement_journal_entry_id uuid references public.journal_entries(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  posted_by uuid references auth.users(id),
  posted_at timestamptz,
  reimbursed_by uuid references auth.users(id),
  reimbursed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_expense_claims_updated_at on public.expense_claims;
create trigger trg_expense_claims_updated_at
  before update on public.expense_claims
  for each row execute function public.set_updated_at();

create or replace function public.guard_expense_claim_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_internal boolean := current_setting('mk_erp.expense_claim_internal', true) = 'on';
begin
  if tg_op = 'INSERT' then
    if not v_internal and (
      new.status <> 'submitted'
      or new.accrual_journal_entry_id is not null
      or new.reimbursement_journal_entry_id is not null
    ) then
      raise exception 'Expense claims must start as submitted without journal links.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_internal then
      raise exception 'Direct status updates on expense claims are prohibited. Use approval/posting RPCs.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status <> 'submitted' then
      raise exception 'Approved, rejected, posted, or reimbursed claims cannot be deleted.' using errcode = '42501';
    end if;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_guard_expense_claims on public.expense_claims;
create trigger trg_guard_expense_claims
  before insert or update or delete on public.expense_claims
  for each row execute function public.guard_expense_claim_lifecycle();

alter table public.expense_claims enable row level security;
alter table public.expense_claims force row level security;

create policy exp_claims_select on public.expense_claims
  for select to authenticated
  using (
    public.has_tenant_permission(tenant_id, 'expenses.read')
    or public.has_tenant_permission(tenant_id, 'expenses.claims.manage')
    or public.is_platform_admin()
  );

create policy exp_claims_insert on public.expense_claims
  for insert to authenticated
  with check (
    claimant_user_id = (select auth.uid())
    and (
      public.has_tenant_permission(tenant_id, 'expenses.claims.manage')
      or public.has_tenant_permission(tenant_id, 'expenses.create')
    )
    and (branch_id is null or public.can_access_branch(tenant_id, branch_id))
    and public.is_tenant_writable(tenant_id)
  );

revoke all on table public.expense_claims from public, anon;
grant select, insert on table public.expense_claims to authenticated, service_role;
