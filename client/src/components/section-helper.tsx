import { Info } from "lucide-react";

export function SectionHelper({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-1.5 mt-1">
      <Info className="w-3 h-3 shrink-0" style={{ color: "rgba(255,255,255,0.20)" }} />
      <span className="text-[10px] text-white/30">{text}</span>
    </div>
  );
}
