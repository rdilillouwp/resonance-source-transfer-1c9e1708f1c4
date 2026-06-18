import { useState } from "react";
import { ChevronRight, ChevronDown, Download, RefreshCw, Loader2, Lock } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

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
  isAdmin?: boolean;
}

export function VerificationDisclosurePanel({
  sessionId,
  runId,
  verificationHash,
  completedStepCount,
  publicState,
  calibrationProfile: _calibrationProfile,
  onReproduce,
  isAdmin = false,
}: VerificationDisclosurePanelProps) {
  const [open, setOpen] = useState(isAdmin);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const { toast } = useToast();

  if (publicState !== "certified" && publicState !== "advisory") return null;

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
      <p
        className="text-[10px] font-mono leading-relaxed px-3 mb-1"
        style={{ color: "rgba(255,255,255,0.32)" }}
        data-testid="text-verification-summary-line"
      >
        This analysis includes cryptographic proof that it was produced and preserved by RESONANCE.
      </p>
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded transition-colors hover:bg-white/[0.02]"
        style={{
          background: "transparent",
          border: "1px solid rgba(0,229,255,0.12)",
          color: "rgba(0,229,255,0.72)",
          fontFamily: "ui-monospace, monospace",
          fontSize: "11px",
          fontWeight: 500,
          letterSpacing: "0.01em",
          borderRadius: "6px",
        }}
        data-testid="toggle-verification-disclosure"
      >
        <span className="flex items-center gap-1.5">
          <Lock className="w-3 h-3 opacity-70" style={{ color: "rgba(0,229,255,0.80)" }} />
          Verify this analysis
        </span>
        {open ? <ChevronDown className="w-3 h-3 opacity-50" /> : <ChevronRight className="w-3 h-3 opacity-50" />}
      </button>

      {open && (
        <div
          className="mt-1.5 mx-0.5 mb-2 rounded-lg p-3 space-y-3"
          style={{
            background: "rgba(0,229,255,0.018)",
            border: "1px solid rgba(0,229,255,0.12)",
            boxShadow: "inset 0 0 0 1px rgba(0,229,255,0.04)",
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
            isAdmin ? (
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
            ) : (
              <div data-testid="block-steps-completed">
                <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.32)" }} data-testid="text-steps-count">
                  {stepCount} verification steps completed
                </span>
              </div>
            )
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
