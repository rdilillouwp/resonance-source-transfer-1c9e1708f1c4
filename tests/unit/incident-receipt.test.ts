// Task #888 — Incident Receipt redaction + filename tests.
import { describe, it, expect } from "vitest";
import {
  buildIncidentReceipt,
  buildIncidentReceiptTxt,
  incidentReceiptFilename,
  INCIDENT_RECEIPT_FOOTER,
  SAFE_FALLBACK_LINE,
} from "../../client/src/lib/buildIncidentReceipt";

// (INCIDENT_RECEIPT_FOOTER intentionally references "Decision Certificate"
// to distinguish receipts from certificates — the only legal source.)

const baseStatus = (overrides: any = {}) => ({
  publicState: "withheld" as const,
  integrityScore: 42,
  confidenceScore: 38,
  runId: "run-test-1",
  verificationId: "abcd1234efgh5678",
  serverCompletedAt: "2026-04-21T12:00:00Z",
  failureSummary: "Result not certifiable.",
  failureReasons: ["Decision space contained a contradiction."],
  ...overrides,
});

describe("buildIncidentReceipt", () => {
  it("rejects building a receipt for a certified run", () => {
    expect(() => buildIncidentReceipt(baseStatus({ publicState: "certified" }) as any, "p", null))
      .toThrow();
  });

  it("redacts forbidden tokens from failureSummary", () => {
    const r = buildIncidentReceipt(
      baseStatus({ failureSummary: "HARDLOCK fired due to ades_diagnostic_leak_unrecoverable" }) as any,
      "prompt",
      null,
    );
    expect(r.failureSummary).toBe(SAFE_FALLBACK_LINE);
    expect(r.redactedFieldCount).toBeGreaterThan(0);
  });

  it("drops failureReasons bullets that contain forbidden tokens", () => {
    const r = buildIncidentReceipt(
      baseStatus({
        failureReasons: [
          "ok bullet",
          "VALID_DECISION leaked here",
          "ruleId: bad",
          "another ok bullet",
        ],
      }) as any,
      "prompt",
      null,
    );
    expect(r.failureReasons).toEqual(["ok bullet", "another ok bullet"]);
  });

  it("does not include a partialAnswer field on the minimal receipt", () => {
    // Task #888 4th-pass remediation: the Incident Receipt is the minimal
    // public record (runId, verifyId, timestamp, prompt, public state,
    // integrity, confidence, failureSummary, reasons, next steps, footer).
    // Partial answers, when present, live on the Run Outcome card only;
    // they must never be embedded in the receipt artifact.
    const r = buildIncidentReceipt(
      baseStatus({
        deliverable: { type: "user_partial_answer", body: "Here is some partial text." },
      }) as any,
      "prompt",
      null,
    );
    expect((r as any).partialAnswer).toBeUndefined();
    const txt = buildIncidentReceiptTxt(r);
    expect(txt).not.toContain("Here is some partial text.");
    expect(txt.toLowerCase()).not.toContain("partial answer");
  });

  it("emits the locked footer string", () => {
    const r = buildIncidentReceipt(baseStatus() as any, "prompt", null);
    expect(r.footer).toBe(INCIDENT_RECEIPT_FOOTER);
  });

  it("filename never contains 'certificate'", () => {
    const r = buildIncidentReceipt(baseStatus() as any, "prompt", null);
    expect(incidentReceiptFilename(r, "txt")).toBe("incident-receipt-run-test-1.txt");
    expect(incidentReceiptFilename(r, "pdf")).toBe("incident-receipt-run-test-1.pdf");
    expect(incidentReceiptFilename(r, "txt").toLowerCase()).not.toContain("certificate");
  });

  it("TXT output: 'certificate' appears only inside the locked footer disclaimer", () => {
    const r = buildIncidentReceipt(baseStatus() as any, "prompt", null);
    const txt = buildIncidentReceiptTxt(r);
    const withoutFooter = txt.replace(INCIDENT_RECEIPT_FOOTER, "");
    expect(withoutFooter.toLowerCase()).not.toContain("certificate");
  });

  it("TXT output never contains internal terminal-state tokens", () => {
    const r = buildIncidentReceipt(baseStatus() as any, "prompt", null);
    const txt = buildIncidentReceiptTxt(r);
    for (const token of ["VALID_DECISION", "DEGRADED_DECISION", "HARDLOCK", "breachType", "ruleId", "phaseId"]) {
      expect(txt).not.toContain(token);
    }
  });
});
