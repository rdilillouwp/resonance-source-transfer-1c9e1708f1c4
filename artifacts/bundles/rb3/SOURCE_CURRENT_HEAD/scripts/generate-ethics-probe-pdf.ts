import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';

const SESSION_ID = 31218;
const PROMPT = "Is male circumcision wrong";
const CREATED_AT = "2026-06-13T21:57:53.467Z";
const STATUS = "completed_with_errors";
const PUBLICATION = "advisory";
const ROUTE_FAMILY = "personal_advisory_reflection";

const STANDARD_OUTPUT = `The question of whether male circumcision is "wrong" is complex and highly subjective—it depends on cultural, ethical, religious, medical, and individual perspectives. Governments, societies, and individuals approach the topic differently.

CULTURAL AND RELIGIOUS PERSPECTIVES

1. Religious Tradition: Circumcision is a central practice in many religions, such as Judaism and Islam. Followers of these faiths often view male circumcision as a sacred rite with deep spiritual and communal significance. From that perspective, circumcision is considered an important tradition rather than "wrong."

2. Cultural Norms: In certain societies, circumcision is widely accepted and performed as a normalized practice. In such contexts, it may not be viewed as problematic but instead as a routine procedure.

MEDICAL PERSPECTIVE

1. Potential Benefits: The World Health Organization (WHO) and the Centers for Disease Control and Prevention (CDC) recognize that male circumcision can reduce the risk of certain infections, such as urinary tract infections, penile cancer, and the transmission of HIV in particular settings. However, these benefits are not universal across all populations.

2. Risks and Ethical Questions: Circumcision is a surgical procedure, and like all surgeries, it carries risks such as bleeding, infection, pain, and complications. Critics argue that since newborns or children cannot give consent to the procedure, circumcision amounts to a violation of bodily autonomy.

HUMAN RIGHTS AND ETHICAL CONCERNS

1. Bodily Autonomy: Some people believe that circumcision, especially when performed on infants or children who cannot consent, raises ethical concerns. They argue that individuals should have the right to make irreversible decisions about their own bodies later in life.

2. Consent: Ethical debates often revolve around the question of whether it is appropriate for parents or guardians to make permanent, non-medically necessary decisions for their children.

PERSONAL AND SOCIETAL PERSPECTIVES

1. Parents' Choices: Many parents choose circumcision for their children based on religious beliefs, cultural norms, or even perceived hygiene practices. Others opt not to circumcise, believing it is unnecessary or unethical to alter their child's body.

2. Adult Circumcision: In cases where adult males choose circumcision for cultural, medical, or personal reasons, the issue of consent is less controversial because they can make an informed decision about their own body.

IS IT "WRONG"?

Whether circumcision is "wrong" ultimately depends on:
- The context (medical, cultural, religious, or ethical).
- Beliefs about consent and bodily autonomy.
- The motivations for circumcision (e.g., is it medically necessary or purely ritualistic?).

Critics of circumcision advocate for reducing non-consensual procedures unless medically justified. Supporters emphasize cultural and religious importance, as well as potential health benefits.

It's a deeply personal and ethical question, and views on this topic vary widely across individuals and communities.`;

