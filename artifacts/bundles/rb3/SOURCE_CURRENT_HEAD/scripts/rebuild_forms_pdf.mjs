#!/usr/bin/env node
// Rebuilds 04_ADS.pdf, 05_INVENTOR_DECLARATION.pdf, 06_MICRO_ENTITY_CERT.pdf

import { chromium } from 'playwright';
import { copyFileSync } from 'fs';
import path from 'path';

const ROOT = process.cwd();
const CHROMIUM = '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium';

const TITLE = 'SYSTEM AND METHOD FOR MULTI-PHASE ARTIFICIAL INTELLIGENCE OUTPUT GOVERNANCE WITH CRYPTOGRAPHIC EXECUTION VERIFICATION AND CONFIDENCE-TIERED PUBLICATION CONTROL';

const CSS = `
@page { size: Letter; margin: 1in 1in 1in 1.25in; }
html,body { font-family:"Times New Roman",Times,serif; font-size:12pt; line-height:1.6; color:#000; margin:0; padding:0; }
h1 { font-size:14pt; font-weight:bold; text-align:center; margin:0 0 6pt; }
h2 { font-size:12pt; font-weight:bold; margin:14pt 0 6pt; }
h3 { font-size:12pt; font-weight:bold; margin:10pt 0 4pt; }
p { margin:0 0 8pt; text-align:justify; }
table { border-collapse:collapse; width:100%; margin:0 0 10pt; font-size:11pt; }
th,td { border:0.5pt solid #444; padding:4pt 8pt; text-align:left; vertical-align:top; }
th { background:#ececec; font-weight:bold; }
.center { text-align:center; }
.subtitle { text-align:center; font-size:11pt; margin:2pt 0 8pt; }
.label { font-weight:bold; }
.sig-block { margin-top:24pt; }
.sig-line { border-bottom:0.5pt solid #000; min-width:3in; display:inline-block; width:3in; margin-right:0.5in; }
.warning { border:1pt solid #888; padding:8pt 10pt; margin:12pt 0; font-size:10.5pt; }
hr { border:none; border-top:0.5pt solid #888; margin:14pt 0; }
ol { margin:0 0 8pt 22pt; }
li { margin:0 0 4pt; }
`;

const wrap = body =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;

async function renderToPdf(browser, html, outPath) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: outPath, format: 'Letter', printBackground: true, preferCSSPageSize: true });
  await ctx.close();
}

function declarationHtml() {
  return wrap(`
<div class="center"><strong>INVENTOR'S OATH OR DECLARATION</strong></div>
<div class="subtitle">35 U.S.C. § 115 &nbsp;|&nbsp; 37 C.F.R. § 1.63 &nbsp;|&nbsp; Form PTO/AIA/08</div>
<div class="subtitle">Utility Patent Application</div>
<hr/>

<h2>Application Identification</h2>
<table>
<tr><th style="width:35%">Field</th><th>Value</th></tr>
<tr><td>Title of Invention</td><td>${TITLE}</td></tr>
<tr><td>Application Number</td><td>Leave blank — assigned at filing</td></tr>
<tr><td>Filing Date</td><td>Leave blank — assigned at filing</td></tr>
</table>

<h2>Declaration</h2>
<p>The undersigned hereby declares that:</p>
<ol>
<li>I believe I am the original inventor of the claimed invention in the application identified above.</li>
<li>I am a citizen of the United States of America.</li>
<li>I am a resident of Milwaukee, Wisconsin, United States of America.</li>
<li>I acknowledge the duty to disclose all information known to be material to patentability as defined in 37 C.F.R. § 1.56.</li>
<li>All statements made herein of my own knowledge are true; all statements made on information and belief are believed to be true.</li>
<li>I understand that willful false statements may result in criminal penalties under 18 U.S.C. § 1001 and may jeopardize the validity of any patent.</li>
</ol>

<h2>Inventor Information</h2>
<table>
<tr><th style="width:35%">Field</th><th>Value</th></tr>
<tr><td>Legal Name — First</td><td>Russell</td></tr>
<tr><td>Legal Name — Last</td><td>DiLillo</td></tr>
<tr><td>Residence City</td><td>Milwaukee</td></tr>
<tr><td>Residence State</td><td>Wisconsin</td></tr>
<tr><td>Residence Country</td><td>United States</td></tr>
<tr><td>Citizenship</td><td>United States</td></tr>
<tr><td>Mailing Address</td><td>1580 N. Farwell Ave Apt. 118, Milwaukee WI 53202</td></tr>
</table>

<h2>Signature — REQUIRED</h2>
<div class="warning">
You must sign this form before uploading. Without a signed declaration your application is incomplete.<br/><br/>
<strong>S-signature:</strong> type <strong>/Russell DiLillo/</strong> (with forward slashes) in the Patent Center signature field, then enter today's date.<br/>
<strong>OR:</strong> print, sign by hand, scan to PDF, and upload the scanned version.
</div>

<div class="sig-block">
<p><span class="label">Signature:</span> &nbsp; /Russell DiLillo/</p>
<p><span class="label">Printed Name:</span> &nbsp; Russell DiLillo</p>
<p><span class="label">Date:</span> &nbsp; 05/12/2026</p>
<p><span class="label">Inventor:</span> &nbsp; 1 of 1 (Sole Inventor)</p>
</div>
`);
}

