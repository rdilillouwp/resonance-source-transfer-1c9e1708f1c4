import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Target, ArrowLeftRight, CheckCircle2, HelpCircle, GitFork, Clock, Zap } from "lucide-react";
import { normalizeRawProtocolText } from "@/lib/normalize-sections";
import type { PublicStatus } from "./types";

type GuidanceData = NonNullable<PublicStatus["guidance"]>;
type CalibrationProfile = NonNullable<PublicStatus["calibrationProfile"]>;

interface DecisionGuidancePanelProps {
  guidance: GuidanceData | null | undefined;
  calibrationProfile: CalibrationProfile | null | undefined;
  publicationState: string | null | undefined;
  publicationReasonCode: string | null | undefined;
  isTerminal: boolean;
  sessionId: number | null | undefined;
}

const SOFT_WITHHELD_CODES = new Set([
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_MISSING_CORE_OUTPUT",
]);

function isWithheldSerious(
  publicationState: string | null | undefined,
  publicationReasonCode: string | null | undefined,
): boolean {
  if (publicationState !== "withheld") return false;
  return !SOFT_WITHHELD_CODES.has(publicationReasonCode ?? "");
}

function scrub(text: string): string {
  return normalizeRawProtocolText(text);
}

function GuidanceBlock({
  icon,
  label,
  children,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}
      data-testid={testId}
    >
      <div
        className="flex items-center gap-2 px-3 py-2"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.05)", background: "rgba(0,0,0,0.15)" }}
      >
        <span style={{ color: "rgba(0,229,255,0.65)" }}>{icon}</span>
        <span className="text-[10px] font-mono uppercase tracking-wider font-bold" style={{ color: "rgba(0,229,255,0.75)" }}>
          {label}
        </span>
      </div>
      <div className="px-3 py-2.5">{children}</div>
    </div>
  );
}

function SupportsLabel({ supports }: { supports: "acting" | "waiting" | "gathering" }) {
  const config = {
    acting: {
      label: "Acting",
      desc: "The evidence supports moving forward. The main remaining risk is external and cannot be resolved by waiting.",
      color: "rgba(34,197,94,0.90)",
      bg: "rgba(34,197,94,0.08)",
      border: "rgba(34,197,94,0.25)",
      Icon: Zap,
    },
    waiting: {
      label: "Waiting",
      desc: "More information would meaningfully improve this decision. Waiting is not avoidance — it's appropriate given what's still unknown.",
      color: "rgba(250,204,21,0.90)",
      bg: "rgba(250,204,21,0.06)",
      border: "rgba(250,204,21,0.25)",
      Icon: Clock,
    },
    gathering: {
      label: "Gathering more information",
      desc: "The conclusion is sensitive to a specific unknown. Resolving that first would substantially improve decision quality.",
      color: "rgba(0,229,255,0.90)",
      bg: "rgba(0,229,255,0.06)",
      border: "rgba(0,229,255,0.25)",
      Icon: HelpCircle,
    },
  }[supports];

  return (
    <div
      className="flex items-start gap-2.5 rounded-lg px-3 py-2.5"
      style={{ background: config.bg, border: `1px solid ${config.border}` }}
      data-testid={`guidance-supports-${supports}`}
    >
      <config.Icon className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: config.color }} />
      <div>
        <div className="text-[11px] font-mono font-bold mb-0.5" style={{ color: config.color }}>
          {config.label}
        </div>
        <div className="text-[11px] leading-relaxed" style={{ color: "rgba(255,255,255,0.65)" }}>
          {config.desc}
        </div>
      </div>
    </div>
  );
}

