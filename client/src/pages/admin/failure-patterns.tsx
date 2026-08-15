import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  XCircle,
  FileWarning,
  ListChecks,
  Bug,
} from "lucide-react";

interface FailurePatternsReport {
  generated_at_iso: string;
  source_dir: string;
  total_runs: number;
  captured_runs: number;
  scaffold_runs: number;
  legacy_runs_without_structural_block: number;
  publication_state_distribution: Record<string, number>;
  publication_reason_code_histogram: Record<string, number>;
  withhold_reason_code_histogram: Record<string, number>;
  withheld_causes_token_histogram: Record<string, number>;
  advisory_causes_token_histogram: Record<string, number>;
  chosen_source_by_state: Record<string, Record<string, number>>;
  confidence_tier_by_state: Record<string, Record<string, number>>;
  source_answer_type_histogram: Record<string, number>;
  invariant_violation_histogram: Record<string, number>;
  rates: {
    captured_population: number;
    withheld_rate: number;
    withheld_count: number;
    advisory_rate: number;
    advisory_count: number;
    failed_rate: number;
    failed_count: number;
    certified_rate: number;
    certified_count: number;
    baseline_used_rate: number;
    baseline_used_count: number;
    synth_used_rate: number;
    synth_used_count: number;
    fallback_used_rate: number;
    fallback_used_count: number;
    candidate_count_zero_rate: number;
    candidate_count_zero_count: number;
  };
  candidate_count_zero_fixtures: Array<{
    fixture_id: string;
    publication_state: string | null;
    publication_reason_code: string | null;
    withhold_reason_code: string | null;
    withheld_causes: string[] | null;
  }>;
  withhold_cause_breakdown: Array<{ cause: string; count: number }>;
  per_fixture_summary: Array<{
    fixture_id: string;
    publication_state: string | null;
    publication_reason_code: string | null;
    invariant_violation_codes: string[];
  }>;
}

interface FailurePatternsResponse {
  exists: boolean;
  relativePath: string;
  fileMtimeMs?: number;
  fileSizeBytes?: number;
  report?: FailurePatternsReport;
}

const QUERY_KEY = ["/api/admin/failure-patterns"] as const;

const STATE_COLORS: Record<string, string> = {
  certified: "rgba(74,222,128,0.95)",
  advisory: "rgba(251,191,36,0.95)",
  withheld: "rgba(244,114,182,0.95)",
  failed: "rgba(248,113,113,0.95)",
  unknown: "rgba(148,163,184,0.95)",
};

const STATE_BG: Record<string, string> = {
  certified: "rgba(74,222,128,0.18)",
  advisory: "rgba(251,191,36,0.18)",
  withheld: "rgba(244,114,182,0.18)",
  failed: "rgba(248,113,113,0.18)",
  unknown: "rgba(148,163,184,0.18)",
};

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function formatTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString();
}

function topEntries(
  hist: Record<string, number>,
  limit = 8,
): Array<{ key: string; count: number }> {
  return Object.entries(hist)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit);
}

