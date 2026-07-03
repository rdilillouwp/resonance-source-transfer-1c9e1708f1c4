import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Settings2, ArrowLeftRight, Layers, Key, Lock, CheckCheck, Trash2,
} from "lucide-react";
import { type ProviderName, type ProviderDefaultModels, PROVIDER_LIST, formatProviderModelLabel } from "./types";
import { HelpIcon } from "./shared-ui";

export function ProviderPanel({
  selectedProvider, onSelectProvider, byokKeys, onSaveKey, onClearKey,
  multiSelectMode, selectedProviders, onToggleProvider, onSetMultiSelectMode,
  adminIntegratedProviders, providerDefaultModels,
}: {
  selectedProvider: ProviderName;
  onSelectProvider: (p: ProviderName) => void;
  byokKeys: Record<string, string>;
  onSaveKey: (provider: ProviderName, key: string) => void;
  onClearKey: (provider: ProviderName) => void;
  multiSelectMode: boolean;
  selectedProviders: ProviderName[];
  onToggleProvider: (p: ProviderName) => void;
  onSetMultiSelectMode: (enabled: boolean) => void;
  adminIntegratedProviders: string[];
  providerDefaultModels?: ProviderDefaultModels;
}) {
  const [editTarget, setEditTarget] = useState<ProviderName | null>(null);
  const [keyInput, setKeyInput] = useState("");

  const isEffectivelyIntegrated = (pid: string) => {
    const pInfo = PROVIDER_LIST.find(x => x.id === pid);
    return pInfo?.integrated || adminIntegratedProviders.includes(pid);
  };

  const handleSelect = (p: ProviderName) => {
    if (!isEffectivelyIntegrated(p) && !byokKeys[p]) {
      setEditTarget(p); setKeyInput("");
      return;
    }
    if (multiSelectMode) {
      onToggleProvider(p);
    } else {
      onSelectProvider(p); setEditTarget(null);
    }
  };

  const handleSave = () => {
    if (!editTarget || !keyInput.trim()) return;
    onSaveKey(editTarget, keyInput.trim());
    if (multiSelectMode) {
      onToggleProvider(editTarget);
    } else {
      onSelectProvider(editTarget);
    }
    setEditTarget(null); setKeyInput("");
  };

  const handleClear = (p: ProviderName, e: React.MouseEvent) => {
    e.stopPropagation();
    onClearKey(p);
    if (!multiSelectMode && selectedProvider === p) onSelectProvider("openai");
    if (editTarget === p) setEditTarget(null);
  };

  const isProviderSelected = (p: ProviderName) =>
    multiSelectMode ? selectedProviders.includes(p) : selectedProvider === p;

  return (
    <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(168,130,255,0.10)" }}>
      <div className="px-3 sm:px-4 py-1.5 sm:py-2 border-b flex items-center gap-2" style={{ borderColor: "rgba(168,130,255,0.08)", background: "rgba(168,130,255,0.02)" }}>
        <Settings2 className="w-3 h-3 shrink-0" style={{ color: "rgba(168,130,255,0.88)" }} />
        <span className="text-xs uppercase tracking-widest text-white/55 truncate">AI Model</span>
        <HelpIcon testId="help-provider-config" text={multiSelectMode ? "Select up to 3 models to compare side-by-side" : "Choose which AI model analyzes your content"} />
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <button
            data-testid="button-toggle-compare-mode"
            onClick={() => onSetMultiSelectMode(!multiSelectMode)}
            aria-label={multiSelectMode ? "Disable compare mode" : "Enable compare mode to select multiple AI models"}
            aria-pressed={multiSelectMode}
            className={`flex items-center gap-1.5 text-xs px-3 py-2.5 rounded transition-all min-h-[44px] ${
              multiSelectMode
                ? "border border-purple-400/40 text-purple-300/80"
                : "border border-white/10 text-white/60 hover:border-white/20 hover:text-white/70"
            }`}
            style={multiSelectMode ? { background: "rgba(168,130,255,0.08)" } : {}}
          >
            <ArrowLeftRight className="w-2.5 h-2.5" />
            {multiSelectMode ? "Compare Mode" : "Compare"}
          </button>
        </div>
      </div>
      {multiSelectMode && (
        <div className="px-3 py-1.5 border-b border-white/5 flex items-center gap-2" style={{ background: "rgba(168,130,255,0.03)" }}>
          <Layers className="w-2.5 h-2.5" style={{ color: "rgba(168,130,255,0.85)" }} />
          <span className="text-xs" style={{ color: "rgba(168,130,255,0.85)" }}>
            Select up to 3 models · {selectedProviders.length}/3 selected
          </span>
        </div>
      )}
      <div className="p-2.5 grid grid-cols-3 gap-2">
        {PROVIDER_LIST.map(p => {
          const selected = isProviderSelected(p.id);
          const effectiveIntegrated = isEffectivelyIntegrated(p.id);
          const hasKey = effectiveIntegrated || !!byokKeys[p.id];
          const disabled = multiSelectMode && !selected && selectedProviders.length >= 3;
          return (
            <button
              key={p.id}
              data-testid={`button-provider-${p.id}`}
              onClick={() => !disabled && handleSelect(p.id)}
              aria-label={`${p.label} AI model${selected ? ", selected" : ""}${!hasKey && !effectiveIntegrated ? ", needs API key" : ""}`}
              aria-pressed={selected}
              className={`text-left rounded-lg border p-2.5 transition-all duration-200 relative ${
                selected
                  ? "border-purple-400/40 shadow-[0_0_10px_rgba(168,130,255,0.12)]"
                  : disabled
                  ? "border-white/5 bg-white/[0.01] opacity-40 cursor-not-allowed"
                  : "border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
              }`}
            >
              {multiSelectMode && (
                <div className={`absolute top-1.5 right-1.5 w-3.5 h-3.5 rounded border flex items-center justify-center transition-all ${
                  selected ? "border-purple-400/60 bg-purple-400/20" : "border-white/15 bg-white/[0.02]"
                }`}>
                  {selected && <CheckCheck className="w-2 h-2" style={{ color: "#a882ff" }} />}
                </div>
              )}
              <div className="flex items-start justify-between gap-1 mb-1">
                <span className="text-xs font-medium text-white/70">{p.label}</span>
                {!effectiveIntegrated && hasKey && !multiSelectMode && (
                  <button
                    data-testid={`button-clear-key-${p.id}`}
                    onClick={(e) => handleClear(p.id, e)}
                    className="text-white/50 hover:text-red-400/70 transition-colors"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
              <div className="text-[11px] text-white/50 mb-0.5 truncate">{formatProviderModelLabel(p.id, providerDefaultModels)}</div>
              <div className="text-[10px] text-white/35 mb-1 leading-snug line-clamp-2">{p.guidance}</div>
              {p.integrated ? (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(168,130,255,0.70)" }}>
                  <CheckCheck className="w-2 h-2" />
                  Ready
                </div>
              ) : adminIntegratedProviders.includes(p.id) ? (
                <div data-testid={`status-admin-key-${p.id}`} className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(168,130,255,0.70)" }}>
                  <Key className="w-2 h-2" />
                  Available
                </div>
              ) : hasKey ? (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: "rgba(168,130,255,0.85)" }}>
                  <Key className="w-2 h-2" />
                  Key Active
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[11px] text-white/50">
                  <Lock className="w-2 h-2" />
                  Needs API Key
                </div>
              )}
            </button>
          );
        })}
      </div>
      {editTarget && (
        <div className="px-3 pb-3 border-t border-white/5 pt-3">
          <div className="text-xs mb-1.5 flex items-center gap-1.5" style={{ color: "rgba(229,233,240,0.68)" }}>
            <Key className="w-2.5 h-2.5" style={{ color: "rgba(168,130,255,0.85)" }} />
            Enter {editTarget.toUpperCase()} API Key
          </div>
          <div className="text-[11px] text-white/50 mb-1">
            Your key is saved in your browser and sent to our server only to make the API call on your behalf. It is never written to our database or logs.
          </div>
          {editTarget === "anthropic" && (
            <div className="text-[11px] mb-2" style={{ color: "rgba(168,130,255,0.88)" }}>
              Get your API key at <span style={{ color: "rgba(168,130,255,0.85)" }}>console.anthropic.com</span> → API Keys
            </div>
          )}
          {editTarget === "gemini" && (
            <div className="text-[11px] mb-2" style={{ color: "rgba(168,130,255,0.88)" }}>
              Get your API key at <span style={{ color: "rgba(168,130,255,0.85)" }}>aistudio.google.com</span> → Get API Key
            </div>
          )}
          {editTarget !== "anthropic" && editTarget !== "gemini" && (
            <div className="mb-2" />
          )}
          <div className="flex gap-2">
            <input
              data-testid={`input-apikey-${editTarget}`}
              type="password"
              placeholder={`${editTarget === "anthropic" ? "sk-ant-..." : "AIzaSy..."}`}
              value={keyInput}
              onChange={e => setKeyInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") handleSave(); }}
              className="flex-1 rounded-md px-2.5 py-1 text-xs font-mono text-white/70 placeholder:text-white/50 focus:outline-none"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(168,130,255,0.15)", fontSize: "16px" }}
            />
            <Button
              data-testid={`button-save-key-${editTarget}`}
              onClick={handleSave}
              disabled={!keyInput.trim()}
              size="sm"
              className="text-xs shrink-0"
              style={{ background: "rgba(168,130,255,0.85)", color: "#0b0f14" }}
            >
              Save Key
            </Button>
            <Button
              data-testid="button-cancel-key"
              onClick={() => setEditTarget(null)}
              size="sm"
              variant="outline"
              className="text-xs border-white/10 text-white/55 hover:text-white/70 shrink-0"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
