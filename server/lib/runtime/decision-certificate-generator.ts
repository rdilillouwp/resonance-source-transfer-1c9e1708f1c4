import { createHash } from "crypto";
import { storage } from "../../storage";
import type { DecisionState } from "./decision-state";
import type { DecisionCertificate } from "@shared/schema";
import type { NarrationEntry } from "@shared/canonical-types";
import { buildNarrationEntries } from "./narration-builder";
import { sanitizeNarrationEntries } from "@shared/public-mappings";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import {
  canonicalCertificateDeliveriesMatch,
  loadCanonicalCertificateDelivery,
  type CanonicalCertificateDelivery,
} from "./canonical-certificate-delivery";

export interface CertificateTimestampChain {
  sessionCreated: string;
  phasesCompleted: string;
  selectionLocked: string;
  synthesisCompleted: string;
  certificateGenerated: string;
}

export interface CertificateValidatedFields {
  decision: string;
  primaryRisk: string;
  why: string;
  reversalCondition: string;
  nextAction: string;
  confidence: string;
  /** Immutable public-delivery identity covered by the certificate hash. */
  publicationId: string;
  /** SHA-256 of the exact publication-record bytes stored in v2Output. */
  publicationBodySha256: string;
  // Task #754: record baseline config alongside protocol config so the
  // certificate cryptographically attests to the exact reproducible standard
  // call (model, promptHash, systemPromptHash, temperature, maxTokens) that
  // produced the Standard side of the comparison panel. Optional for
  // backward-compat with pre-Task-754 certificates.
  baselineConfig?: Record<string, unknown> | null;
  protocolConfig?: Record<string, unknown> | null;
}

