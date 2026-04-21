/**
 * Delivery Tier Tests (Task #911)
 *
 * Verifies the canonical three-tier delivery model:
 *   - usable_answer_exists is independent of certification_passed
 *   - deterministic mapping: any failure on the answer path => FAILED;
 *     usable answer + non-answer-path failure => PROVISIONAL; otherwise CERTIFIED
 *   - hard-withhold and synthesized-output rescue paths are honored
 */
import { describe, test, expect } from "vitest";
import {
  assessDeliveryTier,
  hasUsableAnswerText,
  hasUsableAnswer,
  passedCertification,
  MIN_USABLE_ANSWER_LENGTH,
} from "../../shared/delivery-tier";

const DeliveryTier = {
  CERTIFIED: "CERTIFIED" as const,
  PROVISIONAL: "PROVISIONAL" as const,
  FAILED: "FAILED" as const,
};

const longAnswer = "x".repeat(MIN_USABLE_ANSWER_LENGTH + 50);
const shortAnswer = "too short";

describe("hasUsableAnswerText", () => {
  test("returns true for content meeting minimum length", () => {
    expect(hasUsableAnswerText(longAnswer)).toBe(true);
  });
  test("returns false for short content", () => {
    expect(hasUsableAnswerText(shortAnswer)).toBe(false);
  });
  test("returns false for null/undefined/empty", () => {
    expect(hasUsableAnswerText(null)).toBe(false);
    expect(hasUsableAnswerText("")).toBe(false);
    expect(hasUsableAnswerText("   ")).toBe(false);
  });
});

describe("hasUsableAnswer", () => {
  test("delivered status with user_final_answer + content => true", () => {
    expect(hasUsableAnswer({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerClass: "user_final_answer",
    })).toBe(true);
  });
  test("withheld status with no upstream candidate => false", () => {
    expect(hasUsableAnswer({
      resolvedOutputStatus: "withheld",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerClass: "withhold_message",
    })).toBe(false);
  });
  test("hard-withheld => false", () => {
    expect(hasUsableAnswer({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerClass: "user_final_answer",
      isHardWithheld: true,
    })).toBe(false);
  });
  test("withhold_message class with synthesized upstream but resolver did NOT surface it => false (no tier/content divergence)", () => {
    expect(hasUsableAnswer({
      resolvedOutputStatus: "withheld",
      finalPublicAnswerSource: "withhold_message",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerClass: "withhold_message",
      synthesizedOutput: longAnswer,
    })).toBe(false);
  });
  test("synthesized rescue accepted only when resolver surfaced it as user_final_answer", () => {
    expect(hasUsableAnswer({
      resolvedOutputStatus: "delivered",
      finalPublicAnswerSource: "synthesized_output",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerClass: "user_final_answer",
      synthesizedOutput: longAnswer,
    })).toBe(true);
  });
  test("synthesized-output rescue NOT triggered when resolver chose missing/withheld", () => {
    expect(hasUsableAnswer({
      resolvedOutputStatus: "missing",
      finalPublicAnswer: null,
      synthesizedOutput: longAnswer,
    })).toBe(false);
  });
});

describe("passedCertification", () => {
  test("certified status delivered => true", () => {
    expect(passedCertification({
      resolvedOutputStatus: "delivered",
      certificationStatus: "certified",
    })).toBe(true);
  });
  test("uncertified => false", () => {
    expect(passedCertification({
      resolvedOutputStatus: "delivered",
      certificationStatus: "uncertified",
    })).toBe(false);
  });
  test("provisional baseline fallback => false", () => {
    expect(passedCertification({
      resolvedOutputStatus: "delivered",
      finalPublicAnswerSource: "provisional_baseline_fallback",
      certificationStatus: "certified",
    })).toBe(false);
  });
  test("withheld => false", () => {
    expect(passedCertification({
      resolvedOutputStatus: "withheld",
      certificationStatus: "certified",
    })).toBe(false);
  });
});

