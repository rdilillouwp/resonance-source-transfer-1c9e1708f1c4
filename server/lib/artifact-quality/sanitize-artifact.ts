// ═══════════════════════════════════════════════════════════════════════════
// SANITIZE ARTIFACT — Task #1093
//
// Defense-in-depth sanitizer for the typed `ArtifactDocument` shape. Walks
// every user-visible string field on the document (and its nested
// sub-records) and runs each through `sanitizePublicOutput` so that any
// stray `<!-- BLOCK_* -->` markers are stripped before the export pipeline
// (`renderArtifactAsText`, `renderArtifactAsPdf`) hands bytes to the user.
//
// The on-screen artifact already gets its sanitizer pass at /view + at the
// PublicResponseCard / ArtifactView render boundary. The downloadable
// `.txt` and `.pdf` exports go through a different code path, so this
// module is the single sanitize point for the export surface — paired with
// `tests/unit/artifact-quality/export-sanitization.test.ts` which locks
// the regression in.
//
// Pure module. No I/O. Idempotent — re-running on a sanitized document
// returns equal field-wise output.
// ═══════════════════════════════════════════════════════════════════════════

import { sanitizePublicOutput } from "../../../shared/sanitize-public-output";
import type { ArtifactDocument } from "../../../shared/artifact-contract";

const s = (v: string): string => sanitizePublicOutput(v);
const sa = (arr: readonly string[]): string[] => arr.map(s);

export function sanitizeArtifactDocument(doc: ArtifactDocument): ArtifactDocument {
  const ev = doc.executiveVerdict;
  const ct = doc.confidenceAndTrust;
  const ca = doc.coreAnswer;
  const dg = doc.decisionGuidance;
  const sp = doc.supportingProof;

  return {
    ...doc,
    // Metadata fields are also rendered into the .txt + .pdf footers
    // (Run ID, Verify ID, Generated at). They normally never carry
    // marker-shaped substrings, but defense-in-depth: pass them through
    // the same sanitizer so "every user-visible string field" really is
    // every field.
    routeFamily: s(doc.routeFamily),
    generatedAt: s(doc.generatedAt),
    identifiers: {
      runId: s(doc.identifiers.runId),
      verifyId: s(doc.identifiers.verifyId),
    },
    executiveVerdict: {
      ...ev,
      conclusionSentence: s(ev.conclusionSentence),
      whySentence: s(ev.whySentence),
      shareLine: s(ev.shareLine),
      falsifiability: ev.falsifiability
        ? {
            ...ev.falsifiability,
            condition: s(ev.falsifiability.condition),
            timeframe: s(ev.falsifiability.timeframe),
            rendered: s(ev.falsifiability.rendered),
          }
        : null,
    },
    confidenceAndTrust: {
      ...ct,
      reason: sa(ct.reason),
      limitingFactors: sa(ct.limitingFactors),
    },
    coreAnswer: {
      whatItIs: s(ca.whatItIs),
      whatHoldsUp: s(ca.whatHoldsUp),
      whatDoesnt: s(ca.whatDoesnt),
      keyInsight: s(ca.keyInsight),
    },
    decisionGuidance: {
      ...dg,
      recommendedAction: s(dg.recommendedAction),
      conditional: dg.conditional ? s(dg.conditional) : dg.conditional,
      alternatives: sa(dg.alternatives),
      verifyBeforeActing: sa(dg.verifyBeforeActing),
    },
    supportingProof: {
      ...sp,
      validationChecks: sa(sp.validationChecks),
      contradictionCheck: s(sp.contradictionCheck),
      assumptions: sa(sp.assumptions),
      adversary: {
        ...sp.adversary,
        attack: s(sp.adversary.attack),
        rebuttal: s(sp.adversary.rebuttal),
      },
    },
  };
}
