-- =============================================================================
-- MK ERP — Migration 0029: Fix PL/pgSQL ON CONFLICT ambiguity in accept_tenant_invitation
-- =============================================================================
-- Fixes ERROR 42702 (column reference "tenant_id" / "membership_id" is ambiguous)
-- caused by RETURNS TABLE (tenant_id uuid, membership_id uuid) OUT parameters
-- colliding with ON CONFLICT (column_list) targets.

create or replace function public.accept_tenant_invitation(p_raw_token text)
returns table (
  tenant_id uuid,
  membership_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_token text := trim(coalesce(p_raw_token, ''));
  v_token_hash text;
  v_inv public.tenant_invitations%rowtype;
  v_membership_id uuid;
  v_default_branch uuid;
  v_b_id uuid;
  v_full_name text;
begin
  if v_actor is null then
    raise exception 'Authentication required to accept invitation.' using errcode = '42501';
  end if;

  if char_length(v_token) < 16 then
    raise exception 'Invalid invitation token.' using errcode = '22023';
  end if;

  select lower(u.email),
         coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(u.email, '@', 1), 'MK ERP User')
    into v_actor_email, v_full_name
  from auth.users u
  where u.id = v_actor;

  if v_actor_email is null then
    raise exception 'Authenticated user email not found.' using errcode = '42501';
  end if;

  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  select * into v_inv
  from public.tenant_invitations ti
  where ti.token_hash = v_token_hash
  for update;

  if not found then
    raise exception 'Invitation not found or invalid.' using errcode = 'P0002';
  end if;

  if v_inv.status <> 'pending' then
    raise exception 'Invitation is no longer pending (status: %).', v_inv.status using errcode = '22023';
  end if;

  if v_inv.expires_at <= now() then
    update public.tenant_invitations set status = 'expired' where id = v_inv.id;
    raise exception 'Invitation has expired.' using errcode = '22023';
  end if;

  if lower(v_inv.email) <> v_actor_email then
    raise exception 'Invitation belongs to another email address (%).', v_inv.email
      using errcode = '42501';
  end if;

  if not public.is_tenant_writable(v_inv.tenant_id) then
    raise exception 'Target tenant subscription is not active.' using errcode = '42501';
  end if;

  -- Ensure caller profile exists
  insert into public.profiles (id, email, full_name, locale, is_active)
  values (v_actor, v_actor_email, v_full_name, 'ar', true)
  on conflict (id) do nothing;

  v_default_branch := case
    when v_inv.branch_scope = 'assigned' and array_length(v_inv.assigned_branch_ids, 1) > 0
      then v_inv.assigned_branch_ids[1]
    else null
  end;

  insert into public.memberships (
    tenant_id, user_id, role_id, branch_scope, default_branch_id, status, invited_by
  )
  values (
    v_inv.tenant_id, v_actor, v_inv.role_id, v_inv.branch_scope, v_default_branch, 'active', v_inv.invited_by
  )
  on conflict on constraint uq_memberships_tenant_user
  do update set
    role_id = excluded.role_id,
    branch_scope = excluded.branch_scope,
    default_branch_id = excluded.default_branch_id,
    status = 'active',
    updated_at = now()
  returning id into v_membership_id;

  delete from public.membership_branches
  where public.membership_branches.membership_id = v_membership_id;

  if v_inv.branch_scope = 'assigned' then
    foreach v_b_id in array v_inv.assigned_branch_ids loop
      insert into public.membership_branches (tenant_id, membership_id, branch_id)
      values (v_inv.tenant_id, v_membership_id, v_b_id)
      on conflict on constraint membership_branches_pkey do nothing;
    end loop;
  end if;

  update public.profiles
  set default_tenant_id = coalesce(default_tenant_id, v_inv.tenant_id)
  where id = v_actor;

  update public.tenant_invitations
  set status = 'accepted',
      accepted_by = v_actor,
      accepted_at = now()
  where id = v_inv.id;

  insert into public.audit_logs (
    tenant_id, actor_user_id, actor_scope, action, entity_type, entity_id, metadata
  )
  values (
    v_inv.tenant_id, v_actor, 'tenant', 'members.invitation_accepted', 'membership', v_membership_id,
    jsonb_build_object('invitation_id', v_inv.id, 'email', v_inv.email, 'role_id', v_inv.role_id, 'branch_scope', v_inv.branch_scope)
  );

  return query select v_inv.tenant_id, v_membership_id;
end;
$$;

revoke all on function public.accept_tenant_invitation(text) from public, anon;
grant execute on function public.accept_tenant_invitation(text) to authenticated;
