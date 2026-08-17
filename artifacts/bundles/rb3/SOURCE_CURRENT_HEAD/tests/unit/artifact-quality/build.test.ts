// Task #960 — Artifact Quality contract tests. Generates inspectable PDF/text
// fixtures into test-output/artifact-quality/ for manual review.

import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildArtifact,
  type RunContext,
} from "../../../server/lib/artifact-quality/build-artifact";
import { renderArtifactAsText } from "../../../server/lib/artifact-quality/export-text";
import { renderArtifactAsPdf } from "../../../server/lib/artifact-quality/export-pdf";
import {
  SECTION_ORDER,
  validateArtifact,
  countWords,
  countSentences,
  BANNED_INTERNAL_VOCABULARY,
  BANNED_LANGUAGE_PATTERNS,
  TIER1_HEDGING_PATTERNS,
  DIRECT_COMMAND_PATTERNS,
} from "../../../shared/artifact-contract";

const OUT_DIR = path.resolve(process.cwd(), "test-output/artifact-quality");

beforeAll(() => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
});

function baseContext(overrides: Partial<RunContext> = {}): RunContext {
  return {
    runId: "run-100001",
    verifyId: "v-abc123",
    routeFamily: "decision",
    publicationState: "certified",
    conclusion: "Proceed with the acquisition of Northwind Logistics",
    why: "the financial diligence cleared and supplier risk is contained",
    recommendedAction: "Proceed with signing the term sheet this week",
    alternatives: ["Delay 30 days for additional supplier confirmations"],
    verifyBeforeActing: ["supplier contract renewals are confirmed"],
    confidenceScore: 0.88,
    missingInputs: [],
    supportSignals: ["Audited financials cleared", "Customer concentration is below 25%"],
    weaknessSignals: ["Single-supplier dependency on one warehouse partner"],
    unresolvedContradictions: [],
    assumptions: ["Supplier renewal closes on schedule"],
    validationChecks: [
      "Cross-phase contradiction check passed.",
      "Decision-route gate passed.",
      "Confidence evaluator returned 88%.",
    ],
    futureDependent: true,
    falsifiabilityCondition: "the warehouse supplier fails to renew",
    falsifiabilityTimeframe: "30 days",
    ...overrides,
  };
}

async function writeFixture(name: string, doc: any): Promise<{ pdfPath: string; txtPath: string; jsonPath: string; }> {
  const txt = renderArtifactAsText(doc);
  const pdf = await renderArtifactAsPdf(doc);
  const txtPath = path.join(OUT_DIR, `${name}.txt`);
  const pdfPath = path.join(OUT_DIR, `${name}.pdf`);
  const jsonPath = path.join(OUT_DIR, `${name}.json`);
  fs.writeFileSync(txtPath, txt, "utf8");
  fs.writeFileSync(pdfPath, pdf);
  fs.writeFileSync(jsonPath, JSON.stringify(doc, null, 2), "utf8");
  return { pdfPath, txtPath, jsonPath };
}