function microEntityHtml() {
  return wrap(`
<div class="center"><strong>CERTIFICATION OF MICRO ENTITY STATUS</strong></div>
<div class="subtitle">Gross Income Basis &nbsp;|&nbsp; 37 C.F.R. § 1.29(a) &nbsp;|&nbsp; Form PTO/SB/15A</div>
<hr/>

<h2>Application</h2>
<table>
<tr><th style="width:35%">Field</th><th>Value</th></tr>
<tr><td>Title of Invention</td><td>${TITLE}</td></tr>
<tr><td>Application Number</td><td>(assigned at filing — leave blank)</td></tr>
<tr><td>First Named Inventor</td><td>Russell DiLillo</td></tr>
</table>

<h2>Certification Statements</h2>
<p>I hereby certify that I qualify as a micro entity under 35 U.S.C. § 123 and 37 C.F.R. § 1.29 because:</p>

<h3>(1) Small Entity</h3>
<p>I qualify as a small entity under 37 C.F.R. § 1.27.</p>

<h3>(2) Prior Applications</h3>
<p>I have <strong>NOT</strong> been named as inventor on more than 4 previously filed U.S. non-provisional patent applications (excluding provisionals not converted to non-provisional, and foreign applications).</p>
<p>Number of prior U.S. non-provisional applications as named inventor: <strong>0</strong> &nbsp;<em>(must be 4 or fewer)</em></p>

<h3>(3) Gross Income</h3>
<p>My gross income in the preceding calendar year did <strong>NOT</strong> exceed the micro entity gross income limit.</p>
<p>Current limit: <strong>$239,754</strong> — verify at USPTO.gov as this is adjusted annually.</p>
<p>I certify my gross income did not exceed this limit: &#9746; <strong>YES</strong></p>

<h3>(4) No Obligated Assignment to Non-Qualifying Entity</h3>
<p>I have not assigned, granted, conveyed, or transferred — and am not obligated to assign, grant, convey, or transfer — any license or ownership interest in this application to an entity that would not itself qualify for micro entity status.</p>

<h2>Signature — REQUIRED</h2>
<div class="warning">
Sign this form before uploading. Without it you will pay full large-entity fees.<br/><br/>
<strong>S-signature:</strong> type <strong>/Russell DiLillo/</strong> (with forward slashes) in the Patent Center signature field.<br/>
Warning: Intentional false statements are punishable under 18 U.S.C. § 1001.
</div>

<div class="sig-block">
<p><span class="label">Signature:</span> &nbsp; /Russell DiLillo/</p>
<p><span class="label">Printed Name:</span> &nbsp; Russell DiLillo</p>
<p><span class="label">Date:</span> &nbsp; 05/12/2026</p>
</div>

<p style="margin-top:16pt; font-size:10.5pt;">This certification applies to this application only. A new certification is required for each application filed.</p>
`);
}

