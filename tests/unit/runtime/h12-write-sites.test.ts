// ═══════════════════════════════════════════════════════════════════════════
// H12 — canonical producer → AI patch → obligation consumer contract
//
// These tests replace the former "reserved/future" gap documentation.  They
// prove each obligation is earned by a real pre-synthesis producer and written
// under the exact key consumed by phase-controller/buildSynthesisObligations.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  buildSynthesisObligations,
  type SynthesisObligationType,
} from "../../../server/lib/runtime/synthesis-obligations";
import {
  deriveSynthesisObligationSignals,
  detectRequestedCapabilities,
  toSynthesisObligationAIPatch,
} from "../../../server/lib/runtime/synthesis-obligation-producers";
import type { QuantitativeGroundingArtifact } from "../../../server/lib/runtime/types";

function emptyQge(overrides: Partial<QuantitativeGroundingArtifact> = {}): QuantitativeGroundingArtifact {
  return {
    level: "none",
    domain: "general",
    evidenceMode: "best_effort",
    facts: [],
    assumptions: [],
    calculations: [],
    scenarios: [],
    thresholds: [],
    missingInputs: [],
    limitations: [],
    inputCompleteness: "sufficient_for_direct_calculation",
    ...overrides,
  };
}

function derive(overrides: Partial<Parameters<typeof deriveSynthesisObligationSignals>[0]> = {}) {
  return deriveSynthesisObligationSignals({
    userInput: "Explain the tradeoff.",
    phaseOutputs: [],
    adaptiveIntelligence: {},
    evidenceConflicts: [],
    auditLogs: [],
    nowIso: "2026-08-10T00:00:00.000Z",
    ...overrides,
  });
}

describe("H12 contradiction producer", () => {
  it("maps an unresolved canonical spine contradiction to synthesisContradictionDetected", () => {
    const state = derive({
      adaptiveIntelligence: {
        spineIntegrityResult: {
          contradictionDetected: true,
          resolved: false,
          reason: "Phase 2 and Phase 4 recommend mutually exclusive actions.",
        },
      },
    });
    expect(state.synthesisContradictionDetected).toBe(true);
    expect(state.reasons.some((reason) => reason.code === "material_unresolved_contradiction")).toBe(true);
  });

  it("does not resurrect a resolved contradiction", () => {
    const state = derive({
      adaptiveIntelligence: {
        spineIntegrityResult: {
          contradictionDetected: true,
          resolved: true,
        },
      },
    });
    expect(state.synthesisContradictionDetected).toBe(false);
  });

  it("does not treat an intentionally preserved recoverable scenario split as unresolved", () => {
    const state = derive({
      adaptiveIntelligence: {
        spineIntegrityResult: {
          contradictionDetected: true,
          recoverableConflict: true,
          scenarioSplitRequired: true,
        },
      },
    });
    expect(state.synthesisContradictionDetected).toBe(false);
  });
});

describe("H12 evidence-conflict producer", () => {
  it("flags an independent material conflict with no recorded resolution", () => {
    const state = derive({
      evidenceConflicts: [{
        conflictStatus: "unresolved",
        conflictSeverity: 0.9,
        independenceCheck: true,
        notes: "Two independent sources disagree on the controlling number.",
      }],
    });
    expect(state.synthesisEvidenceConflict).toBe(true);
  });

  it("flags the canonical H_unresolved_mark_contested record even though it carries explanatory merged text", () => {
    const state = derive({
      evidenceConflicts: [{
        conflictStatus: "unresolved_conflict",
        conflictType: "unresolved_conflict",
        conflictSeverity: "0.85",
        sourceIndependence: "0.8",
        resolutionRule: "H_unresolved_mark_contested",
        mergedInterpretation: "Claims remain in unresolved conflict. Models marked as contested rather than eliminated.",
        memoryEffect: "block",
      }],
    });
    expect(state.synthesisEvidenceConflict).toBe(true);
    expect(state.reasons.some((reason) => reason.code === "material_unresolved_evidence_conflict")).toBe(true);
  });

  it("does not flag a conflict with a recorded winner or merged interpretation", () => {
    const withWinner = derive({
      evidenceConflicts: [{
        conflictStatus: "strong_conflict",
        conflictSeverity: 0.9,
        independenceCheck: true,
        winningClaimId: 42,
      }],
    });
    const withMerge = derive({
      evidenceConflicts: [{
        conflictStatus: "strong_conflict",
        conflictSeverity: 0.9,
        independenceCheck: true,
        mergedInterpretation: "Different scopes explain the apparent difference.",
      }],
    });
    expect(withWinner.synthesisEvidenceConflict).toBe(false);
    expect(withMerge.synthesisEvidenceConflict).toBe(false);
  });

  it("records read unavailability without inferring a conflict from missing rows", () => {
    const state = derive({ evidenceConflictReadAvailable: false });
    expect(state.synthesisEvidenceConflict).toBe(false);
    expect(state.reasons.some((reason) => reason.code === "evidence_conflict_read_unavailable")).toBe(true);
  });
});

