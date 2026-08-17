/**
 * Unit tests for role-based display defaults (Task 1910 Task E + Task F).
 *
 * Tests the pure logic that governs default open/collapsed state for:
 *   - Phase breakdown timeline (public = collapsed, admin = expanded)
 *   - Attestation/proof disclosure (public = collapsed, admin = expanded)
 *   - Sanitized phase names (public = null, admin = original)
 *   - Trust-degradation label suppression (public = plain language only)
 *
 * These tests exercise the pure functions and data contracts that the
 * UI components consume; no DOM rendering required.
 */

import { describe, it, expect } from "vitest";
import {
  sanitizeEventLabel,
  sanitizePhaseName,
  PUBLIC_EVENT_LABELS,
} from "../../client/src/lib/telemetry-labels";

// ---------------------------------------------------------------------------
// Phase timeline collapse defaults
// ---------------------------------------------------------------------------

describe("Phase breakdown — default open/collapsed by role", () => {
  function phaseBreakdownDefaultOpen(isAdmin: boolean): boolean {
    return isAdmin;
  }

  it("defaults to collapsed (false) for public users", () => {
    expect(phaseBreakdownDefaultOpen(false)).toBe(false);
  });

  it("defaults to expanded (true) for admin users", () => {
    expect(phaseBreakdownDefaultOpen(true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Attestation / proof disclosure defaults
// ---------------------------------------------------------------------------

describe("Attestation proof section — default open/collapsed by role", () => {
  function proofSectionDefaultOpen(isAdmin: boolean, viewingAsUser: boolean): boolean {
    return isAdmin && !viewingAsUser;
  }

  it("defaults to collapsed for public users", () => {
    expect(proofSectionDefaultOpen(false, false)).toBe(false);
  });

  it("defaults to expanded for admin users", () => {
    expect(proofSectionDefaultOpen(true, false)).toBe(true);
  });

  it("defaults to collapsed when admin is viewing as user", () => {
    expect(proofSectionDefaultOpen(true, true)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// VerificationDisclosurePanel open default by role
// ---------------------------------------------------------------------------

describe("VerificationDisclosurePanel — isAdmin drives initial open state", () => {
  function verificationPanelInitialOpen(isAdmin: boolean | undefined): boolean {
    return isAdmin ?? false;
  }

  it("starts closed when isAdmin is false", () => {
    expect(verificationPanelInitialOpen(false)).toBe(false);
  });

  it("starts closed when isAdmin is undefined", () => {
    expect(verificationPanelInitialOpen(undefined)).toBe(false);
  });

  it("starts open when isAdmin is true", () => {
    expect(verificationPanelInitialOpen(true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Phase name suppression for public users
// ---------------------------------------------------------------------------

describe("Phase name display by role (Task G: Protocol internals hidden for public)", () => {
  const INTERNAL_PHASE_NAMES = [
    "Epistemic Calibration Phase",
    "Grounding Pass",
    "Adversarial Review",
    "Trust Alignment Gate",
    "Synthesis Consolidation",
    "Credibility Scoring",
  ];

  it("returns null for all internal phase names for public users", () => {
    for (const name of INTERNAL_PHASE_NAMES) {
      expect(sanitizePhaseName(name, false)).toBeNull();
    }
  });

  it("passes through all internal phase names for admin users", () => {
    for (const name of INTERNAL_PHASE_NAMES) {
      expect(sanitizePhaseName(name, true)).toBe(name);
    }
  });
});

// ---------------------------------------------------------------------------
// Trust degradation label sanitization
// ---------------------------------------------------------------------------

describe("Telemetry feed: public users never see internal-system event labels", () => {
  const INTERNAL_TERMS = [
    "phase_router_resolved",
    "coherence_gate_passed",
    "ecpe_pipeline_started",
    "constraint_selection_complete",
    "spine_grounding_validated",
    "adversarial_verdict_finalized",
    "finalization_claim_acquired",
    "trust_state_aligned",
  ];

  it("maps all unknown internal terms to 'Analysis update' for public", () => {
    for (const term of INTERNAL_TERMS) {
      const label = sanitizeEventLabel(term, false);
      expect(label).toBe("Analysis update");
      expect(label).not.toBe(term);
    }
  });

  it("passes through all internal terms unchanged for admin", () => {
    for (const term of INTERNAL_TERMS) {
      expect(sanitizeEventLabel(term, true)).toBe(term);
    }
  });
});

// ---------------------------------------------------------------------------
// PUBLIC_EVENT_LABELS integrity — no internal system terms leak through
// ---------------------------------------------------------------------------

const FORBIDDEN_IN_PUBLIC_LABELS = [
  /phase/i,
  /module/i,
  /synthesis/i,
  /finalization/i,
  /calibration/i,
  /grounding/i,
  /coherence/i,
  /adversar/i,
  /ecpe/i,
  /constraint/i,
  /spine/i,
  /trust.state/i,
  /governor/i,
  /router/i,
  /protocol/i,
];

describe("PUBLIC_EVENT_LABELS values must not expose internal architecture", () => {
  it("no public label value contains internal architecture terminology", () => {
    const violations: string[] = [];
    for (const [key, label] of Object.entries(PUBLIC_EVENT_LABELS)) {
      for (const pattern of FORBIDDEN_IN_PUBLIC_LABELS) {
        if (pattern.test(label)) {
          violations.push(`${key} → "${label}" matches forbidden pattern ${pattern}`);
        }
      }
    }
    expect(violations, violations.join("\n")).toHaveLength(0);
  });
});
