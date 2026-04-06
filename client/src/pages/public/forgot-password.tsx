import { useState } from "react";
import { useLocation } from "wouter";
import { Input } from "@/components/ui/input";
import { Mail, Loader2, ArrowLeft, CheckCircle2 } from "lucide-react";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

export default function ForgotPasswordPage() {
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.message || "Request failed.");
      } else {
        setSent(true);
      }
    } catch {
      setError("Connection error. Please try again.");
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: "#040609" }}>
      <div className="fixed inset-0 pointer-events-none codex-grid-bg" style={{ zIndex: 0 }} />

      <div className="relative z-10 w-full max-w-sm px-4 animate-in fade-in duration-300">
        <div className="text-center space-y-3 mb-6">
          <div
            className="w-12 h-12 rounded-sm flex items-center justify-center mx-auto"
            style={{
              background: `${GOLD}0.06)`,
              border: `1.5px solid ${GOLD}0.40)`,
              boxShadow: `0 0 20px ${GOLD}0.12)`,
            }}
          >
            <Mail className="w-5 h-5" style={{ color: `${GOLD}0.80)` }} />
          </div>
          <div>
            <div className="font-orbitron text-[11px] tracking-[0.25em] uppercase mb-1" style={{ color: `${GOLD}0.55)` }}>
              URBAN WOLF PROTOCOL
            </div>
            <h1 className="font-orbitron text-lg tracking-wider" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-forgot-title">
              RESET PASSWORD
            </h1>
            <p className="text-[11px] font-mono mt-1" style={{ color: "rgba(229,233,240,0.45)" }}>
              Enter your email to receive a reset link
            </p>
          </div>
        </div>

        {sent ? (
          <div
            className="rounded-sm p-6 text-center space-y-4"
            style={{ background: PANEL_BG, border: `1px solid rgba(34,197,94,0.25)`, boxShadow: "0 0 30px rgba(34,197,94,0.06)" }}
          >
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "rgba(34,197,94,0.75)" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-reset-sent">
              If an account with that email exists, a password reset link has been sent.
            </p>
            <button
              className="flex items-center justify-center gap-1.5 mx-auto text-[11px] font-mono transition-colors hover:opacity-80"
              onClick={() => setLocation("/login")}
              data-testid="button-back-to-login"
              style={{ color: `${GOLD}0.65)` }}
            >
              <ArrowLeft className="w-3 h-3" /> Back to Sign In
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div
              className="rounded-sm p-6 space-y-4"
              style={{ background: PANEL_BG, border: `1px solid ${GOLD}0.18)`, boxShadow: `0 0 40px ${GOLD}0.06), inset 0 1px 0 ${GOLD}0.08)` }}
            >
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-[0.18em]" style={{ color: `${GOLD}0.50)` }}>Email</label>
                <Input
                  data-testid="input-forgot-email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="font-mono text-sm"
                  style={{ background: "rgba(4,6,9,0.80)", borderColor: `${GOLD}0.22)`, color: "rgba(229,233,240,0.85)" }}
                  autoFocus
                  required
                />
              </div>

              {error && (
                <p className="text-xs font-mono" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-forgot-error">{error}</p>
              )}

              <button
                data-testid="button-forgot-submit"
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all disabled:opacity-50"
                style={{
                  background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
                  border: `1px solid ${GOLD}0.45)`,
                  color: `${GOLD}0.92)`,
                  boxShadow: `0 0 16px ${GOLD}0.10)`,
                }}
              >
                {loading
                  ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Sending...</span>
                  : "SEND RESET LINK"
                }
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setLocation("/login")}
                  className="flex items-center justify-center gap-1 mx-auto text-[11px] font-mono transition-colors hover:opacity-80"
                  style={{ color: `${GOLD}0.60)` }}
                  data-testid="link-back-login"
                >
                  <ArrowLeft className="w-3 h-3" /> Back to Sign In
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
