// ═══════════════════════════════════════════════════════════════════════════
// EXPORT TEXT — Task #960
//
// Renders the typed ArtifactDocument as a plain-text export. Mirrors the
// six on-screen sections in exact order, with the share line and (when
// present) falsifiability statement at the very top.
// ═══════════════════════════════════════════════════════════════════════════

import {
  type ArtifactDocument,
  PUBLICATION_STATE_LABEL,
  SECTION_TITLES,
} from "../../../shared/artifact-contract";
import { sanitizeArtifactDocument } from "./sanitize-artifact";

const RULE = "─".repeat(64);

export function renderArtifactAsText(input: ArtifactDocument): string {
  // Task #1093 — defense-in-depth: strip any internal `<!-- BLOCK_* -->`
  // markers from every visible string field before rendering bytes for
  // the downloadable .txt export. The on-screen render already sanitizes;
  // this is the second wall so a leak in the upstream pipeline never
  // reaches the user's downloaded file.
  const doc = sanitizeArtifactDocument(input);
  const ev = doc.executiveVerdict;
  const ct = doc.confidenceAndTrust;
  const ca = doc.coreAnswer;
  const dg = doc.decisionGuidance;
  const sp = doc.supportingProof;
  const lines: string[] = [];

  // Top: share line + falsifiability + state badge
  lines.push(`SHARE: ${ev.shareLine}`);
  if (ev.falsifiability) {
    lines.push(`FALSIFIABILITY: ${ev.falsifiability.rendered}`);
    lines.push(`  condition: ${ev.falsifiability.condition}`);
    lines.push(`  timeframe: ${ev.falsifiability.timeframe}`);
  }
  lines.push(`STATE: ${PUBLICATION_STATE_LABEL[doc.state]} · ${doc.decisionStrength}`);
  lines.push(RULE);
  lines.push("");

  // 1. Executive Verdict
  lines.push(`1. ${SECTION_TITLES.executive_verdict.toUpperCase()}`);
  lines.push(RULE);
  lines.push(`[${PUBLICATION_STATE_LABEL[doc.state]} · ${doc.decisionStrength}]`);
  lines.push(ev.conclusionSentence);
  lines.push(ev.whySentence);
  lines.push("");

  // 2. Confidence & Trust
  lines.push(`2. ${SECTION_TITLES.confidence_and_trust.toUpperCase()}`);
  lines.push(RULE);
  lines.push(`Confidence: ${ct.confidenceLevel}`);
  lines.push(`Decision Strength: ${ct.decisionStrength}`);
  for (const r of ct.reason) lines.push(`• ${r}`);
  if (ct.limitingFactors.length > 0) {
    lines.push("");
    lines.push("Limiting factors:");
    for (const l of ct.limitingFactors) lines.push(`  - ${l}`);
  }
  lines.push("");

  // 3. Core Answer
  lines.push(`3. ${SECTION_TITLES.core_answer.toUpperCase()}`);
  lines.push(RULE);
  lines.push(`What it is`); lines.push(ca.whatItIs); lines.push("");
  lines.push(`What holds up`); lines.push(ca.whatHoldsUp); lines.push("");
  lines.push(`What doesn't`); lines.push(ca.whatDoesnt); lines.push("");
  lines.push(`Key insight`); lines.push(ca.keyInsight); lines.push("");

  // 4. Decision/Action Guidance
  lines.push(`4. ${SECTION_TITLES.decision_action_guidance.toUpperCase()}`);
  lines.push(RULE);
  lines.push(`Recommended action: ${dg.recommendedAction}`);
  if (dg.conditional) lines.push(`Conditional: ${dg.conditional}`);
  if (dg.alternatives.length > 0) {
    lines.push("Alternatives:");
    for (const a of dg.alternatives) lines.push(`  - ${a}`);
  }
  if (dg.verifyBeforeActing.length > 0) {
    lines.push("Verify before acting:");
    for (const v of dg.verifyBeforeActing) lines.push(`  - ${v}`);
  }
  lines.push("");

  // 5. Supporting Proof
  lines.push(`5. ${SECTION_TITLES.supporting_proof.toUpperCase()}`);
  lines.push(RULE);
  lines.push("Validation checks:");
  for (const c of sp.validationChecks) lines.push(`  - ${c}`);
  lines.push("");
  lines.push(`Contradiction check: ${sp.contradictionCheck}`);
  if (sp.assumptions.length > 0) {
    lines.push("Assumptions:");
    for (const a of sp.assumptions) lines.push(`  - ${a}`);
  }
  lines.push("");
  lines.push(`Strongest counter-argument: ${sp.adversary.attack}`);
  lines.push(`Why it doesn't win: ${sp.adversary.rebuttal}`);
  lines.push("");

  // 6. Export footer
  lines.push(`6. ${SECTION_TITLES.export.toUpperCase()}`);
  lines.push(RULE);
  lines.push(`Run ID: ${doc.identifiers.runId}`);
  lines.push(`Verify ID: ${doc.identifiers.verifyId}`);
  lines.push(`Generated: ${doc.generatedAt}`);
  lines.push("");

  return lines.join("\n");
}
