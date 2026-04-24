// Task #993 — Guard against re-introducing parallel terminal-state vocabularies.
//
// The canonical terminal state lives in `shared/terminal-state.ts`:
//   - lowercase: "certified" | "advisory" | "withheld"
//   - banner copy: TERMINAL_STATE_BANNERS
//
// `shared/publication-contract.ts`, `shared/delivery-tier.ts` (DeliveryTier),
// and `shared/artifact-contract.ts` (PublicationState) all re-export the
// same type. This test asserts that no string-literal "PROVISIONAL" or
// "FAILED" appears anywhere under `shared/` outside the documented
// back-compat coercer (`coerceTerminalState` in terminal-state.ts).
//
// If this test fires, you almost certainly added a fourth parallel
// terminal-state vocabulary or hand-rolled a new mapping that should
// flow through TerminalState instead.

import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  TERMINAL_STATES,
  TERMINAL_STATE_BANNERS,
  coerceTerminalState,
  type TerminalState,
} from "../../shared/terminal-state";

function listSharedTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...listSharedTsFiles(full));
    } else if (entry.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("terminal-state vocabulary collapse (Task #993)", () => {
  test("canonical TERMINAL_STATES tuple contains exactly the lowercase trio", () => {
    expect([...TERMINAL_STATES].sort()).toEqual(["advisory", "certified", "withheld"]);
  });

  test("TERMINAL_STATE_BANNERS keyed by canonical lowercase values", () => {
    const keys = Object.keys(TERMINAL_STATE_BANNERS).sort();
    expect(keys).toEqual(["advisory", "certified", "withheld"]);
  });

  test("coerceTerminalState normalises legacy uppercase + FAILED bucket", () => {
    expect(coerceTerminalState("CERTIFIED")).toBe("certified");
    expect(coerceTerminalState("PROVISIONAL")).toBe("advisory");
    expect(coerceTerminalState("FAILED")).toBe("withheld");
    expect(coerceTerminalState("certified")).toBe("certified");
    expect(coerceTerminalState("advisory")).toBe("advisory");
    expect(coerceTerminalState("withheld")).toBe("withheld");
    expect(coerceTerminalState("nonsense")).toBeNull();
  });

  test("no string-literal 'PROVISIONAL' or 'FAILED' lives in shared/ outside the back-compat coercer + governance translator", () => {
    const sharedDir = join(__dirname, "..", "..", "shared");
    const files = listSharedTsFiles(sharedDir);

    // Files explicitly allowed to mention these tokens:
    //   - terminal-state.ts: defines the back-compat coercer.
    //   - artifact-contract.ts: comment lists the legacy display tokens.
    //   - governance-contract.ts + hardlock-public-contract.ts: a SEPARATE
    //     internal vocabulary (INTERNAL_TERMINAL_STATES) that exists *to*
    //     translate legacy classifier names into canonical TerminalState
    //     via INTERNAL_TO_PUBLIC_STATE_MAP. Its presence is the very
    //     reason the canonical vocabulary doesn't have to learn them.
    const allowList = new Set([
      join(sharedDir, "terminal-state.ts"),
      join(sharedDir, "artifact-contract.ts"),
      join(sharedDir, "governance-contract.ts"),
      join(sharedDir, "hardlock-public-contract.ts"),
      // Task #1048 — the V2 TerminalOutcome contract intentionally
      // restores "FAILED" as a distinct ValidationResult/PublicationState
      // (4-state vocabulary: certified|advisory|withheld|failed). It is
      // not a parallel vocabulary — it is the *replacement* terminal
      // vocabulary mandated by the master-rewrite spec, gated behind
      // TERMINAL_OUTCOME_V2 (default OFF). Adding here so the regression
      // guard keeps protecting the legacy 3-state surface while the V2
      // contract is allowed to use its sanctioned 4-state vocabulary.
      join(sharedDir, "terminal-outcome.ts"),
    ]);

    const offenders: string[] = [];
    for (const file of files) {
      if (allowList.has(file)) continue;
      const text = readFileSync(file, "utf8");
      if (/"PROVISIONAL"|"FAILED"/.test(text)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("PublicationState (publication-contract) IS TerminalState — not a parallel type", async () => {
    const pc = await import("../../shared/publication-contract");
    expect([...pc.PUBLICATION_STATES].sort()).toEqual([...TERMINAL_STATES].sort());
  });

  test("DeliveryTier (delivery-tier) IS TerminalState — assignable both directions", async () => {
    const dt = await import("../../shared/delivery-tier");
    // Compile-time guarantee, captured here at runtime: a TerminalState
    // value flows into anything typed as DeliveryTier without a cast.
    const t: TerminalState = "certified";
    const banner = dt.getDeliveryTierBanner(t);
    expect(banner.headline).toBe(TERMINAL_STATE_BANNERS.certified.headline);
  });
});
