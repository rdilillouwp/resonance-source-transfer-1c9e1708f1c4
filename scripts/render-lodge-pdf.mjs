#!/usr/bin/env node
import fs from "node:fs/promises";
import PDFDocument from "pdfkit";
import { createWriteStream } from "node:fs";

const TXT = "attached_assets/lodge-west-oaks-review/lodge-west-oaks-resonance-output.txt";
const OUT = "attached_assets/lodge-west-oaks-review/lodge-west-oaks-resonance-output.pdf";

const text = await fs.readFile(TXT, "utf8");
const doc = new PDFDocument({ size: "LETTER", margin: 54 });
const stream = createWriteStream(OUT);
doc.pipe(stream);

doc.font("Helvetica-Bold").fontSize(14)
   .text("Lodge at West Oaks — Synthesized Output (Session 9998)");
doc.moveDown(0.3);
doc.font("Helvetica").fontSize(9).fillColor("#666")
   .text("Source: sessions.synthesized_output (DB)  |  Status: failed (cross-phase referee R6 withhold)  |  Synth length: " + text.length + " chars");
doc.moveDown(0.6);
doc.fillColor("#000").font("Helvetica").fontSize(10).text(text, { align: "left", lineGap: 1 });
doc.moveDown(1);
doc.font("Helvetica-Oblique").fontSize(8).fillColor("#888")
   .text("Note: this output was withheld from public delivery (FPA returned 'Held — recommendation not delivered'). See FINDINGS.md.");
doc.end();

await new Promise(r => stream.on("finish", r));
console.log("[pdf] Wrote", OUT);