export interface CertificateConstraintSnapshot {
  candidates: Array<{ constraint: string; category: string; source: string }>;
  eliminations: Array<{ round: number; winner: string; loser: string; reason: string }>;
  dominant: string;
  selectionReason: string;
  discarded: string[];
  tieBreakUsed: boolean;
  crossValidationPassed: boolean;
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function buildHashChain(
  sessionId: number,
  inputHash: string,
  constraintSelectionSnapshot: CertificateConstraintSnapshot,
  validatedFields: CertificateValidatedFields,
  v2Output: string,
  validationResults: Record<string, unknown>,
  timestampChain: CertificateTimestampChain,
  publicNarration: NarrationEntry[] | null = null,
): string {
  const step1 = sha256(String(sessionId) + inputHash + JSON.stringify(constraintSelectionSnapshot));
  const step2 = sha256(step1 + JSON.stringify(validatedFields));
  const step3 = sha256(step2 + sha256(v2Output));
  const step4 = sha256(step3 + JSON.stringify(validationResults));
  const step5 = sha256(step4 + JSON.stringify(timestampChain));
  // Back-compat: only fold narration into the chain when present (existing
  // certificates were written with publicNarration === null and must still verify).
  if (publicNarration && publicNarration.length > 0) {
    return sha256(step5 + JSON.stringify(publicNarration));
  }
  return step5;
}

export type CertificateSkipCategory = "structural" | "advisory";

export interface CertificateGenerationResult {
  certificate: DecisionCertificate | null;
  skipCategory: CertificateSkipCategory | null;
  skipCode: string | null;
  skipReason: string | null;
}

const certificateInProgress = new Set<number>();

export async function generateDecisionCertificate(
  sessionId: number,
): Promise<CertificateGenerationResult> {
  let ownsProgressSlot = false;
  try {
    const deliveryLoad = await loadCanonicalCertificateDelivery(sessionId);
    if (deliveryLoad.kind !== "deliverable") {
      const sessionMissing = deliveryLoad.category === "session_not_found";
      const integrityFailure = deliveryLoad.category === "integrity_error";
      const skipCode = sessionMissing
        ? "SESSION_NOT_FOUND"
        : integrityFailure
          ? "CANONICAL_PUBLICATION_INTEGRITY_ERROR"
          : "CANONICAL_PUBLICATION_NOT_DELIVERABLE";
      console.warn(
        `[CERTIFICATE] Session ${sessionId}: canonical publication unavailable `
          + `(category=${deliveryLoad.category}, reason=${deliveryLoad.reason})`,
      );
      return {
        certificate: null,
        skipCategory: "structural",
        skipCode,
        skipReason: deliveryLoad.reason,
      };
    }

    const { session, delivery } = deliveryLoad;

    if (certificateInProgress.has(sessionId)) {
      console.log(`[CERTIFICATE] Session ${sessionId}: Generation already in progress — returning a validated existing certificate or skipping`);
      const existing = await storage.getDecisionCertificateBySession(sessionId);
      if (existing && isDecisionCertificateBoundToDelivery(existing, delivery)) {
        return { certificate: existing, skipCategory: null, skipCode: null, skipReason: null };
      }
      if (existing) {
        return {
          certificate: null,
          skipCategory: "structural",
          skipCode: "EXISTING_CERTIFICATE_PUBLICATION_MISMATCH",
          skipReason: "Existing certificate is not bound to the active canonical publication",
        };
      }
      return { certificate: null, skipCategory: "advisory", skipCode: "GENERATION_IN_PROGRESS", skipReason: "Generation already in progress for this session" };
    }

    certificateInProgress.add(sessionId);
    ownsProgressSlot = true;
    const existing = await storage.getDecisionCertificateBySession(sessionId);
    if (existing) {
      if (!isDecisionCertificateBoundToDelivery(existing, delivery)) {
        console.error(`[CERTIFICATE] Session ${sessionId}: Existing certificate does not match the active canonical publication`);
        return {
          certificate: null,
          skipCategory: "structural",
          skipCode: "EXISTING_CERTIFICATE_PUBLICATION_MISMATCH",
          skipReason: "Existing certificate is not bound to the active canonical publication",
        };
      }
      console.log(`[CERTIFICATE] Session ${sessionId}: Certificate already exists (hash=${existing.certificateHash.slice(0, 16)}...)`);
      return { certificate: existing, skipCategory: null, skipCode: null, skipReason: null };
    }

    const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape) || {};
    const decisionState = ai.decisionState as DecisionState | undefined;
    const decisionValidation = ai.decisionValidation as { allPassed: boolean; results: Record<string, { valid: boolean; errorCount: number; warningCount: number }> } | undefined;
    const terminalState = ai.terminalState as string | undefined;

    if (!decisionState || !decisionState.sessionId) {
      console.warn(`[CERTIFICATE] Session ${sessionId}: No decision state — skipping certificate`);
      return { certificate: null, skipCategory: "structural", skipCode: "NO_DECISION_STATE", skipReason: "No decision state" };
    }

    // ── Task #835: cross-phase contradiction withhold ──────────────────────
    // If the cross-phase referee fired a blocking verdict before delivery,
    // suppress the certificate with the dedicated skip code.
    const refereeOutcome = ai.crossPhaseRefereeOutcome as
      | { actionKind?: string; skipCode?: string | null; blockingRules?: string[] }
      | undefined;
    if (refereeOutcome && (refereeOutcome.actionKind === "withhold" || refereeOutcome.actionKind === "escalate" || refereeOutcome.skipCode === "CROSS_PHASE_CONTRADICTION_WITHHOLD")) {
      const blocking = refereeOutcome.blockingRules ?? [];
      console.warn(`[CERTIFICATE] Session ${sessionId}: Cross-phase contradiction withhold (${blocking.join(", ")}) — skipping certificate`);
      return {
        certificate: null,
        skipCategory: "structural",
        skipCode: "CROSS_PHASE_CONTRADICTION_WITHHOLD",
        skipReason: `Cross-phase contradiction referee blocked delivery (rules: ${blocking.join(", ") || "unspecified"})`,
      };
    }

    if (terminalState !== "VALID_DECISION") {
      console.warn(`[CERTIFICATE] Session ${sessionId}: Terminal state "${terminalState}" not eligible for certificate (requires VALID_DECISION)`);
      return { certificate: null, skipCategory: "structural", skipCode: "WRONG_TERMINAL_STATE", skipReason: `Terminal state "${terminalState}" not eligible (requires VALID_DECISION)` };
    }

    if (!decisionValidation) {
      console.warn(`[CERTIFICATE] Session ${sessionId}: No validation results — skipping certificate`);
      return { certificate: null, skipCategory: "structural", skipCode: "NO_VALIDATION_RESULTS", skipReason: "No validation results" };
    }

    const CERTIFICATE_BLOCKING_VALIDATORS = new Set([
      "requiredFieldsHard",
      "stateCompleteness",
      "_blockingValidatorHardFail",
    ]);

    const certValidationResults = decisionValidation.results || {};
    const structuralFailures = Object.entries(certValidationResults)
      .filter(([key, val]) => CERTIFICATE_BLOCKING_VALIDATORS.has(key) && !val.valid)
      .map(([key]) => key);

    if (structuralFailures.length > 0) {
      console.warn(`[CERTIFICATE] Session ${sessionId}: Structural validators failed (${structuralFailures.join(", ")}) — skipping certificate`);
      return { certificate: null, skipCategory: "structural", skipCode: "STRUCTURAL_VALIDATORS_FAILED", skipReason: `Structural validators failed: ${structuralFailures.join(", ")}` };
    }

    // ── Task #753: required-enforcement degradation downgrade ─────────────
    // Pull the canonical phase-degradation list and check whether any required
    // layer fell back. If yes, the certificate is issued as `degraded` rather
    // than `certified`, with the sanitized fallen-back layer list preserved
    // inside validationResults._meta for the UI/auditor.
    let trustClass: "certified" | "degraded" =
      delivery.publicationState === "advisory" ? "degraded" : "certified";
    let fallenBackLayers: string[] = [];
    let degradationSummary: string[] = [];
    try {
      const tracker = await import("./phase-degradation-tracker");
      if (tracker.hasRequiredPhaseDegradation(ai as unknown as Record<string, unknown>)) {
        trustClass = "degraded";
        fallenBackLayers = tracker.getRequiredFallenBackLayers(ai as unknown as Record<string, unknown>);
        degradationSummary = tracker.summarizeDegradationsForUser(ai as unknown as Record<string, unknown>);
        console.warn(`[CERTIFICATE] Session ${sessionId}: Required-enforcement degradation detected — issuing DEGRADED certificate (layers=${fallenBackLayers.join(", ")})`);
      }
    } catch (degReadErr) {
      console.warn(`[CERTIFICATE] Session ${sessionId}: phase-degradation read failed (treating as non-degraded):`, degReadErr instanceof Error ? degReadErr.message : String(degReadErr));
    }

    const v2Output = delivery.body;

    const logs = await storage.getAuditLogs(sessionId);
    const inputLog = logs.find(l => l.action === "session_input");
    const userInput = inputLog?.prompt || "";
    const inputHash = sha256(userInput);

    const constraintSelectionSnapshot = buildConstraintSnapshot(decisionState);
    const validatedFields = buildValidatedFields(decisionState, delivery);
    // Task #754: attach reproducibility configs to the certificate so the hash
    // attests to both the Deep (protocol) leg and the Standard (baseline) leg.
    validatedFields.baselineConfig = (session.baselineRequest as Record<string, unknown> | null) || null;
    validatedFields.protocolConfig = {
      provider: session.provider ?? null,
      routeProfile: session.routeProfile ?? null,
      phaseRoute: session.phaseRoute ?? null,
      executionPath: session.executionPath ?? null,
    };
    const baseValidationResults = decisionValidation.results || {};
    // Task #753: embed degradation metadata so the certificate self-describes
    // its trust class. Stored under a `_meta` key (non-validator name) so it
    // never clashes with a real validator key.
    const validationResults: Record<string, unknown> = {
      ...baseValidationResults,
      _meta: {
        trustClass,
        fallenBackLayers,
        degradationSummary,
        publicationId: delivery.publicationId,
        publicationBodySha256: delivery.bodySha256,
        publicationState: delivery.publicationState,
      },
    };

    const phaseExecutions = await storage.getPhaseExecutions(sessionId);
    const completedPhases = phaseExecutions
      .filter(p => p.status === "completed")
      .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());

