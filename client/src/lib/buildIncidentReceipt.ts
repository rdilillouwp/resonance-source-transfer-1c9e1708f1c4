// Task #888 — Incident Receipt builder.
//
// Receipts are explicitly NOT Decision Certificates. They exist only for
// `advisory` and `withheld` runs. The substring "certificate" is
// forbidden in every output produced from a receipt.
//
// Every string field is run through assertNoOperatorLanguage and the
// receipt-specific forbidden-token scan. Offending fields are replaced
// with the safe fallback line and a violation flag is recorded on the
// receipt for telemetry.

import { PUBLICATION_TRUST_COPY, assertNoOperatorLanguage } from "@shared/publication-contract";
import type { PublicStatus } from "@/components/home/types";

export const INCIDENT_RECEIPT_DOCUMENT_VERSION = "1.0.0";

export const INCIDENT_RECEIPT_FOOTER =
  "This is an Incident Receipt. It is not a Decision Certificate. The reasoning above did not clear the bar required for a verified call.";

export const SAFE_FALLBACK_LINE = "Detail unavailable for public release.";

// Forbidden tokens beyond the publication-contract banned-words list.
// These are structural identifiers that must never appear in a receipt.
const RECEIPT_FORBIDDEN_TOKENS = [
  "VALID_DECISION",
  "DEGRADED_DECISION",
  "HARDLOCK",
  "breachType",
  "ruleId",
  "phaseId",
  "phaseName",
  "executionHash",
  "certificate",
  "Certificate",
  "CERTIFICATE",
  "terminalState",
  "reasonCode",
  "decision_space_contradiction_unrepairable",
  "cross_phase_contradiction_blocking",
  "delivery_gate_no_deliverable_artifact",
  "delivery_gate_rejected",
  "ades_diagnostic_leak_unrecoverable",
  "ethics_contract_failure",
  "missing_required_phases",
  "structural_validators_failed",
  "infrastructure_failure",
  "ades_",
];

