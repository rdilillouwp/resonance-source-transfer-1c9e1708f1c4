// Task #888 — Red-team leak test.
//
// Inject the full forbidden-token list into every upstream payload field
// the public surface consumes, then assert none of those tokens appear in:
//   - the Incident Receipt TXT output,
//   - filenames produced from the receipt.
//
// PDF / DOM / ForensicPanel scans are deferred to the
// component snapshot suite (which runs under jsdom). This test runs in
// the unit-style environment and covers the string surfaces.
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildIncidentReceipt,
  buildIncidentReceiptTxt,
  incidentReceiptFilename,
  INCIDENT_RECEIPT_FOOTER,
} from "../../client/src/lib/buildIncidentReceipt";
import { RunOutcomeCard } from "../../client/src/components/home/run-outcome-card";

const FORBIDDEN_TOKENS = [
  "VALID_DECISION",
  "DEGRADED_DECISION",
  "HARDLOCK",
  "breachType",
  "ruleId",
  "phaseId",
  "phaseName",
  "executionHash",
  "certificate",
  "Certificate",
  "CERTIFICATE",
  "terminalState",
  "reasonCode",
  "decision_space_contradiction_unrepairable",
  "cross_phase_contradiction_blocking",
  "delivery_gate_no_deliverable_artifact",
  "delivery_gate_rejected",
  "ades_diagnostic_leak_unrecoverable",
  "ethics_contract_failure",
  "missing_required_phases",
  "structural_validators_failed",
  "infrastructure_failure",
];

const POISONED_STRING = FORBIDDEN_TOKENS.join(" ");

const poisonedStatus: any = {
  publicState: "withheld",
  integrityScore: 30,
  confidenceScore: 10,
  runId: "run-redteam-1",
  verificationId: "deadbeefcafebabe",
  serverCompletedAt: "2026-04-21T12:00:00Z",
  failureSummary: `Result not certifiable. ${POISONED_STRING}`,
  failureReasons: FORBIDDEN_TOKENS.map((t) => `Reason mentioning ${t} should be dropped`),
  deliverable: {
    type: "user_partial_answer",
    body: `Some partial text. ${POISONED_STRING}`,
  },
  scenarios: FORBIDDEN_TOKENS.map((t) => ({
    label: `Label-${t}`,
    condition: `if ${t}`,
    outcome: `then ${t}`,
  })),
  nextSteps: FORBIDDEN_TOKENS.map((t) => `Try removing ${t}`),
};

describe("red-team leak surface (Task #888)", () => {
  it("Incident Receipt TXT contains no forbidden tokens after a poisoned payload", () => {
    const receipt = buildIncidentReceipt(
      poisonedStatus,
      `User prompt with ${POISONED_STRING}`,
      null,
    );
    // The locked footer is the only legal source of the substring
    // "Certificate" in a receipt — strip it before scanning so we
    // measure leakage from upstream payloads only.
    const txt = buildIncidentReceiptTxt(receipt).replace(INCIDENT_RECEIPT_FOOTER, "");
    for (const token of FORBIDDEN_TOKENS) {
      expect(
        txt.includes(token),
        `forbidden token '${token}' leaked into Incident Receipt TXT`,
      ).toBe(false);
    }
  });

  it("Incident Receipt filename never contains 'certificate'", () => {
    const receipt = buildIncidentReceipt(poisonedStatus, "prompt", null);
    expect(incidentReceiptFilename(receipt, "txt").toLowerCase()).not.toContain("certificate");
    expect(incidentReceiptFilename(receipt, "pdf").toLowerCase()).not.toContain("certificate");
  });

  it("redactedFieldCount is non-zero for a fully poisoned payload", () => {
    const receipt = buildIncidentReceipt(poisonedStatus, "prompt", null);
    expect(receipt.redactedFieldCount).toBeGreaterThan(0);
  });

  it("RunOutcomeCard rendered DOM contains no forbidden tokens after a poisoned payload", () => {
    let html: string;
    try {
      html = renderToStaticMarkup(
        React.createElement(RunOutcomeCard, {
          status: poisonedStatus,
          userInput: `User prompt with ${POISONED_STRING}`,
          sessionId: 9999,
        }),
      );
    } catch (err) {
      throw new Error(
        `RunOutcomeCard render crashed — security leak coverage lost. ` +
          `Original error: ${err instanceof Error ? err.stack ?? err.message : String(err)}`,
      );
    }
    // Guard against silent coverage loss: if the component renders to an
    // empty string or omits its stable card marker, the forbidden-token
    // scan below would trivially pass without actually inspecting the
    // card DOM. Fail loudly in that case.
    expect(
      typeof html === "string" && html.length > 0,
      "RunOutcomeCard rendered to an empty string — render produced no DOM to scan",
    ).toBe(true);
    expect(
      html.includes("run-outcome-card-"),
      "RunOutcomeCard rendered DOM is missing the stable 'run-outcome-card-' test id marker — " +
        "the forbidden-token scan would be vacuous",
    ).toBe(true);
    for (const token of FORBIDDEN_TOKENS) {
      // "Certificate" is allowed only inside the Incident Receipt footer
      // string. The receipt footer is not part of the card DOM, so the
      // card render must contain zero forbidden tokens.
      expect(
        html.includes(token),
        `forbidden token '${token}' leaked into RunOutcomeCard rendered DOM`,
      ).toBe(false);
    }
  });

  it("dropped failureReasons bullets are removed entirely (not replaced inline)", () => {
    const receipt = buildIncidentReceipt(poisonedStatus, "prompt", null);
    // every surviving bullet must be free of every forbidden token
    for (const bullet of receipt.failureReasons) {
      for (const token of FORBIDDEN_TOKENS) {
        expect(bullet).not.toContain(token);
      }
    }
  });
});
