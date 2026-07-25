import { useState, useEffect, useRef, useMemo, useCallback, type CSSProperties } from "react";
import { useToast } from "@/hooks/use-toast";
import CircularProtocolEngine from "@/components/CircularProtocolEngine";
import { QueuePositionNotice } from "@/components/QueuePositionNotice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  SidebarInset, SidebarProvider, SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Loader2, CheckCircle2, AlertCircle, RefreshCw,
  FileText, ChevronDown, CheckCheck, Square, MessageSquare, Key, Trash2, Flag,
  Terminal, Zap, ShieldCheck,
} from "lucide-react";
import type { SelectedAnalysisType } from "@/lib/analysis-types";

import {
  type RunState, type Section, type ResultTab, type ProviderName, type OutputMode,
  type PublicStatus, type PhaseTimelineEntry, type ComparisonGroupStatus, type CrossModelSummary,
  type ExecutionMode, type StructureInteractionSignal, type ProviderDefaultModels,
  TOTAL_PHASES, PROVIDER_LIST,
} from "@/components/home/types";
import { getDeviceInfo } from "@/components/home/types";
import { AnimatedBackground, useEta, computePollingDeadlineMs } from "@/components/home/shared-ui";
import { EngineTelemetryStrip } from "@/components/home/telemetry";
import { AnalysisInProgressPanel } from "@/components/home/analysis-in-progress-panel";
import { HardlockPanel } from "@/components/home/hardlock-panel";
import { MultiModelComparisonView } from "@/components/home/multi-model-comparison";
import { ComparisonPanels } from "@/components/home/comparison-panels";
import { PhaseExecutionTimeline, ExecutionProofPanel, ExecutionTracePanel } from "@/components/home/execution-panels";
import { RawPhaseOutputs, SystemModeArtifacts } from "@/components/home/system-mode";
import { ProviderPanel } from "@/components/home/provider-panel";
import { CommandInput } from "@/components/home/command-input";
import { LiveInputPanel } from "@/components/home/live-input-panel";
import { SubmittedFlagsBanner } from "@/components/home/submitted-flags-banner";
import { useLiveInputAnalyzer, reportLiveInputTelemetry } from "@/hooks/use-live-input-analyzer";
import { RuntimeOverviewSection } from "@/components/home/runtime-overview";
import { PublicSidebar, NAV_ITEMS } from "@/components/home/public-sidebar";
import { ReviewGate } from "@/components/home/review-gate";
import { InviteGate } from "@/components/home/invite-gate";
import { NdaGate } from "@/components/home/nda-gate";
import { ApiAccessRequestDialog } from "@/components/home/modals";
import { POLLING_INTERVAL_ACTIVE_MS, POLLING_INTERVAL_IDLE_MS, ALL_PHASE_IDS, PHASE_NAME_MAP } from "@shared/constants";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { AttestationSummary } from "@/components/shared/attestation-summary";
import { usePublicResponse } from "@/lib/use-public-response";
import { LegalFooterLinks } from "@/components/legal-footer";
import { WheelLegend } from "@/components/home/wheel-legend";
import { PhaseDetailPanel } from "@/components/resonance/PhaseDetailPanel";
import { useAuth } from "@/lib/auth";
import { PublicMobileBottomNav } from "@/components/home/public-mobile-nav";
import { SystemStatusBar } from "@/components/home/status-bar";
import { KeyboardShortcutsSheet } from "@/components/home/keyboard-shortcuts-sheet";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";

