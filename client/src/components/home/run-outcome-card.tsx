// Task #888 — RunOutcomeCard.
//
// 8-slot card driven entirely by lookupContractRow + PUBLICATION_TRUST_COPY.
// Renders for `advisory` and `withheld` runs; the certified path uses the
// existing certified seal in comparison-panels.tsx.
//
// Task #1736 — Result State Reframe:
//   - Advisory band → indigo/slate (Info icon)
//   - Withheld soft → warm-gray band, "More Information Needed" label
//   - Withheld serious → red band (unchanged), "Insufficient Basis" label
//   - Slot 3 header "Why this run did not clear" removed for advisory;
//     renamed to "What happened" for withheld/failed.
//
// FAIL-CLOSED: if publicState is missing/unknown or the contract lookup
// returns null, falls back to FAIL_CLOSED_CONTRACT_ROW (withheld with no
// optional blocks).

import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AlertTriangle, Info, Lock, Download, RotateCcw, Send } from "lucide-react";
import {
  FAIL_CLOSED_CONTRACT_ROW,
  lookupContractRow,
  type HardlockPublicContractRow,
} from "@shared/hardlock-public-contract";
import {
  buildIncidentReceipt,
  buildIncidentReceiptTxt,
  buildIncidentReceiptPdf,
  incidentReceiptFilename,
  sanitizeString,
} from "@/lib/buildIncidentReceipt";
import type { PublicStatus } from "@/components/home/types";

// Map public state → internal terminal class. For withheld runs we
// further distinguish HARDLOCK (governance held back the result) from
// FAILED (infrastructure / cancellation / knowledge-gap dropouts) so
// the FAILED rows (K/L/M) in the canonical contract are reachable.
// The distinction is driven only by signals already present in the
// public payload — no internal vocabulary is exposed to the user.
function pickInternalState(status: Partial<PublicStatus>): "VALID_DECISION" | "DEGRADED_DECISION" | "HARDLOCK" | "FAILED" | null {
  // Execution status is server-authored. It must take precedence over the
  // fail-closed publication fallback so a failed run is never presented as a
  // deliberate withholding when a legacy payload lacks publicState.
  if (status.status === "failed") return "FAILED";
  if (
    status.status === "hardlocked"
    || status.status === "hardlocked_reviewable"
    || status.isHardWithheld === true
  ) {
    return "HARDLOCK";
  }

  const isWithheld = status.publicState === "withheld" || status.outputStatus === "withheld";
  if (!status.publicState && !isWithheld) return null;
  if (status.publicState === "certified") return "VALID_DECISION";
  if (status.publicState === "advisory") return "DEGRADED_DECISION";
  // Withheld: split HARDLOCK vs FAILED. outputStatus is an existing
  // server-authoritative delivery signal for payloads that predate publicState.
  const tc = (status.terminalClass ?? "").toUpperCase();
  const dt = status.deliverable?.type ?? "";
  if (
    dt === "system_error" ||
    tc.startsWith("FAILED") ||
    tc === "INFRASTRUCTURE_FAILURE" ||
    tc === "USER_CANCELLED" ||
    status.knowledgeGapDetected === true
  ) {
    return "FAILED";
  }
  return "HARDLOCK";
}

function resolveContractRow(status: Partial<PublicStatus>): HardlockPublicContractRow {
  const internal = pickInternalState(status);
  if (!internal) return FAIL_CLOSED_CONTRACT_ROW;
  // Without a deliverable.type from #889, fall back to the canonical
  // deliverable for the public state. fail-closed if anything mismatches.
  const deliverableType =
    status.deliverable?.type ??
    (internal === "VALID_DECISION"
      ? "validated_public_decision_output"
      : internal === "DEGRADED_DECISION"
      ? "provisional_baseline_fallback"
      : internal === "FAILED"
      ? "system_error"
      : "withhold_message");
  return lookupContractRow(internal, deliverableType) ?? FAIL_CLOSED_CONTRACT_ROW;
}

// ─── Withheld variant (Task #1736) ─────────────────────────────────────────

const SOFT_WITHHELD_CODES: ReadonlySet<string> = new Set([
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_MISSING_CORE_OUTPUT",
]);

