import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  variant?: "brand" | "indigo";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps["size"]>, string> = {
  sm: "h-8 w-8",
  md: "h-10 w-10",
  lg: "h-12 w-12",
};

export function BrandLogo({
  size = "md",
  variant = "brand",
  className,
}: BrandLogoProps) {
  const gradId = variant === "indigo" ? "mkSigIndigo" : "mkSigCobalt";

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-2xl shadow-md shadow-brand-600/20 ring-1 ring-white/30",
        SIZE_CLASSES[size],
        className
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full rounded-2xl"
      >
        <defs>
          <linearGradient
            id="mkSigCobalt"
            x1="0"
            y1="0"
            x2="40"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#1D4ED8" />
            <stop offset="58%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#10B981" />
          </linearGradient>
          <linearGradient
            id="mkSigIndigo"
            x1="0"
            y1="0"
            x2="40"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#312E81" />
            <stop offset="58%" stopColor="#4F46E5" />
            <stop offset="100%" stopColor="#0EA5E9" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
        <rect
          x="1.2"
          y="1.2"
          width="37.6"
          height="37.6"
          rx="10"
          stroke="white"
          strokeOpacity="0.32"
          strokeWidth="1.2"
        />
        {/* Frosted top-left glass reflection */}
        <path
          d="M3 14C3 7.9 7.9 3 14 3H29L12 24H3V14Z"
          fill="white"
          fillOpacity="0.09"
        />
        {/* Architectural M + K geometric monogram */}
        <path
          d="M8.5 28V13.5L15 21.5L21.5 13.5V28"
          stroke="white"
          strokeWidth="2.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M25.8 13.5V28M25.8 21.2L32.2 13.5M27.8 19L32.8 28"
          stroke="white"
          strokeWidth="2.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="33.2" cy="9" r="2.2" fill="#34D399" />
      </svg>
    </div>
  );
}
