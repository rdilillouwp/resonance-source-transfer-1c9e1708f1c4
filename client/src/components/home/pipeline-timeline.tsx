import { CheckCircle2, Loader2, RefreshCw, Lock } from "lucide-react";
import { type StageState, type TimelineStage } from "./types";

function nodeClass(s: StageState) {
  switch (s) {
    case "complete":   return "node-complete" + " border border-[#00e5ff]/40 bg-[#1a1200]/60";
    case "processing": return "node-active" + " border border-[#66f0ff]/70 bg-[#1a1200]/40";
    case "retry":      return "node-retry" + " border border-yellow-500/60 bg-yellow-950/50";
    case "hardlock":   return "node-hardlock" + " border border-destructive/60 bg-red-950/50";
    case "skipped":    return "border border-white/5 bg-white/[0.01] opacity-35";
    default:           return "border border-white/8 bg-white/[0.02]";
  }
}

function nodeTextClass(s: StageState) {
  switch (s) {
    case "complete":   return "text-[#00e5ff]/80";
    case "processing": return "text-[#66f0ff]";
    case "retry":      return "text-yellow-400/80";
    case "hardlock":   return "text-destructive";
    case "skipped":    return "text-white/40 line-through";
    default:           return "text-white/50";
  }
}

function connectorClass(s: StageState) {
  switch (s) {
    case "complete":   return "bg-[#00e5ff]/30 connector-active";
    case "processing": return "bg-[#00e5ff]/30 connector-processing";
    case "hardlock":   return "bg-destructive/30";
    case "skipped":    return "bg-white/[0.03]";
    default:           return "bg-white/5";
  }
}

function NodeIcon({ state }: { state: StageState }) {
  const cls = "w-3.5 h-3.5";
  switch (state) {
    case "complete":   return <CheckCircle2 className={`${cls} text-[#00e5ff]`} />;
    case "processing": return <Loader2 className={`${cls} animate-spin`} style={{ color: "#00e5ff" }} />;
    case "retry":      return <RefreshCw className={`${cls} text-yellow-400 animate-spin`} />;
    case "hardlock":   return <Lock className={`${cls} text-destructive`} />;
    case "skipped":    return <div className="w-1.5 h-0.5 rounded-full bg-white/15" />;
    default:           return <div className="w-2 h-2 rounded-full bg-white/15" />;
  }
}

export function PipelineTimeline({ stages }: { stages: TimelineStage[] }) {
  return (
    <div className="w-full overflow-x-auto">
      <div className="flex items-start gap-0 min-w-max mx-auto py-1">
        {stages.map((stage, idx) => (
          <div key={stage.name} className="flex items-center">
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <div className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-all duration-500 ${nodeClass(stage.state)}`}
                  data-testid={`pipeline-node-${idx + 1}`}>
                  <NodeIcon state={stage.state} />
                </div>
                {(stage.retries ?? 0) > 0 && stage.state !== "skipped" && (
                  <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-yellow-500 border border-black/40 flex items-center justify-center z-10">
                    <span className="text-[12px] font-bold text-black leading-none">{stage.retries}</span>
                  </div>
                )}
              </div>
              <span className={`text-sm uppercase tracking-wider transition-colors duration-300 ${nodeTextClass(stage.state)}`}>
                {stage.name}
              </span>
            </div>
            {idx < stages.length - 1 && (
              <div className={`w-14 h-[2px] mx-2 mb-5 rounded-full transition-all duration-500 ${connectorClass(stage.state)}`} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
