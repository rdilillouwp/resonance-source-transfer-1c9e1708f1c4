import PDFDocument from "pdfkit";

// ─── Brand palette ────────────────────────────────────────────────────────────
const C = {
  headerBg:    "#0a0f1a",
  headerCyan:  "#00aec8",
  headerGold:  "#cfa45c",
  scoreBg:     "#f3f4f6",
  scoreLabel:  "#6b7280",
  scoreValue:  "#111827",
  sectionDark: "#0a0f1a",
  sectionCyan: "#00aec8",
  baselineBg:  "#f9fafb",
  baselineHdr: "#4b5563",
  textDark:    "#111827",
  textMed:     "#374151",
  textLight:   "#6b7280",
  calloutBl:   "#00aec8",   // BOTTOM LINE
  calloutWm:   "#0a0f1a",   // WHAT MATTERS MOST
  calloutUs:   "#92400e",   // WHERE THIS GETS UNSTABLE
  certGreen:   "#0a7a2f",
  certAmber:   "#b45309",
  certRed:     "#9a1f1f",
  footerBg:    "#0a0f1a",
  footerText:  "#4b6480",
  rule:        "#e5e7eb",
};

export interface SessionPdfContext {
  sessionId: number;
  question: string;
  protocolOutput: string;
  standardOutput: string | null;
  publicationState: string;
  status: string;
  routeProfile: string | null;
  phasesCompleted: number;
  phasesTotal: number;
  totalRetries: number;
  durationSec: number;
  createdAt: Date;
  confidenceScore: number | null;
}

// ─── Markdown parser → typed blocks ──────────────────────────────────────────
type BlockType = "h2" | "h3" | "numbered" | "bullet" | "rule" | "callout" | "para";
interface Block { type: BlockType; text: string; label?: string; n?: number }

const CALLOUTS: { label: string; color: string }[] = [
  { label: "BOTTOM LINE",              color: C.calloutBl },
  { label: "WHAT MATTERS MOST",        color: C.calloutWm },
  { label: "WHERE THIS GETS UNSTABLE", color: C.calloutUs },
  { label: "KEY TAKEAWAY",             color: C.calloutBl },
  { label: "CONCLUSION",               color: C.calloutWm },
];

function stripInline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g,     "$1")
    .replace(/`(.+?)`/g,       "$1")
    .trim();
}

function parseBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  let listCounter = 0;

  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t) { listCounter = 0; continue; }

    if (/^#{1,2}\s/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "h2", text: stripInline(t.replace(/^#+\s*/, "")) });
      continue;
    }
    if (/^###\s/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "h3", text: stripInline(t.replace(/^###\s*/, "")) });
      continue;
    }
    const numMatch = t.match(/^(\d+)\.\s+(.+)$/);
    if (numMatch) {
      listCounter++;
      blocks.push({ type: "numbered", n: listCounter, text: stripInline(numMatch[2]) });
      continue;
    }
    if (/^[-*]\s/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "bullet", text: stripInline(t.replace(/^[-*]\s*/, "")) });
      continue;
    }
    if (/^---+$/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "rule", text: "" });
      continue;
    }

    // Callout lines: "BOTTOM LINE: ..." or "WHAT MATTERS MOST:"
    const co = CALLOUTS.find(c => new RegExp(`^${c.label}:?\\s*`, "i").test(t));
    if (co) {
      listCounter = 0;
      const body = t.replace(new RegExp(`^${co.label}:?\\s*`, "i"), "");
      blocks.push({ type: "callout", label: co.label, text: stripInline(body) });
      continue;
    }

    listCounter = 0;
    blocks.push({ type: "para", text: stripInline(t) });
  }
  return blocks;
}

