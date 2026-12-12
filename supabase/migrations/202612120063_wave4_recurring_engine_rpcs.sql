-- ============================================================================
-- MK ERP — Specialized Modules Wave 4: Recurring Automation Engine RPCs
-- Migration 0063: Upsert Template, Pause/Resume & Idempotent Due Execution
-- ============================================================================

-- 1. Create / Update Recurring Template (Journal Entry or Sales Invoice)
create or replace function public.upsert_recurring_template(
  p_tenant_id uuid,
  p_template_id uuid default null,
  p_branch_id uuid default null,
  p_template_kind text default 'journal_entry',
  p_code text default null,
  p_name_ar text default null,
  p_name_en text default null,
  p_frequency text default 'monthly',
  p_interval_count integer default 1,
  p_start_date date default current_date,
  p_end_date date default null,
  p_auto_post boolean default false,
  p_payload jsonb default '{}'::jsonb,
  p_notes text default null
)
returns public.recurring_templates
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_name_ar text := trim(coalesce(p_name_ar, ''));
  v_name_en text := trim(coalesce(p_name_en, v_name_ar));
  v_lines jsonb;
  v_elem jsonb;
  v_sum_d numeric(18, 4) := 0;
  v_sum_c numeric(18, 4) := 0;
  v_row public.recurring_templates%rowtype;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'automations.manage') then
    raise exception 'Unauthorized: automations.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  if p_branch_id is null or not public.can_access_branch(p_tenant_id, p_branch_id) then
    raise exception 'Unauthorized or missing branch.' using errcode = '42501';
  end if;

  if p_template_kind not in ('journal_entry', 'sales_invoice') then
    raise exception 'Invalid template_kind (%).', p_template_kind using errcode = '22023';
  end if;

  if char_length(v_code) < 2 or char_length(v_name_ar) < 2 then
    raise exception 'Template code and Arabic name are required.' using errcode = '22023';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'End date cannot precede start date.' using errcode = '22023';
  end if;

  v_lines := p_payload -> 'lines';
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'Template payload must contain at least one line.' using errcode = '22023';
  end if;

  if p_template_kind = 'journal_entry' then
    if jsonb_array_length(v_lines) < 2 then
      raise exception 'Recurring journal template requires at least two lines.' using errcode = '22023';
    end if;

    for v_elem in select * from jsonb_array_elements(v_lines) loop
      if not exists (
        select 1 from public.accounts a
        where a.id = (v_elem ->> 'account_id')::uuid
          and a.tenant_id = p_tenant_id and a.is_active = true and a.is_postable = true
      ) then
        raise exception 'Journal template line contains an invalid or inactive GL account.' using errcode = '22023';
      end if;
      v_sum_d := v_sum_d + round(coalesce((v_elem ->> 'debit')::numeric, 0), 4);
      v_sum_c := v_sum_c + round(coalesce((v_elem ->> 'credit')::numeric, 0), 4);
    end loop;

    if v_sum_d <= 0 or round(v_sum_d, 2) <> round(v_sum_c, 2) then
      raise exception 'Recurring journal template must be strictly balanced (debit=% credit=%).', v_sum_d, v_sum_c
        using errcode = '22023';
    end if;
  else
    if not exists (
      select 1 from public.customers c
      where c.id = (p_payload ->> 'customer_id')::uuid and c.tenant_id = p_tenant_id and c.is_active = true
    ) then
      raise exception 'Sales invoice template requires an active customer in tenant.' using errcode = '22023';
    end if;
  end if;

  if p_template_id is null then
    insert into public.recurring_templates (
      tenant_id, branch_id, template_kind, code, name_ar, name_en,
      frequency, interval_count, start_date, next_run_date, end_date,
      auto_post, payload, status, notes, created_by
    )
    values (
      p_tenant_id, p_branch_id, p_template_kind, v_code, v_name_ar, v_name_en,
      coalesce(p_frequency, 'monthly'), greatest(1, least(24, coalesce(p_interval_count, 1))),
      p_start_date, p_start_date, p_end_date,
      coalesce(p_auto_post, false), p_payload, 'active',
      nullif(trim(coalesce(p_notes, '')), ''), v_actor
    )
    returning * into v_row;
  else
    update public.recurring_templates
    set
      branch_id = p_branch_id,
      code = v_code,
      name_ar = v_name_ar,
      name_en = v_name_en,
      frequency = coalesce(p_frequency, frequency),
      interval_count = greatest(1, least(24, coalesce(p_interval_count, interval_count))),
      end_date = p_end_date,
      auto_post = coalesce(p_auto_post, auto_post),
      payload = p_payload,
      notes = nullif(trim(coalesce(p_notes, '')), ''),
      updated_at = now()
    where id = p_template_id and tenant_id = p_tenant_id
    returning * into v_row;

    if not found then
      raise exception 'Recurring template not found.' using errcode = 'P0002';
    end if;
  end if;

  insert into public.audit_logs (
    tenant_id, branch_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    p_tenant_id, p_branch_id, v_actor, 'tenant', 'automations.template_upserted',
    'recurring_template', v_row.id,
    jsonb_build_object('code', v_row.code, 'kind', v_row.template_kind, 'frequency', v_row.frequency)
  );

  return v_row;
