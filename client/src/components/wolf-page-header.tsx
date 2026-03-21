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
      <div style={{
        height: "2px",
        background: "linear-gradient(90deg, transparent 0%, rgba(225,29,72,0.30) 15%, rgba(0,229,255,0.55) 40%, rgba(0,229,255,0.80) 50%, rgba(0,229,255,0.55) 60%, rgba(225,29,72,0.30) 85%, transparent 100%)",
        marginBottom: "14px",
      }} />

      <div className="flex flex-col items-center gap-3">
        <div className="shrink-0"
          style={{
            position: "relative",
            width: 52,
            height: 52,
            borderRadius: "50%",
            overflow: "hidden",
            border: "1.5px solid rgba(0,229,255,0.35)",
            boxShadow: "0 0 16px rgba(0,229,255,0.14), inset 0 0 10px rgba(0,0,0,0.65)",
          }}>
          <img
            src={wolfMaskPath}
            alt=""
            style={{
              width: "160%",
              height: "160%",
              objectFit: "cover",
              objectPosition: "48% 28%",
              position: "absolute",
              top: "-18%",
              left: "-30%",
              filter: "brightness(0.80) saturate(0.90)",
            }}
          />
          <div style={{
            position: "absolute", inset: 0, borderRadius: "50%",
            background: "radial-gradient(circle at 50% 50%, transparent 42%, rgba(6,10,15,0.60) 100%)",
            pointerEvents: "none",
          }} />
        </div>

        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-2">
            <div className="shrink-0 flex items-center justify-center"
              style={{
                width: 28,
                height: 28,
                background: "linear-gradient(135deg, #111820 0%, #071014 100%)",
                border: "1px solid rgba(0,229,255,0.35)",
                boxShadow: "inset 0 1px 0 rgba(0,229,255,0.10), 0 0 14px rgba(0,229,255,0.10), inset 0 2px 8px rgba(0,0,0,0.5)",
                borderRadius: "6px",
              }}>
              <Icon className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.85)" }} />
            </div>
            <h1 className="wolf-header text-lg">{title}</h1>
          </div>
          {subtitle && (
            <p className="text-sm leading-relaxed text-center"
              style={{ color: "rgba(229,233,240,0.62)" }}>
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="ornate-divider mt-3" />
    </div>
  );
}
