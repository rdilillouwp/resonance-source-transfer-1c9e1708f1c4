#!/usr/bin/env node
// Build a professional, attorney-review-ready combined PDF of the
// .local/patent/ filing package (specification, claims, drawings,
// figures, ADS, CIP audit). Renders five FIGS as SVG.

import { readFile, writeFile, mkdir, rm, stat } from 'fs/promises';
import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const PATENT = path.join(ROOT, '.local/patent');
const OUT_DIR = path.join(ROOT, 'exports');
const TMP = path.join(ROOT, '.tmp_local_patent_pdf');

const CHROMIUM = '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium';

// ---------------------------------------------------------------- markdown

const escHtml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// Protect inline-code spans first (so pipes inside backticks don't break tables),
// then run remaining inline styling, then escape the bits we did NOT protect.
function inlineMd(s) {
  const codes = [];
  const code_token = i => `\u0001CODE${i}\u0002`;
  s = s.replace(/`([^`\n]+)`/g, (_, x) => {
    codes.push(x);
    return code_token(codes.length - 1);
  });
  // bold/italic operate on raw text, then we escape; do bold first.
  // We escape now and then put code (already escaped) back.
  s = escHtml(s);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(\[])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\u0001CODE(\d+)\u0002/g, (_, i) => `<code>${escHtml(codes[+i])}</code>`);
  return s;
}

// Split a table row on '|' but only outside backtick-delimited spans.
function splitTableRow(line) {
  const cols = [];
  let buf = '';
  let inTick = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '`') { inTick = !inTick; buf += c; continue; }
    if (c === '|' && !inTick) { cols.push(buf); buf = ''; continue; }
    buf += c;
  }
  cols.push(buf);
  return cols;
}

