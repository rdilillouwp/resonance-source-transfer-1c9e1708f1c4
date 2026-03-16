import { Info } from "lucide-react";

export function SectionHelper({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <Info className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,255,255,0.25)" }} />
      <span className="text-sm text-white/40">{text}</span>
    </div>
  );
}
