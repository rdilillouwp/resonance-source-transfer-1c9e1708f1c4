import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Loader2, RotateCcw, Layers, ArrowDownToLine, Activity, Zap, ShieldOff, AlertTriangle } from "lucide-react";

interface CoalescerMetrics {
  totalCalls: number;
  originatorCalls: number;
  coalescedWaiters: number;
  coalescedExecutions: number;
  maxWaitersForOneExecution: number;
  killSwitchBypassed: number;
  unfingerprintedBypassed: number;
}

interface CoalescerResponse {
  metrics: CoalescerMetrics;
  inFlight: number;
  savingsRatio: number;
  savingsPct: number;
  perCallLogTag: string;
  perCallLogEnvVar: string;
}

const QUERY_KEY = ["/api/admin/coalescer-metrics"] as const;

export default function CoalescerTelemetryPanel() {
  const { toast } = useToast();
  const [autoRefresh, setAutoRefresh] = useState(true);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<CoalescerResponse>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await adminFetch("/api/admin/coalescer-metrics");
      if (!res.ok) throw new Error(`Failed (${res.status})`);
      return res.json();
    },
    refetchInterval: autoRefresh ? 5000 : false,
  });

  const reset = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/coalescer-metrics/reset");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast({ title: "Metrics reset", description: "Coalescer counters have been zeroed." });
    },
    onError: (err: unknown) => {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast({ title: "Reset failed", description: message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-6" data-testid="panel-coalescer-telemetry">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="text-xs uppercase tracking-widest text-cyan-400/80">
          Provider In-Flight Coalescer
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAutoRefresh(v => !v)}
            data-testid="button-toggle-auto-refresh"
            className="text-xs"
          >
            {autoRefresh ? "Pause auto-refresh" : "Resume auto-refresh"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            data-testid="button-refresh-coalescer"
            className="text-xs"
          >
            {isFetching ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => reset.mutate()}
            disabled={reset.isPending}
            data-testid="button-reset-coalescer"
            className="text-xs"
          >
            {reset.isPending
              ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
              : <RotateCcw className="w-3.5 h-3.5 mr-1.5" />}
            Reset
          </Button>
        </div>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-16" data-testid="coalescer-loading">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
        </div>
      )}

      {isError && (
        <div className="text-center py-16 text-red-400" data-testid="coalescer-error">
          Failed to load coalescer metrics.
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard
              label="Savings"
              value={`${data.savingsPct}%`}
              hint={`${data.metrics.coalescedWaiters} of ${data.metrics.totalCalls} calls joined an in-flight execution`}
              icon={Zap}
              testId="metric-coalescer-savings"
              accent="green"
            />
            <MetricCard
              label="Total Calls"
              value={data.metrics.totalCalls}
              hint="Calls handled by the coalescer (originators + waiters)"
              icon={Activity}
              testId="metric-coalescer-total-calls"
            />
            <MetricCard
              label="Originator Calls"
              value={data.metrics.originatorCalls}
              hint="Distinct upstream provider executions actually launched"
              icon={ArrowDownToLine}
              testId="metric-coalescer-originator-calls"
            />
            <MetricCard
              label="Coalesced Waiters"
              value={data.metrics.coalescedWaiters}
              hint="Duplicate calls that joined a still-in-flight execution"
              icon={Layers}
              testId="metric-coalescer-waiters"
              accent="green"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard
              label="Coalesced Executions"
              value={data.metrics.coalescedExecutions}
              hint="In-flight executions that produced ≥1 waiter"
              icon={Layers}
              testId="metric-coalescer-executions"
            />
            <MetricCard
              label="Max Waiters / Exec"
              value={data.metrics.maxWaitersForOneExecution}
              hint="Largest waiter count observed for a single execution"
              icon={Activity}
              testId="metric-coalescer-max-waiters"
            />
            <MetricCard
              label="Kill-Switch Bypasses"
              value={data.metrics.killSwitchBypassed}
              hint="Calls that skipped coalescing because the kill switch was active"
              icon={ShieldOff}
              testId="metric-coalescer-killswitch"
              accent={data.metrics.killSwitchBypassed > 0 ? "amber" : undefined}
            />
            <MetricCard
              label="Unfingerprinted Bypasses"
              value={data.metrics.unfingerprintedBypassed}
              hint="Calls that ran independently because no fingerprint was supplied"
              icon={AlertTriangle}
              testId="metric-coalescer-unfingerprinted"
            />
          </div>

          <Card style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.12)" }}>
            <CardContent className="p-5">
              <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest mb-3">
                Live State
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                <div className="rounded-md border border-gray-800 bg-[rgba(255,255,255,0.02)] px-3 py-2">
                  <div className="text-[11px] font-mono text-gray-400">in_flight_now</div>
                  <div className="text-lg font-semibold text-cyan-300" data-testid="text-coalescer-in-flight">
                    {data.inFlight}
                  </div>
                </div>
                <div className="rounded-md border border-gray-800 bg-[rgba(255,255,255,0.02)] px-3 py-2">
                  <div className="text-[11px] font-mono text-gray-400">savings_ratio</div>
                  <div className="text-lg font-semibold text-cyan-300" data-testid="text-coalescer-savings-ratio">
                    {data.savingsRatio.toFixed(4)}
                  </div>
                </div>
                <div className="rounded-md border border-gray-800 bg-[rgba(255,255,255,0.02)] px-3 py-2">
                  <div className="text-[11px] font-mono text-gray-400">avg_waiters_per_coalesced_exec</div>
                  <div className="text-lg font-semibold text-cyan-300" data-testid="text-coalescer-avg-waiters">
                    {data.metrics.coalescedExecutions > 0
                      ? (data.metrics.coalescedWaiters / data.metrics.coalescedExecutions).toFixed(2)
                      : "—"}
                  </div>
                </div>
              </div>
              <p className="text-xs text-gray-500 mt-4">
                Savings = <code className="text-cyan-400/80">coalescedWaiters / totalCalls</code> — the fraction of provider
                calls that avoided launching an upstream execution by joining one already in flight. Counters are
                process-local and reset on deploy or via the Reset button. Per-call structured telemetry (one JSON line
                tagged <code className="text-cyan-400/80">{data.perCallLogTag}</code>) is emitted on settle when{" "}
                <code className="text-cyan-400/80">{data.perCallLogEnvVar}=1</code> is set in the runtime environment.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function MetricCard({
  label, value, hint, icon: Icon, testId, accent,
}: {
  label: string; value: string | number; hint?: string;
  icon: React.ComponentType<{ className?: string }>; testId: string;
  accent?: "green" | "amber";
}) {
  const color =
    accent === "green" ? "rgba(74,222,128,0.95)" :
    accent === "amber" ? "rgba(251,191,36,0.95)" :
    "rgba(0,229,255,0.95)";
  return (
    <Card style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.12)" }}>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 mb-2 text-xs uppercase tracking-widest text-gray-400">
          <Icon className="w-3.5 h-3.5" />
          {label}
        </div>
        <div className="text-2xl font-semibold" style={{ color }} data-testid={testId}>
          {value}
        </div>
        {hint && <div className="text-xs text-gray-500 mt-2">{hint}</div>}
      </CardContent>
    </Card>
  );
}