function mdToHtml(md) {
  const lines = md.split('\n');
  const out = [];
  let inCode=false, codeBuf=[], inList=null, para=[], tableRows=[];

  const flushPara = () => { if (para.length) { out.push(`<p>${inlineMd(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (inList) { out.push(`</${inList}>`); inList = null; } };
  const flushTable = () => {
    if (!tableRows.length) return;
    const hdr = tableRows[0];
    const sep = tableRows[1] && tableRows[1].every(c => /^\s*:?-+:?\s*$/.test(c));
    const body = sep ? tableRows.slice(2) : tableRows.slice(1);
    // Heuristic: 3-col Ref/Component/Description tables get explicit column widths.
    const isRefTable = hdr.length === 3 && /^Ref\.?$/i.test(hdr[0].trim());
    const tableClass = isRefTable ? 'reftable' : 'gentable';
    out.push(`<table class="${tableClass}">`);
    if (isRefTable) {
      out.push('<colgroup><col class="c-ref"/><col class="c-comp"/><col class="c-desc"/></colgroup>');
    } else if (hdr.length === 2) {
      out.push('<colgroup><col class="c-key"/><col class="c-val"/></colgroup>');
    }
    out.push('<thead><tr>' + hdr.map(c => `<th>${inlineMd(c.trim())}</th>`).join('') + '</tr></thead>');
    out.push('<tbody>');
    for (const r of body) {
      // Pad short rows to header width
      while (r.length < hdr.length) r.push('');
      out.push('<tr>' + r.slice(0, hdr.length).map(c => `<td>${inlineMd(c.trim())}</td>`).join('') + '</tr>');
    }
    out.push('</tbody></table>');
    tableRows = [];
  };

  for (const ln of lines) {
    if (/^```/.test(ln)) {
      flushPara(); flushList(); flushTable();
      if (inCode) { out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`); codeBuf = []; inCode = false; }
      else inCode = true;
      continue;
    }
    if (inCode) { codeBuf.push(ln); continue; }
    if (/^\s*\|.*\|\s*$/.test(ln)) {
      flushPara(); flushList();
      const cells = splitTableRow(ln.trim().replace(/^\|/, '').replace(/\|$/, ''));
      tableRows.push(cells);
      continue;
    } else if (tableRows.length) flushTable();
    if (!ln.trim()) { flushPara(); flushList(); continue; }
    const h = ln.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flushPara(); flushList(); out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`); continue; }
    if (/^\s*[-*+]\s+/.test(ln)) {
      flushPara();
      if (inList !== 'ul') { flushList(); out.push('<ul>'); inList = 'ul'; }
      out.push(`<li>${inlineMd(ln.replace(/^\s*[-*+]\s+/, ''))}</li>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(ln)) {
      flushPara();
      if (inList !== 'ol') { flushList(); out.push('<ol>'); inList = 'ol'; }
      out.push(`<li>${inlineMd(ln.replace(/^\s*\d+\.\s+/, ''))}</li>`);
      continue;
    }
    if (/^\s*>\s?/.test(ln)) { flushPara(); flushList(); out.push(`<blockquote>${inlineMd(ln.replace(/^\s*>\s?/, ''))}</blockquote>`); continue; }
    if (/^[-_*]{3,}\s*$/.test(ln)) { flushPara(); flushList(); out.push('<hr/>'); continue; }
    para.push(ln);
  }
  flushPara(); flushList(); flushTable();
  if (inCode) out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`);
  return out.join('\n');
}

// ---------------------------------------------------------------- CSS

const CSS = `
@page { size: Letter; margin: 1in 1in 1in 1in; }
@page :first { margin: 1in 1in 1in 1in; }
html, body { font-family: "Times New Roman", Times, serif; font-size: 11.5pt; line-height: 1.55; color: #000; }
body { margin: 0; padding: 0; }
h1 { font-size: 18pt; margin: 0 0 12pt; page-break-after: avoid; font-weight: bold; }
h2 { font-size: 14pt; margin: 18pt 0 8pt; page-break-after: avoid; font-weight: bold; }
h3 { font-size: 12.5pt; margin: 14pt 0 6pt; page-break-after: avoid; font-weight: bold; }
h4 { font-size: 11.5pt; margin: 10pt 0 4pt; page-break-after: avoid; font-weight: bold; font-style: italic; }
h5, h6 { font-size: 11pt; margin: 8pt 0 4pt; page-break-after: avoid; font-weight: bold; }
p  { margin: 0 0 8pt; orphans: 3; widows: 3; text-align: justify; }
ul, ol { margin: 0 0 10pt 28pt; padding: 0; }
li { margin: 0 0 4pt; }

code {
  font-family: "DejaVu Sans Mono", "Courier New", monospace;
  font-size: 9.5pt;
  background: #f3f3f3;
  padding: 0.5pt 3pt;
  border-radius: 2px;
  /* Allow wrap at safe places; do NOT use word-break: break-all (causes letter-per-line) */
  overflow-wrap: break-word;
}
pre {
  font-family: "DejaVu Sans Mono", "Courier New", monospace;
  font-size: 9pt; line-height: 1.4;
  background: #f7f7f7; border: 1px solid #ddd; padding: 8pt;
  white-space: pre-wrap; overflow-wrap: break-word;
  page-break-inside: auto; margin: 0 0 10pt;
}
pre code { background: none; padding: 0; font-size: inherit; }

/* Tables: auto layout (let columns size to content). Constrain only the
   reference tables so the description column gets the room. Never use
   word-break: anywhere/break-all -- that breaks every letter onto its own
   line for narrow columns. */
table {
  border-collapse: collapse;
  margin: 6pt 0 12pt;
  font-size: 10.5pt;
  page-break-inside: auto;
  table-layout: auto;
  width: 100%;
}
th, td {
  border: 0.6pt solid #444;
  padding: 4pt 6pt;
  text-align: left;
  vertical-align: top;
  overflow-wrap: break-word;
  hyphens: auto;
}
th { background: #ececec; font-weight: bold; }
tr { page-break-inside: avoid; }

table.reftable { table-layout: fixed; }
table.reftable col.c-ref  { width: 8%; }
table.reftable col.c-comp { width: 26%; }
table.reftable col.c-desc { width: 66%; }

table.gentable { table-layout: auto; }
table.gentable col.c-key { width: 32%; }
table.gentable col.c-val { width: 68%; }

blockquote { border-left: 2pt solid #888; padding: 4pt 12pt; margin: 0 0 10pt; color: #222; font-style: italic; }
hr { border: none; border-top: 0.5pt solid #888; margin: 14pt 0; }
a { color: #000; text-decoration: underline; word-break: break-all; }

/* Title page */
.title-page { text-align: center; padding: 1.4in 0 0.3in; }
.title-page .markline { width: 60%; margin: 0 auto; border-top: 1pt solid #000; padding-top: 18pt; }
.title-page h1 { font-size: 22pt; margin: 0 0 8pt; line-height: 1.25; }
.title-page .sub { font-size: 12.5pt; margin: 6pt 0; font-style: italic; }
.title-page .meta { margin-top: 0.4in; font-size: 11pt; line-height: 1.7; }
.title-page .meta strong { letter-spacing: 0.02em; }

/* TOC */
.toc h2 { margin-top: 0; }
.toc table { font-size: 11pt; }
.toc td.t-num { width: 6%; }
.toc td.t-title { width: 78%; }
.toc td.t-pg { width: 16%; text-align: right; }

/* Per-section header strip */
.doc-header {
  border-bottom: 0.5pt solid #888;
  padding-bottom: 4pt; margin-bottom: 16pt;
  font-size: 9.5pt; color: #444;
  text-transform: uppercase; letter-spacing: 0.08em;
  display: flex; justify-content: space-between;
}

/* Figure pages — keep title + SVG together, one figure per printed page */
.fig-page { text-align: center; page-break-inside: avoid; }
.fig-page + .fig-page { page-break-before: always; }
.fig-title { font-size: 14pt; font-weight: bold; margin: 0 0 4pt; }
.fig-sub  { font-size: 10.5pt; font-style: italic; color: #333; margin: 0 0 8pt; }
.fig-svg  { display: block; margin: 0 auto; max-width: 6.4in; }
/* Cap SVG height so doc-header + title + svg all fit on one Letter page */
.fig-svg svg { width: 100%; height: auto; max-height: 7.4in; }
`;

const wrapHtml = body =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;

// ---------------------------------------------------------------- SVG figures

// SVG canvas. 720x880 in user units; scaled by CSS to fit page width.
const SVG_W = 720;
const SVG_H = 880;

// Emit no width/height attributes so the SVG scales to its CSS box.
const svgHeader = (w = SVG_W, h = SVG_H) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" font-family="Times New Roman, Times, serif" font-size="11" style="width:100%; height:auto; max-height:8.2in; display:block;">`;

// Approx average glyph width in pt for given font size in Times.
const approxTextWidth = (s, fs) => String(s).length * fs * 0.52;

// Render text fitted into a given pixel width. If too wide, force-shrink with
// SVG textLength + lengthAdjust so it never overflows the box.
function fitText(x, y, w, fs, s, opts = {}) {
  const bold = opts.bold ? ' font-weight="bold"' : '';
  const italic = opts.italic ? ' font-style="italic"' : '';
  const anchor = opts.anchor || 'middle';
  const est = approxTextWidth(s, fs);
  const limit = w - 4; // tiny inner padding
  if (est <= limit || !w) {
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${fs}"${bold}${italic}>${escHtml(s)}</text>`;
  }
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${fs}" textLength="${limit}" lengthAdjust="spacingAndGlyphs"${bold}${italic}>${escHtml(s)}</text>`;
}

const box = (x, y, w, h, label, opts = {}) => {
  const fill = opts.fill || 'white';
  const stroke = opts.stroke || '#000';
  const sw = opts.sw || 1;
  const fs = opts.fs || 11;
  const bold = !!opts.bold;
  const lines = (Array.isArray(label) ? label : [label]).filter(Boolean);
  const lh = fs + 2;
  const totalH = lines.length * lh;
  const startY = y + h / 2 - totalH / 2 + fs;
  const text = lines.map((ln, i) =>
    fitText(x + w / 2, startY + i * lh, w, fs, ln, { bold })
  ).join('');
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>${text}`;
};

const lblBox = (x, y, w, h, ref, name, opts = {}) =>
  box(x, y, w, h, [`(${ref})`, name], { ...opts, fs: opts.fs || 10 });

const arrow = (x1, y1, x2, y2, label = '', opts = {}) => {
  const stroke = opts.stroke || '#000';
  const sw = opts.sw || 1.2;
  const dash = opts.dash ? `stroke-dasharray="4 3"` : '';
  const lbl = label
    ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 4}" text-anchor="middle" font-size="9" font-style="italic">${escHtml(label)}</text>`
    : '';
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}" marker-end="url(#arr)" ${dash}/>${lbl}`;
};

const arrowDefs = `
<defs>
  <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
    <path d="M0,0 L10,5 L0,10 z" fill="#000"/>
  </marker>
</defs>`;

// No bottom-of-figure caption inside the SVG — the page already shows it.
const figLabel = () => '';

// ---------------- FIG. 1 — System Architecture
function svgFig1() {
  const W = SVG_W, H = SVG_H;
  const colW = 200;
  const gen = { x: 30, y: 80, w: colW, h: H - 200 };
  const enf = { x: 260, y: 80, w: colW, h: H - 200 };
  const prj = { x: 490, y: 80, w: colW, h: H - 200 };
  let out = svgHeader();
  out += arrowDefs;
  out += `<text x="${W/2}" y="38" text-anchor="middle" font-size="14" font-weight="bold">System Architecture &mdash; Three-Layer Output Governance</text>`;
  out += `<text x="${W/2}" y="58" text-anchor="middle" font-size="10" font-style="italic">Generation Layer / Deterministic Enforcement Layer / Projection Layer</text>`;

  // Big column boxes
  out += box(gen.x, gen.y, gen.w, gen.h, '', { stroke: '#222', sw: 1 });
  out += box(enf.x, enf.y, enf.w, enf.h, '', { stroke: '#222', sw: 1 });
  out += box(prj.x, prj.y, prj.w, prj.h, '', { stroke: '#222', sw: 1 });
  out += `<text x="${gen.x + gen.w/2}" y="${gen.y + 18}" text-anchor="middle" font-size="11" font-weight="bold">GENERATION LAYER</text>`;
  out += `<text x="${enf.x + enf.w/2}" y="${enf.y + 18}" text-anchor="middle" font-size="11" font-weight="bold">DETERMINISTIC ENFORCEMENT LAYER</text>`;
  out += `<text x="${prj.x + prj.w/2}" y="${prj.y + 18}" text-anchor="middle" font-size="11" font-weight="bold">PROJECTION LAYER</text>`;

  // Generation
  out += lblBox(gen.x + 20, gen.y + 40, 160, 36, 100, 'Generation Layer (any producer)');
  out += lblBox(gen.x + 20, gen.y + 90, 160, 30, 102, 'LLM provider (embodiment)', { fs: 9 });
  out += lblBox(gen.x + 20, gen.y + 130, 160, 30, 104, 'Multi-phase pipeline (RESONANCE)', { fs: 9 });
  out += `<text x="${gen.x + gen.w/2}" y="${gen.y + 200}" text-anchor="middle" font-size="9" font-style="italic">candidate output +</text>`;
  out += `<text x="${gen.x + gen.w/2}" y="${gen.y + 212}" text-anchor="middle" font-size="9" font-style="italic">structured signals (110)</text>`;

  // Enforcement
  out += lblBox(enf.x + 20, enf.y + 40, 160, 36, 130, 'Pure resolver (FIG. 2)');
  out += lblBox(enf.x + 20, enf.y + 90, 160, 30, 140, 'Single envelope constructor');
  out += lblBox(enf.x + 20, enf.y + 130, 160, 36, 150, 'Single authorized writer', { bold: true });
  out += lblBox(enf.x + 20, enf.y + 180, 160, 26, 152, 'Four orthogonal asserts', { fs: 9 });
  out += lblBox(enf.x + 20, enf.y + 215, 160, 26, 154, 'Build-time uniqueness check', { fs: 9 });
  out += lblBox(enf.x + 20, enf.y + 260, 160, 50, 160, 'Authoritative Release-State Record', { bold: true });
  out += lblBox(enf.x + 20, enf.y + 320, 160, 26, 162, 'Transactional substrate', { fs: 9 });
  out += lblBox(enf.x + 20, enf.y + 365, 160, 36, 195, 'Background recovery workers');

  // Projection
  out += lblBox(prj.x + 20, prj.y + 40, 160, 36, 172, 'Single shared coercion site', { bold: true });
  out += lblBox(prj.x + 20, prj.y + 90, 160, 26, 174, 'Typed unknown-value sentinel', { fs: 9 });
  out += lblBox(prj.x + 20, prj.y + 130, 160, 26, 180, 'Live-view surface', { fs: 9 });
  out += lblBox(prj.x + 20, prj.y + 165, 160, 26, 182, 'Polling-status surface', { fs: 9 });
  out += lblBox(prj.x + 20, prj.y + 200, 160, 26, 184, 'Structured-artifact surface', { fs: 9 });
  out += lblBox(prj.x + 20, prj.y + 235, 160, 26, 186, 'Plain-text export surface', { fs: 9 });
  out += lblBox(prj.x + 20, prj.y + 270, 160, 26, 188, 'Binary-document export surface', { fs: 9 });
  out += lblBox(prj.x + 20, prj.y + 320, 160, 36, 190, 'Single shared output-integrity function (FIG. 4)', { fs: 9, bold: true });

  // Arrows
  out += arrow(gen.x + gen.w, gen.y + 158, enf.x, enf.y + 58, '110');
  out += arrow(enf.x + enf.w, enf.y + 285, prj.x, prj.y + 58);
  out += arrow(enf.x + 100, enf.y + 393, enf.x + 100, enf.y + 165, '', { dash: true });

  out += figLabel(1, 'Three-Layer Output Governance Architecture');
  out += '</svg>';
  return out;
}

// ---------------- FIG. 2 — Resolver Pipeline
function svgFig2() {
  const W = SVG_W, H = SVG_H;
  const cx = 250;
  let y = 70;
  const step = 50;
  let out = svgHeader();
  out += arrowDefs;
  out += `<text x="${W/2}" y="38" text-anchor="middle" font-size="14" font-weight="bold">Terminal Outcome Resolution Pipeline</text>`;
  out += `<text x="${W/2}" y="58" text-anchor="middle" font-size="10" font-style="italic">Pure precedence-ordered classifier (resolveTerminalOutcome)</text>`;

  const rungs = [
    [200, 'Resolver entry'],
    [210, 'Rung 1 — Runtime-failure short-circuit'],
    [215, 'Rung 2 — Hard-safety short-circuit'],
    [220, 'Rung 3 — Structural classification (calls 222)'],
    [225, 'Rung 4 — Empty/invalid candidate'],
    [230, 'Rung 5 — Clarification request'],
    [235, 'Rung 6 — Defensive empty after sanitization'],
    [240, 'Rung 7 — Blocking validators (withhold)'],
    [245, 'Rung 8 — Blocking validators (downgrade)'],
    [250, 'Rung 9 — Trust degradation'],
    [255, 'Rung 10 — Cross-phase contradiction'],
    [260, 'Rung 11 — Partial grounding'],
    [265, 'Rung 12 — Affirmed-release tail (certified)'],
    [270, 'Single envelope constructor (140)'],
    [290, 'Resolver exit — typed validated-release record → 150'],
  ];
  const positions = [];
  rungs.forEach(([ref, label], i) => {
    out += lblBox(cx - 145, y, 290, 38, ref, label);
    positions.push(y);
    if (i < rungs.length - 1) {
      out += arrow(cx, y + 38, cx, y + step - 1);
    }
    y += step;
  });
  // Side: classifier 222 + escape hatch 280
  out += lblBox(cx + 175, positions[3] - 5, 200, 48, 222, 'classifySourceAnswer (uses 190)');
  out += `<line x1="${cx + 145}" y1="${positions[3] + 19}" x2="${cx + 175}" y2="${positions[3] + 19}" stroke="#000" stroke-width="1"/>`;

  out += lblBox(cx + 175, positions[13] - 8, 200, 48, 280, 'buildFailureEnvelopeOutcome (escape hatch)');
  out += `<line x1="${cx + 145}" y1="${positions[13] + 16}" x2="${cx + 175}" y2="${positions[13] + 16}" stroke="#000" stroke-width="1" stroke-dasharray="3 2"/>`;

  out += figLabel(2, 'Pure Precedence-Ordered Classifier');
  out += '</svg>';
  return out;
}

// ---------------- FIG. 3 — Cross-Surface Consistency Enforcement
function svgFig3() {
  const W = SVG_W, H = SVG_H;
  let out = svgHeader();
  out += arrowDefs;
  out += `<text x="${W/2}" y="38" text-anchor="middle" font-size="14" font-weight="bold">Cross-Surface Consistency Enforcement</text>`;
  out += `<text x="${W/2}" y="58" text-anchor="middle" font-size="10" font-style="italic">All surfaces read the authoritative record through the single shared coercion site</text>`;

  // center: authoritative record with three field boxes
  const cx = 360, cy = 250;
  out += lblBox(cx - 130, cy - 60, 260, 110, 300, 'Authoritative Release-State Record', { bold: true });
  out += `<rect x="${cx - 120}" y="${cy - 30}" width="240" height="22" fill="white" stroke="#444"/>`;
  out += `<text x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="9">(310) authoritative release-state field</text>`;
  out += `<rect x="${cx - 120}" y="${cy - 4}" width="240" height="22" fill="white" stroke="#444"/>`;
  out += `<text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="9">(312) closed-vocabulary release-reason field</text>`;
  out += `<rect x="${cx - 120}" y="${cy + 22}" width="240" height="22" fill="white" stroke="#444"/>`;
  out += `<text x="${cx}" y="${cy + 38}" text-anchor="middle" font-size="9">(314) embedded mirror-payload field</text>`;

  // coercion site below
  const sy = 420;
  out += lblBox(cx - 150, sy, 300, 50, 320, 'Single shared coercion site (mapColumnToCanonicalPublicationState)', { bold: true, fs: 10 });
  // arrow record -> coercion
  out += arrow(cx, cy + 60, cx, sy);
  // closed enum + sentinel
  out += lblBox(cx - 290, sy + 70, 180, 36, 322, 'Closed enumeration {certified, advisory, withheld, failed}', { fs: 9 });
  out += lblBox(cx - 90, sy + 70, 180, 36, 324, 'Typed sentinel "unknown" (not in 322)', { fs: 9 });
  out += lblBox(cx + 110, sy + 70, 180, 36, 326, 'Legacy alias mapping → advisory', { fs: 9 });
  out += arrow(cx - 110, sy + 50, cx - 200, sy + 70);
  out += arrow(cx, sy + 50, cx, sy + 70);
  out += arrow(cx + 110, sy + 50, cx + 200, sy + 70);

  // Five surfaces along bottom
  const surfaces = [
    [340, 'Live-view surface'],
    [342, 'Polling-status surface'],
    [344, 'Structured-artifact surface'],
    [346, 'Plain-text export surface'],
    [348, 'Binary-document export surface'],
  ];
  const sy2 = sy + 130;
  const sw = 130, gap = 10;
  const totalW = surfaces.length * sw + (surfaces.length - 1) * gap;
  const startX = (W - totalW) / 2;
  surfaces.forEach(([ref, name], i) => {
    const x = startX + i * (sw + gap);
    out += lblBox(x, sy2, sw, 50, ref, name, { fs: 9 });
    out += arrow(cx + (i - 2) * 80, sy + 50 + 60, x + sw / 2, sy2);
  });

  // Also: 350 banner helper, 360 defense-in-depth note
  out += lblBox(40, 90, 200, 44, 350, 'Banner helper (derivePublicationStateView): falls back to safer state for any value not in 322', { fs: 9 });
  out += lblBox(W - 240, 90, 200, 44, 360, 'Defense-in-depth: every visible string at every surface is also run through 190 (FIG. 4)', { fs: 9 });

  // Bimodal projector inset (moved up + narrower so it does not overlap 320)
  out += lblBox(20, sy - 90, 180, 50, 330, 'Bimodal projector (332 typed / 334 legacy / 336 column-wins)', { fs: 9 });
  out += `<line x1="${200}" y1="${sy - 65}" x2="${cx - 150}" y2="${sy + 25}" stroke="#444" stroke-width="0.8" stroke-dasharray="3 2"/>`;

  out += figLabel(3, 'Cross-Surface Consistency via the Single Shared Coercion Site');
  out += '</svg>';
  return out;
}

// ---------------- FIG. 4 — Multi-Boundary Output Integrity
function svgFig4() {
  const W = SVG_W, H = SVG_H;
  let out = svgHeader();
  out += arrowDefs;
  out += `<text x="${W/2}" y="38" text-anchor="middle" font-size="14" font-weight="bold">Multi-Boundary Output Integrity Enforcement</text>`;
  out += `<text x="${W/2}" y="58" text-anchor="middle" font-size="10" font-style="italic">A single shared output-integrity function invoked at three independent boundaries on every release path</text>`;

  // Center: 400 with sub-components. Title spans two lines so it fits inside.
  const cx = 360, cy = 380;
  const fr = { x: cx - 200, y: cy - 130, w: 400, h: 280 };
  out += `<rect x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}" fill="white" stroke="#000" stroke-width="1"/>`;
  out += `<text x="${cx}" y="${fr.y + 18}" text-anchor="middle" font-size="11" font-weight="bold">(400) Single shared output-integrity function</text>`;
  out += `<text x="${cx}" y="${fr.y + 32}" text-anchor="middle" font-size="9" font-style="italic">sanitizePublicOutput + validateAndRepairPublicAnswer</text>`;
  // Sub-components inside
  out += lblBox(cx - 185, cy - 90, 180, 28, 410, 'Block-marker stripper', { fs: 9 });
  out += lblBox(cx - 185, cy - 55, 180, 28, 412, 'Whitespace collapse + trim', { fs: 9 });
  out += lblBox(cx - 185, cy - 20, 180, 28, 414, 'sanitizeRecordStrings', { fs: 9 });
  out += lblBox(cx - 185, cy + 15, 180, 28, 480, 'Idempotence property', { fs: 9 });

  out += lblBox(cx + 5, cy - 90, 180, 28, 420, 'Corruption-repair pipeline', { fs: 9, bold: true });
  out += lblBox(cx + 5, cy - 55, 180, 28, 422, 'Framing-token stripper', { fs: 9 });
  out += lblBox(cx + 5, cy - 20, 180, 28, 424, 'U+FFFD replacement-char stripper', { fs: 9 });
  out += lblBox(cx + 5, cy + 15, 180, 28, 426, 'Control-character stripper', { fs: 9 });
  out += lblBox(cx + 5, cy + 50, 180, 28, 428, 'Safe-boundary trim (≥120 chars)', { fs: 9 });
  out += lblBox(cx + 5, cy + 85, 180, 28, 430, 'Fixed corruption advisory', { fs: 9 });

  // Three boundaries around the perimeter, each with arrow into 400
  // Boundary 1 — Classifier
  out += lblBox(40, 100, 200, 44, 440, 'Boundary 1 — Classifier (inside 222 of FIG. 2)', { bold: true, fs: 10 });
  out += arrow(140, 144, cx - 50, cy - 130);

  // Boundary 2 — On-surface render
  out += lblBox(W - 240, 100, 200, 44, 450, 'Boundary 2 — On-surface render (every surface in FIG. 3)', { bold: true, fs: 10 });
  out += arrow(W - 140, 144, cx + 50, cy - 130);

  // Boundary 3 — Export
  out += lblBox((W - 200) / 2, H - 220, 200, 44, 460, 'Boundary 3 — Export (sanitizeArtifactDocument, FIG. 5)', { bold: true, fs: 10 });
  out += arrow(W / 2, H - 220, cx, cy + 150);

  // Defense-in-depth
  out += lblBox(40, H - 220, 200, 44, 470, 'Defense-in-depth invocation at writer 150 (FIG. 1)', { fs: 9 });

  out += figLabel(4, 'Single Shared Output-Integrity Function at Three Independent Boundaries');
  out += '</svg>';
  return out;
}

// ---------------- FIG. 5 — Artifact and Export Protection
function svgFig5() {
  const W = SVG_W, H = SVG_H;
  let out = svgHeader();
  out += arrowDefs;
  out += `<text x="${W/2}" y="38" text-anchor="middle" font-size="14" font-weight="bold">Artifact and Export Protection</text>`;
  out += `<text x="${W/2}" y="58" text-anchor="middle" font-size="10" font-style="italic">Typed six-section artifact contract, contract-validator feedback loop, and sanitized export pipelines</text>`;

  // Left: Typed artifact document with 6 sections
  out += lblBox(40, 100, 240, 360, 500, 'Typed artifact document (ArtifactDocument)', { bold: true, fs: 10 });
  const sects = [
    [510, 'Section 1: Executive Verdict'],
    [512, 'Section 2: Confidence and Trust'],
    [514, 'Section 3: Core Answer'],
    [516, 'Section 4: Decision-Action Guidance'],
    [518, 'Section 5: Supporting Proof'],
    [520, 'Section 6: Export (metadata footer)'],
  ];
  sects.forEach(([ref, name], i) => {
    out += lblBox(55, 140 + i * 50, 210, 38, ref, name, { fs: 9 });
  });

  // Validator
  out += lblBox(330, 110, 200, 60, 530, 'Contract validator (validateArtifact)', { bold: true, fs: 10 });
  out += arrow(280, 130, 330, 130);

  // Coercion flags
  out += lblBox(560, 90, 130, 36, 532, 'forceAdvisory', { fs: 9 });
  out += lblBox(560, 140, 130, 36, 534, 'forceWithhold', { fs: 9 });
  out += arrow(530, 130, 560, 108);
  out += arrow(530, 150, 560, 158);

  // Resolver feedback loop
  out += lblBox(330, 200, 360, 44, 540, 'Resolver feedback loop → blocking validators of FIG. 2', { bold: true, fs: 9 });
  out += arrow(625, 126, 600, 200);
  out += arrow(625, 176, 600, 200);

  // Export sanitizer
  out += lblBox(330, 290, 360, 50, 550, 'Export sanitizer (sanitizeArtifactDocument; invokes 400 of FIG. 4 — Boundary 460)', { bold: true, fs: 10 });
  out += arrow(280, 240, 330, 315);

  // Renderers
  out += lblBox(330, 370, 170, 44, 560, 'Plain-text renderer (renderArtifactAsText)', { fs: 9 });
  out += lblBox(520, 370, 170, 44, 562, 'Binary-document renderer (renderArtifactAsPdf)', { fs: 9 });
  out += arrow(415, 340, 415, 370);
  out += arrow(605, 340, 605, 370);

  // Bytes
  out += lblBox(330, 440, 170, 38, 570, 'Plain-text export bytes (→ 186)', { fs: 9 });
  out += lblBox(520, 440, 170, 38, 572, 'Binary-document export bytes (→ 188)', { fs: 9 });
  out += arrow(415, 414, 415, 440);
  out += arrow(605, 414, 605, 440);

  // Label table
  out += lblBox(330, 510, 360, 44, 580, 'Locked PUBLICATION_STATE_LABEL table (used by 560 and 562)', { fs: 9 });

  out += figLabel(5, 'Typed Artifact Contract with Sanitized Export Pipelines');
  out += '</svg>';
  return out;
}

// ---------------------------------------------------------------- pages

function coverHtml(toc) {
  const date = new Date().toISOString().slice(0, 10);
  const items = toc.map((t, i) => `
    <tr>
      <td class="t-num">${i + 1}.</td>
      <td class="t-title">${escHtml(t)}</td>
      <td class="t-pg"></td>
    </tr>`).join('');
  return `
    <section class="title-page">
      <div style="font-size:11pt; letter-spacing:0.18em; text-transform:uppercase;">United States Patent and Trademark Office</div>
      <div style="font-size:11pt; margin-top:4pt;">Non-Provisional Utility Patent Application</div>
      <div class="markline"></div>
      <h1>System and Method for Deterministic AI Output Integrity, Multi-Surface Consistency Enforcement, and Structured Decision-State Publication</h1>
      <div class="sub">Combined Filing Package for Counsel Review</div>
      <div class="meta">
        <div><strong>Claims priority under 35 U.S.C. § 119(e) to</strong></div>
        <div>U.S. Provisional Application No. 63/804,085, filed May 12, 2025</div>
        <div style="margin-top:18pt;"><strong>Claims:</strong> 39 (3 independent &middot; 36 dependent)</div>
        <div><strong>Drawings:</strong> Five sheets (FIGS. 1–5)</div>
        <div><strong>Inventor / Applicant Status:</strong> Pro Se &mdash; Micro Entity (per ADS placeholders)</div>
        <div style="margin-top:24pt; font-size:10pt; color:#444;">Compiled ${date} from <code>.local/patent/</code> source artifacts.</div>
      </div>
    </section>
    <section style="page-break-before: always;" class="toc">
      <h2>Table of Contents</h2>
      <table class="gentable" style="width:100%;">
        <colgroup><col style="width:8%"/><col style="width:78%"/><col style="width:14%"/></colgroup>
        <thead><tr><th>#</th><th>Section</th><th>Source</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>Abstract</td><td><code>ABSTRACT.md</code></td></tr>
          <tr><td>2</td><td>Patent Specification (Title, Cross-Reference, Field, Background, Summary, Brief Description of the Drawings, Detailed Description, What Is Not Claimed, Alternative Embodiments)</td><td><code>PATENT_SPECIFICATION.md</code></td></tr>
          <tr><td>3</td><td>Claims (3 independent + 36 dependent = 39 total)</td><td><code>CLAIMS.md</code></td></tr>
          <tr><td>4</td><td>Drawings — Numbered Component Descriptions, FIGS. 1–5</td><td><code>DRAWINGS.md</code></td></tr>
          <tr><td>5</td><td>Formal Drawings — FIGS. 1–5 (one figure per sheet)</td><td>generated</td></tr>
          <tr><td>6</td><td>Application Data Sheet (ADS) — equivalent to USPTO PTO/AIA/14</td><td><code>APPLICATION_DATA_SHEET.md</code></td></tr>
          <tr><td>7</td><td>Filing Forms Checklist (counsel-prepared)</td><td>generated</td></tr>
          <tr><td>8</td><td>CIP Readiness Audit (engineering assessment; counsel review required)</td><td><code>CIP_READINESS_AUDIT.md</code></td></tr>
        </tbody>
      </table>
      <p style="margin-top:24pt; font-size:10pt; color:#444; text-align:left;">
        <strong>Notice to counsel.</strong> This package is a combined render of engineering source artifacts.
        The Application Data Sheet contains <em>[TO BE COMPLETED]</em> placeholders for inventor identity,
        residence, mailing address, and assignee — these must be supplied before filing. The accompanying
        <em>Filing Forms Checklist</em> (Section 7) enumerates the additional USPTO forms required at filing
        (Inventor's Oath/Declaration AIA/01, Micro Entity Certification SB/15A, Information Disclosure
        Statement SB/08, fee transmittal). Drawing sheets in Section 5 are illustrative renders generated
        from the numbered component descriptions in Section 4 and may be re-drafted in formal CAD by the
        prosecuting attorney prior to filing.
      </p>
    </section>
  `;
}

function docHeader(title, source) {
  return `<div class="doc-header"><span>${escHtml(title)}</span><span>${escHtml(source || '')}</span></div>`;
}

function figurePages() {
  const figs = [
    { n: 1, title: 'System Architecture', svg: svgFig1() },
    { n: 2, title: 'Terminal Outcome Resolution Pipeline', svg: svgFig2() },
    { n: 3, title: 'Cross-Surface Consistency Enforcement', svg: svgFig3() },
    { n: 4, title: 'Multi-Boundary Output Integrity', svg: svgFig4() },
    { n: 5, title: 'Artifact and Export Protection', svg: svgFig5() },
  ];
  return figs.map(f => `<section class="fig-page">
      <div class="fig-title">FIG. ${f.n}</div>
      <div class="fig-sub">${escHtml(f.title)}</div>
      <div class="fig-svg">${f.svg}</div>
    </section>`).join('');
}

const FILING_FORMS_CHECKLIST = `
# FILING FORMS CHECKLIST

*Forms enumerated below are standard USPTO documents that the prosecuting
attorney will prepare and file alongside the substantive specification,
claims, abstract, drawings, and ADS contained in this package. They are
intentionally not pre-completed here because each requires verified
inventor identity, signature, and date-of-execution data that must be
supplied by the applicant of record.*

## Required Filing Documents (in this package)

| # | Document | Source in this package | Status |
|---|----------|------------------------|--------|
| A | Specification (with title, cross-reference, field, background, summary, brief description of the drawings, detailed description, claims, abstract) | Sections 1, 2, 3 | Ready for counsel review |
| B | Drawings (formal) | Sections 4, 5 | Illustrative renders included; counsel may redraft in CAD |
| C | Application Data Sheet (PTO/AIA/14) | Section 6 | Inventor / address fields require completion |

## Additional USPTO Forms (counsel-prepared at filing)

| # | Form | USPTO designation | Purpose | Notes |
|---|------|-------------------|---------|-------|
| D | Inventor's Oath or Declaration | PTO/AIA/01 (or SB/01 paper) | Each inventor declares inventorship and acknowledges duty of disclosure | One per inventor; signed under 37 CFR 1.63 |
| E | Application Transmittal (electronic via Patent Center) | EFS-Web / Patent Center workflow | Transmittal of the application papers | Electronic filing recommended for non-provisionals |
| F | Fee Transmittal | PTO/SB/17 (paper) or Patent Center fee module | Calculate basic filing, search, examination, and excess-claims fees | This package contains 39 claims (3 independent, 36 dependent); excess-claim fees apply if filed under standard or small entity at >20 total claims and >3 independent |
| G | Micro Entity Certification | PTO/SB/15A (gross-income basis) or PTO/SB/15B (institution of higher education basis) | Reduces filing/search/examination/issue/maintenance fees by 80% | Inventor must satisfy the four conditions of 37 CFR 1.29 |
| H | Information Disclosure Statement (IDS) | PTO/SB/08a (and/or 08b) | Cite known prior art to the Office | File concurrently or within three months of filing date to avoid 1.97(c) fee |
| I | Power of Attorney (if applicable) | PTO/AIA/82 | Designate prosecuting attorney(s) of record | Optional; pro se applicants can file without |

## Recommended Order of Filing (Patent Center)

1. Application Data Sheet (PTO/AIA/14) — establishes priority claim, inventor names, applicant.
2. Specification (single PDF: title → abstract → background → summary → brief description of the drawings → detailed description → claims → abstract again at end is redundant; abstract is filed separately).
3. Claims (paginated, beginning on a separate page).
4. Drawings (one figure per sheet; portrait orientation; black ink; minimum margins per 37 CFR 1.84).
5. Abstract (separate sheet, ≤150 words; this package's abstract is compliant by length).
6. Inventor's Oath/Declaration (one per inventor) — may be deferred to before issuance under 35 USC 115(f) but recommended at filing.
7. IDS — concurrent with filing if known references exist.
8. Micro Entity Certification or Small Entity Status statement.
9. Fee payment via Patent Center.

## Open Items Requiring Counsel Confirmation

- **Inventor identity and order.** ADS Section 2 carries placeholders.
- **Assignee, if any.** ADS Section 4 carries placeholders.
- **Domestic / foreign priority chain.** Spec [0001] cites Provisional 63/804,085 (May 12, 2025) and a related parent utility application of record at \`patent/specification/specification.txt\` (April 15, 2026). Counsel should confirm whether this filing is being prosecuted as a continuation-in-part of the parent and verify the priority chain on the ADS.
- **Entity status election.** Micro vs. small vs. standard entity — fee discount eligibility per 37 CFR 1.29 / 1.27.
- **Power of attorney.** Designate the prosecuting attorney on PTO/AIA/82, or proceed pro se.
- **Drawing format.** Section 5 figures are SVG renders generated from the numbered component descriptions in Section 4; counsel may elect to file as-is, refine in draw.io / Figma per \`FIGURES_INSTRUCTIONS.md\`, or re-draft in formal CAD prior to filing.
- **CIP analysis.** See Section 8 (CIP Readiness Audit). Counsel should verify the engineering classification of each claim before electing the priority benefit.
`;

// ---------------------------------------------------------------- main

async function renderToPdf(browser, html, outPath) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({
    path: outPath,
    format: 'Letter',
    printBackground: true,
    margin: { top: '1in', bottom: '1in', left: '1in', right: '1in' },
    preferCSSPageSize: true,
  });
  await ctx.close();
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  await rm(TMP, { recursive: true, force: true });
  await mkdir(TMP, { recursive: true });

  const sources = [
    { kind: 'doc', file: 'ABSTRACT.md',                title: '1. Abstract' },
    { kind: 'doc', file: 'PATENT_SPECIFICATION.md',    title: '2. Patent Specification' },
    { kind: 'doc', file: 'CLAIMS.md',                  title: '3. Claims (39)' },
    { kind: 'doc', file: 'DRAWINGS.md',                title: '4. Drawings — Numbered Component Descriptions, FIGS. 1–5' },
    { kind: 'figs',                                    title: '5. Formal Drawings — FIGS. 1–5' },
    { kind: 'doc', file: 'APPLICATION_DATA_SHEET.md',  title: '6. Application Data Sheet (ADS)' },
    { kind: 'inline', md: FILING_FORMS_CHECKLIST,      title: '7. Filing Forms Checklist (counsel-prepared)' },
    { kind: 'doc', file: 'CIP_READINESS_AUDIT.md',     title: '8. CIP Readiness Audit' },
  ];

  const tocLabels = sources.map(s => s.title);

  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ['--no-sandbox'],
  });

  const pdfs = [];

  // Cover + TOC
  {
    const out = path.join(TMP, '000_cover.pdf');
    await renderToPdf(browser, wrapHtml(coverHtml(tocLabels)), out);
    pdfs.push(out);
  }

  let i = 0;
  for (const src of sources) {
    i++;
    const num = String(i).padStart(3, '0');
    const out = path.join(TMP, `${num}_${(src.file || src.kind).replace(/\.[^.]+$/, '')}.pdf`);

    let body;
    if (src.kind === 'doc') {
      const full = path.join(PATENT, src.file);
      if (!existsSync(full)) { console.warn('skip missing', src.file); continue; }
      const md = await readFile(full, 'utf8');
      body = docHeader(src.title, src.file) + mdToHtml(md);
    } else if (src.kind === 'inline') {
      body = docHeader(src.title, '') + mdToHtml(src.md);
    } else if (src.kind === 'figs') {
      // Skip the doc-header strip on figure sheets so each figure occupies a
      // full Letter page on its own (USPTO drawing convention).
      body = figurePages();
    }
    console.log('render', src.title);
    await renderToPdf(browser, wrapHtml(body), out);
    pdfs.push(out);
  }

  await browser.close();

  const finalPdf = path.join(OUT_DIR, 'patent_filing_package.pdf');
  console.log('merging', pdfs.length, 'PDFs ->', finalPdf);
  const r = spawnSync('pdfunite', [...pdfs, finalPdf], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('pdfunite failed: ' + r.status);

  const st = await stat(finalPdf);
  console.log('FINAL:', finalPdf, st.size, 'bytes');

  await rm(TMP, { recursive: true, force: true });
}

main().catch(e => { console.error(e); process.exit(1); });
