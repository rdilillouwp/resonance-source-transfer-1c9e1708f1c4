import { type Suggestion } from "@/lib/suggestion-config";
import { RefreshCw } from "lucide-react";

interface SuggestionOverlayProps {
  current: Suggestion;
  visible: boolean;
  show: boolean;
}

export function SuggestionOverlay({ current, visible, show }: SuggestionOverlayProps) {
  if (!show) return null;

  return (
    <div className="absolute inset-0 pointer-events-none px-3 py-2 flex flex-col justify-start" data-testid="suggestion-overlay">
      <span
        className="text-sm font-mono transition-opacity duration-300 ease-in-out"
        style={{
          opacity: visible ? 0.45 : 0,
          color: "rgba(207, 164, 92, 0.6)",
        }}
        data-testid="text-suggestion-main"
      >
        {current.main}
      </span>
    </div>
  );
}

interface SuggestionHelperProps {
  current: Suggestion;
  visible: boolean;
  show: boolean;
}

export function SuggestionHelper({ current, visible, show }: SuggestionHelperProps) {
  if (!show) return null;

  return (
    <p
      className="text-[10px] font-mono transition-opacity duration-300 ease-in-out"
      style={{
        opacity: visible ? 0.7 : 0,
        color: "rgba(207, 164, 92, 0.45)",
      }}
      data-testid="text-suggestion-helper"
    >
      {current.helper}
    </p>
  );
}

interface SuggestionChipsProps {
  chips: Suggestion[];
  onChipClick: (suggestion: Suggestion) => void;
  show: boolean;
}

export function SuggestionChips({ chips, onChipClick, show }: SuggestionChipsProps) {
  if (!show) return null;

  const chipLabels: Record<string, string> = {
    "music-01": "5 Songs",
    "writing-01": "Journal Entry",
    "images-01": "3 Images",
    "relationships-01": "Heartbreak",
    "identity-01": "Identity Shift",
    "memory-01": "Turning Point",
    "fast-01": "Fast Start",
  };

  return (
    <div className="flex flex-wrap gap-1.5" data-testid="container-suggestion-chips">
      {chips.map((chip) => (
        <button
          key={chip.id}
          onClick={() => onChipClick(chip)}
          className="px-2.5 py-1 text-[10px] font-mono rounded-full border transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95"
          style={{
            borderColor: "rgba(207, 164, 92, 0.2)",
            background: "rgba(207, 164, 92, 0.06)",
            color: "rgba(207, 164, 92, 0.7)",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = "rgba(207, 164, 92, 0.4)";
            e.currentTarget.style.background = "rgba(207, 164, 92, 0.12)";
            e.currentTarget.style.color = "rgba(207, 164, 92, 0.9)";
            e.currentTarget.style.boxShadow = "0 0 12px rgba(207, 164, 92, 0.15)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = "rgba(207, 164, 92, 0.2)";
            e.currentTarget.style.background = "rgba(207, 164, 92, 0.06)";
            e.currentTarget.style.color = "rgba(207, 164, 92, 0.7)";
            e.currentTarget.style.boxShadow = "none";
          }}
          data-testid={`chip-suggestion-${chip.id}`}
        >
          {chipLabels[chip.id] || chip.category}
        </button>
      ))}
    </div>
  );
}

interface MoreIdeasButtonProps {
  onClick: () => void;
  show: boolean;
}

export function MoreIdeasButton({ onClick, show }: MoreIdeasButtonProps) {
  if (!show) return null;

  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 text-[10px] font-mono transition-all duration-200 cursor-pointer"
      style={{ color: "rgba(207, 164, 92, 0.4)" }}
      onMouseEnter={(e) => {
        e.currentTarget.style.color = "rgba(207, 164, 92, 0.75)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.color = "rgba(207, 164, 92, 0.4)";
      }}
      data-testid="button-more-ideas"
    >
      <RefreshCw className="w-3 h-3" />
      More ideas
    </button>
  );
}
