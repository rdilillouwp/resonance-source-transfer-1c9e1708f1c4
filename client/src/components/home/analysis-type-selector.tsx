import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChevronDown, ChevronLeft, X } from "lucide-react";
import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import { type AnalysisCategory, type SelectedAnalysisType } from "@/lib/analysis-types";

export function AnalysisTypeSelector({
  analysisType,
  setAnalysisType,
  disabled,
}: {
  analysisType: SelectedAnalysisType | null;
  setAnalysisType: (v: SelectedAnalysisType | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<AnalysisCategory | null>(null);
  const { categories: dynamicCategories } = useRuntimeStats();

  function selectType(cat: AnalysisCategory, typeId: string, typeName: string) {
    setAnalysisType({
      categoryId: cat.id,
      typeId,
      typeName,
      categoryShortName: cat.shortName,
      contentType: cat.contentType,
      minTime: cat.minTime,
      maxTime: cat.maxTime,
      timeColor: cat.timeColor,
    });
    setActiveCategory(null);
    setOpen(false);
  }

  function handleOpenChange(next: boolean) {
    if (disabled) return;
    setOpen(next);
    if (!next) setActiveCategory(null);
  }

  return (
    <div className="flex items-center gap-2 flex-1 min-w-0">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            data-testid="button-analysis-type-selector"
            disabled={disabled}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all min-w-0 flex-1 cursor-pointer ${
              analysisType
                ? "border-[#00e5ff]/25 bg-[#00e5ff]/[0.06] text-white/80 hover:border-[#00e5ff]/40 hover:bg-[#00e5ff]/[0.09]"
                : "border-white/15 bg-white/[0.05] text-white/70 hover:border-white/25 hover:bg-white/[0.08] hover:text-white/80"
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            {analysisType ? (
              <>
                <span className="text-white/60 shrink-0 font-medium">{analysisType.categoryShortName}</span>
                <span className="text-white/40 shrink-0">·</span>
                <span className="text-white/80 flex-1 truncate text-left">{analysisType.typeName}</span>
                <span className="text-white/40 shrink-0">·</span>
                <span className={`font-bold shrink-0 ${analysisType.timeColor}`}>{analysisType.minTime}–{analysisType.maxTime} min</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/50" />
              </>
            ) : (
              <>
                <span className="flex-1 text-left text-white/70">Auto - Default</span>
                <span className="text-sm text-white/50 shrink-0">may take longer</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/50" />
              </>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={4}
          className="w-[min(380px,calc(100vw-2rem))] p-0 bg-[#0d0d0d] border border-white/10 shadow-2xl"
        >
          {activeCategory ? (
            <>
              <div className="px-3 py-2.5 border-b border-white/5 flex items-center gap-2">
                <button
                  data-testid="button-back-categories"
                  onClick={() => setActiveCategory(null)}
                  className="text-white/55 hover:text-white/70 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-sm text-white/60 flex-1">{activeCategory.fullName}</span>
                <span className={`text-sm font-bold ${activeCategory.timeColor}`}>
                  {activeCategory.minTime}–{activeCategory.maxTime} min
                </span>
              </div>
              <div className="px-3 py-2 border-b border-white/5">
                <p className="text-sm text-white/55 leading-relaxed">{activeCategory.description}</p>
              </div>
              <div className="divide-y divide-white/[0.04] max-h-56 overflow-y-auto">
                {activeCategory.types.map(type => (
                  <button
                    key={type.id}
                    data-testid={`analysis-type-${type.id}`}
                    onClick={() => selectType(activeCategory, type.id, type.name)}
                    className="w-full text-left px-3 py-2.5 hover:bg-white/[0.04] transition-colors group"
                  >
                    <div className="text-sm text-white/70 group-hover:text-white/80 transition-colors">{type.name}</div>
                    <div className="text-sm text-white/50 mt-0.5 leading-relaxed">{type.description}</div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 p-2 max-h-[70vh] overflow-y-auto">
              {dynamicCategories.map(cat => (
                <button
                  key={cat.id}
                  data-testid={`analysis-category-${cat.id}`}
                  onClick={() => {
                    if (cat.isFullProtocol) {
                      selectType(cat, cat.types[0].id, cat.types[0].name);
                    } else {
                      setActiveCategory(cat);
                    }
                  }}
                  className={`relative text-left px-3 py-2.5 rounded-lg border transition-all group ${
                    cat.isFullProtocol
                      ? "border-[#00e5ff]/35 hover:border-[#00e5ff]/55 shadow-[0_0_12px_rgba(0,229,255,0.08)]"
                      : "border-white/8 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/15"
                  }`}
                  style={cat.isFullProtocol ? { background: "rgba(0,229,255,0.04)" } : undefined}
                >
                  <div className="text-sm text-white/75 group-hover:text-white/80 transition-colors mb-0.5 font-medium">{cat.shortName}</div>
                  <div className="text-sm text-white/55 leading-relaxed line-clamp-2">{cat.description}</div>
                  <div className={`text-sm font-bold mt-1.5 ${cat.timeColor}`}>{cat.minTime}–{cat.maxTime} min</div>
                </button>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {analysisType && !disabled && (
        <button
          data-testid="button-clear-analysis-type"
          onClick={() => setAnalysisType(null)}
          aria-label="Clear analysis type selection"
          className="text-white/55 hover:text-white/70 transition-colors shrink-0 touch-target-inline p-1.5"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
