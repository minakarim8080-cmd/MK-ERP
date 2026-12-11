-- Migration: 202612110034_fix_eta_sales_invoice_sync_guard.sql
-- Purpose: Allow controlled e_invoice_status / e_invoice_uuid synchronization on
-- posted sales_invoices exclusively from ETA submission RPCs while preserving strict
-- immutability of all financial, accounting, party, and lifecycle status columns.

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

  perform set_config('mk_erp.eta_status_sync', 'on', true);
  update public.sales_invoices
  set e_invoice_status = 'ready'
  where id = p_invoice_id and tenant_id = v_inv.tenant_id;
  perform set_config('mk_erp.eta_status_sync', 'off', true);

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
grant execute on function public.prepare_eta_submission(uuid, text, text) to authenticated, service_role;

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

  perform set_config('mk_erp.eta_status_sync', 'on', true);
  update public.sales_invoices
  set e_invoice_status = p_status,
      e_invoice_uuid = coalesce(nullif(trim(coalesce(p_eta_document_uuid, '')), ''), e_invoice_uuid)
  where id = v_sub.sales_invoice_id and tenant_id = v_sub.tenant_id;
  perform set_config('mk_erp.eta_status_sync', 'off', true);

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
grant execute on function public.record_eta_submission_outcome(uuid, text, text, text, text, text, jsonb) to authenticated, service_role;
