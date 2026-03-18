import { useState, useMemo, useEffect } from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { startBehavioralTracking, stopBehavioralTracking, trackSaveBookmark, trackShare } from "@/lib/behavioral-tracker";
import {
  Shield, CheckCircle2, Lock, Copy, Download, ChevronDown, ChevronRight,
  AlertCircle, Hash, Clock, Loader2, ExternalLink, MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "complete" | "retry" | "hardlock" | "skipped" | "pending" | "processing";
  retries: number;
  externalConstraintRetries?: number;
}

interface SessionProof {
  runId: string;
  protocolVersion: string;
  inputHash: string;
  executionHash: string;
  validationResult: string;
}

interface PublicSessionViewData {
  sessionId: number;
  status: "completed" | "hardlocked";
  provider: string;
  createdAt: string;
  routeProfile: string;
  standardOutput: string | null;
  userInput: string | null;
  protocolOutput: string | null;
  integrityScore: number;
  proof: SessionProof | null;
  phaseTimeline: PhaseTimelineEntry[];
  totalRetries: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  completedCount: number;
  routePhaseCount: number;
  hardlockReason: string | null;
}

const PHASE_DESCRIPTIONS: Record<string, { name: string; desc: string }> = {
  "1": { name: "Step 1", desc: "Analysis phase" },
  "2": { name: "Step 2", desc: "Analysis phase" },
  "3": { name: "Step 3", desc: "Analysis phase" },
  "4": { name: "Step 4", desc: "Analysis phase" },
  "5": { name: "Step 5", desc: "Analysis phase" },
  "6": { name: "Step 6", desc: "Analysis phase" },
  "7": { name: "Step 7", desc: "Analysis phase" },
  "8": { name: "Step 8", desc: "Analysis phase" },
  "9": { name: "Step 9", desc: "Analysis phase" },
  "9b": { name: "Step 9b", desc: "Evidence credibility" },
  "10": { name: "Step 10", desc: "Analysis phase" },
  "11": { name: "Step 11", desc: "Analysis phase" },
  "12": { name: "Step 12", desc: "Analysis phase" },
  "13": { name: "Step 13", desc: "Analysis phase" },
  "14": { name: "Step 14", desc: "Analysis phase" },
  "15": { name: "Step 15", desc: "Analysis phase" },
  "15b": { name: "Step 15b", desc: "Resonance synthesis" },
  "16": { name: "Step 16", desc: "Analysis phase" },
  "17": { name: "Step 17", desc: "Quality assurance" },
  "18": { name: "Step 18", desc: "Quality assurance" },
  "19": { name: "Step 19", desc: "Quality assurance" },
  "20": { name: "Step 20", desc: "Quality assurance" },
  "21": { name: "Step 21", desc: "Quality assurance" },
  "22": { name: "Step 22", desc: "Quality assurance" },
  "23": { name: "Step 23", desc: "Quality assurance" },
  "24": { name: "Step 24", desc: "Quality assurance" },
  "P1": { name: "Psych 1", desc: "Psychological analysis" },
  "P2": { name: "Psych 2", desc: "Psychological analysis" },
  "P3": { name: "Psych 3", desc: "Psychological analysis" },
  "P4": { name: "Psych 4", desc: "Psychological analysis" },
  "P5": { name: "Psych 5", desc: "Psychological analysis" },
  "P6": { name: "Psych 6", desc: "Psychological analysis" },
  "P7": { name: "Psych 7", desc: "Psychological analysis" },
  "P8": { name: "Psych 8", desc: "Psychological analysis" },
  "P9": { name: "Psych 9", desc: "Psychological analysis" },
  "P10": { name: "Psych 10", desc: "Psychological analysis" },
};

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
        style={{ background: "rgba(0,229,255,0.15)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
        data-testid="badge-session-status">
        <CheckCircle2 className="w-3.5 h-3.5" /> Approved
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full bg-red-950/40 border border-destructive/30 text-destructive"
      data-testid="badge-session-status">
      <Lock className="w-3.5 h-3.5" /> Needs Review
    </span>
  );
}

