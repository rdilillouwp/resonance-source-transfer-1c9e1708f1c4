/**
 * Fallback-vs-success distinction (Task #764 critical path).
 *
 * A run where any phase throws / degrades must NOT produce a "certified"
 * certificate. The terminal report must be classified as "degraded".
 *
 * Exercises pure helpers in `report-state.ts` to prove the certificate
 * class follows finalStatus deterministically.
 */

import { describe, it, expect } from "vitest";
import {
  computeReportState,
  deriveAnswerQuality,
  deriveRunState,
  type ReportStateFields,
} from "../../server/lib/runtime/report-state";

describe("Fallback-vs-success — degraded never reads as certified", () => {
  it("a clean success path produces certificationStatus=certified", () => {
    const r = computeReportState(
      "completed",
      "certified",
      "delivered",
      95,
      { qualityGate: { passed: true } },
    );
    expect(r.certificationStatus).toBe("certified");
    expect(r.runStatus).toBe("completed");
    expect(r.structuralIntegrity).toBe("pass");
    expect(r.answerQuality).toBe("pass");
  });

  it("a phase that throws (finalStatus=degraded) produces uncertified", () => {
    const r = computeReportState(
      "completed",
      "degraded",
      "degraded",
      60,
      { qualityGate: { passed: false } },
    );
    expect(r.certificationStatus).toBe("uncertified");
    expect(r.structuralIntegrity).toBe("degraded");
  });

  it("structuralIntegrity=fail when finalStatus=failed regardless of integrity score", () => {
    const r = computeReportState("failed", "failed", "failed", 95, null);
    expect(r.structuralIntegrity).toBe("fail");
    expect(r.certificationStatus).toBe("uncertified");
  });

  it("deriveRunState distinguishes CERTIFIED from PROVISIONAL on a degraded path", () => {
    const certifiedFields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "pass",
      answerQuality: "pass",
      certificationStatus: "certified",
      releaseStatus: "released",
    };
    const degradedFields: ReportStateFields = {
      runStatus: "completed",
      structuralIntegrity: "degraded",
      answerQuality: "provisional",
      certificationStatus: "uncertified",
      releaseStatus: "advisory_only",
    };
    expect(
      deriveRunState({
        reportState: certifiedFields,
        integrityScore: 90,
        answerPathComplete: true,
        certificationPathComplete: true,
      }),
    ).toBe("CERTIFIED");
    expect(
      deriveRunState({
        reportState: degradedFields,
        integrityScore: 60,
        answerPathComplete: true,
        certificationPathComplete: true,
      }),
    ).toBe("PROVISIONAL");
  });

  it("deriveAnswerQuality returns 'fail' when an explicit qualityGate failure is recorded", () => {
    expect(deriveAnswerQuality({ qualityGate: { passed: false } }, 90)).toBe("fail");
    expect(deriveAnswerQuality({ qualityGate: { passed: true } }, 50)).toBe("pass");
  });

  it("a fallback path (synthesised text but degraded final status) is NOT certified", () => {
    const r = computeReportState(
      "completed",
      "degraded",
      "degraded",
      40,
      { qualityGatePassed: false },
    );
    expect(r.certificationStatus).not.toBe("certified");
    // Run completed (display-wise) but it must read as PROVISIONAL or worse.
    expect(
      deriveRunState({
        reportState: r,
        integrityScore: 40,
        answerPathComplete: true,
        certificationPathComplete: true,
      }),
    ).not.toBe("CERTIFIED");
  });
});
