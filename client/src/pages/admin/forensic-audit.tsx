import { WolfPageHeader } from "@/components/wolf-page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Loader2, Search, AlertTriangle, CheckCircle, XCircle, ArrowRight, FileSearch, Zap, Trophy, Minus } from "lucide-react";
import { SectionHelper } from "@/components/section-helper";
import { useState } from "react";
import { apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";

type PhaseEntry = {
  phaseId: string;
  status: string;
  retries: number;
  hasOutput: boolean;
};

type ReasoningTraceAudit = {
  totalPhasesAnalyzed: number;
  anchoredCount: number;
  speculativeCount: number;
  anchoredRatio: number;
  perPhase: { phaseId: string; anchored: boolean; indicators: string[] }[];
};

type ClaimsAudit = {
  totalUnsupportedClaims: number;
  perPhase: { phaseId: string; claimCount: number; signals: string[] }[];
};

type RunSummary = {
  sessionId: number;
  status: string;
  provider: string;
  routeProfile: string;
  routePhaseCount: number;
  completedPhases: number;
  totalRetries: number;
  integrityScore: number;
  certificationValid: boolean;
  phaseMap: PhaseEntry[];
  reasoningTrace: ReasoningTraceAudit;
  unsupportedClaims: ClaimsAudit;
  createdAt: string;
  displayMode?: string;
  renderedCompressionLevel?: string;
  compressionIntegrityPass?: boolean;
  decisiveReasoningCompressed?: boolean;
};

type AuditResult = {
  runA: RunSummary;
  runB: RunSummary;
  divergence: { phaseId: string; type: string; detail: string } | null;
  environmentDifferences: string[];
  verdict: {
    sameRoute: boolean;
    sameProvider: boolean;
    bothCompleted: boolean;
    bothCertified: boolean;
    scoreGap: number;
    reasoningIntegrity: {
      runA_anchoredRatio: number;
      runB_anchoredRatio: number;
      anchoredRatioGap: number;
    };
    claimsIntegrity: {
      runA_totalClaims: number;
      runB_totalClaims: number;
      claimsGap: number;
    };
  };
};

type VerdictClass = "PROTOCOL_WIN" | "BASELINE_WIN" | "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" | "TRUE_TIE" | "INCONCLUSIVE";

const VERDICT_DISPLAY: Record<string, { label: string; color: string; bg: string; border: string }> = {
  PROTOCOL_WIN: { label: "Protocol produced better results", color: "text-[rgba(207,164,92,0.85)]", bg: "bg-[rgba(207,164,92,0.08)]", border: "border-[rgba(207,164,92,0.25)]" },
  BASELINE_WIN: { label: "Standard approach won", color: "text-red-400", bg: "bg-red-500/10", border: "border-red-500/30" },
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: { label: "Same result, but protocol process was better", color: "text-violet-400", bg: "bg-violet-500/10", border: "border-violet-500/30" },
  TRUE_TIE: { label: "Both approaches equal", color: "text-zinc-400", bg: "bg-zinc-500/10", border: "border-zinc-500/30" },
  INCONCLUSIVE: { label: "Not enough data to decide", color: "text-amber-400", bg: "bg-amber-500/10", border: "border-amber-500/30" },
  baseline: { label: "Standard approach won", color: "text-red-400", bg: "bg-red-500/10", border: "border-red-500/30" },
  protocol: { label: "Protocol produced better results", color: "text-[rgba(207,164,92,0.85)]", bg: "bg-[rgba(207,164,92,0.08)]", border: "border-[rgba(207,164,92,0.25)]" },
  tie: { label: "Both approaches equal", color: "text-zinc-400", bg: "bg-zinc-500/10", border: "border-zinc-500/30" },
};

const VERDICT_EXPLANATIONS: Record<string, string> = {
  PROTOCOL_WIN: "The shielded protocol approach produced measurably better output than the standard approach",
  BASELINE_WIN: "The standard (unshielded) approach produced better output this time",
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: "Both approaches produced similar output quality, but the protocol used a better process (e.g. fewer tokens, cleaner structure)",
  TRUE_TIE: "Both approaches produced equivalent results — no meaningful difference detected",
  INCONCLUSIVE: "The comparison didn't produce enough signal to determine a winner — try with different content",
  baseline: "The standard (unshielded) approach produced better output this time",
  protocol: "The shielded protocol approach produced measurably better output than the standard approach",
  tie: "Both approaches produced equivalent results — no meaningful difference detected",
};

function ComparisonVerdictBadge({ verdict }: { verdict: string }) {
  const display = VERDICT_DISPLAY[verdict] || VERDICT_DISPLAY["INCONCLUSIVE"];
  return (
    <Badge variant="outline" className={`${display.bg} ${display.color} ${display.border}`} data-testid={`badge-verdict-${verdict}`} title={VERDICT_EXPLANATIONS[verdict] || ""}>
      {display.label}
    </Badge>
  );
}

function ObjectiveScoresCard({ sessionIdA, sessionIdB }: { sessionIdA: number; sessionIdB: number }) {
  const { data: scoresA } = useQuery<any>({
    queryKey: ["/api/sessions", sessionIdA, "objective-scores"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionIdA}/objective-scores`, { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
    retry: false,
  });
  const { data: scoresB } = useQuery<any>({
    queryKey: ["/api/sessions", sessionIdB, "objective-scores"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionIdB}/objective-scores`, { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
    retry: false,
  });

  if (!scoresA && !scoresB) return null;

  return (
    <Card className="bg-zinc-900 border-zinc-800" data-testid="card-objective-scores-comparison">
      <CardHeader>
        <CardTitle className="text-zinc-200 text-base">Objective Scoring Verdicts</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-zinc-500 mb-2">Run A: Session #{sessionIdA}</p>
            {scoresA ? (
              <div className="space-y-2">
                <ComparisonVerdictBadge verdict={scoresA.verdict} />
                {scoresA.outcomeMargin != null && scoresA.processMargin != null && scoresA.compositeMargin != null && (
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono mt-2">
                    <Stat label="Outcome Δ" value={`${scoresA.outcomeMargin > 0 ? "+" : ""}${scoresA.outcomeMargin}`} />
                    <Stat label="Process Δ" value={`${scoresA.processMargin > 0 ? "+" : ""}${scoresA.processMargin}`} />
                    <Stat label="Composite Δ" value={`${scoresA.compositeMargin > 0 ? "+" : ""}${scoresA.compositeMargin}`} />
                  </div>
                )}
                {scoresA.decisiveFactors?.length > 0 && (
                  <div className="mt-2">
                    <p className="text-[10px] text-zinc-500 uppercase mb-1">Decisive Factors</p>
                    {scoresA.decisiveFactors.map((f: string, i: number) => (
                      <p key={i} className="text-xs text-zinc-400">• {f}</p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">No objective scores</p>
            )}
          </div>
          <div>
            <p className="text-xs text-zinc-500 mb-2">Run B: Session #{sessionIdB}</p>
            {scoresB ? (
              <div className="space-y-2">
                <ComparisonVerdictBadge verdict={scoresB.verdict} />
                {scoresB.outcomeMargin != null && scoresB.processMargin != null && scoresB.compositeMargin != null && (
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono mt-2">
                    <Stat label="Outcome Δ" value={`${scoresB.outcomeMargin > 0 ? "+" : ""}${scoresB.outcomeMargin}`} />
                    <Stat label="Process Δ" value={`${scoresB.processMargin > 0 ? "+" : ""}${scoresB.processMargin}`} />
                    <Stat label="Composite Δ" value={`${scoresB.compositeMargin > 0 ? "+" : ""}${scoresB.compositeMargin}`} />
                  </div>
                )}
                {scoresB.decisiveFactors?.length > 0 && (
                  <div className="mt-2">
                    <p className="text-[10px] text-zinc-500 uppercase mb-1">Decisive Factors</p>
                    {scoresB.decisiveFactors.map((f: string, i: number) => (
                      <p key={i} className="text-xs text-zinc-400">• {f}</p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">No objective scores</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function statusColor(status: string) {
  if (status === "passed") return "bg-emerald-500/20 text-emerald-400 border-emerald-500/30";
  if (status === "failed") return "bg-red-500/20 text-red-400 border-red-500/30";
  if (status === "hardlocked") return "bg-red-700/20 text-red-500 border-red-700/30";
  if (status === "not_executed") return "bg-zinc-700/20 text-zinc-400 border-zinc-600/30";
  return "bg-zinc-600/20 text-zinc-300 border-zinc-500/30";
}

export default function ForensicAudit({ embedded }: { embedded?: boolean } = {}) {
  const [runIdA, setRunIdA] = useState("");
  const [runIdB, setRunIdB] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AuditResult | null>(null);

  const runAudit = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await apiRequest("POST", "/api/admin/forensic-audit", {
        runIdA: Number(runIdA),
        runIdB: Number(runIdB),
      });
      const data = await res.json();
      setResult(data);
    } catch (err: any) {
      setError(err.message || "Audit failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {!embedded && <WolfPageHeader
        title="Compare Runs"
        subtitle="Put two runs side-by-side to understand where they differ and why"
        icon={FileSearch}
      />}
      <SectionHelper text="Pick any two runs and see exactly where they differ — which phases diverged, how grounded the reasoning was, and whether either run made unsupported claims." />

      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="pt-6">
          <div className="flex items-end gap-4">
            <div className="flex-1">
              <label className="text-sm text-zinc-400 mb-1 block">Run A (Session ID)</label>
              <Input
                data-testid="input-run-a"
                type="number"
                placeholder="e.g. 42"
                value={runIdA}
                onChange={e => setRunIdA(e.target.value)}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <div className="flex-1">
              <label className="text-sm text-zinc-400 mb-1 block">Run B (Session ID)</label>
              <Input
                data-testid="input-run-b"
                type="number"
                placeholder="e.g. 43"
                value={runIdB}
                onChange={e => setRunIdB(e.target.value)}
                className="bg-zinc-800 border-zinc-700"
              />
            </div>
            <Button
              data-testid="button-run-audit"
              onClick={runAudit}
              disabled={loading || !runIdA || !runIdB}
              className="bg-amber-600 hover:bg-amber-700"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Search className="w-4 h-4 mr-2" />}
              Run Audit
            </Button>
          </div>
          {error && <p className="text-red-400 text-sm mt-3" data-testid="text-audit-error">{error}</p>}
        </CardContent>
      </Card>

      {result && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <RunCard run={result.runA} label="Run A" />
            <RunCard run={result.runB} label="Run B" />
          </div>

          {result.divergence && (
            <Card className="bg-zinc-900 border-amber-700/40">
              <CardHeader>
                <CardTitle className="text-amber-400 flex items-center gap-2 text-base">
                  <AlertTriangle className="w-4 h-4" /> Earliest Divergence
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-sm text-zinc-300" data-testid="text-divergence-detail">
                  <span className="text-amber-300 font-mono">{result.divergence.phaseId}</span>
                  <span className="text-zinc-500 mx-2">|</span>
                  <span className="text-zinc-400">{result.divergence.type}</span>
                  <p className="mt-2 text-zinc-300">{result.divergence.detail}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {result.environmentDifferences.length > 0 && (
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-zinc-200 text-base">Environment Differences</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1">
                  {result.environmentDifferences.map((d, i) => (
                    <li key={i} className="text-sm text-zinc-400" data-testid={`text-env-diff-${i}`}>
                      <ArrowRight className="w-3 h-3 inline mr-2 text-zinc-500" />{d}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-zinc-200 text-base">Phase-by-Phase Comparison</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-zinc-500 border-b border-zinc-800">
                      <th className="text-left py-2 px-3">Phase</th>
                      <th className="text-center py-2 px-3">Run A Status</th>
                      <th className="text-center py-2 px-3">Run A Retries</th>
                      <th className="text-center py-2 px-3">Run B Status</th>
                      <th className="text-center py-2 px-3">Run B Retries</th>
                      <th className="text-center py-2 px-3">Match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const allIds = Array.from(new Set([...result.runA.phaseMap.map(p => p.phaseId), ...result.runB.phaseMap.map(p => p.phaseId)]));
                      return allIds.map(phaseId => {
                        const a = result.runA.phaseMap.find(p => p.phaseId === phaseId);
                        const b = result.runB.phaseMap.find(p => p.phaseId === phaseId);
                        const match = a?.status === b?.status;
                        return (
                          <tr key={phaseId} className="border-b border-zinc-800/50" data-testid={`row-phase-${phaseId}`}>
                            <td className="py-2 px-3 font-mono text-zinc-300">{phaseId}</td>
                            <td className="py-2 px-3 text-center">
                              {a?.status === "hardlocked" ? (
                                <Link href={`/sessions/${result.runA.sessionId}`} className="inline-block" data-testid={`link-phase-status-a-${phaseId}`}>
                                  <Badge variant="outline" className={`${statusColor(a.status)} cursor-pointer hover:brightness-125 transition-all`}>{a.status}</Badge>
                                </Link>
                              ) : (
                                <Badge variant="outline" className={statusColor(a?.status || "n/a")}>{a?.status || "n/a"}</Badge>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center text-zinc-400">{a?.retries ?? "-"}</td>
                            <td className="py-2 px-3 text-center">
                              {b?.status === "hardlocked" ? (
                                <Link href={`/sessions/${result.runB.sessionId}`} className="inline-block" data-testid={`link-phase-status-b-${phaseId}`}>
                                  <Badge variant="outline" className={`${statusColor(b.status)} cursor-pointer hover:brightness-125 transition-all`}>{b.status}</Badge>
                                </Link>
                              ) : (
                                <Badge variant="outline" className={statusColor(b?.status || "n/a")}>{b?.status || "n/a"}</Badge>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center text-zinc-400">{b?.retries ?? "-"}</td>
                            <td className="py-2 px-3 text-center">
                              {match ? <CheckCircle className="w-4 h-4 text-emerald-400 mx-auto" /> : <XCircle className="w-4 h-4 text-red-400 mx-auto" />}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="bg-zinc-900 border-zinc-800" data-testid="card-reasoning-trace">
              <CardHeader>
                <CardTitle className="text-zinc-200 text-base">How Well-Grounded Is the Reasoning</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {[{ label: "Run A", trace: result.runA.reasoningTrace }, { label: "Run B", trace: result.runB.reasoningTrace }].map(({ label, trace }) => (
                  <div key={label}>
                    <p className="text-xs text-zinc-500 mb-2 font-semibold">{label}</p>
                    <div className="grid grid-cols-3 gap-2 text-sm mb-2">
                      <Stat label="Grounded phases" value={`${trace.anchoredCount}/${trace.totalPhasesAnalyzed}`} />
                      <Stat label="Ungrounded claims" value={`${trace.speculativeCount}/${trace.totalPhasesAnalyzed}`} />
                      <Stat label="Grounded %" value={`${trace.anchoredRatio}%`} />
                    </div>
                    {trace.perPhase.filter(p => !p.anchored).length > 0 && (
                      <div className="text-xs text-amber-400/80">
                        Phases with ungrounded reasoning: {trace.perPhase.filter(p => !p.anchored).map(p => p.phaseId).join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="bg-zinc-900 border-zinc-800" data-testid="card-unsupported-claims">
              <CardHeader>
                <CardTitle className="text-zinc-200 text-base">Ungrounded Claims</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {[{ label: "Run A", claims: result.runA.unsupportedClaims }, { label: "Run B", claims: result.runB.unsupportedClaims }].map(({ label, claims }) => (
                  <div key={label}>
                    <p className="text-xs text-zinc-500 mb-2 font-semibold">{label}</p>
                    <Stat label="Claims without evidence" value={String(claims.totalUnsupportedClaims)} />
                    {claims.perPhase.filter(p => p.claimCount > 0).length > 0 && (
                      <div className="mt-2 space-y-1">
                        {claims.perPhase.filter(p => p.claimCount > 0).map(p => (
                          <div key={p.phaseId} className="text-xs text-zinc-400">
                            <span className="font-mono text-zinc-300">{p.phaseId}</span>: {p.signals.join(", ")}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <ObjectiveScoresCard sessionIdA={result.runA.sessionId} sessionIdB={result.runB.sessionId} />

          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-zinc-200 text-base">Verdict</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4" data-testid="section-verdict">
                <VerdictItem label="Same Route" value={result.verdict.sameRoute} />
                <VerdictItem label="Same Provider" value={result.verdict.sameProvider} />
                <VerdictItem label="Both Completed" value={result.verdict.bothCompleted} />
                <VerdictItem label="Both Certified" value={result.verdict.bothCertified} />
                <div className="text-center">
                  <p className="text-xs text-zinc-500 mb-1">Score Gap</p>
                  <p className={`text-lg font-bold ${result.verdict.scoreGap > 10 ? "text-amber-400" : "text-emerald-400"}`}>
                    {result.verdict.scoreGap}%
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-zinc-800">
                <div className="text-center">
                  <p className="text-xs text-zinc-500 mb-1">Run A Grounded</p>
                  <p className={`text-sm font-bold ${result.verdict.reasoningIntegrity.runA_anchoredRatio >= 60 ? "text-emerald-400" : "text-amber-400"}`}>
                    {result.verdict.reasoningIntegrity.runA_anchoredRatio}%
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-zinc-500 mb-1">Run B Grounded</p>
                  <p className={`text-sm font-bold ${result.verdict.reasoningIntegrity.runB_anchoredRatio >= 60 ? "text-emerald-400" : "text-amber-400"}`}>
                    {result.verdict.reasoningIntegrity.runB_anchoredRatio}%
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-zinc-500 mb-1">Run A Ungrounded</p>
                  <p className={`text-sm font-bold ${result.verdict.claimsIntegrity.runA_totalClaims <= 3 ? "text-emerald-400" : "text-amber-400"}`}>
                    {result.verdict.claimsIntegrity.runA_totalClaims}
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs text-zinc-500 mb-1">Run B Ungrounded</p>
                  <p className={`text-sm font-bold ${result.verdict.claimsIntegrity.runB_totalClaims <= 3 ? "text-emerald-400" : "text-amber-400"}`}>
                    {result.verdict.claimsIntegrity.runB_totalClaims}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function RunCard({ run, label }: { run: RunSummary; label: string }) {
  return (
    <Card className="bg-zinc-900 border-zinc-800" data-testid={`card-${label.toLowerCase().replace(" ", "-")}`}>
      <CardHeader>
        <CardTitle className="text-zinc-200 text-base flex items-center justify-between">
          {label}: Session #{run.sessionId}
          <Badge
            variant="outline"
            className={run.certificationValid
              ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
              : "bg-red-500/20 text-red-400 border-red-500/30"
            }
          >
            {run.certificationValid ? "Validated" : "Not Validated"}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Stat label="Status" value={run.status} />
          <Stat label="Provider" value={run.provider} />
          <Stat label="Analysis path" value={run.routeProfile} />
          <Stat label="Integrity" value={`${run.integrityScore}%`} />
          <Stat label="Phases" value={`${run.completedPhases}/${run.routePhaseCount}`} />
          <Stat label="Retries" value={String(run.totalRetries)} />
          <Stat label="Display Mode" value={run.displayMode || "N/A"} />
          <Stat label="Compression" value={run.renderedCompressionLevel || "N/A"} />
        </div>
        {run.compressionIntegrityPass !== undefined && (
          <div className="mt-3 flex items-center gap-2" data-testid={`text-compression-integrity-${run.sessionId}`}>
            {run.compressionIntegrityPass ? (
              <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <XCircle className="w-3.5 h-3.5 text-red-400" />
            )}
            <span className={`text-xs font-mono ${run.compressionIntegrityPass ? "text-emerald-400" : "text-red-400"}`}>
              Compression Integrity {run.compressionIntegrityPass ? "Pass" : "Fail"}
            </span>
            {run.decisiveReasoningCompressed && (
              <Badge variant="outline" className="text-xs text-amber-400 border-amber-500/30">Decisive Elements Compressed</Badge>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="text-zinc-300 font-mono">{value}</p>
    </div>
  );
}

function VerdictItem({ label, value }: { label: string; value: boolean }) {
  return (
    <div className="text-center">
      <p className="text-xs text-zinc-500 mb-1">{label}</p>
      {value ? (
        <CheckCircle className="w-5 h-5 text-emerald-400 mx-auto" />
      ) : (
        <XCircle className="w-5 h-5 text-red-400 mx-auto" />
      )}
    </div>
  );
}
