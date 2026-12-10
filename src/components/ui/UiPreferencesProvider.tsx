"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { UiLocale } from "@/lib/i18n/dictionary";

export type ThemeMode = "light" | "dark";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: "success" | "error" | "info";
}

interface UiPreferencesContextValue {
  locale: UiLocale;
  theme: ThemeMode;
  pinnedPaths: string[];
  recentPaths: string[];
  toasts: ToastItem[];
  setLocale: (locale: UiLocale) => void;
  toggleLocale: () => void;
  toggleTheme: () => void;
  togglePinPath: (href: string) => void;
  isPinned: (href: string) => boolean;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;
}

const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(
  null
);

const STORAGE_LOCALE_KEY = "mk_erp_ui_locale";
const STORAGE_THEME_KEY = "mk_erp_ui_theme";
const STORAGE_PINS_KEY = "mk_erp_ui_pins";
const STORAGE_RECENT_KEY = "mk_erp_ui_recent";

export function UiPreferencesProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [locale, setLocaleState] = useState<UiLocale>("ar");
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [pinnedPaths, setPinnedPaths] = useState<string[]>([
    "/accounting/journals",
    "/treasury",
  ]);
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Hydrate non-sensitive UI preferences from localStorage on client mount
  useEffect(() => {
    try {
      const savedLocale = window.localStorage.getItem(STORAGE_LOCALE_KEY);
      if (savedLocale === "ar" || savedLocale === "en") {
        setLocaleState(savedLocale);
      }
      const savedTheme = window.localStorage.getItem(STORAGE_THEME_KEY);
      if (savedTheme === "light" || savedTheme === "dark") {
        setTheme(savedTheme);
      }
      const savedPins = window.localStorage.getItem(STORAGE_PINS_KEY);
      if (savedPins) {
        const parsed = JSON.parse(savedPins);
        if (Array.isArray(parsed)) {
          setPinnedPaths(parsed.filter((p): p is string => typeof p === "string"));
        }
      }
      const savedRecent = window.localStorage.getItem(STORAGE_RECENT_KEY);
      if (savedRecent) {
        const parsed = JSON.parse(savedRecent);
        if (Array.isArray(parsed)) {
          setRecentPaths(parsed.filter((p): p is string => typeof p === "string"));
        }
      }
    } catch {
      // Ignore storage read failures in restricted browsers
    }
  }, []);

  // Sync HTML lang/dir attributes with active locale
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
    try {
      window.localStorage.setItem(STORAGE_LOCALE_KEY, locale);
    } catch {
      // ignore
    }
  }, [locale]);

  // Sync HTML dark class with active theme
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      window.localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Track recently visited ERP pages (max 5)
  useEffect(() => {
    if (!pathname || pathname === "/login") return;
    setRecentPaths((prev) => {
      const next = [pathname, ...prev.filter((p) => p !== pathname)].slice(0, 5);
      try {
        window.localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [pathname]);

  const setLocale = useCallback((next: UiLocale) => {
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === "ar" ? "en" : "ar"));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  }, []);

  const togglePinPath = useCallback((href: string) => {
    setPinnedPaths((prev) => {
      const next = prev.includes(href)
        ? prev.filter((p) => p !== href)
        : [href, ...prev].slice(0, 8);
      try {
        window.localStorage.setItem(STORAGE_PINS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const isPinned = useCallback(
    (href: string) => pinnedPaths.includes(href),
    [pinnedPaths]
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, "id">) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev, { ...toast, id }].slice(-4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const value = useMemo<UiPreferencesContextValue>(
    () => ({
      locale,
      theme,
      pinnedPaths,
      recentPaths,
      toasts,
      setLocale,
      toggleLocale,
      toggleTheme,
      togglePinPath,
      isPinned,
      pushToast,
      dismissToast,
    }),
    [
      locale,
      theme,
      pinnedPaths,
      recentPaths,
      toasts,
      setLocale,
      toggleLocale,
      toggleTheme,
      togglePinPath,
      isPinned,
      pushToast,
      dismissToast,
    ]
  );

  return (
    <UiPreferencesContext.Provider value={value}>
      {children}
    </UiPreferencesContext.Provider>
  );
}

export function useUiPreferences(): UiPreferencesContextValue {
  const ctx = useContext(UiPreferencesContext);
  if (!ctx) {
    throw new Error("useUiPreferences must be used within UiPreferencesProvider.");
  }
  return ctx;
}
