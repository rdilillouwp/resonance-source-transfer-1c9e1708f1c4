/**
 * CodexRegister — v2 access request screen.
 * DO NOT mutate original register.tsx.
 */
import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { UserPlus, Mail, Lock, User, Loader2, Eye, EyeOff, AlertCircle } from "lucide-react";
import { SiGoogle, SiGithub } from "react-icons/si";
import { CodexButton, CodexInput, WolfGearMark } from "../design-system";

const GOLD = "rgba(207,164,92,";

export default function CodexRegister() {
  const [, setLocation] = useLocation();
  const { register, isAuthenticated } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: oauthProviders } = useQuery<{ google: boolean; github: boolean }>({
    queryKey: ["/api/auth/oauth-providers"],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  if (isAuthenticated) {
    setLocation("/");
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setLoading(true);
    setError(null);
    const result = await register(email, password, displayName);
    if (result.error) {
      setError(result.error);
    } else {
      setLocation("/");
    }
    setLoading(false);
  };

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4"
      style={{ background: "#040609" }}
      data-testid="page-register"
    >
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: 0, background: "radial-gradient(ellipse at 50% 30%, rgba(207,164,92,0.04) 0%, transparent 60%)" }} />

      {/* Wordmark */}
      <div className="flex flex-col items-center mb-8 relative z-10">
        <WolfGearMark size={52} />
        <div className="mt-3 text-center">
          <div className="font-mono text-[9px] tracking-[0.22em] uppercase" style={{ color: `${GOLD}0.45)` }}>URBAN WOLF PROTOCOL</div>
          <div className="font-orbitron text-xl font-bold tracking-[0.22em] mt-0.5" style={{ color: `${GOLD}0.95)` }}>RESONANCE</div>
          <div className="font-mono text-[8px] tracking-[0.18em] uppercase mt-1 italic" style={{ color: `${GOLD}0.20)` }}>VERITAS OMNIA VINCIT</div>
        </div>
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div
          className="relative"
          style={{
            background: "linear-gradient(160deg, #0d1018 0%, #07090e 100%)",
            border: `1px solid ${GOLD}0.20)`,
            boxShadow: `inset 0 1px 0 ${GOLD}0.08), 0 0 40px rgba(207,164,92,0.06), 0 24px 64px rgba(0,0,0,0.90)`,
          }}
        >
          {/* Corner brackets */}
          <span style={{ position: "absolute", top: 0, left: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.45)`, borderLeft: `2px solid ${GOLD}0.45)` }} />
          <span style={{ position: "absolute", top: 0, right: 0, width: 14, height: 14, borderTop: `2px solid ${GOLD}0.45)`, borderRight: `2px solid ${GOLD}0.45)` }} />
          <span style={{ position: "absolute", bottom: 0, left: 0, width: 14, height: 14, borderBottom: `2px solid ${GOLD}0.45)`, borderLeft: `2px solid ${GOLD}0.45)` }} />
          <span style={{ position: "absolute", bottom: 0, right: 0, width: 14, height: 14, borderBottom: `2px solid ${GOLD}0.45)`, borderRight: `2px solid ${GOLD}0.45)` }} />

          {/* Header */}
          <div className="flex items-center gap-2 px-5 py-3" style={{ borderBottom: `1px solid ${GOLD}0.10)`, background: `${GOLD}0.03)` }}>
            <UserPlus className="w-3.5 h-3.5 shrink-0" style={{ color: `${GOLD}0.55)` }} />
            <span className="font-mono text-[9px] uppercase tracking-[0.24em]" style={{ color: `${GOLD}0.50)` }}>
              CREATE ACCOUNT
            </span>
          </div>

          <div className="px-6 py-6 space-y-5">
            <form onSubmit={handleSubmit} className="space-y-4" data-testid="form-register">
              {/* Display name */}
              <CodexInput
                data-testid="input-register-name"
                label="Display Name"
                type="text"
                placeholder="Your name"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                icon={<User className="w-4 h-4" />}
                autoFocus
                required
              />

              {/* Email */}
              <CodexInput
                data-testid="input-register-email"
                label="Email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                icon={<Mail className="w-4 h-4" />}
                required
              />

              {/* Password */}
              <div className="space-y-1">
                <label className="block font-mono text-[9px] tracking-[0.20em] uppercase" style={{ color: `${GOLD}0.50)` }}>
                  Password
                </label>
                <div className="relative">
                  <CodexInput
                    data-testid="input-register-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Min. 8 characters"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    icon={<Lock className="w-4 h-4" />}
                    style={{ paddingRight: 36 }}
                    required
                    minLength={8}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2"
                    data-testid="button-toggle-password"
                  >
                    {showPassword
                      ? <EyeOff className="w-4 h-4" style={{ color: `${GOLD}0.40)` }} />
                      : <Eye className="w-4 h-4" style={{ color: `${GOLD}0.40)` }} />
                    }
                  </button>
                </div>
              </div>

              {error && (
                <div
                  className="flex items-start gap-2 rounded-sm p-3"
                  style={{ background: "rgba(220,38,38,0.08)", border: "1px solid rgba(220,38,38,0.25)" }}
                  data-testid="alert-register-error"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="font-mono text-[11px] text-red-300/80">{error}</span>
                </div>
              )}

              <CodexButton
                type="submit"
                variant="primary"
                size="md"
                disabled={loading}
                className="w-full justify-center mt-2"
                data-testid="button-register-submit"
              >
                {loading ? (
                  <><Loader2 className="w-3.5 h-3.5 animate-spin" />Creating account…</>
                ) : "CREATE ACCOUNT"}
              </CodexButton>

              <div className="text-center text-[11px] font-mono pt-1">
                <span style={{ color: "rgba(229,233,240,0.40)" }}>Already have an account? </span>
                <button
                  type="button"
                  onClick={() => setLocation("/login")}
                  className="transition-colors hover:opacity-80"
                  style={{ color: `${GOLD}0.60)` }}
                  data-testid="link-login"
                >
                  Sign in
                </button>
              </div>
            </form>

            {(oauthProviders?.google || oauthProviders?.github) && (
              <div className="space-y-3">
                <div className="relative flex items-center">
                  <div className="flex-1 h-px" style={{ background: `${GOLD}0.12)` }} />
                  <span className="px-3 text-[10px] font-mono" style={{ color: "rgba(229,233,240,0.35)" }}>or</span>
                  <div className="flex-1 h-px" style={{ background: `${GOLD}0.12)` }} />
                </div>
                <div className="space-y-2">
                  {oauthProviders?.google && (
                    <button
                      type="button"
                      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm font-mono text-xs transition-all hover:opacity-80"
                      style={{ background: "rgba(255,255,255,0.04)", border: `1px solid ${GOLD}0.18)`, color: "rgba(229,233,240,0.70)" }}
                      onClick={() => { window.location.href = "/api/auth/oauth/google"; }}
                      data-testid="button-oauth-google"
                    >
                      <SiGoogle className="w-4 h-4" /> Sign up with Google
                    </button>
                  )}
                  {oauthProviders?.github && (
                    <button
                      type="button"
                      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm font-mono text-xs transition-all hover:opacity-80"
                      style={{ background: "rgba(255,255,255,0.04)", border: `1px solid ${GOLD}0.18)`, color: "rgba(229,233,240,0.70)" }}
                      onClick={() => { window.location.href = "/api/auth/oauth/github"; }}
                      data-testid="button-oauth-github"
                    >
                      <SiGithub className="w-4 h-4" /> Sign up with GitHub
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer strip */}
          <div className="px-5 py-2 flex items-center justify-between" style={{ borderTop: `1px solid ${GOLD}0.07)`, background: `${GOLD}0.02)` }}>
            <span className="font-mono text-[8px] uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.15)" }}>URBAN WOLF PROTOCOL: RESONANCE</span>
            <span className="font-mono text-[8px] uppercase tracking-widest italic" style={{ color: "rgba(255,255,255,0.12)" }}>VERITAS OMNIA VINCIT</span>
          </div>
        </div>
      </div>

      <div className="text-center mt-5 relative z-10">
        <button
          type="button"
          onClick={() => setLocation("/")}
          className="text-[11px] font-mono transition-colors hover:opacity-70"
          style={{ color: "rgba(229,233,240,0.35)" }}
          data-testid="link-back-home"
        >
          Back to home
        </button>
      </div>
    </div>
  );
}
