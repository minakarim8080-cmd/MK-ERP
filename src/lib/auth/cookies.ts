export const ACTIVE_TENANT_COOKIE = "mk_active_tenant_id";
export const ACTIVE_BRANCH_COOKIE = "mk_active_branch_id";

export function getContextCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  };
}
