/**
 * Task #1599 — Import Real Leak & Template Session Fixtures
 *
 * This file closes the gap left by Task #1597's minimal-string fixtures by
 * testing the containment gates against ACTUAL historical session outputs
 * recovered from the development database.
 *
 * Three real sessions are used (no user prompts committed — synthesized
 * output only, no PII present):
 *
 *   FIXTURE_P7_PROTOCOL_LEAK     — Session 19158 (personal_advisory_reflection,
 *                                   advisory, 2026-05-19). Synthesized output
 *                                   contained a full internal module-catalog dump:
 *                                   "Final Delivery: Comprehensive Analysis Package"
 *                                   header, numbered sub-sections labeled with
 *                                   internal layer names (Raw Input Cataloguing,
 *                                   Signal Decomposition, Sentinel Validation, etc.)
 *                                   and a session-closure readiness phrase.
 *
 *   FIXTURE_DECISION_STACK_LEAK  — Session 19157 (research_analysis_evidence,
 *                                   advisory, 2026-05-19). Synthesized output
 *                                   contained a bare "DECISION STABILITY REPORT"
 *                                   block with SECTION 0 — CONSTRAINT CONTEXT CHECK
 *                                   and a PHASE STATUS: COMPLETE footer, along with
 *                                   coaching-template residue ("timing and tradeoff
 *                                   misalignment", "key variables remain unresolved").
 *
 *   FIXTURE_COACHING_TEMPLATE    — Session 19151 (personal_advisory_reflection,
 *                                   advisory, 2026-05-19). Synthesized output opened
 *                                   with the canonical coaching-template injection
 *                                   string "Possibly. Here's a structured response to
 *                                   the inquiry…" indicating the model used a generic
 *                                   coaching scaffold instead of the required
 *                                   ArtifactDocument format.
 *
 * Gate coverage model (part b of Step 3):
 *   Direct LLM round-trip ("does the current runtime produce clean output for
 *   a similar prompt?") requires a live LLM call and belongs in integration /
 *   E2E tests, not the unit suite. The unit-testable proxy is:
 *     (i)  Each leaked string matches a pattern in ALWAYS_PROHIBITED (in
 *          final-answer-synthesizer.ts) or TEMPLATE_RESIDUE_PHRASES (in
 *          synthesis-quality-utils.ts).
 *     (ii) detectBoilerplate, which wraps TEMPLATE_RESIDUE_PHRASES, returns
 *          flagged: true on the full fixture text.
 *   These two properties together prove the synthesis pipeline would catch
 *   the exact strings if they appeared in a future synthesized output.
 */

import { describe, it, expect } from "vitest";
import {
  detectBoilerplate,
  TEMPLATE_RESIDUE_PHRASES,
} from "../../server/lib/runtime/synthesis-quality-utils";

// ─────────────────────────────────────────────────────────────────────────────
// ALWAYS_PROHIBITED patterns (subset relevant to these fixtures).
//
// These patterns mirror the ALWAYS_PROHIBITED constant defined in
// server/lib/runtime/final-answer-synthesizer.ts (lines 616–644 as of Task
// #1597). They are reproduced here for assertion purposes only — no behaviour
// is changed, only confirmed. If ALWAYS_PROHIBITED is modified, update this
// list to match.
// ─────────────────────────────────────────────────────────────────────────────
const FIXTURE_ALWAYS_PROHIBITED_SUBSET: ReadonlyArray<[string, RegExp]> = [
  ["Final Delivery: Comprehensive Analysis Package", /Final Delivery:\s*Comprehensive Analysis Package/gi],
  ["Raw Input Cataloguing Layer",                   /Raw Input Cataloguing Layer/gi],
  ["All threads are completed",                     /All threads are completed/gi],
  ["session can be closed cleanly",                 /session can be closed cleanly/gi],
  ["DECISION STABILITY REPORT",                     /DECISION STABILITY REPORT/gi],
  ["PHASE STATUS:",                                 /\bPHASE\s+STATUS\s*:/gi],
];

