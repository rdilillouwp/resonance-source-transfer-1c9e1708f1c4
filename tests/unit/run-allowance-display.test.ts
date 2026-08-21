import { describe, expect, it } from "vitest";
import { getRunAllowanceDisplay } from "../../client/src/lib/run-allowance-display";

describe("getRunAllowanceDisplay", () => {
  it("does not present a zero stored balance as a limit for an admin", () => {
    expect(getRunAllowanceDisplay(true, 0)).toEqual({ kind: "unlimited" });
  });

  it("preserves the credit balance for a non-admin account", () => {
    expect(getRunAllowanceDisplay(false, 3)).toEqual({ kind: "balance", remaining: 3 });
  });

  it("does not render an allowance when one is unavailable", () => {
    expect(getRunAllowanceDisplay(false, null)).toBeNull();
  });
});