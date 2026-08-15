import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Shield, AlertTriangle, CheckCircle, XCircle, Zap, BookOpen, TrendingUp, Activity, Siren } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface HardeningStats {
  totalLogs: number;
  passRate: number;
  failureCodes: Record<string, number>;
  avgSeverity: number;
  activeRules: number;
  driftWarnings: number;
}

interface RunHardeningLog {
  id: number;
  sessionId: number | null;
  passed: boolean;
  primaryFailureCode: string | null;
  secondaryCodes: string[];
  severityScore: number;
  exactFailureTrigger: string | null;
  affectedOutputSegment: string | null;
  scenarioSignature: string | null;
  adesAttempts: number;
  hardFailCap: boolean;
  correctionRulesApplied: string[];
  createdAt: string;
}

interface HardeningMemoryEntry {
  id: number;
  failureCode: string;
  scenarioSignature: string;
  recurrenceCount: number;
  severityAverage: number;
  correctiveRule: string | null;
  ruleActivated: boolean;
  ruleActivatedAt: string | null;
  lastSeenSessionId: number | null;
  successReinforcements: number;
  driftWarning: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EscalationAuditLog {
  id: number;
  sessionId: number | null;
  action: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

const SEVERITY_COLORS: Record<number, string> = {
  1: "text-green-400",
  2: "text-yellow-400",
  3: "text-orange-400",
  4: "text-red-400",
  5: "text-red-600",
};

const FAILURE_CODE_LABELS: Record<string, string> = {
  F1: "Constraint Ignored",
  F2: "Invented Option",
  F3: "Decorative Constraint",
  F4: "Missing Sacrifice",
  F5: "Single-Layer Capture",
  F6: "Safety Language",
  F7: "Pressure Reduction",
  F8: "Vague Reversal",
  F9: "Risk Misalignment",
  F10: "Compressed Reasoning",
  F11: "ADES Hard-Fail Cap",
  F12: "Causal Dominance Fail",
};

function SeverityBadge({ score }: { score: number }) {
  const color = SEVERITY_COLORS[score] || "text-muted-foreground";
  return (
    <span className={`font-mono font-bold ${color}`} data-testid={`severity-score-${score}`}>
      S{score}
    </span>
  );
}

function FailureCodeBadge({ code }: { code: string }) {
  const isCritical = code === "F11" || code === "F12";
  return (
    <Badge
      variant="outline"
      className={`font-mono text-xs ${isCritical ? "border-red-500 text-red-400" : "border-orange-500/50 text-orange-400"}`}
      data-testid={`failure-code-badge-${code}`}
    >
      {code}
    </Badge>
  );
}

export default function HardeningDashboard() {
  const [activeTab, setActiveTab] = useState("overview");

  const statsQuery = useQuery<HardeningStats>({
    queryKey: ["/api/admin/hardening/stats"],
  });

  const logsQuery = useQuery<{ logs: RunHardeningLog[] }>({
    queryKey: ["/api/admin/hardening/logs"],
    enabled: activeTab === "logs",
  });

  const memoryQuery = useQuery<{ entries: HardeningMemoryEntry[] }>({
    queryKey: ["/api/admin/hardening/memory"],
    enabled: activeTab === "memory",
  });

  const rulesQuery = useQuery<{ rules: HardeningMemoryEntry[] }>({
    queryKey: ["/api/admin/hardening/rules"],
    enabled: activeTab === "rules",
  });

  const escalationsQuery = useQuery<{ escalations: EscalationAuditLog[] }>({
    queryKey: ["/api/admin/hardening/escalations"],
    enabled: activeTab === "escalations",
  });

  const stats = statsQuery.data;

  return (
    <div className="space-y-6" data-testid="hardening-dashboard">
      <div className="flex items-center gap-3 mb-2">
        <Shield className="w-5 h-5 text-blue-400" />
        <h2 className="text-lg font-bold text-white/90">Decision Enforcement + Failure Hardening</h2>
        <Badge variant="outline" className="border-blue-500/40 text-blue-400 text-xs font-mono">
          ADES + SLFL
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground/60 -mt-4">
        Task #582 — Layer 1: ADES 7-point validity gate. Layer 2: SLFL failure tracking, corrective rules, drift guard.
      </p>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-card/50 border border">
          <TabsTrigger value="overview" data-testid="tab-overview">Overview</TabsTrigger>
          <TabsTrigger value="logs" data-testid="tab-logs">Run Logs</TabsTrigger>
          <TabsTrigger value="memory" data-testid="tab-memory">Memory Entries</TabsTrigger>
          <TabsTrigger value="rules" data-testid="tab-rules">Active Rules</TabsTrigger>
          <TabsTrigger value="escalations" data-testid="tab-escalations">
            <Siren className="w-3 h-3 mr-1 text-red-400" />
            Escalations
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 space-y-6">
          {statsQuery.isLoading ? (
            <div className="text-sm text-muted-foreground/60" data-testid="stats-loading">Loading stats...</div>
          ) : stats ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <StatCard
                  icon={<Activity className="w-4 h-4 text-blue-400" />}
                  label="Total Enforcement Runs"
                  value={stats.totalLogs.toString()}
                  testId="stat-total-logs"
                />
                <StatCard
                  icon={<CheckCircle className="w-4 h-4 text-green-400" />}
                  label="ADES Pass Rate"
                  value={`${stats.passRate}%`}
                  testId="stat-pass-rate"
                  valueClass={stats.passRate >= 80 ? "text-green-400" : stats.passRate >= 60 ? "text-yellow-400" : "text-red-400"}
                />
                <StatCard
                  icon={<TrendingUp className="w-4 h-4 text-orange-400" />}
                  label="Avg Severity Score"
                  value={stats.avgSeverity.toFixed(2)}
                  testId="stat-avg-severity"
                  valueClass={stats.avgSeverity >= 3 ? "text-red-400" : stats.avgSeverity >= 2 ? "text-orange-400" : "text-green-400"}
                />
                <StatCard
                  icon={<Zap className="w-4 h-4 text-yellow-400" />}
                  label="Active Corrective Rules"
                  value={stats.activeRules.toString()}
                  testId="stat-active-rules"
                />
                <StatCard
                  icon={<AlertTriangle className="w-4 h-4 text-red-400" />}
                  label="Drift Guard Warnings"
                  value={stats.driftWarnings.toString()}
                  testId="stat-drift-warnings"
                  valueClass={stats.driftWarnings > 0 ? "text-red-400" : "text-foreground/70"}
                />
              </div>

              {Object.keys(stats.failureCodes).length > 0 && (
                <div className="bg-card/30 border border rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <BookOpen className="w-4 h-4 text-muted-foreground/60" />
                    <span className="text-sm font-semibold text-foreground/70">Failure Code Distribution</span>
                  </div>
                  <div className="space-y-2">
                    {Object.entries(stats.failureCodes)
                      .sort(([, a], [, b]) => b - a)
                      .map(([code, count]) => (
                        <div key={code} className="flex items-center gap-3" data-testid={`failure-dist-${code}`}>
                          <FailureCodeBadge code={code} />
                          <span className="text-xs text-muted-foreground flex-1">{FAILURE_CODE_LABELS[code] || code}</span>
                          <span className="text-xs font-mono text-foreground/70">{count}×</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {Object.keys(stats.failureCodes).length === 0 && stats.totalLogs === 0 && (
                <div className="text-center py-8 text-muted-foreground/60 text-sm" data-testid="no-logs-message">
                  No ADES enforcement runs recorded yet. Runs will appear here once high-stakes decision sessions complete.
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-red-400" data-testid="stats-error">Failed to load stats</div>
          )}
        </TabsContent>

        <TabsContent value="logs" className="mt-4 space-y-3">
          {logsQuery.isLoading ? (
            <div className="text-sm text-muted-foreground/60" data-testid="logs-loading">Loading run logs...</div>
          ) : logsQuery.data?.logs.length === 0 ? (
            <div className="text-sm text-muted-foreground/60 text-center py-8" data-testid="no-run-logs">
              No enforcement run logs yet.
            </div>
          ) : (
            <div className="space-y-2">
              {logsQuery.data?.logs.map(log => (
                <div
                  key={log.id}
                  className="bg-card/30 border border rounded-lg p-4"
                  data-testid={`run-log-${log.id}`}
                >
                  <div className="flex items-center gap-3 mb-2">
                    {log.passed ? (
                      <CheckCircle className="w-4 h-4 text-green-400 flex-shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-foreground/80">
                      Session #{log.sessionId || "—"}
                    </span>
                    {log.primaryFailureCode && <FailureCodeBadge code={log.primaryFailureCode} />}
                    {log.secondaryCodes?.map(c => (
                      <FailureCodeBadge key={c} code={c} />
                    ))}
                    <SeverityBadge score={log.severityScore} />
                    {log.hardFailCap && (
                      <Badge variant="outline" className="border-red-600 text-red-500 text-xs">
                        HARD FAIL
                      </Badge>
                    )}
                    <span className="text-xs text-muted-foreground/60 ml-auto">{log.adesAttempts} attempt(s)</span>
                  </div>
                  {log.exactFailureTrigger && (
                    <div className="text-xs text-muted-foreground mt-1 ml-7 line-clamp-2">
                      {log.exactFailureTrigger}
                    </div>
                  )}
                  <div className="text-xs text-muted-foreground/40 mt-1 ml-7">
                    {new Date(log.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="memory" className="mt-4 space-y-3">
          {memoryQuery.isLoading ? (
            <div className="text-sm text-muted-foreground/60" data-testid="memory-loading">Loading memory entries...</div>
          ) : memoryQuery.data?.entries.length === 0 ? (
            <div className="text-sm text-muted-foreground/60 text-center py-8" data-testid="no-memory-entries">
              No memory entries yet. Entries are created when failures recur across sessions.
            </div>
          ) : (
            <div className="space-y-2">
              {memoryQuery.data?.entries.map(entry => (
                <div
                  key={entry.id}
                  className="bg-card/30 border border rounded-lg p-4"
                  data-testid={`memory-entry-${entry.id}`}
                >
                  <div className="flex items-center gap-3 mb-2">
                    <FailureCodeBadge code={entry.failureCode} />
                    <span className="text-xs text-foreground/70">
                      {FAILURE_CODE_LABELS[entry.failureCode] || entry.failureCode}
                    </span>
                    <span className="ml-auto text-xs font-mono text-muted-foreground">
                      {entry.recurrenceCount}× recurrence
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-muted-foreground/60 ml-0">
                    <span>Avg severity: <span className={SEVERITY_COLORS[Math.round(entry.severityAverage)] || "text-muted-foreground"}>{entry.severityAverage.toFixed(1)}</span></span>
                    <span>Reinforcements: {entry.successReinforcements}</span>
                    {entry.ruleActivated && (
                      <Badge variant="outline" className="border-green-500/50 text-green-400 text-xs">
                        Rule Active
                      </Badge>
                    )}
                  </div>
                  {entry.correctiveRule && (
                    <div className="mt-2 text-xs text-muted-foreground/60 font-mono bg-card/50 rounded p-2 line-clamp-3">
                      {entry.correctiveRule}
                    </div>
                  )}
                  {entry.driftWarning && (
                    <div className="mt-2 flex items-center gap-1 text-xs text-orange-400">
                      <AlertTriangle className="w-3 h-3" />
                      {entry.driftWarning}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="rules" className="mt-4 space-y-3">
          {rulesQuery.isLoading ? (
            <div className="text-sm text-muted-foreground/60" data-testid="rules-loading">Loading active rules...</div>
          ) : rulesQuery.data?.rules.length === 0 ? (
            <div className="text-sm text-muted-foreground/60 text-center py-8" data-testid="no-active-rules">
              No corrective rules active yet. Rules auto-activate after 3 occurrences of the same failure pattern.
            </div>
          ) : (
            <div className="space-y-3">
              {rulesQuery.data?.rules.map(entry => (
                <div
                  key={entry.id}
                  className="bg-card/30 border border-green-500/20 rounded-lg p-4"
                  data-testid={`active-rule-${entry.id}`}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <Zap className="w-4 h-4 text-yellow-400 flex-shrink-0" />
                    <FailureCodeBadge code={entry.failureCode} />
                    <span className="text-xs text-foreground/70">
                      {FAILURE_CODE_LABELS[entry.failureCode] || entry.failureCode}
                    </span>
                    <Badge variant="outline" className="border-green-500/50 text-green-400 text-xs ml-auto">
                      ACTIVE
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground font-mono bg-card/50 rounded p-3 leading-relaxed">
                    {entry.correctiveRule}
                  </div>
                  <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground/60">
                    <span>Triggered {entry.recurrenceCount}× recurrences</span>
                    <span>{entry.successReinforcements} successful reinforcements</span>
                    {entry.ruleActivatedAt && (
                      <span>Activated {new Date(entry.ruleActivatedAt).toLocaleDateString()}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="escalations" className="mt-4 space-y-3">
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 flex items-start gap-2 mb-4">
            <Siren className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-red-400">Threshold-D Root-Pattern Escalations</div>
              <div className="text-xs text-muted-foreground/60 mt-1">
                These failures have reached threshold D (recurrence count ≥ 5) and represent systemic patterns requiring human review. They have been flagged in the audit log as root-pattern escalations.
              </div>
            </div>
          </div>
          {escalationsQuery.isLoading ? (
            <div className="text-sm text-muted-foreground/60" data-testid="escalations-loading">Loading escalations...</div>
          ) : escalationsQuery.data?.escalations.length === 0 ? (
            <div className="text-sm text-muted-foreground/60 text-center py-8" data-testid="no-escalations">
              No root-pattern escalations yet. These appear when a failure code exceeds threshold D (5+ recurrences).
            </div>
          ) : (
            <div className="space-y-2">
              {escalationsQuery.data?.escalations.map(esc => {
                const details = esc.details || {};
                const failureCode = String(details.failureCode || "—");
                const recurrenceCount = typeof details.recurrenceCount === "number" ? details.recurrenceCount : null;
                const severityAverage = typeof details.severityAverage === "number" ? details.severityAverage : null;
                const sessionId = esc.sessionId;
                return (
                  <div
                    key={esc.id}
                    className="bg-red-500/5 border border-red-500/30 rounded-lg p-4"
                    data-testid={`escalation-${esc.id}`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      <Siren className="w-4 h-4 text-red-500 flex-shrink-0" />
                      <FailureCodeBadge code={failureCode} />
                      <span className="text-xs text-muted-foreground">
                        {FAILURE_CODE_LABELS[failureCode] || failureCode}
                      </span>
                      <Badge variant="outline" className="border-red-600 text-red-400 text-xs ml-auto">
                        THRESHOLD D
                      </Badge>
                    </div>
                    <div className="flex items-center gap-6 text-xs text-muted-foreground/60 ml-7">
                      {recurrenceCount !== null && <span>Recurrences: <span className="text-red-400 font-mono">{recurrenceCount}×</span></span>}
                      {severityAverage !== null && <span>Avg severity: <span className="font-mono">{severityAverage.toFixed(1)}</span></span>}
                      {sessionId && <span>Session #{sessionId}</span>}
                    </div>
                    <div className="text-xs text-muted-foreground/40 mt-1 ml-7">
                      {new Date(esc.createdAt).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  testId,
  valueClass = "text-white/90",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  testId: string;
  valueClass?: string;
}) {
  return (
    <div className="bg-card/30 border border rounded-lg p-4" data-testid={testId}>
      <div className="flex items-center gap-2 mb-2">
        {icon}
        <span className="text-xs text-muted-foreground/60">{label}</span>
      </div>
      <div className={`text-2xl font-bold font-mono ${valueClass}`}>{value}</div>
    </div>
  );
}
