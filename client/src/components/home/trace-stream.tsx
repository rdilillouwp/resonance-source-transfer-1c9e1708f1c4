import { useState, useRef, useEffect } from "react";
import { Activity } from "lucide-react";
import type { RunState, PhaseTimelineEntry } from "./types";

type TraceEvent = { id: number; time: string; type: "phase" | "system" | "error" | "activity"; message: string };

export function TraceStream({ runState, completedCount, phaseTimeline, tickerMessages, hardlockReason, sessionId }: {
  runState: RunState;
  completedCount: number;
  phaseTimeline: PhaseTimelineEntry[];
  tickerMessages: string[];
  hardlockReason: string | null;
  sessionId?: number | null;
}) {
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const traceRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef(0);
  const eventIdRef = useRef(0);

  const nowStr = () => new Date().toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });

  useEffect(() => {
    if (runState === "idle" || runState === "error") {
      setEvents([]);
      prevCountRef.current = 0;
      return;
    }
    if (runState === "running" && prevCountRef.current === 0 && completedCount === 0) {
      setEvents([{ id: ++eventIdRef.current, time: nowStr(), type: "system", message: "Analysis initiated — deep scan sequence armed" }]);
    }
  }, [runState]);

  useEffect(() => {
    if (completedCount > prevCountRef.current) {
      const newEvents: TraceEvent[] = [];
      for (let i = prevCountRef.current + 1; i <= completedCount; i++) {
        const entry = phaseTimeline.find(p => p.phaseNumber === i);
        const type = entry?.state === "hardlock" ? "error" : "phase";
        newEvents.push({
          id: ++eventIdRef.current,
          time: nowStr(),
          type,
          message: `Analysis step complete.`,
        });
      }
      setEvents(prev => [...prev, ...newEvents].slice(-40));
      prevCountRef.current = completedCount;
    }
  }, [completedCount]);

  useEffect(() => {
    if (runState === "completed") {
      setEvents(prev => [...prev, { id: ++eventIdRef.current, time: nowStr(), type: "system", message: "ANALYSIS COMPLETE — RESULTS APPROVED" }]);
    } else if (runState === "hardlocked") {
      setEvents(prev => [...prev, { id: ++eventIdRef.current, time: nowStr(), type: "error", message: `NEEDS REVIEW — ${hardlockReason ?? "Output held back for quality check"}` }]);
    }
  }, [runState]);

  useEffect(() => {
    if (tickerMessages.length > 0 && runState === "running") {
      const msg = tickerMessages[0];
      setEvents(prev => {
        if (prev.length > 0 && prev[prev.length - 1].type === "activity") {
          const updated = [...prev];
          updated[updated.length - 1] = { id: updated[updated.length - 1].id, time: nowStr(), type: "activity" as const, message: msg };
          return updated;
        }
        return [...prev, { id: ++eventIdRef.current, time: nowStr(), type: "activity" as const, message: msg }].slice(-40);
      });
    }
  }, [tickerMessages.length]);

  useEffect(() => {
    if (traceRef.current) {
      traceRef.current.scrollTop = traceRef.current.scrollHeight;
    }
  }, [events.length]);

  return (
    <div className="rounded-xl overflow-hidden" style={{ background: "#080b10", border: "1px solid rgba(0,229,255,0.10)" }} data-testid="panel-trace-stream">
      <div className="px-4 py-2 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.08)", background: "#0b0f14" }}>
        <Activity className="w-3 h-3" style={{ color: "rgba(0,229,255,0.95)" }} />
        <span className="font-orbitron text-[12px] uppercase tracking-[0.22em]" style={{ color: "rgba(0,229,255,0.95)" }}>Trace Stream</span>
        {sessionId != null && (
          <span className="font-mono text-[12px] font-bold tracking-wider px-1.5 py-0.5 rounded" data-testid="trace-session-id" style={{ color: "rgba(0,229,255,0.95)", background: "rgba(0,229,255,0.06)", border: "1px solid rgba(0,229,255,0.15)" }}>Session {sessionId}</span>
        )}
        {runState === "running" && (
          <div className="w-1.5 h-1.5 rounded-full animate-pulse ml-1" style={{ background: "#00e5ff", boxShadow: "0 0 4px rgba(0,229,255,0.88)" }} />
        )}
      </div>
      <div ref={traceRef} className="overflow-y-auto overflow-x-hidden px-4 py-2 space-y-0.5 font-mono" style={{ minHeight: 36, maxHeight: 72, scrollbarWidth: "none" }}>
        {events.length === 0 ? (
          <div className="text-[12px] py-2" style={{ color: "rgba(229,233,240,0.62)" }}>Awaiting analysis activation...</div>
        ) : events.map(ev => (
          <div key={ev.id} className="flex items-baseline gap-2 trace-row">
            <span className="shrink-0 text-[12px]" style={{ color: "rgba(0,229,255,0.38)" }}>[{ev.time}]</span>
            <span className={`text-[12px] min-w-0 break-words uppercase tracking-wider ${
              ev.type === "phase" ? "" : ev.type === "error" ? "" : ev.type === "activity" ? "" : ""
            }`} style={{
              color: ev.type === "phase" ? "rgba(0,229,255,0.90)"
                : ev.type === "error" ? "rgba(255,92,92,0.75)"
                : ev.type === "system" ? "rgba(102,240,255,0.60)"
                : "rgba(229,233,240,0.62)"
            }}>
              {ev.message}
            </span>
          </div>
        ))}
        {runState === "running" && (
          <span className="text-[12px] animate-trace-blink" style={{ color: "rgba(0,229,255,0.90)" }}>_</span>
        )}
      </div>
    </div>
  );
}
