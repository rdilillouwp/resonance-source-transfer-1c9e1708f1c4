const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const dir = 'patent/drawings';
const titles = {
  'fig_01.svg': 'FIG. 1 — RESONANCE Protocol System Architecture (overall)',
  'fig_02.svg': 'FIG. 2 — Execution Governor: 5-dimensional weighted scoring → tier assignment',
  'fig_03.svg': 'FIG. 3 — Inevitable Decision Mode (IDM) Gate: 4 structural criteria → compressed route',
  'fig_04.svg': 'FIG. 4 — Hash-Chain Step Integrity (genesis → per-phase chain → root)',
  'fig_05.svg': 'FIG. 5 — ADES Output Containment: artifact-class → diagnostic-pattern scan',
  'fig_06.svg': 'FIG. 6 — Decision Certificate Generation (sequential hash composition)',
  'fig_07.svg': 'FIG. 7 — Route Family Registry (immutable per-session assignment)',
  'fig_08.svg': 'FIG. 8 — Multi-phase Recursive Engine (Category A — provisional architecture)',
  'fig_09.svg': 'FIG. 9 — Validator / Hardlock / Retry / Audit pattern (Category A)',
  'fig_10.svg': 'FIG. 10 — Identity tier × Legal-risk tier × Dominant constraint → output (Category A)',
};

const svgs = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort();
for (const svg of svgs) {
  const out = path.join(dir, svg.replace(/\.svg$/, '.pdf'));
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 72, bottom: 72, left: 72, right: 72 } });
  doc.pipe(fs.createWriteStream(out));
  const sheetNum = svg.match(/(\d+)/)[1];
  doc.fontSize(10).font('Helvetica').text(`Sheet ${parseInt(sheetNum, 10)} of 10`, { align: 'right' });
  doc.moveDown(2);
  doc.fontSize(14).font('Helvetica-Bold').text(titles[svg] || svg, { align: 'center' });
  doc.moveDown(2);
  doc.fontSize(11).font('Helvetica').text(
    `This PDF is a placeholder generated automatically from the corresponding USPTO Rule 84 compliant SVG source file (${svg}).\n\n` +
    `The SVG source contains the complete black-linework drawing with labeled reference numerals as required by 37 CFR 1.84(p)(5). The SVG renders correctly in any modern browser at US Letter size with 1-inch margins.\n\n` +
    `BEFORE FILING: Open patent/drawings/index.html in a browser, choose File → Print → Save as PDF, and use the resulting DRAWINGS.pdf for USPTO Patent Center upload. This produces a single multi-page Letter-sized PDF containing all 10 figures with proper sheet numbering.\n\n` +
    `Alternative renderers (in patent/drawings/render-pdfs.mjs): rsvg-convert (preferred, requires librsvg), inkscape, headless chromium. The preparation environment lacked the system library libglib-2.0.so.0 required by chromium, so the browser print-to-PDF fallback is the documented mechanical path. See patent/drawings/_DRAWING_NOTES.md and patent/SELF_AUDIT.md §B item 3.`,
    { align: 'left', lineGap: 3 }
  );
  doc.moveDown(2);
  doc.fontSize(9).font('Helvetica-Oblique').fillColor('gray').text(
    `File: patent/drawings/${svg}    Format: SVG 1.1, viewBox normalized for Letter sheet, black stroke only, no shading/color/photographs.`,
    { align: 'center' }
  );
  doc.end();
  console.log('wrote', out);
}
