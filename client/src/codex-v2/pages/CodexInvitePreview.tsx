/**
 * CodexInvitePreview — v2 personalized invite preview screen.
 * Reads invite code from route param (:code) and shows personalized pitch.
 * DO NOT mutate original invite-preview.tsx.
 */
import { useState, useEffect } from "react";
import { useParams } from "wouter";
import { Loader2, Shield, Info } from "lucide-react";
import { WolfGearMark } from "../design-system";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

export default function CodexInvitePreview() {
  const params = useParams<{ code: string }>();
  const code = params.code;

  const [data, setData] = useState<{
    recipientName: string;
    profession: string | null;
    industry: string | null;
    generatedPitch: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    (async () => {
      try {
        const res = await fetch(`/api/public/invite/preview/${encodeURIComponent(code)}`);
        if (!res.ok) {
          setError("This invite preview is not available.");
          return;
        }
        setData(await res.json());
      } catch {
        setError("Failed to load preview.");
      } finally {
        setLoading(false);
      }
    })();
  }, [code]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#040609" }}>
        <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />
        <Loader2 className="relative z-10 w-8 h-8 animate-spin" style={{ color: `${GOLD}0.70)` }} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "#040609" }}>
        <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />
        <div className="relative z-10 text-center" data-testid="text-preview-error">
          <Shield className="w-12 h-12 mx-auto mb-4" style={{ color: `${GOLD}0.35)` }} />
          <div className="font-orbitron text-sm tracking-widest mb-2" style={{ color: "rgba(229,233,240,0.65)" }}>
            PREVIEW UNAVAILABLE
          </div>
          <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
            {error || "This invite preview could not be found."}
          </div>
        </div>
      </div>
    );
  }

  const pitchParagraphs = data.generatedPitch.split(/\n\n+/).filter(p => p.trim());

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 sm:p-6"
      style={{ background: "#040609" }}
      data-testid="page-invite-preview"
    >
      <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: 0, background: "radial-gradient(ellipse at 50% 30%, rgba(207,164,92,0.04) 0%, transparent 60%)" }} />

      <div className="relative z-10 w-full max-w-2xl">
        {/* Wordmark above card */}
        <div className="flex flex-col items-center mb-6">
          <WolfGearMark size={44} />
          <div className="mt-2 text-center">
            <div className="font-mono text-[9px] tracking-[0.22em] uppercase" style={{ color: `${GOLD}0.42)` }}>URBAN WOLF PROTOCOL</div>
            <div className="font-orbitron text-base font-bold tracking-[0.22em] mt-0.5" style={{ color: `${GOLD}0.90)` }}>RESONANCE</div>
          </div>
        </div>

        <div
          className="rounded-sm overflow-hidden"
          style={{
            background: PANEL_BG,
            border: `1px solid ${GOLD}0.22)`,
            boxShadow: `0 0 60px ${GOLD}0.07), inset 0 1px 0 ${GOLD}0.08)`,
          }}
        >
          {/* Corner brackets */}
          <span style={{ position: "absolute", top: 0, left: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.38)`, borderLeft: `2px solid ${GOLD}0.38)` }} />
          <span style={{ position: "absolute", top: 0, right: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.38)`, borderRight: `2px solid ${GOLD}0.38)` }} />

          <div className="px-6 py-5 sm:px-8 sm:py-6" style={{ borderBottom: `1px solid ${GOLD}0.10)` }}>
            <div className="flex items-center gap-3 mb-3">
              <div
                className="w-10 h-10 rounded-sm flex items-center justify-center shrink-0"
                style={{ background: `${GOLD}0.07)`, border: `1.5px solid ${GOLD}0.35)`, boxShadow: `0 0 20px ${GOLD}0.10)` }}
              >
                <Shield className="w-5 h-5" style={{ color: `${GOLD}0.80)` }} />
              </div>
              <div>
                <div className="font-orbitron text-xs tracking-[0.22em] font-bold" style={{ color: `${GOLD}0.88)` }}>
                  URBAN WOLF PROTOCOL
                </div>
                <div className="text-[10px] font-mono tracking-[0.18em] uppercase" style={{ color: `${GOLD}0.45)` }}>
                  Personalized Intelligence Brief
                </div>
              </div>
            </div>
            <div style={{ height: "1px", background: `linear-gradient(90deg, transparent, ${GOLD}0.40), transparent)` }} />
          </div>

          <div className="px-6 py-6 sm:px-8 sm:py-8 space-y-5">
            <div>
              <div
                className="font-orbitron text-lg sm:text-xl tracking-wide mb-1"
                style={{ color: "rgba(229,233,240,0.92)" }}
                data-testid="text-preview-name"
              >
                {data.recipientName}
              </div>
              {(data.profession || data.industry) && (
                <div className="text-xs font-mono" style={{ color: `${GOLD}0.55)` }} data-testid="text-preview-role">
                  {[data.profession, data.industry].filter(Boolean).join(" · ")}
                </div>
              )}
            </div>

            <div className="space-y-4" data-testid="text-preview-pitch">
              {pitchParagraphs.map((paragraph, i) => (
                <p key={i} className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.75)" }}>
                  {paragraph.trim()}
                </p>
              ))}
            </div>

            <div
              className="rounded-sm px-4 py-3 text-center"
              style={{ background: `${GOLD}0.05)`, border: `1px solid ${GOLD}0.20)` }}
            >
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: `${GOLD}0.55)` }}>
                Your Access Code
              </div>
              <div
                className="font-mono text-lg font-bold tracking-[0.25em]"
                style={{ color: `${GOLD}0.92)` }}
                data-testid="text-preview-code"
              >
                {code}
              </div>
              <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.40)" }}>
                Enter this code at {typeof window !== "undefined" ? window.location.origin : ""} to begin
              </div>
            </div>

            <div
              className="rounded-sm px-3.5 py-2.5 flex items-center gap-2.5"
              style={{ background: `${GOLD}0.04)`, border: `1px solid ${GOLD}0.18)` }}
              data-testid="text-invite-limits-note"
            >
              <Info className="w-3.5 h-3.5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
              <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>
                This code has limited uses and will expire. Redeem it soon to secure your access.
              </div>
            </div>
          </div>

          <div className="px-6 py-4 sm:px-8" style={{ borderTop: `1px solid ${GOLD}0.08)`, background: "rgba(4,6,9,0.40)" }}>
            <div className="text-[10px] font-mono text-center" style={{ color: "rgba(229,233,240,0.30)" }}>
              Urban Wolf Protocol: Resonance v1.1 — Private Access
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
