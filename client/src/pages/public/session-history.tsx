import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { useAuth } from "@/lib/auth";
import { Loader2, CheckCircle2, Lock, AlertTriangle, Clock, ChevronRight, History, XCircle, ShieldCheck, ShieldAlert, FileText } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";

interface TierBreakdownEntry {
  tier: string;
  total: number;
  completed: number;
  failed: number;
}

interface HistorySession {
  id: number;
  topic: string;
  prompt: string;
  date: string;
  status?: string;
  outputStatus?: string | null;
  convergencePct?: number | null;
  completedCount?: number | null;
  routePhaseCount?: number | null;
  insightCount?: number | null;
  duration?: number | null;
  tierBreakdown?: TierBreakdownEntry[] | null;
  // Task #750: plain-language certification depth so older sessions show which
  // deeper checks (e.g. "Adversarial review") were skipped or are still pending.
  certificationDepth?: "full" | "preliminary" | "none" | null;
  certificationStatusLabel?: string | null;
  certificationStatusDetail?: string | null;
  certificationPendingChecks?: string[] | null;
  // Task #1317: source document filename for document-based runs
  sourceDocumentName?: string | null;
}

function CertificationDepthRow({ session }: { session: HistorySession }) {
  const depth = session.certificationDepth;
  if (!depth || !session.certificationStatusLabel) return null;

  const isFull = depth === "full";
  const isPreliminary = depth === "preliminary";
  const accent = isFull ? "rgb(0,229,255)" : isPreliminary ? "rgb(251,191,36)" : "rgb(239,68,68)";
  const bg = isFull ? "rgba(0,229,255,0.05)" : isPreliminary ? "rgba(251,191,36,0.06)" : "rgba(239,68,68,0.05)";
  const border = isFull ? "rgba(0,229,255,0.18)" : isPreliminary ? "rgba(251,191,36,0.30)" : "rgba(239,68,68,0.22)";
  const Icon = isFull ? ShieldCheck : isPreliminary ? AlertTriangle : ShieldAlert;
  const pending = session.certificationPendingChecks ?? [];

  return (
    <div
      data-testid={`certification-depth-${session.id}`}
      className="mt-2 rounded-md px-2.5 py-2 flex items-start gap-2"
      style={{ background: bg, border: `1px solid ${border}` }}
    >
      <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: accent }} />
      <div className="min-w-0 flex-1">
        <div
          className="font-mono text-[11px] font-bold tracking-wide"
          style={{ color: accent }}
          data-testid={`text-certification-status-label-${session.id}`}
        >
          {session.certificationStatusLabel}
        </div>
        {session.certificationStatusDetail && (
          <div
            className="text-[11px] mt-0.5 leading-snug"
            style={{ color: "rgba(229,233,240,0.55)" }}
            data-testid={`text-certification-status-detail-${session.id}`}
          >
            {session.certificationStatusDetail}
          </div>
        )}
        {pending.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5" data-testid={`pending-checks-${session.id}`}>
            {pending.map(check => (
              <span
                key={check}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                style={{
                  background: "rgba(251,191,36,0.10)",
                  color: "rgba(251,191,36,0.85)",
                  border: "1px solid rgba(251,191,36,0.25)",
                }}
                data-testid={`pending-check-${session.id}-${check.toLowerCase().replace(/\s+/g, "-")}`}
              >
                {check} pending
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "--";
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function StatusBadge({ status, outputStatus }: { status?: string; outputStatus?: string | null }) {
  if (status === "hardlocked") {
    return (
      <span
        data-testid="badge-status-hardlocked"
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.85)", border: "1px solid rgba(239,68,68,0.25)" }}
      >
        <Lock className="w-2.5 h-2.5" />
        INTERRUPTED
      </span>
    );
  }
  if (status === "in_progress") {
    return (
      <span
        data-testid="badge-status-in-progress"
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(251,191,36,0.10)", color: "rgba(251,191,36,0.85)", border: "1px solid rgba(251,191,36,0.25)" }}
      >
        <Loader2 className="w-2.5 h-2.5 animate-spin" />
        IN PROGRESS
      </span>
    );
  }
  if (status === "completed" && (outputStatus === "withheld" || outputStatus === "missing" || outputStatus === "partial")) {
    return (
      <span
        data-testid="badge-status-partial"
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(251,191,36,0.10)", color: "rgba(251,191,36,0.85)", border: "1px solid rgba(251,191,36,0.25)" }}
      >
        <AlertTriangle className="w-2.5 h-2.5" />
        PARTIAL
      </span>
    );
  }
  if (status === "error" || status === "failed") {
    return (
      <span
        data-testid={status === "failed" ? "badge-status-failed" : "badge-status-error"}
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.85)", border: "1px solid rgba(239,68,68,0.25)" }}
      >
        <XCircle className="w-2.5 h-2.5" />
        ERROR
      </span>
    );
  }
  if (status === "knowledge_gap") {
    return (
      <span
        data-testid="badge-status-knowledge-gap"
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(245,158,11,0.10)", color: "rgba(245,158,11,0.85)", border: "1px solid rgba(245,158,11,0.25)" }}
      >
        <AlertTriangle className="w-2.5 h-2.5" />
        NO ANSWER
      </span>
    );
  }
  if (status === "completed_with_errors") {
    // outputStatus is now returned by the backend and lets us distinguish an advisory
    // session (answer delivered with caveats) from a withheld one (no answer released).
    // "advisory" is the only outputStatus that means a usable answer was given; every
    // other non-null value (e.g. "withheld_structural_incoherence", "knowledge_gap",
    // "failed") means the answer was suppressed. Null falls back to ADVISORY to
    // preserve the prior behaviour for legacy sessions that predate this field.
    const isWithheld = session.outputStatus != null && session.outputStatus !== "advisory";
    if (isWithheld) {
      return (
        <span
          data-testid="badge-status-withheld"
          className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
          style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.85)", border: "1px solid rgba(239,68,68,0.25)" }}
        >
          <XCircle className="w-2.5 h-2.5" />
          WITHHELD
        </span>
      );
    }
    return (
      <span
        data-testid="badge-status-advisory"
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(245,158,11,0.10)", color: "rgba(245,158,11,0.85)", border: "1px solid rgba(245,158,11,0.25)" }}
      >
        <AlertTriangle className="w-2.5 h-2.5" />
        ADVISORY
      </span>
    );
  }
  if (status === "hardlocked_reviewable") {
    return (
      <span
        data-testid="badge-status-hardlocked-reviewable"
        className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ background: "rgba(239,68,68,0.10)", color: "rgba(239,68,68,0.85)", border: "1px solid rgba(239,68,68,0.25)" }}
      >
        <Lock className="w-2.5 h-2.5" />
        INTERRUPTED
      </span>
    );
  }
  return (
    <span
      data-testid="badge-status-completed"
      className="flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
      style={{ background: "rgba(0,229,255,0.08)", color: "#00e5ff", border: "1px solid rgba(0,229,255,0.22)" }}
    >
      <CheckCircle2 className="w-2.5 h-2.5" />
      COMPLETED
    </span>
  );
}

