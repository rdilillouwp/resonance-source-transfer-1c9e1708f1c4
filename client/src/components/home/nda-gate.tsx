import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Shield, AlertTriangle, ChevronDown, ChevronUp, Loader2, CheckCircle2, Lock } from "lucide-react";

interface NdaInfo {
  required: boolean;
  ndaVersionId: number;
  versionNumber: number;
  contentText: string;
  contentHash: string;
  effectiveDate: string;
  accessTier: string | null;
  alreadyAccepted: boolean;
}

interface NdaGateProps {
  inviteCode: string;
  onAccepted: (accessTier: string | null) => void;
  /** Soft-gate only: lets user dismiss without accepting. Server still blocks operations. */
  onSkip?: () => void;
}

const ACCESS_TIER_LABELS: Record<string, string> = {
  public: "Public (Marketing Only)",
  nda_demo: "NDA Demo — Limited Runs",
  pilot: "Pilot Customer — Full Uploads",
  strategic: "Strategic Partner — Expanded Access",
  acquisition_dd: "Acquisition Due Diligence — Full Review",
};

export function NdaGate({ inviteCode, onAccepted, onSkip }: NdaGateProps) {
  const { toast } = useToast();
  const [ndaInfo, setNdaInfo] = useState<NdaInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [confirmationText, setConfirmationText] = useState("");
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const code = inviteCode.trim().toUpperCase();
    fetch(`/api/public/nda/${encodeURIComponent(code)}`, { credentials: "include" })
      .then(r => r.json())
      .then(data => {
        if (!data.required) {
          onAccepted(null);
          return;
        }
        setNdaInfo(data);
        if (data.alreadyAccepted) {
          setAccepted(true);
          setTimeout(() => onAccepted(data.accessTier), 800);
        }
      })
      .catch(() => setError("Failed to load the confidentiality agreement. Please try again."))
      .finally(() => setLoading(false));
  }, [inviteCode]);

  const handleScroll = () => {
    if (!contentRef.current) return;
    const el = contentRef.current;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (nearBottom) setScrolled(true);
  };

  const handleAccept = async () => {
    if (!ndaInfo) return;
    if (confirmationText.trim().toUpperCase() !== "I AGREE") {
      toast({ title: "Confirmation required", description: "Please type 'I AGREE' exactly to confirm acceptance.", variant: "destructive" });
      return;
    }
    if (!scrolled) {
      toast({ title: "Please read the agreement", description: "Scroll through the full agreement before accepting.", variant: "destructive" });
      return;
    }

    setAccepting(true);
    try {
      // Fetch the inviteCodeId from the NDA info endpoint to include in acceptance
      const codeInfoRes = await fetch(`/api/public/nda/${encodeURIComponent(inviteCode.trim().toUpperCase())}`, { credentials: "include" });
      const codeInfo = codeInfoRes.ok ? await codeInfoRes.json() : {};

      const res = await fetch("/api/public/nda/accept", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ndaVersionId: ndaInfo.ndaVersionId,
          inviteCodeId: codeInfo.inviteCodeId,
          confirmationText: confirmationText.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAccepted(true);
        toast({ title: "Agreement accepted", description: "Your acceptance has been securely recorded." });
        setTimeout(() => onAccepted(data.accessTier ?? ndaInfo.accessTier), 1200);
      } else {
        setError(data.message ?? "Failed to record acceptance.");
      }
    } catch {
      setError("Connection error. Please try again.");
    } finally {
      setAccepting(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center" style={{ background: "rgba(4,8,14,0.97)" }} data-testid="nda-gate-loading">
        <Loader2 className="w-10 h-10 animate-spin" style={{ color: "rgba(0,229,255,0.70)" }} />
      </div>
    );
  }

  if (!ndaInfo) return null;

  if (accepted) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" style={{ background: "rgba(4,8,14,0.97)" }} data-testid="nda-gate-accepted">
        <div className="text-center">
          <CheckCircle2 className="w-14 h-14 mx-auto mb-4" style={{ color: "rgba(34,197,94,0.80)" }} />
          <div className="font-orbitron text-sm tracking-[0.2em] uppercase mb-2" style={{ color: "rgba(34,197,94,0.90)" }}>Agreement Accepted</div>
          <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>
            Your acceptance has been cryptographically recorded. Continuing...
          </div>
        </div>
      </div>
    );
  }

  const tierLabel = ndaInfo.accessTier ? (ACCESS_TIER_LABELS[ndaInfo.accessTier] ?? ndaInfo.accessTier) : null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4" style={{ background: "rgba(4,8,14,0.98)" }} data-testid="nda-gate-modal">
      <div
        className="relative w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #131920 0%, #0d1420 60%, #09101a 100%)",
          border: "1px solid rgba(251,191,36,0.25)",
          boxShadow: "0 0 60px rgba(251,191,36,0.06), 0 0 0 1px rgba(251,191,36,0.08), inset 0 1px 0 rgba(251,191,36,0.06)",
        }}
      >
        {/* Header */}
        <div className="flex-none px-5 py-4 sm:px-6 sm:py-5 border-b" style={{ borderColor: "rgba(251,191,36,0.12)" }}>
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center flex-none mt-0.5"
              style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.30)" }}
            >
              <Shield className="w-5 h-5" style={{ color: "rgba(251,191,36,0.85)" }} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-orbitron text-[11px] tracking-[0.25em] uppercase leading-none mb-1" style={{ color: "rgba(251,191,36,0.80)" }}>
                RESONANCE — Confidentiality Required
              </div>
              <div className="text-sm font-medium leading-snug" style={{ color: "rgba(229,233,240,0.90)" }}>
                Non-Disclosure Agreement
              </div>
              <div className="text-[11px] font-mono mt-1" style={{ color: "rgba(229,233,240,0.50)" }}>
                Version {ndaInfo.versionNumber} · Effective {new Date(ndaInfo.effectiveDate).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-lg px-3 py-2.5" style={{ background: "rgba(251,191,36,0.06)", border: "1px solid rgba(251,191,36,0.14)" }}>
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 flex-none mt-0.5" style={{ color: "rgba(251,191,36,0.75)" }} />
              <div className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.65)" }}>
                Access to this platform requires acceptance of a binding confidentiality agreement. You cannot execute protocol runs, upload documents, or access analysis outputs until you have read and accepted the terms below.
                {tierLabel && (
                  <span className="block mt-1" style={{ color: "rgba(0,229,255,0.65)" }}>
                    Access tier upon acceptance: <strong>{tierLabel}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Agreement text */}
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          <div className="flex-none px-5 pt-3 pb-2 sm:px-6">
            <button
              data-testid="button-nda-toggle-expand"
              onClick={() => setExpanded(p => !p)}
              className="flex items-center gap-1.5 text-xs font-mono transition-colors"
              style={{ color: "rgba(0,229,255,0.60)" }}
            >
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              {expanded ? "Collapse agreement text" : "Expand agreement text (required to accept)"}
            </button>
          </div>

          {expanded && (
            <div
              ref={contentRef}
              onScroll={handleScroll}
              className="flex-1 mx-5 sm:mx-6 mb-3 overflow-y-auto rounded-lg text-[11px] font-mono leading-relaxed whitespace-pre-wrap"
              style={{
                background: "rgba(4,6,10,0.80)",
                border: "1px solid rgba(0,229,255,0.08)",
                color: "rgba(200,210,220,0.75)",
                padding: "1rem",
                maxHeight: "220px",
              }}
              data-testid="nda-content-scroll"
            >
              {ndaInfo.contentText}
            </div>
          )}

          {expanded && !scrolled && (
            <div className="flex-none mx-5 sm:mx-6 mb-2 text-[10px] font-mono text-center" style={{ color: "rgba(251,191,36,0.55)" }}>
              Scroll to the bottom of the agreement to enable acceptance
            </div>
          )}
        </div>

        {/* Footer / acceptance form */}
        <div className="flex-none px-5 pb-5 sm:px-6 sm:pb-6 border-t pt-4" style={{ borderColor: "rgba(251,191,36,0.10)" }}>
          <div className="mb-3 flex items-center gap-2">
            <Lock className="w-3 h-3 flex-none" style={{ color: "rgba(0,229,255,0.50)" }} />
            <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
              Agreement hash: <span style={{ color: "rgba(0,229,255,0.45)" }}>{ndaInfo.contentHash.slice(0, 16)}…</span>
              &nbsp;·&nbsp;Your acceptance will be cryptographically recorded with timestamp, IP, and session metadata.
            </div>
          </div>

          <div className="mb-3">
            <div className="text-[11px] font-mono mb-1.5" style={{ color: "rgba(229,233,240,0.60)" }}>
              Type <strong style={{ color: "rgba(251,191,36,0.85)" }}>I AGREE</strong> to confirm you have read and accept the confidentiality agreement:
            </div>
            <input
              data-testid="input-nda-confirmation"
              type="text"
              placeholder="I AGREE"
              value={confirmationText}
              onChange={e => setConfirmationText(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleAccept(); }}
              className="w-full rounded-lg px-3 py-2 text-sm font-mono placeholder:text-white/30 focus:outline-none"
              style={{
                background: "rgba(255,255,255,0.04)",
                border: `1px solid ${confirmationText.trim().toUpperCase() === "I AGREE" ? "rgba(34,197,94,0.35)" : "rgba(251,191,36,0.18)"}`,
                color: "rgba(229,233,240,0.85)",
                fontSize: "16px",
              }}
            />
          </div>

          {error && (
            <div className="mb-3 text-xs font-mono" style={{ color: "rgba(239,68,68,0.80)" }} data-testid="nda-error">
              {error}
            </div>
          )}

          <div className="flex gap-2.5">
            <Button
              data-testid="button-nda-accept"
              onClick={handleAccept}
              disabled={accepting || confirmationText.trim().toUpperCase() !== "I AGREE" || (!scrolled && expanded)}
              className="flex-1 font-orbitron text-[11px] tracking-widest"
              style={{
                background: confirmationText.trim().toUpperCase() === "I AGREE" ? "rgba(34,197,94,0.85)" : "rgba(255,255,255,0.06)",
                color: confirmationText.trim().toUpperCase() === "I AGREE" ? "#000" : "rgba(229,233,240,0.45)",
                border: "1px solid rgba(34,197,94,0.25)",
                transition: "all 0.2s",
              }}
            >
              {accepting ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-2" /> : <Shield className="w-3.5 h-3.5 mr-2" />}
              ACCEPT & CONTINUE
            </Button>
          </div>

          {onSkip && (
            <div className="mt-3">
              <button
                data-testid="button-nda-skip"
                onClick={onSkip}
                className="w-full text-[10px] font-mono text-center transition-colors hover:underline"
                style={{ color: "rgba(229,233,240,0.35)" }}
              >
                Skip for now — analysis features will be restricted until accepted
              </button>
            </div>
          )}

          <div className="mt-3 text-[10px] font-mono text-center" style={{ color: "rgba(229,233,240,0.35)" }}>
            By accepting, you acknowledge you have the authority to bind yourself or your organization to these terms.
            {!onSkip && " Declining will cancel access to this platform session."}
          </div>
        </div>
      </div>
    </div>
  );
}
