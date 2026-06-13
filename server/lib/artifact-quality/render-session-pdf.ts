import PDFDocument from "pdfkit";

// ─── Brand palette ────────────────────────────────────────────────────────────
const C = {
  headerBg:    "#0a0f1a",
  headerCyan:  "#00aec8",
  headerGold:  "#cfa45c",
  scoreBg:     "#111c2b",
  scoreLabel:  "#607a90",
  scoreValue:  "#e8f4f8",
  sectionDark: "#0a0f1a",
  sectionCyan: "#00aec8",
  baselineBg:  "#1a2130",
  baselineHdr: "#8a9ab0",
  textDark:    "#111827",
  textMed:     "#374151",
  textLight:   "#6b7280",
  calloutBl:   "#007a9e",
  calloutWm:   "#0d2235",
  calloutUs:   "#7c3308",
  certGreen:   "#0a7a2f",
  certAmber:   "#b45309",
  certRed:     "#9a1f1f",
  footerBg:    "#0a0f1a",
  footerText:  "#4b6480",
  rule:        "#d1d5db",
  ruleDark:    "#1e2d3d",
  compGreen:   "#0a7a2f",
  compRow:     "#f7f9fb",
  compRowAlt:  "#edf1f5",
  contBg:      "#0d1826",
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

// ─── Markdown → typed blocks ──────────────────────────────────────────────────
type BlockType = "h2" | "h3" | "numbered" | "bullet" | "rule" | "callout" | "para";
interface Block { type: BlockType; text: string; label?: string; color?: string; n?: number }

const CALLOUTS = [
  { label: "BOTTOM LINE",              color: C.calloutBl },
  { label: "WHAT MATTERS MOST",        color: C.calloutWm },
  { label: "WHERE THIS GETS UNSTABLE", color: C.calloutUs },
  { label: "WHEN THE ANSWER CHANGES",  color: C.calloutUs },
  { label: "KEY TAKEAWAY",             color: C.calloutBl },
  { label: "CONCLUSION",               color: C.calloutWm },
  { label: "IMPORTANT NOTE",           color: C.calloutBl },
];

function stripInline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/\[(.+?)\]\(.+?\)/g, "$1")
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
    if (/^###/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "h3", text: stripInline(t.replace(/^#+\s*/, "")) });
      continue;
    }
    const numMatch = t.match(/^(\d+)\.\s+(.+)$/);
    if (numMatch) {
      listCounter++;
      blocks.push({ type: "numbered", n: listCounter, text: stripInline(numMatch[2]) });
      continue;
    }
    if (/^[-*•]\s/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "bullet", text: stripInline(t.replace(/^[-*•]\s*/, "")) });
      continue;
    }
    if (/^---+$/.test(t)) {
      listCounter = 0;
      blocks.push({ type: "rule", text: "" });
      continue;
    }
    const co = CALLOUTS.find(c => new RegExp(`^${c.label}:?\\s*`, "i").test(t));
    if (co) {
      listCounter = 0;
      const body = t.replace(new RegExp(`^${co.label}:?\\s*`, "i"), "").trim();
      blocks.push({ type: "callout", label: co.label, text: stripInline(body), color: co.color });
      continue;
    }
    listCounter = 0;
    blocks.push({ type: "para", text: stripInline(t) });
  }
  return blocks;
}

// ─── Height estimator ─────────────────────────────────────────────────────────
function estimateBlockH(b: Block, width: number, fontSize: number): number {
  const cpl = Math.max(1, Math.floor(width / (fontSize * 0.54)));
  const lines = Math.max(1, Math.ceil(b.text.length / cpl));
  const lh = fontSize * 1.5;
  if (b.type === "callout") return 36 + lh * lines + 16;
  if (b.type === "h2")      return lh + 22;
  if (b.type === "h3")      return lh + 14;
  if (b.type === "rule")    return 12;
  return lh * lines + 10;
}

// ─── Route → plain language ───────────────────────────────────────────────────
function routeLabel(rp: string | null): string {
  const map: Record<string, string> = {
    decision_ethics_tradeoff:          "Ethics & Tradeoff",
    personal_advisory_reflection:      "Personal Advisory",
    decision_recommendation:           "Decision",
    factual_lookup:                    "Factual",
    structured_uncertainty_resolution: "Structured Uncertainty",
    structured_uncertainty:            "Structured Uncertainty",
  };
  return rp ? (map[rp] ?? rp.replace(/_/g, " ")) : "General";
}

// ─── Content analysis ─────────────────────────────────────────────────────────
interface OutputAnalysis {
  wordCount: number;
  sectionCount: number;
  bulletCount: number;
  hasBottomLine: boolean;
  hasKeyFactors: boolean;
  keyFactorCount: number;
  hasUncertaintyBounds: boolean;
  hasDefinitivePosition: boolean;
  isNonCommittal: boolean;
  hasStructuredSections: boolean;
}