function SessionRow({ session, onClick }: { session: HistorySession; onClick: () => void }) {
  return (
    <button
      data-testid={`row-session-${session.id}`}
      onClick={onClick}
      className="w-full text-left group transition-all duration-200 rounded-lg p-4 border"
      style={{
        background: "rgba(0,229,255,0.015)",
        borderColor: "rgba(0,229,255,0.08)",
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.background = "rgba(0,229,255,0.04)";
        (e.currentTarget as HTMLElement).style.borderColor = "rgba(0,229,255,0.18)";
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.background = "rgba(0,229,255,0.015)";
        (e.currentTarget as HTMLElement).style.borderColor = "rgba(0,229,255,0.08)";
      }}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1.5">
            <span
              data-testid={`chip-session-id-${session.id}`}
              className="font-mono text-[10px] tracking-[0.18em] px-2 py-0.5 rounded"
              style={{ background: "rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.6)", border: "1px solid rgba(0,229,255,0.12)" }}
            >
              #{session.id.toString().padStart(6, "0")}
            </span>
            <StatusBadge status={session.status} outputStatus={session.outputStatus} />
          </div>

          <p
            data-testid={`text-session-topic-${session.id}`}
            className="text-sm leading-snug mb-2 pr-4"
            style={{ color: "rgba(229,233,240,0.75)" }}
          >
            {session.topic || "No topic recorded"}
          </p>

          <div className="flex items-center gap-4 flex-wrap">
            <span className="flex items-center gap-1.5 font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>
              <Clock className="w-3 h-3" />
              <span data-testid={`text-session-date-${session.id}`}>{formatDate(session.date)} · {formatTime(session.date)}</span>
            </span>
            {session.duration != null && (
              <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>
                <span data-testid={`text-session-duration-${session.id}`}>{formatDuration(session.duration)}</span>
              </span>
            )}
            {session.status === "completed" && (
              <Link
                href={`/verify?id=${session.id}`}
                data-testid={`link-verify-session-${session.id}`}
                onClick={e => e.stopPropagation()}
                className="font-mono text-[10px]"
                style={{ color: "rgba(0,229,255,0.55)" }}
              >
                Verify →
              </Link>
            )}
            {session.insightCount != null && (
              <span className="font-mono text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>
                <span data-testid={`text-session-insights-${session.id}`}>{session.insightCount} insight{session.insightCount !== 1 ? "s" : ""}</span>
              </span>
            )}
          </div>

          {session.sourceDocumentName && (
            <div
              className="flex items-center gap-1.5 mt-2"
              data-testid={`source-doc-${session.id}`}
            >
              <FileText className="w-3 h-3 shrink-0" style={{ color: "rgba(0,229,255,0.5)" }} />
              <span
                className="font-mono text-[10px] truncate max-w-[260px]"
                style={{ color: "rgba(0,229,255,0.6)" }}
                title={session.sourceDocumentName}
                data-testid={`text-source-doc-name-${session.id}`}
              >
                {session.sourceDocumentName}
              </span>
            </div>
          )}

          <CertificationDepthRow session={session} />
        </div>

        <ChevronRight
          className="w-4 h-4 shrink-0 mt-1 transition-transform group-hover:translate-x-0.5"
          style={{ color: "rgba(0,229,255,0.35)" }}
        />
      </div>
    </button>
  );
}

