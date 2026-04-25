// Task #1062 — Contract regression: ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED
//
// The phase-gate cap-exhausted branch in `server/lib/runtime/phase-controller.ts`
// (added in Task #1062) writes the new dedicated reason code
// `ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED` to publicationReasonCode when a
// well-formed decision prompt has exhausted the recovery cap with usable
// synthesized output present. For the runtime write to succeed and for the
// downstream consumers (V2 outcome writer, /view projector, public-response
// renderer) to recognize the code as ADVISORY (not WITHHELD or FAILED), the
// code must be registered in BOTH:
//
//   1. `shared/publication-contract.ts` PUBLICATION_REASON_CODES
//   2. `shared/terminal-outcome.ts` TERMINAL_OUTCOME_REASON_CODES
//      AND specifically in the ADVISORY_REASON_CODES allowlist (the V2
//      writer uses this allowlist to classify reason → state).
//
// If either registration drops in a future refactor, the runtime call will
// be rejected by the strict-whitelist contract and sessions that should
// route advisory will collapse back to route_failed (the exact regression
// Task #1062 was opened to fix). This test pins both registrations.

import { describe, it, expect } from "vitest";
import { PUBLICATION_REASON_CODES } from "../../shared/publication-contract";
import {
  TERMINAL_OUTCOME_REASON_CODES,
  assertTerminalOutcomeReasonCodeForWrite,
} from "../../shared/terminal-outcome";

const TASK_1062_REASON_CODE = "ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED";

describe("Task #1062 — ADVISORY_PHASE_GATE_RECOVERY_EXHAUSTED registration", () => {
  it("is registered in shared/publication-contract.ts PUBLICATION_REASON_CODES", () => {
    expect(PUBLICATION_REASON_CODES).toContain(TASK_1062_REASON_CODE);
  });

  it("is registered in shared/terminal-outcome.ts TERMINAL_OUTCOME_REASON_CODES", () => {
    expect(TERMINAL_OUTCOME_REASON_CODES).toContain(TASK_1062_REASON_CODE);
  });

  // The internal ADVISORY_REASON_CODES list is module-private; we exercise
  // bucket membership through the public assertion helper that V2 writers
  // call. The runtime cap-exhausted branch in phase-controller.ts writes
  // publicationState="advisory" + this reason code. If the bucket is wrong,
  // assertTerminalOutcomeReasonCodeForWrite will throw and the runtime
  // write will fail (the regression Task #1062 was opened to prevent).
  it("is accepted by V2 writer assertion when paired with publicationState='advisory'", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("advisory", TASK_1062_REASON_CODE),
    ).not.toThrow();
  });

  it("is REJECTED by V2 writer assertion when paired with publicationState='withheld' (must not collapse to withhold)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("withheld", TASK_1062_REASON_CODE),
    ).toThrow();
  });

  it("is REJECTED by V2 writer assertion when paired with publicationState='failed' (must not collapse to route_failed)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", TASK_1062_REASON_CODE),
    ).toThrow();
  });

  it("starts with the ADVISORY_ prefix (project-wide naming convention for advisory routes)", () => {
    expect(TASK_1062_REASON_CODE.startsWith("ADVISORY_")).toBe(true);
  });
});
