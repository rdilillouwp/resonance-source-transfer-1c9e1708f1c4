import { useState, useEffect, useCallback, useRef } from "react";
import { suggestions, type Suggestion, type SuggestionCategory } from "@/lib/suggestion-config";

const ROTATION_MIN_MS = 5000;
const ROTATION_MAX_MS = 7000;
const RESUME_DELAY_MS = 1500;

interface SuggestionAnalytics {
  impressions: Record<string, number>;
  chipClicks: Record<string, number>;
  prefills: number;
}

function getRandomInterval() {
  return ROTATION_MIN_MS + Math.random() * (ROTATION_MAX_MS - ROTATION_MIN_MS);
}

function getActiveSuggestions(): Suggestion[] {
  return suggestions.filter((s) => s.active);
}

const RECENT_HISTORY_SIZE = 3;

function weightedPick(pool: Suggestion[], lastCategory: SuggestionCategory | null, isFirstUse: boolean, recentIds: string[]): Suggestion {
  const deduped = lastCategory ? pool.filter((s) => s.category !== lastCategory) : pool;
  const candidates = deduped.length > 0 ? deduped : pool;
  const easyMedium = candidates.filter((s) => s.difficulty === "easy" || s.difficulty === "medium");
  let finalPool = easyMedium.length > 0 ? easyMedium : candidates;

  if (isFirstUse) {
    const optimized = finalPool.filter((s) => s.first_use_optimized);
    if (optimized.length > 0) finalPool = optimized;
  }

  const nonRecent = finalPool.filter((s) => !recentIds.includes(s.id));
  if (nonRecent.length > 0) finalPool = nonRecent;

  const priorityField = isFirstUse ? "first_use_priority" : "priority";
  const maxPriority = Math.max(...finalPool.map((s) => s[priorityField]));
  const weighted = finalPool.map((s) => ({
    suggestion: s,
    weight: maxPriority + 1 - s[priorityField],
  }));
  const totalWeight = weighted.reduce((sum, w) => sum + w.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const w of weighted) {
    roll -= w.weight;
    if (roll <= 0) return w.suggestion;
  }
  return finalPool[finalPool.length - 1];
}

export function useSmartSuggestions() {
  const pool = useRef(getActiveSuggestions());
  const isFirstUse = useRef(true);
  const recentIds = useRef<string[]>([]);
  const initialSuggestion = weightedPick(pool.current, null, true, []);
  const [current, setCurrent] = useState<Suggestion>(initialSuggestion);
  const [visible, setVisible] = useState(true);
  const [paused, setPaused] = useState(false);
  const focusedRef = useRef(false);
  const lastCategory = useRef<SuggestionCategory>(initialSuggestion.category);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const impressionCount = useRef(0);
  const analytics = useRef<SuggestionAnalytics>({
    impressions: {},
    chipClicks: {},
    prefills: 0,
  });

  const trackImpression = useCallback((id: string) => {
    analytics.current.impressions[id] = (analytics.current.impressions[id] || 0) + 1;
    impressionCount.current += 1;
    if (impressionCount.current > 5) isFirstUse.current = false;
  }, []);

  const trackChipClick = useCallback((id: string) => {
    analytics.current.chipClicks[id] = (analytics.current.chipClicks[id] || 0) + 1;
  }, []);

  const trackPrefill = useCallback(() => {
    analytics.current.prefills += 1;
  }, []);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const clearTransitionTimer = useCallback(() => {
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  }, []);

  const advance = useCallback(() => {
    setVisible(false);
    clearTransitionTimer();
    transitionTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      const next = weightedPick(pool.current, lastCategory.current, isFirstUse.current, recentIds.current);
      lastCategory.current = next.category;
      recentIds.current = [...recentIds.current.slice(-(RECENT_HISTORY_SIZE - 1)), next.id];
      setCurrent(next);
      trackImpression(next.id);
      setVisible(true);
    }, 350);
  }, [trackImpression, clearTransitionTimer]);

  const startRotation = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const tick = () => {
      if (!mountedRef.current) return;
      advance();
      timerRef.current = setTimeout(tick, getRandomInterval());
    };
    timerRef.current = setTimeout(tick, getRandomInterval());
  }, [advance]);

  const stopRotation = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const tryResume = useCallback(() => {
    if (focusedRef.current) return;
    clearResumeTimer();
    resumeTimerRef.current = setTimeout(() => {
      if (!mountedRef.current || focusedRef.current) return;
      setPaused(false);
      startRotation();
    }, RESUME_DELAY_MS);
  }, [startRotation, clearResumeTimer]);

  useEffect(() => {
    mountedRef.current = true;
    trackImpression(current.id);
    if (!paused) startRotation();
    return () => {
      mountedRef.current = false;
      stopRotation();
      clearResumeTimer();
      clearTransitionTimer();
    };
  }, []);

  const onFocus = useCallback(() => {
    focusedRef.current = true;
    setPaused(true);
    stopRotation();
    clearResumeTimer();
  }, [stopRotation, clearResumeTimer]);

  const onBlur = useCallback(
    (inputValue: string) => {
      focusedRef.current = false;
      if (!inputValue.trim()) {
        tryResume();
      }
    },
    [tryResume],
  );

  const onInputChange = useCallback(
    (value: string) => {
      if (!value.trim() && !focusedRef.current) {
        tryResume();
      } else if (value.trim()) {
        setPaused(true);
        stopRotation();
        clearResumeTimer();
      }
    },
    [tryResume, stopRotation, clearResumeTimer],
  );

  const cycleNext = useCallback(() => {
    advance();
  }, [advance]);

  const getChipSuggestions = useCallback((): Suggestion[] => {
    const categories: SuggestionCategory[] = ["Music", "Writing", "Images", "Relationships", "Identity", "Memory", "Fast Start"];
    const chips: Suggestion[] = [];
    for (const cat of categories) {
      const catItems = pool.current.filter((s) => s.category === cat);
      if (catItems.length > 0) {
        catItems.sort((a, b) => a.first_use_priority - b.first_use_priority);
        chips.push(catItems[0]);
      }
    }
    return chips;
  }, []);

  return {
    current,
    visible,
    paused,
    onFocus,
    onBlur,
    onInputChange,
    cycleNext,
    getChipSuggestions,
    trackChipClick,
    trackPrefill,
    analytics: analytics.current,
  };
}
