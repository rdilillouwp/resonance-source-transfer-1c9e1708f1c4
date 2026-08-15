import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Settings, BookOpen, ShieldCheck, Database, CheckCircle2, AlertTriangle, RefreshCw, Archive, ShieldAlert, Wifi, WifiOff, Loader2, Cpu, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Link } from "wouter";

import AdminSettings from "@/pages/admin/settings";
import Protocols from "@/pages/protocols";
import ProtocolShield from "@/pages/admin/protocol-shield";

type MirrorDriftKind =
  | "publication_state_mirror_drift_blocked"
  | "publication_state_view_drift_observed";

interface MirrorDriftAlertSample {
  id: number;
  sessionId: number;
  kind: MirrorDriftKind;
  createdAt: string;
  columnPublicationState: string | null;
  mirrorPublicationState: string | null;
  mode: string | null;
}

interface MirrorDriftStatus {
  windowMs: number;
  windowStart: string;
  totalCount: number;
  countsByKind: Record<MirrorDriftKind, number>;
  sessionIds: number[];
  sessionCount: number;
  sample: MirrorDriftAlertSample[];
  truncated: boolean;
}

// Task #1547 — Extended health states mirroring server/lib/provider-health.ts.
type ProviderHealthStatus =
  | "ok"
  | "degraded"
  | "credits_exhausted"
  | "rate_limited"
  | "auth_invalid"
  | "transient_degraded"
  | "provider_unavailable"
  | "unconfigured"
  | "pending";

interface ProviderHealthResult {
  status: ProviderHealthStatus;
  model: string | null;
  checkedAt: string | null;
  latencyMs: number | null;
  error: string | null;
}

interface AllProviderHealth {
  openai: ProviderHealthResult;
  anthropic: ProviderHealthResult;
  gemini: ProviderHealthResult;
}

interface SystemStatusEnvelope {
  mirrorDriftAlerts?: MirrorDriftStatus | null;
  providerHealth?: AllProviderHealth | null;
}

const MIRROR_DRIFT_KIND_LABEL: Record<MirrorDriftKind, string> = {
  publication_state_mirror_drift_blocked: "Mirror write blocked",
  publication_state_view_drift_observed: "View drift observed",
};

function formatWindowHours(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const hr = Math.round(ms / (60 * 60 * 1000));
  return hr === 1 ? "1h" : `${hr}h`;
}