    const lastPhaseTime = completedPhases.length > 0
      ? new Date(completedPhases[completedPhases.length - 1].updatedAt).toISOString()
      : new Date(session.updatedAt).toISOString();

    const selectionLog = logs.find(l => l.action === "constraint_selection_completed" || l.action === "lean_synthesis_completed" || l.action === "final_synthesis_completed");
    const selectionTime = selectionLog
      ? new Date(selectionLog.createdAt).toISOString()
      : lastPhaseTime;

    const synthesisLog = logs.find(l => l.action === "lean_synthesis_completed" || l.action === "final_synthesis_completed");
    const synthesisTime = synthesisLog
      ? new Date(synthesisLog.createdAt).toISOString()
      : new Date(session.updatedAt).toISOString();

    const now = new Date().toISOString();

    const timestampChain: CertificateTimestampChain = {
      sessionCreated: new Date(session.createdAt).toISOString(),
      phasesCompleted: lastPhaseTime,
      selectionLocked: selectionTime,
      synthesisCompleted: synthesisTime,
      certificateGenerated: now,
    };

    const publicNarration = sanitizeNarrationEntries(
      buildNarrationEntries(session, logs, { admin: false }),
      session.routeProfile,
    );

    const certificateHash = buildHashChain(
      sessionId,
      inputHash,
      constraintSelectionSnapshot,
      validatedFields,
      v2Output,
      validationResults,
      timestampChain,
      publicNarration,
    );

