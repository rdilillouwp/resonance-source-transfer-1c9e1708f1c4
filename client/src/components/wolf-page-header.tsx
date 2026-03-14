import wolfMaskPath from "@assets/D2F6D6BE-55E5-48CE-AA36-8B6166934DEE_1773213051756.png";
import type { LucideIcon } from "lucide-react";
import { createContext, useContext } from "react";

const EmbeddedContext = createContext(false);

export function EmbeddedProvider({ children }: { children: React.ReactNode }) {
  return <EmbeddedContext.Provider value={true}>{children}</EmbeddedContext.Provider>;
}

interface WolfPageHeaderProps {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
}

export function WolfPageHeader({ title, subtitle, icon: Icon }: WolfPageHeaderProps) {
  const isEmbedded = useContext(EmbeddedContext);
  if (isEmbedded) return null;
  return (
    <div className="relative mb-6">
      {/* Top accent bar */}
      <div style={{
        height: "2px",
        background: "linear-gradient(90deg, transparent 0%, rgba(249,115,22,0.30) 15%, rgba(207,164,92,0.55) 40%, rgba(207,164,92,0.80) 50%, rgba(207,164,92,0.55) 60%, rgba(249,115,22,0.30) 85%, transparent 100%)",
        marginBottom: "14px",
      }} />

      <div className="flex items-center gap-4">
        {/* Icon in gold box */}
        <div className="shrink-0 flex items-center justify-center"
          style={{
            width: 38,
            height: 38,
            background: "linear-gradient(135deg, #111820 0%, #07090e 100%)",
            border: "1px solid rgba(207,164,92,0.35)",
            boxShadow: "inset 0 1px 0 rgba(207,164,92,0.10), 0 0 14px rgba(207,164,92,0.10), inset 0 2px 8px rgba(0,0,0,0.5)",
            borderRadius: "6px",
          }}>
          <Icon className="w-4 h-4" style={{ color: "rgba(207,164,92,0.85)" }} />
        </div>

        {/* Title + subtitle */}
        <div className="flex-1 min-w-0">
          <h1 className="wolf-header text-[18px]">{title}</h1>
          {subtitle && (
            <p className="font-mono text-[9px] tracking-[0.22em] uppercase mt-0.5"
              style={{ color: "rgba(207,164,92,0.40)" }}>
              {subtitle}
            </p>
          )}
        </div>

        {/* Wolf mask watermark */}
        <div className="shrink-0 hidden sm:block"
          style={{
            width: 28,
            height: 28,
            borderRadius: "50%",
            overflow: "hidden",
            border: "1px solid rgba(207,164,92,0.20)",
            opacity: 0.45,
          }}>
          <img
            src={wolfMaskPath}
            alt=""
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "center 18%",
              filter: "brightness(0.70) saturate(0.80)",
            }}
          />
        </div>
      </div>

      {/* Ornate divider */}
      <div className="ornate-divider mt-3" />
    </div>
  );
}
