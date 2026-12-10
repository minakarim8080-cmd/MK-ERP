"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  switchBranchAction,
  switchTenantAction,
} from "@/app/actions/context";
import type { ResolvedSessionContext } from "@/types";

interface ErpContextValue {
  session: ResolvedSessionContext;
  isSwitchingContext: boolean;
  switchError: string | null;
  switchTenant: (tenantId: string) => void;
  switchBranch: (branchId: string) => void;
  hasPermission: (permissionKey: string) => boolean;
  isModuleEnabled: (moduleKey?: string) => boolean;
  isSidebarCollapsed: boolean;
  isMobileMenuOpen: boolean;
  toggleSidebarCollapsed: () => void;
  openMobileMenu: () => void;
  closeMobileMenu: () => void;
}

const ErpContext = createContext<ErpContextValue | null>(null);

interface ErpProviderProps {
  initialSession: ResolvedSessionContext;
  children: ReactNode;
}

export function ErpProvider({ initialSession, children }: ErpProviderProps) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [isSwitchingContext, startTransition] = useTransition();

  const toggleSidebarCollapsed = useCallback(() => {
    setIsSidebarCollapsed((prev) => !prev);
  }, []);

  const openMobileMenu = useCallback(() => {
    setIsMobileMenuOpen(true);
  }, []);

  const closeMobileMenu = useCallback(() => {
    setIsMobileMenuOpen(false);
  }, []);

  const switchTenant = useCallback((tenantId: string) => {
    setSwitchError(null);
    startTransition(async () => {
      const result = await switchTenantAction(tenantId);
      if (!result.ok) {
        setSwitchError(result.message);
      }
    });
  }, []);

  const switchBranch = useCallback((branchId: string) => {
    setSwitchError(null);
    startTransition(async () => {
      const result = await switchBranchAction(branchId);
      if (!result.ok) {
        setSwitchError(result.message);
      }
    });
  }, []);

  const hasPermission = useCallback(
    (permissionKey: string) => {
      if (!initialSession.activeMembership) return false;
      return initialSession.activeMembership.permissions.includes(permissionKey);
    },
    [initialSession.activeMembership]
  );

  const isModuleEnabled = useCallback(
    (moduleKey?: string) => {
      if (!moduleKey || !initialSession.activeTenant) return true;
      if (moduleKey === "overview" || moduleKey === "accounting") return true;
      return initialSession.enabledModules.includes(moduleKey);
    },
    [initialSession.activeTenant, initialSession.enabledModules]
  );

  const value = useMemo<ErpContextValue>(
    () => ({
      session: initialSession,
      isSwitchingContext,
      switchError,
      switchTenant,
      switchBranch,
      hasPermission,
      isModuleEnabled,
      isSidebarCollapsed,
      isMobileMenuOpen,
      toggleSidebarCollapsed,
      openMobileMenu,
      closeMobileMenu,
    }),
    [
      initialSession,
      isSwitchingContext,
      switchError,
      switchTenant,
      switchBranch,
      hasPermission,
      isModuleEnabled,
      isSidebarCollapsed,
      isMobileMenuOpen,
      toggleSidebarCollapsed,
      openMobileMenu,
      closeMobileMenu,
    ]
  );

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
}

export function useErpContext(): ErpContextValue {
  const context = useContext(ErpContext);
  if (!context) {
    throw new Error("useErpContext must be used within an ErpProvider.");
  }
  return context;
}
