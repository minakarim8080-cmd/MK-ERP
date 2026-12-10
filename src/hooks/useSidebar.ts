"use client";

import { useErpContext } from "@/components/layout/ErpProvider";

export function useSidebar() {
  const {
    isSidebarCollapsed,
    isMobileMenuOpen,
    toggleSidebarCollapsed,
    openMobileMenu,
    closeMobileMenu,
  } = useErpContext();

  return {
    isSidebarCollapsed,
    isMobileMenuOpen,
    toggleSidebarCollapsed,
    openMobileMenu,
    closeMobileMenu,
  };
}
