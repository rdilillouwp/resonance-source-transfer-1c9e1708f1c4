import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Loader2, Zap, Clock, TrendingUp, CheckCircle2, XCircle, AlertTriangle, Timer, BarChart3, Square, Activity } from "lucide-react";
import { apiRequest, adminFetch } from "@/lib/queryClient";

interface TestModule {
  moduleId: string;
  phaseOrder: number;
  status: "PENDING" | "PASS" | "FAIL" | "HARDLOCKED";
  durationMs: number | null;
  startOffsetMs: number | null;
  retries: number;
  validatorsRun: number;
  dependencyBreaches: number;
}

interface TestRunResult {
  runId: number;
  status: "running" | "completed" | "hardlocked" | "cancelled";
  totalModules: number;
  completedCount: number;
  modules: TestModule[];
  serverStartedAt?: number;
  serverCompletedAt?: number | null;
  aggregated: {
    passCount: number;
    failCount: number;
    hardlockCount: number;
    longestMs: number | null;
    longestModule: string | null;
    shortestMs: number | null;
    shortestModule: string | null;
    averageMs: number | null;
    wallClockMs: number | null;
    estimatedSequentialMs: number | null;
    concurrencyEfficiency: string | null;
  };
}

function formatMs(ms: number | null): string {
  if (ms === null) return "-";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

function ModuleTile({ module, isRunning }: { module: TestModule; isRunning: boolean }) {
  const isPending = module.status === "PENDING";
  const isActive = isPending && isRunning;

  const bgClass =
    module.status === "PASS" ? "bg-green-500/10 border-green-500/30 text-green-400" :
    module.status === "FAIL" ? "bg-red-500/10 border-red-500/30 text-red-400" :
    module.status === "HARDLOCKED" ? "bg-red-900/20 border-red-800/50 text-red-300" :
    isActive ? "bg-amber-500/10 border-amber-500/30 text-amber-400" :
    "bg-white/3 border-white/8 text-muted-foreground/60";

  const statusIcon =
    module.status === "PASS" ? <CheckCircle2 className="w-3 h-3" /> :
    module.status === "FAIL" ? <XCircle className="w-3 h-3" /> :
    module.status === "HARDLOCKED" ? <AlertTriangle className="w-3 h-3" /> :
    isActive ? <Loader2 className="w-3 h-3 animate-spin" /> :
    null;

  return (
    <div
      data-testid={`tile-module-${module.moduleId}`}
      className={`relative rounded-lg border p-2.5 flex flex-col gap-1 transition-all duration-300 ${bgClass} ${isActive ? "animate-pulse" : ""}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono font-bold tracking-wider">{module.moduleId}</span>
        {statusIcon}
      </div>
      <div className="text-[10px] font-mono opacity-80">
        {module.durationMs !== null ? formatMs(module.durationMs) : isActive ? "running…" : "pending"}
      </div>
      {module.retries > 0 && (
        <div className="text-[9px] font-mono opacity-60">{module.retries}r</div>
      )}
    </div>
  );
}

export default function TestRun() {
  const [input, setInput] = useState("");
  const [provider, setProvider] = useState<"openai" | "anthropic" | "gemini">("openai");
  const [runId, setRunId] = useState<number | null>(null);
  const [runComplete, setRunComplete] = useState(false);
  const [liveWallClockMs, setLiveWallClockMs] = useState<number | null>(null);
  const [tickerEvents, setTickerEvents] = useState<string[]>([]);
  const [stopping, setStopping] = useState(false);
  const wallClockRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wallClockStartRef = useRef<number | null>(null);
  const prevCompletedRef = useRef<number>(0);
  const serverStartRef = useRef<number | null>(null);

  const clearWallClock = () => {
    if (wallClockRef.current) { clearInterval(wallClockRef.current); wallClockRef.current = null; }
  };

  const startWallClock = () => {
    clearWallClock();
    wallClockStartRef.current = Date.now();
    serverStartRef.current = null;
    setLiveWallClockMs(0);
    wallClockRef.current = setInterval(() => {
      const anchor = serverStartRef.current ?? wallClockStartRef.current;
      if (anchor !== null) {
        setLiveWallClockMs(Date.now() - anchor);
      }
    }, 100);
  };

  useEffect(() => () => clearWallClock(), []);

  const startMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, string> = { input, provider };
      const res = await apiRequest("POST", "/api/admin/test-run", payload);
      return res.json();
    },
    onSuccess: (data: { runId: number }) => {
      setRunId(data.runId);
      setRunComplete(false);
      setTickerEvents([]);
      prevCompletedRef.current = 0;
      startWallClock();
    },
  });

  const { data: testResult } = useQuery<TestRunResult>({
    queryKey: ["/api/admin/test-run", runId],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/test-run/${runId}`);
      if (!res.ok) throw new Error("Failed to fetch test run");
      return res.json();
    },
    enabled: runId !== null && !runComplete,
    refetchInterval: (query) => {
      const data = query.state.data as TestRunResult | undefined;
      if (data?.serverStartedAt && serverStartRef.current === null) {
        serverStartRef.current = data.serverStartedAt;
      }
      if (data?.status === "completed" || data?.status === "hardlocked" || data?.status === "cancelled") {
        setRunComplete(true);
        clearWallClock();
        if (data?.serverStartedAt && data?.serverCompletedAt) {
          setLiveWallClockMs(data.serverCompletedAt - data.serverStartedAt);
        }
        return false;
      }
      if (data?.completedCount !== undefined) {
        const newCount = data.completedCount;
        const prev = prevCompletedRef.current;
        if (newCount > prev) {
          const newEvents: string[] = [];
          for (let i = prev; i < newCount; i++) {
            const mod = data.modules?.[i];
            if (mod) {
              const timing = mod.durationMs !== null ? ` - ${formatMs(mod.durationMs)}` : "";
              const event = `${mod.moduleId}: ${mod.status}${timing}${mod.retries > 0 ? ` (${mod.retries}r)` : ""}`;
              newEvents.push(event);
            }
          }
          if (newEvents.length) {
            setTickerEvents(prev => [...newEvents, ...prev].slice(0, 12));
          }
          prevCompletedRef.current = newCount;
        }
      }
      return 2000;
    },
  });

  const handleStop = async () => {
    if (!runId || stopping) return;
    setStopping(true);
    try {
      await adminFetch(`/api/admin/test-run/${runId}/stop`, { method: "POST" });
    } catch { }
    clearWallClock();
    setRunComplete(true);
    setStopping(false);
  };

  const isRunning = testResult?.status === "running" || (runId !== null && !runComplete && !testResult);
  const agg = testResult?.aggregated;
  const modules = testResult?.modules ?? [];
  const completedCount = testResult?.completedCount ?? 0;
  const totalModules = testResult?.totalModules ?? 24;
  const completedModules = modules.filter(m => m.status !== "PENDING" && m.durationMs !== null);
  const sortedByDuration = [...completedModules].sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0));

  function handleReset() {
    clearWallClock();
    setRunId(null);
    setRunComplete(false);
    setInput("");
    setLiveWallClockMs(null);
    setTickerEvents([]);
    prevCompletedRef.current = 0;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <div className="flex items-center gap-3 mb-1">
          <div className="w-7 h-7 rounded-md bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-white to-white/60 bg-clip-text text-transparent">
            Runtime Test
          </h1>
        </div>
        <p className="text-muted-foreground mt-1 text-sm">
          Executes all 24 protocol modules simultaneously to measure real execution timing. Use results to calibrate user-facing ETA estimates.
        </p>
      </div>

      {runId === null && (
        <Card className="border-amber-500/15">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-mono text-amber-400/80 tracking-wider">CONFIGURE TEST</CardTitle>
            <CardDescription className="text-xs">
              Provide representative input content. All 21 modules will execute concurrently against this input. Results reflect real AI model timing under concurrent load.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <span className="text-[10px] font-mono text-muted-foreground/60 tracking-wider">PROVIDER</span>
              <div data-testid="select-provider" className="flex gap-2">
                {(["openai", "anthropic", "gemini"] as const).map(p => (
                  <button
                    key={p}
                    data-testid={`button-provider-${p}`}
                    onClick={() => setProvider(p)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-mono border transition-all ${
                      provider === p
                        ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                        : "bg-white/3 border-white/10 text-muted-foreground/60 hover:text-muted-foreground hover:border-white/20"
                    }`}
                  >
                    {p.toUpperCase()}
                  </button>
                ))}
              </div>
              {provider !== "openai" && (
                <p className="text-[10px] font-mono text-muted-foreground/60">Admin key, no entry required</p>
              )}
            </div>
            <Textarea
              data-testid="input-test-content"
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Enter test content here. Use content similar to what real users submit to get accurate timing data."
              className="min-h-[160px] font-mono text-sm bg-white/[0.03] border-white/10 resize-none text-foreground/80 placeholder:text-muted-foreground/40"
              maxLength={10000}
            />
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-muted-foreground/60">{input.length} / 10,000 chars</span>
              <Button
                data-testid="button-start-test"
                onClick={() => startMutation.mutate()}
                disabled={!input.trim() || startMutation.isPending}
                className="bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 hover:border-amber-500/50 font-mono text-xs tracking-widest"
                variant="outline"
              >
                {startMutation.isPending ? (
                  <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" /> INITIATING…</>
                ) : (
                  <><Zap className="w-3.5 h-3.5 mr-2" /> RUN CONCURRENT TEST</>
                )}
              </Button>
            </div>
            {startMutation.isError && (
              <p className="text-xs text-red-400 font-mono">
                {(startMutation.error as Error)?.message ?? "Failed to start test run"}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {runId !== null && (
        <>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div data-testid="status-run-status" className="flex items-center gap-2 text-xs font-mono">
                {isRunning ? (
                  <><Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin" /><span className="text-amber-400">EXECUTING: {completedCount} / {totalModules} modules complete</span></>
                ) : testResult?.status === "hardlocked" ? (
                  <><AlertTriangle className="w-3.5 h-3.5 text-red-400" /><span className="text-red-400">HARDLOCKED: run ended with breach</span></>
                ) : testResult?.status === "cancelled" ? (
                  <><Square className="w-3.5 h-3.5 text-muted-foreground/60" /><span className="text-muted-foreground/60">STOPPED: run cancelled</span></>
                ) : (
                  <><CheckCircle2 className="w-3.5 h-3.5 text-green-400" /><span className="text-green-400">COMPLETE: all modules finished</span></>
                )}
              </div>
              <span className="text-[10px] font-mono text-muted-foreground/40">RUN #{runId}</span>
              {isRunning && liveWallClockMs !== null && (
                <span className="text-[10px] font-mono text-amber-400/60 border border-amber-500/20 px-2 py-0.5 rounded">
                  {formatMs(liveWallClockMs)} elapsed
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isRunning && (
                <Button
                  data-testid="button-stop-test"
                  variant="outline"
                  size="sm"
                  className="text-xs font-mono text-red-400/70 hover:text-red-400 border-red-500/20 hover:border-red-500/40 hover:bg-red-950/20"
                  onClick={handleStop}
                  disabled={stopping}
                >
                  {stopping
                    ? <><Loader2 className="w-3 h-3 mr-1.5 animate-spin" />Stopping…</>
                    : <><Square className="w-3 h-3 mr-1.5 fill-current" />Stop Run</>
                  }
                </Button>
              )}
              {!isRunning && (
                <Button
                  data-testid="button-new-test"
                  variant="ghost"
                  size="sm"
                  className="text-xs font-mono text-muted-foreground/60 hover:text-foreground/70"
                  onClick={handleReset}
                >
                  NEW TEST
                </Button>
              )}
            </div>
          </div>

          {isRunning && (
            <div className="space-y-1.5">
              <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500/60 rounded-full transition-all duration-700"
                  data-testid="admin-progress-bar"
                  style={{ width: `${Math.max(2, (completedCount / totalModules) * 100)}%` }}
                />
              </div>
              <div className="text-[9px] font-mono text-muted-foreground/40 flex items-center justify-between">
                <span>{completedCount} of {totalModules} modules complete</span>
                <span>{Math.round((completedCount / totalModules) * 100)}%</span>
              </div>
            </div>
          )}

          <Card className="border-amber-500/10">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-mono text-muted-foreground tracking-wider">MODULE EXECUTION GRID</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                {(modules.length > 0 ? modules : Array.from({ length: 21 }, (_, i) => ({
                  moduleId: `M${String(i + 1).padStart(2, "0")}`,
                  phaseOrder: i + 1,
                  status: "PENDING" as const,
                  durationMs: null,
                  startOffsetMs: null,
                  retries: 0,
                  validatorsRun: 0,
                  dependencyBreaches: 0,
                }))).map(mod => (
                  <ModuleTile key={mod.moduleId} module={mod} isRunning={isRunning} />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 sm:gap-4 mt-4 text-[10px] font-mono text-muted-foreground/60">
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-green-500/40 inline-block" /> PASS</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-red-500/40 inline-block" /> FAIL</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-red-900/60 inline-block" /> HARDLOCKED</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-amber-500/40 inline-block" /> RUNNING</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-white/8 inline-block" /> PENDING</span>
              </div>
            </CardContent>
          </Card>

          {isRunning && tickerEvents.length > 0 && (
            <Card className="border-white/5">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-mono text-muted-foreground/60 tracking-wider flex items-center gap-2">
                  <Activity className="w-3 h-3 text-amber-400/60 animate-pulse" />LIVE EXECUTION FEED
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="space-y-1">
                  {tickerEvents.map((event, i) => (
                    <div key={i} className={`flex items-center gap-2 text-[10px] font-mono transition-opacity ${i === 0 ? "text-foreground/70 opacity-100" : "text-muted-foreground/60 opacity-60"}`}>
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        event.includes("PASS") ? "bg-green-500/70"
                        : event.includes("HARDLOCKED") ? "bg-red-400/70"
                        : event.includes("FAIL") ? "bg-red-500/70"
                        : "bg-amber-400/70"
                      }`} />
                      {event}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {agg && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card className="border-white/5">
                <CardContent className="pt-4 pb-3">
                  <div className="flex items-center gap-2 mb-1">
                    <TrendingUp className="w-3.5 h-3.5 text-red-400" />
                    <span className="text-[10px] font-mono text-muted-foreground/60">LONGEST</span>
                  </div>
                  <div data-testid="metric-longest" className="text-xl font-bold font-mono text-white">
                    {formatMs(agg.longestMs)}
                  </div>
                  {agg.longestModule && (
                    <div className="text-[10px] font-mono text-muted-foreground/60 mt-0.5">{agg.longestModule}</div>
                  )}
                </CardContent>
              </Card>
              <Card className="border-white/5">
                <CardContent className="pt-4 pb-3">
                  <div className="flex items-center gap-2 mb-1">
                    <Timer className="w-3.5 h-3.5 text-green-400" />
                    <span className="text-[10px] font-mono text-muted-foreground/60">SHORTEST</span>
                  </div>
                  <div data-testid="metric-shortest" className="text-xl font-bold font-mono text-white">
                    {formatMs(agg.shortestMs)}
                  </div>
                  {agg.shortestModule && (
                    <div className="text-[10px] font-mono text-muted-foreground/60 mt-0.5">{agg.shortestModule}</div>
                  )}
                </CardContent>
              </Card>
              <Card className="border-white/5">
                <CardContent className="pt-4 pb-3">
                  <div className="flex items-center gap-2 mb-1">
                    <Clock className="w-3.5 h-3.5 text-blue-400" />
                    <span className="text-[10px] font-mono text-muted-foreground/60">AVERAGE</span>
                  </div>
                  <div data-testid="metric-average" className="text-xl font-bold font-mono text-white">
                    {formatMs(agg.averageMs)}
                  </div>
                </CardContent>
              </Card>
              <Card className="border-white/5">
                <CardContent className="pt-4 pb-3">
                  <div className="flex items-center gap-2 mb-1">
                    <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[10px] font-mono text-muted-foreground/60">EFFICIENCY</span>
                  </div>
                  <div data-testid="metric-efficiency" className="text-xl font-bold font-mono text-amber-300">
                    {agg.concurrencyEfficiency ?? "-"}
                  </div>
                  <div className="text-[9px] font-mono text-muted-foreground/40 mt-0.5">speedup vs sequential</div>
                </CardContent>
              </Card>
            </div>
          )}

          {agg && (isRunning || agg.wallClockMs !== null || agg.estimatedSequentialMs !== null) && (
            <Card className="border-amber-500/10">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-mono text-amber-400/70 tracking-wider">ETA CALIBRATION DATA</CardTitle>
                <CardDescription className="text-xs">
                  Compare wall-clock time (concurrent) against estimated sequential time to set accurate user-facing estimates.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-wider">Wall-Clock (concurrent)</div>
                    <div data-testid="metric-wall-clock" className={`text-2xl font-bold font-mono ${isRunning ? "text-amber-300" : "text-white"}`}>
                      {isRunning && liveWallClockMs !== null
                        ? <>{formatMs(liveWallClockMs)}<span className="text-xs text-muted-foreground/60 ml-1 animate-pulse">live</span></>
                        : agg.wallClockMs !== null ? formatMs(agg.wallClockMs) : "-"}
                    </div>
                    <div className="text-[9px] font-mono text-muted-foreground/40">actual elapsed time for this run</div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-wider">Est. Sequential</div>
                    <div data-testid="metric-sequential" className="text-2xl font-bold font-mono text-foreground/70">
                      {agg.estimatedSequentialMs !== null ? formatMs(agg.estimatedSequentialMs) : "-"}
                    </div>
                    <div className="text-[9px] font-mono text-muted-foreground/40">sum of all module durations</div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-wider">Module Outcomes</div>
                    <div className="flex items-center gap-3 mt-1">
                      <span data-testid="metric-pass-count" className="text-lg font-bold font-mono text-green-400">{agg.passCount}<span className="text-[10px] text-muted-foreground/60 ml-1">PASS</span></span>
                      <span data-testid="metric-fail-count" className="text-lg font-bold font-mono text-red-400">{agg.failCount}<span className="text-[10px] text-muted-foreground/60 ml-1">FAIL</span></span>
                      {agg.hardlockCount > 0 && (
                        <span data-testid="metric-hardlock-count" className="text-lg font-bold font-mono text-red-300">{agg.hardlockCount}<span className="text-[10px] text-muted-foreground/60 ml-1">LOCK</span></span>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {sortedByDuration.length > 0 && (
            <Card className="border-white/5">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-mono text-muted-foreground tracking-wider">PERFORMANCE REPORT</CardTitle>
                <CardDescription className="text-xs">
                  Modules sorted by duration, slowest first. Use this to identify bottlenecks that inflate sequential run times.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="border-b border-white/8 text-muted-foreground/60 text-[10px]">
                        <th className="text-left pb-2 pr-4">MODULE</th>
                        <th className="text-right pb-2 pr-4">DURATION</th>
                        <th className="text-right pb-2 pr-4">START OFFSET</th>
                        <th className="text-center pb-2 pr-4">STATUS</th>
                        <th className="text-center pb-2 pr-4">RETRIES</th>
                        <th className="text-center pb-2 pr-4">VALIDATORS</th>
                        <th className="text-center pb-2">BREACH</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {sortedByDuration.map(mod => (
                        <tr
                          key={mod.moduleId}
                          data-testid={`row-module-${mod.moduleId}`}
                          className="hover:bg-white/2 transition-colors"
                        >
                          <td className="py-2 pr-4 font-bold text-foreground/80">{mod.moduleId}</td>
                          <td className="py-2 pr-4 text-right text-foreground/70">{formatMs(mod.durationMs)}</td>
                          <td className="py-2 pr-4 text-right text-muted-foreground/60">{formatMs(mod.startOffsetMs)}</td>
                          <td className="py-2 pr-4 text-center">
                            <Badge
                              variant="outline"
                              className={
                                mod.status === "PASS" ? "border-green-500/30 text-green-400 text-[9px]" :
                                mod.status === "HARDLOCKED" ? "border-red-800/50 text-red-300 text-[9px]" :
                                "border-red-500/30 text-red-400 text-[9px]"
                              }
                            >
                              {mod.status}
                            </Badge>
                          </td>
                          <td className="py-2 pr-4 text-center text-muted-foreground">{mod.retries}</td>
                          <td className="py-2 pr-4 text-center text-muted-foreground">{mod.validatorsRun}</td>
                          <td className="py-2 text-center">
                            {mod.dependencyBreaches > 0
                              ? <AlertTriangle className="w-3 h-3 text-red-400 mx-auto" />
                              : <span className="text-muted-foreground/40">-</span>
                            }
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
