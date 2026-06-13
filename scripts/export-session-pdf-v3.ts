import PDFDocument from "pdfkit";
import { writeFileSync, mkdirSync } from "fs";
import { storage } from "../server/storage";

const sessionId = Number(process.argv[2] || "31221");

// ── Markdown stripper / structured renderer ──────────────────────────────────
interface Block {
  type: "h2" | "h3" | "para" | "bullet" | "rule" | "callout";
  text: string;
  label?: string;
}

function stripInline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .trim();
}

function parseBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  const lines = raw.split("\n");
  const CALLOUT_LABELS = ["BOTTOM LINE", "WHAT MATTERS MOST", "WHERE THIS GETS UNSTABLE", "KEY TAKEAWAY", "CONCLUSION"];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^#{1,2}\s/.test(trimmed)) {
      blocks.push({ type: "h2", text: stripInline(trimmed.replace(/^#+\s*/, "")) });
    } else if (/^###\s/.test(trimmed)) {
      blocks.push({ type: "h3", text: stripInline(trimmed.replace(/^###\s*/, "")) });
    } else if (/^[-*]\s/.test(trimmed)) {
      blocks.push({ type: "bullet", text: stripInline(trimmed.replace(/^[-*]\s*/, "")) });
    } else if (/^---+$/.test(trimmed)) {
      blocks.push({ type: "rule", text: "" });
    } else {
      // Check for CALLOUT lines like "BOTTOM LINE: ..." or "WHAT MATTERS MOST:"
      const calloutMatch = CALLOUT_LABELS.map(l => ({ label: l, rx: new RegExp(`^${l}:\\s*(.*)$`, "i") }))
        .find(({ rx }) => rx.test(trimmed));
      if (calloutMatch) {
        const m = trimmed.match(new RegExp(`^${calloutMatch.label}:\\s*(.*)$`, "i"))!;
        blocks.push({ type: "callout", label: calloutMatch.label, text: stripInline(m[1] || "") });
      } else {
        blocks.push({ type: "para", text: stripInline(trimmed) });
      }
    }
  }
  return blocks;
}

function renderBlocks(
  pdf: PDFKit.PDFDocument,
  blocks: Block[],
  opts: { accentColor: string; textColor: string; secondaryColor: string; marginLeft: number; width: number },
): void {
  const { accentColor, textColor, secondaryColor, marginLeft, width } = opts;
  let lastWasCallout = false;

  for (const block of blocks) {
    switch (block.type) {
      case "rule":
        pdf.moveDown(0.3);
        pdf.strokeColor("#ddd").lineWidth(0.5)
          .moveTo(marginLeft, pdf.y).lineTo(marginLeft + width, pdf.y).stroke();
        pdf.moveDown(0.4);
        lastWasCallout = false;
        break;

      case "h2":
        pdf.moveDown(lastWasCallout ? 0.3 : 0.6);
        pdf.fontSize(12).font("Helvetica-Bold").fillColor(accentColor)
          .text(block.text.toUpperCase(), marginLeft, pdf.y, { width });
        pdf.moveDown(0.15);
        pdf.strokeColor(accentColor).lineWidth(0.75)
          .moveTo(marginLeft, pdf.y).lineTo(marginLeft + width * 0.25, pdf.y).stroke();
        pdf.moveDown(0.3);
        lastWasCallout = false;
        break;

      case "h3":
        pdf.moveDown(0.4);
        pdf.fontSize(10).font("Helvetica-Bold").fillColor(secondaryColor)
          .text(block.text, marginLeft, pdf.y, { width });
        pdf.moveDown(0.2);
        lastWasCallout = false;
        break;

      case "bullet":
        pdf.fontSize(10).font("Helvetica").fillColor(textColor)
          .text(`•  ${block.text}`, marginLeft + 12, pdf.y, { width: width - 12, lineGap: 2 });
        pdf.moveDown(0.1);
        lastWasCallout = false;
        break;

      case "callout": {
        pdf.moveDown(0.5);
        const boxTop = pdf.y;
        const labelText = block.label!;
        const bodyText = block.text;

        // Label bar
        pdf.rect(marginLeft, boxTop, width, 18).fill(accentColor);
        pdf.fontSize(8).font("Helvetica-Bold").fillColor("#fff")
          .text(labelText, marginLeft + 8, boxTop + 5, { width: width - 16 });

        if (bodyText) {
          pdf.moveDown(0.1);
          pdf.fontSize(10).font("Helvetica").fillColor(textColor)
            .text(bodyText, marginLeft + 8, pdf.y + 4, { width: width - 16, lineGap: 3 });
        }
        pdf.moveDown(0.5);
        lastWasCallout = true;
        break;
      }

      case "para":
      default:
        pdf.fontSize(10).font("Helvetica").fillColor(textColor)
          .text(block.text, marginLeft, pdf.y, { width, lineGap: 3 });
        pdf.moveDown(0.3);
        lastWasCallout = false;
        break;
    }
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  const session = await storage.getSession(sessionId);
  if (!session) { console.error("Session not found:", sessionId); process.exit(1); }

  const ai = (session.adaptiveIntelligence as Record<string, any>) || {};
  const to = ai.terminalOutcome as Record<string, any> | undefined;
  const protocolOutput: string =
    (typeof to?.finalAnswer === "string" && to.finalAnswer.length > 30 ? to.finalAnswer :
     typeof ai.finalPublicAnswer === "string" && ai.finalPublicAnswer.length > 30 ? ai.finalPublicAnswer :
     typeof session.synthesizedOutput === "string" ? session.synthesizedOutput : "") || "";
  const standardOutput: string = (session.standardOutput as string | null) || "";

  const logs = await storage.getAuditLogs(sessionId);
  const input: string = logs.find(l => l.action === "session_input")?.prompt || "";

  const phaseExecs = await storage.getPhaseExecutions(sessionId);
  const lastExec = phaseExecs.length > 0
    ? phaseExecs.reduce((a, b) => new Date(a.updatedAt) > new Date(b.updatedAt) ? a : b)
    : null;
  const startMs = new Date(session.createdAt).getTime();
  const endMs   = lastExec ? new Date(lastExec.updatedAt).getTime() : startMs;
  const durationStr = `${Math.round((endMs - startMs) / 1000)}s`;

  const pubState: string = (session.publicationState as string | null) || session.status || "unknown";
  const certLabel = pubState === "certified" ? "CERTIFIED" : pubState === "advisory" ? "ADVISORY" : "WITHHELD";
  const certColor = pubState === "certified" ? "#0a7a2f" : pubState === "advisory" ? "#b45309" : "#9a1f1f";

  // Brand palette
  const BRAND_DARK   = "#0a0f1a";
  const BRAND_CYAN   = "#00aec8";
  const BRAND_GOLD   = "#cfa45c";
  const TEXT_DARK    = "#111827";
  const TEXT_MED     = "#374151";
  const TEXT_LIGHT   = "#6b7280";

  const pdf = new PDFDocument({ size: "LETTER", margin: 0, autoFirstPage: true });
  const chunks: Buffer[] = [];
  pdf.on("data", (c: Buffer) => chunks.push(c));

  await new Promise<void>((resolve, reject) => {
    pdf.on("end", resolve);
    pdf.on("error", reject);

    const PW = pdf.page.width;   // 612
    const PH = pdf.page.height;  // 792
    const ML = 54;               // margin left
    const MR = 54;               // margin right
    const W  = PW - ML - MR;    // content width

    // ── Branded header band ──────────────────────────────────────────────────
    pdf.rect(0, 0, PW, 70).fill(BRAND_DARK);

    // RESONANCE wordmark
    pdf.fontSize(18).font("Helvetica-Bold").fillColor(BRAND_CYAN)
      .text("RESONANCE", ML, 18, { continued: true });
    pdf.fontSize(10).font("Helvetica").fillColor(BRAND_GOLD)
      .text("  DEEP ANALYSIS", { continued: false });

    // Cert badge (right-aligned)
    const badgeW = 130;
    pdf.rect(PW - MR - badgeW, 14, badgeW, 22).fill(certColor);
    pdf.fontSize(9).font("Helvetica-Bold").fillColor("#fff")
      .text(certLabel, PW - MR - badgeW, 21, { width: badgeW, align: "center" });

    // Sub-line
    pdf.fontSize(8).font("Helvetica").fillColor("#8899aa")
      .text(`Session ${sessionId}  ·  ${new Date(session.createdAt).toDateString()}  ·  ${durationStr} runtime`, ML, 48, { width: W });

    pdf.y = 86;

    // ── Question block ───────────────────────────────────────────────────────
    pdf.rect(ML, pdf.y, W, 1).fill("#e5e7eb"); pdf.moveDown(0.3);
    pdf.fontSize(7).font("Helvetica-Bold").fillColor(TEXT_LIGHT)
      .text("QUESTION SUBMITTED", ML, pdf.y);
    pdf.moveDown(0.15);
    pdf.fontSize(13).font("Helvetica-Bold").fillColor(TEXT_DARK)
      .text(input || "(not recorded)", ML, pdf.y, { width: W, lineGap: 2 });
    pdf.moveDown(0.6);
    pdf.rect(ML, pdf.y, W, 1).fill("#e5e7eb"); pdf.moveDown(0.5);

    // ── Standard AI First-Pass ───────────────────────────────────────────────
    pdf.rect(ML, pdf.y, W, 20).fill("#f3f4f6");
    pdf.fontSize(8).font("Helvetica-Bold").fillColor(TEXT_MED)
      .text("STANDARD AI FIRST-PASS", ML + 8, pdf.y + 6, { continued: true });
    pdf.fontSize(7).font("Helvetica").fillColor(TEXT_LIGHT)
      .text("   Single model call — no validation, no synthesis", { continued: false });
    pdf.moveDown(0.5);

    if (standardOutput) {
      const stdBlocks = parseBlocks(standardOutput);
      renderBlocks(pdf, stdBlocks, { accentColor: "#4b5563", textColor: TEXT_DARK, secondaryColor: TEXT_MED, marginLeft: ML, width: W });
    } else {
      pdf.fontSize(10).font("Helvetica-Oblique").fillColor(TEXT_LIGHT)
        .text("Baseline output unavailable.", ML, pdf.y, { width: W });
    }

    pdf.moveDown(0.6);

    // ── Validated Analysis ───────────────────────────────────────────────────
    // Check if we need a new page
    if (pdf.y > PH - 200) pdf.addPage();

    pdf.rect(ML, pdf.y, W, 24).fill(BRAND_DARK);
    pdf.fontSize(9).font("Helvetica-Bold").fillColor(BRAND_CYAN)
      .text("VALIDATED ANALYSIS", ML + 8, pdf.y + 8, { continued: true });
    pdf.fontSize(7).font("Helvetica").fillColor(BRAND_GOLD)
      .text("   Multi-phase protocol  ·  Self-corrected  ·  Validation-gated", { continued: false });
    pdf.moveDown(0.5);

    if (protocolOutput) {
      const protoBlocks = parseBlocks(protocolOutput);
      renderBlocks(pdf, protoBlocks, { accentColor: BRAND_CYAN, textColor: TEXT_DARK, secondaryColor: TEXT_MED, marginLeft: ML, width: W });
    } else {
      pdf.fontSize(10).font("Helvetica-Oblique").fillColor(TEXT_LIGHT)
        .text("Protocol output unavailable.", ML, pdf.y, { width: W });
    }

    pdf.moveDown(0.8);

    // ── Footer ───────────────────────────────────────────────────────────────
    const footerY = PH - 42;
    pdf.rect(0, footerY, PW, 42).fill(BRAND_DARK);
    pdf.fontSize(7.5).font("Helvetica").fillColor("#8899aa")
      .text(
        `Session ${sessionId}  ·  Status: ${session.status}  ·  Publication: ${pubState}  ·  Verify: /verify/${sessionId}`,
        ML, footerY + 10, { width: W, align: "center" },
      );
    pdf.fontSize(7).fillColor("#445566")
      .text(`Generated ${new Date().toUTCString()}`, ML, footerY + 24, { width: W, align: "center" });

    pdf.end();
  });

  mkdirSync(".local/downloads", { recursive: true });
  const out = `.local/downloads/ethics-probe-session-${sessionId}-v3.pdf`;
  const buf = Buffer.concat(chunks);
  writeFileSync(out, buf);
  console.log(`PDF written: ${out} (${buf.length} bytes)`);
  process.exit(0);
})().catch(e => { console.error("Fatal:", e); process.exit(1); });
