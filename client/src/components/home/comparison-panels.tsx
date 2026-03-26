import { useState, useRef, useEffect, useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Shield, Lock, Loader2, CheckCircle2, AlertTriangle, ImageIcon, FileText, RefreshCw, ChevronRight, ScrollText, X } from "lucide-react";
import { DiffPanel } from "@/components/diff-panel";
import { PHASE_INFO } from "@shared/constants";
import { PhaseBreakdownSection } from "./phase-components";
import { StructureStreamPanel } from "./live-structure-stream";
import type { PublicStatus, RunState, PhaseTimelineEntry, ResultTab, StructureInteractionSignal } from "./types";
import { TOTAL_PHASES } from "./types";

export function ComparisonPanels({ status, runState, elapsedSeconds, sessionId, isAdmin, activeTab, etaSecs, onInteractionSignal, interactionSignal, showInteraction }: {
  status: PublicStatus | null; runState: RunState; elapsedSeconds: number; sessionId: number | null; isAdmin?: boolean; activeTab?: ResultTab; etaSecs: number | null;
  onInteractionSignal?: (signal: StructureInteractionSignal) => void;
  interactionSignal?: StructureInteractionSignal | null;
  showInteraction?: boolean;
}) {
  const [generatedImage, setGeneratedImage] = useState<{ imageBase64: string; prompt: string } | null>(null);
  const [showIpModal, setShowIpModal] = useState(false);
  const [ipDocument, setIpDocument] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"baseline" | "protocol">("baseline");

  const generateVisualMutation = useMutation({
    mutationFn: async (force: boolean = false) => {
      const url = `/api/sessions/${sessionId}/generate-visual${force ? "?force=true" : ""}`;
      const res = await apiRequest("POST", url);
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedImage({ imageBase64: data.imageBase64, prompt: data.prompt });
    },
  });

  const ipProtectionMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/ip-protection`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch IP document");
      return res.json();
    },
    onSuccess: (data) => {
      setIpDocument(data.document);
      setShowIpModal(true);
    },
  });


  const completedCount = status?.completedCount ?? 0;
  const routePhaseCount = status?.routePhaseCount ?? TOTAL_PHASES;
  const synthesizing = !!status?.synthesisInProgress;
  const hasProgressiveOutput = !!status?.protocolOutput && !status?.protocolComplete && !synthesizing && runState !== "hardlocked";

  const timeEstimate = useMemo(() => {
    if (routePhaseCount <= 6) return "~15\u201345 seconds";
    if (routePhaseCount <= 12) return "~2\u20135 minutes";
    return "~3\u20138 minutes";
  }, [routePhaseCount]);

  const stageLabel = useMemo(() => {
    if (synthesizing) return "Synthesizing final answer";
    if (completedCount < 1) return "Initializing analysis";
    const pct = completedCount / Math.max(routePhaseCount, 1);
    if (pct < 0.35) return "Analyzing";
    if (pct < 0.7) return "Validating";
    return "Final checks";
  }, [completedCount, routePhaseCount, synthesizing]);

  const fmtTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
  };

  const smoothProgress = useMemo(() => {
    if (routePhaseCount <= 0) return 0;
    if (runState !== "running") return completedCount / routePhaseCount;
    return Math.min((completedCount + 0.5) / routePhaseCount, 1);
  }, [completedCount, routePhaseCount, runState]);

  const displayedRevealRef = useRef(0);
  const revealAnimRef = useRef<number | null>(null);
  const [displayedRevealCount, setDisplayedRevealCount] = useState(0);
  const prevRunStateRef = useRef(runState);

  useEffect(() => {
    if (prevRunStateRef.current !== "running" && runState === "running") {
      displayedRevealRef.current = 0;
      setDisplayedRevealCount(0);
    }
    prevRunStateRef.current = runState;
  }, [runState]);

  const fullStandardWords = useMemo(() => {
    const full = status?.standardOutput ?? null;
    if (!full) return null;
    return full.split(/(\s+)/);
  }, [status?.standardOutput]);

  const standardLoading = status?.standardLoading;

  useEffect(() => {
    if (revealAnimRef.current) { cancelAnimationFrame(revealAnimRef.current); revealAnimRef.current = null; }

    if (!fullStandardWords) return;

    if (runState !== "running") {
      displayedRevealRef.current = fullStandardWords.length;
      setDisplayedRevealCount(fullStandardWords.length);
      return;
    }

    if (standardLoading) return;

    const totalTokens = fullStandardWords.length;
    const wordCount = fullStandardWords.filter(t => t.trim().length > 0).length;

    if (wordCount < 100) {
      displayedRevealRef.current = totalTokens;
      setDisplayedRevealCount(totalTokens);
      return;
    }

    const wordsPerSecond = wordCount < 300 ? 80 : 25;
    const tokensPerWord = totalTokens / Math.max(wordCount, 1);
    const tokensPerSecond = wordsPerSecond * tokensPerWord;

    let lastTime = 0;
    const animate = (time: number) => {
      if (!lastTime) lastTime = time;
      const delta = time - lastTime;
      lastTime = time;

      const current = displayedRevealRef.current;
      if (current < totalTokens) {
        const increment = Math.max(1, Math.floor((delta / 1000) * tokensPerSecond));
        const next = Math.min(current + increment, totalTokens);
        displayedRevealRef.current = next;
        setDisplayedRevealCount(next);
        revealAnimRef.current = requestAnimationFrame(animate);
      } else {
        revealAnimRef.current = null;
      }
    };
    revealAnimRef.current = requestAnimationFrame(animate);
    return () => { if (revealAnimRef.current) { cancelAnimationFrame(revealAnimRef.current); revealAnimRef.current = null; } };
  }, [runState, fullStandardWords, standardLoading]);

  const revealedStandardOutput = useMemo(() => {
    if (!fullStandardWords) return null;
    if (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") {
      return fullStandardWords.join("");
    }
    if (runState === "running") {
      return fullStandardWords.slice(0, displayedRevealCount).join("") || null;
    }
    return fullStandardWords.join("");
  }, [fullStandardWords, runState, displayedRevealCount]);

  const isTerminal = runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap";
  const showSection = (tab: ResultTab) => !activeTab || activeTab === tab;

  const baselinePanel = (
    <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
      style={{
        background: "rgba(10,12,18,0.65)",
        border: `1px solid ${runState === "running" ? "rgba(0,229,255,0.18)" : "rgba(255,255,255,0.06)"}`,
        boxShadow: runState === "running" ? "0 0 20px rgba(0,229,255,0.04)" : "none",
      }}
      data-testid="panel-standard-ai">
      <div className="px-3 py-2 border-b flex flex-col gap-0.5 shrink-0"
        style={{ borderColor: runState === "running" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.04)", background: "rgba(0,0,0,0.15)" }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full transition-all duration-500 ${runState === "running" ? "animate-pulse" : ""}`}
              style={{ background: runState === "running" ? "rgba(0,229,255,0.88)" : "rgba(255,255,255,0.15)" }} />
            <span className="text-sm font-semibold tracking-wide" style={{ color: runState === "running" ? "rgba(0,229,255,0.90)" : "rgba(255,255,255,0.50)" }}>Standard AI First-Pass</span>
          </div>
          {runState === "running" ? (
            <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
              style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.92)" }}>
              <Loader2 className="w-2 h-2 animate-spin" />STREAMING
            </span>
          ) : (
            <span className="text-[12px] font-mono px-1.5 py-0.5 rounded" style={{ color: "rgba(255,255,255,0.18)", border: "1px solid rgba(255,255,255,0.06)" }}>BASELINE</span>
          )}
        </div>
        <span className="text-[10px] font-mono leading-tight pl-3.5" style={{ color: "rgba(255,255,255,0.30)" }}>
          {isTerminal ? "Immediate single-pass response, shown for comparison." : "This first-pass answer appears early so you can compare it to the protocol\u2019s final result."}
        </span>
      </div>
        <div className="flex-1 p-3 min-h-[120px] flex flex-col overflow-auto" style={{ maxHeight: "600px" }}>
          {status?.standardError && !status?.standardOutput ? (
            <div className="flex items-center gap-2 text-xs text-white/55 m-auto font-mono">
              <span className="opacity-60">{status.standardError}</span>
            </div>
          ) : status?.standardLoading ? (
            <div className="flex items-center gap-2 text-[12px] text-white/55 m-auto font-mono">
              <Loader2 className="w-3 h-3 animate-spin" />Generating...
            </div>
          ) : revealedStandardOutput ? (
            <>
              <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1">
                {revealedStandardOutput}
                {runState === "running" && revealedStandardOutput !== status?.standardOutput && (
                  <span className="animate-pulse text-white/50">▋</span>
                )}
              </pre>
              {runState === "running" && !synthesizing && (
                <div className="mt-2 pt-2 text-[10px] font-mono" style={{ borderTop: "1px solid rgba(255,255,255,0.04)", color: "rgba(0,229,255,0.50)" }}>
                  The protocol is still building the validated final answer.
                </div>
              )}
            </>
          ) : runState === "running" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.95)" }} />
              <span className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.88)" }}>
                {completedCount < 1 ? "Generating..." : "Processing..."}
              </span>
              <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                <div className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${Math.max(5, smoothProgress * 100)}%`, background: "rgba(0,229,255,0.88)" }} />
              </div>
            </div>
          ) : isTerminal ? (
            <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/50">
              Standard AI output was not available for this session.
            </div>
          ) : (
            <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">Awaiting input...</div>
          )}
        </div>
        <div className="px-3 pb-2.5 flex items-center gap-2">
          {[["Speed", "Fast"], ["Structure", "None"], ["Validation", "None"]].map(([l, v]) => (
            <div key={l} className="flex-1 py-1 rounded text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}>
              <div className="text-[12px] font-mono text-white/55 uppercase tracking-wider">{l}</div>
              <div className="text-[12px] font-mono text-white/60 font-semibold">{v}</div>
            </div>
          ))}
        </div>
      </div>
  );

  const protocolPanel = (
      <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
        style={{
          background: runState === "hardlocked" ? "rgba(30,8,8,0.5)" : runState === "knowledge_gap" ? "rgba(30,20,0,0.5)" : "rgba(10,12,18,0.65)",
          border: `1px solid ${runState === "hardlocked" ? "rgba(239,68,68,0.18)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.22)" : runState === "completed" ? "rgba(0,229,255,0.88)" : synthesizing ? "rgba(0,229,255,0.45)" : "rgba(0,229,255,0.10)"}`,
          boxShadow: runState === "completed" ? "0 0 24px rgba(0,229,255,0.08)" : runState === "hardlocked" ? "0 0 24px rgba(239,68,68,0.04)" : runState === "knowledge_gap" ? "0 0 24px rgba(245,158,11,0.04)" : synthesizing ? "0 0 20px rgba(0,229,255,0.05)" : "none",
        }}
        data-testid="panel-resonance">
        <div className="px-3 py-2 border-b flex items-center justify-between shrink-0"
          style={{
            borderColor: runState === "hardlocked" ? "rgba(239,68,68,0.12)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.12)" : "rgba(0,229,255,0.08)",
            background: runState === "hardlocked" ? "rgba(30,8,8,0.3)" : runState === "knowledge_gap" ? "rgba(30,20,0,0.3)" : "rgba(0,229,255,0.03)",
          }}>
          <div className="flex items-center gap-2">
            <Shield className="w-3 h-3" style={{ color: runState === "hardlocked" ? "rgba(239,68,68,0.65)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.65)" : "rgba(0,229,255,0.88)" }} />
            <span className="font-orbitron text-sm tracking-wider" style={{ color: runState === "hardlocked" ? "rgba(239,68,68,0.7)" : runState === "knowledge_gap" ? "rgba(245,158,11,0.7)" : "rgba(0,229,255,0.88)" }}>
              {!isAdmin && status?.protocolComplete ? "Protocol Complete" : "Deep Analysis"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {runState === "hardlocked" && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "rgba(239,68,68,0.75)" }}>
                <Lock className="w-2 h-2" />LOCKED
              </span>
            )}
            {runState === "knowledge_gap" && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.85)" }}
                data-testid="badge-knowledge-gap">
                <AlertTriangle className="w-2 h-2" />KNOWLEDGE GAP
              </span>
            )}
            {status?.protocolComplete && (() => {
              const s = status?.integrityScore ?? 0;
              const qualityPassed = status?.qualityGatePassed ?? (s >= 70);
              const tier = qualityPassed ? "certified" : s >= 50 ? "provisional" : "review";
              const cfg = tier === "certified"
                ? { bg: "rgba(0,229,255,0.10)", border: "rgba(0,229,255,0.38)", color: "rgba(0,229,255,0.92)", label: "CERTIFIED" }
                : tier === "provisional"
                ? { bg: "rgba(250,204,21,0.10)", border: "rgba(250,204,21,0.38)", color: "rgba(250,204,21,0.85)", label: "PROVISIONAL" }
                : { bg: "rgba(255,191,0,0.10)", border: "rgba(255,191,0,0.30)", color: "rgba(255,191,0,0.70)", label: "COMPLETED — NEEDS REVIEW" };
              return (
                <span className="inline-flex items-center gap-1 text-[12px] font-mono font-bold px-1.5 py-0.5 rounded"
                  style={{ background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color }}>
                  {tier === "certified" ? <CheckCircle2 className="w-2 h-2" /> : tier === "provisional" ? <AlertTriangle className="w-2 h-2" /> : <Lock className="w-2 h-2" />}{cfg.label}
                </span>
              );
            })()}
            {synthesizing && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded animate-pulse"
                style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.30)", color: "rgba(0,229,255,0.92)" }}
                data-testid="badge-synthesizing">
                <Loader2 className="w-2 h-2 animate-spin" />SYNTHESIZING
              </span>
            )}
            {runState === "running" && !synthesizing && !hasProgressiveOutput && (
              <span className="inline-flex items-center gap-1 text-[12px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                <Loader2 className="w-2 h-2 animate-spin" />{stageLabel.toUpperCase()}
              </span>
            )}
            {runState === "running" && !synthesizing && hasProgressiveOutput && (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-mono px-1.5 py-0.5 rounded"
                style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.88)" }}>
                {completedCount}/{routePhaseCount}
                {elapsedSeconds > 0 && <span className="opacity-50">{fmtTime(elapsedSeconds)}</span>}
              </span>
            )}
          </div>
        </div>
        <div className="flex-1 p-3 min-h-[120px] flex flex-col overflow-auto" style={{ maxHeight: "600px" }}>
          {runState === "knowledge_gap" ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-4">
              <AlertTriangle className="w-6 h-6" style={{ color: "rgba(245,158,11,0.6)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(245,158,11,0.7)" }}>Knowledge Gap Detected</span>
              <span className="text-[12px] font-mono max-w-full sm:max-w-[300px] leading-relaxed" style={{ color: "rgba(245,158,11,0.45)" }}>
                The AI model does not have sufficient training data on this subject. This is not a content violation. The model simply lacks information about this topic.
              </span>
              {status?.standardOutput && (
                <div className="mt-2 w-full text-left rounded-lg p-3" style={{ background: "rgba(245,158,11,0.04)", border: "1px solid rgba(245,158,11,0.12)" }}>
                  <span className="text-[12px] font-mono font-bold block mb-1.5" style={{ color: "rgba(245,158,11,0.5)" }}>MODEL RESPONSE</span>
                  <pre className="text-[12px] font-mono whitespace-pre-wrap break-words leading-relaxed" style={{ color: "rgba(255,255,255,0.55)" }}>{status.standardOutput}</pre>
                </div>
              )}
            </div>
          ) : runState === "hardlocked" && !status?.protocolOutput && !isAdmin && status?.standardOutput ? (
            <div className="flex flex-col flex-1 gap-2">
              <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.standardOutput}</pre>
              <div className="rounded-lg px-2.5 py-1.5 flex items-center gap-2 mt-1" style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.10)" }}>
                <AlertTriangle className="w-3 h-3 shrink-0" style={{ color: "rgba(239,68,68,0.4)" }} />
                <span className="text-[12px] font-mono" style={{ color: "rgba(239,68,68,0.45)" }}>Unvalidated: review did not complete</span>
              </div>
            </div>
          ) : runState === "hardlocked" && !status?.protocolOutput ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
              <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.5)" }} />
              <span className="text-[12px] font-mono font-bold" style={{ color: "rgba(239,68,68,0.6)" }}>Content Rejected</span>
              <span className="text-[12px] text-white/50 font-mono max-w-full sm:max-w-[260px]">This submission could not be cleared for output.</span>
            </div>
          ) : synthesizing ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center px-4" data-testid="synthesis-placeholder">
              <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.20)" }}>
                <Loader2 className="w-5 h-5 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
              </div>
              <span className="text-[13px] font-semibold tracking-wide" style={{ color: "rgba(0,229,255,0.92)" }}>
                Synthesizing Final Analysis
              </span>
              <span className="text-[11px] font-mono max-w-[320px] leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }}>
                Multi-phase reasoning is complete. The system is now compiling the validated final answer.
              </span>
              <div className="flex flex-col gap-1.5 mt-1">
                {[
                  ["Reasoning complete", true],
                  ["Integrity check complete", true],
                  ["Final synthesis in progress", false],
                ].map(([label, done]) => (
                  <div key={label as string} className="flex items-center gap-2 text-[11px] font-mono" style={{ color: done ? "rgba(0,229,255,0.65)" : "rgba(0,229,255,0.90)" }}>
                    {done ? <CheckCircle2 className="w-3 h-3" /> : <Loader2 className="w-3 h-3 animate-spin" />}
                    {label as string}
                  </div>
                ))}
              </div>
              <span className="text-[10px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.25)" }}>
                Usually under 1 minute. The result will appear automatically.
              </span>
            </div>
          ) : status?.protocolComplete && status?.protocolOutput ? (
            <>
              <div className="mb-3 px-3 py-2 rounded-lg flex items-center gap-2" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }} data-testid="completion-banner">
                <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.90)" }} />
                <div>
                  <span className="text-[12px] font-semibold" style={{ color: "rgba(0,229,255,0.92)" }}>Final analysis ready</span>
                  <span className="text-[10px] font-mono ml-2" style={{ color: "rgba(255,255,255,0.35)" }}>
                    Compared against the standard single-pass baseline.
                  </span>
                </div>
              </div>
              <pre className="text-[12.5px] font-mono text-white/75 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.protocolOutput}</pre>
            </>
          ) : status?.protocolOutput ? (
            <>
              <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1">{status.protocolOutput}</pre>
              {hasProgressiveOutput && (
                <div className="mt-2 pt-2 flex items-center justify-between gap-2 text-[12px] font-mono" style={{ borderTop: "1px solid rgba(0,229,255,0.06)", color: "rgba(0,229,255,0.88)" }}>
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" style={{ color: "rgba(0,229,255,0.92)" }} />
                    {completedCount}/{routePhaseCount} · {stageLabel.toLowerCase()}
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {elapsedSeconds > 0 && <span className="text-white/55">{fmtTime(elapsedSeconds)} elapsed</span>}
                    {etaSecs !== null && etaSecs > 5 && <span style={{ color: "rgba(0,229,255,0.38)" }}>~{fmtTime(etaSecs)} left</span>}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col flex-1 gap-3">
              <div className="flex items-center gap-3 mb-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: "rgba(0,229,255,0.90)" }} />
                <span className="text-[12px] font-mono font-semibold" style={{ color: "rgba(0,229,255,0.92)" }}>
                  {stageLabel}
                </span>
                <div className="flex items-center gap-2 ml-auto text-[11px] font-mono">
                  {elapsedSeconds > 0 && <span style={{ color: "rgba(255,255,255,0.35)" }}>{fmtTime(elapsedSeconds)}</span>}
                  {etaSecs !== null && etaSecs > 5 && <span style={{ color: "rgba(0,229,255,0.35)" }}>~{fmtTime(etaSecs)}</span>}
                </div>
              </div>
              <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}>
                <div className="h-full rounded-full transition-all duration-700"
                  data-testid="progress-bar"
                  style={{ width: `${smoothProgress * 100}%`, background: "rgba(0,229,255,0.90)" }} />
              </div>
              {(status?.structureBlocks && status.structureBlocks.length > 0) ? (
                <div className="flex-1 mt-1">
                  <StructureStreamPanel
                    blocks={status.structureBlocks}
                    isRunning={runState === "running"}
                    completedCount={completedCount}
                    totalPhases={routePhaseCount}
                    onInteractionSignal={onInteractionSignal}
                    interactionSignal={interactionSignal}
                    showInteraction={showInteraction}
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center flex-1 gap-2 pt-2">
                  <span className="text-[10px] font-mono text-center max-w-[280px] leading-relaxed" style={{ color: "rgba(255,255,255,0.25)" }}>
                    Deep analysis in progress · Estimated: {timeEstimate}
                  </span>
                  <span className="text-[10px] font-mono text-center max-w-[300px] leading-relaxed" style={{ color: "rgba(255,255,255,0.20)" }}>
                    The protocol validates, compares, and synthesizes rather than returning a first-pass draft.
                  </span>
                </div>
              )}
              {elapsedSeconds > 180 && (
                <span className="text-[10px] font-mono text-center max-w-[280px] leading-relaxed self-center" style={{ color: "rgba(255,255,255,0.30)" }}>
                  This analysis is taking longer due to complexity, but it is still progressing.
                </span>
              )}
            </div>
          )}
        </div>
        <div className="px-3 pb-2.5 flex items-center gap-2">
          {[["Validation", "Enforced"], ["Output", status?.protocolComplete ? "Verified" : "Pending"]].map(([l, v]) => (
            <div key={l} className="flex-1 py-1 rounded text-center" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.08)" }}>
              <div className="text-[12px] font-mono text-white/50 uppercase tracking-wider">{l}</div>
              <div className="text-[12px] font-mono font-semibold" style={{ color: runState === "completed" ? "rgba(0,229,255,0.88)" : runState === "hardlocked" ? "rgba(239,68,68,0.45)" : "rgba(0,229,255,0.88)" }}>{v}</div>
            </div>
          ))}
        </div>
      </div>
  );

  return (
    <div className="animate-fade-up space-y-3">
      {showSection("results") && (
        <>
          <div className="lg:hidden flex rounded-lg overflow-hidden mb-2" role="tablist" aria-label="Analysis view" style={{ border: "1px solid rgba(255,255,255,0.08)" }}>
            <button
              data-testid="tab-baseline"
              role="tab"
              aria-selected={mobileTab === "baseline"}
              aria-label="View standard AI baseline output"
              onClick={() => setMobileTab("baseline")}
              className="flex-1 py-3 min-h-[44px] text-[12px] font-mono font-semibold tracking-wide text-center transition-colors"
              style={{
                background: mobileTab === "baseline" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.02)",
                color: mobileTab === "baseline" ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.55)",
                borderRight: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              FIRST-PASS
            </button>
            <button
              data-testid="tab-protocol"
              role="tab"
              aria-selected={mobileTab === "protocol"}
              aria-label="View deep analysis protocol output"
              onClick={() => setMobileTab("protocol")}
              className="flex-1 py-3 min-h-[44px] text-[12px] font-mono font-semibold tracking-wide text-center transition-colors"
              style={{
                background: mobileTab === "protocol" ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.02)",
                color: mobileTab === "protocol" ? "rgba(0,229,255,0.92)" : "rgba(255,255,255,0.55)",
              }}
            >
              {synthesizing ? "SYNTHESIZING..." : status?.protocolComplete ? "COMPLETE" : "DEEP ANALYSIS"}
            </button>
          </div>

          <div className="hidden lg:grid lg:grid-cols-2 gap-3" style={{ alignItems: "stretch" }}>
            {baselinePanel}
            {protocolPanel}
          </div>

          <div className="lg:hidden">
            {mobileTab === "baseline" ? baselinePanel : protocolPanel}
          </div>
        </>
      )}

      {showSection("results") && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && (() => {
        const s = status?.integrityScore ?? 0;
        const qualityPassed = status?.qualityGatePassed ?? (s >= 70);
        const tier = status?.certificationTier || (runState === "completed" && qualityPassed ? "certified" : s >= 50 ? "provisional" : "review_required");
        const sealConfig = tier === "certified"
          ? { border: "rgba(0,229,255,0.92)", bg: "rgba(0,229,255,0.05)", shadow: "0 0 30px rgba(0,229,255,0.10)", icon: <Shield className="w-6 h-6" style={{ color: "rgba(0,229,255,0.92)" }} />, label: "CERTIFIED", labelColor: "rgba(0,229,255,0.95)" }
          : tier === "provisional"
          ? { border: "rgba(250,204,21,0.60)", bg: "rgba(250,204,21,0.05)", shadow: "0 0 30px rgba(250,204,21,0.08)", icon: <AlertTriangle className="w-6 h-6" style={{ color: "rgba(250,204,21,0.70)" }} />, label: "PROVISIONAL", labelColor: "rgba(250,204,21,0.85)" }
          : runState === "completed"
          ? { border: "rgba(255,191,0,0.40)", bg: "rgba(255,191,0,0.05)", shadow: "0 0 30px rgba(255,191,0,0.08)", icon: <AlertTriangle className="w-6 h-6" style={{ color: "rgba(255,191,0,0.60)" }} />, label: "COMPLETED — NEEDS REVIEW", labelColor: "rgba(255,191,0,0.80)" }
          : { border: "rgba(239,68,68,0.30)", bg: "rgba(239,68,68,0.05)", shadow: "0 0 30px rgba(239,68,68,0.08)", icon: <Lock className="w-6 h-6" style={{ color: "rgba(239,68,68,0.60)" }} />, label: "REVIEW REQUIRED", labelColor: "rgba(239,68,68,0.70)" };
        return (
          <div className="flex items-center justify-center gap-3 py-3" data-testid="certification-seal">
            <div className="w-14 h-14 rounded-full border flex items-center justify-center shrink-0"
              style={{ borderColor: sealConfig.border, background: sealConfig.bg, boxShadow: sealConfig.shadow }}>
              {sealConfig.icon}
            </div>
            <div>
              <div className="font-orbitron text-[12px] tracking-[0.25em] font-bold"
                style={{ color: sealConfig.labelColor }}>
                {sealConfig.label}
              </div>
              {status?.integrityScore != null && (
                <div className="text-[12px] font-mono mt-0.5" style={{ color: "rgba(255,255,255,0.55)" }}>
                  Integrity: {status.integrityScore}%
                </div>
              )}
              {tier === "provisional" && (
                <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(250,204,21,0.55)" }}>
                  Reduced confidence due to execution instability
                </div>
              )}
              {status?.proof?.runId && (
                <div className="text-[11px] font-mono mt-1" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="text-run-id">
                  Run ID: {status.proof.runId}
                </div>
              )}
              {status?.proof?.executionHash && (
                <div className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="text-verification-id">
                  Verify ID: {status.proof.executionHash.slice(0, 16)}...
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {showSection("results") && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && (
        <p className="text-[11px] text-center italic leading-relaxed px-4" style={{ color: "rgba(255,255,255,0.35)" }} data-testid="text-ai-disclaimer-home">
          This system is engineered for structured, high-confidence analysis with built-in validation layers. As with all AI systems, rare imperfections are possible, but safeguards are in place to minimize them.
        </p>
      )}

      {showSection("analysis") && runState === "completed" && status?.standardOutput && status?.protocolOutput && (
        <DiffPanel baseline={status.standardOutput} protocol={status.protocolOutput} sessionId={sessionId} isAdmin={isAdmin} />
      )}


      {showSection("actions") && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && sessionId && (
        <div className="flex gap-2" data-testid="results-actions">
          <button
            data-testid="button-export-report"
            onClick={() => {
              const proof = status?.proof;
              const timestamp = new Date().toISOString();
              const phaseLines: string[] = [];
              if (status?.phaseTimeline && Array.isArray(status.phaseTimeline)) {
                (status.phaseTimeline as PhaseTimelineEntry[]).forEach((p: PhaseTimelineEntry) => {
                  const stateLabel = p.retries > 0 && p.state === "complete" ? "CHECKED→PASS" : p.state === "hardlock" ? "PAUSED" : p.state.toUpperCase();
                  if (isAdmin) {
                    const info = PHASE_INFO[p.phaseNumber];
                    phaseLines.push(`  Step ${String(p.phaseNumber).padStart(2," ")}  ${(info?.name || "Unknown").padEnd(28)} ${stateLabel}${p.retries > 0 ? ` (${p.retries} checks)` : ""}`);
                  } else {
                    phaseLines.push(`  Step ${String(p.phaseNumber).padStart(2," ")}  ${"".padEnd(28)} ${stateLabel}${p.retries > 0 ? ` (${p.retries} checks)` : ""}`);
                  }
                });
              }
              const lines = [
                "╔══════════════════════════════════════════════════════════════╗",
                "║           RESONANCE - ANALYSIS REPORT                        ║",
                "╚══════════════════════════════════════════════════════════════╝",
                "",
                `Run ID:            ${proof?.runId || `RUN-${String(sessionId).padStart(5,"0")}`}`,
                `Session ID:        ${sessionId}`,
                `Version:           ${proof?.protocolVersion || "1.1"}`,
                `Provider/Model:    ${status?.provider || "openai"} / gpt-4o-mini`,
                `Report Generated:  ${timestamp}`,
                `Execution:         ${runState === "completed" ? "COMPLETE" : "INCOMPLETE"}`,
                "",
                "─── EXECUTION METRICS ────────────────────────────────────────",
                "",
                `Quality Score:     ${status?.integrityScore != null ? `${status.integrityScore}%` : "Pending"}`,
                `Steps Completed:   ${status?.completedCount ?? "?"}/${status?.routePhaseCount ?? "?"}`,
                ...(isAdmin
                  ? [`Quality Checks:    ${status?.totalRetries ?? 0}${(status?.externalConstraintRetries ?? 0) > 0 ? ` (${status?.externalConstraintRetries} external constraint, not penalized)` : ""}`]
                  : [`Validation Pass:   ${runState === "completed" ? "Complete" : "Incomplete, review required"}`]),
                "",
                "─── STEP SUMMARY ─────────────────────────────────────────────",
                "",
                ...(isAdmin
                  ? (phaseLines.length > 0 ? phaseLines : ["  [Step data unavailable]"])
                  : [runState === "completed"
                    ? "  Protocol execution: Complete. Verification hashes recorded."
                    : "  Protocol execution: Incomplete. Verification hashes may be partial."]),
                "",
                "─── VERIFICATION ─────────────────────────────────────────────",
                "",
                `Input Hash:        ${proof?.inputHash || "Pending"}`,
                `Verification ID:    ${proof?.executionHash || "Pending"}`,
                `Validation:        ${proof?.validationResult || "Pending"}`,
                "",
                "─── PROTOCOL OUTPUT ───────────────────────────────────────────",
                "",
                status?.protocolOutput || "[OUTPUT WITHHELD]",
                "",
                "──────────────────────────────────────────────────────────────",
                "Generated by RESONANCE Protocol Runtime Engine v1.1",
                "",
                "This system is engineered for structured, high-confidence",
                "analysis with built-in validation layers. As with all AI",
                "systems, rare imperfections are possible, but safeguards",
                "are in place to minimize them.",
                "──────────────────────────────────────────────────────────────",
              ];
              const blob = new Blob([lines.join("\n")], { type: "text/plain" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `resonance-report-${proof?.runId || sessionId}.txt`;
              a.style.display = "none";
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono transition-all duration-200 hover:opacity-80"
            style={{ background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.90)" }}
          >
            <FileText className="w-3.5 h-3.5" /> Export Report
          </button>
          <a
            href={`/session/${sessionId}/view`}
            data-testid="link-view-session"
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-mono transition-all duration-200 hover:opacity-80"
            style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.70)" }}
          >
            <ScrollText className="w-3.5 h-3.5" /> View Full Session
          </a>
        </div>
      )}

      {showSection("certification") && isAdmin && (runState === "completed" || runState === "hardlocked" || runState === "knowledge_gap") && status?.phaseTimeline && (
        <PhaseBreakdownSection phaseTimeline={status.phaseTimeline} />
      )}

      {showSection("actions") && isAdmin && runState === "completed" && sessionId && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              data-testid="button-generate-visual"
              onClick={() => {
                if (!generatedImage) generateVisualMutation.mutate(false);
              }}
              disabled={generateVisualMutation.isPending}
              className="flex-1 flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-violet-400/20 text-white/55 hover:text-white/75 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="flex items-center gap-2.5">
                {generateVisualMutation.isPending
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <ImageIcon className="w-4 h-4 group-hover:text-violet-400 transition-colors" />}
                <span className="text-xs font-mono">
                  {generateVisualMutation.isPending
                    ? "Generating symbolic visual…"
                    : generatedImage
                    ? "Visual Generated"
                    : "Generate Symbolic Visual"}
                </span>
              </div>
              {!generateVisualMutation.isPending && !generatedImage && (
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              )}
              {generatedImage && !generateVisualMutation.isPending && (
                <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.90)" }}>Ready</span>
              )}
            </button>
            {generateVisualMutation.isError && (
              <span className="text-xs font-mono text-red-400/60 self-center">Generation failed</span>
            )}
          </div>

          {generatedImage && (
            <div className="glass-panel rounded-xl overflow-hidden border border-violet-500/10">
              <img
                src={generatedImage.imageBase64}
                alt="Generated symbolic visual"
                className="w-full object-cover rounded-t-xl"
                data-testid="img-generated-visual"
              />
              <div className="px-4 py-2 bg-black/20 flex items-center justify-between gap-3">
                <span className="text-[12px] font-mono text-white/50 truncate">
                  {generatedImage.prompt.slice(0, 80)}…
                </span>
                <button
                  data-testid="button-regenerate-visual"
                  onClick={() => generateVisualMutation.mutate(true)}
                  disabled={generateVisualMutation.isPending}
                  className="shrink-0 flex items-center gap-1 text-[12px] font-mono text-white/55 hover:text-violet-400/70 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {generateVisualMutation.isPending
                    ? <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    : <RefreshCw className="w-2.5 h-2.5" />}
                  Regenerate
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showSection("actions") && isAdmin && runState === "completed" && sessionId && (
        <div>
          <button
            data-testid="button-ip-protection"
            onClick={() => {
              if (ipDocument) {
                setShowIpModal(true);
              } else {
                ipProtectionMutation.mutate();
              }
            }}
            disabled={ipProtectionMutation.isPending}
            className="w-full flex items-center justify-between px-5 py-3 rounded-xl glass-panel border-white/5 hover:border-amber-400/20 text-white/55 hover:text-white/75 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="flex items-center gap-2.5">
              {ipProtectionMutation.isPending
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <ScrollText className="w-4 h-4 group-hover:text-amber-400 transition-colors" />}
              <span className="text-xs font-mono">
                {ipProtectionMutation.isPending ? "Building IP Record…" : "IP Protection Document"}
              </span>
            </div>
            {!ipProtectionMutation.isPending && (
              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            )}
          </button>
          {ipProtectionMutation.isError && (
            <span className="text-xs font-mono text-red-400/60 ml-2">Failed to generate document</span>
          )}
        </div>
      )}

      {isAdmin && showIpModal && ipDocument && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          data-testid="modal-ip-protection"
        >
          <div className="relative w-full max-w-[min(42rem,calc(100vw-2rem))] max-h-[85vh] flex flex-col rounded-2xl glass-panel border border-amber-400/20 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/5 shrink-0">
              <div className="flex items-center gap-2.5">
                <ScrollText className="w-4 h-4 text-amber-400" />
                <span className="text-sm font-bold tracking-wider">Certified IP Record</span>
              </div>
              <button
                data-testid="button-close-ip-modal"
                onClick={() => setShowIpModal(false)}
                className="text-white/55 hover:text-white/75 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-y-auto p-5 text-[12px] font-mono text-white/65 whitespace-pre-wrap leading-relaxed">
              {ipDocument}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}