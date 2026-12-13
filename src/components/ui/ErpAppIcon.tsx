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
  | "automations"
  | "settings";

export type ErpAppIconSize = "xs" | "sm" | "md" | "lg" | "xl";

const TILE_SIZES: Record<ErpAppIconSize, string> = {
  xs: "h-7 w-7 rounded-lg p-1",
  sm: "h-9 w-9 rounded-xl p-1.5",
  md: "h-14 w-14 rounded-2xl p-2.5",
  lg: "h-[74px] w-[74px] rounded-[20px] p-3.5",
  xl: "h-20 w-20 rounded-3xl p-4",
};

const BARE_SIZES: Record<ErpAppIconSize, string> = {
  xs: "h-5 w-5",
  sm: "h-6 w-6",
  md: "h-9 w-9",
  lg: "h-12 w-12",
  xl: "h-14 w-14",
};

function renderArtwork(app: ErpAppKey) {
  switch (app) {
    case "accounting":
      return (
        <>
          <circle cx="15" cy="15" r="7" fill="#FBBF24" />
          <circle cx="33" cy="33" r="7" fill="#14B8A6" />
          <rect
            x="6"
            y="21"
            width="36"
            height="7"
            rx="3.5"
            transform="rotate(-45 24 24.5)"
            fill="#714B67"
          />
          <rect
            x="22"
            y="21"
            width="6"
            height="7"
            rx="2"
            transform="rotate(-45 24 24.5)"
            fill="#9C6ADE"
            opacity="0.4"
          />
        </>
      );

    case "knowledge":
      return (
        <>
          <path
            d="M11 8C11 6.34 12.34 5 14 5H27C28.66 5 30 6.34 30 8V40L20.5 34L11 40V8Z"
            fill="#8F5B82"
          />
          <path
            d="M20 11C20 9.34 21.34 8 23 8H34C35.66 8 37 9.34 37 11V43L28.5 37.5L20 43V11Z"
            fill="#14B8A6"
          />
          <path
            d="M20 11C20 9.34 21.34 8 23 8H30V37.5L20 34V11Z"
            fill="#0F766E"
            opacity="0.45"
          />
        </>
      );

    case "esign":
      return (
        <>
          <path
            d="M9 28C13 15 17 11 19 11C21 11 16 29 19 29C22 29 25 20 27 20C29 20 28 27 31 27C34 27 36 23 40 24"
            stroke="#0F4C5C"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <rect x="8" y="34" width="32" height="4.5" rx="2.25" fill="#0EA5E9" />
          <circle cx="38" cy="14" r="4" fill="#14B8A6" />
        </>
      );

    case "crm":
      return (
        <>
          <path
            d="M22 10H38C40.2 10 41.5 12.5 40 14.3L28 29L18 19L22 10Z"
            fill="#8F5B82"
          />
          <path
            d="M10 10H28L33 17L24 28C22.4 29.8 19.6 29.8 18 28L8 14.5C6.8 12.8 7.9 10 10 10Z"
            fill="#14B8A6"
          />
          <rect
            x="21"
            y="24"
            width="10"
            height="10"
            rx="3"
            transform="rotate(45 26 29)"
            fill="#0D9488"
          />
          <rect
            x="16"
            y="29"
            width="7"
            height="7"
            rx="2"
            transform="rotate(45 19.5 32.5)"
            fill="#0284C7"
          />
        </>
      );

    case "maintenance":
      return (
        <>
          <rect
            x="20"
            y="7"
            width="8"
            height="34"
            rx="4"
            transform="rotate(45 24 24)"
            fill="#0284C7"
          />
          <circle cx="13" cy="13" r="7.5" fill="#38BDF8" />
          <circle cx="13" cy="13" r="3" fill="#FFFFFF" />
          <rect
            x="20"
            y="7"
            width="8"
            height="34"
            rx="4"
            transform="rotate(-45 24 24)"
            fill="#714B67"
          />
          <rect
            x="31"
            y="7"
            width="10"
            height="8"
            rx="3"
            transform="rotate(-45 36 11)"
            fill="#9C6ADE"
          />
        </>
      );

    case "subscriptions":
      return (
        <>
          <path
            d="M24 9A15 15 0 0 0 11 32"
            stroke="#F59E0B"
            strokeWidth="5.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M15 36.5A15 15 0 0 0 38 19"
            stroke="#10B981"
            strokeWidth="5.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M36 13A15 15 0 0 0 24 9"
            stroke="#FB923C"
            strokeWidth="5.5"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="24" cy="9" r="4.5" fill="#F97316" />
          <circle cx="38" cy="20" r="4.5" fill="#059669" />
          <circle cx="13" cy="34" r="4.5" fill="#FBBF24" />
        </>
      );

    case "ai":
      return (
        <>
          <path
            d="M7 36L15 11C15.6 9.2 17.8 9.2 18.4 11L26 36"
            stroke="#714B67"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M11 27C14 23 20 23 23 27"
            stroke="#F97316"
            strokeWidth="5.5"
            strokeLinecap="round"
            fill="none"
          />
          <rect x="31" y="10" width="6.5" height="28" rx="3.25" fill="#FBBF24" />
          <circle cx="34.25" cy="10" r="3.5" fill="#F59E0B" />
        </>
      );

    case "pos":
      return (
        <>
          <rect x="7" y="14" width="34" height="24" rx="4" fill="#F1F5F9" />
          <path d="M8 10H18L16 28C16 30.2 14.2 32 12 32C9.8 32 8 30.2 8 28V10Z" fill="#FBBF24" />
          <path d="M16 10H25V28C25 30.2 23 32 20.5 32C18 32 16 30.2 16 28V10Z" fill="#FB923C" />
          <path d="M24 10H33V28C33 30.2 31 32 28.5 32C26 32 24 30.2 24 28V10Z" fill="#8F5B82" />
          <path d="M32 10H40V28C40 30.2 38.2 32 36 32C33.8 32 32 30.2 32 28V10Z" fill="#714B67" />
          <rect x="11" y="34" width="26" height="4.5" rx="2.25" fill="#0F766E" />
        </>
      );

    case "documents":
      return (
        <>
          <rect
            x="9"
            y="10"
            width="16"
            height="23"
            rx="3.5"
            transform="rotate(-12 17 21.5)"
            fill="#0EA5E9"
          />
          <rect
            x="22"
            y="11"
            width="16"
            height="23"
            rx="3.5"
            transform="rotate(14 30 22.5)"
            fill="#FBBF24"
          />
          <rect
            x="16"
            y="13"
            width="16"
            height="24"
            rx="3.5"
            fill="#F97316"
          />
          <rect x="19" y="19" width="10" height="2.5" rx="1.25" fill="#FFF7ED" />
          <rect x="19" y="24" width="7" height="2.5" rx="1.25" fill="#FFF7ED" />
        </>
      );

    case "projects":
      return (
        <>
          <rect
            x="7"
            y="22"
            width="17"
            height="8.5"
            rx="3"
            transform="rotate(45 15.5 26.25)"
            fill="#8F5B82"
          />
          <rect
            x="16"
            y="20"
            width="26"
            height="8.5"
            rx="3"
            transform="rotate(-45 29 24.25)"
            fill="#14B8A6"
          />
          <polygon points="20,27 25,32 20,37 15,32" fill="#0F4C5C" />
        </>
      );

    case "timesheets":
      return (
        <>
          <circle cx="24" cy="25" r="15" fill="#38BDF8" />
          <circle cx="24" cy="23.5" r="14.5" fill="#1E4E68" />
          <path
            d="M14 12.5A15 15 0 0 1 34 12.5"
            stroke="#FB7185"
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
          <line
            x1="24"
            y1="23.5"
            x2="15"
            y2="14.5"
            stroke="#FFFFFF"
            strokeWidth="3.8"
            strokeLinecap="round"
          />
          <circle cx="24" cy="23.5" r="3" fill="#FBBF24" />
        </>
      );

    case "invoicing":
      return (
        <>
          <path
            d="M11 8C11 6.34 12.34 5 14 5H34C35.66 5 37 6.34 37 8V34C37 38.4 33.4 42 29 42H14C12.34 42 11 40.66 11 39V8Z"
            fill="#0EA5E9"
          />
          <path d="M11 34H37C37 38.4 33.4 42 29 42H14C12.34 42 11 40.66 11 39V34Z" fill="#0369A1" />
          <path
            d="M24 12V30M20 17C20 15.3 21.8 14 24 14C26.2 14 28 15.3 28 17C28 19 26 19.7 24 20.5C22 21.3 20 22 20 24.5C20 26.2 21.8 27.5 24 27.5C26.2 27.5 28 26.2 28 24.5"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );

    case "automations":
      return (
        <>
          <rect x="6" y="11" width="16" height="26" rx="4" fill="#FBBF24" />
          <rect x="26" y="11" width="16" height="26" rx="4" fill="#14B8A6" />
          <rect x="22" y="7" width="4" height="34" rx="2" fill="#8F5B82" />
          <polygon points="16,19 16,29 10,24" fill="#FFFFFF" />
          <polygon points="32,19 32,29 38,24" fill="#FFFFFF" />
        </>
      );

    case "support":
      return (
        <>
          <rect x="17" y="6" width="14" height="14" rx="3" fill="#00A09D" />
          <rect x="28" y="17" width="14" height="14" rx="3" fill="#14B8A6" />
          <rect x="17" y="28" width="14" height="14" rx="3" fill="#0D9488" />
          <rect x="6" y="17" width="14" height="14" rx="3" fill="#0F766E" />
          <rect x="17" y="17" width="14" height="14" rx="2" fill="#FFFFFF" />
        </>
      );

    case "purchases":
      return (
        <>
          <path
            d="M17 16V13C17 9.13 20.13 6 24 6C27.87 6 31 9.13 31 13V16"
            stroke="#8F5B82"
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M10 15H38L40 37C40.2 39.2 38.4 41 36.2 41H11.8C9.6 41 7.8 39.2 8 37L10 15Z"
            fill="#714B67"
          />
          <path d="M24 15H38L40 37C40.2 39.2 38.4 41 36.2 41H24V15Z" fill="#8F5B82" opacity="0.65" />
          <circle cx="17" cy="21" r="2" fill="#FBBF24" />
          <circle cx="31" cy="21" r="2" fill="#FBBF24" />
        </>
      );

    case "marketing":
      return (
        <>
          <polygon points="7,24 41,8 30,40 23,28" fill="#0EA5E9" />
          <polygon points="41,8 30,40 23,28" fill="#714B67" />
          <polygon points="23,28 29,39 20,36" fill="#0369A1" />
        </>
      );

    case "treasury":
      return (
        <>
          <rect x="7" y="10" width="34" height="12" rx="4" fill="#0F766E" />
          <rect x="7" y="15" width="34" height="12" rx="4" fill="#14B8A6" />
          <rect x="7" y="20" width="34" height="18" rx="4" fill="#714B67" />
          <circle cx="33" cy="29" r="3" fill="#FBBF24" />
        </>
      );

    case "inventory":
      return (
        <>
          <polygon points="27,7 40,14.5 40,30 27,37.5 14,30 14,14.5" fill="#F59E0B" />
          <polygon points="23,11 36,18.5 36,34 23,41.5 10,34 10,18.5" fill="#FB923C" />
          <polygon points="19,14.5 32,22 32,37.5 19,45 6,37.5 6,22" fill="#8F5B82" />
        </>
      );

    case "manufacturing":
      return (
        <>
          <polygon points="29,12 42,17 42,39 29,39" fill="#FBBF24" />
          <polygon points="18,14 33,19 33,39 18,39" fill="#0F4C5C" />
          <polygon points="6,19 23,13 23,39 6,39" fill="#14B8A6" />
          <rect x="11" y="29" width="5" height="10" rx="1" fill="#0F766E" />
        </>
      );

    case "reports":
      return (
        <>
          <rect x="9" y="23" width="9" height="16" rx="2.5" fill="#8F5B82" />
          <rect x="20" y="15" width="9" height="24" rx="2.5" fill="#F97316" />
          <rect x="31" y="9" width="9" height="30" rx="2.5" fill="#FBBF24" />
        </>
      );

    case "hr":
      return (
        <>
          <circle cx="24" cy="14" r="6" fill="#714B67" />
          <path d="M13 38C13 31.4 17.9 26 24 26C30.1 26 35 31.4 35 38H13Z" fill="#714B67" />
          <circle cx="11" cy="21" r="4" fill="#FBBF24" />
          <path d="M4 38C4 33.6 7.1 30 11 30C12.8 30 14.4 30.8 15.6 32.1" fill="#F59E0B" />
          <circle cx="37" cy="21" r="4" fill="#14B8A6" />
          <path d="M44 38C44 33.6 40.9 30 37 30C35.2 30 33.6 30.8 32.4 32.1" fill="#0D9488" />
        </>
      );

    case "payroll":
      return (
        <>
          <rect x="8" y="9" width="32" height="30" rx="5" fill="#0F766E" />
          <rect x="13" y="15" width="14" height="3.5" rx="1.75" fill="#CCFBF1" />
          <rect x="13" y="22" width="10" height="3.5" rx="1.75" fill="#CCFBF1" />
          <circle cx="33" cy="31" r="9" fill="#FBBF24" />
          <path
            d="M33 26.5V35.5M29.5 31H36.5"
            stroke="#714B67"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </>
      );

    case "expenses":
      return (
        <>
          <path
            d="M10 8C10 6.34 11.34 5 13 5H35C36.66 5 38 6.34 38 8V40L33 37L28.5 40L24 37L19.5 40L15 37L10 40V8Z"
            fill="#FB7185"
          />
          <rect x="15" y="13" width="18" height="3.5" rx="1.75" fill="#FFF1F2" />
          <rect x="15" y="20" width="12" height="3.5" rx="1.75" fill="#FFF1F2" />
          <circle cx="33" cy="31" r="8" fill="#14B8A6" />
          <path
            d="M29.5 31L32 33.5L36.5 28.5"
            stroke="#FFFFFF"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      );

    case "assets":
      return (
        <>
          <polygon points="24,6 42,15 6,15" fill="#714B67" />
          <rect x="9" y="18" width="6" height="17" rx="1.5" fill="#0EA5E9" />
          <rect x="21" y="18" width="6" height="17" rx="1.5" fill="#14B8A6" />
          <rect x="33" y="18" width="6" height="17" rx="1.5" fill="#FBBF24" />
          <rect x="6" y="36" width="36" height="6" rx="2.5" fill="#1E3A5F" />
        </>
      );

    case "quality":
      return (
        <>
          <polygon
            points="24,5 37,10 43,24 37,38 24,43 11,38 5,24 11,10"
            fill="#10B981"
          />
          <circle cx="24" cy="24" r="11" fill="#0F766E" />
          <path
            d="M18 24.5L22.2 28.5L30.5 19.5"
            stroke="#FBBF24"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      );

    case "settings":
    default:
      return (
        <>
          <rect x="8" y="8" width="14" height="14" rx="4" fill="#8F5B82" />
          <rect x="26" y="8" width="14" height="8" rx="3" fill="#FB7185" />
          <rect x="26" y="19" width="14" height="6" rx="2.5" fill="#F97316" />
          <rect x="8" y="26" width="14" height="14" rx="4" fill="#0EA5E9" />
          <rect x="26" y="28" width="6" height="12" rx="2.5" fill="#14B8A6" />
          <rect x="34" y="28" width="6" height="12" rx="2.5" fill="#10B981" />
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
  const svg = (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn(tile ? "h-full w-full" : BARE_SIZES[size])}
      aria-hidden="true"
    >
      {renderArtwork(app)}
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
        "inline-flex shrink-0 items-center justify-center bg-white dark:bg-slate-900",
        "shadow-[0_6px_18px_-3px_rgba(15,23,42,0.08),0_2px_6px_-2px_rgba(15,23,42,0.04)]",
        "ring-1 ring-slate-200/85 dark:ring-slate-700/80",
        "transition-all duration-200 group-hover:-translate-y-1 group-hover:shadow-[0_14px_28px_-6px_rgba(15,23,42,0.14)]",
        TILE_SIZES[size],
        className
      )}
    >
      {svg}
    </span>
  );
}