const RECEIPT_FORBIDDEN_PATTERN = new RegExp(
  `(${RECEIPT_FORBIDDEN_TOKENS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
);

export interface IncidentReceipt {
  documentType: "incident_receipt";
  documentVersion: string;
  runId: string;
  verifyId: string;
  timestamp: string;
  publicState: "advisory" | "withheld";
  publicStateLabel: string;
  publicStateLine: string;
  prompt: string;
  integrityScore: number | null;
  confidenceScore: number | null;
  failureSummary: string;
  failureReasons: string[];
  partialAnswer: string | null;
  nextSteps: string[];
  footer: string;
  /** Internal: how many fields were redacted by the forbidden-token scan. */
  redactedFieldCount: number;
}

export function sanitizeString(raw: string | null | undefined): { value: string; redacted: boolean } {
  if (typeof raw !== "string" || raw.length === 0) {
    return { value: "", redacted: false };
  }
  // Run through both scanners; either failure replaces the field.
  try {
    assertNoOperatorLanguage(raw, "incident-receipt");
  } catch {
    return { value: SAFE_FALLBACK_LINE, redacted: true };
  }
  if (RECEIPT_FORBIDDEN_PATTERN.test(raw)) {
    return { value: SAFE_FALLBACK_LINE, redacted: true };
  }
  return { value: raw, redacted: false };
}

function sanitizeStringList(raw: string[] | null | undefined): { values: string[]; redactedCount: number } {
  if (!Array.isArray(raw)) return { values: [], redactedCount: 0 };
  let redactedCount = 0;
  const values: string[] = [];
  for (const item of raw) {
    const r = sanitizeString(item);
    if (r.redacted) {
      redactedCount += 1;
      continue; // drop redacted bullets entirely from receipt lists
    }
    if (r.value.length > 0) values.push(r.value);
  }
  return { values, redactedCount };
}

export function buildIncidentReceipt(
  status: PublicStatus,
  userInput: string,
  sessionId: number | null,
): IncidentReceipt {
  const publicState = status.publicState;
  if (publicState === "certified") {
    throw new Error("[buildIncidentReceipt] receipts are only available for advisory or withheld runs");
  }
  // Fail-closed default: anything not advisory becomes withheld.
  const safeState: "advisory" | "withheld" = publicState === "advisory" ? "advisory" : "withheld";

  const copy = PUBLICATION_TRUST_COPY[safeState];

  const runId = status.runId ?? status.proof?.runId ?? (sessionId != null ? `session-${sessionId}` : "unknown");
  const verifyId = status.verificationId ?? status.proof?.executionHash?.slice(0, 16) ?? "unknown";
  const timestamp = (() => {
    if (status.serverCompletedAt) return new Date(status.serverCompletedAt).toISOString();
    if (status.serverStartedAt) return new Date(status.serverStartedAt).toISOString();
    return new Date().toISOString();
  })();

  let redactedFieldCount = 0;

  const promptResult = sanitizeString(userInput);
  if (promptResult.redacted) redactedFieldCount += 1;

  const summarySource =
    status.failureSummary ?? status.hardlockReason ?? copy.line;
  const summaryResult = sanitizeString(summarySource);
  if (summaryResult.redacted) redactedFieldCount += 1;

  const reasonsResult = sanitizeStringList(status.failureReasons ?? null);
  redactedFieldCount += reasonsResult.redactedCount;

  const partialSource =
    status.deliverable?.type === "user_partial_answer" && typeof status.deliverable.body === "string"
      ? status.deliverable.body
      : null;
  const partialResult = partialSource ? sanitizeString(partialSource) : { value: "", redacted: false };
  if (partialResult.redacted) redactedFieldCount += 1;

  const stepsResult = sanitizeStringList(status.nextSteps ?? null);
  redactedFieldCount += stepsResult.redactedCount;

  return {
    documentType: "incident_receipt",
    documentVersion: INCIDENT_RECEIPT_DOCUMENT_VERSION,
    runId,
    verifyId,
    timestamp,
    publicState: safeState,
    publicStateLabel: copy.badge,
    publicStateLine: copy.line,
    prompt: promptResult.value || "(prompt unavailable)",
    integrityScore: typeof status.integrityScore === "number" ? status.integrityScore : null,
    confidenceScore: typeof status.confidenceScore === "number" ? status.confidenceScore : null,
    failureSummary: summaryResult.value || copy.line,
    failureReasons: reasonsResult.values,
    partialAnswer: partialResult.value.length > 0 ? partialResult.value : null,
    nextSteps: stepsResult.values,
    footer: INCIDENT_RECEIPT_FOOTER,
    redactedFieldCount,
  };
}

export function incidentReceiptFilename(receipt: IncidentReceipt, ext: "pdf" | "txt"): string {
  // The substring "certificate" is forbidden in the filename.
  const safeRunId = receipt.runId.replace(/[^A-Za-z0-9_-]/g, "_");
  const name = `incident-receipt-${safeRunId}.${ext}`;
  if (/certificate/i.test(name)) {
    throw new Error("[incidentReceiptFilename] forbidden token 'certificate' in filename");
  }
  return name;
}

// Build a minimal monochrome PDF for the receipt. Uses jsPDF in courier
// so the layout matches the TXT export and so no internal-token
// substitution can sneak in via fancy formatting. Returns a Blob that
// the caller can download.
export async function buildIncidentReceiptPdf(receipt: IncidentReceipt): Promise<Blob> {
  const { default: jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const txt = buildIncidentReceiptTxt(receipt);
  // Final guard: scan the rendered string before it hits the PDF
  // surface so a misconfigured receipt cannot leak forbidden tokens.
  if (/certificate/i.test(txt)) {
    // The footer legitimately contains "Decision Certificate"; allow that one.
    const stripped = txt.replace(INCIDENT_RECEIPT_FOOTER, "");
    if (/certificate/i.test(stripped)) {
      throw new Error("[buildIncidentReceiptPdf] forbidden token 'certificate' in body");
    }
  }
  doc.setFont("courier", "normal");
  doc.setFontSize(10);
  const margin = 40;
  const lineHeight = 12;
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = margin;
  for (const rawLine of txt.split("\n")) {
    const wrapped = doc.splitTextToSize(rawLine.length > 0 ? rawLine : " ", 612 - margin * 2);
    for (const line of wrapped as string[]) {
      if (y > pageHeight - margin) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += lineHeight;
    }
  }
  return doc.output("blob");
}

export function buildIncidentReceiptTxt(receipt: IncidentReceipt): string {
  const lines: string[] = [];
  lines.push("INCIDENT RECEIPT");
  lines.push("---");
  lines.push(`Run ID:    ${receipt.runId}`);
  lines.push(`Verify ID: ${receipt.verifyId}`);
  lines.push(`Timestamp: ${receipt.timestamp}`);
  lines.push(`State:     ${receipt.publicStateLabel}`);
  lines.push("---");
  lines.push(receipt.publicStateLine);
  lines.push("");
  lines.push("Prompt:");
  lines.push(receipt.prompt);
  lines.push("---");
  if (receipt.integrityScore != null || receipt.confidenceScore != null) {
    const i = receipt.integrityScore != null ? `${receipt.integrityScore}%` : "—";
    const c = receipt.confidenceScore != null ? `${receipt.confidenceScore}%` : "—";
    lines.push(`Integrity: ${i}    Confidence: ${c}`);
    lines.push("---");
  }
  lines.push("Summary:");
  lines.push(receipt.failureSummary);
  if (receipt.failureReasons.length > 0) {
    lines.push("");
    lines.push("Reasons:");
    for (const r of receipt.failureReasons) lines.push(`  - ${r}`);
  }
  if (receipt.partialAnswer) {
    lines.push("---");
    lines.push("Partial answer (not a verified call):");
    lines.push(receipt.partialAnswer);
  }
  if (receipt.nextSteps.length > 0) {
    lines.push("---");
    lines.push("Suggested next steps:");
    for (const s of receipt.nextSteps) lines.push(`  - ${s}`);
  }
  lines.push("---");
  lines.push(receipt.footer);
  return lines.join("\n");
}
