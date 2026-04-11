import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Mail, Loader2, ArrowLeft, CheckCircle2 } from "lucide-react";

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
    <div className="min-h-screen flex items-center justify-center" style={{ background: "#060910" }}>
      <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 0 }}>
        <div className="absolute inset-0 neural-grid" />
      </div>

      <div className="relative z-10 w-full max-w-sm space-y-6 px-4 animate-in fade-in duration-300">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-primary/20 border border-primary/40 flex items-center justify-center mx-auto shadow-[0_0_20px_rgba(0,229,255,0.2)]">
            <Mail className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: "rgba(229,233,240,0.92)" }} data-testid="text-forgot-title">
              Reset Password
            </h1>
            <p className="text-sm mt-1 font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>
              Enter your email to receive a reset link
            </p>
          </div>
        </div>

        {sent ? (
          <div className="rounded-xl p-6 text-center space-y-4" style={{ background: "rgba(6,9,16,0.85)", border: "1px solid rgba(34,197,94,0.2)" }}>
            <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "rgba(34,197,94,0.7)" }} />
            <p className="text-sm font-mono" style={{ color: "rgba(229,233,240,0.75)" }} data-testid="text-reset-sent">
              If an account with that email exists, a password reset link has been sent.
            </p>
            <Button
              variant="outline"
              className="font-mono text-xs"
              onClick={() => setLocation("/login")}
              data-testid="button-back-to-login"
            >
              <ArrowLeft className="w-3 h-3 mr-1" /> Back to Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl p-6" style={{ background: "rgba(6,9,16,0.85)", border: "1px solid rgba(0,229,255,0.12)" }}>
            <div className="space-y-2">
              <label className="text-xs font-mono uppercase text-muted-foreground">Email</label>
              <Input
                data-testid="input-forgot-email"
                type="text"
                inputMode="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="bg-black/50 font-mono"
                autoFocus
                required
              />
            </div>

            {error && (
              <p className="text-xs text-destructive font-mono" data-testid="text-forgot-error">{error}</p>
            )}

            <Button
              data-testid="button-forgot-submit"
              type="submit"
              disabled={loading}
              className="w-full hover-elevate shadow-lg shadow-primary/20"
            >
              {loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Sending...</> : "Send Reset Link"}
            </Button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => setLocation("/login")}
                className="text-xs font-mono transition-colors"
                style={{ color: "rgba(0,229,255,0.7)" }}
                data-testid="link-back-login"
              >
                <ArrowLeft className="w-3 h-3 inline mr-1" /> Back to Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
