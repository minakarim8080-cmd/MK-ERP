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
  const gradId = variant === "indigo" ? "mkGradIndigo" : "mkGradTeal";

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-xl shadow-md ring-1 ring-white/20",
        SIZE_CLASSES[size],
        className
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full rounded-xl"
      >
        <defs>
          <linearGradient id="mkGradTeal" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0f766e" />
            <stop offset="55%" stopColor="#14b8a6" />
            <stop offset="100%" stopColor="#4f46e5" />
          </linearGradient>
          <linearGradient id="mkGradIndigo" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3730a3" />
            <stop offset="55%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#0ea5e9" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="10" fill={`url(#${gradId})`} />
        <rect
          x="1"
          y="1"
          width="38"
          height="38"
          rx="9"
          stroke="white"
          strokeOpacity="0.22"
          strokeWidth="1"
        />
        {/* Architectural M + K geometric monogram */}
        <path
          d="M9 28V13L15.5 21.5L22 13V28"
          stroke="white"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M26 13V28M26 21L32.5 13M28 19L33 28"
          stroke="white"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="33" cy="9.5" r="2" fill="#99f6e4" />
      </svg>
    </div>
  );
}
