// Task #888 — canonical truth-table contract tests.
import { describe, it, expect } from "vitest";
import {
  HARDLOCK_PUBLIC_CONTRACT,
  FAIL_CLOSED_CONTRACT_ROW,
  lookupContractRow,
} from "../../shared/hardlock-public-contract";
import {
  PUBLICATION_TRUST_COPY,
  assertNoOperatorLanguage,
} from "../../shared/publication-contract";

describe("hardlock-public-contract", () => {
  it("module-load self-check ran (importing this file did not throw)", () => {
    expect(HARDLOCK_PUBLIC_CONTRACT.length).toBeGreaterThan(0);
  });

  it("every chipLabel and subline matches PUBLICATION_TRUST_COPY exactly", () => {
    for (const r of HARDLOCK_PUBLIC_CONTRACT) {
      expect(r.chipLabel).toBe(PUBLICATION_TRUST_COPY[r.publicState].badge);
      expect(r.subline).toBe(PUBLICATION_TRUST_COPY[r.publicState].line);
    }
  });

  it("every chipLabel and subline passes the operator-language scanner", () => {
    for (const r of HARDLOCK_PUBLIC_CONTRACT) {
      expect(() => assertNoOperatorLanguage(r.chipLabel, "test")).not.toThrow();
      expect(() => assertNoOperatorLanguage(r.subline, "test")).not.toThrow();
    }
  });

  it("contract row IDs are unique", () => {
    const ids = HARDLOCK_PUBLIC_CONTRACT.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("certified rows never allow optional blocks", () => {
    for (const r of HARDLOCK_PUBLIC_CONTRACT) {
      if (r.publicState === "certified") {
        expect(r.partialAllowed).toBe(false);
        expect(r.scenariosAllowed).toBe(false);
        expect(r.nextStepsAllowed).toBe(false);
        expect(r.receiptEligible).toBe(false);
      }
    }
  });

  it("withheld + advisory rows are receipt-eligible", () => {
    for (const r of HARDLOCK_PUBLIC_CONTRACT) {
      if (r.publicState !== "certified") {
        expect(r.receiptEligible).toBe(true);
      }
    }
  });

  it("FAIL_CLOSED_CONTRACT_ROW is withheld with no optional blocks", () => {
    expect(FAIL_CLOSED_CONTRACT_ROW.publicState).toBe("withheld");
    expect(FAIL_CLOSED_CONTRACT_ROW.partialAllowed).toBe(false);
    expect(FAIL_CLOSED_CONTRACT_ROW.scenariosAllowed).toBe(false);
    expect(FAIL_CLOSED_CONTRACT_ROW.nextStepsAllowed).toBe(false);
    expect(FAIL_CLOSED_CONTRACT_ROW.receiptEligible).toBe(true);
  });

  describe("lookupContractRow", () => {
    it("returns a row for a valid (internal, deliverable) pair", () => {
      const r = lookupContractRow("VALID_DECISION", "validated_public_decision_output");
      expect(r).not.toBeNull();
      expect(r!.publicState).toBe("certified");
      expect(r!.id).toBe("A");
    });

    it("returns null for an unknown internal state", () => {
      // @ts-expect-error testing fail-closed path
      expect(lookupContractRow("UNKNOWN_STATE", "withhold_message")).toBeNull();
    });

    it("returns null for an unknown deliverable type", () => {
      expect(lookupContractRow("HARDLOCK", "totally_made_up_type")).toBeNull();
    });

    it("returns null for null inputs", () => {
      expect(lookupContractRow(null, null)).toBeNull();
      expect(lookupContractRow("VALID_DECISION", null)).toBeNull();
      expect(lookupContractRow(null, "withhold_message")).toBeNull();
    });
  });
});