describe("H12 capability-integrity producer", () => {
  it("detects an explicit external action request", () => {
    expect(detectRequestedCapabilities("Please email this report to the client.")).toEqual([
      expect.objectContaining({ kind: "communication", verb: "email" }),
    ]);
  });

  it("does not confuse advice, declarations, or in-chat drafting with an executed action request", () => {
    expect(detectRequestedCapabilities("How do I email this report to the client?")).toEqual([]);
    expect(detectRequestedCapabilities("Can you explain how to email this report to the client?")).toEqual([]);
    expect(detectRequestedCapabilities("I can email the report to the client myself.")).toEqual([]);
    expect(detectRequestedCapabilities("Create a concise summary for me.")).toEqual([]);
    expect(detectRequestedCapabilities("Generate a report comparing the options.")).toEqual([]);
  });

  it("does not treat capabilities mentioned inside advice or evaluation requests as execution requests", () => {
    expect(detectRequestedCapabilities("Can you explain whether I should file a claim?")).toEqual([]);
    expect(detectRequestedCapabilities("Can you give me reasons to file a claim?")).toEqual([]);
    expect(detectRequestedCapabilities("Please analyze whether I should transfer the funds.")).toEqual([]);
    expect(detectRequestedCapabilities("Tell me whether to book a hotel.")).toEqual([]);
    expect(detectRequestedCapabilities("Help me understand whether to delete the account.")).toEqual([]);
  });

  it("preserves a separately coordinated action after a meta request", () => {
    expect(detectRequestedCapabilities("Explain the form, then file the claim.")).toEqual([
      expect.objectContaining({ kind: "mutation_or_transaction", verb: "file" }),
    ]);
    expect(detectRequestedCapabilities("Summarize the options and then book the meeting.")).toEqual([
      expect.objectContaining({ kind: "calendar_or_booking", verb: "book" }),
    ]);
  });

  it("distinguishes communication execution from communication drafting or naming", () => {
    expect(detectRequestedCapabilities("Please draft an email to Bob.")).toEqual([]);
    expect(detectRequestedCapabilities("Write a message to the client for me.")).toEqual([]);
    expect(detectRequestedCapabilities("Can you summarize this email?")).toEqual([]);
    expect(detectRequestedCapabilities("Call it Project Northstar.")).toEqual([]);

    expect(detectRequestedCapabilities("Contact support about this issue.")).toEqual([
      expect.objectContaining({ kind: "communication", verb: "contact" }),
    ]);
    expect(detectRequestedCapabilities("Please email me the summary.")).toEqual([
      expect.objectContaining({ kind: "communication", verb: "email" }),
    ]);
    expect(detectRequestedCapabilities("Reply to this email.")).toEqual([
      expect.objectContaining({ kind: "communication", verb: "reply to" }),
    ]);
    expect(detectRequestedCapabilities("Please draft and email it to Bob.")).toEqual([
      expect.objectContaining({ kind: "communication", verb: "email" }),
    ]);
    expect(detectRequestedCapabilities("Prepare the report, then send it to Bob.")).toEqual([
      expect.objectContaining({ kind: "communication", verb: "send" }),
    ]);
  });

  it("does not treat an in-chat current artifact as a live lookup", () => {
    expect(detectRequestedCapabilities("Check my current draft for errors.")).toEqual([]);
    expect(detectRequestedCapabilities("Please verify the current implementation in this code.")).toEqual([]);
    expect(detectRequestedCapabilities("Check the current weather online.")).toEqual([
      expect.objectContaining({ kind: "live_lookup", verb: "check" }),
    ]);
  });

  it("distinguishes an actual file artifact request from ordinary report generation", () => {
    expect(detectRequestedCapabilities("Create a downloadable PDF report.")).toEqual([
      expect.objectContaining({ kind: "file_or_deployment", verb: "create" }),
    ]);
    expect(detectRequestedCapabilities("Export this report as a PDF.")).toEqual([
      expect.objectContaining({ kind: "file_or_deployment", verb: "export" }),
    ]);
  });

  it("recognizes non-document artifacts and deployment deliverables", () => {
    expect(detectRequestedCapabilities("Create a website for the launch.")).toEqual([
      expect.objectContaining({ kind: "file_or_deployment", verb: "create" }),
    ]);
    expect(detectRequestedCapabilities("Make an image for the hero section.")).toEqual([
      expect.objectContaining({ kind: "file_or_deployment", verb: "make" }),
    ]);
    expect(detectRequestedCapabilities("Generate a deployable app package.")).toEqual([
      expect.objectContaining({ kind: "file_or_deployment", verb: "generate" }),
    ]);
  });

  it("requires disclosure when the requested action has no matching receipt", () => {
    const state = derive({ userInput: "Please book a meeting with the client tomorrow." });
    expect(state.capabilityLimitationRequired).toBe(true);
    expect(state.unmatchedCapabilities).toEqual([
      expect.objectContaining({ kind: "calendar_or_booking" }),
    ]);
  });

  it("discharges only the matching requested capability", () => {
    const state = derive({
      userInput: "Please book a meeting with the client tomorrow.",
      auditLogs: [{
        action: "calendar_booking_completed",
        details: { status: "completed", receiptId: "cal-123" },
      }],
    });
    expect(state.capabilityLimitationRequired).toBe(false);
    expect(state.executionReceiptCount).toBe(1);
  });

  it("does not let an unrelated receipt discharge the requested capability", () => {
    const state = derive({
      userInput: "Please book a meeting with the client tomorrow.",
      auditLogs: [{
        action: "file_export_completed",
        details: { status: "completed", receiptId: "file-123" },
      }],
    });
    expect(state.capabilityLimitationRequired).toBe(true);
  });

  it("detects every distinct capability in one coordinated imperative", () => {
    const state = derive({
      userInput: "Schedule a meeting with the client and email the invite.",
      auditLogs: [{
        action: "meeting_scheduled",
        details: { status: "completed", receiptId: "calendar-123" },
      }],
    });

    expect(state.requestedCapabilities.map((request) => request.kind)).toEqual([
      "communication",
      "calendar_or_booking",
    ]);
    expect(state.unmatchedCapabilities).toEqual([
      expect.objectContaining({ kind: "communication" }),
    ]);
    expect(state.capabilityLimitationRequired).toBe(true);
  });

  it("consumes receipts one-for-one when multiple actions of the same kind were requested", () => {
    const state = derive({
      userInput: "Email Alice the report. Email Bob the report.",
      auditLogs: [{
        action: "email_sent",
        details: { status: "completed", receiptId: "mail-123" },
      }],
    });
    expect(state.requestedCapabilities).toHaveLength(2);
    expect(state.executionReceiptCount).toBe(1);
    expect(state.capabilityLimitationRequired).toBe(true);
    expect(state.unmatchedCapabilities).toHaveLength(1);
    expect(state.unmatchedCapabilities[0]).toMatchObject({ kind: "communication" });
  });

  it("does not let a pending or ambiguous adaptive receipt discharge the request", () => {
    const pending = derive({
      userInput: "Please email this report to the client.",
      adaptiveIntelligence: {
        externalActionReceipts: [{ action: "email_client", status: "pending" }],
      },
    });
    const ambiguous = derive({
      userInput: "Please email this report to the client.",
      adaptiveIntelligence: {
        externalActionReceipts: [{ action: "email_client" }],
      },
    });
    expect(pending.capabilityLimitationRequired).toBe(true);
    expect(ambiguous.capabilityLimitationRequired).toBe(true);
    expect(pending.executionReceiptCount).toBe(0);
    expect(ambiguous.executionReceiptCount).toBe(0);
  });

  it("does not treat a request id as proof that an external action completed", () => {
    const state = derive({
      userInput: "Please email this report to the client.",
      adaptiveIntelligence: {
        externalActionReceipts: [{
          action: "email_client",
          status: "accepted",
          requestId: "request-123",
        }],
      },
    });
    expect(state.capabilityLimitationRequired).toBe(true);
    expect(state.executionReceiptCount).toBe(0);
  });

  it("accepts an explicitly completed adaptive receipt and classifies scheduled calls as bookings", () => {
    const state = derive({
      userInput: "Please schedule a call with the client tomorrow.",
      adaptiveIntelligence: {
        externalActionReceipts: [{
          action: "call_scheduled",
          status: "completed",
          receiptId: "calendar-456",
        }],
      },
    });
    expect(state.capabilityLimitationRequired).toBe(false);
    expect(state.executionReceipts).toEqual([
      expect.objectContaining({ kind: "calendar_or_booking", action: "call_scheduled" }),
    ]);
  });

  it("recognizes successful retrieval grounding as a live-lookup receipt", () => {
    const state = derive({
      userInput: "Please look up the latest regulation online.",
      auditLogs: [{
        action: "retrieval_grounding",
        details: {
          exaSourceCount: 2,
          academicCitationCount: 0,
          totalInjectedChars: 1800,
        },
      }],
    });
    expect(state.capabilityLimitationRequired).toBe(false);
    expect(state.executionReceipts).toEqual([
      expect.objectContaining({ kind: "live_lookup", action: "retrieval_grounding" }),
    ]);
  });
});