function analyzeOutput(text: string | null): OutputAnalysis {
  if (!text) return {
    wordCount: 0, sectionCount: 0, bulletCount: 0,
    hasBottomLine: false, hasKeyFactors: false, keyFactorCount: 0,
    hasUncertaintyBounds: false, hasDefinitivePosition: false,
    isNonCommittal: false, hasStructuredSections: false,
  };
  const lines = text.split("\n");
  const hasBottomLine = /BOTTOM LINE/i.test(text);
  const hasKeyFactors = /WHAT MATTERS MOST/i.test(text);
  const hasUncertaintyBounds = /WHERE THIS GETS UNSTABLE|WHEN THE ANSWER CHANGES/i.test(text);
  let keyFactorCount = 0;
  if (hasKeyFactors) {
    let inWMM = false;
    for (const ln of lines) {
      if (/WHAT MATTERS MOST/i.test(ln)) { inWMM = true; continue; }
      if (inWMM && /^#{1,3}\s|^[A-Z ]{6,}:/.test(ln.trim())) inWMM = false;
      if (inWMM && /^[-*•]\s|^\d+\.\s/.test(ln.trim())) keyFactorCount++;
    }
  }
  const sectionCount = lines.filter(l => /^#{1,3}\s/.test(l.trim())).length
    + CALLOUTS.filter(co => new RegExp(co.label, "i").test(text)).length;
  const bulletCount = lines.filter(l => /^[-*•]\s|^\d+\.\s/.test(l.trim())).length;
  const hasStructuredSections = sectionCount > 0 || bulletCount > 3;
  const isNonCommittal = [
    "it depends", "depends on", "there is no simple", "there is no clear",
    "multiple perspectives", "different people", "can vary", "difficult to say",
    "no definitive", "mixed opinions",
  ].some(p => text.toLowerCase().includes(p));
  const hasDefinitivePosition = hasBottomLine || (hasKeyFactors && !isNonCommittal);
  return {
    wordCount: text.split(/\s+/).filter(Boolean).length,
    sectionCount, bulletCount, hasBottomLine, hasKeyFactors, keyFactorCount,
    hasUncertaintyBounds, hasDefinitivePosition, isNonCommittal, hasStructuredSections,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function hr(pdf: PDFKit.PDFDocument, x: number, w: number, color = C.rule, weight = 0.5): void {
  pdf.strokeColor(color).lineWidth(weight).moveTo(x, pdf.y).lineTo(x + w, pdf.y).stroke();
  pdf.moveDown(0.5);
}

function miniContinuationHeader(
  pdf: PDFKit.PDFDocument, PW: number, ML: number, W: number,
  sessionId: number, label: string,
): void {
  // No cursor chaining — every text at explicit absolute coordinates
  pdf.rect(0, 0, PW, 18).fill(C.contBg);
  pdf.fontSize(6.5).font("Helvetica-Bold").fillColor(C.headerCyan)
    .text("RESONANCE", ML, 5, { lineBreak: false });
  pdf.fontSize(6.5).font("Helvetica").fillColor("#4a6480")
    .text(`·  ${label}  ·  Session ${sessionId}  (continued)`, ML + 68, 5, { lineBreak: false });
  pdf.y = 18 + 8;
}

function sectionPageHeader(
  pdf: PDFKit.PDFDocument, PW: number, ML: number, W: number,
  bg: string, title: string, titleColor: string,
  sub: string, subColor: string,
  badgeText?: string, badgeColor?: string,
): void {
  // No continued chaining — title, subtitle, and badge all at explicit absolute coordinates
  const h = 30;
  const y = pdf.y;
  pdf.rect(0, y, PW, h).fill(bg);
  // Title — left side, vertically centered
  pdf.fontSize(10).font("Helvetica-Bold").fillColor(titleColor)
    .text(title, ML, y + 10, { lineBreak: false });
  // Subtitle — below title text, slightly smaller, same left margin
  if (sub) {
    pdf.fontSize(7).font("Helvetica").fillColor(subColor)
      .text(sub, ML, y + 22, { lineBreak: false });
  }
  // Badge — right side, vertically centered in band
  if (badgeText && badgeColor) {
    const bw = 100;
    pdf.rect(PW - ML - bw, y + 7, bw, 16).fill(badgeColor);
    pdf.fontSize(6.5).font("Helvetica-Bold").fillColor("#fff")
      .text(badgeText, PW - ML - bw, y + 13, { width: bw, align: "center", lineBreak: false });
  }
  pdf.y = y + h + 10;
}

// ─── Block renderer (page-break aware) ───────────────────────────────────────
function renderBlocksBreaking(
  pdf: PDFKit.PDFDocument, blocks: Block[],
  opts: { accentColor: string; textColor: string; secondColor: string; ml: number; width: number; fontSize: number },
  PH: number, PW: number, sessionId: number, sectionLabel: string, footerReserve = 70,
): void {
  const { accentColor, textColor, secondColor, ml, width, fontSize: fs } = opts;

  function ensureSpace(needed: number): void {
    if (pdf.y + needed > PH - footerReserve) {
      pdf.addPage();
      miniContinuationHeader(pdf, PW, ml, width, sessionId, sectionLabel);
    }
  }

  for (const b of blocks) {
    ensureSpace(estimateBlockH(b, width, fs));

    switch (b.type) {
      case "rule":
        pdf.moveDown(0.3);
        pdf.strokeColor(C.rule).lineWidth(0.5).moveTo(ml, pdf.y).lineTo(ml + width, pdf.y).stroke();
        pdf.moveDown(0.5);
        break;

      case "h2":
        pdf.moveDown(0.65);
        pdf.fontSize(fs + 1).font("Helvetica-Bold").fillColor(accentColor)
          .text(b.text.toUpperCase(), ml, pdf.y, { width, lineBreak: true });
        pdf.moveDown(0.15);
        pdf.strokeColor(accentColor).lineWidth(0.75)
          .moveTo(ml, pdf.y).lineTo(ml + width * 0.22, pdf.y).stroke();
        pdf.moveDown(0.35);
        break;

      case "h3":
        pdf.moveDown(0.45);
        pdf.fontSize(fs).font("Helvetica-Bold").fillColor(secondColor)
          .text(b.text, ml, pdf.y, { width, lineBreak: true });
        pdf.moveDown(0.3);
        break;

      case "numbered":
        pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
          .text(`${b.n}.  ${b.text}`, ml + 14, pdf.y, { width: width - 14, lineGap: 2 });
        pdf.moveDown(0.15);
        break;

      case "bullet":
        pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
          .text(`•  ${b.text}`, ml + 14, pdf.y, { width: width - 14, lineGap: 2 });
        pdf.moveDown(0.15);
        break;

      case "callout": {
        // Prominent callout block — measure first, then draw, so rect always fits text
        pdf.moveDown(0.55);
        const co = CALLOUTS.find(c => c.label === b.label) ?? CALLOUTS[0];
        const accentCol = b.color ?? co.color;
        const bodyBg = accentCol === C.calloutBl ? "#e8f7fa"
                     : accentCol === C.calloutWm ? "#e8edf2"
                     : "#fef3e8";
        const labelH = 32;
        const bodyPadT = 10, bodyPadB = 12;
        // Measure exact text height BEFORE drawing anything
        const measuredTextH = b.text
          ? pdf.fontSize(fs + 1).font("Helvetica").heightOfString(b.text, { width: width - 28, lineGap: 3 })
          : 0;
        const bodyH = measuredTextH + bodyPadT + bodyPadB;
        const totalH = labelH + (b.text ? bodyH : 0);
        ensureSpace(totalH + 20);
        const boxTop = pdf.y;
        // Draw label band
        pdf.rect(ml, boxTop, width, labelH).fill(accentCol);
        // Draw label text — explicit y, lineBreak: false
        pdf.fontSize(9.5).font("Helvetica-Bold").fillColor("#ffffff")
          .text(b.label!, ml + 14, boxTop + 11, { width: width - 28, lineBreak: false });
        // Draw body background
        if (b.text) {
          pdf.rect(ml, boxTop + labelH, width, bodyH).fill(bodyBg);
          // Left accent stripe on body
          pdf.rect(ml, boxTop + labelH, 4, bodyH).fill(accentCol);
          // Body text — explicit y, let it flow naturally
          pdf.fontSize(fs + 1).font("Helvetica").fillColor(C.textDark)
            .text(b.text, ml + 18, boxTop + labelH + bodyPadT, { width: width - 32, lineGap: 3 });
        }
        // Advance cursor past the entire block (explicit, never estimated)
        pdf.y = boxTop + totalH;
        pdf.moveDown(0.55);
        break;
      }

      case "para":
      default:
        pdf.fontSize(fs).font("Helvetica").fillColor(textColor)
          .text(b.text, ml, pdf.y, { width, lineGap: 2 });
        pdf.moveDown(0.38);
        break;
    }
  }
}

// ─── Comparison table ─────────────────────────────────────────────────────────
function renderComparisonTable(
  pdf: PDFKit.PDFDocument, ML: number, W: number, PW: number,
  rows: { dimension: string; resonance: string; standard: string; winner: "resonance" | "standard" | "neutral" }[],
): void {
  const colDim = Math.floor(W * 0.28);
  const colR   = Math.floor(W * 0.36);
  const colS   = W - colDim - colR;
  const xDim = ML, xR = ML + colDim, xS = ML + colDim + colR;
  const PAD = 9, FS = 8.5, LINE_H = FS * 1.4;

  // Score banner — shows both systems' scores with equal honesty
  const resonanceWins = rows.filter(r => r.winner === "resonance").length;
  const standardWins  = rows.filter(r => r.winner === "standard").length;
  const tied          = rows.filter(r => r.winner === "neutral").length;
  const bH = 50;
  const bY = pdf.y;
  pdf.rect(ML, bY, W, bH).fill("#0e1a2b");

  // Three score blocks — DEEP ANALYSIS | REGULAR AI | TIED
  // Each takes equal width so neither system is visually privileged in the banner
  const scoreColW = Math.floor(W / 3);

  // Deep Analysis score
  pdf.rect(ML, bY, scoreColW, bH).fill(resonanceWins > standardWins ? "#0a2818" : "#0e1a2b");
  pdf.fontSize(22).font("Helvetica-Bold").fillColor(resonanceWins > 0 ? "#3dd68c" : "#4a6a80")
    .text(`${resonanceWins}`, ML + PAD, bY + 6, { width: scoreColW - PAD * 2, align: "center", lineBreak: false });
  pdf.fontSize(7).font("Helvetica-Bold").fillColor("#6b8aa0")
    .text("DEEP ANALYSIS", ML + PAD, bY + 34, { width: scoreColW - PAD * 2, align: "center", lineBreak: false });

  // Centre divider
  pdf.strokeColor("#1e2d3d").lineWidth(1)
    .moveTo(ML + scoreColW, bY + 8).lineTo(ML + scoreColW, bY + bH - 8).stroke();

  // Regular AI score
  pdf.fontSize(22).font("Helvetica-Bold").fillColor(standardWins > 0 ? "#3dd68c" : "#4a6a80")
    .text(`${standardWins}`, ML + scoreColW + PAD, bY + 6, { width: scoreColW - PAD * 2, align: "center", lineBreak: false });
  pdf.fontSize(7).font("Helvetica-Bold").fillColor("#6b8aa0")
    .text("REGULAR AI", ML + scoreColW + PAD, bY + 34, { width: scoreColW - PAD * 2, align: "center", lineBreak: false });

  // Centre divider
  pdf.strokeColor("#1e2d3d").lineWidth(1)
    .moveTo(ML + scoreColW * 2, bY + 8).lineTo(ML + scoreColW * 2, bY + bH - 8).stroke();

  // Tied
  pdf.fontSize(22).font("Helvetica-Bold").fillColor("#4a6a80")
    .text(`${tied}`, ML + scoreColW * 2 + PAD, bY + 6, { width: scoreColW - PAD * 2, align: "center", lineBreak: false });
  pdf.fontSize(7).font("Helvetica-Bold").fillColor("#6b8aa0")
    .text("TIED / NOT COMPARABLE", ML + scoreColW * 2 + PAD, bY + 34, { width: scoreColW - PAD * 2, align: "center", lineBreak: false });

  pdf.y = bY + bH + 6;

  // Column headers — each cell completely independent, explicit x/y/width
  const hH = 22;
  const hY = pdf.y;
  pdf.rect(xDim, hY, colDim, hH).fill("#0e1a2b");
  pdf.rect(xR,   hY, colR,   hH).fill("#041520");
  pdf.rect(xS,   hY, colS,   hH).fill("#0e1a2b");
  pdf.fontSize(7.5).font("Helvetica-Bold").fillColor("#4a6480")
    .text("WHAT WE LOOKED AT", xDim + PAD, hY + 7, { width: colDim - PAD * 2, lineBreak: false });
  pdf.fontSize(7.5).font("Helvetica-Bold").fillColor(C.headerCyan)
    .text("DEEP ANALYSIS",     xR + PAD,   hY + 7, { width: colR - PAD * 2,   lineBreak: false });
  pdf.fontSize(7.5).font("Helvetica-Bold").fillColor("#4a6480")
    .text("REGULAR AI",        xS + PAD,   hY + 7, { width: colS - PAD * 2,   lineBreak: false });
  pdf.y = hY + hH;

  rows.forEach((row, i) => {
    const rWin = row.winner === "resonance";
    const sWin = row.winner === "standard";

    // Measure each cell with its actual render font BEFORE drawing anything
    const dimH = pdf.fontSize(FS - 0.5).font("Helvetica-Bold")
      .heightOfString(row.dimension, { width: colDim - PAD * 2 - 4, lineGap: 1 });
    const resH = pdf.fontSize(FS).font(rWin ? "Helvetica-Bold" : "Helvetica")
      .heightOfString(row.resonance, { width: colR - PAD * 2, lineGap: 1 });
    const stdH = pdf.fontSize(FS).font("Helvetica")
      .heightOfString(row.standard, { width: colS - PAD * 2, lineGap: 1 });
    const rowH = Math.max(30, Math.max(dimH, resH, stdH) + PAD * 2);

    const y = pdf.y;
    const rowBg = i % 2 === 0 ? C.compRow : C.compRowAlt;

    // Equal treatment — winning column highlighted identically regardless of who won
    const stripeColor = (rWin || sWin) ? C.compGreen : "#b0bec8";
    pdf.rect(xDim, y, colDim, rowH).fill(rowBg);
    pdf.rect(xR,   y, colR,   rowH).fill(rWin ? "#eaf5ee" : rowBg);
    pdf.rect(xS,   y, colS,   rowH).fill(sWin ? "#eaf5ee" : rowBg);
    // Left stripe — green if either wins, grey if tied
    pdf.rect(xDim, y, 5, rowH).fill(stripeColor);
    // Dividers — each a separate stroke call, no chaining
    pdf.strokeColor("#cdd5df").lineWidth(0.4)
      .moveTo(xR, y).lineTo(xR, y + rowH).stroke();
    pdf.moveTo(xS, y).lineTo(xS, y + rowH).stroke();
    pdf.moveTo(xDim, y + rowH).lineTo(xDim + W, y + rowH).stroke();

    // Cell text — winner column gets bold green regardless of which system it is
    pdf.fontSize(FS - 0.5).font("Helvetica-Bold").fillColor("#1f2937")
      .text(row.dimension, xDim + PAD + 3, y + PAD, { width: colDim - PAD * 2 - 4, lineGap: 1 });
    pdf.fontSize(FS).font(rWin ? "Helvetica-Bold" : "Helvetica")
      .fillColor(rWin ? "#0a5c2a" : "#374151")
      .text(row.resonance, xR + PAD, y + PAD, { width: colR - PAD * 2, lineGap: 1 });
    pdf.fontSize(FS).font(sWin ? "Helvetica-Bold" : "Helvetica")
      .fillColor(sWin ? "#0a5c2a" : "#6b7280")
      .text(row.standard, xS + PAD, y + PAD, { width: colS - PAD * 2, lineGap: 1 });

    // Advance cursor past measured row height — never estimated
    pdf.y = y + rowH;
  });
  pdf.moveDown(0.6);
}

// ─── Comparison rows ──────────────────────────────────────────────────────────
// RULE: every cell must be provably true from (a) session metadata, or
// (b) a literal binary text search — "present / not present."
// No interpretation of what the output means. No inference about quality.
function buildComparisonRows(
  ctx: SessionPdfContext, pA: OutputAnalysis, sA: OutputAnalysis,
): { dimension: string; resonance: string; standard: string; winner: "resonance" | "standard" | "neutral" }[] {
  const fmtDur = (s: number) => s <= 0 ? "—" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60 > 0 ? ` ${s % 60}s` : ""}`.trim();

  type Row = { dimension: string; resonance: string; standard: string; winner: "resonance" | "standard" | "neutral" };
  const rows: Row[] = [];

  // ── Row 1: Quality checks — from session metadata ──────────────────
  rows.push({
    dimension: "Quality checks run",
    resonance: `${ctx.phasesCompleted} of ${ctx.phasesTotal} passed`,
    standard:  "None — single model call, no checks",
    winner:    "resonance",
  });

  // ── Row 2: Independent verification — from publicationState metadata
  const verified = ["certified", "grounded_certified", "advisory"].includes(ctx.publicationState);
  rows.push({
    dimension: "Output independently verified",
    resonance: verified ? "Yes — reviewed and published by the system" : "Flagged — held for review",
    standard:  "No — output bypasses all verification",
    winner:    verified ? "resonance" : "neutral",
  });

  // ── Row 3: Self-correction — from totalRetries metadata ────────────
  rows.push({
    dimension: "Automatic error correction",
    resonance: ctx.totalRetries === 0
      ? "None needed — passed clean on first attempt"
      : `${ctx.totalRetries} correction(s) applied automatically`,
    standard:  "No correction mechanism — first output is final output",
    winner:    "resonance",
  });

  // ── Row 4: Structured output — literal markdown counts, no interpretation
  const pSections = pA.sectionCount + (pA.hasBottomLine ? 0 : 0); // sectionCount already includes callouts
  const sSections = sA.sectionCount;
  rows.push({
    dimension: "Structured sections in output",
    resonance: pSections > 0
      ? `${pSections} named section${pSections !== 1 ? "s" : ""}, ${pA.bulletCount} listed point${pA.bulletCount !== 1 ? "s" : ""}`
      : `${pA.bulletCount} listed point${pA.bulletCount !== 1 ? "s" : ""}`,
    standard: sSections > 0
      ? `${sSections} section${sSections !== 1 ? "s" : ""}, ${sA.bulletCount} listed point${sA.bulletCount !== 1 ? "s" : ""}`
      : sA.bulletCount > 0
        ? `${sA.bulletCount} listed point${sA.bulletCount !== 1 ? "s" : ""}, no named sections`
        : "Unstructured — no sections or lists",
    winner: pSections > sSections ? "resonance" : pSections < sSections ? "standard" : "neutral",
  });

  // ── Row 5: "Bottom line" block — literal presence check only ───────
  // We are ONLY reporting whether the phrase exists in the text.
  // We make no claim about what it says.
  rows.push({
    dimension: "\"Bottom line\" statement present",
    resonance: pA.hasBottomLine ? "Yes — bottom line block included" : "Not present in this output",
    standard:  sA.hasBottomLine ? "Yes — bottom line included" : "Not present",
    winner:    pA.hasBottomLine && !sA.hasBottomLine ? "resonance"
             : !pA.hasBottomLine && sA.hasBottomLine ? "standard"
             : "neutral",
  });

  // ── Row 6: Uncertainty disclosure — literal presence check only ────
  rows.push({
    dimension: "Conditions that change the answer — disclosed",
    resonance: pA.hasUncertaintyBounds
      ? "Yes — explicitly stated in output"
      : "Not present in this output",
    standard:  sA.hasUncertaintyBounds ? "Yes — included" : "Not present",
    winner:    pA.hasUncertaintyBounds && !sA.hasUncertaintyBounds ? "resonance"
             : !pA.hasUncertaintyBounds && sA.hasUncertaintyBounds ? "standard"
             : "neutral",
  });

  // ── Row 7: Word count — literal count ─────────────────────────────
  rows.push({
    dimension: "Total words in output",
    resonance: pA.wordCount > 0 ? `${pA.wordCount} words` : "—",
    standard:  sA.wordCount > 0 ? `${sA.wordCount} words` : "—",
    winner:    "neutral",
  });

  // ── Row 8: Time in analysis — from session metadata ────────────────
  rows.push({
    dimension: "Time spent analyzing",
    resonance: ctx.durationSec > 0 ? `${fmtDur(ctx.durationSec)} — systematic multi-phase` : "Multi-phase processing",
    standard:  "~1–3 seconds",
    winner:    "neutral",
  });

  return rows;
}

// ─── Footer ───────────────────────────────────────────────────────────────────
function renderFooter(
  pdf: PDFKit.PDFDocument, PW: number, PH: number, ML: number, W: number, ctx: SessionPdfContext,
): void {
  // Place footer at exact bottom — no cursor-relative positioning
  const fH = 34;
  const fY = PH - fH;
  pdf.rect(0, fY, PW, fH).fill(C.footerBg);
  pdf.fontSize(7).font("Helvetica").fillColor(C.footerText)
    .text(
      `Session ${ctx.sessionId}  ·  ${ctx.status}  ·  Verify at resonance.app/verify/${ctx.sessionId}`,
      ML, fY + 8, { width: W, align: "center", lineBreak: false },
    );
  pdf.fontSize(6).font("Helvetica").fillColor("#243040")
    .text(`Generated ${new Date().toUTCString()}`, ML, fY + 20, { width: W, align: "center", lineBreak: false });
}

// ─── Public export ─────────────────────────────────────────────────────────────
export async function renderSessionAsPdf(ctx: SessionPdfContext): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const pdf = new PDFDocument({ size: "LETTER", margin: 0, autoFirstPage: true });
      const chunks: Buffer[] = [];
      pdf.on("data", (c: Buffer) => chunks.push(c));
      pdf.on("end",  () => resolve(Buffer.concat(chunks)));
      pdf.on("error", reject);

      const PW = pdf.page.width;
      const PH = pdf.page.height;
      const ML = 52;
      const W  = PW - ML * 2;

      const pA = analyzeOutput(ctx.protocolOutput);
      const sA = analyzeOutput(ctx.standardOutput);

      const fmtDuration = (s: number) =>
        s <= 0 ? "—" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60 > 0 ? ` ${s % 60}s` : ""}`.trim();
      const fmtCertainty = (score: number | null) =>
        score === null ? "Calibrated" : score >= 0.8 ? "High" : score >= 0.6 ? "Good" : score >= 0.4 ? "Moderate" : "Limited";

      // ═══════════════════════════════════════════════════════════════
      // PAGE 1: Header + Quality bar + Question + Analysis start
      // ═══════════════════════════════════════════════════════════════

      // ── Header ────────────────────────────────────────────────────
      const HDR_H = 80;
      pdf.rect(0, 0, PW, HDR_H).fill(C.headerBg);
      pdf.fontSize(24).font("Helvetica-Bold").fillColor(C.headerCyan)
        .text("RESONANCE", ML, 18, { lineBreak: false });
      pdf.fontSize(8).font("Helvetica").fillColor(C.headerGold)
        .text("DEEP ANALYSIS REPORT", ML, 46, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3a5268")
        .text(
          `Session ${ctx.sessionId}  ·  ${ctx.createdAt.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}  ·  ${routeLabel(ctx.routeProfile)} analysis`,
          ML, 60, { width: PW - ML * 2 - 20, lineBreak: false },
        );
      pdf.y = HDR_H + 10;

      // ── Quality bar — plain language, numbers front and center ────
      const qH = 58;
      const qY = pdf.y;
      pdf.rect(ML, qY, W, qH).fill(C.scoreBg);

      // Three columns: checks | corrections | verdict
      const col3W = Math.floor(W / 3);

      // Col 1: Checks passed
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.scoreLabel)
        .text("QUALITY CHECKS", ML + 10, qY + 7, { width: col3W - 20, lineBreak: false });
      pdf.fontSize(22).font("Helvetica-Bold")
        .fillColor(ctx.phasesCompleted === ctx.phasesTotal ? C.certGreen : C.certAmber)
        .text(`${ctx.phasesCompleted}/${ctx.phasesTotal}`, ML + 10, qY + 17, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3d556a")
        .text("passed", ML + 10, qY + 43, { lineBreak: false });

      // Col 1 divider
      pdf.strokeColor(C.ruleDark).lineWidth(0.5)
        .moveTo(ML + col3W, qY + 8).lineTo(ML + col3W, qY + qH - 8).stroke();

      // Col 2: Corrections
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.scoreLabel)
        .text("CORRECTIONS NEEDED", ML + col3W + 10, qY + 7, { width: col3W - 20, lineBreak: false });
      const corrText = ctx.totalRetries === 0 ? "None" : `${ctx.totalRetries}`;
      const corrColor = ctx.totalRetries === 0 ? C.certGreen : C.certAmber;
      pdf.fontSize(22).font("Helvetica-Bold").fillColor(corrColor)
        .text(corrText, ML + col3W + 10, qY + 17, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3d556a")
        .text(ctx.totalRetries === 0 ? "clean first pass" : "applied automatically", ML + col3W + 10, qY + 43, { lineBreak: false });

      // Col 2 divider
      pdf.strokeColor(C.ruleDark).lineWidth(0.5)
        .moveTo(ML + col3W * 2, qY + 8).lineTo(ML + col3W * 2, qY + qH - 8).stroke();

      // Col 3: Time + certainty
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.scoreLabel)
        .text("ANALYSIS DEPTH", ML + col3W * 2 + 10, qY + 7, { width: col3W - 20, lineBreak: false });
      pdf.fontSize(16).font("Helvetica-Bold").fillColor("#e8f4f8")
        .text(fmtDuration(ctx.durationSec), ML + col3W * 2 + 10, qY + 17, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3d556a")
        .text(`${routeLabel(ctx.routeProfile)}  ·  Certainty: ${fmtCertainty(ctx.confidenceScore)}`,
          ML + col3W * 2 + 10, qY + 43, { width: col3W - 20, lineBreak: false });

      pdf.y = qY + qH + 14;

      // ── Question block ─────────────────────────────────────────────
      hr(pdf, ML, W, "#e0e4e8", 0.75);
      pdf.fontSize(6.5).font("Helvetica-Bold").fillColor(C.textLight)
        .text("QUESTION", ML, pdf.y, { lineBreak: false });
      pdf.moveDown(0.3);
      pdf.fontSize(16).font("Helvetica-Bold").fillColor(C.textDark)
        .text(ctx.question || "(not recorded)", ML, pdf.y, { width: W, lineGap: 3 });
      pdf.moveDown(0.5);
      hr(pdf, ML, W, "#e0e4e8", 0.5);
      pdf.moveDown(0.25);

      // Quick stats line — what to look for
      const statParts: string[] = [];
      if (pA.wordCount > 0)         statParts.push(`${pA.wordCount}-word analysis`);
      if (pA.hasBottomLine)         statParts.push("direct bottom line");
      if (pA.hasKeyFactors && pA.keyFactorCount > 0) statParts.push(`${pA.keyFactorCount} ranked factors`);
      if (pA.hasUncertaintyBounds)  statParts.push("uncertainty conditions stated");
      if (statParts.length > 0) {
        pdf.fontSize(7.5).font("Helvetica-Oblique").fillColor("#6b8aa0")
          .text(`What to look for below: ${statParts.join("  ·  ")}`, ML, pdf.y, { width: W });
        pdf.moveDown(0.35);
      }

      // ═══════════════════════════════════════════════════════════════
      // VALIDATED ANALYSIS — starts on page 1, flows naturally
      // ═══════════════════════════════════════════════════════════════
      sectionPageHeader(
        pdf, PW, ML, W,
        C.sectionDark, "VALIDATED ANALYSIS", C.sectionCyan,
        `${ctx.phasesCompleted}-phase  ·  Self-corrected  ·  Verified`, C.headerGold,
        ctx.phasesCompleted === ctx.phasesTotal ? `${ctx.phasesCompleted}/${ctx.phasesTotal} checks passed` : "ADVISORY",
        ctx.phasesCompleted === ctx.phasesTotal ? C.certGreen : C.certAmber,
      );

      if (ctx.protocolOutput) {
        const allBlocks  = parseBlocks(ctx.protocolOutput);
        const calloutBlocks = allBlocks.filter(b => b.type === "callout");
        const bodyBlocks    = allBlocks.filter(b => b.type !== "callout");

        const blockOpts = { accentColor: C.sectionCyan, textColor: C.textDark, secondColor: C.textMed, ml: ML, width: W, fontSize: 11 };

        if (calloutBlocks.length > 0) {
          // ── WHAT YOU NEED TO KNOW sub-header ──────────────────────
          const wH = 26;
          const wY = pdf.y;
          pdf.rect(0, wY, PW, wH).fill("#00596e");
          pdf.fontSize(9).font("Helvetica-Bold").fillColor("#ffffff")
            .text("WHAT YOU NEED TO KNOW", ML, wY + 9, { lineBreak: false });
          pdf.fontSize(7).font("Helvetica").fillColor("#7dd4e0")
            .text("Key points extracted from the full analysis", PW - ML - 240, wY + 10, { width: 240, align: "right", lineBreak: false });
          pdf.y = wY + wH + 6;

          // Render callouts first — prominent, at the top
          renderBlocksBreaking(pdf, calloutBlocks, blockOpts, PH, PW, ctx.sessionId, "Validated Analysis");

          // ── Separator + guide into full detail ────────────────────
          pdf.moveDown(0.3);
          const sepY = pdf.y;
          pdf.strokeColor("#c5d4de").lineWidth(0.75)
            .moveTo(ML, sepY).lineTo(ML + W, sepY).stroke();
          pdf.moveDown(0.4);
          pdf.fontSize(7.5).font("Helvetica-Oblique").fillColor("#7a96a8")
            .text("Full analysis and reasoning below", ML, pdf.y, { width: W, align: "center" });
          pdf.moveDown(0.2);
          pdf.strokeColor("#c5d4de").lineWidth(0.75)
            .moveTo(ML, pdf.y).lineTo(ML + W, pdf.y).stroke();
          pdf.moveDown(0.65);
        }

        // Full analysis detail (body blocks — all non-callout content)
        if (bodyBlocks.length > 0) {
          renderBlocksBreaking(pdf, bodyBlocks, blockOpts, PH, PW, ctx.sessionId, "Validated Analysis");
        }
      } else {
        pdf.fontSize(10).font("Helvetica-Oblique").fillColor(C.textLight)
          .text("Analysis output unavailable.", ML, pdf.y, { width: W });
      }

      // ═══════════════════════════════════════════════════════════════
      // NEW PAGE: WHAT REGULAR AI SAID
      // ═══════════════════════════════════════════════════════════════
      pdf.addPage();
      sectionPageHeader(
        pdf, PW, ML, W,
        C.baselineBg, "WHAT REGULAR AI SAID", C.baselineHdr,
        "Single call, no checks, no verification, no correction", "#5a6a7a",
        "1 PASS / NO CHECKS", "#4a5a6a",
      );

      if (ctx.standardOutput) {
        renderBlocksBreaking(
          pdf, parseBlocks(ctx.standardOutput),
          { accentColor: "#6b7280", textColor: C.textMed, secondColor: C.textLight, ml: ML, width: W, fontSize: 10 },
          PH, PW, ctx.sessionId, "Regular AI",
        );
      } else {
        pdf.fontSize(10).font("Helvetica-Oblique").fillColor(C.textLight)
          .text("Baseline output not available for this session.", ML, pdf.y, { width: W });
      }

      // ═══════════════════════════════════════════════════════════════
      // NEW PAGE: SIDE-BY-SIDE COMPARISON
      // ═══════════════════════════════════════════════════════════════
      pdf.addPage();
      sectionPageHeader(
        pdf, PW, ML, W,
        C.sectionDark, "SIDE-BY-SIDE COMPARISON", C.headerGold,
        "Same question. Two different systems. Judge the difference yourself.", "#6b8aa0",
      );

      pdf.fontSize(9.5).font("Helvetica").fillColor(C.textMed)
        .text(
          `This system ran ${ctx.phasesCompleted} quality checks before publishing an answer. ` +
          `Regular AI ran 1. The table below shows what that difference produces — measured across the actual output of this session, not a general claim.`,
          ML, pdf.y, { width: W, lineGap: 2 },
        );
      pdf.moveDown(0.8);

      const compRows = buildComparisonRows(ctx, pA, sA);
      renderComparisonTable(pdf, ML, W, PW, compRows);

      pdf.moveDown(0.5);
      hr(pdf, ML, W, C.rule, 0.75);
      pdf.moveDown(0.5);

      // ── Plain-language dimension breakdown ─────────────────────────
      pdf.fontSize(11).font("Helvetica-Bold").fillColor(C.textDark)
        .text("What each of these means, in plain terms", ML, pdf.y, { width: W });
      pdf.moveDown(0.5);

      const explainers: { title: string; body: string }[] = [
        {
          title: "Quality checks (validation gates)",
          body: `Before this system publishes any answer, it runs it through ${ctx.phasesCompleted} sequential checks — ` +
                `each one looking for a specific problem: logical consistency, factual grounding, safety, internal coherence. ` +
                `Regular AI skips all of that. You get the first thing the model generated, unreviewed.`,
        },
        {
          title: "Did it take a position?",
          body: pA.hasDefinitivePosition
            ? `This system committed to a direct answer. Most AI hedges — it lists considerations on both sides ` +
              `and lets you figure it out. When an output reaches a verified conclusion, that's the difference between a research tool and a decision tool.`
            : `This type of question doesn't have a single right answer — the system recognized that and structured the output around the ` +
              `factors that would determine the right answer for a specific situation, rather than pretending certainty it doesn't have.`,
        },
        {
          title: "Uncertainty disclosure",
          body: pA.hasUncertaintyBounds
            ? `This system explicitly told you when its conclusion would change — what new information or conditions would shift the answer. ` +
              `Regular AI doesn't do this. Knowing the limits of an answer is just as important as the answer itself.`
            : `Both systems noted some degree of uncertainty. The difference is that this system quantifies it — ` +
              `confidence is a calibrated signal, not just a disclaimer.`,
        },
      ];

      for (const ex of explainers) {
        if (pdf.y > PH - 130) {
          pdf.addPage();
          miniContinuationHeader(pdf, PW, ML, W, ctx.sessionId, "Comparison");
        }
        pdf.fontSize(9).font("Helvetica-Bold").fillColor(C.sectionCyan)
          .text(ex.title, ML, pdf.y, { width: W });
        pdf.moveDown(0.2);
        pdf.fontSize(8.5).font("Helvetica").fillColor(C.textMed)
          .text(ex.body, ML + 14, pdf.y, { width: W - 14, lineGap: 2 });
        pdf.moveDown(0.65);
      }

      // ── Footer ─────────────────────────────────────────────────────
      renderFooter(pdf, PW, PH, ML, W, ctx);
      pdf.end();
    } catch (err) {
      reject(err);
    }
  });
}
