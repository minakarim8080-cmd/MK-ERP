-- ============================================================================
-- MK ERP — MIGRATION 0073: PRE-DEMO PROVIDER DEFAULTS & COMPLIANCE CONTROLS
-- Safe, idempotent, preserves accounting audit trail and RLS enforcement.
-- ============================================================================

-- 1. Remove placeholder phone / personal email defaults from platform_provider_profile
alter table if exists public.platform_provider_profile
  alter column support_phone drop not null,
  alter column support_phone set default null,
  alter column support_email set default 'info@mshubdigital.com',
  alter column designer_name_ar set default 'فريق هندسة النظم — MS.HUB Digital',
  alter column designer_title_ar set default 'هندسة وتطوير نظم تخطيط موارد المؤسسات والذكاء الاصطناعي';

update public.platform_provider_profile
set
  designer_name_ar = case
    when designer_name_ar like 'مينا بهاء%' then 'فريق هندسة النظم — MS.HUB Digital'
    else designer_name_ar
  end,
  designer_title_ar = case
    when designer_title_ar = 'مؤسس ومصمم معمارية نظم ERP والذكاء الاصطناعي'
      then 'هندسة وتطوير نظم تخطيط موارد المؤسسات والذكاء الاصطناعي'
    else designer_title_ar
  end,
  support_email = case
    when lower(support_email) = 'minakarim8080@gmail.com' then 'info@mshubdigital.com'
    else support_email
  end,
  support_phone = case
    when support_phone in ('+20 100 000 0000', '+201000000000', '') then null
    else support_phone
  end,
  updated_at = now()
where id = 1;

-- 2. Backfill any unlinked tax_rates GL accounts to standard 223100 / 124100 if present
update public.tax_rates tr
set
  output_tax_gl_account_id = coalesce(
    tr.output_tax_gl_account_id,
    (
      select a.id
      from public.accounts a
      where a.tenant_id = tr.tenant_id
        and a.account_code in ('223100', '2201')
        and a.is_postable = true
      order by a.account_code
      limit 1
    )
  ),
  input_tax_gl_account_id = coalesce(
    tr.input_tax_gl_account_id,
    (
      select a.id
      from public.accounts a
      where a.tenant_id = tr.tenant_id
        and a.account_code in ('124100', '1401')
        and a.is_postable = true
      order by a.account_code
      limit 1
    )
  )
where tr.output_tax_gl_account_id is null
   or tr.input_tax_gl_account_id is null;
