#!/usr/bin/env node
// Rebuilds PATENT_FILE_TODAY/02_SPECIFICATION.pdf from source markdown files,
// stripping all attorney notes, draft disclaimers, and placeholders.

import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const CHROMIUM = '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium';
const OUT = path.join(ROOT, 'PATENT_FILE_TODAY', '02_SPECIFICATION.pdf');

// Spec sections in USPTO order per 37 C.F.R. § 1.77
const SPEC_FILES = [
  'PATENT_TITLE.md',
  'CROSS_REFERENCE.md',
  'FIELD_OF_INVENTION.md',
  'BACKGROUND.md',
  'SUMMARY.md',
  'BRIEF_DESCRIPTION_OF_DRAWINGS.md',
  'DETAILED_DESCRIPTION.md',
  'EXAMPLE_EMBODIMENTS.md',
];
const CLAIMS_FILE = path.join(ROOT, 'patent/claims/11_claims_final_formatted.md');
const ABSTRACT_FILE = path.join(ROOT, 'patent/application_draft/ABSTRACT.md');
const DRAFT_DIR = path.join(ROOT, 'patent/application_draft');

// ── strip attorney-internal content from markdown ─────────────────────────
function cleanMarkdown(md) {
  const lines = md.split('\n');
  const out = [];
  let skip = false;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];

    // Drop draft-materials blockquote line
    if (/^\s*>\s*\*\*Technical draft materials/.test(ln)) continue;
    if (/^\s*>\s*\*\*Draft claims for attorney review/.test(ln)) continue;

    // Detect an "Attorney Note" heading — skip until next same-level or higher heading
    const attyHead = ln.match(/^(#{1,4})\s+Attorney Note/i);
    if (attyHead) {
      skip = true;
      const level = attyHead[1].length;
      // consume until we hit a heading of equal or lesser depth, or EOF
      i++;
      while (i < lines.length) {
        const next = lines[i];
        const nextHead = next.match(/^(#{1,6})\s+/);
        if (nextHead && nextHead[1].length <= level) {
          i--; // re-process this heading
          break;
        }
        i++;
      }
      skip = false;
      continue;
    }

    if (!skip) out.push(ln);
  }

  // Remove trailing horizontal rules left by removed sections
  let result = out.join('\n');
  // Remove file-path references
  result = result.replace(/See `patent\/claims\/CLAIM_MAPPING_TABLE\.md`[^\n]*/g, '');
  return result;
}

// ── markdown → HTML (minimal, patent-appropriate) ────────────────────────
const escHtml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

function inlineMd(s) {
  const codes = [];
  s = s.replace(/`([^`\n]+)`/g, (_, x) => { codes.push(x); return `\u0001CODE${codes.length-1}\u0002`; });
  s = escHtml(s);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(\[])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\u0001CODE(\d+)\u0002/g, (_, i) => `<code>${escHtml(codes[+i])}</code>`);
  return s;
}

function splitRow(line) {
  const cols = []; let buf = '', inTick = false;
  for (const c of line) {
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
  const flushPara = () => { if (para.length) { out.push(`<p>${inlineMd(para.join(' '))}</p>`); para=[]; } };
  const flushList = () => { if (inList) { out.push(`</${inList}>`); inList=null; } };
  const flushTable = () => {
    if (!tableRows.length) return;
    const hdr=tableRows[0], sep=tableRows[1]&&tableRows[1].every(c=>/^\s*:?-+:?\s*$/.test(c));
    const body=sep?tableRows.slice(2):tableRows.slice(1);
    out.push('<table><thead><tr>'+hdr.map(c=>`<th>${inlineMd(c.trim())}</th>`).join('')+'</tr></thead><tbody>');
    for (const r of body) out.push('<tr>'+r.map(c=>`<td>${inlineMd(c.trim())}</td>`).join('')+'</tr>');
    out.push('</tbody></table>');
    tableRows=[];
  };
  for (const ln of lines) {
    if (/^```/.test(ln)) {
      flushPara();flushList();flushTable();
      if (inCode){out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`);codeBuf=[];inCode=false;}else inCode=true;
      continue;
    }
    if (inCode){codeBuf.push(ln);continue;}
    if (/^\s*\|.*\|\s*$/.test(ln)){flushPara();flushList();tableRows.push(splitRow(ln.trim().replace(/^\|/,'').replace(/\|$/,'')));continue;}
    else if(tableRows.length)flushTable();
    if(!ln.trim()){flushPara();flushList();continue;}
    const h=ln.match(/^(#{1,6})\s+(.*)$/);
    if(h){flushPara();flushList();out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`);continue;}
    if(/^\s*[-*+]\s+/.test(ln)){flushPara();if(inList!=='ul'){flushList();out.push('<ul>');inList='ul';}out.push(`<li>${inlineMd(ln.replace(/^\s*[-*+]\s+/,''))}</li>`);continue;}
    if(/^\s*\d+\.\s+/.test(ln)){flushPara();if(inList!=='ol'){flushList();out.push('<ol>');inList='ol';}out.push(`<li>${inlineMd(ln.replace(/^\s*\d+\.\s+/,''))}</li>`);continue;}
    if(/^\s*>\s?/.test(ln)){flushPara();flushList();out.push(`<blockquote>${inlineMd(ln.replace(/^\s*>\s?/,''))}</blockquote>`);continue;}
    if(/^[-_*]{3,}\s*$/.test(ln)){flushPara();flushList();out.push('<hr/>');continue;}
    para.push(ln);
  }
  flushPara();flushList();flushTable();
  if(inCode)out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`);
  return out.join('\n');
}

// ── CSS ───────────────────────────────────────────────────────────────────
const CSS = `
@page { size: Letter; margin: 1in 1in 1in 1.25in; }
html,body { font-family:"Times New Roman",Times,serif; font-size:12pt; line-height:1.6; color:#000; margin:0; padding:0; }
h1 { font-size:14pt; font-weight:bold; text-align:center; margin:18pt 0 10pt; page-break-after:avoid; }
h2 { font-size:13pt; font-weight:bold; margin:16pt 0 8pt; page-break-after:avoid; }
h3 { font-size:12pt; font-weight:bold; margin:12pt 0 6pt; page-break-after:avoid; }
h4,h5,h6 { font-size:12pt; font-weight:bold; font-style:italic; margin:10pt 0 4pt; page-break-after:avoid; }
p { margin:0 0 8pt; text-align:justify; orphans:3; widows:3; }
ul,ol { margin:0 0 8pt 28pt; padding:0; }
li { margin:0 0 4pt; }
code { font-family:"Courier New",monospace; font-size:10pt; }
pre { font-family:"Courier New",monospace; font-size:10pt; white-space:pre-wrap; margin:0 0 8pt; border:none; padding:0; }
table { border-collapse:collapse; width:100%; margin:0 0 10pt; font-size:11pt; page-break-inside:auto; }
th,td { border:0.5pt solid #444; padding:4pt 6pt; text-align:left; vertical-align:top; }
th { background:#ececec; font-weight:bold; }
blockquote { border-left:2pt solid #888; padding:4pt 12pt; margin:0 0 8pt; font-style:italic; }
hr { border:none; border-top:0.5pt solid #888; margin:12pt 0; }
.cover { text-align:center; padding:1.2in 0 0.5in; page-break-after:always; }
.cover h1 { font-size:16pt; line-height:1.4; margin:0.4in 0 0.2in; }
.cover .label { font-size:12pt; margin:4pt 0; font-weight:bold; }
.cover .val { font-size:11pt; margin:2pt 0; }
.cover .priority { margin-top:0.4in; font-size:11pt; line-height:1.8; }
.section-break { page-break-before:always; }
`;

const wrapHtml = body =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;

// ── cover page ────────────────────────────────────────────────────────────
const TITLE = 'SYSTEM AND METHOD FOR MULTI-PHASE ARTIFICIAL INTELLIGENCE OUTPUT GOVERNANCE WITH CRYPTOGRAPHIC EXECUTION VERIFICATION AND CONFIDENCE-TIERED PUBLICATION CONTROL';

function coverHtml() {
  return `
<div class="cover">
  <div class="label">UNITED STATES PATENT APPLICATION</div>
  <div class="label">NON-PROVISIONAL UTILITY APPLICATION</div>
  <div class="val">35 U.S.C. § 111(a)</div>
  <h1>${escHtml(TITLE)}</h1>
  <div class="priority">
    <div><strong>Inventor:</strong> Russell DiLillo</div>
    <div>Citizenship: United States</div>
    <div>Entity Status: Micro Entity</div>
    <div style="margin-top:0.3in"><strong>Claims Benefit of U.S. Provisional Application No. 63/804,085</strong></div>
    <div>Filed: May 12, 2025</div>
    <div>Pursuant to 35 U.S.C. § 119(e)</div>
  </div>
</div>`;
}

// ── render to PDF ─────────────────────────────────────────────────────────
async function renderToPdf(browser, html, outPath) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({
    path: outPath,
    format: 'Letter',
    printBackground: true,
    preferCSSPageSize: true,
  });
  await ctx.close();
}

// ── main ──────────────────────────────────────────────────────────────────
async function main() {
  const browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox'] });

  // Build body HTML
  let body = coverHtml();

  // Spec sections
  for (const fname of SPEC_FILES) {
    const fpath = path.join(DRAFT_DIR, fname);
    if (!existsSync(fpath)) { console.warn('MISSING:', fname); continue; }
    const raw = await readFile(fpath, 'utf8');
    const clean = cleanMarkdown(raw);
    body += `<div class="section-break">${mdToHtml(clean)}</div>`;
    console.log('included:', fname);
  }

  // Claims
  if (existsSync(CLAIMS_FILE)) {
    const raw = await readFile(CLAIMS_FILE, 'utf8');
    const clean = cleanMarkdown(raw);
    body += `<div class="section-break">${mdToHtml(clean)}</div>`;
    console.log('included: claims');
  }

  // Abstract
  if (existsSync(ABSTRACT_FILE)) {
    const raw = await readFile(ABSTRACT_FILE, 'utf8');
    const clean = cleanMarkdown(raw);
    body += `<div class="section-break">${mdToHtml(clean)}</div>`;
    console.log('included: abstract');
  }

  const html = wrapHtml(body);

  const tmpPdf = path.join(ROOT, '.tmp_spec.pdf');
  await renderToPdf(browser, html, tmpPdf);
  await browser.close();

  // Copy to PATENT_FILE_TODAY
  const { copyFileSync } = await import('fs');
  copyFileSync(tmpPdf, OUT);
  console.log('Written:', OUT);

  // Verify: check for forbidden strings
  const result = spawnSync('pdftotext', [OUT, '-'], { encoding: 'utf8' });
  const text = result.stdout || '';
  const checks = [
    { label: 'continuation-in-part', pattern: /continuation-in-part/ },
    { label: '[DATE OF SECOND', pattern: /\[DATE OF SECOND/ },
    { label: 'Attorney Note', pattern: /Attorney Note/i },
    { label: 'CLAIM_MAPPING_TABLE', pattern: /CLAIM_MAPPING_TABLE/ },
    { label: 'Technical draft materials', pattern: /Technical draft materials/ },
  ];
  let pass = true;
  for (const { label, pattern } of checks) {
    if (pattern.test(text)) {
      console.error('FAIL — still contains:', label);
      pass = false;
    } else {
      console.log('PASS — clean:', label);
    }
  }
  if (pass) console.log('\n✓ All checks passed. Spec PDF is clean.');
  else console.error('\n✗ Some checks failed — review output above.');
}

main().catch(e => { console.error(e); process.exit(1); });