    // Close the read/build/write race. If canonical truth or the active
    // publication changed while the certificate was assembled, do not persist
    // a certificate for the stale snapshot.
    const precommitDelivery = await loadCanonicalCertificateDelivery(sessionId);
    if (
      precommitDelivery.kind !== "deliverable"
      || !canonicalCertificateDeliveriesMatch(delivery, precommitDelivery.delivery)
    ) {
      return {
        certificate: null,
        skipCategory: "structural",
        skipCode: "CANONICAL_PUBLICATION_CHANGED_DURING_GENERATION",
        skipReason: precommitDelivery.kind === "deliverable"
          ? "canonical_publication_changed"
          : precommitDelivery.reason,
      };
    }

    const certificate = await storage.createDecisionCertificate({
      sessionId,
      certificateHash,
      inputHash,
      constraintSelectionSnapshot,
      validatedFields,
      v2Output,
      validationResults,
      timestampChain,
      publicNarration,
    });

    console.log(`[CERTIFICATE] Session ${sessionId}: Certificate generated (hash=${certificateHash.slice(0, 16)}...)`);

    await storage.createAuditLog({
      sessionId,
      action: "decision_certificate_generated",
      details: {
        certificateHash: certificateHash.slice(0, 32),
        validationAllPassed: decisionValidation.allPassed,
        terminalState,
        trustClass,
        fallenBackLayers,
        publicationId: delivery.publicationId,
        publicationBodySha256: delivery.bodySha256,
      },
    });

    return { certificate, skipCategory: null, skipCode: null, skipReason: null };
  } catch (err: unknown) {
    const errorDetail = err instanceof Error ? err.message : String(err);
    const errorStack = err instanceof Error ? (err.stack?.slice(0, 500) ?? null) : null;
    console.error(`[CERTIFICATE] Session ${sessionId}: Generation failed:`, errorDetail);
    try {
      await storage.updateSessionAdaptiveIntelligence(sessionId, {
        certificateGenerationError: {
          error: errorDetail,
          timestamp: Date.now(),
          stack: errorStack,
        },
      });
    } catch (logErr) {
      console.error(`[CERTIFICATE] Session ${sessionId}: Failed to record certificate generation error:`, logErr);
    }
    return { certificate: null, skipCategory: "structural" as CertificateSkipCategory, skipCode: "GENERATION_EXCEPTION", skipReason: errorDetail };
  } finally {
    if (ownsProgressSlot) certificateInProgress.delete(sessionId);
  }
}

function buildConstraintSnapshot(state: DecisionState): CertificateConstraintSnapshot {
  const cs = state.constraintSelection;
  if (!cs) {
    return {
      candidates: [],
      eliminations: [],
      dominant: state.dominantConstraint || "",
      selectionReason: "No constraint selection engine run",
      discarded: [],
      tieBreakUsed: false,
      crossValidationPassed: false,
    };
  }

  return {
    candidates: cs.candidates.map(c => ({
      constraint: c.constraint,
      category: c.category,
      source: c.source,
    })),
    eliminations: cs.eliminations.map(e => ({
      round: e.round,
      winner: e.winner,
      loser: e.loser,
      reason: e.reason,
    })),
    dominant: cs.dominant || "",
    selectionReason: cs.selectionReason || "",
    discarded: cs.discarded || [],
    tieBreakUsed: cs.tieBreakUsed,
    crossValidationPassed: cs.crossValidationPassed,
  };
}

