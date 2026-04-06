import { useState, useEffect, useRef, useMemo, useCallback, type CSSProperties } from "react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  SidebarInset, SidebarProvider, SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Loader2, CheckCircle2, AlertCircle, RefreshCw,
  FileText, ChevronDown, CheckCheck, Square, MessageSquare,
} from "lucide-react";
import type { SelectedAnalysisType } from "@/lib/analysis-types";

import {
  type RunState, type Section, type ResultTab, type ProviderName, type OutputMode,
  type PublicStatus, type PhaseTimelineEntry, type ComparisonGroupStatus, type CrossModelSummary,
  type ExecutionMode, type StructureInteractionSignal,
  TOTAL_PHASES, PROVIDER_LIST,
} from "@/components/home/types";
import { getDeviceInfo } from "@/components/home/types";
import { AnimatedBackground } from "@/components/home/shared-ui";
import { useEta } from "@/components/home/shared-ui";
import { AnalysisInProgressPanel } from "@/components/home/analysis-in-progress-panel";
import { HardlockPanel } from "@/components/home/hardlock-panel";
import { MultiModelComparisonView } from "@/components/home/multi-model-comparison";
import { ComparisonPanels } from "@/components/home/comparison-panels";
import { PhaseExecutionTimeline, ExecutionProofPanel, ExecutionTracePanel } from "@/components/home/execution-panels";
import { RawPhaseOutputs, SystemModeArtifacts } from "@/components/home/system-mode";
import { ProviderPanel } from "@/components/home/provider-panel";
import { CommandInput } from "@/components/home/command-input";
import { RuntimeOverviewSection } from "@/components/home/runtime-overview";
import { PublicSidebar, NAV_ITEMS } from "@/components/home/public-sidebar";
import { ReviewGate } from "@/components/home/review-gate";
import { InviteGate } from "@/components/home/invite-gate";
import { ApiAccessRequestDialog } from "@/components/home/modals";
import { POLLING_INTERVAL_ACTIVE_MS, POLLING_INTERVAL_IDLE_MS } from "@shared/constants";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { AttestationSummary } from "@/components/shared/attestation-summary";
import { LegalFooterLinks } from "@/components/legal-footer";
import { PhaseDetailPanel } from "@/components/resonance/PhaseDetailPanel";
import { CodexGyroCone } from "@/components/resonance/CodexGyroCone";
import type { ConeTier } from "@/components/resonance/coneConfig";
import { useAuth } from "@/lib/auth";
import { PublicMobileBottomNav } from "@/components/home/public-mobile-nav";
import { SystemStatusBar } from "@/components/home/status-bar";
import { KeyboardShortcutsSheet } from "@/components/home/keyboard-shortcuts-sheet";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";

