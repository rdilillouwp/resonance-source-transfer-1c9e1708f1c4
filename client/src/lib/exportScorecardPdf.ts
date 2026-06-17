import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

interface JsPDFWithAutoTable extends jsPDF {
  lastAutoTable: { finalY: number };
}

type VerdictClass = "PROTOCOL_WIN" | "BASELINE_WIN" | "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" | "TRUE_TIE" | "INCONCLUSIVE";

interface ProcessMetricScore {
  key: string;
  name: string;
  baselineScore: number;
  protocolScore: number;
  winner: "baseline" | "protocol" | "tie";
  justification: string;
}

interface OutcomeScore {
  conclusionQuality: number;
  relevance: number;
  clarity: number;
  usefulness: number;
  internalConsistency: number;
  composite: number;
}

interface ProcessScore {
  metrics: ProcessMetricScore[];
  composite: number;
}

interface ObjectiveScoreResult {
  baseline: { outcome: OutcomeScore; process: ProcessScore; composite: number };
  protocol: { outcome: OutcomeScore; process: ProcessScore; composite: number };
  verdict: VerdictClass;
  outcomeMargin: number;
  processMargin: number;
  compositeMargin: number;
  decisiveFactors: string[];
}

const VERDICT_CONFIG: Record<VerdictClass, { label: string; summary: string }> = {
  PROTOCOL_WIN: { label: "PROTOCOL WINS", summary: "The protocol produced more rigorous and structured reasoning than a standard AI response." },
  BASELINE_WIN: { label: "BASELINE WINS", summary: "The standard AI response scored higher overall on this input." },
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: { label: "TIE · PROTOCOL PROCESS WIN", summary: "Both reached similar conclusions, but the protocol showed stronger analytical process." },
  TRUE_TIE: { label: "TRUE TIE", summary: "Both approaches performed equally across outcome and process quality." },
  INCONCLUSIVE: { label: "INCONCLUSIVE", summary: "Not enough signal to determine a clear winner between the two approaches." },
};

function marginColor(margin: number): [number, number, number] {
  if (margin > 0) return [0, 200, 220];
  if (margin < 0) return [220, 60, 60];
  return [160, 160, 160];
}