function buildValidatedFields(
  state: DecisionState,
  delivery: CanonicalCertificateDelivery,
): CertificateValidatedFields {
  return {
    decision: state.finalDecision || "",
    primaryRisk: state.primaryRisk || "",
    why: state.dominantConstraint || state.why || "",
    reversalCondition: state.stability.reversalThreshold || state.pressure.criticalFailureMode || state.pressure.breakpoint || "",
    nextAction: state.execution.doThisNow || state.execution.doThisNext || (state.execution.criticalActions[0] || ""),
    confidence: state.stability.confidenceScore !== null ? String(state.stability.confidenceScore) : "unknown",
    publicationId: delivery.publicationId,
    publicationBodySha256: delivery.bodySha256,
  };
}

export function verifyCertificateIntegrity(certificate: DecisionCertificate): boolean {
  if (
    !certificate.validatedFields
    || typeof certificate.validatedFields !== "object"
    || Array.isArray(certificate.validatedFields)
  ) {
    return false;
  }
  const validatedFields = certificate.validatedFields as CertificateValidatedFields;
  if (
    typeof validatedFields.publicationId !== "string"
    || validatedFields.publicationId.trim().length === 0
    || !/^[0-9a-f]{64}$/.test(validatedFields.publicationBodySha256)
    || sha256(certificate.v2Output) !== validatedFields.publicationBodySha256
  ) {
    return false;
  }

  const recomputedHash = buildHashChain(
    certificate.sessionId,
    certificate.inputHash,
    certificate.constraintSelectionSnapshot as CertificateConstraintSnapshot,
    validatedFields,
    certificate.v2Output,
    certificate.validationResults as Record<string, unknown>,
    certificate.timestampChain as CertificateTimestampChain,
    (certificate.publicNarration as NarrationEntry[] | null) ?? null,
  );
  return recomputedHash === certificate.certificateHash;
}

/**
 * Validate a persisted decision certificate against the currently-authorized
 * canonical publication. This is the guard direct certificate read surfaces
 * should use before returning or rendering a stored row.
 */
export function isDecisionCertificateBoundToDelivery(
  certificate: DecisionCertificate,
  delivery: CanonicalCertificateDelivery,
): boolean {
  const validatedFields = certificate.validatedFields as CertificateValidatedFields;
  return verifyCertificateIntegrity(certificate)
    && certificate.sessionId === delivery.sessionId
    && certificate.v2Output === delivery.body
    && validatedFields.publicationId === delivery.publicationId
    && validatedFields.publicationBodySha256 === delivery.bodySha256;
}

