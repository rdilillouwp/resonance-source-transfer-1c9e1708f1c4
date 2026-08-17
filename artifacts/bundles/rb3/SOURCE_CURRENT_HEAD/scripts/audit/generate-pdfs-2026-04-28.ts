/**
 * Generate two PDF deliverables for Task #1140:
 *   1) BUG_FIX_REPORT.pdf  — converted from BUG_FIX_REPORT.md
 *   2) LIVE_RESPONSES.pdf  — the actual public-response bodies for
 *      all 13 sessions in the 2026-04-27 live battery (post-fix).
 *
 * Both PDFs are rendered with PDFKit using a lightweight markdown-ish
 * formatter (headers, bullet lists, tables, fenced code, paragraphs).
 * No external network. No browser. Deterministic output.
 */
import PDFDocument from "pdfkit";
import { createWriteStream, readFileSync } from "fs";
import { join } from "path";

type Block =
  | { kind: "h1" | "h2" | "h3" | "h4"; text: string }
  | { kind: "p"; text: string }
  | { kind: "li"; text: string; indent: number }
  | { kind: "code"; lines: string[] }
  | { kind: "table"; rows: string[][] }
  | { kind: "blank" };

function parseMarkdown(src: string): Block[] {
  const lines = src.split(/\r?\n/);
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      i++;
      blocks.push({ kind: "code", lines: code });
      continue;
    }
    if (/^####\s+/.test(line)) {
      blocks.push({ kind: "h4", text: line.replace(/^####\s+/, "") });
      i++;
      continue;
    }
    if (/^###\s+/.test(line)) {
      blocks.push({ kind: "h3", text: line.replace(/^###\s+/, "") });
      i++;
      continue;
    }
    if (/^##\s+/.test(line)) {
      blocks.push({ kind: "h2", text: line.replace(/^##\s+/, "") });
      i++;
      continue;
    }
    if (/^#\s+/.test(line)) {
      blocks.push({ kind: "h1", text: line.replace(/^#\s+/, "") });
      i++;
      continue;
    }
    // Markdown table: header row followed by separator row of dashes
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:-]+\|\s*$/.test(lines[i + 1])) {
      const rows: string[][] = [];
      const splitRow = (r: string) =>
        r
          .replace(/^\s*\|/, "")
          .replace(/\|\s*$/, "")
          .split("|")
          .map((c) => c.trim());
      rows.push(splitRow(line));
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ kind: "table", rows });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const m = line.match(/^(\s*)[-*]\s+(.*)$/);
      const indent = m ? Math.floor(m[1].length / 2) : 0;
      blocks.push({ kind: "li", text: m ? m[2] : line, indent });
      i++;
      continue;
    }
    if (line.trim() === "") {
      blocks.push({ kind: "blank" });
      i++;
      continue;
    }
    // Coalesce wrapped paragraph
    let para = line;
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#|```|\s*[-*]\s+|\s*\|)/.test(lines[i])
    ) {
      para += " " + lines[i].trim();
      i++;
    }
    blocks.push({ kind: "p", text: para.trim() });
  }
  return blocks;
}

// Strip / simplify inline markdown for PDFKit text rendering. PDFKit
// does not parse inline formatting, so emphasis markers are removed
// and inline backticks dropped while preserving the visible text.
function inline(s: string): string {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

function renderBlocks(doc: typeof PDFDocument.prototype, blocks: Block[]): void {
  const pageW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  for (const b of blocks) {
    switch (b.kind) {
      case "h1":
        doc.moveDown(0.6);
        doc.font("Helvetica-Bold").fontSize(20).fillColor("#0b3d63").text(inline(b.text));
        doc.moveDown(0.3);
        doc
          .strokeColor("#0b3d63")
          .lineWidth(0.8)
          .moveTo(doc.page.margins.left, doc.y)
          .lineTo(doc.page.margins.left + pageW, doc.y)
          .stroke();
        doc.moveDown(0.4);
        doc.fillColor("#000");
        break;
      case "h2":
        doc.moveDown(0.6);
        doc.font("Helvetica-Bold").fontSize(15).fillColor("#0b3d63").text(inline(b.text));
        doc.moveDown(0.2);
        doc.fillColor("#000");
        break;
      case "h3":
        doc.moveDown(0.4);
        doc.font("Helvetica-Bold").fontSize(12.5).fillColor("#1f1f1f").text(inline(b.text));
        doc.moveDown(0.15);
        doc.fillColor("#000");
        break;
      case "h4":
        doc.moveDown(0.3);
        doc.font("Helvetica-Bold").fontSize(11).fillColor("#1f1f1f").text(inline(b.text));
        doc.moveDown(0.1);
        doc.fillColor("#000");
        break;
      case "p":
        doc.font("Helvetica").fontSize(10.5).fillColor("#111").text(inline(b.text), {
          align: "left",
          lineGap: 2,
        });
        doc.moveDown(0.3);
        break;
      case "li": {
        const bulletIndent = 14 + b.indent * 12;
        const x = doc.page.margins.left + bulletIndent;
        const y = doc.y;
        doc.font("Helvetica").fontSize(10.5).fillColor("#111");
        doc.text("•", doc.page.margins.left + bulletIndent - 10, y, { lineBreak: false });
        doc.text(inline(b.text), x, y, {
          width: pageW - bulletIndent,
          align: "left",
          lineGap: 2,
        });
        doc.moveDown(0.15);
        break;
      }
      case "code": {
        doc.moveDown(0.2);
        const blockTop = doc.y;
        const codeText = b.lines.join("\n");
        doc.font("Courier").fontSize(8.8).fillColor("#1a1a1a");
        // Reserve a background rect by measuring height first
        const h = doc.heightOfString(codeText, { width: pageW - 12 });
        doc
          .save()
          .rect(doc.page.margins.left, blockTop, pageW, h + 10)
          .fill("#f4f6f9")
          .restore();
        doc.fillColor("#1a1a1a").text(codeText, doc.page.margins.left + 6, blockTop + 5, {
          width: pageW - 12,
        });
        doc.moveDown(0.4);
        break;
      }
      case "table": {
        const rows = b.rows;
        if (rows.length === 0) break;
        const cols = rows[0].length;
        const colW = pageW / cols;
        doc.font("Helvetica").fontSize(9).fillColor("#111");
        for (let r = 0; r < rows.length; r++) {
          const isHeader = r === 0;
          const yStart = doc.y;
          // Compute row height = max cell height
          let rowH = 0;
          const cellHeights: number[] = [];
          for (let c = 0; c < cols; c++) {
            const text = inline(rows[r][c] ?? "");
            doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(9);
            const ch = doc.heightOfString(text, { width: colW - 8 });
            cellHeights.push(ch);
            if (ch > rowH) rowH = ch;
          }
          rowH += 6;
          // Page-break check
          if (yStart + rowH > doc.page.height - doc.page.margins.bottom) {
            doc.addPage();
          }
          const y0 = doc.y;
          if (isHeader) {
            doc
              .save()
              .rect(doc.page.margins.left, y0, pageW, rowH)
              .fill("#0b3d63")
              .restore();
          } else if (r % 2 === 0) {
            doc
              .save()
              .rect(doc.page.margins.left, y0, pageW, rowH)
              .fill("#f6f8fb")
              .restore();
          }
          for (let c = 0; c < cols; c++) {
            const text = inline(rows[r][c] ?? "");
            doc
              .font(isHeader ? "Helvetica-Bold" : "Helvetica")
              .fontSize(9)
              .fillColor(isHeader ? "#fff" : "#111")
              .text(text, doc.page.margins.left + c * colW + 4, y0 + 3, {
                width: colW - 8,
                align: "left",
              });
          }
          doc
            .strokeColor("#dde3ec")
            .lineWidth(0.5)
            .moveTo(doc.page.margins.left, y0 + rowH)
            .lineTo(doc.page.margins.left + pageW, y0 + rowH)
            .stroke();
          doc.y = y0 + rowH;
          doc.fillColor("#111");
        }
        doc.moveDown(0.4);
        break;
      }
      case "blank":
        doc.moveDown(0.25);
        break;
    }
  }
}

function newDoc(title: string, subtitle: string, outPath: string): typeof PDFDocument.prototype {
  const doc = new PDFDocument({
    size: "LETTER",
    margins: { top: 60, bottom: 60, left: 60, right: 60 },
    info: {
      Title: title,
      Subject: subtitle,
      Author: "Task #1140 verification",
      Producer: "pdfkit",
    },
  });
  doc.pipe(createWriteStream(outPath));
  return doc;
}

function header(doc: typeof PDFDocument.prototype, title: string, subtitle: string): void {
  doc.font("Helvetica-Bold").fontSize(22).fillColor("#0b3d63").text(title, { align: "left" });
  doc.moveDown(0.2);
  doc.font("Helvetica").fontSize(11).fillColor("#5a6470").text(subtitle, { align: "left" });
  doc.moveDown(0.4);
  doc
    .strokeColor("#0b3d63")
    .lineWidth(1.2)
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y)
    .stroke();
  doc.moveDown(0.6);
  doc.fillColor("#111");
}

// ─── PDF 1: Bug-fix report ───────────────────────────────────────────────
{
  const src = readFileSync(join(process.cwd(), "BUG_FIX_REPORT.md"), "utf-8");
  const blocks = parseMarkdown(src);
  // Drop the first H1 from the body; it's redrawn as the cover header.
  const firstH1 = blocks.findIndex((b) => b.kind === "h1");
  if (firstH1 >= 0) blocks.splice(firstH1, 1);
  const out = join(process.cwd(), "exports/live-run-2026-04-28/BUG_FIX_REPORT.pdf");
  const doc = newDoc(
    "BUG_FIX_REPORT — Task #1140",
    "Synthesis → public-response bug fix; 13-prompt live battery",
    out,
  );
  header(
    doc,
    "BUG_FIX_REPORT — Task #1140",
    "Synthesis → public-response output-path fix • 13-prompt live battery (2026-04-27 → 2026-04-28)",
  );
  renderBlocks(doc, blocks);
  doc.end();
  console.log(`Wrote ${out}`);
}

// ─── PDF 2: Live responses ───────────────────────────────────────────────
{
  type R = {
    idx: number;
    sessionId: number;
    prompt: string;
    posture: string;
    answerLen: number;
    answer: string;
    confidenceReason: string | null;
    whyImLeaningThisWay: string[];
  };
  type Rerun = {
    sessionId: number;
    prefixPosture: string;
    prefixAnswerLen: number;
    postfixPosture: string;
    postfixAnswerLen: number;
  };
  const responses = JSON.parse(
    readFileSync(join(process.cwd(), "exports/live-run-2026-04-28/responses.json"), "utf-8"),
  ) as R[];
  const rerun = JSON.parse(
    readFileSync(join(process.cwd(), "exports/live-run-2026-04-28/rerun.json"), "utf-8"),
  ) as Rerun[];
  const rerunBySession = new Map<number, Rerun>(rerun.map((x) => [x.sessionId, x]));

  const out = join(process.cwd(), "exports/live-run-2026-04-28/LIVE_RESPONSES.pdf");
  const doc = newDoc(
    "Live battery responses — 2026-04-28 (post-fix)",
    "Actual public-response bodies for all 13 prompts (Task #1140 verification)",
    out,
  );
  header(
    doc,
    "Live battery responses (post-fix)",
    "13-prompt rerun on 2026-04-28 • bodies produced by buildPublicResponseForSession against the persisted 2026-04-27 sessions",
  );

  // Cover summary table
  const summary: Block[] = [
    { kind: "h2", text: "Summary" },
    {
      kind: "table",
      rows: [
        ["#", "Session", "Prompt", "Posture (pre → post)", "Length (pre → post)"],
        ...responses.map((r) => {
          const rr = rerunBySession.get(r.sessionId);
          return [
            String(r.idx),
            String(r.sessionId),
            r.prompt.length > 50 ? r.prompt.slice(0, 47) + "…" : r.prompt,
            rr ? `${rr.prefixPosture} → ${rr.postfixPosture}` : "—",
            rr ? `${rr.prefixAnswerLen} → ${rr.postfixAnswerLen}` : `— → ${r.answerLen}`,
          ];
        }),
      ],
    },
  ];
  renderBlocks(doc, summary);

  for (const r of responses) {
    doc.addPage();
    const rr = rerunBySession.get(r.sessionId);
    const blocks: Block[] = [];
    blocks.push({ kind: "h1", text: `Q${String(r.idx).padStart(2, "0")} — Session ${r.sessionId}` });
    blocks.push({ kind: "h3", text: "Prompt" });
    blocks.push({ kind: "p", text: r.prompt });
    blocks.push({ kind: "h3", text: "Outcome" });
    blocks.push({
      kind: "table",
      rows: [
        ["Field", "Pre-fix", "Post-fix"],
        ["Posture", rr?.prefixPosture ?? "—", rr?.postfixPosture ?? "—"],
        [
          "Answer length (chars)",
          rr ? String(rr.prefixAnswerLen) : "—",
          rr ? String(rr.postfixAnswerLen) : String(r.answerLen),
        ],
      ],
    });
    if (r.confidenceReason) {
      blocks.push({ kind: "h3", text: "Confidence reason" });
      blocks.push({ kind: "p", text: r.confidenceReason });
    }
    if (r.whyImLeaningThisWay.length > 0) {
      blocks.push({ kind: "h3", text: "Why I'm leaning this way" });
      for (const w of r.whyImLeaningThisWay) {
        blocks.push({ kind: "li", text: w, indent: 0 });
      }
    }
    blocks.push({ kind: "h3", text: "Public response (post-fix)" });
    if (r.answer.length === 0) {
      blocks.push({ kind: "p", text: "(no body)" });
    } else {
      // Split the answer into markdown blocks so headings inside the
      // body render as headings rather than raw "###".
      const innerBlocks = parseMarkdown(r.answer);
      blocks.push(...innerBlocks);
    }
    renderBlocks(doc, blocks);
  }

  doc.end();
  console.log(`Wrote ${out}`);
}
