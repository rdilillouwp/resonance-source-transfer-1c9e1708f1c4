/**
 * Task #1527 — Default RESONANCE Mutual Non-Disclosure Agreement template.
 *
 * This template is the canonical starting text for all NDA agreements
 * created through the admin panel when no custom text is provided.
 * It covers all required clauses from the task specification.
 */
export function buildDefaultNdaText(effectiveDate: string): string {
  return `RESONANCE PLATFORM — CONFIDENTIALITY AND NON-DISCLOSURE AGREEMENT

Effective Date: ${effectiveDate}

This Confidentiality and Non-Disclosure Agreement ("Agreement") is entered into between the operator of the RESONANCE runtime platform ("Disclosing Party") and the individual or entity receiving access to the platform pursuant to an invite code ("Recipient"). By accepting this Agreement, Recipient agrees to be bound by all terms set forth herein.

─────────────────────────────────────────────────────────────────────────────
SECTION 1 — SCOPE OF CONFIDENTIAL INFORMATION
─────────────────────────────────────────────────────────────────────────────

1.1 "Confidential Information" means all information, materials, technology, and data disclosed to or observed by Recipient in connection with platform access, including without limitation:

  (a) All uploaded materials, documents, attachments, and input data submitted through the platform;
  (b) All outputs, synthesized analyses, validated results, and generated reports produced by the platform;
  (c) All runtime observations, phase execution behaviors, processing timelines, and operational telemetry;
  (d) All evaluation methodologies, quality metrics, phase-routing logic, and calibration approaches employed by the platform;
  (e) Screenshots, screen recordings, and visual captures of any portion of the platform interface or output;
  (f) API behavior, endpoint structure, request/response patterns, and integration mechanics;
  (g) Benchmark findings, comparative performance data, scoring methodologies, and result classifications;
  (h) Unpublished intellectual property, including pending patent claims, proprietary algorithms, and system architecture;
  (i) Any information regarding the platform's multi-phase enforcement architecture, constraint systems, decision-state management, proof-chain mechanics, or validation protocols;
  (j) All business information, investor materials, financial data, or strategic plans shared in connection with any evaluation or due diligence process.

1.2 Confidential Information includes information disclosed orally, in writing, electronically, or through direct observation of platform behavior during any authorized or demo access session.

─────────────────────────────────────────────────────────────────────────────
SECTION 2 — OBLIGATIONS OF RECIPIENT
─────────────────────────────────────────────────────────────────────────────

2.1 Recipient agrees to:

  (a) Hold all Confidential Information in strict confidence;
  (b) Use Confidential Information solely for the purposes authorized by the Disclosing Party in connection with the specific evaluation or access purpose for which the invite code was issued;
  (c) Not disclose any Confidential Information to any third party without prior written consent from the Disclosing Party;
  (d) Limit access to Confidential Information within Recipient's organization to those with a demonstrated need-to-know for the authorized purpose;
  (e) Notify the Disclosing Party promptly if Recipient becomes aware of any unauthorized disclosure or use of Confidential Information.

─────────────────────────────────────────────────────────────────────────────
SECTION 3 — PROHIBITED ACTIVITIES
─────────────────────────────────────────────────────────────────────────────

3.1 Recipient expressly agrees that it will NOT, directly or indirectly:

  (a) Replicate, reconstruct, or attempt to recreate the platform or any functionally similar system;
  (b) Train, fine-tune, or prompt-engineer any machine learning model, AI system, or language model using any output, prompt, or behavior observed on the platform;
  (c) Use benchmark findings, comparative scores, or performance data from any platform evaluation for any public disclosure, marketing claim, academic publication, or competitive analysis;
  (d) Reverse engineer the operational methods, enforcement logic, phase-routing decisions, constraint mechanisms, proof-chain construction, or certification logic of the platform;
  (e) Construct or develop any derivative governance system, enforcement layer, certification pipeline, or AI decision-framework that is substantially similar to or inspired by the platform's architecture;
  (f) Reproduce materially similar functionality in any product, tool, service, or research output, whether commercial or non-commercial;
  (g) Share, publish, post, or disclose screenshots, prompt extractions, output samples, architecture diagrams, or any visual or textual representation of the platform with any third party;
  (h) Conduct, commission, or publish any public benchmark, security audit, comparative analysis, feature review, or editorial assessment regarding the platform without prior written consent from the Disclosing Party;
  (i) Disclose the existence, mechanics, or behavior of any specific platform feature, enforcement rule, or phase-level behavior to competitors, research institutions, investors not directly authorized under this Agreement, or the general public.

─────────────────────────────────────────────────────────────────────────────
SECTION 4 — INTELLECTUAL PROPERTY
─────────────────────────────────────────────────────────────────────────────

4.1 All Confidential Information remains the sole and exclusive property of the Disclosing Party. No license, right, or interest in any Confidential Information is granted to Recipient by this Agreement or by virtue of access to the platform.

4.2 Any observations, derivative notes, analyses, or summaries created by Recipient based on Confidential Information are deemed Confidential Information and are subject to all restrictions herein.

─────────────────────────────────────────────────────────────────────────────
SECTION 5 — TERM AND SURVIVAL
─────────────────────────────────────────────────────────────────────────────

5.1 This Agreement is effective from the date of acceptance and continues for a period of five (5) years, or indefinitely with respect to trade secrets and pending patent information, whichever is longer.

5.2 Obligations under Sections 1, 2, 3, and 4 survive termination or expiration of this Agreement.

─────────────────────────────────────────────────────────────────────────────
SECTION 6 — REMEDIES
─────────────────────────────────────────────────────────────────────────────

6.1 Recipient acknowledges that breach of this Agreement would cause irreparable harm to the Disclosing Party for which monetary damages would be an inadequate remedy. Recipient therefore agrees that the Disclosing Party shall be entitled to seek injunctive relief and other equitable remedies in addition to all other remedies available at law.

─────────────────────────────────────────────────────────────────────────────
SECTION 7 — GOVERNING LAW
─────────────────────────────────────────────────────────────────────────────

7.1 This Agreement shall be governed by and construed in accordance with applicable law. The parties consent to the jurisdiction of courts of competent jurisdiction for resolution of any disputes arising hereunder.

─────────────────────────────────────────────────────────────────────────────
SECTION 8 — ELECTRONIC ACCEPTANCE
─────────────────────────────────────────────────────────────────────────────

8.1 By clicking "I AGREE" or entering the confirmation phrase below, Recipient acknowledges that they have read and understood this Agreement in its entirety, have the authority to bind themselves or their organization, and agree to be legally bound by all terms and conditions set forth herein.

8.2 This electronic acceptance constitutes a legally binding signature equivalent for purposes of this Agreement. The acceptance timestamp, cryptographic hash of this document, acceptance event ID, and associated network metadata are recorded as immutable audit evidence.

─────────────────────────────────────────────────────────────────────────────
PLATFORM CONFIDENTIALITY NOTICE
─────────────────────────────────────────────────────────────────────────────

This platform embodies proprietary runtime enforcement technology that is the subject of pending patent applications. The architecture, phase-routing logic, constraint enforcement methodology, proof-chain construction, certification mechanics, and associated operational know-how constitute trade secrets and confidential business information of the Disclosing Party. Unauthorized disclosure or use may give rise to civil and criminal liability.

RESONANCE Runtime Engine — Controlled AI, Certified Output™
`;
}