export default function SessionHistoryPage() {
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();

  const { data, isLoading } = useQuery<{ sessions: HistorySession[] }>({
    queryKey: ["/api/public/session-history"],
    staleTime: 30000,
  });

  const sessions = data?.sessions ?? [];

  const handleSessionClick = (session: HistorySession) => {
    setLocation(`/session/${session.id}/view`);
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: "#060910", color: "rgba(229,233,240,0.85)" }}
    >
      <div className="flex-1 max-w-3xl mx-auto w-full px-4 py-8 pb-24">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <div
              className="w-8 h-8 rounded-md flex items-center justify-center"
              style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)" }}
            >
              <History className="w-4 h-4" style={{ color: "#00e5ff" }} />
            </div>
            <h1
              className="font-orbitron text-xl font-bold tracking-[0.14em] uppercase"
              style={{ color: "#00e5ff" }}
              data-testid="heading-session-history"
            >
              SESSION HISTORY
            </h1>
          </div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.4)" }}>
            Past analysis runs · Your account
          </p>
        </div>

        {!isAuthenticated && (
          <div
            className="rounded-xl p-6 text-center"
            style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.12)" }}
            data-testid="banner-login-required"
          >
            <p className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.55)" }}>
              Sign in to view your session history.
            </p>
            <button
              onClick={() => setLocation("/login")}
              data-testid="button-login-to-view"
              className="mt-4 px-5 py-2 rounded font-mono text-[11px] tracking-[0.1em] uppercase transition-colors"
              style={{ background: "rgba(0,229,255,0.08)", color: "#00e5ff", border: "1px solid rgba(0,229,255,0.25)" }}
            >
              Sign In
            </button>
          </div>
        )}

        {isAuthenticated && isLoading && (
          <div className="flex items-center justify-center py-16 gap-3" data-testid="loading-session-history">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: "rgba(0,229,255,0.6)" }} />
            <span className="font-mono text-sm" style={{ color: "rgba(229,233,240,0.45)" }}>Loading sessions…</span>
          </div>
        )}

        {isAuthenticated && !isLoading && sessions.length === 0 && (
          <div
            className="rounded-xl p-8 text-center"
            style={{ background: "rgba(0,229,255,0.02)", border: "1px solid rgba(0,229,255,0.08)" }}
            data-testid="empty-session-history"
          >
            <History className="w-8 h-8 mx-auto mb-3" style={{ color: "rgba(0,229,255,0.25)" }} />
            <p className="font-orbitron text-sm tracking-wider uppercase mb-1" style={{ color: "rgba(0,229,255,0.5)" }}>
              No Sessions Yet
            </p>
            <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.35)" }}>
              Submit your first analysis to see history here.
            </p>
            <button
              onClick={() => setLocation("/?mode=analyze")}
              data-testid="button-start-first-session"
              className="mt-5 px-5 py-2 rounded font-mono text-[11px] tracking-[0.1em] uppercase transition-colors"
              style={{ background: "rgba(0,229,255,0.08)", color: "#00e5ff", border: "1px solid rgba(0,229,255,0.22)" }}
            >
              Start Analyzing
            </button>
          </div>
        )}

        {isAuthenticated && !isLoading && sessions.length > 0 && (
          <div className="space-y-2" data-testid="list-session-history">
            <div className="flex items-center justify-between mb-4">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em]" style={{ color: "rgba(0,229,255,0.4)" }}>
                {sessions.length} session{sessions.length !== 1 ? "s" : ""} found
              </span>
            </div>
            {sessions.map(session => (
              <SessionRow
                key={session.id}
                session={session}
                onClick={() => handleSessionClick(session)}
              />
            ))}
          </div>
        )}
      </div>

      <PatentNoticeFooter />
    </div>
  );
}
