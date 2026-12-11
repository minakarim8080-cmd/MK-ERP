-- ============================================================================
-- MK ERP — Phase 4 Security Hardening: Revoke Public/Anon Execute on Triggers
-- ============================================================================

revoke all on function public.guard_party_master_integrity() from public, anon, authenticated;
grant execute on function public.guard_party_master_integrity() to postgres, service_role;

revoke all on function public.guard_expense_claim_lifecycle() from public, anon, authenticated;
grant execute on function public.guard_expense_claim_lifecycle() to postgres, service_role;
