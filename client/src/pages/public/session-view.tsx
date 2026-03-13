import { useState, useMemo, useEffect } from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { startBehavioralTracking, stopBehavioralTracking, trackSaveBookmark, trackShare } from "@/lib/behavioral-tracker";
import {
  Shield, CheckCircle2, Lock, Copy, Download, ChevronDown, ChevronRight,
  AlertCircle, Hash, Clock, Loader2, ExternalLink,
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
  "1": { name: "Literal Observation", desc: "Pure visual/textual analysis with zero symbolic interpretation" },
  "2": { name: "Symbolic Parsing", desc: "Systematic symbolic interpretation of literal elements" },
  "3": { name: "Emotional Tone Mapping", desc: "Maps emotional tone from symbolic layer" },
  "4": { name: "Legal Risk Tiering", desc: "Classifies content by legal risk tier" },
  "5": { name: "Emotional Validation", desc: "Recursive validation pass for emotional accuracy" },
  "6": { name: "Identity Alignment", desc: "Detects and classifies identity signals" },
  "7": { name: "Output Construction", desc: "Constructs textual outputs using prior phase data" },
  "8": { name: "Platform Risk Mitigation", desc: "Platform-specific safety and tag analysis" },
  "9": { name: "Discovery Forecasting", desc: "Traffic simulation and suppression risk scoring" },
  "10": { name: "Affiliate Prompt Generation", desc: "Generates promotional prompt variants" },
  "11": { name: "Bundle Construction", desc: "Assembles final output bundle structure" },
  "12": { name: "Marketing Voice", desc: "Finalizes marketing voice for audience segments" },
  "13": { name: "Placeholder Handling", desc: "Protocol-compliant symbolic substitutions" },
  "14": { name: "SEO Optimization", desc: "SEO-optimized metadata and structural copy" },
  "15": { name: "Suppression Risk", desc: "Projects suppression risk across platforms" },
  "15b": { name: "Behavioral Resonance", desc: "Behavioral feedback synthesis with research validation" },
  "16": { name: "Use-Case Variants", desc: "Generates symbolic use-case variants" },
  "17": { name: "Emotional Defense", desc: "Applies emotional defense protocols" },
  "18": { name: "Distribution Mapping", desc: "Maps output across platforms" },
  "19": { name: "Integrity Pre-Compilation", desc: "Pre-compiles outputs for integrity report" },
  "20": { name: "Final Integrity Audit", desc: "Complete audit of all phases" },
  "21": { name: "Final Output Delivery", desc: "Assembles and delivers all protocol outputs" },
};

function StatusBadge({ status }: { status: string }) {
  if (status === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full"
        style={{ background: "rgba(207,164,92,0.15)", border: "1px solid rgba(207,164,92,0.3)", color: "#cfa45c" }}
        data-testid="badge-session-status">
        <CheckCircle2 className="w-3.5 h-3.5" /> CERTIFIED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-3 py-1 rounded-full bg-red-950/40 border border-destructive/30 text-destructive"
      data-testid="badge-session-status">
      <Lock className="w-3.5 h-3.5" /> HARDLOCKED
    </span>
  );
}