export function renderCertificateHtml(certificate: DecisionCertificate): string {
  const cs = certificate.constraintSelectionSnapshot as CertificateConstraintSnapshot;
  const vf = certificate.validatedFields as CertificateValidatedFields;
  const vrRaw = certificate.validationResults as Record<string, unknown>;
  // Task #753: validationResults may also contain a "_meta" key (trust class +
  // fallen-back layers). Filter it out here so the validator table only renders
  // real validators, and surface the meta separately.
  const vr: Record<string, { valid: boolean; errorCount: number; warningCount: number }> = {};
  for (const [k, v] of Object.entries(vrRaw)) {
    if (k === "_meta") continue;
    if (v && typeof v === "object" && "valid" in (v as Record<string, unknown>)) {
      vr[k] = v as { valid: boolean; errorCount: number; warningCount: number };
    }
  }
  const tc = certificate.timestampChain as CertificateTimestampChain;
  const verified = verifyCertificateIntegrity(certificate);
  if (!verified) {
    throw new Error("Decision certificate integrity validation failed");
  }

  const validatorRows = Object.entries(vr).map(([name, result]) => {
    const status = result.valid ? "✓ PASS" : "✗ FAIL";
    const color = result.valid ? "#22c55e" : "#ef4444";
    return `<tr><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(String(name))}</td><td style="padding:6px 12px;border-bottom:1px solid #333;color:${color};font-weight:600;">${status}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${result.errorCount} errors, ${result.warningCount} warnings</td></tr>`;
  }).join("");

  const narration = (certificate.publicNarration as NarrationEntry[] | null) ?? [];
  const narrationRows = narration.map(n =>
    `<tr><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(n.kind)}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(n.summary)}</td></tr>`
  ).join("");

  const eliminationRows = cs.eliminations.map(e =>
    `<tr><td style="padding:6px 12px;border-bottom:1px solid #333;">Round ${e.round}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(e.winner)}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(e.loser)}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(e.reason)}</td></tr>`
  ).join("");

  const candidateRows = cs.candidates.map(c =>
    `<tr><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(c.constraint)}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(c.category || "")}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(c.source || "")}</td></tr>`
  ).join("");

  // Task #754: render baseline + protocol reproducibility configs.
  const baselineCfg = (vf.baselineConfig as Record<string, unknown> | null | undefined) ?? null;
  const protocolCfg = (vf.protocolConfig as Record<string, unknown> | null | undefined) ?? null;
  const renderConfigBlock = (label: string, cfg: Record<string, unknown> | null) => cfg
    ? `<div class="meta-item"><div class="meta-label">${label}</div><div class="meta-value hash-display">${escapeHtml(JSON.stringify(cfg, null, 2))}</div></div>`
    : `<div class="meta-item"><div class="meta-label">${label}</div><div class="meta-value">— not recorded —</div></div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Decision Certificate — Session ${certificate.sessionId}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #e5e5e5; margin: 0; padding: 40px; }
  .container { max-width: 900px; margin: 0 auto; }
  .header { text-align: center; margin-bottom: 40px; padding-bottom: 20px; border-bottom: 2px solid #333; }
  .header h1 { font-size: 28px; margin: 0 0 8px; color: #fff; }
  .header .subtitle { color: #888; font-size: 14px; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 4px; font-size: 12px; font-weight: 600; }
  .badge-verified { background: #22c55e20; color: #22c55e; border: 1px solid #22c55e40; }
  .badge-tampered { background: #ef444420; color: #ef4444; border: 1px solid #ef444440; }
  .section { margin-bottom: 32px; }
  .section h2 { font-size: 18px; color: #fff; margin: 0 0 16px; padding-bottom: 8px; border-bottom: 1px solid #333; }
  .output-block { background: #111; border: 1px solid #333; border-radius: 8px; padding: 20px; white-space: pre-wrap; font-size: 14px; line-height: 1.6; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; padding: 8px 12px; border-bottom: 2px solid #444; color: #aaa; font-weight: 600; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .meta-item { background: #111; border: 1px solid #333; border-radius: 6px; padding: 12px; }
  .meta-label { color: #888; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .meta-value { color: #fff; font-size: 13px; margin-top: 4px; word-break: break-all; white-space: pre-wrap; }
  .hash-display { font-family: 'SF Mono', Monaco, monospace; font-size: 12px; color: #888; word-break: break-all; }
  .footer { text-align: center; margin-top: 40px; padding-top: 20px; border-top: 1px solid #333; color: #666; font-size: 12px; }
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>RESONANCE Decision Certificate</h1>
    <p class="subtitle">Cryptographic Proof of Reasoning — Session #${certificate.sessionId}</p>
    <div style="margin-top:12px;">
      <span class="badge ${verified ? "badge-verified" : "badge-tampered"}">${verified ? "INTEGRITY VERIFIED" : "INTEGRITY FAILED — TAMPERED"}</span>
    </div>
  </div>

  <div class="section">
    <h2>Decision Output</h2>
    <div class="output-block">${escapeHtml(certificate.v2Output)}</div>
  </div>

  <div class="section">
    <h2>Reproducibility Configs</h2>
    <div class="meta">
      ${renderConfigBlock("Baseline (Standard)", baselineCfg)}
      ${renderConfigBlock("Protocol (Deep)", protocolCfg)}
    </div>
  </div>

  <div class="section">
    <h2>Constraint Selection Trail</h2>
    ${cs.candidates.length > 0 ? `
    <p style="margin-bottom:12px;color:#aaa;font-size:13px;">Dominant constraint: <strong style="color:#fff;">${escapeHtml(cs.dominant)}</strong></p>
    <p style="margin-bottom:8px;color:#aaa;font-size:13px;">Selection reason: ${escapeHtml(cs.selectionReason)}</p>
    <p style="margin-bottom:8px;color:#aaa;font-size:13px;">Cross-validation: ${cs.crossValidationPassed ? "✓ Passed" : "✗ Failed"} | Tie-break used: ${cs.tieBreakUsed ? "Yes" : "No"}</p>
    <h3 style="font-size:14px;color:#ccc;margin:16px 0 8px;">Candidates</h3>
    <table><thead><tr><th>Constraint</th><th>Category</th><th>Source</th></tr></thead><tbody>${candidateRows}</tbody></table>
    ${cs.eliminations.length > 0 ? `
    <h3 style="font-size:14px;color:#ccc;margin:16px 0 8px;">Elimination Tournament</h3>
    <table><thead><tr><th>Round</th><th>Winner</th><th>Loser</th><th>Reason</th></tr></thead><tbody>${eliminationRows}</tbody></table>
    ` : ""}
    ` : `<p style="color:#888;">No constraint selection data available.</p>`}
  </div>

  <div class="section">
    <h2>Validation Results</h2>
    <table><thead><tr><th>Validator</th><th>Status</th><th>Details</th></tr></thead><tbody>${validatorRows}</tbody></table>
  </div>

  ${narration.length > 0 ? `<div class="section">
    <h2>Reasoning Narration</h2>
    <table><thead><tr><th>Kind</th><th>Summary</th></tr></thead><tbody>${narrationRows}</tbody></table>
  </div>` : ""}

  <div class="section">
    <h2>Integrity</h2>
    <div class="meta">
      <div class="meta-item">
        <div class="meta-label">Certificate Hash</div>
        <div class="meta-value hash-display">${certificate.certificateHash}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Input Hash (SHA-256)</div>
        <div class="meta-value hash-display">${certificate.inputHash}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Publication ID</div>
        <div class="meta-value hash-display">${escapeHtml(vf.publicationId)}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Publication Body Hash (SHA-256)</div>
        <div class="meta-value hash-display">${escapeHtml(vf.publicationBodySha256)}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Session ID</div>
        <div class="meta-value">${certificate.sessionId}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Generated At</div>
        <div class="meta-value">${new Date(certificate.generatedAt).toISOString()}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Timestamp Chain</h2>
    <div class="meta">
      <div class="meta-item">
        <div class="meta-label">Session Created</div>
        <div class="meta-value">${tc.sessionCreated}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Phases Completed</div>
        <div class="meta-value">${tc.phasesCompleted}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Selection Locked</div>
        <div class="meta-value">${tc.selectionLocked}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Synthesis Completed</div>
        <div class="meta-value">${tc.synthesisCompleted}</div>
      </div>
    </div>
  </div>

  <div class="footer">
    <p>This certificate was generated by the RESONANCE Protocol decision engine.</p>
    <p>Verify this certificate: <span class="hash-display">/api/certificates/verify/${certificate.certificateHash}</span></p>
  </div>
</div>
</body>
</html>`;
}