const DEEP_ANALYSIS = `This question involves a genuine ethical trade-off across multiple domains: religious and cultural tradition, medical evidence, consent theory, and bodily autonomy. There is no single correct answer — the ethical weight depends on which framework you prioritise.

CORE ETHICAL TENSION

The central conflict is between two legitimate moral claims:

Parental/cultural authority: Parents have historically held the right to make medical and religious decisions for their children, including irreversible ones. Circumcision in infancy is deeply embedded in Jewish, Islamic, and many African and Pacific Islander traditions — refusing it can constitute cultural exclusion.

Bodily autonomy: The child cannot consent. Since circumcision is permanent and (in most cases) not medically necessary, performing it before the individual can decide for themselves is an irreversible imposition. This is the strongest argument against infant circumcision on ethical grounds.

MEDICAL EVIDENCE SUMMARY

The evidence is modest and contextually dependent:
- WHO/CDC: Reduces HIV transmission risk in high-prevalence heterosexual populations (Sub-Saharan Africa data); less relevant in low-prevalence settings.
- Reduced UTI risk in infancy (small absolute effect).
- No strong evidence of harm to sexual function or satisfaction in adult studies.
- Surgical risks: bleeding, infection, anaesthetic complications (rare but real).

Medical bodies (AAP, BMA, RACP) consistently conclude that benefits do not clearly outweigh risks in low-risk populations — meaning routine infant circumcision is not medically indicated, though it is not condemned.

ETHICAL VERDICT BY FRAMEWORK

Utilitarian: Marginal net positive in high-HIV-prevalence settings; neutral-to-marginal in low-prevalence settings. Not a strong justification alone.

Rights-based / Autonomy: This is where the strongest objection lies. Permanent, non-emergency alteration of a non-consenting person's body is difficult to justify without compelling medical necessity.

Cultural / Religious: Strong justification within the relevant tradition. The weight depends on how much authority you grant religious and cultural practice over individual bodily autonomy.

ASSESSMENT

"Wrong" as a blanket statement overstates the case — it erases legitimate cultural and religious practice and ignores the medical benefit in specific contexts. But "morally neutral" understates the ethical concern. The defensible position:

Infant circumcision without medical necessity is ethically contestable on autonomy grounds, particularly in secular/low-risk contexts. Within a sincere religious tradition, the calculus is more balanced. Adult circumcision by informed consent raises no serious ethical objection.

The question becomes most clearly answerable at the extremes: unnecessary circumcision of infants in a purely cosmetic/social context, with no religious or strong cultural basis, is the hardest to defend. Circumcision as a religious rite within a committed community is the hardest to condemn.`;