// ─── Task #808: sanitized user-facing reason copy keyed by reason code ──────
// IMPORTANT: no internal protocol detail, phase names, or component names here.
const WITHHELD_REASON_COPY: Readonly<Record<string, string>> = {
  WITHHELD_CLARIFICATION_REQUEST:
    "The question was too ambiguous to produce a reliable analysis. Adding more context or rephrasing the question may allow the analysis to proceed.",
  WITHHELD_EMPTY_OR_INVALID:
    "The input could not be structured into a valid analysis. Check that the content is clear and complete, then try again.",
  WITHHELD_MISSING_CORE_OUTPUT:
    "A required component of the analysis was unavailable at the time of completion. This can sometimes be resolved by retrying.",
  WITHHELD_ORCHESTRATION_TIMEOUT:
    "The analysis exceeded its allowed time before reaching a conclusion. This is typically transient — retrying usually resolves it.",
  WITHHELD_SAFETY_BOUNDARY:
    "The content fell outside the boundaries of what can be analyzed safely.",
  WITHHELD_INTEGRITY_FAILURE:
    "The analysis could not reach a conclusion with sufficient internal consistency to be publishable.",
  WITHHELD_ADVERSARIAL_CONTENT:
    "The input contained patterns that prevented a reliable analysis from being produced.",
  WITHHELD_INSUFFICIENT_BASIS:
    "There was not enough information to reach a defensible conclusion.",
};

function resolveWithheldReasonMessage(
  withholdReasonCode: string | null | undefined,
  publicationReasonCode: string | null | undefined,
): string | null {
  const code = withholdReasonCode ?? publicationReasonCode ?? null;
  if (!code) return null;
  if (code in WITHHELD_REASON_COPY) return WITHHELD_REASON_COPY[code];
  if (code.startsWith("WITHHELD_")) return "This analysis could not be completed as submitted.";
  return null;
}

type WithheldVariant = "soft" | "serious";

function resolveWithheldVariant(code: string | null | undefined): WithheldVariant {
  if (code && SOFT_WITHHELD_CODES.has(code)) return "soft";
  return "serious";
}

// ─── Band styles ────────────────────────────────────────────────────────────

const BAND_STYLES = {
  cyan:   { border: "border-cyan-500/30",   bg: "bg-cyan-500/5",   text: "text-cyan-400" },
  // Task #1736 — advisory uses indigo/slate (was amber)
  amber:  { border: "border-indigo-400/30", bg: "bg-indigo-500/5", text: "text-indigo-300" },
  red:    { border: "border-red-500/30",    bg: "bg-red-500/5",    text: "text-red-400" },
  // warm-gray for soft withheld
  stone:  { border: "border-stone-500/25",  bg: "bg-stone-500/5",  text: "text-stone-300" },
} as const;

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface RunOutcomeCardProps {
  status?: PublicStatus | null;
  userInput: string;
  sessionId: number | null;
  onRetry?: () => void;
  onSendReport?: () => void;
}

function scoreToLabel(score: number | null): "High" | "Moderate" | "Limited" | null {
  if (score == null) return null;
  if (score >= 70) return "High";
  if (score >= 40) return "Moderate";
  return "Limited";
}

