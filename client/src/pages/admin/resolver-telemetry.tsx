import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, ShieldAlert, Activity, AlertTriangle, CheckCircle, BarChart2, Zap, RotateCcw, History, Clock } from "lucide-react";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { format } from "date-fns";

interface ResolverCounterSet {
  final_answer_leak_detected_total: number;
  final_answer_refusal_rejected_total: number;
  final_answer_withheld_total: number;
  final_answer_source_distribution: Record<string, number>;
  admin_user_output_mismatch_total: number;
  advisory_recovery_delivered_total: number;
  advisory_recovery_validation_failed_total: number;
  strict_withhold_after_recovery_total: number;
}

interface ResolverMetrics extends ResolverCounterSet {
  all_time: ResolverCounterSet;
  fetchedAt: string;
}

const SOURCE_LABELS: Record<string, string> = {
  canonical_synthesized_output: "Canonical Synthesized",
  validated_public_decision_output: "Validated Decision",
  provisional_baseline_fallback: "Baseline Fallback",
  advisory_recovery: "Advisory Recovery",
  withhold_message: "Withhold Message",
  verified_phase_output: "Verified Phase Rescue",
};

const SOURCE_COLORS: Record<string, string> = {
  canonical_synthesized_output: "text-green-400",
  validated_public_decision_output: "text-cyan-400",
  provisional_baseline_fallback: "text-amber-400",
  advisory_recovery: "text-violet-400",
  withhold_message: "text-red-400",
  verified_phase_output: "text-blue-400",
};

const SOURCE_BAR_COLORS: Record<string, string> = {
  canonical_synthesized_output: "bg-green-500/60",
  validated_public_decision_output: "bg-cyan-500/60",
  provisional_baseline_fallback: "bg-amber-500/60",
  advisory_recovery: "bg-violet-500/60",
  withhold_message: "bg-red-500/60",
  verified_phase_output: "bg-blue-500/60",
};