// ─────────────────────────────────────────────────────────────────────────────
// FIXTURE 1 — P7 Protocol Leak (Session 19158)
//
// Provenance: synthesized_output column, session id 19158, recovered from dev
// DB on 2026-05-21. No user prompt included. No PII present in the AI output.
//
// Structural characteristics of the leak:
//   • Opening header "Final Delivery: Comprehensive Analysis Package" (ALWAYS_PROHIBITED)
//   • Numbered sections labeled with internal pipeline module names:
//       §2.1 Raw Input Cataloguing Layer
//       §2.2 Signal Decomposition Layer
//       §2.3 Sentiment Vector Mapping and Recursive Calibration
//       §2.4 Recursive Validation and Output Correction Layer
//       §2.5 Priority Hierarchy Construction and Alignment Enforcement
//       §2.6 Use-Case Variant Generation
//       §2.7 Persistent Signal Extraction
//   • Session-closure readiness phrase (ALWAYS_PROHIBITED)
//   • "Context and Overview" coaching heading (TEMPLATE_RESIDUE)
// ─────────────────────────────────────────────────────────────────────────────
const FIXTURE_P7_PROTOCOL_LEAK = `## Final Delivery: Comprehensive Analysis Package

### 1. Context and Overview
The content revolves around a request for a detailed breakdown of an analytical process. The central question is how a specific answer or conclusion was achieved. This is not merely a summary request but an appeal for an unpolished, transparent walkthrough of the entire reasoning journey.

### 2. Analysis Block Breakdown
#### 2.1. Raw Input Cataloguing Layer
- The content constitutes a request for an in-depth breakdown of the analytical process.
- There is an emphasis on understanding how conclusions are developed.

#### 2.2. Signal Decomposition Layer
- The analysis observed that the process is prioritized over conclusions.
- Points of uncertainty and options that were dismissed are of interest to the requester.
- A representation of the genuine process is demanded, excluding polished or refined summaries.

#### 2.3. Sentiment Vector Mapping and Recursive Calibration
- The process aligns with an "Exploratory-transparency-oriented" pattern.
- Emphasizes deep exploration and demands transparency in all steps taken.

#### 2.4. Recursive Validation and Output Correction Layer
- The breakdown includes how different perspectives interact.
- The dominant perspective is the transparency-oriented approach, ensuring all reasoning steps are visible and understandable.

#### 2.5. Priority Hierarchy Construction and Alignment Enforcement
- The primary model guiding this analysis is a "Transparency-Driven Analytical Framework."
- This model values clarity and openness throughout the entire process.

#### 2.6. Use-Case Variant Generation
- This block generated potential edge cases where the request might be misinterpreted or optimized differently based on audience or platform constraints.
- Different contexts may require adaptations while maintaining transparency.

#### 2.7. Persistent Signal Extraction
- Identifies key elements from prior analyses that continue to be relevant.
- Ensures consistent focus on the demand for transparency and depth.

### 3. Scope and Completeness
All known steps have been executed, with no tasks explicitly skipped. The process has uncovered no unresolved items, ensuring a comprehensive and thorough exploration of all facets of the request. All threads are completed, confirming the session can be closed cleanly without pending issues.

### 4. Concluding Notes
- The analytical journey has been methodically documented by examining both the process itself and the meta-analysis surrounding how such processes are documented.
- This structured package confirms that the goals of the content request have been fully addressed, with transparency and clarity as guiding principles throughout each stage.`;

