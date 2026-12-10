"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ToastContainer } from "@/components/ui/ToastContainer";
import { UiPreferencesProvider } from "@/components/ui/UiPreferencesProvider";
import type { ResolvedSessionContext } from "@/types";
import { Breadcrumbs } from "./Breadcrumbs";
import { ErpProvider } from "./ErpProvider";
import { GlobalSearchModal } from "./GlobalSearchModal";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";

interface ErpShellProps {
  initialSession: ResolvedSessionContext;
  children: ReactNode;
}

export function ErpShell({ initialSession, children }: ErpShellProps) {
  const [searchOpen, setSearchOpen] = useState(false);

  // Global Ctrl+K / Cmd+K shortcut for instant navigation
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <UiPreferencesProvider>
      <ErpProvider initialSession={initialSession}>
        <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <Header onOpenSearch={() => setSearchOpen(true)} />
            <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
              <Breadcrumbs />
              {children}
            </main>
          </div>
        </div>
        <GlobalSearchModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
        />
        <ToastContainer />
      </ErpProvider>
    </UiPreferencesProvider>
  );
}
