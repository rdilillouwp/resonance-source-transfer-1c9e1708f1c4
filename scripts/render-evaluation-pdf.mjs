#!/usr/bin/env node
/**
 * Render the evaluation-run output to a downloadable PDF.
 * Usage: node scripts/render-evaluation-pdf.mjs <session_id>
 */
import fs from "node:fs/promises";
import path from "node:path";
import PDFDocument from "pdfkit";
import { createWriteStream } from "node:fs";
import pg from "pg";

const sessionId = parseInt(process.argv[2] || process.env.SESSION_ID || "0", 10);
if (!sessionId) { console.error("Provide session id"); process.exit(2); }

const OUT_DIR = process.env.OUT_DIR || "attached_assets/evaluation-run-895-validation";
await fs.mkdir(OUT_DIR, { recursive: true });

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rows } = await client.query(`
  SELECT id, status, output_status, final_status, publication_state, publication_reason_code,
         current_phase_index, synth_validation_state, last_phase_completed_at,
         standard_output, synthesized_output
  FROM sessions WHERE id = $1`, [sessionId]);
await client.end();

if (rows.length === 0) { console.error(`Session ${sessionId} not found`); process.exit(3); }
const s = rows[0];

const userFacing = s.standard_output && s.standard_output.trim().length > 0
  ? s.standard_output
  : (s.synthesized_output || "(no output)");

await fs.writeFile(path.join(OUT_DIR, "final-public-answer.txt"), userFacing);
if (s.synthesized_output) await fs.writeFile(path.join(OUT_DIR, "synthesized-output.txt"), s.synthesized_output);
await fs.writeFile(path.join(OUT_DIR, "session-summary.json"), JSON.stringify({
  sessionId: s.id, status: s.status, output_status: s.output_status, final_status: s.final_status,
  publication_state: s.publication_state, publication_reason_code: s.publication_reason_code,
  current_phase_index: s.current_phase_index, synth_validation_state: s.synth_validation_state,
  last_phase_completed_at: s.last_phase_completed_at,
  synthesized_output_chars: s.synthesized_output?.length ?? 0,
  standard_output_chars: s.standard_output?.length ?? 0,
}, null, 2));

const OUT_PDF = path.join(OUT_DIR, `RESONANCE-evaluation-session-${sessionId}.pdf`);
const doc = new PDFDocument({ size: "LETTER", margin: 54 });
const stream = createWriteStream(OUT_PDF);
doc.pipe(stream);

doc.font("Helvetica-Bold").fontSize(16).text(`RESONANCE Protocol — Evaluation Run`);
doc.moveDown(0.2);
doc.font("Helvetica").fontSize(10).fillColor("#666")
   .text(`Session ${s.id}  •  Generated ${new Date().toISOString()}`);
doc.moveDown(0.6);

doc.font("Helvetica-Bold").fontSize(11).fillColor("#000").text("Run status");
doc.moveDown(0.2);
doc.font("Helvetica").fontSize(10).fillColor("#222");
const statusLines = [
  ["Status", s.status],
  ["Output status", s.output_status || "—"],
  ["Final status", s.final_status || "—"],
  ["Publication state", s.publication_state || "—"],
  ["Publication reason code", s.publication_reason_code || "—"],
  ["Synthesis validation", s.synth_validation_state || "—"],
  ["Synthesized chars", String(s.synthesized_output?.length ?? 0)],
  ["Public-answer chars", String(s.standard_output?.length ?? 0)],
];
for (const [k, v] of statusLines) doc.text(`${k}: ${v}`);
doc.moveDown(0.8);

doc.font("Helvetica-Bold").fontSize(11).fillColor("#000").text("User prompt");
doc.moveDown(0.2);
doc.font("Helvetica").fontSize(9).fillColor("#333")
   .text(await fs.readFile(".local/evaluation-prompt.txt", "utf8").catch(() => "(prompt not captured — see Task #896)"), { lineGap: 1 });
doc.moveDown(0.8);

doc.addPage();
doc.font("Helvetica-Bold").fontSize(13).fillColor("#000").text("Public answer");
doc.moveDown(0.4);
doc.font("Helvetica").fontSize(10).fillColor("#000").text(userFacing, { align: "left", lineGap: 2 });

if (s.synthesized_output && s.synthesized_output !== userFacing) {
  doc.addPage();
  doc.font("Helvetica-Bold").fontSize(13).text("Internal synthesized output (full draft)");
  doc.moveDown(0.2);
  doc.font("Helvetica-Oblique").fontSize(8).fillColor("#666")
     .text("This is the full synthesizer output before any publication-gate processing.");
  doc.moveDown(0.4);
  doc.font("Helvetica").fontSize(9).fillColor("#000").text(s.synthesized_output, { align: "left", lineGap: 1.5 });
}

doc.end();
await new Promise(r => stream.on("finish", r));
console.log(`[pdf] Wrote ${OUT_PDF}`);
