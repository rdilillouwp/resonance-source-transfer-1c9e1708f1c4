/**
 * Task #1153 — generate REPORT.pdf for the corrected v2 live-battery
 * rerun. Reads exports/live-run-2026-04-28-corrected/REPORT.md and
 * renders a single PDF deliverable in the same directory.
 *
 * Lightweight markdown renderer (headings, paragraphs, tables, bullets).
 * No external network. No browser. Deterministic output.
 */
import PDFDocument from "pdfkit";
import { createWriteStream, readFileSync } from "fs";
import { join } from "path";

type Block =
  | { kind: "h1" | "h2" | "h3"; text: string }
  | { kind: "p"; text: string }
  | { kind: "li"; text: string }
  | { kind: "table"; rows: string[][] }
  | { kind: "blank" };

function parseMarkdown(src: string): Block[] {
  const lines = src.split(/\r?\n/);
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^###\s+/.test(line)) {
      blocks.push({ kind: "h3", text: line.replace(/^###\s+/, "") });
      i++; continue;
    }
    if (/^##\s+/.test(line)) {
      blocks.push({ kind: "h2", text: line.replace(/^##\s+/, "") });
      i++; continue;
    }
    if (/^#\s+/.test(line)) {
      blocks.push({ kind: "h1", text: line.replace(/^#\s+/, "") });
      i++; continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      blocks.push({ kind: "li", text: line.replace(/^\s*[-*]\s+/, "") });
      i++; continue;
    }
    if (/^\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        const cells = lines[i].split("|").slice(1, -1).map((c) => c.trim());
        // Skip the alignment row e.g. |---|---|
        if (!cells.every((c) => /^:?-+:?$/.test(c))) {
          rows.push(cells);
        }
        i++;
      }
      blocks.push({ kind: "table", rows });
      continue;
    }
    if (line.trim() === "") {
      blocks.push({ kind: "blank" });
      i++; continue;
    }
    blocks.push({ kind: "p", text: line });
    i++;
  }
  return blocks;
}

function renderBlocks(doc: typeof PDFDocument.prototype, blocks: Block[]): void {
  for (const b of blocks) {
    switch (b.kind) {
      case "h1":
        doc.moveDown(0.5).fontSize(20).font("Helvetica-Bold").text(b.text).moveDown(0.3);
        break;
      case "h2":
        doc.moveDown(0.4).fontSize(16).font("Helvetica-Bold").text(b.text).moveDown(0.3);
        break;
      case "h3":
        doc.moveDown(0.3).fontSize(13).font("Helvetica-Bold").text(b.text).moveDown(0.2);
        break;
      case "p":
        doc.fontSize(10.5).font("Helvetica").text(b.text);
        break;
      case "li":
        doc.fontSize(10.5).font("Helvetica").text(`• ${b.text}`, { indent: 12 });
        break;
      case "blank":
        doc.moveDown(0.4);
        break;
      case "table": {
        const colCount = b.rows[0]?.length ?? 0;
        if (colCount === 0) break;
        const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
        const colW = pageWidth / colCount;
        doc.moveDown(0.3);
        for (let r = 0; r < b.rows.length; r++) {
          const row = b.rows[r];
          const isHeader = r === 0;
          const yStart = doc.y;
          let maxH = 0;
          for (let c = 0; c < colCount; c++) {
            const x = doc.page.margins.left + c * colW;
            const text = row[c] ?? "";
            doc
              .fontSize(9)
              .font(isHeader ? "Helvetica-Bold" : "Helvetica")
              .text(text, x + 3, yStart + 3, { width: colW - 6 });
            const h = doc.y - yStart;
            if (h > maxH) maxH = h;
            doc.y = yStart;
          }
          // Draw cell borders.
          for (let c = 0; c < colCount; c++) {
            const x = doc.page.margins.left + c * colW;
            doc.rect(x, yStart, colW, maxH + 6).strokeColor("#cccccc").lineWidth(0.5).stroke();
          }
          doc.y = yStart + maxH + 6;
          if (doc.y > doc.page.height - doc.page.margins.bottom - 40) {
            doc.addPage();
          }
        }
        doc.moveDown(0.5);
        break;
      }
    }
  }
}

function main(): void {
  const dir = join(process.cwd(), "exports/live-run-2026-04-28-corrected");
  const md = readFileSync(join(dir, "REPORT.md"), "utf-8");
  const out = join(dir, "REPORT.pdf");

  const doc = new PDFDocument({
    size: "LETTER",
    margins: { top: 60, bottom: 60, left: 60, right: 60 },
    info: {
      Title: "Task #1153 — Truth Integrity Gate v2 Corrected — Live Battery Rerun",
      Author: "Resonance / Audit",
      Subject: "Post-fix synthetic rerun of the 13-prompt 2026-04-27 battery",
    },
  });
  doc.pipe(createWriteStream(out));

  // Cover header.
  doc.fontSize(22).font("Helvetica-Bold").text("Task #1153 — Truth Integrity Gate v2 (Corrected)");
  doc.moveDown(0.3);
  doc
    .fontSize(11)
    .font("Helvetica")
    .text("13-prompt synthetic rerun against the persisted 2026-04-27 live battery.")
    .moveDown(0.6);

  renderBlocks(doc, parseMarkdown(md));
  doc.end();

  console.log(`Wrote ${out}`);
}

main();