// ─── Block renderer ───────────────────────────────────────────────────────────
function renderBlocks(
  pdf: PDFKit.PDFDocument,
  blocks: Block[],
  opts: {
    accentColor: string;
    textColor:   string;
    secondColor: string;
    ml: number;
    width: number;
    fontSize?: number;
  },
): void {
  const { accentColor, textColor, secondColor, ml, width } = opts;
  const fs = opts.fontSize ?? 10;

  for (const b of blocks) {
    switch (b.type) {
      case "rule":
        pdf.moveDown(0.3);
        pdf.strokeColor(C.rule).lineWidth(0.5).moveTo(ml, pdf.y).lineTo(ml + width, pdf.y).stroke();
        pdf.moveDown(0.4);
        break;

      case "h2":
        pdf.moveDown(0.55);
        pdf.fontSize(fs + 1).font("Helvetica-Bold").fillColor(accentColor)
          .text(b.text.toUpperCase(), ml, pdf.y, { width });
        pdf.moveDown(0.1);
        pdf.strokeColor(accentColor).lineWidth(0.75)
          .moveTo(ml, pdf.y).lineTo(ml + width * 0.3, pdf.y).stroke();
        pdf.moveDown(0.3);
        break;

      case "h3":
        pdf.moveDown(0.4);
        pdf.fontSize(fs).font("Helvetica-Bold").fillColor(secondColor)
          .text(b.text, ml, pdf.y, { width });
        pdf.moveDown(0.2);
        break;

      case "numbered":
        pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
          .text(`${b.n}.  ${b.text}`, ml + 10, pdf.y, { width: width - 10, lineGap: 2 });
        pdf.moveDown(0.1);
        break;

      case "bullet":
        pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
          .text(`•  ${b.text}`, ml + 10, pdf.y, { width: width - 10, lineGap: 2 });
        pdf.moveDown(0.1);
        break;

      case "callout": {
        pdf.moveDown(0.45);
        const co = CALLOUTS.find(c => c.label === b.label) ?? CALLOUTS[0];
        const boxTop = pdf.y;
        const labelH = 17;
        pdf.rect(ml, boxTop, width, labelH).fill(co.color);
        pdf.fontSize(7.5).font("Helvetica-Bold").fillColor("#fff")
          .text(b.label!, ml + 8, boxTop + 5, { width: width - 16, lineGap: 0 });
        pdf.y = boxTop + labelH + 4;
        if (b.text) {
          pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
            .text(b.text, ml + 8, pdf.y, { width: width - 16, lineGap: 3 });
        }
        pdf.moveDown(0.45);
        break;
      }

      case "para":
      default:
        pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
          .text(b.text, ml, pdf.y, { width, lineGap: 2 });
        pdf.moveDown(0.3);
        break;
    }
  }
}

// ─── Helper: section header band ─────────────────────────────────────────────
function sectionBand(
  pdf: PDFKit.PDFDocument,
  ml: number,
  width: number,
  bg: string,
  primaryText: string,
  primaryColor: string,
  subText: string,
  subColor: string,
  badgeText?: string,
  badgeColor?: string,
): void {
  const bandH = 24;
  const y = pdf.y;
  pdf.rect(ml - 2, y, width + 4, bandH).fill(bg);
  pdf.fontSize(9).font("Helvetica-Bold").fillColor(primaryColor)
    .text(primaryText, ml + 6, y + 8, { continued: !!subText });
  if (subText) {
    pdf.fontSize(7.5).font("Helvetica").fillColor(subColor).text(`   ${subText}`);
  }
  if (badgeText && badgeColor) {
    const bw = 70;
    pdf.rect(ml + width - bw - 2, y + 4, bw, 16).fill(badgeColor);
    pdf.fontSize(7).font("Helvetica-Bold").fillColor("#fff")
      .text(badgeText, ml + width - bw - 2, y + 8, { width: bw, align: "center" });
  }
  pdf.y = y + bandH + 6;
}