function StatCard({
  label,
  sinceRestart,
  allTime,
  icon: Icon,
  accent,
  note,
  testId,
  alert,
  showAllTime,
}: {
  label: string;
  sinceRestart: number;
  allTime: number;
  icon: React.ElementType;
  accent: string;
  note?: string;
  testId: string;
  alert?: boolean;
  showAllTime: boolean;
}) {
  const displayValue = showAllTime ? allTime : sinceRestart;
  const isAlert = alert && displayValue > 0;
  return (
    <Card className="bg-card border" data-testid={testId}>
      <CardContent className="pt-5 pb-4 px-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-widest text-muted-foreground">{label}</span>
            <span className={`text-3xl font-mono font-bold ${accent} ${isAlert ? "text-red-400" : ""}`} data-testid={`value-${testId}`}>
              {displayValue.toLocaleString()}
            </span>
            {note && <span className="text-[10px] text-muted-foreground/60 leading-tight">{note}</span>}
            {showAllTime && sinceRestart !== allTime && (
              <span className="text-[10px] text-muted-foreground/60 leading-tight" data-testid={`since-restart-${testId}`}>
                {sinceRestart.toLocaleString()} since restart
              </span>
            )}
          </div>
          <div className={`p-2 rounded-lg bg-card/50 ${isAlert ? "bg-red-500/10" : ""}`}>
            <Icon className={`w-5 h-5 ${accent} ${isAlert ? "text-red-400" : ""}`} />
          </div>
        </div>
        {isAlert && (
          <div className="mt-3 flex items-center gap-1.5 text-[10px] font-mono text-red-400/80 bg-red-500/10 border border-red-500/20 rounded px-2 py-1" data-testid={`alert-${testId}`}>
            <AlertTriangle className="w-3 h-3 shrink-0" />
            Non-zero value — investigate immediately
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function ResolverTelemetryPage() {
  const [autoRefresh, setAutoRefresh] = useState(false);
  const { toast } = useToast();
  const [showAllTime, setShowAllTime] = useState(false);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<ResolverMetrics>({
    queryKey: ["/api/admin/resolver-metrics"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/resolver-metrics");
      if (!res.ok) throw new Error(`Failed (${res.status})`);
      return res.json();
    },
    refetchInterval: autoRefresh ? 10000 : false,
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/resolver-metrics/reset", { method: "POST" });
      if (!res.ok) throw new Error(`Failed (${res.status})`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/resolver-metrics"] });
      toast({ title: "Counters reset", description: "All resolver telemetry counters have been zeroed." });
    },
    onError: () => {
      toast({ title: "Reset failed", description: "Could not reset counters. Please try again.", variant: "destructive" });
    },
  });

  const active = showAllTime ? data?.all_time : data;

  const totalDeliveries = active
    ? Object.values(active.final_answer_source_distribution).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="space-y-6" data-testid="page-resolver-telemetry">
      <WolfPageHeader
        title="Resolver Telemetry"
        subtitle="Final-answer resolver counters — in-process and all-time historical totals"
        icon={Activity}
      />

      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="text-xs font-mono text-muted-foreground/60">
          {data?.fetchedAt
            ? `Fetched at ${format(new Date(data.fetchedAt), "MMM d, yyyy HH:mm:ss")}`
            : "Counters reflect in-process state since last server restart"}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className={`text-xs gap-1.5 ${showAllTime ? "border-cyan-500/40 text-cyan-400" : ""}`}
            onClick={() => setShowAllTime(v => !v)}
            data-testid="button-toggle-scope"
          >
            {showAllTime
              ? <><History className="w-3.5 h-3.5" />All-time</>
              : <><Clock className="w-3.5 h-3.5" />Since restart</>}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => setAutoRefresh(v => !v)}
            data-testid="button-toggle-auto-refresh"
          >
            {autoRefresh ? "Pause auto-refresh" : "Auto-refresh (10s)"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => refetch()}
            disabled={isFetching}
            data-testid="button-refresh-resolver"
          >
            {isFetching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span className="ml-1.5">Refresh</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-xs border-red-500/30 text-red-400/80 hover:bg-red-500/10 hover:text-red-400"
            onClick={() => resetMutation.mutate()}
            disabled={resetMutation.isPending}
            data-testid="button-reset-resolver-counters"
          >
            {resetMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            <span className="ml-1.5">Reset counters</span>
          </Button>
        </div>
      </div>

      {/* Scope indicator banner */}
      <div
        className={`flex items-center gap-2 px-3 py-2 rounded border text-xs font-mono ${
          showAllTime
            ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-400/80"
            : "bg-card/50 border text-muted-foreground"
        }`}
        data-testid="banner-scope"
      >
        {showAllTime
          ? <><History className="w-3.5 h-3.5 shrink-0" />Showing all-time cumulative totals (all server lifetimes)</>
          : <><Clock className="w-3.5 h-3.5 shrink-0" />Showing since-restart counters (current process only)</>}
      </div>

      {isLoading && (
        <div className="flex justify-center py-20" data-testid="loader-resolver-metrics">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400/60" />
        </div>
      )}

      {isError && (
        <Card className="bg-card border-red-500/20" data-testid="error-resolver-metrics">
          <CardContent className="pt-5">
            <p className="text-sm font-mono text-red-400/80">Failed to load resolver metrics. Please try refreshing.</p>
          </CardContent>
        </Card>
      )}

      {data && active && (
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Leak Detected"
              sinceRestart={data.final_answer_leak_detected_total}
              allTime={data.all_time.final_answer_leak_detected_total}
              icon={ShieldAlert}
              accent="text-red-400"
              note="Protocol/internal content leaks"
              testId="stat-leak-detected"
              alert
              showAllTime={showAllTime}
            />
            <StatCard
              label="Refusal Rejected"
              sinceRestart={data.final_answer_refusal_rejected_total}
              allTime={data.all_time.final_answer_refusal_rejected_total}
              icon={AlertTriangle}
              accent="text-orange-400"
              note="Refusal-style outputs rejected"
              testId="stat-refusal-rejected"
              showAllTime={showAllTime}
            />
            <StatCard
              label="Total Withheld"
              sinceRestart={data.final_answer_withheld_total}
              allTime={data.all_time.final_answer_withheld_total}
              icon={ShieldAlert}
              accent="text-amber-400"
              note="Sessions resolved with canned withhold"
              testId="stat-withheld-total"
              showAllTime={showAllTime}
            />
            <StatCard
              label="Output Mismatch"
              sinceRestart={data.admin_user_output_mismatch_total}
              allTime={data.all_time.admin_user_output_mismatch_total}
              icon={AlertTriangle}
              accent="text-green-400"
              note="Admin ≠ user output — must be 0"
              testId="stat-output-mismatch"
              alert
              showAllTime={showAllTime}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Advisory Delivered"
              sinceRestart={data.advisory_recovery_delivered_total}
              allTime={data.all_time.advisory_recovery_delivered_total}
              icon={CheckCircle}
              accent="text-violet-400"
              note="Successful advisory recovery deliveries"
              testId="stat-advisory-delivered"
              showAllTime={showAllTime}
            />
            <StatCard
              label="Advisory Validation Failed"
              sinceRestart={data.advisory_recovery_validation_failed_total}
              allTime={data.all_time.advisory_recovery_validation_failed_total}
              icon={AlertTriangle}
              accent="text-orange-400"
              note="Recovery attempts failing schema validation"
              testId="stat-advisory-validation-failed"
              showAllTime={showAllTime}
            />
            <StatCard
              label="Strict Withhold After Recovery"
              sinceRestart={data.strict_withhold_after_recovery_total}
              allTime={data.all_time.strict_withhold_after_recovery_total}
              icon={ShieldAlert}
              accent="text-red-400"
              note="Withheld even after advisory recovery attempt"
              testId="stat-strict-withhold-after-recovery"
              showAllTime={showAllTime}
            />
          </div>

          <Card className="bg-card border" data-testid="card-source-distribution">
            <CardContent className="pt-5 pb-5 px-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-primary/70" />
                  <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                    Delivery Source Distribution
                  </span>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono text-muted-foreground" data-testid="badge-total-deliveries">
                  {totalDeliveries.toLocaleString()} total
                </Badge>
              </div>

              <div className="space-y-3">
                {Object.entries(active.final_answer_source_distribution).map(([key, count]) => {
                  const pct = totalDeliveries > 0 ? (count / totalDeliveries) * 100 : 0;
                  const label = SOURCE_LABELS[key] ?? key;
                  const textColor = SOURCE_COLORS[key] ?? "text-muted-foreground";
                  const barColor = SOURCE_BAR_COLORS[key] ?? "bg-white/20";
                  const restartCount = data.final_answer_source_distribution[key] ?? 0;
                  return (
                    <div key={key} className="space-y-1" data-testid={`row-source-${key}`}>
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className={textColor}>{label}</span>
                        <span className="text-muted-foreground">
                          {count.toLocaleString()}
                          {showAllTime && restartCount !== count && (
                            <span className="text-muted-foreground/60 ml-1">({restartCount.toLocaleString()} this session)</span>
                          )}
                          <span className="text-muted-foreground/60 ml-1">({pct.toFixed(1)}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-card/50 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${Math.max(pct, count > 0 ? 1 : 0)}%` }}
                          data-testid={`bar-source-${key}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {totalDeliveries === 0 && (
                <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground/60 py-2" data-testid="text-no-deliveries">
                  <Activity className="w-3.5 h-3.5" />
                  {showAllTime ? "No deliveries recorded in history" : "No deliveries recorded since last server restart"}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="bg-card border" data-testid="card-resolver-health">
            <CardContent className="pt-5 pb-4 px-5">
              <div className="flex items-center gap-2 mb-3">
                <Zap className="w-4 h-4 text-primary/70" />
                <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Resolver Health Summary</span>
                <Badge variant="outline" className="text-[10px] font-mono text-muted-foreground/60 ml-auto">
                  {showAllTime ? "All-time" : "Since restart"}
                </Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Advisory recovery rate</span>
                    <span className="text-foreground" data-testid="value-advisory-rate">
                      {active.advisory_recovery_delivered_total + active.advisory_recovery_validation_failed_total > 0
                        ? `${((active.advisory_recovery_delivered_total / (active.advisory_recovery_delivered_total + active.advisory_recovery_validation_failed_total)) * 100).toFixed(1)}%`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Withhold rate (of total)</span>
                    <span className="text-foreground" data-testid="value-withhold-rate">
                      {totalDeliveries > 0
                        ? `${(((active.final_answer_source_distribution.withhold_message ?? 0) / totalDeliveries) * 100).toFixed(1)}%`
                        : "—"}
                    </span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Canonical delivery rate</span>
                    <span className="text-foreground" data-testid="value-canonical-rate">
                      {totalDeliveries > 0
                        ? `${(((active.final_answer_source_distribution.canonical_synthesized_output ?? 0) / totalDeliveries) * 100).toFixed(1)}%`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Mismatch invariant</span>
                    <span className={active.admin_user_output_mismatch_total === 0 ? "text-green-400" : "text-red-400"} data-testid="value-mismatch-invariant">
                      {active.admin_user_output_mismatch_total === 0 ? "CLEAN" : "VIOLATED"}
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
