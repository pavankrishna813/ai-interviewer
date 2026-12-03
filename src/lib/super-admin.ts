export type AccountRole = "USER" | "ADMIN" | "ENTERPRISE";

/**
 * Parse comma-separated SUPER_ADMIN_EMAILS environment variable into a normalized lowercase Set.
 */
export function parseSuperAdminEmails(envValue?: string | null): Set<string> {
  if (!envValue) return new Set();
  return new Set(
    envValue
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Determine whether an account qualifies as Super Admin.
 * Super Admin is granted when `profiles.role === "ADMIN"` or the user's email
 * is explicitly listed in `SUPER_ADMIN_EMAILS`.
 */
export function isSuperAdminIdentity(params: {
  role?: string | null;
  email?: string | null;
  envEmails?: string | null;
}): boolean {
  if (params.role === "ADMIN") {
    return true;
  }
  const email = params.email?.trim().toLowerCase();
  if (!email) {
    return false;
  }
  const allowlist = parseSuperAdminEmails(
    params.envEmails !== undefined
      ? params.envEmails
      : process.env.SUPER_ADMIN_EMAILS,
  );
  return allowlist.has(email);
}