// ─── Scorecard cell ───────────────────────────────────────────────────────────
function scoreCell(
  pdf: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string,
  valueColor: string,
): void {
  pdf.fontSize(6.5).font("Helvetica").fillColor(C.scoreLabel).text(label, x + 6, y + 5, { width: w - 12 });
  pdf.fontSize(9).font("Helvetica-Bold").fillColor(valueColor).text(value, x + 6, y + 15, { width: w - 12 });
}

// ─── Horizontal rule ──────────────────────────────────────────────────────────
function hr(pdf: PDFKit.PDFDocument, ml: number, width: number, color = C.rule, weight = 0.5): void {
  pdf.strokeColor(color).lineWidth(weight).moveTo(ml, pdf.y).lineTo(ml + width, pdf.y).stroke();
  pdf.moveDown(0.5);
}

// ─── Route label ─────────────────────────────────────────────────────────────
function routeLabel(routeProfile: string | null): string {
  const map: Record<string, string> = {
    decision_ethics_tradeoff:         "Ethics & Tradeoff",
    personal_advisory_reflection:     "Personal Advisory",
    decision_recommendation:          "Decision",
    factual_lookup:                   "Factual",
    structured_uncertainty_resolution:"Structured Uncertainty",
    structured_uncertainty:           "Structured Uncertainty",
  };
  return routeProfile ? (map[routeProfile] ?? routeProfile.replace(/_/g, " ")) : "General";
}

