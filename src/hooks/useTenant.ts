"use client";

import { useErpContext } from "@/components/layout/ErpProvider";

export function useTenant() {
  const {
    session,
    isSwitchingContext,
    switchError,
    switchTenant,
    hasPermission,
  } = useErpContext();

  return {
    isConfigured: session.isConfigured,
    isAuthenticated: session.isAuthenticated,
    user: session.user,
    isPlatformAdmin: session.isPlatformAdmin,
    platformAdminRole: session.platformAdminRole,
    memberships: session.memberships,
    activeMembership: session.activeMembership,
    activeTenant: session.activeTenant,
    isSwitchingContext,
    switchError,
    switchTenant,
    hasPermission,
  };
}
