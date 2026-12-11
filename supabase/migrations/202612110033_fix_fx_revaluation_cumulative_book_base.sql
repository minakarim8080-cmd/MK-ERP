-- =============================================================================
-- MK ERP — Migration 0033: Include Prior FX Revaluation Runs in Book Base Balance
-- =============================================================================

create or replace function public.post_fx_revaluation_entry(
  p_tenant_id uuid,
  p_as_of_date date,
  p_currency_code text,
  p_closing_rate numeric,
  p_monetary_gl_account_id uuid,
  p_fx_gain_gl_account_id uuid,
  p_fx_loss_gl_account_id uuid,
  p_branch_id uuid default null,
  p_notes text default null
)
returns table (
  run_id uuid,
  out_journal_entry_id uuid,
  net_fx_difference numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_curr text := upper(trim(coalesce(p_currency_code, '')));
  v_base_curr text;
  v_period record;
  v_foreign_bal numeric(18, 4) := 0;
  v_book_base numeric(18, 4) := 0;
  v_revalued_base numeric(18, 4) := 0;
  v_diff numeric(18, 4) := 0;
  v_abs_diff numeric(18, 4) := 0;
  v_je_id uuid;
  v_run_id uuid;
  v_acc_check integer;
begin
  if v_actor is null
     or not public.has_tenant_permission(p_tenant_id, 'accounting.fx.manage')
     or not public.has_tenant_permission(p_tenant_id, 'accounting.journals.post') then
    raise exception 'Unauthorized: accounting.fx.manage and accounting.journals.post are required.'
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_closing_rate is null or p_closing_rate <= 0 then
    raise exception 'Closing exchange rate must be positive.' using errcode = '22023';
  end if;

  select upper(currency_code) into v_base_curr
  from public.tenants where id = p_tenant_id;

  if v_base_curr is null or v_curr = '' or v_curr = v_base_curr then
    raise exception 'FX revaluation requires a foreign currency different from base currency (%).', v_base_curr
      using errcode = '22023';
  end if;

  if p_branch_id is not null and not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized branch scope.' using errcode = '42501';
  end if;

  select * into v_period
  from public.fiscal_periods fp
  where fp.tenant_id = p_tenant_id
    and p_as_of_date between fp.start_date and fp.end_date
  for share;

  if v_period is null or v_period.status <> 'open' then
    raise exception 'Revaluation date (%) is not inside an open fiscal period.', p_as_of_date
      using errcode = '42501';
  end if;

  select count(*) into v_acc_check
  from public.accounts a
  where a.tenant_id = p_tenant_id
    and a.id in (p_monetary_gl_account_id, p_fx_gain_gl_account_id, p_fx_loss_gl_account_id)
    and a.is_active = true
    and a.is_postable = true;

  if v_acc_check <> (
    select count(distinct x) from unnest(array[p_monetary_gl_account_id, p_fx_gain_gl_account_id, p_fx_loss_gl_account_id]) x
  ) then
    raise exception 'All FX revaluation GL accounts must exist, belong to the tenant, and be active postable accounts.'
      using errcode = '22023';
  end if;

  -- Sum open foreign-currency balance AND cumulative functional book balance
  -- (including prior posted fx_revaluation_runs for the same currency & account).
  select
    coalesce(sum(
      case when upper(jel.currency_code) = v_curr then (jel.debit - jel.credit) else 0 end
    ), 0),
    coalesce(sum(
      case
        when upper(jel.currency_code) = v_curr
          or exists (
            select 1 from public.fx_revaluation_runs r
            where r.tenant_id = p_tenant_id
              and r.journal_entry_id = je.id
              and upper(r.currency_code) = v_curr
              and r.monetary_gl_account_id = p_monetary_gl_account_id
          )
        then (jel.base_debit - jel.base_credit)
        else 0
      end
    ), 0)
  into v_foreign_bal, v_book_base
  from public.journal_entry_lines jel
  join public.journal_entries je
    on je.id = jel.journal_entry_id and je.tenant_id = jel.tenant_id
  where jel.tenant_id = p_tenant_id
    and jel.account_id = p_monetary_gl_account_id
    and je.status = 'posted'
    and je.entry_date <= p_as_of_date
    and (p_branch_id is null or jel.branch_id = p_branch_id);

  v_revalued_base := round((v_foreign_bal * p_closing_rate)::numeric, 2);
  v_diff := round((v_revalued_base - v_book_base)::numeric, 2);

  if v_diff = 0 then
    raise exception 'No unrealized FX difference to post for currency % as of % (Book = Revalued = %).',
      v_curr, p_as_of_date, v_book_base
      using errcode = '22023';
  end if;

  v_abs_diff := abs(v_diff);

  insert into public.journal_entries (
    tenant_id, entry_date, description, reference_number, source_module, created_by
  )
  values (
    p_tenant_id,
    p_as_of_date,
    format('إعادة تقييم عملة أجنبية (%s @ %s)', v_curr, p_closing_rate),
    format('FX-REVAL-%s-%s', v_curr, to_char(p_as_of_date, 'YYYYMMDD')),
    'fx_revaluation',
    v_actor
  )
  returning id into v_je_id;

  if v_diff > 0 then
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values
      (p_tenant_id, v_je_id, 1, p_monetary_gl_account_id, p_branch_id,
       format('ربح تقييم عملة %s', v_curr), v_base_curr, 1, v_abs_diff, 0, v_abs_diff, 0),
      (p_tenant_id, v_je_id, 2, p_fx_gain_gl_account_id, p_branch_id,
       format('ربح فروق إعادة تقييم %s', v_curr), v_base_curr, 1, 0, v_abs_diff, 0, v_abs_diff);
  else
    insert into public.journal_entry_lines (
      tenant_id, journal_entry_id, line_number, account_id, branch_id,
      description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
    )
    values
      (p_tenant_id, v_je_id, 1, p_fx_loss_gl_account_id, p_branch_id,
       format('خسارة فروق إعادة تقييم %s', v_curr), v_base_curr, 1, v_abs_diff, 0, v_abs_diff, 0),
      (p_tenant_id, v_je_id, 2, p_monetary_gl_account_id, p_branch_id,
       format('خسارة تقييم عملة %s', v_curr), v_base_curr, 1, 0, v_abs_diff, 0, v_abs_diff);
  end if;

  perform public.post_journal_entry(v_je_id);

  insert into public.fx_revaluation_runs (
    tenant_id, branch_id, as_of_date, currency_code, closing_rate,
    monetary_gl_account_id, fx_gain_gl_account_id, fx_loss_gl_account_id,
    foreign_balance, book_base_balance, revalued_base_balance, net_fx_difference,
    journal_entry_id, notes, created_by
  )
  values (
    p_tenant_id, p_branch_id, p_as_of_date, v_curr, p_closing_rate,
    p_monetary_gl_account_id, p_fx_gain_gl_account_id, p_fx_loss_gl_account_id,
    v_foreign_bal, v_book_base, v_revalued_base, v_diff,
    v_je_id, nullif(trim(coalesce(p_notes, '')), ''), v_actor
  )
  returning id into v_run_id;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'accounting.fx_revalued', 'fx_revaluation_run', v_run_id,
    jsonb_build_object(
      'currency_code', v_curr, 'as_of_date', p_as_of_date,
      'closing_rate', p_closing_rate, 'net_fx_difference', v_diff,
      'journal_entry_id', v_je_id
    )
  );

  return query select v_run_id, v_je_id, v_diff;
end;
$$;

revoke all on function public.post_fx_revaluation_entry(uuid, date, text, numeric, uuid, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.post_fx_revaluation_entry(uuid, date, text, numeric, uuid, uuid, uuid, uuid, text) to authenticated;