// ─── Public export ────────────────────────────────────────────────────────────
export async function renderSessionAsPdf(ctx: SessionPdfContext): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const pdf = new PDFDocument({ size: "LETTER", margin: 0, autoFirstPage: true });
      const chunks: Buffer[] = [];
      pdf.on("data", (c: Buffer) => chunks.push(c));
      pdf.on("end",  () => resolve(Buffer.concat(chunks)));
      pdf.on("error", reject);

      const PW  = pdf.page.width;
      const PH  = pdf.page.height;
      const ML  = 54;
      const MR  = 54;
      const W   = PW - ML - MR;

      const certLabel = ctx.publicationState === "certified" ? "CERTIFIED"
                      : ctx.publicationState === "advisory"  ? "ADVISORY"
                      : "WITHHELD";
      const certColor = ctx.publicationState === "certified" ? C.certGreen
                      : ctx.publicationState === "advisory"  ? C.certAmber
                      : C.certRed;

      // ── Header band ──────────────────────────────────────────────────────
      pdf.rect(0, 0, PW, 64).fill(C.headerBg);

      pdf.fontSize(17).font("Helvetica-Bold").fillColor(C.headerCyan)
        .text("RESONANCE", ML, 16, { continued: true });
      pdf.fontSize(9).font("Helvetica").fillColor(C.headerGold)
        .text("   DEEP ANALYSIS REPORT", { continued: false });

      // Cert badge
      const bw = 96;
      pdf.rect(PW - MR - bw, 12, bw, 20).fill(certColor);
      pdf.fontSize(8.5).font("Helvetica-Bold").fillColor("#fff")
        .text(certLabel, PW - MR - bw, 18, { width: bw, align: "center" });

      pdf.fontSize(7.5).font("Helvetica").fillColor("#607a90")
        .text(
          `Session ${ctx.sessionId}  ·  ${ctx.createdAt.toDateString()}  ·  ${routeLabel(ctx.routeProfile)} route`,
          ML, 44, { width: W },
        );

      pdf.y = 72;

      // ── Scorecard bar ─────────────────────────────────────────────────────
      const scH = 42;
      pdf.rect(ML - 2, pdf.y, W + 4, scH).fill(C.scoreBg);
      const cells = [
        { label: "PHASES COMPLETED", value: `${ctx.phasesCompleted} / ${ctx.phasesTotal}`, color: ctx.phasesCompleted === ctx.phasesTotal ? C.certGreen : C.certAmber },
        { label: "RETRIES",          value: ctx.totalRetries === 0 ? "None" : String(ctx.totalRetries), color: ctx.totalRetries === 0 ? C.certGreen : C.certAmber },
        { label: "ROUTE",            value: routeLabel(ctx.routeProfile), color: C.textMed },
        { label: "CONFIDENCE",       value: ctx.confidenceScore != null ? `${Math.round(ctx.confidenceScore * 100)}%` : "N/A", color: C.textMed },
        { label: "RUNTIME",          value: `${ctx.durationSec}s`, color: C.textMed },
      ];
      const cellW = (W + 4) / cells.length;
      const scY = pdf.y;
      cells.forEach((c, i) => scoreCell(pdf, ML - 2 + i * cellW, scY, cellW, c.label, c.value, c.color));
      pdf.y = scY + scH + 8;

      // ── Question ──────────────────────────────────────────────────────────
      hr(pdf, ML, W, C.rule, 1);
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.textLight).text("QUESTION", ML, pdf.y);
      pdf.moveDown(0.2);
      pdf.fontSize(14).font("Helvetica-Bold").fillColor(C.textDark)
        .text(ctx.question || "(not recorded)", ML, pdf.y, { width: W, lineGap: 2 });
      pdf.moveDown(0.6);
      hr(pdf, ML, W);

      // ── Validated Analysis (hero) ─────────────────────────────────────────
      sectionBand(pdf, ML, W, C.sectionDark,
        "VALIDATED ANALYSIS", C.sectionCyan,
        "Multi-phase  ·  Self-corrected  ·  Validation-gated",
        C.headerGold,
        certLabel, certColor,
      );

      if (ctx.protocolOutput) {
        const protoBlocks = parseBlocks(ctx.protocolOutput);
        renderBlocks(pdf, protoBlocks, {
          accentColor: C.sectionCyan,
          textColor:   C.textDark,
          secondColor: C.textMed,
          ml: ML, width: W, fontSize: 11,
        });
      } else {
        pdf.fontSize(10).font("Helvetica-Oblique").fillColor(C.textLight)
          .text("Protocol output unavailable.", ML, pdf.y, { width: W });
      }

      pdf.moveDown(0.8);

      // ── Baseline comparison ───────────────────────────────────────────────
      if (pdf.y > PH - 180) pdf.addPage();

      hr(pdf, ML, W, "#9ca3af", 0.5);
      sectionBand(pdf, ML, W, C.baselineBg,
        "STANDARD AI FIRST-PASS", C.baselineHdr,
        "Single raw model call — no validation, no synthesis, no correction",
        C.textLight,
        "BASELINE", "#6b7280",
      );

      if (ctx.standardOutput) {
        const stdBlocks = parseBlocks(ctx.standardOutput);
        renderBlocks(pdf, stdBlocks, {
          accentColor: "#6b7280",
          textColor:   C.textMed,
          secondColor: C.textLight,
          ml: ML, width: W, fontSize: 10,
        });
      } else {
        pdf.fontSize(10).font("Helvetica-Oblique").fillColor(C.textLight)
          .text("Baseline output unavailable.", ML, pdf.y, { width: W });
      }

      // ── Footer ────────────────────────────────────────────────────────────
      // Push to bottom of current page
      const footerH = 38;
      const footerY = PH - footerH;
      if (pdf.y < footerY - 20) {
        pdf.y = footerY;
      } else {
        pdf.addPage();
        pdf.y = PH - footerH;
      }
      pdf.rect(0, pdf.y, PW, footerH).fill(C.footerBg);
      pdf.fontSize(7.5).font("Helvetica").fillColor(C.footerText)
        .text(
          `Session ${ctx.sessionId}  ·  Status: ${ctx.status}  ·  Publication: ${ctx.publicationState}  ·  Verify at /verify/${ctx.sessionId}`,
          ML, pdf.y + 8, { width: W, align: "center" },
        );
      pdf.fontSize(6.5).fillColor("#2d4055")
        .text(`Generated ${new Date().toUTCString()}`, ML, pdf.y + 6, { width: W, align: "center" });

      pdf.end();
    } catch (err) {
      reject(err);
    }
  });
}
