import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertOctagon, Home, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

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
      const title = this.props.fallbackTitle || "Something went wrong";
      return (
        <div
          className="flex flex-col items-center justify-center min-h-[400px] gap-6 p-8 text-center"
          data-testid="error-boundary-fallback"
        >
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center bg-red-500/10 border border-red-500/20">
            <AlertOctagon className="w-8 h-8 text-red-400" />
          </div>
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl font-bold font-mono tracking-tight text-white/90">
              {title}
            </h2>
            <p className="text-sm text-white/50 font-mono">
              An unexpected error occurred. You can try again or return to the home page.
            </p>
            {this.state.error && (
              <p className="text-xs text-red-400/60 font-mono mt-2 break-all">
                A rendering error occurred. Please try again.
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button
              onClick={this.handleRetry}
              variant="outline"
              className="gap-2"
              data-testid="button-error-retry"
            >
              <RotateCw className="w-4 h-4" />
              Try Again
            </Button>
            {this.props.showHomeButton !== false && (
              <Button
                onClick={this.handleGoHome}
                variant="ghost"
                className="gap-2 text-white/50 hover:text-white/80"
                data-testid="button-error-home"
              >
                <Home className="w-4 h-4" />
                Go Home
              </Button>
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
