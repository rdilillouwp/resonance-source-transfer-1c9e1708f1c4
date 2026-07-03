import { Loader2, Shield, Lock, CheckCircle2, AlertCircle, ArrowLeftRight, Zap, AlertTriangle, KeyRound, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BaselineUnvalidatedWarning } from "@/components/baseline-warning";
import type { ComparisonGroupStatus, CrossModelSummary } from "./types";
import { PROVIDER_LIST, isTerminalRunState } from "./types";

export function MultiModelComparisonView({
  groupStatus, elapsedSeconds, crossModelSummary, onRequestSummary, summaryLoading,
}: {
  groupStatus: ComparisonGroupStatus | null;
  elapsedSeconds: number;
  crossModelSummary: CrossModelSummary | null;
  onRequestSummary: () => void;
  summaryLoading: boolean;
}) {
  if (!groupStatus) return null;

  const fmtTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
  };

  const getProviderLabel = (p: string) => PROVIDER_LIST.find(x => x.id === p)?.label ?? p;
  const allDone = groupStatus.allComplete;
  const completedOrDoneCount = groupStatus.sessions.filter(s => s.status !== "running").length;

  return (
    <div className="space-y-4 animate-fade-up" data-testid="panel-multimodel-comparison">
      <div className="flex items-center gap-3 px-1">
        <ArrowLeftRight className="w-4 h-4" style={{ color: "rgba(0,229,255,0.88)" }} />
        <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.88)" }}>
          Multi-Model Comparison · {completedOrDoneCount}/{groupStatus.sessions.length} complete
        </span>
        {!allDone && (
          <span className="text-[12px] font-mono text-white/50 ml-auto">{fmtTime(elapsedSeconds)} elapsed</span>
        )}
      </div>

      <div className={`grid gap-4 ${
        groupStatus.sessions.length === 1 ? "grid-cols-1 lg:grid-cols-2" :
        groupStatus.sessions.length === 2 ? "grid-cols-1 lg:grid-cols-2" :
        "grid-cols-1 lg:grid-cols-3"
      }`}>
        {groupStatus.sessions.map((session) => {
          const isRunning = session.status === "running";
          const isFailed = session.status === "failed";
          const isHardlocked = session.status === "hardlocked";
          const isCompleted = session.status === "completed";
          const isKnowledgeGap = session.status === "knowledge_gap";
          // Task #888 — terminal-state guard. Delegated to the canonical
          // isTerminalRunState() helper in ./types so every surface
          // (comparison-panels, multi-model card, AnalysisSpine) shares
          // the same definition of "the run is over." Once a session
          // reaches any terminal class, all in-flight progress chrome
          // (loaders, "Generating…" text, step counters) must be
          // suppressed so the Run Outcome card is the single source of
          // truth for the user-facing verdict.
          const isTerminal = isTerminalRunState(session.status);
          const effectiveCompleted = isRunning ? Math.min(session.completedCount + 1, session.routePhaseCount) : session.completedCount;
          const progress = session.routePhaseCount > 0 ? effectiveCompleted / session.routePhaseCount : 0;

          return (
            <div key={session.sessionId} className="space-y-3" data-testid={`comparison-model-${session.provider}`}>
              <div className={`rounded-xl overflow-hidden flex flex-col border transition-all duration-500 ${
                isFailed ? "border-red-500/20 bg-red-950/5" :
                isHardlocked ? "border-red-500/15 bg-red-950/5" :
                isKnowledgeGap ? "border-amber-500/20" :
                isCompleted ? "border-[#00e5ff]/20" :
                isRunning ? "border-[#00e5ff]/15" : "border-white/8"
              }`} style={isCompleted ? { background: "rgba(26, 18, 0, 0.12)" } : isKnowledgeGap ? { background: "rgba(30, 20, 0, 0.12)" } : {}}>
                <div className="px-3 py-2 border-b border-white/5 flex items-center justify-between" style={{ background: "rgba(255,255,255,0.02)" }}>
                  <div className="flex items-center gap-2">
                    <div className={`w-1.5 h-1.5 rounded-full ${isRunning ? "animate-pulse" : ""}`}
                      style={{ background: isFailed ? "#ef4444" : isHardlocked ? "#ef4444" : isKnowledgeGap ? "#f59e0b" : isCompleted ? "#00e5ff" : isRunning ? "#00e5ff" : "rgba(255,255,255,0.2)" }} />
                    <span className="text-[12px] font-mono font-bold text-white/65">{getProviderLabel(session.provider)}</span>
                    <span className="text-[12px] font-mono text-white/50">BASELINE</span>
                    {session.baselineModel && (
                      <span className="text-[11px] font-mono text-white/35" data-testid={`text-baseline-model-${session.provider}`}>
                        ({session.baselineModel})
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isFailed && (
                      <span className="text-[12px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-950/40 border border-red-500/30 text-red-400" data-testid={`badge-failed-${session.provider}`}>
                        FAILED
                      </span>
                    )}
                    {isHardlocked && (
                      <span className="text-[12px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-950/40 border border-red-500/30 text-red-400">
                        REVIEW REQUIRED
                      </span>
                    )}
                    {isKnowledgeGap && (
                      <span className="text-[12px] font-mono font-bold px-1.5 py-0.5 rounded" style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.30)", color: "rgba(245,158,11,0.75)" }}
                        data-testid={`badge-knowledge-gap-${session.provider}`}>
                        KNOWLEDGE GAP
                      </span>
                    )}
                    {isCompleted && (
                      <span className="text-[12px] font-mono px-1.5 py-0.5 rounded" style={{ background: "rgba(0,229,255,0.1)", border: "1px solid rgba(0,229,255,0.38)", color: "rgba(0,229,255,0.7)" }}>
                        DONE
                      </span>
                    )}
                    {isRunning && (
                      <span className="text-[12px] font-mono px-1.5 py-0.5 rounded animate-pulse" style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.2)", color: "rgba(0,229,255,0.88)" }}>
                        <Loader2 className="w-2 h-2 animate-spin inline mr-1" />{effectiveCompleted}/{session.routePhaseCount}
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-3 min-h-[120px] flex flex-col">
                  {session.standardError && !session.standardOutput ? (() => {
                    const reason = session.baselineFailureReason ?? null;
                    const isKeyError = reason === "missing_key";
                    const isTransientError = reason === "transient";
                    return (
                      <div className="flex flex-col items-center justify-center flex-1 gap-1.5 text-center px-2" data-testid={`baseline-error-${session.provider}`}>
                        {isKeyError ? (
                          <KeyRound className="w-3.5 h-3.5" style={{ color: "rgba(245,158,11,0.55)" }} />
                        ) : isTransientError ? (
                          <RefreshCw className="w-3.5 h-3.5" style={{ color: "rgba(245,158,11,0.55)" }} />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-white/30" />
                        )}
                        <span className="text-[12px] font-mono" style={{ color: isKeyError || isTransientError ? "rgba(245,158,11,0.65)" : "rgba(255,255,255,0.40)" }}>
                          {session.standardError}
                        </span>
                        {isKeyError && (
                          <span className="text-[11px] font-mono text-white/30">Protocol analysis is unaffected.</span>
                        )}
                      </div>
                    );
                  })() : session.standardLoading && !isTerminal ? (
                    <div className="flex items-center gap-2 text-[12px] text-white/55 m-auto font-mono">
                      <Loader2 className="w-3 h-3 animate-spin" />Generating...
                    </div>
                  ) : session.standardOutput ? (
                    /* Task #1193 — Baseline display contract.
                       Multi-model baseline columns are public-facing
                       comparison panels. Every render of standardOutput
                       must surface the binding warning copy so the
                       viewer never reads the column as the protocol
                       answer. */
                    <div className="flex flex-col gap-2 flex-1 min-h-0">
                      <BaselineUnvalidatedWarning sourceType={(session as { baselineSourceType?: string | null }).baselineSourceType ?? null} variant="compact" />
                      <pre className="text-[12px] font-mono text-white/70 whitespace-pre-wrap break-words leading-relaxed flex-1 max-h-[300px] overflow-y-auto" data-testid={`text-baseline-${session.provider}`}>
                        {session.standardOutput}
                      </pre>
                    </div>
                  ) : isRunning ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
                      <div className="w-full h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(0,229,255,0.06)" }}>
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(5, progress * 100)}%`, background: "rgba(0,229,255,0.92)" }} />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">No output</div>
                  )}
                </div>
              </div>

              <div className={`rounded-xl overflow-hidden flex flex-col border transition-all duration-500 ${
                isFailed ? "border-red-500/10 bg-red-950/5" :
                isHardlocked ? "border-red-500/15" :
                isCompleted ? "border-[#00e5ff]/25 shadow-[0_0_20px_rgba(0,229,255,0.06)]" :
                "border-[#00e5ff]/10"
              }`} style={isCompleted ? { background: "rgba(26,18,0,0.15)" } : {}}>
                <div className={`px-3 py-2 border-b flex items-center justify-between ${isHardlocked ? "border-red-500/10 bg-red-950/10" : "border-[#00e5ff]/8"}`}
                  style={!isHardlocked ? { background: "rgba(0,229,255,0.03)" } : {}}>
                  <div className="flex items-center gap-2">
                    <Shield className="w-3 h-3" style={{ color: isHardlocked ? "#ef4444" : "#00e5ff" }} />
                    <span className="text-[12px] font-mono font-bold" style={{ color: isHardlocked ? "rgba(239,68,68,0.7)" : "rgba(0,229,255,0.7)" }}>
                      {getProviderLabel(session.provider)}
                    </span>
                    <span className="text-sm" style={{ color: "rgba(0,229,255,0.92)" }}>Analysis</span>
                  </div>
                  {session.protocolComplete && (
                    <span className="text-sm px-1.5 py-0.5 rounded" style={{ background: "rgba(0,229,255,0.1)", border: "1px solid rgba(0,229,255,0.38)", color: "#00e5ff" }}>
                      <CheckCircle2 className="w-2 h-2 inline mr-1" />Complete
                    </span>
                  )}
                </div>
                <div className="p-3 min-h-[120px] flex flex-col">
                  {isHardlocked && !session.protocolOutput ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2 text-center">
                      <Lock className="w-4 h-4 text-red-400/70" />
                      <span className="text-[12px] font-mono text-red-400/60">Content could not be approved</span>
                    </div>
                  ) : session.protocolOutput ? (
                    <pre className="text-[12px] font-mono text-white/65 whitespace-pre-wrap break-words leading-relaxed flex-1 max-h-[300px] overflow-y-auto">
                      {session.protocolOutput}
                    </pre>
                  ) : isFailed ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2">
                      <AlertCircle className="w-4 h-4 text-red-400/50" />
                      <span className="text-[12px] font-mono text-red-400/40">Execution failed</span>
                    </div>
                  ) : isRunning ? (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" style={{ color: "rgba(0,229,255,0.90)" }} />
                      <span className="text-[12px] font-mono" style={{ color: "rgba(0,229,255,0.92)" }}>
                        Step {effectiveCompleted}/{session.routePhaseCount}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center flex-1 text-[12px] font-mono text-white/55">Awaiting...</div>
                  )}
                </div>
              </div>

            </div>
          );
        })}
      </div>

      {allDone && completedOrDoneCount >= 2 && !crossModelSummary && (
        <div className="flex justify-center pt-2">
          <Button
            data-testid="button-cross-model-summary"
            onClick={onRequestSummary}
            disabled={summaryLoading}
            className="text-xs font-mono gap-2"
            style={{ background: "rgba(0,229,255,0.15)", border: "1px solid rgba(0,229,255,0.3)", color: "#00e5ff" }}
          >
            {summaryLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
            {summaryLoading ? "Generating Cross-Model Analysis..." : "Generate Cross-Model Analysis"}
          </Button>
        </div>
      )}

      {crossModelSummary && (
        <div className="glass-panel rounded-xl overflow-hidden border border-[#00e5ff]/15" data-testid="panel-cross-model-summary" style={{ background: "rgba(0,229,255,0.03)" }}>
          <div className="px-4 py-2.5 border-b border-[#00e5ff]/10 flex items-center gap-2" style={{ background: "rgba(0,229,255,0.04)" }}>
            <Zap className="w-3.5 h-3.5" style={{ color: "#00e5ff" }} />
            <span className="text-[12px] font-mono uppercase tracking-widest" style={{ color: "rgba(0,229,255,0.7)" }}>Cross-Model Analysis</span>
          </div>
          <div className="p-4 space-y-4">
            <div>
              <div className="text-[12px] font-mono uppercase tracking-widest text-white/55 mb-2">Summary</div>
              <p className="text-xs font-mono text-white/75 leading-relaxed">{crossModelSummary.summary}</p>
            </div>

            {crossModelSummary.keyDifferences.length > 0 && (
              <div>
                <div className="text-[12px] font-mono uppercase tracking-widest text-white/55 mb-2">Key Differences</div>
                <ul className="space-y-1.5">
                  {crossModelSummary.keyDifferences.map((diff, i) => (
                    <li key={i} className="text-[12px] font-mono text-white/65 flex gap-2">
                      <span style={{ color: "rgba(0,229,255,0.90)" }}>·</span>
                      <span>{diff}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {crossModelSummary.modelRankings.length > 0 && (
              <div className={`grid gap-3 grid-cols-1 ${crossModelSummary.modelRankings.length <= 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
                {crossModelSummary.modelRankings.map((ranking) => (
                  <div key={ranking.provider} className="rounded-lg p-3 border border-white/5" style={{ background: "rgba(255,255,255,0.02)" }}>
                    <div className="text-[12px] font-mono font-bold text-white/65 mb-2">{getProviderLabel(ranking.provider)}</div>
                    {ranking.strengths.length > 0 && (
                      <div className="mb-2">
                        <div className="text-[12px] font-mono uppercase text-green-400/40 mb-1">Strengths</div>
                        {ranking.strengths.map((s, i) => (
                          <div key={i} className="text-[12px] font-mono text-green-400/50">+ {s}</div>
                        ))}
                      </div>
                    )}
                    {ranking.weaknesses.length > 0 && (
                      <div>
                        <div className="text-[12px] font-mono uppercase text-red-400/40 mb-1">Weaknesses</div>
                        {ranking.weaknesses.map((w, i) => (
                          <div key={i} className="text-[12px] font-mono text-red-400/50">- {w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {crossModelSummary.bestModel && (
              <div className="rounded-lg p-3 border" style={{ borderColor: "rgba(0,229,255,0.2)", background: "rgba(0,229,255,0.04)" }}>
                <div className="text-[12px] font-mono uppercase tracking-widest mb-1" style={{ color: "rgba(0,229,255,0.90)" }}>Recommended Model</div>
                <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.8)" }}>{getProviderLabel(crossModelSummary.bestModel.provider)}</div>
                <div className="text-[12px] font-mono text-white/55 mt-1">{crossModelSummary.bestModel.reason}</div>
              </div>
            )}

            {crossModelSummary.vocabularyAnalysis && (
              <div>
                <div className="text-[12px] font-mono uppercase tracking-widest text-white/55 mb-1">Vocabulary Analysis</div>
                <p className="text-[12px] font-mono text-white/60 leading-relaxed">{crossModelSummary.vocabularyAnalysis}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}