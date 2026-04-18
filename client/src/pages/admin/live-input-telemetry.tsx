import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Download, AlertTriangle, Edit3, Send, Eye } from "lucide-react";

type Preset = "24h" | "7d" | "30d" | "90d";

interface TelemetryRow {
  id: number;
  session_id: number | null;
  details: {
    event?: "flags_seen" | "flags_edited_away" | "submitted_with_flags" | "submitted_without_flags";
    flagCounts?: { contradictions?: number; assumptions?: number; missingContext?: number };
    timestamp?: number;
  } | null;
  created_at: string;
}

interface TelemetrySummary {
  windowFrom: string;
  windowTo: string;
  totalEvents: number;
  eventCounts: {
    flags_seen: number;
    flags_edited_away: number;
    submitted_with_flags: number;
    submitted_without_flags: number;
  };
  flaggedSessions: number;
  editedAwaySessions: number;
  submittedWithFlagsSessions: number;
  submittedWithoutFlagsSessions: number;
  editAwayRatePct: number;
  submitAnywayRatePct: number;
  flagCategoryTotals: { contradictions: number; assumptions: number; missingContext: number };
  flagCategoryAverages: { contradictions: number; assumptions: number; missingContext: number };
}

interface TelemetryResponse {
  summary: TelemetrySummary;
  rows: TelemetryRow[];
}

const PRESETS: { value: Preset; label: string; days: number }[] = [
  { value: "24h", label: "24h", days: 1 },
  { value: "7d", label: "7d", days: 7 },
  { value: "30d", label: "30d", days: 30 },
  { value: "90d", label: "90d", days: 90 },
];

function rangeFor(preset: Preset): { from: string; to: string } {
  const to = new Date();
  const days = PRESETS.find(p => p.value === preset)?.days ?? 7;
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

export default function LiveInputTelemetryPanel() {
  const [preset, setPreset] = useState<Preset>("7d");
  const [downloading, setDownloading] = useState(false);

  const range = useMemo(() => rangeFor(preset), [preset]);
  const queryUrl = `/api/admin/live-input-telemetry?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`;

  const { data, isLoading, isError } = useQuery<TelemetryResponse>({
    queryKey: ["/api/admin/live-input-telemetry", preset],
    queryFn: async () => {
      const res = await adminFetch(queryUrl);
      if (!res.ok) throw new Error(`Failed (${res.status})`);
      return res.json();
    },
  });

  const handleExport = async () => {
    setDownloading(true);
    try {
      const res = await adminFetch(`${queryUrl}&format=csv`);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `live-input-telemetry-${preset}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  const s = data?.summary;

  return (
    <div className="space-y-6" data-testid="panel-live-input-telemetry">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs uppercase tracking-widest text-cyan-400/80 mr-2">Window</span>
          {PRESETS.map(p => (
            <Button
              key={p.value}
              variant={preset === p.value ? "default" : "outline"}
              size="sm"
              onClick={() => setPreset(p.value)}
              data-testid={`button-window-${p.value}`}
              className="text-xs"
            >
              {p.label}
            </Button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={downloading || isLoading}
          data-testid="button-export-csv"
          className="text-xs"
        >
          {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Download className="w-3.5 h-3.5 mr-1.5" />}
          Export CSV
        </Button>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center py-16" data-testid="telemetry-loading">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
        </div>
      )}

      {isError && (
        <div className="text-center py-16 text-red-400" data-testid="telemetry-error">
          Failed to load live-input telemetry.
        </div>
      )}

      {s && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard
              label="Flagged Sessions"
              value={s.flaggedSessions}
              hint="Sessions where users saw at least one flag"
              icon={Eye}
              testId="metric-flagged-sessions"
            />
            <MetricCard
              label="Edit-Away Rate"
              value={`${s.editAwayRatePct}%`}
              hint={`${s.editedAwaySessions} of ${s.flaggedSessions} sessions edited after seeing flags`}
              icon={Edit3}
              testId="metric-edit-away-rate"
              accent="green"
            />
            <MetricCard
              label="Submit-Anyway Rate"
              value={`${s.submitAnywayRatePct}%`}
              hint={`${s.submittedWithFlagsSessions} of ${s.flaggedSessions} sessions submitted with flags`}
              icon={Send}
              testId="metric-submit-anyway-rate"
              accent="amber"
            />
            <MetricCard
              label="Total Events"
              value={s.totalEvents}
              hint={`Window: ${new Date(s.windowFrom).toLocaleDateString()} → ${new Date(s.windowTo).toLocaleDateString()}`}
              icon={AlertTriangle}
              testId="metric-total-events"
            />
          </div>

          <Card style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.12)" }}>
            <CardContent className="p-5">
              <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest mb-3">
                Flag Category Breakdown
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <CategoryRow
                  label="Contradictions"
                  total={s.flagCategoryTotals.contradictions}
                  avg={s.flagCategoryAverages.contradictions}
                  testId="category-contradictions"
                />
                <CategoryRow
                  label="Assumptions"
                  total={s.flagCategoryTotals.assumptions}
                  avg={s.flagCategoryAverages.assumptions}
                  testId="category-assumptions"
                />
                <CategoryRow
                  label="Missing Context"
                  total={s.flagCategoryTotals.missingContext}
                  avg={s.flagCategoryAverages.missingContext}
                  testId="category-missing-context"
                />
              </div>
            </CardContent>
          </Card>

          <Card style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.12)" }}>
            <CardContent className="p-5">
              <h3 className="text-sm font-semibold text-cyan-300/90 uppercase tracking-widest mb-3">
                Raw Event Counts
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                <EventCount label="flags_seen" value={s.eventCounts.flags_seen} testId="event-flags-seen" />
                <EventCount label="flags_edited_away" value={s.eventCounts.flags_edited_away} testId="event-flags-edited-away" />
                <EventCount label="submitted_with_flags" value={s.eventCounts.submitted_with_flags} testId="event-submitted-with-flags" />
                <EventCount label="submitted_without_flags" value={s.eventCounts.submitted_without_flags} testId="event-submitted-without-flags" />
              </div>
              <p className="text-xs text-gray-500 mt-4">
                Edit-away rate = sessions that triggered <code className="text-cyan-400/80">flags_edited_away</code> after seeing flags / total flagged sessions.
                Submit-anyway rate = sessions that triggered <code className="text-cyan-400/80">submitted_with_flags</code> after seeing flags / total flagged sessions.
                A session is uniquely identified by <code className="text-cyan-400/80">session_id</code> when present, otherwise by audit row id.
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

function CategoryRow({ label, total, avg, testId }: { label: string; total: number; avg: number; testId: string }) {
  return (
    <div className="rounded-lg border border-gray-800 bg-[rgba(255,255,255,0.02)] p-3" data-testid={testId}>
      <div className="text-xs uppercase tracking-widest text-gray-400 mb-1">{label}</div>
      <div className="flex items-baseline gap-3">
        <span className="text-xl font-semibold text-cyan-300" data-testid={`${testId}-total`}>{total}</span>
        <span className="text-xs text-gray-500">total flags</span>
      </div>
      <div className="text-xs text-gray-500 mt-1" data-testid={`${testId}-avg`}>
        Avg per flagged view: <span className="text-cyan-400/80">{avg}</span>
      </div>
    </div>
  );
}

function EventCount({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="rounded-md border border-gray-800 bg-[rgba(255,255,255,0.02)] px-3 py-2">
      <div className="text-[11px] font-mono text-gray-400">{label}</div>
      <div className="text-lg font-semibold text-cyan-300" data-testid={testId}>{value}</div>
    </div>
  );
}