describe("artifact-quality / contract", () => {
  it("exports six sections in the canonical order", () => {
    expect(SECTION_ORDER).toEqual([
      "executive_verdict",
      "confidence_and_trust",
      "core_answer",
      "decision_action_guidance",
      "supporting_proof",
      "export",
    ]);
  });

  it("CERTIFIED run produces a valid artifact, share line ≤ 25 words, falsifiability with concrete fields", async () => {
    const result = buildArtifact(baseContext());
    expect(result.finalState).toBe("certified");
    expect(result.artifact.state).toBe("certified");
    expect(result.artifact.decisionStrength).toBe("STRONG");
    expect(result.artifact.confidenceLevel).toBe("HIGH");

    const ev = result.artifact.executiveVerdict;
    expect(countSentences(ev.conclusionSentence) + countSentences(ev.whySentence)).toBeLessThanOrEqual(2);
    expect(countWords(ev.conclusionSentence)).toBeLessThanOrEqual(20);
    expect(countWords(ev.whySentence)).toBeLessThanOrEqual(20);
    expect(countWords(ev.shareLine)).toBeLessThanOrEqual(25);

    expect(ev.falsifiability).not.toBeNull();
    expect(ev.falsifiability!.condition).toBe("the warehouse supplier fails to renew");
    expect(ev.falsifiability!.timeframe).toMatch(/^\d+\s*(day|days|week|weeks|month|months)/i);
    expect(ev.falsifiability!.conclusionId).toBe("run-100001#conclusion");

    expect(result.artifact.supportingProof.adversary.attack.length).toBeGreaterThan(0);
    expect(result.artifact.supportingProof.adversary.rebuttal.length).toBeGreaterThan(0);

    const v = validateArtifact(result.artifact);
    expect(v.valid).toBe(true);

    const paths = await writeFixture("certified-decision", result.artifact);
    expect(fs.existsSync(paths.pdfPath)).toBe(true);
    expect(fs.existsSync(paths.txtPath)).toBe(true);
    expect(fs.statSync(paths.pdfPath).size).toBeGreaterThan(800);
  });

  it("ADVISORY run emerges when missing inputs are present (caps confidence to MODERATE)", async () => {
    const result = buildArtifact(baseContext({
      publicationState: "advisory",
      confidenceScore: 0.7,
      missingInputs: ["recent quarterly revenue breakdown"],
    }));
    expect(result.finalState).toBe("advisory");
    expect(result.artifact.confidenceLevel === "MODERATE" || result.artifact.confidenceLevel === "LOW").toBe(true);
    expect(result.artifact.decisionStrength).not.toBe("STRONG");
    expect(result.artifact.confidenceAndTrust.limitingFactors.length).toBeGreaterThan(0);
    expect(result.artifact.decisionGuidance.conditional).not.toBeNull();
    await writeFixture("advisory-missing-inputs", result.artifact);
  });

  it("ADVISORY downgrade fires when adversary attack lands", async () => {
    const result = buildArtifact(baseContext({
      supportSignals: [],
      weaknessSignals: [],
      unresolvedContradictions: ["The financial diligence and the supplier review disagree on margins"],
    }));
    expect(result.artifact.supportingProof.adversary.landed).toBe(true);
    expect(result.finalState).toBe("advisory");
    await writeFixture("advisory-adversary-landed", result.artifact);
  });

  it("WITHHELD path produces a structurally valid honest artifact with text export", async () => {
    const result = buildArtifact(baseContext({
      publicationState: "withheld",
      missingInputs: ["audited financials"],
      futureDependent: false,
    }));
    expect(result.finalState).toBe("withheld");
    expect(result.artifact.decisionStrength).toBe("INSUFFICIENT");
    expect(result.artifact.confidenceLevel).toBe("LOW");
    expect(result.artifact.executiveVerdict.shareLine.length).toBeGreaterThan(0);
    expect(countWords(result.artifact.executiveVerdict.shareLine)).toBeLessThanOrEqual(25);

    const paths = await writeFixture("withheld-honest", result.artifact);
    const txt = fs.readFileSync(paths.txtPath, "utf8");
    expect(txt).toContain("WITHHELD");
    expect(txt).toContain("Hold any decision");
  });

  it("rejects banned internal vocabulary in any rendered section", () => {
    const result = buildArtifact(baseContext({
      conclusion: "Proceed with phase 4 integration",
      why: "the validators returned green and ades_ok cleared",
    }));
    // Sanitizer should strip the offending tokens.
    const v = validateArtifact(result.artifact);
    const txt = renderArtifactAsText(result.artifact);
    for (const p of BANNED_INTERNAL_VOCABULARY) {
      p.lastIndex = 0;
      expect(p.test(txt)).toBe(false);
    }
    // Even if violations exist, the gate must downgrade rather than fabricate.
    if (!v.valid) expect(result.finalState).not.toBe("certified");
  });

  it("rejects banned language patterns and Tier-1 hedging in verdict + action", () => {
    const result = buildArtifact(baseContext({
      conclusion: "It appears that the deal may be acceptable",
      why: "this analysis suggests the financials might clear",
      recommendedAction: "It is important to note that you could sign",
    }));
    const verdictText = result.artifact.executiveVerdict.conclusionSentence + " " + result.artifact.executiveVerdict.whySentence;
    for (const p of BANNED_LANGUAGE_PATTERNS) {
      p.lastIndex = 0;
      expect(p.test(verdictText)).toBe(false);
    }
    for (const p of TIER1_HEDGING_PATTERNS) {
      p.lastIndex = 0;
      expect(p.test(verdictText)).toBe(false);
    }
  });

  it("Decision/Action Guidance always contains a direct command verb", () => {
    const result = buildArtifact(baseContext());
    const action = result.artifact.decisionGuidance.recommendedAction;
    const hasCmd = DIRECT_COMMAND_PATTERNS.some(p => { p.lastIndex = 0; return p.test(action); });
    expect(hasCmd).toBe(true);
  });

  it("Confidence cannot be HIGH and Strength cannot be STRONG when key inputs are missing", () => {
    const result = buildArtifact(baseContext({
      publicationState: "certified",
      missingInputs: ["audited financials", "supplier review"],
      confidenceScore: 0.95,
    }));
    expect(result.artifact.confidenceLevel).not.toBe("HIGH");
    expect(result.artifact.decisionStrength).not.toBe("STRONG");
  });

  it("renders one fixture per route family (decision, ethics, philosophical, structured_uncertainty)", async () => {
    for (const fam of ["decision", "ethics_tradeoff", "philosophical", "structured_uncertainty"]) {
      const result = buildArtifact(baseContext({ routeFamily: fam }));
      const v = validateArtifact(result.artifact);
      expect(v.valid || result.finalState !== "certified").toBe(true);
      await writeFixture(`route-${fam}`, result.artifact);
    }
  });

  describe("fail-closed gate (table-driven)", () => {
    // Each row mutates a CERTIFIED context to violate one Tier-1 / structural
    // rule and asserts the gate refuses to remain CERTIFIED.
    const cases: Array<{ name: string; mutate: (c: RunContext) => RunContext; ruleHint: string }> = [
      {
        name: "Tier-1 hedging in decision/action guidance (recommendedAction)",
        mutate: c => ({ ...c, recommendedAction: "You might want to sign the term sheet" }),
        ruleHint: "tier1_hedging",
      },
      {
        name: "Tier-1 hedging in decision/action conditional",
        mutate: c => ({
          ...c,
          // Force a hedged conditional by overriding the future-dependent
          // path via a hedged action; the conditional is built from this.
          recommendedAction: "Sign the term sheet but it might fall through",
        }),
        ruleHint: "tier1_hedging",
      },
      {
        name: "Missing direct command verb in recommendedAction",
        mutate: c => ({ ...c, recommendedAction: "Northwind acquisition is a positive outcome" }),
        ruleHint: "missing_direct_command",
      },
      {
        name: "Hedging in executive verdict (conclusion)",
        mutate: c => ({ ...c, conclusion: "Northwind acquisition might be the right call" }),
        ruleHint: "tier1_hedging",
      },
    ];

    for (const tc of cases) {
      it(`downgrades CERTIFIED when: ${tc.name}`, () => {
        const ctx = tc.mutate(baseContext());
        const result = buildArtifact(ctx);
        expect(result.finalState).not.toBe("certified");
        expect(result.validationViolations.join(",")).toMatch(new RegExp(tc.ruleHint));
      });
    }

    it("ADVISORY input cascades to WITHHELD on any structural violation", () => {
      const ctx = baseContext({
        publicationState: "advisory",
        recommendedAction: "You might want to sign",
      });
      const result = buildArtifact(ctx);
      expect(result.finalState).toBe("withheld");
    });
  });

  it("text and PDF exports lead with the share line and falsifiability when present", async () => {
    const result = buildArtifact(baseContext());
    const txt = renderArtifactAsText(result.artifact);
    const head = txt.split("\n").slice(0, 6).join("\n");
    expect(head).toMatch(/^SHARE:/);
    expect(head).toContain("FALSIFIABILITY:");
    expect(head).toMatch(/STATE: CERTIFIED · STRONG/);

    const pdf = await renderArtifactAsPdf(result.artifact);
    // PDF magic header
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
