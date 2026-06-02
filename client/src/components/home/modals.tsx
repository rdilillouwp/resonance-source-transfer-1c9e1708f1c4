import { useState, useEffect } from "react";
import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Shield, CheckCheck, CheckCircle2, Loader2, AlertCircle } from "lucide-react";

export function TermsModal({ onAccept }: { onAccept: () => void }) {
  const { tierTimes, isLoading: isStatsLoading, isError: isStatsError } = useRuntimeStats();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.92)" }}
      data-testid="modal-terms"
    >
      <div
        className="relative w-full max-w-[min(26rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.26)",
          boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)"
        }}
      >
        <div className="px-4 py-3 sm:px-6 sm:py-5 shrink-0" style={{ borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-md flex items-center justify-center"
              style={{ border: "1px solid rgba(0,229,255,0.3)", background: "rgba(0,229,255,0.08)" }}>
              <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: "#00e5ff" }} />
            </div>
            <div className="font-orbitron text-[12px] sm:text-[12px] tracking-[0.1em]" style={{ color: "rgba(229,233,240,0.92)" }}>Before You Continue</div>
          </div>
          <div className="text-[12px] font-mono uppercase tracking-widest mt-1" style={{ color: "rgba(0,229,255,0.88)" }}>Terms of Use</div>
        </div>
        <div className="px-4 py-3 sm:px-6 sm:py-5 space-y-3 sm:space-y-4 overflow-y-auto min-h-0 flex-1">
          <p className="text-[12px] sm:text-xs text-white/65 leading-relaxed">
            This tool uses an automated review process to analyse and structure your content. All submissions are processed, logged, and reviewed for quality and compliance.
          </p>
          <div className="rounded-lg px-2.5 py-2 sm:px-3 sm:py-2.5 space-y-2 sm:space-y-2.5" style={{ border: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.03)" }} data-testid="terms-runtime-stats">
            <p className="text-[12px] sm:text-xs text-white/70 leading-relaxed">
              Each submission is thoroughly analyzed before output is released. Expected runtime depends on which analysis type you select:
            </p>
            {isStatsLoading ? (
              <div className="flex items-center justify-center py-3 gap-2" data-testid="terms-stats-loading">
                <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: "rgba(0,229,255,0.5)" }} />
                <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>Loading estimates…</span>
              </div>
            ) : isStatsError ? (
              <div className="flex items-center gap-2 py-2" data-testid="terms-stats-error">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(239,68,68,0.6)" }} />
                <span className="text-[11px] font-mono" style={{ color: "rgba(239,68,68,0.6)" }}>
                  Runtime estimates unavailable — typical range is 3–8 minutes.
                </span>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px] font-mono">
                  <span className="text-white/55">Psychology / Personal</span>
                  <span className="font-bold" style={{ color: "rgba(0,229,255,0.88)" }}>{tierTimes.psych.min}–{tierTimes.psych.max} min</span>
                </div>
                <div className="flex items-center justify-between text-[12px] font-mono">
                  <span className="text-white/55">Creative / Symbolic</span>
                  <span className="text-amber-400 font-bold">{tierTimes.creative.min}–{tierTimes.creative.max} min</span>
                </div>
                <div className="flex items-center justify-between text-[12px] font-mono">
                  <span className="text-white/55">Full / Investigative</span>
                  <span className="font-bold" style={{ color: "#00e5ff" }}>{tierTimes.full.min}–{tierTimes.full.max} min</span>
                </div>
              </div>
            )}
            <p className="text-[12px] font-mono text-white/55 leading-relaxed">
              Complex content pushes runtime toward the upper end.
            </p>
            <p className="text-[12px] font-mono text-white/55 leading-relaxed">
              Do not close or refresh the page while a run is in progress.
            </p>
          </div>
          <p className="text-[12px] sm:text-xs text-white/60 leading-relaxed">
            Some content may not pass review. If your submission is not approved, no output will be released. This is by design. The system is built to enforce a strict standard.
          </p>
          <p className="text-[12px] sm:text-xs text-white/60 leading-relaxed">
            By using this tool you agree not to attempt to probe, test, or reverse-engineer the review process, submit content at scale or in an automated manner, or attempt to circumvent access restrictions. Repeated violations will result in permanent access restriction.
          </p>
          <p className="text-[12px] sm:text-xs text-white/55 leading-relaxed">
            Submissions and associated metadata (including your IP address) are retained for audit and compliance purposes.
          </p>
          <p className="text-[11px] sm:text-[12px] italic text-white/50 leading-relaxed" data-testid="text-ai-disclaimer-terms">
            All outputs are AI-generated and may be inaccurate or incomplete. This system does not replace professional legal, medical, financial, or therapeutic advice. By continuing, you agree to our <a href="/terms" className="underline" style={{ color: "rgba(0,229,255,0.65)" }}>Terms of Use</a>, <a href="/privacy" className="underline" style={{ color: "rgba(0,229,255,0.65)" }}>Privacy Policy</a>, and <a href="/ai-disclosure" className="underline" style={{ color: "rgba(0,229,255,0.65)" }}>AI & Data Disclosure</a>.
          </p>
        </div>
        <div className="px-4 py-3 sm:px-6 sm:py-4 shrink-0" style={{ borderTop: "1px solid rgba(0,229,255,0.08)" }}>
          <Button
            data-testid="button-accept-terms"
            onClick={onAccept}
            className="w-full font-orbitron tracking-widest text-[12px]"
            style={{ background: "#00e5ff", color: "#0b0f14", boxShadow: "0 0 20px rgba(0,229,255,0.20)" }}
          >
            <CheckCheck className="w-3.5 h-3.5 mr-2" />
            I UNDERSTAND AND AGREE
          </Button>
        </div>
      </div>
    </div>
  );
}

