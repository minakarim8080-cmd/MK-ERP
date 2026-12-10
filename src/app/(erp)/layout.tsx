import type { ReactNode } from "react";
import { ErpShell } from "@/components/layout/ErpShell";
import { getSessionContext } from "@/lib/auth/session-context";

export const dynamic = "force-dynamic";

export default async function ErpLayout({ children }: { children: ReactNode }) {
  const session = await getSessionContext();
  return <ErpShell initialSession={session}>{children}</ErpShell>;
}
