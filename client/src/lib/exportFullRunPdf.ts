import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { FullRunReport, FullRunReportScorecardFactor, ObjectiveScoreResult, VerdictClass } from "./buildFullRunReport";
import { adaptLegacyRunToSections, type NormalizedSection, type CanonicalSectionKey } from "./normalize-sections";
import { getDeliveryTierBanner } from "@shared/delivery-tier";

// ── Dark theme palette (matches exportScorecardPdf.ts) ───────────────────────
const C = {
  BG:         [10, 12, 18]   as [number,number,number],
  PANEL:      [18, 22, 32]   as [number,number,number],
  PANEL_ALT:  [22, 27, 40]   as [number,number,number],
  BORDER:     [35, 40, 55]   as [number,number,number],
  WHITE:      [230, 235, 240] as [number,number,number],
  TEXT_MUTED: [120, 130, 150] as [number,number,number],
  TEXT_DIM:   [70, 80, 100]  as [number,number,number],
  CYAN:       [0, 200, 220]  as [number,number,number],
  CYAN_DIM:   [0, 140, 160]  as [number,number,number],
  RED:        [220, 60, 60]  as [number,number,number],
  GREEN:      [74, 200, 130] as [number,number,number],
  YELLOW:     [210, 165, 30] as [number,number,number],
};

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;
const LINE_H = 5.5;

function rgb(c: [number,number,number]) { return { r: c[0], g: c[1], b: c[2] }; }

function setFill(doc: jsPDF, c: [number,number,number]) {
  doc.setFillColor(c[0], c[1], c[2]);
}
function setDraw(doc: jsPDF, c: [number,number,number]) {
  doc.setDrawColor(c[0], c[1], c[2]);
}
function setTextColor(doc: jsPDF, c: [number,number,number]) {
  doc.setTextColor(c[0], c[1], c[2]);
}

function pageBackground(doc: jsPDF) {
  setFill(doc, C.BG);
  doc.rect(0, 0, PAGE_W, PAGE_H, "F");
}

function rule(doc: jsPDF, y: number, color: [number,number,number] = C.BORDER) {
  setDraw(doc, color);
  doc.setLineWidth(0.2);
  doc.line(MARGIN, y, PAGE_W - MARGIN, y);
}

function sectionLabel(doc: jsPDF, text: string, y: number): number {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  setTextColor(doc, C.CYAN);
  doc.text(text.toUpperCase(), MARGIN, y);
  return y + 4.5;
}

function bodyText(doc: jsPDF, text: string, y: number, maxWidth = CONTENT_W, lineH = LINE_H): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setTextColor(doc, C.WHITE);
  const lines = doc.splitTextToSize(text, maxWidth);
  doc.text(lines, MARGIN, y);
  return y + lines.length * lineH;
}

function mutedText(doc: jsPDF, text: string, y: number, maxWidth = CONTENT_W): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  setTextColor(doc, C.TEXT_MUTED);
  const lines = doc.splitTextToSize(text, maxWidth);
  doc.text(lines, MARGIN, y);
  return y + lines.length * LINE_H;
}

// Renders full text content across pages without clipping.
// Bold/italic/font settings are applied by caller before calling this function.
function renderFullText(
  doc: jsPDF,
  text: string,
  startY: number,
  options: { indent?: number; maxWidth?: number; lineH?: number; textColor?: [number,number,number] } = {},
): number {
  const { indent = 0, maxWidth = CONTENT_W - 4, lineH = LINE_H, textColor = C.WHITE } = options;
  setTextColor(doc, textColor);
  const lines: string[] = doc.splitTextToSize(text, maxWidth);
  let y = startY;
  const LINES_PER_PAGE = Math.floor((PAGE_H - 30) / lineH);
  for (let i = 0; i < lines.length; i += LINES_PER_PAGE) {
    if (i > 0) {
      doc.addPage();
      pageBackground(doc);
      addFooter(doc);
      y = MARGIN + 4;
    }
    const chunk = lines.slice(i, i + LINES_PER_PAGE);
    doc.text(chunk, MARGIN + indent, y);
    y += chunk.length * lineH;
  }
  return y;
}

function panel(doc: jsPDF, y: number, h: number, color: [number,number,number] = C.PANEL): void {
  setFill(doc, color);
  setDraw(doc, C.BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN, y - 1, CONTENT_W, h + 3, 1.5, 1.5, "FD");
}

function checkPageBreak(doc: jsPDF, y: number, needed = 20): number {
  if (y + needed > PAGE_H - 18) {
    doc.addPage();
    pageBackground(doc);
    addFooter(doc);
    return 16;
  }
  return y;
}

function addFooter(doc: jsPDF) {
  const pageCount = doc.getNumberOfPages();
  const currentPage = doc.getCurrentPageInfo().pageNumber;
  setTextColor(doc, C.TEXT_DIM);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text(`Resonance — Full Run Report  |  Page ${currentPage} of ${pageCount}`, MARGIN, PAGE_H - 6);
  doc.text("CONFIDENTIAL — FOR INTENDED RECIPIENT ONLY", PAGE_W - MARGIN, PAGE_H - 6, { align: "right" });
}