export default function PublicHome() {
  const { toast: homeToast } = useToast();
  const [activeSection, setActiveSection] = useState<Section>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("mode") === "analyze") return "execution";
    } catch {}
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
    } catch {}
  }, [homeToast]);

  const [input, setInput]         = useState("");
  const [runState, setRunState]   = useState<RunState>("idle");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [status, setStatus]       = useState<PublicStatus | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [provider, setProvider]   = useState<ProviderName>("openai");
  const [contentType, setContentType] = useState<"auto" | "interpretive" | "factual">("auto");
  const [imageData, setImageData] = useState<string | null>(null);
  const [analysisType, setAnalysisType] = useState<SelectedAnalysisType | null>(null);
  const [byokKeys, setByokKeys]   = useState<Record<string, string>>({});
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
  const [bypassResult, setBypassResult] = useState<{ result: string; label: string } | null>(null);
  const [notifyEmail, setNotifyEmail] = useState("");
  const [disableMemory, setDisableMemory] = useState(false);
  const [executionMode, setExecutionMode] = useState<ExecutionMode | null>("analyze");
  const [complexityWarning, setComplexityWarning] = useState<string | null>(null);
  const [interactionSignal, setInteractionSignal] = useState<StructureInteractionSignal | null>(null);
  const [codeExhaustedMsg, setCodeExhaustedMsg] = useState<string | null>(null);
  const [apiAccessDialogOpen, setApiAccessDialogOpen] = useState(false);
  const [showInviteGateModal, setShowInviteGateModal] = useState(false);
  const [phaseDetailOpen, setPhaseDetailOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [completedWithWarning, setCompletedWithWarning] = useState(false);
  const [thumbPos, setThumbPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = sessionStorage.getItem("resonance_thumb_pos");
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return null;
  });
  const [thumbDragging, setThumbDragging] = useState(false);
  const thumbDragStart = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const pollingStartTimeRef = useRef<number | null>(null);
  const [preScanQuestions, setPreScanQuestions] = useState<Array<{ id: string; question: string; category: string }>>([]);
  const [preScanAnswers, setPreScanAnswers] = useState<Record<string, string>>({});
  const [preScanLoading, setPreScanLoading] = useState(false);
  const [showPreScan, setShowPreScan] = useState(false);

  useEffect(() => {
    const slug = sessionStorage.getItem("referralSlug");
    if (slug && !accessToken) {
      setShowInviteGateModal(true);
    }
  }, [accessToken]);

  useEffect(() => {
    const COG_BOTTOM_SAFE = 80;
    const clampThumb = () => {
      setThumbPos(prev => {
        if (!prev) return prev;
        const cogSz = window.innerWidth >= 340 ? 110 : 96;
        const maxX = window.innerWidth - cogSz - 4;
        const maxY = window.innerHeight - cogSz - COG_BOTTOM_SAFE;
        if (prev.x > maxX || prev.y > maxY || prev.x < 4 || prev.y < 4) {
          const clamped = { x: Math.max(4, Math.min(maxX, prev.x)), y: Math.max(4, Math.min(maxY, prev.y)) };
          try { sessionStorage.setItem("resonance_thumb_pos", JSON.stringify(clamped)); } catch { /* ignore */ }
          return clamped;
        }
        return prev;
      });
    };
    clampThumb();
    window.addEventListener("resize", clampThumb);
    window.addEventListener("orientationchange", clampThumb);
    return () => {
      window.removeEventListener("resize", clampThumb);
      window.removeEventListener("orientationchange", clampThumb);
    };
  }, []);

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

  const toggleExecutionMode = useCallback(() => {
    setExecutionMode(prev => prev === "express" ? "analyze" : "express");
  }, []);

  useKeyboardShortcuts({
    onFocusCommandInput: focusCommandInput,
    onToggleExecutionMode: toggleExecutionMode,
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
  const [engineTiers, setEngineTiers] = useState<ConeTier[]>([]);
  const focusTierFnRef = useRef<((i: number) => void) | null>(null);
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
      } catch {}
    })();
  }, [authLoading, isAccountAuthenticated, accessToken]);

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
        }
      } catch { }
    })();
  }, [accessToken]);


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

  const handleSaveKey = (p: ProviderName, key: string) => {
    sessionStorage.setItem(`byok_${p}`, key);
    setByokKeys(prev => ({ ...prev, [p]: key }));
  };

  const handleClearKey = (p: ProviderName) => {
    sessionStorage.removeItem(`byok_${p}`);
    setByokKeys(prev => { const n = { ...prev }; delete n[p]; return n; });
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
      const res = await fetch("/api/public/prepare-new-run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 409) {
          checkAndResumeActiveSession();
          return false;
        }
        if (body.viewOnly && !isAdminRef.current) setViewOnly(true);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleRunComparison = async () => {
    if (!input.trim() && !imageData) return;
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

    try {
      const res = await fetch("/api/public/run-comparison", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: input.trim(),
          providers: selectedProviders,
          byokKeys: clientKeys,
          ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
          ...(imageData ? { imageData } : {}),
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          deviceInfo: getDeviceInfo(),
        }),
      });

      if (res.status === 401) {
        setAccessToken(null); isAdminRef.current = false; setIsAdmin(false); setAdminIntegratedProviders([]);
        throw new Error("Access token invalid. Please re-enter your invite code.");
      }
      if (res.status === 403) {
        const body = await res.json();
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
              input: input.trim(),
              providers: selectedProviders,
              byokKeys: clientKeys,
              ...(effectiveContentType ? { inputContentType: effectiveContentType } : {}),
              ...(imageData ? { imageData } : {}),
              ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
              ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
              ...(disableMemory ? { disableMemory: true } : {}),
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
    } catch {}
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

        // Task #521: isDelivered is true as soon as the delivery gate passes,
        // before post-processing completes. Timer stops at delivery, not at post-processing end.
        const isDelivered = data.isDelivered === true;
        const isTerminal = data.status === "completed" || data.status === "completed_with_errors" || data.status === "hardlocked" || data.status === "hardlocked_reviewable" || data.status === "knowledge_gap" || data.status === "cancelled" || data.status === "failed";
        if (isDelivered || isTerminal) {
          if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
          if (data.serverStartedAt && data.deliveredAt) {
            // Prefer deliveredAt (when output was frozen) over serverCompletedAt (post-processing end)
            setElapsedSeconds(Math.floor((data.deliveredAt - data.serverStartedAt) / 1000));
          } else if (data.serverStartedAt && data.serverCompletedAt) {
            setElapsedSeconds(Math.floor((data.serverCompletedAt - data.serverStartedAt) / 1000));
          }
          pollingStartTimeRef.current = null;
        }

        if (pollingStartTimeRef.current && !isTerminal) {
          const elapsed = Date.now() - pollingStartTimeRef.current;
          const POLLING_TIMEOUT_MS = 10 * 60 * 1000;
          if (elapsed > POLLING_TIMEOUT_MS) {
            stopPolling();
            pollingStartTimeRef.current = null;
            if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
            setRunState("failed");
            setError("Analysis timed out. The server may be experiencing high load. Please try again later.");
            refreshTokenInfo();
            return;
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
    const finalInput = enrichedInput || input.trim();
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
    const effectiveContentType = contentType === "auto" ? undefined : contentType;
    setLastRunContext({ input: finalInput, provider, userApiKey, inputContentType: effectiveContentType });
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
          ...(analysisType ? { analysisType: { categoryId: analysisType.categoryId, typeId: analysisType.typeId } } : {}),
          ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
          ...(disableMemory ? { disableMemory: true } : {}),
          ...(executionMode ? { executionMode } : {}),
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
              ...(notifyEmail.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) ? { notifyEmail: notifyEmail.trim() } : {}),
              ...(disableMemory ? { disableMemory: true } : {}),
              ...(executionMode ? { executionMode } : {}),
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
      if (!res.ok) throw new Error((await res.json()).message || "Failed");
      const data = await res.json();
      if (data.bypass) {
        setBypassResult({ result: data.result, label: data.label });
        setRunState("idle");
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
    if (!input.trim() && !imageData) return;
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

  const handleReset = () => {
    stopPolling(); stopComparisonPolling();
    setRunState("idle"); setStatus(null); setSessionId(null);
    setError(null); setInput(""); setNotifyEmail("");
    setReviewSubmitted(false);
    setShowFeedbackForm(false);
    setFeedbackDismissed(false);
    setBypassResult(null);
    setExecutionMode("analyze");
    setComplexityWarning(null);
    setInteractionSignal(null);
    setCompletedWithWarning(false);
    pollingStartTimeRef.current = null;
    outputSeenRef.current = false;
    setComparisonGroupId(null); setComparisonGroupStatus(null);
    setCrossModelSummary(null); setCrossModelSummaryLoading(false);
    if (isAdmin) setViewOnly(false);
  };

  const handleNewRun = async () => {
    setNewRunLoading(true);
    try {
      stopPolling();
      stopComparisonPolling();
      const prepRes = await fetch("/api/public/prepare-new-run", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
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
      setViewOnly(false);
      setRunState("idle");
      setSessionId(null);
      setStatus(null);
      setError(null);
      setInput("");
      setNotifyEmail("");
      setImageData(null);
      setReviewSubmitted(false);
      setShowFeedbackForm(false);
      setFeedbackDismissed(false);
      setBypassResult(null);
      setExecutionMode("analyze");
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


  const isRunActive = runState === "running" || runState === "completed" || runState === "completed_with_errors" || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap" || runState === "failed";
  const isFinished  = runState === "completed" || runState === "completed_with_errors" || runState === "hardlocked" || runState === "hardlocked_reviewable" || runState === "knowledge_gap" || runState === "failed" || runState === "error";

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
  const completedCount = status?.completedCount ?? 0;
  const mainRoutePhaseCount = status?.routePhaseCount ?? TOTAL_PHASES;
  const synthSeenRef = useRef(false);
  if (runState !== "running") synthSeenRef.current = false;
  if (runState === "running" && status?.synthesisInProgress) synthSeenRef.current = true;
  const synthesizing = !!(runState === "running" && synthSeenRef.current);

  const executionTrace = status?.executionTrace ?? null;
  const etaSecs = useEta(completedCount, elapsedSeconds, mainRoutePhaseCount, runState, executionTrace, synthesizing);

  const smoothProgress = useMemo(() => {
    if (mainRoutePhaseCount <= 0) return 0;
    if (runState !== "running") return completedCount / mainRoutePhaseCount;
    if (synthesizing) return 0.95;
    return Math.min((completedCount + 0.5) / mainRoutePhaseCount, 1);
  }, [completedCount, mainRoutePhaseCount, runState, synthesizing]);

  const narrowRails = typeof window !== "undefined" && window.innerWidth < 640;

  const [execEngineSize, setExecEngineSize] = useState(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1024;
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    let size: number;
    if (w < 480 || h < 500) size = 260;
    else if (w < 640) size = Math.min(w - 32, 340);
    else if (w < 1024) size = 400;
    else size = 540;
    return Math.min(size, Math.floor(h * 0.72));
  });

  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      let size = 540;
      if (w < 480 || h < 500) size = 260;
      else if (w < 640) size = Math.min(w - 32, 340);
      else if (w < 1024) size = 400;
      setExecEngineSize(Math.min(size, Math.floor(h * 0.72)));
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
    const engineTotal = mainRoutePhaseCount > 0 ? mainRoutePhaseCount : TOTAL_PHASES;
    return Array.from({ length: engineTotal }, (_, i) => {
      const num = i + 1;
      let state: "complete" | "processing" | "pending" | "hardlock" = "pending";
      if (num <= completedCount) state = "complete";
      else if (runState === "running" && num === completedCount + 1) state = "processing";
      else if (runState === "hardlocked" && num === completedCount + 1) state = "hardlock";
      return { phaseNumber: num, state, retries: 0 };
    });
  }, [completedCount, runState, status?.phaseTimeline, mainRoutePhaseCount]);

  const inlineEngineRef = useRef<HTMLDivElement>(null);
  const [engineOutOfView, setEngineOutOfView] = useState(false);

  useEffect(() => {
    const el = inlineEngineRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setEngineOutOfView(!entry.isIntersecting),
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isRunActive, runState, activeSection]);

  const showFloatingClock = runState === "running" && engineOutOfView && activeSection === "execution";

  const scrollToInlineEngine = useCallback(() => {
    inlineEngineRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  const fmtTimeThumb = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return "--:--";
    const r = Math.round(s);
    return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
  };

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
          <header className="grid grid-cols-[1fr_auto_1fr] items-center px-4 py-2 shrink-0"
            style={{ background: "rgba(4,6,10,0.97)", borderBottom: "1px solid rgba(207,164,92,0.12)" }}>
            {/* Left: sidebar trigger + session chip when run is active */}
            <div className="flex items-center gap-2.5 min-w-0">
              <SidebarTrigger style={{ color: "rgba(207,164,92,0.45)" }} className="shrink-0 hover:text-[rgba(207,164,92,0.8)] transition-colors duration-200" data-testid="button-sidebar-toggle" />
              <div className="h-3.5 w-px shrink-0" style={{ background: "rgba(207,164,92,0.12)" }} />
              {isRunActive && sessionId ? (
                <span
                  data-testid="badge-session-id"
                  className="hidden sm:flex items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] uppercase px-2 py-0.5 rounded-sm"
                  style={{ background: "rgba(207,164,92,0.07)", color: "rgba(207,164,92,0.70)", border: "1px solid rgba(207,164,92,0.18)" }}
                >
                  <span style={{ color: "rgba(207,164,92,0.40)" }}>SESSION</span>
                  <span>#{sessionId}</span>
                </span>
              ) : (
                <span className="font-orbitron text-[10px] uppercase tracking-[0.18em] hidden sm:block truncate" style={{ color: "rgba(207,164,92,0.40)" }}>
                  {NAV_ITEMS.find(n => n.key === activeSection)?.label ?? "Overview"}
                </span>
              )}
            </div>

            {/* Center: RESONANCE wordmark */}
            <div className="flex flex-col items-center justify-center px-4">
              <span className="font-orbitron text-[13px] md:text-[15px] tracking-[0.28em] uppercase whitespace-nowrap font-bold" style={{ color: "rgba(207,164,92,0.90)", textShadow: "0 0 28px rgba(207,164,92,0.22), 0 0 8px rgba(207,164,92,0.10)" }}>
                RESONANCE
              </span>
              <span className="hidden md:block font-mono text-[9px] tracking-[0.22em] uppercase mt-0.5" style={{ color: "rgba(207,164,92,0.32)" }}>
                VERITAS OMNIA VINCIT
              </span>
            </div>

            {/* Right: run state badge or user info */}
            <div className="flex items-center justify-end gap-2">
              {/* Run state badge — always visible; shows READY when idle */}
              {(() => {
                const isHardlocked = runState === "hardlocked" || runState === "hardlocked_reviewable";
                const isCompleted  = runState === "completed" || runState === "completed_with_errors";
                const isRetrying   = runState === "running" && enginePhaseTimeline.some(p => p.state === "retry");
                const isKnowledgeGap = runState === "knowledge_gap";
                const isError      = runState === "error";
                const label = synthesizing ? "SYNTHESIZING"
                  : isRetrying ? "RETRYING"
                  : runState === "running" ? "RUNNING"
                  : isHardlocked ? "HARDLOCK"
                  : isKnowledgeGap ? "KNOWLEDGE GAP"
                  : isCompleted ? "APPROVED"
                  : (runState === "failed" || isError) ? "FAILED"
                  : "READY";
                const color = synthesizing ? "#a855f7"
                  : isRetrying ? "#f59e0b"
                  : runState === "running" ? "#00e5ff"
                  : isHardlocked ? "#dc2626"
                  : isKnowledgeGap ? "#f59e0b"
                  : isCompleted ? "#36d7b7"
                  : (runState === "failed" || isError) ? "#dc2626"
                  : "rgba(207,164,92,0.7)";
                const bg = synthesizing ? "rgba(168,85,247,0.10)"
                  : isRetrying ? "rgba(245,158,11,0.10)"
                  : runState === "running" ? "rgba(0,229,255,0.08)"
                  : isHardlocked ? "rgba(220,38,38,0.10)"
                  : isKnowledgeGap ? "rgba(245,158,11,0.10)"
                  : isCompleted ? "rgba(54,215,183,0.10)"
                  : (runState === "failed" || isError) ? "rgba(220,38,38,0.10)"
                  : "rgba(207,164,92,0.07)";
                return (
                  <span
                    data-testid="badge-run-state"
                    className="hidden sm:flex items-center gap-1.5 font-mono text-[10px] tracking-[0.16em] uppercase px-2.5 py-1 rounded-sm"
                    style={{ background: bg, color, border: `1px solid ${color}30`, boxShadow: `0 0 12px ${color}18` }}
                  >
                    <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
                    {label}
                  </span>
                );
              })()}
              {/* User badge — non-admin users with code */}
              {!isAdmin && (userLabel || userCode) && remainingUses !== null && maxUses !== null && (
                <a href="/profile" data-testid="badge-header-user"
                  className="hidden lg:flex items-center gap-1.5 font-mono text-[10px] tracking-wider px-2 py-0.5 rounded-sm cursor-pointer transition-all duration-200 truncate hover:brightness-125"
                  style={{ background: "rgba(207,164,92,0.06)", color: "rgba(207,164,92,0.55)", border: "1px solid rgba(207,164,92,0.15)" }}
                  onClick={(e) => { e.preventDefault(); window.history.pushState({}, "", "/profile"); window.dispatchEvent(new PopStateEvent("popstate")); }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>
                  </svg>
                  {userLabel || userCode} · {remainingUses}/{maxUses}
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
                                      onClick={() => { setInput(s.prompt); setImageData(null); setShowPromptRecall(false); }}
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
                      <CommandInput input={input} setInput={setInput} onRun={multiSelectMode && selectedProviders.length >= 2 ? handleRunComparison : handleRun} runState={runState === "idle" && preScanLoading ? "running" : runState} selectedProvider={provider} contentType={contentType} setContentType={setContentType} imageData={imageData} setImageData={setImageData} viewOnly={viewOnly} isAdmin={isAdmin} analysisType={analysisType} setAnalysisType={setAnalysisType} notifyEmail={notifyEmail} setNotifyEmail={setNotifyEmail} disableMemory={disableMemory} setDisableMemory={setDisableMemory} executionMode={executionMode} setExecutionMode={setExecutionMode} complexityWarning={complexityWarning} onDismissWarning={() => setComplexityWarning(null)} />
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
                      <div>
                        <div className="text-sm font-bold text-red-400/80 mb-1">Analysis Failed</div>
                        <div className="text-xs text-white/55 font-mono">{error}</div>
                      </div>
                      <Button onClick={handleReset} variant="outline" size="sm" className="ml-auto shrink-0 text-xs border-white/10" data-testid="button-try-again">Try Again</Button>
                    </div>
                  )}

                  {isRunActive && (
                    <>
                      {completedWithWarning && isFinished && (
                        <div className="glass-panel rounded-xl p-3 flex items-start gap-3 border-amber-500/15 mb-3" data-testid="panel-completed-with-warning">
                          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-300/80">
                            Analysis completed, but some verification steps encountered issues. Results may be less comprehensive than usual.
                          </div>
                        </div>
                      )}
                      {/* ── Engine Chamber — visible only during/after execution ── */}
                      {(runState === "running" || runState === "failed" || isFinished) && (
                        <div ref={inlineEngineRef} className="flex gap-4 items-start animate-fade-up relative" data-testid="panel-circular-engine" id="resonance-wheel"
                          style={{ marginBottom: 0 }}>

                          {/* Cone engine — center */}
                          <div className="flex flex-col items-center flex-1"
                            style={{ background: "radial-gradient(ellipse at 50% 55%, rgba(0,229,255,0.04) 0%, transparent 65%)" }}>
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
                            {/* Stop button — below the cone on all screens */}
                            {runState === "running" && !isFinished && (
                              <div className="flex justify-center mt-3">
                                <button
                                  onClick={() => setShowStopConfirm(true)}
                                  disabled={stopping}
                                  data-testid="button-stop-run"
                                  className="flex items-center gap-1.5 px-3 py-1 rounded-sm transition-colors font-mono text-[11px] uppercase tracking-widest"
                                  style={{ color: "rgba(220,38,38,0.65)", border: "1px solid rgba(220,38,38,0.22)" }}
                                  onMouseEnter={e => { e.currentTarget.style.color = "rgba(220,38,38,0.92)"; e.currentTarget.style.borderColor = "rgba(220,38,38,0.45)"; }}
                                  onMouseLeave={e => { e.currentTarget.style.color = "rgba(220,38,38,0.65)"; e.currentTarget.style.borderColor = "rgba(220,38,38,0.22)"; }}
                                >
                                  <Square className="w-2.5 h-2.5" />
                                  {stopping ? "Stopping…" : "Stop"}
                                </button>
                              </div>
                            )}
                          </div>

                          {/* PROCESSING TIERS — right panel, md+ only */}
                          {engineTiers.length > 0 && (
                            <div className="hidden md:flex flex-col gap-1 shrink-0 pt-6" style={{ width: 176 }}>
                              <div className="flex items-center gap-2 mb-2">
                                <div className="flex-1 h-px" style={{ background: "rgba(207,164,92,0.15)" }} />
                                <span className="font-mono text-[9px] uppercase tracking-[0.22em] whitespace-nowrap" style={{ color: "rgba(207,164,92,0.50)" }}>
                                  Processing Tiers
                                </span>
                                <div className="flex-1 h-px" style={{ background: "rgba(207,164,92,0.15)" }} />
                              </div>
                              {engineTiers.map((tier, i) => {
                                const isActive   = tier.state === "active";
                                const isComplete = tier.state === "complete";
                                const isHardlock = tier.state === "hardlock";
                                const isRetry    = tier.state === "retry";
                                const icon = isComplete ? "✓" : isHardlock ? "✕" : isRetry ? "⟳" : isActive ? "●" : "○";
                                const statusColor = isHardlock ? "#dc2626" : isRetry ? "#f59e0b" : isComplete ? tier.color : isActive ? tier.color : "rgba(255,255,255,0.20)";
                                const pct = Math.round(tier.progress * 100);
                                return (
                                  <div
                                    key={i}
                                    data-testid={`tier-row-${i}`}
                                    className="flex items-center gap-2 px-2 py-1.5 rounded-sm transition-colors duration-150"
                                    style={{
                                      background: isActive ? "rgba(0,0,0,0.35)" : "transparent",
                                      border: `1px solid ${isActive ? `${tier.color}22` : "transparent"}`,
                                    }}
                                  >
                                    <span className="font-mono text-[9px] shrink-0 w-4 text-right" style={{ color: "rgba(255,255,255,0.22)" }}>
                                      {i + 1}
                                    </span>
                                    <span className="text-[11px] shrink-0" style={{ color: statusColor }}>{icon}</span>
                                    <span className="font-mono text-[10px] flex-1 truncate" style={{ color: isActive ? tier.color : isComplete ? "rgba(255,255,255,0.65)" : "rgba(255,255,255,0.30)" }}>
                                      {tier.label}
                                    </span>
                                    {pct > 0 && (
                                      <span className="font-mono text-[9px] shrink-0" style={{ color: isComplete ? tier.color : "rgba(255,255,255,0.28)" }}>
                                        {pct}%
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                      {/* Progress bar (sr/test ref, visually handled by AnalysisSpine rail) */}
                      {runState === "running" && (
                        <div
                          data-testid="progress-bar"
                          aria-hidden="true"
                          style={{
                            position: "absolute", height: 0, width: 0, overflow: "hidden",
                            pointerEvents: "none",
                          }}
                        />
                      )}

                      {runState === "hardlocked" && (
                        <HardlockPanel hardlockReason={status?.hardlockReason ?? null} isAdmin={isAdmin} />
                      )}

                      {/* ── Result Tabs — visible when run is active or finished ── */}
                      {isRunActive && (() => {
                        const hasDiffContent = isFinished && !!status?.standardOutput && !!status?.protocolOutput;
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
                                    touchAction: "manipulation",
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
                          {/* AnalysisInProgressPanel: only shown post-run (during run the AnalysisSpine right rail handles this) */}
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
                          {(runState === "running" || analysisPanelLocked) && pollWarning && (
                            <div data-testid="poll-warning-banner" className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200">
                              {pollWarning}
                            </div>
                          )}
                          <ComparisonPanels status={status} runState={runState} elapsedSeconds={elapsedSeconds} sessionId={sessionId} isAdmin={isAdmin} activeTab={isFinished ? resultTab : undefined} etaSecs={etaSecs} onInteractionSignal={handleInteractionSignal} interactionSignal={interactionSignal} showInteraction={executionMode === "analyze"} synthesizing={synthesizing} userInput={input} />
                        </div>
                      ) : (
                        <ComparisonPanels status={status} runState={runState} elapsedSeconds={elapsedSeconds} sessionId={sessionId} isAdmin={isAdmin} activeTab={isFinished ? resultTab : undefined} etaSecs={etaSecs} onInteractionSignal={handleInteractionSignal} interactionSignal={interactionSignal} showInteraction={executionMode === "analyze"} synthesizing={synthesizing} userInput={input} />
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
                            completedCount={status.completedCount}
                            routePhaseCount={status.routePhaseCount}
                            totalRetries={status.totalRetries}
                            status={status.status}
                            mode={isAdmin ? "Admin" : "Standard"}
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
                            <div className="glass-panel rounded-xl p-4 flex items-center justify-between gap-3" style={{ borderColor: "rgba(0,229,255,0.10)" }} data-testid="widget-feedback-prompt">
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
                <RuntimeOverviewSection onGoToExecution={() => {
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
        <PublicMobileBottomNav activeSection={activeSection} onSelect={(s) => {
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

      <KeyboardShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <PhaseDetailPanel
        open={phaseDetailOpen}
        onClose={() => setPhaseDetailOpen(false)}
        phaseTimeline={enginePhaseTimeline}
        runState={runState}
      />


      {isRunActive && (() => {
        const cogSz = execEngineSize >= 340 ? 110 : 96;
        const COG_BOTTOM_SAFE = 80;
        const defaultX = typeof window !== "undefined" ? window.innerWidth - cogSz - 24 : 260;
        const defaultY = typeof window !== "undefined" ? window.innerHeight - cogSz - COG_BOTTOM_SAFE - 60 : 400;
        const pos = thumbPos ?? { x: defaultX, y: defaultY };
        return (
          <div
            data-testid="button-floating-engine-thumb"
            style={{
              position: "fixed",
              left: pos.x,
              top: pos.y,
              zIndex: 50,
              touchAction: "none",
              userSelect: "none",
              cursor: thumbDragging ? "grabbing" : "grab",
              animation: thumbPos ? undefined : "thumbFadeIn 0.35s ease forwards",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              thumbDragStart.current = { px: e.clientX, py: e.clientY, ox: pos.x, oy: pos.y };
              setThumbDragging(true);
            }}
            onPointerMove={(e) => {
              if (!thumbDragging || !thumbDragStart.current) return;
              const dx = e.clientX - thumbDragStart.current.px;
              const dy = e.clientY - thumbDragStart.current.py;
              const newX = Math.max(4, Math.min(window.innerWidth - cogSz - 4, thumbDragStart.current.ox + dx));
              const newY = Math.max(4, Math.min(window.innerHeight - cogSz - COG_BOTTOM_SAFE, thumbDragStart.current.oy + dy));
              setThumbPos({ x: newX, y: newY });
            }}
            onPointerUp={(e) => {
              e.currentTarget.releasePointerCapture(e.pointerId);
              const dragStart = thumbDragStart.current;
              const wasDrag = dragStart &&
                (Math.abs(e.clientX - dragStart.px) > 4 || Math.abs(e.clientY - dragStart.py) > 4);
              thumbDragStart.current = null;
              setThumbDragging(false);
              if (!wasDrag) {
                setPhaseDetailOpen(true);
              } else if (dragStart) {
                const dx = e.clientX - dragStart.px;
                const dy = e.clientY - dragStart.py;
                const finalX = Math.max(4, Math.min(window.innerWidth - cogSz - 4, dragStart.ox + dx));
                const finalY = Math.max(4, Math.min(window.innerHeight - cogSz - COG_BOTTOM_SAFE, dragStart.oy + dy));
                try { sessionStorage.setItem("resonance_thumb_pos", JSON.stringify({ x: finalX, y: finalY })); } catch { /* ignore */ }
              }
            }}
            onPointerCancel={() => { thumbDragStart.current = null; setThumbDragging(false); }}
            aria-label="Open engine phase details"
            title="Drag to reposition · Click to view phases"
            role="button"
          >
            {(() => {
              const arcR = cogSz / 2 - 8;
              const circ = 2 * Math.PI * arcR;
              const prog = mainRoutePhaseCount > 0 ? Math.min(completedCount / mainRoutePhaseCount, 1) : 0;
              const dashOffset = circ * (1 - prog);
              const cx = cogSz / 2;
              const isComplete = runState === "completed" || runState === "completed_with_errors";
              const arcColor = isComplete ? "rgba(0,229,255,0.55)" : "rgba(0,229,255,0.92)";
              const elapsedLabel = elapsedSeconds > 0 ? fmtTimeThumb(elapsedSeconds) : "--:--";
              const etaLabel = synthesizing ? "Synthesizing"
                : isComplete ? "Done"
                : etaSecs === "calculating" ? "Calculating…"
                : etaSecs === "imminent" ? "Any moment…"
                : typeof etaSecs === "number" && etaSecs > 5 ? `~${fmtTimeThumb(Math.round(etaSecs))} left`
                : null;
              return (
                <svg
                  width={cogSz}
                  height={cogSz}
                  style={{
                    borderRadius: "50%",
                    background: "radial-gradient(circle at 50% 50%, rgba(0,229,255,0.06) 0%, rgba(8,11,16,0.93) 70%)",
                    backdropFilter: "blur(18px)",
                    WebkitBackdropFilter: "blur(18px)",
                    border: "1px solid rgba(0,229,255,0.18)",
                    boxShadow: "0 0 12px rgba(0,229,255,0.12), 0 4px 20px rgba(0,0,0,0.55)",
                    display: "block",
                    flexShrink: 0,
                  }}
                  data-testid="svg-thumb-progress"
                >
                  <circle cx={cx} cy={cx} r={arcR} fill="none" stroke="rgba(0,229,255,0.10)" strokeWidth={3.5} />
                  <circle
                    cx={cx} cy={cx} r={arcR}
                    fill="none"
                    stroke={arcColor}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                    strokeDasharray={`${circ} ${circ}`}
                    strokeDashoffset={dashOffset}
                    transform={`rotate(-90 ${cx} ${cx})`}
                    style={{ transition: "stroke-dashoffset 0.9s ease", filter: "drop-shadow(0 0 4px rgba(0,229,255,0.55))" }}
                  />
                  <text
                    x={cx} y={etaLabel ? cx - 2 : cx + 5}
                    textAnchor="middle"
                    fontFamily="'Courier New', monospace"
                    fontSize={cogSz >= 110 ? 14 : 12}
                    fontWeight="bold"
                    fill="rgba(0,229,255,0.95)"
                    style={{ textShadow: "0 0 8px rgba(0,229,255,0.7)" }}
                    data-testid="text-thumb-elapsed"
                  >
                    {elapsedLabel}
                  </text>
                  {etaLabel && (
                    <text
                      x={cx} y={cx + 13}
                      textAnchor="middle"
                      fontFamily="'Courier New', monospace"
                      fontSize={cogSz >= 110 ? 8 : 7}
                      fill="rgba(0,229,255,0.55)"
                      data-testid="text-floating-thumb-eta"
                    >
                      {etaLabel}
                    </text>
                  )}
                </svg>
              );
            })()}
          </div>
        );
      })()}
    </SidebarProvider>
  );
}