function PhaseBreakdownAccordion({ phaseTimeline }: { phaseTimeline: { phaseNumber: number | string; state: string; retries: number; externalConstraintRetries?: number }[] }) {
  const [expandedPhases, setExpandedPhases] = useState<Set<number | string>>(new Set());

  const togglePhase = (num: number | string) => {
    setExpandedPhases(prev => {
      const next = new Set(prev);
      if (next.has(num)) next.delete(num); else next.add(num);
      return next;
    });
  };

  const stateConfig: Record<string, { color: string; bg: string; label: string }> = {
    complete: { color: "rgba(0,229,255,0.85)", bg: "rgba(0,229,255,0.08)", label: "Done" },
    hardlock: { color: "rgba(255,92,92,0.8)", bg: "rgba(255,92,92,0.08)", label: "Blocked" },
    retry: { color: "rgba(225,29,72,0.8)", bg: "rgba(225,29,72,0.08)", label: "Rechecked" },
    skipped: { color: "rgba(255,255,255,0.2)", bg: "rgba(255,255,255,0.02)", label: "Skipped" },
    pending: { color: "rgba(255,255,255,0.15)", bg: "rgba(255,255,255,0.02)", label: "Waiting" },
  };

  return (
    <div className="space-y-1" data-testid="phase-breakdown-accordion">
      {phaseTimeline.map(p => {
        const info = PHASE_DESCRIPTIONS[p.phaseNumber];
        const cfg = stateConfig[p.state] || stateConfig.pending;
        const isExpanded = expandedPhases.has(p.phaseNumber);

        return (
          <div key={p.phaseNumber} className="rounded-lg overflow-hidden transition-all"
            style={{ background: cfg.bg, border: `1px solid ${cfg.color}20` }}
            data-testid={`phase-row-${p.phaseNumber}`}>
            <button
              onClick={() => togglePhase(p.phaseNumber)}
              className="w-full flex items-center gap-3 px-3 py-2 text-left hover:opacity-80 transition-opacity"
              data-testid={`button-phase-toggle-${p.phaseNumber}`}
            >
              <div className="w-6 h-6 rounded flex items-center justify-center text-sm font-bold shrink-0"
                style={{ background: cfg.color, color: p.state === "skipped" || p.state === "pending" ? "rgba(255,255,255,0.4)" : "#0a0e14" }}>
                {p.phaseNumber}
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-sm font-semibold" style={{ color: cfg.color }}>
                  {info?.name || `Step ${p.phaseNumber}`}
                </span>
              </div>
              <span className="text-sm font-bold px-2 py-0.5 rounded shrink-0"
                style={{ color: cfg.color, background: `${cfg.color}15` }}>
                {cfg.label}
              </span>
              {p.retries > 0 && (
                <span className="text-sm shrink-0" style={{ color: (p.externalConstraintRetries ?? 0) >= p.retries ? "rgba(96,165,250,0.7)" : "rgba(225,29,72,0.7)" }}>
                  x{p.retries}{(p.externalConstraintRetries ?? 0) > 0 ? "†" : ""}
                </span>
              )}
              {isExpanded
                ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: cfg.color }} />
                : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: cfg.color }} />}
            </button>
            {isExpanded && info && (
              <div className="px-3 pb-2 pl-12">
                <p className="text-sm" style={{ color: "rgba(255,255,255,0.35)" }}>
                  {info.desc}
                </p>
                {p.retries > 0 && (
                  <p className="text-sm mt-1" style={{ color: (p.externalConstraintRetries ?? 0) >= p.retries ? "rgba(96,165,250,0.5)" : "rgba(225,29,72,0.5)" }}>
                    {(p.externalConstraintRetries ?? 0) >= p.retries
                      ? `${p.retries} quality check${p.retries === 1 ? "" : "s"} (external constraint — not penalized)`
                      : (p.externalConstraintRetries ?? 0) > 0
                        ? `${p.retries} quality check${p.retries === 1 ? "" : "s"} (${p.externalConstraintRetries} external constraint)`
                        : `Required ${p.retries} quality check${p.retries === 1 ? "" : "s"} to pass`}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CertificationSeal({ status, integrityScore }: { status: string; integrityScore: number }) {
  const isCertified = status === "completed";
  return (
    <div className="flex flex-col items-center gap-3 py-6" data-testid="certification-seal">
      <div className={`w-24 h-24 rounded-full border-2 flex items-center justify-center ${
        isCertified ? "border-[#00e5ff]/40" : "border-destructive/40"
      }`} style={{
        background: isCertified ? "rgba(0,229,255,0.06)" : "rgba(239,68,68,0.06)",
        boxShadow: isCertified ? "0 0 40px rgba(0,229,255,0.15), inset 0 0 20px rgba(0,229,255,0.05)" : "0 0 40px rgba(239,68,68,0.1)"
      }}>
        {isCertified
          ? <Shield className="w-10 h-10" style={{ color: "#00e5ff" }} />
          : <Lock className="w-10 h-10 text-destructive/70" />}
      </div>
      <div className="text-center">
        <div className="font-orbitron text-sm tracking-[0.3em] font-bold"
          style={{ color: isCertified ? "#00e5ff" : "hsl(var(--destructive))" }}>
          {isCertified ? "APPROVED" : "NEEDS REVIEW"}
        </div>
        <div className="text-sm mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>
          Quality Score: {integrityScore}%
        </div>
      </div>
    </div>
  );
}

function generateCertificationDoc(data: PublicSessionViewData): string {
  const timestamp = new Date(data.createdAt).toISOString();
  const lines = [
    "╔══════════════════════════════════════════════════════════════╗",
    "║              RESONANCE — ANALYSIS REPORT                    ║",
    "╚══════════════════════════════════════════════════════════════╝",
    "",
    `Run ID:            ${data.proof?.runId || "N/A"}`,
    `Session ID:        ${data.sessionId}`,
    `Version:           ${data.proof?.protocolVersion || "1.1"}`,
    `Timestamp:         ${timestamp}`,
    `Model Provider:    ${data.provider}`,
    `Route Profile:     ${data.routeProfile}`,
    `Status:            ${data.status === "completed" ? "APPROVED" : "NEEDS REVIEW"}`,
    "",
    "─── ANALYSIS METRICS ─────────────────────────────────────────",
    "",
    `Quality Score:     ${data.integrityScore}%`,
    `Steps Completed:   ${data.completedCount} / ${data.routePhaseCount}`,
    `Quality Checks:    ${data.totalRetries}${(data.externalConstraintRetries ?? 0) > 0 ? ` (${data.externalConstraintRetries} external constraint, not penalized)` : ""}`,
    `Result: ${data.proof?.validationResult || "N/A"}`,
    "",
    "─── VERIFICATION ─────────────────────────────────────────────",
    "",
    `Input Hash:        ${data.proof?.inputHash || "N/A"}`,
    `Verification ID:    ${data.proof?.executionHash || "N/A"}`,
    "",
    "─── STEP SUMMARY ─────────────────────────────────────────────",
    "",
  ];

  if (data.phaseTimeline) {
    data.phaseTimeline.forEach((p: PhaseTimelineEntry) => {
      const info = PHASE_DESCRIPTIONS[p.phaseNumber];
      const status = p.state === "retry" ? "CHECK" : p.state === "complete" ? "PASS" : p.state === "skipped" ? "SKIP" : p.state === "hardlock" ? "PAUSE" : p.state.toUpperCase();
      const retryInfo = p.retries > 0 ? ` (${p.retries} checks)` : "";
      lines.push(`  Step ${String(p.phaseNumber).padStart(2, "0")}: [${status.padEnd(5)}] ${info?.name || `Step ${p.phaseNumber}`}${retryInfo}`);
    });
  }

  if (data.userInput) {
    lines.push("");
    lines.push("─── USER INPUT ───────────────────────────────────────────────");
    lines.push("");
    lines.push(data.userInput);
  }

  lines.push("");
  lines.push("─── VALIDATED OUTPUT ──────────────────────────────────────────");
  lines.push("");

  if (data.protocolOutput) {
    lines.push(data.protocolOutput);
  } else if (data.hardlockReason) {
    lines.push("[OUTPUT HELD BACK — NEEDS REVIEW]");
    lines.push(data.hardlockReason);
  }

  lines.push("");
  lines.push("──────────────────────────────────────────────────────────────");
  lines.push("This report was generated by RESONANCE AI Content Analysis");
  lines.push(`Engine v${data.proof?.protocolVersion || "1.1"}. The verification hash above can be`);
  lines.push("used to confirm the authenticity and quality of this output.");
  lines.push("");
  lines.push("This system is engineered for structured, high-confidence");
  lines.push("analysis with built-in validation layers. As with all AI");
  lines.push("systems, rare imperfections are possible, but safeguards");
  lines.push("are in place to minimize them.");
  lines.push("──────────────────────────────────────────────────────────────");

  return lines.join("\n");
}

function SessionRequestAccessDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    company: "",
    reason: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setFormError(null);
    if (!formData.fullName.trim() || !formData.email.trim() || formData.reason.trim().length < 10) {
      setFormError("Please fill in all required fields. Reason must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFormError(data.error || "Failed to submit request.");
        return;
      }
      setSubmitted(true);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    background: "rgba(6,8,12,0.8)",
    border: "1px solid rgba(0,229,255,0.25)",
    color: "#e5e9f0",
    fontSize: "16px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-1.5rem))]" style={{ background: "#0c1018", border: "1px solid rgba(0,229,255,0.25)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="text-base uppercase tracking-wider" style={{ color: "#00e5ff" }} data-testid="text-request-access-title">
            {submitted ? "Request Submitted" : "Request Access"}
          </DialogTitle>
          {!submitted && (
            <DialogDescription className="text-sm" style={{ color: "rgba(229,233,240,0.5)" }}>
              Request an invite code to use RESONANCE.
            </DialogDescription>
          )}
        </DialogHeader>

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#00e5ff" }} />
            <p className="text-sm" style={{ color: "rgba(229,233,240,0.7)" }} data-testid="text-request-access-success">
              Your request has been submitted for review. You will receive an invite code once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-sm" style={{ borderColor: "rgba(0,229,255,0.3)", color: "#00e5ff" }} data-testid="button-close-request-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-full-name" />
              </div>
              <div>
                <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Email *</label>
                <input type="email" value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-email" />
              </div>
            </div>
            <div>
              <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Company / Organization (optional)</label>
              <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-company" />
            </div>
            <div>
              <label className="text-sm uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.6)" }}>Why do you want access? * (min 10 chars)</label>
              <Textarea value={formData.reason} onChange={e => setFormData(d => ({ ...d, reason: e.target.value }))} rows={3} className="font-mono" style={{ ...inputStyle, resize: "none", fontSize: "16px" }} data-testid="textarea-request-reason" />
            </div>
            {formError && <p className="text-sm text-red-400" data-testid="text-request-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-sm" style={{ borderColor: "rgba(0,229,255,0.2)", color: "rgba(229,233,240,0.5)" }} data-testid="button-cancel-request-access">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="text-sm" style={{ background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.4)", color: "#00e5ff" }} data-testid="button-submit-request-access">
                {submitting ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function SessionView() {
  const params = useParams<{ id: string }>();
  const sessionId = Number(params.id);
  const { toast } = useToast();
  const [phaseBreakdownOpen, setPhaseBreakdownOpen] = useState(false);
  const [requestAccessOpen, setRequestAccessOpen] = useState(false);
  const [hardlockNoticeOpen, setHardlockNoticeOpen] = useState(false);

  useEffect(() => {
    if (sessionId > 0) {
      startBehavioralTracking(sessionId);
      return () => stopBehavioralTracking();
    }
  }, [sessionId]);

  const { data, isLoading, error } = useQuery<PublicSessionViewData>({
    queryKey: ["/api/public/session", sessionId, "view"],
    queryFn: async () => {
      const res = await fetch(`/api/public/session/${sessionId}/view`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Session not available" }));
        throw new Error(err.message);
      }
      return res.json();
    },
    enabled: !isNaN(sessionId),
  });

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    trackShare(sessionId, "clipboard");
    toast({ title: "Link copied", description: "Shareable link copied to clipboard" });
  };

  const handleDownloadCert = () => {
    if (!data) return;
    trackSaveBookmark(sessionId);
    const doc = generateCertificationDoc(data);
    const blob = new Blob([doc], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-certification-${data.proof?.runId || sessionId}.txt`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060d14" }}>
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#00e5ff" }} />
          <span className="text-sm" style={{ color: "rgba(0,229,255,0.5)" }}>Loading session...</span>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060d14" }}>
        <div className="flex flex-col items-center gap-4 text-center max-w-md">
          <AlertCircle className="w-10 h-10 text-destructive/60" />
          <h2 className="font-orbitron text-lg tracking-wider text-white/60">Session Not Available</h2>
          <p className="text-sm text-white/30">
            {(error as Error)?.message || "This session could not be found or is not yet complete."}
          </p>
          <a href="/" className="text-sm px-4 py-2 rounded-lg" style={{ color: "#00e5ff", border: "1px solid rgba(0,229,255,0.3)" }}>
            Return Home
          </a>
        </div>
      </div>
    );
  }

  const passedCount = data.phaseTimeline?.filter((p: PhaseTimelineEntry) => p.state === "complete" || p.state === "retry").length || 0;
  const skippedCount = data.phaseTimeline?.filter((p: PhaseTimelineEntry) => p.state === "skipped").length || 0;

  return (
    <div className="min-h-screen" style={{ background: "#060d14" }}>
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
        <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-gold" />
        <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-amber" />
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Shield className="w-5 h-5" style={{ color: "#00e5ff" }} />
            <span className="font-orbitron text-sm tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.6)" }}>
              RESONANCE
            </span>
          </div>
          <StatusBadge status={data.status} />
        </div>

        <CertificationSeal status={data.status} integrityScore={data.integrityScore} />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { label: "RUN ID", value: data.proof?.runId, icon: Hash },
            { label: "QUALITY", value: `${data.integrityScore}%`, icon: Shield },
            { label: "STEPS", value: `${data.completedCount}/${data.routePhaseCount}`, icon: CheckCircle2 },
            { label: "TIMESTAMP", value: new Date(data.createdAt).toLocaleDateString(), icon: Clock },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-lg p-3 text-center" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.10)" }}>
              <Icon className="w-3.5 h-3.5 mx-auto mb-1" style={{ color: "rgba(0,229,255,0.4)" }} />
              <div className="text-sm uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>{label}</div>
              <div className="text-sm font-bold mt-0.5" style={{ color: "rgba(0,229,255,0.75)" }}>{value || "—"}</div>
            </div>
          ))}
        </div>

        <div className="flex gap-2 mb-6">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyLink}
            className="flex-1 gap-2 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
            data-testid="button-copy-link"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Share Link
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCert}
            className="flex-1 gap-2 text-sm border-[#00e5ff]/20 text-[#00e5ff]/70 hover:bg-[#00e5ff]/10 hover:text-[#00e5ff]"
            data-testid="button-download-cert"
          >
            <Download className="w-3.5 h-3.5" /> Download Report
          </Button>
        </div>

        {data.userInput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(26,18,0,0.2)", border: "1px solid rgba(255,255,255,0.10)" }}>
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.02)" }}>
              <MessageSquare className="w-3.5 h-3.5" style={{ color: "rgba(255,255,255,0.5)" }} />
              <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(255,255,255,0.5)" }}>Your Input</span>
            </div>
            <div className="p-4">
              <pre className="text-sm font-mono text-white/60 whitespace-pre-wrap break-words leading-relaxed" data-testid="text-user-input">
                {data.userInput}
              </pre>
            </div>
          </div>
        )}

        {data.protocolOutput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(26,18,0,0.2)", border: "1px solid rgba(0,229,255,0.15)" }}>
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.04)" }}>
              <Shield className="w-3.5 h-3.5" style={{ color: "#00e5ff" }} />
              <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.85)" }}>Verified Analysis Output</span>
            </div>
            <div className="p-4">
              <pre className="text-sm font-mono text-white/75 whitespace-pre-wrap break-words leading-relaxed" data-testid="text-protocol-output">
                {data.protocolOutput}
              </pre>
            </div>
          </div>
        )}

        {data.standardOutput && !(data.status === "hardlocked" && !data.protocolOutput) && (
          <div className="rounded-xl overflow-hidden mb-6 glass-panel">
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
              <span className="text-sm font-bold text-white/45">Standard AI Response</span>
              <span className="text-sm text-white/20 border border-white/8 px-2 py-0.5 rounded">Unverified</span>
            </div>
            <div className="p-4">
              <pre className="text-sm font-mono text-white/50 whitespace-pre-wrap break-words leading-relaxed" data-testid="text-baseline-output">
                {data.standardOutput}
              </pre>
            </div>
          </div>
        )}

        {data.status === "hardlocked" && !data.protocolOutput && data.standardOutput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(26,18,0,0.2)", border: "1px solid rgba(255,255,255,0.10)" }}>
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(255,255,255,0.02)" }}>
              <span className="text-sm font-bold text-white/50">AI Response</span>
              <span className="text-sm text-white/20 border border-white/8 px-2 py-0.5 rounded">Unverified</span>
            </div>
            <div className="p-4">
              <pre className="text-sm font-mono text-white/65 whitespace-pre-wrap break-words leading-relaxed" data-testid="text-standard-output-fallback">
                {data.standardOutput}
              </pre>
            </div>
          </div>
        )}

        {data.status === "hardlocked" && !data.protocolOutput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.10)" }}>
            <button
              onClick={() => setHardlockNoticeOpen(!hardlockNoticeOpen)}
              className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:opacity-80 transition-opacity"
              data-testid="button-hardlock-notice-toggle"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(239,68,68,0.45)" }} />
              <span className="text-sm font-semibold flex-1" style={{ color: "rgba(239,68,68,0.50)" }}>
                Analysis could not verify this content
              </span>
              {hardlockNoticeOpen
                ? <ChevronDown className="w-3.5 h-3.5" style={{ color: "rgba(239,68,68,0.3)" }} />
                : <ChevronRight className="w-3.5 h-3.5" style={{ color: "rgba(239,68,68,0.3)" }} />}
            </button>
            {hardlockNoticeOpen && (
              <div className="px-4 pb-3 space-y-2 border-t" style={{ borderColor: "rgba(239,68,68,0.06)" }}>
                <p className="text-sm text-white/40 leading-relaxed pt-2">
                  {data.hardlockReason ?? "The analysis could not approve this output."}
                </p>
                <p className="text-sm text-white/35 leading-relaxed">
                  Our multi-step review could not approve this content. The AI response shown above has not been verified.
                </p>
              </div>
            )}
          </div>
        )}

        {data.phaseTimeline && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}>
            <button
              onClick={() => setPhaseBreakdownOpen(!phaseBreakdownOpen)}
              className="w-full px-4 py-3 flex items-center justify-between hover:opacity-80 transition-opacity"
              data-testid="button-toggle-phase-breakdown"
            >
              <div className="flex items-center gap-2">
                <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.6)" }}>
                  Step Breakdown
                </span>
                <span className="text-sm px-2 py-0.5 rounded" style={{ color: "rgba(0,229,255,0.4)", background: "rgba(0,229,255,0.06)" }}>
                  {passedCount} passed · {skippedCount} skipped · {data.totalRetries} checks{(data.externalConstraintRetries ?? 0) > 0 ? ` (${data.externalConstraintRetries} exempt)` : ""}
                </span>
              </div>
              {phaseBreakdownOpen
                ? <ChevronDown className="w-4 h-4" style={{ color: "rgba(0,229,255,0.4)" }} />
                : <ChevronRight className="w-4 h-4" style={{ color: "rgba(0,229,255,0.4)" }} />}
            </button>
            {phaseBreakdownOpen && (
              <div className="px-4 pb-4">
                <PhaseBreakdownAccordion phaseTimeline={data.phaseTimeline} />
              </div>
            )}
          </div>
        )}

        {data.proof && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}>
            <div className="px-4 py-2.5" style={{ borderBottom: "1px solid rgba(0,229,255,0.06)" }}>
              <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.6)" }}>
                Verification Details
              </span>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                ["Input Hash", data.proof.inputHash],
                ["Verification ID", data.proof.executionHash],
                ["Version", data.proof.protocolVersion],
                ["Result", data.proof.validationResult],
              ].map(([label, value]) => (
                <div key={label as string} className="space-y-0.5">
                  <div className="text-sm uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.3)" }}>{label}</div>
                  <div className="text-sm font-mono font-bold" style={{ color: "rgba(0,229,255,0.65)" }} data-testid={`text-proof-${(label as string).toLowerCase().replace(/\s/g, "-")}`}>
                    {value || "—"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="text-[11px] text-center italic leading-relaxed px-4 pt-4" style={{ color: "rgba(255,255,255,0.35)" }} data-testid="text-ai-disclaimer">
          This system is engineered for structured, high-confidence analysis with built-in validation layers. As with all AI systems, rare imperfections are possible, but safeguards are in place to minimize them.
        </p>

        <div className="text-center pt-6 pb-4 space-y-3" style={{ borderTop: "1px solid rgba(0,229,255,0.06)" }}>
          <a href="/" className="inline-flex items-center gap-2 text-sm px-4 py-2 rounded-lg transition-colors"
            style={{ color: "rgba(0,229,255,0.5)", border: "1px solid rgba(0,229,255,0.15)" }}
            data-testid="link-return-home">
            <ExternalLink className="w-3 h-3" /> Try RESONANCE
          </a>
          <div>
            <button
              data-testid="button-request-access-session"
              onClick={() => setRequestAccessOpen(true)}
              className="text-sm transition-colors hover:underline"
              style={{ color: "rgba(0,229,255,0.45)" }}
            >
              Don't have a code? Request Access
            </button>
          </div>
        </div>
      </div>
      <SessionRequestAccessDialog open={requestAccessOpen} onOpenChange={setRequestAccessOpen} />
    </div>
  );
}