function adsHtml() {
  return wrap(`
<div class="center"><strong>APPLICATION DATA SHEET</strong></div>
<div class="subtitle">37 C.F.R. § 1.76 &nbsp;|&nbsp; Non-Provisional Utility Application</div>
<div class="subtitle">Complete this form in Patent Center — or upload this PDF as your ADS</div>
<hr/>

<h2>Section 1 — Invention Title</h2>
<p>${TITLE}</p>

<h2>Section 2 — Inventor Information</h2>
<table>
<tr><th style="width:35%">Field</th><th>Value</th></tr>
<tr><td>Legal Name — Last</td><td>DiLillo</td></tr>
<tr><td>Legal Name — First</td><td>Russell</td></tr>
<tr><td>Middle Name</td><td>(none)</td></tr>
<tr><td>Residence City</td><td>Milwaukee</td></tr>
<tr><td>Residence State</td><td>Wisconsin</td></tr>
<tr><td>Residence Country</td><td>United States</td></tr>
<tr><td>Mailing Address</td><td>1580 N. Farwell Ave Apt. 118</td></tr>
<tr><td>City</td><td>Milwaukee</td></tr>
<tr><td>State</td><td>WI</td></tr>
<tr><td>ZIP</td><td>53202</td></tr>
<tr><td>Country</td><td>US</td></tr>
<tr><td>Citizenship</td><td>United States of America</td></tr>
</table>

<h2>Section 3 — Applicant</h2>
<p>The inventor is also the applicant. No assignment at time of filing.</p>

<h2>Section 4 — Correspondence Address</h2>
<p>Russell DiLillo, 1580 N. Farwell Ave Apt. 118, Milwaukee WI 53202</p>
<p><em>(Update this if you hire an attorney — their address replaces yours)</em></p>

<h2>Section 5 — Priority Claims</h2>
<table>
<tr><th>Application No.</th><th>Filing Date</th><th>Country</th><th>Relationship</th></tr>
<tr><td>63/804,085</td><td>May 12, 2025</td><td>US</td><td>Prior Provisional — 35 U.S.C. § 119(e)</td></tr>
</table>

<h2>Section 6 — Application Type</h2>
<p>Non-Provisional Utility Application — 35 U.S.C. § 111(a), claiming benefit of provisional 63/804,085 under 35 U.S.C. § 119(e).</p>

<h2>Section 7 — Entity Status</h2>
<p>Micro Entity — Gross Income Basis (37 C.F.R. § 1.29(a))<br/>
Certification: Form PTO/SB/15A filed herewith (File 06_MICRO_ENTITY_CERT.pdf)</p>

<h2>Signature</h2>
<div class="warning">
I hereby declare that all statements made herein are true and correct.<br/><br/>
<strong>S-signature:</strong> type <strong>/Russell DiLillo/</strong> (with forward slashes) in Patent Center, then enter today's date.
</div>

<div class="sig-block">
<p><span class="label">Signature:</span> &nbsp; /Russell DiLillo/</p>
<p><span class="label">Name:</span> &nbsp; Russell DiLillo</p>
<p><span class="label">Date:</span> &nbsp; 05/12/2026</p>
<p><span class="label">Title:</span> &nbsp; Inventor / Pro Se Applicant</p>
</div>
`);
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox'] });

  const adsPath  = path.join(ROOT, '.tmp_ads.pdf');
  const decPath  = path.join(ROOT, '.tmp_declaration.pdf');
  const certPath = path.join(ROOT, '.tmp_micro_entity.pdf');

  console.log('Rendering ADS...');
  await renderToPdf(browser, adsHtml(), adsPath);

  console.log('Rendering inventor declaration...');
  await renderToPdf(browser, declarationHtml(), decPath);

  console.log('Rendering micro entity cert...');
  await renderToPdf(browser, microEntityHtml(), certPath);

  await browser.close();

  copyFileSync(adsPath,  path.join(ROOT, 'PATENT_FILE_TODAY/04_ADS.pdf'));
  copyFileSync(decPath,  path.join(ROOT, 'PATENT_FILE_TODAY/05_INVENTOR_DECLARATION.pdf'));
  copyFileSync(certPath, path.join(ROOT, 'PATENT_FILE_TODAY/06_MICRO_ENTITY_CERT.pdf'));

  console.log('Written: 04_ADS.pdf');
  console.log('Written: 05_INVENTOR_DECLARATION.pdf');
  console.log('Written: 06_MICRO_ENTITY_CERT.pdf');

  // Verify name and key fields
  const { spawnSync } = await import('child_process');
  const checks = [
    ['ADS',         'PATENT_FILE_TODAY/04_ADS.pdf'],
    ['Declaration', 'PATENT_FILE_TODAY/05_INVENTOR_DECLARATION.pdf'],
    ['Micro Entity','PATENT_FILE_TODAY/06_MICRO_ENTITY_CERT.pdf'],
  ];
  for (const [label, file] of checks) {
    const r = spawnSync('pdftotext', [file, '-'], { encoding: 'utf8' });
    const txt = r.stdout;
    const badName   = /Dilillo(?!o)|dilillo/i.test(txt.replace(/DiLillo/g, ''));
    const goodName  = /DiLillo/.test(txt);
    const hasTitle  = txt.includes('MULTI-PHASE') && !txt.includes('DETERMINISTIC MULTI-PHASE');
    const noAutoQ   = !txt.includes('qualify automatically');
    console.log(`${label}: DiLillo=${goodName}, wrongName=${badName}, titleOK=${hasTitle}, noAutoQualify=${noAutoQ}`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