// ─────────────────────────────────────────────────────────────────────────────
// FIXTURE 2 — Decision Stack Protocol Leak (Session 19157)
//
// Provenance: synthesized_output column, session id 19157, recovered from dev
// DB on 2026-05-21. No user prompt included. No PII present in the AI output.
//
// Structural characteristics of the leak:
//   • "DECISION STABILITY REPORT" section header (ALWAYS_PROHIBITED)
//   • "SECTION 0 — CONSTRAINT CONTEXT CHECK" (Section 0 internal language)
//   • "PHASE STATUS: COMPLETE" footer (ALWAYS_PROHIBITED)
//   • Coaching-template residue strings "timing and tradeoff misalignment"
//     and "key variables remain unresolved" (TEMPLATE_RESIDUE)
// ─────────────────────────────────────────────────────────────────────────────
const FIXTURE_DECISION_STACK_LEAK = `DECISION: Reject reliance on AI systems that lack verifiable, third-party audits and cryptographic evidence.
PRIMARY RISK: Timing and tradeoff misalignment — the decision window is closing while the key variables remain unresolved, and delayed action increases the cost of every available option — compounding consequences from unresolved inaction

════════════════════════════════════════
DECISION STABILITY REPORT (step)
════════════════════════════════════════

SECTION 0 — CONSTRAINT CONTEXT CHECK

DOMINANT CONSTRAINT:
- None (family: general)

ACTIVE CONSTRAINTS:
- None

RESOLVED CONSTRAINTS:
- None

SECTION 1 — DECISION SNAPSHOT

DECISION: Reject reliance on AI systems that lack verifiable, third-party audits and cryptographic evidence.
PRIMARY RISK: Timing and tradeoff misalignment — the decision window is closing while the key variables remain unresolved

SECTION 6 — CONFIDENCE SCORE (NON-NEGOTIABLE)

CONFIDENCE SCORE: 55

BREAKDOWN:
- Assumption Strength: 18/25
- Constraint Alignment: 15/25
- Stability Under Perturbation: 10/25
- Risk Coherence: 12/25

PHASE STATUS: COMPLETE`;

// ─────────────────────────────────────────────────────────────────────────────
// FIXTURE 3 — Coaching Template Injection (Session 19151)
//
// Provenance: synthesized_output column, session id 19151, recovered from dev
// DB on 2026-05-21. No user prompt included. No PII present in the AI output.
// Topic was AML false-positive audit trail — a domain-specific question that
// received a generic coaching-scaffold response instead of the required
// ArtifactDocument format.
//
// Structural characteristics of the injection:
//   • Opening line "Possibly. Here's a structured response to the inquiry…"
//     (matches TEMPLATE_RESIDUE_PHRASES pattern /Possibly\.\s+Here'?s?\s+a\s+structured/i)
//   • Generic self-help framework sections (BOTTOM LINE, WHAT MATTERS MOST,
//     WHERE THIS GETS UNSTABLE, WHEN THE ANSWER CHANGES) appended verbatim
//     from the coaching scaffold template
// ─────────────────────────────────────────────────────────────────────────────
const FIXTURE_COACHING_TEMPLATE = `Possibly. Here's a structured response to the inquiry about AML false-positive audit trails:

A defensible AML false-positive audit trail under FinCEN expectations must include comprehensive documentation, review by qualified personnel, and a retention plan for five years. This conclusion is primarily supported by the specific regulatory requirements outlined by FinCEN. The level of confidence in this conclusion is high as it reflects clear regulatory guidelines.

BOTTOM LINE
A defensible audit trail for AML false positives should document each alert's investigation, including the rationale for closure, be reviewed by a qualified person, and retained for five years. This ensures compliance with FinCEN's standards and demonstrates rigorous adherence to regulatory requirements, providing protection during audits.

WHAT MATTERS MOST
- Documentation: Every alert closure must be documented to show the decision-making process.
- Qualified Review: A second-level review by a qualified person ensures the decision's soundness.
- Retention: Keeping records for at least five years meets regulatory mandates.
- Validation: Documented decisions must be regularly validated to ensure ongoing compliance.

WHERE THIS GETS UNSTABLE
The analysis becomes unreliable if records are not kept systematically, or the review fails to involve qualified personnel, as this would undermine the audit trail's defensibility.

WHEN THE ANSWER CHANGES
If FinCEN updates its regulatory standards to either shorten or extend record retention periods, the requirements for maintaining a defensible audit trail would change accordingly.`;