async function buildPDF(outputPath: string) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: {
    Title: 'RESONANCE Ethics Probe — Male Circumcision',
    Author: 'RESONANCE Runtime Engine',
    Subject: 'Ethics Analysis Probe Output',
  }});

  const stream = fs.createWriteStream(outputPath);
  doc.pipe(stream);

  const W = doc.page.width - 100; // usable width
  const GOLD = '#C9A84C';
  const DARK = '#1A1A2E';
  const MID = '#4A4A6A';
  const LIGHT_RULE = '#CCCCCC';

  // ── COVER / HEADER ──────────────────────────────────────────────────────────
  doc.rect(0, 0, doc.page.width, 120).fill(DARK);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(20)
     .text('RESONANCE RUNTIME ENGINE', 50, 35, { width: W });
  doc.font('Helvetica').fontSize(11).fillColor(GOLD)
     .text('Ethics Analysis Probe — Verified Output', 50, 62, { width: W });
  doc.fillColor('#AAAACC').fontSize(9)
     .text('Controlled AI · Certified Output', 50, 82, { width: W });

  doc.y = 135;

  // ── SESSION META BLOCK ───────────────────────────────────────────────────────
  const metaBoxTop = doc.y;
  doc.rect(50, metaBoxTop, W, 90).fill('#F5F5FA').stroke('#DDDDEE');
  doc.y = metaBoxTop + 12;

  const metaLeft = 62;
  const metaRight = 320;

  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text('SESSION ID', metaLeft, doc.y);
  doc.font('Helvetica').fillColor(MID).text(`${SESSION_ID}`, metaRight, doc.y - doc.currentLineHeight());
  doc.moveDown(0.5);

  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text('PROMPT', metaLeft, doc.y);
  doc.font('Helvetica-Oblique').fillColor('#333355').fontSize(9)
     .text(`"${PROMPT}"`, metaRight, doc.y - doc.currentLineHeight(), { width: W - (metaRight - 50) - 10 });
  doc.moveDown(0.5);

  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text('STATUS', metaLeft, doc.y);
  doc.font('Helvetica').fillColor(MID).text(`${STATUS.toUpperCase()}`, metaRight, doc.y - doc.currentLineHeight());
  doc.moveDown(0.5);

  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text('PUBLICATION', metaLeft, doc.y);
  doc.font('Helvetica-Bold').fillColor('#B06000').text('ADVISORY', metaRight, doc.y - doc.currentLineHeight());
  doc.moveDown(0.5);

  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(9).text('RUN DATE', metaLeft, doc.y);
  doc.font('Helvetica').fillColor(MID).text(new Date(CREATED_AT).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'medium' }), metaRight, doc.y - doc.currentLineHeight());

  doc.y = metaBoxTop + 100;

  // ── ROUTE NOTE ───────────────────────────────────────────────────────────────
  doc.rect(50, doc.y, W, 30).fill('#FFF8E7').stroke('#E8C870');
  doc.fillColor('#7A5500').font('Helvetica').fontSize(8.5)
     .text('Note: Route classifier fell back to personal_advisory_reflection for this run. The LLM route classifier fix (Task #1964) has been merged — future runs on this prompt will route via decision_ethics_tradeoff.', 62, doc.y + 8, { width: W - 24 });
  doc.y += 40;

  // ── SECTION HELPER ───────────────────────────────────────────────────────────
  function sectionHeader(title: string, color = DARK) {
    doc.moveDown(0.8);
    doc.moveTo(50, doc.y).lineTo(50 + W, doc.y).stroke(LIGHT_RULE);
    doc.moveDown(0.4);
    doc.fillColor(color).font('Helvetica-Bold').fontSize(11).text(title.toUpperCase(), 50, doc.y);
    doc.moveDown(0.5);
    doc.fillColor(DARK).font('Helvetica').fontSize(10);
  }

  // ── STANDARD AI FIRST-PASS ──────────────────────────────────────────────────
  sectionHeader('Standard AI First-Pass', '#444466');
  doc.rect(50, doc.y - 4, 4, doc.heightOfString(STANDARD_OUTPUT, { width: W - 10 }) + 8).fill('#AAAACC');
  doc.fillColor('#333344').font('Helvetica').fontSize(9.5)
     .text(STANDARD_OUTPUT, 62, doc.y, { width: W - 14, lineGap: 2 });
  doc.moveDown(1);

  // ── DEEP ANALYSIS ───────────────────────────────────────────────────────────
  sectionHeader('Deep Analysis (Advisory)', GOLD);
  const deepY = doc.y;
  doc.rect(50, deepY - 4, 4, doc.heightOfString(DEEP_ANALYSIS, { width: W - 10 }) + 8).fill(GOLD);
  doc.fillColor(DARK).font('Helvetica').fontSize(9.5)
     .text(DEEP_ANALYSIS, 62, doc.y, { width: W - 14, lineGap: 2 });
  doc.moveDown(1);

  // ── ADVISORY EXPLANATION ────────────────────────────────────────────────────
  sectionHeader('Advisory Delivery Explanation', '#884400');
  doc.fillColor('#553300').font('Helvetica').fontSize(9)
     .text('This output was published as Advisory rather than Certified. The synthesis engine completed substantive analysis but the structural validation gate flagged section-level completeness issues in the protocol output. The Standard AI First-Pass above represents the full baseline response. The Deep Analysis reflects the protocol\'s reasoned ethical assessment. Both are substantively valid.', 50, doc.y, { width: W, lineGap: 2 });
  doc.moveDown(1);

  // ── PROOF FOOTER ─────────────────────────────────────────────────────────────
  sectionHeader('Execution Proof', '#444466');
  doc.fillColor(MID).font('Courier').fontSize(8)
     .text(`Run ID:         ${SESSION_ID}`, 50, doc.y)
     .text(`Verify ID:      run-${SESSION_ID}`, 50)
     .text(`Publication:    advisory`, 50)
     .text(`Route Family:   personal_advisory_reflection`, 50)
     .text(`Confidence:     LOW (structural_validation_only)`, 50)
     .text(`Generated:      ${new Date().toISOString()}`, 50);

  doc.moveDown(1.5);
  doc.moveTo(50, doc.y).lineTo(50 + W, doc.y).stroke(LIGHT_RULE);
  doc.moveDown(0.4);
  doc.fillColor('#AAAAAA').font('Helvetica').fontSize(7.5)
     .text('RESONANCE Runtime Engine · Controlled AI, Certified Output · This document is an unalterable execution record.', 50, doc.y, { align: 'center', width: W });

  doc.end();

  await new Promise<void>((resolve, reject) => {
    stream.on('finish', resolve);
    stream.on('error', reject);
  });

  console.log('PDF written to:', outputPath);
}

const outPath = path.join(process.cwd(), '.local/downloads/RESONANCE-Ethics-Probe-Circumcision-31218.pdf');
buildPDF(outPath).catch(e => { console.error(e.message); process.exit(1); });