describe("assessDeliveryTier — deterministic mapping", () => {
  test("delivered + certified => CERTIFIED", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerSource: "user_final_answer",
      finalPublicAnswerClass: "user_final_answer",
      certificationStatus: "certified",
    });
    expect(a.delivery_tier).toBe(DeliveryTier.CERTIFIED);
    expect(a.usable_answer_exists).toBe(true);
    expect(a.certification_passed).toBe(true);
  });

  test("delivered + uncertified => PROVISIONAL (usable but cert failed)", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerSource: "user_final_answer",
      finalPublicAnswerClass: "user_final_answer",
      certificationStatus: "uncertified",
    });
    expect(a.delivery_tier).toBe(DeliveryTier.PROVISIONAL);
    expect(a.usable_answer_exists).toBe(true);
    expect(a.certification_passed).toBe(false);
  });

  test("hard-withheld => FAILED regardless of content", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerSource: "user_final_answer",
      finalPublicAnswerClass: "user_final_answer",
      certificationStatus: "certified",
      isHardWithheld: true,
      terminalClass: "FAILED_INTEGRITY_GATE",
    });
    expect(a.delivery_tier).toBe(DeliveryTier.FAILED);
    expect(a.usable_answer_exists).toBe(false);
  });

  test("withhold_message => FAILED (no usable answer)", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "withheld",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerSource: "withhold_message",
      finalPublicAnswerClass: "withhold_message",
      certificationStatus: "uncertified",
    });
    expect(a.delivery_tier).toBe(DeliveryTier.FAILED);
    expect(a.usable_answer_exists).toBe(false);
  });

  test("provisional baseline fallback => PROVISIONAL", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerSource: "provisional_baseline_fallback",
      finalPublicAnswerClass: "user_final_answer",
      certificationStatus: "certified",
    });
    expect(a.delivery_tier).toBe(DeliveryTier.PROVISIONAL);
    expect(a.usable_answer_exists).toBe(true);
    expect(a.certification_passed).toBe(false);
  });

  test("synthesized-output rescue: resolver surfaced upstream as user_final_answer => PROVISIONAL", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: longAnswer,
      finalPublicAnswerSource: "synthesized_output",
      finalPublicAnswerClass: "user_final_answer",
      certificationStatus: "uncertified",
      synthesizedOutput: longAnswer,
    });
    expect(a.delivery_tier).toBe(DeliveryTier.PROVISIONAL);
    expect(a.usable_answer_exists).toBe(true);
    expect(a.certification_passed).toBe(false);
  });

  test("concise but valid certified answer is NOT misclassified as FAILED (no rigid 600-char gate)", () => {
    const conciseAnswer = "Recommend Option A: lower total cost over 24 months and meets all hard constraints. Risk: vendor lock-in mitigated by exit clause.";
    const a = assessDeliveryTier({
      resolvedOutputStatus: "delivered",
      finalPublicAnswer: conciseAnswer,
      finalPublicAnswerSource: "user_final_answer",
      finalPublicAnswerClass: "user_final_answer",
      certificationStatus: "certified",
    });
    expect(a.usable_answer_exists).toBe(true);
    expect(a.delivery_tier).toBe(DeliveryTier.CERTIFIED);
  });

  test("tier/content alignment: withhold_message displayed + synthesized upstream => FAILED (never PROVISIONAL with hidden content)", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "withheld",
      finalPublicAnswer: "Output cannot be delivered — enforcement failure.",
      finalPublicAnswerSource: "withhold_message",
      finalPublicAnswerClass: "withhold_message",
      certificationStatus: "uncertified",
      synthesizedOutput: longAnswer,
    });
    expect(a.usable_answer_exists).toBe(false);
    expect(a.delivery_tier).toBe(DeliveryTier.FAILED);
  });

  test("no usable answer + uncertified => FAILED", () => {
    const a = assessDeliveryTier({
      resolvedOutputStatus: "missing",
      finalPublicAnswer: null,
      finalPublicAnswerSource: null,
      finalPublicAnswerClass: null,
      certificationStatus: "uncertified",
    });
    expect(a.delivery_tier).toBe(DeliveryTier.FAILED);
    expect(a.usable_answer_exists).toBe(false);
  });
});
