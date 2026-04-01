import { useState, useEffect } from "react";
import { useParams } from "wouter";
import { Loader2, Shield, Info } from "lucide-react";

export default function InvitePreviewPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const [data, setData] = useState<{ recipientName: string; profession: string | null; industry: string | null; generatedPitch: string } | null>(null);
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
      <div className="min-h-screen flex items-center justify-center" style={{ background: "linear-gradient(160deg, #0a1018 0%, #060a10 50%, #04060a 100%)" }}>
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: "rgba(0,229,255,0.70)" }} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "linear-gradient(160deg, #0a1018 0%, #060a10 50%, #04060a 100%)" }}>
        <div className="text-center" data-testid="text-preview-error">
          <Shield className="w-12 h-12 mx-auto mb-4" style={{ color: "rgba(0,229,255,0.40)" }} />
          <div className="font-orbitron text-sm tracking-widest mb-2" style={{ color: "rgba(229,233,240,0.70)" }}>
            PREVIEW UNAVAILABLE
          </div>
          <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
            {error || "This invite preview could not be found."}
          </div>
        </div>
      </div>
    );
  }

  const pitchParagraphs = data.generatedPitch.split(/\n\n+/).filter(p => p.trim());

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6" style={{ background: "linear-gradient(160deg, #0a1018 0%, #060a10 50%, #04060a 100%)" }} data-testid="page-invite-preview">
      <div className="w-full max-w-2xl">
        <div
          className="rounded-xl overflow-hidden"
          style={{
            background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
            border: "1px solid rgba(0,229,255,0.22)",
            boxShadow: "0 0 80px rgba(0,229,255,0.08), inset 0 1px 0 rgba(0,229,255,0.08)",
          }}
        >
          <div className="px-6 py-5 sm:px-8 sm:py-6" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
            <div className="flex items-center gap-3 mb-3">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "rgba(0,229,255,0.08)", border: "1.5px solid rgba(0,229,255,0.35)", boxShadow: "0 0 20px rgba(0,229,255,0.12)" }}
              >
                <Shield className="w-5 h-5" style={{ color: "rgba(0,229,255,0.80)" }} />
              </div>
              <div>
                <div className="font-orbitron text-xs tracking-[0.20em] font-bold" style={{ color: "#00e5ff" }}>
                  URBAN WOLF PROTOCOL
                </div>
                <div className="text-[10px] font-mono tracking-[0.18em] uppercase" style={{ color: "rgba(0,229,255,0.40)" }}>
                  Personalized Intelligence Brief
                </div>
              </div>
            </div>
            <div style={{ height: "1px", background: "linear-gradient(90deg, transparent, rgba(0,229,255,0.50), transparent)" }} />
          </div>

          <div className="px-6 py-6 sm:px-8 sm:py-8 space-y-5">
            <div>
              <div className="font-orbitron text-lg sm:text-xl tracking-wide mb-1" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-preview-name">
                {data.recipientName}
              </div>
              {(data.profession || data.industry) && (
                <div className="text-xs font-mono" style={{ color: "rgba(0,229,255,0.60)" }} data-testid="text-preview-role">
                  {[data.profession, data.industry].filter(Boolean).join(" · ")}
                </div>
              )}
            </div>

            <div className="space-y-4" data-testid="text-preview-pitch">
              {pitchParagraphs.map((paragraph, i) => (
                <p key={i} className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.78)" }}>
                  {paragraph.trim()}
                </p>
              ))}
            </div>

            <div
              className="rounded-lg px-4 py-3 text-center"
              style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.18)" }}
            >
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] mb-1.5" style={{ color: "rgba(0,229,255,0.60)" }}>
                Your Access Code
              </div>
              <div className="font-mono text-lg font-bold tracking-[0.25em]" style={{ color: "#00e5ff" }} data-testid="text-preview-code">
                {code}
              </div>
              <div className="text-[10px] font-mono mt-1.5" style={{ color: "rgba(229,233,240,0.45)" }}>
                Enter this code at {typeof window !== "undefined" ? window.location.origin : ""} to begin
              </div>
            </div>

            <div
              className="rounded-lg px-3.5 py-2.5 flex items-center gap-2.5"
              style={{ background: "rgba(255,191,36,0.04)", border: "1px solid rgba(255,191,36,0.15)" }}
              data-testid="text-invite-limits-note"
            >
              <Info className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(255,191,36,0.6)" }} />
              <div className="text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>
                This code has limited uses and will expire. Redeem it soon to secure your access.
              </div>
            </div>
          </div>

          <div className="px-6 py-4 sm:px-8" style={{ borderTop: "1px solid rgba(0,229,255,0.08)", background: "rgba(4,7,12,0.40)" }}>
            <div className="text-[10px] font-mono text-center" style={{ color: "rgba(229,233,240,0.35)" }}>
              Urban Wolf Protocol: Resonance v1.1 — Private Access
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
