import { useState, useEffect } from "react";
import { Shield, Loader2 } from "lucide-react";
import { refreshAdminStatus } from "@/lib/admin-status";
import { useAuth } from "@/lib/auth";

const GOLD = "rgba(207,164,92,";
const PANEL_BG = "linear-gradient(160deg,#0c1018 0%,#080c12 60%,#040609 100%)";

async function checkAdminCookie(): Promise<boolean> {
  return refreshAdminStatus();
}

export function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, isLoading: authLoading, login } = useAuth();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needs2FA, setNeeds2FA] = useState(false);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    async function init() {
      if (user?.role === "admin") {
        setAuthenticated(true);
        return;
      }
      const isAuth = await checkAdminCookie();
      setAuthenticated(isAuth);
    }
    if (!authLoading) {
      init();
    }
  }, [user, authLoading]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsVerifying(true);
    setError(false);
    setErrorMessage("");

    const result = await login(email, password, needs2FA ? totpCode : undefined);
    if (result.requires2FA) {
      setNeeds2FA(true);
      setIsVerifying(false);
      return;
    }
    if (result.error) {
      setError(true);
      setErrorMessage(result.error);
      if (needs2FA) {
        setTotpCode("");
      } else {
        setPassword("");
      }
    } else {
      const checkRes = await checkAdminCookie();
      if (checkRes) {
        setAuthenticated(true);
      } else {
        setError(true);
        setErrorMessage("This account does not have admin access.");
      }
    }
    setIsVerifying(false);
  };

  if (authenticated === null || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#040609" }}>
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: `${GOLD}0.75)` }} />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: "#040609" }}>
        <div
          className="w-full max-w-sm space-y-6 animate-in fade-in duration-300 rounded-lg p-8"
          style={{
            background: PANEL_BG,
            border: `1px solid ${GOLD}0.22)`,
            boxShadow: `0 0 40px rgba(0,0,0,0.80), 0 0 20px ${GOLD}0.06)`,
          }}
        >
          <div className="text-center space-y-3">
            <div
              className="w-12 h-12 rounded-lg flex items-center justify-center mx-auto"
              style={{
                background: `${GOLD}0.10)`,
                border: `1px solid ${GOLD}0.30)`,
                boxShadow: `0 0 20px ${GOLD}0.12)`,
              }}
            >
              <Shield className="w-6 h-6" style={{ color: `${GOLD}0.85)` }} />
            </div>
            <div>
              <h1
                className="font-orbitron text-sm tracking-[0.20em] uppercase"
                style={{ color: `${GOLD}0.90)` }}
              >
                Operator Access
              </h1>
              <p className="text-xs font-mono mt-1 tracking-[0.14em]" style={{ color: `${GOLD}0.45)` }}>
                RESONANCE CONTROL PANEL
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[11px] font-mono uppercase tracking-widest block" style={{ color: `${GOLD}0.55)` }}>
                Email
              </label>
              <input
                data-testid="input-admin-email"
                type="email"
                placeholder="operator@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                autoFocus
                className="w-full px-3 py-2.5 rounded-sm text-sm font-mono outline-none transition-all"
                style={{
                  background: "rgba(4,6,9,0.70)",
                  border: `1px solid ${error ? "rgba(239,68,68,0.50)" : `${GOLD}0.22)`}`,
                  color: `${GOLD}0.85)`,
                  caretColor: `${GOLD}0.85)`,
                }}
                onFocus={e => {
                  e.currentTarget.style.borderColor = `${GOLD}0.45)`;
                  e.currentTarget.style.boxShadow = `0 0 8px ${GOLD}0.08)`;
                }}
                onBlur={e => {
                  e.currentTarget.style.borderColor = error ? "rgba(239,68,68,0.50)" : `${GOLD}0.22)`;
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-mono uppercase tracking-widest block" style={{ color: `${GOLD}0.55)` }}>
                Password
              </label>
              <input
                data-testid="input-admin-password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={needs2FA}
                className="w-full px-3 py-2.5 rounded-sm text-sm font-mono outline-none transition-all disabled:opacity-50"
                style={{
                  background: "rgba(4,6,9,0.70)",
                  border: `1px solid ${error && !needs2FA ? "rgba(239,68,68,0.50)" : `${GOLD}0.22)`}`,
                  color: `${GOLD}0.85)`,
                  caretColor: `${GOLD}0.85)`,
                }}
                onFocus={e => {
                  e.currentTarget.style.borderColor = `${GOLD}0.45)`;
                  e.currentTarget.style.boxShadow = `0 0 8px ${GOLD}0.08)`;
                }}
                onBlur={e => {
                  e.currentTarget.style.borderColor = (error && !needs2FA) ? "rgba(239,68,68,0.50)" : `${GOLD}0.22)`;
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>

            {needs2FA && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-mono uppercase tracking-widest block" style={{ color: `${GOLD}0.55)` }}>
                  2FA Code
                </label>
                <input
                  data-testid="input-admin-totp"
                  type="text"
                  placeholder="6-digit code"
                  value={totpCode}
                  onChange={e => setTotpCode(e.target.value)}
                  autoFocus
                  maxLength={8}
                  className="w-full px-3 py-2.5 rounded-sm text-sm font-mono outline-none transition-all"
                  style={{
                    background: "rgba(4,6,9,0.70)",
                    border: `1px solid ${error ? "rgba(239,68,68,0.50)" : `${GOLD}0.22)`}`,
                    color: `${GOLD}0.85)`,
                    caretColor: `${GOLD}0.85)`,
                  }}
                  onFocus={e => {
                    e.currentTarget.style.borderColor = `${GOLD}0.45)`;
                    e.currentTarget.style.boxShadow = `0 0 8px ${GOLD}0.08)`;
                  }}
                  onBlur={e => {
                    e.currentTarget.style.borderColor = error ? "rgba(239,68,68,0.50)" : `${GOLD}0.22)`;
                    e.currentTarget.style.boxShadow = "none";
                  }}
                />
              </div>
            )}

            {error && (
              <p className="text-xs font-mono" style={{ color: "rgba(239,68,68,0.85)" }} data-testid="text-auth-error">
                {errorMessage || "Invalid credentials. Access denied."}
              </p>
            )}

            <button
              data-testid="button-admin-login"
              type="submit"
              disabled={isVerifying || !email || !password}
              className="w-full py-2.5 rounded-sm font-orbitron text-[11px] tracking-[0.18em] uppercase transition-all disabled:opacity-50 mt-2"
              style={{
                background: `linear-gradient(135deg, ${GOLD}0.22) 0%, ${GOLD}0.14) 100%)`,
                border: `1px solid ${GOLD}0.45)`,
                color: `${GOLD}0.92)`,
                boxShadow: `0 0 16px ${GOLD}0.10)`,
              }}
            >
              {isVerifying ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Verifying...
                </span>
              ) : needs2FA ? "VERIFY CODE" : "ACCESS CONTROL PANEL"}
            </button>
          </form>

          <p className="text-center text-[10px] font-mono tracking-[0.16em]" style={{ color: `${GOLD}0.22)` }}>
            OPERATOR INTERFACE · AUTHORIZED PERSONNEL ONLY
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
