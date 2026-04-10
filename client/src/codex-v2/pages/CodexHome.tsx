/**
 * CodexHome — v2 public processing view.
 * Layout: permanent sidebar (CodexShell) | cone LEFT ~55% | tier status RIGHT
 * All logic copied from client/src/pages/public/home.tsx — only render layer is new.
 * DO NOT mutate the original home.tsx.
 */

import {
  useState, useEffect, useRef, useCallback, useMemo,
} from "react";
import { useLocation } from "wouter";
import {
  AlertCircle, CheckCircle2, Loader2, RefreshCw, MessageSquare, Square, FileText, ChevronDown,
} from "lucide-react";

import { CodexGyroCone } from "@/components/resonance/CodexGyroCone";
import { ProtocolManifest } from "@/components/home/protocol-manifest";
import { CommandInput } from "@/components/home/command-input";
import { ProviderPanel } from "@/components/home/provider-panel";
import { ComparisonPanels } from "@/components/home/comparison-panels";
import { HardlockPanel } from "@/components/home/hardlock-panel";
import { AttestationSummary } from "@/components/shared/attestation-summary";
import { ExecutionTracePanel } from "@/components/home/execution-panels";
import { AnalysisInProgressPanel } from "@/components/home/analysis-in-progress-panel";
import { useEta, computePollingDeadlineMs } from "@/components/home/shared-ui";
import { useAuth } from "@/lib/auth";
import {
  type RunState, type ResultTab, type ProviderName, type ExecutionMode,
  type StructureInteractionSignal, type PhaseTimelineEntry, type PublicStatus,
  type ComparisonGroupStatus,
  PROVIDER_LIST,
} from "@/components/home/types";
import { type SelectedAnalysisType } from "@/lib/analysis-types";

import {
  CodexShell, CodexPanel, CodexButton, CodexSessionStatus, CodexTierStatusList, CodexTierRail,
  toHexSessionId, type RunBadgeStatus,
} from "../design-system";

// ── Constants ─────────────────────────────────────────────────────────────────
const GOLD = "rgba(207,164,92,";
const TOTAL_PHASES = 10;
const POLLING_INTERVAL_ACTIVE_MS = 2200;
const POLLING_INTERVAL_IDLE_MS = 8000;

type BypassResult = { result: string; label: string } | null;

function getDeviceInfo() {
  return {
    userAgent: navigator.userAgent,
    screen: { width: window.screen.width, height: window.screen.height },
    viewport: { width: window.innerWidth, height: window.innerHeight },
  };
}

// ── AccessTerminal ─────────────────────────────────────────────────────────────
function AccessTerminal({ onUnlocked }: { onUnlocked: (token: string) => void }) {
  const [, setLocation] = useLocation();
  const [inviteCode, setInviteCode] = useState("");
  const [termsChecked, setTermsChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const handleRedeem = async () => {
    const code = inviteCode.trim();
    if (!code || code.length < 4 || !termsChecked) return;
    setLoading(true);
    setInviteError(null);
    try {
      const res = await fetch("/api/public/invite/redeem", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, termsAccepted: true }),
      });
      if (res.status === 410) {
        const d = await res.json().catch(() => ({}));
        setInviteError(d.expired ? "This invite code has expired." : "This code has been fully used.");
      } else if (!res.ok) {
        setInviteError("Invalid invite code. Please check and try again.");
      } else {
        const d = await res.json();
        if (d.token) {
          try { sessionStorage.setItem("resonance_token", d.token); } catch {}
          try { localStorage.setItem("resonance_terms_accepted", "true"); } catch {}
          onUnlocked(d.token);
        } else {
          setInviteError("Unexpected response. Please try again.");
        }
      }
    } catch {
      setInviteError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <CodexShell hideSidebar>
      <div className="flex items-center justify-center min-h-full p-6">
        <div className="w-full max-w-md space-y-4">
          {/* Wordmark */}
          <div className="text-center mb-8 space-y-1">
            <div className="font-orbitron text-2xl font-bold tracking-[0.28em]" style={{ color: `${GOLD}0.95)` }}>
              CODEX
            </div>
            <div className="font-mono text-[11px] tracking-[0.24em] uppercase" style={{ color: `${GOLD}0.45)` }}>
              DECISION ENGINE
            </div>
            <div className="font-mono text-[9px] tracking-[0.18em] uppercase italic" style={{ color: `${GOLD}0.22)` }}>
              VERITAS OMNIA VINCIT
            </div>
          </div>

          {/* Access Terminal Panel */}
          <div
            className="rounded-sm p-6 space-y-5"
            style={{
              background: "linear-gradient(160deg,rgba(12,16,24,0.98) 0%,rgba(8,12,18,0.98) 100%)",
              border: `1px solid ${GOLD}0.18)`,
              boxShadow: `0 0 40px rgba(207,164,92,0.06), 0 4px 24px rgba(0,0,0,0.6)`,
            }}
            data-testid="access-terminal"
          >
            <div>
              <div className="font-orbitron text-sm font-bold tracking-[0.22em] uppercase mb-1" style={{ color: `${GOLD}0.88)` }}>
                ACCESS TERMINAL
              </div>
              <p className="font-mono text-[10px]" style={{ color: "rgba(229,233,240,0.38)" }}>
                Enter your invite code to access the Decision Engine.
              </p>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                placeholder="INVITE CODE"
                value={inviteCode}
                onChange={e => { setInviteCode(e.target.value.toUpperCase()); setInviteError(null); }}
                onKeyDown={e => e.key === "Enter" && handleRedeem()}
                data-testid="input-invite-code"
                className="w-full rounded-sm px-3 py-2.5 font-mono text-sm tracking-[0.18em] uppercase outline-none transition-all"
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: `1px solid ${inviteError ? "rgba(239,68,68,0.40)" : `${GOLD}0.18)`}`,
                  color: `${GOLD}0.90)`,
                  letterSpacing: "0.18em",
                }}
              />

              <label className="flex items-start gap-2.5 cursor-pointer" data-testid="label-terms-check">
                <div
                  role="checkbox"
                  aria-checked={termsChecked}
                  tabIndex={0}
                  data-testid="checkbox-terms"
                  onClick={() => setTermsChecked(v => !v)}
                  onKeyDown={e => e.key === " " && setTermsChecked(v => !v)}
                  className="mt-0.5 w-3.5 h-3.5 rounded-sm shrink-0 flex items-center justify-center border transition-all cursor-pointer"
                  style={{
                    border: `1px solid ${termsChecked ? `${GOLD}0.60)` : `${GOLD}0.25)`}`,
                    background: termsChecked ? `${GOLD}0.10)` : "transparent",
                    boxShadow: termsChecked ? `0 0 6px ${GOLD}0.15)` : "none",
                  }}
                >
                  {termsChecked && (
                    <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                      <path d="M1 4L3 6L7 2" stroke="rgba(207,164,92,0.90)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
                <span className="font-mono text-[10px] leading-relaxed" style={{ color: "rgba(229,233,240,0.45)" }}>
                  I accept the{" "}
                  <a
                    href="/terms"
                    target="_blank"
                    className="underline underline-offset-2 hover:opacity-80 transition-opacity"
                    style={{ color: `${GOLD}0.65)` }}
                  >
                    Terms of Service
                  </a>{" "}
                  and{" "}
                  <a
                    href="/privacy"
                    target="_blank"
                    className="underline underline-offset-2 hover:opacity-80 transition-opacity"
                    style={{ color: `${GOLD}0.65)` }}
                  >
                    Privacy Policy
                  </a>
                </span>
              </label>

              {inviteError && (
                <div
                  className="font-mono text-[10px] px-3 py-2 rounded-sm"
                  data-testid="error-invite"
                  style={{ color: "rgba(239,68,68,0.80)", background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.20)" }}
                >
                  {inviteError}
                </div>
              )}

              <button
                onClick={handleRedeem}
                disabled={loading || !inviteCode.trim() || inviteCode.trim().length < 4 || !termsChecked}
                data-testid="button-redeem-invite"
                className="w-full py-2.5 rounded-sm font-mono text-[11px] tracking-[0.18em] uppercase font-bold transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  background: `${GOLD}0.10)`,
                  border: `1px solid ${GOLD}0.30)`,
                  color: `${GOLD}0.90)`,
                  boxShadow: `0 0 20px ${GOLD}0.06)`,
                }}
              >
                {loading ? "AUTHENTICATING…" : "AUTHENTICATE"}
              </button>
            </div>
          </div>

          {/* Divider */}
          <div className="flex items-center gap-3">
            <div className="flex-1 h-px" style={{ background: `${GOLD}0.10)` }} />
            <span className="font-mono text-[9px] uppercase tracking-[0.20em]" style={{ color: `${GOLD}0.28)` }}>or</span>
            <div className="flex-1 h-px" style={{ background: `${GOLD}0.10)` }} />
          </div>

          {/* Sign in button */}
          <button
            onClick={() => setLocation("/login")}
            data-testid="button-go-to-login"
            className="w-full py-2.5 rounded-sm font-mono text-[11px] tracking-[0.18em] uppercase transition-all duration-200 hover:opacity-80"
            style={{
              background: "transparent",
              border: `1px solid ${GOLD}0.16)`,
              color: `${GOLD}0.55)`,
            }}
          >
            SIGN IN WITH ACCOUNT
          </button>

          <p className="text-center font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.25)" }}>
            No invite code?{" "}
            <a href="/invite" className="underline hover:opacity-80" style={{ color: `${GOLD}0.40)` }}>
              Request access
            </a>
          </p>
        </div>
      </div>
    </CodexShell>
  );
}