export default function FailurePatternsPanel() {
  const [autoRefresh, setAutoRefresh] = useState(false);

  const { data, isLoading, isError, refetch, isFetching } = useQuery<FailurePatternsResponse>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await adminFetch("/api/admin/failure-patterns");
      if (!res.ok) throw new Error(`Failed (${res.status})`);
      return res.json();
    },
    refetchInterval: autoRefresh ? 15000 : false,
  });

  return (
    <div className="space-y-6" data-testid="panel-failure-patterns">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="text-xs uppercase tracking-widest text-cyan-400/80">
          Bench Failure Patterns
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAutoRefresh((v) => !v)}
            data-testid="button-failure-patterns-auto-refresh"
            className="text-xs"
          >
            {autoRefresh ? "Pause auto-refresh" : "Resume auto-refresh"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            data-testid="button-failure-patterns-refresh"
            className="text-xs"
          >
            {isFetching ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
            Refresh
          </Button>
        </div>
      </div>

      {isLoading && (
        <div
          className="flex items-center justify-center py-16"
          data-testid="failure-patterns-loading"
        >
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
        </div>
      )}

      {isError && (
        <div className="text-center py-16 text-red-400" data-testid="failure-patterns-error">
          Failed to load failure-patterns.json.
        </div>
      )}

      {data && !data.exists && (
        <Card
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(45,212,216,0.12)",
          }}
        >
          <CardContent className="p-10 text-center text-gray-400" data-testid="failure-patterns-empty">
            <FileWarning className="w-12 h-12 mx-auto mb-4 opacity-40" />
            <p className="text-sm">
              No captured baseline yet — <code className="text-cyan-400/80">{data.relativePath}</code> has not been written.
            </p>
            <p className="text-xs mt-2 text-gray-500">
              Run the bench-capture workflow to produce a failure-patterns report.
            </p>
          </CardContent>
        </Card>
      )}

      {data?.exists && data.report && data.report.captured_runs === 0 && (
        <Card
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(45,212,216,0.12)",
          }}
        >
          <CardContent
            className="p-10 text-center text-gray-400"
            data-testid="failure-patterns-empty-no-captures"
          >
            <FileWarning className="w-12 h-12 mx-auto mb-4 opacity-40" />
            <p className="text-sm">
              The failure-patterns report exists but no captured baseline runs are present yet.
            </p>
            <p className="text-xs mt-2 text-gray-500">
              Total runs walked: <span className="font-mono text-cyan-300/80">{data.report.total_runs}</span>
              {" · "}
              Scaffold: <span className="font-mono text-cyan-300/80">{data.report.scaffold_runs}</span>
              {" · "}
              Legacy (no structural block):{" "}
              <span className="font-mono text-cyan-300/80">
                {data.report.legacy_runs_without_structural_block}
              </span>
            </p>
            <p className="text-xs mt-2 text-gray-500">
              Re-run the bench-capture workflow to produce captured baseline runs.
            </p>
          </CardContent>
        </Card>
      )}

      {data?.exists && data.report && data.report.captured_runs > 0 && (
        <ReportView
          report={data.report}
          fileMtimeMs={data.fileMtimeMs}
          fileSizeBytes={data.fileSizeBytes}
          relativePath={data.relativePath}
        />
      )}
    </div>
  );
}