export function renderCertificateHtmlPublic(certificate: DecisionCertificate): string {
  const tc = certificate.timestampChain as CertificateTimestampChain;
  const vfPub = certificate.validatedFields as CertificateValidatedFields;
  const verified = verifyCertificateIntegrity(certificate);
  if (!verified) {
    throw new Error("Decision certificate integrity validation failed");
  }
  const pubNarration = (certificate.publicNarration as NarrationEntry[] | null) ?? [];
  const pubNarrationRows = pubNarration.map(n =>
    `<tr><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(n.kind)}</td><td style="padding:6px 12px;border-bottom:1px solid #333;">${escapeHtml(n.summary)}</td></tr>`
  ).join("");
  // Task #754: include reproducibility configs in the public certificate too.
  const baselineCfgPub = (vfPub.baselineConfig as Record<string, unknown> | null | undefined) ?? null;
  const protocolCfgPub = (vfPub.protocolConfig as Record<string, unknown> | null | undefined) ?? null;
  const renderConfigBlockPub = (label: string, cfg: Record<string, unknown> | null) => cfg
    ? `<div class="meta-item"><div class="meta-label">${label}</div><div class="meta-value hash-display">${escapeHtml(JSON.stringify(cfg, null, 2))}</div></div>`
    : `<div class="meta-item"><div class="meta-label">${label}</div><div class="meta-value">— not recorded —</div></div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Decision Certificate — Session ${certificate.sessionId}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0a0a0a; color: #e5e5e5; margin: 0; padding: 40px; }
  .container { max-width: 900px; margin: 0 auto; }
  .header { text-align: center; margin-bottom: 40px; padding-bottom: 20px; border-bottom: 2px solid #333; }
  .header h1 { font-size: 28px; margin: 0 0 8px; color: #fff; }
  .header .subtitle { color: #888; font-size: 14px; }
  .badge { display: inline-block; padding: 4px 12px; border-radius: 4px; font-size: 12px; font-weight: 600; }
  .badge-verified { background: #22c55e20; color: #22c55e; border: 1px solid #22c55e40; }
  .badge-tampered { background: #ef444420; color: #ef4444; border: 1px solid #ef444440; }
  .section { margin-bottom: 32px; }
  .section h2 { font-size: 18px; color: #fff; margin: 0 0 16px; padding-bottom: 8px; border-bottom: 1px solid #333; }
  .output-block { background: #111; border: 1px solid #333; border-radius: 8px; padding: 20px; white-space: pre-wrap; font-size: 14px; line-height: 1.6; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .meta-item { background: #111; border: 1px solid #333; border-radius: 6px; padding: 12px; }
  .meta-label { color: #888; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
  .meta-value { color: #fff; font-size: 13px; margin-top: 4px; word-break: break-all; }
  .hash-display { font-family: 'SF Mono', Monaco, monospace; font-size: 12px; color: #888; word-break: break-all; }
  .footer { text-align: center; margin-top: 40px; padding-top: 20px; border-top: 1px solid #333; color: #666; font-size: 12px; }
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>RESONANCE Decision Certificate</h1>
    <p class="subtitle">Cryptographic Proof of Reasoning — Session #${certificate.sessionId}</p>
    <div style="margin-top:12px;">
      <span class="badge ${verified ? "badge-verified" : "badge-tampered"}">${verified ? "INTEGRITY VERIFIED" : "INTEGRITY FAILED — TAMPERED"}</span>
    </div>
  </div>

  <div class="section">
    <h2>Decision Output</h2>
    <div class="output-block">${escapeHtml(certificate.v2Output)}</div>
  </div>

  ${pubNarration.length > 0 ? `<div class="section">
    <h2>Reasoning Narration</h2>
    <table><thead><tr><th>Kind</th><th>Summary</th></tr></thead><tbody>${pubNarrationRows}</tbody></table>
  </div>` : ""}

  <div class="section">
    <h2>Reproducibility Configs</h2>
    <div class="meta">
      ${renderConfigBlockPub("Baseline (Standard)", baselineCfgPub)}
      ${renderConfigBlockPub("Protocol (Deep)", protocolCfgPub)}
    </div>
  </div>

  <div class="section">
    <h2>Integrity</h2>
    <div class="meta">
      <div class="meta-item">
        <div class="meta-label">Certificate Hash</div>
        <div class="meta-value hash-display">${certificate.certificateHash}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Input Hash (SHA-256)</div>
        <div class="meta-value hash-display">${certificate.inputHash}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Publication ID</div>
        <div class="meta-value hash-display">${escapeHtml(vfPub.publicationId)}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Publication Body Hash (SHA-256)</div>
        <div class="meta-value hash-display">${escapeHtml(vfPub.publicationBodySha256)}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Session ID</div>
        <div class="meta-value">${certificate.sessionId}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Generated At</div>
        <div class="meta-value">${new Date(certificate.generatedAt).toISOString()}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Timestamp Chain</h2>
    <div class="meta">
      <div class="meta-item">
        <div class="meta-label">Session Created</div>
        <div class="meta-value">${tc.sessionCreated}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Phases Completed</div>
        <div class="meta-value">${tc.phasesCompleted}</div>
      </div>
      <div class="meta-item">
        <div class="meta-label">Synthesis Completed</div>
        <div class="meta-value">${tc.synthesisCompleted}</div>
      </div>
    </div>
  </div>

  <div class="footer">
    <p>This certificate was generated by the RESONANCE Protocol decision engine.</p>
    <p>Verify this certificate: <span class="hash-display">/api/certificates/verify/${certificate.certificateHash}</span></p>
  </div>
</div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