// ── CodexHome Component ────────────────────────────────────────────────────────
export default function CodexHome() {
  const [, setLocation] = useLocation();

  // ── Auth / session state ─────────────────────────────────────────────────
  const [accessToken, setAccessToken] = useState<string | null>(() => {
    try { return sessionStorage.getItem("resonance_token"); } catch { return null; }
  });
  const [isAdmin, setIsAdmin] = useState(false);
  const isAdminRef = useRef(false);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [originalCode, setOriginalCode] = useState<string | null>(() => {
    try { return localStorage.getItem("resonance_original_code"); } catch { return null; }
  });
  const [remainingUses, setRemainingUses] = useState<number | null>(null);
  const [useCount, setUseCount] = useState<number | null>(null);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<string | null>(null);
  const [adminIntegratedProviders, setAdminIntegratedProviders] = useState<string[]>([]);
  const [viewOnly, setViewOnly] = useState(false);
  const [creditBalance, setCreditBalance] = useState<number | null>(null);

  // ── Run state ────────────────────────────────────────────────────────────
  const [runState, setRunState] = useState<RunState>("idle");
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [newRunLoading, setNewRunLoading] = useState(false);
  const [completedWithWarning, setCompletedWithWarning] = useState(false);
  const [bypassResult, setBypassResult] = useState<BypassResult>(null);
  const [complexityWarning, setComplexityWarning] = useState<string | null>(null);
  const [interactionSignal, setInteractionSignal] = useState<StructureInteractionSignal | null>(null);
  const [tickerMessages, setTickerMessages] = useState<string[]>([]);
  const [pollWarning, setPollWarning] = useState<string | null>(null);
  const [resumingAnalysis, setResumingAnalysis] = useState(false);
  const [sessionConfirmedGone, setSessionConfirmedGone] = useState(false);

  // ── Input state ──────────────────────────────────────────────────────────
  const [input, setInput] = useState("");
  const [provider, setProvider] = useState<ProviderName>("openai");
  const [contentType, setContentType] = useState<"auto" | "interpretive" | "factual">("auto");
  const [imageData, setImageData] = useState<string | null>(null);
  const [pdfExtractedText, setPdfExtractedText] = useState<string | null>(null);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [disableMemory, setDisableMemory] = useState(false);
  const [executionMode, setExecutionMode] = useState<ExecutionMode | null>("analyze");
  const [analysisType, setAnalysisType] = useState<SelectedAnalysisType | null>(null);
  const [byokKeys, setByokKeys] = useState<Record<string, string>>({});
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedProviders, setSelectedProviders] = useState<ProviderName[]>(["openai"]);

  // ── Pre-scan state ───────────────────────────────────────────────────────
  const [showPreScan, setShowPreScan] = useState(false);
  const [preScanLoading, setPreScanLoading] = useState(false);
  const [preScanQuestions, setPreScanQuestions] = useState<string[]>([]);
  const [preScanAnswers, setPreScanAnswers] = useState<Record<string, string>>({});

  // ── Result / view state ──────────────────────────────────────────────────
  const [resultTab, setResultTab] = useState<ResultTab>("results");
  const [resultsSubTab, setResultsSubTab] = useState<"first_pass" | "deep_analysis">("first_pass");
  const [outputMode] = useState<"standard" | "system">("standard");
  const [phaseDetailOpen, setPhaseDetailOpen] = useState(false);
  const [analysisPanelLocked, setAnalysisPanelLocked] = useState(false);
  const analysisPanelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Returning user ───────────────────────────────────────────────────────
  const [returningChecking, setReturningChecking] = useState(false);
  const [returningPhases, setReturningPhases] = useState<Array<{ phaseId: string | null; output: string }> | null>(null);
  const [priorSessions, setPriorSessions] = useState<Array<{ id: number; prompt: string; date: string }>>([]);
  const [showPromptRecall, setShowPromptRecall] = useState(false);

  // ── Comparison ───────────────────────────────────────────────────────────
  const [comparisonGroupId, setComparisonGroupId] = useState<string | null>(null);
  const [comparisonGroupStatus, setComparisonGroupStatus] = useState<ComparisonGroupStatus | null>(null);
  const [crossModelSummary, setCrossModelSummary] = useState<string | null>(null);
  const [crossModelSummaryLoading, setCrossModelSummaryLoading] = useState(false);

  // ── Misc ─────────────────────────────────────────────────────────────────
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [feedbackDismissed, setFeedbackDismissed] = useState(false);
  const [engineTiers, setEngineTiers] = useState<unknown[]>([]);
  const focusTierFnRef = useRef<((idx: number) => void) | null>(null);
  const [lastRunContext, setLastRunContext] = useState<unknown>(null);

  // ── Refs ─────────────────────────────────────────────────────────────────
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollFnRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runStartRef = useRef<number | null>(null);
  const prevCompletedRef = useRef(0);
  const outputSeenRef = useRef(false);
  const pollingStartTimeRef = useRef<number | null>(null);
  const pollingDeadlineRef = useRef<number>(0);
  const pollingDeadlineHasEtaRef = useRef<boolean>(false);
  const pollInFlightRef = useRef(false);
  const consecutivePollErrorsRef = useRef(0);
  const runSubmitGuardRef = useRef(false);
  const comparisonPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const comparisonPollFnRef = useRef<(() => void) | null>(null);
  const comparisonPollInFlightRef = useRef(false);

  // ── Reconnect state ───────────────────────────────────────────────────────
  const MAX_RECONNECT_ATTEMPTS = 10;
  const RECONNECT_POLL_INTERVAL_MS = 5000;
  const reconnectAttemptsRef = useRef(0);
  const reconnectIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectSessionIdRef = useRef<number | null>(null);
  const reconnectStartTimeRef = useRef<number | null>(null);
  const pollingElapsedBeforeReconnectRef = useRef<number>(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  // ── Auth bridge ──────────────────────────────────────────────────────────
  const { isAuthenticated: isAccountAuthenticated, isLoading: authLoading } = useAuth();
  const authBypassAttempted = useRef(false);

  // ── Derived ──────────────────────────────────────────────────────────────
  const isRunActive = runState === "running" || runState === "completed" || runState === "completed_with_errors"
    || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap" || runState === "failed"
    || runState === "reconnecting" || runState === "recovery-failed";
  const isFinished = runState === "completed" || runState === "completed_with_errors" || runState === "hardlocked"
    || runState === "hardlocked_reviewable" || runState === "knowledge_gap" || runState === "failed" || runState === "error"
    || runState === "recovery-failed";

  const completedCount = status?.effectiveCompletedCount ?? status?.completedCount ?? 0;
  const mainRoutePhaseCount = status?.effectiveTotalPhases ?? status?.routePhaseCount ?? TOTAL_PHASES;

  const synthSeenRef = useRef(false);
  if (runState !== "running") synthSeenRef.current = false;
  if (runState === "running" && status?.synthesisInProgress) synthSeenRef.current = true;
  const synthesizing = !!(runState === "running" && synthSeenRef.current);

  const executionTrace = status?.executionTrace ?? null;
  const remainingPhaseIds = status?.remainingPhaseIds;
  const etaSecs = useEta(completedCount, elapsedSeconds, mainRoutePhaseCount, runState, executionTrace, synthesizing, remainingPhaseIds);

  const smoothProgress = useMemo(() => {
    if (mainRoutePhaseCount <= 0) return 0;
    if (runState !== "running") return completedCount / mainRoutePhaseCount;
    return Math.min((completedCount + 0.5) / mainRoutePhaseCount, 1);
  }, [completedCount, mainRoutePhaseCount, runState, synthesizing]);

  const enginePhaseTimeline = useMemo(() => {
    if (runState !== "idle" && runState !== "error" && status?.phaseTimeline?.length) {
      return status.phaseTimeline.map((p: PhaseTimelineEntry) => ({
        phaseNumber: typeof p.phaseNumber === "number" ? p.phaseNumber : (parseInt(String(p.phaseNumber), 10) || 0),
        phaseId: p.phaseId,
        label: p.label,
        state: p.state as "complete" | "processing" | "pending" | "hardlock" | "retry" | "skipped",
        retries: p.retries ?? 0,
      }));
    }
    const engineTotal = mainRoutePhaseCount > 0 ? mainRoutePhaseCount : TOTAL_PHASES;
    return Array.from({ length: engineTotal }, (_, i) => {
      const num = i + 1;
      let state: "complete" | "processing" | "pending" | "hardlock" = "pending";
      if (num <= completedCount) state = "complete";
      else if (runState === "running" && num === completedCount + 1) state = "processing";
      else if (runState === "hardlocked" && num === completedCount + 1) state = "hardlock";
      return { phaseNumber: num, state, retries: 0, label: undefined as string | undefined };
    });
  }, [completedCount, runState, status?.phaseTimeline, mainRoutePhaseCount]);

  // ── Cone size ────────────────────────────────────────────────────────────
  const [execEngineSize, setExecEngineSize] = useState(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1280;
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    // With sidebar ~200px, main area is ~80% of width. LEFT half is ~55% of main.
    const mainW = Math.max(600, w - 200);
    const leftW = Math.floor(mainW * 0.55);
    let size = Math.min(leftW - 64, 580);
    if (w < 768) size = Math.min(w - 32, 340);
    return Math.min(size, Math.floor(h * 0.68));
  });

  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mainW = Math.max(600, w - 200);
      const leftW = Math.floor(mainW * 0.55);
      let size = Math.min(leftW - 64, 580);
      if (w < 768) size = Math.min(w - 32, 340);
      setExecEngineSize(Math.min(size, Math.floor(h * 0.68)));
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // ── Session-token bridge: authenticated users bypass invite gate ──────────
  useEffect(() => {
    if (authLoading || accessToken || authBypassAttempted.current || !isAccountAuthenticated) return;
    authBypassAttempted.current = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/session-token", {
          method: "POST",
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          if (data.token) {
            try { localStorage.setItem("resonance_terms_accepted", "true"); } catch {}
            setAccessToken(data.token);
          }
        }
      } catch (err) {
        console.warn("[CodexHome] Auto-login fetch failed:", err);
      }
    })();
  }, [authLoading, isAccountAuthenticated, accessToken]);

  // ── BYOK keys from sessionStorage ────────────────────────────────────────
  useEffect(() => {
    const loaded: Record<string, string> = {};
    for (const p of PROVIDER_LIST) {
      if (!p.integrated) {
        const k = sessionStorage.getItem(`byok_${p.id}`);
        if (k) loaded[p.id] = k;
      }
    }
    setByokKeys(loaded);
  }, []);

  // ── Full token-info bootstrap: sets isAdmin, adminIntegratedProviders, userCode, codeExpiresAt ──
  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      try {
        const res = await fetch("/api/public/token-info", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (data.isAdmin) {
            isAdminRef.current = true;
            setIsAdmin(true);
            setViewOnly(false);
            if (Array.isArray(data.adminIntegratedProviders)) setAdminIntegratedProviders(data.adminIntegratedProviders);
          } else {
            isAdminRef.current = false;
            setIsAdmin(false);
            setAdminIntegratedProviders([]);
          }
          const rawLabel = data.inviteLabel || null;
          const rawCode = data.inviteCode || null;
          if (data.isAdmin) {
            setUserLabel(null); setUserCode("ADMIN");
          } else {
            setUserLabel((rawLabel && /admin/i.test(rawLabel)) ? null : rawLabel);
            setUserCode(rawCode);
          }
          if (data.remainingUses != null) setRemainingUses(data.remainingUses);
          if (data.useCount != null) setUseCount(data.useCount);
          if (data.maxUses != null) setMaxUses(data.maxUses);
          if (data.expiresAt) setCodeExpiresAt(data.expiresAt);
          if (data.creditBalance !== null && data.creditBalance !== undefined) {
            setCreditBalance(data.creditBalance);
          }
        }
      } catch { }
    })();
  }, [accessToken]);

  // ── Load prior sessions once token is acquired ────────────────────────────
  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      try {
        const historyRes = await fetch("/api/public/session-history", { credentials: "include" });
        if (historyRes.ok) {
          const historyData = await historyRes.json();
          setPriorSessions((historyData.sessions ?? []).slice(0, 5));
        }
      } catch { }
    })();
  }, [accessToken]);

  // ── Polling helpers ──────────────────────────────────────────────────────
  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    pollFnRef.current = null;
  };

  const stopComparisonPolling = () => {
    if (comparisonPollRef.current) { clearInterval(comparisonPollRef.current); comparisonPollRef.current = null; }
    comparisonPollFnRef.current = null;
  };

  const startComparisonPolling = (groupId: string, _token?: string) => {
    outputSeenRef.current = false;
    const poll = async () => {
      if (comparisonPollInFlightRef.current) return;
      comparisonPollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/public/comparison-group/${groupId}/status`, { credentials: "include" });
        if (!res.ok) return;
        const data: ComparisonGroupStatus = await res.json();
        setComparisonGroupStatus(data);
        const hasAnyOutput = data.sessions.some(s => s.standardOutput || s.protocolOutput);
        if (hasAnyOutput && !outputSeenRef.current) outputSeenRef.current = true;
        if (data.allComplete) { setRunState("completed"); stopComparisonPolling(); }
      } catch { } finally { comparisonPollInFlightRef.current = false; }
    };
    comparisonPollFnRef.current = poll;
    poll();
    comparisonPollRef.current = setInterval(poll, POLLING_INTERVAL_ACTIVE_MS);
  };

  const prepareRunIfNeeded = async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/public/prepare-new-run", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 409) { checkAndResumeActiveSession(); return false; }
        if (body.viewOnly && !isAdminRef.current) setViewOnly(true);
        return false;
      }
      return true;
    } catch { return false; }
  };

  const handleRunComparison = async () => {
    if (!input.trim() && !imageData && !pdfExtractedText) return;
    if (selectedProviders.length < 2) return;
    const clientKeys: Record<string, string> = {};
    for (const p of selectedProviders) {
      if (p !== "openai" && !adminIntegratedProviders.includes(p)) {
        const k = byokKeys[p];
        if (!k) return;
        clientKeys[p] = k;
      }
    }
    setRunState("running"); setStatus(null); setError(null); setResultTab("results"); setResultsSubTab("first_pass");
    stopPolling(); stopComparisonPolling();
    setTickerMessages([]); setCrossModelSummary(null); setComparisonGroupStatus(null);
    const effectiveContentType = contentType === "auto" ? undefined : contentType;
    const compBaseInput = input.trim();
    const compInput = pdfExtractedText
      ? compBaseInput ? `${compBaseInput}\n\n---\n${pdfExtractedText}` : pdfExtractedText
      : compBaseInput;
    setPdfExtractedText(null);
    try {
      const res = await fetch("/api/public/run-comparison", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: compInput, providers: selectedProviders, byokKeys: clientKeys,
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(analysisType ? { analysisType } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
        }),
      });
      if (res.status === 401) {
        setAccessToken(null); isAdminRef.current = false; setIsAdmin(false); setAdminIntegratedProviders([]);
        throw new Error("Access token invalid.");
      }
      if (res.status === 403) {
        const body = await res.json();
        if (body.viewOnly) {
          const prepared = await prepareRunIfNeeded();
          if (!prepared) { setRunState("idle"); return; }
          const retryRes = await fetch("/api/public/run-comparison", {
            method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              input: compInput, providers: selectedProviders, byokKeys: clientKeys,
              ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
              ...(imageData ? { imageData } : {}),
              ...(analysisType ? { analysisType } : {}),
              ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
              ...(disableMemory ? { disableMemory: true } : {}),
            }),
          });
          if (!retryRes.ok) { setRunState("idle"); return; }
          const retryData = await retryRes.json();
          setComparisonGroupId(retryData.comparisonGroupId);
          startComparisonPolling(retryData.comparisonGroupId, accessToken ?? undefined);
          return;
        }
        throw new Error(body.message || "Forbidden");
      }
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      setComparisonGroupId(data.comparisonGroupId);
      startComparisonPolling(data.comparisonGroupId, accessToken ?? undefined);
    } catch (err: unknown) {
      setRunState("error"); setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRequestCrossModelSummary = async () => {
    if (!comparisonGroupId) return;
    setCrossModelSummaryLoading(true);
    try {
      const res = await fetch(`/api/public/comparison-group/${comparisonGroupId}/cross-model-summary`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        const data = await res.json();
        setCrossModelSummary(data);
      }
    } catch { }
    setCrossModelSummaryLoading(false);
  };

  const TICKER_MSGS_PROCESSING = [
    "Analysis in progress, reviewing structure",
    "Checking output integrity",
    "Verifying content patterns",
    "Running quality checks",
    "Evaluating response quality",
    "Validating output standards",
  ];

  const refreshTokenInfo = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetch("/api/public/token-info", { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        if (data.remainingUses !== undefined) setRemainingUses(data.remainingUses);
        if (data.useCount !== undefined) setUseCount(data.useCount);
        if (data.maxUses !== undefined) setMaxUses(data.maxUses);
      }
    } catch { }
  }, [accessToken]);

  // ── Reconnect helpers ─────────────────────────────────────────────────────
  const stopReconnect = () => {
    if (reconnectIntervalRef.current) {
      clearInterval(reconnectIntervalRef.current);
      reconnectIntervalRef.current = null;
    }
    reconnectAttemptsRef.current = 0;
    setReconnectAttempt(0);
    reconnectStartTimeRef.current = null;
    pollingElapsedBeforeReconnectRef.current = 0;
  };

  const startReconnect = (sid: number) => {
    stopReconnect();
    reconnectSessionIdRef.current = sid;
    reconnectAttemptsRef.current = 0;
    setReconnectAttempt(0);
    reconnectStartTimeRef.current = Date.now();
    pollingElapsedBeforeReconnectRef.current = pollingStartTimeRef.current
      ? Date.now() - pollingStartTimeRef.current
      : 0;

    const attempt = async () => {
      reconnectAttemptsRef.current++;
      setReconnectAttempt(reconnectAttemptsRef.current);

      if (reconnectAttemptsRef.current > MAX_RECONNECT_ATTEMPTS) {
        stopReconnect();
        stopPolling();
        setRunState("recovery-failed");
        setError("Server could not be reached after multiple attempts. Your analysis may still be running server-side.");
        return;
      }

      try {
        const activeRes = await fetch("/api/public/active-session", { credentials: "include" });
        if (activeRes.ok) {
          const activeData = await activeRes.json();
          const activeId = activeData.activeSession?.id ?? activeData.recentSession?.id ?? null;
          if (activeId) {
            // Stop the reconnect interval without clearing timing refs (so startPolling can restore budget)
            if (reconnectIntervalRef.current) { clearInterval(reconnectIntervalRef.current); reconnectIntervalRef.current = null; }
            reconnectAttemptsRef.current = 0;
            setReconnectAttempt(0);
            setPollWarning(null);
            setRunState("running");
            const resumeSid = activeId;
            if (resumeSid !== reconnectSessionIdRef.current) {
              setSessionId(resumeSid);
            }
            startPolling(resumeSid);
            return;
          }
        }
        const statusRes = await fetch(`/api/public/status/${sid}`, { credentials: "include" });
        if (statusRes.ok) {
          // Stop the reconnect interval without clearing timing refs
          if (reconnectIntervalRef.current) { clearInterval(reconnectIntervalRef.current); reconnectIntervalRef.current = null; }
          reconnectAttemptsRef.current = 0;
          setReconnectAttempt(0);
          setPollWarning(null);
          setRunState("running");
          startPolling(sid);
        }
      } catch {
      }
    };

    attempt();
    reconnectIntervalRef.current = setInterval(attempt, RECONNECT_POLL_INTERVAL_MS);
  };

  const startPolling = (sid: number, token?: string) => {
    prevCompletedRef.current = 0;
    outputSeenRef.current = false;
    consecutivePollErrorsRef.current = 0;
    setPollWarning(null);

    // Restore timeout budget if resuming after a reconnect (pause semantics)
    if (reconnectStartTimeRef.current !== null && pollingElapsedBeforeReconnectRef.current > 0) {
      pollingStartTimeRef.current = Date.now() - pollingElapsedBeforeReconnectRef.current;
      reconnectStartTimeRef.current = null;
      pollingElapsedBeforeReconnectRef.current = 0;
    } else {
      pollingStartTimeRef.current = Date.now();
      setElapsedSeconds(0);
      runStartRef.current = null;
    }

    // Start elapsed timer
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      if (runStartRef.current) {
        setElapsedSeconds(Math.floor((Date.now() - runStartRef.current) / 1000));
      }
    }, 1000);

    const poll = async () => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/public/status/${sid}`, { credentials: "include" });
        if (!res.ok) {
          consecutivePollErrorsRef.current++;
          if (consecutivePollErrorsRef.current >= 3) {
            stopPolling();
            if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
            setRunState("reconnecting");
            setPollWarning(null);
            startReconnect(sid);
            pollingStartTimeRef.current = null;
          }
          return;
        }
        consecutivePollErrorsRef.current = 0;
        setPollWarning(null);
        const data: PublicStatus = await res.json();
        setStatus(data);

        if (data.serverStartedAt && !runStartRef.current) {
          runStartRef.current = data.serverStartedAt;
        }

        const newCount = data.completedCount ?? 0;
        const prev = prevCompletedRef.current;
        if (newCount > prev) {
          const newMsgs: string[] = [];
          for (let i = prev; i < newCount; i++) {
            newMsgs.push(TICKER_MSGS_PROCESSING[i % TICKER_MSGS_PROCESSING.length]);
          }
          if (newMsgs.length) setTickerMessages(p => [...newMsgs, ...p].slice(0, 6));
          prevCompletedRef.current = newCount;
        }

        const isDelivered = data.outputStatus === "delivered";
        const isTerminal = ["completed", "completed_with_errors", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled", "failed"].includes(data.status);
        if (isDelivered || isTerminal) {
          if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          if (data.serverStartedAt && data.serverCompletedAt) {
            setElapsedSeconds(Math.floor((data.serverCompletedAt - data.serverStartedAt) / 1000));
          }
          pollingStartTimeRef.current = null;
        }

        if (pollingStartTimeRef.current && !isTerminal) {
          if (pollingDeadlineRef.current === 0 || !pollingDeadlineHasEtaRef.current) {
            const { deadlineMs, hasEta } = computePollingDeadlineMs({
              serverStartedAt: data.serverStartedAt,
              executionTrace: data.executionTrace,
              routePhaseCount: data.effectiveTotalPhases ?? data.routePhaseCount,
              completedCount: data.effectiveCompletedCount ?? data.completedCount,
            });
            if (pollingDeadlineRef.current === 0 || hasEta) {
              pollingDeadlineRef.current = deadlineMs;
              pollingDeadlineHasEtaRef.current = hasEta;
            }
          }
          if (Date.now() > pollingDeadlineRef.current) {
            stopPolling();
            pollingStartTimeRef.current = null;
            pollingDeadlineRef.current = 0;
            pollingDeadlineHasEtaRef.current = false;
            if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          }
        }

        if (data.status === "completed") { setRunState("completed"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "completed_with_errors") { setRunState("completed"); setCompletedWithWarning(true); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "failed") {
          setRunState("failed");
          const hasPartial = !!(data.standardOutput?.length || data.protocolOutput?.length);
          setError(hasPartial ? "Analysis encountered an error but partial results are available." : "Analysis could not be completed. Your credits have been refunded.");
          stopPolling(); refreshTokenInfo();
        }
        else if (data.status === "knowledge_gap") { setRunState("knowledge_gap"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "hardlocked") { setRunState("hardlocked"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "hardlocked_reviewable") { setRunState("hardlocked_reviewable"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "cancelled") { stopPolling(); if (!outputSeenRef.current) setViewOnly(false); setRunState("idle"); refreshTokenInfo(); }
      } catch {
        consecutivePollErrorsRef.current++;
        if (consecutivePollErrorsRef.current >= 3) {
          stopPolling();
          if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          setRunState("reconnecting");
          setPollWarning(null);
          startReconnect(sid);
          pollingStartTimeRef.current = null;
        }
      } finally { pollInFlightRef.current = false; }
    };
    pollFnRef.current = poll;
    poll();
    pollRef.current = setInterval(poll, POLLING_INTERVAL_ACTIVE_MS);
  };

  // ── Session resume ───────────────────────────────────────────────────────
  const resumeSessionRef = useRef<(() => Promise<void>) | null>(null);
  const checkAndResumeActiveSession = useCallback(async () => {
    if (!accessToken || pollRef.current) return;
    if (runState === "running" || runState === "completed" || runState === "reconnecting") return;
    try {
      const res = await fetch("/api/public/active-session", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.activeSession) {
        const { id, notifyEmail: sessionEmail } = data.activeSession;
        setSessionId(id);
        setRunState("running");
        if (sessionEmail) setNotifyEmail(sessionEmail);
        startPolling(id, accessToken ?? undefined);
      } else if (data.recentSession) {
        const { id, status: recentStatus } = data.recentSession;
        setSessionId(id);
        if (["completed", "completed_with_errors"].includes(recentStatus)) {
          setRunState("completed");
          if (recentStatus === "completed_with_errors") setCompletedWithWarning(true);
        } else if (["hardlocked", "hardlocked_reviewable"].includes(recentStatus)) {
          setRunState(recentStatus);
        } else if (recentStatus === "failed") {
          setRunState("failed");
        } else if (recentStatus === "knowledge_gap") {
          setRunState("knowledge_gap");
        }
        startPolling(id, accessToken ?? undefined);
      }
    } catch { }
  }, [accessToken, runState]);

  useEffect(() => { resumeSessionRef.current = checkAndResumeActiveSession; }, [checkAndResumeActiveSession]);
  useEffect(() => {
    if (accessToken && runState === "idle" && !sessionId) {
      checkAndResumeActiveSession();
    }
  }, [accessToken]);

  useEffect(() => {
    const onVisChange = () => {
      if (document.hidden) {
        if (pollRef.current && pollFnRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = setInterval(pollFnRef.current, POLLING_INTERVAL_IDLE_MS);
        }
      } else {
        if (pollRef.current && pollFnRef.current) {
          clearInterval(pollRef.current);
          pollFnRef.current();
          pollRef.current = setInterval(pollFnRef.current, POLLING_INTERVAL_ACTIVE_MS);
        } else {
          resumeSessionRef.current?.();
        }
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
      stopPolling();
      stopComparisonPolling();
      if (reconnectIntervalRef.current) clearInterval(reconnectIntervalRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  // ── analysisPanelLocked ──────────────────────────────────────────────────
  useEffect(() => {
    if (runState === "running") {
      setAnalysisPanelLocked(true);
      if (analysisPanelTimerRef.current) { clearTimeout(analysisPanelTimerRef.current); analysisPanelTimerRef.current = null; }
    } else if (isFinished && analysisPanelLocked) {
      analysisPanelTimerRef.current = setTimeout(() => { setAnalysisPanelLocked(false); analysisPanelTimerRef.current = null; }, 2500);
    } else if (runState === "idle") {
      setAnalysisPanelLocked(false);
      if (analysisPanelTimerRef.current) { clearTimeout(analysisPanelTimerRef.current); analysisPanelTimerRef.current = null; }
    }
    return () => { if (analysisPanelTimerRef.current) clearTimeout(analysisPanelTimerRef.current); };
  }, [runState, isFinished]);

  // ── Key handlers ─────────────────────────────────────────────────────────
  const handleSaveKey = (providerId: ProviderName, key: string) => {
    sessionStorage.setItem(`byok_${providerId}`, key);
    setByokKeys(prev => ({ ...prev, [providerId]: key }));
  };
  const handleClearKey = (providerId: ProviderName) => {
    sessionStorage.removeItem(`byok_${providerId}`);
    setByokKeys(prev => { const n = { ...prev }; delete n[providerId]; return n; });
  };
  const handleToggleProvider = (pid: ProviderName) => {
    setSelectedProviders(prev => {
      if (prev.includes(pid)) {
        const next = prev.filter(x => x !== pid);
        return next.length === 0 ? ["openai"] : next;
      }
      if (prev.length >= 3) return prev;
      return [...prev, pid];
    });
  };

  // ── executeRun ───────────────────────────────────────────────────────────
  const executeRun = async (enrichedInput?: string) => {
    const baseInput = enrichedInput || input.trim();
    const finalInput = pdfExtractedText
      ? baseInput ? `${baseInput}\n\n---\n${pdfExtractedText}` : pdfExtractedText
      : baseInput;
    setPdfExtractedText(null);
    setRunState("running"); setStatus(null); setError(null); setResultTab("results"); setResultsSubTab("first_pass");
    stopPolling(); setTickerMessages([]); setBypassResult(null); setComplexityWarning(null);
    setInteractionSignal(null); setCompletedWithWarning(false); pollingStartTimeRef.current = null; pollingDeadlineRef.current = 0; pollingDeadlineHasEtaRef.current = false;
    const effectiveContentType = contentType === "auto" ? undefined : contentType;
    setLastRunContext({ input: finalInput, provider, inputContentType: effectiveContentType });
    try {
      const res = await fetch("/api/public/run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: finalInput,
          provider,
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          ...(executionMode ? { executionMode } : {}),
          deviceInfo: getDeviceInfo(),
        }),
      });
      if (res.status === 401) {
        setAccessToken(null);
        isAdminRef.current = false; setIsAdmin(false); setAdminIntegratedProviders([]);
        throw new Error("Access token invalid. Please re-enter your invite code.");
      }
      if (res.status === 409) {
        const body = await res.json().catch(() => ({}));
        if (body.activeSessionId) { setSessionId(body.activeSessionId); startPolling(body.activeSessionId); return; }
        throw new Error(body.message || "A run is already in progress.");
      }
      if (res.status === 403) {
        const body = await res.json();
        if (body.viewOnly) {
          const prepared = await prepareRunIfNeeded();
          if (!prepared) { setRunState("idle"); return; }
          const retryRes = await fetch("/api/public/run", {
            method: "POST", credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              input: finalInput, provider,
              ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
              ...(imageData ? { imageData } : {}),
              ...(analysisType ? { analysisType } : {}),
              ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
              ...(disableMemory ? { disableMemory: true } : {}),
              ...(executionMode ? { executionMode } : {}),
              deviceInfo: getDeviceInfo(),
            }),
          });
          if (!retryRes.ok) {
            const retryBody = await retryRes.json().catch(() => ({}));
            if (retryBody.viewOnly && !isAdminRef.current) setViewOnly(true);
            setRunState("idle"); return;
          }
          const retryData = await retryRes.json();
          if (retryData.bypass) { setBypassResult({ result: retryData.result, label: retryData.label }); setRunState("idle"); return; }
          if (retryData.complexityWarning) setComplexityWarning(retryData.complexityWarning);
          setSessionId(retryData.sessionId);
          startPolling(retryData.sessionId, accessToken ?? undefined);
          refreshTokenInfo();
          return;
        }
        throw new Error(body.message || "Forbidden");
      }
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      if (data.bypass) { setBypassResult({ result: data.result, label: data.label }); setRunState("idle"); return; }
      if (data.complexityWarning) setComplexityWarning(data.complexityWarning);
      setSessionId(data.sessionId);
      startPolling(data.sessionId, accessToken ?? undefined);
      refreshTokenInfo();
    } catch (err: unknown) {
      setRunState("error"); setError(err instanceof Error ? err.message : String(err));
    } finally {
      runSubmitGuardRef.current = false;
    }
  };

  const handleRun = async () => {
    if (!input.trim() && !imageData && !pdfExtractedText) return;
    if (runState === "running") return;
    if (runSubmitGuardRef.current) return;
    runSubmitGuardRef.current = true;
    if (executionMode === "analyze" && input.trim().split(/\s+/).length > 5) {
      setPreScanLoading(true);
      setPreScanQuestions([]); setPreScanAnswers({});
      try {
        const res = await fetch("/api/public/pre-scan", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: input.trim() }),
        });
        if (res.ok) {
          const result = await res.json();
          if (result.questions?.length > 0) {
            setPreScanQuestions(result.questions);
            setPreScanLoading(false);
            setShowPreScan(true);
            runSubmitGuardRef.current = false;
            return;
          }
        }
      } catch { } finally { setPreScanLoading(false); }
    }
    executeRun();
  };

  const handlePreScanSubmit = () => {
    if (runState === "running" || runSubmitGuardRef.current) return;
    runSubmitGuardRef.current = true;
    setShowPreScan(false);
    const answers = Object.entries(preScanAnswers).filter(([, v]) => v.trim()).map(([k, v]) => `[Clarification - ${k}]: ${v}`).join("\n");
    const enriched = answers ? `${input.trim()}\n\n---\nUser Clarifications:\n${answers}` : undefined;
    setPreScanQuestions([]); setPreScanAnswers({});
    executeRun(enriched);
  };

  const handlePreScanSkip = () => {
    if (runState === "running" || runSubmitGuardRef.current) return;
    runSubmitGuardRef.current = true;
    setShowPreScan(false); setPreScanQuestions([]); setPreScanAnswers({});
    executeRun();
  };

  const handleInteractionSignal = async (signal: StructureInteractionSignal) => {
    if (!sessionId || interactionSignal) return;
    setInteractionSignal(signal);
    try {
      await fetch(`/api/public/session/${sessionId}/interaction-signal`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signal }),
      });
    } catch { }
  };

  const handleReset = () => {
    stopPolling(); stopComparisonPolling(); stopReconnect();
    setSessionConfirmedGone(false);
    setRunState("idle"); setStatus(null); setSessionId(null);
    setError(null); setInput(""); setNotifyEmail("");
    setReviewSubmitted(false); setShowFeedbackForm(false); setFeedbackDismissed(false);
    setBypassResult(null); setExecutionMode("analyze"); setComplexityWarning(null);
    setInteractionSignal(null); setCompletedWithWarning(false);
    pollingStartTimeRef.current = null; pollingDeadlineRef.current = 0; pollingDeadlineHasEtaRef.current = false; outputSeenRef.current = false;
    setComparisonGroupId(null); setComparisonGroupStatus(null);
    setCrossModelSummary(null); setCrossModelSummaryLoading(false);
    if (isAdmin) setViewOnly(false);
  };

  const handleResumeAnalysis = async () => {
    if (resumingAnalysis) return;
    setResumingAnalysis(true);
    setSessionConfirmedGone(false);
    try {
      const activeRes = await fetch("/api/public/active-session", { credentials: "include" });
      if (!activeRes.ok) {
        setError("Could not reach the server to check session status. Try again.");
        return;
      }
      const activeData = await activeRes.json();
      const active = activeData.activeSession ?? activeData.recentSession ?? null;
      if (active) {
        const sid = active.id;
        setSessionId(sid);
        setRunState("running");
        setError(null);
        if (active.notifyEmail) setNotifyEmail(active.notifyEmail);
        startPolling(sid, accessToken ?? undefined);
        return;
      }
      setSessionConfirmedGone(true);
      setError("Your previous session is no longer available on the server. You can start a new analysis.");
    } catch {
      setError("Could not reach the server to check session status. Try again.");
    } finally {
      setResumingAnalysis(false);
    }
  };

  const handleNewRun = async () => {
    setNewRunLoading(true);
    try {
      stopPolling(); stopComparisonPolling();
      const prepRes = await fetch("/api/public/prepare-new-run", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      if (!prepRes.ok) {
        const body = await prepRes.json().catch(() => ({}));
        if (prepRes.status === 409) { checkAndResumeActiveSession(); return; }
        if (body.viewOnly) setViewOnly(true); else setError(body.message || "Unable to prepare a new run.");
        return;
      }
      setViewOnly(false); setRunState("idle"); setSessionId(null); setStatus(null);
      setError(null); setInput(""); setNotifyEmail(""); setImageData(null); setPdfExtractedText(null);
      setReviewSubmitted(false); setShowFeedbackForm(false); setFeedbackDismissed(false);
      setBypassResult(null); setExecutionMode("analyze"); setComplexityWarning(null);
      setInteractionSignal(null); outputSeenRef.current = false;
      setComparisonGroupId(null); setComparisonGroupStatus(null);
      setCrossModelSummary(null); setCrossModelSummaryLoading(false);
      setReturningPhases(null); setPriorSessions([]); setShowPromptRecall(false);
      refreshTokenInfo();
    } finally { setNewRunLoading(false); }
  };

  const handleStop = async () => {
    if (!sessionId || stopping) return;
    setStopping(true);
    const hadOutput = outputSeenRef.current;
    try {
      await fetch(`/api/public/sessions/${sessionId}/stop`, { method: "POST", credentials: "include" });
    } catch { }
    stopPolling();
    if (!hadOutput) setViewOnly(false);
    setRunState("idle"); setStopping(false); setShowStopConfirm(false);
  };

  const handleLogout = useCallback(async () => {
    stopPolling(); stopComparisonPolling();
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : undefined;
      await fetch("/api/public/logout", { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, credentials: "include" });
    } catch { }
    try { localStorage.removeItem("resonance_original_code"); } catch { }
    setAccessToken(null); setOriginalCode(null); setRemainingUses(null);
    setUseCount(null); setMaxUses(null); setUserLabel(null); setUserCode(null);
    isAdminRef.current = false; setIsAdmin(false); setAdminIntegratedProviders([]);
    setViewOnly(false); setRunState("idle"); setSessionId(null); setStatus(null); setError(null);
    setReturningPhases(null); setPriorSessions([]); setShowPromptRecall(false);
    window.location.href = "/login";
  }, []);

  // ── topBarStatus ─────────────────────────────────────────────────────────
  const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";
  const isCompleted = runState === "completed" || runState === "completed_with_errors";
  const isRetrying = runState === "running" && enginePhaseTimeline.some(p => p.state === "retry");
  const topBarStatus: RunBadgeStatus = synthesizing ? "SYNTHESIZING"
    : isRetrying ? "RETRYING"
    : runState === "running" ? "RUNNING"
    : isHardlocked ? "HARDLOCK"
    : runState === "knowledge_gap" ? "KNOWLEDGE GAP"
    : isCompleted ? "COMPLETE"
    : (runState === "failed" || runState === "error") ? "FAILED"
    : runState === "reconnecting" ? "RECONNECTING"
    : runState === "recovery-failed" ? "FAILED"
    : "READY";

  // ── Tier status list from phaseTimeline ──────────────────────────────────
  const tierStatusItems = useMemo(() => {
    return enginePhaseTimeline.slice(0, 10).map((p, i) => {
      let state: "pending" | "active" | "complete" | "hardlock" | "retry" = "pending";
      if (p.state === "complete") state = "complete";
      else if (p.state === "processing") state = "active";
      else if (p.state === "hardlock") state = "hardlock";
      else if (p.state === "retry") state = "retry";
      const progress = p.state === "complete" ? 1 : p.state === "processing" ? 0.5 : 0;
      return { label: p.label || `TIER ${p.phaseNumber}`, progress, state, index: i };
    });
  }, [enginePhaseTimeline]);

  // ── Active tier index for TierRail ───────────────────────────────────────
  const activeTierRailIndex = useMemo(() => {
    if (!isRunActive) return -1;
    const idx = enginePhaseTimeline.findIndex(p => p.state === "processing");
    if (idx >= 0) return Math.min(idx, 5);
    if (isCompleted) return 5;
    return -1;
  }, [enginePhaseTimeline, isRunActive, isCompleted]);

  // ── Render ───────────────────────────────────────────────────────────────
  const renderIdlePanel = () => (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="text-center space-y-1 pb-1">
        <h2 className="font-orbitron text-base font-bold tracking-wider" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-idle-heading">
          Run a Structured Analysis
        </h2>
        <p className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>
          Structured output · Phase tracking · Partial recovery if interrupted
        </p>
      </div>
      <ProviderPanel
        selectedProvider={provider}
        onSelectProvider={setProvider}
        byokKeys={byokKeys}
        onSaveKey={handleSaveKey}
        onClearKey={handleClearKey}
        multiSelectMode={multiSelectMode}
        selectedProviders={selectedProviders}
        onToggleProvider={handleToggleProvider}
        onSetMultiSelectMode={setMultiSelectMode}
        adminIntegratedProviders={adminIntegratedProviders}
      />
      {priorSessions.length > 0 && priorSessions.some(s => s.prompt) && (
        <div>
          <button
            data-testid="toggle-prompt-recall"
            onClick={() => setShowPromptRecall(p => !p)}
            className="flex items-center gap-2 w-full px-3 py-2.5 rounded-sm text-left transition-colors"
            style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,255,255,0.45)" }} />
            <span className="text-[12px] font-mono flex-1" style={{ color: "rgba(255,255,255,0.50)" }}>Recall a previous prompt</span>
            <ChevronDown className="w-3 h-3 transition-transform" style={{ color: "rgba(255,255,255,0.45)", transform: showPromptRecall ? "rotate(180deg)" : "none" }} />
          </button>
          {showPromptRecall && (
            <div className="relative z-20 left-0 right-0 mt-1 rounded-sm overflow-hidden"
              style={{ background: "rgba(10,12,20,0.97)", border: `1px solid ${GOLD}0.15)`, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
              <div className="max-h-[240px] overflow-y-auto">
                {priorSessions.filter(s => s.prompt).map(s => (
                  <button key={s.id} data-testid={`recall-prompt-${s.id}`}
                    onClick={() => { setInput(s.prompt); setImageData(null); setPdfExtractedText(null); setShowPromptRecall(false); }}
                    className="flex items-start gap-3 w-full px-3 py-2.5 text-left hover:bg-white/[0.04] border-b"
                    style={{ borderColor: "rgba(255,255,255,0.04)" }}>
                    <div className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5" style={{ background: `${GOLD}0.55)` }} />
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] font-mono text-white/70 line-clamp-2">{s.prompt}</div>
                      <div className="font-mono text-[10px] text-white/45 mt-0.5">{new Date(s.date).toLocaleDateString()} · #{s.id}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <button
        data-testid="button-example-prompt"
        onClick={() => setInput("Should I take this job offer?")}
        className="w-full text-left px-3 py-2 rounded-sm transition-colors"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span className="text-[10px] font-mono uppercase tracking-widest block mb-0.5" style={{ color: "rgba(229,233,240,0.30)" }}>Try an example</span>
        <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>"Should I take this job offer?"</span>
      </button>
      <CommandInput
        input={input} setInput={setInput}
        onRun={multiSelectMode && selectedProviders.length >= 2 ? handleRunComparison : handleRun}
        runState={runState === "idle" && preScanLoading ? "running" : runState}
        selectedProvider={provider} contentType={contentType} setContentType={setContentType}
        imageData={imageData} setImageData={setImageData} pdfExtractedText={pdfExtractedText} setPdfExtractedText={setPdfExtractedText} viewOnly={viewOnly} isAdmin={isAdmin}
        analysisType={analysisType} setAnalysisType={setAnalysisType}
        notifyEmail={notifyEmail} setNotifyEmail={setNotifyEmail}
        disableMemory={disableMemory} setDisableMemory={setDisableMemory}
        complexityWarning={complexityWarning} onDismissWarning={() => setComplexityWarning(null)}
        creditBalance={creditBalance}
      />
    </div>
  );

  const renderProcessingView = () => (
    <div className="flex flex-col h-full min-h-0">
      {/* Tier Rail */}
      <CodexTierRail activeTierIndex={activeTierRailIndex} />

      {/* Processing header bar */}
      <div className="flex items-center justify-between px-4 py-2 shrink-0"
        style={{ background: "rgba(4,6,9,0.80)", borderBottom: `1px solid ${GOLD}0.08)` }}
        data-testid="processing-header"
      >
        <div className="flex items-center gap-2">
          {synthesizing ? (
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgba(168,85,247,0.90)" }} />
          ) : isFinished ? (
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgba(54,215,183,0.80)" }} />
          ) : (
            <span className="w-1.5 h-1.5 rounded-full animate-pulse shrink-0" style={{ background: `${GOLD}0.80)` }} />
          )}
          <span className="font-orbitron text-[10px] font-bold tracking-[0.22em] uppercase"
            style={{ color: isFinished ? "rgba(54,215,183,0.80)" : synthesizing ? "rgba(168,85,247,0.80)" : `${GOLD}0.80)` }}
          >
            {isFinished ? "ANALYSIS COMPLETE" : synthesizing ? "SYNTHESIZING OUTPUT" : "LIVE EXECUTION"}
          </span>
          <span className="font-mono text-[9px] hidden sm:inline" style={{ color: "rgba(255,255,255,0.25)" }}>
            — {isFinished ? "Processing finished." : synthesizing ? "All tiers pulling in harmonic convergence." : "The Codex is thinking."}
          </span>
        </div>
        {sessionId && (
          <span className="font-mono text-[9px] tabular-nums" style={{ color: `${GOLD}0.35)` }}>
            #{toHexSessionId(sessionId)}
          </span>
        )}
      </div>

      {/* Main split: Cone LEFT | Status RIGHT */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* ── LEFT: Cone dominant + below-cone modules ── */}
        <div className="flex-1 flex flex-col min-w-0 overflow-y-auto"
          style={{ background: "radial-gradient(ellipse at 50% 30%, rgba(207,164,92,0.03) 0%, transparent 65%)" }}
          data-testid="panel-cone-area"
        >
          {/* Cone centered */}
          <div className="flex flex-col items-center justify-center flex-1 p-4">
            <CodexGyroCone
              phaseTimeline={enginePhaseTimeline}
              runState={runState}
              completedCount={completedCount}
              size={execEngineSize}
              onCenterClick={() => setPhaseDetailOpen(true)}
              synthesizing={synthesizing}
              elapsedSeconds={elapsedSeconds}
              etaSecs={etaSecs}
              onTiersChange={setEngineTiers}
              onRegisterFocusTier={fn => { focusTierFnRef.current = fn; }}
            />

            {/* Stop button — below cone */}
            {runState === "running" && !isFinished && (
              <div className="flex justify-center mt-4">
                {showStopConfirm ? (
                  <div className="flex items-center gap-3 px-4 py-2 rounded-sm"
                    style={{ background: "rgba(220,38,38,0.08)", border: "1px solid rgba(220,38,38,0.25)" }}>
                    <span className="font-mono text-[10px] text-white/55">Stop analysis?</span>
                    <button
                      onClick={handleStop}
                      disabled={stopping}
                      data-testid="button-confirm-stop"
                      className="px-3 py-1 rounded-sm font-mono text-[10px] uppercase tracking-widest"
                      style={{ background: "rgba(220,38,38,0.18)", color: "rgba(220,38,38,0.90)", border: "1px solid rgba(220,38,38,0.35)" }}
                    >
                      {stopping ? "Stopping…" : "Confirm"}
                    </button>
                    <button onClick={() => setShowStopConfirm(false)} className="font-mono text-[10px] text-white/40 hover:text-white/60">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setShowStopConfirm(true)}
                    disabled={stopping}
                    data-testid="button-stop-run"
                    className="flex items-center gap-1.5 px-3 py-1 rounded-sm font-mono text-[11px] uppercase tracking-widest transition-colors"
                    style={{ color: "rgba(220,38,38,0.60)", border: "1px solid rgba(220,38,38,0.20)" }}
                  >
                    <Square className="w-2.5 h-2.5" />
                    {stopping ? "Stopping…" : "Stop"}
                  </button>
                )}
              </div>
            )}

            {/* Poll warning */}
            {pollWarning && (
              <div data-testid="poll-warning-banner" className="mt-3 max-w-md rounded-sm border border-yellow-500/30 bg-yellow-500/10 px-4 py-2 text-sm text-yellow-200 font-mono text-[11px]">
                {pollWarning}
              </div>
            )}

            {/* Completed: action button */}
            {isFinished && !(runState === "recovery-failed" && !sessionConfirmedGone) && (
              <div className="mt-5 flex flex-col items-center gap-3 w-full max-w-xs">
                <CodexButton
                  onClick={isAdmin ? handleReset : handleNewRun}
                  variant="primary"
                  size="md"
                  disabled={newRunLoading}
                  data-testid="button-run-again"
                  className="w-full justify-center"
                >
                  {newRunLoading ? "Preparing…" : "RUN ANOTHER ANALYSIS"}
                </CodexButton>
                {!isAdmin && !reviewSubmitted && !feedbackDismissed && (
                  <div className="flex items-center gap-2">
                    <CodexButton variant="ghost" size="sm" onClick={() => setShowFeedbackForm(true)} data-testid="button-leave-feedback">
                      <MessageSquare className="w-3 h-3" />
                      Feedback
                    </CodexButton>
                    <button onClick={() => setFeedbackDismissed(true)} className="font-mono text-[9px] text-white/28 hover:text-white/45 transition-colors" data-testid="button-dismiss-feedback">
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Below-cone modules: Session Status + CURRENT FOCUS + LIVE SYSTEM FEED ── */}
          <div className="px-5 pb-5 space-y-4" style={{ borderTop: `1px solid ${GOLD}0.06)` }}>
            {/* Session Status */}
            <div className="pt-4 hidden md:block">
              <CodexSessionStatus
                progressPct={Math.round(smoothProgress * 100)}
                tiersComplete={completedCount}
                tiersTotal={mainRoutePhaseCount}
                elapsedSeconds={elapsedSeconds}
                etaSeconds={typeof etaSecs === "number" ? etaSecs : null}
                synthesizing={synthesizing}
                runState={runState}
              />
            </div>

            {/* CURRENT FOCUS */}
            {(() => {
              const activePh = enginePhaseTimeline.find(p => p.state === "processing") ?? enginePhaseTimeline.filter(p => p.state === "complete").at(-1);
              return activePh ? (
                <div className="pt-4" data-testid="panel-current-focus">
                  <div className="font-mono text-[9px] uppercase tracking-[0.20em] mb-2" style={{ color: `${GOLD}0.38)` }}>CURRENT FOCUS</div>
                  <div className="rounded-sm px-3 py-2.5" style={{ background: `${GOLD}0.05)`, border: `1px solid ${GOLD}0.13)` }}>
                    <div className="font-mono text-[10px] font-bold tracking-[0.10em] mb-0.5" style={{ color: `${GOLD}0.88)` }}>
                      Phase {activePh.phaseNumber}
                    </div>
                    <div className="font-mono text-[9px]" style={{ color: "rgba(229,233,240,0.55)" }}>
                      {activePh.label || "Processing…"}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      {activePh.state === "processing" ? (
                        <span className="w-1.5 h-1.5 rounded-full animate-pulse shrink-0" style={{ background: `${GOLD}0.80)` }} />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgba(54,215,183,0.70)" }} />
                      )}
                      <span className="font-mono text-[8px] uppercase tracking-widest" style={{ color: activePh.state === "processing" ? `${GOLD}0.55)` : "rgba(54,215,183,0.55)" }}>
                        {activePh.state === "processing" ? "ACTIVE" : "COMPLETE"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null;
            })()}

            {/* LIVE SYSTEM FEED */}
            {tickerMessages.length > 0 && (
              <div className="pt-2" data-testid="panel-live-feed">
                <div className="font-mono text-[9px] uppercase tracking-[0.20em] mb-2" style={{ color: `${GOLD}0.38)` }}>LIVE SYSTEM FEED</div>
                <div className="space-y-1.5 max-h-32 overflow-y-auto scrollbar-hide">
                  {tickerMessages.map((msg, i) => {
                    const secsAgo = Math.max(0, elapsedSeconds - i * 4);
                    const mm = String(Math.floor(secsAgo / 60)).padStart(2, "0");
                    const ss = String(secsAgo % 60).padStart(2, "0");
                    return (
                      <div key={i} className="flex items-start gap-1.5">
                        <span className="font-mono text-[8px] shrink-0 tabular-nums" style={{ color: `${GOLD}0.32)`, minWidth: 38 }}>[{mm}:{ss}]</span>
                        <span className="font-mono text-[9px]" style={{ color: i === 0 ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.28)" }}>{msg}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── RIGHT: Tier status panel ── */}
        <div className="hidden md:flex flex-col shrink-0 overflow-y-auto p-4 space-y-4"
          style={{ width: 248, borderLeft: `1px solid ${GOLD}0.10)`, background: "rgba(4,6,9,0.50)" }}
          data-testid="panel-tier-status"
        >
          <CodexTierStatusList tiers={tierStatusItems} />

          {/* Protocol manifest (compact) */}
          {enginePhaseTimeline.length > 0 && (
            <div style={{ borderTop: `1px solid ${GOLD}0.08)` }} className="pt-4">
              <ProtocolManifest
                phaseTimeline={enginePhaseTimeline}
                runState={runState}
                synthesizing={synthesizing}
                elapsedSeconds={elapsedSeconds}
                compact={true}
              />
            </div>
          )}
        </div>
      </div>

      {/* Mobile: manifest below cone */}
      {enginePhaseTimeline.length > 0 && (
        <div className="md:hidden p-4" style={{ borderTop: `1px solid ${GOLD}0.08)` }}>
          <ProtocolManifest
            phaseTimeline={enginePhaseTimeline}
            runState={runState}
            synthesizing={synthesizing}
            elapsedSeconds={elapsedSeconds}
            compact={true}
          />
        </div>
      )}
    </div>
  );

  const renderResultsArea = () => (
    <div className="p-4 space-y-4">
      {/* Completed-with-warning banner */}
      {completedWithWarning && isFinished && (
        <div className="rounded-sm p-3 flex items-start gap-3 border-amber-500/15" data-testid="panel-completed-with-warning"
          style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.20)" }}>
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-300/80">Analysis completed, but some verification steps encountered issues. Results may be less comprehensive than usual.</div>
        </div>
      )}

      {/* Hardlock panel */}
      {runState === "hardlocked" && (
        <HardlockPanel
          hardlockReason={status?.hardlockReason ?? null}
          isAdmin={isAdmin}
          phaseNumber={enginePhaseTimeline.find(p => p.state === "hardlock")?.phaseNumber as number | undefined}
        />
      )}

      {/* Result tabs */}
      {isRunActive && (() => {
        const tabs: { key: ResultTab; label: string }[] = [
          { key: "results", label: "Results" },
          ...(isFinished && isAdmin ? [{ key: "certification" as ResultTab, label: "Certification" }] : []),
          { key: "actions", label: "Actions" },
        ];
        return (
          <div className="flex items-stretch overflow-x-auto scrollbar-hide rounded-sm"
            style={{ background: "rgba(0,0,0,0.35)", border: `1px solid ${GOLD}0.12)` }}
            data-testid="result-tabs" id="output-area"
          >
            {tabs.map((tab, idx) => {
              const isActiveTab = resultTab === tab.key;
              const isDisabled = runState === "running" && tab.key !== "results";
              return (
                <button
                  key={tab.key}
                  data-testid={`tab-${tab.key}`}
                  onClick={() => !isDisabled && setResultTab(tab.key)}
                  disabled={isDisabled}
                  className={`flex-1 min-w-0 px-4 py-2.5 text-[11px] font-mono font-bold tracking-wider uppercase ${isDisabled ? "cursor-not-allowed opacity-25" : "cursor-pointer"}`}
                  style={{
                    background: isActiveTab ? `${GOLD}0.08)` : "transparent",
                    color: isActiveTab ? `${GOLD}0.90)` : "rgba(255,255,255,0.38)",
                    borderBottom: isActiveTab ? `2px solid ${GOLD}0.65)` : "2px solid transparent",
                    borderRight: idx < tabs.length - 1 ? "1px solid rgba(255,255,255,0.05)" : "none",
                    transition: "background 0.25s, color 0.25s",
                  }}
                >
                  {isFinished && tab.key !== "actions" && <span className="mr-1.5" style={{ fontSize: 10 }}>✓</span>}
                  {tab.label}
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* Secondary sub-tabs: First Pass | Deep Analysis (inside Results, only when comparison data exists) */}
      {isRunActive && resultTab === "results" && isFinished && !!status?.standardOutput && !!status?.protocolOutput && (
        <div className="flex items-stretch overflow-x-auto scrollbar-hide rounded-sm mb-2"
          style={{ background: "rgba(0,0,0,0.20)", border: `1px solid rgba(255,255,255,0.05)` }}
          data-testid="results-sub-tabs"
        >
          {(["first_pass", "deep_analysis"] as const).map((key, idx) => {
            const label = key === "first_pass" ? "First Pass" : "Deep Analysis";
            const isActive = resultsSubTab === key;
            return (
              <button
                key={key}
                data-testid={`sub-tab-${key}`}
                onClick={() => setResultsSubTab(key)}
                className="flex-1 min-w-0 px-4 py-2 text-[10px] font-mono font-bold tracking-wider uppercase cursor-pointer"
                style={{
                  background: isActive ? "rgba(255,255,255,0.04)" : "transparent",
                  color: isActive ? "rgba(229,233,240,0.75)" : "rgba(255,255,255,0.28)",
                  borderBottom: isActive ? "2px solid rgba(255,255,255,0.25)" : "2px solid transparent",
                  borderRight: idx === 0 ? "1px solid rgba(255,255,255,0.05)" : "none",
                  transition: "background 0.2s, color 0.2s",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {/* Output */}
      <div className="relative" data-testid="output-area-content">
        {analysisPanelLocked && isFinished && (
          <AnalysisInProgressPanel
            runState={runState}
            status={status}
            elapsedSeconds={elapsedSeconds}
            etaSecs={etaSecs}
            isAdmin={isAdmin}
            sessionId={sessionId}
            synthesizing={synthesizing}
            synthesisPassed={status?.synthesisPassed}
            notifyEmail={notifyEmail}
            onNotifyEmailChange={setNotifyEmail}
          />
        )}
        <ComparisonPanels
          status={status}
          runState={runState}
          elapsedSeconds={elapsedSeconds}
          sessionId={sessionId}
          isAdmin={isAdmin}
          activeTab={isFinished ? (resultTab === "results" && resultsSubTab === "deep_analysis" ? "analysis" : resultTab) : undefined}
          etaSecs={etaSecs}
          onInteractionSignal={handleInteractionSignal}
          interactionSignal={interactionSignal}
          showInteraction={executionMode === "analyze"}
          synthesizing={synthesizing}
          userInput={input}
        />
      </div>

      {/* Certification tab content */}
      {resultTab === "certification" && isFinished && status && (
        <AttestationSummary
          runId={status.proof?.runId}
          protocolVersion={status.proof?.protocolVersion}
          integrityScore={status.integrityScore}
          certificationTier={status.certificationTier}
          qualityGatePassed={status.qualityGatePassed}
          completedCount={status.effectiveCompletedCount ?? status.completedCount}
          routePhaseCount={status.effectiveTotalPhases ?? status.routePhaseCount}
          totalRetries={status.totalRetries}
          status={status.status}
          mode={isAdmin ? "Admin" : "Standard"}
          reportState={(status as any).reportState}
          reportSummary={(status as any).reportSummary}
        />
      )}
      {resultTab === "certification" && isFinished && status?.executionTrace && status.executionTrace.length > 0 && (
        <ExecutionTracePanel signals={status.executionTrace} isAdmin={isAdmin} />
      )}
    </div>
  );

  // While auth state is being determined, show a minimal loading screen
  if (authLoading && !accessToken) {
    return (
      <CodexShell hideSidebar>
        <div className="flex items-center justify-center h-full p-8" data-testid="loading-auth">
          <div className="flex items-center gap-3" style={{ color: "rgba(229,233,240,0.40)" }}>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span className="font-mono text-xs tracking-[0.18em] uppercase">Authenticating…</span>
          </div>
        </div>
      </CodexShell>
    );
  }

  // If not authenticated, show full invite/access terminal
  if (!accessToken) {
    return <AccessTerminal onUnlocked={token => setAccessToken(token)} />;
  }

  return (
    <CodexShell sessionId={sessionId} topBarStatus={topBarStatus} onLogout={handleLogout} isAdmin={isAdmin}
      sidebarRunState={runState !== "idle" ? runState : undefined}
      sidebarProgressPct={runState !== "idle" ? Math.round(smoothProgress * 100) : undefined}
    >
      <div className="flex flex-col min-h-full">
        {/* Returning checker */}
        {returningChecking && (
          <div className="flex items-center gap-3 py-16 justify-center" style={{ color: "rgba(255,255,255,0.45)" }}>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span className="text-sm font-mono">Checking for previous results…</span>
          </div>
        )}

        {/* Returning user banner */}
        {!returningChecking && returningPhases !== null && (
          <div className="p-4">
            <div className="flex items-center gap-3 px-4 py-3 rounded-sm mb-4"
              data-testid="banner-returning-user"
              style={{ border: `1px solid ${GOLD}0.20)`, background: `${GOLD}0.04)` }}>
              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: `${GOLD}0.88)` }} />
              <span className="text-xs font-mono text-white/70 flex-1">You're viewing your previous analysis. Your results are permanent.</span>
              <CodexButton onClick={handleNewRun} variant="ghost" size="sm" disabled={newRunLoading} data-testid="button-new-run-returning">
                {newRunLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1.5" />}
                {newRunLoading ? "Preparing…" : "New Run"}
              </CodexButton>
            </div>
          </div>
        )}

        {/* Bypass result */}
        {bypassResult && (
          <div className="p-4">
            <CodexPanel className="p-5 space-y-3" glow data-testid="panel-bypass-result">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-3.5 h-3.5" style={{ color: `${GOLD}0.70)` }} />
                <span data-testid="text-bypass-label" className="text-[10px] font-mono uppercase tracking-wider" style={{ color: `${GOLD}0.55)` }}>{bypassResult.label}</span>
              </div>
              <div data-testid="text-bypass-result" className="text-2xl font-mono font-bold" style={{ color: "rgba(255,255,255,0.92)" }}>{bypassResult.result}</div>
              <CodexButton onClick={() => { setBypassResult(null); setInput(""); }} variant="ghost" size="sm" data-testid="button-bypass-new-run">
                <RefreshCw className="w-3 h-3 mr-1.5" />
                New Run
              </CodexButton>
            </CodexPanel>
          </div>
        )}

        {/* Error states */}
        {runState === "error" && (
          <div className="p-4">
            <div className="rounded-sm p-4 flex items-start gap-3" data-testid="panel-connection-error"
              style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.20)" }}>
              <AlertCircle className="w-5 h-5 text-yellow-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="text-sm font-bold text-yellow-400/80 mb-1">Connection Error</div>
                <div className="text-xs text-white/50 font-mono">{error}</div>
              </div>
              <CodexButton onClick={handleReset} variant="ghost" size="sm" data-testid="button-reset-error">Reset</CodexButton>
            </div>
          </div>
        )}
        {runState === "failed" && (
          <div className="p-4">
            <div className="rounded-sm p-4 flex items-start gap-3" data-testid="panel-analysis-failed"
              style={{ background: "rgba(220,38,38,0.06)", border: "1px solid rgba(220,38,38,0.22)" }}>
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="text-sm font-bold text-red-400/80 mb-1">Execution Interrupted</div>
                <div className="text-xs text-white/50 font-mono">{error}</div>
              </div>
              <div className="flex flex-col gap-2 shrink-0">
                <CodexButton onClick={handleResumeAnalysis} disabled={resumingAnalysis} variant="ghost" size="sm" data-testid="button-try-again">
                  {resumingAnalysis ? "Resuming…" : "Resume Analysis"}
                </CodexButton>
                {sessionConfirmedGone && (
                  <CodexButton onClick={handleReset} variant="ghost" size="sm" data-testid="button-start-new-from-failed">
                    Start New Analysis
                  </CodexButton>
                )}
              </div>
            </div>
          </div>
        )}
        {runState === "recovery-failed" && (
          <div className="p-4">
            <div className="rounded-sm p-4 flex items-start gap-3" data-testid="panel-recovery-failed"
              style={{ background: "rgba(220,38,38,0.06)", border: "1px solid rgba(220,38,38,0.22)" }}>
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="text-sm font-bold text-red-400/80 mb-1">Connection Lost</div>
                <div className="text-xs text-white/50 font-mono">{error}</div>
                {sessionConfirmedGone && (
                  <div className="text-xs text-white/40 font-mono mt-1" data-testid="text-session-gone">
                    Session not found — you can start a fresh analysis.
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2 shrink-0">
                {!sessionConfirmedGone && (
                  <CodexButton onClick={handleResumeAnalysis} disabled={resumingAnalysis} variant="ghost" size="sm" data-testid="button-resume-analysis">
                    {resumingAnalysis ? "Checking…" : "Resume Analysis"}
                  </CodexButton>
                )}
                {sessionConfirmedGone && (
                  <CodexButton onClick={handleReset} variant="ghost" size="sm" data-testid="button-start-new-analysis">
                    Start New Analysis
                  </CodexButton>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Pre-scan dialog */}
        {showPreScan && preScanQuestions.length > 0 && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.80)" }}>
            <CodexPanel className="p-6 max-w-lg w-full space-y-4" glow>
              <div className="font-orbitron text-sm font-bold tracking-wider" style={{ color: `${GOLD}0.90)` }}>CLARIFICATION REQUEST</div>
              <p className="font-mono text-xs text-white/55">Answer these questions to improve analysis precision, or skip to proceed immediately.</p>
              {preScanQuestions.map((q, i) => (
                <div key={i} className="space-y-1">
                  <label className="font-mono text-[10px] text-white/55">{q}</label>
                  <input
                    value={preScanAnswers[q] || ""}
                    onChange={e => setPreScanAnswers(prev => ({ ...prev, [q]: e.target.value }))}
                    data-testid={`pre-scan-answer-${i}`}
                    className="w-full font-mono text-sm"
                    style={{ background: "rgba(4,6,9,0.80)", border: `1px solid ${GOLD}0.22)`, borderRadius: "2px", color: "rgba(229,233,240,0.88)", padding: "8px 12px", outline: "none" }}
                  />
                </div>
              ))}
              <div className="flex gap-3 pt-2">
                <CodexButton onClick={handlePreScanSubmit} variant="primary" size="sm" data-testid="button-pre-scan-submit">
                  Execute Analysis
                </CodexButton>
                <CodexButton onClick={handlePreScanSkip} variant="ghost" size="sm" data-testid="button-pre-scan-skip">
                  Skip
                </CodexButton>
              </div>
            </CodexPanel>
          </div>
        )}

        {/* Main content */}
        {!returningChecking && !bypassResult && !showPreScan && (
          <>
            {/* Idle / input view */}
            {(runState === "idle" || runState === "error") && returningPhases === null && !viewOnly && (
              <div className="p-4 pb-8">
                {renderIdlePanel()}
              </div>
            )}

            {/* View-only panel (no new run available) */}
            {viewOnly && !isAdmin && runState === "idle" && (
              <div className="p-4">
                <CodexPanel className="p-4 space-y-3" data-testid="view-only-new-run">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5" style={{ color: `${GOLD}0.85)` }} />
                    <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.50)" }}>
                      Your previous run is complete. {originalCode && useCount !== null && maxUses !== null ? `Session ${useCount}/${maxUses}.` : ""}
                    </span>
                  </div>
                  <CodexButton onClick={handleNewRun} variant="ghost" disabled={newRunLoading} data-testid="button-new-run-viewonly" className="w-full justify-center">
                    {newRunLoading ? "Preparing new run…" : "Start New Run"}
                  </CodexButton>
                </CodexPanel>
              </div>
            )}

            {/* Processing view (cone + tier status) */}
            {isRunActive && (runState === "running" || runState === "failed" || runState === "reconnecting" || runState === "recovery-failed" || isFinished) && (
              <div className="flex-1 flex flex-col min-h-0 relative" data-testid="panel-circular-engine" id="resonance-wheel">
                {renderProcessingView()}
                {runState === "reconnecting" && (
                  <div
                    className="absolute inset-0 z-20 flex flex-col items-center justify-center"
                    style={{ background: "rgba(8,11,16,0.92)", backdropFilter: "blur(4px)" }}
                    data-testid="panel-reconnecting"
                  >
                    <div className="flex flex-col items-center gap-5 max-w-sm w-full px-6">
                      <div className="flex items-center gap-3">
                        <Loader2 className="w-5 h-5 animate-spin" style={{ color: "rgba(0,229,255,0.80)" }} />
                        <span
                          className="font-orbitron text-[13px] uppercase tracking-[0.18em] font-semibold"
                          style={{ color: "rgba(0,229,255,0.95)" }}
                          data-testid="text-reconnecting-title"
                        >
                          Reconnecting
                        </span>
                      </div>
                      <div
                        className="text-[12px] font-mono text-center"
                        style={{ color: "rgba(0,229,255,0.70)" }}
                        data-testid="text-reconnecting-attempt"
                      >
                        Attempt {reconnectAttempt} of {MAX_RECONNECT_ATTEMPTS}
                      </div>
                      <div className="w-full h-1 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                        <div
                          className="h-full rounded-full transition-all duration-500 ease-out"
                          style={{
                            width: `${(reconnectAttempt / MAX_RECONNECT_ATTEMPTS) * 100}%`,
                            background: "linear-gradient(90deg, rgba(0,229,255,0.50), rgba(0,229,255,0.90))",
                          }}
                        />
                      </div>
                      <div className="text-[11px] font-mono text-center" style={{ color: "rgba(229,233,240,0.45)" }}>
                        Your analysis is preserved on the server and will resume automatically once the connection is restored.
                      </div>
                      <div className="text-[11px] font-mono text-center" style={{ color: "rgba(0,229,255,0.50)" }}>
                        Elapsed: {elapsedSeconds > 0 ? `${Math.floor(elapsedSeconds / 60)}m ${elapsedSeconds % 60}s` : "--"}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Results area */}
            {isRunActive && (
              <div data-testid="panel-results-area">
                {renderResultsArea()}
              </div>
            )}
          </>
        )}
      </div>
    </CodexShell>
  );
}
