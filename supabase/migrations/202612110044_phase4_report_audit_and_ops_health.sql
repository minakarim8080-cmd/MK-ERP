-- ============================================================================
-- MK ERP — Phase 4 (Step 3C): Employee Expense Claim RPCs
-- ============================================================================

create or replace function public.decide_expense_claim(
  p_claim_id uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_cl record;
  v_sod_enforced boolean := false;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid decision (%). Must be approve or reject.', p_decision using errcode = '22023';
  end if;

  select * into v_cl from public.expense_claims where id = p_claim_id for update;
  if v_cl is null then
    raise exception 'Expense claim not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_cl.tenant_id, 'expenses.approve') then
    raise exception 'Unauthorized: expenses.approve permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_cl.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select coalesce((t.settings ->> 'enforce_segregation_of_duties')::boolean, false)
    into v_sod_enforced
  from public.tenants t where t.id = v_cl.tenant_id;

  if v_sod_enforced and v_cl.claimant_user_id = v_actor then
    raise exception 'Segregation of duties violation: claimant cannot approve/reject their own claim.' using errcode = '42501';
  end if;

  if v_cl.status <> 'submitted' then
    raise exception 'Only submitted expense claims can be decided (current: %).', v_cl.status using errcode = '22023';
  end if;

  if p_decision = 'reject' and (p_reason is null or length(trim(p_reason)) < 3) then
    raise exception 'A clear rejection reason is required.' using errcode = '22023';
  end if;

  perform set_config('mk_erp.expense_claim_internal', 'on', true);
  update public.expense_claims
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      rejection_reason = case when p_decision = 'reject' then trim(p_reason) else null end,
      approved_by = v_actor,
      approved_at = now()
  where id = v_cl.id;
  perform set_config('mk_erp.expense_claim_internal', 'off', true);

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_cl.tenant_id, v_cl.branch_id, v_actor, 'tenant',
    case when p_decision = 'approve' then 'expenses.claim_approved' else 'expenses.claim_rejected' end,
    'expense_claim', v_cl.id,
    jsonb_build_object('total_amount', v_cl.total_amount, 'reason', p_reason)
  );
end;
$$;

revoke all on function public.decide_expense_claim(uuid, text, text) from public, anon;
grant execute on function public.decide_expense_claim(uuid, text, text) to authenticated, service_role;

create or replace function public.post_approved_expense_claim(
  p_claim_id uuid
)
returns table (
  out_claim_id uuid,
  out_claim_number text,
  out_journal_entry_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_cl record;
  v_period record;
  v_fy record;
  v_seq bigint;
  v_jseq bigint;
  v_cl_num text;
  v_je_num text;
  v_je_id uuid;
  v_je_line_no integer := 1;
  v_now timestamptz := now();
begin
  select * into v_cl from public.expense_claims where id = p_claim_id for update;
  if v_cl is null then
    raise exception 'Expense claim not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_cl.tenant_id, 'expenses.post') then
    raise exception 'Unauthorized: expenses.post permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_cl.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_cl.status <> 'approved' then
    raise exception 'Expense claim must be approved before posting (current: %).', v_cl.status using errcode = '22023';
  end if;

  if v_cl.tax_amount > 0 and v_cl.tax_gl_account_id is null then
    raise exception 'Input VAT GL account is required when claim tax_amount > 0.' using errcode = '22023';
  end if;
  if round(v_cl.net_amount + v_cl.tax_amount, 4) <> round(v_cl.total_amount, 4) then
    raise exception 'Claim net_amount + tax_amount must equal total_amount.' using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_cl.tenant_id and v_cl.claim_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Claim date (%) is not within an open fiscal period.', v_cl.claim_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_cl.tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_cl.tenant_id, v_fy.id, 'CLM', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_seq;
  v_cl_num := format('CLM-%s-%s', v_fy.code, lpad(v_seq::text, 6, '0'));

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_cl.tenant_id, v_fy.id, 'JE', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.expense_claim_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_cl.tenant_id, v_period.id, v_je_num, v_cl.claim_date,
    format('استحقاق مطالبة مصروف %s — %s', v_cl_num, v_cl.description), v_cl_num,
    'expenses', 'posted', v_cl.total_amount, v_cl.total_amount,
    v_cl.claimant_user_id, v_cl.approved_by, v_cl.approved_at, v_actor, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, description, debit, credit
  )
  values (
    v_cl.tenant_id, v_je_id, v_je_line_no, v_cl.expense_gl_account_id, v_cl.branch_id, v_cl.cost_center_id,
    v_cl.description, v_cl.net_amount, 0
  );
  v_je_line_no := v_je_line_no + 1;

  if v_cl.tax_amount > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, description, debit, credit
    )
    values (
      v_cl.tenant_id, v_je_id, v_je_line_no, v_cl.tax_gl_account_id, v_cl.branch_id, v_cl.cost_center_id,
      format('ضريبة مدخلات مطالبة %s', v_cl_num), v_cl.tax_amount, 0
    );
    v_je_line_no := v_je_line_no + 1;
  end if;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, description, debit, credit
  )
  values (
    v_cl.tenant_id, v_je_id, v_je_line_no, v_cl.liability_gl_account_id, v_cl.branch_id, v_cl.cost_center_id,
    format('التزام صرف مطالبة %s', v_cl_num), 0, v_cl.total_amount
  );

  update public.expense_claims
  set status = 'posted',
      claim_number = v_cl_num,
      accrual_journal_entry_id = v_je_id,
      posted_by = v_actor,
      posted_at = v_now
  where id = v_cl.id;

  perform set_config('mk_erp.expense_claim_internal', 'off', true);
  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_cl.tenant_id, v_cl.branch_id, v_actor, 'tenant', 'expenses.claim_posted', 'expense_claim', v_cl.id,
    jsonb_build_object('claim_number', v_cl_num, 'journal_entry_id', v_je_id, 'total_amount', v_cl.total_amount)
  );

  return query select v_cl.id, v_cl_num, v_je_id;
