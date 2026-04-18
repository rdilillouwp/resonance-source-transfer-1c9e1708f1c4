import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, HelpCircle, Plus, ShieldAlert } from "lucide-react";

interface SubmittedFlagsResponse {
  sessionId: number;
  flags: {
    contradictions: Array<{ id: string; text: string }>;
    assumptions: Array<{ id: string; text: string }>;
    missingContext: Array<{ id: string; text: string }>;
    difficultyEstimate?: string;
    counts: { contradictions: number; assumptions: number; missingContext: number };
    submittedAt: string;
  } | null;
}

interface Props {
  sessionId: number | null;
  accessToken: string | null;
}

export function SubmittedFlagsBanner({ sessionId, accessToken }: Props) {
  const [expanded, setExpanded] = useState(false);

  const { data } = useQuery<SubmittedFlagsResponse>({
    queryKey: ["/api/public/sessions", sessionId, "live-input-flags"],
    queryFn: async () => {
      const res = await fetch(`/api/public/sessions/${sessionId}/live-input-flags`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Submitted flags not available");
      return res.json();
    },
    enabled: !!sessionId && !!accessToken,
    staleTime: 5 * 60 * 1000,
  });

  const flags = data?.flags;
  if (!flags) return null;
  const total = flags.counts.contradictions + flags.counts.assumptions + flags.counts.missingContext;
  if (total === 0) return null;

  const Caret = expanded ? ChevronDown : ChevronRight;

  return (
    <div
      data-testid="banner-submitted-flags"
      className="rounded-xl overflow-hidden animate-fade-up"
      style={{ border: "1px solid rgba(0,229,255,0.18)", background: "rgba(0,229,255,0.04)" }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        data-testid="button-toggle-submitted-flags"
        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.03] transition-colors"
        style={{ borderBottom: expanded ? "1px solid rgba(0,229,255,0.10)" : "none" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.85)" }} />
          <span
            className="text-[11px] font-mono uppercase tracking-wider truncate"
            style={{ color: "rgba(0,229,255,0.85)" }}
            data-testid="text-submitted-flags-summary"
          >
            Submitted with {total} known {total === 1 ? "gap" : "gaps"}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {flags.counts.contradictions > 0 && (
            <Pill color="rgba(239,68,68,0.85)" bg="rgba(239,68,68,0.06)" border="rgba(239,68,68,0.20)" testId="badge-submitted-contradictions">
              {flags.counts.contradictions} contradiction{flags.counts.contradictions === 1 ? "" : "s"}
            </Pill>
          )}
          {flags.counts.assumptions > 0 && (
            <Pill color="rgba(255,193,7,0.85)" bg="rgba(255,193,7,0.05)" border="rgba(255,193,7,0.20)" testId="badge-submitted-assumptions">
              {flags.counts.assumptions} assumption{flags.counts.assumptions === 1 ? "" : "s"}
            </Pill>
          )}
          {flags.counts.missingContext > 0 && (
            <Pill color="rgba(59,130,246,0.85)" bg="rgba(59,130,246,0.05)" border="rgba(59,130,246,0.20)" testId="badge-submitted-missing">
              {flags.counts.missingContext} missing
            </Pill>
          )}
          <Caret className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.6)" }} />
        </div>
      </button>
      {expanded && (
        <div className="px-4 py-3 space-y-3" data-testid="region-submitted-flags-detail">
          <p className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.55)" }}>
            These typing-time signals were carried into the run.
          </p>
          {flags.contradictions.length > 0 && (
            <FlagList
              kind="contradiction"
              label="Possible Contradictions"
              items={flags.contradictions}
              color="rgba(239,68,68,0.85)"
              bg="rgba(239,68,68,0.06)"
              border="rgba(239,68,68,0.18)"
              Icon={AlertTriangle}
            />
          )}
          {flags.assumptions.length > 0 && (
            <FlagList
              kind="assumption"
              label="Implicit Assumptions"
              items={flags.assumptions}
              color="rgba(255,193,7,0.85)"
              bg="rgba(255,193,7,0.05)"
              border="rgba(255,193,7,0.18)"
              Icon={HelpCircle}
            />
          )}
          {flags.missingContext.length > 0 && (
            <FlagList
              kind="missing"
              label="Missing Context"
              items={flags.missingContext}
              color="rgba(59,130,246,0.85)"
              bg="rgba(59,130,246,0.05)"
              border="rgba(59,130,246,0.18)"
              Icon={Plus}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Pill({ children, color, bg, border, testId }: { children: React.ReactNode; color: string; bg: string; border: string; testId: string }) {
  return (
    <span
      data-testid={testId}
      className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded"
      style={{ color, background: bg, border: `1px solid ${border}` }}
    >
      {children}
    </span>
  );
}

interface FlagListProps {
  kind: string;
  label: string;
  items: Array<{ id: string; text: string }>;
  color: string;
  bg: string;
  border: string;
  Icon: typeof AlertTriangle;
}

function FlagList({ kind, label, items, color, bg, border, Icon }: FlagListProps) {
  return (
    <div className="space-y-1.5" data-testid={`submitted-section-${kind}`}>
      <div className="flex items-center gap-1.5">
        <Icon className="w-3 h-3" style={{ color }} />
        <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color }}>{label}</span>
      </div>
      <ul className="space-y-1">
        {items.map((item) => (
          <li
            key={item.id}
            data-testid={`submitted-flag-${kind}-${item.id}`}
            className="px-2.5 py-1.5 rounded-md text-[12px]"
            style={{ background: bg, border: `1px solid ${border}`, color: "rgba(255,255,255,0.78)" }}
          >
            {item.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
