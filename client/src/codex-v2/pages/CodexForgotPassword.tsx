/**
 * CodexForgotPassword — v2 password recovery screen.
 * DO NOT mutate original forgot-password.tsx.
 */
import { useState, FormEvent } from "react";
import { useLocation } from "wouter";
import { Key, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { CodexButton, CodexInput, WolfGearMark } from "../design-system";

const GOLD = "rgba(207,164,92,";

export default function CodexForgotPassword() {
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || "Request failed. Verify email address."); return; }
      setSuccess(true);
    } catch {
      setError("Connection error. Verify network and retry.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4" style={{ background: "#040609" }} data-testid="page-forgot-password">
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: 0, background: "radial-gradient(ellipse at 50% 30%, rgba(207,164,92,0.04) 0%, transparent 60%)" }} />

      <div className="flex flex-col items-center mb-8 relative z-10">
        <WolfGearMark size={52} />
        <div className="mt-3 text-center">
          <div className="font-mono text-[9px] tracking-[0.22em] uppercase" style={{ color: `${GOLD}0.45)` }}>URBAN WOLF PROTOCOL</div>
          <div className="font-orbitron text-xl font-bold tracking-[0.22em] mt-0.5" style={{ color: `${GOLD}0.95)` }}>RESONANCE</div>
        </div>
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="relative" style={{
          background: "linear-gradient(160deg, #0d1018 0%, #07090e 100%)",
          border: `1px solid ${GOLD}0.20)`,
          boxShadow: `inset 0 1px 0 ${GOLD}0.08), 0 24px 64px rgba(0,0,0,0.90)`,
        }}>
          <span style={{ position: "absolute", top: 0, left: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.42)`, borderLeft: `2px solid ${GOLD}0.42)` }} />
          <span style={{ position: "absolute", top: 0, right: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.42)`, borderRight: `2px solid ${GOLD}0.42)` }} />
          <span style={{ position: "absolute", bottom: 0, left: 0, width: 14, height: 14, borderBottom: `2px solid ${GOLD}0.42)`, borderLeft: `2px solid ${GOLD}0.42)` }} />
          <span style={{ position: "absolute", bottom: 0, right: 0, width: 14, height: 14, borderBottom: `2px solid ${GOLD}0.42)`, borderRight: `2px solid ${GOLD}0.42)` }} />

          <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${GOLD}0.10)`, background: `${GOLD}0.03)` }}>
            <Key className="w-3.5 h-3.5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
            <span className="font-mono text-[9px] uppercase tracking-[0.24em]" style={{ color: `${GOLD}0.50)` }}>CREDENTIAL RECOVERY</span>
          </div>

          {success ? (
            <div className="px-6 py-8 text-center space-y-3">
              <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "rgba(54,215,183,0.80)" }} />
              <div className="font-orbitron text-sm font-bold tracking-widest" style={{ color: `${GOLD}0.90)` }}>TRANSMISSION SENT</div>
              <p className="font-mono text-[11px]" style={{ color: "rgba(255,255,255,0.50)" }}>
                If an account exists for that address, a reset link has been dispatched. Check your communications.
              </p>
              <CodexButton variant="primary" onClick={() => setLocation("/login")} data-testid="button-back-to-login">
                ← AUTHENTICATION TERMINAL
              </CodexButton>
            </div>
          ) : (
            <div className="px-6 py-6 space-y-5">
              <p className="font-mono text-[11px]" style={{ color: "rgba(255,255,255,0.45)" }}>
                Enter your registered email address. A secure reset link will be transmitted if the account exists.
              </p>
              <form onSubmit={handleSubmit} className="space-y-4" data-testid="form-forgot-password">
                <CodexInput
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="operative@domain.com"
                  autoComplete="email"
                  data-testid="input-email"
                />

                {error && (
                  <div className="flex items-start gap-2 rounded-sm p-3"
                    style={{ background: "rgba(220,38,38,0.08)", border: "1px solid rgba(220,38,38,0.25)" }}
                    data-testid="alert-forgot-error">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span className="font-mono text-[11px] text-red-300/80">{error}</span>
                  </div>
                )}

                <CodexButton
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={loading || !email.trim()}
                  className="w-full justify-center mt-2"
                  data-testid="button-forgot-submit"
                >
                  {loading ? (<><Loader2 className="w-3.5 h-3.5 animate-spin" />TRANSMITTING…</>) : "SEND RESET LINK"}
                </CodexButton>
              </form>

              <div className="flex justify-center pt-1">
                <button
                  onClick={() => setLocation("/login")}
                  className="font-mono text-[9px] uppercase tracking-wider hover:opacity-80"
                  style={{ color: `${GOLD}0.40)` }}
                  data-testid="link-back-to-login"
                >
                  ← Back to Authentication
                </button>
              </div>
            </div>
          )}

          <div className="px-5 py-2 flex items-center justify-between" style={{ borderTop: `1px solid ${GOLD}0.07)`, background: `${GOLD}0.02)` }}>
            <span className="font-mono text-[8px] uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.15)" }}>URBAN WOLF PROTOCOL: RESONANCE</span>
          </div>
        </div>
      </div>
    </div>
  );
}
