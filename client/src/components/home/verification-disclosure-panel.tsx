import { useState } from "react";
import { ChevronRight, ChevronDown, Download, RefreshCw, Loader2, Shield } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const INSTITUTIONAL_CONTEXTS = ["legal", "compliance", "research", "medical", "financial", "academic"];

function isInstitutionalContext(calibrationProfile: {
  contextPrimary: string;
  contextSecondary: string[] | null;
} | null | undefined): boolean {
  if (!calibrationProfile) return false;
  const primary = calibrationProfile.contextPrimary?.toLowerCase() ?? "";
  const secondaries = (calibrationProfile.contextSecondary ?? []).map(s => s.toLowerCase());
  return [primary, ...secondaries].some(ctx =>
    INSTITUTIONAL_CONTEXTS.some(inst => ctx.includes(inst))
  );
}

interface VerificationDisclosurePanelProps {
  sessionId: number | null;
  runId: string | null | undefined;
  verificationHash: string | null | undefined;
  completedStepCount: number;
  publicState: string | null | undefined;
  calibrationProfile: {
    decisionStyle: string;
    contextPrimary: string;
    contextSecondary: string[] | null;
    userGoalText: string | null;
  } | null | undefined;
  onReproduce?: () => void;
}

export function VerificationDisclosurePanel({
  sessionId,
  runId,
  verificationHash,
  completedStepCount,
  publicState,
  calibrationProfile,
  onReproduce,
}: VerificationDisclosurePanelProps) {
  const [open, setOpen] = useState(false);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const { toast } = useToast();

  if (publicState !== "certified" && publicState !== "advisory") return null;

  const institutional = isInstitutionalContext(calibrationProfile);
  const triggerLabel = institutional ? "Verification details" : "How was this produced?";

  const stepCount = Math.max(0, completedStepCount);
  const steps = Array.from({ length: stepCount }, (_, i) => `Step ${i + 1}`);

  const displayHash = verificationHash
    ? `${verificationHash.slice(0, 12)}...${verificationHash.slice(-8)}`
    : null;

  const handleDownloadCertificate = async () => {
    if (!sessionId || downloadingCert) return;
    setDownloadingCert(true);
    try {
      const res = await fetch(`/api/public/sessions/${sessionId}/certificate`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ message: "Failed to generate certificate" }));
        toast({ title: "Error", description: errData.message || "Certificate unavailable.", variant: "destructive" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `verification-certificate-${sessionId}.html`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Certificate downloaded", description: "Open the HTML file in a browser to view or print." });
    } catch {
      toast({ title: "Error", description: "Failed to download certificate.", variant: "destructive" });
    } finally {
      setDownloadingCert(false);
    }
  };

  return (
    <div className="px-1" data-testid="verification-disclosure-panel">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded transition-colors hover:bg-white/[0.02]"
        style={{
          background: "transparent",
          border: "none",
          color: institutional ? "rgba(250,204,21,0.70)" : "rgba(255,255,255,0.32)",
          fontFamily: "ui-monospace, monospace",
          fontSize: "11px",
          fontWeight: institutional ? 500 : 400,
          letterSpacing: institutional ? "0.01em" : undefined,
        }}
        data-testid="toggle-verification-disclosure"
      >
        <span className="flex items-center gap-1.5">
          {institutional && <Shield className="w-3 h-3 opacity-60" />}
          {triggerLabel} →
        </span>
        {open ? <ChevronDown className="w-3 h-3 opacity-40" /> : <ChevronRight className="w-3 h-3 opacity-40" />}
      </button>

      {open && (
        <div
          className="mt-1 mx-1 mb-2 rounded-lg p-3 space-y-3"
          style={{
            background: "rgba(0,229,255,0.022)",
            border: "1px solid rgba(0,229,255,0.08)",
          }}
          data-testid="verification-disclosure-content"
        >
          {runId && (
            <div data-testid="block-run-id">
              <div className="text-[10px] font-mono uppercase tracking-wider mb-0.5" style={{ color: "rgba(255,255,255,0.32)" }}>
                Run ID
              </div>
              <div className="text-[11px] font-mono break-all" style={{ color: "rgba(255,255,255,0.72)" }} data-testid="text-run-id">
                {runId}
              </div>
            </div>
          )}

          {verificationHash && (
            <div data-testid="block-verification-hash">
              <div className="text-[10px] font-mono uppercase tracking-wider mb-0.5" style={{ color: "rgba(255,255,255,0.32)" }}>
                Verification Hash
              </div>
              <div className="text-[11px] font-mono break-all" style={{ color: "rgba(255,255,255,0.72)" }} data-testid="text-verification-hash">
                {displayHash}
              </div>
            </div>
          )}

          {steps.length > 0 && (
            <div data-testid="block-steps-completed">
              <div className="text-[10px] font-mono uppercase tracking-wider mb-1" style={{ color: "rgba(255,255,255,0.32)" }}>
                Steps Completed
              </div>
              <div className="flex flex-wrap gap-1" data-testid="list-completed-steps">
                {steps.map(step => (
                  <span
                    key={step}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                    style={{
                      background: "rgba(0,229,255,0.05)",
                      border: "1px solid rgba(0,229,255,0.10)",
                      color: "rgba(0,229,255,0.65)",
                    }}
                    data-testid={`step-label-${step.replace(" ", "-").toLowerCase()}`}
                  >
                    {step}
                  </span>
                ))}
              </div>
            </div>
          )}

          <p
            className="text-[10px] font-mono leading-relaxed"
            style={{ color: "rgba(255,255,255,0.38)" }}
            data-testid="text-reproducibility-note"
          >
            This result can be reproduced identically using the Run ID above.
          </p>

          <div className="flex flex-wrap gap-2 pt-0.5">
            {sessionId && (
              <button
                onClick={handleDownloadCertificate}
                disabled={downloadingCert}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded text-[10px] font-mono transition-all duration-200 hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "rgba(0,229,255,0.07)",
                  border: "1px solid rgba(0,229,255,0.18)",
                  color: "rgba(0,229,255,0.82)",
                }}
                data-testid="button-download-verification-certificate"
              >
                {downloadingCert ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                {downloadingCert ? "Preparing..." : "Download Certificate"}
              </button>
            )}
            {onReproduce && (
              <button
                onClick={onReproduce}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded text-[10px] font-mono transition-all duration-200 hover:opacity-80"
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.09)",
                  color: "rgba(255,255,255,0.50)",
                }}
                data-testid="button-reproduce-this-run"
              >
                <RefreshCw className="w-3 h-3" />
                Reproduce This Run
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
