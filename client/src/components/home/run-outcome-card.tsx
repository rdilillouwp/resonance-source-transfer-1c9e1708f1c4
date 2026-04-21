// Task #888 — RunOutcomeCard.
//
// 8-slot card driven entirely by lookupContractRow + PUBLICATION_TRUST_COPY.
// Renders for `advisory` and `withheld` runs; the certified path uses the
// existing certified seal in comparison-panels.tsx.
//
// FAIL-CLOSED: if publicState is missing/unknown or the contract lookup
// returns null, falls back to FAIL_CLOSED_CONTRACT_ROW (withheld with no
// optional blocks).

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Lock, Download, RotateCcw } from "lucide-react";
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
} from "@/lib/buildIncidentReceipt";
import type { PublicStatus } from "@/components/home/types";

const STATE_TO_INTERNAL = {
  certified: "VALID_DECISION",
  advisory: "DEGRADED_DECISION",
  withheld: "HARDLOCK",
} as const;

function resolveContractRow(status: PublicStatus): HardlockPublicContractRow {
  if (!status.publicState) return FAIL_CLOSED_CONTRACT_ROW;
  const internal = STATE_TO_INTERNAL[status.publicState];
  // Without a deliverable.type from #889, fall back to the canonical
  // deliverable for the public state. fail-closed if anything mismatches.
  const deliverableType =
    status.deliverable?.type ??
    (status.publicState === "withheld"
      ? "withhold_message"
      : status.publicState === "advisory"
      ? "provisional_baseline_fallback"
      : "validated_public_decision_output");
  return lookupContractRow(internal, deliverableType) ?? FAIL_CLOSED_CONTRACT_ROW;
}

const BAND_STYLES = {
  cyan: { border: "border-cyan-500/30", bg: "bg-cyan-500/5", text: "text-cyan-400" },
  amber: { border: "border-amber-500/30", bg: "bg-amber-500/5", text: "text-amber-400" },
  red: { border: "border-red-500/30", bg: "bg-red-500/5", text: "text-red-400" },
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
  status: PublicStatus;
  userInput: string;
  sessionId: number | null;
  onRetry?: () => void;
}

export function RunOutcomeCard({ status, userInput, sessionId, onRetry }: RunOutcomeCardProps) {
  const row = resolveContractRow(status);
  const band = BAND_STYLES[row.bandColor];
  const integrity = typeof status.integrityScore === "number" ? status.integrityScore : null;
  const confidence = typeof status.confidenceScore === "number" ? status.confidenceScore : null;

  // Only render slot contents when the contract row allows it AND data exists.
  const failureSummary =
    typeof status.failureSummary === "string" && status.failureSummary.length > 0
      ? status.failureSummary
      : row.subline;
  const failureReasons = Array.isArray(status.failureReasons) ? status.failureReasons : [];
  const partialAnswer =
    row.partialAllowed &&
    status.deliverable?.type === "user_partial_answer" &&
    typeof status.deliverable.body === "string"
      ? status.deliverable.body
      : null;
  const scenarios = row.scenariosAllowed && Array.isArray(status.scenarios) ? status.scenarios : [];
  const nextSteps = row.nextStepsAllowed && Array.isArray(status.nextSteps) ? status.nextSteps : [];

  const handleDownloadReceipt = () => {
    if (!row.receiptEligible) return;
    try {
      const receipt = buildIncidentReceipt(status, userInput, sessionId);
      const txt = buildIncidentReceiptTxt(receipt);
      downloadBlob(txt, incidentReceiptFilename(receipt, "txt"), "text/plain;charset=utf-8");
    } catch (err) {
      console.error("[RunOutcomeCard] receipt build failed", err);
    }
  };

  const handleDownloadReceiptPdf = async () => {
    if (!row.receiptEligible) return;
    try {
      const receipt = buildIncidentReceipt(status, userInput, sessionId);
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

  const isWithheld = row.publicState === "withheld";
  const Icon = isWithheld ? Lock : AlertTriangle;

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
            className={`h-6 px-2.5 text-xs font-mono font-bold border ${band.border} ${band.text}`}
            data-testid="badge-public-state"
          >
            {row.chipLabel}
          </Badge>
        </div>

        {/* Slot 2: subline (locked copy) */}
        <p className="text-sm text-white/75 leading-relaxed" data-testid="text-public-subline">
          {row.subline}
        </p>

        {/* Slot 3: failure summary */}
        <div className="space-y-1" data-testid="block-failure-summary">
          <div className="text-[11px] font-mono uppercase tracking-widest text-white/45">
            Why this run did not clear
          </div>
          <p className="text-sm text-white/85 leading-relaxed">{failureSummary}</p>
        </div>

        {/* Slot 4: failure reasons (bullets) */}
        {failureReasons.length > 0 && (
          <div className="space-y-1.5" data-testid="block-failure-reasons">
            <div className="text-[11px] font-mono uppercase tracking-widest text-white/45">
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
            <div className="text-[11px] font-mono uppercase tracking-widest text-amber-400/80">
              Partial answer — not a verified call
            </div>
            <p className="text-sm text-white/80 leading-relaxed whitespace-pre-wrap">{partialAnswer}</p>
          </div>
        )}

        {/* Slot 6: scenarios */}
        {scenarios.length > 0 && (
          <div className="space-y-1.5" data-testid="block-scenarios">
            <div className="text-[11px] font-mono uppercase tracking-widest text-white/45">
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
            <div className="text-[11px] font-mono uppercase tracking-widest text-white/45">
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
          <div className="flex items-center gap-3 text-[11px] font-mono text-white/55">
            {integrity != null && (
              <span data-testid="chip-integrity">Integrity: {integrity}%</span>
            )}
            {confidence != null && (
              <span data-testid="chip-confidence">Confidence: {confidence}%</span>
            )}
            {status.runId && (
              <span data-testid="chip-run-id">Run: {status.runId}</span>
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
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