function ByokComparisonPanel({
  byokComparisonProvider,
  byokComparisonKeys,
  onSelectProvider,
  onSaveKey,
  onClearKey,
}: {
  byokComparisonProvider: "anthropic" | "gemini" | null;
  byokComparisonKeys: { anthropic?: string; gemini?: string };
  onSelectProvider: (p: "anthropic" | "gemini" | null) => void;
  onSaveKey: (p: "anthropic" | "gemini", key: string) => void;
  onClearKey: (p: "anthropic" | "gemini") => void;
}) {
  const [editTarget, setEditTarget] = useState<"anthropic" | "gemini" | null>(null);
  const [keyInput, setKeyInput] = useState("");

  const providers: { id: "anthropic" | "gemini"; label: string; placeholder: string }[] = [
    { id: "anthropic", label: "Claude", placeholder: "sk-ant-..." },
    { id: "gemini", label: "Gemini", placeholder: "AIzaSy..." },
  ];

  const handleSelect = (p: "anthropic" | "gemini") => {
    if (!byokComparisonKeys[p]) {
      setEditTarget(p);
      setKeyInput("");
      return;
    }
    onSelectProvider(byokComparisonProvider === p ? null : p);
  };

  const handleSave = () => {
    if (!editTarget || !keyInput.trim()) return;
    onSaveKey(editTarget, keyInput.trim());
    onSelectProvider(editTarget);
    setEditTarget(null);
    setKeyInput("");
  };

  const handleClear = (p: "anthropic" | "gemini", e: React.MouseEvent) => {
    e.stopPropagation();
    onClearKey(p);
    if (editTarget === p) setEditTarget(null);
  };

  return (
    <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.08)" }} data-testid="panel-byok-comparison">
      <div className="px-3 sm:px-4 py-1.5 sm:py-2 border-b flex items-center gap-2" style={{ borderColor: "rgba(0,229,255,0.06)", background: "rgba(0,229,255,0.01)" }}>
        <Key className="w-3 h-3 shrink-0" style={{ color: "rgba(0,229,255,0.55)" }} />
        <span className="text-xs uppercase tracking-widest text-white/45 truncate">3-Way Compare</span>
        <span className="text-[10px] text-white/30 ml-1">Add a 2nd AI for raw comparison</span>
        <span className="ml-auto text-[10px] font-mono shrink-0" style={{ color: "rgba(0,229,255,0.40)" }}>uses 2 credits</span>
      </div>
      <div className="p-2.5 flex gap-2">
        {providers.map(p => {
          const hasKey = !!byokComparisonKeys[p.id];
          const isSelected = byokComparisonProvider === p.id;
          return (
            <button
              key={p.id}
              data-testid={`button-byok-compare-${p.id}`}
              onClick={() => handleSelect(p.id)}
              className={`flex-1 text-left rounded-lg border p-2.5 transition-all duration-200 ${
                isSelected
                  ? "border-cyan-400/30 shadow-[0_0_8px_rgba(0,229,255,0.08)]"
                  : "border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
              }`}
              style={isSelected ? { background: "rgba(0,229,255,0.04)" } : {}}
            >
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <span className="text-xs font-medium text-white/70">{p.label}</span>
                {hasKey && (
                  <button
                    data-testid={`button-clear-byok-key-${p.id}`}
                    onClick={(e) => handleClear(p.id, e)}
                    className="text-white/40 hover:text-red-400/70 transition-colors"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
              {hasKey ? (
                <div className="flex items-center gap-1 text-[10px]" style={{ color: isSelected ? "rgba(0,229,255,0.70)" : "rgba(0,229,255,0.45)" }}>
                  <Key className="w-2 h-2" />
                  {isSelected ? "Active" : "Key saved"}
                </div>
              ) : (
                <div className="text-[10px] text-white/35">Add key</div>
              )}
            </button>
          );
        })}
        {byokComparisonProvider && (
          <button
            data-testid="button-byok-compare-clear"
            onClick={() => onSelectProvider(null)}
            className="flex items-center text-[10px] text-white/35 hover:text-white/50 px-2 transition-colors"
          >
            Off
          </button>
        )}
      </div>
      {editTarget && (
        <div className="px-3 pb-3 border-t border-white/5 pt-3">
          <div className="text-xs mb-1.5 flex items-center gap-1.5" style={{ color: "rgba(229,233,240,0.60)" }}>
            <Key className="w-2.5 h-2.5" style={{ color: "rgba(0,229,255,0.55)" }} />
            {editTarget === "anthropic" ? "Anthropic API Key" : "Google Gemini API Key"}
          </div>
          <div className="text-[10px] text-white/40 mb-2">Used only for this comparison call. Never stored on our servers.</div>
          <div className="flex gap-2">
            <input
              data-testid={`input-byok-key-${editTarget}`}
              type="password"
              placeholder={providers.find(p => p.id === editTarget)?.placeholder ?? ""}
              value={keyInput}
              onChange={e => setKeyInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleSave(); }}
              className="flex-1 rounded-md px-2.5 py-1 text-xs font-mono text-white/70 placeholder:text-white/40 focus:outline-none"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(0,229,255,0.12)", fontSize: "16px" }}
            />
            <button
              data-testid={`button-save-byok-key-${editTarget}`}
              onClick={handleSave}
              disabled={!keyInput.trim()}
              className="shrink-0 text-xs font-mono px-3 py-1 rounded transition-all disabled:opacity-40"
              style={{ background: "rgba(0,229,255,0.12)", color: "rgba(0,229,255,0.85)", border: "1px solid rgba(0,229,255,0.15)" }}
            >
              Save
            </button>
            <button
              data-testid="button-cancel-byok-key"
              onClick={() => setEditTarget(null)}
              className="shrink-0 text-xs font-mono px-3 py-1 rounded border border-white/10 text-white/45 hover:text-white/60 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PublicHome() {
  const { toast: homeToast } = useToast();
  const [activeSection, setActiveSection] = useState<Section>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("mode") === "analyze") return "execution";
    } catch (err) {
      console.warn("[home] Failed to parse URL search params on init:", err);
    }
    return "runtime";
  });

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("verified") === "true") {
        homeToast({
          title: "Email Verified!",
          description: "Your email has been verified. You may have earned a bonus use — check your profile rewards.",
        });
        window.history.replaceState({}, "", window.location.pathname);
      }
      const rerunInput = params.get("rerunInput");
      if (rerunInput) {
        setInput(decodeURIComponent(rerunInput));
        setActiveSection("execution");
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch (err) {
      console.warn("[home] Failed to parse URL params on mount:", err);
    }
  }, [homeToast]);

  const [input, setInput]         = useState("");
  const [runState, setRunState]   = useState<RunState>("idle");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus]       = useState<PublicStatus | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [provider, setProvider]   = useState<ProviderName>("openai");
  const [contentType, setContentType] = useState<"auto" | "interpretive" | "factual">("auto");
  const [imageData, setImageData] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [documentFilename, setDocumentFilename] = useState<string | null>(null);
  const [documentCharCount, setDocumentCharCount] = useState<number | null>(null);
  const [activeRunSourceDocumentMeta, setActiveRunSourceDocumentMeta] = useState<{ filename: string; charCount: number | null } | null>(null);
  const [analysisType, setAnalysisType] = useState<SelectedAnalysisType | null>(null);
  const [byokKeys, setByokKeys]   = useState<Record<string, string>>({});
  const [byokComparisonProvider, setByokComparisonProvider] = useState<"anthropic" | "gemini" | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportStep, setReportStep] = useState<1 | 2>(1);
  const [reportCategory, setReportCategory] = useState("");
  const [reportDescription, setReportDescription] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [byokComparisonKeys, setByokComparisonKeys] = useState<{ anthropic?: string; gemini?: string }>({});
  const [lastRunContext, setLastRunContext] = useState<{ input: string; provider: ProviderName; userApiKey?: string; inputContentType?: string } | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedProviders, setSelectedProviders] = useState<ProviderName[]>(["openai"]);
  const [comparisonGroupId, setComparisonGroupId] = useState<string | null>(null);
  const [comparisonGroupStatus, setComparisonGroupStatus] = useState<ComparisonGroupStatus | null>(null);
  const [crossModelSummary, setCrossModelSummary] = useState<CrossModelSummary | null>(null);
  const [crossModelSummaryLoading, setCrossModelSummaryLoading] = useState(false);
  const comparisonPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [feedbackDismissed, setFeedbackDismissed] = useState(false);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [adminIntegratedProviders, setAdminIntegratedProviders] = useState<string[]>([]);
  const [providerDefaultModels, setProviderDefaultModels] = useState<ProviderDefaultModels>({});
  const isAdminRef = useRef(isAdmin);
  useEffect(() => { isAdminRef.current = isAdmin; }, [isAdmin]);
  const outputMode: OutputMode = isAdmin ? "system" : "user";
  const [viewOnly, setViewOnly] = useState<boolean>(false);
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [userCode, setUserCode] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [returningPhases, setReturningPhases] = useState<{ phaseId: string | null; output: string | null }[] | null>(null);
  const [returningChecking, setReturningChecking] = useState(false);
  const [priorSessions, setPriorSessions] = useState<{ id: number; topic: string; prompt: string; date: string }[]>([]);
  const [showPromptRecall, setShowPromptRecall] = useState(false);
  const [originalCode, setOriginalCode] = useState<string | null>(() => {
    try { return localStorage.getItem("resonance_original_code"); } catch { return null; }
  });
  const [remainingUses, setRemainingUses] = useState<number | null>(null);
  const [useCount, setUseCount] = useState<number | null>(null);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<string | null>(null);
  const [newRunLoading, setNewRunLoading] = useState(false);
  const skipResumeOnceRef = useRef(false);
  const [bypassResult, setBypassResult] = useState<{ result: string; label: string } | null>(null);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [disableMemory, setDisableMemory] = useState(false);
  // Task #2268: per-run opt-in for deeper reasoning escalation. Only surfaced
  // when the run will actually use the OpenAI provider (the only provider the
  // escalation gate affects), so users are never charged the extra credit for
  // a choice that cannot apply to their run. The server independently
  // re-derives and enforces this same OpenAI-only gate before charging, so
  // this reset is defense-in-depth, not the sole safeguard.
  const [reasoningEscalationOptIn, setReasoningEscalationOptIn] = useState(false);
  const reasoningEscalationAvailable = multiSelectMode ? selectedProviders.includes("openai") : provider === "openai";
  useEffect(() => {
    if (!reasoningEscalationAvailable && reasoningEscalationOptIn) {
      setReasoningEscalationOptIn(false);
    }
  }, [reasoningEscalationAvailable, reasoningEscalationOptIn]);
  const [executionMode, setExecutionMode] = useState<ExecutionMode | null>("analyze");
  const [autoSuggestedMode, setAutoSuggestedMode] = useState<ExecutionMode | null>(null);
  const executionModeManuallySetRef = useRef(false);
  const handleExecutionModeChange = useCallback((mode: ExecutionMode, manual: boolean) => {
    setExecutionMode(mode);
    if (manual) {
      executionModeManuallySetRef.current = true;
      setAutoSuggestedMode(null);
    }
  }, []);
  const [creditBalance, setCreditBalance] = useState<number | null>(null);
  const [complexityWarning, setComplexityWarning] = useState<string | null>(null);
  const [interactionSignal, setInteractionSignal] = useState<StructureInteractionSignal | null>(null);
  const [codeExhaustedMsg, setCodeExhaustedMsg] = useState<string | null>(null);
  const [apiAccessDialogOpen, setApiAccessDialogOpen] = useState(false);
  const [showInviteGateModal, setShowInviteGateModal] = useState(false);
  const [showNdaGate, setShowNdaGate] = useState(false);
  const [phaseDetailOpen, setPhaseDetailOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [completedWithWarning, setCompletedWithWarning] = useState(false);
  const pollingStartTimeRef = useRef<number | null>(null);
  const pollingDeadlineRef = useRef<number>(0);
  const pollingDeadlineHasEtaRef = useRef<boolean>(false);
  // Task #756: live input analyzer state
  const liveAnalyzerEnabled = !sessionId && !viewOnly;
  const liveInput = useLiveInputAnalyzer(input, { enabled: liveAnalyzerEnabled });
  const liveFlagsSeenRef = useRef<{ contradictions: number; assumptions: number; missingContext: number } | null>(null);
  useEffect(() => {
    if (!liveInput.hasFlags) return;
    const next = {
      contradictions: liveInput.analysis.contradictions.length,
      assumptions: liveInput.analysis.assumptions.length,
      missingContext: liveInput.analysis.missingContext.length,
    };
    const prev = liveFlagsSeenRef.current;
    if (!prev || prev.contradictions !== next.contradictions || prev.assumptions !== next.assumptions || prev.missingContext !== next.missingContext) {
      liveFlagsSeenRef.current = next;
      reportLiveInputTelemetry("flags_seen", next);
    }
  }, [liveInput.hasFlags, liveInput.analysis]);
  // Telemetry: user edited the prompt and the flags went away.
  // Keep `liveFlagsSeenRef` populated so a subsequent submit can still record
  // "submitted_without_flags" as resolution evidence; use a separate ref to
  // ensure we only emit `flags_edited_away` once per resolution event.
  const liveFlagsEditedAwayEmittedRef = useRef(false);
  useEffect(() => {
    if (liveInput.hasFlags) {
      liveFlagsEditedAwayEmittedRef.current = false;
      return;
    }
    if (
      liveFlagsSeenRef.current &&
      !liveInput.loading &&
      input.trim().length > 0 &&
      !liveFlagsEditedAwayEmittedRef.current
    ) {
      liveFlagsEditedAwayEmittedRef.current = true;
      reportLiveInputTelemetry("flags_edited_away", liveFlagsSeenRef.current);
    }
  }, [liveInput.hasFlags, liveInput.loading, input]);
  // Task #784: pre-select Express vs Analyze from the live difficulty estimate.
  // Soft-drives the default until the user manually toggles. Once they do,
  // auto-suggest is disabled for the rest of the session.
  useEffect(() => {
    if (!liveAnalyzerEnabled) return;
    if (executionModeManuallySetRef.current) return;
    if (liveInput.analysis.skipped) return;
    if (liveInput.loading) return;
    const estimate = liveInput.analysis.difficultyEstimate;
    const suggested: ExecutionMode = estimate === "trivial" || estimate === "express" ? "express" : "analyze";
    setExecutionMode(prev => (prev === suggested ? prev : suggested));
    setAutoSuggestedMode(suggested);
  }, [liveAnalyzerEnabled, liveInput.analysis.skipped, liveInput.analysis.difficultyEstimate, liveInput.loading]);

  // Clearing the input also clears the auto-suggest hint so we don't show stale messaging.
  useEffect(() => {
    if (input.trim().length === 0 && !executionModeManuallySetRef.current) {
      setAutoSuggestedMode(null);
    }
  }, [input]);

  const handleInsertClarification = useCallback((flagText: string) => {
    setInput(prev => {
      const stripped = flagText.replace(/^(Pattern:\s*)/i, "").trim();
      const sep = prev.endsWith("\n") || prev.length === 0 ? "" : "\n";
      return `${prev}${sep}\n[Clarification] ${stripped}: `;
    });
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLTextAreaElement>('[data-testid="input-subject"]');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }, []);

  const [preScanQuestions, setPreScanQuestions] = useState<Array<{ id: string; question: string; category: string }>>([]);
  const [preScanAnswers, setPreScanAnswers] = useState<Record<string, string>>({});
  const [preScanLoading, setPreScanLoading] = useState(false);
  const [showPreScan, setShowPreScan] = useState(false);
  // Task #681: clarification pause state
  const [clarificationQuestion, setClarificationQuestion] = useState<string | null>(null);
  const [clarificationDeadline, setClarificationDeadline] = useState<number | null>(null);
  const [clarificationAnswer, setClarificationAnswer] = useState("");
  const [clarificationSubmitting, setClarificationSubmitting] = useState(false);
  const [clarificationCountdown, setClarificationCountdown] = useState<number>(300);
  const [clarificationError, setClarificationError] = useState<string | null>(null);
  const clarCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const slug = sessionStorage.getItem("referralSlug");
    if (slug && !accessToken) {
      setShowInviteGateModal(true);
    }
  }, [accessToken]);

  const focusCommandInput = useCallback(() => {
    if (!accessToken) {
      setShowInviteGateModal(true);
      return;
    }
    setActiveSection("execution");
    requestAnimationFrame(() => {
      setTimeout(() => {
        const el = document.querySelector<HTMLTextAreaElement>('[data-testid="input-subject"]');
        if (el) {
          el.focus();
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 100);
    });
  }, [accessToken]);

  useKeyboardShortcuts({
    onFocusCommandInput: focusCommandInput,
  });
  const [termsAccepted, setTermsAccepted] = useState<boolean>(() => {
    try { return localStorage.getItem("resonance_terms_accepted") === "true"; } catch { return false; }
  });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tickerMessages, setTickerMessages] = useState<string[]>([]);
  const [showStopConfirm, setShowStopConfirm] = useState(false);
  const [analysisPanelLocked, setAnalysisPanelLocked] = useState(false);
  const analysisPanelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [stopping, setStopping] = useState(false);
  const [resultTab, setResultTab] = useState<ResultTab>("results");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runStartRef = useRef<number | null>(null);
  const prevCompletedRef = useRef<number>(0);
  const outputSeenRef = useRef<boolean>(false);
  const { user: authUser, isAuthenticated: isAccountAuthenticated, isLoading: authLoading } = useAuth();
  const authBypassAttempted = useRef(false);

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
            setTermsAccepted(true);
            setAccessToken(data.token);
          }
        }
      } catch (err) {
        console.warn("[home] Auto session-token fetch failed:", err);
        homeToast({ title: "Session initialization failed", description: "Could not automatically start your session. Please try refreshing.", variant: "destructive" });
      }
    })();
  }, [authLoading, isAccountAuthenticated, accessToken]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/public/provider-defaults");
        if (res.ok) {
          const data = await res.json();
          if (data?.models && typeof data.models === "object") {
            setProviderDefaultModels(data.models as ProviderDefaultModels);
          }
        }
      } catch (err) {
        console.warn("[home] Provider defaults fetch failed:", err);
      }
    })();
  }, []);

  useEffect(() => {
    const loaded: Record<string, string> = {};
    for (const p of PROVIDER_LIST) {
      if (!p.integrated) {
        const k = sessionStorage.getItem(`byok_${p.id}`);
        if (k) loaded[p.id] = k;
      }
    }
    setByokKeys(loaded);

    try {
      const raw = localStorage.getItem("resonance_byok_keys");
      if (raw) {
        const parsed = JSON.parse(raw) as { anthropic?: string; gemini?: string };
        setByokComparisonKeys(parsed);
      }
    } catch { }
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    (async () => {
      try {
        const res = await fetch("/api/public/token-info", {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          if (data.isAdmin) {
            isAdminRef.current = true;
            setIsAdmin(true);
            setViewOnly(false);
            if (Array.isArray(data.adminIntegratedProviders)) {
              setAdminIntegratedProviders(data.adminIntegratedProviders);
            }
          } else {
            isAdminRef.current = false;
            setIsAdmin(false);
            setAdminIntegratedProviders([]);
          }
          const rawLabel = data.inviteLabel || null;
          const rawCode = data.inviteCode || null;
          if (data.isAdmin) {
            setUserLabel(null);
            setUserCode("ADMIN");
          } else {
            setUserLabel((rawLabel && /admin/i.test(rawLabel)) ? null : rawLabel);
            setUserCode(rawCode);
          }
          if (data.remainingUses !== undefined && data.remainingUses !== null) setRemainingUses(data.remainingUses);
          if (data.useCount !== undefined && data.useCount !== null) setUseCount(data.useCount);
          if (data.maxUses !== undefined && data.maxUses !== null) setMaxUses(data.maxUses);
          if (data.expiresAt) setCodeExpiresAt(data.expiresAt);
          if (data.creditBalance !== null && data.creditBalance !== undefined) {
            setCreditBalance(data.creditBalance);
          }
        }
      } catch { }
    })();
  }, [accessToken]);

  // Task #1536: proactive NDA check — when workspace loads for a non-admin user,
  // silently check if NDA acceptance is required for their invite code and surface
  // the gate before they attempt a run and receive a 403.
  useEffect(() => {
    if (!accessToken || !userCode || isAdmin || userCode === "ADMIN") return;
    (async () => {
      try {
        const res = await fetch(`/api/public/nda/${encodeURIComponent(userCode)}`, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        if (data.required && !data.alreadyAccepted) {
          setShowNdaGate(true);
        }
      } catch {
        // Non-critical: silently ignore
      }
    })();
  }, [accessToken, userCode, isAdmin]);

  // Task #681: clarification countdown timer
  useEffect(() => {
    if (clarCountdownRef.current) { clearInterval(clarCountdownRef.current); clarCountdownRef.current = null; }
    if (clarificationDeadline === null) { setClarificationCountdown(300); return; }
    const tick = () => {
      const remaining = Math.max(0, Math.floor((clarificationDeadline - Date.now()) / 1000));
      setClarificationCountdown(remaining);
    };
    tick();
    clarCountdownRef.current = setInterval(tick, 1000);
    return () => { if (clarCountdownRef.current) clearInterval(clarCountdownRef.current); };
  }, [clarificationDeadline]);

  useEffect(() => {
    if (runState === "running") {
      runStartRef.current = Date.now();
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => {
        if (runStartRef.current !== null) {
          setElapsedSeconds(Math.floor((Date.now() - runStartRef.current) / 1000));
        }
      }, 1000);
    } else {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    }
    return () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };
  }, [runState]);

  useEffect(() => {
    if (runState === "running") {
      setPhaseDetailOpen(true);
    } else if (
      runState === "completed" ||
      runState === "completed_with_errors" ||
      runState === "hardlocked" ||
      runState === "hardlocked_reviewable" ||
      runState === "knowledge_gap" ||
      runState === "failed" ||
      runState === "error"
    ) {
      setPhaseDetailOpen(false);
    }
  }, [runState]);

  const handleSaveKey = (p: ProviderName, key: string) => {
    sessionStorage.setItem(`byok_${p}`, key);
    setByokKeys(prev => ({ ...prev, [p]: key }));
  };

  const handleClearKey = (p: ProviderName) => {
    sessionStorage.removeItem(`byok_${p}`);
    setByokKeys(prev => { const n = { ...prev }; delete n[p]; return n; });
  };

  const handleSaveByokComparisonKey = (provider: "anthropic" | "gemini", key: string) => {
    setByokComparisonKeys(prev => {
      const next = { ...prev, [provider]: key };
      try { localStorage.setItem("resonance_byok_keys", JSON.stringify(next)); } catch { }
      return next;
    });
  };

  const handleClearByokComparisonKey = (provider: "anthropic" | "gemini") => {
    setByokComparisonKeys(prev => {
      const next = { ...prev };
      delete next[provider];
      try { localStorage.setItem("resonance_byok_keys", JSON.stringify(next)); } catch { }
      return next;
    });
    if (byokComparisonProvider === provider) setByokComparisonProvider(null);
  };

  const handleToggleProvider = (p: ProviderName) => {
    setSelectedProviders(prev => {
      if (prev.includes(p)) {
        const next = prev.filter(x => x !== p);
        return next.length === 0 ? ["openai"] : next;
      }
      if (prev.length >= 3) return prev;
      return [...prev, p];
    });
  };

  const stopComparisonPolling = () => {
    if (comparisonPollRef.current) { clearInterval(comparisonPollRef.current); comparisonPollRef.current = null; }
    comparisonPollFnRef.current = null;
  };

  const comparisonPollInFlightRef = useRef(false);
  const startComparisonPolling = (groupId: string, token?: string) => {
    outputSeenRef.current = false;
    const poll = async () => {
      if (comparisonPollInFlightRef.current) return;
      comparisonPollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/public/comparison-group/${groupId}/status`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const data: ComparisonGroupStatus = await res.json();
        setComparisonGroupStatus(data);

        const hasAnyOutput = data.sessions.some(s => s.standardOutput || s.protocolOutput);
        if (hasAnyOutput && !outputSeenRef.current) {
          outputSeenRef.current = true;
        }

        if (data.allComplete) {
          setRunState("completed");
          stopComparisonPolling();
        }
      } catch { } finally { comparisonPollInFlightRef.current = false; }
    };
    comparisonPollFnRef.current = poll;
    poll();
    comparisonPollRef.current = setInterval(poll, POLLING_INTERVAL_ACTIVE_MS);
  };

  const prepareRunIfNeeded = async (): Promise<boolean> => {
    try {
      const byokActive = !!(byokComparisonProvider && byokComparisonKeys[byokComparisonProvider]);
      const res = await fetch("/api/public/prepare-new-run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(byokActive ? { byokEnabled: true } : {}), ...(reasoningEscalationOptIn ? { reasoningEscalationOptIn: true } : {}) }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 409) {
          checkAndResumeActiveSession();
          return false;
        }
        if (body.viewOnly && !isAdminRef.current) setViewOnly(true);
        if (body.message) setError(body.message);
        return false;
      }
      const prepData = await res.json().catch(() => ({}));
      if (prepData.creditBalance !== undefined && prepData.creditBalance !== null) {
        setCreditBalance(prepData.creditBalance);
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleRunComparison = async () => {
    if (!input.trim() && !imageData && !documentId) return;
    if (selectedProviders.length < 2) return;

    const clientKeys: Record<string, string> = {};
    for (const p of selectedProviders) {
      if (p !== "openai" && !adminIntegratedProviders.includes(p)) {
        const k = byokKeys[p];
        if (!k) return;
        clientKeys[p] = k;
      }
    }

    setRunState("running"); setStatus(null); setError(null); setResultTab("results"); stopPolling(); stopComparisonPolling();
    setTickerMessages([]); setCrossModelSummary(null); setComparisonGroupStatus(null);
    setActiveSection("execution");
    const effectiveContentType = contentType === "auto" ? undefined : contentType;
    const compInput = input.trim();
    const compDocumentId = documentId ? Number(documentId) : undefined;
    const compDocumentFilename = documentFilename;
    const compDocumentCharCount = documentCharCount;
    setDocumentId(null);
    setDocumentFilename(null);
    setDocumentCharCount(null);
    setActiveRunSourceDocumentMeta(compDocumentFilename ? { filename: compDocumentFilename, charCount: compDocumentCharCount } : null);

    try {
      const res = await fetch("/api/public/run-comparison", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: compInput,
          providers: selectedProviders,
          byokKeys: clientKeys,
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(compDocumentId ? { documentId: compDocumentId } : {}),
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          ...(reasoningEscalationOptIn ? { reasoningEscalationOptIn: true } : {}),
          deviceInfo: getDeviceInfo(),
        }),
      });

      if (res.status === 401) {
        setAccessToken(null); isAdminRef.current = false; setIsAdmin(false); setAdminIntegratedProviders([]);
        throw new Error("Access token invalid. Please re-enter your invite code.");
      }
      if (res.status === 403) {
        const body = await res.json();
        if (body.error === "NDA_REQUIRED") {
          setRunState("idle");
          setShowNdaGate(true);
          return;
        }
        if (body.viewOnly) {
          const prepared = await prepareRunIfNeeded();
          if (!prepared) {
            setRunState("idle");
            return;
          }
          const retryRes = await fetch("/api/public/run-comparison", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              input: compInput,
              providers: selectedProviders,
              byokKeys: clientKeys,
              ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
              ...(imageData ? { imageData } : {}),
              ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
              ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
              ...(disableMemory ? { disableMemory: true } : {}),
              ...(reasoningEscalationOptIn ? { reasoningEscalationOptIn: true } : {}),
              deviceInfo: getDeviceInfo(),
            }),
          });
          if (!retryRes.ok) {
            const retryBody = await retryRes.json().catch(() => ({}));
            if (retryBody.viewOnly && !isAdminRef.current) setViewOnly(true);
            setRunState("idle");
            return;
          }
          const retryData = await retryRes.json();
          setComparisonGroupId(retryData.comparisonGroupId);
          startComparisonPolling(retryData.comparisonGroupId, accessToken ?? undefined);
          return;
        }
        throw new Error(body.message || "Forbidden");
      }
      if (res.status === 413) {
        const body413 = await res.json().catch(() => ({}));
        const msg413 = (body413 as { message?: string }).message || "Your input is too large. Please shorten your text and try again.";
        homeToast({ title: "Input too large", description: msg413, variant: "destructive" });
        setRunState("idle");
        return;
      }
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      setComparisonGroupId(data.comparisonGroupId);
      startComparisonPolling(data.comparisonGroupId, accessToken ?? undefined);
    } catch (err: any) {
      setRunState("error"); setError(err.message);
    }
  };

  const handleRequestCrossModelSummary = async () => {
    if (!comparisonGroupId) return;
    setCrossModelSummaryLoading(true);
    try {
      const res = await fetch(`/api/public/comparison-group/${comparisonGroupId}/cross-model-summary`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        const data = await res.json();
        setCrossModelSummary(data);
      }
    } catch { }
    setCrossModelSummaryLoading(false);
  };

  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    pollFnRef.current = null;
  };

  const pollFnRef = useRef<(() => void) | null>(null);
  const comparisonPollFnRef = useRef<(() => void) | null>(null);

  const resumeSessionRef = useRef<(() => Promise<void>) | null>(null);

  const checkAndResumeActiveSession = useCallback(async () => {
    if (!accessToken || pollRef.current) return;
    if (runState === "running" || runState === "completed") return;
    try {
      const res = await fetch("/api/public/active-session", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.activeSession) {
        const { id, notifyEmail: sessionEmail } = data.activeSession;
        setSessionId(id);
        setRunState("running");
        setActiveSection("execution");
        if (sessionEmail) setNotifyEmail(sessionEmail);
        startPolling(id, accessToken ?? undefined);
      } else if (data.recentSession) {
        if (skipResumeOnceRef.current) {
          skipResumeOnceRef.current = false;
          return;
        }
        const { id, status: recentStatus } = data.recentSession;
        setSessionId(id);
        setActiveSection("execution");
        if (recentStatus === "completed" || recentStatus === "completed_with_errors") {
          setRunState("completed");
          if (recentStatus === "completed_with_errors") setCompletedWithWarning(true);
        } else if (recentStatus === "hardlocked" || recentStatus === "hardlocked_reviewable") {
          setRunState(recentStatus);
        } else if (recentStatus === "failed") {
          setRunState("failed");
        } else if (recentStatus === "knowledge_gap") {
          setRunState("knowledge_gap");
        }
        startPolling(id, accessToken ?? undefined);
      }
    } catch (err) {
      console.warn("[home] Failed to check/resume active session:", err);
      homeToast({ title: "Session resume failed", description: "Could not restore your previous session. You may need to start a new one.", variant: "destructive" });
    }
  }, [accessToken, runState]);

  useEffect(() => {
    resumeSessionRef.current = checkAndResumeActiveSession;
  }, [checkAndResumeActiveSession]);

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
        if (comparisonPollRef.current && comparisonPollFnRef.current) {
          clearInterval(comparisonPollRef.current);
          comparisonPollRef.current = setInterval(comparisonPollFnRef.current, POLLING_INTERVAL_IDLE_MS);
        }
      } else {
        if (pollRef.current && pollFnRef.current) {
          clearInterval(pollRef.current);
          pollFnRef.current();
          pollRef.current = setInterval(pollFnRef.current, POLLING_INTERVAL_ACTIVE_MS);
        } else {
          resumeSessionRef.current?.();
        }
        if (comparisonPollRef.current && comparisonPollFnRef.current) {
          clearInterval(comparisonPollRef.current);
          comparisonPollFnRef.current();
          comparisonPollRef.current = setInterval(comparisonPollFnRef.current, POLLING_INTERVAL_ACTIVE_MS);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
      stopPolling();
      stopComparisonPolling();
    };
  }, []);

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
        if (data.remainingUses !== undefined && data.remainingUses !== null) setRemainingUses(data.remainingUses);
        if (data.useCount !== undefined && data.useCount !== null) setUseCount(data.useCount);
        if (data.maxUses !== undefined && data.maxUses !== null) setMaxUses(data.maxUses);
      }
    } catch { }
  }, [accessToken]);


  const pollInFlightRef = useRef(false);
  const consecutivePollErrorsRef = useRef(0);
  const [pollWarning, setPollWarning] = useState<string | null>(null);
  const startPolling = (sid: number, token?: string) => {
    prevCompletedRef.current = 0;
    outputSeenRef.current = false;
    pollingStartTimeRef.current = Date.now();
    consecutivePollErrorsRef.current = 0;
    setPollWarning(null);
    const poll = async () => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch(`/api/public/status/${sid}`, {
          credentials: "include",
        });
        if (!res.ok) {
          consecutivePollErrorsRef.current++;
          if (consecutivePollErrorsRef.current >= 3) {
            setPollWarning("Having trouble reaching the server. Your analysis may still be running — we'll keep trying.");
          }
          return;
        }
        consecutivePollErrorsRef.current = 0;
        setPollWarning(null);
        const data: PublicStatus = await res.json();
        setStatus(data);

        if (data.serverStartedAt) {
          runStartRef.current = data.serverStartedAt;
        }

        const hasOutput = !!(data.standardOutput?.length || data.protocolOutput?.length);
        if (hasOutput && !outputSeenRef.current) {
          outputSeenRef.current = true;
        }

        const newCount = data.completedCount ?? 0;
        const prev = prevCompletedRef.current;
        if (newCount > prev) {
          const newMsgs: string[] = [];
          for (let i = prev; i < newCount; i++) {
            newMsgs.push(TICKER_MSGS_PROCESSING[i % TICKER_MSGS_PROCESSING.length]);
          }
          if (newMsgs.length) {
            setTickerMessages(prev => [...newMsgs, ...prev].slice(0, 6));
          }
          prevCompletedRef.current = newCount;
        }

        const isTerminal = data.status === "completed" || data.status === "completed_with_errors" || data.status === "hardlocked" || data.status === "hardlocked_reviewable" || data.status === "knowledge_gap" || data.status === "cancelled" || data.status === "failed";
        if (isTerminal) {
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

        if (data.status === "completed") {
          setRunState("completed");
          stopPolling();
          refreshTokenInfo();
        }
        else if (data.status === "completed_with_errors") {
          setRunState("completed");
          setCompletedWithWarning(true);
          stopPolling();
          refreshTokenInfo();
        }
        else if (data.status === "failed") {
          setRunState("failed");
          const hasPartialOutput = !!(data.standardOutput?.length || data.protocolOutput?.length);
          if (hasPartialOutput) {
            setError("Analysis encountered an error but partial results are available below. Your credits have been refunded.");
          } else {
            setError("Analysis could not be completed. Your credits have been refunded. Please try again.");
          }
          stopPolling();
          refreshTokenInfo();
        }
        else if (data.status === "knowledge_gap") { setRunState("knowledge_gap"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "hardlocked") { setRunState("hardlocked"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "hardlocked_reviewable") { setRunState("hardlocked_reviewable"); stopPolling(); refreshTokenInfo(); }
        else if (data.status === "awaiting_clarification") {
          if (runState !== "awaiting_clarification") {
            setRunState("awaiting_clarification");
            if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          }
          if (data.clarificationQuestion) setClarificationQuestion(data.clarificationQuestion);
          if (data.clarificationDeadline) setClarificationDeadline(data.clarificationDeadline);
        }
        else if (runState === "awaiting_clarification" && data.status === "running") {
          // Task #681: server-side watchdog auto-resumed the session — reconcile UI back to running
          setClarificationQuestion(null);
          setClarificationDeadline(null);
          setClarificationAnswer("");
          setRunState("running");
          if (timerRef.current) clearInterval(timerRef.current);
          runStartRef.current = Date.now();
          setElapsedSeconds(0);
          timerRef.current = setInterval(() => {
            if (runStartRef.current !== null) setElapsedSeconds(Math.floor((Date.now() - runStartRef.current) / 1000));
          }, 1000);
        }
        else if (data.status === "running" && runState === "completed") {
          // Task #1721: closing-phase escalation recovery reset the session from terminal
          // (completed_with_errors) back to in_progress. The session status API normalizes
          // DB `in_progress` to the "running" token, so we key off "running" here.
          // If a poll fires in the narrow window between the terminal write and the
          // recovery reset, reconcile the UI back to the running state and dismiss any
          // review-form / terminal UI so progress display resumes correctly.
          setRunState("running");
          setCompletedWithWarning(false);
        }
        else if (data.status === "cancelled") {
          stopPolling();
          if (!outputSeenRef.current) {
            setViewOnly(false);
          }
          setRunState("idle");
          refreshTokenInfo();
        }
      } catch {
        consecutivePollErrorsRef.current++;
        if (consecutivePollErrorsRef.current >= 3) {
          setPollWarning("Having trouble reaching the server. Your analysis may still be running — we'll keep trying.");
        }
      } finally { pollInFlightRef.current = false; }
    };
    pollFnRef.current = poll;
    poll();
    pollRef.current = setInterval(poll, POLLING_INTERVAL_ACTIVE_MS);
  };

  const runSubmitGuardRef = useRef(false);

  const executeRun = async (enrichedInput?: string) => {
    const baseInput = enrichedInput || input.trim();
    const finalInput = baseInput;
    const submittedDocumentId = documentId ? Number(documentId) : undefined;
    const pInfo = PROVIDER_LIST.find(p => p.id === provider);
    const isProviderIntegrated = pInfo?.integrated || adminIntegratedProviders.includes(provider);
    const userApiKey = !isProviderIntegrated
      ? (byokKeys[provider] ?? undefined)
      : undefined;
    setRunState("running"); setStatus(null); setError(null); setResultTab("results"); stopPolling();
    setTickerMessages([]);
    setActiveSection("execution");
    setBypassResult(null);
    setComplexityWarning(null);
    setInteractionSignal(null);
    setCompletedWithWarning(false);
    pollingStartTimeRef.current = null;
    pollingDeadlineRef.current = 0;
    pollingDeadlineHasEtaRef.current = false;
    const effectiveContentType = contentType === "auto" ? undefined : contentType;
    setLastRunContext({ input: finalInput, provider, userApiKey, inputContentType: effectiveContentType });

    // Task #756: carry the live-input flags into the run so the run can echo them in narration.
    const liveInputFlagsToSubmit = liveInput.hasFlags ? {
      contradictions: liveInput.analysis.contradictions,
      assumptions: liveInput.analysis.assumptions,
      missingContext: liveInput.analysis.missingContext,
      difficultyEstimate: liveInput.analysis.difficultyEstimate,
    } : null;
    if (liveInputFlagsToSubmit) {
      reportLiveInputTelemetry("submitted_with_flags", {
        contradictions: liveInputFlagsToSubmit.contradictions.length,
        assumptions: liveInputFlagsToSubmit.assumptions.length,
        missingContext: liveInputFlagsToSubmit.missingContext.length,
      });
    } else if (liveFlagsSeenRef.current) {
      // Saw flags earlier, edited them away, then submitted — count as flags-resolved.
      reportLiveInputTelemetry("submitted_without_flags", liveFlagsSeenRef.current);
    }
    liveFlagsSeenRef.current = null;

    try {
      const res = await fetch("/api/public/run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: finalInput,
          provider,
          ...(userApiKey ? { userApiKey } : {}),
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(submittedDocumentId ? { documentId: submittedDocumentId } : {}),
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          ...(reasoningEscalationOptIn ? { reasoningEscalationOptIn: true } : {}),
          ...(executionMode ? { executionMode } : {}),
          ...(byokComparisonProvider && byokComparisonKeys[byokComparisonProvider]
            ? { byokProvider: byokComparisonProvider, byokApiKey: byokComparisonKeys[byokComparisonProvider] }
            : {}),
          ...(liveInputFlagsToSubmit ? { liveInputFlags: liveInputFlagsToSubmit } : {}),
          deviceInfo: getDeviceInfo(),
        }),
      });
      if (res.status === 401) {
        setAccessToken(null);
        isAdminRef.current = false;
        setIsAdmin(false);
        setAdminIntegratedProviders([]);
        throw new Error("Access token invalid. Please re-enter your invite code.");
      }
      if (res.status === 409) {
        const body = await res.json().catch(() => ({}));
        if (body.activeSessionId) {
          setSessionId(body.activeSessionId);
          startPolling(body.activeSessionId, accessToken ?? undefined);
          return;
        }
        throw new Error(body.message || "A run is already in progress.");
      }
      if (res.status === 403) {
        const body = await res.json();
        if (body.error === "NDA_REQUIRED") {
          setRunState("idle");
          setShowNdaGate(true);
          return;
        }
        if (body.viewOnly) {
          const prepared = await prepareRunIfNeeded();
          if (!prepared) {
            setRunState("idle");
            return;
          }
          const retryRes = await fetch("/api/public/run", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              input: finalInput,
              provider,
              ...(userApiKey ? { userApiKey } : {}),
              ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
              ...(imageData ? { imageData } : {}),
              ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
              ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
              ...(disableMemory ? { disableMemory: true } : {}),
              ...(reasoningEscalationOptIn ? { reasoningEscalationOptIn: true } : {}),
              ...(executionMode ? { executionMode } : {}),
              ...(byokComparisonProvider && byokComparisonKeys[byokComparisonProvider]
                ? { byokProvider: byokComparisonProvider, byokApiKey: byokComparisonKeys[byokComparisonProvider] }
                : {}),
              ...(liveInputFlagsToSubmit ? { liveInputFlags: liveInputFlagsToSubmit } : {}),
              deviceInfo: getDeviceInfo(),
            }),
          });
          if (!retryRes.ok) {
            const retryBody = await retryRes.json().catch(() => ({}));
            if (retryBody.viewOnly && !isAdminRef.current) setViewOnly(true);
            setRunState("idle");
            return;
          }
          const retryData = await retryRes.json();
          if (retryData.bypass) {
            setBypassResult({ result: retryData.result, label: retryData.label });
            setRunState("idle");
            return;
          }
          if (retryData.complexityWarning) {
            setComplexityWarning(retryData.complexityWarning);
          }
          setSessionId(retryData.sessionId);
          startPolling(retryData.sessionId, accessToken ?? undefined);
          refreshTokenInfo();
          return;
        }
        throw new Error(body.message || "Forbidden");
      }
      if (res.status === 413) {
        const body413 = await res.json().catch(() => ({}));
        const msg413 = (body413 as { message?: string }).message || "Your input is too large. Please shorten your text and try again.";
        homeToast({ title: "Input too large", description: msg413, variant: "destructive" });
        setRunState("idle");
        return;
      }
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      if (data.bypass) {
        setBypassResult({ result: data.result, label: data.label });
        setRunState("idle");
        return;
      }
      if (data.dedupedFromSessionId) {
        // Task #1730 (Item 1): server identified an identical recent submission —
        // point to the existing terminal session. The credit debit was restored
        // server-side, so refreshTokenInfo reflects the correct balance.
        setSessionId(data.sessionId);
        startPolling(data.sessionId, accessToken ?? undefined);
        refreshTokenInfo();
        return;
      }
      if (data.complexityWarning) {
        setComplexityWarning(data.complexityWarning);
      }
      setSessionId(data.sessionId);
      startPolling(data.sessionId, accessToken ?? undefined);
      refreshTokenInfo();
    } catch (err: any) {
      setRunState("error"); setError(err.message);
    } finally {
      runSubmitGuardRef.current = false;
    }
  };

  const handleRun = async () => {
    if (!input.trim() && !imageData && !documentId) return;
    if (runState === "running") return;
    if (runSubmitGuardRef.current) return;
    runSubmitGuardRef.current = true;

    if (executionMode === "analyze" && input.trim().split(/\s+/).length > 5) {
      setPreScanLoading(true);
      setPreScanQuestions([]);
      setPreScanAnswers({});
      try {
        const res = await fetch("/api/public/pre-scan", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: input.trim() }),
        });
        if (res.ok) {
          const result = await res.json();
          if (result.questions && result.questions.length > 0) {
            setPreScanQuestions(result.questions);
            setPreScanLoading(false);
            setShowPreScan(true);
            runSubmitGuardRef.current = false;
            return;
          }
        }
      } catch {
      } finally {
        setPreScanLoading(false);
      }
    }

    executeRun();
  };

  const handlePreScanSubmit = () => {
    if (runState === "running" || runSubmitGuardRef.current) return;
    runSubmitGuardRef.current = true;
    setShowPreScan(false);
    const answers = Object.entries(preScanAnswers)
      .filter(([, v]) => v.trim())
      .map(([k, v]) => `[Clarification - ${k}]: ${v}`)
      .join("\n");
    const enriched = answers ? `${input.trim()}\n\n---\nUser Clarifications:\n${answers}` : undefined;
    setPreScanQuestions([]);
    setPreScanAnswers({});
    executeRun(enriched);
  };

  const handlePreScanSkip = () => {
    if (runState === "running" || runSubmitGuardRef.current) return;
    runSubmitGuardRef.current = true;
    setShowPreScan(false);
    setPreScanQuestions([]);
    setPreScanAnswers({});
    executeRun();
  };

  const handleInteractionSignal = async (signal: StructureInteractionSignal) => {
    if (!sessionId || interactionSignal) return;
    setInteractionSignal(signal);
    try {
      await fetch(`/api/public/session/${sessionId}/interaction-signal`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signal }),
      });
    } catch (err) {
      console.error("[INTERACTION] Failed to send signal:", err);
    }
  };

  const handleOpenReport = () => {
    setReportStep(1);
    setReportCategory("");
    setReportDescription("");
    setReportOpen(true);
  };

  const handleSubmitReport = async () => {
    if (!reportCategory) return;
    setReportSubmitting(true);
    try {
      await fetch("/api/public/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionId ?? undefined,
          category: reportCategory,
          description: reportDescription.trim() || undefined,
          sessionStatus: runState,
          phaseIndex: status?.currentPhaseIndex ?? undefined,
          lastError: error ?? undefined,
          pageUrl: window.location.pathname,
        }),
      });
      setReportOpen(false);
      homeToast({ title: "Report received", description: "We'll look into this." });
    } catch {
      homeToast({ title: "Couldn't send report", description: "Please try again.", variant: "destructive" });
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleReset = () => {
    stopPolling(); stopComparisonPolling();
    setRunState("idle"); setStatus(null); setSessionId(null);
    setError(null); setInput(""); setNotifyEmail("");
    setReviewSubmitted(false);
    setShowFeedbackForm(false);
    setFeedbackDismissed(false);
    setBypassResult(null);
    setExecutionMode("analyze");
    setAutoSuggestedMode(null);
    executionModeManuallySetRef.current = false;
    setComplexityWarning(null);
    setInteractionSignal(null);
    setCompletedWithWarning(false);
    pollingStartTimeRef.current = null;
    pollingDeadlineRef.current = 0;
    pollingDeadlineHasEtaRef.current = false;
    outputSeenRef.current = false;
    setComparisonGroupId(null); setComparisonGroupStatus(null);
    setCrossModelSummary(null); setCrossModelSummaryLoading(false);
    setReasoningEscalationOptIn(false);
    if (isAdmin) setViewOnly(false);
  };

  const handleNewRun = async () => {
    setNewRunLoading(true);
    try {
      stopPolling();
      stopComparisonPolling();
      const byokActive = !!(byokComparisonProvider && byokComparisonKeys[byokComparisonProvider]);
      const prepRes = await fetch("/api/public/prepare-new-run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(byokActive ? { byokEnabled: true } : {}),
          ...(reasoningEscalationOptIn ? { reasoningEscalationOptIn: true } : {}),
          ...(multiSelectMode ? { providers: selectedProviders } : { provider }),
        }),
      });
      if (!prepRes.ok) {
        const body = await prepRes.json().catch(() => ({}));
        if (prepRes.status === 409) {
          checkAndResumeActiveSession();
          return;
        }
        if (body.viewOnly) {
          setViewOnly(true);
        } else {
          setError(body.message || "Unable to prepare a new run.");
        }
        return;
      }
      const prepData2 = await prepRes.json().catch(() => ({}));
      if (prepData2.creditBalance !== undefined && prepData2.creditBalance !== null) {
        setCreditBalance(prepData2.creditBalance);
      }
      skipResumeOnceRef.current = true;
      setViewOnly(false);
      setRunState("idle");
      setSessionId(null);
      setStatus(null);
      setError(null);
      setInput("");
      setNotifyEmail("");
      setImageData(null);
      setDocumentId(null);
      setDocumentFilename(null);
      setDocumentCharCount(null);
      setActiveRunSourceDocumentMeta(null);
      setReviewSubmitted(false);
      setShowFeedbackForm(false);
      setFeedbackDismissed(false);
      setBypassResult(null);
      setExecutionMode("analyze");
      setAutoSuggestedMode(null);
      executionModeManuallySetRef.current = false;
      setComplexityWarning(null);
      setInteractionSignal(null);
      outputSeenRef.current = false;
      setComparisonGroupId(null);
      setComparisonGroupStatus(null);
      setCrossModelSummary(null);
      setCrossModelSummaryLoading(false);
      setReturningPhases(null);
      setPriorSessions([]);
      setShowPromptRecall(false);
      setReasoningEscalationOptIn(false);
      refreshTokenInfo();
    } finally {
      setNewRunLoading(false);
    }
  };

  const handleStop = async () => {
    if (!sessionId || stopping) return;
    setStopping(true);
    const hadOutput = outputSeenRef.current;
    try {
      await fetch(`/api/public/sessions/${sessionId}/stop`, {
        method: "POST",
        credentials: "include",
      });
    } catch { }
    stopPolling();
    if (!hadOutput) {
      setViewOnly(false);
    }
    setRunState("idle");
    setStopping(false);
    setShowStopConfirm(false);
  };

  const handleCogClick = () => {
    if (runState === "running") {
      setShowStopConfirm(true);
    } else {
      setPhaseDetailOpen(true);
    }
  };

  const handleAcceptTerms = () => {
    try { localStorage.setItem("resonance_terms_accepted", "true"); } catch { }
    setTermsAccepted(true);
  };

  const handleUnlocked = async (token: string, code: string, adminFlag?: boolean, usesRemaining?: number, prefillPrompt?: string) => {
    setAccessToken(token);
    setUserCode(adminFlag ? "ADMIN" : code);
    setInput(prefillPrompt || "");
    setImageData(null);
    setDocumentId(null);
    setDocumentFilename(null);
    setDocumentCharCount(null);
    setActiveRunSourceDocumentMeta(null);
    if (!adminFlag) {
      setOriginalCode(code);
      try { localStorage.setItem("resonance_original_code", code); } catch { }
      if (usesRemaining !== undefined) setRemainingUses(usesRemaining);
    }
    if (adminFlag) {
      isAdminRef.current = true;
      setIsAdmin(true);
      setViewOnly(false);
    }
    setReturningChecking(true);
    try {
      const [checkRes, historyRes] = await Promise.all([
        fetch("/api/public/check-results", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        }),
        fetch("/api/public/session-history", {
          credentials: "include",
        }),
      ]);
      if (checkRes.ok) {
        const data = await checkRes.json();
        if (data.hasResults && data.sessionId) {
          const statusRes = await fetch(`/api/public/status/${data.sessionId}`, {
            credentials: "include",
          });
          if (statusRes.ok) {
            const statusData = await statusRes.json();
            setReturningPhases(statusData.standardOutput ? [{ phaseId: null, output: statusData.standardOutput }] : []);
            setSessionId(data.sessionId);
            setStatus(statusData);
            const mappedState: RunState = statusData.status === "hardlocked" ? "hardlocked"
              : statusData.status === "hardlocked_reviewable" ? "hardlocked_reviewable"
              : statusData.status === "knowledge_gap" ? "knowledge_gap"
              : statusData.status === "failed" ? "failed"
              : statusData.status === "completed_with_errors" ? "completed"
              : "completed";
            if (statusData.status === "completed_with_errors") setCompletedWithWarning(true);
            if (statusData.status === "failed") setError("Analysis could not be completed. Your credits have been refunded. Please try again.");
            setRunState(mappedState);
            setViewOnly(true);
          }
        }
      }
      if (historyRes.ok) {
        const historyData = await historyRes.json();
        setPriorSessions(historyData.sessions ?? []);
        setShowPromptRecall(false);
      } else {
        setPriorSessions([]);
        setShowPromptRecall(false);
      }
    } catch { }
    setReturningChecking(false);
  };

  const handleLogout = useCallback(async () => {
    stopPolling();
    stopComparisonPolling();
    try {
      const csrfMatch = document.cookie.match(/(?:^|;\s*)resonance_csrf=([^;]*)/);
      const csrf = csrfMatch ? decodeURIComponent(csrfMatch[1]) : undefined;
      await fetch("/api/public/logout", { method: "POST", headers: csrf ? { "x-csrf-token": csrf } : {}, credentials: "include" });
    } catch { }
    try { localStorage.removeItem("resonance_original_code"); } catch { }
    setAccessToken(null);
    setOriginalCode(null);
    setRemainingUses(null);
    setActiveSection("runtime");
    setUseCount(null);
    setMaxUses(null);
    setUserLabel(null);
    setUserCode(null);
    isAdminRef.current = false;
    setIsAdmin(false);
    setAdminIntegratedProviders([]);
    setViewOnly(false);
    setRunState("idle");
    setSessionId(null);
    setStatus(null);
    setError(null);
    setReturningPhases(null);
    setPriorSessions([]);
    setShowPromptRecall(false);
    window.location.href = "/login";
  }, []);


  // Task #681: submit clarification answer (or skip with empty string)
  // Task #697: on failure, reset clarAutoSubmittedRef so the next countdown tick can retry,
  // and surface a brief error notice so the user can manually skip if retries keep failing.
  const clarAutoSubmittedRef = useRef(false);
  // Task #697: cap auto-retries at 3 to prevent tight request loops during persistent outages
  const clarAutoRetryCountRef = useRef(0);
  const MAX_AUTO_RETRIES = 3;
  const handleClarificationSubmit = useCallback(async (answer: string) => {
    if (!sessionId || clarificationSubmitting) return;
    setClarificationSubmitting(true);
    setClarificationError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/clarify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ answer: answer.trim() }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        console.error(`[CLARIFY] Server rejected clarification (${res.status}):`, errBody);
        // Only reset the lock if we haven't hit the auto-retry cap, so the
        // next countdown tick can fire another attempt.  Once the cap is
        // reached clarAutoSubmittedRef stays true, stopping further loops.
        if (clarAutoRetryCountRef.current < MAX_AUTO_RETRIES) {
          clarAutoRetryCountRef.current += 1;
          clarAutoSubmittedRef.current = false;
        }
        setClarificationError("Submission failed — you can retry or skip manually.");
        return;
      }
      setClarificationQuestion(null);
      setClarificationDeadline(null);
      setClarificationAnswer("");
      setClarificationError(null);
      setRunState("running");
      if (timerRef.current) clearInterval(timerRef.current);
      runStartRef.current = Date.now();
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => {
        if (runStartRef.current !== null) setElapsedSeconds(Math.floor((Date.now() - runStartRef.current) / 1000));
      }, 1000);
    } catch (e) {
      console.error("[CLARIFY] Failed to submit clarification:", e);
      if (clarAutoRetryCountRef.current < MAX_AUTO_RETRIES) {
        clarAutoRetryCountRef.current += 1;
        clarAutoSubmittedRef.current = false;
      }
      setClarificationError("Network error — you can retry or skip manually.");
    } finally {
      setClarificationSubmitting(false);
    }
  }, [sessionId, clarificationSubmitting]);

  // Task #681: auto-submit (skip) when countdown reaches 0
  useEffect(() => {
    if (clarificationCountdown === 0 && runState === "awaiting_clarification" && !clarificationSubmitting && !clarAutoSubmittedRef.current) {
      clarAutoSubmittedRef.current = true;
      handleClarificationSubmit("");
    }
    if (runState !== "awaiting_clarification") {
      clarAutoSubmittedRef.current = false;
      clarAutoRetryCountRef.current = 0;
    }
  }, [clarificationCountdown, runState, clarificationSubmitting, handleClarificationSubmit]);

  const isRunActive = runState === "running" || runState === "completed" || runState === "completed_with_errors" || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap" || runState === "failed" || runState === "awaiting_clarification";
  const isFinished  = runState === "completed" || runState === "completed_with_errors" || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap";

  // V2-session detection — gates legacy attestation reads.
  const { data: publicResponseEnvelope, isLoading: isPublicResponseLoading } =
    usePublicResponse(sessionId ?? null);
  const isV2Session = Boolean(publicResponseEnvelope?.publicResponse);
  // Suppress legacy terminal reads while the envelope query is in flight
  // (avoids brief V1 attestation flash for V2 sessions on first render).
  const suppressLegacyTerminalReads = isV2Session || isPublicResponseLoading;

  useEffect(() => {
    if (runState === "running") {
      setAnalysisPanelLocked(true);
      if (analysisPanelTimerRef.current) {
        clearTimeout(analysisPanelTimerRef.current);
        analysisPanelTimerRef.current = null;
      }
    } else if ((isFinished || runState === "error" || runState === "failed") && analysisPanelLocked) {
      analysisPanelTimerRef.current = setTimeout(() => {
        setAnalysisPanelLocked(false);
        analysisPanelTimerRef.current = null;
      }, 2500);
    } else if (runState === "idle") {
      setAnalysisPanelLocked(false);
      if (analysisPanelTimerRef.current) {
        clearTimeout(analysisPanelTimerRef.current);
        analysisPanelTimerRef.current = null;
      }
    }
    return () => {
      if (analysisPanelTimerRef.current) {
        clearTimeout(analysisPanelTimerRef.current);
      }
    };
  }, [runState, isFinished]);
  const completedCount = status?.effectiveCompletedCount ?? status?.completedCount ?? 0;
  const mainRoutePhaseCount = status?.effectiveTotalPhases ?? status?.routePhaseCount ?? TOTAL_PHASES;

  const synthSeenRef = useRef(false);
  if (runState !== "running") synthSeenRef.current = false;
  if (runState === "running" && status?.synthesisInProgress) synthSeenRef.current = true;
  const synthesizing = !!(runState === "running" && synthSeenRef.current);

  const executionTrace = status?.executionTrace ?? null;
  const remainingPhaseIds = status?.remainingPhaseIds;
  const etaSecs = useEta(completedCount, elapsedSeconds, mainRoutePhaseCount, runState, executionTrace, synthesizing, remainingPhaseIds);

  const compSessionsHome = comparisonGroupStatus?.sessions ?? null;
  const isActiveComparisonHome = compSessionsHome != null
    && compSessionsHome.filter(s => s.routePhaseCount > 0).length >= 2;
  const compAggHome = isActiveComparisonHome
    ? compSessionsHome!.reduce(
        (acc, s) => {
          const eff = s.status === "running" ? Math.min(s.completedCount + 1, s.routePhaseCount) : s.completedCount;
          const raw = s.completedCount;
          return { completed: acc.completed + eff, total: acc.total + s.routePhaseCount, rawCompleted: acc.rawCompleted + raw };
        },
        { completed: 0, total: 0, rawCompleted: 0 }
      )
    : null;
  const effectiveCompleted = compAggHome && compAggHome.total > 0 ? compAggHome.completed : completedCount;
  const effectiveTotal = compAggHome && compAggHome.total > 0 ? compAggHome.total : mainRoutePhaseCount;

  const smoothProgress = useMemo(() => {
    if (effectiveTotal <= 0) return 0;
    if (runState !== "running") return Math.min(effectiveCompleted / effectiveTotal, 1);
    const adjustedCompleted = compAggHome && compAggHome.total > 0 ? effectiveCompleted : effectiveCompleted + 0.5;
    return Math.min(adjustedCompleted / effectiveTotal, 1);
  }, [effectiveCompleted, effectiveTotal, runState, compAggHome]);

  const [execEngineSize, setExecEngineSize] = useState(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1024;
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    let size: number;
    if (w < 480 || h < 500) size = 260;
    else if (w < 640) size = Math.min(w - 32, 340);
    else if (w < 1024) size = 400;
    else size = 480;
    return Math.min(size, Math.floor(h * 0.55));
  });

  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let size = 480;
      if (w < 480 || h < 500) size = 260;
      else if (w < 640) size = Math.min(w - 32, 340);
      else if (w < 1024) size = 400;
      setExecEngineSize(Math.min(size, Math.floor(h * 0.55)));
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const enginePhaseTimeline = useMemo(() => {
    if (runState !== "idle" && runState !== "error" && status?.phaseTimeline && Array.isArray(status.phaseTimeline) && status.phaseTimeline.length > 0) {
      return status.phaseTimeline.map((p: PhaseTimelineEntry) => ({
        phaseNumber: typeof p.phaseNumber === "number" ? p.phaseNumber : (parseInt(String(p.phaseNumber), 10) || 0),
        phaseId: p.phaseId,
        label: p.label,
        state: p.state as "complete" | "processing" | "pending" | "hardlock" | "retry" | "skipped",
        retries: p.retries ?? 0,
      }));
    }
    const routeIds: string[] | undefined = status?.routePhaseIds;
    const engineTotal = mainRoutePhaseCount > 0 ? mainRoutePhaseCount : TOTAL_PHASES;
    return Array.from({ length: engineTotal }, (_, i) => {
      const num = i + 1;
      const phaseId = routeIds?.[i] ?? (i < ALL_PHASE_IDS.length ? ALL_PHASE_IDS[i] : `phase_${num}`);
      const label = PHASE_NAME_MAP[phaseId] ?? null;
      let state: "complete" | "processing" | "pending" | "hardlock" = "pending";
      if (num <= completedCount) state = "complete";
      else if (runState === "running" && num === completedCount + 1) state = "processing";
      else if (runState === "hardlocked" && num === completedCount + 1) state = "hardlock";
      return { phaseNumber: num, phaseId, label: label ?? undefined, state, retries: 0 };
    });
  }, [completedCount, runState, status?.phaseTimeline, status?.routePhaseIds, mainRoutePhaseCount]);

  const inlineEngineRef = useRef<HTMLDivElement>(null);

  const scrollToInlineEngine = useCallback(() => {
    inlineEngineRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  return (
    <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
      <div className="flex h-screen min-h-screen h-screen-safe w-full relative">
        <AnimatedBackground />
        <PublicSidebar activeSection={activeSection} onSelect={(s) => {
          if (s === "execution" && !accessToken) {
            setShowInviteGateModal(true);
          } else {
            setActiveSection(s);
          }
        }} onCogClick={handleCogClick} onApiAccessClick={() => setApiAccessDialogOpen(true)} isAuthenticated={!!accessToken} onLogout={handleLogout} onOpenShortcuts={() => setShortcutsOpen(true)} accessToken={accessToken} maxUses={maxUses} />

        <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden relative z-10">
          <SystemStatusBar />
          <header className="grid grid-cols-[1fr_auto_1fr] items-center px-3 sm:px-4 py-2.5 shrink-0 backdrop-blur-sm min-w-0 overflow-hidden"
            style={{ background: "rgba(8,11,16,0.92)", borderBottom: "1px solid rgba(0,229,255,0.08)" }}>
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <SidebarTrigger style={{ color: "rgba(0,229,255,0.3)" }} className="shrink-0 hover:text-[#00e5ff]/50 transition-colors duration-200" data-testid="button-sidebar-toggle" />
              <div className="h-4 w-px shrink-0" style={{ background: "rgba(0,229,255,0.10)" }} />
              <span className="font-orbitron text-[11px] uppercase tracking-[0.2em] hidden sm:block truncate" style={{ color: "rgba(0,229,255,0.7)" }}>
                {NAV_ITEMS.find(n => n.key === activeSection)?.label ?? "Overview"}
              </span>
            </div>
            <div className="hidden md:flex items-center justify-center px-4">
              <span className="font-orbitron text-[12px] tracking-[0.22em] uppercase whitespace-nowrap" style={{ color: "rgba(0,229,255,0.55)" }}>
                RESONANCE
              </span>
            </div>
            <div className="flex items-center justify-end col-start-3">
              {!isAdmin && (userLabel || userCode) && remainingUses !== null && maxUses !== null && (
                <a href="/profile" data-testid="badge-header-user"
                  className="hidden sm:flex items-center gap-1.5 font-mono text-[10px] tracking-wider px-2.5 py-1 rounded-md cursor-pointer transition-all duration-200 truncate hover:brightness-125"
                  style={{ background: "rgba(0,229,255,0.10)", color: "rgba(0,229,255,0.75)", border: "1px solid rgba(0,229,255,0.22)", boxShadow: "0 0 10px rgba(0,229,255,0.06)", backdropFilter: "blur(6px)" }}
                  onClick={(e) => { e.preventDefault(); window.history.pushState({}, "", "/profile"); window.dispatchEvent(new PopStateEvent("popstate")); }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
                  </svg>
                  {userLabel || userCode} · {remainingUses}/{maxUses}{codeExpiresAt && (() => {
                    const remaining = new Date(codeExpiresAt).getTime() - Date.now();
                    if (remaining <= 0) return " · Expired";
                    const days = Math.floor(remaining / (1000 * 60 * 60 * 24));
                    const hours = Math.floor((remaining % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                    if (days > 0) return ` · ${days}d left`;
                    return ` · ${hours}h left`;
                  })()}
                </a>
              )}
            </div>
          </header>

          {/* Content + right panel */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            <main className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 pb-20 md:pb-5 space-y-3 sm:space-y-5">

              {/* EXECUTION */}
              {activeSection === "execution" && (
                <>
                  {returningChecking && (
                    <div className="flex items-center gap-3 py-12 justify-center text-white/55">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span className="text-sm font-mono">Checking for previous results…</span>
                    </div>
                  )}

                  {!returningChecking && returningPhases !== null && (
                    <div data-testid="view-results-readonly" className="space-y-4">
                      <div data-testid="banner-returning-user" className="flex items-center gap-3 px-4 py-3 rounded-xl glass-panel"
                        style={{ border: "1px solid rgba(0,229,255,0.20)", background: "rgba(0,229,255,0.04)" }}>
                        <CheckCheck className="w-4 h-4 shrink-0" style={{ color: "#00e5ff" }} />
                        <div className="flex-1 min-w-0">
                          <span className="text-xs font-mono text-white/75">You're viewing your previous analysis. Your results are permanent.</span>
                        </div>
                        <Button
                          onClick={handleNewRun}
                          variant="outline"
                          size="sm"
                          data-testid="button-new-run-returning"
                          disabled={newRunLoading}
                          className="shrink-0 border-[#00e5ff]/20 text-[#00e5ff]/80 hover:text-[#00e5ff] hover:border-[#00e5ff]/40 font-mono text-xs"
                        >
                          {newRunLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1.5" />}
                          {newRunLoading ? "Preparing…" : "New Run"}
                        </Button>
                      </div>
                      {useCount !== null && maxUses !== null && !isAdmin && (
                        <div className="text-[11px] font-mono text-white/40 text-center" data-testid="text-returning-session-fraction">
                          Session {useCount}/{maxUses} on your invite code
                        </div>
                      )}
                    </div>
                  )}

                  {!returningChecking && returningPhases === null && (runState === "idle" || runState === "error") && (
                    <>
                      <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="panel-getting-started">
                        <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.03)" }}>
                          <Terminal className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
                          <span className="font-orbitron text-[11px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.92)" }}>Getting Started</span>
                        </div>
                        <div className="px-4 py-3 space-y-1.5">
                          <div className="flex items-start gap-2">
                            <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.80)" }} />
                            <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Describe the decision you're working through — or paste any document, question, or situation</span>
                          </div>
                          <div className="flex items-start gap-2">
                            <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.80)" }} />
                            <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Choose a <span style={{ color: "rgba(0,229,255,0.92)" }}>Focus Area</span> for targeted depth, or leave it on Auto</span>
                          </div>
                          <div className="flex items-start gap-2">
                            <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.80)" }} />
                            <span className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Hit <span style={{ color: "rgba(0,229,255,0.92)" }}>Analyze</span> and you'll see where the answer holds up — and where it doesn't</span>
                          </div>
                        </div>
                      </div>

                      <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(251,191,36,0.12)" }} data-testid="panel-what-makes-different">
                        <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(251,191,36,0.08)", background: "rgba(251,191,36,0.03)" }}>
                          <Zap className="w-3.5 h-3.5" style={{ color: "rgba(251,191,36,0.92)" }} />
                          <span className="font-orbitron text-[11px] tracking-[0.12em] uppercase" style={{ color: "rgba(251,191,36,0.90)" }}>What Makes This Different</span>
                        </div>
                        <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="flex items-start gap-2">
                            <Zap className="w-3 h-3 shrink-0 mt-0.5" style={{ color: "rgba(251,191,36,0.72)" }} />
                            <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Surfaces hidden risks and unstated assumptions</span>
                          </div>
                          <div className="flex items-start gap-2">
                            <ShieldCheck className="w-3 h-3 shrink-0 mt-0.5" style={{ color: "rgba(251,191,36,0.72)" }} />
                            <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Every conclusion is verified before you see it</span>
                          </div>
                          <div className="flex items-start gap-2">
                            <ShieldCheck className="w-3 h-3 shrink-0 mt-0.5" style={{ color: "rgba(251,191,36,0.72)" }} />
                            <span className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.65)" }}>Flags uncertainty instead of inventing answers</span>
                          </div>
                        </div>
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
                        providerDefaultModels={providerDefaultModels}
                      />
                      {!isAdmin && !multiSelectMode && (
                        <ByokComparisonPanel
                          byokComparisonProvider={byokComparisonProvider}
                          byokComparisonKeys={byokComparisonKeys}
                          onSelectProvider={setByokComparisonProvider}
                          onSaveKey={handleSaveByokComparisonKey}
                          onClearKey={handleClearByokComparisonKey}
                        />
                      )}
                      {priorSessions.length > 0 && priorSessions.some(s => s.prompt) && (
                        <div className="space-y-1.5">
                          {priorSessions.some(s => s.prompt) && <div data-testid="prompt-recall-selector" className="relative">
                            <button
                              data-testid="toggle-prompt-recall"
                              onClick={() => {
                                setShowPromptRecall(prev => !prev);
                              }}
                              className="flex items-center gap-2 w-full px-3 py-2.5 rounded-lg text-left transition-colors"
                              style={{
                                background: "rgba(255,255,255,0.02)",
                                border: "1px solid rgba(255,255,255,0.06)",
                              }}
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,255,255,0.50)" }} />
                              <span className="text-[12px] font-mono flex-1" style={{ color: "rgba(255,255,255,0.55)" }}>
                                Recall a previous prompt
                              </span>
                              <ChevronDown className="w-3 h-3 transition-transform" style={{ color: "rgba(255,255,255,0.55)", transform: showPromptRecall ? "rotate(180deg)" : "none" }} />
                            </button>
                            {showPromptRecall && (
                              <div className="absolute z-30 left-0 right-0 mt-1 rounded-lg overflow-hidden"
                                style={{ background: "rgba(10,12,20,0.97)", border: "1px solid rgba(168,130,255,0.15)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
                                <div className="px-3 py-2 border-b flex items-center gap-2" style={{ borderColor: "rgba(255,255,255,0.06)", background: "rgba(168,130,255,0.03)" }}>
                                  <FileText className="w-3 h-3" style={{ color: "rgba(168,130,255,0.6)" }} />
                                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(168,130,255,0.6)" }}>Previous Prompts</span>
                                </div>
                                <div className="max-h-[280px] overflow-y-auto">
                                  {priorSessions.filter(s => s.prompt).map((s) => (
                                    <button
                                      key={s.id}
                                      data-testid={`recall-prompt-${s.id}`}
                                      onClick={() => { setInput(s.prompt); setImageData(null); setDocumentId(null); setDocumentFilename(null); setDocumentCharCount(null); setShowPromptRecall(false); }}
                                      className="flex items-start gap-3 w-full px-3 py-2.5 text-left transition-all hover:bg-white/[0.04] border-b"
                                      style={{ borderColor: "rgba(255,255,255,0.04)" }}
                                    >
                                      <div className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5" style={{ background: "#a882ff" }} />
                                      <div className="flex-1 min-w-0">
                                        <div className="text-[12px] font-mono text-white/75 line-clamp-2">{s.prompt}</div>
                                        <div className="flex items-center gap-2 mt-0.5">
                                          <span className="text-[10px] font-mono text-white/50">{new Date(s.date).toLocaleDateString()}</span>
                                          <span className="text-[10px] font-mono" style={{ color: "rgba(168,130,255,0.45)" }}>#{s.id}</span>
                                        </div>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>}
                        </div>
                      )}
                      <CommandInput input={input} setInput={setInput} onRun={multiSelectMode && selectedProviders.length >= 2 ? handleRunComparison : handleRun} runState={runState === "idle" && preScanLoading ? "running" : runState} selectedProvider={provider} contentType={contentType} setContentType={setContentType} imageData={imageData} setImageData={setImageData} documentId={documentId} setDocumentId={setDocumentId} documentFilename={documentFilename} setDocumentFilename={setDocumentFilename} onDocumentUploaded={(meta) => setDocumentCharCount(meta.charCount)} viewOnly={viewOnly} isAdmin={isAdmin} analysisType={analysisType} setAnalysisType={setAnalysisType} notifyEmail={notifyEmail} setNotifyEmail={setNotifyEmail} disableMemory={disableMemory} setDisableMemory={setDisableMemory} complexityWarning={complexityWarning} onDismissWarning={() => setComplexityWarning(null)} creditBalance={creditBalance} executionMode={executionMode} onExecutionModeChange={handleExecutionModeChange} autoSuggestedMode={autoSuggestedMode} showParNotice={liveInput.analysis.isPersonalAdvisory === true} reasoningEscalationOptIn={reasoningEscalationOptIn} setReasoningEscalationOptIn={setReasoningEscalationOptIn} reasoningEscalationAvailable={reasoningEscalationAvailable} />
                      {!sessionId && !viewOnly && (
                        <LiveInputPanel
                          analysis={liveInput.analysis}
                          loading={liveInput.loading}
                          hasFlags={liveInput.hasFlags}
                          onInsertClarification={handleInsertClarification}
                        />
                      )}
                      {showPreScan && preScanQuestions.length > 0 && (
                        <div
                          data-testid="panel-pre-scan"
                          className="rounded-xl overflow-hidden animate-fade-up"
                          style={{ border: "1px solid rgba(255,193,7,0.18)", background: "rgba(255,193,7,0.03)" }}
                        >
                          <div className="px-4 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,193,7,0.10)", background: "rgba(255,193,7,0.04)" }}>
                            <AlertCircle className="w-3.5 h-3.5" style={{ color: "rgba(255,193,7,0.6)" }} />
                            <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: "rgba(255,193,7,0.6)" }}>
                              Pre-Scan: Clarification Needed
                            </span>
                          </div>
                          <div className="px-4 py-3 space-y-3">
                            <p className="text-xs" style={{ color: "rgba(255,255,255,0.5)" }}>
                              We detected potential ambiguity in your input. Answering these optional questions will improve analysis accuracy.
                            </p>
                            {preScanQuestions.map((q) => (
                              <div key={q.id} className="space-y-1.5" data-testid={`pre-scan-question-${q.id}`}>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded" style={{
                                    background: q.category === "contradiction" ? "rgba(239,68,68,0.1)" : q.category === "missing_context" ? "rgba(59,130,246,0.1)" : "rgba(255,193,7,0.1)",
                                    color: q.category === "contradiction" ? "rgba(239,68,68,0.6)" : q.category === "missing_context" ? "rgba(59,130,246,0.6)" : "rgba(255,193,7,0.6)",
                                    border: `1px solid ${q.category === "contradiction" ? "rgba(239,68,68,0.15)" : q.category === "missing_context" ? "rgba(59,130,246,0.15)" : "rgba(255,193,7,0.15)"}`,
                                  }}>
                                    {q.category.replace("_", " ")}
                                  </span>
                                </div>
                                <p className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.7)" }}>{q.question}</p>
                                <input
                                  data-testid={`input-pre-scan-answer-${q.id}`}
                                  type="text"
                                  placeholder="Optional answer..."
                                  value={preScanAnswers[q.id] || ""}
                                  onChange={(e) => setPreScanAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                  className="w-full px-3 py-2 rounded-lg text-xs font-mono"
                                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.8)", outline: "none" }}
                                />
                              </div>
                            ))}
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                data-testid="button-pre-scan-submit"
                                onClick={handlePreScanSubmit}
                                className="px-4 py-2 rounded-lg text-xs font-mono font-medium transition-colors"
                                style={{ background: "rgba(74,222,128,0.9)", color: "#0b0f14" }}
                              >
                                Continue with Answers
                              </button>
                              <button
                                data-testid="button-pre-scan-skip"
                                onClick={handlePreScanSkip}
                                className="px-4 py-2 rounded-lg text-xs font-mono transition-colors"
                                style={{ background: "rgba(255,255,255,0.05)", color: "rgba(255,255,255,0.5)", border: "1px solid rgba(255,255,255,0.08)" }}
                              >
                                Skip
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                      {bypassResult && (
                        <div data-testid="panel-bypass-result" className="glass-panel rounded-xl p-5 space-y-3 animate-fade-up" style={{ border: "1px solid rgba(0,229,255,0.18)", background: "rgba(0,229,255,0.03)" }}>
                          <div className="flex items-center gap-2 mb-1">
                            <CheckCircle2 className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.7)" }} />
                            <span data-testid="text-bypass-label" className="text-[10px] font-mono uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.55)" }}>{bypassResult.label}</span>
                          </div>
                          <div data-testid="text-bypass-result" className="text-2xl font-mono font-bold" style={{ color: "rgba(255,255,255,0.92)" }}>{bypassResult.result}</div>
                          <Button
                            onClick={() => { setBypassResult(null); setInput(""); }}
                            variant="outline"
                            size="sm"
                            data-testid="button-bypass-new-run"
                            className="border-white/10 text-white/55 hover:text-white/75 font-mono text-xs"
                          >
                            <RefreshCw className="w-3 h-3 mr-1.5" />
                            New Run
                          </Button>
                        </div>
                      )}
                      {viewOnly && !isAdmin && runState === "idle" && (
                        <div data-testid="view-only-new-run" className="glass-panel rounded-xl p-4 space-y-3" style={{ borderColor: "rgba(0,229,255,0.15)" }}>
                          <div className="flex items-center gap-2">
                            <RefreshCw className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.88)" }} />
                            <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.5)" }}>
                              Your previous run is complete. {originalCode && useCount !== null && maxUses !== null
                                ? `Session ${useCount}/${maxUses}.`
                                : ""}
                            </span>
                          </div>
                          <Button
                            onClick={handleNewRun}
                            variant="outline"
                            data-testid="button-new-run-viewonly"
                            disabled={newRunLoading}
                            className="w-full border-white/10 text-white/55 hover:text-white/75 font-mono text-xs"
                          >
                            {newRunLoading ? "Preparing new run…" : "Start New Run"}
                          </Button>
                        </div>
                      )}
                    </>
                  )}

                  {runState === "error" && (
                    <div className="glass-panel rounded-xl p-4 flex items-start gap-3 border-yellow-500/15" data-testid="panel-connection-error">
                      <AlertCircle className="w-5 h-5 text-yellow-500 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-bold text-yellow-400/80 mb-1">Connection Error</div>
                        <div className="text-xs text-white/55 font-mono">{error}</div>
                      </div>
                      <Button onClick={handleReset} variant="outline" size="sm" className="ml-auto shrink-0 text-xs border-white/10" data-testid="button-reset-error">Reset</Button>
                    </div>
                  )}

                  {runState === "failed" && (
                    <div className="glass-panel rounded-xl p-4 flex items-start gap-3 border-red-500/20" data-testid="panel-analysis-failed">
                      <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-red-400/80 mb-1">Execution Interrupted</div>
                        <div className="text-xs text-white/55 font-mono">{error}</div>
                        <button
                          className="mt-2 text-xs text-white/30 hover:text-white/60 underline underline-offset-2 transition-colors flex items-center gap-1"
                          onClick={handleOpenReport}
                          data-testid="button-report-issue"
                        >
                          <Flag className="w-3 h-3" /> Report this issue
                        </button>
                      </div>
                      <Button onClick={handleReset} variant="outline" size="sm" className="ml-auto shrink-0 text-xs border-white/10" data-testid="button-try-again">Re-execute</Button>
                    </div>
                  )}

                  {isRunActive && (
                    <>
                      {completedWithWarning && isFinished && (
                        <div className="glass-panel rounded-xl p-3 flex items-start gap-3 border-amber-500/15 mb-3" data-testid="panel-completed-with-warning">
                          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-300/80">
                            Checks completed, but some steps encountered issues. Results may be less comprehensive than usual.
                          </div>
                        </div>
                      )}
                      {/* ── Task #681: Clarification Pause Panel ── */}
                      {runState === "awaiting_clarification" && clarificationQuestion && (
                        <div className="glass-panel rounded-xl border border-amber-500/30 p-5 space-y-4 animate-fade-up" data-testid="panel-clarification-pause">
                          <div className="flex items-start gap-3">
                            <MessageSquare className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-amber-300 mb-1">Clarification Needed</div>
                              <div className="text-xs text-white/70 leading-relaxed">{clarificationQuestion}</div>
                            </div>
                            <div className="shrink-0 text-right" data-testid="text-clarification-countdown">
                              <div className="text-xs font-mono text-amber-400/80">{Math.floor(clarificationCountdown / 60)}:{String(clarificationCountdown % 60).padStart(2, "0")}</div>
                              <div className="text-[10px] text-white/35 mt-0.5">auto-continues</div>
                            </div>
                          </div>
                          <div className="w-full h-px bg-amber-500/15" />
                          <textarea
                            className="w-full rounded-lg bg-white/5 border border-white/10 text-white/80 text-xs p-3 resize-none placeholder-white/30 focus:outline-none focus:border-amber-400/40 focus:ring-1 focus:ring-amber-400/20 transition-colors"
                            rows={3}
                            placeholder="Type your answer here (or leave blank to skip and continue)…"
                            value={clarificationAnswer}
                            onChange={e => setClarificationAnswer(e.target.value)}
                            disabled={clarificationSubmitting}
                            data-testid="input-clarification-answer"
                          />
                          {clarificationError && (
                            <div className="flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/25 px-3 py-2" data-testid="banner-clarification-error">
                              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                              <span className="text-xs text-red-300/90">{clarificationError}</span>
                            </div>
                          )}
                          <div className="flex gap-2 justify-end">
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs border-white/10 text-white/40 hover:text-white/60"
                              disabled={clarificationSubmitting}
                              onClick={() => handleClarificationSubmit("")}
                              data-testid="button-clarification-skip"
                            >
                              Skip — Continue anyway
                            </Button>
                            <Button
                              size="sm"
                              className="text-xs bg-amber-500/80 hover:bg-amber-500 text-black font-semibold"
                              disabled={clarificationSubmitting || !clarificationAnswer.trim()}
                              onClick={() => handleClarificationSubmit(clarificationAnswer)}
                              data-testid="button-clarification-submit"
                            >
                              {clarificationSubmitting ? <Loader2 className="w-3 h-3 animate-spin" /> : "Submit Answer"}
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* ── Engine Chamber — visible only during/after execution ── */}
                      {(runState === "running" || runState === "awaiting_clarification" || runState === "failed" || isFinished) && (
                        <div ref={inlineEngineRef} className="flex flex-col items-center animate-fade-up" data-testid="panel-circular-engine" id="resonance-wheel"
                          style={{ background: "radial-gradient(ellipse at 50% 60%, rgba(0,229,255,0.04) 0%, transparent 65%)", marginBottom: 0 }}>
                          <div className="flex justify-end w-full px-2 mb-1">
                            <WheelLegend />
                          </div>
                          <CircularProtocolEngine
                            phaseTimeline={enginePhaseTimeline}
                            runState={runState}
                            completedCount={compAggHome && compAggHome.total > 0
                              ? Math.round(enginePhaseTimeline.length * (compAggHome.rawCompleted / compAggHome.total))
                              : completedCount}
                            size={execEngineSize}
                            onCenterClick={() => setPhaseDetailOpen(true)}
                            synthesizing={synthesizing}
                            isAdmin={isAdmin}
                          />
                        </div>
                      )}

                      {/* ── Engine Telemetry Strip — visible during/after execution ── */}
                      {(runState === "running" || isFinished) && (
                        <div className="rounded-lg overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.12)" }}>
                          <EngineTelemetryStrip
                            runState={runState}
                            completedCount={completedCount}
                            totalPhases={status?.effectiveTotalPhases ?? status?.routePhaseCount ?? TOTAL_PHASES}
                            elapsedSeconds={elapsedSeconds}
                            provider={provider}
                            stopping={stopping}
                            onStop={() => setShowStopConfirm(true)}
                            sessionId={sessionId}
                            etaSecs={etaSecs}
                            synthesizing={synthesizing}
                            outputStatus={status?.outputStatus}
                            finalStatus={status?.finalStatus}
                            comparisonGroupStatus={comparisonGroupStatus}
                          />
                          {runState === "running" && (
                            <div className="h-0.5 overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                              <div className="h-full transition-all duration-700"
                                data-testid="progress-bar"
                                style={{
                                  width: `${smoothProgress * 100}%`,
                                  background: "linear-gradient(90deg, rgba(0,229,255,0.88) 0%, #00e5ff 100%)",
                                }} />
                            </div>
                          )}
                          {runState === "running" && (
                            <div className="px-3 pt-2">
                              <QueuePositionNotice enabled />
                            </div>
                          )}
                        </div>
                      )}

                      {runState === "hardlocked" && (
                        <HardlockPanel hardlockReason={status?.hardlockReason ?? null} isAdmin={isAdmin} />
                      )}

                      {/* ── Result Tabs — visible when run is active or finished ── */}
                      {isRunActive && (() => {
                        const hasDiffContent = runState === "completed" && !!status?.standardOutput && !!status?.protocolOutput;
                        const hasCertContent = isFinished;
                        const tabs: { key: ResultTab; label: string }[] = [
                          { key: "results", label: "Results" },
                          ...(hasDiffContent ? [{ key: "analysis" as ResultTab, label: "Analysis" }] : []),
                          ...(hasCertContent && isAdmin ? [{ key: "certification" as ResultTab, label: "Certification" }] : []),
                          { key: "actions", label: "Actions" },
                        ];

                        const progressColor = (progress: number, active: boolean) => {
                          const p = Math.max(0, Math.min(1, progress));
                          if (p < 0.01) {
                            return {
                              bg: active ? "rgba(120,120,120,0.12)" : "transparent",
                              color: active ? "rgba(180,180,180,0.85)" : "rgba(255,255,255,0.35)",
                              border: active ? "rgba(120,120,120,0.25)" : "transparent",
                              glow: "none",
                            };
                          }
                          if (p < 0.35) {
                            const t = p / 0.35;
                            const r = Math.round(180 + t * 65);
                            const g = Math.round(140 + t * 40);
                            const b = Math.round(60 + t * 10);
                            return {
                              bg: active ? `rgba(${r},${g},${b},0.12)` : `rgba(${r},${g},${b},0.04)`,
                              color: active ? `rgba(${r},${g},${b},0.95)` : `rgba(${r},${g},${b},0.55)`,
                              border: active ? `rgba(${r},${g},${b},0.30)` : `rgba(${r},${g},${b},0.10)`,
                              glow: active ? `0 0 8px rgba(${r},${g},${b},0.15)` : "none",
                            };
                          }
                          if (p < 0.7) {
                            const t = (p - 0.35) / 0.35;
                            const r = Math.round(245 - t * 200);
                            const g = Math.round(180 + t * 49);
                            const b = Math.round(70 + t * 185);
                            return {
                              bg: active ? `rgba(${r},${g},${b},0.12)` : `rgba(${r},${g},${b},0.04)`,
                              color: active ? `rgba(${r},${g},${b},0.95)` : `rgba(${r},${g},${b},0.55)`,
                              border: active ? `rgba(${r},${g},${b},0.30)` : `rgba(${r},${g},${b},0.10)`,
                              glow: active ? `0 0 10px rgba(${r},${g},${b},0.18)` : "none",
                            };
                          }
                          const t = (p - 0.7) / 0.3;
                          const r = Math.round(45 - t * 45);
                          const g = Math.round(229);
                          const b = Math.round(255);
                          const intensity = 0.8 + t * 0.2;
                          return {
                            bg: active ? `rgba(${r},${g},${b},${(0.10 + t * 0.05).toFixed(2)})` : `rgba(${r},${g},${b},0.04)`,
                            color: active ? `rgba(${r},${g},${b},${intensity.toFixed(2)})` : `rgba(${r},${g},${b},0.55)`,
                            border: active ? `rgba(${r},${g},${b},${(0.25 + t * 0.15).toFixed(2)})` : `rgba(${r},${g},${b},0.10)`,
                            glow: active ? `0 0 12px rgba(${r},${g},${b},${(0.15 + t * 0.12).toFixed(2)})` : "none",
                          };
                        };

                        const isDone = isFinished && smoothProgress >= 1;

                        return (
                          <div
                            className="flex items-stretch overflow-x-auto scrollbar-hide rounded-xl"
                            style={{ background: "rgba(0,0,0,0.35)", border: `1px solid ${isDone ? "rgba(0,229,255,0.20)" : "rgba(0,229,255,0.10)"}` }}
                            data-testid="result-tabs" id="output-area"
                          >
                            {tabs.map((tab, idx) => {
                              const isActiveTab = resultTab === tab.key;
                              const isDisabled = runState === "running" && tab.key !== "results";
                              const tabDone = isFinished && tab.key !== "actions";
                              const colors = progressColor(smoothProgress, isActiveTab);
                              return (
                                <button
                                  key={tab.key}
                                  data-testid={`tab-${tab.key}`}
                                  onClick={() => !isDisabled && setResultTab(tab.key)}
                                  disabled={isDisabled}
                                  className={`flex-1 min-w-0 px-3 sm:px-6 py-2.5 sm:py-3 text-[13px] sm:text-sm font-mono font-semibold tracking-wider uppercase ${isDisabled ? "cursor-not-allowed opacity-30" : "cursor-pointer"}`}
                                  style={{
                                    background: isActiveTab ? colors.bg : "transparent",
                                    color: isActiveTab ? colors.color : "rgba(255,255,255,0.45)",
                                    borderBottom: isActiveTab ? `3px solid ${colors.color}` : "3px solid transparent",
                                    borderRight: idx < tabs.length - 1 ? "1px solid rgba(255,255,255,0.06)" : "none",
                                    boxShadow: isActiveTab ? colors.glow : "none",
                                    transition: "background 0.4s ease, color 0.4s ease, border-color 0.4s ease, box-shadow 0.4s ease",
                                  }}
                                >
                                  {tabDone && <span style={{ marginRight: 6, fontSize: 12, opacity: isActiveTab ? 1 : 0.6 }}>✓</span>}
                                  {tab.label}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}

                      {/* Task #783: echo typing-time flags submitted with the run */}
                      {sessionId && (
                        <SubmittedFlagsBanner sessionId={sessionId} accessToken={accessToken} />
                      )}

                      {/* ── Output Chamber ── */}
                      <div className="relative">
                      {comparisonGroupId && comparisonGroupStatus ? (
                        <MultiModelComparisonView
                          groupStatus={comparisonGroupStatus}
                          elapsedSeconds={elapsedSeconds}
                          crossModelSummary={crossModelSummary}
                          onRequestSummary={handleRequestCrossModelSummary}
                          summaryLoading={crossModelSummaryLoading}
                        />
                      ) : outputMode === "system" || runState === "running" || analysisPanelLocked ? (
                        <div className="flex flex-col gap-4">
                          {(runState === "running" || analysisPanelLocked) && (
                            <>
                              <AnalysisInProgressPanel
                                runState={runState}
                                status={status}
                                elapsedSeconds={elapsedSeconds}
                                etaSecs={etaSecs}
                                isAdmin={isAdmin}
                                sessionId={sessionId}
                                synthesizing={synthesizing}
                                notifyEmail={notifyEmail}
                                onNotifyEmailChange={setNotifyEmail}
                                userInput={input}
                              />
                              {pollWarning && (
                                <div data-testid="poll-warning-banner" className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200">
                                  {pollWarning}
                                </div>
                              )}
                            </>
                          )}
                          <ComparisonPanels status={status} runState={runState} elapsedSeconds={elapsedSeconds} sessionId={sessionId} isAdmin={isAdmin} activeTab={isFinished ? resultTab : undefined} etaSecs={etaSecs} onInteractionSignal={handleInteractionSignal} interactionSignal={interactionSignal} showInteraction={executionMode === "analyze"} synthesizing={synthesizing} userInput={input} clarificationCountdown={runState === "awaiting_clarification" ? clarificationCountdown : undefined} sourceDocumentMeta={activeRunSourceDocumentMeta} />
                        </div>
                      ) : (
                        <ComparisonPanels status={status} runState={runState} elapsedSeconds={elapsedSeconds} sessionId={sessionId} isAdmin={isAdmin} activeTab={isFinished ? resultTab : undefined} etaSecs={etaSecs} onInteractionSignal={handleInteractionSignal} interactionSignal={interactionSignal} showInteraction={executionMode === "analyze"} synthesizing={synthesizing} userInput={input} clarificationCountdown={runState === "awaiting_clarification" ? clarificationCountdown : undefined} sourceDocumentMeta={activeRunSourceDocumentMeta} />
                      )}
                      </div>


                      {/* ── Certification: Attestation Summary (all users) ── */}
                      {resultTab === "certification" && isFinished && status && (
                        <div className="space-y-3">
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
                            reportState={status.reportState}
                            reportSummary={status.reportSummary}
                            isV2Session={isV2Session}
                            suppressLegacyTerminalReads={suppressLegacyTerminalReads}
                            certificationDepth={status.certificationDepth}
                            certificationStatusLabel={status.certificationStatusLabel}
                            certificationStatusDetail={status.certificationStatusDetail}
                            certificationPendingChecks={status.certificationPendingChecks}
                          />
                        </div>
                      )}

                      {/* ── Certification: Execution Trace (all users, filtered by role) ── */}
                      {resultTab === "certification" && isFinished && status?.executionTrace && status.executionTrace.length > 0 && (
                        <ExecutionTracePanel signals={status.executionTrace} isAdmin={isAdmin} />
                      )}

                      {/* ── System Mode: Phase Timeline + Execution Proof ── */}
                      {resultTab === "certification" && isFinished && outputMode === "system" && status?.phaseTimeline && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            <PhaseExecutionTimeline phases={status.phaseTimeline} />
                            {status.proof && (
                              <ExecutionProofPanel proof={status.proof} integrityScore={status.integrityScore} />
                            )}
                          </div>
                        </div>
                      )}

                      {/* ── System Mode: Raw Phase Outputs ── */}
                      {resultTab === "certification" && isFinished && outputMode === "system" && sessionId && (
                        <RawPhaseOutputs sessionId={sessionId} accessToken={accessToken} />
                      )}

                      {/* ── System Mode Artifacts — full output bundle ── */}
                      {resultTab === "certification" && isFinished && outputMode === "system" && sessionId && (
                        <SystemModeArtifacts sessionId={sessionId} accessToken={accessToken} />
                      )}

                      {isFinished && (
                        <div className="space-y-3">
                          <Button
                            onClick={isAdmin ? handleReset : handleNewRun}
                            data-testid="button-run-again"
                            disabled={newRunLoading}
                            className="w-full font-orbitron text-[12px] tracking-widest"
                            style={{ background: "#00e5ff", color: "#0b0f14", boxShadow: "0 0 16px rgba(0,229,255,0.20)" }}
                          >
                            {newRunLoading ? "Preparing new run…" : "RUN ANOTHER ANALYSIS"}
                          </Button>

                          {!isAdmin && !reviewSubmitted && !showFeedbackForm && !feedbackDismissed && (
                            <div className="glass-panel rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3" style={{ borderColor: "rgba(0,229,255,0.10)" }} data-testid="widget-feedback-prompt">
                              <span className="text-xs font-mono text-white/55">Was this useful? Help improve the system.</span>
                              <div className="flex items-center gap-2 shrink-0">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  data-testid="button-leave-feedback"
                                  onClick={() => setShowFeedbackForm(true)}
                                  className="border-white/10 text-white/55 hover:text-white/75 font-mono text-xs"
                                >
                                  <MessageSquare className="w-3 h-3 mr-1.5" />
                                  Leave Feedback
                                </Button>
                                <button
                                  data-testid="button-dismiss-feedback"
                                  onClick={() => setFeedbackDismissed(true)}
                                  className="text-white/30 hover:text-white/55 transition-colors text-xs font-mono"
                                >
                                  Not now
                                </button>
                              </div>
                            </div>
                          )}

                          {!isAdmin && !reviewSubmitted && showFeedbackForm && (
                            <ReviewGate
                              sessionId={sessionId}
                              accessToken={accessToken}
                              onSubmitted={() => setReviewSubmitted(true)}
                            />
                          )}

                          {!isAdmin && reviewSubmitted && (
                            <div className="glass-panel rounded-xl p-4 flex items-center gap-3" style={{ borderColor: "rgba(0,229,255,0.20)" }}>
                              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.70)" }} />
                              <span className="text-xs font-mono text-white/55">Review submitted. Thank you for your response.</span>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {/* RUNTIME */}
              {activeSection === "runtime" && (
                <RuntimeOverviewSection isAuthenticated={!!accessToken} isAdmin={isAdmin} onGoToExecution={() => {
                  if (!accessToken) {
                    setShowInviteGateModal(true);
                  } else {
                    setActiveSection("execution");
                  }
                }} />
              )}

              <LegalFooterLinks />
              <PatentNoticeFooter />

            </main>
          </div>
        </SidebarInset>
        <PublicMobileBottomNav activeSection={activeSection} isAuthenticated={!!isAccountAuthenticated} onSelect={(s) => {
          if (s === "execution" && !accessToken) {
            setShowInviteGateModal(true);
          } else {
            setActiveSection(s);
          }
        }} />
      </div>


      {showInviteGateModal && !accessToken && (
        <InviteGate
          onUnlocked={(token, code, admin, uses) => {
            setCodeExhaustedMsg(null);
            handleUnlocked(token, code, admin, uses);
            setShowInviteGateModal(false);
            if (!termsAccepted) handleAcceptTerms();
            setActiveSection("execution");
          }}
          initialError={codeExhaustedMsg}
          onClose={() => setShowInviteGateModal(false)}
          showTermsConsent={!termsAccepted}
        />
      )}

      <Dialog open={showStopConfirm} onOpenChange={setShowStopConfirm}>
        <DialogContent className="bg-black/95 border-white/10 text-white max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white/90">Stop Analysis Run?</DialogTitle>
            <DialogDescription className="text-xs text-white/60 leading-relaxed">
              Stopping will cancel the current execution. You will be returned to the home screen. Progress cannot be recovered.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              size="sm"
              className="border-white/10 text-white/55 hover:text-white/70 font-mono text-xs"
              onClick={() => setShowStopConfirm(false)}
              data-testid="button-cancel-stop"
            >
              Continue Running
            </Button>
            <Button
              size="sm"
              variant="destructive"
              className="font-mono text-xs"
              onClick={handleStop}
              disabled={stopping}
              data-testid="button-confirm-stop"
            >
              {stopping ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Stopping...</> : <><Square className="w-3.5 h-3.5 mr-1.5" />Stop & Go Home</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ApiAccessRequestDialog open={apiAccessDialogOpen} onOpenChange={setApiAccessDialogOpen} />

      <Dialog open={reportOpen} onOpenChange={open => { if (!reportSubmitting) setReportOpen(open); }}>
        <DialogContent className="bg-black/95 border-white/10 text-white max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white/90 flex items-center gap-2">
              <Flag className="w-4 h-4 text-red-400" /> Report an Issue
            </DialogTitle>
            <DialogDescription className="text-xs text-white/50">
              {reportStep === 1 ? "What happened?" : "Any extra details? (optional)"}
            </DialogDescription>
          </DialogHeader>
          {reportStep === 1 ? (
            <div className="space-y-2 py-1">
              {[
                { value: "stuck", label: "Analysis got stuck or failed" },
                { value: "wrong_result", label: "Result doesn't seem right" },
                { value: "too_slow", label: "Took too long / timed out" },
                { value: "visual_bug", label: "Something looked broken visually" },
                { value: "other", label: "Other" },
              ].map(opt => (
                <button
                  key={opt.value}
                  onClick={() => setReportCategory(opt.value)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-colors ${reportCategory === opt.value ? "border-red-500/50 bg-red-500/10 text-red-300" : "border-white/10 hover:border-white/20 text-white/70 hover:text-white/90"}`}
                  data-testid={`button-report-category-${opt.value}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="py-1">
              <textarea
                className="w-full h-24 text-xs bg-white/5 border border-white/10 rounded-lg p-3 text-white/80 placeholder:text-white/30 resize-none focus:outline-none focus:border-white/20"
                placeholder="Describe what happened… (optional)"
                value={reportDescription}
                onChange={e => setReportDescription(e.target.value)}
                maxLength={2000}
                data-testid="textarea-report-description"
              />
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            {reportStep === 2 && (
              <button
                onClick={() => setReportStep(1)}
                className="text-xs text-white/40 hover:text-white/70 transition-colors"
                data-testid="button-report-back"
              >
                Back
              </button>
            )}
            <button
              onClick={() => setReportOpen(false)}
              className="text-xs text-white/40 hover:text-white/70 transition-colors"
              data-testid="button-report-cancel"
            >
              Cancel
            </button>
            {reportStep === 1 ? (
              <button
                onClick={() => reportCategory && setReportStep(2)}
                disabled={!reportCategory}
                className="px-4 py-1.5 rounded-md text-xs bg-red-500/20 border border-red-500/30 text-red-300 hover:bg-red-500/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                data-testid="button-report-next"
              >
                Next
              </button>
            ) : (
              <button
                onClick={handleSubmitReport}
                disabled={reportSubmitting}
                className="px-4 py-1.5 rounded-md text-xs bg-red-500/20 border border-red-500/30 text-red-300 hover:bg-red-500/30 disabled:opacity-40 transition-colors flex items-center gap-1.5"
                data-testid="button-report-submit"
              >
                {reportSubmitting && <Loader2 className="w-3 h-3 animate-spin" />}
                Submit Report
              </button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <KeyboardShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {showNdaGate && userCode && userCode !== "ADMIN" && (
        <NdaGate
          inviteCode={userCode}
          onAccepted={() => setShowNdaGate(false)}
          onSkip={() => setShowNdaGate(false)}
        />
      )}

      <PhaseDetailPanel
        open={phaseDetailOpen}
        onClose={() => setPhaseDetailOpen(false)}
        phaseTimeline={enginePhaseTimeline}
        runState={runState}
        comparisonSessions={comparisonGroupStatus?.sessions ?? null}
      />


    </SidebarProvider>
  );
}
