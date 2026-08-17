/**
 * tests/unit/par-presentation-contract-2382.test.ts
 *
 * Regression tests for task #2382 — PAR Presentation Contract Repair.
 *
 * Verifies that all 5 PAR domain contracts (+ general fallback) instruct the
 * synthesizing model to:
 *   T1 — NOT open with a section label (OPENING REQUIREMENT present and explicit).
 *   T2 — Still include all four canonical section labels (enforcement gates pass).
 *   T3 — Begin with a direct position statement, not a section label.
 *   T4 — OPENING REQUIREMENT appears before the first canonical label in the
 *          contract text (ordering guard — prevents a future reorder from silently
 *          delivering the prohibition after the labels themselves).
 *
 * These tests operate on the contract text returned by
 * buildPersonalAdvisoryDomainContract, not on LLM output.  They verify that
 * the instruction delivered to the model is correct.
 */

import { describe, it, expect } from "vitest";
import {
  PAR_CORE_READ_HEADERS,
  buildPersonalAdvisoryDomainContract,
  type PersonalAdvisoryDomainSubtype,
} from "../../server/lib/runtime/final-answer-synthesizer";

const ALL_DOMAINS: PersonalAdvisoryDomainSubtype[] = [
  "grief_loss",
  "health_ethics_safety",
  "relationship_interpersonal",
  "career_financial",
  "business_strategic",
  "general",
];

const CANONICAL_HEADERS = Object.values(PAR_CORE_READ_HEADERS);

// ---------------------------------------------------------------------------
// T1: Contract must explicitly forbid opening with a section label
// ---------------------------------------------------------------------------
describe("T1 — contract forbids opening with a section label", () => {
  it.each(ALL_DOMAINS)(
    "domain %s: contract contains 'Do NOT open with a section label' (or equivalent)",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);
      // Accept any of the canonical phrasings used across the 6 branches.
      const forbidsOpeningWithLabel =
        contract.includes("Do NOT open with a section label") ||
        contract.includes("Do NOT begin with a section label");
      expect(
        forbidsOpeningWithLabel,
        `domain "${domain}": contract must explicitly forbid opening with a section label`,
      ).toBe(true);
    },
  );

  it.each(ALL_DOMAINS)(
    "domain %s: contract contains OPENING REQUIREMENT instruction",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);
      expect(
        contract,
        `domain "${domain}": expected OPENING REQUIREMENT block`,
      ).toContain("OPENING REQUIREMENT");
    },
  );
});

// ---------------------------------------------------------------------------
// T2: All four canonical section labels still present (enforcement gates pass)
// ---------------------------------------------------------------------------
describe("T2 — all four canonical labels remain in the contract (enforcement-gate compatible)", () => {
  it.each(ALL_DOMAINS)(
    "domain %s: all four labels present",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);
      for (const header of CANONICAL_HEADERS) {
        expect(
          contract,
          `domain "${domain}": missing canonical label "${header}"`,
        ).toContain(header);
      }
    },
  );
});

// ---------------------------------------------------------------------------
// T3: Contract instructs model to open with a direct position / bottom-line
// ---------------------------------------------------------------------------
describe("T3 — contract instructs model to open with a direct position statement", () => {
  it.each(ALL_DOMAINS)(
    "domain %s: contract instructs model to begin with direct position/direction/statement",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);
      // Each branch uses one of these phrasings in the OPENING REQUIREMENT.
      const hasPositionInstruction =
        contract.includes("direct position sentence") ||
        contract.includes("direct statement") ||
        contract.includes("direct ranked direction sentence") ||
        contract.includes("direct risk-ranked recommendation sentence");
      expect(
        hasPositionInstruction,
        `domain "${domain}": contract must instruct model to begin with a direct position or recommendation`,
      ).toBe(true);
    },
  );

  it.each(ALL_DOMAINS)(
    "domain %s: contract contains explicit 'first line must be direct answer or position' instruction",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);
      expect(
        contract,
        `domain "${domain}": contract must contain 'The first line of your response must be your direct answer or position'`,
      ).toContain("The first line of your response must be your direct answer or position");
    },
  );

  it.each(ALL_DOMAINS)(
    "domain %s: contract places section labels as inline paragraph headers, not document openers",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);
      expect(
        contract,
        `domain "${domain}": contract must describe section labels as inline paragraph headers`,
      ).toContain("inline paragraph header");
    },
  );
});

// ---------------------------------------------------------------------------
// T4: OPENING REQUIREMENT block precedes the mandatory section-header listing
//
// The canonical label strings can legitimately appear earlier in the contract
// as references inside bullet-point requirements (e.g. "BLOCK_CORE_READ
// WHAT THIS IS REALLY ABOUT must commit to…").  What matters is that the
// "OPENING REQUIREMENT" prohibition block appears before the "REQUIRED
// BLOCK_CORE_READ SECTION HEADERS" listing — the part of the contract that
// the model uses to place headers in its output.  This ordering ensures the
// model reads the prohibition before it reads the placement instructions.
// ---------------------------------------------------------------------------

const REQUIRED_HEADERS_MARKER = "REQUIRED BLOCK_CORE_READ SECTION HEADERS";

describe("T4 — OPENING REQUIREMENT instruction precedes the mandatory headers listing in contract text", () => {
  it.each(ALL_DOMAINS)(
    "domain %s: OPENING REQUIREMENT position < REQUIRED BLOCK_CORE_READ SECTION HEADERS position",
    (domain) => {
      const contract = buildPersonalAdvisoryDomainContract(domain);

      const openingReqPos = contract.indexOf("OPENING REQUIREMENT");
      expect(openingReqPos, `domain "${domain}": OPENING REQUIREMENT not found`).toBeGreaterThanOrEqual(0);

      const headersListingPos = contract.indexOf(REQUIRED_HEADERS_MARKER);
      expect(
        headersListingPos,
        `domain "${domain}": "${REQUIRED_HEADERS_MARKER}" marker not found`,
      ).toBeGreaterThanOrEqual(0);

      expect(
        openingReqPos,
        `domain "${domain}": OPENING REQUIREMENT (pos ${openingReqPos}) must appear before the headers listing (pos ${headersListingPos})`,
      ).toBeLessThan(headersListingPos);
    },
  );
});
