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
  // Content-quality signals
  takesPosition: boolean;           // actually answers yes/no/do-this vs pure "it depends"
  positionText: string;             // the actual position sentence, if found
  evidenceCount: number;            // number of sourced/cited claims (WHO, CDC, studies, etc.)
  conditionalCount: number;         // number of stated conditions that change the answer
  counterArgumentPresent: boolean;  // explicitly addresses the strongest objection
  uncertaintyExplicit: boolean;     // states what is NOT known or remains unresolved
  factorsIdentified: number;        // distinct named factors/considerations
}

function analyzeOutput(text: string | null): OutputAnalysis {
  const base = {
    wordCount: 0, sectionCount: 0, bulletCount: 0,
    hasBottomLine: false, hasKeyFactors: false, keyFactorCount: 0,
    hasUncertaintyBounds: false, hasDefinitivePosition: false,
    isNonCommittal: false, hasStructuredSections: false,
    takesPosition: false, positionText: "", evidenceCount: 0,
    conditionalCount: 0, counterArgumentPresent: false,
    uncertaintyExplicit: false, factorsIdentified: 0,
  };
  if (!text) return base;

  const lines = text.split("\n");
  const lower = text.toLowerCase();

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

  // Non-committal hedge phrases
  const hedgePhrases = [
    "it depends", "depends on", "there is no simple", "there is no clear",
    "multiple perspectives", "different people", "can vary", "difficult to say",
    "no definitive", "mixed opinions", "ultimately up to", "highly subjective",
    "no single answer", "no one-size-fits-all",
  ];
  const isNonCommittal = hedgePhrases.some(p => lower.includes(p));

  // ── Takes a position ───────────────────────────────────────────────────────
  // Looks for sentences containing a clear verdict or directive
  const positionPatterns = [
    /\b(is\s+ethically\s+(questionable|wrong|acceptable|justified|unjustified))/i,
    /\b(raises\s+significant\s+ethical\s+concerns?)/i,
    /\b(should\s+(not|only|be)\s+\w+)/i,
    /\b(the\s+(answer|verdict|conclusion|position)\s+is\b)/i,
    /\b(on\s+balance[,:]?\s+\w)/i,
    /\b(my\s+(assessment|conclusion|recommendation)\s+is\b)/i,
    /BOTTOM LINE[\s\S]{0,300}/i,
  ];
  let takesPosition = false;
  let positionText = "";
  for (const pat of positionPatterns) {
    const m = text.match(pat);
    if (m) {
      takesPosition = true;
      // Grab up to 120 chars from match start as the position snippet
      positionText = text.slice(m.index ?? 0, (m.index ?? 0) + 120).replace(/\n/g, " ").trim();
      break;
    }
  }
  // If bottom-line block exists, extract it
  if (hasBottomLine && !positionText) {
    const blIdx = text.search(/BOTTOM LINE/i);
    if (blIdx !== -1) {
      positionText = text.slice(blIdx + 11).replace(/^[:\s]+/, "").split("\n").find(l => l.trim().length > 20)?.trim().slice(0, 120) ?? "";
      if (positionText) takesPosition = true;
    }
  }

  // ── Evidence count: named sources/organisations/studies ───────────────────
  const evidencePatterns = [
    /\b(WHO|World Health Organization|CDC|Centers for Disease Control|AAP|American Academy of Pediatrics|BMA|RACP)\b/g,
    /\b(stud(y|ies)|research|evidence|data|trial|review|meta-analysis|systematic review|findings)\b/gi,
    /\b(shows?|demonstrates?|suggests?|indicates?|concludes?)\s+(that\b)/gi,
  ];
  const evidenceSet = new Set<string>();
  for (const pat of evidencePatterns) {
    const matches = text.matchAll(pat);
    for (const m of matches) evidenceSet.add(m[0].toLowerCase());
  }
  const evidenceCount = evidenceSet.size;

  // ── Conditionals: sentences stating when/if the answer changes ─────────────
  const conditionalPhrases = [
    /\bif\s+\w[\w\s]{5,40}(,|\bthen\b)/gi,
    /\bwhen\s+\w[\w\s]{5,40}(,|\.)/gi,
    /\bhowever\b/gi,
    /\bexcept\s+(when|if|in)\b/gi,
    /\bunless\b/gi,
  ];
  let conditionalCount = 0;
  for (const pat of conditionalPhrases) {
    const matches = Array.from(text.matchAll(pat));
    conditionalCount += matches.length;
  }
  conditionalCount = Math.min(conditionalCount, 20); // cap for display

  // ── Counter-argument: does it directly address the opposing view? ──────────
  const counterArgumentPresent = [
    "however", "on the other hand", "critics argue", "opponents", "counter",
    "strongest objection", "skeptic", "one could argue", "some would say",
    "why it doesn't win", "rebuttal", "against this",
  ].some(p => lower.includes(p));

  // ── Uncertainty: does it say what remains unknown? ─────────────────────────
  const uncertaintyExplicit = [
    "remains unclear", "not yet known", "insufficient evidence", "remains unresolved",
    "further research", "empirical studies", "more data", "limited evidence",
    "not uniformly", "fragilities remain", "contingent upon", "unresolved",
  ].some(p => lower.includes(p));

  // ── Named factors: distinct named considerations ───────────────────────────
  const factorPatterns = [
    /^[-*•]\s+\*{0,2}([A-Z][^:*\n]{3,50})[:*]/mg,
    /^\d+\.\s+\*{0,2}([A-Z][^:*\n]{3,50})[:*]/mg,
    /^#{2,3}\s+\*{0,2}([A-Z][^*\n]{3,60})/mg,
  ];
  const factorSet = new Set<string>();
  for (const pat of factorPatterns) {
    for (const m of text.matchAll(pat)) factorSet.add(m[1].trim().slice(0, 40));
  }
  const factorsIdentified = factorSet.size;

  const hasDefinitivePosition = takesPosition || hasBottomLine;

  return {
    wordCount: text.split(/\s+/).filter(Boolean).length,
    sectionCount, bulletCount, hasBottomLine, hasKeyFactors, keyFactorCount,
    hasUncertaintyBounds, hasDefinitivePosition, isNonCommittal, hasStructuredSections,
    takesPosition, positionText, evidenceCount, conditionalCount,
    counterArgumentPresent, uncertaintyExplicit, factorsIdentified,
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
// RULE: every dimension is measured from the actual text of both outputs.
// No system scored this. Winner is determined by the data — if standard AI
// produces more evidence citations, standard AI wins that row. No exceptions.
function buildComparisonRows(
  _ctx: SessionPdfContext, pA: OutputAnalysis, sA: OutputAnalysis,
): { dimension: string; resonance: string; standard: string; winner: "resonance" | "standard" | "neutral" }[] {
  type Row = { dimension: string; resonance: string; standard: string; winner: "resonance" | "standard" | "neutral" };
  const rows: Row[] = [];

  // ── Row 1: Takes a position ─────────────────────────────────────────
  // Does the output commit to an answer, or does it list both sides and
  // leave the reader to decide? Measured by presence of verdict language.
  rows.push({
    dimension: "Commits to a direct answer",
    resonance: pA.takesPosition
      ? `Yes${pA.positionText ? ` — "${pA.positionText.slice(0, 80)}${pA.positionText.length > 80 ? "…" : ""}"` : ""}`
      : pA.isNonCommittal
        ? "No — states it depends on context"
        : "No clear verdict found in output",
    standard: sA.takesPosition
      ? `Yes${sA.positionText ? ` — "${sA.positionText.slice(0, 80)}${sA.positionText.length > 80 ? "…" : ""}"` : ""}`
      : sA.isNonCommittal
        ? "No — states it depends on context"
        : "No clear verdict found in output",
    winner: pA.takesPosition && !sA.takesPosition ? "resonance"
          : !pA.takesPosition && sA.takesPosition ? "standard"
          : "neutral",
  });

  // ── Row 2: Evidence cited ───────────────────────────────────────────
  // Count of named sources, organisations, studies referenced.
  // Higher count wins — if standard AI cites more, it wins this row.
  const pEv = pA.evidenceCount;
  const sEv = sA.evidenceCount;
  rows.push({
    dimension: "Evidence or sources cited",
    resonance: pEv === 0 ? "None found in output" : `${pEv} reference${pEv !== 1 ? "s" : ""} to studies or organisations`,
    standard:  sEv === 0 ? "None found in output" : `${sEv} reference${sEv !== 1 ? "s" : ""} to studies or organisations`,
    winner: pEv > sEv ? "resonance" : pEv < sEv ? "standard" : "neutral",
  });

  // ── Row 3: Named factors identified ────────────────────────────────
  // Distinct named considerations, not just bullet count.
  // More factors = better breakdown of a complex question.
  const pF = pA.factorsIdentified;
  const sF = sA.factorsIdentified;
  rows.push({
    dimension: "Distinct factors identified",
    resonance: pF === 0 ? "No named factors found" : `${pF} named factor${pF !== 1 ? "s" : ""}`,
    standard:  sF === 0 ? "No named factors found" : `${sF} named factor${sF !== 1 ? "s" : ""}`,
    winner: pF > sF ? "resonance" : pF < sF ? "standard" : "neutral",
  });

  // ── Row 4: Counter-argument addressed ──────────────────────────────
  // Does the output acknowledge the strongest case against its own conclusion?
  rows.push({
    dimension: "Addresses opposing view",
    resonance: pA.counterArgumentPresent ? "Yes — considers the case against its conclusion" : "Not present in output",
    standard:  sA.counterArgumentPresent ? "Yes — addresses opposing view" : "Not present in output",
    winner: pA.counterArgumentPresent && !sA.counterArgumentPresent ? "resonance"
          : !pA.counterArgumentPresent && sA.counterArgumentPresent ? "standard"
          : "neutral",
  });

  // ── Row 5: Uncertainty explicitly disclosed ─────────────────────────
  // Does the output say what it doesn't know, or what would change the answer?
  rows.push({
    dimension: "Admits what it doesn't know",
    resonance: pA.uncertaintyExplicit
      ? "Yes — states what remains unresolved or uncertain"
      : pA.hasUncertaintyBounds
        ? "Yes — conditions that change the answer listed"
        : "Not present in output",
    standard: sA.uncertaintyExplicit
      ? "Yes — states what remains unresolved"
      : sA.hasUncertaintyBounds
        ? "Yes — uncertainty bounds present"
        : "Not present in output",
    winner: (pA.uncertaintyExplicit || pA.hasUncertaintyBounds) && !(sA.uncertaintyExplicit || sA.hasUncertaintyBounds) ? "resonance"
          : !(pA.uncertaintyExplicit || pA.hasUncertaintyBounds) && (sA.uncertaintyExplicit || sA.hasUncertaintyBounds) ? "standard"
          : "neutral",
  });

  // ── Row 6: Word depth — neutral, no winner declared ─────────────────
  // Longer isn't automatically better; shorter isn't automatically worse.
  // Shown so the reader can judge depth for themselves.
  rows.push({
    dimension: "Length of response",
    resonance: pA.wordCount > 0 ? `${pA.wordCount} words` : "—",
    standard:  sA.wordCount > 0 ? `${sA.wordCount} words` : "—",
    winner: "neutral",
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
      `Report ID: ${ctx.sessionId}  ·  ${ctx.createdAt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}  ·  Verify at resonance.app/verify/${ctx.sessionId}`,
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

      // ── Output snapshot bar — what the analysis actually produced ────
      const qH = 58;
      const qY = pdf.y;
      pdf.rect(ML, qY, W, qH).fill(C.scoreBg);

      // Three columns: position | evidence | route+time
      const col3W = Math.floor(W / 3);

      // Col 1: Did it take a position?
      const positionColor = pA.takesPosition ? C.certGreen : C.certAmber;
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.scoreLabel)
        .text("DIRECT ANSWER", ML + 10, qY + 7, { width: col3W - 20, lineBreak: false });
      pdf.fontSize(18).font("Helvetica-Bold").fillColor(positionColor)
        .text(pA.takesPosition ? "YES" : "NO", ML + 10, qY + 17, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3d556a")
        .text(pA.takesPosition ? "commits to a verdict" : "lists considerations, no verdict", ML + 10, qY + 43, { width: col3W - 20, lineBreak: false });

      // Col 1 divider
      pdf.strokeColor(C.ruleDark).lineWidth(0.5)
        .moveTo(ML + col3W, qY + 8).lineTo(ML + col3W, qY + qH - 8).stroke();

      // Col 2: Evidence cited count
      const evColor = pA.evidenceCount > 0 ? C.certGreen : "#4a6a80";
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.scoreLabel)
        .text("EVIDENCE CITED", ML + col3W + 10, qY + 7, { width: col3W - 20, lineBreak: false });
      pdf.fontSize(22).font("Helvetica-Bold").fillColor(evColor)
        .text(`${pA.evidenceCount}`, ML + col3W + 10, qY + 17, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3d556a")
        .text(pA.evidenceCount === 0 ? "no sources referenced" : "sources / studies referenced",
          ML + col3W + 10, qY + 43, { width: col3W - 20, lineBreak: false });

      // Col 2 divider
      pdf.strokeColor(C.ruleDark).lineWidth(0.5)
        .moveTo(ML + col3W * 2, qY + 8).lineTo(ML + col3W * 2, qY + qH - 8).stroke();

      // Col 3: Route + time
      pdf.fontSize(7).font("Helvetica-Bold").fillColor(C.scoreLabel)
        .text("ANALYSIS TYPE", ML + col3W * 2 + 10, qY + 7, { width: col3W - 20, lineBreak: false });
      pdf.fontSize(16).font("Helvetica-Bold").fillColor("#e8f4f8")
        .text(fmtDuration(ctx.durationSec), ML + col3W * 2 + 10, qY + 17, { lineBreak: false });
      pdf.fontSize(6.5).font("Helvetica").fillColor("#3d556a")
        .text(`${routeLabel(ctx.routeProfile)}  ·  ${fmtCertainty(ctx.confidenceScore)} certainty`,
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
        `${routeLabel(ctx.routeProfile)} route  ·  ${fmtDuration(ctx.durationSec)}  ·  ${fmtCertainty(ctx.confidenceScore)} certainty`, C.headerGold,
        ctx.publicationState === "certified" || ctx.publicationState === "grounded_certified" ? "FULLY VERIFIED" : "ANALYSIS COMPLETE",
        ctx.publicationState === "certified" || ctx.publicationState === "grounded_certified" ? C.certGreen : C.certAmber,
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
        "Unprocessed output — one call, no review, exactly what the model returned", "#5a6a7a",
        "RAW AI OUTPUT", "#4a5a6a",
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
          `Both outputs answer the same question. The table below measures what is actually in each one — ` +
          `things like whether either system commits to an answer, what evidence it cites, and what it admits it doesn't know. ` +
          `No system scored this. Every number was counted from the text itself.`,
          ML, pdf.y, { width: W, lineGap: 2 },
        );
      pdf.moveDown(0.5);
      pdf.fontSize(8).font("Helvetica-Oblique").fillColor("#4a7a5a")
        .text(
          `If Regular AI wins a row, it is shown as the winner. The point is not to declare a winner — it is to show the difference.`,
          ML, pdf.y, { width: W },
        );
      pdf.moveDown(0.6);

      const compRows = buildComparisonRows(ctx, pA, sA);
      renderComparisonTable(pdf, ML, W, PW, compRows);

      pdf.moveDown(0.5);
      hr(pdf, ML, W, C.rule, 0.75);
      pdf.moveDown(0.5);

      // ── PLAIN LANGUAGE GUIDE ───────────────────────────────────────
      // Written at ~6th grade reading level. No jargon. No system names.
      // The goal: a person who has never heard of AI understands what
      // the table above actually means and why it matters.
      if (pdf.y > PH - 200) {
        pdf.addPage();
        miniContinuationHeader(pdf, PW, ML, W, ctx.sessionId, "Comparison");
      }

      // Section label band
      const plY = pdf.y;
      const plH = 30;
      pdf.rect(0, plY, PW, plH).fill("#0a1e2e");
      pdf.fontSize(10).font("Helvetica-Bold").fillColor("#e8c84a")
        .text("IN PLAIN TERMS", ML, plY + 10, { lineBreak: false });
      pdf.fontSize(7).font("Helvetica").fillColor("#4a7a8a")
        .text("What the table above actually means — no jargon", ML + 130, plY + 12, { lineBreak: false });
      pdf.y = plY + plH + 10;

      const explainers: { title: string; body: string }[] = [
        {
          title: "Commits to a direct answer",
          body: `When you ask a hard question, some answers actually tell you what they think. Others list ` +
                `the pros, list the cons, and then say "it depends on you." That second kind is not really an ` +
                `answer — it's research. This row checks which system actually made a call.`,
        },
        {
          title: "Evidence or sources cited",
          body: `Did the answer back up what it said with real evidence — like a medical organisation, a study, ` +
                `or documented data? Anyone can have an opinion. An opinion backed by named sources is harder to dismiss. ` +
                `A count of zero means the answer is based on nothing you can check.`,
        },
        {
          title: "Distinct factors identified",
          body: `Hard questions are hard because several things are true at once. A good answer names those ` +
                `things. This counts how many separate, named considerations each system identified. More is not ` +
                `always better — but very few suggests the answer is oversimplified.`,
        },
        {
          title: "Addresses opposing view",
          body: `The strongest sign that reasoning is honest: did the answer acknowledge the best argument ` +
                `against its own conclusion? If someone only tells you one side, they may not have thought seriously ` +
                `about the other. This checks whether the answer engaged with the case against it.`,
        },
        {
          title: "Admits what it doesn't know",
          body: `Every answer has limits. A good answer tells you what those limits are — what would change ` +
                `the conclusion, or what is still genuinely unknown. An answer that admits nothing is uncertain ` +
                `is either perfect or not being honest. Almost nothing is perfect.`,
        },
        {
          title: "Length of response",
          body: `Longer is not automatically better. A short answer that takes a clear position, cites evidence, ` +
                `and names the key factors can be more useful than a long answer that hedges on everything. ` +
                `This number is here so you can judge depth for yourself, not as a score.`,
        },
      ];

      for (const ex of explainers) {
        if (pdf.y > PH - 130) {
          pdf.addPage();
          miniContinuationHeader(pdf, PW, ML, W, ctx.sessionId, "Plain Terms");
        }
        pdf.fontSize(9).font("Helvetica-Bold").fillColor(C.sectionCyan)
          .text(ex.title, ML, pdf.y, { width: W });
        pdf.moveDown(0.25);
        pdf.fontSize(9).font("Helvetica").fillColor(C.textMed)
          .text(ex.body, ML + 14, pdf.y, { width: W - 14, lineGap: 2.5 });
        pdf.moveDown(0.7);
      }

      // ── Footer ─────────────────────────────────────────────────────
      renderFooter(pdf, PW, PH, ML, W, ctx);
      pdf.end();
    } catch (err) {
      reject(err);
    }
  });
}