export function RunOutcomeCard({ status, userInput, sessionId, onRetry, onSendReport }: RunOutcomeCardProps) {
  // Fail-closed: an absent status object resolves to the withheld-safe row.
  const safeStatus: Partial<PublicStatus> = status ?? {};
  const row = resolveContractRow(safeStatus);
  const integrity = typeof safeStatus.integrityScore === "number" ? safeStatus.integrityScore : null;
  const confidence = typeof safeStatus.confidenceScore === "number" ? safeStatus.confidenceScore : null;

  // ─── Withheld variant derivation (Task #1736) ─────────────────────────────
  const isAdvisory = row.publicState === "advisory";
  const isWithheld = row.publicState === "withheld";
  const withheldVariant: WithheldVariant = isWithheld
    ? resolveWithheldVariant(safeStatus.withholdReasonCode)
    : "serious";

  // Override chipLabel for withheld variants (trust copy only has one
  // withheld entry "Held back"; soft/serious split is display-only).
  const displayChipLabel = isWithheld
    ? withheldVariant === "soft"
      ? "More Information Needed"
      : "Insufficient Basis"
    : row.chipLabel;

  // Override band based on derived variant.
  // advisory → amber (mapped to indigo/slate above), withheld soft → stone, withheld serious → red
  const rawBandColor = row.bandColor as keyof typeof BAND_STYLES;
  const effectiveBandKey: keyof typeof BAND_STYLES = isWithheld && withheldVariant === "soft"
    ? "stone"
    : rawBandColor in BAND_STYLES
    ? rawBandColor
    : "red";
  const band = BAND_STYLES[effectiveBandKey];

  // Icon: advisory → Info, withheld → Lock, other → AlertTriangle
  const Icon = isAdvisory ? Info : isWithheld ? Lock : AlertTriangle;

  // Every user-rendered string is run through the same forbidden-token
  // scrubber the Incident Receipt uses.
  const scrub = (s: string | null | undefined): string => sanitizeString(s).value;
  const scrubList = (xs: unknown): string[] =>
    Array.isArray(xs)
      ? xs
          .map((x) => (typeof x === "string" ? sanitizeString(x) : { value: "", redacted: true }))
          .filter((r) => !r.redacted && r.value.length > 0)
          .map((r) => r.value)
      : [];

  const rawFailureSummary =
    typeof safeStatus.failureSummary === "string" && safeStatus.failureSummary.length > 0
      ? safeStatus.failureSummary
      : row.subline;
  const failureSummary = scrub(rawFailureSummary) || row.subline;
  const withheldReasonMessage = isWithheld
    ? (resolveWithheldReasonMessage(safeStatus.withholdReasonCode, safeStatus.publicationReasonCode)
        ?? (typeof safeStatus.hardlockReason === "string" && safeStatus.hardlockReason.length > 0
          ? scrub(safeStatus.hardlockReason) || null
          : null))
    : null;
  const failureReasons = scrubList(safeStatus.failureReasons);
  const rawPartial =
    row.partialAllowed &&
    safeStatus.deliverable?.type === "user_partial_answer" &&
    typeof safeStatus.deliverable.body === "string"
      ? safeStatus.deliverable.body
      : null;
  const partialScrub = rawPartial ? sanitizeString(rawPartial) : null;
  const partialAnswer = partialScrub && !partialScrub.redacted ? partialScrub.value : null;
  const scenarios =
    row.scenariosAllowed && Array.isArray(safeStatus.scenarios)
      ? safeStatus.scenarios
          .map((s) => {
            const label = sanitizeString(s?.label);
            const condition = sanitizeString(s?.condition);
            const outcome = sanitizeString(s?.outcome);
            if (label.redacted || condition.redacted || outcome.redacted) return null;
            return { label: label.value, condition: condition.value, outcome: outcome.value };
          })
          .filter((s): s is { label: string; condition: string; outcome: string } => s !== null)
      : [];
  const nextSteps = row.nextStepsAllowed ? scrubList(safeStatus.nextSteps) : [];

  const handleDownloadReceipt = () => {
    if (!row.receiptEligible) return;
    try {
      const receipt = buildIncidentReceipt(safeStatus, userInput, sessionId);
      const txt = buildIncidentReceiptTxt(receipt);
      downloadBlob(txt, incidentReceiptFilename(receipt, "txt"), "text/plain;charset=utf-8");
    } catch (err) {
      console.error("[RunOutcomeCard] receipt build failed", err);
    }
  };

  const handleDownloadReceiptPdf = async () => {
    if (!row.receiptEligible) return;
    try {
      const receipt = buildIncidentReceipt(safeStatus, userInput, sessionId);
      const blob = await buildIncidentReceiptPdf(receipt);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = incidentReceiptFilename(receipt, "pdf");
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("[RunOutcomeCard] receipt PDF build failed", err);
    }
  };

  return (
    <Card
      className={`${band.border} ${band.bg} border`}
      data-testid={`run-outcome-card-${row.publicState}`}
      data-contract-row={row.id}
    >
      <CardContent className="p-5 space-y-4">
        {/* Slot 1: chip + band */}
        <div className="flex items-center gap-3">
          <Icon className={`w-5 h-5 ${band.text}`} />
          <Badge
            variant="outline"
            className={`h-6 px-2.5 text-xs font-semibold border ${band.border} ${band.text}`}
            data-testid="badge-public-state"
          >
            {displayChipLabel}
          </Badge>
        </div>

        {/* Slot 2: subline (locked copy) */}
        <p className="text-sm text-white/75 leading-relaxed" data-testid="text-public-subline">
          {row.subline}
        </p>

        {/* Slot 3: failure summary.
            Advisory rows: this block is suppressed — advisory IS a result,
            not a failure. "Why this run did not clear" was a forbidden phrase
            that wrongly framed advisory as broken. (Task #1736) */}
        {!isAdvisory && (
          <div className="space-y-1" data-testid="block-failure-summary">
            <div className="text-xs uppercase tracking-widest text-white/45">
              What happened
            </div>
            <p className="text-sm text-white/85 leading-relaxed">{failureSummary}</p>
          </div>
        )}

        {/* Slot 3b: withheld reason (Task #808) — specific sanitized reason when available */}
        {withheldReasonMessage && (
          <div className="space-y-1" data-testid="block-withheld-reason">
            <div className="text-xs uppercase tracking-widest text-white/45">
              Why this was withheld
            </div>
            <p className="text-sm text-white/80 leading-relaxed">{withheldReasonMessage}</p>
          </div>
        )}

        {/* Slot 4: failure reasons (bullets) */}
        {failureReasons.length > 0 && (
          <div className="space-y-1.5" data-testid="block-failure-reasons">
            <div className="text-xs uppercase tracking-widest text-white/45">
              Reasons
            </div>
            <ul className="space-y-1 list-disc list-inside text-sm text-white/75">
              {failureReasons.map((r, i) => (
                <li key={i} data-testid={`text-failure-reason-${i}`}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Slot 5: partial answer (only when contract row allows) */}
        {partialAnswer && (
          <div
            className="space-y-1 rounded-md border border-white/10 bg-white/[0.02] p-3"
            data-testid="block-partial-answer"
          >
            <div className="text-xs uppercase tracking-widest text-amber-400/80">
              Partial answer — not a verified call
            </div>
            <p className="text-sm text-white/80 leading-relaxed whitespace-pre-wrap">{partialAnswer}</p>
          </div>
        )}

        {/* Slot 6: scenarios */}
        {scenarios.length > 0 && (
          <div className="space-y-1.5" data-testid="block-scenarios">
            <div className="text-xs uppercase tracking-widest text-white/45">
              Scenarios
            </div>
            <ul className="space-y-2">
              {scenarios.map((s, i) => (
                <li key={i} className="text-sm text-white/75" data-testid={`text-scenario-${i}`}>
                  <span className="font-medium text-white/85">{s.label}: </span>
                  <span className="text-white/65">{s.condition} → </span>
                  <span>{s.outcome}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Slot 7: next steps */}
        {nextSteps.length > 0 && (
          <div className="space-y-1.5" data-testid="block-next-steps">
            <div className="text-xs uppercase tracking-widest text-white/45">
              Suggested next steps
            </div>
            <ul className="space-y-1 list-disc list-inside text-sm text-white/75">
              {nextSteps.map((s, i) => (
                <li key={i} data-testid={`text-next-step-${i}`}>{s}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Slot 8: confidence + integrity chip + action row */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-white/5">
          <div className="flex items-center gap-3 text-xs text-white/55">
            {integrity != null && scoreToLabel(integrity) != null && (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    data-testid="chip-integrity"
                    className="cursor-help underline-offset-2 underline decoration-dotted decoration-white/25 text-xs text-white/55"
                  >
                    Predictability: {scoreToLabel(integrity)}
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" className="max-w-[260px] text-xs px-3 py-2 border-cyan-500/20 bg-[#0b1018] text-cyan-200/70">
                  How consistently the analysis holds up across all steps. High means the reasoning is stable end-to-end.
                </PopoverContent>
              </Popover>
            )}
            {confidence != null && scoreToLabel(confidence) != null && (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    data-testid="chip-confidence"
                    className="cursor-help underline-offset-2 underline decoration-dotted decoration-white/25 text-xs text-white/55"
                  >
                    Reasoning: {scoreToLabel(confidence)}
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" className="max-w-[260px] text-xs px-3 py-2 border-cyan-500/20 bg-[#0b1018] text-cyan-200/70">
                  How strongly the analysis's own internal checks support a single, coherent conclusion. High means fewer contradictions.
                </PopoverContent>
              </Popover>
            )}
            {safeStatus.runId && (
              <span data-testid="chip-run-id">Run: {safeStatus.runId}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {row.actionRowVariant === "withheld_with_retry_only" && onRetry && (
              <Button
                size="sm"
                variant="outline"
                onClick={onRetry}
                data-testid="button-retry-run"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Retry
              </Button>
            )}
            {row.receiptEligible && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleDownloadReceipt}
                  data-testid="button-download-incident-receipt"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                  Incident Receipt (TXT)
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleDownloadReceiptPdf}
                  data-testid="button-download-incident-receipt-pdf"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                  Incident Receipt (PDF)
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (onSendReport) {
                      onSendReport();
                      return;
                    }
                    try {
                      const receipt = buildIncidentReceipt(safeStatus, userInput, sessionId);
                      const body = encodeURIComponent(buildIncidentReceiptTxt(receipt));
                      const subject = encodeURIComponent(`Incident Receipt — Run ${receipt.runId}`);
                      window.location.href = `mailto:?subject=${subject}&body=${body}`;
                    } catch (err) {
                      console.error("[RunOutcomeCard] send-report failed", err);
                    }
                  }}
                  data-testid="button-send-incident-report"
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  Send report
                </Button>
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