function MirrorDriftPanel() {
  const { data, isLoading } = useQuery<SystemStatusEnvelope>({
    queryKey: ["/api/system/status"],
    refetchInterval: 30_000,
  });

  if (isLoading) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="mirror-drift-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Loading mirror-drift alerts...</div>
      </div>
    );
  }

  const md = data?.mirrorDriftAlerts ?? null;
  if (!md) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="mirror-drift-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Unable to fetch mirror-drift alerts.</div>
      </div>
    );
  }

  const tripped = md.totalCount > 0;
  const accent = tripped ? "rgba(239,68,68,0.95)" : "rgba(45,212,216,0.85)";
  const borderAccent = tripped ? "rgba(239,68,68,0.35)" : "rgba(45,212,216,0.15)";
  const windowLabel = formatWindowHours(md.windowMs);

  return (
    <div
      className="rounded-xl p-6 space-y-4"
      style={{ border: `1px solid ${borderAccent}` }}
      data-testid="mirror-drift-panel"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" style={{ color: accent }} />
          <span className="text-sm tracking-wider font-bold" style={{ color: accent }}>
            Mirror-Drift Alerts
          </span>
        </div>
        <Badge
          className={
            tripped
              ? "bg-red-500/15 text-red-400 border-red-500/40"
              : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
          }
          data-testid="mirror-drift-status"
        >
          {tripped ? (
            <span className="flex items-center gap-1" data-testid="mirror-drift-count">
              <AlertTriangle className="w-3 h-3" /> {md.totalCount} in last {windowLabel}
            </span>
          ) : (
            <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Clear · last {windowLabel}</span>
          )}
        </Badge>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
        <div data-testid="mirror-drift-total">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Total trips</div>
          <div className="text-foreground/80">{md.totalCount.toLocaleString()}</div>
        </div>
        <div data-testid="mirror-drift-sessions">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Sessions affected</div>
          <div className="text-foreground/80">{md.sessionCount.toLocaleString()}</div>
        </div>
        <div data-testid="mirror-drift-blocked-count">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Mirror blocked</div>
          <div className="text-foreground/80">
            {(md.countsByKind.publication_state_mirror_drift_blocked ?? 0).toLocaleString()}
          </div>
        </div>
        <div data-testid="mirror-drift-view-count">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">View drift</div>
          <div className="text-foreground/80">
            {(md.countsByKind.publication_state_view_drift_observed ?? 0).toLocaleString()}
          </div>
        </div>
      </div>

      {tripped ? (
        <div className="border-t border pt-3 space-y-2">
          <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider">
            Affected sessions {md.truncated ? `(showing ${md.sample.length} of ${md.totalCount})` : ""}
          </div>
          <div className="flex flex-wrap gap-1.5" data-testid="mirror-drift-session-links">
            {md.sessionIds.map((sid) => (
              <Link
                key={sid}
                href={`/sessions/${sid}`}
                className="text-xs font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-300 border border-red-500/30 hover:bg-red-500/20 transition-colors"
                data-testid={`link-mirror-drift-session-${sid}`}
              >
                #{sid}
              </Link>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono mt-2" data-testid="mirror-drift-sample-table">
              <thead>
                <tr className="text-muted-foreground/60 uppercase tracking-wider">
                  <th className="text-left py-1 pr-3 font-normal">When</th>
                  <th className="text-left py-1 pr-3 font-normal">Session</th>
                  <th className="text-left py-1 pr-3 font-normal">Kind</th>
                  <th className="text-left py-1 pr-3 font-normal">Column</th>
                  <th className="text-left py-1 pr-3 font-normal">Mirror</th>
                </tr>
              </thead>
              <tbody>
                {md.sample.map((s) => (
                  <tr
                    key={s.id}
                    className="border-t border align-top"
                    data-testid={`row-mirror-drift-${s.id}`}
                  >
                    <td className="py-1 pr-3 text-foreground/70 whitespace-nowrap">
                      {new Date(s.createdAt).toLocaleString()}
                    </td>
                    <td className="py-1 pr-3">
                      <Link
                        href={`/sessions/${s.sessionId}`}
                        className="text-cyan-300 hover:text-cyan-200 underline-offset-2 hover:underline"
                        data-testid={`link-mirror-drift-row-session-${s.id}`}
                      >
                        #{s.sessionId}
                      </Link>
                    </td>
                    <td className="py-1 pr-3 text-foreground/70">{MIRROR_DRIFT_KIND_LABEL[s.kind] ?? s.kind}</td>
                    <td className="py-1 pr-3 text-foreground/70">{s.columnPublicationState ?? "—"}</td>
                    <td className="py-1 pr-3 text-foreground/70">{s.mirrorPublicationState ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="text-xs font-mono text-muted-foreground/60" data-testid="mirror-drift-empty">
          No publication-state mirror-drift trips in the last {windowLabel}.
        </div>
      )}
    </div>
  );
}

interface SchemaHealthResult {
  valid: boolean;
  missingTables: string[];
  missingColumns: { table: string; column: string }[];
  checkedAt: string | null;
  message?: string;
}

function SchemaHealthPanel() {
  const [refreshing, setRefreshing] = useState(false);
  const { data, isLoading } = useQuery<SchemaHealthResult>({
    queryKey: ["/api/admin/schema-health"],
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/schema-health?refresh=true", {
        credentials: "include",
      });
      if (res.ok) {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/schema-health"] });
      }
    } finally {
      setRefreshing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="schema-health-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Loading schema health...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="schema-health-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Unable to fetch schema health.</div>
      </div>
    );
  }

  return (
    <div className="rounded-xl p-6 space-y-4" style={{ border: `1px solid ${data.valid ? "rgba(45,212,216,0.15)" : "rgba(239,68,68,0.25)"}` }} data-testid="schema-health-panel">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4" style={{ color: data.valid ? "rgba(45,212,216,0.7)" : "rgba(239,68,68,0.7)" }} />
          <span className="text-sm tracking-wider font-bold" style={{ color: data.valid ? "rgba(45,212,216,0.85)" : "rgba(239,68,68,0.85)" }}>
            Schema Health
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="p-1.5 rounded-md transition-colors hover:bg-card disabled:opacity-40"
            data-testid="btn-refresh-schema-health"
            title="Re-check schema health"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-muted-foreground ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <Badge
            className={data.valid
              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
              : "bg-red-500/15 text-red-400 border-red-500/30"}
            data-testid="schema-health-status"
          >
          {data.valid ? (
            <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Healthy</span>
          ) : (
            <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Drift Detected</span>
          )}
        </Badge>
        </div>
      </div>

      {data.checkedAt && (
        <div className="text-xs font-mono text-muted-foreground/60" data-testid="schema-health-checked-at">
          Last checked: {new Date(data.checkedAt).toLocaleString()}
        </div>
      )}

      {!data.valid && (
        <div className="space-y-3">
          {data.missingTables.length > 0 && (
            <div>
              <div className="text-xs font-mono text-red-400/70 uppercase tracking-wider mb-1">Missing Tables</div>
              <div className="flex flex-wrap gap-1.5">
                {data.missingTables.map(t => (
                  <span key={t} className="text-xs font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-400/80 border border-red-500/20">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}
          {data.missingColumns.length > 0 && (
            <div>
              <div className="text-xs font-mono text-red-400/70 uppercase tracking-wider mb-1">Missing Columns</div>
              <div className="flex flex-wrap gap-1.5">
                {data.missingColumns.map(c => (
                  <span key={`${c.table}.${c.column}`} className="text-xs font-mono px-2 py-0.5 rounded bg-red-500/10 text-red-400/80 border border-red-500/20">
                    {c.table}.{c.column}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="text-xs font-mono text-muted-foreground/60 mt-2">
            Run <code className="text-red-400/60">npx drizzle-kit push --force</code> to fix schema drift.
          </div>
        </div>
      )}

      {data.valid && (
        <div className="text-xs font-mono text-muted-foreground/60">
          All required tables and columns are present. Schema is in sync with the application.
        </div>
      )}
    </div>
  );
}

interface ReceiptArchiveStatus {
  receiptArchive?: {
    enabled: boolean;
    disabledReason?: string;
    intervalMs: number;
    ageDays: number;
    totalRuns: number;
    totalErrors: number;
    lifetime: { rowsUpdated: number; bodiesArchived: number; bytesReclaimed: number };
    lastRun: {
      startedAt: string;
      finishedAt: string;
      durationMs: number;
      cutoffIso: string;
      sessionsScanned: number;
      rowsScanned: number;
      rowsUpdated: number;
      bodiesArchived: number;
      bytesReclaimed: number;
    } | null;
    recentRuns?: Array<{
      startedAt: string;
      finishedAt: string;
      durationMs: number;
      cutoffIso: string;
      sessionsScanned: number;
      rowsScanned: number;
      rowsUpdated: number;
      bodiesArchived: number;
      bytesReclaimed: number;
    }>;
    lastError: { at: string; message: string } | null;
    lastVacuum: {
      at: string;
      ok: boolean;
      durationMs: number;
      error?: string;
      skipped?: "no_rows_updated" | "disabled";
    } | null;
    consecutiveFailures?: number;
    alertThreshold?: number;
    alertActive?: boolean;
    lastAlert?: {
      at: string;
      kind: "failure" | "recovery";
      consecutiveFailures: number;
      dispatched: boolean;
      reason?: string;
    } | null;
  };
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : v >= 10 ? 1 : 2)} ${units[i]}`;
}

function formatInterval(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const d = Math.floor(hr / 24);
  return `${d}d`;
}

const PROVIDER_LABEL: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
};

// Task #1547 — Operator-facing guidance per health state.
const PROVIDER_HEALTH_GUIDANCE: Partial<Record<ProviderHealthStatus, string>> = {
  credits_exhausted: "Credit balance exhausted. Top up at the provider's billing console to restore failover capability.",
  rate_limited: "Provider is throttling requests. Reduce call volume or upgrade plan.",
  auth_invalid: "API key rejected (401/403). Rotate the server-side key.",
  transient_degraded: "Transient probe failure (5xx / network). Provider kept in failover chain — may self-heal.",
  degraded: "Probe failed. Check provider status and server-side API key.",
  unconfigured: "No API key configured. Set the server-side key to enable this provider.",
  provider_unavailable: "Provider returned an unexpected error. Check provider status page.",
};

function ProviderHealthBadge({ result }: { result: ProviderHealthResult }) {
  if (result.status === "ok") {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30" data-testid="provider-health-badge-ok">
        <CheckCircle2 className="w-3 h-3 mr-1" /> OK
      </Badge>
    );
  }
  if (result.status === "credits_exhausted") {
    return (
      <Badge className="bg-orange-500/15 text-orange-400 border-orange-500/40" data-testid="provider-health-badge-credits-exhausted">
        <AlertTriangle className="w-3 h-3 mr-1" /> Credits Exhausted
      </Badge>
    );
  }
  if (result.status === "rate_limited") {
    return (
      <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/40" data-testid="provider-health-badge-rate-limited">
        <Wifi className="w-3 h-3 mr-1" /> Rate Limited
      </Badge>
    );
  }
  if (result.status === "auth_invalid") {
    return (
      <Badge className="bg-red-500/15 text-red-400 border-red-500/40" data-testid="provider-health-badge-auth-invalid">
        <ShieldAlert className="w-3 h-3 mr-1" /> Auth Invalid
      </Badge>
    );
  }
  if (result.status === "transient_degraded") {
    return (
      <Badge className="bg-yellow-500/15 text-yellow-400 border-yellow-500/30" data-testid="provider-health-badge-transient-degraded">
        <WifiOff className="w-3 h-3 mr-1" /> Transient
      </Badge>
    );
  }
  if (result.status === "provider_unavailable") {
    return (
      <Badge className="bg-red-500/15 text-red-400 border-red-500/40" data-testid="provider-health-badge-provider-unavailable">
        <WifiOff className="w-3 h-3 mr-1" /> Unavailable
      </Badge>
    );
  }
  if (result.status === "degraded") {
    return (
      <Badge className="bg-red-500/15 text-red-400 border-red-500/40" data-testid="provider-health-badge-degraded">
        <WifiOff className="w-3 h-3 mr-1" /> Degraded
      </Badge>
    );
  }
  if (result.status === "unconfigured") {
    return (
      <Badge className="bg-yellow-500/15 text-yellow-400 border-yellow-500/30" data-testid="provider-health-badge-unconfigured">
        <AlertTriangle className="w-3 h-3 mr-1" /> Unconfigured
      </Badge>
    );
  }
  return (
    <Badge className="bg-card/50 text-muted-foreground/60 border" data-testid="provider-health-badge-pending">
      Pending
    </Badge>
  );
}

function ProviderHealthPanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<SystemStatusEnvelope>({
    queryKey: ["/api/system/status"],
    refetchInterval: 60_000,
  });

  const refresh = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/provider-health/refresh");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/system/status"] });
      toast({ title: "Provider health refreshed", description: "Probe results updated." });
    },
    onError: (err: unknown) => {
      queryClient.invalidateQueries({ queryKey: ["/api/system/status"] });
      toast({
        title: "Refresh failed",
        description: err instanceof Error ? err.message : "Unknown error.",
        variant: "destructive",
      });
    },
  });

  const health = data?.providerHealth;
  const anyDegraded = health && (
    health.openai.status === "degraded" ||
    health.anthropic.status === "degraded" ||
    health.gemini.status === "degraded"
  );
  const accent = anyDegraded ? "rgba(239,68,68,0.95)" : "rgba(45,212,216,0.85)";
  const borderAccent = anyDegraded ? "rgba(239,68,68,0.35)" : "rgba(45,212,216,0.15)";

  return (
    <div
      className="rounded-xl p-6 space-y-4"
      style={{ border: `1px solid ${borderAccent}` }}
      data-testid="provider-health-panel"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Wifi className="w-4 h-4" style={{ color: accent }} />
          <span className="text-sm tracking-wider font-bold" style={{ color: accent }}>
            AI Provider Health
          </span>
        </div>
        <button
          onClick={() => refresh.mutate()}
          disabled={refresh.isPending}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono text-muted-foreground hover:text-foreground/80 transition-colors"
          style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
          data-testid="button-provider-health-refresh"
        >
          {refresh.isPending ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <RefreshCw className="w-3 h-3" />
          )}
          Re-probe
        </button>
      </div>

      {isLoading ? (
        <div className="text-sm font-mono text-muted-foreground/60" data-testid="provider-health-loading">Loading...</div>
      ) : !health ? (
        <div className="text-sm font-mono text-muted-foreground/60" data-testid="provider-health-unavailable">
          Probe results not yet available — results appear ~5 s after server start.
        </div>
      ) : (
        <div className="space-y-3" data-testid="provider-health-rows">
          {(["openai", "anthropic", "gemini"] as const).map((p) => {
            const r = health[p];
            return (
              <div
                key={p}
                className="rounded-lg p-3 space-y-1.5"
                style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                data-testid={`provider-health-row-${p}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-mono font-semibold text-foreground/80">{PROVIDER_LABEL[p] ?? p}</span>
                  <ProviderHealthBadge result={r} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono text-muted-foreground">
                  <div data-testid={`provider-health-model-${p}`}>
                    <span className="text-muted-foreground/60 uppercase tracking-wider">Model</span>
                    <div className="text-muted-foreground truncate">{r.model ?? "—"}</div>
                  </div>
                  <div data-testid={`provider-health-latency-${p}`}>
                    <span className="text-muted-foreground/60 uppercase tracking-wider">Latency</span>
                    <div className="text-muted-foreground">
                      {r.latencyMs != null ? `${r.latencyMs.toLocaleString()} ms` : "—"}
                    </div>
                  </div>
                  <div data-testid={`provider-health-checked-${p}`}>
                    <span className="text-muted-foreground/60 uppercase tracking-wider">Last checked</span>
                    <div className="text-muted-foreground">
                      {r.checkedAt ? new Date(r.checkedAt).toLocaleTimeString() : "—"}
                    </div>
                  </div>
                </div>
                {/* Task #1547 — Operator guidance for non-ok states */}
                {r.status !== "ok" && r.status !== "pending" && PROVIDER_HEALTH_GUIDANCE[r.status] && (
                  <div
                    className="mt-1 rounded p-2 text-xs text-amber-300/80 break-words"
                    style={{ background: "rgba(251,191,36,0.06)", border: "1px solid rgba(251,191,36,0.18)" }}
                    data-testid={`provider-health-guidance-${p}`}
                  >
                    {PROVIDER_HEALTH_GUIDANCE[r.status]}
                  </div>
                )}
                {r.error && (
                  <div
                    className="mt-1 rounded p-2 text-xs font-mono text-red-300/80 break-words"
                    style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.20)" }}
                    data-testid={`provider-health-error-${p}`}
                  >
                    {r.error}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ClassifierHealthData {
  primaryEmptyOutputCount: number;
  threshold: number;
  primaryModel: string;
  atOrAboveThreshold: boolean;
  fetchedAt: string;
}

function ClassifierHealthPanel() {
  const { data, isLoading } = useQuery<ClassifierHealthData>({
    queryKey: ["/api/admin/classifier-health"],
    refetchInterval: 30_000,
  });

  const atOrAbove = data?.atOrAboveThreshold ?? false;
  const accent = atOrAbove ? "rgba(239,68,68,0.95)" : "rgba(45,212,216,0.85)";
  const borderAccent = atOrAbove ? "rgba(239,68,68,0.35)" : "rgba(45,212,216,0.15)";

  if (isLoading) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="classifier-health-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Loading classifier health...</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="classifier-health-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Unable to fetch classifier health.</div>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl p-6 space-y-4"
      style={{ border: `1px solid ${borderAccent}` }}
      data-testid="classifier-health-panel"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4" style={{ color: accent }} />
          <span className="text-sm tracking-wider font-bold" style={{ color: accent }}>
            Route Classifier Health
          </span>
        </div>
        <Badge
          className={atOrAbove
            ? "bg-red-500/15 text-red-400 border-red-500/30"
            : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"}
          data-testid="classifier-health-badge"
        >
          {atOrAbove ? (
            <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Degraded</span>
          ) : (
            <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Healthy</span>
          )}
        </Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
        <div
          className="rounded-lg p-3"
          style={{
            background: atOrAbove ? "rgba(239,68,68,0.06)" : "rgba(255,255,255,0.03)",
            border: `1px solid ${atOrAbove ? "rgba(239,68,68,0.20)" : "rgba(255,255,255,0.06)"}`,
          }}
          data-testid="classifier-health-count"
        >
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-1">Empty Output Count</div>
          <div className={atOrAbove ? "text-red-400 font-semibold text-base" : "text-foreground/80 text-base"}>
            {data.primaryEmptyOutputCount}
          </div>
          <div className="text-muted-foreground/60 mt-0.5">consecutive failures</div>
        </div>
        <div
          className="rounded-lg p-3"
          style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
          data-testid="classifier-health-threshold"
        >
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-1">Alert Threshold</div>
          <div className="text-foreground/80 text-base">{data.threshold}</div>
          <div className="text-muted-foreground/60 mt-0.5">consecutive failures</div>
        </div>
        <div
          className="rounded-lg p-3"
          style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
          data-testid="classifier-health-model"
        >
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-1">Primary Model</div>
          <div className="text-foreground/80 truncate">{data.primaryModel}</div>
          <div className="text-muted-foreground/60 mt-0.5">route classifier</div>
        </div>
      </div>

      {atOrAbove && (
        <div
          className="rounded-lg p-3 text-xs font-mono text-red-300/80"
          style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.20)" }}
          data-testid="classifier-health-warning"
        >
          <span className="flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            Primary classifier ({data.primaryModel}) has returned empty or unrecognized output {data.primaryEmptyOutputCount} consecutive time{data.primaryEmptyOutputCount !== 1 ? "s" : ""}. Cascade to fallback models is now systematic — investigate primary model availability.
          </span>
        </div>
      )}

      {data.fetchedAt && (
        <div className="text-xs font-mono text-muted-foreground/60" data-testid="classifier-health-fetched-at">
          Fetched at: {new Date(data.fetchedAt).toLocaleString()}
        </div>
      )}
    </div>
  );
}

function ReceiptArchivePanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<ReceiptArchiveStatus>({
    queryKey: ["/api/system/status"],
    refetchInterval: 30_000,
  });

  const runNow = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/receipt-archive/run");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/system/status"] });
      toast({
        title: "Archive run complete",
        description: "Audit-log archive job ran successfully.",
      });
    },
    onError: (err: unknown) => {
      queryClient.invalidateQueries({ queryKey: ["/api/system/status"] });
      toast({
        title: "Archive run failed",
        description: err instanceof Error ? err.message : "Unknown error.",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="receipt-archive-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Loading audit-log archive status...</div>
      </div>
    );
  }

  const ra = data?.receiptArchive;
  if (!ra) {
    return (
      <div className="rounded-xl p-6" style={{ border: "1px solid rgba(45,212,216,0.10)" }} data-testid="receipt-archive-panel">
        <div className="text-sm font-mono text-muted-foreground/60">Unable to fetch audit-log archive status.</div>
      </div>
    );
  }

  const enabled = ra.enabled;
  const alarming = enabled && ra.alertActive === true;
  const accent = alarming
    ? "rgba(239,68,68,0.95)"
    : enabled
    ? ra.lastError
      ? "rgba(234,179,8,0.85)"
      : "rgba(45,212,216,0.85)"
    : "rgba(229,233,240,0.55)";
  const borderAccent = alarming
    ? "rgba(239,68,68,0.35)"
    : enabled
    ? ra.lastError
      ? "rgba(234,179,8,0.25)"
      : "rgba(45,212,216,0.15)"
    : "rgba(229,233,240,0.15)";

  return (
    <div
      className="rounded-xl p-6 space-y-4"
      style={{ border: `1px solid ${borderAccent}` }}
      data-testid="receipt-archive-panel"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Archive className="w-4 h-4" style={{ color: accent }} />
          <span className="text-sm tracking-wider font-bold" style={{ color: accent }}>
            Audit-Log Archive
          </span>
        </div>
        <div className="flex items-center gap-2">
          {enabled && (
            <button
              onClick={() => runNow.mutate()}
              disabled={runNow.isPending}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-colors hover:bg-card disabled:opacity-40 disabled:cursor-not-allowed border border text-foreground/70"
              data-testid="btn-receipt-archive-run-now"
              title="Trigger an archive run now"
            >
              <RefreshCw className={`w-3 h-3 ${runNow.isPending ? "animate-spin" : ""}`} />
              {runNow.isPending ? "Running..." : "Run now"}
            </button>
          )}
          <Badge
            className={
              alarming
                ? "bg-red-500/15 text-red-400 border-red-500/40"
                : enabled
                ? ra.lastError
                  ? "bg-yellow-500/15 text-yellow-400 border-yellow-500/30"
                  : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                : "bg-white/10 text-muted-foreground border-white/20"
            }
            data-testid="receipt-archive-status"
          >
            {alarming ? (
              <span className="flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Alarm · {ra.consecutiveFailures ?? 0} consec.
              </span>
            ) : enabled ? (
              ra.lastError ? (
                <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Error</span>
              ) : (
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Scheduled</span>
              )
            ) : (
              <span className="flex items-center gap-1">Disabled</span>
            )}
          </Badge>
        </div>
      </div>

      {!enabled && (
        <div className="text-xs font-mono text-muted-foreground" data-testid="receipt-archive-disabled-reason">
          {ra.disabledReason ?? "Scheduler disabled."}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs font-mono">
        <div data-testid="receipt-archive-cadence">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Cadence</div>
          <div className="text-foreground/80">{enabled ? formatInterval(ra.intervalMs) : "—"}</div>
        </div>
        <div data-testid="receipt-archive-age-threshold">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Age threshold</div>
          <div className="text-foreground/80">{ra.ageDays > 0 ? `${ra.ageDays}d` : "—"}</div>
        </div>
        <div data-testid="receipt-archive-total-runs">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Runs / Errors</div>
          <div className="text-foreground/80">
            {ra.totalRuns.toLocaleString()} / <span className={ra.totalErrors > 0 ? "text-red-400/80" : "text-foreground/80"}>{ra.totalErrors.toLocaleString()}</span>
          </div>
        </div>
        <div data-testid="receipt-archive-lifetime-rows">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Lifetime rows updated</div>
          <div className="text-foreground/80">{ra.lifetime.rowsUpdated.toLocaleString()}</div>
        </div>
        <div data-testid="receipt-archive-lifetime-bodies">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Lifetime bodies archived</div>
          <div className="text-foreground/80">{ra.lifetime.bodiesArchived.toLocaleString()}</div>
        </div>
        <div data-testid="receipt-archive-lifetime-bytes">
          <div className="text-muted-foreground/60 uppercase tracking-wider mb-0.5">Lifetime bytes reclaimed</div>
          <div className="text-foreground/80">{formatBytes(ra.lifetime.bytesReclaimed)}</div>
        </div>
      </div>

      <div className="border-t border pt-3">
        <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider mb-2">Last run</div>
        {ra.lastRun ? (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs font-mono">
            <div data-testid="receipt-archive-last-run-at">
              <div className="text-muted-foreground/60 mb-0.5">Finished</div>
              <div className="text-foreground/80">{new Date(ra.lastRun.finishedAt).toLocaleString()}</div>
            </div>
            <div data-testid="receipt-archive-last-run-duration">
              <div className="text-muted-foreground/60 mb-0.5">Duration</div>
              <div className="text-foreground/80">{ra.lastRun.durationMs.toLocaleString()} ms</div>
            </div>
            <div data-testid="receipt-archive-last-run-cutoff">
              <div className="text-muted-foreground/60 mb-0.5">Cutoff</div>
              <div className="text-foreground/80">{new Date(ra.lastRun.cutoffIso).toLocaleString()}</div>
            </div>
            <div data-testid="receipt-archive-last-run-rows-updated">
              <div className="text-muted-foreground/60 mb-0.5">Rows updated</div>
              <div className="text-foreground/80">{ra.lastRun.rowsUpdated.toLocaleString()}</div>
            </div>
            <div data-testid="receipt-archive-last-run-bodies">
              <div className="text-muted-foreground/60 mb-0.5">Bodies archived</div>
              <div className="text-foreground/80">{ra.lastRun.bodiesArchived.toLocaleString()}</div>
            </div>
            <div data-testid="receipt-archive-last-run-bytes">
              <div className="text-muted-foreground/60 mb-0.5">Bytes reclaimed</div>
              <div className="text-foreground/80">{formatBytes(ra.lastRun.bytesReclaimed)}</div>
            </div>
          </div>
        ) : (
          <div className="text-xs font-mono text-muted-foreground/60" data-testid="receipt-archive-last-run-empty">
            No runs have completed yet.
          </div>
        )}
      </div>

      <div className="border-t border pt-3">
        <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider mb-2">Recent runs</div>
        {ra.recentRuns && ra.recentRuns.length > 0 ? (
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full text-xs font-mono" data-testid="receipt-archive-recent-runs">
              <thead>
                <tr className="text-muted-foreground/60 uppercase tracking-wider">
                  <th className="text-left font-normal pb-1.5 pr-3">Finished</th>
                  <th className="text-right font-normal pb-1.5 pr-3">Duration</th>
                  <th className="text-right font-normal pb-1.5 pr-3">Rows updated</th>
                  <th className="text-right font-normal pb-1.5 pr-3">Bodies</th>
                  <th className="text-right font-normal pb-1.5">Bytes reclaimed</th>
                </tr>
              </thead>
              <tbody>
                {ra.recentRuns.map((run, idx) => (
                  <tr
                    key={`${run.finishedAt}-${run.startedAt}-${idx}`}
                    className="text-foreground/80 border-t border"
                    data-testid={`receipt-archive-recent-run-${idx}`}
                  >
                    <td className="py-1.5 pr-3 whitespace-nowrap">{new Date(run.finishedAt).toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap">{run.durationMs.toLocaleString()} ms</td>
                    <td className="py-1.5 pr-3 text-right">{run.rowsUpdated.toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right">{run.bodiesArchived.toLocaleString()}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">{formatBytes(run.bytesReclaimed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs font-mono text-muted-foreground/60" data-testid="receipt-archive-recent-runs-empty">
            No runs have completed yet.
          </div>
        )}
      </div>

      <div className="border-t border pt-3">
        <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider mb-2">Last vacuum</div>
        {ra.lastVacuum ? (
          <div className="text-xs font-mono text-foreground/80" data-testid="receipt-archive-last-vacuum">
            {ra.lastVacuum.skipped ? (
              <span className="text-muted-foreground">
                Skipped ({ra.lastVacuum.skipped === "no_rows_updated" ? "no rows updated" : "disabled"}) at{" "}
                {new Date(ra.lastVacuum.at).toLocaleString()}
              </span>
            ) : ra.lastVacuum.ok ? (
              <span>
                <span className="text-emerald-400/80">OK</span> · {ra.lastVacuum.durationMs.toLocaleString()} ms · {new Date(ra.lastVacuum.at).toLocaleString()}
              </span>
            ) : (
              <span className="text-red-400/80">
                Failed at {new Date(ra.lastVacuum.at).toLocaleString()}: {ra.lastVacuum.error ?? "unknown error"}
              </span>
            )}
          </div>
        ) : (
          <div className="text-xs font-mono text-muted-foreground/60" data-testid="receipt-archive-last-vacuum-empty">
            No vacuum has run yet.
          </div>
        )}
      </div>

      {ra.lastError && (
        <div
          className="rounded-lg p-3 text-xs font-mono"
          style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.20)" }}
          data-testid="receipt-archive-last-error"
        >
          <div className="text-red-400/70 uppercase tracking-wider mb-1 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" /> Last error · {new Date(ra.lastError.at).toLocaleString()}
          </div>
          <div className="text-red-300/80 whitespace-pre-wrap break-words">{ra.lastError.message}</div>
        </div>
      )}

      <div className="border-t border pt-3">
        <div className="text-xs font-mono text-muted-foreground/60 uppercase tracking-wider mb-2">
          Operator alert
          {typeof ra.alertThreshold === "number" && ra.alertThreshold > 0
            ? ` · threshold ${ra.alertThreshold}`
            : ""}
        </div>
        {ra.lastAlert ? (
          <div
            className="rounded-lg p-3 text-xs font-mono"
            style={
              ra.lastAlert.kind === "failure"
                ? { background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.20)" }
                : { background: "rgba(16,185,129,0.06)", border: "1px solid rgba(16,185,129,0.20)" }
            }
            data-testid="receipt-archive-last-alert"
          >
            <div
              className={
                ra.lastAlert.kind === "failure"
                  ? "text-red-400/80 uppercase tracking-wider mb-1 flex items-center gap-1"
                  : "text-emerald-400/80 uppercase tracking-wider mb-1 flex items-center gap-1"
              }
            >
              {ra.lastAlert.kind === "failure" ? (
                <AlertTriangle className="w-3 h-3" />
              ) : (
                <CheckCircle2 className="w-3 h-3" />
              )}
              {ra.lastAlert.kind === "failure" ? "Failure" : "Recovery"} · {new Date(ra.lastAlert.at).toLocaleString()}
            </div>
            <div className="text-foreground/70">
              {ra.lastAlert.consecutiveFailures} consecutive failure
              {ra.lastAlert.consecutiveFailures === 1 ? "" : "s"} ·{" "}
              <span className={ra.lastAlert.dispatched ? "text-emerald-300/80" : "text-yellow-300/80"}>
                {ra.lastAlert.dispatched ? "email dispatched" : "email not dispatched"}
              </span>
              {ra.lastAlert.reason ? <span className="text-muted-foreground"> · {ra.lastAlert.reason}</span> : null}
            </div>
          </div>
        ) : (
          <div className="text-xs font-mono text-muted-foreground/60" data-testid="receipt-archive-last-alert-empty">
            No operator alerts have been raised.
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Model Versions Panel ──────────────────────────────────────────────────

interface ModelStalenessProviderResult {
  provider: string;
  currentModel: string;
  status: "up_to_date" | "update_available" | "unknown" | "error";
  detectedNewerModel: string | null;
  availableModels: string[];
  checkedAt: string;
  error?: string | null;
}

interface ModelStalenessCheckResult {
  openai: ModelStalenessProviderResult;
  anthropic: ModelStalenessProviderResult;
  gemini: ModelStalenessProviderResult;
  lastCheckedAt: string;
}

interface SystemAlert {
  id: number;
  alertType: string;
  provider: string;
  currentModel: string;
  detectedModel: string | null;
  detectedAt: string;
  dismissedAt: string | null;
  lastCheckedAt: string;
  checkStatus: string;
  createdAt: string;
}

interface ModelVersionsResponse {
  lastResult: ModelStalenessCheckResult | null;
  activeAlerts: SystemAlert[];
}

const MODEL_PROVIDER_LABEL: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
};

const MODEL_PROVIDER_CONSTANT: Record<string, string> = {
  openai: "OPENAI_MODEL in PROVIDER_DEFAULT_MODELS",
  anthropic: "ANTHROPIC_MODEL in PROVIDER_DEFAULT_MODELS",
  gemini: "GEMINI_MODEL in PROVIDER_DEFAULT_MODELS",
};

function ModelVersionsPanel() {
  const { toast } = useToast();

  const { data, isLoading } = useQuery<ModelVersionsResponse>({
    queryKey: ["/api/admin/model-versions"],
    refetchInterval: 60_000,
  });

  const checkNow = useMutation({
    mutationFn: () => apiRequest("POST", "/api/admin/model-versions/check"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/model-versions"] });
      toast({ title: "Model check complete", description: "Staleness status refreshed." });
    },
    onError: () => {
      toast({ title: "Check failed", description: "Could not complete model version check.", variant: "destructive" });
    },
  });

  const dismiss = useMutation({
    mutationFn: (provider: string) => apiRequest("POST", `/api/admin/model-versions/dismiss/${provider}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/model-versions"] });
    },
    onError: () => {
      toast({ title: "Dismiss failed", description: "Could not dismiss the alert.", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div
        className="rounded-xl p-6"
        style={{ border: "1px solid rgba(45,212,216,0.10)" }}
        data-testid="model-versions-panel"
      >
        <div className="text-sm font-mono text-muted-foreground/60">Loading model version status...</div>
      </div>
    );
  }

  const result = data?.lastResult ?? null;
  const activeAlerts = data?.activeAlerts ?? [];
  const hasAlerts = activeAlerts.length > 0;

  const providers: (keyof Pick<ModelStalenessCheckResult, "openai" | "anthropic" | "gemini">)[] = [
    "openai",
    "anthropic",
    "gemini",
  ];

  return (
    <div
      className="rounded-xl p-6 space-y-5"
      style={{ border: `1px solid ${hasAlerts ? "rgba(234,179,8,0.30)" : "rgba(45,212,216,0.15)"}` }}
      data-testid="model-versions-panel"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu
            className="w-4 h-4"
            style={{ color: hasAlerts ? "rgba(234,179,8,0.85)" : "rgba(45,212,216,0.85)" }}
          />
          <span
            className="text-sm tracking-wider font-bold"
            style={{ color: hasAlerts ? "rgba(234,179,8,0.85)" : "rgba(45,212,216,0.85)" }}
          >
            Model Versions
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => checkNow.mutate()}
            disabled={checkNow.isPending}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono transition-colors hover:bg-card disabled:opacity-40 disabled:cursor-not-allowed border border text-foreground/70"
            data-testid="btn-model-versions-check-now"
            title="Trigger a manual model staleness check"
          >
            <RefreshCw className={`w-3 h-3 ${checkNow.isPending ? "animate-spin" : ""}`} />
            {checkNow.isPending ? "Checking..." : "Check Now"}
          </button>
          <Badge
            className={
              hasAlerts
                ? "bg-yellow-500/15 text-yellow-400 border-yellow-500/30"
                : result
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                : "bg-white/10 text-muted-foreground border-white/20"
            }
            data-testid="model-versions-status-badge"
          >
            {hasAlerts ? (
              <span className="flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> {activeAlerts.length} update{activeAlerts.length !== 1 ? "s" : ""} available
              </span>
            ) : result ? (
              <span className="flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> Up to date
              </span>
            ) : (
              <span className="flex items-center gap-1">Never checked</span>
            )}
          </Badge>
        </div>
      </div>

      {result && (
        <div className="text-xs font-mono text-muted-foreground/60" data-testid="model-versions-last-checked">
          Last checked: {new Date(result.lastCheckedAt).toLocaleString()}
        </div>
      )}

      {/* Per-provider rows */}
      <div className="space-y-3">
        {providers.map((key) => {
          const pr = result?.[key] ?? null;
          const alert = activeAlerts.find((a) => a.provider === key) ?? null;
          const status = pr?.status ?? "unknown";
          const isUpdateAvailable = status === "update_available" || !!alert;

          return (
            <div
              key={key}
              className="rounded-lg p-3 space-y-2"
              style={{
                background: isUpdateAvailable
                  ? "rgba(234,179,8,0.05)"
                  : "rgba(255,255,255,0.02)",
                border: `1px solid ${isUpdateAvailable ? "rgba(234,179,8,0.20)" : "rgba(255,255,255,0.06)"}`,
              }}
              data-testid={`model-versions-provider-${key}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-foreground/80">
                    {MODEL_PROVIDER_LABEL[key] ?? key}
                  </span>
                  <Badge
                    className={
                      status === "up_to_date"
                        ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25 text-[10px] py-0"
                        : status === "update_available"
                        ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/25 text-[10px] py-0"
                        : status === "error"
                        ? "bg-red-500/10 text-red-400 border-red-500/25 text-[10px] py-0"
                        : "bg-card/50 text-muted-foreground/60 border text-[10px] py-0"
                    }
                    data-testid={`model-versions-status-${key}`}
                  >
                    {status === "up_to_date"
                      ? "Up to date"
                      : status === "update_available"
                      ? "Update available"
                      : status === "error"
                      ? "Error"
                      : "—"}
                  </Badge>
                </div>
                {alert && (
                  <button
                    onClick={() => dismiss.mutate(key)}
                    disabled={dismiss.isPending}
                    className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono text-muted-foreground hover:text-foreground/80 border border hover:border-white/20 transition-colors disabled:opacity-40"
                    data-testid={`btn-dismiss-model-alert-${key}`}
                    title={`Dismiss update alert for ${MODEL_PROVIDER_LABEL[key] ?? key}`}
                  >
                    <X className="w-3 h-3" /> Dismiss
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1 text-xs font-mono">
                <div data-testid={`model-versions-current-${key}`}>
                  <span className="text-muted-foreground/60">Configured: </span>
                  <span className="text-foreground/75">{pr?.currentModel ?? "—"}</span>
                </div>
                {isUpdateAvailable && (pr?.detectedNewerModel ?? alert?.detectedModel) && (
                  <div data-testid={`model-versions-newer-${key}`}>
                    <span className="text-yellow-400/60">Newer: </span>
                    <span className="text-yellow-300/80">{pr?.detectedNewerModel ?? alert?.detectedModel}</span>
                  </div>
                )}
                {pr?.checkedAt && (
                  <div className="text-muted-foreground/60">
                    Checked: {new Date(pr.checkedAt).toLocaleString()}
                  </div>
                )}
                {pr?.error && (
                  <div className="text-red-400/70 col-span-2" data-testid={`model-versions-error-${key}`}>
                    Error: {pr.error}
                  </div>
                )}
              </div>

              {isUpdateAvailable && (
                <div
                  className="text-[11px] font-mono rounded px-2 py-1"
                  style={{ background: "rgba(234,179,8,0.06)", border: "1px solid rgba(234,179,8,0.12)" }}
                  data-testid={`model-versions-update-hint-${key}`}
                >
                  <span className="text-muted-foreground/60">To upgrade: update </span>
                  <code className="text-yellow-300/70">{MODEL_PROVIDER_CONSTANT[key]}</code>
                  <span className="text-muted-foreground/60"> in </span>
                  <code className="text-yellow-300/70">server/lib/runtime/providers/index.ts</code>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!result && (
        <div className="text-xs font-mono text-muted-foreground/60" data-testid="model-versions-no-data">
          No check has been run yet. Click <strong>Check Now</strong> to fetch model availability from each provider.
        </div>
      )}
    </div>
  );
}

const TABS = [
  { value: "general", label: "General", icon: Settings },
  { value: "rules", label: "Run Rules", icon: BookOpen },
  { value: "protection", label: "IP Protection", icon: ShieldCheck },
  { value: "schema", label: "Schema Health", icon: Database },
] as const;

type TabValue = (typeof TABS)[number]["value"];

const TAB_HASH_MAP: Record<string, TabValue> = {
  general: "general",
  rules: "rules",
  protection: "protection",
  schema: "schema",
};

function getInitialTab(): TabValue {
  const hash = window.location.hash.replace("#", "");
  return TAB_HASH_MAP[hash] ?? "general";
}

export default function SettingsHub() {
  const [activeTab, setActiveTab] = useState<TabValue>(getInitialTab);

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (TAB_HASH_MAP[hash]) setActiveTab(TAB_HASH_MAP[hash]);
    };
    window.addEventListener("hashchange", onHash);
    onHash();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const handleTabChange = (value: string) => {
    setActiveTab(value as TabValue);
    window.history.replaceState(null, "", `#${value}`);
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="page-settings-hub">
      <WolfPageHeader
        title="Settings"
        subtitle="System configuration, run rules, and protection"
        icon={Settings}
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <div className="overflow-x-auto -mx-1 px-1 pb-1">
          <TabsList
            className="inline-flex h-auto p-1 gap-0.5 rounded-xl w-auto min-w-full md:min-w-0"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(45,212,216,0.12)",
            }}
          >
            {TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                data-testid={`tab-${value}`}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg transition-all data-[state=active]:bg-[rgba(45,212,216,0.12)] data-[state=active]:text-[rgba(45,212,216,0.95)]"
              >
                <Icon className="w-4 h-4" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="general" className="mt-6">
          <AdminSettings embedded />
        </TabsContent>
        <TabsContent value="rules" className="mt-6">
          <Protocols embedded />
        </TabsContent>
        <TabsContent value="protection" className="mt-6">
          <ProtocolShield embedded />
        </TabsContent>
        <TabsContent value="schema" className="mt-6 space-y-6">
          <SchemaHealthPanel />
          <ProviderHealthPanel />
          <ClassifierHealthPanel />
          <ModelVersionsPanel />
          <MirrorDriftPanel />
          <ReceiptArchivePanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
