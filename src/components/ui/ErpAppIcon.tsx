import { cn } from "@/lib/utils";

export type ErpAppKey =
  | "accounting"
  | "invoicing"
  | "crm"
  | "subscriptions"
  | "pos"
  | "purchases"
  | "inventory"
  | "manufacturing"
  | "maintenance"
  | "quality"
  | "treasury"
  | "expenses"
  | "assets"
  | "hr"
  | "payroll"
  | "projects"
  | "timesheets"
  | "support"
  | "marketing"
  | "documents"
  | "knowledge"
  | "esign"
  | "ai"
  | "reports"
  | "analytics"
  | "alerts"
  | "field_ops"
  | "automations"
  | "settings"
  | "about_mshub";

export type ErpAppIconSize = "xs" | "sm" | "md" | "lg" | "xl";

const TILE_SIZES: Record<ErpAppIconSize, string> = {
  xs: "h-7 w-7 rounded-xl p-1",
  sm: "h-9 w-9 rounded-xl p-1",
  md: "h-[52px] w-[52px] rounded-2xl p-1.5",
  lg: "h-[74px] w-[74px] rounded-[22px] p-2.5",
  xl: "h-20 w-20 rounded-3xl p-3",
};

const BARE_SIZES: Record<ErpAppIconSize, string> = {
  xs: "h-5 w-5",
  sm: "h-6 w-6",
  md: "h-9 w-9",
  lg: "h-12 w-12",
  xl: "h-14 w-14",
};

interface TonePalette {
  from: string;
  to: string;
  glyphFrom: string;
  glyphTo: string;
  spark: string;
}

