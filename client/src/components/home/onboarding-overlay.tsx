import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { X, ChevronRight, ChevronLeft, HelpCircle } from "lucide-react";
import { useRuntimeStats } from "@/hooks/use-runtime-stats";

const STORAGE_KEY = "resonance_onboarding_dismissed";

function useSteps(isAuthenticated: boolean) {
  const { tierTimes } = useRuntimeStats();

  const generalSteps = [
    {
      title: "What decision are you trying to get right?",
      body: "Use this when the decision has consequences — moving forward with a deal, taking or leaving a role, handling something with no obvious right answer.",
      target: null,
    },
    {
      title: "What makes this hard to answer?",
      body: "We're not here to give you a quick answer. We're here to make sure you're not missing something before you act.",
      target: null,
    },
    {
      title: "The Resonance Wheel",
      body: "The circular visualization shows the decision check running in real time. Each ring represents a pass of scrutiny — testing assumptions, surfacing risk, and verifying conclusions. Watch it as it works through your question.",
      target: "#resonance-wheel, [data-testid='panel-circular-engine']",
    },
    {
      title: "Sidebar Navigation",
      body: "Use the sidebar to move between sections. 'Analyze' opens the main workspace where you enter your decision. 'Reviews' shows past results you can revisit. 'Benchmarks' displays performance across different question types.",
      target: null,
    },
    {
      title: "Status Indicators",
      body: "Status badges show where your question is in the process — running, checking, complete, or flagged. The wheel pulses during an active run. The sidebar highlights the current section so you always know where you are.",
      target: null,
    },
  ];

  const authenticatedSteps = [
    {
      title: "Enter Your Question",
      body: `Navigate to 'Analyze' in the sidebar. Describe the decision or question you're working through. Choose a Focus Area for targeted depth, or leave it on Auto. Press Analyze. Use Ctrl+K (or ⌘K) to jump to the input from anywhere. Results arrive in ${tierTimes.express.min}–${tierTimes.full.max} minutes depending on depth.`,
      target: "[data-testid='input-subject']",
    },
    {
      title: "What You Get Back",
      body: "Once complete, results show you where the answer holds up — and where it doesn't. You'll see competing outcomes, exposed assumptions, and the conditions that would change the answer. Toggle depth modes with Ctrl+E (or ⌘E) to control how thorough the check is.",
      target: "#output-area, [data-testid='result-tabs']",
    },
    {
      title: "Wheel Details",
      body: "Click the wheel during an active run to see a detailed breakdown of what's being checked and how long each step takes. Each ring corresponds to a distinct pass in the process.",
      target: "#resonance-wheel, [data-testid='panel-circular-engine']",
    },
    {
      title: "Advanced Options & API Access",
      body: "Expand 'Advanced Options' below the input to access provider selection, input type tuning, comparison runs, and notification settings. For programmatic access, open 'API Access' from the sidebar.",
      target: null,
    },
    {
      title: "Admin Panel",
      body: "If you have admin privileges, click the gear icon in the sidebar to access the Admin Panel. From there you can manage users, monitor health, review usage statistics, and configure parameters.",
      target: null,
    },
  ];

  const closingStep = {
    title: "Ready When It Matters",
    body: isAuthenticated
      ? "You're set. Use it when the decision has real consequences. Reopen this guide anytime from 'Quick Guide' in the sidebar."
      : "Use it before the decisions you can't afford to get wrong. Sign in to unlock the full experience, access your history, and configure settings. Reopen this guide anytime from 'Quick Guide' in the sidebar.",
    target: null,
  };

  return [
    ...generalSteps,
    ...(isAuthenticated ? authenticatedSteps : []),
    closingStep,
  ];
}

export function useOnboarding() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });

  const [manuallyOpened, setManuallyOpened] = useState(false);

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_KEY, "true");
    } catch (err) {
      console.warn("[onboarding] Failed to persist dismiss state to localStorage:", err);
    }
    setDismissed(true);
    setManuallyOpened(false);
  };

  const reopen = () => {
    setManuallyOpened(true);
    setDismissed(false);
  };

  return { dismissed, dismiss, reopen, manuallyOpened };
}