function ReportView({
  report,
  fileMtimeMs,
  fileSizeBytes,
  relativePath,
}: {
  report: FailurePatternsReport;
  fileMtimeMs?: number;
  fileSizeBytes?: number;
  relativePath: string;
}) {
  const stateEntries = topEntries(report.publication_state_distribution, 16);
  const stateTotal = stateEntries.reduce((s, e) => s + e.count, 0);
  const reasonCodes = topEntries(report.publication_reason_code_histogram, 8);
  const withholdReasonCodes = topEntries(report.withhold_reason_code_histogram, 8);
  const causes = report.withhold_cause_breakdown.slice(0, 8);
  const advisoryCauses = topEntries(report.advisory_causes_token_histogram, 8);
  const violations = topEntries(report.invariant_violation_histogram, 16);
  const violationTotal = violations.reduce((s, e) => s + e.count, 0);

  return (
    <div className="space-y-6" data-testid="failure-patterns-report">
      {/* Header / file metadata */}
      <Card
        style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(45,212,216,0.12)",
        }}
      >
        <CardContent className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <MetaCell
              label="File"
              value={relativePath}
              testId="text-failure-patterns-path"
              mono
            />
            <MetaCell
              label="Generated"
              value={report.generated_at_iso ? new Date(report.generated_at_iso).toLocaleString() : "—"}
              testId="text-failure-patterns-generated-at"
            />
            <MetaCell
              label="File mtime"
              value={formatTime(fileMtimeMs)}
              testId="text-failure-patterns-mtime"
            />
            <MetaCell
              label="File size"
              value={fileSizeBytes ? `${(fileSizeBytes / 1024).toFixed(1)} KB` : "—"}
              testId="text-failure-patterns-size"
            />
          </div>
        </CardContent>
      </Card>

      {/* Run counts */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <MetricCard
          label="Total runs"
          value={report.total_runs}
          icon={ListChecks}
          testId="metric-fp-total-runs"
          hint="Records walked from runs/ directory"
        />
        <MetricCard
          label="Captured"
          value={report.captured_runs}
          icon={CheckCircle2}
          testId="metric-fp-captured-runs"
          accent="green"
          hint="Runs that completed without scaffolding"
        />
        <MetricCard
          label="Scaffold"
          value={report.scaffold_runs}
          icon={ShieldAlert}
          testId="metric-fp-scaffold-runs"
          accent={report.scaffold_runs > 0 ? "amber" : undefined}
          hint="Records still pending re-capture"
        />
        <MetricCard
          label="Legacy (no structural block)"
          value={report.legacy_runs_without_structural_block}
          icon={Bug}
          testId="metric-fp-legacy-runs"
          accent={report.legacy_runs_without_structural_block > 0 ? "amber" : undefined}
          hint="Captures missing pipeline_structural_fields"
        />
      </div>

      {/* Population rate roll-ups */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <RateCard
          label="Certified"
          rate={report.rates.certified_rate}
          count={report.rates.certified_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-certified"
          accent="green"
        />
        <RateCard
          label="Advisory"
          rate={report.rates.advisory_rate}
          count={report.rates.advisory_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-advisory"
          accent="amber"
        />
        <RateCard
          label="Withheld"
          rate={report.rates.withheld_rate}
          count={report.rates.withheld_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-withheld"
          accent="pink"
        />
        <RateCard
          label="Failed"
          rate={report.rates.failed_rate}
          count={report.rates.failed_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-failed"
          accent="red"
        />
      </div>

      {/* Source / fallback rates */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <RateCard
          label="Baseline source"
          rate={report.rates.baseline_used_rate}
          count={report.rates.baseline_used_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-baseline"
        />
        <RateCard
          label="Synth source"
          rate={report.rates.synth_used_rate}
          count={report.rates.synth_used_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-synth"
        />
        <RateCard
          label="Fallback used"
          rate={report.rates.fallback_used_rate}
          count={report.rates.fallback_used_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-fallback"
          accent={report.rates.fallback_used_count > 0 ? "amber" : undefined}
        />
        <RateCard
          label="Candidate count = 0"
          rate={report.rates.candidate_count_zero_rate}
          count={report.rates.candidate_count_zero_count}
          population={report.rates.captured_population}
          testId="metric-fp-rate-cand-zero"
          accent={report.rates.candidate_count_zero_count > 0 ? "amber" : undefined}
        />
      </div>

      {/* Publication state breakdown */}
      <Card
        style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(45,212,216,0.12)",
        }}
      >
        <CardContent className="p-5">
          <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest mb-4">
            Publication State Distribution
          </h3>
          {stateEntries.length === 0 ? (
            <p className="text-xs text-gray-500" data-testid="text-fp-state-empty">
              No publication-state data captured yet.
            </p>
          ) : (
            <div className="flex flex-col md:flex-row items-center gap-6">
              <PieChart
                segments={stateEntries.map((e) => ({
                  key: e.key,
                  count: e.count,
                  color: STATE_COLORS[e.key] ?? "rgba(45,212,216,0.95)",
                }))}
                total={stateTotal}
                testIdPrefix="pie-fp-state"
              />
              <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                {stateEntries.map((e) => (
                  <DistRow
                    key={e.key}
                    label={e.key}
                    count={e.count}
                    total={stateTotal}
                    color={STATE_COLORS[e.key] ?? "rgba(45,212,216,0.95)"}
                    bg={STATE_BG[e.key] ?? "rgba(45,212,216,0.12)"}
                    testId={`row-fp-state-${e.key}`}
                  />
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Reason code & cause histograms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <HistogramCard
          title="Top publication reason codes"
          entries={reasonCodes}
          testIdPrefix="row-fp-pubreason"
          emptyText="No publication reason codes captured."
        />
        <HistogramCard
          title="Top withhold reason codes"
          entries={withholdReasonCodes}
          testIdPrefix="row-fp-withholdreason"
          emptyText="No withhold reason codes captured."
        />
        <HistogramCard
          title="Top withhold cause tokens"
          entries={causes.map((c) => ({ key: c.cause, count: c.count }))}
          testIdPrefix="row-fp-cause"
          emptyText="No withhold cause tokens captured."
        />
        <HistogramCard
          title="Top advisory cause tokens"
          entries={advisoryCauses}
          testIdPrefix="row-fp-advisorycause"
          emptyText="No advisory cause tokens captured."
        />
      </div>

      {/* I-violation summary */}
      <Card
        style={{
          background: "rgba(255,255,255,0.02)",
          border: "1px solid rgba(45,212,216,0.12)",
        }}
      >
        <CardContent className="p-5">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest">
              Pipeline Invariant Violations
            </h3>
            <div
              className="text-xs px-2 py-1 rounded"
              style={{
                background:
                  violationTotal > 0
                    ? "rgba(248,113,113,0.18)"
                    : "rgba(74,222,128,0.18)",
                color:
                  violationTotal > 0
                    ? "rgba(248,113,113,0.95)"
                    : "rgba(74,222,128,0.95)",
              }}
              data-testid="text-fp-violation-total"
            >
              {violationTotal === 0
                ? "0 violations across all captured runs"
                : `${violationTotal} violation${violationTotal === 1 ? "" : "s"} across captured runs`}
            </div>
          </div>
          {violations.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-gray-500" data-testid="text-fp-violations-empty">
              <CheckCircle2 className="w-4 h-4 text-green-500" />
              No invariant violations recorded — pipeline output is clean.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {violations.map((v) => (
                <div
                  key={v.key}
                  className="flex items-center justify-between rounded-md px-3 py-2 border border-gray-800"
                  style={{ background: "rgba(248,113,113,0.06)" }}
                  data-testid={`row-fp-violation-${v.key}`}
                >
                  <div className="flex items-center gap-2">
                    <XCircle className="w-3.5 h-3.5 text-red-400" />
                    <span className="text-xs font-mono text-red-300">{v.key}</span>
                  </div>
                  <span className="text-xs font-semibold text-red-200">{v.count}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Per-fixture summary */}
      {report.per_fixture_summary.length > 0 && (
        <Card
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(45,212,216,0.12)",
          }}
        >
          <CardContent className="p-5">
            <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest mb-3">
              Per-Fixture Summary
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="table-fp-fixtures">
                <thead className="text-gray-400">
                  <tr className="border-b border-gray-800">
                    <th className="text-left py-2 pr-4 font-medium">Fixture</th>
                    <th className="text-left py-2 pr-4 font-medium">State</th>
                    <th className="text-left py-2 pr-4 font-medium">Reason code</th>
                    <th className="text-left py-2 font-medium">I-violations</th>
                  </tr>
                </thead>
                <tbody>
                  {report.per_fixture_summary.map((row) => (
                    <tr
                      key={row.fixture_id}
                      className="border-b border-gray-900"
                      data-testid={`row-fp-fixture-${row.fixture_id}`}
                    >
                      <td className="py-2 pr-4 font-mono text-cyan-300/90">{row.fixture_id}</td>
                      <td className="py-2 pr-4">
                        {row.publication_state ? (
                          <span
                            className="px-2 py-0.5 rounded text-[11px] font-mono"
                            style={{
                              background: STATE_BG[row.publication_state] ?? "rgba(148,163,184,0.18)",
                              color: STATE_COLORS[row.publication_state] ?? "rgba(148,163,184,0.95)",
                            }}
                          >
                            {row.publication_state}
                          </span>
                        ) : (
                          <span className="text-gray-500">—</span>
                        )}
                      </td>
                      <td className="py-2 pr-4 font-mono text-gray-300">
                        {row.publication_reason_code ?? <span className="text-gray-500">—</span>}
                      </td>
                      <td className="py-2 font-mono">
                        {row.invariant_violation_codes.length === 0 ? (
                          <span className="text-gray-500">—</span>
                        ) : (
                          <span className="text-red-300">
                            {row.invariant_violation_codes.join(", ")}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Candidate-zero fixtures (only if any) */}
      {report.candidate_count_zero_fixtures.length > 0 && (
        <Card
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(251,191,36,0.25)",
          }}
        >
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-amber-300/90 uppercase tracking-widest">
                Candidate Count = 0 Fixtures
              </h3>
            </div>
            <div className="space-y-2">
              {report.candidate_count_zero_fixtures.map((f) => (
                <div
                  key={f.fixture_id}
                  className="rounded-md border border-amber-900/30 px-3 py-2 text-xs"
                  style={{ background: "rgba(251,191,36,0.05)" }}
                  data-testid={`row-fp-cand-zero-${f.fixture_id}`}
                >
                  <div className="font-mono text-amber-200">{f.fixture_id}</div>
                  <div className="text-gray-400 mt-1">
                    state: <span className="font-mono">{f.publication_state ?? "—"}</span>
                    {" · "}
                    reason: <span className="font-mono">{f.publication_reason_code ?? "—"}</span>
                    {f.withhold_reason_code && (
                      <>
                        {" · "}withhold: <span className="font-mono">{f.withhold_reason_code}</span>
                      </>
                    )}
                  </div>
                  {f.withheld_causes && f.withheld_causes.length > 0 && (
                    <div className="text-gray-400 mt-1">
                      causes: <span className="font-mono">{f.withheld_causes.join(", ")}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function MetaCell({
  label,
  value,
  testId,
  mono,
}: {
  label: string;
  value: string;
  testId: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-md border border-gray-800 bg-[rgba(255,255,255,0.02)] px-3 py-2">
      <div className="text-[10px] uppercase tracking-widest text-gray-500">{label}</div>
      <div
        className={`mt-1 text-cyan-300/90 break-all ${mono ? "font-mono text-xs" : "text-xs"}`}
        data-testid={testId}
      >
        {value}
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  testId,
  accent,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  testId: string;
  accent?: "green" | "amber" | "red" | "pink";
}) {
  const color =
    accent === "green"
      ? "rgba(74,222,128,0.95)"
      : accent === "amber"
      ? "rgba(251,191,36,0.95)"
      : accent === "red"
      ? "rgba(248,113,113,0.95)"
      : accent === "pink"
      ? "rgba(244,114,182,0.95)"
      : "rgba(45,212,216,0.95)";
  return (
    <Card
      style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(45,212,216,0.12)",
      }}
    >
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

function RateCard({
  label,
  rate,
  count,
  population,
  testId,
  accent,
}: {
  label: string;
  rate: number;
  count: number;
  population: number;
  testId: string;
  accent?: "green" | "amber" | "red" | "pink";
}) {
  const color =
    accent === "green"
      ? "rgba(74,222,128,0.95)"
      : accent === "amber"
      ? "rgba(251,191,36,0.95)"
      : accent === "red"
      ? "rgba(248,113,113,0.95)"
      : accent === "pink"
      ? "rgba(244,114,182,0.95)"
      : "rgba(45,212,216,0.95)";
  return (
    <Card
      style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(45,212,216,0.12)",
      }}
    >
      <CardContent className="p-4">
        <div className="text-xs uppercase tracking-widest text-gray-400 mb-2">{label}</div>
        <div className="text-2xl font-semibold" style={{ color }} data-testid={testId}>
          {pct(rate)}
        </div>
        <div className="text-xs text-gray-500 mt-2">
          {count} / {population || 0} captured
        </div>
      </CardContent>
    </Card>
  );
}

function PieChart({
  segments,
  total,
  testIdPrefix,
}: {
  segments: Array<{ key: string; count: number; color: string }>;
  total: number;
  testIdPrefix: string;
}) {
  if (total <= 0) return null;

  const size = 160;
  const radius = 70;
  const innerRadius = 38;
  const cx = size / 2;
  const cy = size / 2;

  // Filter out zero-count segments and handle the single-segment case
  // (a full circle can't be expressed as an SVG arc).
  const visible = segments.filter((s) => s.count > 0);
  if (visible.length === 0) return null;

  const arcs: Array<{ key: string; color: string; path: string; pct: number; count: number }> = [];

  if (visible.length === 1) {
    const only = visible[0];
    // Draw a full ring as two half-arcs.
    const path =
      `M ${cx + radius} ${cy} ` +
      `A ${radius} ${radius} 0 1 1 ${cx - radius} ${cy} ` +
      `A ${radius} ${radius} 0 1 1 ${cx + radius} ${cy} Z ` +
      `M ${cx + innerRadius} ${cy} ` +
      `A ${innerRadius} ${innerRadius} 0 1 0 ${cx - innerRadius} ${cy} ` +
      `A ${innerRadius} ${innerRadius} 0 1 0 ${cx + innerRadius} ${cy} Z`;
    arcs.push({ key: only.key, color: only.color, path, pct: 1, count: only.count });
  } else {
    let cursor = -Math.PI / 2; // start at 12 o'clock
    for (const seg of visible) {
      const slice = (seg.count / total) * Math.PI * 2;
      const start = cursor;
      const end = cursor + slice;
      cursor = end;

      const x1 = cx + Math.cos(start) * radius;
      const y1 = cy + Math.sin(start) * radius;
      const x2 = cx + Math.cos(end) * radius;
      const y2 = cy + Math.sin(end) * radius;
      const xi1 = cx + Math.cos(end) * innerRadius;
      const yi1 = cy + Math.sin(end) * innerRadius;
      const xi2 = cx + Math.cos(start) * innerRadius;
      const yi2 = cy + Math.sin(start) * innerRadius;

      const largeArc = slice > Math.PI ? 1 : 0;
      const path =
        `M ${x1} ${y1} ` +
        `A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} ` +
        `L ${xi1} ${yi1} ` +
        `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${xi2} ${yi2} ` +
        `Z`;

      arcs.push({
        key: seg.key,
        color: seg.color,
        path,
        pct: seg.count / total,
        count: seg.count,
      });
    }
  }

  return (
    <div className="flex-shrink-0" data-testid={`${testIdPrefix}-chart`}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label="Publication state distribution pie chart"
      >
        {arcs.map((a) => (
          <path
            key={a.key}
            d={a.path}
            fill={a.color}
            stroke="rgba(0,0,0,0.4)"
            strokeWidth="1"
            fillRule="evenodd"
            data-testid={`${testIdPrefix}-slice-${a.key}`}
          >
            <title>{`${a.key}: ${a.count} (${(a.pct * 100).toFixed(1)}%)`}</title>
          </path>
        ))}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fill="rgba(229,231,235,0.92)"
          style={{ fontSize: 18, fontWeight: 600 }}
        >
          {total}
        </text>
        <text
          x={cx}
          y={cy + 12}
          textAnchor="middle"
          fill="rgba(148,163,184,0.85)"
          style={{ fontSize: 9, letterSpacing: 1 }}
        >
          CAPTURED
        </text>
      </svg>
    </div>
  );
}

function DistRow({
  label,
  count,
  total,
  color,
  bg,
  testId,
}: {
  label: string;
  count: number;
  total: number;
  color: string;
  bg: string;
  testId: string;
}) {
  const ratio = total > 0 ? count / total : 0;
  return (
    <div
      className="flex items-center justify-between rounded-md px-3 py-2 border border-gray-800"
      style={{ background: bg }}
      data-testid={testId}
    >
      <span className="text-xs font-mono" style={{ color }}>
        {label}
      </span>
      <span className="text-xs font-semibold" style={{ color }}>
        {count} · {pct(ratio)}
      </span>
    </div>
  );
}

function HistogramCard({
  title,
  entries,
  testIdPrefix,
  emptyText,
}: {
  title: string;
  entries: Array<{ key: string; count: number }>;
  testIdPrefix: string;
  emptyText: string;
}) {
  const max = entries.reduce((m, e) => Math.max(m, e.count), 0);
  return (
    <Card
      style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(45,212,216,0.12)",
      }}
    >
      <CardContent className="p-5">
        <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest mb-3">
          {title}
        </h3>
        {entries.length === 0 ? (
          <p className="text-xs text-gray-500">{emptyText}</p>
        ) : (
          <div className="space-y-2">
            {entries.map((e) => {
              const widthPct = max > 0 ? (e.count / max) * 100 : 0;
              return (
                <div key={e.key} data-testid={`${testIdPrefix}-${e.key}`}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-mono text-gray-200 truncate pr-3">{e.key}</span>
                    <span className="font-semibold text-cyan-300">{e.count}</span>
                  </div>
                  <div className="w-full h-1.5 bg-gray-800/60 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${widthPct}%`,
                        background: "rgba(45,212,216,0.55)",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