const APP_TONES: Record<ErpAppKey, TonePalette> = {
  accounting: {
    from: "#2563EB",
    to: "#4F46E5",
    glyphFrom: "#1E40AF",
    glyphTo: "#2563EB",
    spark: "#10B981",
  },
  invoicing: {
    from: "#1D4ED8",
    to: "#0EA5E9",
    glyphFrom: "#1E3A8A",
    glyphTo: "#2563EB",
    spark: "#10B981",
  },
  esign: {
    from: "#2563EB",
    to: "#06B6D4",
    glyphFrom: "#0F172A",
    glyphTo: "#1D4ED8",
    spark: "#10B981",
  },
  treasury: {
    from: "#059669",
    to: "#10B981",
    glyphFrom: "#065F46",
    glyphTo: "#059669",
    spark: "#38BDF8",
  },
  subscriptions: {
    from: "#10B981",
    to: "#0284C7",
    glyphFrom: "#047857",
    glyphTo: "#0D9488",
    spark: "#FBBF24",
  },
  payroll: {
    from: "#059669",
    to: "#2563EB",
    glyphFrom: "#065F46",
    glyphTo: "#059669",
    spark: "#F59E0B",
  },
  quality: {
    from: "#10B981",
    to: "#14B8A6",
    glyphFrom: "#065F46",
    glyphTo: "#059669",
    spark: "#FBBF24",
  },
  ai: {
    from: "#4F46E5",
    to: "#7C3AED",
    glyphFrom: "#3730A3",
    glyphTo: "#6D28D9",
    spark: "#34D399",
  },
  crm: {
    from: "#4F46E5",
    to: "#2563EB",
    glyphFrom: "#312E81",
    glyphTo: "#4F46E5",
    spark: "#10B981",
  },
  projects: {
    from: "#6366F1",
    to: "#0EA5E9",
    glyphFrom: "#3730A3",
    glyphTo: "#4F46E5",
    spark: "#10B981",
  },
  knowledge: {
    from: "#7C3AED",
    to: "#EC4899",
    glyphFrom: "#5B21B6",
    glyphTo: "#7C3AED",
    spark: "#38BDF8",
  },
  pos: {
    from: "#0284C7",
    to: "#06B6D4",
    glyphFrom: "#0369A1",
    glyphTo: "#0284C7",
    spark: "#10B981",
  },
  support: {
    from: "#0EA5E9",
    to: "#2563EB",
    glyphFrom: "#0369A1",
    glyphTo: "#0284C7",
    spark: "#34D399",
  },
  documents: {
    from: "#0284C7",
    to: "#6366F1",
    glyphFrom: "#1E40AF",
    glyphTo: "#0284C7",
    spark: "#FBBF24",
  },
  timesheets: {
    from: "#06B6D4",
    to: "#2563EB",
    glyphFrom: "#0F172A",
    glyphTo: "#0284C7",
    spark: "#F59E0B",
  },
  inventory: {
    from: "#D97706",
    to: "#F59E0B",
    glyphFrom: "#B45309",
    glyphTo: "#D97706",
    spark: "#2563EB",
  },
  purchases: {
    from: "#EA580C",
    to: "#F59E0B",
    glyphFrom: "#9A3412",
    glyphTo: "#EA580C",
    spark: "#38BDF8",
  },
  assets: {
    from: "#D97706",
    to: "#2563EB",
    glyphFrom: "#1E3A8A",
    glyphTo: "#D97706",
    spark: "#10B981",
  },
  automations: {
    from: "#F59E0B",
    to: "#6366F1",
    glyphFrom: "#3730A3",
    glyphTo: "#4F46E5",
    spark: "#F59E0B",
  },
  manufacturing: {
    from: "#1E40AF",
    to: "#0EA5E9",
    glyphFrom: "#0F172A",
    glyphTo: "#1E40AF",
    spark: "#F59E0B",
  },
  maintenance: {
    from: "#334155",
    to: "#2563EB",
    glyphFrom: "#0F172A",
    glyphTo: "#334155",
    spark: "#38BDF8",
  },
  expenses: {
    from: "#E11D48",
    to: "#F97316",
    glyphFrom: "#9F1239",
    glyphTo: "#E11D48",
    spark: "#FBBF24",
  },
  marketing: {
    from: "#F43F5E",
    to: "#FB7185",
    glyphFrom: "#BE123C",
    glyphTo: "#F43F5E",
    spark: "#38BDF8",
  },
  reports: {
    from: "#2563EB",
    to: "#10B981",
    glyphFrom: "#1E3A8A",
    glyphTo: "#2563EB",
    spark: "#10B981",
  },
  analytics: {
    from: "#1D4ED8",
    to: "#06B6D4",
    glyphFrom: "#1E3A8A",
    glyphTo: "#0284C7",
    spark: "#10B981",
  },
  alerts: {
    from: "#F59E0B",
    to: "#E11D48",
    glyphFrom: "#B45309",
    glyphTo: "#E11D48",
    spark: "#38BDF8",
  },
  field_ops: {
    from: "#059669",
    to: "#2563EB",
    glyphFrom: "#065F46",
    glyphTo: "#1D4ED8",
    spark: "#10B981",
  },
  hr: {
    from: "#4F46E5",
    to: "#EC4899",
    glyphFrom: "#312E81",
    glyphTo: "#4F46E5",
    spark: "#34D399",
  },
  settings: {
    from: "#1E293B",
    to: "#2563EB",
    glyphFrom: "#0F172A",
    glyphTo: "#334155",
    spark: "#10B981",
  },
  about_mshub: {
    from: "#185ADB",
    to: "#F06A4E",
    glyphFrom: "#163A9E",
    glyphTo: "#185ADB",
    spark: "#F06A4E",
  },
};