function PhaseBreakdownAccordion({ phaseTimeline }: { phaseTimeline: { phaseNumber: number | string; state: string; retries: number }[] }) {
  const [expandedPhases, setExpandedPhases] = useState<Set<number | string>>(new Set());

  const togglePhase = (num: number | string) => {
    setExpandedPhases(prev => {
      const next = new Set(prev);
      if (next.has(num)) next.delete(num); else next.add(num);
      return next;
    });
  };

  const stateConfig: Record<string, { color: string; bg: string; label: string }> = {
    complete: { color: "rgba(207,164,92,0.85)", bg: "rgba(207,164,92,0.08)", label: "PASS" },
    hardlock: { color: "rgba(255,92,92,0.8)", bg: "rgba(255,92,92,0.08)", label: "BLOCKED" },
    retry: { color: "rgba(249,115,22,0.8)", bg: "rgba(249,115,22,0.08)", label: "RETRIED" },
    skipped: { color: "rgba(255,255,255,0.2)", bg: "rgba(255,255,255,0.02)", label: "SKIPPED" },
    pending: { color: "rgba(255,255,255,0.15)", bg: "rgba(255,255,255,0.02)", label: "PENDING" },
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
              <div className="w-6 h-6 rounded flex items-center justify-center text-[10px] font-mono font-bold shrink-0"
                style={{ background: cfg.color, color: p.state === "skipped" || p.state === "pending" ? "rgba(255,255,255,0.4)" : "#0a0e14" }}>
                {p.phaseNumber}
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-xs font-mono font-semibold" style={{ color: cfg.color }}>
                  {info?.name || `Phase ${p.phaseNumber}`}
                </span>
              </div>
              <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded shrink-0"
                style={{ color: cfg.color, background: `${cfg.color}15` }}>
                {cfg.label}
              </span>
              {p.retries > 0 && (
                <span className="text-[9px] font-mono shrink-0" style={{ color: (p.externalConstraintRetries ?? 0) >= p.retries ? "rgba(96,165,250,0.7)" : "rgba(251,146,60,0.7)" }}>
                  x{p.retries}{(p.externalConstraintRetries ?? 0) > 0 ? "†" : ""}
                </span>
              )}
              {isExpanded
                ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: cfg.color }} />
                : <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: cfg.color }} />}
            </button>
            {isExpanded && info && (
              <div className="px-3 pb-2 pl-12">
                <p className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
                  {info.desc}
                </p>
                {p.retries > 0 && (
                  <p className="text-[10px] font-mono mt-1" style={{ color: (p.externalConstraintRetries ?? 0) >= p.retries ? "rgba(96,165,250,0.5)" : "rgba(251,146,60,0.5)" }}>
                    {(p.externalConstraintRetries ?? 0) >= p.retries
                      ? `${p.retries} retr${p.retries === 1 ? "y" : "ies"} (external constraint — not penalized)`
                      : (p.externalConstraintRetries ?? 0) > 0
                        ? `${p.retries} retr${p.retries === 1 ? "y" : "ies"} (${p.externalConstraintRetries} external constraint)`
                        : `Required ${p.retries} retr${p.retries === 1 ? "y" : "ies"} to pass validation`}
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
        isCertified ? "border-[#cfa45c]/40" : "border-destructive/40"
      }`} style={{
        background: isCertified ? "rgba(207,164,92,0.06)" : "rgba(239,68,68,0.06)",
        boxShadow: isCertified ? "0 0 40px rgba(207,164,92,0.15), inset 0 0 20px rgba(207,164,92,0.05)" : "0 0 40px rgba(239,68,68,0.1)"
      }}>
        {isCertified
          ? <Shield className="w-10 h-10" style={{ color: "#cfa45c" }} />
          : <Lock className="w-10 h-10 text-destructive/70" />}
      </div>
      <div className="text-center">
        <div className="font-orbitron text-sm tracking-[0.3em] font-bold"
          style={{ color: isCertified ? "#cfa45c" : "hsl(var(--destructive))" }}>
          {isCertified ? "CERTIFIED" : "HARDLOCKED"}
        </div>
        <div className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.3)" }}>
          Integrity Score: {integrityScore}%
        </div>
      </div>
    </div>
  );
}

function generateCertificationDoc(data: PublicSessionViewData): string {
  const timestamp = new Date(data.createdAt).toISOString();
  const lines = [
    "╔══════════════════════════════════════════════════════════════╗",
    "║           RESONANCE PROTOCOL — CERTIFICATION DOCUMENT       ║",
    "╚══════════════════════════════════════════════════════════════╝",
    "",
    `Run ID:            ${data.proof?.runId || "N/A"}`,
    `Session ID:        ${data.sessionId}`,
    `Protocol Version:  ${data.proof?.protocolVersion || "1.1"}`,
    `Timestamp:         ${timestamp}`,
    `Model Provider:    ${data.provider}`,
    `Route Profile:     ${data.routeProfile}`,
    `Status:            ${data.status === "completed" ? "CERTIFIED" : "HARDLOCKED"}`,
    "",
    "─── EXECUTION METRICS ────────────────────────────────────────",
    "",
    `Integrity Score:   ${data.integrityScore}%`,
    `Phases Completed:  ${data.completedCount} / ${data.routePhaseCount}`,
    `Total Retries:     ${data.totalRetries}${(data.externalConstraintRetries ?? 0) > 0 ? ` (${data.externalConstraintRetries} external constraint, not penalized)` : ""}`,
    `Validation Result: ${data.proof?.validationResult || "N/A"}`,
    "",
    "─── CRYPTOGRAPHIC PROOF ──────────────────────────────────────",
    "",
    `Input Hash:        ${data.proof?.inputHash || "N/A"}`,
    `Execution Hash:    ${data.proof?.executionHash || "N/A"}`,
    "",
    "─── PHASE SUMMARY ────────────────────────────────────────────",
    "",
  ];

  if (data.phaseTimeline) {
    data.phaseTimeline.forEach((p: PhaseTimelineEntry) => {
      const info = PHASE_DESCRIPTIONS[p.phaseNumber];
      const status = p.state === "retry" ? "RETRY" : p.state === "complete" ? "PASS" : p.state === "skipped" ? "SKIP" : p.state === "hardlock" ? "BLOCK" : p.state.toUpperCase();
      const retryInfo = p.retries > 0 ? ` (${p.retries} retries)` : "";
      lines.push(`  Phase ${String(p.phaseNumber).padStart(2, "0")}: [${status.padEnd(5)}] ${info?.name || `Phase ${p.phaseNumber}`}${retryInfo}`);
    });
  }

  lines.push("");
  lines.push("─── VALIDATED OUTPUT ──────────────────────────────────────────");
  lines.push("");

  if (data.protocolOutput) {
    lines.push(data.protocolOutput);
  } else if (data.hardlockReason) {
    lines.push("[OUTPUT WITHHELD — CONTENT BLOCKED]");
    lines.push(data.hardlockReason);
  }

  lines.push("");
  lines.push("──────────────────────────────────────────────────────────────");
  lines.push("This document was generated by the RESONANCE Protocol Runtime");
  lines.push(`Engine v${data.proof?.protocolVersion || "1.1"}. The execution hash above can be`);
  lines.push("used to verify the authenticity and integrity of this output.");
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
    border: "1px solid rgba(207,164,92,0.25)",
    color: "#e5e9f0",
    fontSize: "12px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-lg" style={{ background: "#0c1018", border: "1px solid rgba(207,164,92,0.25)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase tracking-widest" style={{ color: "#cfa45c" }} data-testid="text-request-access-title">
            {submitted ? "Request Submitted" : "Request Access"}
          </DialogTitle>
          {!submitted && (
            <DialogDescription className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.5)" }}>
              Request an invite code to access the RESONANCE protocol runtime.
            </DialogDescription>
          )}
        </DialogHeader>

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#cfa45c" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.7)" }} data-testid="text-request-access-success">
              Your request has been submitted for review. You will receive an invite code once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(207,164,92,0.3)", color: "#cfa45c" }} data-testid="button-close-request-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(207,164,92,0.6)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-full-name" />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(207,164,92,0.6)" }}>Email *</label>
                <input type="email" value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-email" />
              </div>
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(207,164,92,0.6)" }}>Company / Organization (optional)</label>
              <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-company" />
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(207,164,92,0.6)" }}>Why do you want access? * (min 10 chars)</label>
              <Textarea value={formData.reason} onChange={e => setFormData(d => ({ ...d, reason: e.target.value }))} rows={3} className="text-xs font-mono" style={{ ...inputStyle, resize: "none" }} data-testid="textarea-request-reason" />
            </div>
            {formError && <p className="text-xs font-mono text-red-400" data-testid="text-request-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(207,164,92,0.2)", color: "rgba(229,233,240,0.5)" }} data-testid="button-cancel-request-access">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="font-mono text-xs" style={{ background: "rgba(207,164,92,0.2)", border: "1px solid rgba(207,164,92,0.4)", color: "#cfa45c" }} data-testid="button-submit-request-access">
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
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060a0f" }}>
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin" style={{ color: "#cfa45c" }} />
          <span className="text-sm font-mono" style={{ color: "rgba(207,164,92,0.5)" }}>Loading session...</span>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#060a0f" }}>
        <div className="flex flex-col items-center gap-4 text-center max-w-md">
          <AlertCircle className="w-10 h-10 text-destructive/60" />
          <h2 className="font-orbitron text-lg tracking-wider text-white/60">Session Not Available</h2>
          <p className="text-sm font-mono text-white/30">
            {(error as Error)?.message || "This session could not be found or is not yet complete."}
          </p>
          <a href="/" className="text-xs font-mono px-4 py-2 rounded-lg" style={{ color: "#cfa45c", border: "1px solid rgba(207,164,92,0.3)" }}>
            Return Home
          </a>
        </div>
      </div>
    );
  }

  const passedCount = data.phaseTimeline?.filter((p: PhaseTimelineEntry) => p.state === "complete" || p.state === "retry").length || 0;
  const skippedCount = data.phaseTimeline?.filter((p: PhaseTimelineEntry) => p.state === "skipped").length || 0;

  return (
    <div className="min-h-screen" style={{ background: "#060a0f" }}>
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
        <div className="absolute top-[-5%] left-[15%] w-[600px] h-[500px] ambient-glow-gold" />
        <div className="absolute bottom-[10%] right-[10%] w-[500px] h-[400px] ambient-glow-amber" />
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Shield className="w-5 h-5" style={{ color: "#cfa45c" }} />
            <span className="font-orbitron text-xs tracking-[0.3em]" style={{ color: "rgba(207,164,92,0.6)" }}>
              RESONANCE PROTOCOL
            </span>
          </div>
          <StatusBadge status={data.status} />
        </div>

        <CertificationSeal status={data.status} integrityScore={data.integrityScore} />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { label: "RUN ID", value: data.proof?.runId, icon: Hash },
            { label: "INTEGRITY", value: `${data.integrityScore}%`, icon: Shield },
            { label: "PHASES", value: `${data.completedCount}/${data.routePhaseCount}`, icon: CheckCircle2 },
            { label: "TIMESTAMP", value: new Date(data.createdAt).toLocaleDateString(), icon: Clock },
          ].map(({ label, value, icon: Icon }) => (
            <div key={label} className="rounded-lg p-3 text-center" style={{ background: "rgba(207,164,92,0.04)", border: "1px solid rgba(207,164,92,0.10)" }}>
              <Icon className="w-3.5 h-3.5 mx-auto mb-1" style={{ color: "rgba(207,164,92,0.4)" }} />
              <div className="text-[8px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.35)" }}>{label}</div>
              <div className="text-xs font-mono font-bold mt-0.5" style={{ color: "rgba(207,164,92,0.75)" }}>{value || "—"}</div>
            </div>
          ))}
        </div>

        <div className="flex gap-2 mb-6">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyLink}
            className="flex-1 gap-2 font-mono text-xs border-[#cfa45c]/20 text-[#cfa45c]/70 hover:bg-[#cfa45c]/10 hover:text-[#cfa45c]"
            data-testid="button-copy-link"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Share Link
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCert}
            className="flex-1 gap-2 font-mono text-xs border-[#cfa45c]/20 text-[#cfa45c]/70 hover:bg-[#cfa45c]/10 hover:text-[#cfa45c]"
            data-testid="button-download-cert"
          >
            <Download className="w-3.5 h-3.5" /> Download Certificate
          </Button>
        </div>

        {data.protocolOutput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(26,18,0,0.2)", border: "1px solid rgba(207,164,92,0.15)" }}>
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(207,164,92,0.10)", background: "rgba(207,164,92,0.04)" }}>
              <Shield className="w-3.5 h-3.5" style={{ color: "#cfa45c" }} />
              <span className="font-orbitron text-[10px] tracking-widest" style={{ color: "rgba(207,164,92,0.85)" }}>Protocol-Validated Output</span>
            </div>
            <div className="p-4">
              <pre className="text-xs font-mono text-white/75 whitespace-pre-wrap break-words leading-relaxed" data-testid="text-protocol-output">
                {data.protocolOutput}
              </pre>
            </div>
          </div>
        )}

        {data.standardOutput && (
          <div className="rounded-xl overflow-hidden mb-6 glass-panel">
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
              <span className="text-xs font-mono font-bold text-white/45">Baseline Model</span>
              <span className="text-[9px] font-mono text-white/20 border border-white/8 px-2 py-0.5 rounded">Unvalidated</span>
            </div>
            <div className="p-4">
              <pre className="text-xs font-mono text-white/50 whitespace-pre-wrap break-words leading-relaxed" data-testid="text-baseline-output">
                {data.standardOutput}
              </pre>
            </div>
          </div>
        )}

        {data.hardlockReason && !data.protocolOutput && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.15)" }}>
            <div className="p-6 text-center">
              <Lock className="w-8 h-8 mx-auto mb-3 text-destructive/50" />
              <p className="text-sm font-mono text-destructive/60 font-bold mb-2">Content Could Not Be Approved</p>
              <p className="text-xs font-mono text-white/25">{data.hardlockReason}</p>
            </div>
          </div>
        )}

        {data.phaseTimeline && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(207,164,92,0.08)" }}>
            <button
              onClick={() => setPhaseBreakdownOpen(!phaseBreakdownOpen)}
              className="w-full px-4 py-3 flex items-center justify-between hover:opacity-80 transition-opacity"
              data-testid="button-toggle-phase-breakdown"
            >
              <div className="flex items-center gap-2">
                <span className="font-orbitron text-[10px] tracking-widest" style={{ color: "rgba(207,164,92,0.6)" }}>
                  PHASE BREAKDOWN
                </span>
                <span className="text-[9px] font-mono px-2 py-0.5 rounded" style={{ color: "rgba(207,164,92,0.4)", background: "rgba(207,164,92,0.06)" }}>
                  {passedCount} passed · {skippedCount} skipped · {data.totalRetries} retries{(data.externalConstraintRetries ?? 0) > 0 ? ` (${data.externalConstraintRetries} exempt)` : ""}
                </span>
              </div>
              {phaseBreakdownOpen
                ? <ChevronDown className="w-4 h-4" style={{ color: "rgba(207,164,92,0.4)" }} />
                : <ChevronRight className="w-4 h-4" style={{ color: "rgba(207,164,92,0.4)" }} />}
            </button>
            {phaseBreakdownOpen && (
              <div className="px-4 pb-4">
                <PhaseBreakdownAccordion phaseTimeline={data.phaseTimeline} />
              </div>
            )}
          </div>
        )}

        {data.proof && (
          <div className="rounded-xl overflow-hidden mb-6" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(207,164,92,0.08)" }}>
            <div className="px-4 py-2.5" style={{ borderBottom: "1px solid rgba(207,164,92,0.06)" }}>
              <span className="font-orbitron text-[10px] tracking-widest" style={{ color: "rgba(207,164,92,0.6)" }}>
                EXECUTION PROOF
              </span>
            </div>
            <div className="p-4 grid grid-cols-2 gap-3">
              {[
                ["Input Hash", data.proof.inputHash],
                ["Execution Hash", data.proof.executionHash],
                ["Protocol Version", data.proof.protocolVersion],
                ["Validation", data.proof.validationResult],
              ].map(([label, value]) => (
                <div key={label as string} className="space-y-0.5">
                  <div className="text-[8px] font-mono uppercase tracking-widest" style={{ color: "rgba(207,164,92,0.3)" }}>{label}</div>
                  <div className="text-xs font-mono font-bold" style={{ color: "rgba(207,164,92,0.65)" }} data-testid={`text-proof-${(label as string).toLowerCase().replace(/\s/g, "-")}`}>
                    {value || "—"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="text-center pt-6 pb-4 space-y-3" style={{ borderTop: "1px solid rgba(207,164,92,0.06)" }}>
          <a href="/" className="inline-flex items-center gap-2 text-xs font-mono px-4 py-2 rounded-lg transition-colors"
            style={{ color: "rgba(207,164,92,0.5)", border: "1px solid rgba(207,164,92,0.15)" }}
            data-testid="link-return-home">
            <ExternalLink className="w-3 h-3" /> Try RESONANCE Protocol
          </a>
          <div>
            <button
              data-testid="button-request-access-session"
              onClick={() => setRequestAccessOpen(true)}
              className="text-[10px] font-mono transition-colors hover:underline"
              style={{ color: "rgba(207,164,92,0.45)" }}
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
