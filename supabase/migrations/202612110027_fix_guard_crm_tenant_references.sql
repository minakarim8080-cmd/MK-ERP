-- =============================================================================
-- MK ERP — Fix nested IF evaluation in guard_crm_tenant_references()
-- Avoids accessing new.customer_id when triggered on crm_leads.
-- =============================================================================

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

  if tg_table_name in ('crm_opportunities', 'crm_activities') then
    if new.customer_id is not null then
      if not exists (
        select 1 from public.customers c
        where c.id = new.customer_id and c.tenant_id = new.tenant_id
      ) then
        raise exception 'Customer does not belong to this tenant.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_crm_tenant_references() from public, anon, authenticated;
