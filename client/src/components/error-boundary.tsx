import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCw, Home } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  showHomeButton?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryCount: number;
}

const MAX_AUTO_RETRIES = 1;

function WolfGearSVG() {
  return (
    <svg width="28" height="28" viewBox="0 0 22 22" fill="none">
      <circle cx="11" cy="11" r="6" fill="rgba(4,6,10,0.95)" stroke="rgba(225,29,72,0.50)" strokeWidth="0.8" />
      {Array.from({ length: 8 }, (_, i) => {
        const ba = (i / 8) * 2 * Math.PI;
        const rh = 12 * (Math.PI / 180);
        const th = 8 * (Math.PI / 180);
        const rR = 6; const tR = 9.5;
        const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
        const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
        const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
        const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
        return <polygon key={i} points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`} fill="rgba(225,29,72,0.65)" />;
      })}
      <circle cx="11" cy="11" r="2.5" fill="rgba(4,6,10,0.95)" stroke="rgba(225,29,72,0.55)" strokeWidth="0.7" />
    </svg>
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
    if (this.state.retryCount < MAX_AUTO_RETRIES) {
      setTimeout(() => {
        this.setState(prev => ({ hasError: false, error: null, retryCount: prev.retryCount + 1 }));
      }, 100);
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  handleGoHome = () => {
    window.location.href = "/";
  };

  render() {
    if (this.state.hasError && this.state.retryCount >= MAX_AUTO_RETRIES) {
      const title = this.props.fallbackTitle || "Engine Fault";
      return (
        <div
          className="flex flex-col items-center justify-center min-h-[400px] gap-5 p-8 text-center"
          data-testid="error-boundary-fallback"
        >
          <div
            className="w-14 h-14 rounded-sm flex items-center justify-center"
            style={{
              background: "rgba(225,29,72,0.06)",
              border: "1px solid rgba(225,29,72,0.22)",
              boxShadow: "0 0 20px rgba(225,29,72,0.06)",
            }}
          >
            <WolfGearSVG />
          </div>

          <div
            className="codex-badge-hardlock"
            data-testid="badge-error-state"
          >
            SYSTEM FAULT
          </div>

          <div className="space-y-2 max-w-sm">
            <h2
              className="font-orbitron text-sm font-bold tracking-[0.10em] uppercase"
              style={{ color: "rgba(225,29,72,0.85)" }}
              data-testid="heading-error-title"
            >
              {title}
            </h2>
            <p
              className="text-[11px] font-mono leading-relaxed"
              style={{ color: "rgba(207,164,92,0.38)" }}
            >
              An unexpected render fault has been detected. The engine state may be inconsistent.
            </p>
          </div>

          <div className="codex-divider w-full max-w-xs" />

          <div className="flex items-center gap-3">
            <button
              onClick={this.handleRetry}
              className="flex items-center gap-2 font-mono text-[11px] tracking-[0.10em] uppercase py-2 px-4 rounded-sm transition-all duration-200"
              style={{
                background: "rgba(207,164,92,0.07)",
                border: "1px solid rgba(207,164,92,0.20)",
                color: "rgba(207,164,92,0.70)",
              }}
              onMouseEnter={e => {
                e.currentTarget.style.background = "rgba(207,164,92,0.12)";
                e.currentTarget.style.color = "rgba(207,164,92,0.92)";
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = "rgba(207,164,92,0.07)";
                e.currentTarget.style.color = "rgba(207,164,92,0.70)";
              }}
              data-testid="button-error-retry"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Retry
            </button>

            {this.props.showHomeButton !== false && (
              <button
                onClick={this.handleGoHome}
                className="flex items-center gap-2 font-mono text-[11px] tracking-[0.10em] uppercase py-2 px-4 rounded-sm transition-all duration-200"
                style={{
                  background: "transparent",
                  border: "1px solid rgba(207,164,92,0.12)",
                  color: "rgba(207,164,92,0.42)",
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.color = "rgba(207,164,92,0.65)";
                  e.currentTarget.style.borderColor = "rgba(207,164,92,0.22)";
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.color = "rgba(207,164,92,0.42)";
                  e.currentTarget.style.borderColor = "rgba(207,164,92,0.12)";
                }}
                data-testid="button-error-home"
              >
                <Home className="w-3.5 h-3.5" />
                Home
              </button>
            )}
          </div>
        </div>
      );
    }

    if (this.state.hasError) {
      return null;
    }

    return this.props.children;
  }
}