function renderForegroundGlyph(
  app: ErpAppKey,
  fgUrl: string,
  spark: string
) {
  switch (app) {
    case "accounting":
      return (
        <>
          {/* Precision equilibrium beam & dual ledger pillars */}
          <rect x="16" y="21" width="22" height="3.2" rx="1.6" fill={fgUrl} />
          <rect x="17" y="26.5" width="7" height="12.5" rx="2.5" fill={fgUrl} opacity="0.9" />
          <rect x="30" y="29.5" width="7" height="9.5" rx="2.5" fill={spark} />
          <circle cx="27" cy="22.6" r="3" fill={spark} />
        </>
      );

    case "invoicing":
      return (
        <>
          <rect x="16" y="20" width="15" height="3.2" rx="1.6" fill={fgUrl} />
          <rect x="16" y="26.5" width="11" height="3" rx="1.5" fill={fgUrl} opacity="0.65" />
          <rect x="16" y="32.5" width="8" height="3" rx="1.5" fill={fgUrl} opacity="0.45" />
          <circle cx="34.5" cy="33.5" r="6.5" fill={spark} />
          <path
            d="M31.8 33.5L33.7 35.4L37.4 31.6"
            stroke="white"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case "crm":
      return (
        <>
          <line x1="27" y1="30" x2="18.5" y2="23" stroke={fgUrl} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="27" y1="30" x2="36" y2="22" stroke={spark} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="27" cy="31" r="5.2" fill={fgUrl} />
          <circle cx="18" cy="22.5" r="3.4" fill={fgUrl} opacity="0.72" />
          <circle cx="36.5" cy="21.5" r="4" fill={spark} />
        </>
      );

    case "subscriptions":
      return (
        <>
          <path
            d="M17.5 30C17.5 25.5 21 23.5 24.5 26.8L29.5 31.4C33 34.7 36.5 32.7 36.5 28.2C36.5 24.5 33.2 22.8 30 25.4"
            stroke={fgUrl}
            strokeWidth="3.8"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M24 31.6C21 34.4 17.5 33 17.5 30"
            stroke={spark}
            strokeWidth="3.8"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="35.5" cy="22.5" r="3.2" fill={spark} />
        </>
      );

    case "pos":
      return (
        <>
          <rect x="15" y="23" width="22" height="15" rx="3.5" fill={fgUrl} />
          <rect x="18" y="28" width="6" height="4.5" rx="1.2" fill="#FBBF24" />
          <path
            d="M31 20C34.5 20.5 37.5 23.5 38 27"
            stroke={spark}
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M31 24C32.8 24.4 34 25.6 34.4 27.4"
            stroke="white"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case "purchases":
      return (
        <>
          <polygon points="27,18 37,23.5 27,29 17,23.5" fill={fgUrl} opacity="0.82" />
          <polygon points="17,23.5 27,29 27,40 17,34.5" fill={fgUrl} />
          <polygon points="37,23.5 27,29 27,40 37,34.5" fill={spark} />
        </>
      );

    case "inventory":
      return (
        <>
          <rect x="16" y="21" width="9.5" height="9.5" rx="2.5" fill={fgUrl} />
          <rect x="28.5" y="21" width="9.5" height="9.5" rx="2.5" fill={fgUrl} opacity="0.72" />
          <rect x="16" y="33" width="9.5" height="6.5" rx="2" fill={fgUrl} opacity="0.65" />
          <rect x="28.5" y="33" width="9.5" height="6.5" rx="2" fill={spark} />
        </>
      );

    case "manufacturing":
      return (
        <>
          <circle cx="27" cy="29.5" r="8.5" stroke={fgUrl} strokeWidth="4.2" strokeDasharray="4.5 2.6" />
          <circle cx="27" cy="29.5" r="3.8" fill={spark} />
          <circle cx="36" cy="20.5" r="3" fill={spark} />
        </>
      );

    case "maintenance":
      return (
        <>
          <path
            d="M16.5 34A11.5 11.5 0 0 1 37.5 34"
            stroke={fgUrl}
            strokeWidth="3.6"
            strokeLinecap="round"
            fill="none"
          />
          <line x1="27" y1="34" x2="34.5" y2="24" stroke={spark} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="27" cy="34" r="3.4" fill={fgUrl} />
        </>
      );

    case "quality":
      return (
        <>
          <path
            d="M27 18L36.5 22V29.5C36.5 34.8 32.3 38.8 27 40.5C21.7 38.8 17.5 34.8 17.5 29.5V22L27 18Z"
            fill={fgUrl}
          />
          <path
            d="M22.8 29.2L25.8 32.2L31.8 26"
            stroke={spark}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      );

    case "treasury":
      return (
        <>
          <circle cx="27" cy="29.5" r="10.5" stroke={fgUrl} strokeWidth="3.2" fill="none" />
          <circle cx="27" cy="29.5" r="4.2" fill={spark} />
          <line x1="27" y1="19" x2="27" y2="23" stroke={fgUrl} strokeWidth="2.6" strokeLinecap="round" />
          <line x1="27" y1="36" x2="27" y2="40" stroke={fgUrl} strokeWidth="2.6" strokeLinecap="round" />
          <line x1="16.5" y1="29.5" x2="20.5" y2="29.5" stroke={fgUrl} strokeWidth="2.6" strokeLinecap="round" />
          <line x1="33.5" y1="29.5" x2="37.5" y2="29.5" stroke={fgUrl} strokeWidth="2.6" strokeLinecap="round" />
        </>
      );

    case "expenses":
      return (
        <>
          <rect x="15.5" y="21.5" width="23" height="16" rx="3.5" fill={fgUrl} />
          <rect x="15.5" y="25.5" width="23" height="3.2" fill="white" fillOpacity="0.45" />
          <circle cx="32.5" cy="33" r="3" fill={spark} />
          <rect x="19" y="32" width="8" height="2.4" rx="1.2" fill="white" fillOpacity="0.85" />
        </>
      );

    case "assets":
      return (
        <>
          <rect x="16.5" y="30" width="5" height="9" rx="1.5" fill={fgUrl} opacity="0.7" />
          <rect x="24.5" y="25" width="5" height="14" rx="1.5" fill={fgUrl} />
          <rect x="32.5" y="20" width="5" height="19" rx="1.5" fill={spark} />
        </>
      );

    case "hr":
      return (
        <>
          <circle cx="27" cy="23.5" r="4.6" fill={fgUrl} />
          <path d="M17.5 39C17.5 33.8 21.7 30 27 30C32.3 30 36.5 33.8 36.5 39H17.5Z" fill={fgUrl} />
          <circle cx="36" cy="22.5" r="3" fill={spark} />
        </>
      );

    case "payroll":
      return (
        <>
          <rect x="16" y="21" width="22" height="17" rx="3.5" fill={fgUrl} />
          <rect x="19.5" y="25.5" width="9" height="2.6" rx="1.3" fill="white" fillOpacity="0.85" />
          <rect x="19.5" y="30.5" width="6" height="2.6" rx="1.3" fill="white" fillOpacity="0.6" />
          <circle cx="33.5" cy="32" r="4.8" fill={spark} />
        </>
      );

    case "projects":
      return (
        <>
          <rect x="15.5" y="20.5" width="10.5" height="18" rx="2.8" fill={fgUrl} />
          <rect x="28.5" y="20.5" width="10" height="8" rx="2.5" fill={spark} />
          <rect x="28.5" y="31" width="10" height="7.5" rx="2.5" fill={fgUrl} opacity="0.65" />
        </>
      );

    case "timesheets":
      return (
        <>
          <circle cx="27" cy="30" r="10.5" stroke={fgUrl} strokeWidth="3" fill="none" />
          <path d="M27 23.5V30L32 33" stroke={spark} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="24" y="17" width="6" height="2.4" rx="1.2" fill={fgUrl} />
        </>
      );

    case "support":
      return (
        <>
          <path
            d="M17.5 31V28A9.5 9.5 0 0 1 36.5 28V31"
            stroke={fgUrl}
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
          <rect x="15" y="29" width="4.8" height="8" rx="2.2" fill={fgUrl} />
          <rect x="34.2" y="29" width="4.8" height="8" rx="2.2" fill={spark} />
        </>
      );

    case "marketing":
      return (
        <>
          <path d="M16 28.5L32 21.5V37.5L16 30.5V28.5Z" fill={fgUrl} />
          <path d="M35.5 25C37.5 27 37.5 32 35.5 34" stroke={spark} strokeWidth="2.8" strokeLinecap="round" fill="none" />
          <circle cx="37" cy="21" r="2.6" fill={spark} />
        </>
      );

    case "documents":
      return (
        <>
          <path
            d="M16 22.5C16 21 17.2 19.8 18.7 19.8H24L26.5 22.5H35.3C36.8 22.5 38 23.7 38 25.2V36.3C38 37.8 36.8 39 35.3 39H18.7C17.2 39 16 37.8 16 36.3V22.5Z"
            fill={fgUrl}
          />
          <rect x="20.5" y="28.5" width="13" height="2.5" rx="1.25" fill="white" fillOpacity="0.9" />
          <circle cx="34" cy="20.5" r="2.8" fill={spark} />
        </>
      );

    case "knowledge":
      return (
        <>
          <path
            d="M16 22C19.5 20.5 23.5 21.2 26.5 23.5V39C23.5 37 19.5 36.4 16 37.8V22Z"
            fill={fgUrl}
          />
          <path
            d="M38 22C34.5 20.5 30.5 21.2 27.5 23.5V39C30.5 37 34.5 36.4 38 37.8V22Z"
            fill={fgUrl}
            opacity="0.72"
          />
          <circle cx="27" cy="18.5" r="2.8" fill={spark} />
        </>
      );

    case "esign":
      return (
        <>
          <path
            d="M16.5 33.5C19 25 22 21.5 23.5 21.5C25 21.5 22 33 24.5 33C27 33 29.5 25 31.5 25C33.5 25 33 32 37.5 29"
            stroke={fgUrl}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <rect x="16" y="36.5" width="22" height="3" rx="1.5" fill={spark} />
        </>
      );

    case "ai":
      return (
        <>
          <path
            d="M27 18.5L29.6 26.4L37.5 29L29.6 31.6L27 39.5L24.4 31.6L16.5 29L24.4 26.4L27 18.5Z"
            fill={fgUrl}
          />
          <circle cx="36" cy="21" r="2.8" fill={spark} />
        </>
      );

    case "reports":
      return (
        <>
          <path
            d="M16.5 35L22.5 28.5L27.5 31.5L36.5 21"
            stroke={fgUrl}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <circle cx="36.5" cy="21" r="3.4" fill={spark} />
          <rect x="16.5" y="37" width="20.5" height="2.4" rx="1.2" fill={fgUrl} opacity="0.35" />
        </>
      );

    case "automations":
      return (
        <>
          <path
            d="M28.5 18.5L19.5 30.5H26.5L24.5 40.5L35 27.5H28L28.5 18.5Z"
            fill={fgUrl}
          />
          <circle cx="35.5" cy="21.5" r="2.8" fill={spark} />
        </>
      );

    case "analytics":
      return (
        <>
          <rect x="16.5" y="29" width="5" height="10" rx="2" fill={fgUrl} opacity="0.6" />
          <rect x="24.5" y="24" width="5" height="15" rx="2" fill={fgUrl} opacity="0.88" />
          <rect x="32.5" y="19" width="5" height="20" rx="2" fill={spark} />
          <path
            d="M17.5 24.5L25 20L35 16.5"
            stroke="white"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="35" cy="16.5" r="2.6" fill={spark} stroke="white" strokeWidth="1.2" />
        </>
      );

    case "alerts":
      return (
        <>
          <path
            d="M27 17.5C22.8 17.5 19.5 20.8 19.5 25V31.5L16.8 34.5H37.2L34.5 31.5V25C34.5 20.8 31.2 17.5 27 17.5Z"
            fill={fgUrl}
          />
          <path
            d="M24 36.2C24.5 37.9 25.6 39 27 39C28.4 39 29.5 37.9 30 36.2"
            stroke={fgUrl}
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="35.5" cy="20" r="4" fill={spark} stroke="white" strokeWidth="1.3" />
        </>
      );

    case "field_ops":
      return (
        <>
          <ellipse cx="27" cy="36.5" rx="10.5" ry="3.2" fill={spark} opacity="0.35" />
          <path
            d="M27 17C22.3 17 18.5 20.7 18.5 25.4C18.5 31.6 27 38.5 27 38.5C27 38.5 35.5 31.6 35.5 25.4C35.5 20.7 31.7 17 27 17Z"
            fill={fgUrl}
          />
          <circle cx="27" cy="25" r="3.6" fill="white" />
          <circle cx="27" cy="25" r="1.8" fill={spark} />
        </>
      );

    case "about_mshub":
      return (
        <>
          <line x1="27" y1="24" x2="27" y2="17" stroke={fgUrl} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="22" y1="33" x2="17.5" y2="37.5" stroke={fgUrl} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="32" y1="33" x2="36.5" y2="37.5" stroke={fgUrl} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="27" cy="16.5" r="2.6" fill={fgUrl} />
          <circle cx="17" cy="38" r="2.6" fill={fgUrl} />
          <circle cx="37" cy="38" r="2.6" fill={fgUrl} />
          <circle cx="27" cy="29.5" r="7" fill={spark} />
          <path d="M29.8 25.8H24.4L27.6 29.5L24.4 33.2H29.8" stroke="white" strokeWidth="1.8" strokeLinecap="square" fill="none" />
        </>
      );

    case "settings":
    default:
      return (
        <>
          <line x1="16.5" y1="25" x2="37.5" y2="25" stroke={fgUrl} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="23" cy="25" r="3.6" fill={spark} />
          <line x1="16.5" y1="34" x2="37.5" y2="34" stroke={fgUrl} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="31.5" cy="34" r="3.6" fill={fgUrl} />
        </>
      );
  }
}

export function ErpAppIcon({
  app,
  size = "md",
  tile = true,
  className,
}: {
  app: ErpAppKey;
  size?: ErpAppIconSize;
  tile?: boolean;
  className?: string;
}) {
  const tone = APP_TONES[app] ?? APP_TONES.settings;
  const bgId = `mk-bg-${app}`;
  const fgId = `mk-fg-${app}`;
  const glassId = `mk-gl-${app}`;

  const svg = (
    <svg
      viewBox="0 0 56 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn(tile ? "h-full w-full" : BARE_SIZES[size])}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="10" y1="6" x2="46" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={tone.from} />
          <stop offset="100%" stopColor={tone.to} />
        </linearGradient>
        <linearGradient id={fgId} x1="15" y1="18" x2="38" y2="41" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={tone.glyphFrom} />
          <stop offset="100%" stopColor={tone.glyphTo} />
        </linearGradient>
        <linearGradient id={glassId} x1="8" y1="12" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#F1F5F9" stopOpacity="0.72" />
        </linearGradient>
      </defs>

      {/* Layer 1: Tilted Colored Ambient Backplate */}
      <rect
        x="11"
        y="7"
        width="33"
        height="33"
        rx="10"
        transform="rotate(11 27.5 23.5)"
        fill={`url(#${bgId})`}
      />

      {/* Layer 2: Translucent Frosted-Glass Front Lens */}
      <rect
        x="8"
        y="12"
        width="38"
        height="36"
        rx="11"
        fill={`url(#${glassId})`}
        stroke="white"
        strokeOpacity="0.95"
        strokeWidth="1.4"
      />
      <rect
        x="8.6"
        y="12.6"
        width="36.8"
        height="34.8"
        rx="10.4"
        stroke={tone.from}
        strokeOpacity="0.16"
        strokeWidth="0.9"
      />

      {/* Layer 3: Bespoke 3D-Lit Foreground Vector Glyph */}
      {renderForegroundGlyph(app, `url(#${fgId})`, tone.spark)}
    </svg>
  );

  if (!tile) {
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center", className)}>
        {svg}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-gradient-to-b from-white to-slate-50/90 dark:from-slate-800 dark:to-slate-900/95",
        "border border-white dark:border-slate-700/80 ring-1 ring-slate-200/80 dark:ring-slate-800",
        "shadow-[0_8px_22px_-4px_rgba(37,99,235,0.10),0_2px_6px_-2px_rgba(15,23,42,0.04)]",
        "transition-all duration-200 group-hover:-translate-y-1 group-hover:ring-brand-300 group-hover:shadow-[0_16px_32px_-6px_rgba(37,99,235,0.20)]",
        TILE_SIZES[size],
        className
      )}
    >
      {svg}
    </span>
  );
}
