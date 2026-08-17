// Task #1007 — Verify the nine recovered AdvisoryArtifact fields survive
// the full delivery chain: admin advisory view (ArtifactView), PDF
// exporter, and `renderAdvisoryArtifactAsUserAnswer`. This is a
// surface-level guard on top of #1001 (which only verifies the build
// step) so that downstream renderers cannot quietly drop a field.

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import * as zlib from "node:zlib";

import {
  buildAdvisoryArtifact,
  type RunContext,
} from "../../../server/lib/artifact-quality/build-artifact";
import { renderArtifactAsPdf } from "../../../server/lib/artifact-quality/export-pdf";
import { renderAdvisoryArtifactAsUserAnswer } from "../../../server/lib/runtime/final-answer-resolver";
import { ArtifactView } from "../../../client/src/components/artifact/ArtifactView";
import type { AdvisoryArtifact } from "../../../shared/decision-recovery-contract";

// ── Fixture: a 9-field advisory artifact whose fields are textually
// distinct so we can pinpoint any field that gets dropped en route. ───
const ADVISORY: AdvisoryArtifact = {
  state: "advisory",
  bottomLine:
    "Take the lower-paying offer if benefits and growth verifiably exceed the gap.",
  decisionDrivers: [
    "Total compensation differential is bounded under twelve percent",
    "Long-term growth ceiling at the new employer is materially higher",
  ],
  assumptions: [
    "Healthcare premiums remain comparable across both employers",
    "Equity refresh policy at the new employer matches public guidance",
  ],
  reversalConditions: [
    "Healthcare or commute costs grow beyond the projected envelope",
  ],
  nextAction:
    "Confirm the equity refresh policy with the recruiter by Friday.",
  confidencePosture:
    "Moderate confidence given the unverified equity refresh policy.",
  recommendedAction:
    "Lean toward accepting the lower-paying offer once verifications close.",
  verifyBeforeActing: [
    "Confirm equity refresh schedule in writing",
    "Verify healthcare deductible parity",
  ],
};

const CTX: RunContext = {
  runId: "run-1007",
  verifyId: "v-1007",
  routeFamily: "decision",
  publicationState: "advisory",
  conclusion: ADVISORY.bottomLine,
  why: ADVISORY.confidencePosture,
  recommendedAction: ADVISORY.recommendedAction,
  alternatives: [],
  verifyBeforeActing: ADVISORY.verifyBeforeActing,
  confidenceScore: 0.6,
  missingInputs: [],
  supportSignals: [],
  weaknessSignals: [],
  unresolvedContradictions: [],
  assumptions: ADVISORY.assumptions,
  validationChecks: [],
  futureDependent: true,
};

// ── PDF text extractor ────────────────────────────────────────────────
// pdfkit emits FlateDecode'd content streams whose text operators look
// like `[<hex>] TJ` (TJ arrays with kerning) and `<hex> Tj` (single
// strings). Inflate every stream, decode the hex, and join. We
// normalize wrapped lines back to spaces so substring matches survive
// pdfkit's automatic word wrap.
function extractPdfText(buf: Buffer): string {
  const text = buf.toString("latin1");
  let out = "";
  let cursor = 0;
  const TJ_RE =
    /\[((?:<[0-9a-fA-F]*>|[\s\-\d.])*)\]\s*TJ|<([0-9a-fA-F]*)>\s*Tj/g;
  while (true) {
    const s = text.indexOf("stream\n", cursor);
    if (s < 0) break;
    const e = text.indexOf("endstream", s);
    if (e < 0) break;
    const chunk = buf.slice(s + 7, e - 1);
    let inflated: string;
    try {
      inflated = zlib.inflateSync(chunk).toString("latin1");
    } catch {
      inflated = chunk.toString("latin1");
    }
    let m: RegExpExecArray | null;
    TJ_RE.lastIndex = 0;
    while ((m = TJ_RE.exec(inflated)) !== null) {
      if (m[1] !== undefined) {
        const hexes = m[1].match(/<([0-9a-fA-F]*)>/g) || [];
        for (const h of hexes) {
          out += Buffer.from(h.slice(1, -1), "hex").toString("latin1");
        }
        out += " ";
      } else if (m[2] !== undefined) {
        out += Buffer.from(m[2], "hex").toString("latin1") + " ";
      }
    }
    cursor = e + 9;
  }
  // Collapse wrap-induced whitespace so substring matches survive.
  return out.replace(/\s+/g, " ");
}

