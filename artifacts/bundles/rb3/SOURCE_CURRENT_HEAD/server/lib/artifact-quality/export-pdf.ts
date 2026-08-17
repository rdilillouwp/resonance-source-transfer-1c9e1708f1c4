// ═══════════════════════════════════════════════════════════════════════════
// EXPORT PDF — Task #960
//
// Renders the typed ArtifactDocument as a PDF using pdfkit. Mirrors the
// six on-screen sections in exact order. Output is a Promise<Buffer> so
// tests can write it to disk and inspect the file directly.
// ═══════════════════════════════════════════════════════════════════════════

import PDFDocument from "pdfkit";
import { type ArtifactDocument, PUBLICATION_STATE_LABEL, SECTION_TITLES } from "../../../shared/artifact-contract";
import { sanitizeArtifactDocument } from "./sanitize-artifact";

export async function renderArtifactAsPdf(input: ArtifactDocument): Promise<Buffer> {
  // Task #1093 — defense-in-depth: strip any internal `<!-- BLOCK_* -->`
  // markers from every visible string field before laying out PDF text.
  // The on-screen render already sanitizes; this is the second wall so a
  // leak in the upstream pipeline never reaches the user's downloaded
  // PDF bytes.
  const doc = sanitizeArtifactDocument(input);
  return new Promise((resolve, reject) => {
    try {
      const pdf = new PDFDocument({ size: "LETTER", margin: 54 });
      const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB ceiling — prevents heap exhaustion on large sessions
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let settled = false;
      const safeReject = (err: Error) => {
        if (settled) return;
        settled = true;
        pdf.removeAllListeners("data");
        pdf.removeAllListeners("end");
        pdf.removeAllListeners("error");
        reject(err);
      };
      pdf.on("data", (c: Buffer) => {
        totalBytes += c.length;
        if (totalBytes > MAX_PDF_BYTES) {
          safeReject(new Error(`[export-pdf] PDF size exceeded ${MAX_PDF_BYTES} byte limit`));
          return;
        }
        chunks.push(c);
      });
      pdf.on("end", () => {
        if (settled) return;
        settled = true;
        resolve(Buffer.concat(chunks));
      });
      pdf.on("error", (err: Error) => safeReject(err));

      const ev = doc.executiveVerdict;
      const ct = doc.confidenceAndTrust;
      const ca = doc.coreAnswer;
      const dg = doc.decisionGuidance;
      const sp = doc.supportingProof;

      // Header — share line + state badge sit at the very top of every export.
      pdf.fontSize(10).fillColor("#666").text(`SHARE`);
      pdf.fontSize(13).fillColor("#000").text(ev.shareLine);
      pdf.moveDown(0.4);
      if (ev.falsifiability) {
        pdf.fontSize(10).fillColor("#666").text("FALSIFIABILITY");
        pdf.fontSize(11).fillColor("#000").text(ev.falsifiability.rendered);
        pdf.fontSize(9).fillColor("#666")
          .text(`condition: ${ev.falsifiability.condition}`)
          .text(`timeframe: ${ev.falsifiability.timeframe}`);
        pdf.moveDown(0.4);
      }
      pdf.fontSize(11).fillColor(stateColor(doc.state))
        .text(`${PUBLICATION_STATE_LABEL[doc.state]} · ${doc.decisionStrength}`);
      pdf.moveDown(0.6);
      hr(pdf);

      // 1. Executive Verdict
      sectionHeader(pdf, `1. ${SECTION_TITLES.executive_verdict}`);
      pdf.fontSize(12).fillColor("#000").text(ev.conclusionSentence);
      pdf.moveDown(0.2);
      pdf.fontSize(11).fillColor("#222").text(ev.whySentence);
      pdf.moveDown();

      // 2. Confidence & Trust
      sectionHeader(pdf, `2. ${SECTION_TITLES.confidence_and_trust}`);
      pdf.fontSize(11).fillColor("#000")
        .text(`Confidence: ${ct.confidenceLevel}`)
        .text(`Decision Strength: ${ct.decisionStrength}`);
      for (const r of ct.reason) pdf.text(`• ${r}`);
      if (ct.limitingFactors.length > 0) {
        pdf.moveDown(0.3).fillColor("#666").text("Limiting factors:");
        pdf.fillColor("#000");
        for (const l of ct.limitingFactors) pdf.text(`  - ${l}`);
      }
      pdf.moveDown();

      // 3. Core Answer
      sectionHeader(pdf, `3. ${SECTION_TITLES.core_answer}`);
      subHeader(pdf, "What it is"); pdf.fontSize(11).fillColor("#000").text(ca.whatItIs);
      subHeader(pdf, "What holds up"); pdf.fontSize(11).fillColor("#000").text(ca.whatHoldsUp);
      subHeader(pdf, "What doesn't"); pdf.fontSize(11).fillColor("#000").text(ca.whatDoesnt);
      subHeader(pdf, "Key insight"); pdf.fontSize(11).fillColor("#000").text(ca.keyInsight);
      pdf.moveDown();

      // 4. Decision/Action Guidance
      sectionHeader(pdf, `4. ${SECTION_TITLES.decision_action_guidance}`);
      pdf.fontSize(11).fillColor("#000").text(`Recommended action: ${dg.recommendedAction}`);
      if (dg.conditional) pdf.text(`Conditional: ${dg.conditional}`);
      if (dg.alternatives.length > 0) {
        pdf.moveDown(0.2).fillColor("#666").text("Alternatives:");
        pdf.fillColor("#000");
        for (const a of dg.alternatives) pdf.text(`  - ${a}`);
      }
      if (dg.verifyBeforeActing.length > 0) {
        pdf.moveDown(0.2).fillColor("#666").text("Verify before acting:");
        pdf.fillColor("#000");
        for (const v of dg.verifyBeforeActing) pdf.text(`  - ${v}`);
      }
      pdf.moveDown();

      // 5. Supporting Proof
      sectionHeader(pdf, `5. ${SECTION_TITLES.supporting_proof}`);
      pdf.fontSize(11).fillColor("#666").text("Validation checks:");
      pdf.fillColor("#000");
      for (const c of sp.validationChecks) pdf.text(`  - ${c}`);
      pdf.moveDown(0.3);
      pdf.text(`Contradiction check: ${sp.contradictionCheck}`);
      if (sp.assumptions.length > 0) {
        pdf.moveDown(0.2).fillColor("#666").text("Assumptions:");
        pdf.fillColor("#000");
        for (const a of sp.assumptions) pdf.text(`  - ${a}`);
      }
      pdf.moveDown(0.3);
      pdf.fillColor("#666").text("Strongest counter-argument:");
      pdf.fillColor("#000").text(sp.adversary.attack);
      pdf.fillColor("#666").text("Why it doesn't win:");
      pdf.fillColor("#000").text(sp.adversary.rebuttal);
      pdf.moveDown();

      // 6. Export
      sectionHeader(pdf, `6. ${SECTION_TITLES.export}`);
      pdf.fontSize(10).fillColor("#666")
        .text(`Run ID: ${doc.identifiers.runId}`)
        .text(`Verify ID: ${doc.identifiers.verifyId}`)
        .text(`Generated: ${doc.generatedAt}`);

      pdf.end();
    } catch (err) {
      reject(err);
    }
  });
}

function sectionHeader(pdf: PDFKit.PDFDocument, title: string): void {
  pdf.moveDown(0.4);
  pdf.fontSize(13).fillColor("#000").text(title, { underline: true });
  pdf.moveDown(0.2);
}
function subHeader(pdf: PDFKit.PDFDocument, title: string): void {
  pdf.moveDown(0.2).fontSize(10).fillColor("#666").text(title.toUpperCase());
}
function hr(pdf: PDFKit.PDFDocument): void {
  const y = pdf.y;
  pdf.strokeColor("#ddd").lineWidth(0.5).moveTo(54, y).lineTo(540, y).stroke();
  pdf.moveDown(0.3);
}
function stateColor(state: string): string {
  if (state === "certified") return "#0a7a2f";
  if (state === "advisory") return "#a36a00";
  return "#9a1f1f";
}