export function OnboardingOverlay({
  onDismiss,
  isAuthenticated = false,
}: {
  onDismiss: () => void;
  isAuthenticated?: boolean;
}) {
  const steps = useSteps(isAuthenticated);
  const [step, setStep] = useState(0);
  const current = steps[step];
  const isLast = step === steps.length - 1;
  const isFirst = step === 0;

  useEffect(() => {
    setStep(0);
  }, [isAuthenticated]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onDismiss();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onDismiss]);

  useEffect(() => {
    if (current.target) {
      const el = document.querySelector(current.target);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        (el as HTMLElement).style.outline = "2px solid rgba(0,229,255,0.5)";
        (el as HTMLElement).style.outlineOffset = "4px";
        (el as HTMLElement).style.borderRadius = "8px";
        (el as HTMLElement).style.transition = "outline 0.3s ease";
        return () => {
          (el as HTMLElement).style.outline = "";
          (el as HTMLElement).style.outlineOffset = "";
        };
      }
    }
  }, [step, current.target]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center p-3 sm:p-4 pointer-events-none"
      style={{ background: "transparent" }}
      data-testid="onboarding-overlay"
      role="dialog"
      aria-modal="false"
      aria-label="Orientation guide"
    >
      <div
        className="relative w-full max-w-[min(28rem,calc(100vw-1.5rem))] rounded-xl animate-fade-up pointer-events-auto"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.22)",
          boxShadow:
            "0 0 60px rgba(0,229,255,0.08), inset 0 1px 0 rgba(0,229,255,0.06)",
        }}
      >
        <div
          className="px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between"
          style={{ borderBottom: "1px solid rgba(0,229,255,0.10)" }}
        >
          <div className="flex items-center gap-2">
            <div
              className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0"
              style={{
                border: "1px solid rgba(0,229,255,0.25)",
                background: "rgba(0,229,255,0.06)",
              }}
            >
              <HelpCircle
                className="w-3.5 h-3.5"
                style={{ color: "#00e5ff" }}
              />
            </div>
            <span
              className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.18em]"
              style={{ color: "rgba(0,229,255,0.80)" }}
            >
              Orientation: {step + 1} of {steps.length}
            </span>
          </div>
          <button
            onClick={onDismiss}
            data-testid="button-dismiss-onboarding"
            className="text-white/40 hover:text-white/65 transition-colors"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-4 sm:py-6 space-y-2 sm:space-y-3 max-h-[50vh] overflow-y-auto">
          <h3
            className="font-orbitron text-[13px] sm:text-sm tracking-[0.10em] leading-tight"
            style={{ color: "rgba(229,233,240,0.92)" }}
            data-testid="text-onboarding-title"
          >
            {current.title}
          </h3>
          <p
            className="text-[12px] sm:text-[13px] font-mono leading-relaxed whitespace-pre-line"
            style={{ color: "rgba(229,233,240,0.68)" }}
            data-testid="text-onboarding-body"
          >
            {current.body}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 justify-center pb-2 sm:pb-3 flex-wrap px-4">
          {steps.map((_, i) => (
            <div
              key={i}
              className="w-1.5 h-1.5 rounded-full transition-all"
              style={{
                background:
                  i === step
                    ? "rgba(0,229,255,0.90)"
                    : i < step
                    ? "rgba(0,229,255,0.35)"
                    : "rgba(255,255,255,0.12)",
              }}
              data-testid={`onboarding-dot-${i}`}
            />
          ))}
        </div>

        <div
          className="px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between"
          style={{ borderTop: "1px solid rgba(0,229,255,0.10)" }}
        >
          <button
            onClick={onDismiss}
            className="text-[11px] sm:text-[12px] font-mono tracking-wider uppercase transition-colors"
            style={{ color: "rgba(229,233,240,0.45)" }}
            data-testid="button-skip-onboarding"
          >
            Skip
          </button>
          <div className="flex items-center gap-2">
            {!isFirst && (
              <Button
                onClick={() => setStep(step - 1)}
                variant="outline"
                size="sm"
                className="text-xs font-mono border-white/10 text-white/55 hover:text-white/70"
                data-testid="button-onboarding-prev"
              >
                <ChevronLeft className="w-3 h-3 mr-1" />
                Back
              </Button>
            )}
            {isLast ? (
              <Button
                onClick={onDismiss}
                size="sm"
                className="text-xs font-mono tracking-wider"
                style={{
                  background: "#00e5ff",
                  color: "#0b0f14",
                }}
                data-testid="button-onboarding-finish"
              >
                Begin
              </Button>
            ) : (
              <Button
                onClick={() => setStep(step + 1)}
                size="sm"
                className="text-xs font-mono tracking-wider"
                style={{
                  background: "rgba(0,229,255,0.15)",
                  border: "1px solid rgba(0,229,255,0.40)",
                  color: "#00e5ff",
                }}
                data-testid="button-onboarding-next"
              >
                Next
                <ChevronRight className="w-3 h-3 ml-1" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function OnboardingHelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      data-testid="button-reopen-onboarding"
      aria-label="Reopen orientation guide"
      className="flex items-center gap-1.5 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)] w-full"
      style={{ color: "rgba(0,229,255,0.55)" }}
      onMouseEnter={(e) =>
        (e.currentTarget.style.color = "rgba(0,229,255,0.85)")
      }
      onMouseLeave={(e) =>
        (e.currentTarget.style.color = "rgba(0,229,255,0.55)")
      }
    >
      <HelpCircle className="w-3 h-3" />
      <span>Quick Guide</span>
    </button>
  );
}