end;
$$;

revoke all on function public.post_approved_expense_claim(uuid) from public, anon;
grant execute on function public.post_approved_expense_claim(uuid) to authenticated, service_role;

create or replace function public.reimburse_posted_expense_claim(
  p_claim_id uuid,
  p_treasury_account_id uuid,
  p_payment_date date
)
returns table (
  out_claim_id uuid,
  out_reimbursement_je_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_cl record;
  v_ta record;
  v_period record;
  v_fy record;
  v_jseq bigint;
  v_je_num text;
  v_je_id uuid;
  v_now timestamptz := now();
begin
  select * into v_cl from public.expense_claims where id = p_claim_id for update;
  if v_cl is null then
    raise exception 'Expense claim not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_cl.tenant_id, 'expenses.post') then
    raise exception 'Unauthorized: expenses.post permission is required.' using errcode = '42501';
  end if;
  if not public.is_tenant_writable(v_cl.tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if v_cl.status <> 'posted' or v_cl.reimbursement_journal_entry_id is not null then
    raise exception 'Duplicate or invalid reimbursement prevented (claim status: %).', v_cl.status using errcode = '22023';
  end if;

  select * into v_ta from public.treasury_accounts
  where id = p_treasury_account_id and tenant_id = v_cl.tenant_id and is_active = true;
  if v_ta is null then
    raise exception 'Active treasury account not found.' using errcode = '22023';
  end if;

  select fp.* into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = v_cl.tenant_id and p_payment_date between fp.start_date and fp.end_date
  for share;
  if v_period is null or v_period.status <> 'open' then
    raise exception 'Reimbursement date (%) is not within an open fiscal period.', p_payment_date using errcode = '42501';
  end if;
  select * into v_fy from public.fiscal_years where id = v_period.fiscal_year_id and tenant_id = v_cl.tenant_id;

  insert into public.journal_entry_sequences (tenant_id, fiscal_year_id, prefix, last_number)
  values (v_cl.tenant_id, v_fy.id, 'JE', 1)
  on conflict on constraint uq_journal_sequences_tenant_year_prefix
  do update set last_number = public.journal_entry_sequences.last_number + 1, updated_at = now()
  returning last_number into v_jseq;
  v_je_num := format('JE-%s-%s', v_fy.code, lpad(v_jseq::text, 6, '0'));

  perform set_config('mk_erp.posting_internal', 'on', true);
  perform set_config('mk_erp.expense_claim_internal', 'on', true);

  insert into public.journal_entries (
    tenant_id, fiscal_period_id, entry_number, entry_date, description, reference_number,
    source_module, status, total_debit, total_credit,
    created_by, approved_by, approved_at, posted_by, posted_at
  )
  values (
    v_cl.tenant_id, v_period.id, v_je_num, p_payment_date,
    format('صرف/تسوية مطالبة مصروف %s', v_cl.claim_number), v_cl.claim_number,
    'expenses', 'posted', v_cl.total_amount, v_cl.total_amount,
    v_actor, v_actor, v_now, v_actor, v_now
  )
  returning id into v_je_id;

  insert into public.journal_entry_lines (
    tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id, description, debit, credit
  )
  values
    (v_cl.tenant_id, v_je_id, 1, v_cl.liability_gl_account_id, v_cl.branch_id, v_cl.cost_center_id, format('سداد التزام مطالبة %s', v_cl.claim_number), v_cl.total_amount, 0),
    (v_cl.tenant_id, v_je_id, 2, v_ta.gl_account_id, coalesce(v_cl.branch_id, v_ta.branch_id), v_cl.cost_center_id, format('صرف نقدي/بنكي %s', v_cl.claim_number), 0, v_cl.total_amount);

  update public.expense_claims
  set status = 'reimbursed',
      reimbursement_treasury_account_id = p_treasury_account_id,
      reimbursement_journal_entry_id = v_je_id,
      reimbursed_by = v_actor,
      reimbursed_at = v_now
  where id = v_cl.id;

  perform set_config('mk_erp.expense_claim_internal', 'off', true);
  perform set_config('mk_erp.posting_internal', 'off', true);

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_cl.tenant_id, v_cl.branch_id, v_actor, 'tenant', 'expenses.claim_reimbursed', 'expense_claim', v_cl.id,
    jsonb_build_object('claim_number', v_cl.claim_number, 'reimbursement_je_id', v_je_id, 'treasury_account_id', p_treasury_account_id)
  );

  return query select v_cl.id, v_je_id;
end;
$$;

revoke all on function public.reimburse_posted_expense_claim(uuid, uuid, date) from public, anon;
grant execute on function public.reimburse_posted_expense_claim(uuid, uuid, date) to authenticated, service_role;