describe("advisory artifact — nine recovered fields survive every surface (#1007)", () => {
  const built = buildAdvisoryArtifact(CTX, ADVISORY);

  it("buildAdvisoryArtifact preserves the nine recovered fields in the ArtifactDocument", () => {
    expect(built.finalState).toBe("advisory");
    const a = built.artifact;
    expect(a.state).toBe("advisory");
    // bottomLine routed to conclusion + share + whatItIs
    expect(a.executiveVerdict.conclusionSentence).toContain(ADVISORY.bottomLine);
    expect(a.executiveVerdict.shareLine).toContain(ADVISORY.bottomLine);
    expect(a.coreAnswer.whatItIs).toContain(ADVISORY.bottomLine);
    // decisionDrivers
    for (const d of ADVISORY.decisionDrivers) {
      expect(a.coreAnswer.whatHoldsUp).toContain(d);
    }
    // assumptions
    for (const asm of ADVISORY.assumptions) {
      expect(a.supportingProof.assumptions.join("|")).toContain(asm);
    }
    // reversalConditions routed to whatDoesnt + falsifiability + adversary
    for (const r of ADVISORY.reversalConditions) {
      expect(a.coreAnswer.whatDoesnt).toContain(r);
    }
    expect(a.executiveVerdict.falsifiability?.condition).toBe(
      ADVISORY.reversalConditions[0],
    );
    expect(a.supportingProof.adversary.attack).toBe(
      ADVISORY.reversalConditions[0],
    );
    // nextAction → conditional
    expect(a.decisionGuidance.conditional).toBe(ADVISORY.nextAction);
    // confidencePosture → reason
    expect(a.confidenceAndTrust.reason.join("|")).toContain(
      ADVISORY.confidencePosture,
    );
    // recommendedAction
    expect(a.decisionGuidance.recommendedAction).toBe(
      ADVISORY.recommendedAction,
    );
    expect(a.coreAnswer.keyInsight).toBe(ADVISORY.recommendedAction);
    // verifyBeforeActing
    expect(a.decisionGuidance.verifyBeforeActing).toEqual(
      ADVISORY.verifyBeforeActing,
    );
  });

  it("admin ArtifactView renders all nine recovered fields", () => {
    const html = renderToStaticMarkup(
      createElement(ArtifactView, { doc: built.artifact }),
    );
    // bottomLine appears (conclusion + share + whatItIs)
    expect(html).toContain(ADVISORY.bottomLine);
    // recommendedAction appears (decisionGuidance + keyInsight)
    expect(html).toContain(ADVISORY.recommendedAction);
    // decisionDrivers
    for (const d of ADVISORY.decisionDrivers) expect(html).toContain(d);
    // assumptions
    for (const asm of ADVISORY.assumptions) expect(html).toContain(asm);
    // reversalConditions
    for (const r of ADVISORY.reversalConditions) expect(html).toContain(r);
    // verifyBeforeActing
    for (const v of ADVISORY.verifyBeforeActing) expect(html).toContain(v);
    // nextAction (rendered as decisionGuidance.conditional)
    expect(html).toContain(ADVISORY.nextAction);
    // confidencePosture (reason list)
    expect(html).toContain(ADVISORY.confidencePosture);
    // state badge
    expect(html).toContain("advisory");
  });

  it("PDF export emits all nine recovered fields without dropping any", async () => {
    const pdf = await renderArtifactAsPdf(built.artifact);
    const text = extractPdfText(pdf);
    expect(text).toContain(ADVISORY.bottomLine);
    expect(text).toContain(ADVISORY.recommendedAction);
    for (const d of ADVISORY.decisionDrivers) expect(text).toContain(d);
    for (const asm of ADVISORY.assumptions) expect(text).toContain(asm);
    for (const r of ADVISORY.reversalConditions) expect(text).toContain(r);
    for (const v of ADVISORY.verifyBeforeActing) expect(text).toContain(v);
    expect(text).toContain(ADVISORY.nextAction);
    expect(text).toContain(ADVISORY.confidencePosture);
    // state — PDF exporter renders the publication state via
    // PUBLICATION_STATE_LABEL ("Advisory") in the header badge.
    expect(text.toLowerCase()).toContain("advisory");
  });

  it("renderAdvisoryArtifactAsUserAnswer matches the byte-for-byte fixture", () => {
    const expected = [
      `## Advisory — Conditional Decision Read`,
      ``,
      `_${ADVISORY.confidencePosture}_`,
      ``,
      `**Bottom line.** ${ADVISORY.bottomLine}`,
      ``,
      `**Recommended action.** ${ADVISORY.recommendedAction}`,
      ``,
      `**Decision drivers.**`,
      `- ${ADVISORY.decisionDrivers[0]}`,
      `- ${ADVISORY.decisionDrivers[1]}`,
      ``,
      `**Assumptions this rests on.**`,
      `- ${ADVISORY.assumptions[0]}`,
      `- ${ADVISORY.assumptions[1]}`,
      ``,
      `**This conclusion would change if:**`,
      `- ${ADVISORY.reversalConditions[0]}`,
      ``,
      `**Verify before acting.**`,
      `- ${ADVISORY.verifyBeforeActing[0]}`,
      `- ${ADVISORY.verifyBeforeActing[1]}`,
      ``,
      `**Next action (this week).** ${ADVISORY.nextAction}`,
      ``,
      `---`,
      `_This is a conditional advisory, not a certified answer. Treat as a directional read; confirm the listed assumptions before committing._`,
    ].join("\n");
    expect(renderAdvisoryArtifactAsUserAnswer(ADVISORY)).toBe(expected);
  });
});