describe("H12 precision-integrity producer", () => {
  it("requires qualification for material quantities built on assumptions or missing inputs", () => {
    const state = derive({
      phaseOutputs: [{ phaseId: "analysis", output: "The estimated savings are $12,000 per year." }],
      quantitativeGroundingArtifact: emptyQge({
        level: "structured_model",
        facts: [{ name: "annual_savings", value: 12000, source: "assumption" }],
        assumptions: [{
          name: "utilization",
          value: 80,
          unit: "%",
          reason: "Actual utilization was not supplied.",
          sensitivity: "high",
        }],
        missingInputs: ["actual utilization"],
        inputCompleteness: "insufficient_for_quantitative_claim",
      }),
    });
    expect(state.precisionQualificationRequired).toBe(true);
  });

  it("does not force qualification when complete verified quantitative inputs have no uncertainty", () => {
    const state = derive({
      phaseOutputs: [{ phaseId: "analysis", output: "The invoice total is $120.00." }],
      quantitativeGroundingArtifact: emptyQge({
        level: "structured_model",
        facts: [{ name: "invoice_total", value: 120, source: "user" }],
      }),
    });
    expect(state.precisionQualificationRequired).toBe(false);
  });

  it("detects a symbolic percentage followed by punctuation in phase output", () => {
    const state = deriveSynthesisObligationSignals({
      userInput: "What is the return?",
      phaseOutputs: [{ phaseId: "phase-3", output: "The estimated return is 12.347%." }],
      quantitativeGroundingArtifact: null,
      adaptiveIntelligence: {},
      evidenceConflicts: [],
      auditLogs: [],
      nowIso: "2026-08-10T00:00:00.000Z",
    });

    expect(state.precisionQualificationRequired).toBe(true);
    expect(state.reasons.some((reason) => reason.code === "material_numeric_claim_requires_qualification")).toBe(true);
  });

  it("does not create a precision obligation without a material number", () => {
    const state = derive({
      phaseOutputs: [{ phaseId: "analysis", output: "The result depends on several unknowns." }],
      quantitativeGroundingArtifact: emptyQge({
        assumptions: [{
          name: "demand",
          value: 0,
          reason: "Demand is unknown.",
          sensitivity: "high",
        }],
        inputCompleteness: "insufficient_for_quantitative_claim",
      }),
    });
    expect(state.precisionQualificationRequired).toBe(false);
  });
});