// Update footer text on all pages with correct total page count.
// Does NOT repaint page backgrounds (backgrounds are drawn before content via
// pageBackground() or willDrawPage hooks — repainting here would wipe content).
function updateAllFooters(doc: jsPDF) {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    addFooter(doc);
  }
}

function formatDate(isoStr: string): string {
  try { return new Date(isoStr).toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
  catch { return isoStr; }
}

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

function scoreColor(score: number | null): [number,number,number] {
  if (score === null) return C.TEXT_MUTED;
  if (score >= 85) return C.GREEN;
  if (score >= 70) return C.CYAN;
  if (score >= 50) return C.YELLOW;
  return C.RED;
}

const VERDICT_LABELS: Record<VerdictClass, string> = {
  PROTOCOL_WIN: "PROTOCOL WINS",
  BASELINE_WIN: "BASELINE WINS",
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: "TIE \u00b7 PROTOCOL PROCESS WIN",
  TRUE_TIE: "TRUE TIE",
  INCONCLUSIVE: "INCONCLUSIVE",
};

function objectiveVerdictColor(verdict: VerdictClass): [number,number,number] {
  if (verdict === "PROTOCOL_WIN") return C.CYAN;
  if (verdict === "BASELINE_WIN") return C.RED;
  if (verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS") return [140, 90, 240];
  if (verdict === "TRUE_TIE") return [200, 200, 200];
  return C.YELLOW;
}

function marginColor(margin: number): [number,number,number] {
  if (margin > 0) return C.CYAN;
  if (margin < 0) return C.RED;
  return [160, 160, 160];
}

function renderHeadToHeadSection(doc: jsPDF, scores: ObjectiveScoreResult, startY: number): number {
  let y = startY;

  doc.addPage();
  pageBackground(doc);
  addFooter(doc);
  y = MARGIN + 2;

  y = sectionLabel(doc, "Head-to-Head Comparison — Objective Scorecard", y);
  y += 2;

  // Verdict banner
  const verdictColor = objectiveVerdictColor(scores.verdict);
  const verdictLabel = VERDICT_LABELS[scores.verdict] ?? "INCONCLUSIVE";
  setFill(doc, C.PANEL_ALT);
  setDraw(doc, verdictColor);
  doc.setLineWidth(0.5);
  doc.roundedRect(MARGIN, y, CONTENT_W, 12, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  setTextColor(doc, verdictColor);
  doc.text(verdictLabel, MARGIN + 5, y + 8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  setTextColor(doc, C.TEXT_MUTED);
  doc.text(`Composite margin: ${scores.compositeMargin > 0 ? "+" : ""}${scores.compositeMargin}`, PAGE_W - MARGIN - 4, y + 8, { align: "right" });
  y += 16;

  // Composite score gauges — 4 columns: Std AI Outcome | Std AI Process | Protocol Outcome | Protocol Process
  y = checkPageBreak(doc, y, 30);
  setFill(doc, C.PANEL);
  setDraw(doc, C.BORDER);
  doc.setLineWidth(0.2);
  doc.roundedRect(MARGIN, y, CONTENT_W, 28, 1.5, 1.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  setTextColor(doc, C.TEXT_DIM);
  doc.text("COMPOSITE SCORES", MARGIN + 4, y + 5);

  const colW = CONTENT_W / 4;
  const scoreItems = [
    { label: "Standard AI", sub: "Outcome", score: scores.baseline.outcome.composite, color: C.RED },
    { label: "Standard AI", sub: "Process", score: scores.baseline.process.composite, color: C.RED },
    { label: "Protocol", sub: "Outcome", score: scores.protocol.outcome.composite, color: C.CYAN },
    { label: "Protocol", sub: "Process", score: scores.protocol.process.composite, color: C.CYAN },
  ];
  scoreItems.forEach((item, i) => {
    const cx = MARGIN + colW * i + colW / 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    setTextColor(doc, item.color);
    doc.text(String(item.score), cx, y + 18, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    setTextColor(doc, C.TEXT_DIM);
    doc.text(item.label.toUpperCase(), cx, y + 23, { align: "center" });
    doc.text(item.sub.toUpperCase(), cx, y + 27, { align: "center" });
  });
  y += 32;

  // Margin deltas row
  y = checkPageBreak(doc, y, 22);
  setFill(doc, C.PANEL);
  setDraw(doc, C.BORDER);
  doc.setLineWidth(0.2);
  doc.roundedRect(MARGIN, y, CONTENT_W, 18, 1.5, 1.5, "FD");

  const deltaItems = [
    { label: "Outcome \u0394", value: scores.outcomeMargin },
    { label: "Process \u0394", value: scores.processMargin },
    { label: "Overall \u0394", value: scores.compositeMargin },
  ];
  const dColW = CONTENT_W / 3;
  deltaItems.forEach((d, i) => {
    const cx = MARGIN + dColW * i + dColW / 2;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    setTextColor(doc, C.TEXT_DIM);
    doc.text(d.label.toUpperCase(), cx, y + 6, { align: "center" });
    const dColor = marginColor(d.value);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    setTextColor(doc, dColor);
    doc.text((d.value > 0 ? "+" : "") + String(d.value), cx, y + 13, { align: "center" });
  });
  y += 22;

  // Per-metric process quality breakdown table
  y = checkPageBreak(doc, y, 30);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  setTextColor(doc, C.CYAN_DIM);
  doc.text("PROCESS QUALITY BREAKDOWN", MARGIN, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  setTextColor(doc, C.TEXT_DIM);
  doc.text("(60% of overall score)", MARGIN + 57, y);
  y += 4;

  const tableRows = scores.protocol.process.metrics.map((m) => {
    const baselineScore = scores.baseline.process.metrics.find(bm => bm.key === m.key)?.baselineScore ?? m.baselineScore;
    const winner = m.winner === "tie" ? "\u2014" : m.winner === "protocol" ? "\u25b8P" : "\u25b8B";
    return [m.name, String(baselineScore), String(m.protocolScore), winner, m.justification];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [["Metric", "Std AI", "Protocol", "Win", "Rationale"]],
    body: tableRows,
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 6.5,
      cellPadding: 1.8,
      textColor: [200, 205, 215],
      fillColor: C.PANEL,
      lineColor: C.BORDER,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [14, 18, 28],
      textColor: C.TEXT_MUTED,
      fontSize: 6,
      fontStyle: "bold",
    },
    columnStyles: {
      0: { cellWidth: 34, textColor: [200, 205, 215] },
      1: { cellWidth: 12, halign: "center", textColor: C.RED },
      2: { cellWidth: 14, halign: "center", textColor: C.CYAN },
      3: { cellWidth: 10, halign: "center" },
      4: { cellWidth: "auto", textColor: C.TEXT_DIM, fontSize: 6 },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 3) {
        const row = tableRows[data.row.index];
        const winnerVal = row?.[3];
        if (winnerVal === "\u25b8P") data.cell.styles.textColor = C.CYAN;
        else if (winnerVal === "\u25b8B") data.cell.styles.textColor = C.RED;
        else data.cell.styles.textColor = C.TEXT_DIM;
      }
    },
    alternateRowStyles: { fillColor: C.PANEL_ALT },
    willDrawPage: () => { pageBackground(doc); addFooter(doc); },
    didDrawPage: (data) => { if (data.cursor) y = data.cursor.y; },
  });
  y += 6;

  // Decisive factors
  if (scores.decisiveFactors.length > 0) {
    y = checkPageBreak(doc, y, 20);
    const factorH = 7 + scores.decisiveFactors.length * 6 + 4;
    setFill(doc, C.PANEL);
    setDraw(doc, C.BORDER);
    doc.setLineWidth(0.2);
    doc.roundedRect(MARGIN, y, CONTENT_W, factorH, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    setTextColor(doc, C.YELLOW);
    doc.text("WHY THIS VERDICT", MARGIN + 4, y + 5.5);
    let fy = y + 10;
    for (const factor of scores.decisiveFactors) {
      setFill(doc, C.YELLOW);
      doc.circle(MARGIN + 5.5, fy - 1, 1, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      setTextColor(doc, C.WHITE);
      const lines = doc.splitTextToSize(factor, CONTENT_W - 14);
      doc.text(lines.slice(0, 2), MARGIN + 8, fy);
      fy += lines.length > 1 ? 8 : 5.5;
    }
    y += factorH + 6;
  }

  return y;
}

export function exportFullRunPdf(report: FullRunReport): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.setPage(1);
  pageBackground(doc);

  let y = MARGIN;

  // ── Hero Header ─────────────────────────────────────────────────────────────
  setFill(doc, C.PANEL);
  setDraw(doc, C.BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(MARGIN, y, CONTENT_W, 28, 2, 2, "FD");

  // Cyan accent strip
  setFill(doc, C.CYAN);
  doc.rect(MARGIN, y, 2, 28, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  setTextColor(doc, C.CYAN);
  doc.text("RESONANCE", MARGIN + 7, y + 9);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  setTextColor(doc, C.TEXT_MUTED);
  doc.text("Full Run Report", MARGIN + 7, y + 15);

  // Session ID / type badges
  const sessionTag = report.sessionId ? `Session #${report.sessionId}` : "Session Report";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  setTextColor(doc, C.WHITE);
  doc.text(sessionTag, PAGE_W - MARGIN, y + 9, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  setTextColor(doc, C.TEXT_MUTED);
  doc.text(report.analysisType, PAGE_W - MARGIN, y + 15, { align: "right" });
  doc.text(formatDate(report.createdAt), PAGE_W - MARGIN, y + 21, { align: "right" });

  y += 33;

  // ── Session Metadata grid ────────────────────────────────────────────────────
  y = sectionLabel(doc, "Session Overview", y);

  const metaCells: [string, string, [number,number,number]][] = [
    ["STATUS", report.sessionMetadata.status.toUpperCase(), report.sessionMetadata.status === "completed" ? C.GREEN : C.YELLOW],
    ["DURATION", formatDuration(report.durationMs), C.CYAN],
    ["INTEGRITY SCORE", report.sessionMetadata.integrityScore !== null ? `${report.sessionMetadata.integrityScore}/100` : "—", scoreColor(report.sessionMetadata.integrityScore)],
    ["QUALITY GATE", report.sessionMetadata.qualityGatePassed === null ? "—" : report.sessionMetadata.qualityGatePassed ? "PASSED" : "FAILED", report.sessionMetadata.qualityGatePassed ? C.GREEN : C.RED],
    ["RETRIES", String(report.sessionMetadata.totalRetries), C.TEXT_MUTED],
    ["MODEL", report.model, C.TEXT_MUTED],
    ["OUTPUT STATUS", report.sessionMetadata.outputStatus ?? "—", C.TEXT_MUTED],
    ["RUNTIME", report.runtimeVersion, C.TEXT_MUTED],
  ];

  // Source document row — rendered below the metadata grid when present
  const srcDoc = report.sourceDocumentMeta ?? null;

  const cellW = CONTENT_W / 4;
  const cellH = 11;
  for (let i = 0; i < metaCells.length; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const cx = MARGIN + col * cellW;
    const cy = y + row * (cellH + 2);

    setFill(doc, C.PANEL);
    setDraw(doc, C.BORDER);
    doc.setLineWidth(0.2);
    doc.roundedRect(cx, cy, cellW - 1, cellH, 1, 1, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    setTextColor(doc, C.TEXT_DIM);
    doc.text(metaCells[i][0], cx + 2, cy + 3.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    setTextColor(doc, metaCells[i][2]);
    doc.text(metaCells[i][1], cx + 2, cy + 8.5);
  }

  y += Math.ceil(metaCells.length / 4) * (cellH + 2) + 5;

  // ── Source Document (Task #1318) ────────────────────────────────────────────
  if (srcDoc) {
    y = checkPageBreak(doc, y, 12);
    setFill(doc, C.PANEL_ALT);
    setDraw(doc, C.BORDER);
    doc.setLineWidth(0.2);
    doc.roundedRect(MARGIN, y, CONTENT_W, 10, 1, 1, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    setTextColor(doc, C.TEXT_DIM);
    doc.text("SOURCE DOCUMENT", MARGIN + 3, y + 4);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    setTextColor(doc, C.WHITE);
    const srcLabel = `${srcDoc.filename}  (${srcDoc.charCount.toLocaleString()} chars)`;
    doc.text(srcLabel, MARGIN + 42, y + 7.5);
    y += 14;
  }

  // ── Delivery Tier Banner (Task #911) ────────────────────────────────────────
  // Three-tier classification: CERTIFIED / PROVISIONAL / FAILED. Driven by the
  // canonical TerminalAssessment when present (server kill switch on); otherwise
  // falls back to the heuristic runState already on the report. Renders BEFORE
  // the certification banner so users see the headline delivery state first.
  // Banner copy is read from the shared DELIVERY_TIER_BANNERS table when the
  // canonical assessment is present, so seal/view/PDF/exports all match.
  {
    const tier = report.deliveryTier ?? report.runState;
    const hasCanonical = !!report.terminalAssessment;
    const tierAccent: [number, number, number] =
      tier === "certified" ? C.CYAN
      : tier === "advisory" ? C.YELLOW
      : C.RED;
    const sharedBanner = hasCanonical ? getDeliveryTierBanner(tier) : null;
    // Task #992 — when the server attached a Public Outcome, its title +
    // summary win over the per-tier banner copy so the PDF cover banner
    // matches the on-screen seal letter for letter.
    const tierTitle = report.publicOutcome?.title
      ?? (sharedBanner ? sharedBanner.headline
        : (tier === "certified" ? "Certified Result"
          : tier === "advisory" ? "Provisional Result"
          : "Run Failed"));
    const tierSubtitle = report.publicOutcome?.summary
      ?? (sharedBanner ? sharedBanner.explanation
        : (tier === "certified"
            ? "Full reasoning and validation completed successfully."
            : tier === "advisory"
            ? "A usable answer was reached, but full protocol validation did not complete."
            : "The system did not reach a trustworthy result."));

    const subLines = doc.splitTextToSize(tierSubtitle, CONTENT_W - 8);
    const bannerH = 8 + subLines.length * 4.2 + 4;
    y = checkPageBreak(doc, y, bannerH + 6);
    setFill(doc, C.PANEL_ALT);
    setDraw(doc, tierAccent);
    doc.setLineWidth(0.4);
    doc.roundedRect(MARGIN, y, CONTENT_W, bannerH, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    setTextColor(doc, tierAccent);
    // Task #992 — when canonical Public Outcome is the source of the
    // banner copy, do NOT append the internal `[tier]` label; the PDF
    // banner must read identically to the seal/page/JSON surfaces. The
    // internal tier remains visible only on legacy runs that fell
    // through to the per-tier fallback copy above.
    const bannerLabel = report.publicOutcome
      ? tierTitle
      : `${tierTitle}  [${tier}]`;
    doc.text(bannerLabel, MARGIN + 4, y + 6);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    setTextColor(doc, C.TEXT_MUTED);
    doc.text(subLines, MARGIN + 4, y + 11);

    y += bannerH + 5;
  }

  // ── Certification Status (Task #747) ────────────────────────────────────────
  // Plain-language certification depth — mirrors the on-screen Attestation Summary
  // banner: "Fully certified" / "Preliminary — adversarial review pending" / "Not certified".
  const certLabel = report.sessionMetadata.certificationStatusLabel;
  if (certLabel) {
    const depth = report.sessionMetadata.certificationDepth;
    const detail = report.sessionMetadata.certificationStatusDetail;
    const pending = report.sessionMetadata.certificationPendingChecks ?? [];
    const accent: [number,number,number] =
      depth === "full" ? C.CYAN
      : depth === "preliminary" ? C.YELLOW
      : depth === "none" ? C.RED
      : C.TEXT_MUTED;

    const detailLines = detail ? doc.splitTextToSize(detail, CONTENT_W - 8) : [];
    const pendingText = pending.length > 0 ? `Pending checks: ${pending.join(", ")}` : "";
    const pendingLines = pendingText ? doc.splitTextToSize(pendingText, CONTENT_W - 8) : [];
    const bannerH = 8 + (detailLines.length * 4.2) + (pendingLines.length * 4.2) + 4;

    y = checkPageBreak(doc, y, bannerH + 6);
    setFill(doc, C.PANEL_ALT);
    setDraw(doc, accent);
    doc.setLineWidth(0.4);
    doc.roundedRect(MARGIN, y, CONTENT_W, bannerH, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    setTextColor(doc, accent);
    doc.text(certLabel, MARGIN + 4, y + 6);

    let cy = y + 11;
    if (detailLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      setTextColor(doc, C.TEXT_MUTED);
      doc.text(detailLines, MARGIN + 4, cy);
      cy += detailLines.length * 4.2;
    }
    if (pendingLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      setTextColor(doc, C.YELLOW);
      doc.text(pendingLines, MARGIN + 4, cy);
    }
    y += bannerH + 5;
  }

  // ── User Prompt ──────────────────────────────────────────────────────────────
  if (report.sessionMetadata.prompt) {
    y = checkPageBreak(doc, y, 30);
    y = sectionLabel(doc, "User Question / Situation", y);
    const promptLines = doc.splitTextToSize(report.sessionMetadata.prompt, CONTENT_W - 6);
    const ph = Math.min(promptLines.length * LINE_H + 6, 50);
    panel(doc, y, ph, C.PANEL_ALT);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    setTextColor(doc, [200, 205, 215]);
    const clipped = doc.splitTextToSize(report.sessionMetadata.prompt, CONTENT_W - 8);
    const maxLines = Math.min(clipped.length, 8);
    doc.text(clipped.slice(0, maxLines), MARGIN + 4, y + 3.5);
    y += ph + 6;
  }

  // ── Protocol Output ──────────────────────────────────────────────────────────
  // Hard-withhold gate (Task #672): if session failed a phase gate or integrity gate,
  // do NOT render polished narrative content. Show a HARD WITHHOLD section instead.
  if (report.sessionMetadata.isHardWithheld) {
    y = checkPageBreak(doc, y, 50);
    y = sectionLabel(doc, "=== HARD WITHHOLD ===", y);
    const hwLines: string[] = [
      `Gate:    ${report.sessionMetadata.terminalClass ?? "HARD_WITHHOLD"}`,
    ];
    if (report.sessionMetadata.withholdReasonDetail) {
      hwLines.push(`Reason:  ${report.sessionMetadata.withholdReasonDetail}`);
    }
    if (report.sessionMetadata.terminalClass === "FAILED_PHASE_GATE" && report.sessionMetadata.phaseCompletionRatio !== null) {
      const pctPassed = Math.round((report.sessionMetadata.phaseCompletionRatio ?? 0) * 100);
      hwLines.push(`Phase Completion: ${pctPassed}% (minimum required: 70%)`);
    }
    if (report.sessionMetadata.terminalClass === "FAILED_INTEGRITY_GATE" && report.sessionMetadata.integrityScore !== null) {
      hwLines.push(`Integrity Score: ${report.sessionMetadata.integrityScore}/100 (minimum required: 50)`);
    }
    hwLines.push("Protocol output withheld — session did not meet minimum quality thresholds.");
    const hwPanelH = hwLines.length * LINE_H + 8;
    panel(doc, y, hwPanelH, C.PANEL_ALT);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    setTextColor(doc, C.RED);
    for (const line of hwLines) {
      doc.text(line, MARGIN + 4, y + 4);
      y += LINE_H;
    }
    y += 8;
  } else {
  const proto = report.protocolOutput;

  // Handle scenario tracks (Scenario A / Scenario B)
  if (proto.scenarioTracks.length > 0) {
    y = checkPageBreak(doc, y, 35);
    y = sectionLabel(doc, "Protocol Output — Scenario Tracks", y);
    for (const track of proto.scenarioTracks) {
      y = checkPageBreak(doc, y, 25);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      setTextColor(doc, C.CYAN);
      doc.text(track.label, MARGIN, y);
      y += 5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      // Render full track content — no clipping
      y = renderFullText(doc, track.content, y, { indent: 2 });
      y += 5;
    }
  } else {
    // Build canonical normalized section list from all parsed fields.
    // This runs the full normalizeSections → coalesceSections → sortNormalizedSections
    // pipeline so all surfaces use canonical ordering and labels.
    const normalizedSections: NormalizedSection[] = adaptLegacyRunToSections({
      answer:            proto.answer,
      why:               proto.why,
      mainRisk:          proto.mainRisk,
      confidence:        proto.confidence,
      whatToDoNext:      proto.whatToDoNext,
      additionalSections: proto.additionalSections,
    });

    const sectionColorMap: Partial<Record<CanonicalSectionKey, [number,number,number]>> = {
      decision:           C.CYAN,
      why:                C.WHITE,
      risks:              C.YELLOW,
      confidence:         C.GREEN,
      key_factors:        C.WHITE,
      when_changes:       C.WHITE,
      full_analysis:      C.WHITE,
      additional_context: C.WHITE,
      unknown:            C.TEXT_MUTED,
    };

    for (const sec of normalizedSections) {
      if (!sec.content) continue;
      y = checkPageBreak(doc, y, 20);
      y = sectionLabel(doc, sec.renderLabel, y);
      const isDecision = sec.canonicalKey === "decision";
      doc.setFont("helvetica", isDecision ? "bold" : "normal");
      doc.setFontSize(isDecision ? 10 : 8.5);
      const textColor = sectionColorMap[sec.canonicalKey] ?? C.WHITE;
      y = renderFullText(doc, sec.content, y, { indent: 2, textColor });
      y += 5;
    }

    // Fallback: if no structured sections parsed but rawOutput exists, render it in full.
    // This guarantees full protocol output is always present in the PDF.
    if (normalizedSections.length === 0 && proto.rawOutput) {
      y = checkPageBreak(doc, y, 20);
      y = sectionLabel(doc, "Protocol Output", y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      y = renderFullText(doc, proto.rawOutput, y, { indent: 2 });
      y += 5;
    }
  }
  } // end: !isHardWithheld else block

  if (!report.sessionMetadata.isHardWithheld) {
  // ── Baseline vs Protocol Comparison ─────────────────────────────────────────
  const cmp = report.comparison;
  if (cmp.delta.length > 0 || cmp.baselineOutput) {
    y = checkPageBreak(doc, y, 30);
    doc.addPage();
    pageBackground(doc);
    addFooter(doc);
    y = MARGIN + 2;
    y = sectionLabel(doc, "Baseline vs Protocol Comparison", y);

    if (cmp.delta.length > 0) {
      y += 2;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      setTextColor(doc, C.CYAN_DIM);
      doc.text("KEY DIFFERENCES", MARGIN, y);
      y += 5;
      for (const d of cmp.delta) {
        y = checkPageBreak(doc, y, 8);
        setFill(doc, C.PANEL);
        doc.roundedRect(MARGIN, y - 1, CONTENT_W, 7, 1, 1, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        setTextColor(doc, C.WHITE);
        const dLines = doc.splitTextToSize(`• ${d}`, CONTENT_W - 6);
        doc.text(dLines, MARGIN + 3, y + 4);
        y += Math.max(dLines.length * LINE_H, 7) + 2;
      }
      y += 3;
    }

    if (cmp.deltaTable && cmp.deltaTable.length > 0) {
      y = checkPageBreak(doc, y, 25);
      y += 2;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      setTextColor(doc, C.CYAN_DIM);
      doc.text("DIMENSION TABLE", MARGIN, y);
      y += 4;
      autoTable(doc, {
        startY: y,
        head: [["Dimension", "Baseline", "Protocol"]],
        body: cmp.deltaTable.map(r => [r.dimension, r.baseline, r.protocol]),
        theme: "plain",
        styles: { fontSize: 8, cellPadding: 2, textColor: [200, 205, 215], fillColor: C.PANEL, lineColor: C.BORDER, lineWidth: 0.2, font: "helvetica" },
        headStyles: { textColor: C.CYAN, fillColor: [14, 18, 28], fontSize: 7, fontStyle: "bold" },
        alternateRowStyles: { fillColor: C.PANEL_ALT },
        columnStyles: { 0: { cellWidth: 60 }, 1: { cellWidth: 55 }, 2: { cellWidth: 55 } },
        willDrawPage: () => { pageBackground(doc); addFooter(doc); },
        didDrawPage: (data) => { if (data.cursor) y = data.cursor.y; },
      });
      y += 5;
    }

    if (cmp.baselineSummary) {
      y = checkPageBreak(doc, y, 20);
      y = sectionLabel(doc, "Baseline Summary", y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      y = renderFullText(doc, cmp.baselineSummary, y, { textColor: C.TEXT_MUTED, indent: 2 });
      y += 4;
    }

    if (cmp.baselineOutput) {
      y = checkPageBreak(doc, y, 20);
      y = sectionLabel(doc, "Baseline Full Output (Standard Model)", y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      y = renderFullText(doc, cmp.baselineOutput, y, { textColor: C.TEXT_MUTED, indent: 2 });
      y += 5;
    }
  }

  // ── Objective Scorecard ──────────────────────────────────────────────────────
  const sc = report.scorecard;
  {
    y = checkPageBreak(doc, y, 40);
    y = sectionLabel(doc, "Objective Scorecard", y);
    y += 2;

    // Verdict banner (if available)
    if (sc.verdict) {
      const verdictColor = sc.verdict === "BLOCKED" ? C.RED : sc.verdict === "Validated Analysis" || sc.verdict === "CERTIFIED" ? C.GREEN : C.CYAN;
      setFill(doc, C.PANEL_ALT);
      setDraw(doc, verdictColor);
      doc.setLineWidth(0.4);
      doc.roundedRect(MARGIN, y, CONTENT_W, 8, 1, 1, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      setTextColor(doc, verdictColor);
      doc.text(`VERDICT: ${sc.verdict.toUpperCase()}`, MARGIN + 4, y + 5.5);
      if (sc.compositeScore !== null) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        setTextColor(doc, C.TEXT_MUTED);
        doc.text(`Composite Score: ${sc.compositeScore}/100`, PAGE_W - MARGIN - 4, y + 5.5, { align: "right" });
      }
      y += 12;
    }

    // Score badges row
    const scoreBadges: Array<{ label: string; value: string; color: [number,number,number] }> = [];
    if (sc.integrityScore !== null) scoreBadges.push({ label: "INTEGRITY", value: `${sc.integrityScore}/100`, color: scoreColor(sc.integrityScore) });
    if (sc.compositeScore !== null) scoreBadges.push({ label: "COMPOSITE", value: `${sc.compositeScore}/100`, color: scoreColor(sc.compositeScore) });
    if (sc.qualityGatePassed !== null) scoreBadges.push({ label: "QUALITY GATE", value: sc.qualityGatePassed ? "PASS" : "FAIL", color: sc.qualityGatePassed ? C.GREEN : C.RED });
    if (sc.certificationTier) scoreBadges.push({ label: "TIER", value: sc.certificationTier.toUpperCase(), color: C.CYAN });
    scoreBadges.push({ label: "RETRIES", value: String(sc.totalRetries), color: sc.totalRetries === 0 ? C.GREEN : C.YELLOW });

    const badgeW = CONTENT_W / Math.max(scoreBadges.length, 1);
    for (let i = 0; i < scoreBadges.length; i++) {
      const bx = MARGIN + i * badgeW;
      setFill(doc, C.PANEL);
      setDraw(doc, C.BORDER);
      doc.setLineWidth(0.2);
      doc.roundedRect(bx, y, badgeW - 2, 13, 1, 1, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      setTextColor(doc, C.TEXT_DIM);
      doc.text(scoreBadges[i].label, bx + 3, y + 4);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      setTextColor(doc, scoreBadges[i].color);
      doc.text(scoreBadges[i].value, bx + 3, y + 11);
    }
    y += 17;

    // Decisive factors table
    if (sc.decisiveFactors.length > 0) {
      const ratingColor = (f: FullRunReportScorecardFactor): [number,number,number] => {
        if (f.rating === "pass") return C.GREEN;
        if (f.rating === "partial") return C.YELLOW;
        if (f.rating === "fail") return C.RED;
        return C.TEXT_MUTED;
      };

      autoTable(doc, {
        startY: y,
        head: [["Factor", "Rating", "Notes"]],
        body: sc.decisiveFactors.map(f => [f.name, f.rating.toUpperCase(), f.notes]),
        theme: "plain",
        styles: {
          fontSize: 8,
          cellPadding: 2.5,
          textColor: [200, 205, 215],
          fillColor: C.PANEL,
          lineColor: C.BORDER,
          lineWidth: 0.2,
          font: "helvetica",
        },
        headStyles: {
          textColor: C.CYAN,
          fillColor: [14, 18, 28],
          fontSize: 7,
          fontStyle: "bold",
        },
        columnStyles: {
          0: { cellWidth: 50 },
          1: { cellWidth: 25, halign: "center" },
          2: { cellWidth: CONTENT_W - 75 },
        },
        didParseCell: (data) => {
          if (data.section === "body" && data.column.index === 1) {
            const factor = sc.decisiveFactors[data.row.index];
            if (factor) data.cell.styles.textColor = ratingColor(factor);
          }
        },
        willDrawPage: () => {
          pageBackground(doc);
          addFooter(doc);
        },
        didDrawPage: (data) => {
          if (data.cursor) y = data.cursor.y;
        },
      });
      y += 5;
    }

    // Dimensions table
    if (sc.dimensions && sc.dimensions.length > 0) {
      y = checkPageBreak(doc, y, 25);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      setTextColor(doc, C.CYAN_DIM);
      doc.text("PERFORMANCE DIMENSIONS", MARGIN, y);
      y += 4;
      autoTable(doc, {
        startY: y,
        head: [["Dimension", "Score"]],
        body: sc.dimensions.map(d => [d.name, String(d.score)]),
        theme: "plain",
        styles: { fontSize: 8, cellPadding: 2, textColor: [200, 205, 215], fillColor: C.PANEL, lineColor: C.BORDER, lineWidth: 0.2, font: "helvetica" },
        headStyles: { textColor: C.CYAN, fillColor: [14, 18, 28], fontSize: 7, fontStyle: "bold" },
        alternateRowStyles: { fillColor: C.PANEL_ALT },
        columnStyles: { 0: { cellWidth: 100 }, 1: { cellWidth: 40, halign: "center" } },
        didParseCell: (data) => {
          if (data.section === "body" && data.column.index === 1) {
            const dimScore = Number(data.cell.text);
            if (!isNaN(dimScore)) data.cell.styles.textColor = scoreColor(dimScore);
          }
        },
        willDrawPage: () => { pageBackground(doc); addFooter(doc); },
        didDrawPage: (data) => { if (data.cursor) y = data.cursor.y; },
      });
      y += 8;
    }
  }

  // ── Head-to-Head Comparison (Objective Scorecard) ────────────────────────────
  if (report.objectiveScoreResult) {
    y = renderHeadToHeadSection(doc, report.objectiveScoreResult, y);
  }
  } // end: !isHardWithheld scorecard+comparison block

  // ── Execution Trace Table ────────────────────────────────────────────────────
  let traceTableFinalY: number = y;
  if (report.executionTrace.length > 0) {
    doc.addPage();
    // willDrawPage fires before cells on each page — paint background & label there.
    // margin.top reserves space for the label on the first page only.
    const TRACE_HEADER_H = 16;

    autoTable(doc, {
      startY: MARGIN + TRACE_HEADER_H,
      head: [["#", "Label", "Status", "Retries", "Started", "Duration"]],
      body: report.executionTrace.map(e => {
        const startLabel = e.startedAt ? new Date(e.startedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
        const durLabel = e.durationMs !== null ? formatDuration(e.durationMs) : "—";
        return [String(e.step), e.label, e.status.toUpperCase(), String(e.retries), startLabel, durLabel];
      }),
      theme: "plain",
      styles: {
        fontSize: 7.5,
        cellPadding: 2,
        textColor: [200, 205, 215],
        fillColor: C.PANEL,
        lineColor: C.BORDER,
        lineWidth: 0.2,
        font: "helvetica",
      },
      headStyles: {
        textColor: C.CYAN,
        fillColor: [14, 18, 28],
        fontSize: 7,
        fontStyle: "bold",
      },
      alternateRowStyles: {
        fillColor: C.PANEL_ALT,
      },
      columnStyles: {
        0: { cellWidth: 10, halign: "center" },
        1: { cellWidth: 70 },
        2: { cellWidth: 26 },
        3: { cellWidth: 14, halign: "center" },
        4: { cellWidth: 32 },
        5: { cellWidth: 30 },
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index === 2) {
          const val = String(data.cell.text);
          if (val === "COMPLETE") data.cell.styles.textColor = C.GREEN;
          else if (val === "HARDLOCK" || val === "TIMED_OUT") data.cell.styles.textColor = C.RED;
          else if (val === "RETRY") data.cell.styles.textColor = C.YELLOW;
          else if (val === "PROCESSING") data.cell.styles.textColor = C.CYAN;
        }
      },
      willDrawPage: (data) => {
        pageBackground(doc);
        addFooter(doc);
        // Draw section label at top of every page in the trace table
        const labelY = (data.pageNumber === 1 ? MARGIN : MARGIN) + 7;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        setTextColor(doc, C.CYAN);
        doc.text("EXECUTION TRACE", MARGIN, labelY);
        rule(doc, labelY + 3);
      },
      // Track final Y position without using non-typed extension fields
      didDrawPage: (data) => {
        if (data.cursor) traceTableFinalY = data.cursor.y;
      },
    });
  }

  // ── Audit & Integrity ────────────────────────────────────────────────────────
  if (report.sessionMetadata.runId || report.sessionMetadata.executionHash) {
    const auditPage = doc.getNumberOfPages();
    doc.setPage(auditPage);
    let ay = traceTableFinalY + 10;
    ay = checkPageBreak(doc, ay, 25);
    ay = sectionLabel(doc, "Audit & Integrity", ay);
    if (report.sessionMetadata.runId) {
      doc.setFont("courier", "normal");
      doc.setFontSize(7.5);
      setTextColor(doc, C.TEXT_MUTED);
      doc.text(`Run ID:           ${report.sessionMetadata.runId}`, MARGIN, ay);
      ay += 5;
    }
    if (report.sessionMetadata.executionHash) {
      doc.setFont("courier", "normal");
      doc.setFontSize(7.5);
      setTextColor(doc, C.TEXT_MUTED);
      doc.text(`Execution Hash:   ${report.sessionMetadata.executionHash}`, MARGIN, ay);
    }
  }

  // ── Finalize: update all footer page-count text (background already drawn per-page) ──
  updateAllFooters(doc);

  const sessionStr = report.sessionId ? String(report.sessionId) : "unknown";
  doc.save(`resonance-fullrun-${sessionStr}.pdf`);
}
