import { useEffect, useRef, useState } from "react";

export interface LiveFlag {
  id: string;
  text: string;
}

export type DifficultyEstimate = "trivial" | "express" | "analyze" | "deep";

export interface LiveInputAnalysis {
  contradictions: LiveFlag[];
  assumptions: LiveFlag[];
  missingContext: LiveFlag[];
  difficultyEstimate: DifficultyEstimate;
  inevitable: boolean;
  isPersonalAdvisory?: boolean;
  skipped?: boolean;
}

const EMPTY: LiveInputAnalysis = {
  contradictions: [],
  assumptions: [],
  missingContext: [],
  difficultyEstimate: "express",
  inevitable: false,
  skipped: true,
};

interface Options {
  enabled?: boolean;
  debounceMs?: number;
  minWords?: number;
}

export function useLiveInputAnalyzer(input: string, options: Options = {}) {
  const { enabled = true, debounceMs = 600, minWords = 6 } = options;
  const [analysis, setAnalysis] = useState<LiveInputAnalysis>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [lastAnalyzedInput, setLastAnalyzedInput] = useState<string>("");
  const requestSeqRef = useRef(0);
  const inflightControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) {
      setAnalysis(EMPTY);
      setLoading(false);
      return;
    }
    const trimmed = input.trim();
    const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
    if (wordCount < minWords) {
      setAnalysis(EMPTY);
      setLoading(false);
      if (inflightControllerRef.current) {
        inflightControllerRef.current.abort();
        inflightControllerRef.current = null;
      }
      return;
    }
    if (trimmed === lastAnalyzedInput) return;

    const handle = window.setTimeout(async () => {
      const seq = ++requestSeqRef.current;
      if (inflightControllerRef.current) inflightControllerRef.current.abort();
      const controller = new AbortController();
      inflightControllerRef.current = controller;
      setLoading(true);
      try {
        const res = await fetch("/api/public/live-input-analyze", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: trimmed }),
          signal: controller.signal,
        });
        if (!res.ok) {
          if (seq === requestSeqRef.current) {
            setAnalysis(EMPTY);
            setLoading(false);
          }
          return;
        }
        const data = await res.json() as LiveInputAnalysis;
        if (seq === requestSeqRef.current) {
          setAnalysis({
            contradictions: data.contradictions || [],
            assumptions: data.assumptions || [],
            missingContext: data.missingContext || [],
            difficultyEstimate: data.difficultyEstimate || "express",
            inevitable: data.inevitable === true,
            isPersonalAdvisory: data.isPersonalAdvisory === true,
            skipped: data.skipped === true,
          });
          setLastAnalyzedInput(trimmed);
          setLoading(false);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (seq === requestSeqRef.current) {
          setAnalysis(EMPTY);
          setLoading(false);
        }
      }
    }, debounceMs);

    return () => {
      window.clearTimeout(handle);
    };
  }, [input, enabled, debounceMs, minWords, lastAnalyzedInput]);

  const flagCount = analysis.contradictions.length + analysis.assumptions.length + analysis.missingContext.length;

  return {
    analysis,
    loading,
    flagCount,
    hasFlags: flagCount > 0,
  };
}

export function reportLiveInputTelemetry(event: "flags_seen" | "flags_edited_away" | "submitted_with_flags" | "submitted_without_flags", flagCounts: { contradictions: number; assumptions: number; missingContext: number }, sessionId?: number | null) {
  // Fire-and-forget; never block the user.
  try {
    fetch("/api/public/live-input-telemetry", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, flagCounts, sessionId: sessionId ?? null }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore
  }
}
