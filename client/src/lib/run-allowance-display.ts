export type RunAllowanceDisplay =
  | { kind: "unlimited" }
  | { kind: "balance"; remaining: number }
  | null;

/**
 * The account-level admin role is exempt from public-run credit accounting.
 * Never surface an account's stored balance as a limit for that role.
 */
export function getRunAllowanceDisplay(
  isAdmin: boolean | undefined,
  creditBalance: number | null | undefined,
): RunAllowanceDisplay {
  if (isAdmin) return { kind: "unlimited" };
  if (creditBalance === null || creditBalance === undefined) return null;
  return { kind: "balance", remaining: creditBalance };
}