export function exportScorecardPdf(scores: ObjectiveScoreResult, sessionId: number | null) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const BG: [number, number, number] = [10, 12, 18];
  const PANEL: [number, number, number] = [18, 22, 32];
  const BORDER: [number, number, number] = [35, 40, 55];
  const TEXT_MUTED: [number, number, number] = [120, 130, 150];
  const TEXT_DIM: [number, number, number] = [70, 80, 100];
  const WHITE: [number, number, number] = [230, 235, 240];
  const CYAN: [number, number, number] = [0, 200, 220];
  const RED: [number, number, number] = [220, 60, 60];
  const YELLOW: [number, number, number] = [210, 165, 30];

  doc.setFillColor(...BG);
  doc.rect(0, 0, pageW, doc.internal.pageSize.getHeight(), "F");

  let y = margin;

  doc.setFillColor(...PANEL);
  doc.roundedRect(margin, y, contentW, 14, 2, 2, "F");
  doc.setTextColor(...CYAN);
  doc.setFontSize(7);
  doc.setFont("helvetica", "bold");
  doc.text("OBJECTIVE SCORECARD", margin + 4, y + 5.5);

  doc.setTextColor(...TEXT_DIM);
  doc.setFontSize(6.5);
  doc.setFont("helvetica", "normal");
  doc.text(`Session ${sessionId ?? "—"}`, margin + 4, y + 10);

  doc.setTextColor(...TEXT_MUTED);
  doc.setFontSize(6);
  doc.text(`Generated ${new Date().toLocaleString()}`, pageW - margin - 4, y + 10, { align: "right" });

  y += 16;

  const vc = VERDICT_CONFIG[scores.verdict] || VERDICT_CONFIG.INCONCLUSIVE;
  const verdictColors: Record<VerdictClass, [number, number, number]> = {
    PROTOCOL_WIN: CYAN,
    BASELINE_WIN: RED,
    TIE_OUTCOME_PROTOCOL_WIN_PROCESS: [140, 90, 240],
    TRUE_TIE: [200, 200, 200],
    INCONCLUSIVE: YELLOW,
  };
  const verdictColor = verdictColors[scores.verdict] || YELLOW;

  doc.setFillColor(...PANEL);
  doc.roundedRect(margin, y, contentW, 20, 2, 2, "F");
  doc.setDrawColor(...verdictColor);
  doc.setLineWidth(0.4);
  doc.roundedRect(margin, y, contentW, 20, 2, 2, "S");

  doc.setTextColor(...verdictColor);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(vc.label, margin + 4, y + 8);

  const verdictSummaryText = buildVerdictSummary(scores, vc.summary);
  doc.setTextColor(...WHITE);
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  const summaryLines = doc.splitTextToSize(verdictSummaryText, contentW - 8);
  doc.text(summaryLines.slice(0, 2), margin + 4, y + 14);

  y += 23;

  doc.setFillColor(...PANEL);
  doc.roundedRect(margin, y, contentW, 34, 2, 2, "F");

  doc.setTextColor(...TEXT_MUTED);
  doc.setFontSize(6.5);
  doc.setFont("helvetica", "bold");
  doc.text("COMPOSITE SCORES", margin + 4, y + 5.5);

  const colW = contentW / 4;
  const scoreItems = [
    { label: "Standard AI", sub: "Outcome", score: scores.baseline.outcome.composite, color: RED },
    { label: "Standard AI", sub: "Process", score: scores.baseline.process.composite, color: RED },
    { label: "Protocol", sub: "Outcome", score: scores.protocol.outcome.composite, color: CYAN },
    { label: "Protocol", sub: "Process", score: scores.protocol.process.composite, color: CYAN },
  ];

  scoreItems.forEach((item, i) => {
    const cx = margin + colW * i + colW / 2;
    doc.setTextColor(...(item.color as [number, number, number]));
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text(String(item.score), cx, y + 18, { align: "center" });

    doc.setFontSize(6);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...TEXT_DIM);
    doc.text(item.label.toUpperCase(), cx, y + 24, { align: "center" });
    doc.text(item.sub.toUpperCase(), cx, y + 28, { align: "center" });
  });

  y += 37;

  doc.setFillColor(...PANEL);
  doc.roundedRect(margin, y, contentW, 18, 2, 2, "F");

  const deltaItems = [
    { label: "Outcome Δ", value: scores.outcomeMargin },
    { label: "Process Δ", value: scores.processMargin },
    { label: "Overall Δ", value: scores.compositeMargin },
  ];
  const deltaColW = contentW / 3;
  deltaItems.forEach((d, i) => {
    const cx = margin + deltaColW * i + deltaColW / 2;
    doc.setTextColor(...TEXT_DIM);
    doc.setFontSize(6.5);
    doc.setFont("helvetica", "normal");
    doc.text(d.label.toUpperCase(), cx, y + 6, { align: "center" });

    const dColor = marginColor(d.value);
    doc.setTextColor(...dColor);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text((d.value > 0 ? "+" : "") + d.value, cx, y + 13, { align: "center" });
  });

  y += 21;

  doc.setTextColor(...TEXT_MUTED);
  doc.setFontSize(6.5);
  doc.setFont("helvetica", "bold");
  doc.text("PROCESS QUALITY BREAKDOWN", margin, y + 1);
  doc.setTextColor(...TEXT_DIM);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6);
  doc.text("(60% of overall score)", margin + 56, y + 1);

  y += 4;

  const tableRows = scores.protocol.process.metrics.map((m) => {
    const baselineScore = scores.baseline.process.metrics.find(bm => bm.key === m.key)?.baselineScore ?? m.baselineScore;
    const winner = m.winner === "tie" ? "—" : m.winner === "protocol" ? "▸P" : "▸B";
    return [m.name, baselineScore, m.protocolScore, winner, m.justification];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Metric", "Std AI", "Protocol", "Win", "Rationale"]],
    body: tableRows,
    styles: {
      font: "helvetica",
      fontSize: 6.5,
      cellPadding: 1.8,
      textColor: WHITE,
      fillColor: PANEL,
      lineColor: BORDER,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [24, 30, 44],
      textColor: TEXT_MUTED,
      fontSize: 6,
      fontStyle: "bold",
    },
    columnStyles: {
      0: { cellWidth: 34, textColor: WHITE },
      1: { cellWidth: 12, halign: "center", textColor: RED },
      2: { cellWidth: 14, halign: "center", textColor: CYAN },
      3: { cellWidth: 10, halign: "center" },
      4: { cellWidth: "auto", textColor: TEXT_DIM, fontSize: 6 },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 3) {
        const row = tableRows[data.row.index];
        const winnerVal = row?.[3];
        if (winnerVal === "▸P") data.cell.styles.textColor = CYAN;
        else if (winnerVal === "▸B") data.cell.styles.textColor = RED;
        else data.cell.styles.textColor = TEXT_DIM;
      }
    },
    alternateRowStyles: { fillColor: [22, 27, 40] },
  });

  const afterTableY = (doc as JsPDFWithAutoTable).lastAutoTable?.finalY ?? y + 60;
  y = afterTableY + 4;

  if (scores.decisiveFactors.length > 0) {
    const sectionH = 7 + scores.decisiveFactors.length * 6 + 4;
    if (y + sectionH > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      doc.setFillColor(...BG);
      doc.rect(0, 0, pageW, doc.internal.pageSize.getHeight(), "F");
      y = margin;
    }

    doc.setFillColor(...PANEL);
    doc.roundedRect(margin, y, contentW, sectionH, 2, 2, "F");

    doc.setTextColor(...YELLOW);
    doc.setFontSize(6.5);
    doc.setFont("helvetica", "bold");
    doc.text("WHY THIS VERDICT", margin + 4, y + 5.5);

    let fy = y + 9;
    scores.decisiveFactors.forEach((factor) => {
      doc.setFillColor(...YELLOW);
      doc.circle(margin + 5.5, fy - 1, 1, "F");
      doc.setTextColor(...WHITE);
      doc.setFontSize(7);
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(factor, contentW - 14);
      doc.text(lines.slice(0, 2), margin + 8, fy);
      fy += lines.length > 1 ? 8 : 5.5;
    });
  }

  const filename = `scorecard-${sessionId ?? "export"}.pdf`;
  doc.save(filename);
}

function buildVerdictSummary(scores: ObjectiveScoreResult, fallback: string): string {
  const absMargin = Math.abs(scores.compositeMargin);
  let strength = "marginally";
  if (absMargin >= 20) strength = "significantly";
  else if (absMargin >= 10) strength = "notably";
  else if (absMargin >= 5) strength = "moderately";

  const protocolWon = scores.verdict === "PROTOCOL_WIN" || scores.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
  const outcomeClose = Math.abs(scores.outcomeMargin) <= 5;
  const processGap = scores.processMargin;

  if (protocolWon && outcomeClose && processGap > 10) {
    return `Both approaches reached similar conclusions, but the protocol's reasoning process was ${strength} stronger (+${processGap} process margin).`;
  } else if (protocolWon) {
    return `The protocol scored ${absMargin} points higher than standard AI overall, driven by ${strength} stronger analytical rigor.`;
  } else if (scores.verdict === "BASELINE_WIN") {
    return `The standard AI response scored ${absMargin} points higher overall on this input.`;
  }
  return fallback;
}
