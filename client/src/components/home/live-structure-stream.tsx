import { useState, useEffect, useRef } from "react";
import { Layers, Lock, Sparkles, ArrowRight, MessageCircle } from "lucide-react";
import type { StructureBlock, StructureInteractionSignal } from "./types";
import { STRUCTURE_INTERACTION_OPTIONS } from "./types";

function StructureInteractionPrompt({ onSelect, isRunning }: {
  onSelect: (signal: StructureInteractionSignal) => void;
  isRunning: boolean;
}) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !isRunning) return null;

  return (
    <div className="rounded-md px-3 py-3 transition-all duration-500 animate-in fade-in slide-in-from-bottom-2"
      style={{ background: "rgba(207,164,92,0.04)", border: "1px solid rgba(207,164,92,0.18)" }}
      data-testid="structure-interaction-prompt">
      <div className="flex items-center gap-1.5 mb-2">
        <MessageCircle className="w-3 h-3" style={{ color: "rgba(207,164,92,0.75)" }} />
        <span className="text-[11px] font-semibold tracking-wide uppercase" style={{ color: "rgba(207,164,92,0.85)" }}>
          Which of these feels most important?
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {STRUCTURE_INTERACTION_OPTIONS.map(opt => (
          <button
            key={opt.id}
            data-testid={`interaction-${opt.id}`}
            onClick={() => { onSelect(opt.id); setDismissed(true); }}
            className="px-2.5 py-1.5 rounded text-[11px] font-mono transition-all border hover:border-[rgba(207,164,92,0.40)]"
            style={{ borderColor: "rgba(207,164,92,0.15)", color: "rgba(255,255,255,0.70)", background: "rgba(207,164,92,0.03)" }}
            title={opt.desc}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <p className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(255,255,255,0.30)" }}>
        Optional · Helps shape the final synthesis
      </p>
    </div>
  );
}

export function LiveStructureStream({ blocks, isRunning }: {
  blocks: StructureBlock[];
  isRunning: boolean;
}) {
  const [visibleIds, setVisibleIds] = useState<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const newIds = blocks.map(b => b.id).filter(id => !visibleIds.has(id));
    if (newIds.length > 0) {
      const timeout = setTimeout(() => {
        setVisibleIds(prev => {
          const next = new Set(prev);
          for (const id of newIds) next.add(id);
          return next;
        });
      }, 150);
      return () => clearTimeout(timeout);
    }
  }, [blocks]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [blocks.length]);

  if (blocks.length === 0 && isRunning) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-3" data-testid="structure-stream-loading">
        <div className="relative">
          <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
            style={{ borderColor: "rgba(207,164,92,0.3)", borderTopColor: "transparent" }} />
          <Sparkles className="w-3.5 h-3.5 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ color: "rgba(207,164,92,0.7)" }} />
        </div>
        <span className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.4)" }}>
          Identifying problem structure...
        </span>
      </div>
    );
  }

  if (blocks.length === 0) return null;

  return (
    <div ref={containerRef} className="flex flex-col gap-2 overflow-y-auto max-h-[400px] pr-1" data-testid="structure-stream">
      {blocks.map((block) => {
        const isVisible = visibleIds.has(block.id);
        const isLocked = block.status === "locked";
        return (
          <div
            key={block.id}
            className="rounded-md px-3 py-2.5 transition-all duration-500"
            style={{
              opacity: isVisible ? 1 : 0,
              transform: isVisible ? "translateY(0)" : "translateY(8px)",
              background: isLocked
                ? "rgba(255,255,255,0.03)"
                : "rgba(207,164,92,0.04)",
              border: `1px solid ${isLocked
                ? "rgba(255,255,255,0.06)"
                : "rgba(207,164,92,0.15)"}`,
            }}
            data-testid={`structure-block-${block.id}`}
          >
            <div className="flex items-center gap-1.5 mb-1">
              {isLocked ? (
                <Lock className="w-3 h-3 shrink-0" style={{ color: "rgba(255,255,255,0.25)" }} />
              ) : (
                <ArrowRight className="w-3 h-3 shrink-0 animate-pulse" style={{ color: "rgba(207,164,92,0.7)" }} />
              )}
              <span className="text-[11px] font-semibold tracking-wide uppercase"
                style={{ color: isLocked ? "rgba(255,255,255,0.35)" : "rgba(207,164,92,0.85)" }}>
                {block.title}
              </span>
            </div>
            <p className="text-[12.5px] leading-relaxed pl-[18px]"
              style={{ color: isLocked ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.7)" }}>
              {block.content}
            </p>
          </div>
        );
      })}
      {isRunning && blocks.length > 0 && (
        <div className="flex items-center gap-2 py-1.5 pl-1" data-testid="structure-stream-analyzing">
          <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "rgba(207,164,92,0.6)" }} />
          <span className="text-[11px]" style={{ color: "rgba(255,255,255,0.3)" }}>
            Analyzing deeper structure...
          </span>
        </div>
      )}
    </div>
  );
}

