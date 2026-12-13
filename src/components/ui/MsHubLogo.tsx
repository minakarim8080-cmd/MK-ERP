import { cn } from "@/lib/utils";

export type MsHubLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

const ICON_SIZES: Record<MsHubLogoSize, string> = {
  xs: "h-6 w-6",
  sm: "h-8 w-8",
  md: "h-10 w-10",
  lg: "h-12 w-12",
  xl: "h-16 w-16",
};

const TEXT_SIZES: Record<MsHubLogoSize, string> = {
  xs: "text-sm",
  sm: "text-base",
  md: "text-xl",
  lg: "text-2xl",
  xl: "text-3xl",
};

const DOT_SIZES: Record<MsHubLogoSize, string> = {
  xs: "h-1 w-1 mx-[1px]",
  sm: "h-1.5 w-1.5 mx-0.5",
  md: "h-2 w-2 mx-0.5",
  lg: "h-2.5 w-2.5 mx-0.5",
  xl: "h-3 w-3 mx-1",
};

interface MsHubLogoProps {
  size?: MsHubLogoSize;
  showWordmark?: boolean;
  theme?: "light" | "dark" | "auto";
  customLogoUrl?: string | null;
  subtitle?: string | null;
  className?: string;
}

/**
 * Official MS.HUB Digital brand emblem & geometric wordmark:
 * - Soft coral halo behind vibrant coral-orange core (#F06A4E) containing Sigma (Σ)
 * - Three cobalt-blue connector arms & hub nodes (#185ADB) at 120° angles
 * - Royal-blue MS + coral square dot + royal-blue HUB wordmark
 */
export function MsHubLogo({
  size = "md",
  showWordmark = true,
  theme = "auto",
  customLogoUrl,
  subtitle,
  className,
}: MsHubLogoProps) {
  const wordColorClass =
    theme === "dark"
      ? "text-white"
      : theme === "light"
        ? "text-[#163A9E]"
        : "text-[#163A9E] dark:text-white";

  const subColorClass =
    theme === "dark"
      ? "text-slate-300"
      : theme === "light"
        ? "text-slate-500"
        : "text-slate-500 dark:text-slate-400";

  return (
    <span
      dir="ltr"
      className={cn("inline-flex items-center gap-2.5 select-none", className)}
    >
      {customLogoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={customLogoUrl}
          alt="MS.HUB Digital Logo"
          className={cn("shrink-0 rounded-xl object-contain", ICON_SIZES[size])}
        />
      ) : (
        <svg
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={cn("shrink-0", ICON_SIZES[size])}
          aria-hidden="true"
        >
          {/* Soft peach outer halo */}
          <circle cx="60" cy="65" r="39" fill="#FCE2DC" />

          {/* 3 cobalt-blue arms radiating at 120 degrees */}
          <line
            x1="60"
            y1="38"
            x2="60"
            y2="16"
            stroke="#185ADB"
            strokeWidth="7.5"
            strokeLinecap="round"
          />
          <line
            x1="37"
            y1="78"
            x2="18"
            y2="92"
            stroke="#185ADB"
            strokeWidth="7.5"
            strokeLinecap="round"
          />
          <line
            x1="83"
            y1="78"
            x2="102"
            y2="92"
            stroke="#185ADB"
            strokeWidth="7.5"
            strokeLinecap="round"
          />

          {/* 3 cobalt-blue outer nodes */}
          <circle cx="60" cy="14" r="11" fill="#185ADB" />
          <circle cx="16" cy="93" r="11" fill="#185ADB" />
          <circle cx="104" cy="93" r="11" fill="#185ADB" />

          {/* Central vibrant coral-orange hub circle */}
          <circle cx="60" cy="65" r="25" fill="#F06A4E" />

          {/* Crisp white Greek Sigma (Σ) */}
          <path
            d="M70 51H50.5L62.5 65L50.5 79H70"
            stroke="#FFFFFF"
            strokeWidth="5.8"
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </svg>
      )}

      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "inline-flex items-baseline font-black tracking-tight",
              TEXT_SIZES[size],
              wordColorClass
            )}
          >
            <span>MS</span>
            <span
              className={cn("inline-block shrink-0 bg-[#F06A4E]", DOT_SIZES[size])}
              aria-hidden="true"
            />
            <span>HUB</span>
          </span>
          {subtitle ? (
            <span className={cn("mt-0.5 text-[10px] font-semibold tracking-normal", subColorClass)}>
              {subtitle}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
