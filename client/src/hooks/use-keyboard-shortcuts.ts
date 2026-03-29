import { useEffect, useCallback } from "react";

interface ShortcutActions {
  onFocusCommandInput?: () => void;
  onToggleExecutionMode?: () => void;
}

export function useKeyboardShortcuts({ onFocusCommandInput, onToggleExecutionMode }: ShortcutActions) {
  const handler = useCallback((e: KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;

    const target = e.target as HTMLElement;
    const tag = target?.tagName?.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
      if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        onFocusCommandInput?.();
      }
      return;
    }

    if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      onFocusCommandInput?.();
    }

    if (e.key === "e" || e.key === "E") {
      e.preventDefault();
      onToggleExecutionMode?.();
    }
  }, [onFocusCommandInput, onToggleExecutionMode]);

  useEffect(() => {
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handler]);
}