export function StructureStreamPanel({ blocks, isRunning, completedCount, totalPhases, onInteractionSignal, interactionSignal, showInteraction }: {
  blocks: StructureBlock[];
  isRunning: boolean;
  completedCount: number;
  totalPhases: number;
  onInteractionSignal?: (signal: StructureInteractionSignal) => void;
  interactionSignal?: StructureInteractionSignal | null;
  showInteraction?: boolean;
}) {
  const [interactionShown, setInteractionShown] = useState(false);
  const interactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!showInteraction || !isRunning || interactionSignal || interactionShown) return;

    if (blocks.length >= 2) {
      setInteractionShown(true);
      return;
    }

    interactionTimerRef.current = setTimeout(() => {
      if (isRunning && !interactionSignal) {
        setInteractionShown(true);
      }
    }, 30000);

    return () => {
      if (interactionTimerRef.current) clearTimeout(interactionTimerRef.current);
    };
  }, [blocks.length, isRunning, showInteraction, interactionSignal, interactionShown]);

  useEffect(() => {
    if (!isRunning) {
      setInteractionShown(false);
      if (interactionTimerRef.current) clearTimeout(interactionTimerRef.current);
    }
  }, [isRunning]);

  return (
    <div className="rounded-lg overflow-hidden flex flex-col transition-all duration-500"
      style={{
        background: "rgba(10,12,18,0.65)",
        border: `1px solid ${isRunning ? "rgba(207,164,92,0.18)" : "rgba(255,255,255,0.06)"}`,
        boxShadow: isRunning ? "0 0 24px rgba(207,164,92,0.06)" : "none",
      }}
      data-testid="panel-structure-stream">
      <div className="px-3 py-2 border-b flex items-center justify-between shrink-0"
        style={{ borderColor: isRunning ? "rgba(207,164,92,0.10)" : "rgba(255,255,255,0.04)", background: "rgba(0,0,0,0.15)" }}>
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5" style={{ color: isRunning ? "rgba(207,164,92,0.8)" : "rgba(255,255,255,0.3)" }} />
          <span className="text-sm font-semibold tracking-wide"
            style={{ color: isRunning ? "rgba(207,164,92,0.90)" : "rgba(255,255,255,0.50)" }}>
            Analysis in Progress
          </span>
        </div>
        {isRunning && (
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded"
            style={{ background: "rgba(207,164,92,0.06)", border: "1px solid rgba(207,164,92,0.15)", color: "rgba(207,164,92,0.75)" }}>
            {completedCount}/{totalPhases}
          </span>
        )}
      </div>
      <div className="p-3 flex flex-col gap-2">
        <LiveStructureStream blocks={blocks} isRunning={isRunning} />
        {interactionShown && !interactionSignal && onInteractionSignal && (
          <StructureInteractionPrompt onSelect={onInteractionSignal} isRunning={isRunning} />
        )}
        {interactionSignal && (
          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded text-[10px] font-mono"
            style={{ background: "rgba(74,222,128,0.04)", border: "1px solid rgba(74,222,128,0.12)", color: "rgba(74,222,128,0.70)" }}
            data-testid="interaction-signal-confirmed">
            <MessageCircle className="w-2.5 h-2.5" />
            Focus signal received: {STRUCTURE_INTERACTION_OPTIONS.find(o => o.id === interactionSignal)?.label}
          </div>
        )}
      </div>
    </div>
  );
}
