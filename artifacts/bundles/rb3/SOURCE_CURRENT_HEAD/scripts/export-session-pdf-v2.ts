import PDFDocument from "pdfkit";
import { writeFileSync, mkdirSync } from "fs";
import { storage } from "../server/storage";

const sessionId = Number(process.argv[2] || "31221");

async function getInput(sessionId: number): Promise<string> {
  const logs = await storage.getAuditLogs(sessionId);
  return logs.find(l => l.action === "session_input")?.prompt || "";
}

function resolveProtocolOutput(session: any): string | null {
  const ai = (session.adaptiveIntelligence as Record<string, any>) || {};
  // V2 path
  const to = ai.terminalOutcome as Record<string, any> | null | undefined;
  if (to && typeof to.finalAnswer === "string" && to.finalAnswer.trim().length > 30) {
    return to.finalAnswer.trim();
  }
  // V1 path
  if (typeof ai.finalPublicAnswer === "string" && ai.finalPublicAnswer.trim().length > 30) {
    return ai.finalPublicAnswer.trim();
  }
  // Raw fallback
  if (typeof session.synthesizedOutput === "string" && session.synthesizedOutput.trim().length > 30) {
    return session.synthesizedOutput.trim();
  }
  return null;
}

function wrapText(pdf: PDFKit.PDFDocument, text: string, indent: number = 0): void {
  const lines = text.split("\n");
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (trimmed === "") {
      pdf.moveDown(0.4);
    } else {
      pdf.text(trimmed, { indent, continued: false });
    }
  }
}

(async () => {
  const session = await storage.getSession(sessionId);
  if (!session) { console.error("Session not found:", sessionId); process.exit(1); }

  const input = await getInput(sessionId);
  const standardOutput = (session.standardOutput as string | null) || null;
  const protocolOutput = resolveProtocolOutput(session);
  const publicationState = (session.publicationState as string | null) || session.status;
  const startMs = new Date(session.createdAt).getTime();

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const lastExec = phaseExecs.length > 0
    ? phaseExecs.reduce((a, b) => new Date(a.updatedAt) > new Date(b.updatedAt) ? a : b)
    : null;
  const endMs = lastExec ? new Date(lastExec.updatedAt).getTime() : startMs;
  const durationSec = ((endMs - startMs) / 1000).toFixed(0);

  const certLabel = publicationState === "certified" ? "CERTIFIED" :
                    publicationState === "advisory"   ? "ADVISORY"  : "WITHHELD";
  const certColor = publicationState === "certified" ? "#0a7a2f" :
                    publicationState === "advisory"   ? "#a36a00"  : "#9a1f1f";

  const pdf = new PDFDocument({ size: "LETTER", margin: 54 });
  const chunks: Buffer[] = [];
  pdf.on("data", (c: Buffer) => chunks.push(c));

  await new Promise<void>((resolve, reject) => {
    pdf.on("end", resolve);
    pdf.on("error", reject);

    const W = pdf.page.width - 108;

    // ── Header ──────────────────────────────────────────────────────────────
    pdf.fontSize(9).fillColor("#888").text("RESONANCE DEEP ANALYSIS", { align: "left" });
    pdf.fontSize(9).fillColor("#888").text(
      new Date(session.createdAt).toUTCString(), { align: "right" }
    );
    pdf.moveUp();
    pdf.moveDown(0.5);

    pdf.fontSize(13).fillColor("#000").font("Helvetica-Bold")
      .text("Analysis Report", { continued: false });

    pdf.fontSize(9).fillColor(certColor).font("Helvetica-Bold")
      .text(`${certLabel}  ·  ${durationSec}s runtime`);
    pdf.moveDown(0.3);

    // ── Question ────────────────────────────────────────────────────────────
    pdf.strokeColor("#ddd").lineWidth(0.5)
      .moveTo(54, pdf.y).lineTo(54 + W, pdf.y).stroke();
    pdf.moveDown(0.4);

    pdf.fontSize(9).fillColor("#888").font("Helvetica-Bold").text("QUESTION");
    pdf.fontSize(12).fillColor("#000").font("Helvetica")
      .text(input || "(not recorded)", { lineGap: 2 });
    pdf.moveDown(0.8);

    // ── Standard AI First-Pass ───────────────────────────────────────────────
    pdf.strokeColor("#ddd").lineWidth(0.5)
      .moveTo(54, pdf.y).lineTo(54 + W, pdf.y).stroke();
    pdf.moveDown(0.4);

    pdf.fontSize(10).fillColor("#555").font("Helvetica-Bold")
      .text("STANDARD AI FIRST-PASS");
    pdf.fontSize(8).fillColor("#888").font("Helvetica")
      .text("Single raw model call — no validation, no synthesis.");
    pdf.moveDown(0.3);

    if (standardOutput) {
      pdf.fontSize(10).fillColor("#222").font("Helvetica");
      wrapText(pdf, standardOutput.slice(0, 3000));
    } else {
      pdf.fontSize(10).fillColor("#888").font("Helvetica-Oblique")
        .text("Baseline output unavailable.");
    }
    pdf.moveDown(1);

    // ── Deep Analysis ────────────────────────────────────────────────────────
    pdf.strokeColor("#000").lineWidth(1)
      .moveTo(54, pdf.y).lineTo(54 + W, pdf.y).stroke();
    pdf.moveDown(0.5);

    pdf.fontSize(10).fillColor("#000").font("Helvetica-Bold")
      .text("DEEP ANALYSIS  —  VALIDATED OUTPUT");
    pdf.fontSize(8).fillColor("#888").font("Helvetica")
      .text("Multi-phase protocol with self-correction, validation gates, and synthesis.");
    pdf.moveDown(0.4);

    if (protocolOutput) {
      pdf.fontSize(11).fillColor("#111").font("Helvetica");
      wrapText(pdf, protocolOutput);
    } else {
      pdf.fontSize(10).fillColor("#888").font("Helvetica-Oblique")
        .text("Protocol output unavailable.");
    }
    pdf.moveDown(1);

    // ── Footer / Proof ────────────────────────────────────────────────────────
    if (pdf.y > pdf.page.height - 140) pdf.addPage();

    pdf.strokeColor("#ddd").lineWidth(0.5)
      .moveTo(54, pdf.y).lineTo(54 + W, pdf.y).stroke();
    pdf.moveDown(0.4);

    pdf.fontSize(8).fillColor("#888").font("Helvetica")
      .text(`Session ID: ${sessionId}`, { continued: true })
      .text(`    Status: ${session.status}`, { continued: true })
      .text(`    Publication: ${publicationState ?? "n/a"}`, { continued: false });
    pdf.fontSize(8).fillColor("#888")
      .text(`Verify at: /verify/${sessionId}    Generated: ${new Date().toUTCString()}`);

    pdf.end();
  });

  mkdirSync(".local/downloads", { recursive: true });
  const out = `.local/downloads/ethics-probe-session-${sessionId}-v2.pdf`;
  writeFileSync(out, Buffer.concat(chunks));
  console.log(`PDF written: ${out} (${Buffer.concat(chunks).length} bytes)`);
  process.exit(0);
})().catch(e => { console.error("Fatal:", e); process.exit(1); });