end;
$$;

-- 2. Pause / Resume Recurring Template
create or replace function public.toggle_recurring_template_status(
  p_template_id uuid,
  p_status text
)
returns public.recurring_templates
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tpl public.recurring_templates%rowtype;
  v_updated public.recurring_templates%rowtype;
begin
  select * into v_tpl from public.recurring_templates where id = p_template_id for update;
  if not found then
    raise exception 'Recurring template not found.' using errcode = 'P0002';
  end if;

  if v_actor is null or not public.has_tenant_permission(v_tpl.tenant_id, 'automations.manage') then
    raise exception 'Unauthorized: automations.manage permission required.' using errcode = '42501';
  end if;

  if p_status not in ('active', 'paused') then
    raise exception 'Status must be active or paused.' using errcode = '22023';
  end if;

  update public.recurring_templates
  set status = p_status, updated_at = now()
  where id = p_template_id
  returning * into v_updated;

  return v_updated;
end;
$$;

-- 3. Execute Due Recurring Templates Idempotently
create or replace function public.execute_due_recurring_templates(
  p_tenant_id uuid,
  p_as_of_date date default current_date,
  p_template_id uuid default null
)
returns table (
  processed_count integer,
  posted_count integer,
  draft_count integer,
  failed_count integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_base_curr text := 'EGP';
  v_tpl public.recurring_templates%rowtype;
  v_run_date date;
  v_next_date date;
  v_doc_id uuid;
  v_elem jsonb;
  v_line_no integer;
  v_log_status text;
  v_err text;
  v_terms integer;

  v_proc integer := 0;
  v_post integer := 0;
  v_draft integer := 0;
  v_fail integer := 0;
begin
  if v_actor is null or not public.has_tenant_permission(p_tenant_id, 'automations.manage') then
    raise exception 'Unauthorized: automations.manage permission required.' using errcode = '42501';
  end if;

  if not public.is_tenant_writable(p_tenant_id) then
    raise exception 'Tenant subscription is not writable.' using errcode = '42501';
  end if;

  select upper(coalesce(nullif(currency_code, ''), 'EGP')) into v_base_curr
  from public.tenants where id = p_tenant_id;

  for v_tpl in
    select *
    from public.recurring_templates rt
    where rt.tenant_id = p_tenant_id
      and rt.status = 'active'
      and rt.next_run_date <= p_as_of_date
      and (p_template_id is null or rt.id = p_template_id)
      and public.can_access_branch(p_tenant_id, rt.branch_id)
    order by rt.next_run_date asc, rt.code asc
    for update
  loop
    v_run_date := v_tpl.next_run_date;

    -- Idempotency check
    if exists (
      select 1 from public.recurring_execution_logs l
      where l.template_id = v_tpl.id and l.scheduled_date = v_run_date
    ) then
      continue;
    end if;

    v_doc_id := null;
    v_log_status := 'generated_draft';
    v_err := null;

    begin
      if v_tpl.template_kind = 'journal_entry' then
        insert into public.journal_entries (
          tenant_id, entry_date, description, reference_number, source_module, created_by
        )
        values (
          p_tenant_id,
          v_run_date,
          coalesce(nullif(v_tpl.payload ->> 'description', ''), v_tpl.name_ar),
          format('REC-%s-%s', v_tpl.code, to_char(v_run_date, 'YYYYMMDD')),
          'manual',
          v_actor
        )
        returning id into v_doc_id;

        v_line_no := 0;
        for v_elem in select * from jsonb_array_elements(v_tpl.payload -> 'lines') loop
          v_line_no := v_line_no + 1;
          insert into public.journal_entry_lines (
            tenant_id, journal_entry_id, line_number, account_id, branch_id, cost_center_id,
            description, currency_code, exchange_rate, debit, credit, base_debit, base_credit
          )
          values (
            p_tenant_id,
            v_doc_id,
            v_line_no,
            (v_elem ->> 'account_id')::uuid,
            v_tpl.branch_id,
            nullif(v_elem ->> 'cost_center_id', '')::uuid,
            coalesce(nullif(v_elem ->> 'description', ''), v_tpl.name_ar),
            v_base_curr,
            1,
            round(coalesce((v_elem ->> 'debit')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'credit')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'debit')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'credit')::numeric, 0), 4)
          );
        end loop;

        if v_tpl.auto_post and public.has_tenant_permission(p_tenant_id, 'accounting.journals.post') then
          perform public.post_journal_entry(v_doc_id);
          v_log_status := 'auto_posted';
        end if;

      elsif v_tpl.template_kind = 'sales_invoice' then
        v_terms := greatest(0, coalesce((v_tpl.payload ->> 'payment_terms_days')::integer, 30));

        insert into public.sales_invoices (
          tenant_id, document_type, payment_mode, invoice_date, due_date,
          customer_id, branch_id, warehouse_id,
          receivable_gl_account_id, sales_gl_account_id, tax_gl_account_id,
          cogs_gl_account_id, inventory_gl_account_id,
          currency_code, exchange_rate, reference_number, notes, created_by
        )
        values (
          p_tenant_id,
          'invoice',
          coalesce(nullif(v_tpl.payload ->> 'payment_mode', ''), 'credit'),
          v_run_date,
          v_run_date + v_terms,
          (v_tpl.payload ->> 'customer_id')::uuid,
          v_tpl.branch_id,
          nullif(v_tpl.payload ->> 'warehouse_id', '')::uuid,
          (v_tpl.payload ->> 'receivable_gl_account_id')::uuid,
          (v_tpl.payload ->> 'sales_gl_account_id')::uuid,
          nullif(v_tpl.payload ->> 'tax_gl_account_id', '')::uuid,
          nullif(v_tpl.payload ->> 'cogs_gl_account_id', '')::uuid,
          nullif(v_tpl.payload ->> 'inventory_gl_account_id', '')::uuid,
          v_base_curr,
          1,
          format('REC-%s-%s', v_tpl.code, to_char(v_run_date, 'YYYYMMDD')),
          coalesce(nullif(v_tpl.payload ->> 'notes', ''), format('فاتورة متكررة: %s', v_tpl.name_ar)),
          v_actor
        )
        returning id into v_doc_id;

        v_line_no := 0;
        for v_elem in select * from jsonb_array_elements(v_tpl.payload -> 'lines') loop
          v_line_no := v_line_no + 1;
          insert into public.sales_invoice_lines (
            tenant_id, sales_invoice_id, line_number, item_id, description,
            qty, unit_price, discount_amount, tax_rate
          )
          values (
            p_tenant_id,
            v_doc_id,
            v_line_no,
            nullif(v_elem ->> 'item_id', '')::uuid,
            coalesce(nullif(v_elem ->> 'description', ''), v_tpl.name_ar),
            round(coalesce((v_elem ->> 'qty')::numeric, 1), 4),
            round(coalesce((v_elem ->> 'unit_price')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'discount_amount')::numeric, 0), 4),
            round(coalesce((v_elem ->> 'tax_rate')::numeric, 0), 2)
          );
        end loop;

        if v_tpl.auto_post and public.has_tenant_permission(p_tenant_id, 'sales.post') then
          perform * from public.post_sales_invoice(v_doc_id);
          v_log_status := 'auto_posted';
        end if;
      end if;

      v_next_date := case v_tpl.frequency
        when 'weekly' then (v_run_date + (7 * v_tpl.interval_count))
        when 'monthly' then (v_run_date + make_interval(months => v_tpl.interval_count))::date
        when 'quarterly' then (v_run_date + make_interval(months => 3 * v_tpl.interval_count))::date
        when 'yearly' then (v_run_date + make_interval(years => v_tpl.interval_count))::date
        else (v_run_date + make_interval(months => 1))::date
      end;

      insert into public.recurring_execution_logs (
        tenant_id, template_id, scheduled_date, generated_document_type,
        generated_document_id, status, executed_by
      )
      values (
        p_tenant_id, v_tpl.id, v_run_date, v_tpl.template_kind,
        v_doc_id, v_log_status, v_actor
      );

      update public.recurring_templates
      set
        next_run_date = v_next_date,
        runs_count = runs_count + 1,
        last_run_at = now(),
        status = case when end_date is not null and v_next_date > end_date then 'completed' else 'active' end,
        updated_at = now()
      where id = v_tpl.id;

      v_proc := v_proc + 1;
      if v_log_status = 'auto_posted' then
        v_post := v_post + 1;
      else
        v_draft := v_draft + 1;
      end if;

    exception when others then
      v_err := sqlerrm;
      insert into public.recurring_execution_logs (
        tenant_id, template_id, scheduled_date, generated_document_type,
        generated_document_id, status, error_message, executed_by
      )
      values (
        p_tenant_id, v_tpl.id, v_run_date, v_tpl.template_kind,
        null, 'failed', v_err, v_actor
      )
      on conflict (template_id, scheduled_date) do nothing;
      v_fail := v_fail + 1;
    end;
  end loop;

  if v_proc > 0 or v_fail > 0 then
    insert into public.audit_logs (
      tenant_id, actor_user_id, actor_scope, action, entity_type, metadata
    )
    values (
      p_tenant_id, v_actor, 'tenant', 'automations.recurring_executed', 'recurring_template',
      jsonb_build_object('as_of_date', p_as_of_date, 'processed', v_proc, 'posted', v_post, 'drafts', v_draft, 'failed', v_fail)
    );
  end if;

  return query select v_proc, v_post, v_draft, v_fail;
end;
$$;

revoke all on function public.upsert_recurring_template(uuid, uuid, uuid, text, text, text, text, text, integer, date, date, boolean, jsonb, text) from public, anon;
grant execute on function public.upsert_recurring_template(uuid, uuid, uuid, text, text, text, text, text, integer, date, date, boolean, jsonb, text) to authenticated, service_role;

revoke all on function public.toggle_recurring_template_status(uuid, text) from public, anon;
grant execute on function public.toggle_recurring_template_status(uuid, text) to authenticated, service_role;

revoke all on function public.execute_due_recurring_templates(uuid, date, uuid) from public, anon;
grant execute on function public.execute_due_recurring_templates(uuid, date, uuid) to authenticated, service_role;
