import "server-only";

import { headers } from "next/headers";

interface Bucket {
  timestamps: number[];
}

// Per-isolate sliding-window rate limiter; complements edge/WAF controls.
const globalStore = globalThis as unknown as {
  __mkErpRateLimitStore?: Map<string, Bucket>;
};

const STORE: Map<string, Bucket> =
  globalStore.__mkErpRateLimitStore ?? new Map<string, Bucket>();
globalStore.__mkErpRateLimitStore = STORE;

export async function getClientIpAddress(): Promise<string> {
  try {
    const hdrs = await headers();
    const xff = hdrs.get("x-forwarded-for");
    if (xff) {
      return xff.split(",")[0]?.trim() || "unknown";
    }
    return hdrs.get("x-real-ip")?.trim() || "unknown";
  } catch {
    return "unknown";
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkSlidingWindowRateLimit(params: {
  key: string;
  maxRequests: number;
  windowMs: number;
}): RateLimitResult {
  const now = Date.now();
  const cutoff = now - params.windowMs;
  const existing = STORE.get(params.key) ?? { timestamps: [] };
  const recent = existing.timestamps.filter((ts) => ts > cutoff);

  if (recent.length >= params.maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + params.windowMs - now) / 1000)
    );
    STORE.set(params.key, { timestamps: recent });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  recent.push(now);
  STORE.set(params.key, { timestamps: recent });

  // Periodic cleanup to keep memory bounded
  if (STORE.size > 2000) {
    for (const [k, v] of STORE.entries()) {
      if (v.timestamps.every((ts) => ts <= cutoff)) {
        STORE.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, params.maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}
