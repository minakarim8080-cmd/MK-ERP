"use client";

import { useErpContext } from "@/components/layout/ErpProvider";

export function useBranch() {
  const { session, isSwitchingContext, switchBranch } = useErpContext();

  return {
    branches: session.branches,
    activeBranchId: session.activeBranchId,
    activeBranch: session.activeBranch,
    canViewAllBranches: session.activeMembership?.branchScope === "all",
    isSwitchingContext,
    switchBranch,
  };
}
