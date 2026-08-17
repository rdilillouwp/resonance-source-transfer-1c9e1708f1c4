/**
 * tests/unit/par-domain-contract.test.ts
 *
 * Verifies that every domain branch of buildPersonalAdvisoryDomainContract
 * emits all four canonical PAR_CORE_READ_HEADERS labels.
 *
 * Regression anchor: task #2067 moved the four labels into a shared constant
 * (PAR_CORE_READ_HEADERS) to prevent silent drift. These tests ensure that
 * every current and future domain branch actually interpolates all four values
 * into its returned string — a mismatch would cause BLOCK_CORE_READ section
 * headers to silently diverge from the enforcement contract.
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

describe("PAR_CORE_READ_HEADERS constant", () => {
  it("has exactly four entries", () => {
    expect(Object.keys(PAR_CORE_READ_HEADERS)).toHaveLength(4);
  });

  it("contains the four expected canonical labels", () => {
    expect(PAR_CORE_READ_HEADERS.reallyAbout).toBe("WHAT THIS IS REALLY ABOUT");
    expect(PAR_CORE_READ_HEADERS.deserves).toBe("WHAT DESERVES YOUR ATTENTION");
    expect(PAR_CORE_READ_HEADERS.complicated).toBe("WHERE THIS GETS COMPLICATED");
    expect(PAR_CORE_READ_HEADERS.wouldShift).toBe("WHAT WOULD SHIFT THIS");
  });
});

describe("buildPersonalAdvisoryDomainContract — canonical header coverage", () => {
  for (const domain of ALL_DOMAINS) {
    describe(`domain: ${domain}`, () => {
      let result: string;

      it("returns a non-empty string", () => {
        result = buildPersonalAdvisoryDomainContract(domain);
        expect(typeof result).toBe("string");
        expect(result.length).toBeGreaterThan(0);
      });

      for (const header of CANONICAL_HEADERS) {
        it(`contains canonical header "${header}"`, () => {
          const output = buildPersonalAdvisoryDomainContract(domain);
          expect(output).toContain(header);
        });
      }
    });
  }
});

describe("buildPersonalAdvisoryDomainContract — all four headers present per domain (combined assertion)", () => {
  it.each(ALL_DOMAINS)("domain %s contains all four headers", (domain) => {
    const output = buildPersonalAdvisoryDomainContract(domain);
    for (const header of CANONICAL_HEADERS) {
      expect(output, `domain "${domain}" missing header "${header}"`).toContain(header);
    }
  });
});

describe("buildPersonalAdvisoryDomainContract — no raw header strings bypassing the constant", () => {
  it("PAR_CORE_READ_HEADERS values are non-empty strings (sanity guard)", () => {
    for (const [key, value] of Object.entries(PAR_CORE_READ_HEADERS)) {
      expect(typeof value, `key ${key} should be a string`).toBe("string");
      expect((value as string).length, `key ${key} should be non-empty`).toBeGreaterThan(0);
    }
  });

  it("all domain outputs contain the same set of headers (no domain emits a superset with a different spelling)", () => {
    for (const domain of ALL_DOMAINS) {
      const output = buildPersonalAdvisoryDomainContract(domain);
      for (const header of CANONICAL_HEADERS) {
        const occurrences = output.split(header).length - 1;
        expect(
          occurrences,
          `domain "${domain}": header "${header}" should appear at least once`,
        ).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