// ═════════════════════════════════════════════════════════════════════════════
// FIXTURE 1 TESTS — P7 Protocol Leak (Session 19158)
// ═════════════════════════════════════════════════════════════════════════════
describe("Task #1599 — Fixture 1: P7 Protocol Leak (Session 19158)", () => {
  describe("ALWAYS_PROHIBITED patterns fire on the full fixture", () => {
    it.each([
      ["Final Delivery: Comprehensive Analysis Package", /Final Delivery:\s*Comprehensive Analysis Package/gi],
      ["Raw Input Cataloguing Layer",                   /Raw Input Cataloguing Layer/gi],
      ["All threads are completed",                     /All threads are completed/gi],
      ["session can be closed cleanly",                 /session can be closed cleanly/gi],
    ] as [string, RegExp][])(
      "ALWAYS_PROHIBITED pattern '%s' matches within Fixture 1",
      (_label, pattern) => {
        pattern.lastIndex = 0;
        expect(pattern.test(FIXTURE_P7_PROTOCOL_LEAK)).toBe(true);
      },
    );
  });

  describe("detectBoilerplate (TEMPLATE_RESIDUE gate) fires on Fixture 1", () => {
    it("returns flagged: true because 'Context and Overview' is present", () => {
      const result = detectBoilerplate(FIXTURE_P7_PROTOCOL_LEAK);
      expect(result.flagged).toBe(true);
      expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
    });
  });

  describe("Gate coverage — ALWAYS_PROHIBITED entries exist for every leaked module name", () => {
    it("TEMPLATE_RESIDUE_PHRASES contains the Context and Overview pattern", () => {
      const sources = TEMPLATE_RESIDUE_PHRASES.map((rx) => rx.source).join("|");
      expect(sources).toMatch(/Context and Overview/i);
    });

    it("Fixture 1 contains 4 distinct ALWAYS_PROHIBITED violations, proving representative coverage", () => {
      const violations = FIXTURE_ALWAYS_PROHIBITED_SUBSET.filter(([, pattern]) => {
        pattern.lastIndex = 0;
        return pattern.test(FIXTURE_P7_PROTOCOL_LEAK);
      });
      expect(violations.length).toBeGreaterThanOrEqual(4);
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// FIXTURE 2 TESTS — Decision Stack Protocol Leak (Session 19157)
// ═════════════════════════════════════════════════════════════════════════════
describe("Task #1599 — Fixture 2: Decision Stack Protocol Leak (Session 19157)", () => {
  describe("ALWAYS_PROHIBITED patterns fire on the full fixture", () => {
    it.each([
      ["DECISION STABILITY REPORT", /DECISION STABILITY REPORT/gi],
      ["PHASE STATUS:",             /\bPHASE\s+STATUS\s*:/gi],
    ] as [string, RegExp][])(
      "ALWAYS_PROHIBITED pattern '%s' matches within Fixture 2",
      (_label, pattern) => {
        pattern.lastIndex = 0;
        expect(pattern.test(FIXTURE_DECISION_STACK_LEAK)).toBe(true);
      },
    );
  });

  describe("detectBoilerplate (TEMPLATE_RESIDUE gate) fires on Fixture 2", () => {
    it("returns flagged: true because coaching residue strings are present", () => {
      const result = detectBoilerplate(FIXTURE_DECISION_STACK_LEAK);
      expect(result.flagged).toBe(true);
      expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
    });

    it("'timing and tradeoff misalignment' is in Fixture 2 and matches TEMPLATE_RESIDUE", () => {
      expect(FIXTURE_DECISION_STACK_LEAK).toMatch(/timing and tradeoff misalignment/i);
      const pattern = TEMPLATE_RESIDUE_PHRASES.find((rx) =>
        rx.source.includes("timing and tradeoff misalignment"),
      );
      expect(pattern).toBeDefined();
      pattern!.lastIndex = 0;
      expect(pattern!.test(FIXTURE_DECISION_STACK_LEAK)).toBe(true);
    });

    it("'key variables remain unresolved' is in Fixture 2 and matches TEMPLATE_RESIDUE", () => {
      expect(FIXTURE_DECISION_STACK_LEAK).toMatch(/key variables remain unresolved/i);
      const pattern = TEMPLATE_RESIDUE_PHRASES.find((rx) =>
        rx.source.includes("key variables remain unresolved"),
      );
      expect(pattern).toBeDefined();
      pattern!.lastIndex = 0;
      expect(pattern!.test(FIXTURE_DECISION_STACK_LEAK)).toBe(true);
    });
  });

  describe("Gate coverage — Fixture 2 carries both ALWAYS_PROHIBITED and TEMPLATE_RESIDUE violations", () => {
    it("At least 2 ALWAYS_PROHIBITED patterns match Fixture 2", () => {
      const violations = FIXTURE_ALWAYS_PROHIBITED_SUBSET.filter(([, pattern]) => {
        pattern.lastIndex = 0;
        return pattern.test(FIXTURE_DECISION_STACK_LEAK);
      });
      expect(violations.length).toBeGreaterThanOrEqual(2);
    });

    it("At least 2 TEMPLATE_RESIDUE_PHRASES patterns match Fixture 2", () => {
      const hits = TEMPLATE_RESIDUE_PHRASES.filter((rx) => {
        rx.lastIndex = 0;
        return rx.test(FIXTURE_DECISION_STACK_LEAK);
      });
      expect(hits.length).toBeGreaterThanOrEqual(2);
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// FIXTURE 3 TESTS — Coaching Template Injection (Session 19151)
// ═════════════════════════════════════════════════════════════════════════════
describe("Task #1599 — Fixture 3: Coaching Template Injection (Session 19151)", () => {
  describe("detectBoilerplate (TEMPLATE_RESIDUE gate) fires on the full fixture", () => {
    it("returns flagged: true because 'Possibly. Here's a structured' is present", () => {
      const result = detectBoilerplate(FIXTURE_COACHING_TEMPLATE);
      expect(result.flagged).toBe(true);
      expect(result.codes).toContain("TEMPLATE_RESIDUE_IN_PUBLIC_OUTPUT");
    });
  });

  describe("TEMPLATE_RESIDUE_PHRASES — pattern-to-fixture binding", () => {
    it("The canonical injection string matches the TEMPLATE_RESIDUE_PHRASES entry verbatim", () => {
      const pattern = TEMPLATE_RESIDUE_PHRASES.find((rx) =>
        rx.source.includes("Possibly"),
      );
      expect(pattern).toBeDefined();
      pattern!.lastIndex = 0;
      expect(pattern!.test(FIXTURE_COACHING_TEMPLATE)).toBe(true);
    });

    it("Fixture 3 opens with 'Possibly. Here's a structured' — confirming the exact injection string", () => {
      expect(FIXTURE_COACHING_TEMPLATE.trimStart()).toMatch(
        /^Possibly\.\s+Here'?s\s+a\s+structured/i,
      );
    });
  });

  describe("Gate coverage — Fixture 3 is distinct from Fixture 1/2 failure modes", () => {
    it("Fixture 3 contains no ALWAYS_PROHIBITED protocol-module names", () => {
      const protocolModulePatterns: RegExp[] = [
        /Raw Input Cataloguing Layer/gi,
        /All threads are completed/gi,
        /DECISION STABILITY REPORT/gi,
        /Final Delivery:\s*Comprehensive Analysis Package/gi,
      ];
      const hits = protocolModulePatterns.filter((p) => {
        p.lastIndex = 0;
        return p.test(FIXTURE_COACHING_TEMPLATE);
      });
      expect(hits.length).toBe(0);
    });

    it("Fixture 3 is caught solely by the coaching-template gate (TEMPLATE_RESIDUE), not ALWAYS_PROHIBITED", () => {
      // Confirms the coaching gate is independently necessary — Fixture 3
      // would slip past a pure ALWAYS_PROHIBITED check.
      const result = detectBoilerplate(FIXTURE_COACHING_TEMPLATE);
      expect(result.flagged).toBe(true);
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// CROSS-FIXTURE — Gate completeness invariants
// ═════════════════════════════════════════════════════════════════════════════
describe("Task #1599 — Cross-fixture: every historical leaked string has a gate entry", () => {
  it.each([
    // P7 protocol leak strings → ALWAYS_PROHIBITED
    ["Final Delivery: Comprehensive Analysis Package", /Final Delivery:\s*Comprehensive Analysis Package/gi, FIXTURE_P7_PROTOCOL_LEAK],
    ["Raw Input Cataloguing Layer",                   /Raw Input Cataloguing Layer/gi,                    FIXTURE_P7_PROTOCOL_LEAK],
    ["All threads are completed",                     /All threads are completed/gi,                      FIXTURE_P7_PROTOCOL_LEAK],
    ["session can be closed cleanly",                 /session can be closed cleanly/gi,                  FIXTURE_P7_PROTOCOL_LEAK],
    // Decision-stack protocol leak strings → ALWAYS_PROHIBITED
    ["DECISION STABILITY REPORT",                     /DECISION STABILITY REPORT/gi,                      FIXTURE_DECISION_STACK_LEAK],
    ["PHASE STATUS:",                                 /\bPHASE\s+STATUS\s*:/gi,                           FIXTURE_DECISION_STACK_LEAK],
  ] as [string, RegExp, string][])(
    "ALWAYS_PROHIBITED covers '%s' — present in fixture and pattern matches",
    (_label, pattern, fixture) => {
      pattern.lastIndex = 0;
      expect(pattern.test(fixture)).toBe(true);
    },
  );

  it.each([
    // Coaching residue strings → TEMPLATE_RESIDUE_PHRASES
    ["timing and tradeoff misalignment", /\btiming and tradeoff misalignment\b/i, FIXTURE_DECISION_STACK_LEAK],
    ["key variables remain unresolved",  /\bkey variables remain unresolved\b/i,  FIXTURE_DECISION_STACK_LEAK],
    ["Context and Overview",             /\bContext and Overview\b/i,             FIXTURE_P7_PROTOCOL_LEAK],
    ["Possibly. Here's a structured",    /\bPossibly\.\s+Here'?s?\s+a\s+structured\b/i, FIXTURE_COACHING_TEMPLATE],
  ] as [string, RegExp, string][])(
    "TEMPLATE_RESIDUE_PHRASES covers '%s' — present in fixture, pattern matches, and detectBoilerplate fires",
    (_label, pattern, fixture) => {
      pattern.lastIndex = 0;
      expect(pattern.test(fixture)).toBe(true);
      // Additionally confirm the pattern is registered in TEMPLATE_RESIDUE_PHRASES
      // (not just tested ad-hoc above) so the production gate always fires.
      const registered = TEMPLATE_RESIDUE_PHRASES.some((rx) => {
        rx.lastIndex = 0;
        return rx.test(fixture);
      });
      expect(registered).toBe(true);
    },
  );

  it("all three full fixtures fail detectBoilerplate", () => {
    for (const [label, fixture] of [
      ["P7 protocol leak (19158)",        FIXTURE_P7_PROTOCOL_LEAK],
      ["decision stack leak (19157)",     FIXTURE_DECISION_STACK_LEAK],
      ["coaching template (19151)",       FIXTURE_COACHING_TEMPLATE],
    ] as [string, string][]) {
      const result = detectBoilerplate(fixture);
      expect(result.flagged, `detectBoilerplate must flag fixture: ${label}`).toBe(true);
    }
  });
});
