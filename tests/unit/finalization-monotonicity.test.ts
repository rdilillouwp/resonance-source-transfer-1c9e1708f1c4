/**
 * Tests for enforceFinalizationMonotonicity.
 *
 * Spec requirements:
 * (a) prior advisory + proposed withheld + no blocking cause → stays advisory
 * (b) prior advisory + hard safety failure → withheld allowed
 */

import { describe, it, expect } from "vitest";
import {
  enforceFinalizationMonotonicity,
  type MonotonicityInput,
} from "../../server/lib/runtime/terminal-outcome/finalization-monotonicity";

const PRIOR_ADVISORY_BODY = "This is an advisory answer. ".repeat(15); // 420 chars — substantive
const PROPOSED_BODY = "Short proposed body. ".repeat(15);

describe("enforceFinalizationMonotonicity", () => {
  describe("(a) prior advisory + proposed withheld + no blocking cause → prevented", () => {
    it("returns preventedDowngrade=true and restores prior body/state", () => {
      const input: MonotonicityInput = {
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: null,
        proposedPublicationState: "withheld",
        newBlockingCause: null,
      };

      const result = enforceFinalizationMonotonicity(input);

      expect(result.preventedDowngrade).toBe(true);
      expect(result.publicationState).toBe("advisory");
      expect(result.body).toBe(PRIOR_ADVISORY_BODY);
    });

    it("restores certified prior body when withheld proposed with no cause", () => {
      const input: MonotonicityInput = {
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "certified",
        proposedBody: PROPOSED_BODY,
        proposedPublicationState: "withheld",
        newBlockingCause: null,
      };

      const result = enforceFinalizationMonotonicity(input);

      expect(result.preventedDowngrade).toBe(true);
      expect(result.publicationState).toBe("certified");
      expect(result.body).toBe(PRIOR_ADVISORY_BODY);
    });

    it("restores prior body when proposed body is null", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: null,
        proposedPublicationState: "withheld",
        newBlockingCause: null,
      });

      expect(result.preventedDowngrade).toBe(true);
      expect(result.body).toBe(PRIOR_ADVISORY_BODY);
    });

    it("does NOT prevent downgrade when prior body is null", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: null,
        priorPublicationState: "advisory",
        proposedBody: PROPOSED_BODY,
        proposedPublicationState: "withheld",
        newBlockingCause: null,
      });

      expect(result.preventedDowngrade).toBe(false);
      expect(result.publicationState).toBe("withheld");
    });

    it("does NOT prevent downgrade when prior body is too short (non-substantive)", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: "Short.",
        priorPublicationState: "advisory",
        proposedBody: PROPOSED_BODY,
        proposedPublicationState: "withheld",
        newBlockingCause: null,
      });

      expect(result.preventedDowngrade).toBe(false);
    });

    it("does NOT prevent downgrade when proposed state is not withheld (advisory stays advisory)", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: PROPOSED_BODY,
        proposedPublicationState: "advisory",
        newBlockingCause: null,
      });

      expect(result.preventedDowngrade).toBe(false);
      expect(result.body).toBe(PROPOSED_BODY);
    });
  });

  describe("(b) prior advisory + hard safety failure → withheld allowed", () => {
    it("allows withheld when newBlockingCause is safety_violation", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: null,
        proposedPublicationState: "withheld",
        newBlockingCause: "safety_violation",
      });

      expect(result.preventedDowngrade).toBe(false);
      expect(result.publicationState).toBe("withheld");
    });

    it("allows withheld when newBlockingCause is candidate_corruption", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: null,
        proposedPublicationState: "withheld",
        newBlockingCause: "candidate_corruption",
      });

      expect(result.preventedDowngrade).toBe(false);
      expect(result.publicationState).toBe("withheld");
    });

    it("allows withheld when newBlockingCause is evidence_revoked", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: null,
        proposedPublicationState: "withheld",
        newBlockingCause: "evidence_revoked",
      });

      expect(result.preventedDowngrade).toBe(false);
    });

    it("allows withheld when newBlockingCause is canonical_authority_conflict", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "advisory",
        proposedBody: null,
        proposedPublicationState: "withheld",
        newBlockingCause: "canonical_authority_conflict",
      });

      expect(result.preventedDowngrade).toBe(false);
    });
  });

  describe("passthrough for non-downgrade cases", () => {
    it("passes through certified→advisory without prevention", () => {
      const result = enforceFinalizationMonotonicity({
        priorBody: PRIOR_ADVISORY_BODY,
        priorPublicationState: "certified",
        proposedBody: PROPOSED_BODY,
        proposedPublicationState: "advisory",
        newBlockingCause: null,
      });

      // certified→advisory is a valid quality downgrade, not a withheld
      expect(result.preventedDowngrade).toBe(false);
      expect(result.publicationState).toBe("advisory");
    });
  });
});