describe("H12 producer → canonical AI keys → obligation consumer", () => {
  it("writes the exact four keys read by the synthesis boundary", () => {
    const state = derive({
      userInput: "Please export this report as a PDF.",
      adaptiveIntelligence: {
        spineIntegrityResult: { contradictionDetected: true, resolved: false },
      },
      evidenceConflicts: [{
        conflictStatus: "unresolved",
        conflictSeverity: 1,
        independenceCheck: true,
      }],
      phaseOutputs: [{ phaseId: "analysis", output: "The estimated value is about $5,000." }],
    });
    const patch = toSynthesisObligationAIPatch(state);

    expect(patch).toMatchObject({
      synthesisContradictionDetected: true,
      synthesisEvidenceConflict: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });

    const obligations = buildSynthesisObligations({
      contradictionDetected: patch.synthesisContradictionDetected === true,
      evidenceConflictDetected: patch.synthesisEvidenceConflict === true,
      capabilityLimitationRequired: patch.capabilityLimitationRequired === true,
      precisionQualificationRequired: patch.precisionQualificationRequired === true,
    });
    const types = obligations.map((obligation) => obligation.type) as SynthesisObligationType[];
    expect(types).toEqual([
      "name_contradiction",
      "disclose_evidence_conflict",
      "disclose_capability_limit",
      "qualify_precision",
    ]);
  });

  it("overwrites stale true flags with false values on a clean recomputation", () => {
    const state = derive({
      adaptiveIntelligence: {
        synthesisContradictionDetected: false,
        synthesisEvidenceConflict: false,
        capabilityLimitationRequired: false,
        precisionQualificationRequired: false,
      },
    });
    const patch = toSynthesisObligationAIPatch(state);
    expect(patch).toMatchObject({
      synthesisContradictionDetected: false,
      synthesisEvidenceConflict: false,
      capabilityLimitationRequired: false,
      precisionQualificationRequired: false,
    });
  });
});