export function RequestAccessDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const referralSlug = typeof window !== "undefined" ? sessionStorage.getItem("referralSlug") : null;
  const [referrerLabel, setReferrerLabel] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    company: "",
    reason: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (referralSlug && open) {
      fetch(`/api/public/referral/${encodeURIComponent(referralSlug)}`)
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data?.referrerLabel) setReferrerLabel(data.referrerLabel);
        })
        .catch(() => {});
    }
  }, [referralSlug, open]);

  const handleSubmit = async () => {
    setFormError(null);
    if (!formData.fullName.trim() || !formData.email.trim() || formData.reason.trim().length < 10) {
      setFormError("Please fill in all required fields. Reason must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, string> = { ...formData };
      if (referralSlug) {
        payload.referredBy = referralSlug;
      }
      const res = await fetch("/api/public/access-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFormError(data.error || "Failed to submit request.");
        return;
      }
      if (referralSlug) {
        sessionStorage.removeItem("referralSlug");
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
    border: "1px solid rgba(0,229,255,0.38)",
    color: "#e5e9f0",
    fontSize: "16px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-1.5rem))]" style={{ background: "#0c1018", border: "1px solid rgba(0,229,255,0.38)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase tracking-widest" style={{ color: "#00e5ff" }} data-testid="text-request-access-title">
            {submitted ? "Request Submitted" : "Request Access"}
          </DialogTitle>
          {!submitted && (
            <DialogDescription className="text-[12px] sm:text-xs font-mono" style={{ color: "rgba(229,233,240,0.68)" }}>
              Request an invite code to access RESONANCE.
            </DialogDescription>
          )}
        </DialogHeader>

        {referralSlug && !submitted && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-md text-[12px] font-mono" style={{ background: "rgba(74,222,128,0.08)", border: "1px solid rgba(74,222,128,0.25)", color: "#4ade80" }} data-testid="banner-referred-by">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {referrerLabel ? `Referred by ${referrerLabel}` : "You were referred by a RESONANCE user"}
          </div>
        )}

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#00e5ff" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.95)" }} data-testid="text-request-access-success">
              Your request has been submitted for review. You will receive an invite code once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.3)", color: "#00e5ff" }} data-testid="button-close-request-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-full-name" />
              </div>
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Email *</label>
                <input type="text" inputMode="email" autoComplete="email" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-email" />
              </div>
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Company / Organization (optional)</label>
              <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-request-company" />
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Why do you want access? * (min 10 chars)</label>
              <Textarea value={formData.reason} onChange={e => setFormData(d => ({ ...d, reason: e.target.value }))} rows={3} className="font-mono" style={{ ...inputStyle, resize: "none", fontSize: "16px" }} data-testid="textarea-request-reason" />
            </div>
            {formError && <p className="text-xs font-mono text-red-400" data-testid="text-request-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.2)", color: "rgba(229,233,240,0.68)" }} data-testid="button-cancel-request-access">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="font-mono text-xs" style={{ background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.92)", color: "#00e5ff" }} data-testid="button-submit-request-access">
                {submitting ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ApiAccessRequestDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    company: "",
    useCase: "",
    expectedVolume: "",
    usageType: "commercial" as "commercial" | "personal" | "research",
    referralSource: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setFormError(null);
    if (!formData.fullName.trim() || !formData.email.trim() || formData.useCase.trim().length < 10) {
      setFormError("Please fill in all required fields. Use case must be at least 10 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/api-access-request", {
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
    border: "1px solid rgba(0,229,255,0.38)",
    color: "#e5e9f0",
    fontSize: "16px",
    fontFamily: "monospace",
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setSubmitted(false); setFormError(null); } }}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-1.5rem))]" style={{ background: "#0c1018", border: "1px solid rgba(0,229,255,0.38)", color: "#e5e9f0" }}>
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase tracking-widest" style={{ color: "#00e5ff" }} data-testid="text-api-access-title">
            {submitted ? "Request Submitted" : "Request API Access"}
          </DialogTitle>
          {!submitted && (
            <>
              <DialogDescription className="text-[12px] sm:text-xs font-mono" style={{ color: "rgba(229,233,240,0.68)" }}>
                Get programmatic access to the RESONANCE analysis engine via REST API.
              </DialogDescription>
              <p className="text-[12px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.68)" }} data-testid="text-api-pricing-note">
                Access is credit-based. Approved accounts receive a monthly allocation based on their assigned tier.
              </p>
            </>
          )}
        </DialogHeader>

        {submitted ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "#00e5ff" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.95)" }} data-testid="text-api-access-success">
              Your request has been submitted for review. You will be contacted at <span style={{ color: "#00e5ff" }}>{formData.email}</span> once approved.
            </p>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.3)", color: "#00e5ff" }} data-testid="button-close-api-success">
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Full Name *</label>
                <input value={formData.fullName} onChange={e => setFormData(d => ({ ...d, fullName: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-full-name" />
              </div>
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Email *</label>
                <input type="text" inputMode="email" autoComplete="email" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={formData.email} onChange={e => setFormData(d => ({ ...d, email: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-email" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Company / Organization</label>
                <input value={formData.company} onChange={e => setFormData(d => ({ ...d, company: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-company" />
              </div>
              <div>
                <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Expected Monthly Volume</label>
                <input value={formData.expectedVolume} onChange={e => setFormData(d => ({ ...d, expectedVolume: e.target.value }))} placeholder="e.g., 100-500 analyses" className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-volume" />
              </div>
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Usage Type *</label>
              <div className="flex gap-3">
                {(["commercial", "personal", "research"] as const).map(t => (
                  <button key={t} onClick={() => setFormData(d => ({ ...d, usageType: t }))} className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-mono transition-colors" style={formData.usageType === t ? { background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.90)", color: "#00e5ff" } : { background: "rgba(6,8,12,0.6)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(229,233,240,0.68)" }} data-testid={`button-usage-type-${t}`}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>Intended Use Case * (min 10 chars)</label>
              <Textarea value={formData.useCase} onChange={e => setFormData(d => ({ ...d, useCase: e.target.value }))} rows={3} className="font-mono" style={{ ...inputStyle, resize: "none", fontSize: "16px" }} data-testid="textarea-api-use-case" />
            </div>
            <div>
              <label className="text-[12px] font-mono uppercase tracking-wider block mb-1" style={{ color: "rgba(0,229,255,0.88)" }}>How did you hear about RESONANCE?</label>
              <input value={formData.referralSource} onChange={e => setFormData(d => ({ ...d, referralSource: e.target.value }))} className="w-full px-2 py-1.5 rounded" style={inputStyle} data-testid="input-api-referral" />
            </div>
            {formError && <p className="text-xs font-mono text-red-400" data-testid="text-api-form-error">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="font-mono text-xs" style={{ borderColor: "rgba(0,229,255,0.2)", color: "rgba(229,233,240,0.68)" }} data-testid="button-cancel-api-request">Cancel</Button>
              <Button size="sm" onClick={handleSubmit} disabled={submitting} className="font-mono text-xs" style={{ background: "rgba(0,229,255,0.2)", border: "1px solid rgba(0,229,255,0.92)", color: "#00e5ff" }} data-testid="button-submit-api-request">
                {submitting ? "Submitting..." : "Submit Request"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