export function DecisionGuidancePanel({
  guidance: guidanceProp,
  calibrationProfile,
  publicationState,
  publicationReasonCode,
  isTerminal,
  sessionId,
}: DecisionGuidancePanelProps) {
  const isAdvisory = publicationState === "advisory";

  // Track whether the user has manually toggled to prevent overriding their choice.
  const [userToggled, setUserToggled] = useState(false);
  const [expanded, setExpanded] = useState(isAdvisory);

  // Reactively auto-expand when publicationState resolves to "advisory"
  // (live runs transition state after polling) — but respect manual collapse.
  useEffect(() => {
    if (!userToggled && publicationState === "advisory") {
      setExpanded(true);
    }
  }, [publicationState, userToggled]);

  // Polled guidance: for terminal sessions where guidance has not yet arrived
  // (fire-and-forget generation can lag a few seconds behind finalization),
  // poll the view endpoint until guidance appears or the window expires.
  const [polledGuidance, setPolledGuidance] = useState<GuidanceData | null>(null);

  const needsGuidancePoll =
    isTerminal &&
    !!sessionId &&
    !guidanceProp &&
    !polledGuidance &&
    !isWithheldSerious(publicationState, publicationReasonCode);

  useQuery<GuidanceData | null>({
    queryKey: ["/api/public/session", sessionId, "guidance-poll"],
    queryFn: async () => {
      const res = await fetch(`/api/public/session/${sessionId}/view`, { credentials: "include" });
      if (!res.ok) return null;
      const data = await res.json() as { guidance?: GuidanceData | null };
      const g = data.guidance ?? null;
      if (g) setPolledGuidance(g);
      return g;
    },
    enabled: needsGuidancePoll,
    refetchInterval: (query) => {
      if (query.state.data) return false;
      return 3000;
    },
    refetchIntervalInBackground: false,
    retry: 0,
    staleTime: 0,
    gcTime: 0,
  });

  const guidance = polledGuidance ?? guidanceProp;

  if (!isTerminal) return null;
  if (isWithheldSerious(publicationState, publicationReasonCode)) return null;
  if (!guidance) return null;

  const hasAnyContent =
    guidance.whatMattersMost ||
    guidance.primaryTradeoff ||
    guidance.factsVsAssumptions ||
    guidance.whatWouldChangeThis ||
    guidance.ifYouDoNothing ||
    guidance.supports;

  if (!hasAnyContent) return null;

  return (
    <div
      className="rounded-xl overflow-hidden mt-4"
      style={{ border: "1px solid rgba(0,229,255,0.18)", background: "rgba(0,0,0,0.20)" }}
      data-testid="section-decision-guidance"
    >
      <button
        onClick={() => { setExpanded(v => !v); setUserToggled(true); }}
        className="w-full flex items-center justify-between px-4 py-3 text-left transition-colors"
        style={{ background: "rgba(0,229,255,0.04)", borderBottom: expanded ? "1px solid rgba(0,229,255,0.12)" : "none" }}
        data-testid="toggle-decision-guidance"
      >
        <div className="flex items-center gap-2.5">
          <Target className="w-4 h-4" style={{ color: "rgba(0,229,255,0.80)" }} />
          <span className="text-[12px] font-mono uppercase tracking-wider font-bold" style={{ color: "rgba(0,229,255,0.90)" }}>
            Decision Guidance
          </span>
          {isAdvisory && !expanded && (
            <span
              className="text-[9px] font-mono px-1.5 py-0.5 rounded-full"
              style={{ background: "rgba(0,229,255,0.08)", color: "rgba(0,229,255,0.65)", border: "1px solid rgba(0,229,255,0.18)" }}
            >
              Expand for guidance
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.55)" }} />
        ) : (
          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: "rgba(0,229,255,0.55)" }} />
        )}
      </button>

      {expanded && (
        <div className="p-3 space-y-2.5">
          {guidance.whatMattersMost && (
            <GuidanceBlock
              icon={<Target className="w-3.5 h-3.5" />}
              label="What Matters Most"
              testId="guidance-block-what-matters-most"
            >
              <p className="text-[12px] leading-relaxed" style={{ color: "rgba(255,255,255,0.82)" }}>
                {scrub(guidance.whatMattersMost)}
              </p>
            </GuidanceBlock>
          )}

          {calibrationProfile ? (
            <GuidanceBlock
              icon={<Target className="w-3.5 h-3.5" />}
              label="Priority Weights"
              testId="guidance-block-priority-weights"
            >
              <p className="text-[10px] font-mono mb-2" style={{ color: "rgba(255,255,255,0.40)" }}>
                Weighted by your stated priorities
              </p>
              <div className="space-y-1.5">
                <PriorityRow tier="Primary" value={calibrationProfile.contextPrimary} />
                {calibrationProfile.contextSecondary && calibrationProfile.contextSecondary.length > 0 && (
                  <PriorityRow tier="Secondary" value={calibrationProfile.contextSecondary[0]} />
                )}
                {calibrationProfile.userGoalText && (
                  <PriorityRow tier="Also considered" value={calibrationProfile.userGoalText} />
                )}
              </div>
            </GuidanceBlock>
          ) : (
            <div
              className="rounded-lg px-3 py-2.5 text-[11px] font-mono"
              style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.35)" }}
              data-testid="guidance-profile-prompt"
            >
              Complete your profile to see analysis weighted by your priorities.
            </div>
          )}

          {guidance.primaryTradeoff && (
            <GuidanceBlock
              icon={<ArrowLeftRight className="w-3.5 h-3.5" />}
              label="Primary Tradeoff"
              testId="guidance-block-primary-tradeoff"
            >
              <p className="text-[12px] leading-relaxed" style={{ color: "rgba(255,255,255,0.82)" }}>
                {scrub(guidance.primaryTradeoff)}
              </p>
            </GuidanceBlock>
          )}

          {guidance.factsVsAssumptions && (
            <GuidanceBlock
              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              label="Facts vs Assumptions"
              testId="guidance-block-facts-vs-assumptions"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <div className="text-[9px] font-mono uppercase tracking-wider mb-1.5 font-bold" style={{ color: "rgba(34,197,94,0.70)" }}>
                    Based on facts
                  </div>
                  <div className="space-y-1">
                    {guidance.factsVsAssumptions.facts.map((f, i) => (
                      <div key={i} className="flex items-start gap-1.5" data-testid={`guidance-fact-${i}`}>
                        <span className="mt-1.5 w-1 h-1 rounded-full shrink-0" style={{ background: "rgba(34,197,94,0.55)" }} />
                        <p className="text-[11px] leading-relaxed" style={{ color: "rgba(255,255,255,0.70)" }}>
                          {scrub(f)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] font-mono uppercase tracking-wider mb-1.5 font-bold" style={{ color: "rgba(250,204,21,0.70)" }}>
                    Based on assumptions
                  </div>
                  <div className="space-y-1">
                    {guidance.factsVsAssumptions.assumptions.map((a, i) => (
                      <div key={i} className="flex items-start gap-1.5" data-testid={`guidance-assumption-${i}`}>
                        <span className="mt-1.5 w-1 h-1 rounded-full shrink-0" style={{ background: "rgba(250,204,21,0.45)" }} />
                        <p className="text-[11px] leading-relaxed" style={{ color: "rgba(255,255,255,0.65)" }}>
                          {scrub(a)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </GuidanceBlock>
          )}

          {guidance.whatWouldChangeThis && guidance.whatWouldChangeThis.length > 0 && (
            <GuidanceBlock
              icon={<GitFork className="w-3.5 h-3.5" />}
              label="What Would Change This"
              testId="guidance-block-what-would-change-this"
            >
              <div className="space-y-1.5">
                {guidance.whatWouldChangeThis.map((item, i) => (
                  <div key={i} className="flex items-start gap-2" data-testid={`guidance-change-condition-${i}`}>
                    <span className="shrink-0 text-[10px] font-mono font-bold mt-0.5" style={{ color: "rgba(0,229,255,0.50)" }}>
                      {i + 1}.
                    </span>
                    <p className="text-[11px] leading-relaxed" style={{ color: "rgba(255,255,255,0.75)" }}>
                      {scrub(item)}
                    </p>
                  </div>
                ))}
              </div>
            </GuidanceBlock>
          )}

          {guidance.ifYouDoNothing && (
            <GuidanceBlock
              icon={<Clock className="w-3.5 h-3.5" />}
              label="If You Do Nothing"
              testId="guidance-block-if-you-do-nothing"
            >
              <p className="text-[12px] leading-relaxed" style={{ color: "rgba(255,255,255,0.75)" }}>
                {scrub(guidance.ifYouDoNothing)}
              </p>
            </GuidanceBlock>
          )}

          {guidance.supports && (
            <div data-testid="guidance-block-supports">
              <div
                className="text-[10px] font-mono uppercase tracking-wider mb-1.5 px-0.5 font-bold"
                style={{ color: "rgba(255,255,255,0.35)" }}
              >
                What This Analysis Supports
              </div>
              <SupportsLabel supports={guidance.supports as "acting" | "waiting" | "gathering"} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PriorityRow({ tier, value }: { tier: string; value: string }) {
  const tierColor =
    tier === "Primary"
      ? "rgba(0,229,255,0.85)"
      : tier === "Secondary"
        ? "rgba(0,229,255,0.60)"
        : "rgba(255,255,255,0.40)";
  return (
    <div className="flex items-center gap-2">
      <span
        className="text-[9px] font-mono uppercase tracking-wider shrink-0 px-1.5 py-0.5 rounded"
        style={{ color: tierColor, border: `1px solid ${tierColor}30`, background: `${tierColor}10` }}
      >
        {tier}
      </span>
      <span className="text-[11px]" style={{ color: "rgba(255,255,255,0.75)" }}>{value}</span>
    </div>
  );
}
